import { describe, expect, it } from 'vitest';
import type { ActivityItem, Group, SantaReveal, TurnOrder } from '../../src/domain/types';
import { NAME, World } from './world';

const G = (id: string) => `/v1/groups/${id}`;
const setState = (w: World, id: string, state: string) => w.env.store.update({ PK: `GROUP#${id}`, SK: 'META' }, { set: { state } });
const activity = async (w: World, id: string, as = 'org') => (await w.req<ActivityItem[]>(as, 'GET', `${G(id)}/activity`)).body;

describe('group settings', () => {
  it('stores exchangeType, revealAfterExchange and stealLimit, with defaults and validation', async () => {
    const w = new World(70);
    const def = await w.req<Group>('org', 'POST', '/v1/groups', { name: 'D', budgetMin: 1, budgetMax: 2, currency: 'INR', wishlistDeadline: '2026-12-01', drawDate: '2026-12-02', allowReciprocal: true });
    expect(def.body).toMatchObject({ exchangeType: 'secret-santa', revealAfterExchange: false });
    expect(def.body.stealLimit).toBeUndefined();
    const { id } = await w.createGroup('org', { exchangeType: 'white-elephant', revealAfterExchange: true, stealLimit: 2 });
    expect((await w.req<Group>('org', 'GET', G(id))).body).toMatchObject({ exchangeType: 'white-elephant', revealAfterExchange: true, stealLimit: 2 });
    for (const bad of [{ exchangeType: 'raffle' }, { revealAfterExchange: 'yes' }, { stealLimit: 0 }, { stealLimit: 1.5 }, { stealLimit: 99 }])
      expect((await w.createGroup('org', bad).catch((e: Error) => e.message)).toString(), JSON.stringify(bad)).toContain('createGroup failed');
  });

  it('is editable by the organiser before the draw only', async () => {
    const w = new World(71);
    const { id, users } = await w.group(4);
    expect((await w.req('u1', 'PATCH', G(id), { revealAfterExchange: true })).status).toBe(403);
    const ok = await w.req<Group>('org', 'PATCH', G(id), { exchangeType: 'white-elephant', stealLimit: 4, revealAfterExchange: true });
    expect(ok.body).toMatchObject({ exchangeType: 'white-elephant', stealLimit: 4, revealAfterExchange: true });
    expect((await w.req('org', 'PATCH', G(id), { stealLimit: 0 })).status).toBe(400);
    expect((await w.req('org', 'POST', `${G(id)}/turn-order`)).status).toBe(201);
    expect((await w.req('org', 'PATCH', G(id), { stealLimit: 5 })).status).toBe(409);
    expect((await w.req('org', 'PATCH', G(id), { exchangeType: 'secret-santa' })).status).toBe(409);
    expect((await w.req('org', 'PATCH', G(id), { notes: 'bring snacks' })).status).toBe(200);
    expect(users).toHaveLength(4);
  });

  it('a white elephant group cannot be drawn', async () => {
    const w = new World(72);
    const { id } = await w.group(4, { exchangeType: 'white-elephant' });
    const r = await w.drawIt(id);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ error: { code: 'INVALID' } });
    expect((await w.req<Group>('org', 'GET', G(id))).body.state).not.toBe('DRAWN');
  });
});

