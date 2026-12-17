// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { resetMockDb, createMockApi, DEMO_INVITE_CODE, DEMO_PASSWORD } from '../../src/api/mock';
import { ApiError } from '../../src/domain/types';
import type { WishItem } from '../../src/domain/types';
import { as, newCtx, register, setupGroup, PW } from './helpers';
import type { Ctx } from './helpers';

const rejects = async (p: Promise<unknown>, code: string): Promise<void> => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).code).toBe(code);
    return;
  }
  throw new Error(`expected ApiError ${code}`);
};

const items = (n: number, price = 100): WishItem[] => Array.from({ length: n }, (_, i) => ({ id: `w${i}`, title: `Thing ${i}`, price }));

let ctx: Ctx;
beforeEach(() => {
  resetMockDb();
  ctx = newCtx();
});

describe('auth', () => {
  it('starts signed out with seeded demo users', async () => {
    expect(await ctx.api.currentSession()).toBeNull();
    const s = await ctx.api.signIn('asha@example.com', DEMO_PASSWORD);
    expect(s.name).toBe('Asha Menon');
    expect((await ctx.api.listGroups()).length).toBeGreaterThanOrEqual(2);
  });

  it('validates sign-up, code, password and persists the session', async () => {
    await rejects(ctx.api.signUp({ name: 'Zed', email: 'zed@test.example', password: 'short' }), 'INVALID');
    expect(await ctx.api.signUp({ name: 'Zed', email: 'zed@test.example', password: PW })).toEqual({ needsVerification: true });
    await rejects(ctx.api.signIn('zed@test.example', PW), 'FORBIDDEN');
    await rejects(ctx.api.confirmSignUp('zed@test.example', '000000'), 'INVALID');
    await ctx.api.confirmSignUp('zed@test.example', '123456');
    await rejects(ctx.api.signIn('zed@test.example', 'wrong-password'), 'UNAUTHENTICATED');
    await ctx.api.signIn('ZED@test.example', PW);
    expect((await createMockApi().currentSession())?.email).toBe('zed@test.example');
    await rejects(ctx.api.signUp({ name: 'Zed', email: 'zed@test.example', password: PW }), 'CONFLICT');
    await ctx.api.signOut();
    expect(await ctx.api.currentSession()).toBeNull();
    await rejects(ctx.api.getMe(), 'UNAUTHENTICATED');
  });

  it('resets a password with the code', async () => {
    await register(ctx, 'Pia');
    await ctx.api.requestPasswordReset(ctx.emails.Pia);
    await rejects(ctx.api.confirmPasswordReset(ctx.emails.Pia, '111111', 'new-password-1'), 'INVALID');
    await ctx.api.confirmPasswordReset(ctx.emails.Pia, '123456', 'new-password-1');
    await ctx.api.signIn(ctx.emails.Pia, 'new-password-1');
    expect((await ctx.api.updateMe({ name: 'Pia P', phone: '99999' })).phone).toBe('99999');
  });
});

