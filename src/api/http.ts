/**
 * fetch-based client for the deployed API (SDD 5.2, 5.3 and "Changes for SRS 0.3").
 * Sign-in goes straight to the Cognito IDP endpoint with USER_PASSWORD_AUTH (no SDK); tokens live in sessionStorage.
 * Routes the SDD does not list (invite preview, my membership, received gift, confirm delivery, thank-you, products)
 * follow the same conventions; see the table in routeFor comments below.
 */
import type {
  ActivityItem, SantaReveal, TurnOrder, CancelInput, Dashboard, DrawResult, Group, GroupDetail, GroupId, GroupSummary, GiftView, MembershipInput, MessageItem, Notice,
  BudgetBand, FollowedWishlist, GiftGuide, GiftIdeas, PersonalWishlist, SharedWishlistView, UpcomingBirthday, GroupMemberLite, PodSummary, Preferences, Product, Profile, PurchaseInput, ReceivedGiftView, Reveal, UserId, WishItem, WishlistSaveResult, ApiErrorCode,
} from '../domain/types';
import { ApiError } from '../domain/types';
import type { SantaApi, Session } from './contract';

const TOKEN_KEY = 'santa.http.tokens.v1';
const ERROR_CODES: ApiErrorCode[] = ['UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'INVALID', 'CONFLICT', 'NO_VALID_DRAW', 'RATE_LIMITED'];

interface Tokens { idToken: string; accessToken: string; refreshToken?: string }

/* ---------- token storage ---------- */

function ss(): Storage | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
  } catch {
    return null;
  }
}
let memTokens: Tokens | null = null;

function loadTokens(): Tokens | null {
  const s = ss();
  if (!s) return memTokens;
  try {
    const raw = s.getItem(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as Tokens) : null;
  } catch {
    return null;
  }
}
function saveTokens(t: Tokens | null): void {
  memTokens = t;
  const s = ss();
  if (!s) return;
  if (t) s.setItem(TOKEN_KEY, JSON.stringify(t));
  else s.removeItem(TOKEN_KEY);
}

function decodeJwt(token: string): Record<string, unknown> | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='));
    const json = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}
const expiresSoon = (token: string): boolean => {
  const exp = decodeJwt(token)?.exp;
  return typeof exp !== 'number' || exp * 1000 - Date.now() < 30_000;
};

/* ---------- config ---------- */

function env(): { apiUrl: string; poolId: string; clientId: string } {
  const e = import.meta.env;
  return { apiUrl: (e.VITE_API_URL ?? '').replace(/\/+$/, ''), poolId: e.VITE_USER_POOL_ID ?? '', clientId: e.VITE_USER_POOL_CLIENT_ID ?? '' };
}
function region(): string {
  const r = env().poolId.split('_')[0];
  if (!r) throw new ApiError('INVALID', 'VITE_USER_POOL_ID is not set.');
  return r;
}

/* ---------- Cognito (plain fetch) ---------- */

const COGNITO_MAP: Record<string, ApiErrorCode> = {
  NotAuthorizedException: 'UNAUTHENTICATED',
  UserNotFoundException: 'UNAUTHENTICATED',
  UserNotConfirmedException: 'FORBIDDEN',
  UsernameExistsException: 'CONFLICT',
  CodeMismatchException: 'INVALID',
  ExpiredCodeException: 'INVALID',
  InvalidPasswordException: 'INVALID',
  InvalidParameterException: 'INVALID',
  LimitExceededException: 'RATE_LIMITED',
  TooManyRequestsException: 'RATE_LIMITED',
  TooManyFailedAttemptsException: 'RATE_LIMITED',
  ResourceNotFoundException: 'NOT_FOUND',
};

