import type { ReactNode } from 'react';
import { cx, FOCUS } from './cx';

/** Accordion item built on native <details>/<summary>: keyboard and AT support for free. */
export function Disclosure({
  summary,
  children,
  defaultOpen = false,
  name,
  className,
}: {
  summary: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  /** Same name on several items makes a native exclusive accordion. */
  name?: string;
  className?: string;
}) {
  return (
    <details
      name={name}
      open={defaultOpen || undefined}
      className={cx('group rounded-pixel border-2 border-[rgb(var(--text))] bg-[rgb(var(--sky-bottom)/0.9)] text-[rgb(var(--text))]', className)}
    >
      <summary
        className={cx(
          'flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-pixel px-4 py-3 font-semibold active:translate-y-px [&::-webkit-details-marker]:hidden',
          'hover:bg-[rgb(var(--text)/0.08)]',
          FOCUS,
        )}
      >
        <span>{summary}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 12 12"
          className="h-3 w-3 shrink-0 transition-transform duration-[240ms] ease-out group-open:rotate-90 motion-reduce:transition-none"
        >
          <path d="M3 1h2v2h2v2h2v2H7v2H5v2H3z" fill="currentColor" />
        </svg>
      </summary>
      <div className="px-4 pb-4 pt-1">{children}</div>
    </details>
  );
}
