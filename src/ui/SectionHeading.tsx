import type { ReactNode } from 'react';
import { cx, TEXT_HALO } from './cx';

/** h2 with an optional mono kicker (rendered only when given). */
export function SectionHeading({
  children,
  id,
  kicker,
  className,
}: {
  children: ReactNode;
  id?: string;
  kicker?: string;
  className?: string;
}) {
  return (
    <div className={cx('mb-6', className)}>
      {kicker ? (
        <p className={cx('label mb-2 font-medium uppercase text-[rgb(var(--text))]', TEXT_HALO)}>{kicker}</p>
      ) : null}
      <h2
        id={id}
        className={cx(
          'font-display font-black leading-[1.05] tracking-tight text-[rgb(var(--text))]',
          'text-[length:var(--fs-h2)] [font-stretch:125%]',
          TEXT_HALO,
        )}
      >
        {children}
      </h2>
    </div>
  );
}
