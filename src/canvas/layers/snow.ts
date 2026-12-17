import {
  createSnowPool, rampActive, scatterSnow, targetCount, updateSnow, LAYERS, MAX_PARTICLES,
  type SnowPool,
} from '../logic/pool';
import { makeCanvas, type Ctx, type Frame } from './types';

function makeSprites(): HTMLCanvasElement[] {
  const defs = [
    ['.#.', '###', '.#.'],
    ['#.#', '.#.', '#.#'],
    ['..#..', '.###.', '#####', '.###.', '..#..'],
  ];
  const out: HTMLCanvasElement[] = [];
  for (const rows of defs) {
    const c = makeCanvas(rows[0].length, rows.length);
    const x = c.getContext('2d') as Ctx;
    x.fillStyle = '#FFFFFF';
    for (let r = 0; r < rows.length; r++) {
      for (let q = 0; q < rows[r].length; q++) if (rows[r][q] === '#') x.fillRect(q, r, 1, 1);
    }
    out.push(c);
  }
  return out;
}

const LAYER_ALPHA = [0.55, 0.85, 1] as const;

export class SnowLayer {
  readonly pool: SnowPool = createSnowPool(MAX_PARTICLES);
  private sprites = makeSprites();

  resize(w: number, h: number): void {
    scatterSnow(this.pool, w, h);
  }

  /** Advance simulation (skipped in the static reduced-motion frame). */
  update(f: Frame): void {
    const total = targetCount(f.p.snowDensity, MAX_PARTICLES, f.tier.particleScale);
    rampActive(this.pool, total, f.dt);
    updateSnow(this.pool, f.dt, f.p.wind, f.t, f.w, f.h);
  }

  /** Snap counts to the target (static frame). */
  snap(f: Frame): void {
    const total = targetCount(f.p.snowDensity, MAX_PARTICLES, f.tier.particleScale);
    rampActive(this.pool, total, 1e6);
  }

  draw(ctx: Ctx, f: Frame): void {
    const p = this.pool;
    const vis = 0.55 + 0.45 * f.p.visibility;
    ctx.fillStyle = '#FFFFFF';
    for (let l = 0; l < LAYERS; l++) {
      const s = p.start[l];
      const e = s + Math.floor(p.active[l]);
      if (e <= s) continue;
      ctx.globalAlpha = LAYER_ALPHA[l] * vis;
      if (l < 2) {
        for (let i = s; i < e; i++) ctx.fillRect(p.x[i] | 0, p.y[i] | 0, 1, 1);
      } else {
        for (let i = s; i < e; i++) {
          const k = this.sprites[p.kind[i]];
          ctx.drawImage(k, (p.x[i] | 0) - 1, (p.y[i] | 0) - 1);
        }
      }
    }
  }
}