async function cognito<T>(target: string, body: Record<string, unknown>): Promise<T> {
  const { clientId } = env();
  if (!clientId) throw new ApiError('INVALID', 'VITE_USER_POOL_CLIENT_ID is not set.');
  let res: Response;
  try {
    res = await fetch(`https://cognito-idp.${region()}.amazonaws.com/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-amz-json-1.1', 'X-Amz-Target': `AWSCognitoIdentityProviderService.${target}` },
      body: JSON.stringify({ ClientId: clientId, ...body }),
    });
  } catch {
    throw new ApiError('UNAUTHENTICATED', 'Could not reach the sign-in service. Check your connection.');
  }
  const data = (await res.json().catch(() => ({}))) as { __type?: string; message?: string; Message?: string };
  if (!res.ok) {
    const type = (data.__type ?? '').split('#').pop() ?? '';
    throw new ApiError(COGNITO_MAP[type] ?? 'UNAUTHENTICATED', data.message ?? data.Message ?? 'Sign-in failed.');
  }
  return data as T;
}

interface AuthResult { AuthenticationResult?: { IdToken: string; AccessToken: string; RefreshToken?: string } }

function sessionFrom(idToken: string): Session | null {
  const c = decodeJwt(idToken);
  if (!c || typeof c.sub !== 'string') return null;
  const email = typeof c.email === 'string' ? c.email : '';
  return { userId: c.sub, email, name: typeof c.name === 'string' && c.name ? c.name : email };
}

let refreshing: Promise<Tokens | null> | null = null;
async function freshTokens(): Promise<Tokens | null> {
  const t = loadTokens();
  if (!t) return null;
  if (!expiresSoon(t.idToken)) return t;
  if (!t.refreshToken) {
    saveTokens(null);
    return null;
  }
  refreshing ??= (async () => {
    try {
      const r = await cognito<AuthResult>('InitiateAuth', { AuthFlow: 'REFRESH_TOKEN_AUTH', AuthParameters: { REFRESH_TOKEN: t.refreshToken } });
      const a = r.AuthenticationResult;
      if (!a) throw new ApiError('UNAUTHENTICATED', 'Session expired.');
      const next: Tokens = { idToken: a.IdToken, accessToken: a.AccessToken, refreshToken: a.RefreshToken ?? t.refreshToken };
      saveTokens(next);
      return next;
    } catch {
      saveTokens(null);
      return null;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/* ---------- REST ---------- */

async function call<T>(method: string, path: string, opts: { body?: unknown; query?: Record<string, string | number | undefined>; auth?: boolean | 'optional' } = {}): Promise<T> {
  const { apiUrl } = env();
  if (!apiUrl) throw new ApiError('INVALID', 'VITE_API_URL is not set.');
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.auth !== false) {
    const t = await freshTokens();
    if (!t && opts.auth !== 'optional') throw new ApiError('UNAUTHENTICATED', 'Please sign in.');
    if (t) headers.Authorization = t.idToken;
  }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const qs = Object.entries(opts.query ?? {})
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  let res: Response;
  try {
    res = await fetch(`${apiUrl}/v1${path}${qs ? `?${qs}` : ''}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  } catch {
    throw new ApiError('RATE_LIMITED', 'Could not reach the server. Check your connection and try again.');
  }
  const raw = await res.text();
  let data: unknown = undefined;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = undefined;
    }
  }
  if (!res.ok) {
    const e = (data as { error?: { code?: string; message?: string } } | undefined)?.error;
    const fallback: ApiErrorCode = res.status === 401 ? 'UNAUTHENTICATED' : res.status === 403 ? 'FORBIDDEN' : res.status === 404 ? 'NOT_FOUND' : res.status === 409 ? 'CONFLICT' : res.status === 429 ? 'RATE_LIMITED' : 'INVALID';
    const code = ERROR_CODES.includes(e?.code as ApiErrorCode) ? (e!.code as ApiErrorCode) : fallback;
    throw new ApiError(code, e?.message ?? `Request failed (${res.status}).`);
  }
  return data as T;
}

const g = (id: GroupId): string => `/groups/${encodeURIComponent(id)}`;

