import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import type { WeatherApi, WeatherId, WeatherParams } from '../contracts/weather';
import { blendNumbersInto, blendParamsInto, smoothstep } from './blend';
import { createDirector, type Director } from './director';
import { PRESETS } from './presets';

const INITIAL: WeatherId = 'snowfall';
const CSS_INTERVAL_MS = 100; // ~10 Hz CSS/colour updates while blending
const SYNC_INTERVAL_MS = 1000; // React state at most once per second

/** Shared, mutated in place by the single rAF loop. Never replaced, never cloned per frame. */
const params: WeatherParams = { ...PRESETS[INITIAL] };
/** Snapshot of the look at the moment the last transition started. Mutated in place. */
const fromParams: WeatherParams = { ...PRESETS[INITIAL] };

/** Read inside requestAnimationFrame, never triggers React renders. */
export const getParams = (): WeatherParams => params;

const copyInto = (out: WeatherParams, src: WeatherParams) => { Object.assign(out, src); };

/**
 * Text tokens. Day: ink (15 27 61) on skies with luminance >= ~0.45 gives >= 8:1.
 * Night (> 0.5): white on the night/thundersnow skies (<= ~0.13 luminance) gives >= 5.5:1.
 * Both checked for every preset in tests/weather/presets.test.ts (>= 4.5:1). Mid-blend
 * crossover frames can dip briefly; the hero also sits on a scrim (Phase 4).
 */
const INK = '15 27 61';
const WHITE = '255 255 255';

let lastText = '';
function writeCssVars() {
  const s = document.documentElement.style;
  s.setProperty('--sky-top', params.skyTop);
  s.setProperty('--sky-bottom', params.skyBottom);
  s.setProperty('--night', params.night.toFixed(2));
  const dark = params.night > 0.5;
  const key = dark ? 'd' : 'l';
  if (key !== lastText) {
    lastText = key;
    s.setProperty('--text', dark ? WHITE : INK);
    s.setProperty('--text-outline', dark ? INK : WHITE);
  }
}

interface View {
  current: WeatherParams;
  target: WeatherId;
  auto: boolean;
  paused: boolean;
  secondsToNext: number;
}

const FALLBACK: WeatherApi = {
  current: params, target: INITIAL, auto: false, paused: false, secondsToNext: 0,
  setWeather: () => {}, setAuto: () => {}, setPaused: () => {},
};
const Ctx = createContext<WeatherApi>(FALLBACK);

function prefersReduced(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function WeatherProvider({ children }: { children: ReactNode }) {
  const [reduced, setReduced] = useState(prefersReduced);
  const dirRef = useRef<Director | null>(null);
  if (dirRef.current === null) dirRef.current = createDirector({ initial: INITIAL, auto: !reduced });
  const dir = dirRef.current;
  /** Set by the engine effect: applies the current director state to params/CSS immediately. */
  const applyRef = useRef<() => void>(() => {});

  const [view, setView] = useState<View>(() => ({
    current: { ...params }, target: INITIAL, auto: dir.auto, paused: false, secondsToNext: dir.secondsToNext(),
  }));

  const sync = useCallback(() => {
    setView({
      current: { ...params }, target: dir.target, auto: dir.auto, paused: dir.paused,
      secondsToNext: dir.secondsToNext(),
    });
  }, [dir]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // Reduced motion: static snowfall, auto off.
  useEffect(() => {
    if (reduced) {
      dir.setAuto(false);
      dir.setWeather('snowfall', true);
    }
  }, [reduced, dir]);

  // Engine: one rAF loop. Skipped for reduced motion, user pause, and hidden documents.
  useEffect(() => {
    let raf = 0;
    let seenVersion = -1;
    let to: WeatherParams = PRESETS[dir.target];
    let lastCss = 0;
    let cssDone = false;
    let lastSync = 0;

    const step = (now: number, force: boolean) => {
      dir.update();
      if (dir.version !== seenVersion) {
        seenVersion = dir.version;
        copyInto(fromParams, params);
        to = PRESETS[dir.target];
        cssDone = false;
      }
      const t = smoothstep(dir.blendT);
      blendNumbersInto(params, fromParams, to, t);
      const blending = dir.blendT < 1;
      if (force || (!cssDone && (!blending || now - lastCss >= CSS_INTERVAL_MS))) {
        blendParamsInto(params, fromParams, to, t);
        writeCssVars();
        lastCss = now;
        if (!blending) cssDone = true;
      }
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      step(now, false);
      if (now - lastSync >= SYNC_INTERVAL_MS) {
        lastSync = now;
        sync();
      }
    };

    const start = () => {
      if (raf || reduced || dir.paused || document.hidden) return;
      dir.setSuspended(false);
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };
    const onVisibility = () => {
      if (document.hidden) { dir.setSuspended(true); stop(); } else start();
    };

    applyRef.current = () => {
      step(performance.now(), true);
      sync();
      if (!raf) start();
    };

    // Static render / first paint of CSS variables.
    step(performance.now(), true);
    sync();
    if (!reduced) {
      document.addEventListener('visibilitychange', onVisibility);
      start();
    }
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
      applyRef.current = () => {};
    };
  }, [dir, reduced, view.paused, sync]);

  const setWeather = useCallback((id: WeatherId) => {
    // Paused or reduced motion: the loop is stopped, so apply the pick instantly (it is a direct user action).
    dir.setWeather(id, reduced || dir.paused);
    applyRef.current();
  }, [dir, reduced]);

  const setAuto = useCallback((on: boolean) => {
    dir.setAuto(on && !reduced);
    sync();
  }, [dir, reduced, sync]);

  const setPaused = useCallback((p: boolean) => {
    dir.setPaused(p);
    sync();
  }, [dir, sync]);

  const api = useMemo<WeatherApi>(() => ({
    ...view, setWeather, setAuto, setPaused,
  }), [view, setWeather, setAuto, setPaused]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export const useWeather = (): WeatherApi => useContext(Ctx);
