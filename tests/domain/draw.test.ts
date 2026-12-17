import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { runDraw, repairAssignments } from '../../src/domain/draw';
import type { Pair } from '../../src/domain/draw';

const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `u${i}`, name: `P${i}` }));

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const scenario = fc.record({
  n: fc.integer({ min: 4, max: 14 }),
  offSeeds: fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 6 }),
  allowReciprocal: fc.boolean(),
  seed: fc.nat(),
  dropoutSeed: fc.nat(),
});

function build(s: { n: number; offSeeds: Array<[number, number]>; allowReciprocal: boolean }) {
  const members = mk(s.n);
  const offLimits = s.offSeeds
    .map(([a, b]) => [members[a % s.n]!.id, members[b % s.n]!.id] as [string, string])
    .filter(([a, b]) => a !== b);
  return { members, offLimits };
}

function checkRules(pairs: Pair[], ids: string[], off: Array<[string, string]>, allowRecip: boolean) {
  expect(pairs.map((p) => p.giver).sort()).toEqual([...ids].sort());
  expect(pairs.map((p) => p.receiver).sort()).toEqual([...ids].sort());
  const map = new Map(pairs.map((p) => [p.giver, p.receiver]));
  for (const p of pairs) {
    expect(p.giver).not.toBe(p.receiver);
    for (const [a, b] of off) {
      expect(p.giver === a && p.receiver === b).toBe(false);
      expect(p.giver === b && p.receiver === a).toBe(false);
    }
    if (!allowRecip && ids.length >= 3) expect(map.get(p.receiver)).not.toBe(p.giver);
  }
}

describe('runDraw', () => {
  it('produces valid permutations respecting rules (1000 runs)', () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const { members, offLimits } = build(s);
        const out = runDraw({ members, offLimits, allowReciprocal: s.allowReciprocal, random: seeded(s.seed) });
        if (out.ok) checkRules(out.pairs, members.map((m) => m.id), offLimits, s.allowReciprocal);
        else expect(out.reason.length).toBeGreaterThan(0);
      }),
      { numRuns: 1000 },
    );
  });

  it('succeeds whenever few off-limits pairs exist', () => {
    const members = mk(8);
    const out = runDraw({ members, offLimits: [['u0', 'u1'], ['u2', 'u3']], allowReciprocal: false, random: seeded(1) });
    expect(out.ok).toBe(true);
  });

  it('names the blocking person', () => {
    const members = [{ id: 'a', name: 'Priya' }, { id: 'b', name: 'Ben' }, { id: 'c', name: 'Cat' }];
    const out = runDraw({ members, offLimits: [['a', 'b'], ['a', 'c']], allowReciprocal: true });
    expect(out).toMatchObject({ ok: false, reason: 'Priya has no one they are allowed to draw', blocking: 'a' });
  });

  it('reports no valid draw with suggestions', () => {
    // 3 people, no reciprocal: only the two 3-cycles exist; ban one edge in each.
    const members = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }];
    const out = runDraw({ members, offLimits: [['a', 'b']], allowReciprocal: false });
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.reason).toBe('These rules leave no valid draw');
      expect(out.suggestions.length).toBeGreaterThan(0);
    }
  });

  it('draws 30 members in under 3 seconds', () => {
    const members = mk(30);
    const off: Array<[string, string]> = [];
    for (let i = 0; i < 28; i += 2) off.push([`u${i}`, `u${i + 1}`]);
    const t = Date.now();
    const out = runDraw({ members, offLimits: off, allowReciprocal: false });
    expect(Date.now() - t).toBeLessThan(3000);
    expect(out.ok).toBe(true);
  });
});

describe('repairAssignments', () => {
  it('keeps unaffected pairs, never assigns dropout, respects rules (1000 runs)', () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const { members, offLimits } = build(s);
        const draw = runDraw({ members, offLimits, allowReciprocal: s.allowReciprocal, random: seeded(s.seed) });
        fc.pre(draw.ok);
        if (!draw.ok) return;
        const dropout = members[s.dropoutSeed % s.n]!.id;
        const out = repairAssignments({
          pairs: draw.pairs, dropout, members, offLimits, allowReciprocal: s.allowReciprocal, random: seeded(s.seed + 1),
        });
        const remaining = members.map((m) => m.id).filter((i) => i !== dropout);
        if (!out.ok) {
          expect(['GROUP_TOO_SMALL', 'NO_VALID_REPAIR']).toContain(out.reason);
          return;
        }
        checkRules(out.pairs, remaining, offLimits, s.allowReciprocal);
        expect(out.pairs.some((p) => p.giver === dropout || p.receiver === dropout)).toBe(false);
        const before = new Map(draw.pairs.map((p) => [p.giver, p.receiver]));
        const after = new Map(out.pairs.map((p) => [p.giver, p.receiver]));
        const changed = new Set(out.changed);
        for (const id of remaining) {
          if (!changed.has(id)) expect(after.get(id)).toBe(before.get(id));
          else expect(after.get(id)).not.toBe(before.get(id));
        }
        const gGiver = draw.pairs.find((p) => p.receiver === dropout)!.giver;
        expect(changed.has(gGiver)).toBe(true);
      }),
      { numRuns: 1000 },
    );
  });

  it('prefers a small change on a roomy group', () => {
    const members = mk(20);
    const draw = runDraw({ members, offLimits: [], allowReciprocal: true, random: seeded(5) });
    if (!draw.ok) throw new Error('draw failed');
    const out = repairAssignments({ pairs: draw.pairs, dropout: 'u3', members, offLimits: [], allowReciprocal: true, random: seeded(9) });
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.changed.length).toBeLessThanOrEqual(4);
  });

  it('returns GROUP_TOO_SMALL below three remaining', () => {
    const members = mk(3);
    const draw = runDraw({ members, offLimits: [], allowReciprocal: false, random: seeded(2) });
    if (!draw.ok) throw new Error('draw failed');
    expect(repairAssignments({ pairs: draw.pairs, dropout: 'u0', members, offLimits: [], allowReciprocal: false })).toEqual({
      ok: false,
      reason: 'GROUP_TOO_SMALL',
    });
  });
});
