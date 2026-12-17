import { parseRgbInto, rgbCss } from '../logic/color';
import type { WeatherParams } from '../../contracts/weather';
import { makeCanvas, type Ctx } from './types';

const BANDS = 16;
const THRESHOLD = 2;

/** Banded pixel sky, cached offscreen and rebuilt only when colors move. */
export class SkyLayer {
  private cv: HTMLCanvasElement = makeCanvas(1, 1);
  private cx: Ctx = this.cv.getContext('2d') as Ctx;
  private top = new Float32Array(3);
  private bot = new Float32Array(3);
  private lastTop = new Float32Array(3).fill(-99);
  private lastBot = new Float32Array(3).fill(-99);
  private topStr = '';
  private botStr = '';
  private dirty = true;

  resize(w: number, h: number): void {
    this.cv.width = Math.max(1, w);
    this.cv.height = Math.max(1, h);
    this.lastTop.fill(-99);
  }

  update(p: WeatherParams): void {
    if (p.skyTop !== this.topStr) {
      this.topStr = p.skyTop;
      parseRgbInto(p.skyTop, this.top);
    }
    if (p.skyBottom !== this.botStr) {
      this.botStr = p.skyBottom;
      parseRgbInto(p.skyBottom, this.bot);
    }
    let m = 0;
    for (let i = 0; i < 3; i++) {
      const a = Math.abs(this.top[i] - this.lastTop[i]);
      const b = Math.abs(this.bot[i] - this.lastBot[i]);
      if (a > m) m = a;
      if (b > m) m = b;
    }
    if (m > THRESHOLD || this.dirty) this.rebuild();
  }

  private rebuild(): void {
    this.dirty = false;
    this.lastTop.set(this.top);
    this.lastBot.set(this.bot);
    const h = this.cv.height;
    const w = this.cv.width;
    const bh = Math.ceil(h / BANDS);
    for (let i = 0; i < BANDS; i++) {
      const f = i / (BANDS - 1);
      this.cx.fillStyle = rgbCss(
        this.top[0] + (this.bot[0] - this.top[0]) * f,
        this.top[1] + (this.bot[1] - this.top[1]) * f,
        this.top[2] + (this.bot[2] - this.top[2]) * f,
      );
      this.cx.fillRect(0, i * bh, w, bh);
    }
  }

  draw(ctx: Ctx): void {
    ctx.globalAlpha = 1;
    ctx.drawImage(this.cv, 0, 0);
  }
}
