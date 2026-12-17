/** STUB nav. Phase 4 owns. */
const links = [['How it works', '#how'], ['Privacy', '#privacy'], ['Rules', '#rules'], ['Built on AWS', '#aws'], ['FAQ', '#faq']];
export default function Nav() {
  return (
    <header className="sticky top-0 z-40 border-b border-ink/10 bg-snow/80 backdrop-blur">
      <nav aria-label="Primary" className="wrap flex h-14 items-center justify-between gap-6">
        <a href="#top" className="font-display text-lg font-black">Secret Santa, Sorted</a>
        <ul className="hidden gap-6 md:flex">
          {links.map(([t, h]) => <li key={h}><a className="label hover:underline" href={h}>{t}</a></li>)}
        </ul>
      </nav>
    </header>
  );
}
