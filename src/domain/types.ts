/** FROZEN CONTRACT. Shared by the app, the mock, the draw engine and the backend. Do not edit without the lead. */

export type UserId = string;
export type GroupId = string;

export type GroupState = 'DRAFT' | 'OPEN' | 'WISHLISTS' | 'DRAWN' | 'SHOPPING' | 'DELIVERED' | 'CLOSED';
export type MemberStatus = 'invited' | 'active' | 'out';
export type Role = 'organiser' | 'participant';

export interface Profile {
  id: UserId;
  name: string;
  email: string;
  phone?: string;
  /** Birthday as 'MM-DD' (no year). Followers get a reminder (phase A). */
  birthday?: string;
}

export interface Group {
  id: GroupId;
  name: string;
  budgetMin: number;
  budgetMax: number;
  currency: string; // ISO code, e.g. "INR"
  wishlistDeadline: string; // ISO date
  drawDate: string; // ISO date
  state: GroupState;
  organiserId: UserId;
  allowReciprocal: boolean;
  occasion: string;
  inviteCode: string;
  version: number;
  notes?: string;
  /** 'choose' = each member lists people they would like to give to; the draw honours these where the rules allow (FR-2.9). Default 'random'. */
  matchMode?: MatchMode;
  /** Set when this group came from a public pod (FR-10). */
  podId?: string;
  /** Set when this group is a new round of an earlier group (FR-2.10). */
  previousGroupId?: string;
  /** Default 'secret-santa'. 'white-elephant' is an in-person swap game: no private matches, a turn order instead (phase B). */
  exchangeType?: ExchangeType;
  /** Organiser choice: once the exchange is DELIVERED or CLOSED, members can see who their Santa was. */
  revealAfterExchange?: boolean;
  /** White elephant only: how many times one gift can be stolen. */
  stealLimit?: number;
}

export type ExchangeType = 'secret-santa' | 'white-elephant';

export type MatchMode = 'random' | 'choose';

export interface GroupSummary {
  id: GroupId;
  name: string;
  state: GroupState;
  role: Role;
  memberCount: number;
}

export interface GroupDetail extends Group {
  memberCount: number;
  role: Role;
  myStatus: MemberStatus;
  /** True once the caller has saved a valid wishlist. */
  myWishlistDone: boolean;
  /** True when the caller has entered an address for this group. */
  myAddressDone: boolean;
}

export interface WishItem {
  id: string;
  title: string;
  link?: string;
  note?: string;
  price?: number;
}

export interface WishlistSaveResult {
  ok: true;
  /** Item ids whose price is above the group's maximum budget (FR-3.4). */
  overBudget: string[];
}

export interface MembershipInput {
  displayName: string;
  address: string;
  phone?: string;
}

export interface DashboardMember {
  userId: UserId;
  displayName: string;
  status: MemberStatus;
  wishlistCount: number;
  /** R2: gift status. Never proof, receiver or message content (FR-9.3). */
  giftStatus?: GiftStatus;
}

export interface Dashboard {
  group: Group;
  members: DashboardMember[];
  drawn: boolean;
  offLimits: Array<[UserId, UserId]>;
  /** Threads that members reported. No content, no names (FR-8.4). The organiser may mute them. */
  reportedThreads?: Array<{ threadId: string; reports: number; muted: boolean }>;
}

export type DrawResult =
  | { ok: true }
  | { ok: false; reason: string; suggestions: string[] };

export interface Reveal {
  receiverName: string;
  address: string;
  phone?: string;
  wishlist: WishItem[];
}

export type NoticeKind =
  | 'DRAW_READY'
  | 'ASSIGNMENT_UPDATED'
  | 'WISHLIST_CHANGED'
  | 'NUDGE'
  | 'ORDER_CANCELLED'
  | 'THANK_YOU'
  | 'INVITED'
  | 'REMINDER'
  | 'POD_READY';

