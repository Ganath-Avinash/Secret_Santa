import type { MembershipInput } from '../../../../src/domain/types';
import { conflict, ConditionFailedError, forbidden } from '../errors';
import { groupPk, keyOf, PREFIX, SK } from '../keys';
import { isDrawnState, isPreDraw } from '../model';
import { cond, type Deps, type Request, type WriteOp } from '../ports';
import * as v from '../validate';
import { decryptFor, encryptFor, queryPrefix, requireMember } from './common';

export async function saveMembership(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireMember(deps, groupId, req.userId);
  if (meta.state === 'CLOSED') throw conflict('This group is closed.');
  const o = v.asObject(req.body);
  const displayName = v.text(o.displayName, 'displayName', { max: 60 });
  const address = v.text(o.address, 'address', { max: 300 });
  const phone = v.phone(o.phone);
  const [encAddress, encPhone] = await Promise.all([
    encryptFor(deps, 'address', address, groupId, req.userId),
    phone ? encryptFor(deps, 'phone', phone, groupId, req.userId) : Promise.resolve(undefined),
  ]);
  try {
    await deps.store.update(
      keyOf(groupPk(groupId), SK.member(req.userId)),
      {
        set: { displayName, address: encAddress, ...(encPhone ? { phone: encPhone } : {}), status: 'active' },
        remove: encPhone ? [] : ['phone'],
      },
      cond.and(cond.itemExists(), cond.ne('status', 'out')),
    );
  } catch (e) {
    if (e instanceof ConditionFailedError) throw forbidden('You are no longer part of this group.');
    throw e;
  }
  return { body: { ok: true } };
}

/** Own membership only; the address is decrypted for its owner. */
export async function getMyMembership(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { member } = await requireMember(deps, groupId, req.userId);
  if (!member.address) return { body: null };
  const input: MembershipInput = {
    displayName: member.displayName,
    address: await decryptFor(deps, 'address', member.address, groupId, req.userId),
  };
  if (member.phone) input.phone = await decryptFor(deps, 'phone', member.phone, groupId, req.userId);
  return { body: input };
}

/** FR-3.6: leave before the draw. After the draw the repair route is used instead. */
export async function leaveGroup(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta, isOrganiser } = await requireMember(deps, groupId, req.userId);
  if (isOrganiser) throw conflict('The organiser cannot leave the group.');
  if (isDrawnState(meta.state) || !isPreDraw(meta.state)) throw conflict('The draw has run. Use "withdraw" instead so your match can be repaired.');
  await leaveBeforeDraw(deps, groupId, req.userId);
  return { body: { ok: true } };
}

/** Removes a member and their wishlist, wishes and notices in one transaction that fails if the draw has just run. */
export async function leaveBeforeDraw(deps: Deps, groupId: string, userId: string, extra: WriteOp[] = []): Promise<void> {
  const wishes = await queryPrefix(deps, groupId, PREFIX.wishOf(userId), ['SK']);
  const ops: WriteOp[] = [
    { type: 'delete', key: keyOf(groupPk(groupId), SK.member(userId)) },
    { type: 'delete', key: keyOf(groupPk(groupId), SK.pref(userId)) },
    ...extra,
    ...wishes.map((w): WriteOp => ({ type: 'delete', key: { PK: w.PK, SK: w.SK } })),
    // If the draw starts at the same moment, this fails rather than leaving a dangling assignment.
    { type: 'check', key: keyOf(groupPk(groupId), SK.meta), cond: cond.oneOf('state', ['DRAFT', 'OPEN', 'WISHLISTS']) },
  ];
  try {
    await deps.store.transact(ops);
  } catch (e) {
    if (e instanceof ConditionFailedError) throw conflict('The draw has just run. Use "withdraw" instead.');
    throw e;
  }
}
