/**
 * In-memory implementation of SantaApi, persisted to localStorage (memory fallback outside a browser).
 * It enforces the rules the real server will: roles, membership, wishlist limits, the state machine (SDD 4.3)
 * and the privacy rules (FR-4.8, FR-5.4, FR-8.3, FR-9.3). No method returns an assignment table, the caller's
 * giver or another member's match. Demo passwords are stored in plain text here because this is a mock.
 */
import type {
  CancelInput, Dashboard, DrawResult, Group, GroupDetail, GroupId, GroupState, GroupSummary, GiftView, MembershipInput,
  MessageItem, Notice, NoticeKind, Product, Profile, PurchaseInput, ReceivedGiftView, Reveal, UserId, WishItem,
  WishlistSaveResult,
} from '../domain/types';
import { ApiError, LIMITS } from '../domain/types';
import { repairAssignments, runDraw } from '../domain/draw';
import type { Pair } from '../domain/draw';
import type { CreateGroupInput, SantaApi, Session } from './contract';
import { searchCatalog } from './mock/catalog';
import type { Db, GiftRec, GroupRec, MemberRec, UserRec } from './mock/db';
import { DB_KEY, SESSION_KEY, loadDb, newId, newInviteCode, readKey, saveDb, writeKey } from './mock/db';

export { DEMO_INVITE_CODE, DEMO_PASSWORD } from './mock/db';

export const MOCK_CONFIRM_CODE = '123456';
const MAX_GROUP_SIZE = 30;
const MAX_PROOF_CHARS = 1_500_000;

/* ---------- rate limits (in memory, per page load) ---------- */

const hits = new Map<string, number[]>();
function limit(key: string, max: number, windowMs: number): void {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    hits.set(key, recent);
    throw new ApiError('RATE_LIMITED', 'Too many requests. Please wait a moment and try again.');
  }
  recent.push(now);
  hits.set(key, recent);
}

/** Wipes the mock database and session. The next call reseeds the demo data. */
export function resetMockDb(): void {
  writeKey(DB_KEY, null);
  writeKey(SESSION_KEY, null);
  hits.clear();
}

/* ---------- small helpers ---------- */

const bad = (msg: string): ApiError => new ApiError('INVALID', msg);
const normEmail = (e: string): string => String(e ?? '').trim().toLowerCase();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function text(v: unknown, field: string, min: number, max: number): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min || s.length > max) throw bad(min > 0 ? `${field} must be ${min} to ${max} characters.` : `${field} must be at most ${max} characters.`);
  return s;
}

function isoDate(v: unknown, field: string): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(v) || Number.isNaN(Date.parse(v))) throw bad(`${field} must be a valid date.`);
  return v;
}

const isParticipant = (m: MemberRec): boolean => m.status === 'active' && m.participates;
const participants = (r: GroupRec): MemberRec[] => Object.values(r.members).filter(isParticipant);
const isDrawn = (s: GroupState): boolean => s === 'DRAWN' || s === 'SHOPPING' || s === 'DELIVERED' || s === 'CLOSED';
const giverOf = (r: GroupRec, uid: UserId): UserId | undefined => Object.keys(r.gives).find((g) => r.gives[g] === uid);
const validWishlist = (items: WishItem[] | undefined): boolean => !!items && items.length >= LIMITS.wishlistMin && items.length <= LIMITS.wishlistMax;
const toPairs = (gives: Record<UserId, UserId>): Pair[] => Object.entries(gives).map(([giver, receiver]) => ({ giver, receiver }));

function notify(db: Db, userId: UserId, groupId: GroupId, kind: NoticeKind, body: string): void {
  db.notices.push({ id: newId('n'), userId, groupId, kind, createdAt: new Date().toISOString(), read: false, text: body });
}

/** True when the pairs form a valid draw for exactly these ids under the rules. */
function pairsValid(pairs: Pair[], ids: UserId[], offLimits: Array<[UserId, UserId]>, allowReciprocal: boolean): boolean {
  if (pairs.length !== ids.length) return false;
  const set = new Set(ids);
  const givers = new Set<UserId>();
  const receivers = new Set<UserId>();
  const map = new Map<UserId, UserId>();
  for (const p of pairs) {
    if (!set.has(p.giver) || !set.has(p.receiver) || p.giver === p.receiver) return false;
    givers.add(p.giver);
    receivers.add(p.receiver);
    map.set(p.giver, p.receiver);
  }
  if (givers.size !== ids.length || receivers.size !== ids.length) return false;
  for (const [a, b] of offLimits) if (map.get(a) === b || map.get(b) === a) return false;
  if (!allowReciprocal && ids.length >= LIMITS.minGroupSize) for (const [g, r] of map) if (map.get(r) === g) return false;
  return true;
}

