import { LIMITS } from '../../../../src/domain/types';
import { repairAssignments, type Pair } from '../../../../src/domain/draw';
import { ConditionFailedError, conflict, forbidden, HttpError, invalid } from '../errors';
import { checkPairs } from '../invariants';
import { groupPk, keyOf, PREFIX, SK } from '../keys';
import { DRAWN_STATES, PRE_DRAW_STATES } from '../limits';
import { asItem, isParticipant, type GetsFromItem, type GivesItem, type MemberItem, type MetaItem } from '../model';
import { cond, type Deps, type Item, type Request, type WriteOp } from '../ports';
import * as v from '../validate';
import { bothWays } from './draw';
import { bestEffort, decryptFor, encryptFor, loadOffLimits, mapLimit, noticeItem, NOTICE_TEXT, queryPrefix, requireMember, requireOrganiser } from './common';

const MAX_ATTEMPTS = 3;

/** Organiser marks a member out (FR-2.8). Before the draw this only removes them. After the draw it runs the repair. */
export async function markMemberOut(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const targetId = v.idParam(req.params.userId, 'user id');
  const { meta } = await requireOrganiser(deps, groupId, req.userId);
  const target = await deps.store.get(keyOf(groupPk(groupId), SK.member(targetId)));
  if (!target || target.status === 'out') throw invalid('That person is not an active member of this group.');
  if (targetId === meta.organiserId && (PRE_DRAW_STATES as readonly string[]).includes(meta.state)) {
    throw invalid('The organiser cannot be removed before the draw. Edit the group instead.');
  }
  if ((PRE_DRAW_STATES as readonly string[]).includes(meta.state)) {
    await removeBeforeDraw(deps, groupId, targetId);
    return { body: { ok: true } };
  }
  await repairAfterDropout(deps, groupId, targetId);
  return { body: { ok: true } };
}

/** FR-6.7: a giver withdraws after the draw. Runs the same repair. */
export async function leaveAfterDraw(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireMember(deps, groupId, req.userId);
  if ((PRE_DRAW_STATES as readonly string[]).includes(meta.state)) throw conflict('The draw has not run. Leave the group instead.');
  await repairAfterDropout(deps, groupId, req.userId);
  return { body: { ok: true } };
}

async function removeBeforeDraw(deps: Deps, groupId: string, userId: string) {
  const wishes = await queryPrefix(deps, groupId, PREFIX.wishOf(userId), ['SK']);
  const ops: WriteOp[] = [
    { type: 'update', key: keyOf(groupPk(groupId), SK.member(userId)), update: { set: { status: 'out' }, remove: ['address', 'phone'] }, cond: cond.itemExists() },
    ...wishes.map((w): WriteOp => ({ type: 'delete', key: { PK: w.PK, SK: w.SK } })),
    { type: 'check', key: keyOf(groupPk(groupId), SK.meta), cond: cond.oneOf('state', [...PRE_DRAW_STATES]) },
  ];
  try {
    await deps.store.transact(ops);
  } catch (e) {
    if (e instanceof ConditionFailedError) throw conflict('The draw has just run. Try again.');
    throw e;
  }
}

/**
 * FR-6.x. Re-reads the group, runs the repair engine, checks the result, and saves only the changed assignments in one
 * transaction guarded by the group's version (NFR-5). If another change wins the race the whole step is retried on fresh data.
 */
export async function repairAfterDropout(deps: Deps, groupId: string, dropoutId: string): Promise<void> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const changed = await tryRepair(deps, groupId, dropoutId);
    if (changed) {
      // FR-7.1: "assignment updated" email to the givers whose receiver changed. No names, no reason.
      if (changed.length > 0) await bestEffort(deps, 'mail.enqueue_failed', () => deps.mail.enqueue({ template: 'assignment_updated', groupId, userIds: changed }));
      return;
    }
    deps.log('warn', 'repair.retry', { groupId, attempt });
  }
  throw conflict('Another change to the group was in progress. Try again.');
}