export interface Notice {
  id: string;
  groupId: GroupId;
  kind: NoticeKind;
  createdAt: string;
  read: boolean;
  /** Plain text. Never contains a member name, except ORDER_CANCELLED when the giver chose to reveal (FR-9.5). */
  text: string;
}

/* ---------- Release 2 ---------- */

export type GiftStatus = 'not_started' | 'purchased' | 'delivered' | 'cancelled';

export interface MessageItem {
  id: string;
  threadId: string;
  createdAt: string;
  /** "fromSanta" is shown to the receiver; "fromReceiver" to the giver. No sender id, ever (FR-8.3). */
  direction: 'fromSanta' | 'fromReceiver';
  body: string;
  mine: boolean;
  closed?: boolean;
}

export interface PurchaseInput {
  purchasedAt: string; // ISO date
  expectedBy?: string; // ISO date
  /** Data URL of a screenshot. The server strips metadata (FR-9.2). */
  proofDataUrl?: string;
}

export interface GiftView {
  status: GiftStatus;
  purchasedAt?: string;
  expectedBy?: string;
  hasProof: boolean;
}

export interface ReceivedGiftView {
  /** What the receiver may see about the gift that is coming to them. */
  status: GiftStatus;
  expectedBy?: string;
  proofDataUrl?: string;
  /** Present only after a cancel where the giver chose to reveal. */
  cancelApology?: { message: string; santaName?: string };
}

export interface CancelInput {
  message: string;
  revealIdentity: boolean;
}

export interface Product {
  id: string;
  title: string;
  price: number;
  currency: string;
  imageUrl?: string;
  url?: string;
  sample: boolean;
}

export type ApiErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'INVALID'
  | 'CONFLICT'
  | 'NO_VALID_DRAW'
  | 'RATE_LIMITED';

