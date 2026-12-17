import type { BudgetBand, PodJoinInput, PodSummary } from '../../../../src/domain/types';
import { BUDGET_BANDS } from '../../../../src/domain/types';
import { conflict, ConditionFailedError, notFound } from '../errors';
import { groupPk, keyOf, PREFIX, podPk, podRefPk, SK, userPk } from '../keys';
import { PRE_DRAW_STATES, RATE, RELEASE3 } from '../limits';
import { asItem, isPreDraw, type MemberItem, type MetaItem } from '../model';
import { cond, type Deps, type Item, type Request, type WriteOp } from '../ports';
import * as v from '../validate';
import { addDays, consumeRate, encryptFor, noticeItem, NOTICE_TEXT, queryPrefix } from './common';
import { syncSchedules } from './schedule';

/**
 * Public pods (FR-10, SDD 4.1). Table layout:
 *   POD#<season>#<band> / POD#<id>   the pod: state, member ids, dates
 *   PODREF#<id> / REF                points from a pod id to its partition, so the routes only need the id
 *   USER#<id> / PODMEM#<id>          one item per pod a person is in (used for account deletion)
 * The pod id is also the id of the group that is created when the third person joins (cap 4). Until then the members are plain
 * MEMBER# items in that group's partition with no META, so the group does not show up anywhere yet. Addresses are encrypted with the
 * group id as context from the first join, so nothing has to be re-encrypted when the group appears.
 * Pods have no organiser: META.organiserId is 'system' (FR-10.6) and no person can pass requireOrganiser.
 */
const { capacity, minToStart } = RELEASE3.pod;
export const SYSTEM_ORGANISER = 'system';

const seasonOf = (deps: Deps) => `${deps.now().getUTCFullYear()}-${RELEASE3.pod.occasion.toLowerCase()}`;
const bandOf = (id: string) => BUDGET_BANDS.find((b) => b.id === id);

interface PodItem extends Item {
  id: string;
  season: string;
  band: BudgetBand;
  state: 'open' | 'ready' | 'full' | 'closed';
  memberIds: string[];
  memberCount: number;
  createdAt: string;
  drawDate?: string;
  joinUntil?: string;
}

const today = (deps: Deps) => deps.now().toISOString().slice(0, 10);
const joinable = (deps: Deps, p: PodItem) =>
  (p.state === 'open' || p.state === 'ready') && p.memberCount < capacity && (!p.joinUntil || today(deps) <= p.joinUntil);

function noteFor(p: PodItem): string {
  if (p.state === 'closed') return 'This pod has started.';
  if (p.memberCount < minToStart) {
    const need = minToStart - p.memberCount;
    return `Needs ${need} more ${need === 1 ? 'person' : 'people'} to start. The draw runs ${RELEASE3.pod.drawDays} days after the third person joins.`;
  }
  return p.drawDate ? `Draw on ${p.drawDate}. Room for ${capacity - p.memberCount} more until the wishlist deadline.` : 'Ready to start.';
}

const toSummary = (p: PodItem, userId: string): PodSummary => ({
  id: p.id,
  occasion: RELEASE3.pod.occasion,
  band: p.band,
  currency: RELEASE3.pod.currency,
  memberCount: p.memberCount,
  capacity: 4,
  minToStart: 3,
  note: noteFor(p),
  joined: p.memberIds.includes(userId),
});

async function loadPod(deps: Deps, podId: string): Promise<PodItem> {
  const ref = await deps.store.get(keyOf(podRefPk(podId), SK.podRef));
  if (!ref || typeof ref.podPk !== 'string') throw notFound('Pod not found.');
  const pod = await deps.store.get(keyOf(ref.podPk, SK.pod(podId)));
  if (!pod) throw notFound('Pod not found.');
  return asItem<PodItem>(pod);
}

/** GET /v1/pods?band=. Makes sure each listed band has one empty pod to join, so a first person can always start one. */
export async function listPods(deps: Deps, req: Request) {
  const bandParam = req.query.band;
  const bands = bandParam ? [v.oneOf(bandParam, BUDGET_BANDS.map((b) => b.id), 'band')] : BUDGET_BANDS.map((b) => b.id);
  const season = seasonOf(deps);
  const out: PodSummary[] = [];
  for (const band of bands) {
    const pods = (await deps.store.query(podPk(season, band), { skPrefix: PREFIX.pod })).map((i) => asItem<PodItem>(i));
    const mine = pods.filter((p) => p.memberIds.includes(req.userId));
    const open = pods.filter((p) => joinable(deps, p) && !p.memberIds.includes(req.userId)).sort((a, b) => b.memberCount - a.memberCount || a.createdAt.localeCompare(b.createdAt));
    const empties = open.filter((p) => p.memberCount === 0);
    let shown = open.filter((p) => p.memberCount > 0);
    shown.push(empties[0] ?? (await createPod(deps, season, band)));
    shown = [...mine, ...shown];
    out.push(...shown.map((p) => toSummary(p, req.userId)));
  }
  return { body: out };
}

