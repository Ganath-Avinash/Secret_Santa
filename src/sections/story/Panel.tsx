import type { ReactNode } from 'react';

/** Solid translucent surface so text stays readable over the animated canvas. */
export function Panel({ id, title, intro, children, tone = 'default' }: {
  id: string; title: string; intro?: ReactNode; children: ReactNode; tone?: 'default' | 'sunrise';
}) {
  const surface = tone === 'sunrise'
    ? 'bg-gradient-to-b from-[#FFD9C2] via-[#FFE6B8] to-[#FFF6DD]'
    : 'bg-snow/90';
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="section">
      <div className="wrap">
        <div className={`${surface} rounded-pixel border-2 border-ink/15 p-5 text-ink sm:p-10`}>
          <h2 id={`${id}-h`} className="font-display text-[length:var(--fs-h2)] font-black leading-tight tracking-tight" style={{ fontStretch: '125%' }}>
            {title}
          </h2>
          {intro ? <p className="mt-3 max-w-[62ch] text-ink/85">{intro}</p> : null}
          <div className="mt-8">{children}</div>
        </div>
      </div>
    </section>
  );
}
