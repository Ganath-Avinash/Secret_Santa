import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, ShareInvite } from '../../components';
import type { GroupState, Role, UserId } from '../../domain/types';

/** Parses an ISO date (or date-time) and shows it in the reader's own locale. */
export function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(d);
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${currency} ${amount}`;
  }
}

export function budgetText(min: number, max: number, currency: string): string {
  return `${formatMoney(min, currency)} to ${formatMoney(max, currency)}`;
}

export const STATE_LABEL: Record<GroupState, string> = {
  DRAFT: 'Draft',
  OPEN: 'Open for joining',
  WISHLISTS: 'Wishlists open',
  DRAWN: 'Names drawn',
  SHOPPING: 'Shopping',
  DELIVERED: 'Gifts delivered',
  CLOSED: 'Closed',
};

export const ROLE_LABEL: Record<Role, string> = { organiser: 'Organiser', participant: 'Member' };

export const BEFORE_DRAW: GroupState[] = ['DRAFT', 'OPEN', 'WISHLISTS'];

export function Chip({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'ok' | 'accent' }) {
  // text-fg keeps 4.5:1 on bg-surface; tone shows through the border instead of the text colour.
  const c = tone === 'ok' ? 'border-ok' : tone === 'accent' ? 'border-accent' : 'border-line';
  return <span className={`inline-flex items-center rounded-full border bg-surface px-3 py-1 text-[13px] font-medium text-fg ${c}`}>{children}</span>;
}

export function errorText(e: unknown): string {
  return e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.';
}

export function inviteLink(code: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/join/${code}`;
}

