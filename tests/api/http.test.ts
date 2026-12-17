// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHttpApi } from '../../src/api/http';
import { ApiError } from '../../src/domain/types';

const b64 = (o: object): string => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const jwt = (claims: object): string => `${b64({ alg: 'none' })}.${b64(claims)}.sig`;
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status });

describe('http client', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_API_URL', 'https://api.example.test/');
    vi.stubEnv('VITE_USER_POOL_ID', 'ap-south-1_AbC123');
    vi.stubEnv('VITE_USER_POOL_CLIENT_ID', 'client123');
    sessionStorage.clear();
    fetchMock.mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('signs in through Cognito, then sends the ID token and maps API errors', async () => {
    const idToken = jwt({ sub: 'u1', email: 'a@x.test', name: 'Ann', exp: Math.floor(Date.now() / 1000) + 3600 });
    fetchMock.mockResolvedValueOnce(json(200, { AuthenticationResult: { IdToken: idToken, AccessToken: 'acc', RefreshToken: 'ref' } }));
    const api = createHttpApi();
    const s = await api.signIn('A@x.test', 'pw-pw-pw-pw');
    expect(s).toEqual({ userId: 'u1', email: 'a@x.test', name: 'Ann' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://cognito-idp.ap-south-1.amazonaws.com/');
    expect(init.headers['X-Amz-Target']).toBe('AWSCognitoIdentityProviderService.InitiateAuth');
    expect(JSON.parse(init.body)).toMatchObject({ AuthFlow: 'USER_PASSWORD_AUTH', ClientId: 'client123', AuthParameters: { USERNAME: 'a@x.test' } });
    expect(await api.currentSession()).toMatchObject({ userId: 'u1' });

    fetchMock.mockResolvedValueOnce(json(200, [{ id: 'g1' }]));
    await api.listGroups();
    expect(fetchMock.mock.calls[1][0]).toBe('https://api.example.test/v1/groups');
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe(idToken);

    fetchMock.mockResolvedValueOnce(json(409, { error: { code: 'CONFLICT', message: 'Already drawn' } }));
    await expect(api.runDraw('g1')).rejects.toMatchObject({ name: 'ApiError', code: 'CONFLICT', message: 'Already drawn' });

    fetchMock.mockResolvedValueOnce(json(200, null));
    expect(await api.getReveal('g1')).toBeNull();
  });

  it('maps Cognito failures and rejects without a token', async () => {
    const api = createHttpApi();
    await expect(api.getMe()).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    fetchMock.mockResolvedValueOnce(json(400, { __type: 'NotAuthorizedException', message: 'Incorrect username or password.' }));
    await expect(api.signIn('a@x.test', 'bad')).rejects.toBeInstanceOf(ApiError);
    fetchMock.mockResolvedValueOnce(json(400, { __type: 'UserNotConfirmedException', message: 'User is not confirmed.' }));
    await expect(api.signIn('a@x.test', 'bad')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    fetchMock.mockResolvedValueOnce(json(400, { __type: 'CodeMismatchException', message: 'Invalid code' }));
    await expect(api.confirmSignUp('a@x.test', '1')).rejects.toMatchObject({ code: 'INVALID' });
  });

  it('uses the documented cancel and proof routes', async () => {
    const idToken = jwt({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600 });
    sessionStorage.setItem('santa.http.tokens.v1', JSON.stringify({ idToken, accessToken: 'a' }));
    fetchMock.mockImplementation(async () => json(200, { status: 'cancelled', hasProof: false }));
    const api = createHttpApi();
    await api.cancelOrder('g1', { message: 'sorry', revealIdentity: false });
    await api.savePurchase('g1', { purchasedAt: '2026-12-01', proofDataUrl: 'data:image/png;base64,AA==' });
    const calls = fetchMock.mock.calls.map((c) => `${c[1].method} ${String(c[0]).replace('https://api.example.test/v1', '')}`);
    expect(calls).toContain('POST /groups/g1/gift/cancel');
    expect(calls).toContain('PUT /groups/g1/purchase');
    expect(calls).toContain('PUT /groups/g1/gift/proof');
  });
});

describe('http client, release 3 routes', () => {
  const fetchMock = vi.fn();
  const idToken = jwt({ sub: 'u1', email: 'a@x.test', name: 'Ann', exp: Math.floor(Date.now() / 1000) + 3600 });
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_API_URL', 'https://api.example.test');
    vi.stubEnv('VITE_USER_POOL_ID', 'ap-south-1_AbC123');
    vi.stubEnv('VITE_USER_POOL_CLIENT_ID', 'client123');
    sessionStorage.clear();
    sessionStorage.setItem('santa.http.tokens.v1', JSON.stringify({ idToken, accessToken: 'acc' }));
    fetchMock.mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const last = (): { method: string; url: string; body: unknown } => {
    const [url, init] = fetchMock.mock.calls.at(-1)!;
    return { method: init.method, url, body: init.body ? JSON.parse(init.body) : undefined };
  };
  const base = 'https://api.example.test/v1';

  it('calls the agreed routes with the agreed bodies', async () => {
    const api = createHttpApi();
    fetchMock.mockImplementation(async () => json(200, {}));

    await api.listMembers('g 1');
    expect(last()).toEqual({ method: 'GET', url: `${base}/groups/g%201/members`, body: undefined });
    await api.getPreferences('g1');
    expect(last()).toMatchObject({ method: 'GET', url: `${base}/groups/g1/preferences` });
    await api.savePreferences('g1', { wantToGive: ['a', 'b'] });
    expect(last()).toEqual({ method: 'PUT', url: `${base}/groups/g1/preferences`, body: { wantToGive: ['a', 'b'] } });
    await api.closeGroup('g1');
    expect(last()).toMatchObject({ method: 'POST', url: `${base}/groups/g1/close` });
    await api.startNextRound('g1');
    expect(last()).toMatchObject({ method: 'POST', url: `${base}/groups/g1/next-round` });
    await api.muteThread('g1', 'th/1');
    expect(last()).toMatchObject({ method: 'POST', url: `${base}/groups/g1/messages/th%2F1/mute` });
    await api.listPods({ band: '500-1000' });
    expect(last()).toMatchObject({ method: 'GET', url: `${base}/pods?band=500-1000` });
    await api.listPods();
    expect(last()).toMatchObject({ method: 'GET', url: `${base}/pods` });
    await api.joinPod('p1', { displayName: 'Ann', address: 'Locker 4' });
    expect(last()).toEqual({ method: 'POST', url: `${base}/pods/p1/join`, body: { displayName: 'Ann', address: 'Locker 4' } });
    await api.leavePod('p1');
    expect(last()).toMatchObject({ method: 'DELETE', url: `${base}/pods/p1/membership` });
    await api.reportMember('g1', 'u2', 'rude');
    expect(last()).toEqual({ method: 'POST', url: `${base}/groups/g1/report-user`, body: { userId: 'u2', reason: 'rude' } });
    await api.blockMember('g1', 'u2');
    expect(last()).toEqual({ method: 'POST', url: `${base}/groups/g1/block-user`, body: { userId: 'u2' } });
    fetchMock.mockImplementation(async () => json(200, { enabled: true, ideas: ['x', 'y', 'z'], source: 'bedrock' }));
    expect(await api.getGiftIdeas('g1')).toMatchObject({ enabled: true, source: 'bedrock' });
    expect(last()).toMatchObject({ method: 'GET', url: `${base}/groups/g1/ideas` });
  });

  it('returns the new group id from next-round and the pod result from join', async () => {
    const api = createHttpApi();
    fetchMock.mockResolvedValueOnce(json(200, { groupId: 'g2' }));
    expect(await api.startNextRound('g1')).toEqual({ groupId: 'g2' });
    fetchMock.mockResolvedValueOnce(json(200, { podId: 'p1', groupId: 'g9' }));
    expect(await api.joinPod('p1', { displayName: 'A', address: 'B' })).toEqual({ podId: 'p1', groupId: 'g9' });
  });

  it('deleteAccount calls DELETE /me and drops the local tokens', async () => {
    const api = createHttpApi();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await api.deleteAccount();
    expect(last()).toMatchObject({ method: 'DELETE', url: `${base}/me` });
    expect(sessionStorage.getItem('santa.http.tokens.v1')).toBeNull();
    expect(await api.currentSession()).toBeNull();
  });

  it('maps errors on the new routes', async () => {
    const api = createHttpApi();
    fetchMock.mockResolvedValueOnce(json(409, { error: { code: 'CONFLICT', message: 'This pod is full.' } }));
    await expect(api.joinPod('p1', { displayName: 'A', address: 'B' })).rejects.toMatchObject({ code: 'CONFLICT', message: 'This pod is full.' });
  });
});
