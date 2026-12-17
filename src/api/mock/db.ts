/** Mock database: shape, localStorage persistence and demo seed. Everything here is server-side state; none of it is ever returned as is. */
import type { ActivityKind, BudgetBand, GiftStatus, GroupId, Group, MessageItem, Notice, UserId, WishItem, WishTheme, WishVisibility } from '../../domain/types';
import type { Pair } from '../../domain/draw';
import { seedPods } from './pods';

export const DB_KEY = 'santa.mock.db.v1';
export const SESSION_KEY = 'santa.mock.session.v1';

export interface UserRec { id: UserId; name: string; email: string; phone?: string; password: string; confirmed: boolean; /** 'MM-DD' */ birthday?: string }
export interface MemberRec {
  userId: UserId;
  displayName: string;
  address: string;
  phone?: string;
  status: 'invited' | 'active' | 'out';
  /** False for an organiser who opted out of taking part (AS-7). */
  participates: boolean;
  joinedAt: string;
}
export interface ThreadRec { id: string; giver: UserId; receiver: UserId; closed: boolean; /** Organiser muted it (FR-8.4): hidden from both people. */ muted?: boolean }
export interface MsgRec { id: string; threadId: string; sender: UserId; direction: MessageItem['direction']; body: string; createdAt: string; reported?: boolean }
export interface GiftRec {
  status: GiftStatus;
  purchasedAt?: string;
  expectedBy?: string;
  proofDataUrl?: string;
  cancel?: { message: string; reveal: boolean };
  nudgedAt?: number;
  thankYouSent?: boolean;
}
export interface NoticeRec extends Notice { userId: UserId }
export interface GroupRec {
  group: Group;
  members: Record<UserId, MemberRec>;
  wishlists: Record<UserId, WishItem[]>;
  offLimits: Array<[UserId, UserId]>;
  /** giver -> receiver. Server-side only (the GIVES# items). */
  gives: Record<UserId, UserId>;
  /** Keyed by giver. */
  gifts: Record<UserId, GiftRec>;
  threads: ThreadRec[];
  messages: MsgRec[];
  invitedEmails: string[];
  /** Choose mode: userId -> up to 3 people they would like to give to. Never shown to anyone else. */
  preferences?: Record<UserId, UserId[]>;
  /** Pairs members blocked before the draw. Kept apart from offLimits so the organiser cannot see who blocked whom. */
  blocks?: Array<[UserId, UserId]>;
  /** Last round's giver -> receiver pairs, when this group is a new round (FR-2.10). */
  previousPairs?: Pair[];
  closedAt?: string;
  /** ISO time after which addresses are wiped (30 days after closing). */
  deleteAddressesAt?: string;
  addressesPurgedAt?: string;
  /** Keys of reminder notices already created, so they are generated once. */
  reminded?: string[];
  /** Phase B: activity feed, oldest first. Never holds assignment info. */
  activity?: ActivityRec[];
  /** Members whose first valid wishlist is already in the feed. */
  wishlistAnnounced?: UserId[];
  /** White elephant: user ids in turn order, set once. */
  turnOrder?: UserId[];
}
export interface ActivityRec { id: string; at: string; kind: ActivityKind; text: string }
export interface PodMemberRec { userId: UserId; displayName: string; address: string; demo?: boolean }
export interface PodRec { id: string; occasion: string; band: BudgetBand; currency: string; members: PodMemberRec[]; groupId?: GroupId }
export interface ReportRec { id: string; groupId: GroupId; reporter: UserId; reported: UserId; reason: string; createdAt: string }
export interface ListRec {
  id: string;
  ownerId: UserId;
  title: string;
  theme: WishTheme;
  visibility: WishVisibility;
  shareCode: string;
  items: WishItem[];
  updatedAt: string;
}
export interface FollowRec { userId: UserId; listId: string; createdAt: string }
export interface Db {
  users: Record<UserId, UserRec>;
  groups: Record<GroupId, GroupRec>;
  notices: NoticeRec[];
  pods: PodRec[];
  reports: ReportRec[];
  /** Phase A: personal wish lists and who follows them. */
  lists: ListRec[];
  follows: FollowRec[];
}

export const DEMO_PASSWORD = 'santa-demo-2026';
export const DEMO_INVITE_CODE = 'NORTHPOLE1';
export const DEMO_LIST_CODE = 'DEMOLIST1';

/* ---------- storage ---------- */

const memory = new Map<string, string>();

function ls(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function readKey(key: string): string | null {
  const s = ls();
  if (s) return s.getItem(key);
  return memory.get(key) ?? null;
}

/** Returns false when the browser refused the write (quota). */
export function writeKey(key: string, value: string | null): boolean {
  const s = ls();
  try {
    if (s) {
      if (value === null) s.removeItem(key);
      else s.setItem(key, value);
    } else if (value === null) memory.delete(key);
    else memory.set(key, value);
    return true;
  } catch {
    return false;
  }
}

export function loadDb(): Db {
  const raw = readKey(DB_KEY);
  if (raw) {
    try {
      const db = JSON.parse(raw) as Db;
      // Databases saved before release 3 have no pods or reports.
      db.pods ??= seedPods();
      db.reports ??= [];
      // Databases saved before phase A have no personal lists or follows.
      db.lists ??= [];
      db.follows ??= [];
      // Databases saved before phase B have no exchange type or activity feed.
      for (const rec of Object.values(db.groups ?? {})) {
        rec.group.exchangeType ??= 'secret-santa';
        rec.group.revealAfterExchange ??= false;
        rec.activity ??= [];
      }
      return db;
    } catch {
      /* fall through and reseed */
    }
  }
  const db = seed();
  writeKey(DB_KEY, JSON.stringify(db));
  return db;
}

export function saveDb(db: Db): boolean {
  return writeKey(DB_KEY, JSON.stringify(db));
}

/* ---------- random ids ---------- */

export function randomHex(n: number): string {
  const bytes = new Uint8Array(Math.ceil(n / 2));
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, n);
}
export const newId = (prefix: string): string => `${prefix}_${randomHex(12)}`;

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newShareCode(): string {
  const bytes = new Uint8Array(8);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}