/** Loads data once and again on reload(). Ignores answers that arrive after a newer request. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const reload = useCallback(async () => {
    const mine = ++seq.current;
    setError(null);
    try {
      const v = await fnRef.current();
      if (mine === seq.current) setData(v);
    } catch (e) {
      if (mine === seq.current) setError(errorText(e));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    setLoading(true);
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data, error, loading, reload };
}

/** A button that copies text and says so for screen readers. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('done');
    } catch {
      setState('failed');
    }
    setTimeout(() => setState('idle'), 2500);
  }
  return (
    <span className="inline-flex items-center gap-3">
      <Button variant="secondary" onClick={copy}>{label}</Button>
      <span aria-live="polite" className="text-[14px] text-muted">
        {state === 'done' ? 'Copied' : state === 'failed' ? 'Could not copy. Select the text and copy it by hand.' : ''}
      </span>
    </span>
  );
}

export function InviteBox({ code, link, groupName }: { code: string; link: string; groupName: string }) {
  return (
    <div className="space-y-4 rounded-2xl bg-bg p-5">
      <div>
        <p className="text-[14px] text-muted">Invite code</p>
        <p className="font-mono text-[28px] tracking-widest" data-testid="invite-code">{code}</p>
        <CopyButton text={code} label="Copy code" />
      </div>
      <div>
        <p className="text-[14px] text-muted">Invite link</p>
        <p className="break-all text-[15px]" data-testid="invite-link">{link}</p>
        <CopyButton text={link} label="Copy link" />
      </div>
      <ShareInvite title={`Join ${groupName}`} text={`You are invited to ${groupName}. Join here:`} url={link} />
    </div>
  );
}

export const selectClass =
  'w-full rounded-xl border border-line bg-bg px-4 py-3 text-[17px] text-fg focus:border-accent';

export interface PersonOption { userId: UserId; displayName: string }

export function pairKey(a: UserId, b: UserId) {
  return [a, b].sort().join('|');
}

/** Choose two names to keep apart. Works on any list of people. */
export function OffLimitsEditor({ people, pairs, onChange }: {
  people: PersonOption[];
  pairs: Array<[UserId, UserId]>;
  onChange: (next: Array<[UserId, UserId]>) => void;
}) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [problem, setProblem] = useState('');
  const name = (id: UserId) => people.find((p) => p.userId === id)?.displayName ?? 'Someone';

  function add() {
    if (!a || !b) return setProblem('Choose two people.');
    if (a === b) return setProblem('Choose two different people.');
    if (pairs.some(([x, y]) => pairKey(x, y) === pairKey(a, b))) return setProblem('That pair is already on the list.');
    setProblem('');
    onChange([...pairs, [a, b]]);
    setA('');
    setB('');
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="ol-a" className="block text-[15px] font-medium">First person</label>
          <select id="ol-a" className={selectClass} value={a} onChange={(e) => setA(e.target.value)}>
            <option value="">Choose a name</option>
            {people.map((p) => <option key={p.userId} value={p.userId}>{p.displayName}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="ol-b" className="block text-[15px] font-medium">Second person</label>
          <select id="ol-b" className={selectClass} value={b} onChange={(e) => setB(e.target.value)}>
            <option value="">Choose a name</option>
            {people.map((p) => <option key={p.userId} value={p.userId}>{p.displayName}</option>)}
          </select>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={add}>Add this pair</Button>
        <span role="alert" className="text-[14px] text-danger">{problem}</span>
      </div>
      {pairs.length > 0 ? (
        <ul className="divide-y divide-line" aria-label="Pairs that will not be matched">
          {pairs.map(([x, y]) => (
            <li key={pairKey(x, y)} className="flex items-center justify-between gap-3 py-3">
              <span>{name(x)} and {name(y)}</span>
              <Button variant="ghost" aria-label={`Remove ${name(x)} and ${name(y)}`}
                onClick={() => onChange(pairs.filter(([p, q]) => pairKey(p, q) !== pairKey(x, y)))}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[15px] text-muted">No pairs yet.</p>
      )}
    </div>
  );
}

export interface GroupFormValues {
  name: string;
  budgetMin: string;
  budgetMax: string;
  currency: string;
  wishlistDeadline: string;
  drawDate: string;
}

/** Returns field errors; an empty object means the values are fine. */
export function validateGroup(v: GroupFormValues, opts: { checkMoney?: boolean } = { checkMoney: true }) {
  const e: Partial<Record<keyof GroupFormValues, string>> = {};
  if (!v.name.trim()) e.name = 'Give your group a name.';
  if (opts.checkMoney !== false) {
    const min = Number(v.budgetMin);
    const max = Number(v.budgetMax);
    if (v.budgetMin === '' || Number.isNaN(min) || min < 0) e.budgetMin = 'Enter the lowest amount, 0 or more.';
    if (v.budgetMax === '' || Number.isNaN(max) || max <= 0) e.budgetMax = 'Enter the highest amount.';
    else if (!e.budgetMin && max < min) e.budgetMax = 'The highest amount must not be below the lowest.';
    if (!/^[A-Za-z]{3}$/.test(v.currency.trim())) e.currency = 'Use a three letter currency code, such as INR.';
  }
  if (!v.wishlistDeadline) e.wishlistDeadline = 'Choose a date.';
  if (!v.drawDate) e.drawDate = 'Choose a date.';
  else if (v.wishlistDeadline && v.drawDate < v.wishlistDeadline) e.drawDate = 'The draw should not come before the wishlist deadline.';
  return e;
}

export function Check({ label, hint, checked, onChange, disabled }: {
  label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" className="mt-1 h-5 w-5 accent-accent" checked={checked} disabled={disabled}
        onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block text-[15px] font-medium">{label}</span>
        {hint && <span className="block text-[14px] text-muted">{hint}</span>}
      </span>
    </label>
  );
}

/** "3 minutes ago", "yesterday", or a date for anything older than a week. */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return iso;
  const secs = Math.round((now - t) / 1000);
  if (secs < 60) return 'just now';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins} ${mins === 1 ? 'minute' : 'minutes'} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return formatDate(iso);
}

/** 1 becomes "1st", 12 becomes "12th". */
export function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}
