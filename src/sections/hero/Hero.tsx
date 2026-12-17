/** STUB hero. Phase 4 owns src/sections/hero/**. */
import { Button, Chip } from '../../ui';
import WeatherCard from '../../controls/WeatherCard';

export default function Hero() {
  return (
    <section id="top" aria-labelledby="hero-title" className="section relative overflow-hidden sky">
      <div className="wrap grid gap-10 lg:grid-cols-[1fr_22rem] lg:items-start">
        <div>
          <div className="mb-8 flex flex-wrap gap-2"><Chip>Draw on 20 Dec</Chip><Chip>Groups of 4 to 30</Chip></div>
          <h1 id="hero-title" className="display" data-snow-cap>
            Secret Santa,<br />Sorted.
          </h1>
          <p className="mt-8 max-w-[34rem]">
            A private gift draw that respects your rules. Nobody sees who drew whom, and if someone drops out,
            only the cards that need to change do.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button>Start a group</Button><Button variant="secondary">See how it works</Button>
          </div>
        </div>
        <WeatherCard />
      </div>
    </section>
  );
}
