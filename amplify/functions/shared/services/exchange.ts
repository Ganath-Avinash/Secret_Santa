import type { ActivityItem, SantaReveal, TurnOrder } from '../../../../src/domain/types';
import { conflict, ConditionFailedError, invalid } from '../errors';
import { groupPk, keyOf, PREFIX, SK } from '../keys';
import { ACTIVITY_PAGE, ANNOUNCEMENT_MAX, DEFAULT_STEAL_LIMIT, MIN_TURN_ORDER_MEMBERS, PRE_DRAW_STATES } from '../limits';
import { asItem, isParticipant, type GetsFromItem, type MemberItem, type MetaItem } from '../model';
import { cond, type Deps, type Request } from '../ports';
import * as v from '../validate';
import { activityItem, decryptFor, queryPrefix, requireMember, requireOrganiser } from './common';

/** Phase B. Every member of the group may read the feed; it holds no assignment data (see activityItem). */
export async function listActivity(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  await requireMember(deps, groupId, req.userId);
  const items = await deps.store.query(groupPk(groupId), { skPrefix: PREFIX.activity, reverse: true, limit: ACTIVITY_PAGE });
  const out: ActivityItem[] = items.map((i) => ({ id: String(i.id), at: String(i.at), kind: i.kind as ActivityItem['kind'], text: String(i.text) }));
  return { body: out };
}

export async function postAnnouncement(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireOrganiser(deps, groupId, req.userId);
  const text = v.plainText(v.asObject(req.body).text, 'text', ANNOUNCEMENT_MAX);
  if (meta.state === 'CLOSED') throw conflict('This group is closed.');
  await deps.store.put(activityItem(deps, groupId, 'announcement', text));
  return { status: 201, body: { ok: true } };
}

interface TurnOrderItem {
  order: Array<{ userId: string; displayName: string }>;
}

function toTurnOrder(meta: MetaItem, stored: TurnOrderItem | undefined, userId: string): TurnOrder {
  const stealLimit = meta.stealLimit ?? DEFAULT_STEAL_LIMIT;
  if (!stored) return { set: false, order: [], stealLimit };
  const order = stored.order.map((e, i) => ({ position: i + 1, userId: e.userId, displayName: e.displayName }));
  const mine = order.find((e) => e.userId === userId);
  const t: TurnOrder = { set: true, order, stealLimit };
  if (mine) t.myPosition = mine.position;
  return t;
}

const needWhiteElephant = (meta: MetaItem) => {
  if (meta.exchangeType !== 'white-elephant') throw invalid('This group is not a white elephant exchange.');
};

/** Organiser sets a random order once. The write is conditional, so two taps cannot produce two orders. Names and positions only. */
export async function setTurnOrder(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireOrganiser(deps, groupId, req.userId);
  needWhiteElephant(meta);
  if (!(PRE_DRAW_STATES as readonly string[]).includes(meta.state)) throw conflict('The turn order is already set.');
  const members = (await queryPrefix(deps, groupId, PREFIX.member, ['userId', 'displayName', 'status', 'participates']))
    .map((m) => m as MemberItem)
    .filter(isParticipant);
  if (members.length < MIN_TURN_ORDER_MEMBERS) throw conflict(`A turn order needs at least ${MIN_TURN_ORDER_MEMBERS} members who have joined. ${members.length} so far.`);
  const shuffled = members.map((m) => ({ userId: m.userId, displayName: m.displayName }));
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(deps.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  const now = deps.now().toISOString();
  try {
    await deps.store.transact([
      { type: 'put', item: { PK: groupPk(groupId), SK: SK.turnOrder, order: shuffled, setAt: now }, cond: cond.itemAbsent() },
      {
        type: 'update',
        key: keyOf(groupPk(groupId), SK.meta),
        update: { set: { state: 'DRAWN', drawnAt: now }, add: { version: 1 } },
        cond: cond.and(cond.eq('version', meta.version), cond.oneOf('state', [...PRE_DRAW_STATES])),
      },
      { type: 'put', item: activityItem(deps, groupId, 'turn_order_set', 'The turn order is set. Check your position.') },
    ]);
  } catch (e) {
    if (e instanceof ConditionFailedError) throw conflict('The turn order was already set, or the group changed. Reload and try again.');
    throw e;
  }
  return { status: 201, body: toTurnOrder(meta, { order: shuffled }, req.userId) };
}

export async function getTurnOrder(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireMember(deps, groupId, req.userId);
  needWhiteElephant(meta);
  const stored = await deps.store.get(keyOf(groupPk(groupId), SK.turnOrder));
  return { body: toTurnOrder(meta, stored as unknown as TurnOrderItem | undefined, req.userId) };
}

/**
 * After the exchange (DELIVERED or CLOSED), and only if the organiser allowed it, the caller learns their own Santa's name.
 * Before that, GETSFROM is not read and nothing is decrypted. The caller id comes from the token, so only your own Santa can be asked for.
 */
export async function getSantaReveal(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireMember(deps, groupId, req.userId);
  const none: SantaReveal = { santaName: null };
  const open = (meta.exchangeType ?? 'secret-santa') === 'secret-santa' && meta.revealAfterExchange === true && (meta.state === 'DELIVERED' || meta.state === 'CLOSED');
  if (!open) return { body: none };
  const gf = await deps.store.get(keyOf(groupPk(groupId), SK.getsFrom(req.userId)));
  if (!gf) return { body: none };
  const giverId = await decryptFor(deps, 'giver', asItem<GetsFromItem>(gf).giver, groupId, req.userId);
  const giver = await deps.store.get(keyOf(groupPk(groupId), SK.member(giverId)));
  if (!giver) return { body: none };
  return { body: { santaName: asItem<MemberItem>(giver).displayName } satisfies SantaReveal };
}
