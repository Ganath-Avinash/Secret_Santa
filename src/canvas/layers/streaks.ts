import { createStreakPool, scatterStreaks, updateStreaks, MAX_STREAKS, type StreakPool } from '../logic/pool';
import type { Ctx, Frame } from './types';

export class StreaksLayer {
  private pool: StreakPool = createStreakPool(MAX_STREAKS);
  private count = 0;

  resize(w: number, h: number): void {
    scatterStreaks(this.pool, w, h);
  }

  private compute(f: Frame): void {
    const d = f.p.snowDensity;
    const aw = f.p.wind < 0 ? -f.p.wind : f.p.wind;
    let k = (d - 0.55) / 0.45;
    k = k < 0 ? 0 : k > 1 ? 1 : k;
    const wi = 0.35 + 0.65 * (aw * 1.2 > 1 ? 1 : aw * 1.2);
    this.count = Math.floor(MAX_STREAKS * f.tier.streaks * k * wi);
  }

  update(f: Frame): void {
    this.compute(f);
    updateStreaks(this.pool, f.dt, f.p.wind, this.count, f.w, f.h);
  }

  draw(ctx: Ctx, f: Frame): void {
    if (f.dt === 0) this.compute(f);
    const p = this.pool;
    if (this.count > 0) {
      ctx.fillStyle = '#FFFFFF';
      ctx.globalAlpha = 0.4;
      for (let i = 0; i < this.count; i++) ctx.fillRect(p.x[i] | 0, p.y[i] | 0, p.len[i] | 0, 1);
    }
    // visibility haze: pale by day, dark blue by night
    const hz = (1 - f.p.visibility) * 0.5;
    if (hz > 0.01) {
      const n = f.p.night;
      if (n < 0.98) {
        ctx.globalAlpha = hz * (1 - n);
        ctx.fillStyle = '#E8F0F8';
        ctx.fillRect(0, 0, f.w, f.h);
      }
      if (n > 0.02) {
        ctx.globalAlpha = hz * n;
        ctx.fillStyle = '#2A3768';
        ctx.fillRect(0, 0, f.w, f.h);
      }
    }
  }
}
