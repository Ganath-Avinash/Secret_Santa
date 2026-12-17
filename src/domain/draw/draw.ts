import type { DrawInput, DrawOutcome, Pair } from './index';
import type { UserId } from '../types';

export const STEP_CAP = 100_000;
export const MAX_ATTEMPTS = 20;

type Rng = () => number;

export function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export function offLimitsSet(pairs: Array<[UserId, UserId]>): Set<string> {
  const s = new Set<string>();
  for (const [a, b] of pairs) {
    s.add(`${a}\u0000${b}`);
    s.add(`${b}\u0000${a}`);
  }
  return s;
}

export function isForbidden(off: Set<string>, giver: UserId, receiver: UserId): boolean {
  return giver === receiver || off.has(`${giver}\u0000${receiver}`);
}

export type SolveStatus = 'ok' | 'none' | 'capped';

export interface SolveArgs {
  givers: UserId[];
  receivers: UserId[];
  off: Set<string>;
  banReciprocal: boolean;
  /** Assignments that stay as they are outside the solved set (used for reciprocal checks). */
  fixed?: Map<UserId, UserId>;
  rng: Rng;
}

/** One randomized most-constrained-first backtracking run, capped at STEP_CAP steps. */
export function solveOnce(args: SolveArgs): { status: SolveStatus; assign?: Map<UserId, UserId> } {
  const { givers, receivers, off, banReciprocal, fixed, rng } = args;
  const assign = new Map<UserId, UserId>(fixed ?? []);
  const used = new Set<UserId>();
  const open = shuffle(givers, rng);
  const recvOrder = shuffle(receivers, rng);
  let steps = 0;
  let capped = false;

  const options = (g: UserId): UserId[] => {
    const out: UserId[] = [];
    for (const r of recvOrder) {
      if (used.has(r) || isForbidden(off, g, r)) continue;
      if (banReciprocal && assign.get(r) === g) continue;
      out.push(r);
    }
    return out;
  };

  const go = (remaining: UserId[]): boolean => {
    if (remaining.length === 0) return true;
    if (++steps > STEP_CAP) {
      capped = true;
      return false;
    }
    let bestIdx = -1;
    let best: UserId[] = [];
    for (let i = 0; i < remaining.length; i++) {
      const opts = options(remaining[i]!);
      if (opts.length === 0) return false;
      if (bestIdx < 0 || opts.length < best.length) {
        bestIdx = i;
        best = opts;
      }
    }
    const g = remaining[bestIdx]!;
    const rest = remaining.filter((_, i) => i !== bestIdx);
    for (const r of shuffle(best, rng)) {
      assign.set(g, r);
      used.add(r);
      if (go(rest)) return true;
      assign.delete(g);
      used.delete(r);
      if (capped) return false;
    }
    return false;
  };

  if (go(open)) {
    for (const g of fixed?.keys() ?? []) assign.delete(g);
    return { status: 'ok', assign };
  }
  return { status: capped ? 'capped' : 'none' };
}

/** Up to MAX_ATTEMPTS reshuffles; stops early when the search proves there is no solution. */
export function solve(args: SolveArgs): { status: SolveStatus; assign?: Map<UserId, UserId> } {
  let last: SolveStatus = 'capped';
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const res = solveOnce(args);
    if (res.status === 'ok') return res;
    last = res.status;
    if (res.status === 'none') break;
  }
  return { status: last };
}

export function runDraw(input: DrawInput): DrawOutcome {
  const { members, offLimits, allowReciprocal } = input;
  const rng = input.random ?? Math.random;
  const nameOf = new Map(members.map((m) => [m.id, m.name]));
  const ids = members.map((m) => m.id);
  const off = offLimitsSet(offLimits);
  const suggestions = [
    ...(allowReciprocal ? [] : ['Allow reciprocal pairs (two people drawing each other).']),
    'Remove an off-limits pair.',
  ];

  if (ids.length < 2) {
    return { ok: false, reason: 'You need at least 3 people to run a draw', suggestions: ['Invite more people to the group.'] };
  }

  for (const g of ids) {
    if (!ids.some((r) => !isForbidden(off, g, r))) {
      return {
        ok: false,
        reason: `${nameOf.get(g)} has no one they are allowed to draw`,
        suggestions: ['Remove an off-limits pair involving them.'],
        blocking: g,
      };
    }
  }
  for (const r of ids) {
    if (!ids.some((g) => !isForbidden(off, g, r))) {
      return {
        ok: false,
        reason: `No one is allowed to draw ${nameOf.get(r)}`,
        suggestions: ['Remove an off-limits pair involving them.'],
        blocking: r,
      };
    }
  }

  const banReciprocal = !allowReciprocal && ids.length >= 3;
  const res = solve({ givers: ids, receivers: ids, off, banReciprocal, rng });
  if (res.status !== 'ok' || !res.assign) {
    return { ok: false, reason: 'These rules leave no valid draw', suggestions };
  }
  const pairs: Pair[] = ids.map((g) => ({ giver: g, receiver: res.assign!.get(g)! }));
  return { ok: true, pairs };
}
