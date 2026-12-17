import { describe, expect, it } from 'vitest';
import { LIGHTNING_MAX_ALPHA, LightningScheduler } from '../../src/canvas/logic/lightning';

function lum(r: number, g: number, b: number): number {
  const f = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** Simulate and return flash onsets (seconds) and the peak level. */
function simulate(rand: () => number, seconds: number, lightning: number, fps = 60) {
  const s = new LightningScheduler(0);
  const dt = 1 / fps;
  const onsets: number[] = [];
  let prev = 0;
  let peak = 0;
  for (let t = 0; t < seconds; t += dt) {
    const l = s.update(dt, lightning, rand);
    if (prev <= 0.001 && l > 0.001) onsets.push(t);
    peak = Math.max(peak, l);
    prev = l;
  }
  return { onsets, peak };
}

function seeded(seed: number): () => number {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

describe('lightning photosensitivity safety (WCAG 2.3.1)', () => {
  const rands: Array<[string, () => number]> = [['always 0 (double flash, shortest gaps)', () => 0], ['always 0.999', () => 0.999], ['seeded 1', seeded(1)], ['seeded 2', seeded(2)], ['seeded 3', seeded(3)]];
  for (const [name, rand] of rands) {
    for (const fps of [30, 60, 144]) {
      it(`never more than 3 flashes in any 1 s window (${name}, ${fps} fps)`, () => {
        const { onsets } = simulate(rand, 600, 1, fps);
        expect(onsets.length).toBeGreaterThan(5);
        for (let i = 0; i + 3 < onsets.length; i++) {
          // a 4th onset must never fall within 1 s of the 1st
          expect(onsets[i + 3] - onsets[i]).toBeGreaterThan(1);
        }
        // stricter house rule: consecutive flashes at least 0.9 s apart (max about 1 per second)
        for (let i = 1; i < onsets.length; i++) expect(onsets[i] - onsets[i - 1]).toBeGreaterThan(0.9);
      });
    }
  }

  it('flash luminance change stays under the 0.10 general-flash threshold on any background', () => {
    const { peak } = simulate(seeded(7), 300, 1);
    expect(peak).toBeLessThanOrEqual(1);
    const a = peak * LIGHTNING_MAX_ALPHA;
    const flash: [number, number, number] = [0xdc, 0xe6, 0xff];
    // worst case is the darkest background (black): relative luminance change of the whole frame
    for (const bg of [[0, 0, 0], [20, 26, 50], [90, 100, 130], [255, 255, 255]] as const) {
      const lit = bg.map((c, i) => c * (1 - a) + flash[i] * a) as [number, number, number];
      expect(Math.abs(lum(...lit) - lum(...bg))).toBeLessThan(0.1);
    }
  });

  it('is silent when the weather has no lightning', () => {
    const { onsets, peak } = simulate(() => 0, 120, 0);
    expect(onsets).toEqual([]);
    expect(peak).toBe(0);
  });

  it('stays dark when reduced motion renders only static frames (no update calls)', () => {
    const s = new LightningScheduler(0);
    expect(s.level).toBe(0);
  });
});
