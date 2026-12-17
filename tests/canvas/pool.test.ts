import { describe, expect, it } from 'vitest';
import {
  MAX_PARTICLES, activeTotal, createSnowPool, createStreakPool, rampActive, scatterSnow,
  scatterStreaks, targetCount, updateSnow, updateStreaks,
} from '../../src/canvas/logic/pool';
import { LIGHTNING_MAX_ALPHA, LightningScheduler } from '../../src/canvas/logic/lightning';
import { parseRgbInto } from '../../src/canvas/logic/color';

describe('snow pool', () => {
  it('caps at 1400 and partitions layers exactly', () => {
    const p = createSnowPool(5000);
    expect(p.cap).toBe(MAX_PARTICLES);
    expect(p.capacity[0] + p.capacity[1] + p.capacity[2]).toBe(MAX_PARTICLES);
    expect(p.start[1]).toBe(p.capacity[0]);
  });

  it('target count is monotonic and never exceeds the cap or tier scale', () => {
    let prev = -1;
    for (let d = 0; d <= 1.001; d += 0.05) {
      const n = targetCount(d, 1400, 1);
      expect(n).toBeGreaterThanOrEqual(prev);
      prev = n;
    }
    expect(targetCount(5, 1400, 1)).toBe(1400);
    expect(targetCount(1, 1400, 0.3)).toBeLessThanOrEqual(420.0001);
    expect(targetCount(0.5, 1400, 1)).toBeGreaterThan(300);
    expect(targetCount(0.5, 1400, 1)).toBeLessThan(600);
  });

  it('ramps active count gradually and reaches the target', () => {
    const p = createSnowPool();
    rampActive(p, 1000, 0.1);
    expect(activeTotal(p)).toBeLessThan(200);
    for (let i = 0; i < 100; i++) rampActive(p, 1000, 0.05);
    expect(Math.abs(activeTotal(p) - 1000)).toBeLessThanOrEqual(3);
    for (let i = 0; i < 100; i++) rampActive(p, 100, 0.05);
    expect(Math.abs(activeTotal(p) - 100)).toBeLessThanOrEqual(3);
  });

  it('keeps every particle in bounds with finite values under strong wind', () => {
    const p = createSnowPool();
    const w = 320;
    const h = 200;
    scatterSnow(p, w, h);
    rampActive(p, MAX_PARTICLES, 100);
    for (let f = 0; f < 600; f++) updateSnow(p, 1 / 60, f < 300 ? 1 : -1, f / 60, w, h);
    for (let i = 0; i < p.cap; i++) {
      expect(Number.isFinite(p.x[i]) && Number.isFinite(p.y[i])).toBe(true);
      expect(p.x[i]).toBeGreaterThanOrEqual(0);
      expect(p.x[i]).toBeLessThanOrEqual(w);
      expect(p.y[i]).toBeGreaterThanOrEqual(-2.01);
      expect(p.y[i]).toBeLessThan(h);
    }
  });

  it('does not move inactive particles', () => {
    const p = createSnowPool();
    scatterSnow(p, 100, 100);
    const y0 = p.y[p.start[2] + 5];
    updateSnow(p, 0.5, 0.2, 1, 100, 100);
    expect(p.y[p.start[2] + 5]).toBe(y0);
  });

  it('streaks wrap in bounds', () => {
    const s = createStreakPool();
    scatterStreaks(s, 200, 100);
    for (let f = 0; f < 600; f++) updateStreaks(s, 1 / 60, -0.9, s.x.length, 200, 100);
    for (let i = 0; i < s.x.length; i++) {
      expect(s.x[i]).toBeGreaterThanOrEqual(-16.01);
      expect(s.x[i]).toBeLessThanOrEqual(216.01);
      expect(s.y[i]).toBeLessThan(100);
    }
  });
});

describe('lightning scheduler', () => {
  it('is silent when lightning is 0', () => {
    const s = new LightningScheduler(0);
    for (let i = 0; i < 3000; i++) expect(s.update(1 / 60, 0, Math.random)).toBe(0);
  });

  it('is rare, soft, and never exceeds 3 flashes/second', () => {
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const s = new LightningScheduler(1);
    const starts: number[] = [];
    let prev = 0;
    let peak = 0;
    const dt = 1 / 60;
    for (let i = 0; i < 60 * 600; i++) {
      const l = s.update(dt, 1, rand);
      if (l > 0 && prev === 0) starts.push(i * dt);
      if (l > peak) peak = l;
      prev = l;
    }
    expect(starts.length).toBeGreaterThan(10);
    expect(starts.length).toBeLessThan(120);
    expect(peak).toBeLessThanOrEqual(1);
    expect(peak * LIGHTNING_MAX_ALPHA).toBeLessThanOrEqual(0.2);
    for (let i = 3; i < starts.length; i++) expect(starts[i] - starts[i - 3]).toBeGreaterThan(1);
  });
});

describe('parseRgbInto', () => {
  it('parses channel strings', () => {
    const o = new Float32Array(3);
    parseRgbInto('169 216 245', o);
    expect(Array.from(o)).toEqual([169, 216, 245]);
    parseRgbInto('11 19 61', o);
    expect(Array.from(o)).toEqual([11, 19, 61]);
  });
});
