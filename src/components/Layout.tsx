import type { ReactNode } from 'react';

export function Page({ title, lead, children, narrow }: { title?: string; lead?: ReactNode; children: ReactNode; narrow?: boolean }) {
  return (
    <div className={`mx-auto w-full px-5 py-12 sm:py-16 ${narrow ? 'max-w-xl' : 'max-w-4xl'}`}>
      {title && <h1 className="text-[34px] sm:text-[44px]">{title}</h1>}
      {lead && <p className="mt-3 max-w-2xl text-[19px] text-muted">{lead}</p>}
      <div className={title ? 'mt-10' : ''}>{children}</div>
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-3xl bg-surface p-6 sm:p-8 ${className}`}>{children}</div>;
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'ok'; children: ReactNode }) {
  const c = tone === 'error' ? 'text-danger' : tone === 'ok' ? 'text-ok' : 'text-fg';
  return <p role={tone === 'error' ? 'alert' : 'status'} className={`rounded-2xl bg-surface px-4 py-3 text-[15px] ${c}`}>{children}</p>;
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return <p role="status" className="py-10 text-muted">{label}…</p>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-3xl border border-dashed border-line px-6 py-12 text-center">
      <p className="text-[19px] font-semibold">{title}</p>
      {children && <div className="mt-2 text-muted">{children}</div>}
    </div>
  );
}
