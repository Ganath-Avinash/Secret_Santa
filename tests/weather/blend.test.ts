import { describe, expect, it } from 'vitest';
import { blendParams, lerpColor, lerpNumber, smoothstep } from '../../src/weather/blend';
import { PRESETS } from '../../src/weather/presets';

describe('blend math', () => {
  it('lerpNumber', () => {
    expect(lerpNumber(0, 10, 0.5)).toBe(5);
    expect(lerpNumber(2, 4, 0)).toBe(2);
    expect(lerpNumber(2, 4, 1)).toBe(4);
  });
  it('lerpColor on "r g b" strings', () => {
    expect(lerpColor('0 0 0', '255 100 50', 0)).toBe('0 0 0');
    expect(lerpColor('0 0 0', '255 100 50', 1)).toBe('255 100 50');
    expect(lerpColor('0 0 0', '254 100 50', 0.5)).toBe('127 50 25');
  });
  it('smoothstep clamps and eases', () => {
    expect(smoothstep(-1)).toBe(0);
    expect(smoothstep(2)).toBe(1);
    expect(smoothstep(0.5)).toBe(0.5);
    expect(smoothstep(0.25)).toBeLessThan(0.25);
  });
  it('blendParams endpoints and midpoint', () => {
    const a = PRESETS.clear, b = PRESETS.blizzard;
    expect(blendParams(a, b, 0)).toEqual(a);
    expect(blendParams(a, b, 1)).toEqual(b);
    const m = blendParams(a, b, 0.5);
    expect(m.snowDensity).toBeCloseTo(0.5);
    expect(m.wind).toBeCloseTo((a.wind + b.wind) / 2);
    expect(m.skyTop).toBe(lerpColor(a.skyTop, b.skyTop, 0.5));
  });
  it('does not mutate inputs', () => {
    const a = { ...PRESETS.clear }, b = { ...PRESETS.aurora };
    blendParams(a, b, 0.3);
    expect(a).toEqual(PRESETS.clear);
    expect(b).toEqual(PRESETS.aurora);
  });
});
