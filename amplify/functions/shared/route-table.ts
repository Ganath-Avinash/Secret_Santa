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
  /** False only for the public invite preview. */
  auth: boolean;
  /** Stricter throttle for this route (requests per second, burst). Default throttle applies otherwise. */
  throttle?: { rate: number; burst: number };
  release: 'R1' | 'R2';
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
];

/** Routes that must never return anything about who draws whom, except the caller's own receiver on `getReveal`. */
export const REVEAL_ROUTE = 'getReveal';
