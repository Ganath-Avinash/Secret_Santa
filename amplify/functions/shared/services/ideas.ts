import type { GiftIdeas } from '../../../../src/domain/types';
import { conflict } from '../errors';
import { groupPk, keyOf, SK } from '../keys';
import { RATE } from '../limits';
import { asItem, isDrawnState, type GivesItem } from '../model';
import type { Deps, Request } from '../ports';
import * as v from '../validate';
import { consumeRate, decryptFor, requireMember } from './common';
import { loadWishlist } from './wishlist';

const OFF: GiftIdeas = { enabled: false, ideas: [], source: 'sample' };

/**
 * FR-11.3. Off unless the deployment sets IDEAS_ENABLED=true and BEDROCK_MODEL_ID (deps.ideas is then present). The model gets the
 * titles of the receiver's wishlist items and the group budget, nothing else: no name, address, note, link or group name.
 * The caller must be a member (so a stranger learns nothing) and must have a receiver.
 */
export async function getIdeas(deps: Deps, req: Request) {
  const groupId = v.idParam(req.params.id);
  const { meta } = await requireMember(deps, groupId, req.userId);
  if (!deps.ideas) return { body: OFF };
  if (!isDrawnState(meta.state)) throw conflict('Ideas open after the draw, once you have a receiver.');
  const g = await deps.store.get(keyOf(groupPk(groupId), SK.gives(req.userId)));
  if (!g) throw conflict('You have no receiver in this group.');
  const receiverId = await decryptFor(deps, 'receiver', asItem<GivesItem>(g).receiver, groupId, req.userId);
  await consumeRate(deps, req.userId, `ideas#${groupId}`, RATE.ideas.limit, RATE.ideas.windowSec);
  const titles = (await loadWishlist(deps, groupId, receiverId)).map((w) => w.title);
  let ideas: string[];
  try {
    ideas = await deps.ideas.suggest({ titles, budgetMin: meta.budgetMin, budgetMax: meta.budgetMax, currency: meta.currency });
  } catch (e) {
    // The error text can echo the prompt, so only its name is logged.
    deps.log('warn', 'ideas.failed', { error: e instanceof Error ? e.name : 'unknown' });
    ideas = []; // the page shows its own "no ideas right now" state
  }
  const body: GiftIdeas = { enabled: true, ideas, source: 'bedrock' };
  return { body };
}
