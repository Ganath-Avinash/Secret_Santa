import { useId } from 'react';
import type { ReactNode, SelectHTMLAttributes } from 'react';
import { WISH_THEMES } from '../../domain/types';
import type { WishItem, WishTheme } from '../../domain/types';

export const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.');
export const newId = () => `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
export const themeLabel = (t: WishTheme) => WISH_THEMES.find((x) => x.id === t)?.label ?? t;

/** Only http and https links are ever opened. */
export function safeUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export function money(n: number, currency = 'INR') {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${n} ${currency}`;
  }
}

export function Chip({ children }: { children: ReactNode }) {
  return <span className="inline-flex min-h-7 items-center rounded-full bg-bg px-3 text-[14px] text-muted">{children}</span>;
}

export function Select({ label, children, ...rest }: { label: string; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[15px] font-medium">{label}</label>
      <select id={id} {...rest} className="min-h-11 w-full rounded-xl border border-line bg-bg px-4 py-3 text-[17px] text-fg focus:border-accent">
        {children}
      </select>
    </div>
  );
}

export function ItemList({ items }: { items: WishItem[] }) {
  return (
    <ul className="space-y-3">
      {items.map((it) => {
        const href = safeUrl(it.link);
        return (
          <li key={it.id} className="rounded-2xl bg-bg px-4 py-3">
            <p className="text-[17px] font-semibold">{it.title}</p>
            {typeof it.price === 'number' && <p className="text-[15px] text-muted">{money(it.price)}</p>}
            {it.note && <p className="mt-1 text-[15px] text-muted">{it.note}</p>}
            {href && (
              <a href={href} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-11 items-center text-accent">
                View item<span className="sr-only"> {it.title} (opens in a new tab)</span>
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
