export const MAX_MEMBERS = 30; // AS-1. 3 * 30 + 1 = 91 items in the draw transaction, under the 100 item cap.
export const MAX_OFF_LIMITS = 50;
export const MAX_INVITE_EMAILS = 50;
export const INVITE_TTL_DAYS = 90;
export const MAX_BODY_BYTES = 400_000;
export const MAX_PROOF_BYTES = 250_000; // decoded image size; DynamoDB items are capped at 400 KB
export const RATE = {
  join: { limit: 10, windowSec: 600 },
  message: { limit: 20, windowSec: 3600 },
  nudge: { limit: 1, windowSec: 86_400 },
  report: { limit: 10, windowSec: 3600 },
  ideas: { limit: 10, windowSec: 3600 },
  podJoin: { limit: 10, windowSec: 600 },
  follow: { limit: 60, windowSec: 3600 },
  wishlistSave: { limit: 60, windowSec: 3600 },
} as const;
export const PRE_DRAW_STATES = ['DRAFT', 'OPEN', 'WISHLISTS'] as const;
export const DRAWN_STATES = ['DRAWN', 'SHOPPING', 'DELIVERED'] as const;

export const RELEASE3 = {
  pod: { capacity: 4, minToStart: 3, wishlistDays: 2, drawDays: 3, occasion: 'Christmas', currency: 'INR' },
  maxPreferences: 3,
  /** Addresses are deleted this long after a group is closed (FR-2.10, SDD 4.3). */
  addressRetentionDays: 30,
  /** How many past days the daily job looks back, so one missed run is caught up. */
  jobLookbackDays: 6,
  /** SES sandbox and the SDD allow one email a second (SDD 6.4). */
  mailGapMs: 1000,
  mailMaxRecipients: 100,
  /** Delay before a queued email batch is picked up by the jobs Lambda. Scheduler needs a time in the future. */
  mailDelaySec: 90,
  reportReasonMax: 300,
} as const;

/** Phase A. Item cap comes from PERSONAL_LIST_MAX_ITEMS in the shared domain types. */
export const PHASE_A = { maxLists: 20, maxFollowing: 100, maxBirthdayDays: 366, defaultBirthdayDays: 30, titleMax: 80 } as const;

/** Phase B. */
export const DEFAULT_STEAL_LIMIT = 3;
export const MAX_STEAL_LIMIT = 10;
export const ANNOUNCEMENT_MAX = 280;
export const MIN_TURN_ORDER_MEMBERS = 3;
export const ACTIVITY_PAGE = 100;