export function newInviteCode(): string {
  const bytes = new Uint8Array(10);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < 10; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/* ---------- demo seed ---------- */

const USERS: Array<[string, string, string]> = [
  ['u_demo_asha', 'Asha Menon', 'asha@example.com'],
  ['u_demo_ravi', 'Ravi Iyer', 'ravi@example.com'],
  ['u_demo_meera', 'Meera Nair', 'meera@example.com'],
  ['u_demo_kabir', 'Kabir Shah', 'kabir@example.com'],
  ['u_demo_isha', 'Isha Rao', 'isha@example.com'],
];

function wish(prefix: string, rows: Array<[string, number]>): WishItem[] {
  return rows.map(([title, price], i) => ({ id: `${prefix}_${i + 1}`, title, price }));
}

export function seed(): Db {
  const at = '2026-12-01T09:00:00.000Z';
  const users: Record<UserId, UserRec> = {};
  for (const [id, name, email] of USERS) users[id] = { id, name, email, password: DEMO_PASSWORD, confirmed: true };

  const member = (userId: UserId, address: string): MemberRec => ({
    userId, displayName: users[userId].name, address, status: 'active', participates: true, joinedAt: at,
  });
  const base = (id: string, name: string, state: Group['state'], code: string): Group => ({
    id, name, budgetMin: 500, budgetMax: 1500, currency: 'INR', wishlistDeadline: '2026-12-18', drawDate: '2026-12-20',
    state, organiserId: 'u_demo_asha', allowReciprocal: false, occasion: 'Secret Santa', inviteCode: code, version: 1,
  });
  const addr: Record<string, string> = {
    u_demo_asha: '12 Lake View Road, Indiranagar, Bengaluru 560038',
    u_demo_ravi: '4B Palm Court, Adyar, Chennai 600020',
    u_demo_meera: '88 Coral Street, Kochi 682016',
    u_demo_kabir: '21 Hill Rise, Koregaon Park, Pune 411001',
  };
  const wl: Record<string, WishItem[]> = {
    u_demo_asha: wish('a', [['Insulated steel water bottle', 799], ['Hardcover notebook, A5', 299], ['Dark chocolate gift box', 849]]),
    u_demo_ravi: wish('r', [['Bluetooth speaker', 1499], ['Masala chai sampler', 599], ['Jigsaw puzzle, 1000 pieces', 699]]),
    u_demo_meera: wish('m', [['Soy wax candle', 449], ['Illustrated cookbook', 1199], ['Yoga mat', 1099]]),
    u_demo_kabir: wish('k', [['Winter scarf', 899], ['Power bank, 10000 mAh', 1199], ['Board game, trivia night', 999]]),
  };
  const four = ['u_demo_asha', 'u_demo_ravi', 'u_demo_meera', 'u_demo_kabir'];

  const empty = (group: Group): GroupRec => ({
    group, members: {}, wishlists: {}, offLimits: [], gives: {}, gifts: {}, threads: [], messages: [], invitedEmails: [],
  });

  // Office group: open for joining, draw not yet run, organiser has not written a wishlist.
  const office = empty(base('g_demo_office', 'Office Secret Santa 2026', 'WISHLISTS', DEMO_INVITE_CODE));
  for (const u of four) office.members[u] = member(u, addr[u]);
  for (const u of four.slice(1)) office.wishlists[u] = wl[u];

  // Family group: already drawn (fixed 4-cycle, no reciprocal pairs) so the reveal and gift screens have something to show.
  const family = empty(base('g_demo_family', 'Family Santa', 'DRAWN', 'FAMILYSNOW'));
  family.group.budgetMin = 300;
  family.group.budgetMax = 1000;
  family.group.drawDate = '2026-12-15';
  for (const u of four) {
    family.members[u] = member(u, addr[u]);
    family.wishlists[u] = wl[u];
  }
  family.gives = { u_demo_asha: 'u_demo_ravi', u_demo_ravi: 'u_demo_meera', u_demo_meera: 'u_demo_kabir', u_demo_kabir: 'u_demo_asha' };

  const notices: NoticeRec[] = four.map((u, i) => ({
    id: `n_demo_${i + 1}`, userId: u, groupId: 'g_demo_family', kind: 'DRAW_READY', createdAt: '2026-12-15T08:00:00.000Z', read: false,
    text: 'The draw is done. Open the reveal to see who you are giving to.',
  }));

  users.u_demo_asha.birthday = '12-28';
  const lists: ListRec[] = [{
    id: 'l_demo_birthday', ownerId: 'u_demo_asha', title: 'Birthday', theme: 'birthday', visibility: 'link', shareCode: DEMO_LIST_CODE,
    items: wish('ab', [['Insulated steel water bottle', 799], ['Hardcover notebook, A5', 299], ['Dark chocolate gift box', 849]]), updatedAt: at,
  }];

  return { users, groups: { [office.group.id]: office, [family.group.id]: family }, notices, pods: seedPods(), reports: [], lists, follows: [] };
}
