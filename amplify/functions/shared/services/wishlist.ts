import type { WishItem, WishlistSaveResult } from '../../../../src/domain/types';
import { conflict, ConditionFailedError } from '../errors';
import { groupPk, keyOf, PREFIX, SK } from '../keys';
import { asItem, isDrawnState, type GetsFromItem } from '../model';
import { cond, type Deps, type Item, type Request, type WriteOp } from '../ports';
import * as v from '../validate';
import { addActivity, decryptFor, noticeItem, NOTICE_TEXT, queryPrefix, requireMember } from './common';

export const toWishItem = (i: Item): WishItem => {
  const w: WishItem = { id: String(i.itemId), title: String(i.title) };
  if (typeof i.link === 'string') w.link = i.link;
  if (typeof i.note === 'string') w.note = i.note;
  if (typeof i.price === 'number') w.price = i.price;
  return w;
};

export async function loadWishlist(deps: Deps, groupId: string, userId: string): Promise<WishItem[]> {
  const items = await queryPrefix(deps, groupId, PREFIX.wishOf(userId));
  return items.sort((a, b) => Number(a.position) - Number(b.position)).map(toWishItem);
}

export async function getWishlist(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  await requireMember(deps, groupId, req.userId);
  return { body: await loadWishlist(deps, groupId, req.userId) };
}

export async function saveWishlist(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta, member } = await requireMember(deps, groupId, req.userId);
  if (meta.state === 'CLOSED') throw conflict('This group is closed.');
  const items = v.wishlist(v.asObject(req.body).items, deps.newId);
  const existing = await queryPrefix(deps, groupId, PREFIX.wishOf(req.userId), ['SK']);
  const keep = new Set(items.map((i) => SK.wish(req.userId, i.id)));
  const ops: WriteOp[] = [];
  for (const e of existing) if (!keep.has(e.SK)) ops.push({ type: 'delete', key: { PK: e.PK, SK: e.SK } });
  items.forEach((it, position) => {
    const item: Item = { PK: groupPk(groupId), SK: SK.wish(req.userId, it.id), userId: req.userId, itemId: it.id, title: it.title, position };
    if (it.link) item.link = it.link;
    if (it.note) item.note = it.note;
    if (it.price !== undefined) item.price = it.price;
    ops.push({ type: 'put', item });
  });
  ops.push({ type: 'check', key: keyOf(groupPk(groupId), SK.meta), cond: cond.ne('state', 'CLOSED') });
  try {
    await deps.store.transact(ops);
  } catch (e) {
    if (e instanceof ConditionFailedError) throw conflict('The group changed. Reload and try again.');
    throw e;
  }
  if (existing.length === 0) await addActivity(deps, groupId, 'wishlist_ready', `${member.displayName} added a wishlist.`, req.userId);
  // The first saved wishlist moves the group on (state machine, SDD 4.3).
  if (meta.state === 'DRAFT' || meta.state === 'OPEN') {
    try {
      await deps.store.update(keyOf(groupPk(groupId), SK.meta), { set: { state: 'WISHLISTS' } }, cond.oneOf('state', ['DRAFT', 'OPEN']));
    } catch (e) {
      if (!(e instanceof ConditionFailedError)) throw e;
    }
  }
  // FR-7.4: after the draw the giver is told, without names.
  if (isDrawnState(meta.state)) await notifyGiverOfWishlistChange(deps, groupId, req.userId);
  const result: WishlistSaveResult = { ok: true, overBudget: items.filter((i) => i.price !== undefined && i.price > meta.budgetMax).map((i) => i.id) };
  return { body: result };
}

async function notifyGiverOfWishlistChange(deps: Deps, groupId: string, receiverId: string): Promise<void> {
  const gf = await deps.store.get(keyOf(groupPk(groupId), SK.getsFrom(receiverId)));
  if (!gf) return;
  const giverId = await decryptFor(deps, 'giver', asItem<GetsFromItem>(gf).giver, groupId, receiverId);
  await deps.store.put(noticeItem(deps, groupId, giverId, 'WISHLIST_CHANGED', NOTICE_TEXT.WISHLIST_CHANGED));
}
