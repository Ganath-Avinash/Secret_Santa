import type { GroupState } from '../../../../src/domain/types';
import { conflict, ConditionFailedError, notFound } from '../errors';
import { cleanupPk, groupPk, invitePk, keyOf, PREFIX, SK, userPk } from '../keys';
import { INVITE_TTL_DAYS, RELEASE3 } from '../limits';
import { asItem, type MemberItem, type MetaItem } from '../model';
import { cond, type Deps, type Item, type Request } from '../ports';
import * as v from '../validate';
import { addActivity, addDays, noticeItem, queryPrefix, requireOrganiser } from './common';
import { cancelSchedules, syncSchedules } from './schedule';

/**
 * FR-2.10, SDD 4.3: any state to CLOSED. Addresses are deleted RELEASE3.addressRetentionDays later by the daily job; the day bucket item
 * written here is how the job finds the group without scanning the table. Guarded by the group version, retried on a lost race.
 */
export async function closeGroupCore(deps: Deps, groupId: string): Promise<MetaItem> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const m = await deps.store.get(keyOf(groupPk(groupId), SK.meta));
    if (!m) throw notFound('Group not found.');
    const meta = asItem<MetaItem>(m);
    if (meta.state === 'CLOSED') return meta;
    const now = deps.now();
    const dueSec = Math.floor(now.getTime() / 1000) + RELEASE3.addressRetentionDays * 86_400;
    const dueDay = new Date(dueSec * 1000).toISOString().slice(0, 10);
    try {
      await deps.store.transact([
        {
          type: 'update',
          key: keyOf(groupPk(groupId), SK.meta),
          update: { set: { state: 'CLOSED' satisfies GroupState, closedAt: now.toISOString() }, add: { version: 1 } },
          cond: cond.and(cond.eq('version', meta.version), cond.ne('state', 'CLOSED')),
        },
        { type: 'put', item: { ...keyOf(cleanupPk(dueDay), `GROUP#${groupId}`), kind: 'group', groupId, ttl: dueSec + 14 * 86_400 } },
      ]);
    } catch (e) {
      if (e instanceof ConditionFailedError) continue;
      throw e;
    }
    await cancelSchedules(deps, groupId);
    await addActivity(deps, groupId, 'group_closed', 'The organiser closed the group.');
    deps.log('info', 'group.closed', { groupId });
    return { ...meta, state: 'CLOSED', version: meta.version + 1 };
  }
  throw conflict('The group changed while closing. Try again.');
}

/** FR-2.10. Organiser only. */
export async function closeGroup(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  await requireOrganiser(deps, groupId, req.userId);
  await closeGroupCore(deps, groupId);
  return { body: { ok: true } };
}

/**
 * FR-2.10: a new round with the same people and last round's pairings excluded. Nothing about last round is copied: the new group
 * only points at the old one (previousGroupId), and the draw reads the old assignments itself, with the old group's encryption context.
 * People come over as "invited" with no address or wishlist, so each one has to opt in again.
 */
export async function startNextRound(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta, member } = await requireOrganiser(deps, groupId, req.userId);
  if (meta.state === 'DRAFT' || meta.state === 'OPEN' || meta.state === 'WISHLISTS') throw conflict('Start a new round after the draw.');
  const [members, blocks, ublocks] = await Promise.all([
    queryPrefix(deps, groupId, PREFIX.member),
    queryPrefix(deps, groupId, PREFIX.block, ['a', 'b']),
    queryPrefix(deps, groupId, PREFIX.ublock, ['a', 'b']),
  ]);
  const carry = members.map((m) => m as MemberItem).filter((m) => m.status !== 'out' && m.participates !== false);
  const ids = new Set(carry.map((m) => m.userId));
  const newId = deps.newId();
  const now = deps.now();
  const today = now.toISOString().slice(0, 10);
  const stamp = now.toISOString();
  const nowSec = Math.floor(now.getTime() / 1000);

  for (let attempt = 0; attempt < 3; attempt++) {
    const inviteCode = deps.inviteCode();
    const newMeta: MetaItem = {
      PK: groupPk(newId), SK: SK.meta, id: newId, name: `${meta.name} (next round)`.slice(0, 80),
      budgetMin: meta.budgetMin, budgetMax: meta.budgetMax, currency: meta.currency,
      // Dates are not in the request, so they start two and three weeks out. The organiser can edit them.
      wishlistDeadline: addDays(today, 14), drawDate: addDays(today, 21),
      state: 'OPEN', organiserId: req.userId, allowReciprocal: meta.allowReciprocal, occasion: meta.occasion, inviteCode,
      version: 1, createdAt: stamp, matchMode: meta.matchMode ?? 'random', previousGroupId: groupId,
      exchangeType: meta.exchangeType ?? 'secret-santa', revealAfterExchange: meta.revealAfterExchange ?? false,
      ...(meta.stealLimit !== undefined ? { stealLimit: meta.stealLimit } : {}),
    };
    const toMember = (m: MemberItem): Item => ({
      PK: groupPk(newId), SK: SK.member(m.userId), GSI1PK: userPk(m.userId), GSI1SK: groupPk(newId),
      userId: m.userId, displayName: m.displayName, status: 'invited', role: m.userId === req.userId ? 'organiser' : 'participant',
      participates: true, joinedAt: stamp,
    });
    const organiserItem: Item = member.participates
      ? toMember(member)
      : { ...toMember(member), status: 'active', participates: false };
    try {
      await deps.store.transact([
        { type: 'put', item: newMeta, cond: cond.itemAbsent() },
        { type: 'put', item: organiserItem, cond: cond.itemAbsent() },
        {
          type: 'put',
          item: { PK: invitePk(inviteCode), SK: SK.inviteGroup, groupId: newId, expiresAt: nowSec + INVITE_TTL_DAYS * 86_400, ttl: nowSec + INVITE_TTL_DAYS * 86_400 + 86_400 },
          cond: cond.itemAbsent(),
        },
      ]);
      const rest: Array<{ type: 'put'; item: Item }> = [];
      for (const m of carry) {
        if (m.userId === req.userId) continue;
        rest.push({ type: 'put', item: toMember(m) });
        rest.push({ type: 'put', item: noticeItem(deps, newId, m.userId, 'INVITED', 'You are invited to a new round of your group. Add your address and wishlist to join.') });
      }
      for (const b of [...blocks.map((x) => [x, SK.block] as const), ...ublocks.map((x) => [x, SK.ublock] as const)]) {
        const [x, sk] = b;
        const a = String(x.a);
        const c = String(x.b);
        if (ids.has(a) && ids.has(c)) rest.push({ type: 'put', item: { PK: groupPk(newId), SK: sk(a, c), a, b: c, createdAt: stamp } });
      }
      await deps.store.batchWrite(rest);
      await syncSchedules(deps, newMeta);
      deps.log('info', 'group.next_round', { groupId: newId, previous: groupId, members: carry.length });
      return { status: 201, body: { groupId: newId } };
    } catch (e) {
      if (!(e instanceof ConditionFailedError)) throw e;
    }
  }
  throw conflict('Could not start the next round. Try again.');
}

