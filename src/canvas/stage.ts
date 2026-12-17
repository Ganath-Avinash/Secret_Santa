import { PERF } from '../contracts/weather';
import { getParams } from '../weather';
import { QualityGovernor, TIERS } from './logic/governor';
import { Renderer } from './renderer';

/** DOM controller: one rAF loop, observers, governor. Not a React component. */
export class StageController {
  private renderer: Renderer;
  private gov: QualityGovernor;
  private raf = 0;
  private last = 0;
  private t = 0;
  private hidden = false;
  private inView = true;
  private paused = false;
  private reduced = false;
  private destroyed = false;
  private resizeTimer = 0;
  private staticTimer = 0;
  private io: IntersectionObserver | null = null;
  private ro: ResizeObserver | null = null;
  private mq: MediaQueryList | null = null;
  /** exposed for tests and QA overlays */
  stats = { avgFrameMs: 0, tier: 0, particles: 0 };

  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, wrap: HTMLElement) {
    this.canvas = canvas;
    const nav = navigator as Navigator & { deviceMemory?: number };
    const weak = (nav.hardwareConcurrency || 8) <= 4 || (nav.deviceMemory || 8) <= 4;
    this.gov = new QualityGovernor({ startTier: weak ? 1 : 0 });
    this.renderer = new Renderer(canvas, TIERS[this.gov.tier], getParams());
    this.stats.tier = this.gov.tier;
    this.hidden = document.hidden;
    this.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reduced = this.mq.matches;
    this.applySize();

    document.addEventListener('visibilitychange', this.onVis);
    this.mq.addEventListener('change', this.onMotion);
    if (typeof IntersectionObserver !== 'undefined') {
      this.io = new IntersectionObserver(this.onIntersect);
      this.io.observe(wrap);
    }
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(this.onResize);
      this.ro.observe(canvas);
    }
    this.sync();
  }

  setPaused(p: boolean): void {
    this.paused = p;
    this.sync();
  }

  /** Call when the weather id changes (matters for reduced motion and while paused: the loop is stopped). */
  notifyWeather(): void {
    if (!this.reduced && !this.paused) return;
    this.drawStatic();
    window.clearTimeout(this.staticTimer);
    // colors blend for a few seconds, repaint once after they settle
    this.staticTimer = window.setTimeout(() => this.drawStatic(), 4600);
  }

  destroy(): void {
    this.destroyed = true;
    this.stopLoop();
    window.clearTimeout(this.resizeTimer);
    window.clearTimeout(this.staticTimer);
    document.removeEventListener('visibilitychange', this.onVis);
    this.mq?.removeEventListener('change', this.onMotion);
    this.io?.disconnect();
    this.ro?.disconnect();
  }

  private scale(): number {
    return TIERS[this.gov.tier].pixelScale || PERF.pixelScale;
  }

  private applySize(): void {
    const s = this.scale();
    const cw = this.canvas.clientWidth || window.innerWidth;
    const ch = this.canvas.clientHeight || window.innerHeight;
    this.renderer.resize(Math.max(8, Math.ceil(cw / s)), Math.max(8, Math.ceil(ch / s)));
    if (this.reduced) this.drawStatic();
  }

  private drawStatic(): void {
    if (this.destroyed) return;
    const p = getParams();
    this.renderer.renderStatic(p);
  }

  private onVis = (): void => {
    this.hidden = document.hidden;
    this.sync();
  };
  private onIntersect = (e: IntersectionObserverEntry[]): void => {
    this.inView = e[e.length - 1].isIntersecting;
    this.sync();
  };
  private onMotion = (): void => {
    this.reduced = !!this.mq?.matches;
    if (this.reduced) this.drawStatic();
    this.sync();
  };
  private onResize = (): void => {
    window.clearTimeout(this.resizeTimer);
    this.resizeTimer = window.setTimeout(() => {
      if (!this.destroyed) this.applySize();
    }, 120);
  };

  private shouldRun(): boolean {
    return !this.destroyed && !this.hidden && this.inView && !this.paused && !this.reduced;
  }

  private sync(): void {
    if (this.shouldRun()) {
      if (!this.raf) {
        this.last = 0;
        this.raf = requestAnimationFrame(this.frame);
      }
    } else this.stopLoop();
  }

  private stopLoop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private frame = (now: number): void => {
    this.raf = 0;
    if (!this.shouldRun()) return;
    this.raf = requestAnimationFrame(this.frame);
    let ms = this.last ? now - this.last : 16.7;
    this.last = now;
    const valid = ms > 0 && ms < 250;
    if (!valid) ms = 16.7;
    const dt = (ms > 50 ? 50 : ms) / 1000;
    this.t += dt;
    const w0 = performance.now();
    this.renderer.render(dt, this.t, getParams(), window.scrollY);
    const work = performance.now() - w0;
    if (!valid) return;
    const before = this.gov.tier;
    const changed = this.gov.push(ms, work);
    this.stats.avgFrameMs = this.gov.averageFrameMs;
    if (changed >= 0) {
      this.stats.tier = changed;
      this.renderer.setTier(TIERS[changed]);
      if (TIERS[changed].pixelScale !== TIERS[before].pixelScale) this.applySize();
    }
  };
}

