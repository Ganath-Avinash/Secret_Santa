import type { WeatherParams } from '../contracts/weather';

export const clamp01 = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);

/** Smoothstep easing, 0..1 -> 0..1. */
export const smoothstep = (t: number): number => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};

export const lerpNumber = (a: number, b: number, t: number): number => a * (1 - t) + b * t;

export const parseColor = (c: string): [number, number, number] => {
  const p = c.trim().split(/\s+/).map(Number);
  return [p[0] || 0, p[1] || 0, p[2] || 0];
};

/** Lerp two "r g b" strings, returns a rounded "r g b" string. */
export function lerpColor(a: string, b: string, t: number): string {
  const [ar, ag, ab] = parseColor(a);
  const [br, bg, bb] = parseColor(b);
  return `${Math.round(lerpNumber(ar, br, t))} ${Math.round(lerpNumber(ag, bg, t))} ${Math.round(lerpNumber(ab, bb, t))}`;
}

/** Writes only the numeric fields of the blend into `out` (no allocation). `t` is eased already. */
export function blendNumbersInto(out: WeatherParams, a: WeatherParams, b: WeatherParams, t: number): void {
  out.snowDensity = lerpNumber(a.snowDensity, b.snowDensity, t);
  out.wind = lerpNumber(a.wind, b.wind, t);
  out.visibility = lerpNumber(a.visibility, b.visibility, t);
  out.night = lerpNumber(a.night, b.night, t);
  out.aurora = lerpNumber(a.aurora, b.aurora, t);
  out.lightning = lerpNumber(a.lightning, b.lightning, t);
  out.sun = lerpNumber(a.sun, b.sun, t);
  out.capHeight = lerpNumber(a.capHeight, b.capHeight, t);
  out.id = t < 0.5 ? a.id : b.id;
}

/** In-place blend including colors (allocates two small strings; call at low rate). `t` is eased already. */
export function blendParamsInto(out: WeatherParams, a: WeatherParams, b: WeatherParams, t: number): void {
  blendNumbersInto(out, a, b, t);
  out.skyTop = lerpColor(a.skyTop, b.skyTop, t);
  out.skyBottom = lerpColor(a.skyBottom, b.skyBottom, t);
}

/** Pure blend with smoothstep easing applied to the linear progress `t`. */
export function blendParams(a: WeatherParams, b: WeatherParams, t: number): WeatherParams {
  const out = { ...a };
  blendParamsInto(out, a, b, smoothstep(t));
  return out;
}
