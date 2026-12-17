import { describe, expect, it } from 'vitest';
import { conditionExpression, newBuilder, updateExpression } from '../../amplify/functions/shared/aws/expressions';
import { DynamoStore } from '../../amplify/functions/shared/aws/dynamo-store';
import { API_IMPLEMENTATIONS } from '../../amplify/functions/shared/implementations-api';
import { DRAW_IMPLEMENTATIONS } from '../../amplify/functions/shared/implementations-draw';
import { sanitizeProofDataUrl, stripJpeg, stripPng } from '../../amplify/functions/shared/image';
import { MAX_MEMBERS } from '../../amplify/functions/shared/limits';
import { redact } from '../../amplify/functions/shared/logger';
import { cond } from '../../amplify/functions/shared/ports';
import { ROUTES } from '../../amplify/functions/shared/route-table';
import { ConditionFailedError } from '../../amplify/functions/shared/errors';
import { inviteCode } from '../../amplify/functions/shared/aws/deps';
import * as v from '../../amplify/functions/shared/validate';
import { createHandler as createApi } from '../../amplify/functions/api/handler';
import { createHandler as createDraw } from '../../amplify/functions/draw-repair/handler';
import { call, makeEnv } from './fakes';

describe('route table', () => {
  it('has an implementation for every route in exactly one lambda, and nothing extra', () => {
    const api = new Set(Object.keys(API_IMPLEMENTATIONS));
    const draw = new Set(Object.keys(DRAW_IMPLEMENTATIONS));
    for (const r of ROUTES) expect((r.target === 'api' ? api : draw).has(r.name), r.name).toBe(true);
    expect(new Set(ROUTES.map((r) => r.name)).size).toBe(ROUTES.length);
    expect(api.size + draw.size).toBe(ROUTES.length);
    expect(ROUTES.filter((r) => r.target === 'draw-repair').map((r) => r.name).sort()).toEqual(['deleteAccount', 'leaveAfterDraw', 'markMemberOut', 'runDraw']);
    const keys = ROUTES.map((r) => `${r.method} ${r.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('puts every path under /v1 and makes only the invite preview and shared view public', () => {
    for (const r of ROUTES) expect(r.path.startsWith('/v1/')).toBe(true);
    expect(ROUTES.filter((r) => !r.auth).map((r) => r.name)).toEqual(['previewInvite', 'viewSharedPublic']);
  });

  it('keeps the draw transaction inside the 100 item cap for the largest group', () => {
    expect(3 * MAX_MEMBERS + 1).toBeLessThanOrEqual(100);
  });

  it('each lambda only answers its own routes', async () => {
    const env = makeEnv();
    const api = createApi(env.deps);
    const draw = createDraw(env.deps);
    expect((await call(api, 'POST', '/v1/groups/g1/draw', 'u1')).status).toBe(404);
    expect((await call(draw, 'GET', '/v1/groups', 'u1')).status).toBe(404);
    expect((await call(draw, 'POST', '/v1/groups/g1/draw', 'u1')).status).toBe(403);
  });
});

describe('validation', () => {
  it('trims text, strips control characters and enforces length', () => {
    expect(v.text('  hi\u0000there ', 'f', { max: 20 })).toBe('hithere');
    expect(() => v.text('x'.repeat(21), 'f', { max: 20 })).toThrow();
    expect(() => v.text('   ', 'f', { max: 20 })).toThrow();
    expect(v.text(undefined, 'f', { max: 20, optional: true })).toBeUndefined();
  });
  it('accepts ISO dates and rejects the rest', () => {
    expect(v.isoDate('2026-12-24', 'd')).toBe('2026-12-24');
    expect(v.isoDate('2026-12-24T10:00:00Z', 'd')).toBe('2026-12-24T10:00:00Z');
    for (const bad of ['24/12/2026', '2026-13-45', 'soon', 5, null]) expect(() => v.isoDate(bad, 'd')).toThrow();
  });
  it('limits ids so they cannot inject key separators', () => {
    expect(v.idParam('abc-123_X')).toBe('abc-123_X');
    for (const bad of ['a#b', 'a b', '', 'x'.repeat(65), '../x', 5]) expect(() => v.idParam(bad)).toThrow();
  });
  it('normalises pairs and drops duplicates', () => {
    expect(v.pairs([['b', 'a'], ['a', 'b'], ['c', 'd']], 10)).toEqual([['a', 'b'], ['c', 'd']]);
    expect(() => v.pairs([['a', 'a']], 10)).toThrow();
    expect(() => v.pairs(Array.from({ length: 11 }, (_, i) => [`a${i}`, `b${i}`]), 10)).toThrow();
  });
  it('checks money, currency, phone and emails', () => {
    expect(() => v.money(-1, 'm')).toThrow();
    expect(() => v.money(Number.NaN, 'm')).toThrow();
    expect(v.money(10.456, 'm')).toBe(10.46);
    expect(v.currency('INR')).toBe('INR');
    expect(() => v.currency('inr')).toThrow();
    expect(v.phone('+91 98765-43210')).toBe('+91 98765-43210');
    expect(() => v.phone('abc')).toThrow();
    expect(v.emails(['A@x.com', 'a@x.com', 'b@y.org'], 5)).toEqual(['a@x.com', 'b@y.org']);
    expect(() => v.emails([], 5)).toThrow();
  });
  it('makes invite codes of 10 unambiguous characters', () => {
    const c = inviteCode();
    expect(c).toMatch(/^[A-HJKMNP-Z2-9]{10}$/);
    expect(new Set(Array.from({ length: 50 }, inviteCode)).size).toBe(50);
  });
});

describe('proof image clean-up (FR-9.2)', () => {
  const seg = (marker: number, data: Buffer) => {
    const len = Buffer.alloc(2);
    len.writeUInt16BE(data.length + 2);
    return Buffer.concat([Buffer.from([0xff, marker]), len, data]);
  };
  const exifJpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),
    seg(0xe1, Buffer.from('Exif\0\0GPS-SECRET')),
    seg(0xfe, Buffer.from('comment')),
    seg(0xda, Buffer.from([0x00, 0x00])),
    Buffer.from([0x11, 0x22, 0xff, 0xd9]),
  ]);
  it('removes APP1 and comment segments from a JPEG and keeps the image', () => {
    const out = stripJpeg(exifJpeg);
    expect(out.includes(Buffer.from('GPS-SECRET'))).toBe(false);
    expect(out.includes(Buffer.from('comment'))).toBe(false);
    expect(out.includes(Buffer.from('JFIF'))).toBe(true);
    expect(out.subarray(-2).equals(Buffer.from([0xff, 0xd9]))).toBe(true);
  });
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
  };
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', Buffer.alloc(13)), chunk('tEXt', Buffer.from('Author\0Alice Smith')), chunk('eXIf', Buffer.from('GPS')),
    chunk('IDAT', Buffer.from('data')), chunk('IEND', Buffer.alloc(0)),
  ]);
  it('removes text and EXIF chunks from a PNG', () => {
    const out = stripPng(png);
    expect(out.includes(Buffer.from('Alice'))).toBe(false);
    expect(out.includes(Buffer.from('eXIf'))).toBe(false);
    expect(out.includes(Buffer.from('IDAT'))).toBe(true);
  });
  it('accepts only JPEG and PNG data URLs of reasonable size', () => {
    expect(sanitizeProofDataUrl(`data:image/jpeg;base64,${exifJpeg.toString('base64')}`)).toMatch(/^data:image\/jpeg;base64,/);
    expect(() => sanitizeProofDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toThrow();
    expect(() => sanitizeProofDataUrl('data:image/png;base64,AAAA')).toThrow(); // not a PNG
    expect(() => sanitizeProofDataUrl(`data:image/png;base64,${Buffer.alloc(300_000).toString('base64')}`)).toThrow();
    expect(() => sanitizeProofDataUrl(42)).toThrow();
  });
});

describe('log redaction (NFR-1)', () => {
  it('hides sensitive keys at any depth', () => {
    const out = JSON.stringify(redact({ route: 'x', receiver: 'u1', nested: { address: 'A', list: [{ giver: 'u2', ok: 1 }] }, Body: 'secret', email: 'a@b.c' }));
    expect(out).not.toMatch(/u1|u2|secret|a@b\.c|"A"/);
    expect(out).toContain('"route":"x"');
    expect(out).toContain('"ok":1');
  });
});

describe('DynamoDB expression builder', () => {
  it('builds condition and update expressions with placeholders for every name and value', () => {
    const b = newBuilder();
    const c = conditionExpression(b, cond.and(cond.eq('version', 3), cond.oneOf('state', ['DRAFT', 'OPEN']), cond.ne('status', 'out'), cond.itemAbsent()));
    expect(c).toContain('#a0 = :v1');
    expect(c).toContain('attribute_not_exists(');
    expect(c).not.toContain('version');
    const u = updateExpression(b, { set: { state: 'DRAWN', gone: undefined }, remove: ['old'], add: { version: 1 } });
    expect(u).toMatch(/^SET .* REMOVE .* ADD /);
    expect(Object.values(b.names)).toEqual(expect.arrayContaining(['version', 'state', 'status', 'PK', 'old']));
  });
});

describe('DynamoStore adapter', () => {
  const store = (send: (c: { constructor: { name: string }; input: Record<string, unknown> }) => unknown) =>
    new DynamoStore({ send: async (c: never) => send(c) } as never, 'T');

  it('maps conditional failures and cancelled transactions to ConditionFailedError', async () => {
    const e1 = Object.assign(new Error('x'), { name: 'ConditionalCheckFailedException' });
    const e2 = Object.assign(new Error('x'), { name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'None' }, { Code: 'ConditionalCheckFailed' }] });
    const e3 = Object.assign(new Error('x'), { name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'TransactionConflict' }] });
    const e4 = Object.assign(new Error('x'), { name: 'ProvisionedThroughputExceededException' });
    for (const e of [e1, e2, e3]) {
      await expect(store(() => { throw e; }).put({ PK: 'a', SK: 'b' })).rejects.toBeInstanceOf(ConditionFailedError);
      await expect(store(() => { throw e; }).transact([{ type: 'delete', key: { PK: 'a', SK: 'b' } }])).rejects.toBeInstanceOf(ConditionFailedError);
    }
    await expect(store(() => { throw e4; }).put({ PK: 'a', SK: 'b' })).rejects.toThrow('x');
  });

  it('shapes a transaction and a paged query', async () => {
    const sent: Array<{ name: string; input: Record<string, any> }> = [];
    let page = 0;
    const s = store((c) => {
      sent.push({ name: c.constructor.name, input: c.input });
      if (c.constructor.name === 'QueryCommand') return page++ === 0 ? { Items: [{ PK: 'p', SK: 'a' }], LastEvaluatedKey: { PK: 'p', SK: 'a' } } : { Items: [{ PK: 'p', SK: 'b' }] };
      return {};
    });
    await s.transact([
      { type: 'update', key: { PK: 'p', SK: 'META' }, update: { set: { state: 'DRAWN' }, add: { version: 1 } }, cond: cond.eq('version', 1) },
      { type: 'put', item: { PK: 'p', SK: 'GIVES#u' }, cond: cond.itemAbsent() },
      { type: 'check', key: { PK: 'p', SK: 'X' }, cond: cond.itemExists() },
    ]);
    const tx = sent[0]!.input.TransactItems as Array<Record<string, any>>;
    expect(Object.keys(tx[0]!)).toEqual(['Update']);
    expect(tx[0]!.Update.ConditionExpression).toContain('=');
    expect(tx[1]!.Put.ConditionExpression).toContain('attribute_not_exists');
    expect(Object.keys(tx[2]!)).toEqual(['ConditionCheck']);
    const items = await s.query('p', { skPrefix: 'G', attrs: ['x'] });
    expect(items.map((i) => i.SK)).toEqual(['a', 'b']);
    const q = sent.find((x) => x.name === 'QueryCommand')!.input;
    expect(q.KeyConditionExpression).toContain('begins_with');
    expect(q.ConsistentRead).toBe(true);
    await expect(s.transact(Array.from({ length: 101 }, (_, i) => ({ type: 'delete' as const, key: { PK: 'p', SK: String(i) } })))).rejects.toThrow('too large');
  });
});
