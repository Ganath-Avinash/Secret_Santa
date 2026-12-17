import { mulberry32 } from '../logic/color';
import type { Ctx, Frame } from './types';

const MAX_STARS = 140;

export class StarsLayer {
  private x = new Int16Array(MAX_STARS);
  private y = new Int16Array(MAX_STARS);
  private ph = new Float32Array(MAX_STARS);
  private n = 0;

  resize(w: number, h: number): void {
    const rnd = mulberry32(7);
    this.n = Math.min(MAX_STARS, Math.max(30, Math.floor((w * h) / 520)));
    for (let i = 0; i < this.n; i++) {
      this.x[i] = (rnd() * w) | 0;
      this.y[i] = (rnd() * h * 0.62) | 0;
      this.ph[i] = rnd() * 6.28;
    }
  }

  draw(ctx: Ctx, f: Frame): void {
    const night = f.p.night;
    if (night < 0.04) return;
    const t = f.t * 1.3;
    ctx.fillStyle = '#FFFFFF';
    ctx.globalAlpha = night;
    for (let i = 0; i < this.n; i++) {
      if (Math.sin(t + this.ph[i]) > 0.1) ctx.fillRect(this.x[i], this.y[i], 1, 1);
    }
    ctx.globalAlpha = night * 0.45;
    for (let i = 0; i < this.n; i++) {
      if (Math.sin(t + this.ph[i]) <= 0.1) ctx.fillRect(this.x[i], this.y[i], 1, 1);
    }
  }
}
