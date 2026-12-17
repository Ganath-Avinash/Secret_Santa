/**
 * FROZEN CONTRACT. Created in Phase 0. Do not edit without approval:
 * every phase compiles against these types.
 */
export type WeatherId =
  | 'clear'
  | 'flurry'
  | 'snowfall'
  | 'blizzard'
  | 'thundersnow'
  | 'aurora'
  | 'sunrise';

export const WEATHER_IDS: readonly WeatherId[] = [
  'clear', 'flurry', 'snowfall', 'blizzard', 'thundersnow', 'aurora', 'sunrise',
];

/** Continuously blended values. Colors are "r g b" channel strings. */
export interface WeatherParams {
  id: WeatherId;
  snowDensity: number; // 0..1
  wind: number;        // -1..1
  visibility: number;  // 0..1
  skyTop: string;
  skyBottom: string;
  night: number;       // 0 day .. 1 night
  aurora: number;      // 0..1
  lightning: number;   // 0..1 chance scale
  sun: number;         // 0..1
  capHeight: number;   // 0..1 headline snow accumulation
}

export interface WeatherApi {
  current: WeatherParams;
  target: WeatherId;
  auto: boolean;
  paused: boolean;
  secondsToNext: number;
  setWeather(id: WeatherId): void;
  setAuto(on: boolean): void;
  setPaused(p: boolean): void;
}

/** Perf budget shared by all phases. */
export const PERF = {
  targetFps: 60,
  floorFps: 25,
  /** ms per frame above which the canvas governor lowers quality */
  degradeFrameMs: 18,
  /** ms per frame at which it drops to the lowest tier (stays above 25fps = 40ms) */
  minimumFrameMs: 33,
  pixelScale: 4,
  maxDpr: 1.5,
} as const;
