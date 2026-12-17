import type {
  ExchangeType, Dashboard, DashboardMember, GiftStatus, Group, GroupDetail, GroupMemberLite, GroupSummary, GroupState, MatchMode, MemberStatus,
} from '../../../../src/domain/types';
import { conflict, ConditionFailedError, forbidden, invalid, notFound } from '../errors';
import { groupPk, invitePk, keyOf, PREFIX, SK, userPk } from '../keys';
import { DEFAULT_STEAL_LIMIT, INVITE_TTL_DAYS, MAX_STEAL_LIMIT, MAX_INVITE_EMAILS, MAX_MEMBERS, MAX_OFF_LIMITS, PRE_DRAW_STATES, RATE } from '../limits';
import { asItem, isDrawnState, isPreDraw, toGroup, type MemberItem, type MetaItem } from '../model';
import { cond, type Deps, type Item, type Request, type WriteOp } from '../ports';
import * as v from '../validate';
import { addActivity, bestEffort, consumeRate, queryPrefix, requireMember, requireOrganiser } from './common';
import { displayNameFor } from './profile';
import { syncSchedules } from './schedule';

const num = (x: unknown) => (typeof x === 'number' ? x : 0);

function blockItems(groupId: string, pairs: Array<[string, string]>, now: string): Item[] {
  return pairs.map(([a, b]) => ({ PK: groupPk(groupId), SK: SK.block(a, b), a, b, createdAt: now }));
}

export async function createGroup(deps: Deps, req: Request) {
  const o = v.asObject(req.body);
  const name = v.text(o.name, 'name', { max: 80 });
  const budgetMin = v.money(o.budgetMin, 'budgetMin');
  const budgetMax = v.money(o.budgetMax, 'budgetMax');
  v.checkBudget(budgetMin, budgetMax);
  const currency = v.currency(o.currency);
  const wishlistDeadline = v.isoDate(o.wishlistDeadline, 'wishlistDeadline');
  const drawDate = v.isoDate(o.drawDate, 'drawDate');
  v.checkDates(wishlistDeadline, drawDate);
  const allowReciprocal = v.bool(o.allowReciprocal, 'allowReciprocal');
  const organiserParticipates = o.organiserParticipates === undefined ? true : v.bool(o.organiserParticipates, 'organiserParticipates');
  const occasion = v.text(o.occasion, 'occasion', { max: 40, optional: true }) ?? 'Christmas';
  const offLimits = o.offLimits === undefined ? [] : v.pairs(o.offLimits, MAX_OFF_LIMITS);
  const matchMode = (o.matchMode === undefined ? 'random' : v.oneOf(o.matchMode, ['random', 'choose'] as const, 'matchMode')) satisfies MatchMode;

  const exchangeType = (o.exchangeType === undefined ? 'secret-santa' : v.oneOf(o.exchangeType, ['secret-santa', 'white-elephant'] as const, 'exchangeType')) satisfies ExchangeType;
  const revealAfterExchange = o.revealAfterExchange === undefined ? false : v.bool(o.revealAfterExchange, 'revealAfterExchange');
  const stealLimit = o.stealLimit === undefined ? DEFAULT_STEAL_LIMIT : v.intRange(o.stealLimit, 'stealLimit', 1, MAX_STEAL_LIMIT);

  const displayName = await displayNameFor(deps, req);
  const id = deps.newId();
  const now = deps.now().toISOString();
  const nowSec = Math.floor(deps.now().getTime() / 1000);

  for (let attempt = 0; attempt < 3; attempt++) {
    const inviteCode = deps.inviteCode();
    const meta: MetaItem = {
      PK: groupPk(id), SK: SK.meta, id, name, budgetMin, budgetMax, currency, wishlistDeadline, drawDate,
      state: 'DRAFT', organiserId: req.userId, allowReciprocal, occasion, inviteCode, version: 1, createdAt: now, matchMode,
      exchangeType, revealAfterExchange, ...(exchangeType === 'white-elephant' ? { stealLimit } : {}),
    };
    const member: MemberItem = {
      PK: groupPk(id), SK: SK.member(req.userId), GSI1PK: userPk(req.userId), GSI1SK: groupPk(id),
      userId: req.userId, displayName, status: organiserParticipates ? 'invited' : 'active', role: 'organiser',
      participates: organiserParticipates, joinedAt: now,
    };
    const invite: Item = {
      PK: invitePk(inviteCode), SK: SK.inviteGroup, groupId: id,
      expiresAt: nowSec + INVITE_TTL_DAYS * 86_400, ttl: nowSec + INVITE_TTL_DAYS * 86_400 + 86_400,
    };
    const ops: WriteOp[] = [
      { type: 'put', item: meta, cond: cond.itemAbsent() },
      { type: 'put', item: member, cond: cond.itemAbsent() },
      { type: 'put', item: invite, cond: cond.itemAbsent() },
      ...blockItems(id, offLimits, now).map((item): WriteOp => ({ type: 'put', item })),
    ];
    try {
      await deps.store.transact(ops);
      await syncSchedules(deps, meta);
      return { status: 201, body: toGroup(meta, true) };
    } catch (e) {
      if (!(e instanceof ConditionFailedError)) throw e;
    }
  }
  throw conflict('Could not create a unique invite code. Try again.');
}

