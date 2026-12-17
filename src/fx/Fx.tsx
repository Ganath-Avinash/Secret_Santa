import { useEffect, useRef } from 'react';
import { getParams, useWeather } from '../weather';
import { Frost } from './frost';
import { frostOpacity } from './logic';
import { SnowCap } from './snowCap';

const POLL_MS = 250;

declare global {
  interface Window {
    __fxDebug?: { setCap(v: number | null): void; setFrost(v: number | null): void };
  }
}

/**
 * Headline snow cap + hero frost. One 4 Hz timer polls the shared weather params and
 * is stopped while the tab is hidden, animation is paused, or the hero is offscreen.
 */
export function Fx(): null {
  const { paused, current } = useWeather();
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const pollRef = useRef<(snap: boolean) => void>(() => {});
  const syncRef = useRef<() => void>(() => {});

  useEffect(() => {
    const h1 = document.querySelector<HTMLElement>('[data-snow-cap]');
    const section = document.getElementById('top');
    if (!h1 && !section) return;

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const cap = h1 ? new SnowCap(h1) : null;
    const frost = section ? new Frost(section, h1) : null;
    cap?.setReduced(mq.matches);
    frost?.setReduced(mq.matches);

    let onscreen = true;
    let timer = 0;
    let last = performance.now();
    let capOverride: number | null = null;
    let frostOverride: number | null = null;

    const poll = (snap: boolean) => {
      const p = getParams();
      const c = capOverride ?? p.capHeight;
      if (snap || mq.matches) cap?.snap(c); else cap?.setTarget(c);
      frost?.setOpacity(frostOverride ?? frostOpacity(p.visibility, mq.matches));
    };
    const tick = () => {
      const now = performance.now();
      poll(false);
      frost?.regrow(now, now - last);
      last = now;
    };
    const sync = () => {
      const run = !document.hidden && !pausedRef.current && onscreen && !mq.matches;
      if (run && !timer) { last = performance.now(); tick(); timer = window.setInterval(tick, POLL_MS); }
      else if (!run && timer) { clearInterval(timer); timer = 0; }
    };
    pollRef.current = poll;
    syncRef.current = sync;

    poll(true);
    sync();

    const io = new IntersectionObserver((es) => {
      onscreen = es[es.length - 1].isIntersecting;
      sync();
    });
    if (section) io.observe(section);
    const onVis = () => sync();
    document.addEventListener('visibilitychange', onVis);
    const onMq = () => { cap?.setReduced(mq.matches); frost?.setReduced(mq.matches); poll(true); sync(); };
    mq.addEventListener('change', onMq);

    if (import.meta.env.DEV) {
      window.__fxDebug = {
        setCap: (v) => { capOverride = v; poll(false); },
        setFrost: (v) => { frostOverride = v; poll(false); },
      };
    }

    return () => {
      if (timer) clearInterval(timer);
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      mq.removeEventListener('change', onMq);
      cap?.destroy();
      frost?.destroy();
      pollRef.current = () => {};
      syncRef.current = () => {};
      if (import.meta.env.DEV) delete window.__fxDebug;
    };
  }, []);

  useEffect(() => { syncRef.current(); }, [paused]);
  // While paused the timer is off; still pick up an explicit weather choice (no easing).
  const id = current.id;
  useEffect(() => { if (pausedRef.current) pollRef.current(true); }, [id, paused]);

  return null;
}
