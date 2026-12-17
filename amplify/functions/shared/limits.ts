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
} as const;
export const PRE_DRAW_STATES = ['DRAFT', 'OPEN', 'WISHLISTS'] as const;
export const DRAWN_STATES = ['DRAWN', 'SHOPPING', 'DELIVERED'] as const;
