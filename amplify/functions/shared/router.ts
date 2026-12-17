import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { ConditionFailedError, HttpError, STATUS_BY_CODE, type ErrorCode } from './errors';
import { MAX_BODY_BYTES } from './limits';
import type { Deps, Reply, Request } from './ports';
import { ROUTES, type RouteDef, type Target } from './route-table';
export type Impl = (deps: Deps, req: Request) => Promise<Reply>;
type Handler = Impl;

interface Compiled {
  def: RouteDef;
  re: RegExp;
  names: string[];
  run: Handler;
}

function compile(def: RouteDef, run: Handler): Compiled {
  const names: string[] = [];
  const src = def.path.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, (_m, n: string) => {
    names.push(n);
    return '([^/]+)';
  });
  return { def, re: new RegExp(`^${src}/?$`), names, run };
}

export function errorResponse(code: ErrorCode, message: string): APIGatewayProxyStructuredResultV2 {
  return json(STATUS_BY_CODE[code], { error: { code, message } });
}

function json(status: number, body: unknown): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode: status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
    body: JSON.stringify(body),
  };
}

type Claims = Record<string, unknown>;
type AnyEvent = APIGatewayProxyEventV2 & { requestContext: { authorizer?: { jwt?: { claims?: Claims } } } };

const USER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** The caller id is the token's `sub`. Nothing in the path, query or body can replace it. */
export function identityOf(event: AnyEvent): { userId: string; email?: string; name?: string } | null {
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  const sub = claims?.sub;
  if (typeof sub !== 'string' || !USER_ID_RE.test(sub)) return null;
  return {
    userId: sub,
    email: typeof claims?.email === 'string' ? claims.email : undefined,
    name: typeof claims?.name === 'string' ? claims.name : undefined,
  };
}

function parseBody(event: APIGatewayProxyEventV2): unknown {
  if (event.body === undefined || event.body === null || event.body === '') return undefined;
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) throw new HttpError('INVALID', 'The request is too large.');
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError('INVALID', 'The request body is not valid JSON.');
  }
}

export function createRouter(target: Target, deps: Deps, impls: Record<string, Impl>) {
  const table = ROUTES.filter((r) => r.target === target).map((r) => {
    const run = impls[r.name];
    if (!run) throw new Error(`No implementation for route ${r.name}`);
    return compile(r, run);
  });

  return async function handle(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
    const started = Date.now();
    const method = event.requestContext?.http?.method ?? 'GET';
    const path = event.rawPath ?? '/';
    let routeName = 'unknown';
    try {
      let params: Record<string, string> | undefined;
      let found: Compiled | undefined;
      let pathMatched = false;
      for (const c of table) {
        const m = c.re.exec(path);
        if (!m) continue;
        pathMatched = true;
        if (c.def.method !== method) continue;
        found = c;
        params = Object.fromEntries(c.names.map((n, i) => [n, decodeURIComponent(m[i + 1]!)]));
        break;
      }
      if (!found || !params) {
        return errorResponse(pathMatched ? 'INVALID' : 'NOT_FOUND', pathMatched ? 'Method not allowed.' : 'Route not found.');
      }
      routeName = found.def.name;
      const id = identityOf(event as AnyEvent);
      if (found.def.auth && !id) return errorResponse('UNAUTHENTICATED', 'Sign in to continue.');
      const req: Request = {
        userId: id?.userId ?? '',
        email: id?.email,
        name: id?.name,
        params,
        query: Object.fromEntries(Object.entries(event.queryStringParameters ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string')),
        body: parseBody(event),
      };
      const reply = await found.run(deps, req);
      deps.log('info', 'request', { route: routeName, status: reply.status ?? 200, ms: Date.now() - started });
      return json(reply.status ?? 200, reply.body);
    } catch (e) {
      if (e instanceof HttpError) {
        deps.log('info', 'request', { route: routeName, status: e.status, code: e.code, ms: Date.now() - started });
        return errorResponse(e.code, e.message);
      }
      if (e instanceof ConditionFailedError) {
        deps.log('info', 'request', { route: routeName, status: 409, code: 'CONFLICT', ms: Date.now() - started });
        return errorResponse('CONFLICT', 'The group changed. Reload and try again.');
      }
      // Never put the error message in the response or logs: SDK errors can echo request data.
      deps.log('error', 'unhandled', { route: routeName, errorName: e instanceof Error ? e.name : typeof e });
      return errorResponse('INTERNAL', 'Something went wrong. Try again.');
    }
  };
}
