import { describe, expect, it } from 'vitest';
import type { FollowedWishlist, GiftGuide, PersonalWishlist, Profile, SharedWishlistView, UpcomingBirthday } from '../../src/domain/types';
import { daysUntilBirthday } from '../../amplify/functions/shared/birthday';
import { World } from './world';

const body = (title = 'My list', over: Record<string, unknown> = {}) => ({
  title, theme: 'birthday', visibility: 'link', items: [{ id: 'a', title: 'Book', price: 300 }, { title: 'Mug' }], ...over,
});
const mk = async (w: World, u: string, over: Record<string, unknown> = {}) => (await w.req<PersonalWishlist>(u, 'POST', '/v1/me/wishlists', body('L', over))).body;

describe('personal wish lists', () => {
  it('creates, lists, updates and deletes; ownership is enforced', async () => {
    const w = new World(1);
    const r = await w.req<PersonalWishlist>('alice', 'POST', '/v1/me/wishlists', body());
    expect(r.status).toBe(201);
    const l = r.body;
    expect(l.shareCode).toMatch(/^[A-Z0-9]{4,32}$/);
    expect(l.items).toHaveLength(2);
    expect((await w.req<PersonalWishlist[]>('alice', 'GET', '/v1/me/wishlists')).body).toHaveLength(1);
    expect((await w.req<PersonalWishlist[]>('bob', 'GET', '/v1/me/wishlists')).body).toHaveLength(0);
    // Bob cannot update or delete Alice's list.
    expect((await w.req('bob', 'PUT', `/v1/me/wishlists/${l.id}`, body('X'))).status).toBe(404);
    expect((await w.req('bob', 'DELETE', `/v1/me/wishlists/${l.id}`)).status).toBe(404);
    const u = await w.req<PersonalWishlist>('alice', 'PUT', `/v1/me/wishlists/${l.id}`, body('Renamed', { visibility: 'private' }));
    expect(u.status).toBe(200);
    expect(u.body.title).toBe('Renamed');
    expect(u.body.shareCode).toBe(l.shareCode);
    expect((await w.req('alice', 'DELETE', `/v1/me/wishlists/${l.id}`)).status).toBe(200);
    expect((await w.req('alice', 'DELETE', `/v1/me/wishlists/${l.id}`)).status).toBe(404);
    expect((await w.req('anon', 'GET', `/v1/shared/${l.shareCode}`)).status).toBe(404);
  });

  it('validates input and the 50 item limit', async () => {
    const w = new World(2);
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `i${i}` }));
    expect((await w.req('alice', 'POST', '/v1/me/wishlists', body('ok', { items: many(50) }))).status).toBe(201);
    for (const bad of [{ items: many(51) }, { title: '' }, { theme: 'nope' }, { visibility: 'public' }, { items: 'x' }])
      expect((await w.req('alice', 'POST', '/v1/me/wishlists', body('t', bad))).status, JSON.stringify(bad)).toBe(400);
    expect((await w.req('alice', 'PUT', '/v1/me/wishlists/zzz', body())).status).toBe(404);
  });

  it('share codes are unique even when the generator repeats', async () => {
    const w = new World(3);
    const a = await mk(w, 'alice');
    let first = true;
    const orig = w.env.deps.inviteCode;
    w.env.deps.inviteCode = () => (first ? ((first = false), a.shareCode) : orig());
    const b = await mk(w, 'bob');
    expect(b.shareCode).not.toBe(a.shareCode);
  });
});

describe('public shared view', () => {
  it('shows only a link list, leaks no email or ids, and never reads identity', async () => {
    const w = new World(4);
    await w.req('alice', 'PUT', '/v1/me', { name: 'Alice A' });
    const pub = await mk(w, 'alice');
    const priv = await mk(w, 'alice', { visibility: 'private' });
    const r = await w.req<SharedWishlistView>(null, 'GET', `/v1/shared/${pub.shareCode}`);
    expect(r.status).toBe(200);
    expect(r.body.ownerName).toBe('Alice A');
    expect(r.body.following).toBe(false);
    expect(Object.keys(r.body.list).sort()).toEqual(['id', 'items', 'shareCode', 'theme', 'title']);
    expect(r.raw).not.toContain('alice@example.com');
    expect(r.raw).not.toContain('"alice"');
    expect(r.raw).not.toMatch(/ownerId|email|visibility/);
    // Private and unknown look the same.
    const p1 = await w.req(null, 'GET', `/v1/shared/${priv.shareCode}`);
    const p2 = await w.req(null, 'GET', '/v1/shared/NOSUCHCODE');
    expect(p1.status).toBe(404);
    expect(p1.raw).toBe(p2.raw);
    expect((await w.req('bob', 'GET', `/v1/me/shared/${priv.shareCode}`)).status).toBe(404);
    // Flipping to private hides it again.
    await w.req('alice', 'PUT', `/v1/me/wishlists/${pub.id}`, body('x', { visibility: 'private' }));
    expect((await w.req(null, 'GET', `/v1/shared/${pub.shareCode}`)).status).toBe(404);
  });
});

