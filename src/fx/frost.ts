import { PERF } from '../contracts/weather';
import { frostIntensity, hash01, regrowAlpha } from './logic';

const SCALE = PERF.pixelScale;
const MAX_SIDE_CSS = 96;
const TOP_CSS = 24;
const BOTTOM_CSS = 48;
const WIPE_R = 3; // low-res pixels
const SEED = 31;
const REGROW_MS = 8000;

/**
 * Frost vignette over the hero edges. Sits behind page content (z-index -1) so it can
 * never lower text contrast, and its side bands stop at the content's left edge.
 * One static pattern canvas + one low-res wipe mask; opacity is the only animated property.
 */
export class Frost {
  private view: HTMLCanvasElement;
  private vctx: CanvasRenderingContext2D | null;
  private pattern: HTMLCanvasElement;
  private mask: HTMLCanvasElement;
  private mctx: CanvasRenderingContext2D | null;
  private w = 0;
  private h = 0;
  private opacity = 0;
  private reduced = false;
  private dirtyUntil = 0; // ms timestamp until which regrowth ticks keep running
  private pendingX = 0;
  private pendingY = 0;
  private lastX = -1;
  private lastY = -1;
  private hasMove = false;
  private raf = 0;
  private listening = false;
  private ro: ResizeObserver;
  private timer = 0;
  private destroyed = false;

  private section: HTMLElement;
  private content: HTMLElement | null;

