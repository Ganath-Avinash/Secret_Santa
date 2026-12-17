import type { ElementType, HTMLAttributes, ReactNode } from 'react';
import { cx, NOTCH } from './cx';

export type SurfaceProps = HTMLAttributes<HTMLElement> & {
  as?: ElementType;
  /** auto follows the weather tokens (sky tint + --text); light/dark force a fixed panel. */
  tone?: 'auto' | 'light' | 'dark';
  /** Pixel-notch corners. */
  notch?: boolean;
  children?: ReactNode;
};

const tones = {
  auto: 'bg-[rgb(var(--sky-bottom)/0.9)] text-[rgb(var(--text))] border-[rgb(var(--text))]',
  light: 'bg-snow/90 text-ink border-ink',
  dark: 'bg-night/90 text-snow border-snow',
} as const;

/** Solid translucent panel for content placed over the animated sky (no blur, no gradient). */
export function Surface({ as: Tag = 'div', tone = 'auto', notch = false, className, children, ...rest }: SurfaceProps) {
  return (
    <Tag {...rest} className={cx('rounded-pixel border-2', tones[tone], notch && NOTCH, className)}>
      {children}
    </Tag>
  );
}
