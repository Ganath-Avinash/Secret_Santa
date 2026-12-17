import type { ReactNode } from 'react';
import { cx, NOTCH } from './cx';

/** Green "go" bar. role=status (polite live region). */
export function StatusBanner({
  children,
  label,
  className,
}: {
  children: ReactNode;
  /** Optional mono prefix, e.g. "STATUS". */
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cx('flex items-center gap-3 border-2 border-go bg-go px-4 py-2 text-snow', NOTCH, className)}
    >
      <span aria-hidden="true" className="inline-block h-2 w-2 shrink-0 bg-snow" />
      {label ? <span className="label font-medium uppercase">{label}</span> : null}
      <span className="font-medium">{children}</span>
    </div>
  );
}