async function createPod(deps: Deps, season: string, band: BudgetBand): Promise<PodItem> {
  const id = deps.newId();
  const pod: PodItem = {
    PK: podPk(season, band), SK: SK.pod(id), id, season, band, state: 'open', memberIds: [], memberCount: 0, createdAt: deps.now().toISOString(),
  };
  await deps.store.transact([
    { type: 'put', item: pod, cond: cond.itemAbsent() },
    { type: 'put', item: { ...keyOf(podRefPk(id), SK.podRef), podPk: pod.PK }, cond: cond.itemAbsent() },
  ]);
  return pod;
}

/** POST /v1/pods/{id}/join (FR-10.1, FR-10.2, FR-10.4). The address may be a locker or a city-level address. */
export async function joinPod(deps: Deps, req: Request) {
  const podId = v.idParam(req.params.id, 'pod id');
  const o = v.asObject(req.body);
  const input: PodJoinInput = { displayName: v.text(o.displayName, 'displayName', { max: 60 }), address: v.text(o.address, 'address', { max: 300 }) };
  await consumeRate(deps, req.userId, 'podjoin', RATE.podJoin.limit, RATE.podJoin.windowSec);
  for (let attempt = 0; attempt < 4; attempt++) {
    const pod = await loadPod(deps, podId);
    if (pod.memberIds.includes(req.userId)) return { body: { podId, ...(pod.memberCount >= minToStart ? { groupId: podId } : {}) } };
    if (!joinable(deps, pod)) throw conflict('This pod is full or has already started. Pick another one.');
    const band = bandOf(pod.band)!;
    const nowIso = deps.now().toISOString();
    const nextCount = pod.memberCount + 1;
    const becomesReady = nextCount >= minToStart && pod.memberCount < minToStart;
    const encAddress = await encryptFor(deps, 'address', input.address, podId, req.userId);
    const metaItem = await deps.store.get(keyOf(groupPk(podId), SK.meta));
    const meta = metaItem ? asItem<MetaItem>(metaItem) : undefined;
    if (meta && !isPreDraw(meta.state)) throw conflict('This pod has already started.');

    const member: MemberItem = {
      PK: groupPk(podId), SK: SK.member(req.userId), GSI1PK: userPk(req.userId), GSI1SK: groupPk(podId),
      userId: req.userId, displayName: input.displayName, status: 'active', role: 'participant', participates: true, joinedAt: nowIso, address: encAddress,
    };
    const drawDate = addDays(today(deps), RELEASE3.pod.drawDays);
    const wishlistDeadline = addDays(today(deps), RELEASE3.pod.wishlistDays);
    const podSet: Record<string, unknown> = {
      memberIds: [...pod.memberIds, req.userId], memberCount: nextCount, state: nextCount >= capacity ? 'full' : nextCount >= minToStart ? 'ready' : 'open',
    };
    if (becomesReady) Object.assign(podSet, { readyAt: nowIso, drawDate, joinUntil: wishlistDeadline });
    const ops: WriteOp[] = [
      { type: 'update', key: { PK: pod.PK, SK: pod.SK }, update: { set: podSet }, cond: cond.and(cond.eq('memberCount', pod.memberCount), cond.oneOf('state', ['open', 'ready'])) },
      { type: 'put', item: member, cond: cond.itemAbsent() },
      { type: 'put', item: { ...keyOf(userPk(req.userId), SK.podMember(podId)), podId, joinedAt: nowIso } },
    ];
    let newMeta: MetaItem | undefined;
    if (becomesReady) {
      if (!meta) {
        newMeta = {
          PK: groupPk(podId), SK: SK.meta, id: podId, name: `${RELEASE3.pod.occasion} pod`, budgetMin: band.min, budgetMax: band.max, currency: RELEASE3.pod.currency,
          wishlistDeadline, drawDate, state: 'OPEN', organiserId: SYSTEM_ORGANISER, allowReciprocal: false, occasion: RELEASE3.pod.occasion, inviteCode: '',
          version: 1, createdAt: nowIso, matchMode: 'random', podId,
        };
        ops.push({ type: 'put', item: newMeta, cond: cond.itemAbsent() });
      } else {
        newMeta = { ...meta, wishlistDeadline, drawDate, version: meta.version + 1 };
        ops.push({ type: 'update', key: { PK: meta.PK, SK: meta.SK }, update: { set: { wishlistDeadline, drawDate }, add: { version: 1 } }, cond: cond.and(cond.eq('version', meta.version), cond.oneOf('state', [...PRE_DRAW_STATES])) });
      }
      // FR-10.2 / POD_READY: every member, the new one included, gets a notice with no names.
      for (const uid of [...pod.memberIds, req.userId]) ops.push({ type: 'put', item: noticeItem(deps, podId, uid, 'POD_READY', NOTICE_TEXT.POD_READY) });
    } else if (meta) {
      ops.push({ type: 'check', key: keyOf(groupPk(podId), SK.meta), cond: cond.oneOf('state', [...PRE_DRAW_STATES]) });
      if (nextCount > minToStart) ops.push({ type: 'put', item: noticeItem(deps, podId, req.userId, 'POD_READY', NOTICE_TEXT.POD_READY) });
    }
    try {
      await deps.store.transact(ops);
    } catch (e) {
      if (e instanceof ConditionFailedError) continue; // somebody else joined at the same moment: read the pod again
      throw e;
    }
    if (newMeta) await syncSchedules(deps, newMeta); // SDD 6.5: the draw is scheduled when the pod is ready
    deps.log('info', 'pod.joined', { podId, members: nextCount });
    return { body: { podId, ...(nextCount >= minToStart ? { groupId: podId } : {}) } };
  }
  throw conflict('The pod changed while you were joining. Try again.');
}

