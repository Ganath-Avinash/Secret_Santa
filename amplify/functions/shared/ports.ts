/**
 * Ports: the only way the logic touches DynamoDB and KMS.
 * Production adapters live in ./aws; unit tests use an in-memory fake (tests/backend/fakes.ts).
 */
export type Key = { PK: string; SK: string };
export type Item = Key & { [attr: string]: unknown };

/** Small condition language, translated to DynamoDB expressions by aws/expressions.ts. */
export type Cond =
  | { t: 'itemAbsent' }
  | { t: 'itemExists' }
  | { t: 'attrAbsent'; attr: string }
  | { t: 'eq'; attr: string; value: string | number | boolean }
  | { t: 'ne'; attr: string; value: string | number | boolean }
  | { t: 'lt'; attr: string; value: number }
  | { t: 'and'; all: Cond[] }
  | { t: 'or'; any: Cond[] };

export const cond = {
  itemAbsent: (): Cond => ({ t: 'itemAbsent' }),
  itemExists: (): Cond => ({ t: 'itemExists' }),
  attrAbsent: (attr: string): Cond => ({ t: 'attrAbsent', attr }),
  eq: (attr: string, value: string | number | boolean): Cond => ({ t: 'eq', attr, value }),
  ne: (attr: string, value: string | number | boolean): Cond => ({ t: 'ne', attr, value }),
  lt: (attr: string, value: number): Cond => ({ t: 'lt', attr, value }),
  and: (...all: Cond[]): Cond => ({ t: 'and', all }),
  or: (...any: Cond[]): Cond => ({ t: 'or', any }),
  oneOf: (attr: string, values: string[]): Cond => ({ t: 'or', any: values.map((v) => ({ t: 'eq', attr, value: v }) as Cond) }),
};

export interface Update {
  set?: Record<string, unknown>;
  remove?: string[];
  /** Numeric increment. */
  add?: Record<string, number>;
}

export type WriteOp =
  | { type: 'put'; item: Item; cond?: Cond }
  | { type: 'update'; key: Key; update: Update; cond?: Cond }
  | { type: 'delete'; key: Key; cond?: Cond }
  | { type: 'check'; key: Key; cond: Cond };

export interface QueryOpts {
  skPrefix?: string;
  /** Attributes to return (PK and SK always come back). */
  attrs?: string[];
  reverse?: boolean;
  limit?: number;
}

export interface Store {
  get(key: Key): Promise<Item | undefined>;
  query(pk: string, opts?: QueryOpts): Promise<Item[]>;
  /** GSI1: every MEMBER item of one user. Projects only key attributes, `status` and `role`. */
  queryUserMemberships(userId: string): Promise<Item[]>;
  put(item: Item, cond?: Cond): Promise<void>;
  update(key: Key, update: Update, cond?: Cond): Promise<void>;
  delete(key: Key, cond?: Cond): Promise<void>;
  /** All or nothing. Throws ConditionFailedError when a condition fails or another writer collides. Max 100 ops. */
  transact(ops: WriteOp[]): Promise<void>;
  /** Not atomic. For best-effort clean-up only. */
  batchWrite(ops: Array<{ type: 'put'; item: Item } | { type: 'delete'; key: Key }>): Promise<void>;
}

export interface EncCtx {
  groupId: string;
  userId: string;
}

export interface Crypto {
  encrypt(plain: string, ctx: EncCtx): Promise<string>;
  decrypt(cipher: string, ctx: EncCtx): Promise<string>;
}

export interface Deps {
  store: Store;
  crypto: Crypto;
  now(): Date;
  /** A new unique id (UUID). */
  newId(): string;
  /** A new invite code. */
  inviteCode(): string;
  /** Uniform random in [0,1). Used by the draw and repair engines. */
  random(): number;
  /** Public base URL of the web app, for invite links. */
  appBaseUrl?: string;
  scheduler: Scheduler;
  mail: MailQueue;
  /** Present only when IDEAS_ENABLED=true and BEDROCK_MODEL_ID is set (FR-11.3). */
  ideas?: IdeasClient;
  log(level: 'info' | 'warn' | 'error', event: string, fields?: Record<string, unknown>): void;
}

export interface Request {
  userId: string;
  /** From the verified token. May be missing. */
  email?: string;
  name?: string;
  params: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
}

export interface Reply {
  status?: number;
  body: unknown;
}

/* ---------- Release 3 ports ---------- */

/** One-time schedules (EventBridge Scheduler). Names are stable per group, so a second call replaces the first. */
export interface Scheduler {
  upsert(name: string, at: Date, payload: Record<string, unknown>): Promise<void>;
  remove(name: string): Promise<void>;
}

export type MailTemplate = 'invite' | 'draw_ready' | 'assignment_updated' | 'reminder';
export type ReminderKind = 'wishlist' | 'draw_day' | 'exchange';

/** What to send. Never holds a member name or giver information (FR-8.3): recipients are ids or invitee addresses only. */
export interface MailRequest {
  template: MailTemplate;
  groupId: string;
  userIds?: string[];
  emails?: string[];
  /** Invite link, for the invite template. */
  link?: string;
  reminder?: ReminderKind;
}

export interface MailQueue {
  enqueue(req: MailRequest): Promise<void>;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface EmailSender {
  /** 'skipped' when sending is off or the recipient is not allowed yet (SES sandbox). Never throws for those. */
  send(m: EmailMessage): Promise<'sent' | 'skipped'>;
}

export interface IdeasInput {
  /** Wishlist item titles of the receiver. No names, no links, no notes. */
  titles: string[];
  budgetMin: number;
  budgetMax: number;
  currency: string;
}

export interface IdeasClient {
  suggest(input: IdeasInput): Promise<string[]>;
}