describe('groups, wishlists and the state machine', () => {
  it('walks DRAFT to SHOPPING and enforces roles and limits', async () => {
    await register(ctx, 'Olga');
    const g = await ctx.api.createGroup({
      name: 'Walk', budgetMin: 500, budgetMax: 1000, currency: 'INR', wishlistDeadline: '2026-12-18', drawDate: '2026-12-20',
      allowReciprocal: false, organiserParticipates: true,
    });
    expect(g.state).toBe('DRAFT');
    expect(g.inviteCode).toHaveLength(10);
    const inv = await ctx.api.inviteMembers(g.id, ['a@test.example']);
    expect(inv.inviteCode).toBe(g.inviteCode);
    expect((await ctx.api.getGroup(g.id)).state).toBe('OPEN');
    expect((await ctx.api.previewInvite(g.inviteCode.toLowerCase())).groupName).toBe('Walk');
    await rejects(ctx.api.previewInvite('NOPE'), 'NOT_FOUND');

    for (const n of ['Ann', 'Bo']) {
      await register(ctx, n);
      await rejects(ctx.api.getDashboard(g.id), 'FORBIDDEN');
      await rejects(ctx.api.runDraw(g.id), 'FORBIDDEN');
      await rejects(ctx.api.getWishlist(g.id), 'FORBIDDEN');
      await ctx.api.joinByCode(g.inviteCode);
    }
    await as(ctx, 'Ann');
    await rejects(ctx.api.saveWishlist(g.id, items(2)), 'INVALID');
    await rejects(ctx.api.saveWishlist(g.id, items(11)), 'INVALID');
    const r = await ctx.api.saveWishlist(g.id, [...items(3), { id: 'pricey', title: 'Fancy', price: 5000 }]);
    expect(r).toEqual({ ok: true, overBudget: ['pricey'] });
    expect((await ctx.api.getGroup(g.id)).state).toBe('WISHLISTS');
    expect((await ctx.api.getGroup(g.id)).myWishlistDone).toBe(true);

    await as(ctx, 'Olga');
    const blocked = await ctx.api.runDraw(g.id);
    expect(blocked.ok).toBe(false);
    await rejects(ctx.api.updateGroup(g.id, { budgetMax: 100 }), 'INVALID');
    expect((await ctx.api.updateGroup(g.id, { name: 'Walk 2' })).name).toBe('Walk 2');
    const dash = await ctx.api.getDashboard(g.id);
    expect(dash.members.find((m) => m.displayName === 'Ann')?.wishlistCount).toBe(4);
  });

  it('keeps a non-participating organiser out of the draw', async () => {
    await register(ctx, 'Olga');
    const g = await ctx.api.createGroup({
      name: 'Hosting', budgetMin: 1, budgetMax: 10, currency: 'INR', wishlistDeadline: '2026-12-18', drawDate: '2026-12-20',
      allowReciprocal: true, organiserParticipates: false,
    });
    expect((await ctx.api.getGroup(g.id)).memberCount).toBe(0);
    expect((await ctx.api.getDashboard(g.id)).members).toHaveLength(0);
    await rejects(ctx.api.saveWishlist(g.id, items(3)), 'INVALID');
  });

  it('lets a member leave before the draw, but not the organiser', async () => {
    const id = await setupGroup(ctx, ['Ann', 'Bo']);
    await as(ctx, 'Bo');
    await ctx.api.leaveGroup(id);
    await rejects(ctx.api.getGroup(id), 'FORBIDDEN');
    await as(ctx, 'Olga');
    await rejects(ctx.api.leaveGroup(id), 'INVALID');
  });

  it('validates off-limits and blocks edits after the draw', async () => {
    const id = await setupGroup(ctx, ['Ann', 'Bo', 'Cy']);
    await rejects(ctx.api.setOffLimits(id, [[ctx.ids.Ann, 'u_stranger']]), 'INVALID');
    await ctx.api.setOffLimits(id, [[ctx.ids.Ann, ctx.ids.Bo]]);
    expect((await ctx.api.getDashboard(id)).offLimits).toHaveLength(1);
    expect(await ctx.api.runDraw(id)).toEqual({ ok: true });
    await rejects(ctx.api.runDraw(id), 'CONFLICT');
    await rejects(ctx.api.setOffLimits(id, []), 'CONFLICT');
    await rejects(ctx.api.updateGroup(id, { name: 'Renamed' }), 'CONFLICT');
    expect((await ctx.api.updateGroup(id, { notes: 'Bring snacks', drawDate: '2026-12-21' })).notes).toBe('Bring snacks');
  });

  it('honours the budget range search', async () => {
    const all = await ctx.api.searchProducts('');
    expect(all.length).toBeGreaterThanOrEqual(20);
    expect(all.every((p) => p.sample && p.currency === 'INR')).toBe(true);
    const cheap = await ctx.api.searchProducts('', 400);
    expect(cheap.length).toBeGreaterThan(0);
    expect(cheap.every((p) => p.price <= 400)).toBe(true);
    const mugs = await ctx.api.searchProducts('MUG');
    expect(mugs.some((p) => /mug/i.test(p.title))).toBe(true);
    expect(await ctx.api.searchProducts('zzzz-nothing')).toEqual([]);
  });

  it('joins the seeded demo group by code', async () => {
    await ctx.api.signIn('isha@example.com', DEMO_PASSWORD);
    const { groupId } = await ctx.api.joinByCode(DEMO_INVITE_CODE);
    expect((await ctx.api.getGroup(groupId)).myStatus).toBe('active');
    await rejects(ctx.api.joinByCode('WRONGCODE1'), 'NOT_FOUND');
  });
});
