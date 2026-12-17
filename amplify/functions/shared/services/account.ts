import { HttpError } from '../errors';
import { groupPk, keyOf, PREFIX, SK, userPk } from '../keys';
import { DRAWN_STATES } from '../limits';
import { asItem, isPreDraw, type MemberItem, type MetaItem } from '../model';
import type { Deps, Request, WriteOp } from '../ports';
import { bestEffort, noticeItem, queryPrefix } from './common';
import { closeGroupCore } from './lifecycle';
import { leaveBeforeDraw } from './members';
import { leavePodCore } from './pods';
import { repairAfterDropout } from './repair';

const FORMER = 'Former member';

/** Deletes the items in a list in chunks (best effort, not one transaction). */
async function deleteAll(deps: Deps, items: Array<{ PK: string; SK: string }>): Promise<void> {
  await deps.store.batchWrite(items.map((i) => ({ type: 'delete' as const, key: { PK: i.PK, SK: i.SK } })));
}

/** Takes the person out of the group's records without a repair: no address, no phone, no name, no entry in anyone's group list. */
async function scrubMember(deps: Deps, groupId: string, userId: string): Promise<void> {
  const key = keyOf(groupPk(groupId), SK.member(userId));
  const m = await deps.store.get(key);
  if (!m) return;
  await deps.store.update(key, { set: { status: 'out', displayName: FORMER, participates: false }, remove: ['address', 'phone', 'GSI1PK', 'GSI1SK'] });
}

/** Everything else a member left in one group that is theirs alone. */
async function purgeOwnItems(deps: Deps, groupId: string, userId: string): Promise<void> {
  const [notices, ublocks, reports, activity] = await Promise.all([
    queryPrefix(deps, groupId, PREFIX.noticeOf(userId), ['SK']),
    queryPrefix(deps, groupId, PREFIX.ublock, ['SK', 'a']),
    queryPrefix(deps, groupId, PREFIX.report, ['SK', 'reporter']),
    queryPrefix(deps, groupId, PREFIX.activity, ['SK', 'userId']),
  ]);
  const own: Array<{ PK: string; SK: string }> = [
    ...notices,
    ...ublocks.filter((b) => b.a === userId),
    ...reports.filter((r) => r.reporter === userId),
    ...activity.filter((a) => a.userId === userId),
    keyOf(groupPk(groupId), SK.pref(userId)),
    keyOf(groupPk(groupId), SK.buy(userId)),
    keyOf(groupPk(groupId), SK.proof(userId)),
    keyOf(groupPk(groupId), SK.thanks(userId)),
  ];
  await deleteAll(deps, own);
}

/**
 * FR-1.5: DELETE /v1/me. Removes the caller's data from every group and pod, then their profile.
 * - Before the draw: removed like a member who left. In a pod: the pod is updated too.
 * - After the draw, while matches can still be repaired: the repair runs, so nobody is left without a receiver. If the repair is not
 *   possible (too few people would remain), the person is still erased and their giver has to ask for a new match; nothing about them stays.
 * - An organiser's groups are closed (there is no hand-over), and the other members get a notice.
 * - Delivered or closed groups: the person is erased from the member list and their address is removed.
 * The sign-in account in Cognito is deleted by the app through Cognito itself (the backend has no right to delete users).
 * Runs in the draw-repair Lambda because it needs the repair engine.
 */
export async function deleteAccount(deps: Deps, req: Request) {
  const userId = req.userId;
  // Pods first: a pod member who has no group yet only has items under the pod id.
  const pods = await deps.store.query(userPk(userId), { skPrefix: 'PODMEM#' });
  for (const p of pods) {
    const podId = String(p.podId);
    try {
      await leavePodCore(deps, podId, userId);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      // Drawn pod: handled below like any drawn group.
    }
  }
  const memberships = await deps.store.queryUserMemberships(userId);
  for (const ms of memberships) {
    const groupId = ms.PK.slice('GROUP#'.length);
    const metaItem = await deps.store.get(keyOf(groupPk(groupId), SK.meta));
    const memberItem = await deps.store.get(keyOf(groupPk(groupId), SK.member(userId)));
    if (!memberItem) continue;
    const member = asItem<MemberItem>(memberItem);
    if (!metaItem) {
      await deleteAll(deps, [{ PK: member.PK, SK: member.SK }]);
      continue;
    }
    const meta = asItem<MetaItem>(metaItem);
    if (member.status !== 'out') await leaveOne(deps, groupId, meta, userId);
    await purgeOwnItems(deps, groupId, userId);
    await scrubMember(deps, groupId, userId);
  }
  // The profile and anything else under USER#: pod markers, nothing more. Rate counters expire on their own.
  const own = await deps.store.query(userPk(userId));
  // Phase A: free the share codes of the person's personal lists, so their links stop working at once.
  const shares = own.filter((i) => i.SK.startsWith('WISHLIST#') && typeof i.shareCode === 'string').map((i) => ({ PK: `SHARE#${String(i.shareCode)}`, SK: 'META' }));
  await deleteAll(deps, [...own, ...shares]);
  deps.log('info', 'account.deleted', { groups: memberships.length });
  return { body: { ok: true } };
}

async function leaveOne(deps: Deps, groupId: string, meta: MetaItem, userId: string): Promise<void> {
  if (meta.organiserId === userId) {
    if (meta.state !== 'CLOSED') {
      await closeGroupCore(deps, groupId);
      const members = await queryPrefix(deps, groupId, PREFIX.member, ['status', 'participates']);
      const ops: WriteOp[] = members
        .filter((m) => m.status !== 'out' && m.SK !== SK.member(userId))
        .map((m) => ({ type: 'put', item: noticeItem(deps, groupId, m.SK.slice(PREFIX.member.length), 'REMINDER', 'This group was closed because its organiser left the app.') }) as WriteOp);
      await bestEffort(deps, 'account.notice_failed', () => deps.store.transact(ops.slice(0, 99)));
    }
    return;
  }
  if (isPreDraw(meta.state)) {
    await leaveBeforeDraw(deps, groupId, userId);
    return;
  }
  if ((DRAWN_STATES as readonly string[]).includes(meta.state) && meta.state !== 'DELIVERED') {
    try {
      await repairAfterDropout(deps, groupId, userId);
      return;
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      deps.log('warn', 'account.repair_not_possible', { groupId });
    }
  }
  // Delivered, closed, or a repair that cannot be done: erase the person without re-matching.
  await scrubMember(deps, groupId, userId);
}

