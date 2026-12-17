import { describe, expect, it } from 'vitest';
import { LOWEST_TIER, QualityGovernor, TIERS } from '../../src/canvas/logic/governor';

function run(g: QualityGovernor, ms: number, frame: number, work: number): number[] {
  const changes: number[] = [];
  for (let t = 0; t < ms; t += frame) {
    const c = g.push(frame, work);
    if (c >= 0) changes.push(c);
  }
  return changes;
}

describe('QualityGovernor', () => {
  it('stays at tier 0 at 60fps', () => {
    const g = new QualityGovernor();
    expect(run(g, 20000, 16.7, 3)).toEqual([]);
    expect(g.tier).toBe(0);
  });

  it('steps down one tier after ~1s of slow frames', () => {
    const g = new QualityGovernor();
    run(g, 700, 22, 10);
    expect(g.tier).toBe(0);
    run(g, 1500, 22, 10);
    expect(g.tier).toBeGreaterThanOrEqual(1);
  });

  it('jumps to the lowest tier when frames exceed the minimum budget', () => {
    const g = new QualityGovernor();
    run(g, 1500, 45, 30);
    expect(g.tier).toBe(LOWEST_TIER);
  });

  it('steps up only after sustained good frames', () => {
    const g = new QualityGovernor({ startTier: 3 });
    run(g, 4000, 16.7, 3);
    expect(g.tier).toBe(3);
    run(g, 4000, 16.7, 3);
    expect(g.tier).toBe(2);
  });

  it('does not step up when JS work is high even if fps is fine', () => {
    const g = new QualityGovernor({ startTier: 2 });
    run(g, 30000, 16.7, 12);
    expect(g.tier).toBe(2);
  });

  it('doubles the wait after a failed step-up (hysteresis)', () => {
    const g = new QualityGovernor({ startTier: 1 });
    expect(run(g, 8000, 16.7, 3)).toEqual([0]);
    run(g, 1500, 25, 12); // fails: steps down again
    expect(g.tier).toBe(1);
    run(g, 8000, 16.7, 3); // 8 s would have sufficed before, now needs 12 s
    expect(g.tier).toBe(1);
    run(g, 8000, 16.7, 3);
    expect(g.tier).toBe(0);
  });

  it('never leaves the tier range and tiers get cheaper', () => {
    const g = new QualityGovernor();
    run(g, 60000, 60, 40);
    expect(g.tier).toBe(LOWEST_TIER);
    for (let i = 1; i < TIERS.length; i++) {
      expect(TIERS[i].particleScale).toBeLessThanOrEqual(TIERS[i - 1].particleScale);
    }
    expect(TIERS[LOWEST_TIER].pixelScale).toBe(6);
    expect(TIERS[0].particleScale * 1400).toBeLessThanOrEqual(1400);
  });
});
