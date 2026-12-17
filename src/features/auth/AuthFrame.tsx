import type { ReactNode } from 'react';

/** Centered single column used by the short auth screens. */
export function AuthFrame({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-md px-5 py-16 sm:py-24">
      <h1 className="text-[34px] font-semibold leading-tight tracking-tight sm:text-[44px]">{title}</h1>
      {lead && <p className="mt-3 text-[17px] text-muted">{lead}</p>}
      <div className="mt-10">{children}</div>
    </div>
  );
}

export function messageOf(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Only same-site paths: starts with "/" and not "//" or "/\\". */
export function safeNext(v: unknown): string | null {
  return typeof v === 'string' && v.startsWith('/') && !v.startsWith('//') && !v.startsWith('/\\') ? v : null;
}
