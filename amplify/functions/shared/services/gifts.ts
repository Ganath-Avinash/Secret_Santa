import type { CancelInput, GiftStatus, GiftView, PurchaseInput, ReceivedGiftView } from '../../../../src/domain/types';
import { LIMITS } from '../../../../src/domain/types';
import { conflict, ConditionFailedError, invalid } from '../errors';
import { sanitizeProofDataUrl } from '../image';
import { cleanupPk, groupPk, keyOf, PREFIX, SK } from '../keys';
import { asItem, isDrawnState, type GetsFromItem, type GivesItem } from '../model';
import { cond, type Deps, type Item, type Request } from '../ports';
import * as v from '../validate';
import { decryptFor, noticeItem, requireMember } from './common';

const buyKey = (groupId: string, giverId: string) => keyOf(groupPk(groupId), SK.buy(giverId));

const proofKey = (groupId: string, giverId: string) => keyOf(groupPk(groupId), SK.proof(giverId));

/** The proof lives in its own item with a TTL, so it expires after 30 days without touching the purchase record. */
async function loadProof(deps: Deps, groupId: string, giverId: string): Promise<string | undefined> {
  const p = await deps.store.get(proofKey(groupId, giverId));
  if (!p || typeof p.data !== 'string') return undefined;
  if (typeof p.ttl === 'number' && p.ttl < Math.floor(deps.now().getTime() / 1000)) return undefined;
  return p.data;
}

function toGiftView(b: Item | undefined, hasProof: boolean): GiftView {
  const view: GiftView = { status: (b?.status as GiftStatus | undefined) ?? 'not_started', hasProof };
  if (typeof b?.purchasedAt === 'string') view.purchasedAt = b.purchasedAt;
  if (typeof b?.expectedBy === 'string') view.expectedBy = b.expectedBy;
  return view;
}

async function requireGiver(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const a = await requireMember(deps, groupId, req.userId);
  if (!isDrawnState(a.meta.state)) throw conflict('Gifts open after the draw.');
  const g = await deps.store.get(keyOf(groupPk(groupId), SK.gives(req.userId)));
  if (!g) throw conflict('You are not buying for anyone in this group.');
  return { groupId, ...a, gives: asItem<GivesItem>(g) };
}

export async function getGift(deps: Deps, req: Request) {
  const { groupId } = await requireGiver(deps, req);
  const [b, proof] = await Promise.all([deps.store.get(buyKey(groupId, req.userId)), loadProof(deps, groupId, req.userId)]);
  return { body: toGiftView(b, proof !== undefined) };
}

/** FR-9.1, FR-9.2. Proof is optional and has its metadata removed before it is stored. */
export async function savePurchase(deps: Deps, req: Request) {
  const { groupId, meta } = await requireGiver(deps, req);
  const o = v.asObject(req.body);
  const input: PurchaseInput = { purchasedAt: v.isoDate(o.purchasedAt, 'purchasedAt') };
  if (o.expectedBy !== undefined && o.expectedBy !== null && o.expectedBy !== '') {
    input.expectedBy = v.isoDate(o.expectedBy, 'expectedBy');
    if (Date.parse(input.expectedBy) < Date.parse(input.purchasedAt)) throw invalid('expectedBy must not be before purchasedAt.');
  }
  const proof = o.proofDataUrl ? sanitizeProofDataUrl(o.proofDataUrl) : undefined;
  const now = deps.now();
  const set: Record<string, unknown> = {
    status: 'purchased', purchasedAt: input.purchasedAt, updatedAt: now.toISOString(),
  };
  const remove = ['cancel', ...(input.expectedBy ? [] : ['expectedBy'])];
  if (input.expectedBy) set.expectedBy = input.expectedBy;
  try {
    await deps.store.update(buyKey(groupId, req.userId), { set, remove }, cond.or(cond.attrAbsent('status'), cond.ne('status', 'delivered')));
  } catch (e) {
    if (e instanceof ConditionFailedError) throw conflict('This gift is already marked as delivered.');
    throw e;
  }
  if (proof) await storeProof(deps, groupId, req.userId, proof);
  if (meta.state === 'DRAWN') {
    try {
      await deps.store.update(keyOf(groupPk(groupId), SK.meta), { set: { state: 'SHOPPING' } }, cond.eq('state', 'DRAWN'));
    } catch (e) {
      if (!(e instanceof ConditionFailedError)) throw e;
    }
  }
  const [b, p] = await Promise.all([deps.store.get(buyKey(groupId, req.userId)), loadProof(deps, groupId, req.userId)]);
  return { body: toGiftView(b, p !== undefined) };
}

/** Stored for 30 days (SDD changes for 0.3); the table's TTL attribute removes it. */
async function storeProof(deps: Deps, groupId: string, giverId: string, proof: string): Promise<void> {
  const expires = Math.floor(deps.now().getTime() / 1000) + 30 * 86_400;
  await deps.store.put({ ...proofKey(groupId, giverId), data: proof, ttl: expires });
  // The daily job reads this day bucket and deletes the proof if DynamoDB's own expiry (which can lag by up to two days) has not yet.
  const day = new Date(expires * 1000).toISOString().slice(0, 10);
  await deps.store.put({ ...keyOf(cleanupPk(day), `PROOF#${groupId}#${giverId}`), kind: 'proof', groupId, giverId, ttl: expires + 14 * 86_400 });
}

