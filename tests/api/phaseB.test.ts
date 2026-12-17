// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetMockDb } from '../../src/api/mock';
import { createHttpApi } from '../../src/api/http';
import { DB_KEY } from '../../src/api/mock/db';
import { as, newCtx, register, setupGroup } from './helpers';
import type { Ctx } from './helpers';
import type { CreateGroupInput } from '../../src/api/contract';

const base: CreateGroupInput = {
  name: 'Swap', budgetMin: 500, budgetMax: 1500, currency: 'INR', wishlistDeadline: '2026-12-18', drawDate: '2026-12-20',
  allowReciprocal: false, organiserParticipates: true,
};

async function weGroup(ctx: Ctx, members: string[], extra: Partial<CreateGroupInput> = {}) {
  await register(ctx, 'Olga');
  const g = await ctx.api.createGroup({ ...base, exchangeType: 'white-elephant', ...extra });
  for (const n of members) {
    await register(ctx, n);
    await ctx.api.joinByCode(g.inviteCode);
  }
  await as(ctx, 'Olga');
  return g;
}

describe('phase B: exchange types', () => {
  let ctx: Ctx;
  beforeEach(() => {
    resetMockDb();
    ctx = newCtx();
  });

  it('stores exchange settings with defaults and validates them', async () => {
    await register(ctx, 'Olga');
    const d = await ctx.api.createGroup(base);
    expect(d).toMatchObject({ exchangeType: 'secret-santa', revealAfterExchange: false });
    expect(d.stealLimit).toBeUndefined();
    const w = await ctx.api.createGroup({ ...base, exchangeType: 'white-elephant' });
    expect(w).toMatchObject({ exchangeType: 'white-elephant', stealLimit: 3 });
    const w5 = await ctx.api.createGroup({ ...base, exchangeType: 'white-elephant', stealLimit: 5, revealAfterExchange: true });
    expect(w5).toMatchObject({ stealLimit: 5, revealAfterExchange: true });
    for (const bad of [0, 6, 2.5]) {
      await expect(ctx.api.createGroup({ ...base, exchangeType: 'white-elephant', stealLimit: bad })).rejects.toMatchObject({ code: 'INVALID' });
    }
    await expect(ctx.api.createGroup({ ...base, exchangeType: 'bingo' as never })).rejects.toMatchObject({ code: 'INVALID' });
    expect((await ctx.api.getGroup(w5.id)).exchangeType).toBe('white-elephant');
  });

  it('white elephant: no draw, turn order once, organiser only, 3+ members', async () => {
    const g = await weGroup(ctx, ['Ben']);
    await expect(ctx.api.runDraw(g.id)).rejects.toMatchObject({ code: 'INVALID', message: 'This exchange has no private matches. Set the turn order instead.' });
    await expect(ctx.api.setTurnOrder(g.id)).rejects.toMatchObject({ code: 'INVALID' });
    await register(ctx, 'Cy');
    await ctx.api.joinByCode(g.inviteCode);
    await expect(ctx.api.setTurnOrder(g.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await ctx.api.getTurnOrder(g.id)).toMatchObject({ set: false, order: [], stealLimit: 3 });
    await as(ctx, 'Olga');
    const t = await ctx.api.setTurnOrder(g.id);
    expect(t.set).toBe(true);
    expect(t.order.map((e) => e.position)).toEqual([1, 2, 3]);
    expect(t.order.map((e) => e.displayName).sort()).toEqual(['Ben', 'Cy', 'Olga']);
    expect(JSON.stringify(t)).not.toMatch(/address/i);
    expect(t.myPosition).toBe(t.order.find((e) => e.userId === ctx.ids.Olga)!.position);
    expect((await ctx.api.getGroup(g.id)).state).toBe('DRAWN');
    await expect(ctx.api.setTurnOrder(g.id)).rejects.toMatchObject({ code: 'CONFLICT' });
    await as(ctx, 'Ben');
    const seen = await ctx.api.getTurnOrder(g.id);
    expect(seen.order).toEqual(t.order);
    expect(seen.myPosition).toBe(t.order.find((e) => e.userId === ctx.ids.Ben)!.position);
    expect(await ctx.api.getReveal(g.id)).toBeNull();
    expect((await ctx.api.listNotices(g.id)).some((n) => /turn order/i.test(n.text))).toBe(true);
  });

  it('turn order needs three active members and is shuffled', async () => {
    const g = await weGroup(ctx, ['Ben']);
    await expect(ctx.api.setTurnOrder(g.id)).rejects.toMatchObject({ code: 'INVALID' });
    const firsts = new Set<string>();
    for (let i = 0; i < 12; i++) {
      resetMockDb();
      const c = newCtx();
      const gg = await weGroup(c, ['Ben', 'Cy', 'Dev']);
      firsts.add((await c.api.setTurnOrder(gg.id)).order[0]!.displayName);
    }
    expect(firsts.size).toBeGreaterThan(1);
  });

  it('turn order calls are refused for secret santa groups', async () => {
    const id = await setupGroup(ctx, ['Ben', 'Cy']);
    await expect(ctx.api.setTurnOrder(id)).rejects.toMatchObject({ code: 'INVALID' });
    await expect(ctx.api.getTurnOrder(id)).rejects.toMatchObject({ code: 'INVALID' });
  });
});

describe('phase B: activity feed', () => {
  let ctx: Ctx;
  beforeEach(() => {
    resetMockDb();
    ctx = newCtx();
  });

  it('records joins, first wishlist, draw, announcement, close; newest first; members only', async () => {
    const id = await setupGroup(ctx, ['Ben', 'Cy']);
    let feed = await ctx.api.listActivity(id);
    expect(feed.filter((a) => a.kind === 'joined')).toHaveLength(2);
    expect(feed.filter((a) => a.kind === 'wishlist_ready')).toHaveLength(3);
    // saving again does not repeat
    await as(ctx, 'Ben');
    await ctx.api.saveWishlist(id, [1, 2, 3, 4].map((i) => ({ id: `x${i}`, title: `New ${i}` })));
    expect((await ctx.api.listActivity(id)).filter((a) => a.kind === 'wishlist_ready')).toHaveLength(3);
    await expect(ctx.api.postAnnouncement(id, 'Hi')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await as(ctx, 'Olga');
    await ctx.api.postAnnouncement(id, '  Party at 6 <b>pm</b>  ');
    await expect(ctx.api.postAnnouncement(id, '   ')).rejects.toMatchObject({ code: 'INVALID' });
    await expect(ctx.api.postAnnouncement(id, 'x'.repeat(281))).rejects.toMatchObject({ code: 'INVALID' });
    await ctx.api.postAnnouncement(id, 'x'.repeat(280));
    await ctx.api.runDraw(id);
    await ctx.api.closeGroup(id);
    await ctx.api.closeGroup(id);
    feed = await ctx.api.listActivity(id);
    expect(feed[0]!.kind).toBe('group_closed');
    expect(feed.filter((a) => a.kind === 'group_closed')).toHaveLength(1);
    expect(feed[1]!.kind).toBe('draw_done');
    expect(feed.find((a) => a.kind === 'announcement' && a.text.startsWith('Party'))!.text).toBe('Party at 6 <b>pm</b>');
    expect(feed.filter((a) => a.kind === 'draw_done')).toHaveLength(1);
    const times = feed.map((a) => a.at);
    expect([...times].sort().reverse()).toEqual(times);
    await register(ctx, 'Outsider');
    await expect(ctx.api.listActivity(id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('never leaks assignments through the feed', async () => {
    const id = await setupGroup(ctx, ['Ben', 'Cy', 'Dev']);
    await ctx.api.runDraw(id);
    const names = ['Olga', 'Ben', 'Cy', 'Dev'];
    for (const n of names) {
      await as(ctx, n);
      const receiver = (await ctx.api.getReveal(id))!.receiverName;
      const feed = await ctx.api.listActivity(id);
      const draw = feed.find((a) => a.kind === 'draw_done')!;
      expect(names.some((x) => draw.text.includes(x))).toBe(false);
      // no feed line pairs the caller with their receiver
      for (const a of feed) expect(a.text.includes(receiver) && a.text.includes(n)).toBe(false);
      expect(feed.every((a) => !/gives? to|receiver|match/i.test(a.text))).toBe(true);
    }
  });

  it('white elephant feed has turn_order_set without names', async () => {
    const g = await weGroup(ctx, ['Ben', 'Cy']);
    await ctx.api.setTurnOrder(g.id);
    const t = (await ctx.api.listActivity(g.id)).find((a) => a.kind === 'turn_order_set')!;
    expect(['Olga', 'Ben', 'Cy'].some((n) => t.text.includes(n))).toBe(false);
  });
});

describe('phase B: santa reveal', () => {
  let ctx: Ctx;
  beforeEach(() => {
    resetMockDb();
    ctx = newCtx();
  });

  async function drawn(reveal: boolean) {
    await register(ctx, 'Olga');
    const g = await ctx.api.createGroup({ ...base, revealAfterExchange: reveal });
    for (const n of ['Ben', 'Cy']) {
      await register(ctx, n);
      await ctx.api.joinByCode(g.inviteCode);
    }
    for (const n of ['Olga', 'Ben', 'Cy']) {
      await as(ctx, n);
      await ctx.api.saveMembership(g.id, { displayName: n, address: `${n} street` });
      await ctx.api.saveWishlist(g.id, [1, 2, 3].map((i) => ({ id: `${n}${i}`, title: `Item ${i}` })));
    }
    await as(ctx, 'Olga');
    await ctx.api.runDraw(g.id);
    return g.id;
  }

  it('reveals the Santa only after delivery or close, when allowed', async () => {
    const id = await drawn(true);
    for (const n of ['Olga', 'Ben', 'Cy']) {
      await as(ctx, n);
      expect(await ctx.api.getSantaReveal(id)).toEqual({ santaName: null });
    }
    await as(ctx, 'Olga');
    await ctx.api.closeGroup(id);
    const giverOfBen: string[] = [];
    for (const n of ['Olga', 'Ben', 'Cy']) {
      await as(ctx, n);
      const mine = (await ctx.api.getSantaReveal(id)).santaName!;
      expect(['Olga', 'Ben', 'Cy']).toContain(mine);
      expect(mine).not.toBe(n);
      // that person's receiver is me
      await as(ctx, mine);
      expect((await ctx.api.getReveal(id))!.receiverName).toBe(n);
      giverOfBen.push(mine);
    }
  });

  it('reveals on DELIVERED when allowed', async () => {
    const id = await drawn(true);
    const names = ['Olga', 'Ben', 'Cy'];
    for (const n of names) {
      await as(ctx, n);
      await ctx.api.savePurchase(id, { purchasedAt: '2026-12-10' });
    }
    for (const n of names.slice(0, 2)) {
      await as(ctx, n);
      await ctx.api.confirmDelivery(id);
      expect(await ctx.api.getSantaReveal(id)).toEqual({ santaName: null });
    }
    await as(ctx, 'Cy');
    await ctx.api.confirmDelivery(id);
    expect((await ctx.api.getGroup(id)).state).toBe('DELIVERED');
    const name = (await ctx.api.getSantaReveal(id)).santaName;
    expect(name).toMatch(/^(Olga|Ben)$/);
  });

  it('never reveals when the organiser did not allow it', async () => {
    const id = await drawn(false);
    await as(ctx, 'Olga');
    await ctx.api.closeGroup(id);
    for (const n of ['Olga', 'Ben', 'Cy']) {
      await as(ctx, n);
      expect(await ctx.api.getSantaReveal(id)).toEqual({ santaName: null });
    }
  });

  it('is null for white elephant even when closed', async () => {
    const g = await weGroup(ctx, ['Ben', 'Cy'], { revealAfterExchange: true });
    await ctx.api.setTurnOrder(g.id);
    await ctx.api.closeGroup(g.id);
    expect(await ctx.api.getSantaReveal(g.id)).toEqual({ santaName: null });
  });
});

describe('phase B: migration', () => {
  it('upgrades a database saved before phase B', async () => {
    resetMockDb();
    const ctx = newCtx();
    await ctx.api.signIn('asha@example.com', 'santa-demo-2026');
    const raw = JSON.parse(localStorage.getItem(DB_KEY)!);
    for (const r of Object.values<any>(raw.groups)) {
      delete r.activity;
      delete r.group.exchangeType;
      delete r.group.revealAfterExchange;
    }
    localStorage.setItem(DB_KEY, JSON.stringify(raw));
    expect((await ctx.api.getGroup('g_demo_family')).exchangeType).toBe('secret-santa');
    expect(await ctx.api.listActivity('g_demo_family')).toEqual([]);
    await ctx.api.postAnnouncement('g_demo_family', 'Welcome');
    expect(await ctx.api.listActivity('g_demo_family')).toHaveLength(1);
    expect(await ctx.api.getSantaReveal('g_demo_family')).toEqual({ santaName: null });
  });
});

describe('phase B: http client routes', () => {
  const fetchMock = vi.fn();
  const ok = (body: unknown, status = 200): Response => new Response(body === undefined ? null : JSON.stringify(body), { status });
  const b64 = (o: object): string => btoa(JSON.stringify(o)).replace(/=+$/, '');
  const token = `${b64({ alg: 'none' })}.${b64({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600 })}.s`;
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_API_URL', 'https://api.example.test');
    vi.stubEnv('VITE_USER_POOL_ID', 'ap-south-1_X');
    vi.stubEnv('VITE_USER_POOL_CLIENT_ID', 'c');
    sessionStorage.clear();
    sessionStorage.setItem('santa.http.tokens.v1', JSON.stringify({ idToken: token, accessToken: 'a' }));
    fetchMock.mockReset();
  });
  const last = (): [string, RequestInit & { headers: Record<string, string> }] => fetchMock.mock.calls.at(-1) as never;

  it('calls the agreed routes', async () => {
    const api = createHttpApi();
    fetchMock.mockImplementation(async () => ok([]));
    await api.listActivity('g 1');
    expect([last()[0], last()[1].method]).toEqual(['https://api.example.test/v1/groups/g%201/activity', 'GET']);
    fetchMock.mockImplementation(async () => ok(undefined, 204));
    await api.postAnnouncement('g1', 'Hello');
    expect([last()[0], last()[1].method]).toEqual(['https://api.example.test/v1/groups/g1/announcements', 'POST']);
    expect(JSON.parse(last()[1].body as string)).toEqual({ text: 'Hello' });
    fetchMock.mockImplementation(async () => ok({ set: true, order: [], stealLimit: 3 }));
    await api.setTurnOrder('g1');
    expect([last()[0], last()[1].method]).toEqual(['https://api.example.test/v1/groups/g1/turn-order', 'POST']);
    await api.getTurnOrder('g1');
    expect([last()[0], last()[1].method]).toEqual(['https://api.example.test/v1/groups/g1/turn-order', 'GET']);
    fetchMock.mockImplementation(async () => ok({ santaName: null }));
    expect(await api.getSantaReveal('g1')).toEqual({ santaName: null });
    expect([last()[0], last()[1].method]).toEqual(['https://api.example.test/v1/groups/g1/santa-reveal', 'GET']);
  });
});
