import { useState } from 'react';
import { Button } from '../../ui';

type Person = { name: string; to: string; toAfter: string };
// Ring: each person gives to the next. Dropping Priya only changes Ana (her giver).
const ring: Person[] = [
  { name: 'Ana', to: 'Priya', toAfter: 'Marcus' },
  { name: 'Priya', to: 'Marcus', toAfter: 'Marcus' },
  { name: 'Marcus', to: 'Lena', toAfter: 'Lena' },
  { name: 'Lena', to: 'Tomas', toAfter: 'Tomas' },
  { name: 'Tomas', to: 'Yuki', toAfter: 'Yuki' },
  { name: 'Yuki', to: 'Ana', toAfter: 'Ana' },
];

const ease = 'transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none';

export default function DropoutDemo() {
  const [dropped, setDropped] = useState(false);
  return (
    <div className="rounded-pixel border-2 border-ink/15 bg-snow p-4 sm:p-6">
      <h3 className="text-xl font-semibold">Try a dropout</h3>
      <p className="mt-1 max-w-[62ch] text-ink/85">Six friends on a ring, each giving to the next. Drop Priya out and watch which cards change. The names are made up.</p>
      <ul className="mt-5 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3">
        {ring.map((p) => {
          const out = dropped && p.name === 'Priya';
          const changed = dropped && p.to !== p.toAfter;
          return (
            <li key={p.name} data-changed={changed || undefined}
              className={`${ease} rounded-pixel border-2 p-3 ${out ? 'translate-y-1 border-ink/20 opacity-50' : changed ? '-translate-y-1 border-accent bg-accent/10' : 'border-ink/25'}`}>
              <p className="font-semibold">{p.name}{out ? <span className="label ml-2 text-ink/70">Out</span> : null}</p>
              <p className="label mt-1 text-ink/70">gives to</p>
              <span className="grid">
                <span aria-hidden={dropped && changed} className={`${ease} col-start-1 row-start-1 font-medium ${dropped && changed ? '-translate-y-1 opacity-0' : ''}`}>{p.to}</span>
                {changed ? <span className={`${ease} col-start-1 row-start-1 font-semibold text-accent`}>{p.toAfter}</span> : null}
              </span>
              {p.to !== p.toAfter ? <p aria-hidden={!changed} className={`${ease} mt-2 text-sm font-semibold text-accent ${changed ? '' : 'opacity-0'}`}>Your assignment was updated</p> : null}
            </li>
          );
        })}
      </ul>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button onClick={() => setDropped(true)} disabled={dropped}>Drop Priya out</Button>
        <Button variant="secondary" onClick={() => setDropped(false)} disabled={!dropped}>Reset</Button>
      </div>
      <p aria-live="polite" role="status" className="mt-4 min-h-[3.2em] max-w-[62ch] text-ink/85">
        {dropped ? 'Priya is out. Only Ana\u2019s card changed. Ana sees \u201cYour assignment was updated\u201d and no reason.' : ''}
      </p>
      <p className="mt-2 max-w-[62ch] text-sm text-ink/75">In the real app a small random group of other members is re-solved too, so Ana cannot tell who Priya drew.</p>
    </div>
  );
}
