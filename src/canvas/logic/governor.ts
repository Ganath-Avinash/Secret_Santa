import { PERF } from '../../contracts/weather';

export interface QualityTier {
  pixelScale: number;
  /** multiplier on the 1400 particle cap */
  particleScale: number;
  auroraRibbons: number;
  /** aurora column step in buffer pixels (higher = cheaper) */
  auroraStep: number;
  parallax: boolean;
  clouds: number;
  /** multiplier on blizzard streak count */
  streaks: number;
}

export const TIERS: readonly QualityTier[] = [
  { pixelScale: PERF.pixelScale, particleScale: 1, auroraRibbons: 3, auroraStep: 2, parallax: true, clouds: 5, streaks: 1 },
  { pixelScale: PERF.pixelScale, particleScale: 0.65, auroraRibbons: 3, auroraStep: 2, parallax: true, clouds: 5, streaks: 1 },
  { pixelScale: PERF.pixelScale, particleScale: 0.45, auroraRibbons: 2, auroraStep: 4, parallax: true, clouds: 4, streaks: 0.7 },
  { pixelScale: PERF.pixelScale, particleScale: 0.3, auroraRibbons: 1, auroraStep: 4, parallax: false, clouds: 2, streaks: 0.5 },
  { pixelScale: 6, particleScale: 0.2, auroraRibbons: 1, auroraStep: 6, parallax: false, clouds: 0, streaks: 0.3 },
];
export const LOWEST_TIER = TIERS.length - 1;

export interface GovernorOptions {
  degradeMs: number;
  minimumMs: number;
  /** average must exceed degradeMs this long before stepping down one tier */
  downAfterMs: number;
  /** average above minimumMs this long jumps straight to the lowest tier */
  panicAfterMs: number;
  /** good performance this long before stepping up (doubles per failed step-up) */
  upAfterMs: number;
  maxUpAfterMs: number;
  /** JS work per frame must average below this to step up */
  upWorkMs: number;
  windowFrames: number;
  minSamples: number;
  startTier: number;
}

export const DEFAULT_GOVERNOR: GovernorOptions = {
  degradeMs: PERF.degradeFrameMs,
  minimumMs: PERF.minimumFrameMs,
  downAfterMs: 1000,
  panicAfterMs: 500,
  upAfterMs: 6000,
  maxUpAfterMs: 48000,
  upWorkMs: 5,
  windowFrames: 30,
  minSamples: 10,
  startTier: 0,
};

/**
 * Pure quality governor. Feed it one (frame interval, JS work) pair per frame;
 * it returns the new tier index when the tier changed, otherwise -1.
 * Time is the sum of frame intervals, so it is deterministic and DOM free.
 */
export class QualityGovernor {
  tier: number;
  private readonly o: GovernorOptions;
  private readonly frames: Float32Array;
  private readonly work: Float32Array;
  private n = 0;
  private head = 0;
  private sumF = 0;
  private sumW = 0;
  private badMs = 0;
  private panicMs = 0;
  private goodMs = 0;
  private upNeed: number;
  private lastUpAt = -1;
  private clock = 0;
  private recentUp = false;

  constructor(opts: Partial<GovernorOptions> = {}) {
    this.o = { ...DEFAULT_GOVERNOR, ...opts };
    this.tier = Math.max(0, Math.min(LOWEST_TIER, this.o.startTier));
    this.frames = new Float32Array(this.o.windowFrames);
    this.work = new Float32Array(this.o.windowFrames);
    this.upNeed = this.o.upAfterMs;
  }

  get averageFrameMs(): number {
    return this.n > 0 ? this.sumF / this.n : 0;
  }
  get averageWorkMs(): number {
    return this.n > 0 ? this.sumW / this.n : 0;
  }

  reset(): void {
    this.n = 0;
    this.head = 0;
    this.sumF = 0;
    this.sumW = 0;
    this.badMs = 0;
    this.panicMs = 0;
    this.goodMs = 0;
  }

  push(frameMs: number, workMs: number): number {
    const len = this.frames.length;
    if (this.n === len) {
      this.sumF -= this.frames[this.head];
      this.sumW -= this.work[this.head];
    } else {
      this.n++;
    }
    this.frames[this.head] = frameMs;
    this.work[this.head] = workMs;
    this.sumF += frameMs;
    this.sumW += workMs;
    this.head = (this.head + 1) % len;
    this.clock += frameMs;
    if (this.n < this.o.minSamples) return -1;

    const avg = this.sumF / this.n;
    if (avg > this.o.minimumMs) this.panicMs += frameMs;
    else this.panicMs = 0;
    if (avg > this.o.degradeMs) {
      this.badMs += frameMs;
      this.goodMs = 0;
    } else {
      this.badMs = 0;
      if (this.sumW / this.n <= this.o.upWorkMs) this.goodMs += frameMs;
      else this.goodMs = 0;
    }

    if (this.tier < LOWEST_TIER) {
      if (this.panicMs >= this.o.panicAfterMs) return this.setTier(LOWEST_TIER, false);
      if (this.badMs >= this.o.downAfterMs) return this.setTier(this.tier + 1, false);
    }
    if (this.tier > 0 && this.goodMs >= this.upNeed) return this.setTier(this.tier - 1, true);
    return -1;
  }

  private setTier(t: number, up: boolean): number {
    if (up) {
      this.lastUpAt = this.clock;
      this.recentUp = true;
    } else if (this.recentUp && this.clock - this.lastUpAt < 15000) {
      // stepping up failed shortly after: wait twice as long next time
      this.upNeed = Math.min(this.o.maxUpAfterMs, this.upNeed * 2);
      this.recentUp = false;
    } else {
      this.recentUp = false;
    }
    this.tier = t;
    this.reset();
    return t;
  }
}
