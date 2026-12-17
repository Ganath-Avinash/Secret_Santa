/** FROZEN signatures. Implemented by the domain agent in draw.ts and repair.ts. */
import type { UserId } from '../types';
export type Pair = { giver: UserId; receiver: UserId };
export interface DrawInput {
  members: Array<{ id: UserId; name: string }>;
  offLimits: Array<[UserId, UserId]>;
  allowReciprocal: boolean;
  random?: () => number;
}
export type DrawOutcome = { ok: true; pairs: Pair[] } | { ok: false; reason: string; suggestions: string[]; blocking?: UserId };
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
