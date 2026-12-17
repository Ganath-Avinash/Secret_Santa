import { Button, Chip } from '../../ui';
import WeatherCard from '../../controls/WeatherCard';
import './hero.css';

const facts = [
  ['When', 'Draw on 20 Dec'],
  ['Where', 'Online, from any city'],
  ['Group size', '4 to 30 people'],
] as const;

const r = (i: number) => ({ '--i': i }) as React.CSSProperties;

export default function Hero() {
  return (
    <section id="top" aria-labelledby="hero-title" className="relative overflow-hidden">
      <div className="wrap grid gap-10 pb-12 pt-10 sm:pt-16 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:pb-16">
        <div className="min-w-0">
          <div className="hero-reveal mb-6 flex flex-wrap gap-2" style={r(0)}>
            <Chip>Draw on 20 Dec</Chip>
            <Chip>Groups of 4 to 30</Chip>
          </div>
          <h1 id="hero-title" className="display hero-title hero-reveal" data-snow-cap style={r(1)}>
            Secret Santa,<br />Sorted.
          </h1>
          <p className="hero-reveal hero-copy mt-6 max-w-[34rem]" style={r(2)}>
            Draw names in private. Nobody sees who drew whom, not even the organizer. If someone drops out, only the
            cards that need to change do, and nobody is told why.
          </p>
          <div className="hero-reveal mt-8 flex flex-wrap gap-3" style={r(3)}>
            <Button href="#start">Start a group</Button>
            <Button variant="secondary" href="#how">See how it works</Button>
          </div>
        </div>
        <div className="hero-reveal min-w-0" style={r(4)}>
          <WeatherCard />
        </div>
      </div>

      <div className="relative border-y border-ink/15 bg-ink text-snow">
        <p className="label wrap py-2">In collaboration with AWS</p>
      </div>
      <dl className="fact-strip relative m-0 grid grid-cols-1 sm:grid-cols-3">
        {facts.map(([k, v]) => (
          <div key={k} className="border-b border-ink/15 px-4 py-4 sm:border-b-0 sm:border-r sm:px-6 sm:last:border-r-0">
            <dt className="label text-accent">{k}</dt>
            <dd className="m-0 font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
