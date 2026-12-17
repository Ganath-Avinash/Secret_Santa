import type { ActivityKind, NoticeKind } from '../../../../src/domain/types';
import { conflict, forbidden, HttpError, notFound } from '../errors';
import { groupPk, keyOf, PREFIX, ratePk, SK } from '../keys';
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
  REMINDER: 'A reminder from your group. Open the app to see what is next.',
  POD_READY: 'Your pod has enough people to start. Add your wishlist before the deadline; the draw runs automatically after it.',
};

/** Reminder wording. No names, no giver information (FR-7.2, FR-8.3). */
export const REMINDER_TEXT: Record<'wishlist' | 'draw_day' | 'exchange', string> = {
  wishlist: 'Reminder: the wishlist deadline is tomorrow. Make sure your wishlist has at least 3 items.',
  draw_day: 'Reminder: the draw happens today. You will get a notice when it is done.',
  exchange: 'Reminder: gift exchange time. Check your gift status in the app.',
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

/**
 * Every off-limits pair of a group: the organiser's list (BLOCK#) plus blocks that members made on each other (UBLOCK#, FR-10.5).
 * Member blocks are stored apart so the organiser dashboard never shows who blocked whom.
 */
export async function loadOffLimits(deps: Deps, groupId: string): Promise<Array<[string, string]>> {
  const [org, mine] = await Promise.all([
    queryPrefix(deps, groupId, PREFIX.block, ['a', 'b']),
    queryPrefix(deps, groupId, PREFIX.ublock, ['a', 'b']),
  ]);
  return [...org, ...mine].map((b) => [String(b.a), String(b.b)] as [string, string]);
}

/** Runs a side effect (email, schedule) that must never fail the request. Logs the event name and error name only. */
export async function bestEffort(deps: Deps, event: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    deps.log('warn', event, { error: e instanceof Error ? e.name : 'unknown' });
  }
}

export const dateOf = (iso: string): string => iso.slice(0, 10);
export const addDays = (date: string, days: number): string => new Date(Date.parse(`${date.slice(0, 10)}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Phase B activity item (ACTIVITY#time#id). Text is written by the caller and must never mention a match, giver or receiver;
 * the group page shows it to every member.
 */
export function activityItem(deps: Deps, groupId: string, kind: ActivityKind, text: string, userId?: string): Item {
  const at = deps.now().toISOString();
  const id = deps.newId();
  /** `userId` marks items that name a member, so deleting that account can remove them. */
  return { PK: groupPk(groupId), SK: SK.activity(at, id), id, at, kind, text, ...(userId ? { userId } : {}) };
}

export const addActivity = (deps: Deps, groupId: string, kind: ActivityKind, text: string, userId?: string): Promise<void> =>
  bestEffort(deps, 'activity.write_failed', () => deps.store.put(activityItem(deps, groupId, kind, text, userId)));
