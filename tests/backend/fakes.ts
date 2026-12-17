/** In-memory implementations of the Store and Crypto ports, plus helpers to call handlers like API Gateway would. */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { ConditionFailedError } from '../../amplify/functions/shared/errors';
import { InlineMail } from '../../amplify/functions/shared/mail/deliver';
import { OutboxMail } from '../../amplify/functions/shared/mail/outbox';
import { SesSender } from '../../amplify/functions/shared/mail/ses';
import type { Cond, Crypto, Deps, EncCtx, IdeasInput, Item, Key, QueryOpts, Scheduler, Store, Update, WriteOp } from '../../amplify/functions/shared/ports';

const clone = <T>(v: T): T => structuredClone(v);
const idOf = (k: Key) => `${k.PK}\u0000${k.SK}`;

function evalCond(item: Item | undefined, c: Cond): boolean {
  switch (c.t) {
    case 'itemAbsent': return item === undefined;
    case 'itemExists': return item !== undefined;
    case 'attrAbsent': return item === undefined || item[c.attr] === undefined;
    case 'eq': return item !== undefined && item[c.attr] === c.value;
    case 'ne': return item === undefined || item[c.attr] === undefined || item[c.attr] !== c.value;
    case 'lt': return item !== undefined && typeof item[c.attr] === 'number' && (item[c.attr] as number) < c.value;
    case 'and': return c.all.every((x) => evalCond(item, x));
    case 'or': return c.any.some((x) => evalCond(item, x));
  }
}

function applyUpdate(base: Item, u: Update): Item {
  const out = clone(base);
  for (const [k, v] of Object.entries(u.set ?? {})) if (v !== undefined) out[k] = clone(v);
  for (const k of u.remove ?? []) if (!(k in (u.set ?? {}))) delete out[k];
  for (const [k, v] of Object.entries(u.add ?? {})) out[k] = (typeof out[k] === 'number' ? (out[k] as number) : 0) + v;
  return out;
}

export class MemoryStore implements Store {
  readonly items = new Map<string, Item>();
  /** Every SK read through get or query, for privacy assertions. */
  readonly reads: Array<{ op: 'get' | 'query'; pk: string; sk: string }> = [];
  /** Runs once, just before the next transaction is evaluated. Used to simulate a concurrent writer. */
  beforeTransact?: () => void;
  transactCount = 0;

  async get(key: Key) {
    this.reads.push({ op: 'get', pk: key.PK, sk: key.SK });
    const i = this.items.get(idOf(key));
    return i ? clone(i) : undefined;
  }

  async query(pk: string, opts: QueryOpts = {}) {
    this.reads.push({ op: 'query', pk, sk: opts.skPrefix ?? '' });
    let list = [...this.items.values()].filter((i) => i.PK === pk && (!opts.skPrefix || i.SK.startsWith(opts.skPrefix)));
    list.sort((a, b) => (a.SK < b.SK ? -1 : a.SK > b.SK ? 1 : 0));
    if (opts.reverse) list.reverse();
    if (opts.limit) list = list.slice(0, opts.limit);
    return list.map((i) => {
      if (!opts.attrs?.length) return clone(i);
      const keep = new Set(['PK', 'SK', ...opts.attrs]);
      return clone(Object.fromEntries(Object.entries(i).filter(([k]) => keep.has(k))) as Item);
    });
  }

  async queryUserMemberships(userId: string) {
    return [...this.items.values()]
      .filter((i) => i.GSI1PK === `USER#${userId}`)
      .sort((a, b) => String(a.GSI1SK).localeCompare(String(b.GSI1SK)))
      .map((i) => clone(Object.fromEntries(Object.entries(i).filter(([k]) => ['PK', 'SK', 'GSI1PK', 'GSI1SK', 'status', 'role'].includes(k))) as Item));
  }

  async put(item: Item, c?: Cond) {
    await this.transact([{ type: 'put', item, cond: c }], false);
  }
  async update(key: Key, u: Update, c?: Cond) {
    await this.transact([{ type: 'update', key, update: u, cond: c }], false);
  }
  async delete(key: Key, c?: Cond) {
    await this.transact([{ type: 'delete', key, cond: c }], false);
  }

