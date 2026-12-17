import type { Ctx, Frame } from './types';

const GREEN = '#3DF5A0';
const VIOLET = '#8B6CFF';
const RIBBON_COLORS = [GREEN, VIOLET, GREEN] as const;
const BAND_ALPHA = [0.5, 0.26, 0.1] as const;

/** Sine ribbons drawn as 3 stacked alpha bands per column, batched by band. */
export class AuroraLayer {
  draw(ctx: Ctx, f: Frame): void {
    const a = f.p.aurora;
    if (a < 0.02) return;
    const { w, h, t } = f;
    const step = f.tier.auroraStep;
    const ribbons = f.tier.auroraRibbons;
    for (let r = 0; r < ribbons; r++) {
      ctx.fillStyle = RIBBON_COLORS[r];
      const base = h * (0.2 + 0.09 * r);
      const amp = h * 0.06;
      const rh = h * 0.1;
      const sp = 0.25 + 0.1 * r;
      for (let b = 0; b < 3; b++) {
        ctx.globalAlpha = a * BAND_ALPHA[b];
        const off = b * rh * 0.45;
        for (let x = 0; x < w; x += step) {
          const ph = x * 0.021 + t * sp + r * 2.1;
          const y = base + Math.sin(ph) * amp + Math.sin(ph * 2.3 + r) * amp * 0.4;
          const th = rh * (0.7 + 0.3 * Math.sin(x * 0.043 + t * 0.4 + r));
          ctx.fillRect(x, ((y + off) / 2 | 0) * 2, step, ((th * 0.45) / 2 | 0) * 2 + 2);
        }
      }
    }
  }
}
