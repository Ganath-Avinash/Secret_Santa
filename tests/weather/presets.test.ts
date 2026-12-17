import { describe, expect, it } from 'vitest';
import { WEATHER_IDS } from '../../src/contracts/weather';
import { parseColor } from '../../src/weather/blend';
import { PRESETS } from '../../src/weather/presets';

const lum = ([r, g, b]: number[]) => {
  const f = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('presets', () => {
  it('covers all ids with matching id', () => {
    for (const id of WEATHER_IDS) expect(PRESETS[id].id).toBe(id);
  });
  it('text contrast >= 4.5 against sky in every preset', () => {
    for (const id of WEATHER_IDS) {
      const p = PRESETS[id];
      const text = p.night > 0.5 ? [255, 255, 255] : [15, 27, 61];
      expect(contrast(text, parseColor(p.skyTop)), `${id} top`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(text, parseColor(p.skyBottom)), `${id} bottom`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
