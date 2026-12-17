import { ConditionFailedError, HttpError } from '../errors';
import { cleanupPk, duePk, groupPk, keyOf, PREFIX, SK } from '../keys';
import { RELEASE3 } from '../limits';
import { asItem, isDrawnState, isPreDraw, isParticipant, type MemberItem, type MetaItem } from '../model';
import { cond, type Deps, type ReminderKind, type WriteOp } from '../ports';
import { addDays, bestEffort, dateOf, noticeItem, queryPrefix, REMINDER_TEXT } from './common';
import { runDrawCore } from './draw';
import { closeGroupCore } from './lifecycle';
import { closePod, leavePodCore } from './pods';

/** What the jobs Lambda does (SDD 6.5, FR-10.3, FR-10.6, FR-7.2). Everything here runs as the system: no caller, no organiser. */

const today = (deps: Deps) => deps.now().toISOString().slice(0, 10);
const MIN = 3;

async function loadMeta(deps: Deps, groupId: string): Promise<MetaItem | undefined> {
  const m = await deps.store.get(keyOf(groupPk(groupId), SK.meta));
  return m ? asItem<MetaItem>(m) : undefined;
}

export type DrawJobResult = 'drawn' | 'skipped' | 'could_not_draw' | 'pod_closed' | 'missing';

/**
 * The scheduled draw (FR-10.3). Skips quietly if the group is gone, already drawn or the date moved. For a pod there is no organiser:
 * anyone without a finished wishlist is taken out first, and if fewer than 3 remain the pod is closed with a notice. For a private
 * group a failed draw only leaves a notice for the organiser, without names; they can fix the cause and press Draw themselves.
 */
export async function runScheduledDraw(deps: Deps, groupId: string): Promise<DrawJobResult> {
  let meta = await loadMeta(deps, groupId);
  if (!meta) return 'missing';
  if (!isPreDraw(meta.state)) return 'skipped';
  if (today(deps) < dateOf(meta.drawDate)) return 'skipped'; // an old schedule fired after the date moved later

  if (meta.podId) {
    const members = (await queryPrefix(deps, groupId, PREFIX.member)).map((m) => m as MemberItem).filter(isParticipant);
    const wishes = await queryPrefix(deps, groupId, PREFIX.wish, ['SK']);
    const counts = new Map<string, number>();
    for (const w of wishes) counts.set(w.SK.split('#')[1]!, (counts.get(w.SK.split('#')[1]!) ?? 0) + 1);
    const incomplete = members.filter((m) => (counts.get(m.userId) ?? 0) < MIN);
    for (const m of incomplete) {
      try {
        await leavePodCore(deps, groupId, m.userId);
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
      }
    }
    if (members.length - incomplete.length < MIN) {
      await closeStartedPod(deps, groupId, members.filter((m) => !incomplete.includes(m)).map((m) => m.userId));
      return 'pod_closed';
    }
    meta = (await loadMeta(deps, groupId)) ?? meta;
  }

  let result;
  try {
    result = await runDrawCore(deps, groupId, meta);
  } catch (e) {
    if (e instanceof HttpError && (e.code === 'CONFLICT' || e.code === 'INVALID')) return 'skipped'; // somebody drew first
    throw e;
  }
  if (!result.ok) {
    deps.log('warn', 'job.draw_failed', { groupId, pod: Boolean(meta.podId) });
    if (meta.podId) {
      const left = (await queryPrefix(deps, groupId, PREFIX.member, ['status', 'participates'])).filter((m) => m.status !== 'out').map((m) => m.SK.slice(PREFIX.member.length));
      await closeStartedPod(deps, groupId, left);
      return 'pod_closed';
    }
    await bestEffort(deps, 'job.notice_failed', () =>
      deps.store.put(noticeItem(deps, groupId, meta.organiserId, 'REMINDER', 'The scheduled draw could not run. Open the dashboard to see why, then run the draw yourself.')),
    );
    return 'could_not_draw';
  }
  if (meta.podId) {
    await bestEffort(deps, 'job.pod_close_failed', () => closePod(deps, meta.podId!));
    // The system closes a pod's group 30 days after the draw (it has no organiser to do it).
    const day = addDays(today(deps), RELEASE3.addressRetentionDays);
    await bestEffort(deps, 'job.close_bucket_failed', () =>
      deps.store.put({ ...keyOf(cleanupPk(day), `CLOSE#${groupId}`), kind: 'close', groupId, ttl: Math.floor(deps.now().getTime() / 1000) + 2 * RELEASE3.addressRetentionDays * 86_400 }),
    );
  }
  return 'drawn';
}

async function closeStartedPod(deps: Deps, groupId: string, memberIds: string[]): Promise<void> {
  await closeGroupCore(deps, groupId);
  await bestEffort(deps, 'job.pod_close_failed', () => closePod(deps, groupId));
  const ops: WriteOp[] = memberIds.slice(0, 50).map((u) => ({
    type: 'put',
    item: noticeItem(deps, groupId, u, 'REMINDER', 'This pod could not start: fewer than 3 people finished their wishlist in time. Your address will be deleted in 30 days.'),
  }));
  await bestEffort(deps, 'job.notice_failed', () => deps.store.transact(ops));
}

