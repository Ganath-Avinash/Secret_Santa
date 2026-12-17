import { PERSONAL_LIST_MAX_ITEMS, WISH_THEMES } from '../../../../src/domain/types';
import type { FollowedWishlist, GiftGuide, PersonalWishlist, SharedWishlistView, UpcomingBirthday, WishItem, WishTheme, WishVisibility } from '../../../../src/domain/types';
import { daysUntilBirthday } from '../birthday';
import { conflict, ConditionFailedError, invalid, notFound } from '../errors';
import { keyOf, PREFIX, sharePk, SK, userPk } from '../keys';
import { PHASE_A, RATE } from '../limits';
import { cond, type Deps, type Item, type Request } from '../ports';
import * as v from '../validate';
import { consumeRate } from './common';
import { toWishItem } from './wishlist';

/**
 * Phase A table layout (single table):
 *   USER#<owner> / WISHLIST#<listId>   the list, items embedded (max 50). Holds `shareCode`, `visibility`.
 *   SHARE#<code> / META                { ownerId, listId }. Created with the list by a conditional put, so a code is unique.
 *   USER#<me>    / FOLLOW#<listId>     { ownerId, shareCode, followedAt }
 * A list is readable by others only through its share code and only while visibility is 'link'. A private list, a missing code and a
 * deleted list all answer the same NOT_FOUND, so the route cannot be used to probe. Another user's list id never resolves for the
 * caller: every personal-list key is built from the caller's own id, so ownership is structural (NOT_FOUND, never someone else's data).
 * Public view `GET /v1/shared/{code}` has no authorizer and never reads identity (`following: false`); signed-in clients use
 * `GET /v1/me/shared/{code}`, the same body with `following` computed.
 */
const THEMES = WISH_THEMES.map((t) => t.id) as readonly WishTheme[];
const VISIBILITIES = ['private', 'link'] as const;

const toList = (i: Item): PersonalWishlist => ({
  id: String(i.listId),
  title: String(i.title),
  theme: i.theme as WishTheme,
  visibility: i.visibility as WishVisibility,
  shareCode: String(i.shareCode),
  items: ((i.items as Item[]) ?? []).map((x) => toWishItem({ ...x, itemId: x.id } as Item)),
  updatedAt: String(i.updatedAt),
});

function readInput(deps: Deps, body: unknown) {
  const o = v.asObject(body);
  return {
    title: v.text(o.title, 'title', { max: PHASE_A.titleMax }),
    theme: v.oneOf(o.theme, THEMES, 'theme'),
    visibility: v.oneOf(o.visibility, VISIBILITIES, 'visibility'),
    items: v.wishlist(o.items, deps.newId, { min: 0, max: PERSONAL_LIST_MAX_ITEMS }) as WishItem[],
  };
}

async function myLists(deps: Deps, userId: string): Promise<Item[]> {
  return deps.store.query(userPk(userId), { skPrefix: PREFIX.wishlist });
}

export async function listMyWishlists(deps: Deps, req: Request) {
  const lists = (await myLists(deps, req.userId)).map(toList);
  lists.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
  return { body: lists };
}

export async function createMyWishlist(deps: Deps, req: Request) {
  const input = readInput(deps, req.body);
  await consumeRate(deps, req.userId, 'wishlistSave', RATE.wishlistSave.limit, RATE.wishlistSave.windowSec);
  if ((await myLists(deps, req.userId)).length >= PHASE_A.maxLists) throw conflict(`You can keep up to ${PHASE_A.maxLists} lists.`);
  const listId = deps.newId();
  const now = deps.now().toISOString();
  for (let attempt = 0; attempt < 5; attempt++) {
    const shareCode = deps.inviteCode();
    const item: Item = { ...keyOf(userPk(req.userId), SK.wishlist(listId)), listId, ownerId: req.userId, ...input, shareCode, createdAt: now, updatedAt: now };
    try {
      await deps.store.transact([
        { type: 'put', item, cond: cond.itemAbsent() },
        { type: 'put', item: { ...keyOf(sharePk(shareCode), SK.shareMeta), ownerId: req.userId, listId }, cond: cond.itemAbsent() },
      ]);
      return { status: 201, body: toList(item) };
    } catch (e) {
      if (!(e instanceof ConditionFailedError)) throw e; // code collision: try another code
    }
  }
  throw conflict('Could not create a share link. Try again.');
}

