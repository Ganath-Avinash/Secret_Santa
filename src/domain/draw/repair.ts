import type { RepairInput, RepairOutcome, Pair } from './index';
import type { UserId } from '../types';
import { LIMITS } from '../types';
import { offLimitsSet, shuffle, solve } from './draw';

export function repairAssignments(input: RepairInput): RepairOutcome {
  const { pairs, dropout, members, offLimits, allowReciprocal } = input;
  const rng = input.random ?? Math.random;
  const remaining = members.map((m) => m.id).filter((id) => id !== dropout);
  if (remaining.length < LIMITS.minGroupSize) return { ok: false, reason: 'GROUP_TOO_SMALL' };

  const off = offLimitsSet(offLimits);
  const banReciprocal = !allowReciprocal && remaining.length >= 3;
  const current = new Map(pairs.map((p) => [p.giver, p.receiver] as const));
  const G = pairs.find((p) => p.receiver === dropout)?.giver;
  const R = current.get(dropout);

  // Open givers: G (lost its receiver) plus anyone not currently holding a valid assignment.
  const core: UserId[] = [];
  if (G !== undefined && G !== dropout) core.push(G);
  if (R !== undefined && R !== dropout && !core.includes(R)) core.push(R);
  for (const id of remaining) {
    const rec = current.get(id);
    if ((rec === undefined || rec === dropout) && !core.includes(id)) core.push(id);
  }
  const bystanders = shuffle(remaining.filter((id) => !core.includes(id)), rng);

  let extra = 2;
  for (;;) {
    const nb = [...core, ...bystanders.slice(0, extra)];
    const nbSet = new Set(nb);
    const receivers = new Set<UserId>();
    for (const g of nb) {
      const r = current.get(g);
      if (r !== undefined && r !== dropout) receivers.add(r);
    }
    if (R !== undefined && R !== dropout) receivers.add(R);
    // Any remaining member left without a giver must also be reachable.
    const givenTo = new Set<UserId>();
    for (const [g, r] of current) if (g !== dropout && !nbSet.has(g)) givenTo.add(r);
    for (const id of remaining) if (!givenTo.has(id)) receivers.add(id);

    if (receivers.size === nb.length) {
      const fixed = new Map<UserId, UserId>();
      for (const [g, r] of current) if (g !== dropout && !nbSet.has(g)) fixed.set(g, r);
      const res = solve({ givers: nb, receivers: [...receivers], off, banReciprocal, fixed, rng });
      if (res.status === 'ok' && res.assign) {
        const out: Pair[] = [];
        const changed: UserId[] = [];
        for (const id of remaining) {
          const r = nbSet.has(id) ? res.assign.get(id)! : current.get(id)!;
          out.push({ giver: id, receiver: r });
          if (r !== current.get(id)) changed.push(id);
        }
        return { ok: true, pairs: out, changed };
      }
    }
    if (nb.length >= remaining.length) return { ok: false, reason: 'NO_VALID_REPAIR' };
    extra += 2;
  }
}
