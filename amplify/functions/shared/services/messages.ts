import type { MessageItem, Notice } from '../../../../src/domain/types';
import { LIMITS } from '../../../../src/domain/types';
import { conflict, ConditionFailedError, invalid, notFound } from '../errors';
import { groupPk, keyOf, PREFIX, SK } from '../keys';
import { RATE } from '../limits';
import { asItem, isDrawnState, type GetsFromItem, type GivesItem } from '../model';
import { cond, type Deps, type Item, type Request } from '../ports';
import * as v from '../validate';
import { consumeRate, decryptFor, noticeItem, NOTICE_TEXT, queryPrefix, requireMember } from './common';

interface Thread {
  threadId: string;
  /** Which seat the caller holds in this thread. */
  seat: 'giver' | 'receiver';
  closed: boolean;
}

/** The caller's threads: the current one in each seat, plus closed ones left behind by repairs (FR-8.6). */
async function myThreads(deps: Deps, groupId: string, userId: string): Promise<Thread[]> {
  const [g, gf] = await Promise.all([
    deps.store.get(keyOf(groupPk(groupId), SK.gives(userId))),
    deps.store.get(keyOf(groupPk(groupId), SK.getsFrom(userId))),
  ]);
  const out: Thread[] = [];
  if (g) {
    const gi = asItem<GivesItem>(g);
    out.push({ threadId: gi.threadId, seat: 'giver', closed: false });
    for (const t of gi.closedThreads ?? []) out.push({ threadId: t, seat: 'giver', closed: true });
  }
  if (gf) {
    const gfi = asItem<GetsFromItem>(gf);
    out.push({ threadId: gfi.threadId, seat: 'receiver', closed: false });
    for (const t of gfi.closedThreads ?? []) out.push({ threadId: t, seat: 'receiver', closed: true });
  }
  return out;
}

/** Stored direction: toReceiver (written by the giver) or toGiver (written by the receiver). Never a sender id (FR-8.3). */
function toView(i: Item, t: Thread): MessageItem {
  const toReceiver = i.direction === 'toReceiver';
  const m: MessageItem = {
    id: String(i.id),
    threadId: t.threadId,
    createdAt: String(i.createdAt),
    direction: toReceiver ? 'fromSanta' : 'fromReceiver',
    body: String(i.body),
    mine: t.seat === 'giver' ? toReceiver : !toReceiver,
  };
  if (t.closed) m.closed = true;
  return m;
}

export async function listMessages(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  await requireMember(deps, groupId, req.userId);
  const threads = await myThreads(deps, groupId, req.userId);
  const lists = await Promise.all(
    threads.map(async (t) => (await queryPrefix(deps, groupId, PREFIX.msgOf(t.threadId))).map((i) => toView(i, t))),
  );
  const all = lists.flat().sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));
  return { body: all };
}

export async function sendMessage(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireMember(deps, groupId, req.userId);
  const o = v.asObject(req.body);
  const body = v.text(o.body, 'body', { max: LIMITS.messageMax });
  const as = o.as;
  if (as !== 'santa' && as !== 'receiver') throw invalid('as must be "santa" or "receiver".');
  if (!isDrawnState(meta.state)) throw conflict('Messages open after the draw.');
  const seat = as === 'santa' ? 'giver' : 'receiver';
  const thread = (await myThreads(deps, groupId, req.userId)).find((t) => t.seat === seat && !t.closed);
  if (!thread) throw conflict(as === 'santa' ? 'You have no receiver to write to.' : 'You have no Secret Santa to reply to.');
  if (seat === 'receiver') {
    const first = await deps.store.query(groupPk(groupId), { skPrefix: PREFIX.msgOf(thread.threadId), limit: 1, attrs: ['SK'] });
    if (first.length === 0) throw conflict('Your Secret Santa has not written yet. You can reply once they do.');
  }
  await consumeRate(deps, req.userId, `msg#${groupId}`, RATE.message.limit, RATE.message.windowSec);
  const now = deps.now();
  const id = `${String(now.getTime()).padStart(13, '0')}-${deps.newId().slice(0, 8)}`;
  await deps.store.put({
    PK: groupPk(groupId),
    SK: SK.msg(thread.threadId, id),
    id,
    body,
    direction: seat === 'giver' ? 'toReceiver' : 'toGiver',
    createdAt: now.toISOString(),
  });
  return { status: 201, body: { ok: true, id } };
}

export async function reportMessage(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const messageId = v.idParam(req.params.messageId, 'message id');
  await requireMember(deps, groupId, req.userId);
  for (const t of await myThreads(deps, groupId, req.userId)) {
    const key = keyOf(groupPk(groupId), SK.msg(t.threadId, messageId));
    const m = await deps.store.get(key);
    if (!m) continue;
    const toMe = t.seat === 'receiver' ? m.direction === 'toReceiver' : m.direction === 'toGiver';
    if (!toMe) throw invalid('You can only report messages sent to you.');
    await deps.store.update(key, { set: { reported: true } });
    return { body: { ok: true } };
  }
  throw notFound('Message not found.');
}

/** FR-7.3: anonymous nudge to the receiver about their wishlist. The notice names nobody. At most one a day. */
export async function sendNudge(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireMember(deps, groupId, req.userId);
  if (!isDrawnState(meta.state)) throw conflict('Nudges open after the draw.');
  const g = await deps.store.get(keyOf(groupPk(groupId), SK.gives(req.userId)));
  if (!g) throw conflict('You have no receiver to nudge.');
  const receiverId = await decryptFor(deps, 'receiver', asItem<GivesItem>(g).receiver, groupId, req.userId);
  await consumeRate(deps, req.userId, `nudge#${groupId}`, RATE.nudge.limit, RATE.nudge.windowSec);
  const n: Notice['kind'] = 'NUDGE';
  await deps.store.put(noticeItem(deps, groupId, receiverId, n, NOTICE_TEXT.NUDGE));
  return { body: { ok: true } };
}

/** FR-8.5: one thank-you from the receiver, after delivery. The giver is told, the receiver never learns who they are. */
export async function thankYou(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  await requireMember(deps, groupId, req.userId);
  const body = v.text(v.asObject(req.body).body, 'body', { max: LIMITS.messageMax });
  const gf = await deps.store.get(keyOf(groupPk(groupId), SK.getsFrom(req.userId)));
  if (!gf) throw conflict('You have no gift to thank anyone for.');
  const giverId = await decryptFor(deps, 'giver', asItem<GetsFromItem>(gf).giver, groupId, req.userId);
  const buy = await deps.store.get(keyOf(groupPk(groupId), SK.buy(giverId)));
  if (!buy || buy.status !== 'delivered') throw conflict('You can say thank you once you have confirmed delivery.');
  try {
    await deps.store.transact([
      { type: 'put', item: { PK: groupPk(groupId), SK: SK.thanks(req.userId), createdAt: deps.now().toISOString() }, cond: cond.itemAbsent() },
      { type: 'put', item: noticeItem(deps, groupId, giverId, 'THANK_YOU', body) },
    ]);
  } catch (e) {
    if (e instanceof ConditionFailedError) throw conflict('You already said thank you.');
    throw e;
  }
  return { body: { ok: true } };
}