/** FR-7.2. A notice for each person who needs it and one email each. Safe to run twice: a marker item makes the second run do nothing. */
export async function sendReminder(deps: Deps, groupId: string, kind: ReminderKind): Promise<{ sent: number }> {
  const meta = await loadMeta(deps, groupId);
  if (!meta || meta.state === 'CLOSED') return { sent: 0 };
  if ((kind === 'wishlist' || kind === 'draw_day') && !isPreDraw(meta.state)) return { sent: 0 };
  if (kind === 'exchange' && !(isDrawnState(meta.state) && meta.state !== 'DELIVERED')) return { sent: 0 };
  if (meta.podId && (await queryPrefix(deps, groupId, PREFIX.member, ['status'])).filter((m) => m.status !== 'out').length < MIN) return { sent: 0 };

  const members = (await queryPrefix(deps, groupId, PREFIX.member, ['userId', 'status', 'participates'])).filter((m) => m.status !== 'out' && m.participates !== false);
  let who = members.map((m) => String(m.userId));
  if (kind === 'wishlist') {
    const wishes = await queryPrefix(deps, groupId, PREFIX.wish, ['SK']);
    const counts = new Map<string, number>();
    for (const w of wishes) counts.set(w.SK.split('#')[1]!, (counts.get(w.SK.split('#')[1]!) ?? 0) + 1);
    who = who.filter((u) => (counts.get(u) ?? 0) < MIN);
  }
  if (who.length === 0) return { sent: 0 };
  try {
    await deps.store.transact([
      { type: 'put', item: { ...keyOf(groupPk(groupId), SK.remind(kind)), sentAt: deps.now().toISOString(), count: who.length }, cond: cond.itemAbsent() },
      ...who.slice(0, 90).map((u): WriteOp => ({ type: 'put', item: noticeItem(deps, groupId, u, 'REMINDER', REMINDER_TEXT[kind]) })),
    ]);
  } catch (e) {
    if (e instanceof ConditionFailedError) return { sent: 0 }; // already sent
    throw e;
  }
  await bestEffort(deps, 'mail.enqueue_failed', () => deps.mail.enqueue({ template: 'reminder', groupId, userIds: who, reminder: kind }));
  return { sent: who.length };
}

export interface DailyResult {
  addressesDeleted: number;
  proofsDeleted: number;
  drawsRun: number;
  groupsClosed: number;
  failures: number;
}

/** Deletes the addresses of a closed group and marks it. Only when the group really has been closed for the retention period. */
async function deleteAddresses(deps: Deps, groupId: string): Promise<boolean> {
  const meta = await loadMeta(deps, groupId);
  if (!meta || meta.state !== 'CLOSED' || !meta.closedAt) return false;
  if (Date.parse(meta.closedAt) + RELEASE3.addressRetentionDays * 86_400_000 > deps.now().getTime() + 86_400_000) return false;
  const members = await queryPrefix(deps, groupId, PREFIX.member, ['address', 'phone']);
  for (const m of members) {
    if (m.address === undefined && m.phone === undefined) continue;
    await deps.store.update(keyOf(m.PK, m.SK), { remove: ['address', 'phone'] }, cond.itemExists());
  }
  await deps.store.update(keyOf(groupPk(groupId), SK.meta), { set: { addressesDeletedAt: deps.now().toISOString() } }, cond.itemExists());
  return true;
}

/**
 * The daily job: deletes addresses 30 days after CLOSED, deletes expired proof images, closes pod groups 30 days after their draw and
 * runs any draw whose schedule never fired. It reads day buckets (CLEANUP#, DUE#) for today and the last few days, so a missed run is
 * caught up on the next one, and never scans the table. One failing item does not stop the others; failures are counted and the run
 * throws at the end so the error alarm fires.
 */
export async function dailyJob(deps: Deps): Promise<DailyResult> {
  const out: DailyResult = { addressesDeleted: 0, proofsDeleted: 0, drawsRun: 0, groupsClosed: 0, failures: 0 };
  const nowSec = Math.floor(deps.now().getTime() / 1000);
  const guard = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      out.failures++;
      deps.log('error', 'job.item_failed', { error: e instanceof Error ? e.name : 'unknown' });
    }
  };
  for (let k = 0; k <= RELEASE3.jobLookbackDays; k++) {
    const day = addDays(today(deps), -k);
    for (const item of await deps.store.query(cleanupPk(day))) {
      await guard(async () => {
        const key = keyOf(item.PK, item.SK);
        if (item.kind === 'group') {
          if (await deleteAddresses(deps, String(item.groupId))) out.addressesDeleted++;
          await deps.store.delete(key);
        } else if (item.kind === 'proof') {
          const pk = keyOf(groupPk(String(item.groupId)), SK.proof(String(item.giverId)));
          const p = await deps.store.get(pk);
          if (!p) return void (await deps.store.delete(key));
          if (typeof p.ttl === 'number' && p.ttl <= nowSec) {
            await deps.store.delete(pk);
            out.proofsDeleted++;
            await deps.store.delete(key);
          }
        } else if (item.kind === 'close') {
          const m = await loadMeta(deps, String(item.groupId));
          if (m && m.state !== 'CLOSED') {
            await closeGroupCore(deps, m.id);
            out.groupsClosed++;
          }
          await deps.store.delete(key);
        }
      });
    }
    if (k === 0) continue; // today's draws belong to the schedule; the job only catches overdue ones
    for (const item of await deps.store.query(duePk(day))) {
      await guard(async () => {
        const groupId = String(item.groupId);
        const m = await loadMeta(deps, groupId);
        if (m && isPreDraw(m.state) && dateOf(m.drawDate) === day) {
          const r = await runScheduledDraw(deps, groupId);
          if (r === 'drawn') out.drawsRun++;
        }
        await deps.store.delete(keyOf(item.PK, item.SK));
      });
    }
  }
  deps.log('info', 'job.daily_done', { ...out });
  if (out.failures > 0) throw new Error('daily job had failures');
  return out;
}