  async transact(ops: WriteOp[], isTransaction = true) {
    if (isTransaction) {
      this.transactCount++;
      const hook = this.beforeTransact;
      this.beforeTransact = undefined;
      hook?.();
    }
    if (ops.length > 100) throw new Error('transaction too large');
    const keys = ops.map((o) => idOf(o.type === 'put' ? o.item : o.key));
    if (new Set(keys).size !== keys.length) throw new Error('DynamoDB rejects two operations on one item in a transaction');
    // Check every condition against the current state first.
    for (const op of ops) {
      const cur = this.items.get(idOf(op.type === 'put' ? op.item : op.key));
      const c = op.type === 'check' ? op.cond : op.cond;
      if (c && !evalCond(cur, c)) throw new ConditionFailedError();
    }
    for (const op of ops) {
      const id = idOf(op.type === 'put' ? op.item : op.key);
      if (op.type === 'put') this.items.set(id, clone(op.item));
      else if (op.type === 'delete') this.items.delete(id);
      else if (op.type === 'update') {
        const base = this.items.get(id) ?? ({ PK: op.key.PK, SK: op.key.SK } as Item);
        this.items.set(id, applyUpdate(base, op.update));
      }
    }
  }

  async batchWrite(ops: Array<{ type: 'put'; item: Item } | { type: 'delete'; key: Key }>) {
    for (const op of ops) {
      if (op.type === 'put') this.items.set(idOf(op.item), clone(op.item));
      else this.items.delete(idOf(op.key));
    }
  }

  /** Raw dump of the table, as an attacker with read access to DynamoDB would see it. */
  dump(): string {
    return JSON.stringify([...this.items.values()]);
  }
  find(pk: string, sk: string): Item | undefined {
    return this.items.get(idOf({ PK: pk, SK: sk }));
  }
  forGroup(groupId: string): Item[] {
    return [...this.items.values()].filter((i) => i.PK === `GROUP#${groupId}`);
  }
}

/** AES-GCM with the encryption context as additional authenticated data: the same guarantee KMS gives. */
export class TestCrypto implements Crypto {
  private key = randomBytes(32);
  readonly calls: Array<{ op: 'encrypt' | 'decrypt'; ctx: EncCtx }> = [];

  async encrypt(plain: string, ctx: EncCtx) {
    this.calls.push({ op: 'encrypt', ctx });
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv);
    c.setAAD(Buffer.from(JSON.stringify({ groupId: ctx.groupId, userId: ctx.userId })));
    const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
  }

  async decrypt(cipher: string, ctx: EncCtx) {
    this.calls.push({ op: 'decrypt', ctx });
    const b = Buffer.from(cipher, 'base64');
    const d = createDecipheriv('aes-256-gcm', this.key, b.subarray(0, 12));
    d.setAAD(Buffer.from(JSON.stringify({ groupId: ctx.groupId, userId: ctx.userId })));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  }
}

/** Records one-time schedules instead of calling EventBridge Scheduler. */
export class FakeScheduler implements Scheduler {
  readonly schedules = new Map<string, { at: Date; payload: Record<string, unknown> }>();
  readonly removed: string[] = [];
  /** Set to make every call fail, like an outage or a missing permission. */
  failing = false;
  async upsert(name: string, at: Date, payload: Record<string, unknown>) {
    if (this.failing) throw Object.assign(new Error('scheduler down'), { name: 'AccessDeniedException' });
    this.schedules.set(name, { at, payload: structuredClone(payload) });
  }
  async remove(name: string) {
    if (this.failing) throw Object.assign(new Error('scheduler down'), { name: 'AccessDeniedException' });
    this.removed.push(name);
    this.schedules.delete(name);
  }
}

