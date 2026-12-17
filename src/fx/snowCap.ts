import { PERF } from '../contracts/weather';
import {
  CAP_LEVELS, columnDepth, driftAmount, easeStep, extractSkyline, fillBumps, hash01, quantize, stretchKeyword,
} from './logic';

const SCALE = PERF.pixelScale;
/** CSS px of canvas reserved above the heading box for snow to pile into. */
const PAD_CSS = 24;
const MAX_DEPTH = 5;
/** Snow may bury at most this share of the font size, so small headlines stay legible. */
const MAX_DEPTH_EM = 0.24;
const SNOW = '#ffffff';
const SHADOW = '#bfdcf5';
const SEED = 7;

/**
 * Snow cap overlay for one heading. Measures letter shapes once per layout,
 * then redraws only when the eased value crosses a pixel step.
 * No per-frame loop: rAF runs only while easing.
 */
export class SnowCap {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private cols = 0;
  private rows = 0;
  private bands = 0;
  private sky = new Uint16Array(0);
  private bump = new Uint8Array(0);
  private driftX = new Int16Array(0);
  private driftY = new Uint16Array(0);
  private driftR = new Float32Array(0);
  private driftLen = new Uint8Array(0);
  private driftN = 0;
  private maxDepth = MAX_DEPTH;

  private target = 0;
  private shown = 0;
  private drawnKey = -1;
  private raf = 0;
  private last = 0;
  private reduced = false;
  private measureTimer = 0;
  private ro: ResizeObserver | null = null;
  private destroyed = false;

  private host: HTMLElement;

  constructor(host: HTMLElement) {
    this.host = host;
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    const s = this.canvas.style;
    s.position = 'absolute';
    s.left = '0';
    s.top = `${-PAD_CSS}px`;
    s.pointerEvents = 'none';
    s.imageRendering = 'pixelated';
    s.display = 'block';
    host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');

    this.ro = new ResizeObserver(() => this.scheduleMeasure());
    this.ro.observe(host);
    void document.fonts?.ready.then(() => this.scheduleMeasure());
    this.scheduleMeasure();
  }

  setReduced(r: boolean): void {
    this.reduced = r;
    if (r) { this.shown = this.target; this.render(); }
  }

  /** Called from the 4 Hz poll (or the debug hook). Cheap when nothing changed. */
  setTarget(v: number): void {
    if (v === this.target) return;
    this.target = v;
    if (this.reduced) { this.shown = v; this.render(); return; }
    this.startEase();
  }

  /** Jump without easing (used when paused). */
  snap(v: number): void {
    this.target = v;
    this.shown = v;
    this.render();
  }

  destroy(): void {
    this.destroyed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    clearTimeout(this.measureTimer);
    this.ro?.disconnect();
    this.canvas.remove();
  }

  private startEase(): void {
    if (this.raf || this.destroyed) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    this.raf = 0;
    if (this.destroyed) return;
    this.shown = easeStep(this.shown, this.target, now - this.last);
    this.last = now;
    this.render();
    if (this.shown !== this.target) this.raf = requestAnimationFrame(this.tick);
  };

  private scheduleMeasure(): void {
    clearTimeout(this.measureTimer);
    this.measureTimer = window.setTimeout(() => this.measure(), 150);
  }

  /** Render the heading's text offscreen at 1/4 scale and cache per-column skylines. */
  private measure(): void {
    if (this.destroyed || !this.ctx) return;
    const h = this.host;
    const box = h.getBoundingClientRect();
    if (box.width < 4 || box.height < 4) return;
    const cs = getComputedStyle(h);
    this.maxDepth = Math.max(1, Math.min(MAX_DEPTH, Math.floor((parseFloat(cs.fontSize) * MAX_DEPTH_EM) / SCALE)));
    const cols = Math.ceil(box.width / SCALE);
    const rows = Math.ceil((box.height + PAD_CSS) / SCALE);

    const off = document.createElement('canvas');
    off.width = cols;
    off.height = rows;
    const octx = off.getContext('2d', { willReadFrequently: true });
    if (!octx) return;
    octx.setTransform(1 / SCALE, 0, 0, 1 / SCALE, 0, 0);
    octx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    octx.fontStretch = stretchKeyword(parseFloat(cs.fontStretch) || 100);
    octx.textBaseline = 'alphabetic';
    octx.fillStyle = '#000';
    const upper = cs.textTransform === 'uppercase';

    // Per-character placement from layout so kerning, wrapping and <br> are exact.
    const lineTops: number[] = [];
    const range = document.createRange();
    const walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.nodeValue ?? '';
      for (let i = 0; i < text.length; i++) {
        if (text[i] === ' ' || text[i] === '\n') continue;
        range.setStart(n, i);
        range.setEnd(n, i + 1);
        const r = range.getClientRects()[0];
        if (!r) continue;
        const ch = upper ? text[i].toUpperCase() : text[i];
        const m = octx.measureText(ch);
        const x = r.left - box.left;
        const top = r.top - box.top + PAD_CSS;
        octx.fillText(ch, x, top + m.fontBoundingBoxAscent);
        let seen = false;
        for (let k = 0; k < lineTops.length; k++) if (Math.abs(lineTops[k] - top) < 4) seen = true;
        if (!seen) lineTops.push(top);
      }
    }
    if (!lineTops.length) return;
    lineTops.sort((a, b) => a - b);

