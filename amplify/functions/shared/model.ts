import type { ExchangeType, Group, GroupState, MatchMode, MemberStatus, Role } from '../../../src/domain/types';
import { DEFAULT_STEAL_LIMIT, DRAWN_STATES, PRE_DRAW_STATES } from './limits';
import type { Item } from './ports';

export interface MetaItem extends Item {
  id: string;
  name: string;
  budgetMin: number;
  budgetMax: number;
  currency: string;
  wishlistDeadline: string;
  drawDate: string;
  state: GroupState;
  organiserId: string;
  allowReciprocal: boolean;
  occasion: string;
  inviteCode: string;
  version: number;
  notes?: string;
  drawnAt?: string;
  createdAt: string;
  matchMode?: MatchMode;
  /** Set when the group came from a public pod. The pod id is also the group id. */
  podId?: string;
  previousGroupId?: string;
  closedAt?: string;
  /** Phase B. Missing on older groups: secret-santa, no reveal. */
  exchangeType?: ExchangeType;
  revealAfterExchange?: boolean;
  stealLimit?: number;
}

export interface MemberItem extends Item {
  userId: string;
  displayName: string;
  status: MemberStatus;
  role: Role;
  /** False for an organiser who opted out of taking part (AS-7). */
  participates: boolean;
  joinedAt: string;
  address?: string; // enc
  phone?: string; // enc
}

export interface GivesItem extends Item {
  receiver: string; // enc
  version: number;
  threadId: string;
  closedThreads: string[];
}

export interface GetsFromItem extends Item {
  giver: string; // enc
  version: number;
  threadId: string;
  closedThreads: string[];
}

export const asItem = <T extends Item>(i: Item): T => i as T;

export function toGroup(m: MetaItem, forOrganiser: boolean): Group {
  const g: Group = {
    id: m.id,
    name: m.name,
    budgetMin: m.budgetMin,
    budgetMax: m.budgetMax,
    currency: m.currency,
    wishlistDeadline: m.wishlistDeadline,
    drawDate: m.drawDate,
    state: m.state,
    organiserId: m.organiserId,
    allowReciprocal: m.allowReciprocal,
    occasion: m.occasion,
    // Only the organiser gets the code back; participants do not need it.
    inviteCode: forOrganiser ? m.inviteCode : '',
    version: m.version,
  };
  g.matchMode = m.matchMode ?? 'random';
  g.exchangeType = m.exchangeType ?? 'secret-santa';
  g.revealAfterExchange = m.revealAfterExchange ?? false;
  if (g.exchangeType === 'white-elephant') g.stealLimit = m.stealLimit ?? DEFAULT_STEAL_LIMIT;
  if (m.podId) g.podId = m.podId;
  if (m.previousGroupId) g.previousGroupId = m.previousGroupId;
  if (m.notes) g.notes = m.notes;
  return g;
}

export const isPreDraw = (state: GroupState) => (PRE_DRAW_STATES as readonly string[]).includes(state);
export const isDrawnState = (state: GroupState) => (DRAWN_STATES as readonly string[]).includes(state);
export const isParticipant = (m: MemberItem) => m.status === 'active' && m.participates;
