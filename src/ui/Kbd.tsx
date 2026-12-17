import type { ReactNode } from 'react';
import { cx } from './cx';

/** Keyboard key cap. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cx(
        'label inline-flex min-w-6 items-center justify-center rounded-pixel border-2 border-ink bg-snow px-1.5 py-0.5 font-medium text-ink shadow-[0_2px_0_0_rgb(var(--ink))]',
        className,
      )}
    >
      {children}
    </kbd>
  );
}
