import { describe, expect, it } from 'vitest';
import { ROUTES } from '../../amplify/functions/shared/route-table';
import type { GroupDetail } from '../../src/domain/types';
import { call, event } from './fakes';
import { World } from './world';

const sample = (path: string, ids: Record<string, string>) => path.replace(/\{(\w+)\}/g, (_m, n: string) => ids[n] ?? 'abc');

describe('authentication', () => {
  it('rejects every protected route without a token identity (UNAUTHENTICATED)', async () => {
    const w = new World(60);
    const { id } = await w.group(4);
    for (const r of ROUTES.filter((x) => x.auth)) {
      const res = await w.req(null, r.method, sample(r.path, { id }));
      expect(res.status, r.name).toBe(401);
      expect(res.body).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
    }
  });

  it('serves the public invite preview without a token, and shows only the join-page fields', async () => {
    const w = new World(61);
    const { code } = await w.group(3);
    const r = await w.req<Record<string, unknown>>(null, 'GET', `/v1/invites/${code}`);
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(['budgetMax', 'budgetMin', 'currency', 'drawDate', 'groupName']);
    expect((await w.req(null, 'GET', '/v1/invites/NOSUCHCODE')).status).toBe(404);
  });

  it('takes the user id from the token only: ids in the body, query or path cannot impersonate', async () => {
    const w = new World(62);
    const created = await w.req<{ id: string; organiserId: string }>('alice', 'POST', '/v1/groups', {
      name: 'Mine', budgetMin: 1, budgetMax: 2, currency: 'INR', wishlistDeadline: '2026-12-01', drawDate: '2026-12-02', allowReciprocal: true,
      organiserId: 'mallory', userId: 'mallory', sub: 'mallory',
    });
    expect(created.body.organiserId).toBe('alice');
    // Mallory is not a member even though the body named her.
    expect((await w.req('mallory', 'GET', `/v1/groups/${created.body.id}`)).status).toBe(403);
    // A header or query "user" has no effect.
    const e = event('GET', `/v1/groups/${created.body.id}`, 'mallory', undefined, { userId: 'alice', sub: 'alice' });
    e.headers = { 'x-user-id': 'alice' };
    expect((await w.api(e)).statusCode).toBe(403);
    const profile = await w.req<{ id: string; email: string }>('alice', 'GET', '/v1/me');
    expect(profile.body).toMatchObject({ id: 'alice', email: 'alice@example.com' });
  });

  it('rejects a malformed subject claim', async () => {
    const w = new World(63);
    const res = await call(w.api, 'GET', '/v1/groups', 'bad#sub');
    expect(res.status).toBe(401);
  });
});