/* ---------- transaction wrappers ---------- */

function read<T>(fn: (db: Db) => T): T {
  return fn(loadDb());
}
function write<T>(fn: (db: Db) => T): T {
  const db = loadDb();
  const out = fn(db);
  if (!saveDb(db)) throw bad('Browser storage is full. Try a smaller image or clear old data.');
  return out;
}

function sessionUser(db: Db): UserRec | null {
  const id = readKey(SESSION_KEY);
  return (id && db.users[id]) || null;
}
function authed(db: Db): UserRec {
  const u = sessionUser(db);
  if (!u) throw new ApiError('UNAUTHENTICATED', 'Please sign in.');
  return u;
}
function groupOf(db: Db, id: GroupId): GroupRec {
  const r = db.groups[id];
  if (!r) throw new ApiError('NOT_FOUND', 'Group not found.');
  return r;
}
/** Caller must have a membership (any status). */
function memberCtx(db: Db, id: GroupId): { u: UserRec; r: GroupRec; m: MemberRec } {
  const u = authed(db);
  const r = groupOf(db, id);
  const m = r.members[u.id];
  if (!m) throw new ApiError('FORBIDDEN', 'You are not a member of this group.');
  return { u, r, m };
}
/** Caller must be an active member. */
function activeCtx(db: Db, id: GroupId): { u: UserRec; r: GroupRec; m: MemberRec } {
  const c = memberCtx(db, id);
  if (c.m.status === 'out') throw new ApiError('FORBIDDEN', 'You are no longer part of this group.');
  return c;
}
function organiserCtx(db: Db, id: GroupId): { u: UserRec; r: GroupRec; m: MemberRec } {
  const c = memberCtx(db, id);
  if (c.r.group.organiserId !== c.u.id) throw new ApiError('FORBIDDEN', 'Only the organiser can do this.');
  return c;
}
function requireDrawn(r: GroupRec): void {
  if (!isDrawn(r.group.state)) throw new ApiError('CONFLICT', 'The draw has not run yet.');
}
function notClosed(r: GroupRec): void {
  if (r.group.state === 'CLOSED') throw new ApiError('CONFLICT', 'This group is closed.');
}

function session(u: UserRec): Session {
  return { userId: u.id, email: u.email, name: u.name };
}

function validatePassword(p: unknown): string {
  if (typeof p !== 'string' || p.length < 8) throw bad('Password must be at least 8 characters.');
  return p;
}

function budgetOk(min: unknown, max: unknown): void {
  if (typeof min !== 'number' || typeof max !== 'number' || !Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < min) {
    throw bad('Budget must be a range with 0 <= min <= max.');
  }
}

function cleanWishlist(items: WishItem[]): WishItem[] {
  if (!Array.isArray(items) || items.length < LIMITS.wishlistMin || items.length > LIMITS.wishlistMax) {
    throw bad(`A wishlist needs ${LIMITS.wishlistMin} to ${LIMITS.wishlistMax} items.`);
  }
  const seen = new Set<string>();
  return items.map((it) => {
    const out: WishItem = { id: typeof it.id === 'string' && it.id && !seen.has(it.id) ? it.id : newId('w'), title: text(it.title, 'Item title', 1, 120) };
    seen.add(out.id);
    if (it.link !== undefined && it.link !== '') {
      const l = text(it.link, 'Link', 1, 500);
      if (!/^https?:\/\/\S+$/i.test(l)) throw bad('A link must start with http:// or https://.');
      out.link = l;
    }
    if (it.note !== undefined && it.note !== '') out.note = text(it.note, 'Note', 0, 300);
    if (it.price !== undefined && it.price !== null) {
      if (typeof it.price !== 'number' || !Number.isFinite(it.price) || it.price < 0 || it.price > 10_000_000) throw bad('Price must be zero or more.');
      out.price = it.price;
    }
    return out;
  });
}

/**
 * Removes a participant. Before the draw it just flips the status. After the draw it runs the repair engine
 * and writes only the changed pairs; affected givers get an anonymous notice (FR-6.6).
 */