export interface SentEmail {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Stands in for the SESv2 client. `unverified` makes it behave like the SES sandbox for those recipients. */
export class FakeSesClient {
  readonly sent: SentEmail[] = [];
  readonly unverified = new Set<string>();
  failWith?: string;
  async send(cmd: { input: any }) {
    const i = cmd.input;
    const to: string = i.Destination.ToAddresses[0];
    if (this.failWith) throw Object.assign(new Error('boom'), { name: this.failWith });
    if (this.unverified.has(to)) throw Object.assign(new Error('Email address is not verified.'), { name: 'MessageRejected' });
    this.sent.push({ from: i.FromEmailAddress, to, subject: i.Content.Simple.Subject.Data, text: i.Content.Simple.Body.Text.Data, html: i.Content.Simple.Body.Html.Data });
    return {};
  }
}

export interface TestEnv {
  deps: Deps;
  store: MemoryStore;
  crypto: TestCrypto;
  logs: string[];
  advance(ms: number): void;
  scheduler: FakeScheduler;
  ses: FakeSesClient;
  /** The jobs Lambda's view of the world: same table, mail sent in place through the fake SES. */
  jobsDeps: Deps;
  /** Sends what is recorded in `ses` through the real SesSender (one-second gap measured on the fake clock). */
  sender: SesSender;
  ideasCalls: IdeasInput[];
}

export function makeEnv(seed = 1): TestEnv {
  const store = new MemoryStore();
  const crypto = new TestCrypto();
  let t = Date.parse('2026-12-01T10:00:00Z');
  let n = 0;
  // Small deterministic PRNG so draws are repeatable.
  let s = seed >>> 0;
  const random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const logs: string[] = [];
  const scheduler = new FakeScheduler();
  const ses = new FakeSesClient();
  const log: Deps['log'] = (level, event, fields) => { logs.push(JSON.stringify({ level, event, ...fields })); };
  // The fake clock moves only when a test asks, and when the sender "sleeps" to keep one message a second.
  const sender = new SesSender({ from: 'santa@example.com', client: ses as never, now: () => t, sleep: async (ms) => { t += ms; }, log });
  const ideasCalls: IdeasInput[] = [];
  const deps: Deps = {
    store,
    crypto,
    now: () => new Date(t),
    newId: () => `id${String(++n).padStart(6, '0')}-aaaa-bbbb`,
    inviteCode: () => `CODE${String(++n).padStart(6, '0')}`,
    random,
    appBaseUrl: 'https://app.example',
    log,
    scheduler,
    mail: new OutboxMail(store, scheduler, () => new Date(t), () => `mail${String(++n).padStart(6, '0')}-aaaa-bbbb`),
  };
  const jobsDeps: Deps = { ...deps, mail: { enqueue: (r) => new InlineMail(() => jobsDeps, sender).enqueue(r) } };
  return { deps, store, crypto, logs, advance: (ms) => { t += ms; }, scheduler, ses, jobsDeps, sender, ideasCalls };
}

type H = (e: APIGatewayProxyEventV2) => Promise<{ statusCode?: number; body?: string; headers?: Record<string, string | boolean | number> }>;

export interface Res<T = unknown> {
  status: number;
  body: T;
  raw: string;
}

export function event(method: string, path: string, userId: string | null, body?: unknown, query?: Record<string, string>, claims: Record<string, string> = {}): APIGatewayProxyEventV2 {
  return {
    version: '2.0',
    routeKey: `${method} ${path}`,
    rawPath: path,
    rawQueryString: '',
    headers: {},
    queryStringParameters: query,
    requestContext: {
      accountId: '1', apiId: 'a', domainName: 'd', domainPrefix: 'd', requestId: 'r', routeKey: '', stage: '$default', time: '', timeEpoch: 0,
      http: { method, path, protocol: 'HTTP/1.1', sourceIp: '1.1.1.1', userAgent: 'test' },
      ...(userId ? { authorizer: { principalId: userId, integrationLatency: 1, jwt: { claims: { sub: userId, email: `${userId}@example.com`, name: `Name ${userId}`, ...claims }, scopes: [] } } } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    isBase64Encoded: false,
  } as unknown as APIGatewayProxyEventV2;
}

export async function call<T = unknown>(h: H, method: string, path: string, userId: string | null, body?: unknown, query?: Record<string, string>): Promise<Res<T>> {
  const r = await h(event(method, path, userId, body, query));
  const raw = r.body ?? '';
  return { status: r.statusCode ?? 0, body: (raw ? JSON.parse(raw) : undefined) as T, raw };
}