    // Band i starts just above its line's top so snow can pile into the gap between lines.
    const bounds = new Array<number>(lineTops.length + 1);
    bounds[0] = 0;
    for (let i = 1; i < lineTops.length; i++) bounds[i] = lineTops[i] / SCALE - 1;
    bounds[lineTops.length] = rows;

    const img = octx.getImageData(0, 0, cols, rows);
    this.cols = cols;
    this.rows = rows;
    this.bands = lineTops.length;
    this.sky = new Uint16Array(this.bands * cols);
    extractSkyline(img, bounds, this.sky);
    this.bump = new Uint8Array(cols);
    fillBumps(this.bump, SEED);
    this.buildDrifts();

    const c = this.canvas;
    c.width = cols;
    c.height = rows;
    c.style.width = `${cols * SCALE}px`;
    c.style.height = `${rows * SCALE}px`;
    this.drawnKey = -1;
    this.render();
  }

  /** Candidate drift pixels hang off outer letter edges (a column with ink beside a column without). */
  private buildDrifts(): void {
    const { cols, bands, sky } = this;
    const cap = bands * cols;
    const xs = new Int16Array(cap);
    const ys = new Uint16Array(cap);
    const th = new Float32Array(cap);
    const ln = new Uint8Array(cap);
    let n = 0;
    for (let b = 0; b < bands; b++) {
      for (let x = 0; x < cols; x++) {
        const t = sky[b * cols + x];
        if (!t) continue;
        const l = x > 0 ? sky[b * cols + x - 1] : 0;
        const r = x < cols - 1 ? sky[b * cols + x + 1] : 0;
        if (l && r) continue;
        const u = hash01(b * 4099 + x, SEED + 1);
        if (u > 0.5) continue;
        xs[n] = l ? x + 1 : x - 1;
        ys[n] = t; // one row below the top pixel
        th[n] = u * 2; // 0..1: reveal threshold
        ln[n] = 1 + Math.floor(hash01(x, SEED + 2) * 3);
        n++;
      }
    }
    this.driftX = xs; this.driftY = ys; this.driftR = th; this.driftLen = ln; this.driftN = n;
  }

  /** Allocation free redraw of the cap at the current displayed value. */
  private render(): void {
    const ctx = this.ctx;
    if (!ctx || !this.cols) return;
    const key = quantize(this.shown, CAP_LEVELS);
    if (key === this.drawnKey) return;
    this.drawnKey = key;
    const cap = key / CAP_LEVELS;
    const { cols, bands, sky, bump } = this;
    ctx.clearRect(0, 0, cols, this.rows);
    if (key === 0) return;

    // Light-blue shadow row under the snow, on the letter.
    ctx.fillStyle = SHADOW;
    for (let b = 0; b < bands; b++) {
      for (let x = 0; x < cols; x++) {
        const t = sky[b * cols + x];
        if (t && columnDepth(cap, this.maxDepth, bump[x])) ctx.fillRect(x, t, 1, 1);
      }
    }
    ctx.fillStyle = SNOW;
    for (let b = 0; b < bands; b++) {
      for (let x = 0; x < cols; x++) {
        const t = sky[b * cols + x];
        if (!t) continue;
        const d = columnDepth(cap, this.maxDepth, bump[x]);
        if (d) ctx.fillRect(x, t - d, 1, d); // rows t-d .. t-1 above, covering the letter's top pixel row
      }
    }
    const drift = driftAmount(cap);
    if (drift > 0) {
      for (let i = 0; i < this.driftN; i++) {
        if (this.driftR[i] <= drift) ctx.fillRect(this.driftX[i], this.driftY[i], 1, this.driftLen[i]);
      }
    }
  }
}
