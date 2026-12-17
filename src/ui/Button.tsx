import type { ButtonHTMLAttributes } from 'react';
type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' };
/** STUB: minimal accessible button. Phase 3 replaces. */
export function Button({ variant = 'primary', className = '', ...rest }: Props) {
  const base = 'inline-flex min-h-11 items-center justify-center rounded-pixel px-5 font-semibold transition-colors';
  const v = variant === 'primary' ? 'bg-ink text-snow hover:bg-accent' : 'border-2 border-ink bg-snow/70 text-ink hover:bg-snow';
  return <button className={`${base} ${v} ${className}`} {...rest} />;
}
