import { LIGHTNING_MAX_ALPHA, LightningScheduler } from '../logic/lightning';
import type { Ctx, Frame } from './types';

export class LightningLayer {
  private s = new LightningScheduler();

  update(f: Frame): void {
    this.s.update(f.dt, f.p.lightning, Math.random);
  }

  draw(ctx: Ctx, f: Frame): void {
    const l = this.s.level;
    if (l <= 0.005) return;
    ctx.globalAlpha = l * LIGHTNING_MAX_ALPHA;
    ctx.fillStyle = '#DCE6FF';
    ctx.fillRect(0, 0, f.w, f.h);
  }
}