export async function updateMyWishlist(deps: Deps, req: Request) {
  const listId = v.idParam(req.params.id);
  const input = readInput(deps, req.body);
  await consumeRate(deps, req.userId, 'wishlistSave', RATE.wishlistSave.limit, RATE.wishlistSave.windowSec);
  const key = keyOf(userPk(req.userId), SK.wishlist(listId));
  const existing = await deps.store.get(key);
  if (!existing) throw notFound('List not found.');
  const item: Item = { ...existing, ...input, updatedAt: deps.now().toISOString() };
  try {
    await deps.store.put(item, cond.itemExists());
  } catch (e) {
    if (e instanceof ConditionFailedError) throw notFound('List not found.');
    throw e;
  }
  return { body: toList(item) };
}

export async function deleteMyWishlist(deps: Deps, req: Request) {
  const listId = v.idParam(req.params.id);
  const key = keyOf(userPk(req.userId), SK.wishlist(listId));
  const existing = await deps.store.get(key);
  if (!existing) throw notFound('List not found.');
  await deps.store.transact([
    { type: 'delete', key },
    { type: 'delete', key: keyOf(sharePk(String(existing.shareCode)), SK.shareMeta) },
  ]);
  return { body: { ok: true } };
}

/* ---------- viewing and following ---------- */

interface Resolved { ownerId: string; list: Item }

/** A list that others may see: found by code, visibility 'link'. Everything else is the same NOT_FOUND. */
async function resolveShared(deps: Deps, rawCode: string): Promise<Resolved> {
  const code = v.codeParam(rawCode);
  const gone = () => notFound('This list is not available.');
  const share = await deps.store.get(keyOf(sharePk(code), SK.shareMeta));
  if (!share) throw gone();
  const list = await deps.store.get(keyOf(userPk(String(share.ownerId)), SK.wishlist(String(share.listId))));
  if (!list || list.visibility !== 'link') throw gone();
  return { ownerId: String(share.ownerId), list };
}

async function ownerProfile(deps: Deps, ownerId: string): Promise<{ name: string; birthday?: string }> {
  const p = await deps.store.get(keyOf(userPk(ownerId), SK.profile));
  const name = typeof p?.name === 'string' && p.name ? p.name : 'Someone';
  return typeof p?.birthday === 'string' && p.birthday ? { name, birthday: p.birthday } : { name };
}

/** Only these fields leave the table: no owner id, no email, no visibility, no timestamps. */
async function viewOf(deps: Deps, r: Resolved, following: boolean): Promise<SharedWishlistView> {
  const l = toList(r.list);
  const owner = await ownerProfile(deps, r.ownerId);
  return { ownerName: owner.name, list: { id: l.id, title: l.title, theme: l.theme, items: l.items, shareCode: l.shareCode }, following };
}

export async function viewSharedPublic(deps: Deps, req: Request) {
  return { body: await viewOf(deps, await resolveShared(deps, req.params.code ?? ''), false) };
}

export async function viewShared(deps: Deps, req: Request) {
  const r = await resolveShared(deps, req.params.code ?? '');
  const f = await deps.store.get(keyOf(userPk(req.userId), SK.follow(String(r.list.listId))));
  return { body: await viewOf(deps, r, !!f) };
}

export async function followWishlist(deps: Deps, req: Request) {
  const r = await resolveShared(deps, req.params.ref ?? '');
  if (r.ownerId === req.userId) throw invalid('This is your own list.');
  const listId = String(r.list.listId);
  const key = keyOf(userPk(req.userId), SK.follow(listId));
  if (!(await deps.store.get(key))) {
    await consumeRate(deps, req.userId, 'follow', RATE.follow.limit, RATE.follow.windowSec);
    if ((await deps.store.query(userPk(req.userId), { skPrefix: PREFIX.follow, attrs: ['listId'] })).length >= PHASE_A.maxFollowing)
      throw conflict(`You can follow up to ${PHASE_A.maxFollowing} lists.`);
    await deps.store.put({ ...key, listId, ownerId: r.ownerId, shareCode: String(r.list.shareCode), followedAt: deps.now().toISOString() });
  }
  return { body: { ok: true } };
}

