import type { DrawResult } from '../../../../src/domain/types';
import type { Pair } from '../../../../src/domain/draw';
import { LIMITS } from '../../../../src/domain/types';
import { runDraw } from '../../../../src/domain/draw';
import { ConditionFailedError, conflict, HttpError, invalid } from '../errors';
import { checkPairs } from '../invariants';
import { groupPk, keyOf, PREFIX, SK } from '../keys';
import { PRE_DRAW_STATES } from '../limits';
import { asItem, isParticipant, type GivesItem, type MemberItem, type MetaItem } from '../model';
import { cond, type Deps, type Item, type Request, type WriteOp } from '../ports';
import * as v from '../validate';
import { addActivity, bestEffort, decryptFor, encryptFor, loadOffLimits, mapLimit, noticeItem, NOTICE_TEXT, queryPrefix, requireOrganiser } from './common';
import { loadPreferences } from './preferences';

export const blockedPairs = (blocks: Item[]): Array<[string, string]> =>
  blocks.map((b) => [String(b.a), String(b.b)] as [string, string]);

/** FR-2.10: last round's pairs, read from the earlier group with that group's own encryption context. Only used server-side, as engine input. */
async function loadPreviousPairs(deps: Deps, previousGroupId: string, participantIds: Set<string>): Promise<Pair[]> {
  const old = await deps.store.query(groupPk(previousGroupId), { skPrefix: 'GIVES#' });
  const out: Pair[] = [];
  await mapLimit(old, 8, async (g) => {
    const giver = g.SK.slice('GIVES#'.length);
    if (!participantIds.has(giver)) return;
    try {
      const receiver = await decryptFor(deps, 'receiver', asItem<GivesItem>(g).receiver, previousGroupId, giver);
      if (participantIds.has(receiver)) out.push({ giver, receiver });
    } catch {
      deps.log('warn', 'draw.previous_pair_unreadable', { groupId: previousGroupId });
    }
  });
  return out;
}

/** Off-limits is symmetric (FR-4.3). The engine gets both directions so it cannot miss one. */
export const bothWays = (pairs: Array<[string, string]>): Array<[string, string]> => pairs.flatMap(([a, b]) => [[a, b], [b, a]] as Array<[string, string]>);

/**
 * FR-4.1 to 4.9. Organiser only. Saves nothing unless the whole draw is valid, then writes every assignment,
 * the notices and the state change in one transaction that only succeeds if the group is still undrawn and unchanged.
 */
export async function drawGroup(deps: Deps, req: Request): Promise<{ body: DrawResult }> {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireOrganiser(deps, groupId, req.userId);
  return { body: await runDrawCore(deps, groupId, meta) };
}

/**
 * The draw itself, shared by the organiser's route and by the scheduled draw in the jobs Lambda (FR-10.3). The caller has already
 * decided who may start it. A failure result may name people, so it is only ever shown to an organiser.
 */
