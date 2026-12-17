import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BLEND_MS, HOLD_MAX_MS, HOLD_MIN_MS, OVERRIDE_MS, TRANSITIONS, createDirector, pickNext,
} from '../../src/weather/director';
import { WEATHER_IDS } from '../../src/contracts/weather';

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); });
afterEach(() => { vi.useRealTimers(); });

const advance = (d: ReturnType<typeof createDirector>, ms: number) => { vi.advanceTimersByTime(ms); d.update(); };

describe('transition table', () => {
  it('has valid weighted outgoing edges for every state', () => {
    for (const id of WEATHER_IDS) {
      expect(TRANSITIONS[id].length).toBeGreaterThan(0);
      for (const [to, w] of TRANSITIONS[id]) { expect(WEATHER_IDS).toContain(to); expect(w).toBeGreaterThan(0); }
    }
  });
  it('follows the cycle with injected rng', () => {
    expect(pickNext('clear', () => 0.5)).toBe('flurry');
    expect(pickNext('flurry', () => 0.5)).toBe('snowfall');
    expect(pickNext('snowfall', () => 0.5)).toBe('blizzard');
    expect(pickNext('blizzard', () => 0)).toBe('thundersnow');
    expect(pickNext('blizzard', () => 0.99)).toBe('aurora');
    expect(pickNext('thundersnow', () => 0.5)).toBe('sunrise');
    expect(pickNext('aurora', () => 0.5)).toBe('sunrise');
    expect(pickNext('sunrise', () => 0.5)).toBe('clear');
  });
});

describe('director hold and blend', () => {
  it('holds minimum 25 s when rng=0', () => {
    const d = createDirector({ rng: () => 0, initial: 'clear' });
    expect(d.secondsToNext()).toBe(HOLD_MIN_MS / 1000);
    advance(d, HOLD_MIN_MS - 1);
    expect(d.target).toBe('clear');
    advance(d, 1);
    expect(d.target).toBe('flurry');
  });
  it('holds at most 40 s when rng~1', () => {
    const d = createDirector({ rng: () => 0.999999, initial: 'clear' });
    expect(d.secondsToNext()).toBeLessThanOrEqual(HOLD_MAX_MS / 1000);
    expect(d.secondsToNext()).toBeGreaterThan(HOLD_MIN_MS / 1000);
  });
  it('blends over 4 s and reports progress', () => {
    const d = createDirector({ rng: () => 0, initial: 'clear' });
    advance(d, HOLD_MIN_MS);
    expect(d.blendT).toBe(0);
    advance(d, BLEND_MS / 2);
    expect(d.blendT).toBeCloseTo(0.5);
    advance(d, BLEND_MS);
    expect(d.blendT).toBe(1);
  });
  it('next hold starts after the blend (hold + blend spacing)', () => {
    const d = createDirector({ rng: () => 0, initial: 'clear' });
    advance(d, HOLD_MIN_MS);
    advance(d, BLEND_MS + HOLD_MIN_MS - 1);
    expect(d.target).toBe('flurry');
    advance(d, 1);
    expect(d.target).toBe('snowfall');
  });
});

describe('manual override', () => {
  it('pauses auto for 60 s then resumes', () => {
    const d = createDirector({ rng: () => 0, initial: 'clear' });
    d.setWeather('aurora');
    expect(d.target).toBe('aurora');
    expect(d.overrideActive).toBe(true);
    advance(d, OVERRIDE_MS - 1000);
    expect(d.target).toBe('aurora');
    advance(d, 1000);
    expect(d.target).toBe('sunrise');
    expect(d.overrideActive).toBe(false);
  });
  it('stays put when auto was turned off', () => {
    const d = createDirector({ rng: () => 0, initial: 'clear' });
    d.setAuto(false);
    d.setWeather('blizzard');
    advance(d, 10 * 60_000);
    expect(d.target).toBe('blizzard');
    expect(d.secondsToNext()).toBe(0);
  });
  it('setAuto(true) restarts the hold', () => {
    const d = createDirector({ rng: () => 0, initial: 'clear', auto: false });
    advance(d, 100_000);
    expect(d.target).toBe('clear');
    d.setAuto(true);
    advance(d, HOLD_MIN_MS);
    expect(d.target).toBe('flurry');
  });
  it('pause freezes timers and resume continues them', () => {
    const d = createDirector({ rng: () => 0, initial: 'clear' });
    advance(d, 10_000);
    d.setPaused(true);
    advance(d, 120_000);
    expect(d.target).toBe('clear');
    expect(d.secondsToNext()).toBe(15);
    d.setPaused(false);
    advance(d, 14_999);
    expect(d.target).toBe('clear');
    advance(d, 1);
    expect(d.target).toBe('flurry');
  });
  it('instant set skips the blend', () => {
    const d = createDirector({ initial: 'clear' });
    d.setWeather('snowfall', true);
    d.update();
    expect(d.blendT).toBe(1);
  });
});
