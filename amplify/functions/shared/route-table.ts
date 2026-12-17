/**
 * Every API route, as data. Shared by the CDK stack (to create the routes) and the Lambda router (to dispatch),
 * so the two cannot drift apart. No AWS imports here.
 */
export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type Target = 'api' | 'draw-repair';

export interface RouteDef {
  name: string;
  method: Method;
  /** API Gateway path syntax, e.g. /v1/groups/{id}. */
  path: string;
  target: Target;
  /** False only for the public routes (invite preview, shared wish list view). */
  auth: boolean;
  /** Stricter throttle for this route (requests per second, burst). Default throttle applies otherwise. */
  throttle?: { rate: number; burst: number };
  release: 'R1' | 'R2' | 'R3' | 'A' | 'B';
}

export const API_BASE = '/v1';
const g = '/v1/groups/{id}';

export const ROUTES: readonly RouteDef[] = [
  { name: 'getMe', method: 'GET', path: '/v1/me', target: 'api', auth: true, release: 'R1' },
  { name: 'updateMe', method: 'PUT', path: '/v1/me', target: 'api', auth: true, release: 'R1' },
  { name: 'createGroup', method: 'POST', path: '/v1/groups', target: 'api', auth: true, release: 'R1' },
  { name: 'listGroups', method: 'GET', path: '/v1/groups', target: 'api', auth: true, release: 'R1' },
  { name: 'getGroup', method: 'GET', path: g, target: 'api', auth: true, release: 'R1' },
  { name: 'updateGroup', method: 'PATCH', path: g, target: 'api', auth: true, release: 'R1' },
  { name: 'inviteMembers', method: 'POST', path: `${g}/invites`, target: 'api', auth: true, release: 'R1' },
  { name: 'joinByCode', method: 'POST', path: '/v1/join', target: 'api', auth: true, throttle: { rate: 5, burst: 10 }, release: 'R1' },
  { name: 'previewInvite', method: 'GET', path: '/v1/invites/{code}', target: 'api', auth: false, throttle: { rate: 5, burst: 10 }, release: 'R1' },
  { name: 'saveMembership', method: 'PUT', path: `${g}/membership`, target: 'api', auth: true, release: 'R1' },
  { name: 'getMyMembership', method: 'GET', path: `${g}/membership`, target: 'api', auth: true, release: 'R1' },
  { name: 'leaveGroup', method: 'DELETE', path: `${g}/membership`, target: 'api', auth: true, release: 'R1' },
  { name: 'setOffLimits', method: 'PUT', path: `${g}/offlimits`, target: 'api', auth: true, release: 'R1' },
  { name: 'getDashboard', method: 'GET', path: `${g}/dashboard`, target: 'api', auth: true, release: 'R1' },
  { name: 'getWishlist', method: 'GET', path: `${g}/wishlist`, target: 'api', auth: true, release: 'R1' },
  { name: 'saveWishlist', method: 'PUT', path: `${g}/wishlist`, target: 'api', auth: true, release: 'R1' },
  { name: 'searchProducts', method: 'GET', path: '/v1/products', target: 'api', auth: true, release: 'R2' },
  { name: 'searchGroupProducts', method: 'GET', path: `${g}/products`, target: 'api', auth: true, release: 'R2' },
  { name: 'runDraw', method: 'POST', path: `${g}/draw`, target: 'draw-repair', auth: true, throttle: { rate: 2, burst: 5 }, release: 'R1' },
  { name: 'getReveal', method: 'GET', path: `${g}/reveal`, target: 'api', auth: true, release: 'R1' },
  { name: 'markMemberOut', method: 'POST', path: `${g}/members/{userId}/out`, target: 'draw-repair', auth: true, throttle: { rate: 2, burst: 5 }, release: 'R1' },
  { name: 'listNotices', method: 'GET', path: `${g}/notices`, target: 'api', auth: true, release: 'R1' },
  { name: 'markNoticeRead', method: 'POST', path: `${g}/notices/{noticeId}/read`, target: 'api', auth: true, release: 'R1' },
  // Release 2
  { name: 'listMessages', method: 'GET', path: `${g}/messages`, target: 'api', auth: true, release: 'R2' },
  { name: 'sendMessage', method: 'POST', path: `${g}/messages`, target: 'api', auth: true, throttle: { rate: 5, burst: 10 }, release: 'R2' },
  { name: 'reportMessage', method: 'POST', path: `${g}/messages/{messageId}/report`, target: 'api', auth: true, release: 'R2' },
  { name: 'sendNudge', method: 'POST', path: `${g}/nudge`, target: 'api', auth: true, throttle: { rate: 5, burst: 10 }, release: 'R2' },
  { name: 'thankYou', method: 'POST', path: `${g}/thank-you`, target: 'api', auth: true, release: 'R2' },
  { name: 'getGift', method: 'GET', path: `${g}/gift`, target: 'api', auth: true, release: 'R2' },
  { name: 'savePurchase', method: 'PUT', path: `${g}/purchase`, target: 'api', auth: true, release: 'R2' },
  { name: 'saveProof', method: 'PUT', path: `${g}/gift/proof`, target: 'api', auth: true, release: 'R2' },
  { name: 'cancelOrder', method: 'POST', path: `${g}/gift/cancel`, target: 'api', auth: true, release: 'R2' },
  { name: 'getReceivedGift', method: 'GET', path: `${g}/gift/received`, target: 'api', auth: true, release: 'R2' },
  { name: 'confirmDelivery', method: 'POST', path: `${g}/gift/received/confirm`, target: 'api', auth: true, release: 'R2' },
  { name: 'leaveAfterDraw', method: 'POST', path: `${g}/leave-after-draw`, target: 'draw-repair', auth: true, throttle: { rate: 2, burst: 5 }, release: 'R2' },
  // Release 3. The message path keeps the name {messageId} because API Gateway wants one name per path position;
  // the mute route reads it as a thread id.
  { name: 'listMembers', method: 'GET', path: `${g}/members`, target: 'api', auth: true, release: 'R3' },
  { name: 'getPreferences', method: 'GET', path: `${g}/preferences`, target: 'api', auth: true, release: 'R3' },
  { name: 'savePreferences', method: 'PUT', path: `${g}/preferences`, target: 'api', auth: true, release: 'R3' },
  { name: 'closeGroup', method: 'POST', path: `${g}/close`, target: 'api', auth: true, release: 'R3' },
  { name: 'startNextRound', method: 'POST', path: `${g}/next-round`, target: 'api', auth: true, throttle: { rate: 2, burst: 5 }, release: 'R3' },
  { name: 'muteThread', method: 'POST', path: `${g}/messages/{messageId}/mute`, target: 'api', auth: true, release: 'R3' },
  // Runs in draw-repair because it may need the repair engine (the caller's receiver and giver are re-matched).
  { name: 'deleteAccount', method: 'DELETE', path: '/v1/me', target: 'draw-repair', auth: true, throttle: { rate: 1, burst: 3 }, release: 'R3' },
  { name: 'listPods', method: 'GET', path: '/v1/pods', target: 'api', auth: true, release: 'R3' },
  { name: 'joinPod', method: 'POST', path: '/v1/pods/{id}/join', target: 'api', auth: true, throttle: { rate: 5, burst: 10 }, release: 'R3' },
  { name: 'leavePod', method: 'DELETE', path: '/v1/pods/{id}/membership', target: 'api', auth: true, release: 'R3' },
  { name: 'reportUser', method: 'POST', path: `${g}/report-user`, target: 'api', auth: true, throttle: { rate: 2, burst: 5 }, release: 'R3' },
  { name: 'blockUser', method: 'POST', path: `${g}/block-user`, target: 'api', auth: true, throttle: { rate: 2, burst: 5 }, release: 'R3' },
  { name: 'getIdeas', method: 'GET', path: `${g}/ideas`, target: 'api', auth: true, throttle: { rate: 2, burst: 5 }, release: 'R3' },
  // Phase A. The public shared view has no authorizer (a JWT is not even read there, so `following` is always false);
  // signed-in clients use /v1/me/shared/{code}, which answers the same body with `following` computed.
  { name: 'listMyWishlists', method: 'GET', path: '/v1/me/wishlists', target: 'api', auth: true, release: 'A' },
  { name: 'createMyWishlist', method: 'POST', path: '/v1/me/wishlists', target: 'api', auth: true, release: 'A' },
  { name: 'updateMyWishlist', method: 'PUT', path: '/v1/me/wishlists/{id}', target: 'api', auth: true, release: 'A' },
  { name: 'deleteMyWishlist', method: 'DELETE', path: '/v1/me/wishlists/{id}', target: 'api', auth: true, release: 'A' },
  { name: 'viewSharedPublic', method: 'GET', path: '/v1/shared/{code}', target: 'api', auth: false, throttle: { rate: 3, burst: 6 }, release: 'A' },
  { name: 'viewShared', method: 'GET', path: '/v1/me/shared/{code}', target: 'api', auth: true, throttle: { rate: 10, burst: 20 }, release: 'A' },
  // One path parameter name per position ({ref}): a share code for POST, a list id for GET and DELETE.
  { name: 'followWishlist', method: 'POST', path: '/v1/me/following/{ref}', target: 'api', auth: true, throttle: { rate: 5, burst: 10 }, release: 'A' },
  { name: 'unfollowWishlist', method: 'DELETE', path: '/v1/me/following/{ref}', target: 'api', auth: true, release: 'A' },
  { name: 'listFollowing', method: 'GET', path: '/v1/me/following', target: 'api', auth: true, release: 'A' },
  { name: 'getFollowed', method: 'GET', path: '/v1/me/following/{ref}', target: 'api', auth: true, release: 'A' },
  { name: 'upcomingBirthdays', method: 'GET', path: '/v1/me/birthdays', target: 'api', auth: true, release: 'A' },
  { name: 'getGiftGuides', method: 'GET', path: '/v1/guides', target: 'api', auth: true, release: 'A' },
  // Phase B
  { name: 'listActivity', method: 'GET', path: `${g}/activity`, target: 'api', auth: true, release: 'B' },
  { name: 'postAnnouncement', method: 'POST', path: `${g}/announcements`, target: 'api', auth: true, throttle: { rate: 2, burst: 5 }, release: 'B' },
  { name: 'setTurnOrder', method: 'POST', path: `${g}/turn-order`, target: 'api', auth: true, throttle: { rate: 2, burst: 5 }, release: 'B' },
  { name: 'getTurnOrder', method: 'GET', path: `${g}/turn-order`, target: 'api', auth: true, release: 'B' },
  { name: 'getSantaReveal', method: 'GET', path: `${g}/santa-reveal`, target: 'api', auth: true, release: 'B' },
];

/** Routes that must never return anything about who draws whom, except the caller's own receiver on `getReveal`. */
export const REVEAL_ROUTE = 'getReveal';
