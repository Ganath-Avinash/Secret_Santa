import type { WeatherParams } from '../../contracts/weather';
import type { QualityTier } from '../logic/governor';

/** Reused every frame (mutated in place, never reallocated). */
export interface Frame {
  w: number;
  h: number;
  /** seconds since start (frozen in reduced motion) */
  t: number;
  dt: number;
  p: WeatherParams;
  tier: QualityTier;
  scrollPx: number;
}

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
}

export type Ctx = CanvasRenderingContext2D;
