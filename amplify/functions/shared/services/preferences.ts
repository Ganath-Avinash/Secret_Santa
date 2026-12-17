import type { Preferences } from '../../../../src/domain/types';
import { conflict, ConditionFailedError, invalid } from '../errors';
import { groupPk, keyOf, PREFIX, SK } from '../keys';
import { PRE_DRAW_STATES, RELEASE3 } from '../limits';
import { isPreDraw } from '../model';
import { cond, type Deps, type Request } from '../ports';
import * as v from '../validate';
import { decryptFor, encryptFor, mapLimit, queryPrefix, requireMember } from './common';

/** The members a caller could name: joined or invited, not out, taking part, and not the caller. */
async function candidates(deps: Deps, groupId: string): Promise<Set<string>> {
  const members = await queryPrefix(deps, groupId, PREFIX.member, ['status', 'participates']);
  return new Set(members.filter((m) => m.status !== 'out' && m.participates !== false).map((m) => m.SK.slice(PREFIX.member.length)));
}

async function readOwn(deps: Deps, groupId: string, userId: string): Promise<string[]> {
  const item = await deps.store.get(keyOf(groupPk(groupId), SK.pref(userId)));
  if (!item || typeof item.wants !== 'string') return [];
  try {
    const list: unknown = JSON.parse(await decryptFor(deps, 'prefs', item.wants, groupId, userId));
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** FR-2.9. Own wishes only, filtered to people who are still in the group. */
export async function getPreferences(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  await requireMember(deps, groupId, req.userId);
  const [own, who] = await Promise.all([readOwn(deps, groupId, req.userId), candidates(deps, groupId)]);
  const body: Preferences = { wantToGive: own.filter((u) => who.has(u) && u !== req.userId) };
  return { body };
}

/**
 * Saves up to 3 people the caller would like to give to. The wishes are encrypted (they say something about a person's choices) and
 * the organiser's dashboard never reads them. Only the draw reads them, and only to order candidates; the rules still win (FR-2.9).
 */
export async function savePreferences(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireMember(deps, groupId, req.userId);
  if (meta.matchMode !== 'choose') throw conflict('This group draws at random. Choosing is not switched on.');
  if (!isPreDraw(meta.state)) throw conflict('Wishes cannot change after the draw.');
  const o = v.asObject(req.body);
  const raw = o.wantToGive;
  if (!Array.isArray(raw) || raw.length > RELEASE3.maxPreferences) throw invalid(`wantToGive must be a list of at most ${RELEASE3.maxPreferences} people.`);
  const ids = raw.map((x) => v.idParam(x, 'user id'));
  if (new Set(ids).size !== ids.length) throw invalid('Each person can be listed once.');
  if (ids.includes(req.userId)) throw invalid('You cannot choose yourself.');
  const who = await candidates(deps, groupId);
  for (const u of ids) if (!who.has(u)) throw invalid('Everyone you choose must be a member of the group.');
  const key = keyOf(groupPk(groupId), SK.pref(req.userId));
  const check = { type: 'check' as const, key: keyOf(groupPk(groupId), SK.meta), cond: cond.oneOf('state', [...PRE_DRAW_STATES]) };
  try {
    if (ids.length === 0) {
      await deps.store.transact([{ type: 'delete', key }, check]);
    } else {
      const wants = await encryptFor(deps, 'prefs', JSON.stringify(ids), groupId, req.userId);
      await deps.store.transact([{ type: 'put', item: { ...key, wants, updatedAt: deps.now().toISOString() } }, check]);
    }
  } catch (e) {
    if (e instanceof ConditionFailedError) throw conflict('The draw has just run. Wishes can no longer change.');
    throw e;
  }
  return { body: { ok: true } };
}

/** For the draw: every taking-part member's wishes, as { giver: [receivers] }, limited to the given members. */
export async function loadPreferences(deps: Deps, groupId: string, memberIds: Set<string>): Promise<Record<string, string[]>> {
  const items = await queryPrefix(deps, groupId, PREFIX.pref);
  const out: Record<string, string[]> = {};
  await mapLimit(items, 8, async (i) => {
    const giver = i.SK.slice(PREFIX.pref.length);
    if (!memberIds.has(giver)) return;
    const wants = (await readOwn(deps, groupId, giver)).filter((u) => memberIds.has(u) && u !== giver);
    if (wants.length) out[giver] = wants;
  });
  return out;
}