export function createHttpApi(): SantaApi {
  return {
    /* ----- auth ----- */
    async currentSession() {
      const t = await freshTokens();
      return t ? sessionFrom(t.idToken) : null;
    },
    async signUp({ name, email, password }) {
      const r = await cognito<{ UserConfirmed?: boolean }>('SignUp', {
        Username: email.trim().toLowerCase(),
        Password: password,
        UserAttributes: [{ Name: 'email', Value: email.trim().toLowerCase() }, { Name: 'name', Value: name.trim() }],
      });
      return { needsVerification: !r.UserConfirmed };
    },
    async confirmSignUp(email, code) {
      await cognito('ConfirmSignUp', { Username: email.trim().toLowerCase(), ConfirmationCode: code.trim() });
    },
    async signIn(email, password) {
      const r = await cognito<AuthResult>('InitiateAuth', {
        AuthFlow: 'USER_PASSWORD_AUTH',
        AuthParameters: { USERNAME: email.trim().toLowerCase(), PASSWORD: password },
      });
      const a = r.AuthenticationResult;
      if (!a) throw new ApiError('UNAUTHENTICATED', 'Additional sign-in steps are required, which this app does not support.');
      const s = sessionFrom(a.IdToken);
      if (!s) throw new ApiError('UNAUTHENTICATED', 'The sign-in token was not understood.');
      saveTokens({ idToken: a.IdToken, accessToken: a.AccessToken, refreshToken: a.RefreshToken });
      return s;
    },
    async signOut() {
      const t = loadTokens();
      saveTokens(null);
      if (t?.accessToken) {
        try {
          await cognito('GlobalSignOut', { AccessToken: t.accessToken });
        } catch {
          /* tokens are already gone locally */
        }
      }
    },
    async requestPasswordReset(email) {
      await cognito('ForgotPassword', { Username: email.trim().toLowerCase() });
    },
    async confirmPasswordReset(email, code, newPassword) {
      await cognito('ConfirmForgotPassword', { Username: email.trim().toLowerCase(), ConfirmationCode: code.trim(), Password: newPassword });
    },

    /* ----- profile ----- */
    getMe: () => call<Profile>('GET', '/me'),
    updateMe: (input) => call<Profile>('PUT', '/me', { body: input }),

    /* ----- groups ----- */
    createGroup: (input) => call<Group>('POST', '/groups', { body: input }),
    listGroups: () => call<GroupSummary[]>('GET', '/groups'),
    getGroup: (id) => call<GroupDetail>('GET', g(id)),
    updateGroup: (id, patch) => call<Group>('PATCH', g(id), { body: patch }),
    inviteMembers: (id, emails) => call<{ inviteCode: string; link: string }>('POST', `${g(id)}/invites`, { body: { emails } }),
    joinByCode: (code) => call<{ groupId: GroupId }>('POST', '/join', { body: { code } }),
    // Not in SDD 5.2: public preview for the join page.
    previewInvite: (code) => call('GET', `/invites/${encodeURIComponent(code)}`, { auth: false }),
    async saveMembership(id, input: MembershipInput) {
      await call('PUT', `${g(id)}/membership`, { body: input });
    },
    // Not in SDD 5.2: reads the caller's own membership; 404 or null means none saved yet.
    async getMyMembership(id) {
      try {
        return (await call<MembershipInput | null>('GET', `${g(id)}/membership`)) ?? null;
      } catch (e) {
        if (e instanceof ApiError && e.code === 'NOT_FOUND') return null;
        throw e;
      }
    },
    async leaveGroup(id) {
      await call('DELETE', `${g(id)}/membership`);
    },
    async setOffLimits(id, pairs: Array<[UserId, UserId]>) {
      await call('PUT', `${g(id)}/offlimits`, { body: { pairs } });
    },
    getDashboard: (id) => call<Dashboard>('GET', `${g(id)}/dashboard`),

    /* ----- wishlist ----- */
    getWishlist: (id) => call<WishItem[]>('GET', `${g(id)}/wishlist`),
    saveWishlist: (id, items) => call<WishlistSaveResult>('PUT', `${g(id)}/wishlist`, { body: { items } }),
    // SDD 14a puts this under /groups/{id}/products; the contract has no group id, so the budget cap comes from the caller.
    searchProducts: (query, maxPrice) => call<Product[]>('GET', '/products', { query: { query, max: maxPrice } }),

    /* ----- draw ----- */
    runDraw: (id) => call<DrawResult>('POST', `${g(id)}/draw`),
    getReveal: async (id) => (await call<Reveal | null>('GET', `${g(id)}/reveal`)) ?? null,
    async markMemberOut(id, userId) {
      await call('POST', `${g(id)}/members/${encodeURIComponent(userId)}/out`);
    },
    leaveAfterDraw: async (id) => {
      await call('POST', `${g(id)}/leave-after-draw`);
    },

    /* ----- notices ----- */
    listNotices: (id) => call<Notice[]>('GET', `${g(id)}/notices`),
    async markNoticeRead(id, noticeId) {
      await call('POST', `${g(id)}/notices/${encodeURIComponent(noticeId)}/read`);
    },

    /* ----- release 2 ----- */
    listMessages: (id) => call<MessageItem[]>('GET', `${g(id)}/messages`),
    async sendMessage(id, body, as) {
      await call('POST', `${g(id)}/messages`, { body: { body, as } });
    },
    async reportMessage(id, messageId) {
      await call('POST', `${g(id)}/messages/${encodeURIComponent(messageId)}/report`);
    },
    async sendNudge(id) {
      await call('POST', `${g(id)}/nudge`);
    },
    // Not in SDD 5.3: one-shot thank-you (FR-8.5).
    async thankYou(id, body) {
      await call('POST', `${g(id)}/thank-you`, { body: { body } });
    },
    // Giver's own view; SDD "purchase-status" is the organiser route.
    getGift: (id) => call<GiftView>('GET', `${g(id)}/gift`),
    async savePurchase(id, input: PurchaseInput) {
      const { proofDataUrl, ...rest } = input;
      await call('PUT', `${g(id)}/purchase`, { body: rest });
      if (proofDataUrl) await call('PUT', `${g(id)}/gift/proof`, { body: { proofDataUrl } });
      return call<GiftView>('GET', `${g(id)}/gift`);
    },
    async cancelOrder(id, input: CancelInput) {
      await call('POST', `${g(id)}/gift/cancel`, { body: input });
      return call<GiftView>('GET', `${g(id)}/gift`);
    },
    // Not in SDD 5.3: what the receiver may see about the incoming gift.
    getReceivedGift: (id) => call<ReceivedGiftView>('GET', `${g(id)}/gift/received`),
    async confirmDelivery(id) {
      await call('POST', `${g(id)}/gift/received/confirm`);
    },

    /* ----- release 3 ----- */
    listMembers: (id) => call<GroupMemberLite[]>('GET', `${g(id)}/members`),
    getPreferences: (id) => call<Preferences>('GET', `${g(id)}/preferences`),
    async savePreferences(id, prefs) {
      await call('PUT', `${g(id)}/preferences`, { body: prefs });
    },
    async closeGroup(id) {
      await call('POST', `${g(id)}/close`);
    },
    startNextRound: (id) => call<{ groupId: GroupId }>('POST', `${g(id)}/next-round`),
    async muteThread(id, threadId) {
      await call('POST', `${g(id)}/messages/${encodeURIComponent(threadId)}/mute`);
    },
    async deleteAccount() {
      await call('DELETE', '/me');
      saveTokens(null);
    },
    listPods: (filter?: { band?: BudgetBand }) => call<PodSummary[]>('GET', '/pods', { query: { band: filter?.band } }),
    joinPod: (podId, input) => call<{ podId: string; groupId?: GroupId }>('POST', `/pods/${encodeURIComponent(podId)}/join`, { body: input }),
    async leavePod(podId) {
      await call('DELETE', `/pods/${encodeURIComponent(podId)}/membership`);
    },
    async reportMember(id, userId, reason) {
      await call('POST', `${g(id)}/report-user`, { body: { userId, reason } });
    },
    async blockMember(id, userId) {
      await call('POST', `${g(id)}/block-user`, { body: { userId } });
    },
    getGiftIdeas: (id) => call<GiftIdeas>('GET', `${g(id)}/ideas`),

    /* ----- phase A ----- */
    listMyWishlists: () => call<PersonalWishlist[]>('GET', '/me/wishlists'),
    saveMyWishlist: (input) =>
      input.id
        ? call<PersonalWishlist>('PUT', `/me/wishlists/${encodeURIComponent(input.id)}`, { body: input })
        : call<PersonalWishlist>('POST', '/me/wishlists', { body: input }),
    async deleteMyWishlist(id) {
      await call('DELETE', `/me/wishlists/${encodeURIComponent(id)}`);
    },
    viewSharedWishlist: (code) => call<SharedWishlistView>('GET', `/shared/${encodeURIComponent(code)}`, { auth: 'optional' }),
    async followWishlist(code) {
      await call('POST', `/me/following/${encodeURIComponent(code)}`);
    },
    async unfollowWishlist(listId) {
      await call('DELETE', `/me/following/${encodeURIComponent(listId)}`);
    },
    listFollowing: () => call<FollowedWishlist[]>('GET', '/me/following'),
    getFollowedWishlist: (listId) => call<SharedWishlistView>('GET', `/me/following/${encodeURIComponent(listId)}`),
    upcomingBirthdays: (withinDays) => call<UpcomingBirthday[]>('GET', '/me/birthdays', { query: { days: withinDays } }),
    getGiftGuides: () => call<GiftGuide[]>('GET', '/guides', { auth: 'optional' }),

    /* ----- phase B ----- */
    listActivity: (id) => call<ActivityItem[]>('GET', `${g(id)}/activity`),
    async postAnnouncement(id, text) {
      await call('POST', `${g(id)}/announcements`, { body: { text } });
    },
    setTurnOrder: (id) => call<TurnOrder>('POST', `${g(id)}/turn-order`),
    getTurnOrder: (id) => call<TurnOrder>('GET', `${g(id)}/turn-order`),
    getSantaReveal: (id) => call<SantaReveal>('GET', `${g(id)}/santa-reveal`),
  };
}
