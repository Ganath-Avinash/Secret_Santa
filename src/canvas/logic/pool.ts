/** Struct-of-arrays particle pools. No allocation after creation. */
export const MAX_PARTICLES = 1400;
export const LAYERS = 3;
const SHARE = [0.5, 0.35, 0.15] as const;
/** base fall speed in buffer px/s per layer (far, mid, near) */
export const FALL = [9, 16, 28] as const;
const WIND_MUL = [0.5, 0.85, 1.3] as const;
const SWAY = [1.5, 3, 5] as const;
/** buffer px/s of horizontal drift at wind = 1 */
export const WIND_PX = 80;

export interface SnowPool {
  cap: number;
  x: Float32Array;
  y: Float32Array;
  vy: Float32Array;
  phase: Float32Array;
  kind: Uint8Array;
  start: Int32Array;
  capacity: Int32Array;
  /** smoothly ramped active counts per layer */
  active: Float32Array;
}

export function createSnowPool(cap: number = MAX_PARTICLES): SnowPool {
  const c = Math.min(cap, MAX_PARTICLES);
  const capacity = new Int32Array(LAYERS);
  const start = new Int32Array(LAYERS);
  let used = 0;
  for (let l = 1; l < LAYERS; l++) {
    capacity[l] = Math.floor(c * SHARE[l]);
    used += capacity[l];
  }
  capacity[0] = c - used;
  start[0] = 0;
  for (let l = 1; l < LAYERS; l++) start[l] = start[l - 1] + capacity[l - 1];
  return {
    cap: c,
    x: new Float32Array(c),
    y: new Float32Array(c),
    vy: new Float32Array(c),
    phase: new Float32Array(c),
    kind: new Uint8Array(c),
    start,
    capacity,
    active: new Float32Array(LAYERS),
  };
}

export function scatterSnow(p: SnowPool, w: number, h: number, rand: () => number = Math.random): void {
  for (let l = 0; l < LAYERS; l++) {
    const s = p.start[l];
    const e = s + p.capacity[l];
    for (let i = s; i < e; i++) {
      p.x[i] = rand() * w;
      p.y[i] = rand() * h;
      p.vy[i] = FALL[l] * (0.8 + 0.4 * rand());
      p.phase[i] = rand() * 6.2831853;
      p.kind[i] = i % 3;
    }
  }
}

/** Total particles wanted for a density in 0..1, never above cap*scale. */
export function targetCount(density: number, cap: number, tierScale: number): number {
  const d = density < 0 ? 0 : density > 1 ? 1 : density;
  const n = cap * tierScale * d * (0.3 + 0.7 * d);
  return n > cap ? cap : n;
}

/** Moves each layer's active count toward its share of `total`, rate limited. */
export function rampActive(p: SnowPool, total: number, dt: number, ratePerSec = 500): void {
  const step = ratePerSec * dt;
  for (let l = 0; l < LAYERS; l++) {
    let t = total * SHARE[l];
    if (t > p.capacity[l]) t = p.capacity[l];
    const a = p.active[l];
    const d = t - a;
    p.active[l] = d > step ? a + step : d < -step ? a - step : t;
  }
}

export function activeTotal(p: SnowPool): number {
  let n = 0;
  for (let l = 0; l < LAYERS; l++) n += Math.floor(p.active[l]);
  return n;
}

export function updateSnow(p: SnowPool, dt: number, wind: number, t: number, w: number, h: number): void {
  const aw = wind < 0 ? -wind : wind;
  const fall = 1 + 0.4 * aw;
  for (let l = 0; l < LAYERS; l++) {
    const s = p.start[l];
    const e = s + Math.floor(p.active[l]);
    const drift = wind * WIND_PX * WIND_MUL[l];
    const sw = SWAY[l];
    for (let i = s; i < e; i++) {
      let x = p.x[i] + (drift + Math.sin(t * 0.8 + p.phase[i]) * sw) * dt;
      let y = p.y[i] + p.vy[i] * fall * dt;
      if (y >= h) {
        y -= h + 2;
        if (y < -2) y = -2;
        x = Math.random() * w;
      }
      if (x >= w) x -= w;
      else if (x < 0) x += w;
      p.x[i] = x;
      p.y[i] = y;
    }
  }
}

export const MAX_STREAKS = 56;
export interface StreakPool {
  x: Float32Array;
  y: Float32Array;
  len: Float32Array;
  speed: Float32Array;
}

export function createStreakPool(n: number = MAX_STREAKS): StreakPool {
  return { x: new Float32Array(n), y: new Float32Array(n), len: new Float32Array(n), speed: new Float32Array(n) };
}

export function scatterStreaks(p: StreakPool, w: number, h: number, rand: () => number = Math.random): void {
  for (let i = 0; i < p.x.length; i++) {
    p.x[i] = rand() * w;
    p.y[i] = rand() * h;
    p.len[i] = 6 + rand() * 10;
    p.speed[i] = 0.7 + rand() * 0.6;
  }
}

export function updateStreaks(p: StreakPool, dt: number, wind: number, count: number, w: number, h: number): void {
  const dir = wind < 0 ? -1 : 1;
  const aw = wind < 0 ? -wind : wind;
  const base = 70 + 190 * aw;
  for (let i = 0; i < count; i++) {
    let x = p.x[i] + dir * base * p.speed[i] * dt;
    const y = p.y[i] + 12 * dt;
    if (x > w + 16) x -= w + 32;
    else if (x < -16) x += w + 32;
    p.x[i] = x;
    p.y[i] = y >= h ? y - h : y;
  }
}
