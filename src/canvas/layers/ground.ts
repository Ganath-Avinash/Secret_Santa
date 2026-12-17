import { mulberry32 } from '../logic/color';
import { makeCanvas, type Ctx, type Frame } from './types';

export const PAD = 16;
const NAVY = '#0F1B3D';

function rect(c: Ctx, x: number, y: number, w: number, h: number): void {
  c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function pine(c: Ctx, x: number, base: number, h: number): void {
  rect(c, x, base - 2, 1, 2);
  let w = 1;
  for (let y = base - 2; y > base - h; y -= 2) {
    rect(c, x - w, y - 1, w * 2 + 1, 2);
    if (w < 3) w++;
  }
}

/** 2-layer pixel skyline + snow ground, redrawn only on resize. */
export class GroundLayer {
  private far = makeCanvas(1, 1);
  private near = makeCanvas(1, 1);

  resize(w: number, h: number): void {
    const H = h + PAD;
    this.far.width = w;
    this.far.height = H;
    this.near.width = w;
    this.near.height = H;
    const gh = Math.max(6, Math.round(h * 0.05));
    const ground = H - gh;
    const f = this.far.getContext('2d') as Ctx;
    const n = this.near.getContext('2d') as Ctx;
    f.clearRect(0, 0, w, H);
    n.clearRect(0, 0, w, H);

    // far: taller blocky towers with spires
    let rnd = mulberry32(5);
    f.fillStyle = NAVY;
    for (let x = 0; x < w; ) {
      const bw = 5 + ((rnd() * 9) | 0);
      const bh = 6 + rnd() * h * 0.11;
      rect(f, x, ground - bh, bw, bh + 2);
      if (rnd() < 0.3) rect(f, x + bw / 2, ground - bh - 4, 1, 4);
      x += bw + ((rnd() * 3) | 0);
    }

    // near: houses with stepped roofs, pines, lit windows
    rnd = mulberry32(13);
    for (let x = -4; x < w; ) {
      const r = rnd();
      if (r < 0.4) {
        const th = 7 + rnd() * h * 0.05;
        n.fillStyle = NAVY;
        pine(n, x + 3, ground + 1, th);
        x += 8 + ((rnd() * 5) | 0);
      } else {
        const bw = 9 + ((rnd() * 8) | 0);
        const bh = 6 + ((rnd() * h * 0.035) | 0);
        n.fillStyle = NAVY;
        rect(n, x, ground - bh, bw, bh + 2);
        for (let i = 0; i < bw / 2; i++) rect(n, x + i, ground - bh - 1 - i, bw - i * 2, 1);
        if (rnd() < 0.5) rect(n, x + bw - 3, ground - bh - 5, 2, 4);
        n.fillStyle = '#FFD76A';
        for (let wx = x + 2; wx < x + bw - 2; wx += 4) {
          if (rnd() < 0.6) rect(n, wx, ground - bh + 2, 2, 2);
        }
        x += bw + ((rnd() * 7) | 0);
      }
    }

    // snow ground with stepped edge
    for (let x = 0; x < w; x++) {
      const e = Math.round(Math.sin(x * 0.07) * 1.2 + Math.sin(x * 0.19 + 1) * 0.8);
      n.fillStyle = '#FFFFFF';
      n.fillRect(x, ground - e, 1, gh + e);
      n.fillStyle = '#CFE3F5';
      n.fillRect(x, ground - e + 3, 1, 1);
    }
  }

  draw(ctx: Ctx, f: Frame): void {
    ctx.globalAlpha = 0.35 + 0.4 * f.p.night;
    let pf = 0;
    let pn = 0;
    if (f.tier.parallax) {
      const s = f.scrollPx > 1500 ? 1500 : f.scrollPx;
      pf = Math.min(PAD, (s * 0.004) | 0);
      pn = Math.min(PAD, (s * 0.009) | 0);
    }
    ctx.drawImage(this.far, 0, -pf);
    ctx.globalAlpha = 1;
    ctx.drawImage(this.near, 0, -pn);
  }
}
