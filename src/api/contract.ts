/** FROZEN CONTRACT. Every screen talks to this interface only. Two implementations: mock.ts and http.ts. */
import type {
  ActivityItem, ExchangeType, SantaReveal, TurnOrder,
  FollowedWishlist, GiftGuide, PersonalWishlist, SharedWishlistView, UpcomingBirthday, WishTheme, WishVisibility,
  BudgetBand, GiftIdeas, GroupMemberLite, MatchMode, PodJoinInput, PodSummary, Preferences,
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
  matchMode?: MatchMode;
  exchangeType?: ExchangeType;
  revealAfterExchange?: boolean;
  stealLimit?: number;
  offLimits?: Array<[UserId, UserId]>;
}

export interface SantaApi extends AuthApi {
  getMe(): Promise<Profile>;
  updateMe(input: { name: string; phone?: string; birthday?: string }): Promise<Profile>;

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

  /* Release 3 and backend gaps */
  /** Members of a group the caller belongs to: names only (used for off-limits, preferences, report). */
  listMembers(id: GroupId): Promise<GroupMemberLite[]>;
  /** FR-2.9: members' preferences for choose-your-Santa mode. */
  getPreferences(id: GroupId): Promise<Preferences>;
  savePreferences(id: GroupId, prefs: Preferences): Promise<void>;
  /** FR-2.10: organiser closes the group; addresses are deleted 30 days later. */
  closeGroup(id: GroupId): Promise<void>;
  /** FR-2.10: organiser starts a new round with last round's pairings excluded. Returns the new group id. */
  startNextRound(id: GroupId): Promise<{ groupId: GroupId }>;
  /** FR-8.4: organiser mutes a message thread without reading it. */
  muteThread(id: GroupId, threadId: string): Promise<void>;
  /** FR-1.5: delete the caller's account and data. */
  deleteAccount(): Promise<void>;

  /** FR-10: public pods. */
  listPods(filter?: { band?: BudgetBand }): Promise<PodSummary[]>;
  joinPod(podId: string, input: PodJoinInput): Promise<{ podId: string; groupId?: GroupId }>;
  leavePod(podId: string): Promise<void>;
  /** FR-10.5: report or block another member. A block adds the pair to the off-limits list before the draw. */
  reportMember(id: GroupId, userId: string, reason: string): Promise<void>;
  blockMember(id: GroupId, userId: string): Promise<void>;

  /** FR-11.3: gift ideas behind a feature flag. */
  getGiftIdeas(id: GroupId): Promise<GiftIdeas>;

  /* Phase A: personal wish lists, following, gift guides */
  listMyWishlists(): Promise<PersonalWishlist[]>;
  /** Creates when id is empty. Max PERSONAL_LIST_MAX_ITEMS items. */
  saveMyWishlist(input: { id?: string; title: string; theme: WishTheme; visibility: WishVisibility; items: WishItem[] }): Promise<PersonalWishlist>;
  deleteMyWishlist(id: string): Promise<void>;
  /** Public by share code: no sign-in needed to view; following needs sign-in. */
  viewSharedWishlist(shareCode: string): Promise<SharedWishlistView>;
  followWishlist(shareCode: string): Promise<void>;
  unfollowWishlist(listId: string): Promise<void>;
  listFollowing(): Promise<FollowedWishlist[]>;
  getFollowedWishlist(listId: string): Promise<SharedWishlistView>;
  upcomingBirthdays(withinDays?: number): Promise<UpcomingBirthday[]>;
  getGiftGuides(): Promise<GiftGuide[]>;

  /* Phase B */
  listActivity(id: GroupId): Promise<ActivityItem[]>;
  /** Organiser only. Max 280 characters. */
  postAnnouncement(id: GroupId, text: string): Promise<void>;
  /** White elephant: organiser sets a random turn order once. Members need 3 or more. */
  setTurnOrder(id: GroupId): Promise<TurnOrder>;
  getTurnOrder(id: GroupId): Promise<TurnOrder>;
  /** Secret Santa: after the exchange, if the organiser allowed it. */
  getSantaReveal(id: GroupId): Promise<SantaReveal>;
}