export class ApiError extends Error {
  code: ApiErrorCode;
  constructor(code: ApiErrorCode, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

export const LIMITS = {
  wishlistMin: 3,
  wishlistMax: 10,
  messageMax: 500,
  minGroupSize: 3,
} as const;


/* ---------- Release 3 ---------- */

export type BudgetBand = 'under-500' | '500-1000' | '1000-2000' | '2000-plus';
export const BUDGET_BANDS: Array<{ id: BudgetBand; label: string; min: number; max: number }> = [
  { id: 'under-500', label: 'Under 500', min: 0, max: 500 },
  { id: '500-1000', label: '500 to 1,000', min: 500, max: 1000 },
  { id: '1000-2000', label: '1,000 to 2,000', min: 1000, max: 2000 },
  { id: '2000-plus', label: '2,000 and above', min: 2000, max: 5000 },
];

export interface PodSummary {
  id: string;
  /** Occasion label, e.g. "Christmas". */
  occasion: string;
  band: BudgetBand;
  currency: string;
  /** Members so far, 0 to 4. A pod fills at 3 or 4 (FR-10.2). */
  memberCount: number;
  capacity: 4;
  minToStart: 3;
  /** Plain-language note, e.g. "Draw starts 3 days after the pod fills". */
  note: string;
  joined: boolean;
}

export interface PodJoinInput {
  displayName: string;
  /** Locker or city-level address is allowed (FR-10.4). */
  address: string;
}

export interface Preferences {
  /** Up to 3 member ids this person would like to give to, most wanted first. Only used when matchMode is 'choose'. */
  wantToGive: UserId[];
}

export interface GroupMemberLite {
  userId: UserId;
  displayName: string;
}

export interface GiftIdeas {
  enabled: boolean;
  ideas: string[];
  /** 'sample' for the offline helper, 'bedrock' when the backend flag is on. */
  source: 'sample' | 'bedrock';
}


/* ---------- Phase A: personal wish lists, following, gift guides ---------- */

export type WishTheme =
  | 'general' | 'birthday' | 'christmas' | 'kids' | 'baby' | 'graduation' | 'back-to-school' | 'anniversary';
export const WISH_THEMES: Array<{ id: WishTheme; label: string }> = [
  { id: 'general', label: 'Everyday' }, { id: 'birthday', label: 'Birthday' }, { id: 'christmas', label: 'Christmas' },
  { id: 'kids', label: 'Kids' }, { id: 'baby', label: 'Baby' }, { id: 'graduation', label: 'Graduation' },
  { id: 'back-to-school', label: 'Back to school' }, { id: 'anniversary', label: 'Anniversary' },
];

export type WishVisibility = 'private' | 'link';

export interface PersonalWishlist {
  id: string;
  title: string;
  theme: WishTheme;
  /** 'link' = anyone with the share code can view and follow it. */
  visibility: WishVisibility;
  /** Present for the owner. Used in /s/:code links. */
  shareCode: string;
  items: WishItem[];
  updatedAt: string;
}

export interface FollowedWishlist {
  id: string;
  ownerName: string;
  /** Owner's birthday 'MM-DD' if shared. */
  ownerBirthday?: string;
  title: string;
  theme: WishTheme;
  itemCount: number;
  shareCode: string;
}

export interface SharedWishlistView {
  ownerName: string;
  list: Pick<PersonalWishlist, 'id' | 'title' | 'theme' | 'items' | 'shareCode'>;
  following: boolean;
}

export interface UpcomingBirthday {
  ownerName: string;
  birthday: string; // 'MM-DD'
  daysAway: number;
  listId: string;
}

export interface GiftGuide {
  id: string;
  title: string;
  blurb: string;
  products: Product[];
}

export const PERSONAL_LIST_MAX_ITEMS = 50;


/* ---------- Phase B: exchange types, activity feed, reveal after the exchange ---------- */

export type ActivityKind = 'joined' | 'wishlist_ready' | 'draw_done' | 'turn_order_set' | 'announcement' | 'group_closed';

export interface ActivityItem {
  id: string;
  at: string;
  kind: ActivityKind;
  /** Plain text. Never mentions matches. Joins and wishlist updates may name the member. */
  text: string;
}

export interface TurnOrderEntry {
  position: number;
  userId: UserId;
  displayName: string;
}

export interface TurnOrder {
  set: boolean;
  order: TurnOrderEntry[];
  myPosition?: number;
  stealLimit: number;
}

export interface SantaReveal {
  /** Null until the exchange is over, or when the organiser did not allow it. */
  santaName: string | null;
}

/** Wording per occasion (FR-11.1, 11.2). Screens use these instead of hard-coded "Secret Santa". */
export interface OccasionPreset {
  id: string;
  label: string;
  /** What the person who gives is called, e.g. "Secret Santa". */
  giver: string;
  /** Short name for the whole exchange, e.g. "Secret Santa". */
  exchange: string;
  emoji: string;
}
export const OCCASION_PRESETS: OccasionPreset[] = [
  { id: 'christmas', label: 'Christmas', giver: 'Secret Santa', exchange: 'Secret Santa', emoji: '🎄' },
  { id: 'diwali', label: 'Diwali', giver: 'Secret Friend', exchange: 'Diwali gift swap', emoji: '🪔' },
  { id: 'eid', label: 'Eid', giver: 'Secret Eidi', exchange: 'Secret Eidi', emoji: '🌙' },
  { id: 'hanukkah', label: 'Hanukkah', giver: 'Hanukkah Harry', exchange: 'Hanukkah Harry', emoji: '🕎' },
  { id: 'valentine', label: "Valentine's", giver: 'Secret Admirer', exchange: 'Secret Valentine', emoji: '💝' },
  { id: 'birthday', label: 'Birthday', giver: 'Secret Friend', exchange: 'Birthday gift swap', emoji: '🎂' },
  { id: 'custom', label: 'Other', giver: 'Secret Friend', exchange: 'Gift exchange', emoji: '🎁' },
];
export function occasionPreset(id?: string): OccasionPreset {
  return OCCASION_PRESETS.find((o) => o.id === (id ?? 'christmas')) ?? OCCASION_PRESETS[0]!;
}
