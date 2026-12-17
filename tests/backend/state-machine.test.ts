import { describe, expect, it } from 'vitest';
import type { GroupDetail, Notice } from '../../src/domain/types';
import { World } from './world';

const state = async (w: World, user: string, id: string) => (await w.req<GroupDetail>(user, 'GET', `/v1/groups/${id}`)).body.state;

describe('group state machine (SDD 4.3)', () => {
  it('walks DRAFT -> OPEN -> WISHLISTS -> DRAWN -> SHOPPING -> DELIVERED', async () => {
    const w = new World(21);
    const created = await w.req<{ id: string; state: string; inviteCode: string }>('org', 'POST', '/v1/groups', {
      name: 'Flow', budgetMin: 100, budgetMax: 900, currency: 'INR', wishlistDeadline: '2026-12-10', drawDate: '2026-12-12', allowReciprocal: false,
    });
    const id = created.body.id;
    expect(created.body.state).toBe('DRAFT');
    expect(await state(w, 'org', id)).toBe('DRAFT');
    await w.req('org', 'POST', `/v1/groups/${id}/invites`, { emails: ['x@example.com'] });
    expect(await state(w, 'org', id)).toBe('OPEN');
    for (const u of ['u1', 'u2', 'u3']) await w.req(u, 'POST', '/v1/join', { code: created.body.inviteCode });
    await w.fillMember('org', id, 3);
    expect(await state(w, 'org', id)).toBe('WISHLISTS');
    for (const u of ['u1', 'u2', 'u3']) await w.fillMember(u, id);
    expect((await w.drawIt(id)).body.ok).toBe(true);
    expect(await state(w, 'org', id)).toBe('DRAWN');

    const rec = await w.receivers(id, ['org', 'u1', 'u2', 'u3']);
    const [santa, receiver] = [...rec.entries()][0]! as [string, string];
    await w.req(santa, 'PUT', `/v1/groups/${id}/purchase`, { purchasedAt: '2026-12-13' });
    expect(await state(w, 'org', id)).toBe('SHOPPING');

    // Everyone buys and every receiver confirms.
    for (const [g] of rec) if (g !== santa) await w.req(g, 'PUT', `/v1/groups/${id}/purchase`, { purchasedAt: '2026-12-13' });
    for (const [, r] of rec) {
      expect(await state(w, 'org', id)).toBe('SHOPPING');
      const c = await w.req(r!, 'POST', `/v1/groups/${id}/gift/received/confirm`);
      expect(c.status).toBe(200);
    }
    expect(await state(w, 'org', id)).toBe('DELIVERED');

    // Thank-you works once, after delivery, and reaches the giver without a name.
    const t1 = await w.req(receiver, 'POST', `/v1/groups/${id}/thank-you`, { body: 'Lovely gift!' });
    expect(t1.status).toBe(200);
    expect((await w.req(receiver, 'POST', `/v1/groups/${id}/thank-you`, { body: 'Again' })).status).toBe(409);
    const notices = await w.req<Notice[]>(santa, 'GET', `/v1/groups/${id}/notices`);
    expect(notices.body.some((n) => n.kind === 'THANK_YOU' && n.text === 'Lovely gift!')).toBe(true);
  });

  it('a draw cannot run twice and a second call changes nothing', async () => {
    const w = new World(22);
    const { id, users } = await w.group(5);
    expect((await w.drawIt(id)).body.ok).toBe(true);
    const before = await w.receivers(id, users);
    const again = await w.drawIt(id);
    expect(again.status).toBe(409);
    expect(await w.receivers(id, users)).toEqual(before);
  });

  it('blocks the draw when someone has fewer than 3 wishlist items, and saves nothing', async () => {
    const w = new World(23);
    const { id, code } = await w.createGroup('org');
    for (const u of ['u1', 'u2']) await w.req(u, 'POST', '/v1/join', { code });
    await w.fillMember('org', id, 3);
    await w.fillMember('u1', id, 3);
    await w.fillMember('u2', id, 0);
    const r = await w.drawIt(id);
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(false);
    expect(r.body.reason).toContain('Person-u2');
    expect(await state(w, 'org', id)).toBe('WISHLISTS');
    expect(w.env.store.forGroup(id).filter((i) => i.SK.startsWith('GIVES#'))).toHaveLength(0);
  });

  it('refuses a draw with fewer than 3 joined members', async () => {
    const w = new World(24);
    const { id, code } = await w.createGroup('org');
    await w.req('u1', 'POST', '/v1/join', { code });
    await w.fillMember('org', id);
    await w.fillMember('u1', id);
    const r = await w.drawIt(id);
    expect(r.body.ok).toBe(false);
    expect(r.body.reason).toMatch(/at least 3/);
  });

  it('saves nothing when the rules leave no valid draw, and names the reason', async () => {
    const w = new World(25);
    const { id, users } = await w.group(3, { allowReciprocal: false });
    // With three people and no reciprocal pairs, forbidding a-b and b-c leaves b nobody.
    const dash = await w.req<{ members: Array<{ userId: string }> }>('org', 'GET', `/v1/groups/${id}/dashboard`);
    const ids = dash.body.members.map((m) => m.userId).sort();
    const [a, b, c] = ids as [string, string, string];
    const off = await w.req('org', 'PUT', `/v1/groups/${id}/offlimits`, { pairs: [[a, b], [b, c]] });
    expect(off.status).toBe(200);
    const r = await w.drawIt(id);
    expect(r.body.ok).toBe(false);
    expect(r.body.reason?.length).toBeGreaterThan(5);
    expect(w.env.store.forGroup(id).filter((i) => i.SK.startsWith('GIVES#'))).toHaveLength(0);
    expect(await state(w, 'org', id)).toBe('WISHLISTS');
    expect(users).toHaveLength(3);
  });

  it('after the draw only dates and notes can change; the group cannot take new members or off-limits pairs', async () => {
    const w = new World(26);
    const { id, code, users } = await w.group(5);
    await w.drawIt(id);
    expect((await w.req('org', 'PATCH', `/v1/groups/${id}`, { name: 'New name' })).status).toBe(409);
    expect((await w.req('org', 'PATCH', `/v1/groups/${id}`, { budgetMax: 99999 })).status).toBe(409);
    const ok = await w.req<{ drawDate: string; notes: string; version: number }>('org', 'PATCH', `/v1/groups/${id}`, { drawDate: '2026-12-30', notes: 'Meet at 6' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ drawDate: '2026-12-30', notes: 'Meet at 6' });
    expect((await w.req('late', 'POST', '/v1/join', { code })).status).toBe(409);
    expect((await w.req('org', 'PUT', `/v1/groups/${id}/offlimits`, { pairs: [] })).status).toBe(409);
    expect((await w.req('u1', 'DELETE', `/v1/groups/${id}/membership`)).status).toBe(409);
    expect(users.length).toBe(5);
  });

  it('before the draw the organiser can edit everything and the version moves on each edit', async () => {
    const w = new World(27);
    const { id } = await w.createGroup('org');
    const a = await w.req<{ version: number; name: string }>('org', 'PATCH', `/v1/groups/${id}`, { name: 'Renamed', budgetMax: 2000 });
    expect(a.body).toMatchObject({ name: 'Renamed' });
    const b = await w.req<{ version: number }>('org', 'PATCH', `/v1/groups/${id}`, { notes: 'n' });
    expect(b.body.version).toBe(a.body.version + 1);
    expect((await w.req('org', 'PATCH', `/v1/groups/${id}`, { budgetMin: 5000 })).status).toBe(400); // above budgetMax
  });

  it('a wishlist change after the draw tells the giver, with no names', async () => {
    const w = new World(28);
    const { id, users } = await w.group(5);
    await w.drawIt(id);
    const rec = await w.receivers(id, users);
    const [santa, receiver] = [...rec.entries()][0]! as [string, string];
    const save = await w.req<{ ok: boolean; overBudget: string[] }>(receiver, 'PUT', `/v1/groups/${id}/wishlist`, {
      items: [{ id: 'w1', title: 'a', price: 9999 }, { id: 'w2', title: 'b', price: 10 }, { id: 'w3', title: 'c' }],
    });
    expect(save.body.overBudget).toEqual(['w1']);
    const n = await w.req<Notice[]>(santa, 'GET', `/v1/groups/${id}/notices`);
    const changed = n.body.filter((x) => x.kind === 'WISHLIST_CHANGED');
    expect(changed).toHaveLength(1);
    expect(changed[0]!.text).not.toMatch(/Person-/);
  });

  it('wishlists need 3 to 10 items', async () => {
    const w = new World(29);
    const { id } = await w.createGroup('org');
    expect((await w.req('org', 'PUT', `/v1/groups/${id}/wishlist`, { items: [{ title: 'a' }, { title: 'b' }] })).status).toBe(400);
    const eleven = Array.from({ length: 11 }, (_, i) => ({ title: `t${i}` }));
    expect((await w.req('org', 'PUT', `/v1/groups/${id}/wishlist`, { items: eleven })).status).toBe(400);
    const ten = Array.from({ length: 10 }, (_, i) => ({ title: `t${i}` }));
    expect((await w.req('org', 'PUT', `/v1/groups/${id}/wishlist`, { items: ten })).status).toBe(200);
    const got = await w.req<Array<{ id: string }>>('org', 'GET', `/v1/groups/${id}/wishlist`);
    expect(got.body).toHaveLength(10);
  });

  it('messages, gifts and nudges are closed before the draw', async () => {
    const w = new World(30);
    const { id } = await w.group(4);
    expect((await w.req('u1', 'POST', `/v1/groups/${id}/messages`, { body: 'hi', as: 'santa' })).status).toBe(409);
    expect((await w.req('u1', 'PUT', `/v1/groups/${id}/purchase`, { purchasedAt: '2026-12-10' })).status).toBe(409);
    expect((await w.req('u1', 'POST', `/v1/groups/${id}/nudge`)).status).toBe(409);
    expect((await w.req<unknown>('u1', 'GET', `/v1/groups/${id}/reveal`)).body).toBeNull();
  });

  it('leaving before the draw removes the member and their wishlist; the organiser cannot leave', async () => {
    const w = new World(31);
    const { id } = await w.group(4);
    expect((await w.req('u1', 'DELETE', `/v1/groups/${id}/membership`)).status).toBe(200);
    expect((await w.req('u1', 'GET', `/v1/groups/${id}`)).status).toBe(403);
    expect(w.env.store.forGroup(id).filter((i) => i.SK.includes('#u1'))).toHaveLength(0);
    expect((await w.req('org', 'DELETE', `/v1/groups/${id}/membership`)).status).toBe(409);
    const list = await w.req<Array<{ id: string }>>('u1', 'GET', '/v1/groups');
    expect(list.body).toHaveLength(0);
  });
});
