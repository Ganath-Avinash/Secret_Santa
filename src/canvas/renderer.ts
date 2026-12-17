import type { WeatherParams } from '../contracts/weather';
import type { QualityTier } from './logic/governor';
import { AuroraLayer } from './layers/aurora';
import { GroundLayer } from './layers/ground';
import { LightningLayer } from './layers/lightning';
import { SkyLayer } from './layers/sky';
import { SnowLayer } from './layers/snow';
import { StarsLayer } from './layers/stars';
import { StreaksLayer } from './layers/streaks';
import { SunCloudsLayer } from './layers/sunclouds';
import type { Ctx, Frame } from './layers/types';

/** Owns the layers and draws one frame. DOM-bound, no per-frame allocation. */
export class Renderer {
  private ctx: Ctx;
  private sky = new SkyLayer();
  private stars = new StarsLayer();
  private aurora = new AuroraLayer();
  private sunClouds = new SunCloudsLayer();
  private ground = new GroundLayer();
  private snow = new SnowLayer();
  private streaks = new StreaksLayer();
  private lightning = new LightningLayer();
  private f: Frame;
  w = 0;
  h = 0;

  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, tier: QualityTier, p: WeatherParams) {
    this.canvas = canvas;
    const c = canvas.getContext('2d', { alpha: false }) as Ctx;
    this.ctx = c;
    this.f = { w: 1, h: 1, t: 0, dt: 0, p, tier, scrollPx: 0 };
  }

  setTier(tier: QualityTier): void {
    this.f.tier = tier;
  }

  /** Buffer size in low-res pixels. */
  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx.imageSmoothingEnabled = false;
    this.f.w = w;
    this.f.h = h;
    this.sky.resize(w, h);
    this.stars.resize(w, h);
    this.sunClouds.resize(w, h);
    this.ground.resize(w, h);
    this.snow.resize(w, h);
    this.streaks.resize(w, h);
  }

  render(dt: number, t: number, p: WeatherParams, scrollPx: number): void {
    const f = this.f;
    f.dt = dt;
    f.t = t;
    f.p = p;
    f.scrollPx = scrollPx;
    this.snow.update(f);
    this.streaks.update(f);
    this.lightning.update(f);
    this.paint();
  }

  /** One still frame (reduced motion): no simulation step. */
  renderStatic(p: WeatherParams): void {
    const f = this.f;
    f.dt = 0;
    f.t = 3;
    f.p = p;
    f.scrollPx = 0;
    this.snow.snap(f);
    this.paint();
  }

  private paint(): void {
    const ctx = this.ctx;
    const f = this.f;
    this.sky.update(f.p);
    this.sky.draw(ctx);
    this.stars.draw(ctx, f);
    this.aurora.draw(ctx, f);
    this.sunClouds.draw(ctx, f);
    this.ground.draw(ctx, f);
    this.snow.draw(ctx, f);
    this.streaks.draw(ctx, f);
    this.lightning.draw(ctx, f);
    ctx.globalAlpha = 1;
  }
}