  constructor(section: HTMLElement, content: HTMLElement | null) {
    this.section = section;
    this.content = content;
    this.view = document.createElement('canvas');
    this.view.setAttribute('aria-hidden', 'true');
    const s = this.view.style;
    s.position = 'absolute';
    s.inset = '0';
    s.width = '100%';
    s.height = '100%';
    s.zIndex = '-1';
    s.pointerEvents = 'none';
    s.imageRendering = 'pixelated';
    s.opacity = '0';
    s.transition = 'opacity 1.6s linear';
    section.appendChild(this.view);
    this.vctx = this.view.getContext('2d');
    this.pattern = document.createElement('canvas');
    this.mask = document.createElement('canvas');
    this.mctx = this.mask.getContext('2d');
    this.ro = new ResizeObserver(() => {
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.build(), 150);
    });
    this.ro.observe(section);
    this.build();
  }

  setReduced(r: boolean): void {
    this.reduced = r;
    if (r) this.detach();
  }

  get active(): boolean { return this.opacity > 0.05; }
  get regrowing(): boolean { return performance.now() < this.dirtyUntil; }

  /** Opacity target; the CSS transition animates it on the compositor. */
  setOpacity(v: number): void {
    if (Math.abs(v - this.opacity) < 0.01) return;
    this.opacity = v;
    this.view.style.opacity = v.toFixed(2);
    if (this.active && !this.reduced) this.attach(); else this.detach();
  }

  /** 4 Hz tick: regrow the wiped areas. No-op unless something was wiped recently. */
  regrow(nowMs: number, dtMs: number): void {
    if (nowMs >= this.dirtyUntil || !this.mctx) return;
    const m = this.mctx;
    m.globalCompositeOperation = 'source-over';
    m.fillStyle = `rgba(255,255,255,${regrowAlpha(dtMs, REGROW_MS).toFixed(3)})`;
    m.fillRect(0, 0, this.w, this.h);
    this.compose();
  }

  destroy(): void {
    this.destroyed = true;
    this.detach();
    if (this.raf) cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    this.ro.disconnect();
    this.view.remove();
  }

  private attach(): void {
    if (this.listening) return;
    this.listening = true;
    window.addEventListener('pointermove', this.onMove, { passive: true });
  }

  private detach(): void {
    if (!this.listening) return;
    this.listening = false;
    window.removeEventListener('pointermove', this.onMove);
  }

  private onMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    this.pendingX = e.clientX;
    this.pendingY = e.clientY;
    this.hasMove = true;
    if (!this.raf) this.raf = requestAnimationFrame(this.flush);
  };

  private flush = (): void => {
    this.raf = 0;
    if (!this.hasMove || this.destroyed || !this.mctx) return;
    this.hasMove = false;
    const r = this.section.getBoundingClientRect();
    const x = Math.floor((this.pendingX - r.left) / SCALE);
    const y = Math.floor((this.pendingY - r.top) / SCALE);
    if (x < -WIPE_R || y < -WIPE_R || x > this.w + WIPE_R || y > this.h + WIPE_R) { this.lastX = -1; return; }
    const m = this.mctx;
    m.globalCompositeOperation = 'destination-out';
    m.fillStyle = '#000';
    const steps = this.lastX < 0 ? 1 : Math.max(1, Math.ceil(Math.hypot(x - this.lastX, y - this.lastY) / 2));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const cx = this.lastX < 0 ? x : Math.round(this.lastX + (x - this.lastX) * t);
      const cy = this.lastX < 0 ? y : Math.round(this.lastY + (y - this.lastY) * t);
      for (let dy = -WIPE_R; dy <= WIPE_R; dy++) {
        const half = Math.floor(Math.sqrt(WIPE_R * WIPE_R + 1 - dy * dy));
        m.fillRect(cx - half, cy + dy, 2 * half + 1, 1);
      }
    }
    this.lastX = x;
    this.lastY = y;
    this.dirtyUntil = performance.now() + REGROW_MS + 1500;
    this.compose();
  };

  /** view = pattern masked by the wipe mask. Tiny canvases, only on wipe and regrow ticks. */
  private compose(): void {
    const v = this.vctx;
    if (!v || !this.w) return;
    v.globalCompositeOperation = 'copy';
    v.drawImage(this.pattern, 0, 0);
    v.globalCompositeOperation = 'destination-in';
    v.drawImage(this.mask, 0, 0);
  }

  /** Pre-render the static pixel pattern. Runs on mount and on debounced resize only. */
  private build(): void {
    if (this.destroyed) return;
    const sr = this.section.getBoundingClientRect();
    const w = Math.ceil(sr.width / SCALE);
    const h = Math.ceil(sr.height / SCALE);
    if (w < 4 || h < 4) return;
    this.w = w; this.h = h;
    for (const c of [this.view, this.pattern, this.mask]) { c.width = w; c.height = h; }

    // Side bands stop short of the content's left edge so frost never sits near text.
    const contentLeft = this.content ? this.content.getBoundingClientRect().left - sr.left : MAX_SIDE_CSS;
    const sideCss = Math.max(0, Math.min(MAX_SIDE_CSS, contentLeft - 8));
    const side = Math.floor(sideCss / SCALE);
    const top = Math.floor(TOP_CSS / SCALE);
    const bottom = Math.floor(BOTTOM_CSS / SCALE);

    const pctx = this.pattern.getContext('2d');
    if (!pctx) return;
    const img = pctx.createImageData(w, h);
    const d = img.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const k = frostIntensity(x, y, w, h, side, top, bottom);
        if (k <= 0) continue;
        const n = hash01(y * 8191 + x, SEED);
        if (n > k * k * 1.15) continue;
        // Vertical-ish ice streaks: bias brightness by column hash.
        const bright = hash01(x, SEED + 5) > 0.5;
        const i = (y * w + x) * 4;
        d[i] = bright ? 255 : 214;
        d[i + 1] = bright ? 255 : 236;
        d[i + 2] = 255;
        d[i + 3] = Math.round(255 * (0.45 + 0.5 * k));
      }
    }
    pctx.putImageData(img, 0, 0);
    this.mctx?.clearRect(0, 0, w, h);
    if (this.mctx) { this.mctx.fillStyle = '#fff'; this.mctx.fillRect(0, 0, w, h); }
    this.compose();
  }
}