describe('authorisation (FORBIDDEN)', () => {
  it('a stranger cannot touch any group route; the answer does not reveal whether the group exists', async () => {
    const w = new World(64);
    const { id } = await w.group(4);
    const groupRoutes = ROUTES.filter((r) => r.path.startsWith('/v1/groups/{id}'));
    expect(groupRoutes.length).toBeGreaterThan(20);
    for (const r of groupRoutes) {
      const real = await w.req('stranger', r.method, sample(r.path, { id, userId: 'u1', noticeId: 'n1', messageId: 'm1' }), {});
      const fake = await w.req('stranger', r.method, sample(r.path, { id: 'no-such-group', userId: 'u1', noticeId: 'n1', messageId: 'm1' }), {});
      expect(real.status, r.name).toBe(403);
      expect(fake.status, r.name).toBe(403);
      expect(real.body).toEqual(fake.body);
    }
  });

  it('participants cannot use organiser routes', async () => {
    const w = new World(65);
    const { id } = await w.group(5);
    const organiserOnly: Array<[string, string, unknown?]> = [
      ['PATCH', `/v1/groups/${id}`, { notes: 'x' }],
      ['POST', `/v1/groups/${id}/invites`, { emails: ['a@example.com'] }],
      ['PUT', `/v1/groups/${id}/offlimits`, { pairs: [] }],
      ['GET', `/v1/groups/${id}/dashboard`],
      ['POST', `/v1/groups/${id}/draw`],
      ['POST', `/v1/groups/${id}/members/u2/out`],
      ['POST', `/v1/groups/${id}/close`],
      ['POST', `/v1/groups/${id}/next-round`],
      ['POST', `/v1/groups/${id}/messages/some-thread/mute`],
    ];
    for (const [m, p, b] of organiserOnly) {
      const r = await w.req('u1', m, p, b);
      expect(r.status, `${m} ${p}`).toBe(403);
      expect(r.body).toMatchObject({ error: { code: 'FORBIDDEN' } });
    }
  });

  it('the invite code is shown only to the organiser', async () => {
    const w = new World(66);
    const { id, code } = await w.group(3);
    expect((await w.req<GroupDetail>('org', 'GET', `/v1/groups/${id}`)).body.inviteCode).toBe(code);
    expect((await w.req<GroupDetail>('u1', 'GET', `/v1/groups/${id}`)).body.inviteCode).toBe('');
  });

  it('a member who is out loses access to every group route', async () => {
    const w = new World(67);
    const { id } = await w.group(5);
    await w.req('org', 'POST', `/v1/groups/${id}/members/u1/out`);
    for (const p of ['', '/wishlist', '/reveal', '/notices', '/messages', '/gift', '/membership']) {
      expect((await w.req('u1', 'GET', `/v1/groups/${id}${p}`)).status, p).toBe(403);
    }
    expect((await w.req('u1', 'POST', '/v1/join', { code: (await w.req<GroupDetail>('org', 'GET', `/v1/groups/${id}`)).body.inviteCode })).status).toBe(403);
  });

  it('the dashboard and the membership routes never show another member\'s address', async () => {
    const w = new World(68);
    const { id } = await w.group(4);
    const d = await w.req('org', 'GET', `/v1/groups/${id}/dashboard`);
    expect(d.raw).not.toContain('Secret Street');
    const mine = await w.req<{ address: string }>('u1', 'GET', `/v1/groups/${id}/membership`);
    expect(mine.body.address).toContain('u1');
  });

  it('delivery can only be confirmed by the receiver of that gift', async () => {
    const w = new World(69);
    const { id, users } = await w.group(5);
    await w.drawIt(id);
    const rec = await w.receivers(id, users);
    const [santa, receiver] = [...rec.entries()][0]! as [string, string];
    await w.req(santa, 'PUT', `/v1/groups/${id}/purchase`, { purchasedAt: '2026-12-10' });
    // Someone else confirming only touches their own giver's record, which has no purchase yet.
    const other = users.find((u) => u !== receiver && u !== santa && rec.get(santa) !== u)!;
    expect((await w.req(other, 'POST', `/v1/groups/${id}/gift/received/confirm`)).status).toBe(409);
    expect(w.env.store.find(`GROUP#${id}`, `BUY#${santa}`)!.status).toBe('purchased');
    expect((await w.req(receiver, 'POST', `/v1/groups/${id}/gift/received/confirm`)).status).toBe(200);
    expect(w.env.store.find(`GROUP#${id}`, `BUY#${santa}`)!.status).toBe('delivered');
    // The receiver cannot see who the giver is: the view has status and dates only.
    const view = await w.req<Record<string, unknown>>(receiver, 'GET', `/v1/groups/${id}/gift/received`);
    expect(Object.keys(view.body).sort()).toEqual(['status']);
  });
});

