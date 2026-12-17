import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { WEATHER_IDS, type WeatherId } from '../contracts/weather';
import { Button, StatusBanner, Surface, VisuallyHidden } from '../ui';
import { cx, FOCUS } from '../ui/cx';
import { useWeather } from '../weather';
import { Glyph, WeatherIcon } from './icons';
import { announcement, nextIndex, tabIndexFor } from './roving';

const QUERY = '(prefers-reduced-motion: reduce)';
function subscribe(cb: () => void) {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
const snapshot = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(QUERY).matches;
const useReducedMotion = () => useSyncExternalStore(subscribe, snapshot, () => false);

const LABEL: Record<WeatherId, string> = {
  clear: 'Clear', flurry: 'Flurry', snowfall: 'Snowfall', blizzard: 'Blizzard',
  thundersnow: 'Thundersnow', aurora: 'Aurora', sunrise: 'Sunrise',
};

/** Right-hand status card: live state, countdown, pause, weather switcher, auto cycle. */
export default function WeatherCard() {
  const { target, auto, paused, secondsToNext, setWeather, setAuto, setPaused } = useWeather();
  const reduced = useReducedMotion();
  const radios = useRef<Array<HTMLButtonElement | null>>([]);

  // Polite announcement: only real target changes while not paused; never on first render, never moves focus.
  const prev = useRef<WeatherId | null>(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    setMessage(announcement(prev.current, target, paused) ?? '');
    prev.current = target;
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps -- paused read at the moment of change

  const selected = WEATHER_IDS.indexOf(target);
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = nextIndex(e.key, i, WEATHER_IDS.length);
    if (n === null) return;
    e.preventDefault();
    radios.current[n]?.focus();
    setWeather(WEATHER_IDS[n]);
  };

  const off = paused || reduced;
  const showCountdown = auto && !off;

  return (
    <aside aria-label="Weather controls">
      <Surface tone="light" className="overflow-hidden">
        <StatusBanner className="!border-0">{reduced ? 'Animation is off' : paused ? 'Animation paused' : 'Weather is live'}</StatusBanner>

        <div className="space-y-4 p-4 text-ink">
          <div>
            <p className="label text-accent">Now showing</p>
            <p className="font-display text-[1.7rem] font-black uppercase leading-none tracking-tight [overflow-wrap:anywhere]">{LABEL[target]}</p>
            <p className="label mt-2 min-h-[1.5em]" aria-hidden={showCountdown ? undefined : true}>
              {showCountdown ? `Next change in ${Math.max(0, Math.round(secondsToNext))} s` : '\u00a0'}
            </p>
          </div>

          {reduced ? (
            <p className="rounded-pixel border-2 border-ink/30 bg-snow p-3 text-sm">
              Animation is off because your device asks for reduced motion. Pick a weather below to change the sky.
            </p>
          ) : (
            <Button
              variant="secondary"
              className="w-full"
              aria-pressed={paused}
              onClick={() => setPaused(!paused)}
            >
              <Glyph name={paused ? 'play' : 'pause'} />
              Pause animation
            </Button>
          )}

          <div role="radiogroup" aria-label="Weather" className="grid grid-cols-2 gap-2">
            {WEATHER_IDS.map((id, i) => {
              const on = id === target;
              return (
                <button
                  key={id}
                  ref={(el) => { radios.current[i] = el; }}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={tabIndexFor(i, selected)}
                  onClick={() => setWeather(id)}
                  onKeyDown={(e) => onKeyDown(e, i)}
                  className={cx(
                    'relative flex min-h-11 min-w-11 items-center gap-1.5 rounded-pixel border-2 px-2 py-2 text-left text-[13px] font-semibold',
                    'transition-transform duration-[120ms] active:translate-y-px motion-reduce:transition-none',
                    on
                      ? 'border-ink bg-ink text-snow shadow-[0_2px_0_0_rgb(var(--accent))]'
                      : 'border-ink/40 bg-snow text-ink hover:border-ink',
                    FOCUS,
                  )}
                >
                  <WeatherIcon id={id} />
                  <span className="min-w-0 flex-1">{LABEL[id]}</span>
                  {on && (
                    <span aria-hidden="true" className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-pixel border-2 border-ink bg-go text-snow">
                      <Glyph name="check" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {!reduced && (
            <div className="flex min-h-11 items-center justify-between gap-3 border-t-2 border-ink/15 pt-3">
              <span id="auto-cycle-label" className="font-semibold">Auto cycle</span>
              <button
                type="button"
                role="switch"
                aria-checked={auto}
                aria-labelledby="auto-cycle-label"
                onClick={() => setAuto(!auto)}
                className={cx(
                  'label inline-flex min-h-11 min-w-[4.5rem] items-center justify-center gap-1.5 rounded-pixel border-2 border-ink px-3 font-medium',
                  auto ? 'bg-go text-snow' : 'bg-snow text-ink',
                  FOCUS,
                )}
              >
                {auto && <Glyph name="check" />}
                {auto ? 'On' : 'Off'}
              </button>
            </div>
          )}
        </div>
      </Surface>
      <VisuallyHidden as="div"><span aria-live="polite" aria-atomic="true">{message}</span></VisuallyHidden>
    </aside>
  );
}
