import type { ReactNode } from 'react';
import { cx } from './cx';

type Props = {
  children: ReactNode;
  /** Optional leading icon (decorative; hidden from assistive tech). */
  icon?: ReactNode;
  tone?: 'default' | 'go' | 'solid';
  className?: string;
};

const tones = {
  default: 'border-ink/30 bg-snow/80 text-accent',
  go: 'border-go bg-snow/90 text-go',
  solid: 'border-ink bg-ink text-snow',
} as const;

/** Mono data pill. Static (non-interactive). */
export function Chip({ children, icon, tone = 'default', className }: Props) {
  return (
    <span
      className={cx(
        'label inline-flex min-h-7 items-center gap-1.5 rounded-pixel border-2 px-2.5 py-0.5 font-medium',
        tones[tone],
        className,
      )}
    >
      {icon ? (
        <span aria-hidden="true" className="inline-flex h-4 w-4 items-center justify-center">
          {icon}
        </span>
      ) : null}
      {children}
    </span>
  );
}