describe('following', () => {
  it('follow and unfollow are idempotent; the signed-in view reports following', async () => {
    const w = new World(5);
    const l = await mk(w, 'alice');
    expect((await w.req<SharedWishlistView>('bob', 'GET', `/v1/me/shared/${l.shareCode}`)).body.following).toBe(false);
    for (let i = 0; i < 2; i++) expect((await w.req('bob', 'POST', `/v1/me/following/${l.shareCode}`)).status).toBe(200);
    expect((await w.req<SharedWishlistView>('bob', 'GET', `/v1/me/shared/${l.shareCode}`)).body.following).toBe(true);
    expect((await w.req<SharedWishlistView>(null, 'GET', `/v1/shared/${l.shareCode}`)).body.following).toBe(false);
    const list = (await w.req<FollowedWishlist[]>('bob', 'GET', '/v1/me/following')).body;
    expect(list).toHaveLength(1);
    expect(list[0]!.itemCount).toBe(2);
    expect((await w.req<SharedWishlistView>('bob', 'GET', `/v1/me/following/${l.id}`)).body.following).toBe(true);
    expect((await w.req('carol', 'GET', `/v1/me/following/${l.id}`)).status).toBe(404);
    for (let i = 0; i < 2; i++) expect((await w.req('bob', 'DELETE', `/v1/me/following/${l.id}`)).status).toBe(200);
    expect((await w.req<FollowedWishlist[]>('bob', 'GET', '/v1/me/following')).body).toHaveLength(0);
  });

  it('cannot follow private, unknown or own lists; a list made private vanishes from followers', async () => {
    const w = new World(6);
    const pub = await mk(w, 'alice');
    const priv = await mk(w, 'alice', { visibility: 'private' });
    expect((await w.req('bob', 'POST', `/v1/me/following/${priv.shareCode}`)).status).toBe(404);
    expect((await w.req('alice', 'POST', `/v1/me/following/${pub.shareCode}`)).status).toBe(400);
    await w.req('bob', 'POST', `/v1/me/following/${pub.shareCode}`);
    await w.req('alice', 'PUT', `/v1/me/wishlists/${pub.id}`, body('x', { visibility: 'private' }));
    expect((await w.req<FollowedWishlist[]>('bob', 'GET', '/v1/me/following')).body).toHaveLength(0);
    expect((await w.req('bob', 'GET', `/v1/me/following/${pub.id}`)).status).toBe(404);
  });

  it('deleting the account frees share codes', async () => {
    const w = new World(7);
    const l = await mk(w, 'alice');
    expect((await w.req('alice', 'DELETE', '/v1/me')).status).toBe(200);
    expect((await w.req(null, 'GET', `/v1/shared/${l.shareCode}`)).status).toBe(404);
  });
});

describe('birthdays', () => {
  const d = (s: string) => new Date(`${s}T10:00:00Z`);
  it('computes days, including leap day', () => {
    expect(daysUntilBirthday('12-17', d('2026-12-17'))).toBe(0);
    expect(daysUntilBirthday('12-25', d('2026-12-17'))).toBe(8);
    expect(daysUntilBirthday('01-01', d('2026-12-17'))).toBe(15);
    expect(daysUntilBirthday('02-29', d('2027-01-01'))).toBe(58); // kept on 02-28 in 2027
    expect(daysUntilBirthday('02-29', d('2028-01-01'))).toBe(59); // real leap day
  });
  it('rolls over to the next year', () => {
    expect(daysUntilBirthday('02-28', d('2026-03-01'))).toBe(364);
    expect(daysUntilBirthday('02-29', d('2027-03-01'))).toBe(365); // next is 2028-02-29
  });

  it('validates birthday on the profile and lists followed birthdays in order', async () => {
    const w = new World(8); // fake clock: 2026-12-01
    for (const bad of ['13-01', '02-30', '2-3', 'x', '04-31']) expect((await w.req('a1', 'PUT', '/v1/me', { name: 'A', birthday: bad })).status, bad).toBe(400);
    expect((await w.req<Profile>('a1', 'PUT', '/v1/me', { name: 'Ann', birthday: '12-10' })).body.birthday).toBe('12-10');
    await w.req('a2', 'PUT', '/v1/me', { name: 'Ben', birthday: '12-05' });
    await w.req('a3', 'PUT', '/v1/me', { name: 'Cy', birthday: '02-29' });
    await w.req('a4', 'PUT', '/v1/me', { name: 'Di' });
    for (const u of ['a1', 'a2', 'a3', 'a4']) {
      const l = await mk(w, u);
      await w.req('me', 'POST', `/v1/me/following/${l.shareCode}`);
    }
    const r = await w.req<UpcomingBirthday[]>('me', 'GET', '/v1/me/birthdays');
    expect(r.body.map((b) => [b.ownerName, b.daysAway])).toEqual([['Ben', 4], ['Ann', 9]]);
    expect((await w.req<UpcomingBirthday[]>('me', 'GET', '/v1/me/birthdays', undefined, { days: '100' })).body.map((b) => b.ownerName)).toEqual(['Ben', 'Ann', 'Cy']);
    expect((await w.req('me', 'GET', '/v1/me/birthdays', undefined, { days: '-1' })).status).toBe(400);
    expect((await w.req<Profile>('a1', 'PUT', '/v1/me', { name: 'Ann' })).body.birthday).toBe('12-10');
    expect((await w.req<Profile>('a1', 'PUT', '/v1/me', { name: 'Ann', birthday: null })).body.birthday).toBeUndefined();
  });
});

describe('gift guides', () => {
  it('returns sample guides', async () => {
    const w = new World(9);
    const r = await w.req<GiftGuide[]>('u', 'GET', '/v1/guides');
    expect(r.body.length).toBeGreaterThan(0);
    expect(r.body.every((g) => g.products.every((p) => p.sample))).toBe(true);
    expect((await w.req(null, 'GET', '/v1/guides')).status).toBe(401);
  });
});