async function tryRepair(deps: Deps, groupId: string, dropoutId: string): Promise<string[] | null> {
  const metaItem = await deps.store.get(keyOf(groupPk(groupId), SK.meta));
  if (!metaItem) throw forbidden();
  const meta = asItem<MetaItem>(metaItem);
  if (!(DRAWN_STATES as readonly string[]).includes(meta.state) || meta.state === 'DELIVERED') {
    throw conflict('Matches can only be repaired while the group is drawn or shopping.');
  }
  const [memberItems, offLimits, givesItems] = await Promise.all([
    queryPrefix(deps, groupId, PREFIX.member),
    loadOffLimits(deps, groupId),
    queryPrefix(deps, groupId, 'GIVES#'),
  ]);
  const members = memberItems.map((m) => m as MemberItem);
  const dropout = members.find((m) => m.userId === dropoutId);
  if (!dropout || dropout.status === 'out' || !dropout.participates) throw invalid('That person is not part of the draw.');

  // Decrypt the current assignments in memory (the one place besides reveal that reads receivers).
  const oldGives = new Map<string, GivesItem>();
  const pairs: Pair[] = await mapLimit(givesItems, 8, async (g) => {
    const giver = g.SK.slice('GIVES#'.length);
    oldGives.set(giver, asItem<GivesItem>(g));
    return { giver, receiver: await decryptFor(deps, 'receiver', asItem<GivesItem>(g).receiver, groupId, giver) };
  });

  const survivors = members.filter((m) => isParticipant(m) && m.userId !== dropoutId);
  if (survivors.length < LIMITS.minGroupSize) {
    throw conflict(`Fewer than ${LIMITS.minGroupSize} people would remain, so matches cannot be repaired. Cancel this round instead.`);
  }
  const outcome = repairAssignments({
    pairs,
    dropout: dropoutId,
    members: survivors.map((m) => ({ id: m.userId, name: m.displayName })),
    offLimits: bothWays(offLimits),
    allowReciprocal: meta.allowReciprocal,
    random: deps.random,
  });
  if (!outcome.ok) {
    throw conflict(
      outcome.reason === 'GROUP_TOO_SMALL'
        ? `Fewer than ${LIMITS.minGroupSize} people would remain, so matches cannot be repaired. Cancel this round instead.`
        : 'No valid way to re-match the group was found. Loosen an off-limits pair or cancel this round.',
    );
  }
  const bad = checkPairs(outcome.pairs, survivors.map((m) => m.userId), offLimits, meta.allowReciprocal);
  if (bad) {
    deps.log('error', 'repair.invalid_engine_result', { groupId, problem: bad });
    throw new HttpError('INTERNAL', 'The repair could not be completed. Try again.');
  }

  const oldMap = new Map(pairs.map((p) => [p.giver, p.receiver]));
  const changedPairs = outcome.pairs.filter((p) => oldMap.get(p.giver) !== p.receiver);
  const newVersion = meta.version + 1;
  const ops: WriteOp[] = [
    {
      type: 'update',
      key: keyOf(groupPk(groupId), SK.meta),
      update: { add: { version: 1 }, set: { updatedAt: deps.now().toISOString() } },
      cond: cond.and(cond.eq('version', meta.version), cond.oneOf('state', ['DRAWN', 'SHOPPING'])),
    },
  ];
  // The dropout: out of the group (the organiser stays as organiser but stops taking part), data removed.
  const isOrganiserDropout = dropoutId === meta.organiserId;
  ops.push({
    type: 'update',
    key: keyOf(groupPk(groupId), SK.member(dropoutId)),
    update: isOrganiserDropout ? { set: { participates: false }, remove: ['address', 'phone'] } : { set: { status: 'out' }, remove: ['address', 'phone'] },
    cond: cond.and(cond.itemExists(), cond.ne('status', 'out')),
  });
  ops.push({ type: 'delete', key: keyOf(groupPk(groupId), SK.gives(dropoutId)) });
  ops.push({ type: 'delete', key: keyOf(groupPk(groupId), SK.getsFrom(dropoutId)) });

  // Only changed assignments are written. Every other GIVES and GETSFROM item stays byte-identical (FR-6.5).
  const currentGetsFrom = new Map<string, GetsFromItem>();
  const receivers = changedPairs.map((p) => p.receiver);
  await Promise.all(
    receivers.map(async (r) => {
      const i = await deps.store.get(keyOf(groupPk(groupId), SK.getsFrom(r)));
      if (i) currentGetsFrom.set(r, asItem<GetsFromItem>(i));
    }),
  );
  const encrypted = await mapLimit(changedPairs, 8, async (p) => ({
    p,
    receiver: await encryptFor(deps, 'receiver', p.receiver, groupId, p.giver),
    giver: await encryptFor(deps, 'giver', p.giver, groupId, p.receiver),
  }));
  const notices: Item[] = [];
  for (const e of encrypted) {
    const threadId = deps.newId();
    const og = oldGives.get(e.p.giver);
    const ogf = currentGetsFrom.get(e.p.receiver);
    ops.push({
      type: 'put',
      item: {
        PK: groupPk(groupId), SK: SK.gives(e.p.giver), receiver: e.receiver, version: newVersion, threadId,
        closedThreads: og ? [...(og.closedThreads ?? []), og.threadId] : [],
      },
      cond: og ? cond.eq('version', og.version) : cond.itemAbsent(),
    });
    ops.push({
      type: 'put',
      item: {
        PK: groupPk(groupId), SK: SK.getsFrom(e.p.receiver), giver: e.giver, version: newVersion, threadId,
        closedThreads: ogf ? [...(ogf.closedThreads ?? []), ogf.threadId] : [],
      },
      cond: ogf ? cond.eq('version', ogf.version) : cond.itemAbsent(),
    });
    // FR-6.6: "your assignment was updated", no reason, no names.
    notices.push(noticeItem(deps, groupId, e.p.giver, 'ASSIGNMENT_UPDATED', NOTICE_TEXT.ASSIGNMENT_UPDATED));
  }
  const room = 100 - ops.length;
  const inTx = notices.length <= room ? notices : [];
  for (const n of inTx) ops.push({ type: 'put', item: n });

  try {
    await deps.store.transact(ops);
  } catch (e) {
    if (e instanceof ConditionFailedError) return null;
    throw e;
  }

  // Best-effort clean-up and any notices that did not fit in the transaction. The repair itself is already saved.
  const after: Array<{ type: 'put'; item: Item } | { type: 'delete'; key: { PK: string; SK: string } }> = [];
  if (inTx.length === 0) for (const n of notices) after.push({ type: 'put', item: n });
  const wishes = await queryPrefix(deps, groupId, PREFIX.wishOf(dropoutId), ['SK']);
  for (const w of wishes) after.push({ type: 'delete', key: { PK: w.PK, SK: w.SK } });
  if (after.length) {
    try {
      await deps.store.batchWrite(after);
    } catch (e) {
      deps.log('warn', 'repair.cleanup_failed', { groupId, error: e instanceof Error ? e.name : 'unknown' });
    }
  }
  deps.log('info', 'repair.done', { groupId, changed: changedPairs.length });
  return changedPairs.map((p) => p.giver);
}
