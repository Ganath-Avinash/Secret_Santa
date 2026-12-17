import type { Pair } from '../../../src/domain/draw';

/**
 * Defence in depth: the server re-checks every result of the draw and repair engines before saving it.
 * Returns an error text, or null when the pairs satisfy rules 1 to 4 of FR-4.
 */
export function checkPairs(
  pairs: Pair[],
  memberIds: string[],
  offLimits: Array<[string, string]>,
  allowReciprocal: boolean,
): string | null {
  const members = new Set(memberIds);
  if (pairs.length !== members.size) return 'wrong number of pairs';
  const givers = new Set<string>();
  const receivers = new Set<string>();
  const map = new Map<string, string>();
  for (const p of pairs) {
    if (!members.has(p.giver) || !members.has(p.receiver)) return 'unknown member in pairs';
    if (p.giver === p.receiver) return 'self draw';
    if (givers.has(p.giver)) return 'giver appears twice';
    if (receivers.has(p.receiver)) return 'receiver appears twice';
    givers.add(p.giver);
    receivers.add(p.receiver);
    map.set(p.giver, p.receiver);
  }
  const blocked = new Set<string>();
  for (const [a, b] of offLimits) {
    blocked.add(`${a}>${b}`);
    blocked.add(`${b}>${a}`);
  }
  for (const p of pairs) {
    if (blocked.has(`${p.giver}>${p.receiver}`)) return 'off-limits pair drawn';
    if (!allowReciprocal && members.size >= 3 && map.get(p.receiver) === p.giver) return 'reciprocal pair drawn';
  }
  return null;
}
