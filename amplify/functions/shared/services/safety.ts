import { conflict, invalid } from '../errors';
import { groupPk, keyOf, SK } from '../keys';
import { RATE, RELEASE3 } from '../limits';
import type { Deps, Request } from '../ports';
import * as v from '../validate';
import { consumeRate, requireMember } from './common';

/** The target must be another member who has not left. The answer never says more than "not a member". */
async function requireTarget(deps: Deps, groupId: string, callerId: string, raw: unknown): Promise<string> {
  const target = v.idParam(raw, 'user id');
  if (target === callerId) throw invalid('You cannot do this to yourself.');
  const m = await deps.store.get(keyOf(groupPk(groupId), SK.member(target)));
  if (!m || m.status === 'out' || m.participates === false) throw invalid('That person is not a member of this group.');
  return target;
}

/**
 * FR-10.5: a block adds the pair to the off-limits list used by the draw, and by any later repair. It is stored apart from the
 * organiser's list (UBLOCK#), so the organiser never learns who blocked whom. After the draw it cannot change the draw that already
 * happened; a giver who no longer wants their match can withdraw, which runs the repair with the block in force.
 */
async function addBlock(deps: Deps, groupId: string, blocker: string, target: string): Promise<void> {
  await deps.store.put({
    ...keyOf(groupPk(groupId), SK.ublock(blocker, target)),
    a: blocker, b: target, createdAt: deps.now().toISOString(),
  });
}

export async function blockUser(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireMember(deps, groupId, req.userId);
  if (meta.state === 'CLOSED') throw conflict('This group is closed.');
  const target = await requireTarget(deps, groupId, req.userId, v.asObject(req.body).userId);
  await consumeRate(deps, req.userId, `report#${groupId}`, RATE.report.limit, RATE.report.windowSec);
  await addBlock(deps, groupId, req.userId, target);
  return { body: { ok: true } };
}

/**
 * FR-10.5: record a report and block the pair. The report holds the reporter, the person reported, the reason and the time.
 * Nobody in the group, organiser included, can read it through the API: it is for the operator to review (pods have no organiser, FR-10.6).
 */
export async function reportUser(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireMember(deps, groupId, req.userId);
  if (meta.state === 'CLOSED') throw conflict('This group is closed.');
  const o = v.asObject(req.body);
  const target = await requireTarget(deps, groupId, req.userId, o.userId);
  const reason = v.text(o.reason, 'reason', { max: RELEASE3.reportReasonMax });
  await consumeRate(deps, req.userId, `report#${groupId}`, RATE.report.limit, RATE.report.windowSec);
  await deps.store.put({
    ...keyOf(groupPk(groupId), SK.report(req.userId, target)),
    reporter: req.userId, target, reason, createdAt: deps.now().toISOString(),
  });
  await addBlock(deps, groupId, req.userId, target);
  deps.log('info', 'report.recorded', { groupId });
  return { body: { ok: true } };
}

