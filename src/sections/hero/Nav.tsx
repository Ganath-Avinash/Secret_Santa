import { useEffect, useRef, useState } from 'react';
import './hero.css';

const links = [
  ['How it works', '#how'],
  ['Privacy', '#privacy'],
  ['Rules', '#rules'],
  ['Built on AWS', '#aws'],
  ['FAQ', '#faq'],
] as const;

/** Sticky nav on a solid surface (contrast does not depend on weather). */
export default function Nav() {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState('');
  const menuRef = useRef<HTMLUListElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  // Mark the in-page anchor whose section is nearest the top third of the viewport.
  useEffect(() => {
    const els = links.map(([, h]) => document.getElementById(h.slice(1))).filter((e): e is HTMLElement => !!e);
    if (!els.length || typeof IntersectionObserver === 'undefined') return;
    const visible = new Set<string>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) (e.isIntersecting ? visible.add(e.target.id) : visible.delete(e.target.id));
        const first = els.find((el) => visible.has(el.id));
        setActive(first ? `#${first.id}` : '');
      },
      { rootMargin: '-56px 0px -60% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  // Escape closes the menu and returns focus to the toggle.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); btnRef.current?.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <header className="nav-surface sticky top-0 z-40">
      <nav aria-label="Primary" className="wrap relative flex h-14 items-center justify-between gap-4">
        <a href="#top" className="inline-flex min-h-11 items-center font-display text-base font-black sm:text-lg" onClick={() => setOpen(false)}>
          Secret Santa, Sorted
        </a>
        <button
          ref={btnRef}
          type="button"
          className="label inline-flex min-h-11 items-center px-3 md:hidden"
          aria-expanded={open}
          aria-controls="nav-links"
          onClick={() => setOpen((o) => !o)}
        >
          {open ? 'Close menu' : 'Menu'}
        </button>
        <ul
          id="nav-links"
          ref={menuRef}
          className={`${open ? 'flex' : 'hidden'} nav-surface absolute inset-x-0 top-14 flex-col border-t border-snow/15 px-4 py-2 md:static md:flex md:flex-row md:border-0 md:p-0`}
        >
          {links.map(([t, h]) => (
            <li key={h}>
              <a
                className="nav-link label"
                href={h}
                aria-current={active === h ? 'true' : undefined}
                onClick={() => setOpen(false)}
              >
                {t}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
