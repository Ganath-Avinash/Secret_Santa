/** STUB. Phase 6 owns src/controls/**. Shows current weather; switcher comes later. */
import { useWeather } from '../weather';
export default function WeatherCard() {
  const { current } = useWeather();
  return (
    <aside aria-label="Weather" className="overflow-hidden rounded-pixel border border-ink/15 bg-snow/85">
      <div className="label bg-go px-4 py-2 text-snow">Weather is live</div>
      <div className="p-5"><p className="font-display text-2xl font-black capitalize">{current.id}</p>
        <p className="label mt-1 text-accent">Auto cycle on</p></div>
    </aside>
  );
}
