/** Mock public pods (FR-10): seed data and the group a pod turns into once it has enough members. */
import type { BudgetBand, Group, WishItem } from '../../domain/types';
import { BUDGET_BANDS } from '../../domain/types';
import type { Db, GroupRec, MemberRec, PodMemberRec, PodRec } from './db';
import { newId, newInviteCode } from './db';

/** The pod group has no organiser, so it names this id. The mock runs its draw by itself (FR-10.3). */
export const SYSTEM_ORGANISER_ID = 'system_pods';
export const POD_CAPACITY = 4;
export const POD_MIN = 3;
export const POD_WISHLIST_DAYS = 7;
export const POD_DRAW_DAYS = 10;
const DAY = 86_400_000;

const DEMO_NAMES = ['Tara', 'Dev', 'Nisha', 'Arjun', 'Pooja', 'Imran', 'Leela', 'Sameer', 'Divya', 'Kiran', 'Anil', 'Rhea'];
const DEMO_PLACES = ['Locker 14, Koramangala, Bengaluru', 'Parcel locker, Bandra West, Mumbai', 'Pune city, pickup point near FC Road', 'Hyderabad, Madhapur pickup point', 'Chennai, T Nagar parcel locker'];

const POD_SEEDS: Array<{ id: string; occasion: string; band: BudgetBand; demo: number }> = [
  { id: 'pod_xmas_u500', occasion: 'Christmas', band: 'under-500', demo: 2 },
  { id: 'pod_ny_u500', occasion: 'New Year', band: 'under-500', demo: 1 },
  { id: 'pod_xmas_500', occasion: 'Christmas', band: '500-1000', demo: 2 },
  { id: 'pod_winter_500', occasion: 'Winter holidays', band: '500-1000', demo: 1 },
  { id: 'pod_xmas_1000', occasion: 'Christmas', band: '1000-2000', demo: 2 },
  { id: 'pod_xmas_2000', occasion: 'Christmas', band: '2000-plus', demo: 1 },
];

export const bandInfo = (band: BudgetBand): (typeof BUDGET_BANDS)[number] => BUDGET_BANDS.find((b) => b.id === band) ?? BUDGET_BANDS[0]!;

export function seedPods(): PodRec[] {
  let n = 0;
  return POD_SEEDS.map((s) => ({
    id: s.id,
    occasion: s.occasion,
    band: s.band,
    currency: 'INR',
    members: Array.from({ length: s.demo }, (): PodMemberRec => {
      const i = n++;
      return { userId: `u_pod_demo_${i + 1}`, displayName: DEMO_NAMES[i % DEMO_NAMES.length]!, address: DEMO_PLACES[i % DEMO_PLACES.length]!, demo: true };
    }),
  }));
}

export const podNote = `Wishlists are due ${POD_WISHLIST_DAYS} days after the pod starts. The draw runs by itself on day ${POD_DRAW_DAYS}.`;

const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

function demoWishlist(prefix: string, band: BudgetBand): WishItem[] {
  const { min, max } = bandInfo(band);
  const p = (f: number): number => Math.round((min + (max - min) * f) / 10) * 10;
  return [
    { id: `${prefix}_1`, title: 'Scented candle set', price: p(0.3) },
    { id: `${prefix}_2`, title: 'Hardcover notebook', price: p(0.2) },
    { id: `${prefix}_3`, title: 'Gourmet tea sampler', price: p(0.6) },
  ];
}

export function memberFromPod(pm: PodMemberRec, now: Date): MemberRec {
  return { userId: pm.userId, displayName: pm.displayName, address: pm.address, status: 'active', participates: true, joinedAt: now.toISOString() };
}

/** Turns a pod with enough members into a group (random mode, wishlists due in 7 days, draw in 10). */
export function createPodGroup(db: Db, pod: PodRec, now: Date): GroupRec {
  const band = bandInfo(pod.band);
  let code = newInviteCode();
  while (Object.values(db.groups).some((g) => g.group.inviteCode === code)) code = newInviteCode();
  const group: Group = {
    id: newId('g'),
    name: `${pod.occasion} pod, ${band.label}`,
    budgetMin: band.min,
    budgetMax: band.max,
    currency: pod.currency,
    wishlistDeadline: isoDay(now.getTime() + POD_WISHLIST_DAYS * DAY),
    drawDate: isoDay(now.getTime() + POD_DRAW_DAYS * DAY),
    state: 'WISHLISTS',
    organiserId: SYSTEM_ORGANISER_ID,
    allowReciprocal: false,
    occasion: pod.occasion,
    inviteCode: code,
    version: 1,
    matchMode: 'random',
    podId: pod.id,
  };
  const rec: GroupRec = { group, members: {}, wishlists: {}, offLimits: [], gives: {}, gifts: {}, threads: [], messages: [], invitedEmails: [] };
  for (const pm of pod.members) {
    rec.members[pm.userId] = memberFromPod(pm, now);
    if (pm.demo) rec.wishlists[pm.userId] = demoWishlist(pm.userId, pod.band);
  }
  db.groups[group.id] = rec;
  pod.groupId = group.id;
  for (const pm of pod.members) notifyPodReady(db, pm.userId, group, now);
  return rec;
}

export function notifyPodReady(db: Db, userId: string, group: Group, now: Date): void {
  if (!db.users[userId]) return; // demo members have no account
  db.notices.push({
    id: newId('n'), userId, groupId: group.id, kind: 'POD_READY', createdAt: now.toISOString(), read: false,
    text: `Your pod is ready. Add your wishlist by ${group.wishlistDeadline}; the draw runs on ${group.drawDate}.`,
  });
}
