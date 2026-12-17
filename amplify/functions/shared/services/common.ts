import type { NoticeKind } from '../../../../src/domain/types';
import { conflict, forbidden, HttpError, notFound } from '../errors';
import { groupPk, keyOf, ratePk, SK } from '../keys';
import { asItem, type MemberItem, type MetaItem } from '../model';
import { cond, type Deps, type Item } from '../ports';

export interface GroupAccess {
  meta: MetaItem;
  member: MemberItem;
  isOrganiser: boolean;
}

/**
 * Loads a group for a caller. Membership is checked first; a non-member gets FORBIDDEN whether or not the group exists,
 * so the route is not a way to probe for group ids. A member whose status is "out" has no access.
 */
export async function requireMember(deps: Deps, groupId: string, userId: string): Promise<GroupAccess> {
  const [metaItem, memberItem] = await Promise.all([
    deps.store.get(keyOf(groupPk(groupId), SK.meta)),
    deps.store.get(keyOf(groupPk(groupId), SK.member(userId))),
  ]);
  if (!memberItem) throw forbidden();
  const member = asItem<MemberItem>(memberItem);
  if (member.status === 'out') throw forbidden('You are no longer part of this group.');
  if (!metaItem) throw notFound('Group not found.');
  const meta = asItem<MetaItem>(metaItem);
  return { meta, member, isOrganiser: meta.organiserId === userId };
}

export async function requireOrganiser(deps: Deps, groupId: string, userId: string): Promise<GroupAccess> {
  const a = await requireMember(deps, groupId, userId);
  if (!a.isOrganiser) throw forbidden('Only the organiser can do this.');
  return a;
}

/** Items of a partition with one SK prefix. */
export const queryPrefix = (deps: Deps, groupId: string, prefix: string, attrs?: string[]) =>
  deps.store.query(groupPk(groupId), { skPrefix: prefix, attrs });

export async function encryptFor(deps: Deps, kind: string, plain: string, groupId: string, userId: string): Promise<string> {
  return deps.crypto.encrypt(`${kind}:${plain}`, { groupId, userId });
}

/** Decrypts and checks the kind tag, so a ciphertext cannot be moved to another field of the same owner. */
export async function decryptFor(deps: Deps, kind: string, cipher: string, groupId: string, userId: string): Promise<string> {
  const plain = await deps.crypto.decrypt(cipher, { groupId, userId });
  const tag = `${kind}:`;
  if (!plain.startsWith(tag)) throw new HttpError('INTERNAL', 'Stored data could not be read.');
  return plain.slice(tag.length);
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return out;
}

export const NOTICE_TEXT: Record<Exclude<NoticeKind, 'ORDER_CANCELLED' | 'THANK_YOU'>, string> = {
  DRAW_READY: 'The draw is done. Open your reveal to see who you are buying for.',
  ASSIGNMENT_UPDATED: 'Your assignment was updated.',
  WISHLIST_CHANGED: 'Your receiver changed their wishlist.',
  NUDGE: 'Your Secret Santa nudged you: check that your wishlist has everything you want.',
  INVITED: 'You are invited to a group.',
};

export function noticeItem(deps: Deps, groupId: string, userId: string, kind: NoticeKind, text: string): Item {
  const now = deps.now();
  const id = `${String(now.getTime()).padStart(13, '0')}-${deps.newId().slice(0, 8)}`;
  return {
    PK: groupPk(groupId),
    SK: SK.notice(userId, id),
    id,
    userId,
    kind,
    text,
    createdAt: now.toISOString(),
    read: false,
  };
}

/** Counts one use against a per-user limit. Throws RATE_LIMITED when the limit is spent (NFR-3, FR-8.4). */
export async function consumeRate(deps: Deps, userId: string, kind: string, limit: number, windowSec: number): Promise<void> {
  const nowSec = Math.floor(deps.now().getTime() / 1000);
  const bucket = Math.floor(nowSec / windowSec);
  try {
    await deps.store.update(
      keyOf(ratePk(userId), `${kind}#${bucket}`),
      { add: { count: 1 }, set: { ttl: (bucket + 2) * windowSec } },
      cond.or(cond.attrAbsent('count'), cond.lt('count', limit)),
    );
  } catch (e) {
    if (e instanceof Error && e.name === 'ConditionFailedError') throw new HttpError('RATE_LIMITED', 'Too many requests. Try again later.');
    throw e;
  }
}

export const needState = (meta: MetaItem, allowed: readonly string[], message: string): void => {
  if (!allowed.includes(meta.state)) throw conflict(message);
};

export const byKeyAsc = (a: Item, b: Item) => (a.SK < b.SK ? -1 : a.SK > b.SK ? 1 : 0);
