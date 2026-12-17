import { describe, expect, it } from 'vitest';
import {
  columnDepth, driftAmount, easeStep, extractSkyline, fillBumps, frostIntensity, frostOpacity,
  hash01, quantize, regrowAlpha, stretchKeyword,
} from '../../src/fx/logic';

function img(rows: string[]) {
  const height = rows.length, width = rows[0].length;
  const data = new Uint8ClampedArray(width * height * 4);
  rows.forEach((r, y) => [...r].forEach((c, x) => { data[(y * width + x) * 4 + 3] = c === '#' ? 255 : c === '+' ? 60 : 0; }));
  return { data, width, height };
}

describe('extractSkyline', () => {
  it('finds the topmost opaque pixel per column, ignoring faint antialiasing', () => {
    const src = img([
      '.....',
      '.#...',
      '.#+#.',
      '.####',
    ]);
    const out = new Uint16Array(5);
    extractSkyline(src, [0, 4], out);
    expect(Array.from(out)).toEqual([0, 2, 4, 3, 4]);
  });
  it('splits by line band', () => {
    const src = img([
      '.#.',
      '.#.',
      '...',
      '###',
      '#.#',
    ]);
    const out = new Uint16Array(6);
    extractSkyline(src, [0, 2, 5], out);
    expect(Array.from(out)).toEqual([0, 1, 0, 4, 4, 4]);
  });
});

describe('columnDepth', () => {
  it('is bare at ~0 and grows with cap', () => {
    expect(columnDepth(0, 5, 128)).toBe(0);
    expect(columnDepth(0.02, 5, 255)).toBe(0);
    const thin = columnDepth(0.25, 5, 128);
    const thick = columnDepth(1, 5, 128);
    expect(thin).toBeGreaterThanOrEqual(1);
    expect(thick).toBeGreaterThan(thin);
    expect(columnDepth(5, 5, 255)).toBeLessThanOrEqual(6);
  });
  it('bump varies depth within bounds', () => {
    expect(columnDepth(1, 5, 255)).toBeGreaterThan(columnDepth(1, 5, 0));
  });
});

describe('bumps and hash', () => {
  it('is deterministic and in range', () => {
    const a = new Uint8Array(64), b = new Uint8Array(64);
    fillBumps(a, 7); fillBumps(b, 7);
    expect(a).toEqual(b);
    const c = new Uint8Array(64);
    fillBumps(c, 8);
    expect(c).not.toEqual(a);
    for (let i = 0; i < 100; i++) { const v = hash01(i, 3); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });
});

describe('easeStep', () => {
  it('converges to the target in about 2 seconds and then snaps', () => {
    let v = 0;
    let t = 0;
    while (v !== 1 && t < 5000) { v = easeStep(v, 1, 16); t += 16; }
    expect(v).toBe(1);
    expect(t).toBeGreaterThan(1500);
    expect(t).toBeLessThan(3000);
  });
  it('moves monotonically and never overshoots', () => {
    let v = 1;
    for (let i = 0; i < 100; i++) { const n = easeStep(v, 0.2, 16); expect(n).toBeLessThanOrEqual(v); expect(n).toBeGreaterThanOrEqual(0.2); v = n; }
  });
  it('quantize gives a bounded number of redraw steps over a transition', () => {
    let v = 0, steps = 0, last = quantize(0);
    for (let t = 0; t < 4000; t += 16) { v = easeStep(v, 1, 16); const q = quantize(v); if (q !== last) { steps++; last = q; } }
    expect(steps).toBeLessThanOrEqual(24);
  });
});

describe('weather mapping', () => {
  it('drift only in the heaviest accumulation', () => {
    expect(driftAmount(0.5)).toBe(0);
    expect(driftAmount(1)).toBe(1);
  });
  it('frost opacity follows visibility', () => {
    expect(frostOpacity(1)).toBe(0);
    expect(frostOpacity(0.85)).toBe(0);
    expect(frostOpacity(0.3)).toBeCloseTo(0.8);
    expect(frostOpacity(0.5)).toBeGreaterThan(0);
    expect(frostOpacity(0.5)).toBeLessThan(frostOpacity(0.3));
    expect(frostOpacity(1, true)).toBeLessThan(0.3);
  });
  it('frost regrows ~95% in 8 s of ticks', () => {
    let remaining = 1;
    for (let i = 0; i < 32; i++) remaining *= 1 - regrowAlpha(250);
    expect(remaining).toBeLessThan(0.06);
    expect(remaining).toBeGreaterThan(0.03);
  });
  it('frost intensity is zero in the interior, high at edges', () => {
    expect(frostIntensity(50, 50, 100, 100, 20, 10, 10)).toBe(0);
    expect(frostIntensity(0, 50, 100, 100, 20, 10, 10)).toBe(1);
    expect(frostIntensity(5, 50, 100, 100, 20, 10, 10)).toBeCloseTo(0.75);
    expect(frostIntensity(1, 50, 100, 100, 0, 10, 10)).toBe(0);
  });
  it('stretch keywords', () => {
    expect(stretchKeyword(125)).toBe('expanded');
    expect(stretchKeyword(100)).toBe('normal');
  });
});
