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
}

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
  | 'INVITED';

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