function dropParticipant(db: Db, r: GroupRec, userId: UserId): void {
  const m = r.members[userId];
  const before = participants(r);
  const flip = (): void => {
    if (r.group.organiserId === userId) m.participates = false;
    else m.status = 'out';
  };
  if (!isDrawn(r.group.state) || !Object.keys(r.gives).length || !isParticipant(m)) {
    flip();
    return;
  }
  if (before.length - 1 < LIMITS.minGroupSize) {
    throw new ApiError('CONFLICT', 'Too few people would be left to repair the draw. Cancel the round or invite more people.');
  }
  const out = repairAssignments({
    pairs: toPairs(r.gives),
    dropout: userId,
    members: before.map((p) => ({ id: p.userId, name: p.displayName })),
    offLimits: r.offLimits,
    allowReciprocal: r.group.allowReciprocal,
  });
  if (!out.ok) {
    throw new ApiError('CONFLICT', out.reason === 'GROUP_TOO_SMALL'
      ? 'Too few people would be left to repair the draw. Cancel the round or invite more people.'
      : 'No valid assignment exists after this change. Loosen the rules or cancel the round.');
  }
  const remaining = before.filter((p) => p.userId !== userId).map((p) => p.userId);
  if (!pairsValid(out.pairs, remaining, r.offLimits, r.group.allowReciprocal)) throw new ApiError('CONFLICT', 'The repair could not produce a valid assignment.');

  flip();
  const next: Record<UserId, UserId> = {};
  for (const p of out.pairs) next[p.giver] = p.receiver;
  r.gives = next;
  delete r.gifts[userId];
  for (const g of out.changed) {
    r.gifts[g] = { status: 'not_started' };
    notify(db, g, r.group.id, 'ASSIGNMENT_UPDATED', 'Your assignment was updated.');
  }
  for (const t of r.threads) if (!t.closed && next[t.giver] !== t.receiver) t.closed = true;
  r.group.version += 1;
}

function giftView(g: GiftRec | undefined): GiftView {
  const out: GiftView = { status: g?.status ?? 'not_started', hasProof: !!g?.proofDataUrl };
  if (g?.purchasedAt) out.purchasedAt = g.purchasedAt;
  if (g?.expectedBy) out.expectedBy = g.expectedBy;
  return out;
}

function detail(r: GroupRec, uid: UserId): GroupDetail {
  const m = r.members[uid];
  return {
    ...clone(r.group),
    memberCount: participants(r).length,
    role: r.group.organiserId === uid ? 'organiser' : 'participant',
    myStatus: m.status,
    myWishlistDone: validWishlist(r.wishlists[uid]),
    myAddressDone: !!m.address,
  };
}

/* ---------- the API ---------- */

