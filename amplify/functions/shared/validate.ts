import { LIMITS } from '../../../src/domain/types';
import type { WishItem } from '../../../src/domain/types';
import { invalid } from './errors';

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const CODE_RE = /^[A-Za-z0-9]{4,32}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}(T[0-9:.+\-Z]+)?$/;
const CURRENCY_RE = /^[A-Z]{3}$/;
const PHONE_RE = /^[0-9+()\-\s]{5,20}$/;
const EMAIL_RE = /^[^\s@#]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export type Obj = Record<string, unknown>;

export function asObject(v: unknown, what = 'Request body'): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw invalid(`${what} must be a JSON object.`);
  return v as Obj;
}

export function idParam(v: unknown, what = 'id'): string {
  if (typeof v !== 'string' || !ID_RE.test(v)) throw invalid(`Invalid ${what}.`);
  return v;
}

export function codeParam(v: unknown): string {
  if (typeof v !== 'string' || !CODE_RE.test(v.trim())) throw invalid('Invalid invite code.');
  return v.trim().toUpperCase();
}

export function text(v: unknown, field: string, o: { min?: number; max: number; optional?: false }): string;
export function text(v: unknown, field: string, o: { min?: number; max: number; optional: true }): string | undefined;
export function text(v: unknown, field: string, o: { min?: number; max: number; optional?: boolean }): string | undefined {
  if (v === undefined || v === null || v === '') {
    if (o.optional) return undefined;
    if ((o.min ?? 1) === 0 && v === '') return '';
    throw invalid(`${field} is required.`);
  }
  if (typeof v !== 'string') throw invalid(`${field} must be text.`);
  const s = v.replace(CONTROL_RE, '').trim();
  if (s.length < (o.min ?? 1)) throw invalid(`${field} is required.`);
  if (s.length > o.max) throw invalid(`${field} must be at most ${o.max} characters.`);
  return s;
}

export function money(v: unknown, field: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 10_000_000) throw invalid(`${field} must be a number from 0 to 10,000,000.`);
  return Math.round(v * 100) / 100;
}

export function bool(v: unknown, field: string): boolean {
  if (typeof v !== 'boolean') throw invalid(`${field} must be true or false.`);
  return v;
}

export function isoDate(v: unknown, field: string): string {
  if (typeof v !== 'string' || !DATE_RE.test(v) || Number.isNaN(Date.parse(v))) throw invalid(`${field} must be an ISO date such as 2026-12-24.`);
  return v;
}

export function currency(v: unknown): string {
  if (typeof v !== 'string' || !CURRENCY_RE.test(v)) throw invalid('currency must be a 3-letter code such as INR.');
  return v;
}

export function phone(v: unknown): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || !PHONE_RE.test(v.trim())) throw invalid('phone must be 5 to 20 digits or phone symbols.');
  return v.trim();
}

export function emails(v: unknown, max: number): string[] {
  if (!Array.isArray(v) || v.length === 0 || v.length > max) throw invalid(`emails must be a list of 1 to ${max} addresses.`);
  const out = v.map((e) => {
    if (typeof e !== 'string' || !EMAIL_RE.test(e.trim())) throw invalid('One of the email addresses is not valid.');
    return e.trim().toLowerCase();
  });
  return [...new Set(out)];
}

export function checkBudget(min: number, max: number): void {
  if (min > max) throw invalid('budgetMin must not be above budgetMax.');
}

export function checkDates(wishlistDeadline: string, drawDate: string): void {
  if (Date.parse(wishlistDeadline) > Date.parse(drawDate)) throw invalid('The wishlist deadline must not be after the draw date.');
}

function httpUrl(v: unknown, field: string): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || v.length > 500) throw invalid(`${field} must be a web address of at most 500 characters.`);
  let u: URL;
  try {
    u = new URL(v.trim());
  } catch {
    throw invalid(`${field} must be a web address.`);
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw invalid(`${field} must start with http:// or https://.`);
  return u.toString();
}

export function wishlist(v: unknown, newId: () => string, range: { min: number; max: number } = { min: LIMITS.wishlistMin, max: LIMITS.wishlistMax }): Array<Required<Pick<WishItem, 'id' | 'title'>> & Omit<WishItem, 'id' | 'title'>> {
  if (!Array.isArray(v)) throw invalid('items must be a list.');
  if (v.length < range.min || v.length > range.max) throw invalid(`A wishlist needs ${range.min} to ${range.max} items.`);
  const seen = new Set<string>();
  return v.map((raw, i) => {
    const o = asObject(raw, `Item ${i + 1}`);
    const id = o.id === undefined || o.id === '' ? newId() : idParam(o.id, 'item id');
    if (seen.has(id)) throw invalid('Item ids must be unique.');
    seen.add(id);
    const out: WishItem = { id, title: text(o.title, 'title', { max: 120 }) };
    const link = httpUrl(o.link, 'link');
    if (link) out.link = link;
    const note = text(o.note, 'note', { max: 300, optional: true });
    if (note) out.note = note;
    if (o.price !== undefined && o.price !== null) out.price = money(o.price, 'price');
    return out;
  });
}

export function pairs(v: unknown, max: number): Array<[string, string]> {
  if (!Array.isArray(v) || v.length > max) throw invalid(`pairs must be a list of at most ${max} pairs.`);
  const seen = new Set<string>();
  const out: Array<[string, string]> = [];
  for (const p of v) {
    if (!Array.isArray(p) || p.length !== 2) throw invalid('Each pair needs exactly two user ids.');
    const a = idParam(p[0], 'user id');
    const b = idParam(p[1], 'user id');
    if (a === b) throw invalid('A pair needs two different people.');
    const [lo, hi] = a < b ? [a, b] : [b, a];
    const k = `${lo}#${hi}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push([lo, hi]);
  }
  return out;
}

export function pick<T extends string>(o: Obj, keys: readonly T[]): Partial<Record<T, unknown>> {
  const out: Partial<Record<T, unknown>> = {};
  for (const k of keys) if (Object.prototype.hasOwnProperty.call(o, k)) out[k] = o[k];
  return out;
}

export function oneOf<T extends string>(v: unknown, allowed: readonly T[], field: string): T {
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) throw invalid(`${field} must be one of: ${allowed.join(', ')}.`);
  return v as T;
}

const BIRTHDAY_RE = /^(\d{2})-(\d{2})$/;
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; // February allows 29 (leap day)

/** 'MM-DD', a real calendar day. 02-29 is accepted. */
export function birthday(v: unknown): string {
  const m = typeof v === 'string' ? BIRTHDAY_RE.exec(v) : null;
  const month = m ? Number(m[1]) : 0;
  const day = m ? Number(m[2]) : 0;
  if (!m || month < 1 || month > 12 || day < 1 || day > DAYS_IN_MONTH[month - 1]!) throw invalid('birthday must be a real date as MM-DD, for example 03-27.');
  return v as string;
}

export function intRange(v: unknown, field: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw invalid(`${field} must be a whole number from ${min} to ${max}.`);
  return v;
}

/** Plain text only: angle brackets are refused, so no tag can ever be stored. */
export function plainText(v: unknown, field: string, max: number): string {
  const s = text(v, field, { max });
  if (/[<>]/.test(s)) throw invalid(`${field} cannot contain HTML.`);
  return s;
}