describe('input validation and error format', () => {
  it('returns { error: { code, message } } with the right status for each failure', async () => {
    const w = new World(70);
    const { id } = await w.group(4);
    const cases: Array<[string, string, unknown, number, string]> = [
      ['POST', '/v1/groups', { name: '' }, 400, 'INVALID'],
      ['POST', '/v1/groups', 'not an object', 400, 'INVALID'],
      ['POST', '/v1/groups', { name: 'x', budgetMin: 10, budgetMax: 5, currency: 'INR', wishlistDeadline: '2026-12-01', drawDate: '2026-12-02', allowReciprocal: true }, 400, 'INVALID'],
      ['POST', '/v1/groups', { name: 'x', budgetMin: 1, budgetMax: 5, currency: 'rupees', wishlistDeadline: '2026-12-01', drawDate: '2026-12-02', allowReciprocal: true }, 400, 'INVALID'],
      ['POST', '/v1/groups', { name: 'x', budgetMin: 1, budgetMax: 5, currency: 'INR', wishlistDeadline: '2026-12-05', drawDate: '2026-12-02', allowReciprocal: true }, 400, 'INVALID'],
      ['PUT', `/v1/groups/${id}/membership`, { displayName: 'x', address: '' }, 400, 'INVALID'],
      ['PUT', `/v1/groups/${id}/membership`, { displayName: 'x', address: 'y', phone: '<script>' }, 400, 'INVALID'],
      ['PUT', `/v1/groups/${id}/wishlist`, { items: [{ title: 'a', link: 'javascript:alert(1)' }, { title: 'b' }, { title: 'c' }] }, 400, 'INVALID'],
      ['PUT', `/v1/groups/${id}/wishlist`, { items: [{ title: 'a', price: -3 }, { title: 'b' }, { title: 'c' }] }, 400, 'INVALID'],
      ['POST', `/v1/groups/${id}/invites`, { emails: ['nope'] }, 400, 'INVALID'],
      ['POST', '/v1/join', {}, 400, 'INVALID'],
      ['POST', '/v1/join', { code: 'ZZZZZZZZZZ' }, 404, 'NOT_FOUND'],
      ['GET', '/v1/groups/bad%20id', undefined, 400, 'INVALID'],
      ['GET', '/v1/nothing-here', undefined, 404, 'NOT_FOUND'],
      ['DELETE', '/v1/groups', undefined, 400, 'INVALID'],
    ];
    for (const [m, p, b, status, code] of cases) {
      const r = await w.req<{ error: { code: string; message: string } }>('org', m, p, b);
      expect(r.status, `${m} ${p}`).toBe(status);
      expect(r.body.error.code).toBe(code);
      expect(typeof r.body.error.message).toBe('string');
      expect(Object.keys(r.body)).toEqual(['error']);
    }
    // Broken JSON.
    const e = event('POST', '/v1/groups', 'org');
    e.body = '{not json';
    const bad = await w.api(e);
    expect(bad.statusCode).toBe(400);
  });

  it('rejects an over-long message and enforces the message rate limit', async () => {
    const w = new World(71);
    const { id, users } = await w.group(5);
    await w.drawIt(id);
    const rec = await w.receivers(id, users);
    const santa = [...rec.keys()][0]!;
    expect((await w.req(santa, 'POST', `/v1/groups/${id}/messages`, { body: 'x'.repeat(501), as: 'santa' })).status).toBe(400);
    for (let i = 0; i < 20; i++) expect((await w.req(santa, 'POST', `/v1/groups/${id}/messages`, { body: `m${i}`, as: 'santa' })).status).toBe(201);
    const limited = await w.req<{ error: { code: string } }>(santa, 'POST', `/v1/groups/${id}/messages`, { body: 'one too many', as: 'santa' });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    // The window moves on.
    w.env.advance(3_700_000);
    expect((await w.req(santa, 'POST', `/v1/groups/${id}/messages`, { body: 'later', as: 'santa' })).status).toBe(201);
  });

  it('rate-limits join attempts per user', async () => {
    const w = new World(72);
    for (let i = 0; i < 10; i++) expect((await w.req('guesser', 'POST', '/v1/join', { code: `BADCODE${i}XX` })).status).toBe(404);
    const r = await w.req('guesser', 'POST', '/v1/join', { code: 'BADCODE99XX' });
    expect(r.status).toBe(429);
  });

  it('a receiver cannot start a thread, and a nudge is limited to one a day', async () => {
    const w = new World(73);
    const { id, users } = await w.group(5);
    await w.drawIt(id);
    const rec = await w.receivers(id, users);
    const santa = [...rec.keys()][0]!;
    const receiver = rec.get(santa)!;
    expect((await w.req(receiver, 'POST', `/v1/groups/${id}/messages`, { body: 'hi', as: 'receiver' })).status).toBe(409);
    expect((await w.req(santa, 'POST', `/v1/groups/${id}/nudge`)).status).toBe(200);
    expect((await w.req(santa, 'POST', `/v1/groups/${id}/nudge`)).status).toBe(429);
    w.env.advance(86_400_000 + 1000);
    expect((await w.req(santa, 'POST', `/v1/groups/${id}/nudge`)).status).toBe(200);
  });
});
