import type { Notice, Reveal } from '../../../../src/domain/types';
import { conflict, notFound } from '../errors';
import { groupPk, keyOf, PREFIX, SK } from '../keys';
import { asItem, type GivesItem, type MemberItem } from '../model';
import type { Deps, Request } from '../ports';
import * as v from '../validate';
import { decryptFor, requireMember } from './common';
import { loadWishlist } from './wishlist';

/**
 * The only route that reads a receiver. It reads GIVES#<caller> and nothing else about assignments (SDD 6.3).
 * The caller id comes from the token, so there is no way to ask for another person's match.
 */
export async function getReveal(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  await requireMember(deps, groupId, req.userId);
  const g = await deps.store.get(keyOf(groupPk(groupId), SK.gives(req.userId)));
  if (!g) return { body: null };
  const receiverId = await decryptFor(deps, 'receiver', asItem<GivesItem>(g).receiver, groupId, req.userId);
  const rm = await deps.store.get(keyOf(groupPk(groupId), SK.member(receiverId)));
  if (!rm) throw conflict('Your assignment is being updated. Check again in a moment.');
  const receiver = asItem<MemberItem>(rm);
  if (!receiver.address) throw conflict('Your receiver has not added an address yet.');
  const reveal: Reveal = {
    receiverName: receiver.displayName,
    address: await decryptFor(deps, 'address', receiver.address, groupId, receiverId),
    wishlist: await loadWishlist(deps, groupId, receiverId),
  };
  if (receiver.phone) reveal.phone = await decryptFor(deps, 'phone', receiver.phone, groupId, receiverId);
  return { body: reveal };
}

export async function listNotices(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  await requireMember(deps, groupId, req.userId);
  const items = await deps.store.query(groupPk(groupId), { skPrefix: PREFIX.noticeOf(req.userId), reverse: true, limit: 100 });
  const out: Notice[] = items.map((i) => ({
    id: String(i.id),
    groupId,
    kind: i.kind as Notice['kind'],
    createdAt: String(i.createdAt),
    read: Boolean(i.read),
    text: String(i.text),
  }));
  return { body: out };
}

export async function markNoticeRead(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const noticeId = v.idParam(req.params.noticeId, 'notice id');
  await requireMember(deps, groupId, req.userId);
  const key = keyOf(groupPk(groupId), SK.notice(req.userId, noticeId));
  const existing = await deps.store.get(key);
  if (!existing) throw notFound('Notice not found.');
  await deps.store.update(key, { set: { read: true } });
  return { body: { ok: true } };
}