/** FR-9.2: the proof can also arrive on its own, after the purchase is saved. Metadata is removed first. */
export async function saveProof(deps: Deps, req: Request) {
  const { groupId } = await requireGiver(deps, req);
  const proof = sanitizeProofDataUrl(v.asObject(req.body).proofDataUrl);
  const b = await deps.store.get(buyKey(groupId, req.userId));
  if (!b || b.status !== 'purchased') throw conflict('Mark the gift as purchased before adding proof.');
  await storeProof(deps, groupId, req.userId, proof);
  return { body: toGiftView(b, true) };
}

/** FR-9.5. The apology reaches the receiver. The giver's name is included only when the giver chose that. */
export async function cancelOrder(deps: Deps, req: Request) {
  const { groupId, member, gives } = await requireGiver(deps, req);
  const o = v.asObject(req.body);
  const input: CancelInput = {
    message: v.text(o.message, 'message', { max: LIMITS.messageMax }),
    revealIdentity: o.revealIdentity === undefined ? false : v.bool(o.revealIdentity, 'revealIdentity'),
  };
  const current = await deps.store.get(buyKey(groupId, req.userId));
  if (!current || current.status !== 'purchased') throw conflict('Only a purchased gift can be cancelled.');
  const receiverId = await decryptFor(deps, 'receiver', gives.receiver, groupId, req.userId);
  const santaName = input.revealIdentity ? member.displayName : undefined;
  const text = santaName ? `${input.message}\n\n${santaName}` : input.message;
  try {
    await deps.store.transact([
      {
        type: 'update',
        key: buyKey(groupId, req.userId),
        update: {
          set: { status: 'cancelled', cancel: { message: input.message, ...(santaName ? { santaName } : {}) }, updatedAt: deps.now().toISOString() },
        },
        cond: cond.eq('status', 'purchased'),
      },
      { type: 'delete', key: proofKey(groupId, req.userId) },
      { type: 'put', item: noticeItem(deps, groupId, receiverId, 'ORDER_CANCELLED', text) },
    ]);
  } catch (e) {
    if (e instanceof ConditionFailedError) throw conflict('Only a purchased gift can be cancelled.');
    throw e;
  }
  return { body: toGiftView(await deps.store.get(buyKey(groupId, req.userId)), false) };
}

async function requireReceiver(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const a = await requireMember(deps, groupId, req.userId);
  if (!isDrawnState(a.meta.state)) throw conflict('Gifts open after the draw.');
  const gf = await deps.store.get(keyOf(groupPk(groupId), SK.getsFrom(req.userId)));
  if (!gf) throw conflict('Nobody is buying for you in this group.');
  const giverId = await decryptFor(deps, 'giver', asItem<GetsFromItem>(gf).giver, groupId, req.userId);
  return { groupId, ...a, giverId };
}

/** What the receiver may know: status, expected date, proof, and an apology if the giver cancelled. Never who the giver is. */
export async function getReceivedGift(deps: Deps, req: Request) {
  const { groupId, giverId } = await requireReceiver(deps, req);
  const b = await deps.store.get(buyKey(groupId, giverId));
  const view: ReceivedGiftView = { status: (b?.status as GiftStatus | undefined) ?? 'not_started' };
  if (typeof b?.expectedBy === 'string') view.expectedBy = b.expectedBy;
  const proof = await loadProof(deps, groupId, giverId);
  if (proof && b?.status !== 'cancelled') view.proofDataUrl = proof;
  const c = b?.cancel as { message?: string; santaName?: string } | undefined;
  if (b?.status === 'cancelled' && c?.message) view.cancelApology = { message: c.message, ...(c.santaName ? { santaName: c.santaName } : {}) };
  return { body: view };
}

/** FR-9.4. When every gift is delivered the group moves to DELIVERED. */
export async function confirmDelivery(deps: Deps, req: Request) {
  const { groupId, meta, giverId } = await requireReceiver(deps, req);
  const b = await deps.store.get(buyKey(groupId, giverId));
  if (!b || (b.status !== 'purchased' && b.status !== 'delivered')) throw conflict('The gift has not been marked as purchased yet.');
  if (b.status === 'purchased') {
    try {
      await deps.store.update(
        buyKey(groupId, giverId),
        { set: { status: 'delivered', deliveredAt: deps.now().toISOString() } },
        cond.eq('status', 'purchased'),
      );
    } catch (e) {
      if (!(e instanceof ConditionFailedError)) throw e;
    }
  }
  if (meta.state === 'SHOPPING') {
    const [gives, buys] = await Promise.all([
      deps.store.query(groupPk(groupId), { skPrefix: 'GIVES#', attrs: ['SK'] }),
      deps.store.query(groupPk(groupId), { skPrefix: PREFIX.buy, attrs: ['status'] }),
    ]);
    if (gives.length > 0 && buys.filter((x) => x.status === 'delivered').length >= gives.length) {
      try {
        await deps.store.update(keyOf(groupPk(groupId), SK.meta), { set: { state: 'DELIVERED' } }, cond.eq('state', 'SHOPPING'));
      } catch (e) {
        if (!(e instanceof ConditionFailedError)) throw e;
      }
    }
  }
  return { body: { ok: true } };
}