/** DELETE /v1/pods/{id}/membership. Before the draw only. Also used when an account is deleted. */
export async function leavePodCore(deps: Deps, podId: string, userId: string): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const pod = await loadPod(deps, podId);
    if (!pod.memberIds.includes(userId)) throw notFound('You are not in this pod.');
    const metaItem = await deps.store.get(keyOf(groupPk(podId), SK.meta));
    const meta = metaItem ? asItem<MetaItem>(metaItem) : undefined;
    if (meta && !isPreDraw(meta.state)) throw conflict('The draw has run. Use "withdraw" instead so your match can be repaired.');
    const left = pod.memberIds.filter((u) => u !== userId);
    const wishes = await queryPrefix(deps, podId, PREFIX.wishOf(userId), ['SK']);
    const ops: WriteOp[] = [
      {
        type: 'update', key: { PK: pod.PK, SK: pod.SK },
        update: { set: { memberIds: left, memberCount: left.length, state: left.length < minToStart ? 'open' : 'ready' } },
        cond: cond.and(cond.eq('memberCount', pod.memberCount), cond.oneOf('state', ['open', 'ready', 'full'])),
      },
      { type: 'delete', key: keyOf(groupPk(podId), SK.member(userId)) },
      { type: 'delete', key: keyOf(groupPk(podId), SK.pref(userId)) },
      { type: 'delete', key: keyOf(userPk(userId), SK.podMember(podId)) },
      ...wishes.map((w): WriteOp => ({ type: 'delete', key: { PK: w.PK, SK: w.SK } })),
    ];
    if (meta) ops.push({ type: 'check', key: keyOf(groupPk(podId), SK.meta), cond: cond.oneOf('state', [...PRE_DRAW_STATES]) });
    try {
      await deps.store.transact(ops);
      return;
    } catch (e) {
      if (e instanceof ConditionFailedError) continue;
      throw e;
    }
  }
  throw conflict('The pod changed while you were leaving. Try again.');
}

export async function leavePod(deps: Deps, req: Request) {
  await leavePodCore(deps, v.idParam(req.params.id, 'pod id'), req.userId);
  return { body: { ok: true } };
}

/** Marks the pod as started so it drops out of the list. Called by the jobs Lambda after the draw. */
export async function closePod(deps: Deps, podId: string): Promise<void> {
  const ref = await deps.store.get(keyOf(podRefPk(podId), SK.podRef));
  if (!ref || typeof ref.podPk !== 'string') return;
  await deps.store.update(keyOf(ref.podPk, SK.pod(podId)), { set: { state: 'closed' } }, cond.itemExists());
}