export async function listGroups(deps: Deps, req: Request) {
  const mine = await deps.store.queryUserMemberships(req.userId);
  const active = mine.filter((m) => m.status !== 'out');
  const out = await Promise.all(
    active.map(async (m): Promise<GroupSummary | null> => {
      const groupId = m.PK.slice('GROUP#'.length);
      const [metaItem, members] = await Promise.all([
        deps.store.get(keyOf(groupPk(groupId), SK.meta)),
        queryPrefix(deps, groupId, PREFIX.member, ['status']),
      ]);
      if (!metaItem) return null;
      const meta = asItem<MetaItem>(metaItem);
      return {
        id: meta.id,
        name: meta.name,
        state: meta.state,
        role: meta.organiserId === req.userId ? 'organiser' : 'participant',
        memberCount: members.filter((x) => x.status !== 'out').length,
      };
    }),
  );
  return { body: out.filter((x): x is GroupSummary => x !== null).sort((a, b) => a.name.localeCompare(b.name)) };
}

async function wishlistCount(deps: Deps, groupId: string, userId: string): Promise<number> {
  return (await queryPrefix(deps, groupId, PREFIX.wishOf(userId), ['SK'])).length;
}

export async function getGroup(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta, member, isOrganiser } = await requireMember(deps, groupId, req.userId);
  const [members, wishCount] = await Promise.all([
    queryPrefix(deps, groupId, PREFIX.member, ['status']),
    wishlistCount(deps, groupId, req.userId),
  ]);
  const detail: GroupDetail = {
    ...toGroup(meta, isOrganiser),
    memberCount: members.filter((x) => x.status !== 'out').length,
    role: isOrganiser ? 'organiser' : 'participant',
    myStatus: member.status as MemberStatus,
    myWishlistDone: wishCount >= 3,
    myAddressDone: typeof member.address === 'string' && member.address.length > 0,
  };
  return { body: detail };
}

const EDITABLE_PRE = ['name', 'budgetMin', 'budgetMax', 'wishlistDeadline', 'drawDate', 'allowReciprocal', 'notes', 'exchangeType', 'revealAfterExchange', 'stealLimit'] as const;
const EDITABLE_POST = ['wishlistDeadline', 'drawDate', 'notes'] as const;

export async function updateGroup(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireOrganiser(deps, groupId, req.userId);
  if (meta.state === 'CLOSED') throw conflict('This group is closed.');
  const body = v.asObject(req.body);
  const post = !isPreDraw(meta.state);
  const allowed = post ? EDITABLE_POST : EDITABLE_PRE;
  if (post) {
    const blocked = EDITABLE_PRE.filter(
      (k) => !(EDITABLE_POST as readonly string[]).includes(k) && k in body && body[k] !== (toGroup(meta, true) as unknown as Record<string, unknown>)[k] && body[k] !== (meta as Record<string, unknown>)[k],
    );
    if (blocked.length) throw conflict('After the draw only the dates and notes can change.');
  }
  const raw = v.pick(body, allowed);
  const set: Record<string, unknown> = {};
  const remove: string[] = [];
  if (raw.name !== undefined) set.name = v.text(raw.name, 'name', { max: 80 });
  if (raw.budgetMin !== undefined) set.budgetMin = v.money(raw.budgetMin, 'budgetMin');
  if (raw.budgetMax !== undefined) set.budgetMax = v.money(raw.budgetMax, 'budgetMax');
  if (raw.wishlistDeadline !== undefined) set.wishlistDeadline = v.isoDate(raw.wishlistDeadline, 'wishlistDeadline');
  if (raw.drawDate !== undefined) set.drawDate = v.isoDate(raw.drawDate, 'drawDate');
  if (raw.allowReciprocal !== undefined) set.allowReciprocal = v.bool(raw.allowReciprocal, 'allowReciprocal');
  if (raw.exchangeType !== undefined) set.exchangeType = v.oneOf(raw.exchangeType, ['secret-santa', 'white-elephant'] as const, 'exchangeType');
  if (raw.revealAfterExchange !== undefined) set.revealAfterExchange = v.bool(raw.revealAfterExchange, 'revealAfterExchange');
  if (raw.stealLimit !== undefined) set.stealLimit = v.intRange(raw.stealLimit, 'stealLimit', 1, MAX_STEAL_LIMIT);
  if (raw.notes !== undefined) {
    const n = v.text(raw.notes, 'notes', { max: 500, optional: true });
    if (n) set.notes = n;
    else remove.push('notes');
  }
  const merged = { ...meta, ...set } as MetaItem;
  v.checkBudget(merged.budgetMin, merged.budgetMax);
  v.checkDates(merged.wishlistDeadline, merged.drawDate);
  if (Object.keys(set).length === 0 && remove.length === 0) return { body: toGroup(meta, true) };
  try {
    await deps.store.update(
      keyOf(groupPk(groupId), SK.meta),
      { set: { ...set, updatedAt: deps.now().toISOString() }, remove, add: { version: 1 } },
      cond.and(cond.eq('version', meta.version), cond.eq('state', meta.state)),
    );
  } catch (e) {
    if (e instanceof ConditionFailedError) throw conflict('The group changed while you were editing. Reload and try again.');
    throw e;
  }
  const updated = { ...merged, version: meta.version + 1 } as MetaItem;
  // SDD 6.5: editing a date moves the schedules.
  if (set.drawDate !== undefined || set.wishlistDeadline !== undefined) await syncSchedules(deps, updated);
  return { body: toGroup(updated, true) };
}

