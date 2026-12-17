/**
 * Photosensitivity-safe lightning envelope. At most one flash per ~1 s
 * (hard limit well under 3/s), soft attack, slow decay, rare.
 * Output 0..1 is multiplied by a small alpha at draw time.
 */
export const LIGHTNING_MAX_ALPHA = 0.2;
const ATTACK_S = 0.08;
const DECAY_S = 0.45;
const MIN_GAP_S = 0.5;

export class LightningScheduler {
  level = 0;
  private phase: 0 | 1 | 2 = 0; // idle, attack, decay
  private timer: number;
  private peak = 0;
  private pulsesLeft = 0;

  constructor(initialDelay = 6) {
    this.timer = initialDelay;
  }

  update(dt: number, lightning: number, rand: () => number): number {
    if (this.phase === 0) {
      if (lightning < 0.05) {
        this.level = 0;
        return 0;
      }
      this.timer -= dt;
      if (this.timer <= 0) {
        this.phase = 1;
        this.peak = 0.5 + 0.5 * rand();
        if (this.pulsesLeft === 0) this.pulsesLeft = rand() < 0.35 ? 2 : 1;
      }
      return 0;
    }
    if (this.phase === 1) {
      this.level += dt / ATTACK_S;
      if (this.level >= this.peak) {
        this.level = this.peak;
        this.phase = 2;
      }
    } else {
      this.level -= (dt / DECAY_S) * this.peak;
      if (this.level <= 0) {
        this.level = 0;
        this.phase = 0;
        this.pulsesLeft--;
        if (this.pulsesLeft > 0) this.timer = MIN_GAP_S + rand() * 0.3;
        else this.timer = (7 + rand() * 9) / Math.max(0.3, lightning);
      }
    }
    return this.level;
  }
}