export async function runDrawCore(deps: Deps, groupId: string, meta: MetaItem): Promise<DrawResult> {
  if (meta.exchangeType === 'white-elephant') throw invalid('A white elephant group has no draw. Set the turn order instead.');
  if (!(PRE_DRAW_STATES as readonly string[]).includes(meta.state)) throw conflict('The draw has already run for this group.');

  const [memberItems, wishItems, offLimits] = await Promise.all([
    queryPrefix(deps, groupId, PREFIX.member),
    queryPrefix(deps, groupId, PREFIX.wish, ['SK']),
    loadOffLimits(deps, groupId),
  ]);
  const members = memberItems.map((m) => m as MemberItem).filter(isParticipant);
  if (members.length < LIMITS.minGroupSize) {
    const waiting = memberItems.filter((m) => m.status === 'invited' && m.participates !== false).length;
    return {
      ok: false,
      reason: `A draw needs at least ${LIMITS.minGroupSize} members who have joined and added an address. ${members.length} so far.`,
      suggestions: [waiting > 0 ? `${waiting} invited ${waiting === 1 ? 'person has' : 'people have'} not added an address yet.` : 'Invite more people.'],
    };
  }
  const counts = new Map<string, number>();
  for (const w of wishItems) {
    const uid = w.SK.split('#')[1]!;
    counts.set(uid, (counts.get(uid) ?? 0) + 1);
  }
  const short = members.filter((m) => (counts.get(m.userId) ?? 0) < LIMITS.wishlistMin);
  if (short.length > 0) {
    // FR-4.9: blocked, with names, because only the organiser can see this answer.
    return {
      ok: false,
      reason: `${short.map((m) => m.displayName).join(', ')} ${short.length === 1 ? 'has' : 'have'} fewer than ${LIMITS.wishlistMin} wishlist items.`,
      suggestions: ['Ask them to finish their wishlist, or mark them as out.'],
    };
  }

  const memberIds = members.map((m) => m.userId);
  const idSet = new Set(memberIds);
  const [preferences, previousPairs] = await Promise.all([
    meta.matchMode === 'choose' ? loadPreferences(deps, groupId, idSet) : Promise.resolve({}),
    meta.previousGroupId ? loadPreviousPairs(deps, meta.previousGroupId, idSet) : Promise.resolve([] as Pair[]),
  ]);
  const outcome = runDraw({
    members: members.map((m) => ({ id: m.userId, name: m.displayName })),
    offLimits: bothWays(offLimits),
    allowReciprocal: meta.allowReciprocal,
    random: deps.random,
    preferences,
    previousPairs,
  });
  if (!outcome.ok) return { ok: false, reason: outcome.reason, suggestions: outcome.suggestions };
  if (outcome.usedPreviousPairs) deps.log('info', 'draw.repeated_previous_pairs', { groupId });
  const bad = checkPairs(outcome.pairs, memberIds, offLimits, meta.allowReciprocal);
  if (bad) {
    deps.log('error', 'draw.invalid_engine_result', { groupId, problem: bad });
    throw new HttpError('INTERNAL', 'The draw could not be completed. Try again.');
  }

  // Encrypt every receiver and giver. Context: group and the owner of the item.
  const threadIds = new Map(outcome.pairs.map((p) => [p.giver, deps.newId()]));
  const encrypted = await mapLimit(outcome.pairs, 8, async (p) => ({
    p,
    receiver: await encryptFor(deps, 'receiver', p.receiver, groupId, p.giver),
    giver: await encryptFor(deps, 'giver', p.giver, groupId, p.receiver),
  }));

  const newVersion = meta.version + 1;
  const drawnAt = deps.now().toISOString();
  const ops: WriteOp[] = [
    {
      type: 'update',
      key: keyOf(groupPk(groupId), SK.meta),
      update: { set: { state: 'DRAWN', drawnAt }, add: { version: 1 } },
      cond: cond.and(cond.eq('version', meta.version), cond.oneOf('state', [...PRE_DRAW_STATES])),
    },
  ];
  for (const e of encrypted) {
    const threadId = threadIds.get(e.p.giver)!;
    ops.push({
      type: 'put',
      item: { PK: groupPk(groupId), SK: SK.gives(e.p.giver), receiver: e.receiver, version: newVersion, threadId, closedThreads: [] },
      cond: cond.itemAbsent(),
    });
    ops.push({
      type: 'put',
      item: { PK: groupPk(groupId), SK: SK.getsFrom(e.p.receiver), giver: e.giver, version: newVersion, threadId, closedThreads: [] },
      cond: cond.itemAbsent(),
    });
  }
  for (const m of members) ops.push({ type: 'put', item: noticeItem(deps, groupId, m.userId, 'DRAW_READY', NOTICE_TEXT.DRAW_READY) });
  if (ops.length > 100) throw new HttpError('INTERNAL', 'The group is too large to draw.');

  try {
    await deps.store.transact(ops);
  } catch (e) {
    if (e instanceof ConditionFailedError) throw conflict('The draw already ran, or the group changed while drawing. Reload to see the current state.');
    throw e;
  }
  deps.log('info', 'draw.done', { groupId, members: members.length });
  await addActivity(deps, groupId, 'draw_done', 'The draw is done. Check your notices.');
  // FR-7.1: "draw complete" email, no names. Preferences are no longer needed once the draw is saved.
  await bestEffort(deps, 'mail.enqueue_failed', () => deps.mail.enqueue({ template: 'draw_ready', groupId, userIds: memberIds }));
  return { ok: true };
}
