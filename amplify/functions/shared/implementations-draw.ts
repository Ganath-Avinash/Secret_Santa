import type { Impl } from './router';
import { drawGroup } from './services/draw';
import { deleteAccount } from './services/account';
import { leaveAfterDraw, markMemberOut } from './services/repair';

/** Routes for the `draw-repair` lambda: the only code that holds the draw and repair engines. */
export const DRAW_IMPLEMENTATIONS: Record<string, Impl> = {
  runDraw: drawGroup,
  markMemberOut,
  leaveAfterDraw,
  deleteAccount,
};
