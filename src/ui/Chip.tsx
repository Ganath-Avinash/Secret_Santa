import type { ReactNode } from 'react';
/** STUB: mono data pill. Phase 3 replaces. */
export function Chip({ children }: { children: ReactNode }) {
  return <span className="label inline-flex items-center rounded-full border border-ink/20 bg-snow/50 px-3 py-1 text-accent">{children}</span>;
}
