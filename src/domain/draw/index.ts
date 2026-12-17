/** FROZEN signatures. Implemented by the domain agent in draw.ts and repair.ts. */
import type { UserId } from '../types';
export type Pair = { giver: UserId; receiver: UserId };
export interface DrawInput {
  members: Array<{ id: UserId; name: string }>;
  offLimits: Array<[UserId, UserId]>;
  allowReciprocal: boolean;
  random?: () => number;
  /** Soft wishes (choose mode): giver -> receivers, most wanted first. Honoured only where every rule allows (FR-2.9). */
  preferences?: Record<UserId, UserId[]>;
  /** Last round's pairs (giver -> receiver). Treated as extra forbidden pairs; dropped if that makes the draw impossible (FR-2.10). */
  previousPairs?: Pair[];
}
export type DrawOutcome = { ok: true; pairs: Pair[]; /** True when the draw had to repeat some of previousPairs. */ usedPreviousPairs?: true } | { ok: false; reason: string; suggestions: string[]; blocking?: UserId };
export interface RepairInput {
  pairs: Pair[];
  dropout: UserId;
  members: Array<{ id: UserId; name: string }>;
  offLimits: Array<[UserId, UserId]>;
  allowReciprocal: boolean;
  random?: () => number;
}
export type RepairOutcome =
  | { ok: true; pairs: Pair[]; changed: UserId[] }
  | { ok: false; reason: 'GROUP_TOO_SMALL' | 'NO_VALID_REPAIR' };
export { runDraw } from './draw';
export { repairAssignments } from './repair';