describe('turn order', () => {
  it('is set once by the organiser, needs 3 active members, moves to DRAWN, and members see names and their own position', async () => {
    const w = new World(73);
    const { id, users } = await w.group(4, { exchangeType: 'white-elephant' });
    expect((await w.req<TurnOrder>('u1', 'GET', `${G(id)}/turn-order`)).body).toMatchObject({ set: false, order: [], stealLimit: 3 });
    expect((await w.req('u1', 'POST', `${G(id)}/turn-order`)).status).toBe(403);
    const r = await w.req<TurnOrder>('org', 'POST', `${G(id)}/turn-order`);
    expect(r.status).toBe(201);
    expect(r.body.order.map((e) => e.position)).toEqual([1, 2, 3, 4]);
    expect(r.body.order.map((e) => e.userId).sort()).toEqual([...users].sort());
    expect((await w.req<Group>('org', 'GET', G(id))).body.state).toBe('DRAWN');
    expect((await w.req('org', 'POST', `${G(id)}/turn-order`)).status).toBe(409);
    for (const u of users) {
      const t = (await w.req<TurnOrder>(u, 'GET', `${G(id)}/turn-order`)).body;
      expect(t.set).toBe(true);
      expect(t.order.find((e) => e.userId === u)!.position).toBe(t.myPosition);
      expect(t.order.map((e) => e.userId)).toEqual(r.body.order.map((e) => e.userId));
      expect(JSON.stringify(t)).not.toMatch(/address|Secret Street|phone/i);
    }
    expect((await w.req('stranger', 'GET', `${G(id)}/turn-order`)).status).toBe(403);
    // Joining is closed after the turn order, as after a draw.
    expect((await w.req('late', 'POST', '/v1/join', { code: (await w.req<{ inviteCode: string }>('org', 'GET', G(id))).body.inviteCode })).status).toBe(409);
  });

  it('refuses fewer than 3 active members and non white-elephant groups', async () => {
    const w = new World(74);
    const small = await w.group(2, { exchangeType: 'white-elephant' });
    expect((await w.req('org', 'POST', `${G(small.id)}/turn-order`)).status).toBe(409);
    const santa = await w.group(4);
    expect((await w.req('org', 'POST', `${G(santa.id)}/turn-order`)).status).toBe(400);
    expect((await w.req('u1', 'GET', `${G(santa.id)}/turn-order`)).status).toBe(400);
  });

  it('two simultaneous requests produce one order', async () => {
    const w = new World(75);
    const { id } = await w.group(5, { exchangeType: 'white-elephant' });
    const [a, b] = await Promise.all([w.req('org', 'POST', `${G(id)}/turn-order`), w.req('org', 'POST', `${G(id)}/turn-order`)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const stored = (await w.req<TurnOrder>('u1', 'GET', `${G(id)}/turn-order`)).body;
    expect((await activity(w, id)).filter((x) => x.kind === 'turn_order_set')).toHaveLength(1);
    expect(stored.order).toHaveLength(5);
  });
});

describe('activity feed and announcements', () => {
  it('records joins, first wishlist, draw, announcement and close; members only', async () => {
    const w = new World(76);
    const { id } = await w.group(4);
    expect((await w.req('stranger', 'GET', `${G(id)}/activity`)).status).toBe(403);
    await w.req('u1', 'PUT', `${G(id)}/wishlist`, { items: [{ title: 'a' }, { title: 'b' }, { title: 'c' }] }); // second save: no new item
    expect((await w.drawIt(id)).body).toMatchObject({ ok: true });
    expect((await w.req('org', 'POST', `${G(id)}/announcements`, { text: 'Party on Friday' })).status).toBe(201);
    expect((await w.req('org', 'POST', `${G(id)}/close`)).status).toBe(200);
    const items = await activity(w, id, 'u2');
    const kinds = items.map((i) => i.kind);
    expect(kinds.filter((k) => k === 'joined')).toHaveLength(3);
    expect(kinds.filter((k) => k === 'wishlist_ready')).toHaveLength(4);
    for (const k of ['draw_done', 'announcement', 'group_closed']) expect(kinds).toContain(k);
    expect(items[0]!.kind).toBe('group_closed'); // newest first
    expect(items.find((i) => i.kind === 'announcement')!.text).toBe('Party on Friday');
    const stored = w.env.store.dump();
    expect(stored).toContain('ACTIVITY#');
  });

  it('only the organiser posts, 1 to 280 plain characters', async () => {
    const w = new World(77);
    const { id } = await w.group(3);
    const post = (u: string, text: unknown) => w.req(u, 'POST', `${G(id)}/announcements`, { text });
    expect((await post('u1', 'hi')).status).toBe(403);
    expect((await post('stranger', 'hi')).status).toBe(403);
    expect((await post('org', '')).status).toBe(400);
    expect((await post('org', '   ')).status).toBe(400);
    expect((await post('org', 5)).status).toBe(400);
    expect((await post('org', 'x'.repeat(281))).status).toBe(400);
    expect((await post('org', '<b>hi</b>')).status).toBe(400);
    expect((await post('org', '<script>alert(1)</script>')).status).toBe(400);
    expect((await post('org', 'x'.repeat(280))).status).toBe(201);
    expect((await post('org', 'a')).status).toBe(201);
  });

  it('never holds assignment info: no draw ids, receiver or giver names, or match words, even after repair, reveal and gifts', async () => {
    const w = new World(78);
    const { id, users } = await w.group(5);
    await w.drawIt(id);
    const rec = await w.receivers(id, users);
    const santa = users[1]!;
    await w.req(santa, 'PUT', `${G(id)}/purchase`, { purchasedAt: '2026-12-10' });
    await w.req(users[2]!, 'POST', `${G(id)}/leave-after-draw`);
    await w.req('org', 'POST', `${G(id)}/announcements`, { text: 'Remember the budget' });
    for (const u of users) {
      const feed = await w.req<ActivityItem[]>(u, 'GET', `${G(id)}/activity`);
      if (u === users[2]) continue; // withdrawn: no access
      expect(feed.status).toBe(200);
      const text = feed.body.map((i) => `${i.kind} ${i.text}`).join('\n');
      expect(Object.keys(feed.body[0]!).sort()).toEqual(['at', 'id', 'kind', 'text']);
      expect(text).not.toMatch(/\b(giver|receiver|santa for|buying for|matched|assigned|draws?\s+(you|him|her))\b/i);
      // The receiver of any one person is never tied to that person in the feed.
      for (const [giver, receiver] of rec) {
        for (const line of text.split('\n')) {
          if (line.includes(NAME(giver)) && line.includes(NAME(receiver ?? ''))) throw new Error(`activity pairs ${giver} with ${receiver}`);
        }
      }
      expect(feed.raw).not.toMatch(/GIVES|GETSFROM|threadId/);
    }
    // The stored items carry no encrypted assignment either.
    const stored = [...(await w.env.store.query(`GROUP#${id}`, { skPrefix: 'ACTIVITY#' }))];
    for (const s of stored) expect(Object.keys(s).sort().filter((k) => !['PK', 'SK', 'id', 'at', 'kind', 'text', 'userId'].includes(k))).toEqual([]);
  });

  it('deleting an account removes the activity that names that person', async () => {
    const w = new World(79);
    const { id } = await w.group(4);
    expect((await activity(w, id)).some((i) => i.text.includes(NAME('u1')))).toBe(true);
    await w.req('u1', 'DELETE', '/v1/me');
    expect(w.env.store.dump()).not.toContain(NAME('u1'));
  });
});

describe('santa reveal after the exchange', () => {
  const setup = async (seed: number, over: Record<string, unknown> = {}) => {
    const w = new World(seed);
    const { id, users } = await w.group(5, over);
    await w.drawIt(id);
    const rec = await w.receivers(id, users);
    const santaOf = (u: string) => [...rec.entries()].find(([, r]) => r === u)![0];
    return { w, id, users, santaOf };
  };
  const reveal = (w: World, u: string, id: string) => w.req<SantaReveal>(u, 'GET', `${G(id)}/santa-reveal`);
  const decrypts = (w: World) => w.env.crypto.calls.filter((c) => c.op === 'decrypt').length;

  it('never decrypts before the exchange ends, whatever the settings', async () => {
    const { w, id, users } = await setup(80, { revealAfterExchange: true });
    for (const state of ['DRAWN', 'SHOPPING']) {
      await setState(w, id, state);
      const before = decrypts(w);
      for (const u of users) expect((await reveal(w, u, id)).body).toEqual({ santaName: null });
      expect(decrypts(w), state).toBe(before);
    }
    // Not allowed by the organiser: nothing is decrypted even when delivered.
    const off = await setup(81, { revealAfterExchange: false });
    await setState(off.w, off.id, 'DELIVERED');
    const before = decrypts(off.w);
    for (const u of off.users) expect((await reveal(off.w, u, off.id)).body).toEqual({ santaName: null });
    expect(decrypts(off.w)).toBe(before);
  });

  it('after DELIVERED or CLOSED, with permission, each member learns only their own Santa', async () => {
    const { w, id, users, santaOf } = await setup(82, { revealAfterExchange: true });
    for (const state of ['DELIVERED', 'CLOSED']) {
      await setState(w, id, state);
      for (const u of users) {
        const r = await reveal(w, u, id);
        expect(r.status).toBe(200);
        expect(r.body).toEqual({ santaName: NAME(santaOf(u)) });
        expect(r.raw).not.toMatch(/Secret Street|userId|receiver/i);
      }
    }
    expect((await reveal(w, 'stranger', id)).status).toBe(403);
    // The only decryptions used the caller's own context.
    const last = w.env.crypto.calls.filter((c) => c.op === 'decrypt').slice(-users.length);
    expect(new Set(last.map((c) => c.ctx.userId))).toEqual(new Set(users));
  });

  it('is empty for white elephant groups and members with no Santa', async () => {
    const w = new World(83);
    const { id } = await w.group(4, { exchangeType: 'white-elephant', revealAfterExchange: true });
    await setState(w, id, 'DELIVERED');
    const before = decrypts(w);
    expect((await reveal(w, 'u1', id)).body).toEqual({ santaName: null });
    expect(decrypts(w)).toBe(before);
  });
});
