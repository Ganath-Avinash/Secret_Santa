// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi, resetMockDb } from '../../src/api/mock';
import { createHttpApi } from '../../src/api/http';
import { DB_KEY } from '../../src/api/mock/db';
import { PERSONAL_LIST_MAX_ITEMS } from '../../src/domain/types';
import { as, newCtx, register } from './helpers';
import type { Ctx } from './helpers';

const items = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `i${i}`, title: `Thing ${i}` }));
const md = (offsetDays: number): string => {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
};

describe('phase A: personal lists', () => {
  let ctx: Ctx;
  beforeEach(async () => {
    resetMockDb();
    ctx = newCtx();
    await register(ctx, 'Pia');
  });

  it('creates, lists, updates and deletes lists with validation', async () => {
    const a = ctx.api;
    const l = await a.saveMyWishlist({ title: ' Mine ', theme: 'general', visibility: 'private', items: items(2) });
    expect(l.title).toBe('Mine');
    expect(l.shareCode).toMatch(/^[A-Z0-9]{8}$/);
    const u = await a.saveMyWishlist({ id: l.id, title: 'Renamed', theme: 'birthday', visibility: 'link', items: items(3) });
    expect(u).toMatchObject({ id: l.id, shareCode: l.shareCode, title: 'Renamed', visibility: 'link' });
    expect(await a.listMyWishlists()).toHaveLength(1);
    await expect(a.saveMyWishlist({ title: '  ', theme: 'general', visibility: 'link', items: [] })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(a.saveMyWishlist({ title: 'x', theme: 'general', visibility: 'link', items: [{ id: 'a', title: ' ' }] })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(a.saveMyWishlist({ title: 'x', theme: 'general', visibility: 'link', items: items(PERSONAL_LIST_MAX_ITEMS + 1) })).rejects.toMatchObject({ code: 'INVALID' });
    await expect(a.saveMyWishlist({ title: 'x', theme: 'general', visibility: 'link', items: items(PERSONAL_LIST_MAX_ITEMS) })).resolves.toBeTruthy();
    await expect(a.saveMyWishlist({ id: 'nope', title: 'x', theme: 'general', visibility: 'link', items: [] })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await a.deleteMyWishlist(l.id);
    expect(await a.listMyWishlists()).toHaveLength(1);
    await expect(a.deleteMyWishlist(l.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('share codes are unique and lists are per user', async () => {
    const codes = new Set<string>();
    for (let i = 0; i < 40; i++) codes.add((await ctx.api.saveMyWishlist({ title: `L${i}`, theme: 'general', visibility: 'link', items: [] })).shareCode);
    expect(codes.size).toBe(40);
    await register(ctx, 'Quin');
    expect(await ctx.api.listMyWishlists()).toEqual([]);
    const mine = await (async () => { await as(ctx, 'Pia'); return ctx.api.listMyWishlists(); })();
    await as(ctx, 'Quin');
    await expect(ctx.api.saveMyWishlist({ id: mine[0].id, title: 'hijack', theme: 'general', visibility: 'link', items: [] })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(ctx.api.deleteMyWishlist(mine[0].id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('requires sign-in for owner methods', async () => {
    await ctx.api.signOut();
    await expect(ctx.api.listMyWishlists()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(ctx.api.followWishlist('DEMOLIST1')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(ctx.api.listFollowing()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});

describe('phase A: sharing and privacy', () => {
  let ctx: Ctx;
  beforeEach(async () => {
    resetMockDb();
    ctx = newCtx();
    await register(ctx, 'Pia');
  });

  it('demo seed: DEMOLIST1 is viewable without sign-in', async () => {
    await ctx.api.signOut();
    const v = await ctx.api.viewSharedWishlist('DEMOLIST1');
    expect(v).toMatchObject({ ownerName: 'Asha Menon', following: false, list: { title: 'Birthday', theme: 'birthday', shareCode: 'DEMOLIST1' } });
    expect(v.list.items.length).toBeGreaterThan(0);
    expect(JSON.stringify(v)).not.toContain('u_demo_asha');
  });

  it('a private list is never retrievable by code, even for its owner or after flipping', async () => {
    const l = await ctx.api.saveMyWishlist({ title: 'Secret', theme: 'general', visibility: 'private', items: items(1) });
    await expect(ctx.api.viewSharedWishlist(l.shareCode)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await ctx.api.signOut();
    await expect(ctx.api.viewSharedWishlist(l.shareCode)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await register(ctx, 'Quin');
    await expect(ctx.api.viewSharedWishlist(l.shareCode)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(ctx.api.followWishlist(l.shareCode)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(ctx.api.viewSharedWishlist('ZZZZZZZZ')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // Followers lose access when the owner makes the list private again.
    await as(ctx, 'Pia');
    const pub = await ctx.api.saveMyWishlist({ id: l.id, title: 'Secret', theme: 'general', visibility: 'link', items: items(1) });
    await as(ctx, 'Quin');
    await ctx.api.followWishlist(pub.shareCode);
    expect(await ctx.api.listFollowing()).toHaveLength(1);
    await as(ctx, 'Pia');
    await ctx.api.saveMyWishlist({ id: l.id, title: 'Secret', theme: 'general', visibility: 'private', items: items(1) });
    await as(ctx, 'Quin');
    expect(await ctx.api.listFollowing()).toEqual([]);
    await expect(ctx.api.getFollowedWishlist(l.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('follow is idempotent, rejects own list, and unfollow works', async () => {
    const own = await ctx.api.saveMyWishlist({ title: 'Own', theme: 'general', visibility: 'link', items: [] });
    await expect(ctx.api.followWishlist(own.shareCode)).rejects.toMatchObject({ code: 'INVALID' });
    await ctx.api.followWishlist('DEMOLIST1');
    await ctx.api.followWishlist('DEMOLIST1');
    const f = await ctx.api.listFollowing();
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ ownerName: 'Asha Menon', ownerBirthday: '12-28', title: 'Birthday', theme: 'birthday', shareCode: 'DEMOLIST1', itemCount: 3 });
    expect((await ctx.api.viewSharedWishlist('DEMOLIST1')).following).toBe(true);
    const got = await ctx.api.getFollowedWishlist(f[0].id);
    expect(got.ownerName).toBe('Asha Menon');
    expect(got.following).toBe(true);
    await ctx.api.unfollowWishlist(f[0].id);
    await ctx.api.unfollowWishlist(f[0].id);
    expect(await ctx.api.listFollowing()).toEqual([]);
    await expect(ctx.api.getFollowedWishlist(f[0].id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('deleting a list removes follows; deleting an account removes lists', async () => {
    await register(ctx, 'Quin');
    const l = await ctx.api.saveMyWishlist({ title: 'Q', theme: 'general', visibility: 'link', items: [] });
    await as(ctx, 'Pia');
    await ctx.api.followWishlist(l.shareCode);
    await as(ctx, 'Quin');
    await ctx.api.deleteAccount();
    await as(ctx, 'Pia');
    expect(await ctx.api.listFollowing()).toEqual([]);
    await expect(ctx.api.viewSharedWishlist(l.shareCode)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('phase A: birthdays', () => {
  let ctx: Ctx;
  beforeEach(async () => {
    resetMockDb();
    ctx = newCtx();
    await register(ctx, 'Pia');
  });

  it('validates and stores birthday on the profile', async () => {
    const a = ctx.api;
    expect((await a.updateMe({ name: 'Pia', birthday: '03-14' })).birthday).toBe('03-14');
    expect((await a.getMe()).birthday).toBe('03-14');
    for (const bad of ['02-30', '13-01', '00-10', '3-4', '2000-01-01', 'ab-cd']) {
      await expect(a.updateMe({ name: 'Pia', birthday: bad })).rejects.toMatchObject({ code: 'INVALID' });
    }
    expect((await a.updateMe({ name: 'Pia', birthday: '02-29' })).birthday).toBe('02-29');
    expect((await a.updateMe({ name: 'Pia', birthday: '' })).birthday).toBeUndefined();
    // Omitting birthday leaves it alone.
    await a.updateMe({ name: 'Pia', birthday: '07-01' });
    expect((await a.updateMe({ name: 'Pia2' })).birthday).toBe('07-01');
  });

  it('lists upcoming birthdays of followed owners, sorted, within the window', async () => {
    await register(ctx, 'Soon');
    await ctx.api.updateMe({ name: 'Soon', birthday: md(5) });
    const soon = await ctx.api.saveMyWishlist({ title: 'Soon list', theme: 'birthday', visibility: 'link', items: [] });
    await register(ctx, 'Later');
    await ctx.api.updateMe({ name: 'Later', birthday: md(45) });
    const later = await ctx.api.saveMyWishlist({ title: 'Later list', theme: 'birthday', visibility: 'link', items: [] });
    await register(ctx, 'Nobday');
    await ctx.api.saveMyWishlist({ title: 'None', theme: 'general', visibility: 'link', items: [] });
    await as(ctx, 'Pia');
    await ctx.api.followWishlist(soon.shareCode);
    await ctx.api.followWishlist(later.shareCode);
    await ctx.api.followWishlist('DEMOLIST1'); // Asha, 12-28
    const def = await ctx.api.upcomingBirthdays();
    expect(def.map((b) => b.ownerName)).toContain('Soon');
    expect(def.map((b) => b.ownerName)).not.toContain('Later');
    expect(def.find((b) => b.ownerName === 'Soon')).toMatchObject({ birthday: md(5), daysAway: 5, listId: soon.id });
    const wide = await ctx.api.upcomingBirthdays(60);
    expect(wide.map((b) => b.ownerName)).toContain('Later');
    expect(wide.map((b) => b.daysAway)).toEqual([...wide.map((b) => b.daysAway)].sort((x, y) => x - y));
    expect(await ctx.api.upcomingBirthdays(0)).toEqual([]);
    await expect(ctx.api.upcomingBirthdays(-1)).rejects.toMatchObject({ code: 'INVALID' });
  });

  it('shows a birthday today with daysAway 0', async () => {
    await register(ctx, 'Today');
    await ctx.api.updateMe({ name: 'Today', birthday: md(0) });
    const l = await ctx.api.saveMyWishlist({ title: 'T', theme: 'birthday', visibility: 'link', items: [] });
    await as(ctx, 'Pia');
    await ctx.api.followWishlist(l.shareCode);
    expect((await ctx.api.upcomingBirthdays(0))[0]).toMatchObject({ ownerName: 'Today', daysAway: 0 });
  });
});

describe('phase A: gift guides and migration', () => {
  it('returns six labelled guides of 4 to 6 sample products, without sign-in', async () => {
    resetMockDb();
    const guides = await createMockApi().getGiftGuides();
    expect(guides).toHaveLength(6);
    expect(new Set(guides.map((g) => g.id)).size).toBe(6);
    for (const g of guides) {
      expect(g.title && g.blurb).toBeTruthy();
      expect(g.products.length).toBeGreaterThanOrEqual(4);
      expect(g.products.length).toBeLessThanOrEqual(6);
      expect(g.products.every((p) => p.sample === true)).toBe(true);
    }
    expect(guides[0].products.every((p) => p.price <= 500)).toBe(true);
  });

  it('migrates a database saved before phase A', async () => {
    resetMockDb();
    const api = createMockApi();
    await api.signIn('asha@example.com', 'santa-demo-2026');
    const raw = JSON.parse(localStorage.getItem(DB_KEY)!);
    delete raw.lists;
    delete raw.follows;
    localStorage.setItem(DB_KEY, JSON.stringify(raw));
    expect(await api.listMyWishlists()).toEqual([]);
    await api.saveMyWishlist({ title: 'After', theme: 'general', visibility: 'link', items: [] });
    expect(await api.listFollowing()).toEqual([]);
  });
});

describe('phase A: http client routes', () => {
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
    fetchMock.mockReset();
  });
  const signedIn = (): void => sessionStorage.setItem('santa.http.tokens.v1', JSON.stringify({ idToken: token, accessToken: 'a' }));
  const last = (): [string, RequestInit & { headers: Record<string, string> }] => fetchMock.mock.calls.at(-1) as never;

  it('calls the agreed routes', async () => {
    signedIn();
    const api = createHttpApi();
    fetchMock.mockImplementation(async () => ok([]));
    await api.listMyWishlists();
    expect([last()[0], last()[1].method]).toEqual(['https://api.example.test/v1/me/wishlists', 'GET']);
    const input = { title: 'T', theme: 'general' as const, visibility: 'link' as const, items: [] };
    await api.saveMyWishlist(input);
    expect([last()[0], last()[1].method]).toEqual(['https://api.example.test/v1/me/wishlists', 'POST']);
    await api.saveMyWishlist({ ...input, id: 'l 1' });
    expect([last()[0], last()[1].method]).toEqual(['https://api.example.test/v1/me/wishlists/l%201', 'PUT']);
    expect(JSON.parse(last()[1].body as string).id).toBe('l 1');
    fetchMock.mockImplementation(async () => ok(undefined, 204));
    await api.deleteMyWishlist('l1');
    expect([last()[0], last()[1].method]).toEqual(['https://api.example.test/v1/me/wishlists/l1', 'DELETE']);
    await api.followWishlist('CODE1234');
    expect([last()[0], last()[1].method]).toEqual(['https://api.example.test/v1/me/following/CODE1234', 'POST']);
    await api.unfollowWishlist('l1');
    expect([last()[0], last()[1].method]).toEqual(['https://api.example.test/v1/me/following/l1', 'DELETE']);
    fetchMock.mockImplementation(async () => ok([]));
    await api.listFollowing();
    expect(last()[0]).toBe('https://api.example.test/v1/me/following');
    await api.getFollowedWishlist('l1');
    expect(last()[0]).toBe('https://api.example.test/v1/me/following/l1');
    await api.upcomingBirthdays(14);
    expect(last()[0]).toBe('https://api.example.test/v1/me/birthdays?days=14');
    await api.upcomingBirthdays();
    expect(last()[0]).toBe('https://api.example.test/v1/me/birthdays');
    await api.getGiftGuides();
    expect(last()[0]).toBe('https://api.example.test/v1/guides');
  });

  it('views a shared list with or without a token, but follow needs one', async () => {
    const api = createHttpApi();
    fetchMock.mockImplementation(async () => ok({ ownerName: 'A', list: {}, following: false }));
    await api.viewSharedWishlist('ABCD1234');
    expect(last()[0]).toBe('https://api.example.test/v1/shared/ABCD1234');
    expect(last()[1].headers.Authorization).toBeUndefined();
    signedIn();
    await api.viewSharedWishlist('ABCD1234');
    expect(last()[1].headers.Authorization).toBe(token);
    sessionStorage.clear();
    const before = fetchMock.mock.calls.length;
    await expect(createHttpApi().followWishlist('ABCD1234')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(fetchMock.mock.calls.length).toBe(before);
  });
});
