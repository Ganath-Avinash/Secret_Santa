import type { AnchorHTMLAttributes, ButtonHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { cx, FOCUS } from './cx';

type Common = {
  variant?: 'primary' | 'secondary' | 'ghost';
  loading?: boolean;
  disabled?: boolean;
  children?: ReactNode;
  className?: string;
};
type AsButton = Common & { href?: undefined } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'>;
type AsLink = Common & { href: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>;
export type ButtonProps = AsButton | AsLink;

const base =
  'relative inline-flex min-h-11 min-w-11 select-none items-center justify-center gap-2 rounded-pixel border-2 px-5 py-2 ' +
  'font-semibold leading-none no-underline transition-transform duration-[120ms] ease-out motion-reduce:transition-none ' +
  'active:translate-y-px ' +
  FOCUS;

const variants = {
  primary: 'border-ink bg-ink text-snow shadow-[0_2px_0_0_rgb(var(--accent))] hover:bg-accent hover:border-accent',
  secondary: 'border-ink bg-snow text-ink shadow-[0_2px_0_0_rgb(var(--ink))] hover:bg-ink hover:text-snow',
  ghost:
    'border-transparent bg-transparent text-[rgb(var(--text))] hover:border-[rgb(var(--text))] hover:bg-[rgb(var(--text)/0.1)]',
} as const;

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
    />
  );
}

/** Accessible button. Renders <a> when `href` is given. Disabled/loading keep focusability (aria-disabled) and block activation. */
export function Button(props: ButtonProps) {
  const { variant = 'primary', loading = false, disabled = false, className, children } = props;
  const inactive = disabled || loading;
  const cls = cx(
    base,
    variants[variant],
    inactive && 'cursor-not-allowed opacity-40 active:translate-y-0',
    loading && 'cursor-progress',
    className,
  );
  const content = (
    <>
      {loading && <Spinner />}
      {children}
    </>
  );
  const aria = {
    'aria-disabled': inactive || undefined,
    'aria-busy': loading || undefined,
  };

  if (props.href !== undefined) {
    const { variant: _v, loading: _l, disabled: _d, className: _c, children: _ch, onClick, ...rest } = props as AsLink;
    return (
      <a
        {...rest}
        {...aria}
        href={inactive ? undefined : props.href}
        role={inactive ? 'link' : undefined}
        tabIndex={inactive ? 0 : rest.tabIndex}
        className={cls}
        onClick={(e: MouseEvent<HTMLAnchorElement>) => {
          if (inactive) {
            e.preventDefault();
            return;
          }
          onClick?.(e);
        }}
      >
        {content}
      </a>
    );
  }

  const { variant: _v, loading: _l, disabled: _d, className: _c, children: _ch, onClick, type = 'button', ...rest } = props as AsButton;
  return (
    <button
      {...rest}
      {...aria}
      type={type}
      className={cls}
      onClick={(e: MouseEvent<HTMLButtonElement>) => {
        if (inactive) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
    >
      {content}
    </button>
  );
}
