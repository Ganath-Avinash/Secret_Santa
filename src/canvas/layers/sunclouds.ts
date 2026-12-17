import { mulberry32 } from '../logic/color';
import { makeCanvas, type Ctx, type Frame } from './types';

const MAX_CLOUDS = 5;

function discSprite(): HTMLCanvasElement {
  const r = 9;
  const s = r * 2 + 5;
  const c = makeCanvas(s, s);
  const x = c.getContext('2d') as Ctx;
  const m = s / 2;
  for (let py = 0; py < s; py++) {
    for (let px = 0; px < s; px++) {
      const d = Math.hypot(px + 0.5 - m, py + 0.5 - m);
      if (d <= r) x.fillStyle = '#FFE9A8';
      else if (d <= r + 1.5) x.fillStyle = '#FFD76A';
      else if (d <= r + 2.5 && ((px + py) & 1) === 0) x.fillStyle = 'rgba(255,233,168,0.55)';
      else continue;
      x.fillRect(px, py, 1, 1);
    }
  }
  return c;
}

function cloudSprite(w: number, seed: number): HTMLCanvasElement {
  const h = 11;
  const c = makeCanvas(w, h);
  const x = c.getContext('2d') as Ctx;
  const rnd = mulberry32(seed);
  // stacked bumps, flat bottom, one shaded row
  for (let col = 0; col < w; col++) {
    const k = Math.sin((col / w) * Math.PI);
    const top = Math.round(h - 3 - k * (4 + rnd() * 2.5));
    x.fillStyle = '#FFFFFF';
    x.fillRect(col, top, 1, h - 2 - top);
    x.fillStyle = '#D6E6F5';
    x.fillRect(col, h - 3, 1, 2);
  }
  return c;
}

export class SunCloudsLayer {
  private sun = discSprite();
  private sprites = [cloudSprite(30, 11), cloudSprite(44, 23), cloudSprite(24, 37)];
  private cx = new Float32Array(MAX_CLOUDS);
  private cy = new Float32Array(MAX_CLOUDS);
  private cs = new Float32Array(MAX_CLOUDS);
  private ck = new Uint8Array(MAX_CLOUDS);
  private w = 1;

  resize(w: number, h: number): void {
    this.w = w;
    const rnd = mulberry32(99);
    for (let i = 0; i < MAX_CLOUDS; i++) {
      this.cx[i] = rnd() * (w + 60) - 30;
      this.cy[i] = h * (0.1 + 0.32 * rnd());
      this.cs[i] = 1.2 + rnd() * 2.2;
      this.ck[i] = i % 3;
    }
  }

  draw(ctx: Ctx, f: Frame): void {
    const { p, w, h, dt } = f;
    if (p.sun > 0.02) {
      const a = p.sun * 3;
      ctx.globalAlpha = a > 1 ? 1 : a;
      const sy = h * 0.6 - p.sun * h * 0.36;
      ctx.drawImage(this.sun, (w * 0.78) | 0, sy | 0);
    }
    const n = f.tier.clouds;
    if (n === 0) return;
    const overcast = 1 - p.visibility;
    const base = (0.55 + 0.45 * overcast) * (1 - 0.55 * p.night);
    ctx.globalAlpha = base > 1 ? 1 : base;
    const windMove = 1 + p.wind * 6;
    for (let i = 0; i < n; i++) {
      let x = this.cx[i] + this.cs[i] * (windMove + 2) * dt;
      if (x > this.w + 4) x = -50;
      else if (x < -52) x = this.w + 2;
      this.cx[i] = x;
      ctx.drawImage(this.sprites[this.ck[i]], x | 0, this.cy[i] | 0);
    }
  }
}