export async function inviteMembers(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireOrganiser(deps, groupId, req.userId);
  const emails = v.emails(v.asObject(req.body).emails, MAX_INVITE_EMAILS);
  if (meta.state === 'CLOSED' || isDrawnState(meta.state)) throw conflict('Invitations are closed for this group.');
  if (meta.state === 'DRAFT') {
    try {
      await deps.store.update(
        keyOf(groupPk(groupId), SK.meta),
        { set: { state: 'OPEN' satisfies GroupState } },
        cond.eq('state', 'DRAFT'),
      );
    } catch (e) {
      if (!(e instanceof ConditionFailedError)) throw e; // someone else already opened it
    }
  }
  const base = (deps.appBaseUrl ?? '').replace(/\/+$/, '');
  const link = `${base}/join/${meta.inviteCode}`;
  // FR-7.1: the invitation email. It holds the link and nothing else (no names).
  await bestEffort(deps, 'mail.enqueue_failed', () => deps.mail.enqueue({ template: 'invite', groupId, emails, link }));
  return { body: { inviteCode: meta.inviteCode, link } };
}

async function resolveInvite(deps: Deps, rawCode: unknown): Promise<MetaItem> {
  const code = v.codeParam(rawCode);
  const inv = await deps.store.get(keyOf(invitePk(code), SK.inviteGroup));
  const nowSec = Math.floor(deps.now().getTime() / 1000);
  if (!inv || num(inv.expiresAt) < nowSec) throw notFound('This invite code is not valid.');
  const meta = await deps.store.get(keyOf(groupPk(String(inv.groupId)), SK.meta));
  if (!meta) throw notFound('This invite code is not valid.');
  return asItem<MetaItem>(meta);
}

/** Public. Shows only what the join page needs. */
export async function previewInvite(deps: Deps, req: Request) {
  const meta = await resolveInvite(deps, req.params.code);
  if (meta.state === 'CLOSED') throw notFound('This invite code is not valid.');
  return { body: { groupName: meta.name, budgetMin: meta.budgetMin, budgetMax: meta.budgetMax, currency: meta.currency, drawDate: meta.drawDate } };
}

export async function joinByCode(deps: Deps, req: Request) {
  await consumeRate(deps, req.userId, 'join', RATE.join.limit, RATE.join.windowSec);
  const meta = await resolveInvite(deps, v.asObject(req.body).code);
  if (!(PRE_DRAW_STATES as readonly string[]).includes(meta.state)) throw conflict('This group has already been drawn. New members cannot join.');
  const existing = await deps.store.get(keyOf(groupPk(meta.id), SK.member(req.userId)));
  if (existing) {
    if (existing.status === 'out') throw forbidden('You were removed from this group.');
    return { body: { groupId: meta.id } };
  }
  const members = await queryPrefix(deps, meta.id, PREFIX.member, ['status']);
  if (members.filter((m) => m.status !== 'out').length >= MAX_MEMBERS) throw conflict(`This group is full (${MAX_MEMBERS} members).`);
  const displayName = await displayNameFor(deps, req);
  const member: MemberItem = {
    PK: groupPk(meta.id), SK: SK.member(req.userId), GSI1PK: userPk(req.userId), GSI1SK: groupPk(meta.id),
    userId: req.userId, displayName, status: 'invited', role: 'participant', participates: true, joinedAt: deps.now().toISOString(),
  };
  try {
    await deps.store.put(member, cond.itemAbsent());
  } catch (e) {
    if (e instanceof ConditionFailedError) return { body: { groupId: meta.id } }; // joined twice at the same moment: fine
    throw e;
  }
  await addActivity(deps, meta.id, 'joined', `${displayName} joined the group.`, req.userId);
  return { body: { groupId: meta.id } };
}

