import { createMockApi } from '../../src/api/mock';
import type { SantaApi } from '../../src/api/contract';
import type { GroupId } from '../../src/domain/types';

export const PW = 'correct-horse-1';

export interface Ctx { api: SantaApi; names: Record<string, string>; emails: Record<string, string>; ids: Record<string, string> }

/** Registers and verifies a user, leaves them signed in. */
export async function register(ctx: Ctx, name: string): Promise<void> {
  const email = `${name.toLowerCase()}@test.example`;
  await ctx.api.signUp({ name, email, password: PW });
  await ctx.api.confirmSignUp(email, '123456');
  const s = await ctx.api.signIn(email, PW);
  ctx.names[name] = name;
  ctx.emails[name] = email;
  ctx.ids[name] = s.userId;
}

export async function as(ctx: Ctx, name: string): Promise<void> {
  await ctx.api.signIn(ctx.emails[name], PW);
}

export function newCtx(): Ctx {
  return { api: createMockApi(), names: {}, emails: {}, ids: {} };
}

/** Organiser "Olga" plus members, group left in WISHLISTS with everyone's wishlist saved. */
export async function setupGroup(ctx: Ctx, members: string[], opts: { reciprocal?: boolean } = {}): Promise<GroupId> {
  await register(ctx, 'Olga');
  const g = await ctx.api.createGroup({
    name: 'Test Group', budgetMin: 500, budgetMax: 1500, currency: 'INR', wishlistDeadline: '2026-12-18', drawDate: '2026-12-20',
    allowReciprocal: !!opts.reciprocal, organiserParticipates: true,
  });
  const names = ['Olga', ...members];
  for (const n of members) {
    await register(ctx, n);
    await ctx.api.joinByCode(g.inviteCode);
  }
  for (const n of names) {
    await as(ctx, n);
    await ctx.api.saveMembership(g.id, { displayName: n, address: `${n}'s address, Pune` });
    await ctx.api.saveWishlist(g.id, [1, 2, 3].map((i) => ({ id: `${n}${i}`, title: `Item ${i} for ${n}`, price: 100 * i })));
  }
  await as(ctx, 'Olga');
  return g.id;
}
