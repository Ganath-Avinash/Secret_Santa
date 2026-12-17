/** FROZEN CONTRACT. Every screen talks to this interface only. Two implementations: mock.ts and http.ts. */
import type {
  CancelInput, Dashboard, DrawResult, Group, GroupDetail, GroupId, GroupSummary, GiftView, MembershipInput,
  MessageItem, Notice, Product, Profile, PurchaseInput, ReceivedGiftView, Reveal, UserId, WishItem,
  WishlistSaveResult,
} from '../domain/types';

export interface Session {
  userId: UserId;
  email: string;
  name: string;
}

export interface AuthApi {
  /** Returns the current session or null. */
  currentSession(): Promise<Session | null>;
  signUp(input: { name: string; email: string; password: string }): Promise<{ needsVerification: boolean }>;
  /** Mock accepts the code 123456. */
  confirmSignUp(email: string, code: string): Promise<void>;
  signIn(email: string, password: string): Promise<Session>;
  signOut(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  confirmPasswordReset(email: string, code: string, newPassword: string): Promise<void>;
}

export interface CreateGroupInput {
  name: string;
  budgetMin: number;
  budgetMax: number;
  currency: string;
  wishlistDeadline: string;
  drawDate: string;
  allowReciprocal: boolean;
  organiserParticipates: boolean;
  occasion?: string;
  offLimits?: Array<[UserId, UserId]>;
}

export interface SantaApi extends AuthApi {
  getMe(): Promise<Profile>;
  updateMe(input: { name: string; phone?: string }): Promise<Profile>;

  createGroup(input: CreateGroupInput): Promise<Group>;
  listGroups(): Promise<GroupSummary[]>;
  getGroup(id: GroupId): Promise<GroupDetail>;
  updateGroup(id: GroupId, patch: Partial<Pick<Group, 'name' | 'budgetMin' | 'budgetMax' | 'wishlistDeadline' | 'drawDate' | 'allowReciprocal' | 'notes'>>): Promise<Group>;
  /** Mock: returns the invite code and a link; no email is sent. */
  inviteMembers(id: GroupId, emails: string[]): Promise<{ inviteCode: string; link: string }>;
  /** Resolves a code to a group the caller joins. */
  joinByCode(code: string): Promise<{ groupId: GroupId }>;
  /** Public preview of a group from its code, for the join page. */
  previewInvite(code: string): Promise<{ groupName: string; budgetMin: number; budgetMax: number; currency: string; drawDate: string }>;
  saveMembership(id: GroupId, input: MembershipInput): Promise<void>;
  leaveGroup(id: GroupId): Promise<void>;
  setOffLimits(id: GroupId, pairs: Array<[UserId, UserId]>): Promise<void>;
  getDashboard(id: GroupId): Promise<Dashboard>;
  getMyMembership(id: GroupId): Promise<MembershipInput | null>;

  getWishlist(id: GroupId): Promise<WishItem[]>;
  saveWishlist(id: GroupId, items: WishItem[]): Promise<WishlistSaveResult>;
  searchProducts(query: string, maxPrice?: number): Promise<Product[]>;

  runDraw(id: GroupId): Promise<DrawResult>;
  getReveal(id: GroupId): Promise<Reveal | null>;
  markMemberOut(id: GroupId, userId: UserId): Promise<void>;

  listNotices(id: GroupId): Promise<Notice[]>;
  markNoticeRead(id: GroupId, noticeId: string): Promise<void>;

  /* Release 2 */
  listMessages(id: GroupId): Promise<MessageItem[]>;
  sendMessage(id: GroupId, body: string, as: 'santa' | 'receiver'): Promise<void>;
  reportMessage(id: GroupId, messageId: string): Promise<void>;
  sendNudge(id: GroupId): Promise<void>;
  thankYou(id: GroupId, body: string): Promise<void>;
  getGift(id: GroupId): Promise<GiftView>;
  savePurchase(id: GroupId, input: PurchaseInput): Promise<GiftView>;
  cancelOrder(id: GroupId, input: CancelInput): Promise<GiftView>;
  getReceivedGift(id: GroupId): Promise<ReceivedGiftView>;
  confirmDelivery(id: GroupId): Promise<void>;
  /** Giver withdraws after the draw (FR-6.7). Runs repair. */
  leaveAfterDraw(id: GroupId): Promise<void>;
}