export async function setOffLimits(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireOrganiser(deps, groupId, req.userId);
  if (!isPreDraw(meta.state)) throw conflict('Off-limits pairs cannot change after the draw.');
  const body = v.asObject(req.body);
  const wanted = v.pairs(body.pairs, MAX_OFF_LIMITS);
  const members = await queryPrefix(deps, groupId, PREFIX.member, ['status']);
  const ids = new Set(members.filter((m) => m.status !== 'out').map((m) => m.SK.slice(PREFIX.member.length)));
  for (const [a, b] of wanted) if (!ids.has(a) || !ids.has(b)) throw invalid('Both people in a pair must be members of the group.');
  const existing = await queryPrefix(deps, groupId, PREFIX.block);
  const wantedKeys = new Map(wanted.map(([a, b]) => [SK.block(a, b), [a, b] as [string, string]]));
  const have = new Set(existing.map((e) => e.SK));
  const ops: WriteOp[] = [];
  for (const e of existing) if (!wantedKeys.has(e.SK)) ops.push({ type: 'delete', key: { PK: e.PK, SK: e.SK } });
  const now = deps.now().toISOString();
  for (const [sk, [a, b]] of wantedKeys) if (!have.has(sk)) ops.push({ type: 'put', item: { PK: groupPk(groupId), SK: sk, a, b, createdAt: now } });
  // The state check keeps a draw that starts at the same moment from using a half-changed list.
  ops.push({ type: 'check', key: keyOf(groupPk(groupId), SK.meta), cond: cond.oneOf('state', [...PRE_DRAW_STATES]) });
  try {
    await deps.store.transact(ops);
  } catch (e) {
    if (e instanceof ConditionFailedError) throw conflict('The group changed. Reload and try again.');
    throw e;
  }
  return { body: { ok: true } };
}

/** FR-2.5, FR-9.3: members, wishlist counts and gift status only. Reads no GIVES, GETSFROM or MSG item. */
export async function getDashboard(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireOrganiser(deps, groupId, req.userId);
  const [members, wishes, blocks, buys, threads] = await Promise.all([
    queryPrefix(deps, groupId, PREFIX.member, ['userId', 'displayName', 'status', 'participates']),
    queryPrefix(deps, groupId, PREFIX.wish, ['SK']),
    queryPrefix(deps, groupId, PREFIX.block, ['a', 'b']),
    queryPrefix(deps, groupId, PREFIX.buy, ['SK', 'status']),
    queryPrefix(deps, groupId, PREFIX.thread, ['reports', 'muted']),
  ]);
  const counts = new Map<string, number>();
  for (const w of wishes) {
    const uid = w.SK.split('#')[1]!;
    counts.set(uid, (counts.get(uid) ?? 0) + 1);
  }
  const buyStatus = new Map<string, GiftStatus>();
  for (const b of buys) buyStatus.set(b.SK.slice(PREFIX.buy.length), b.status as GiftStatus);
  const drawn = Boolean(meta.drawnAt);
  const list: DashboardMember[] = members
    .filter((m) => m.participates !== false)
    .map((m) => {
      const uid = String(m.userId);
      const dm: DashboardMember = {
        userId: uid,
        displayName: String(m.displayName),
        status: m.status as MemberStatus,
        wishlistCount: counts.get(uid) ?? 0,
      };
      if (drawn && m.status === 'active') dm.giftStatus = buyStatus.get(uid) ?? 'not_started';
      return dm;
    })
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
  const dashboard: Dashboard = {
    group: toGroup(meta, true) as Group,
    members: list,
    drawn,
    offLimits: blocks.map((b) => [String(b.a), String(b.b)] as [string, string]),
    // FR-8.4: an id, a count and a flag. No message text, no names.
    reportedThreads: threads
      .filter((t) => typeof t.reports === 'number' && t.reports > 0)
      .map((t) => ({ threadId: t.SK.slice(PREFIX.thread.length), reports: t.reports as number, muted: t.muted === true })),
  };
  return { body: dashboard };
}

/** Names of the people in a group the caller belongs to, for off-limits, wishes and reports. Nothing else about them. */
export async function listMembers(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  await requireMember(deps, groupId, req.userId);
  const items = await queryPrefix(deps, groupId, PREFIX.member, ['userId', 'displayName', 'status', 'participates']);
  const out: GroupMemberLite[] = items
    .filter((m) => m.status !== 'out' && m.participates !== false)
    .map((m) => ({ userId: String(m.userId), displayName: String(m.displayName) }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
  return { body: out };
}
