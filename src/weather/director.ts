import type { WeatherId } from '../contracts/weather';

export const HOLD_MIN_MS = 25_000;
export const HOLD_MAX_MS = 40_000;
/** Mirrors --dur-weather (4000ms) in tokens.css. */
export const BLEND_MS = 4000;
export const OVERRIDE_MS = 60_000;

/** Weighted transitions: clear -> flurry -> snowfall -> blizzard -> thundersnow|aurora -> sunrise -> clear. */
export const TRANSITIONS: Readonly<Record<WeatherId, ReadonlyArray<readonly [WeatherId, number]>>> = {
  clear: [['flurry', 1]],
  flurry: [['snowfall', 1]],
  snowfall: [['blizzard', 1]],
  blizzard: [['thundersnow', 0.55], ['aurora', 0.45]],
  thundersnow: [['sunrise', 1]],
  aurora: [['sunrise', 1]],
  sunrise: [['clear', 1]],
};

export function pickNext(from: WeatherId, rng: () => number): WeatherId {
  const opts = TRANSITIONS[from];
  let total = 0;
  for (const o of opts) total += o[1];
  let r = rng() * total;
  for (const o of opts) {
    r -= o[1];
    if (r < 0) return o[0];
  }
  return opts[opts.length - 1][0];
}

export interface DirectorOptions {
  rng?: () => number;
  now?: () => number;
  blendMs?: number;
  auto?: boolean;
  initial?: WeatherId;
}

export interface Director {
  readonly target: WeatherId;
  /** Linear blend progress 0..1 toward target (apply smoothstep when rendering). */
  readonly blendT: number;
  /** Increments whenever target changes; renderers snapshot the current look on change. */
  readonly version: number;
  readonly auto: boolean;
  readonly paused: boolean;
  /** True when a manual pick is holding auto off for OVERRIDE_MS. */
  readonly overrideActive: boolean;
  secondsToNext(): number;
  update(): void;
  setWeather(id: WeatherId, instant?: boolean): void;
  setAuto(on: boolean): void;
  setPaused(p: boolean): void;
  /** Used for document.hidden; stops timers like pause without changing `paused`. */
  setSuspended(s: boolean): void;
}

export function createDirector(opts: DirectorOptions = {}): Director {
  const rng = opts.rng ?? Math.random;
  const now = opts.now ?? Date.now;
  const blendMs = opts.blendMs ?? BLEND_MS;

  let target: WeatherId = opts.initial ?? 'clear';
  let auto = opts.auto ?? true;
  let paused = false;
  let suspended = false;
  let version = 0;
  let blendStart = now() - blendMs; // starts fully blended
  let blendT = 1;
  let overrideUntil = 0;
  let pausedAt = 0;
  const holdMs = () => HOLD_MIN_MS + rng() * (HOLD_MAX_MS - HOLD_MIN_MS);
  let nextAt = auto ? now() + holdMs() : Infinity;

  const stopped = () => paused || suspended;

  function goto(id: WeatherId, instant: boolean) {
    const t = now();
    target = id;
    version++;
    blendStart = instant ? t - blendMs : t;
    blendT = instant ? 1 : 0;
  }

  function shiftTimers(dt: number) {
    blendStart += dt;
    if (nextAt !== Infinity) nextAt += dt;
    if (overrideUntil) overrideUntil += dt;
  }

  function refreshStop(wasStopped: boolean) {
    const s = stopped();
    if (s && !wasStopped) pausedAt = now();
    else if (!s && wasStopped) shiftTimers(now() - pausedAt);
  }

  return {
    get target() { return target; },
    get blendT() { return blendT; },
    get version() { return version; },
    get auto() { return auto; },
    get paused() { return paused; },
    get overrideActive() { return overrideUntil > 0 && (stopped() || now() < overrideUntil); },
    secondsToNext() {
      if (!auto || nextAt === Infinity) return 0;
      const ref = stopped() ? pausedAt : now();
      return Math.max(0, Math.ceil((nextAt - ref) / 1000));
    },
    update() {
      if (stopped()) return;
      const t = now();
      if (auto && t >= nextAt) {
        goto(pickNext(target, rng), false);
        overrideUntil = 0;
        nextAt = t + blendMs + holdMs();
      }
      blendT = blendMs <= 0 ? 1 : Math.min(1, Math.max(0, (t - blendStart) / blendMs));
    },
    setWeather(id, instant = false) {
      goto(id, instant);
      if (auto) {
        overrideUntil = now() + OVERRIDE_MS;
        nextAt = overrideUntil;
      } else {
        overrideUntil = 0;
      }
      if (stopped()) pausedAt = now();
    },
    setAuto(on) {
      if (on === auto) return;
      auto = on;
      overrideUntil = 0;
      nextAt = on ? now() + holdMs() : Infinity;
      if (stopped()) pausedAt = now();
    },
    setPaused(p) {
      const was = stopped();
      paused = p;
      refreshStop(was);
    },
    setSuspended(s) {
      const was = stopped();
      suspended = s;
      refreshStop(was);
    },
  };
}