export function createMockApi(): SantaApi {
  const api: SantaApi = {
    /* ----- auth ----- */
    async currentSession() {
      return read((db) => {
        const u = sessionUser(db);
        return u ? session(u) : null;
      });
    },
    async signUp(input) {
      return write((db) => {
        const name = text(input.name, 'Name', 1, 60);
        const email = normEmail(input.email);
        if (!EMAIL_RE.test(email)) throw bad('Enter a valid email address.');
        const password = validatePassword(input.password);
        const existing = Object.values(db.users).find((u) => u.email === email);
        if (existing?.confirmed) throw new ApiError('CONFLICT', 'An account with this email already exists.');
        if (existing) {
          existing.name = name;
          existing.password = password;
        } else {
          const id = newId('u');
          db.users[id] = { id, name, email, password, confirmed: false };
        }
        return { needsVerification: true };
      });
    },
    async confirmSignUp(email, code) {
      write((db) => {
        const u = Object.values(db.users).find((x) => x.email === normEmail(email));
        if (!u) throw new ApiError('NOT_FOUND', 'No sign-up found for this email.');
        if (code !== MOCK_CONFIRM_CODE) throw bad('That code is not right.');
        u.confirmed = true;
      });
    },
    async signIn(email, password) {
      return write((db) => {
        const u = Object.values(db.users).find((x) => x.email === normEmail(email));
        if (!u || u.password !== password) throw new ApiError('UNAUTHENTICATED', 'Email or password is incorrect.');
        if (!u.confirmed) throw new ApiError('FORBIDDEN', 'Please verify your email first.');
        writeKey(SESSION_KEY, u.id);
        return session(u);
      });
    },
    async signOut() {
      writeKey(SESSION_KEY, null);
    },
    async requestPasswordReset(email) {
      // Always resolves so the response does not reveal which emails have accounts.
      void normEmail(email);
    },
    async confirmPasswordReset(email, code, newPassword) {
      write((db) => {
        const u = Object.values(db.users).find((x) => x.email === normEmail(email));
        if (code !== MOCK_CONFIRM_CODE || !u) throw bad('That code is not right.');
        u.password = validatePassword(newPassword);
        u.confirmed = true;
      });
    },

    /* ----- profile ----- */
    async getMe() {
      return read((db): Profile => {
        const u = authed(db);
        const p: Profile = { id: u.id, name: u.name, email: u.email };
        if (u.phone) p.phone = u.phone;
        return p;
      });
    },
    async updateMe(input) {
      return write((db): Profile => {
        const u = authed(db);
        u.name = text(input.name, 'Name', 1, 60);
        const phone = typeof input.phone === 'string' ? input.phone.trim() : '';
        if (phone.length > 30) throw bad('Phone number is too long.');
        if (phone) u.phone = phone;
        else delete u.phone;
        const p: Profile = { id: u.id, name: u.name, email: u.email };
        if (u.phone) p.phone = u.phone;
        return p;
      });
    },

    /* ----- groups ----- */
    async createGroup(input: CreateGroupInput) {
      return write((db): Group => {
        const u = authed(db);
        const name = text(input.name, 'Group name', 1, 80);
        budgetOk(input.budgetMin, input.budgetMax);
        if (typeof input.currency !== 'string' || !/^[A-Z]{3}$/.test(input.currency)) throw bad('Currency must be a three-letter code such as INR.');
        const wd = isoDate(input.wishlistDeadline, 'Wishlist deadline');
        const dd = isoDate(input.drawDate, 'Draw date');
        if (Date.parse(wd) > Date.parse(dd)) throw bad('The wishlist deadline must be on or before the draw date.');
        const id = newId('g');
        let code = newInviteCode();
        while (Object.values(db.groups).some((g) => g.group.inviteCode === code)) code = newInviteCode();
        const group: Group = {
          id, name, budgetMin: input.budgetMin, budgetMax: input.budgetMax, currency: input.currency, wishlistDeadline: wd, drawDate: dd,
          state: 'DRAFT', organiserId: u.id, allowReciprocal: !!input.allowReciprocal, occasion: input.occasion?.trim() || 'Secret Santa',
          inviteCode: code, version: 1,
        };
        const rec: GroupRec = { group, members: {}, wishlists: {}, offLimits: [], gives: {}, gifts: {}, threads: [], messages: [], invitedEmails: [] };
        rec.members[u.id] = {
          userId: u.id, displayName: u.name, address: '', status: 'active', participates: input.organiserParticipates !== false,
          joinedAt: new Date().toISOString(),
        };
        if (u.phone) rec.members[u.id].phone = u.phone;
        // Off-limits pairs need other members, so they are set later with setOffLimits.
        db.groups[id] = rec;
        return clone(group);
      });
    },
    async listGroups() {
      return read((db): GroupSummary[] => {
        const u = authed(db);
        return Object.values(db.groups)
          .filter((r) => r.members[u.id])
          .map((r) => ({
            id: r.group.id, name: r.group.name, state: r.group.state,
            role: r.group.organiserId === u.id ? ('organiser' as const) : ('participant' as const),
            memberCount: participants(r).length,
          }));
      });
    },
    async getGroup(id) {
      return read((db) => {
        const { u, r } = memberCtx(db, id);
        return detail(r, u.id);
      });
    },
    async updateGroup(id, patch) {
      return write((db): Group => {
        const { r } = organiserCtx(db, id);
        notClosed(r);
        const g = r.group;
        const drawn = isDrawn(g.state);
        const locked: Array<keyof typeof patch> = ['name', 'budgetMin', 'budgetMax', 'allowReciprocal'];
        if (drawn) {
          for (const k of locked) {
            if (patch[k] !== undefined && patch[k] !== g[k]) throw new ApiError('CONFLICT', 'After the draw only the dates and notes can change.');
          }
        }
        const next = { ...g };
        if (patch.name !== undefined) next.name = text(patch.name, 'Group name', 1, 80);
        if (patch.budgetMin !== undefined) next.budgetMin = patch.budgetMin;
        if (patch.budgetMax !== undefined) next.budgetMax = patch.budgetMax;
        budgetOk(next.budgetMin, next.budgetMax);
        if (patch.wishlistDeadline !== undefined) next.wishlistDeadline = isoDate(patch.wishlistDeadline, 'Wishlist deadline');
        if (patch.drawDate !== undefined) next.drawDate = isoDate(patch.drawDate, 'Draw date');
        if (Date.parse(next.wishlistDeadline) > Date.parse(next.drawDate)) throw bad('The wishlist deadline must be on or before the draw date.');
        if (patch.allowReciprocal !== undefined) next.allowReciprocal = !!patch.allowReciprocal;
        if (patch.notes !== undefined) next.notes = text(patch.notes, 'Notes', 0, 1000);
        next.version = g.version + 1;
        r.group = next;
        return clone(next);
      });
    },
    async inviteMembers(id, emails) {
      return write((db) => {
        const { u, r } = organiserCtx(db, id);
        if (isDrawn(r.group.state)) throw new ApiError('CONFLICT', 'The draw has already run.');
        if (!Array.isArray(emails) || emails.length === 0 || emails.length > 50) throw bad('Give between 1 and 50 email addresses.');
        for (const raw of emails) {
          const email = normEmail(raw);
          if (!EMAIL_RE.test(email)) throw bad(`"${String(raw)}" is not a valid email address.`);
          if (!r.invitedEmails.includes(email)) r.invitedEmails.push(email);
          const target = Object.values(db.users).find((x) => x.email === email);
          if (target && target.id !== u.id && !r.members[target.id]) {
            r.members[target.id] = { userId: target.id, displayName: target.name, address: '', status: 'invited', participates: true, joinedAt: new Date().toISOString() };
            notify(db, target.id, id, 'INVITED', `You have been invited to join "${r.group.name}".`);
          }
        }
        if (r.group.state === 'DRAFT') r.group.state = 'OPEN';
        const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'https://secretsanta.example';
        return { inviteCode: r.group.inviteCode, link: `${origin}/join/${r.group.inviteCode}` };
      });
    },
    async joinByCode(code) {
      return write((db) => {
        const u = authed(db);
        const c = String(code ?? '').trim().toUpperCase();
        const r = Object.values(db.groups).find((x) => x.group.inviteCode === c);
        if (!r) {
          limit(`join:${u.id}`, 10, 60_000);
          throw new ApiError('NOT_FOUND', 'That invite code does not match any group.');
        }
        const existing = r.members[u.id];
        if (existing) {
          if (existing.status === 'out') throw new ApiError('FORBIDDEN', 'You cannot rejoin this group.');
          existing.status = 'active';
          return { groupId: r.group.id };
        }
        if (isDrawn(r.group.state)) throw new ApiError('CONFLICT', 'The draw has already run, so no one can join now.');
        if (Object.values(r.members).filter((m) => m.status !== 'out').length >= MAX_GROUP_SIZE) throw new ApiError('CONFLICT', 'This group is full.');
        r.members[u.id] = {
          userId: u.id, displayName: u.name, address: '', status: 'active', participates: true, joinedAt: new Date().toISOString(),
          ...(u.phone ? { phone: u.phone } : {}),
        };
        if (r.group.state === 'DRAFT') r.group.state = 'OPEN';
        return { groupId: r.group.id };
      });
    },
    async previewInvite(code) {
      return read((db) => {
        const c = String(code ?? '').trim().toUpperCase();
        const r = Object.values(db.groups).find((x) => x.group.inviteCode === c);
        if (!r) throw new ApiError('NOT_FOUND', 'That invite code does not match any group.');
        const g = r.group;
        return { groupName: g.name, budgetMin: g.budgetMin, budgetMax: g.budgetMax, currency: g.currency, drawDate: g.drawDate };
      });
    },
    async saveMembership(id, input: MembershipInput) {
      write((db) => {
        const { r, m } = memberCtx(db, id);
        if (m.status === 'out') throw new ApiError('FORBIDDEN', 'You are no longer part of this group.');
        notClosed(r);
        m.displayName = text(input.displayName, 'Display name', 1, 60);
        m.address = text(input.address, 'Address', 1, 300);
        const phone = typeof input.phone === 'string' ? input.phone.trim() : '';
        if (phone.length > 30) throw bad('Phone number is too long.');
        if (phone) m.phone = phone;
        else delete m.phone;
        m.status = 'active';
      });
    },
    async getMyMembership(id) {
      return read((db): MembershipInput | null => {
        const { m } = memberCtx(db, id);
        if (!m.address) return null;
        return { displayName: m.displayName, address: m.address, ...(m.phone ? { phone: m.phone } : {}) };
      });
    },
    async leaveGroup(id) {
      write((db) => {
        const { u, r } = memberCtx(db, id);
        if (r.group.organiserId === u.id) throw bad('The organiser cannot leave the group.');
        if (isDrawn(r.group.state)) throw new ApiError('CONFLICT', 'The draw has run. Use "withdraw" instead.');
        delete r.members[u.id];
        delete r.wishlists[u.id];
        r.offLimits = r.offLimits.filter(([a, b]) => a !== u.id && b !== u.id);
      });
    },
    async setOffLimits(id, pairs) {
      write((db) => {
        const { r } = organiserCtx(db, id);
        if (isDrawn(r.group.state)) throw new ApiError('CONFLICT', 'The draw has already run.');
        if (!Array.isArray(pairs)) throw bad('Pairs must be a list.');
        const seen = new Set<string>();
        const out: Array<[UserId, UserId]> = [];
        for (const p of pairs) {
          const [a, b] = p ?? [];
          if (typeof a !== 'string' || typeof b !== 'string' || a === b) throw bad('Each off-limits pair needs two different people.');
          if (!r.members[a] || !r.members[b]) throw bad('Both people must be members of this group.');
          const key = [a, b].sort().join('|');
          if (!seen.has(key)) {
            seen.add(key);
            out.push([a, b]);
          }
        }
        r.offLimits = out;
        r.group.version += 1;
      });
    },
    async getDashboard(id) {
      return read((db): Dashboard => {
        const { r } = organiserCtx(db, id);
        const drawn = isDrawn(r.group.state);
        const members = Object.values(r.members)
          .filter((m) => m.participates || m.userId !== r.group.organiserId)
          .map((m) => ({
            userId: m.userId,
            displayName: m.displayName,
            status: m.status,
            wishlistCount: r.wishlists[m.userId]?.length ?? 0,
            ...(drawn && isParticipant(m) ? { giftStatus: r.gifts[m.userId]?.status ?? ('not_started' as const) } : {}),
          }));
        return { group: clone(r.group), members, drawn, offLimits: clone(r.offLimits) };
      });
    },

    /* ----- wishlist ----- */
    async getWishlist(id) {
      return read((db) => {
        const { u, r } = activeCtx(db, id);
        return clone(r.wishlists[u.id] ?? []);
      });
    },
    async saveWishlist(id, items): Promise<WishlistSaveResult> {
      return write((db) => {
        const { u, r, m } = activeCtx(db, id);
        notClosed(r);
        if (!m.participates) throw bad('You are organising only, so you do not have a wishlist.');
        const clean = cleanWishlist(items);
        const prev = r.wishlists[u.id];
        r.wishlists[u.id] = clean;
        if (r.group.state === 'OPEN') r.group.state = 'WISHLISTS';
        if (isDrawn(r.group.state) && JSON.stringify(prev) !== JSON.stringify(clean)) {
          const giver = giverOf(r, u.id);
          if (giver) notify(db, giver, id, 'WISHLIST_CHANGED', 'The person you are giving to updated their wishlist.');
        }
        return { ok: true, overBudget: clean.filter((i) => i.price !== undefined && i.price > r.group.budgetMax).map((i) => i.id) };
      });
    },
    async searchProducts(query, maxPrice): Promise<Product[]> {
      return searchCatalog(String(query ?? ''), maxPrice);
    },

    /* ----- draw and reveal ----- */
    async runDraw(id): Promise<DrawResult> {
      return write((db) => {
        const { r } = organiserCtx(db, id);
        if (isDrawn(r.group.state)) throw new ApiError('CONFLICT', 'The draw has already run.');
        const parts = participants(r);
        if (parts.length < LIMITS.minGroupSize) {
          return { ok: false, reason: `At least ${LIMITS.minGroupSize} people are needed, and ${parts.length} have joined.`, suggestions: ['Invite more people with the group link or code.'] };
        }
        const short = parts.filter((p) => !validWishlist(r.wishlists[p.userId]));
        if (short.length) {
          return {
            ok: false,
            reason: `${short.map((p) => p.displayName).join(', ')} ${short.length === 1 ? 'has' : 'have'} not finished a wishlist of at least ${LIMITS.wishlistMin} items.`,
            suggestions: ['Send a reminder, or mark them as out.'],
          };
        }
        const ids = parts.map((p) => p.userId);
        const offLimits = r.offLimits.filter(([a, b]) => ids.includes(a) && ids.includes(b));
        const out = runDraw({ members: parts.map((p) => ({ id: p.userId, name: p.displayName })), offLimits, allowReciprocal: r.group.allowReciprocal });
        if (!out.ok) return { ok: false, reason: out.reason, suggestions: out.suggestions };
        if (!pairsValid(out.pairs, ids, offLimits, r.group.allowReciprocal)) throw new ApiError('CONFLICT', 'The draw produced an invalid result. Try again.');
        r.gives = {};
        for (const p of out.pairs) r.gives[p.giver] = p.receiver;
        r.gifts = {};
        r.group.state = 'DRAWN';
        r.group.version += 1;
        for (const uid of ids) notify(db, uid, id, 'DRAW_READY', 'The draw is done. Open the reveal to see who you are giving to.');
        return { ok: true };
      });
    },
    async getReveal(id): Promise<Reveal | null> {
      return read((db) => {
        const { u, r, m } = memberCtx(db, id);
        if (m.status === 'out' || !isDrawn(r.group.state)) return null;
        const rid = r.gives[u.id];
        const rm = rid ? r.members[rid] : undefined;
        if (!rid || !rm) return null;
        return {
          receiverName: rm.displayName,
          address: rm.address,
          ...(rm.phone ? { phone: rm.phone } : {}),
          wishlist: clone(r.wishlists[rid] ?? []),
        };
      });
    },
    async markMemberOut(id, userId) {
      write((db) => {
        const { r } = organiserCtx(db, id);
        const m = r.members[userId];
        if (!m) throw new ApiError('NOT_FOUND', 'That person is not in this group.');
        if (userId === r.group.organiserId) throw bad('The organiser cannot be marked out.');
        if (m.status === 'out') return;
        notClosed(r);
        dropParticipant(db, r, userId);
      });
    },
    async leaveAfterDraw(id) {
      write((db) => {
        const { u, r, m } = activeCtx(db, id);
        requireDrawn(r);
        notClosed(r);
        if (!isParticipant(m)) throw bad('You are not giving a gift in this group.');
        dropParticipant(db, r, u.id);
      });
    },

    /* ----- notices ----- */
    async listNotices(id): Promise<Notice[]> {
      return read((db) => {
        const { u } = memberCtx(db, id);
        return db.notices
          .filter((n) => n.userId === u.id && n.groupId === id)
          .reverse()
          .map(({ id: nid, groupId, kind, createdAt, read: rd, text: t }) => ({ id: nid, groupId, kind, createdAt, read: rd, text: t }));
      });
    },
    async markNoticeRead(id, noticeId) {
      write((db) => {
        const { u } = memberCtx(db, id);
        const n = db.notices.find((x) => x.id === noticeId && x.userId === u.id && x.groupId === id);
        if (!n) throw new ApiError('NOT_FOUND', 'Notice not found.');
        n.read = true;
      });
    },

    /* ----- messages (anonymous) ----- */
    async listMessages(id): Promise<MessageItem[]> {
      return read((db) => {
        const { u, r } = activeCtx(db, id);
        const mine = new Map(r.threads.filter((t) => t.giver === u.id || t.receiver === u.id).map((t) => [t.id, t] as const));
        return r.messages
          .filter((x) => mine.has(x.threadId))
          .map((x): MessageItem => ({
            id: x.id, threadId: x.threadId, createdAt: x.createdAt, direction: x.direction, body: x.body, mine: x.sender === u.id,
            ...(mine.get(x.threadId)!.closed ? { closed: true } : {}),
          }));
      });
    },
    async sendMessage(id, body, as) {
      write((db) => {
        const { u, r } = activeCtx(db, id);
        requireDrawn(r);
        notClosed(r);
        const b = text(body, 'Message', 1, LIMITS.messageMax);
        limit(`msg:${u.id}`, 20, 60_000);
        let giver: UserId | undefined;
        let receiver: UserId | undefined;
        if (as === 'santa') {
          giver = u.id;
          receiver = r.gives[u.id];
          if (!receiver) throw new ApiError('FORBIDDEN', 'You are not giving a gift in this group.');
        } else if (as === 'receiver') {
          receiver = u.id;
          giver = giverOf(r, u.id);
          if (!giver) throw new ApiError('FORBIDDEN', 'You are not receiving a gift in this group.');
        } else throw bad('Unknown sender role.');
        let thread = r.threads.find((t) => !t.closed && t.giver === giver && t.receiver === receiver);
        if (!thread) {
          if (as === 'receiver') throw new ApiError('CONFLICT', 'You can reply once your Secret Santa has written to you.');
          thread = { id: newId('th'), giver, receiver, closed: false };
          r.threads.push(thread);
        }
        r.messages.push({
          id: newId('m'), threadId: thread.id, sender: u.id, direction: as === 'santa' ? 'fromSanta' : 'fromReceiver', body: b,
          createdAt: new Date().toISOString(),
        });
      });
    },
    async reportMessage(id, messageId) {
      write((db) => {
        const { u, r } = activeCtx(db, id);
        const msg = r.messages.find((x) => x.id === messageId);
        const t = msg && r.threads.find((x) => x.id === msg.threadId);
        if (!msg || !t || (t.giver !== u.id && t.receiver !== u.id)) throw new ApiError('NOT_FOUND', 'Message not found.');
        if (msg.sender === u.id) throw bad('You cannot report your own message.');
        msg.reported = true;
      });
    },
    async sendNudge(id) {
      write((db) => {
        const { u, r } = activeCtx(db, id);
        requireDrawn(r);
        notClosed(r);
        const receiver = r.gives[u.id];
        if (!receiver) throw new ApiError('FORBIDDEN', 'You are not giving a gift in this group.');
        const gift = (r.gifts[u.id] ??= { status: 'not_started' });
        if (gift.nudgedAt && Date.now() - gift.nudgedAt < 24 * 3600_000) throw new ApiError('RATE_LIMITED', 'You can send one nudge a day.');
        gift.nudgedAt = Date.now();
        notify(db, receiver, id, 'NUDGE', 'Your Secret Santa sends a gentle nudge: please keep your wishlist up to date.');
      });
    },
    async thankYou(id, body) {
      write((db) => {
        const { u, r } = activeCtx(db, id);
        const b = text(body, 'Thank-you', 1, LIMITS.messageMax);
        const giver = giverOf(r, u.id);
        const gift = giver ? r.gifts[giver] : undefined;
        if (!giver || !gift || gift.status !== 'delivered') throw new ApiError('CONFLICT', 'You can say thank you once your gift is marked as delivered.');
        if (gift.thankYouSent) throw new ApiError('CONFLICT', 'You have already sent a thank-you.');
        gift.thankYouSent = true;
        notify(db, giver, id, 'THANK_YOU', `Your receiver says thank you: "${b}"`);
      });
    },

    /* ----- gifts ----- */
    async getGift(id) {
      return read((db): GiftView => {
        const { u, r, m } = activeCtx(db, id);
        if (!isDrawn(r.group.state)) return giftView(undefined);
        if (!isParticipant(m) || !r.gives[u.id]) throw new ApiError('FORBIDDEN', 'You are not giving a gift in this group.');
        return giftView(r.gifts[u.id]);
      });
    },
    async savePurchase(id, input: PurchaseInput) {
      return write((db): GiftView => {
        const { u, r } = activeCtx(db, id);
        requireDrawn(r);
        notClosed(r);
        if (!r.gives[u.id]) throw new ApiError('FORBIDDEN', 'You are not giving a gift in this group.');
        const gift: GiftRec = r.gifts[u.id] ?? { status: 'not_started' };
        if (gift.status === 'delivered') throw new ApiError('CONFLICT', 'This gift is already delivered.');
        const purchasedAt = isoDate(input.purchasedAt, 'Purchase date');
        let expectedBy: string | undefined;
        if (input.expectedBy) {
          expectedBy = isoDate(input.expectedBy, 'Expected delivery date');
          if (Date.parse(expectedBy) < Date.parse(purchasedAt)) throw bad('Expected delivery cannot be before the purchase date.');
        }
        if (input.proofDataUrl !== undefined) {
          if (!/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(input.proofDataUrl)) throw bad('Proof must be a PNG, JPEG, WebP or GIF image.');
          if (input.proofDataUrl.length > MAX_PROOF_CHARS) throw bad('That image is too large (limit about 1 MB).');
          // The real server strips image metadata (FR-9.2); the mock keeps the data URL as given.
          gift.proofDataUrl = input.proofDataUrl;
        }
        gift.status = 'purchased';
        gift.purchasedAt = purchasedAt;
        if (expectedBy) gift.expectedBy = expectedBy;
        else delete gift.expectedBy;
        delete gift.cancel;
        r.gifts[u.id] = gift;
        if (r.group.state === 'DRAWN') r.group.state = 'SHOPPING';
        return giftView(gift);
      });
    },
    async cancelOrder(id, input: CancelInput) {
      return write((db): GiftView => {
        const { u, r } = activeCtx(db, id);
        requireDrawn(r);
        const gift = r.gifts[u.id];
        if (!gift || gift.status !== 'purchased') throw new ApiError('CONFLICT', 'There is no purchased order to cancel.');
        const message = text(input.message, 'Apology', 1, LIMITS.messageMax);
        const reveal = input.revealIdentity === true;
        const receiver = r.gives[u.id];
        gift.status = 'cancelled';
        delete gift.proofDataUrl;
        delete gift.purchasedAt;
        delete gift.expectedBy;
        gift.cancel = { message, reveal };
        const signed = reveal ? ` Signed, ${r.members[u.id].displayName}.` : '';
        notify(db, receiver, id, 'ORDER_CANCELLED', `Your Secret Santa had to cancel the order and left you a note: "${message}"${signed}`);
        return giftView(gift);
      });
    },
    async getReceivedGift(id) {
      return read((db): ReceivedGiftView => {
        const { u, r } = activeCtx(db, id);
        const giver = isDrawn(r.group.state) ? giverOf(r, u.id) : undefined;
        const gift = giver ? r.gifts[giver] : undefined;
        const out: ReceivedGiftView = { status: gift?.status ?? 'not_started' };
        if (!gift) return out;
        if (gift.expectedBy) out.expectedBy = gift.expectedBy;
        if (gift.proofDataUrl) out.proofDataUrl = gift.proofDataUrl;
        if (gift.status === 'cancelled' && gift.cancel) {
          out.cancelApology = { message: gift.cancel.message };
          if (gift.cancel.reveal && giver) out.cancelApology.santaName = r.members[giver].displayName;
        }
        return out;
      });
    },
    async confirmDelivery(id) {
      write((db) => {
        const { u, r } = activeCtx(db, id);
        requireDrawn(r);
        const giver = giverOf(r, u.id);
        const gift = giver ? r.gifts[giver] : undefined;
        if (!gift || gift.status !== 'purchased') throw new ApiError('CONFLICT', 'There is no purchased gift to confirm yet.');
        gift.status = 'delivered';
        const all = participants(r).every((p) => r.gifts[p.userId]?.status === 'delivered');
        if (all && r.group.state !== 'CLOSED') r.group.state = 'DELIVERED';
      });
    },
  };
  return api;
}
