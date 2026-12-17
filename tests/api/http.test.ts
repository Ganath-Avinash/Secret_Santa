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