/** Idempotent: unfollowing a list you do not follow is a no-op. */
export async function unfollowWishlist(deps: Deps, req: Request) {
  const listId = v.idParam(req.params.ref, 'list id');
  await deps.store.delete(keyOf(userPk(req.userId), SK.follow(listId)));
  return { body: { ok: true } };
}

interface Followed { follow: Item; resolved: Resolved; owner: { name: string; birthday?: string } }

/** Follows whose list is gone, deleted or private again are skipped (and not shown). */
async function loadFollowed(deps: Deps, userId: string): Promise<Followed[]> {
  const follows = await deps.store.query(userPk(userId), { skPrefix: PREFIX.follow });
  const out: Followed[] = [];
  for (const f of follows) {
    const list = await deps.store.get(keyOf(userPk(String(f.ownerId)), SK.wishlist(String(f.listId))));
    if (!list || list.visibility !== 'link') continue;
    out.push({ follow: f, resolved: { ownerId: String(f.ownerId), list }, owner: await ownerProfile(deps, String(f.ownerId)) });
  }
  return out;
}

export async function listFollowing(deps: Deps, req: Request) {
  const body: FollowedWishlist[] = (await loadFollowed(deps, req.userId)).map(({ resolved, owner }) => {
    const l = toList(resolved.list);
    const f: FollowedWishlist = { id: l.id, ownerName: owner.name, title: l.title, theme: l.theme, itemCount: l.items.length, shareCode: l.shareCode };
    if (owner.birthday) f.ownerBirthday = owner.birthday;
    return f;
  });
  return { body };
}

export async function getFollowed(deps: Deps, req: Request) {
  const listId = v.idParam(req.params.ref, 'list id');
  const f = await deps.store.get(keyOf(userPk(req.userId), SK.follow(listId)));
  if (!f) throw notFound('List not found.');
  const list = await deps.store.get(keyOf(userPk(String(f.ownerId)), SK.wishlist(listId)));
  if (!list || list.visibility !== 'link') throw notFound('This list is not available.');
  return { body: await viewOf(deps, { ownerId: String(f.ownerId), list }, true) };
}

export async function upcomingBirthdays(deps: Deps, req: Request) {
  let days: number = PHASE_A.defaultBirthdayDays;
  if (req.query.days !== undefined) {
    if (!/^\d{1,3}$/.test(req.query.days) || Number(req.query.days) > PHASE_A.maxBirthdayDays) throw invalid(`days must be a whole number from 0 to ${PHASE_A.maxBirthdayDays}.`);
    days = Number(req.query.days);
  }
  const now = deps.now();
  const seen = new Set<string>();
  const out: UpcomingBirthday[] = [];
  for (const { resolved, owner } of await loadFollowed(deps, req.userId)) {
    if (!owner.birthday || seen.has(resolved.ownerId)) continue;
    const daysAway = daysUntilBirthday(owner.birthday, now);
    if (daysAway > days) continue;
    seen.add(resolved.ownerId);
    out.push({ ownerName: owner.name, birthday: owner.birthday, daysAway, listId: String(resolved.list.listId) });
  }
  out.sort((a, b) => a.daysAway - b.daysAway || a.ownerName.localeCompare(b.ownerName));
  return { body: out };
}

const p = (id: string, title: string, price: number): GiftGuide['products'][number] => ({ id, title, price, currency: 'INR', sample: true });
const GUIDES: GiftGuide[] = [
  { id: 'under-500', title: 'Under 500', blurb: 'Small, thoughtful things. Sample suggestions.', products: [p('g1-1', 'Scented candle', 349), p('g1-2', 'Pocket notebook set', 299), p('g1-3', 'Ceramic coaster pair', 450)] },
  { id: 'for-readers', title: 'For readers', blurb: 'Gifts for people who always have a book. Sample suggestions.', products: [p('g2-1', 'Leather bookmark', 399), p('g2-2', 'Reading light', 899), p('g2-3', 'Tote bag', 599)] },
  { id: 'cosy-home', title: 'Cosy home', blurb: 'Warm things for winter evenings. Sample suggestions.', products: [p('g3-1', 'Soft throw blanket', 1499), p('g3-2', 'Herbal tea sampler', 650), p('g3-3', 'Mug with lid', 480)] },
];

export async function getGiftGuides() {
  return { body: GUIDES };
}
