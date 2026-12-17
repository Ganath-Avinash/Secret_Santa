import type { ElementType, ReactNode } from 'react';
import { Surface, type SurfaceProps } from './Surface';
import { cx } from './cx';

type Props = Omit<SurfaceProps, 'title'> & {
  title?: ReactNode;
  /** Heading level element for the title. */
  titleAs?: 'h2' | 'h3' | 'h4';
  as?: ElementType;
};

/** Content card on a Surface. Optional title renders a heading. */
export function Card({ title, titleAs: H = 'h3', className, children, ...rest }: Props) {
  return (
    <Surface {...rest} className={cx('p-5 sm:p-6', className)}>
      {title ? <H className="mb-2 font-display text-xl font-extrabold leading-tight">{title}</H> : null}
      {children}
    </Surface>
  );
}
