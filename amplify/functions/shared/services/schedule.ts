import { duePk, keyOf } from '../keys';
import { isPreDraw, type MetaItem } from '../model';
import type { Deps } from '../ports';
import { addDays, bestEffort, dateOf } from './common';

/** SDD 6.5: one-time EventBridge schedules per group, created on create and edit, removed on close. */

const IST = '+05:30'; // schedules run on Indian wall-clock time (the app is built for ap-south-1)
const at = (date: string, hhmm: string) => new Date(`${dateOf(date)}T${hhmm}:00${IST}`);

export const scheduleNames = (groupId: string) => ({
  draw: `g-${groupId}-draw`,
  wishlist: `g-${groupId}-wishlist`,
  draw_day: `g-${groupId}-drawday`,
  exchange: `g-${groupId}-exchange`,
});

export interface Planned {
  name: string;
  at: Date;
  payload: Record<string, unknown>;
}

/**
 * What should exist for a group right now. Before the draw: the draw, the wishlist reminder (day before the deadline),
 * the draw-day reminder and the exchange reminder. After the draw: the exchange reminder only. Closed: nothing.
 * The contract has no exchange date, so the exchange reminder is sent 7 days after the draw date (assumption, see notes).
 */
export function planSchedules(meta: MetaItem): Planned[] {
  if (meta.state === 'CLOSED') return [];
  const n = scheduleNames(meta.id);
  const out: Planned[] = [];
  if (isPreDraw(meta.state)) {
    out.push({ name: n.draw, at: at(meta.drawDate, '09:00'), payload: { task: 'draw', groupId: meta.id } });
    out.push({ name: n.wishlist, at: at(addDays(meta.wishlistDeadline, -1), '09:00'), payload: { task: 'reminder', groupId: meta.id, kind: 'wishlist' } });
    out.push({ name: n.draw_day, at: at(meta.drawDate, '08:00'), payload: { task: 'reminder', groupId: meta.id, kind: 'draw_day' } });
  }
  out.push({ name: n.exchange, at: at(addDays(meta.drawDate, 7), '09:00'), payload: { task: 'reminder', groupId: meta.id, kind: 'exchange' } });
  return out;
}

/**
 * Brings the group's schedules in line with its dates and state: future times are created or replaced, everything else is removed.
 * Never throws: if Scheduler is down the daily job still picks up an overdue draw through the DUE# bucket.
 */
export async function syncSchedules(deps: Deps, meta: MetaItem): Promise<void> {
  const planned = planSchedules(meta);
  const now = deps.now().getTime();
  for (const name of Object.values(scheduleNames(meta.id))) {
    const p = planned.find((x) => x.name === name);
    if (p && p.at.getTime() > now + 60_000) await bestEffort(deps, 'schedule.upsert_failed', () => deps.scheduler.upsert(p.name, p.at, p.payload));
    else await bestEffort(deps, 'schedule.remove_failed', () => deps.scheduler.remove(name));
  }
  if (isPreDraw(meta.state)) {
    await bestEffort(deps, 'schedule.due_failed', () =>
      deps.store.put({
        ...keyOf(duePk(dateOf(meta.drawDate)), `GROUP#${meta.id}`),
        groupId: meta.id,
        ttl: Math.floor(at(meta.drawDate, '09:00').getTime() / 1000) + 14 * 86_400,
      }),
    );
  }
}

/** Removes every schedule of a group (closing it, deleting the account of its organiser). */
export async function cancelSchedules(deps: Deps, groupId: string): Promise<void> {
  for (const name of Object.values(scheduleNames(groupId))) await bestEffort(deps, 'schedule.remove_failed', () => deps.scheduler.remove(name));
}
