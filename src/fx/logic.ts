/** Pure, DOM-free logic for the headline snow cap and the hero frost. */

/** Minimum cap value that draws anything at all. */
export const MIN_CAP = 0.03;
/** Number of discrete redraw steps over the full 0..1 range. */
export const CAP_LEVELS = 24;

/** Small deterministic integer hash (xorshift/murmur style). Returns 0..1. */
export function hash01(x: number, seed: number): number {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(seed | 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  return h / 4294967296;
}

/** Smooth seeded per-column bumpiness (0..255), written into `out`. */
export function fillBumps(out: Uint8Array, seed: number): void {
  const n = out.length;
  for (let i = 0; i < n; i++) {
    const a = hash01(i - 1, seed);
    const b = hash01(i, seed);
    const c = hash01(i + 1, seed);
    out[i] = Math.round(((a + 2 * b + c) / 4) * 255);
  }
}

export interface PixelSource {
  /** RGBA bytes, row-major, 4 bytes per pixel. */
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/**
 * Per column and per line band, the topmost opaque pixel of the letters.
 * `bands` holds boundaries [y0, y1, ..., yN] (N bands). `out` has N * width
 * entries laid out band-major; each is topY + 1, or 0 when the column has no ink in that band.
 */
export function extractSkyline(
  src: PixelSource, bands: ArrayLike<number>, out: Uint16Array, alphaThreshold = 128,
): void {
  const { data, width, height } = src;
  const n = bands.length - 1;
  out.fill(0);
  for (let b = 0; b < n; b++) {
    const y0 = Math.max(0, Math.floor(bands[b]));
    const y1 = Math.min(height, Math.floor(bands[b + 1]));
    for (let x = 0; x < width; x++) {
      for (let y = y0; y < y1; y++) {
        if (data[(y * width + x) * 4 + 3] >= alphaThreshold) {
          out[b * width + x] = y + 1;
          break;
        }
      }
    }
  }
}

/** Snow thickness in low-res pixels for one column. 0 when bare. */
export function columnDepth(cap: number, maxDepth: number, bump: number): number {
  if (!(cap >= MIN_CAP)) return 0;
  const c = cap > 1 ? 1 : cap;
  const d = Math.round(c * maxDepth * (0.6 + (0.5 * bump) / 255));
  return d < 1 ? 1 : d;
}

/** Exponential ease of the displayed value toward the target. Snaps when close. */
export function easeStep(current: number, target: number, dtMs: number, tauMs = 400, eps = 0.004): number {
  const diff = target - current;
  if (Math.abs(diff) <= eps) return target;
  const k = 1 - Math.exp(-Math.max(0, dtMs) / tauMs);
  return current + diff * k;
}

/** Discrete step index; a redraw is needed only when this changes. */
export function quantize(v: number, levels = CAP_LEVELS): number {
  return Math.round((v < 0 ? 0 : v > 1 ? 1 : v) * levels);
}

/** Drift pixels (blizzard only): fraction of candidates shown, 0 below 0.6 cap. */
export function driftAmount(cap: number): number {
  const t = (cap - 0.6) / 0.4;
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

/** Frost opacity from visibility (1 = clear air). Nothing above 0.8 visibility. */
export function frostOpacity(visibility: number, reduced = false): number {
  if (reduced) return 0.18;
  const t = (1 - visibility - 0.2) / 0.5;
  return (t <= 0 ? 0 : t >= 1 ? 1 : t) * 0.8;
}

/** Alpha of the white "regrow" fill applied to the wipe mask per tick, so ~95% regrows in `regrowMs`. */
export function regrowAlpha(dtMs: number, regrowMs = 8000): number {
  return 1 - Math.exp((-3 * Math.max(0, dtMs)) / regrowMs);
}

/** Frost intensity 0..1 for a low-res pixel from its distance to each edge. */
export function frostIntensity(
  x: number, y: number, w: number, h: number, sideBand: number, topBand: number, bottomBand: number,
): number {
  const dl = x / sideBand;
  const dr = (w - 1 - x) / sideBand;
  const dt = y / topBand;
  const db = (h - 1 - y) / bottomBand;
  const d = Math.min(
    sideBand > 0 ? Math.min(dl, dr) : 1,
    topBand > 0 ? dt : 1,
    bottomBand > 0 ? db : 1,
  );
  return d >= 1 ? 0 : 1 - (d < 0 ? 0 : d);
}

/** Map a CSS font-stretch percentage to the canvas keyword. */
export function stretchKeyword(pct: number): CanvasFontStretch {
  if (pct >= 200) return 'ultra-expanded';
  if (pct >= 150) return 'extra-expanded';
  if (pct >= 125) return 'expanded';
  if (pct >= 112) return 'semi-expanded';
  if (pct >= 100) return 'normal';
  if (pct >= 87) return 'semi-condensed';
  if (pct >= 75) return 'condensed';
  if (pct >= 62) return 'extra-condensed';
  return 'ultra-condensed';
}
