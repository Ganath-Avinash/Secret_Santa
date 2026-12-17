import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import WeatherCard from '../../src/controls/WeatherCard';
import { announcement, nextIndex, tabIndexFor } from '../../src/controls/roving';
import { WEATHER_IDS } from '../../src/contracts/weather';

describe('roving helpers', () => {
  it('moves and wraps with arrows', () => {
    expect(nextIndex('ArrowRight', 0, 7)).toBe(1);
    expect(nextIndex('ArrowDown', 6, 7)).toBe(0);
    expect(nextIndex('ArrowLeft', 0, 7)).toBe(6);
    expect(nextIndex('ArrowUp', 3, 7)).toBe(2);
  });
  it('Home and End jump; other keys are ignored', () => {
    expect(nextIndex('Home', 4, 7)).toBe(0);
    expect(nextIndex('End', 1, 7)).toBe(6);
    expect(nextIndex('a', 1, 7)).toBeNull();
    expect(nextIndex('Tab', 1, 7)).toBeNull();
    expect(nextIndex('ArrowRight', 0, 0)).toBeNull();
  });
  it('has exactly one tab stop', () => {
    const stops = WEATHER_IDS.map((_, i) => tabIndexFor(i, 3));
    expect(stops.filter((s) => s === 0)).toHaveLength(1);
    expect(stops[3]).toBe(0);
    expect(tabIndexFor(0, -1)).toBe(0);
    expect(tabIndexFor(1, -1)).toBe(-1);
  });
});

describe('announcement', () => {
  it('stays silent on first render, no change, and while paused', () => {
    expect(announcement(null, 'clear', false)).toBeNull();
    expect(announcement('clear', 'clear', false)).toBeNull();
    expect(announcement('clear', 'blizzard', true)).toBeNull();
  });
  it('announces a real change', () => {
    expect(announcement('clear', 'blizzard', false)).toBe('Weather changed to blizzard');
  });
});

describe('WeatherCard markup', () => {
  const html = renderToString(<WeatherCard />);
  it('renders a radiogroup with seven radios and one tab stop', () => {
    expect(html).toContain('role="radiogroup"');
    expect(html.match(/role="radio"/g)).toHaveLength(7);
    expect(html.match(/role="radio"[^>]*tabindex="0"|tabindex="0"[^>]*role="radio"/g)).toHaveLength(1);
    expect(html.match(/aria-checked="true"/g)!.length).toBeGreaterThanOrEqual(1);
  });
  it('has switch, pressed pause button, status banner and polite live region', () => {
    expect(html).toContain('role="switch"');
    expect(html).toMatch(/aria-pressed="false"/);
    expect(html).toContain('Pause animation');
    expect(html).toContain('Weather is live');
    expect(html).toContain('aria-live="polite"');
  });
  it('pause button precedes the switcher', () => {
    expect(html.indexOf('Pause animation')).toBeLessThan(html.indexOf('role="radiogroup"'));
  });
  it('uses crisp pixel icons, no backdrop blur, no raw colours', () => {
    expect(html).toContain('shape-rendering="crispEdges"');
    expect(html).not.toContain('backdrop');
    expect(html).not.toMatch(/#[0-9a-f]{3,6}"/i);
  });
  it('hides the countdown when auto is off (fallback api)', () => {
    expect(html).not.toContain('Next change in');
  });
});
