// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi, purgeExpired, resetMockDb, tick } from '../../src/api/mock';
import { ApiError, BUDGET_BANDS } from '../../src/domain/types';
import type { GroupId } from '../../src/domain/types';
import { as, newCtx, register, setupGroup } from './helpers';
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

const DAY = 86_400_000;
let ctx: Ctx;
beforeEach(() => {
  resetMockDb();
  ctx = newCtx();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** Who each member gives to, by display name. */
async function whoGivesTo(c: Ctx, names: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const n of names) {
    await as(c, n);
    const gid = (await c.api.listGroups())[0]!.id;
    out[n] = (await c.api.getReveal(gid))!.receiverName;
  }
  return out;
}

async function chooseGroup(names: string[], reciprocal = true): Promise<GroupId> {
  await register(ctx, 'Olga');
  const g = await ctx.api.createGroup({
    name: 'Choose', budgetMin: 500, budgetMax: 1500, currency: 'INR', wishlistDeadline: '2099-12-18', drawDate: '2099-12-20',
    allowReciprocal: reciprocal, organiserParticipates: true, matchMode: 'choose',
  });
  for (const n of names) {
    await register(ctx, n);
    await ctx.api.joinByCode(g.inviteCode);
  }
  for (const n of ['Olga', ...names]) {
    await as(ctx, n);
    await ctx.api.saveMembership(g.id, { displayName: n, address: `${n} address` });
    await ctx.api.saveWishlist(g.id, [1, 2, 3].map((i) => ({ id: `${n}${i}`, title: `Item ${i}`, price: 100 * i })));
  }
  await as(ctx, 'Olga');
  return g.id;
}

describe('listMembers and choose mode', () => {
  it('lists active participants by name only', async () => {
    const id = await setupGroup(ctx, ['Pat', 'Quinn']);
    await as(ctx, 'Pat');
    const list = await ctx.api.listMembers(id);
    expect(list.map((m) => m.displayName).sort()).toEqual(['Olga', 'Pat', 'Quinn']);
    expect(Object.keys(list[0]!).sort()).toEqual(['displayName', 'userId']);
    await register(ctx, 'Outsider');
    await rejects(ctx.api.listMembers(id), 'FORBIDDEN');
  });

  it('validates preferences: choose mode, max 3, others only, active only', async () => {
    const id = await chooseGroup(['Pat', 'Quinn', 'Rae', 'Sam']);
    const { Pat, Quinn, Rae, Sam, Olga } = ctx.ids as Record<string, string>;
    await as(ctx, 'Pat');
    expect(await ctx.api.getPreferences(id)).toEqual({ wantToGive: [] });
    await ctx.api.savePreferences(id, { wantToGive: [Quinn!, Rae!, Sam!] });
    expect((await ctx.api.getPreferences(id)).wantToGive).toEqual([Quinn, Rae, Sam]);
    await rejects(ctx.api.savePreferences(id, { wantToGive: [Quinn!, Rae!, Sam!, Olga!] }), 'INVALID');
    await rejects(ctx.api.savePreferences(id, { wantToGive: [Pat!] }), 'INVALID');
    await rejects(ctx.api.savePreferences(id, { wantToGive: [Quinn!, Quinn!] }), 'INVALID');
    await rejects(ctx.api.savePreferences(id, { wantToGive: ['u_nobody'] }), 'INVALID');
    await as(ctx, 'Olga');
    await ctx.api.markMemberOut(id, Sam!);
    await as(ctx, 'Pat');
    expect((await ctx.api.getPreferences(id)).wantToGive).toEqual([Quinn, Rae]);
    await rejects(ctx.api.savePreferences(id, { wantToGive: [Sam!] }), 'INVALID');
  });

  it('rejects preferences in a random-mode group', async () => {
    const id = await setupGroup(ctx, ['Pat', 'Quinn']);
    await as(ctx, 'Pat');
    await rejects(ctx.api.savePreferences(id, { wantToGive: [ctx.ids.Quinn!] }), 'INVALID');
  });

  it('honours distinct first choices at the draw', async () => {
    const names = ['Olga', 'Pat', 'Quinn', 'Rae'];
    const id = await chooseGroup(['Pat', 'Quinn', 'Rae']);
    const target: Record<string, string> = { Olga: 'Pat', Pat: 'Quinn', Quinn: 'Rae', Rae: 'Olga' };
    for (const n of names) {
      await as(ctx, n);
      await ctx.api.savePreferences(id, { wantToGive: [ctx.ids[target[n]!]!] });
    }
    await as(ctx, 'Olga');
    expect(await ctx.api.runDraw(id)).toEqual({ ok: true });
    expect(await whoGivesTo(ctx, names)).toEqual(target);
  });
});

describe('block and report', () => {
  it('a block keeps the pair apart at the draw and stays hidden from the organiser', async () => {
    for (let round = 0; round < 6; round++) {
      resetMockDb();
      ctx = newCtx();
      const id = await setupGroup(ctx, ['Pat', 'Quinn', 'Rae'], { reciprocal: true });
      await as(ctx, 'Pat');
      await ctx.api.blockMember(id, ctx.ids.Quinn!);
      await ctx.api.blockMember(id, ctx.ids.Quinn!);
      await as(ctx, 'Olga');
      expect((await ctx.api.getDashboard(id)).offLimits).toEqual([]);
      expect(await ctx.api.runDraw(id)).toEqual({ ok: true });
      const m = await whoGivesTo(ctx, ['Pat', 'Quinn']);
      expect(m.Pat).not.toBe('Quinn');
      expect(m.Quinn).not.toBe('Pat');
    }
  });

  it('rejects blocking yourself, strangers and after the draw', async () => {
    const id = await setupGroup(ctx, ['Pat', 'Quinn', 'Rae']);
    await as(ctx, 'Pat');
    await rejects(ctx.api.blockMember(id, ctx.ids.Pat!), 'NOT_FOUND');
    await rejects(ctx.api.blockMember(id, 'u_nobody'), 'NOT_FOUND');
    await as(ctx, 'Olga');
    await ctx.api.runDraw(id);
    await as(ctx, 'Pat');
    await rejects(ctx.api.blockMember(id, ctx.ids.Quinn!), 'CONFLICT');
  });

  it('a report is recorded without telling the reported person', async () => {
    const id = await setupGroup(ctx, ['Pat', 'Quinn', 'Rae']);
    await as(ctx, 'Quinn');
    const before = await ctx.api.listNotices(id);
    await as(ctx, 'Pat');
    await ctx.api.reportMember(id, ctx.ids.Quinn!, 'Rude in chat');
    await rejects(ctx.api.reportMember(id, ctx.ids.Pat!, 'x'), 'NOT_FOUND');
    await rejects(ctx.api.reportMember(id, ctx.ids.Quinn!, ''), 'INVALID');
    await as(ctx, 'Quinn');
    expect(await ctx.api.listNotices(id)).toEqual(before);
    const db = JSON.parse(localStorage.getItem('santa.mock.db.v1')!);
    expect(db.reports).toHaveLength(1);
    expect(db.reports[0]).toMatchObject({ reporter: ctx.ids.Pat, reported: ctx.ids.Quinn, reason: 'Rude in chat' });
  });
});

describe('reported threads and mute (FR-8.4)', () => {
  it('shows counts only, and a muted thread vanishes for both people', async () => {
    const names = ['Olga', 'Pat', 'Quinn'];
    const id = await setupGroup(ctx, ['Pat', 'Quinn']);
    await ctx.api.runDraw(id);
    const gives = await whoGivesTo(ctx, names);
    const santa = names.find((n) => n !== 'Olga' && gives[n] !== 'Olga')!;
    const receiver = gives[santa]!;
    await as(ctx, santa);
    await ctx.api.sendMessage(id, 'Something unkind', 'santa');
    await as(ctx, receiver);
    const msg = (await ctx.api.listMessages(id))[0]!;
    await ctx.api.reportMessage(id, msg.id);
    await as(ctx, 'Olga');
    const dash = await ctx.api.getDashboard(id);
    expect(dash.reportedThreads).toEqual([{ threadId: msg.threadId, reports: 1, muted: false }]);
    expect(JSON.stringify(dash.reportedThreads)).not.toMatch(/Something unkind|Pat|Quinn/);
    await ctx.api.muteThread(id, msg.threadId);
    expect((await ctx.api.getDashboard(id)).reportedThreads).toEqual([{ threadId: msg.threadId, reports: 1, muted: true }]);
    await as(ctx, receiver);
    expect(await ctx.api.listMessages(id)).toEqual([]);
    await as(ctx, santa);
    expect(await ctx.api.listMessages(id)).toEqual([]);
    await rejects(ctx.api.sendMessage(id, 'Again', 'santa'), 'CONFLICT');
    await as(ctx, receiver);
    await rejects(ctx.api.muteThread(id, msg.threadId), 'FORBIDDEN');
    await as(ctx, 'Olga');
    await rejects(ctx.api.muteThread(id, 'th_nope'), 'NOT_FOUND');
  });
});

describe('close, purge and next round', () => {
  it('closes after the draw and wipes addresses 30 days later', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T10:00:00Z'));
    const id = await setupGroup(ctx, ['Pat', 'Quinn']);
    await rejects(ctx.api.closeGroup(id), 'CONFLICT');
    await ctx.api.runDraw(id);
    await ctx.api.closeGroup(id);
    expect((await ctx.api.getGroup(id)).state).toBe('CLOSED');
    const read = () => JSON.parse(localStorage.getItem('santa.mock.db.v1')!).groups[id];
    expect(read().deleteAddressesAt).toBe('2027-01-19T10:00:00.000Z');
    expect(purgeExpired(new Date('2027-01-19T09:59:00Z'))).toBe(0);
    expect(Object.values<{ address: string }>(read().members).every((m) => m.address)).toBe(true);
    expect(purgeExpired(new Date('2027-01-19T10:00:01Z'))).toBe(1);
    expect(Object.values<{ address: string }>(read().members).every((m) => m.address === '')).toBe(true);
    expect(read().deleteAddressesAt).toBeUndefined();
    expect(purgeExpired(new Date('2027-03-01T00:00:00Z'))).toBe(0);
    // tick() purges too
    vi.setSystemTime(new Date('2027-02-01T00:00:00Z'));
    tick();
    await as(ctx, 'Olga');
    await rejects(ctx.api.saveMembership(id, { displayName: 'Olga', address: 'x' }), 'CONFLICT');
  });

  it('starts a next round with active members invited and last pairings excluded', async () => {
    const names = ['Olga', 'Pat', 'Quinn', 'Rae', 'Sam', 'Tess'];
    const id = await setupGroup(ctx, names.slice(1));
    await ctx.api.runDraw(id);
    const first = await whoGivesTo(ctx, names);
    await as(ctx, 'Olga');
    await rejects(ctx.api.startNextRound('g_nope'), 'NOT_FOUND');
    await ctx.api.closeGroup(id);
    const { groupId } = await ctx.api.startNextRound(id);
    const g = await ctx.api.getGroup(groupId);
    expect(g).toMatchObject({ previousGroupId: id, state: 'OPEN', role: 'organiser', memberCount: 1 });
    const dash = await ctx.api.getDashboard(groupId);
    expect(dash.members.filter((m) => m.status === 'invited')).toHaveLength(5);
    for (const n of names.slice(1)) {
      await as(ctx, n);
      expect((await ctx.api.listNotices(groupId)).map((x) => x.kind)).toContain('INVITED');
      await ctx.api.saveMembership(groupId, { displayName: n, address: 'a' });
      await ctx.api.saveWishlist(groupId, [1, 2, 3].map((i) => ({ id: `${n}${i}`, title: `T${i}` })));
    }
    await as(ctx, 'Olga');
    await ctx.api.saveWishlist(groupId, [1, 2, 3].map((i) => ({ id: `o${i}`, title: `T${i}` })));
    expect(await ctx.api.runDraw(groupId)).toEqual({ ok: true });
    for (const n of names) {
      await as(ctx, n);
      expect((await ctx.api.getReveal(groupId))!.receiverName).not.toBe(first[n]);
    }
  });
});

describe('deleteAccount', () => {
  it('removes the account and its memberships before the draw', async () => {
    const id = await setupGroup(ctx, ['Pat', 'Quinn', 'Rae']);
    await as(ctx, 'Pat');
    await ctx.api.deleteAccount();
    expect(await ctx.api.currentSession()).toBeNull();
    await rejects(ctx.api.signIn(ctx.emails.Pat!, 'correct-horse-1'), 'UNAUTHENTICATED');
    await as(ctx, 'Olga');
    expect((await ctx.api.getDashboard(id)).members.map((m) => m.displayName).sort()).toEqual(['Olga', 'Quinn', 'Rae']);
    expect((await ctx.api.getGroup(id)).memberCount).toBe(3);
  });

  it('repairs a drawn group when someone deletes their account', async () => {
    const names = ['Olga', 'Pat', 'Quinn', 'Rae', 'Sam'];
    const id = await setupGroup(ctx, names.slice(1));
    await ctx.api.runDraw(id);
    await as(ctx, 'Pat');
    await ctx.api.deleteAccount();
    const after = await whoGivesTo(ctx, names.filter((n) => n !== 'Pat'));
    expect(Object.keys(after)).toHaveLength(4);
    expect(Object.values(after)).not.toContain('Pat');
    expect(new Set(Object.values(after)).size).toBe(4);
  });

  it('marks them out when no repair exists', async () => {
    const id = await setupGroup(ctx, ['Pat', 'Quinn']);
    await ctx.api.runDraw(id);
    await as(ctx, 'Pat');
    await ctx.api.deleteAccount();
    await as(ctx, 'Olga');
    expect((await ctx.api.getGroup(id)).memberCount).toBe(2);
    await as(ctx, 'Quinn');
    const db = JSON.parse(localStorage.getItem('santa.mock.db.v1')!);
    expect(Object.keys(db.groups[id].gives)).not.toContain(ctx.ids.Pat);
    expect(Object.values(db.groups[id].gives)).not.toContain(ctx.ids.Pat);
  });

  it('removes groups the person organised', async () => {
    const id = await setupGroup(ctx, ['Pat', 'Quinn']);
    await ctx.api.deleteAccount();
    await as(ctx, 'Pat');
    await rejects(ctx.api.getGroup(id), 'NOT_FOUND');
  });
});

describe('pods', () => {
  it('seeds about six pods across all four bands and filters by band', async () => {
    const all = await ctx.api.listPods();
    expect(all).toHaveLength(6);
    expect(new Set(all.map((p) => p.band))).toEqual(new Set(BUDGET_BANDS.map((b) => b.id)));
    for (const p of all) expect(p).toMatchObject({ capacity: 4, minToStart: 3, joined: false });
    for (const p of all) expect(p.memberCount).toBeGreaterThan(0);
    const some = await ctx.api.listPods({ band: '500-1000' });
    expect(some.length).toBeGreaterThan(0);
    expect(some.every((p) => p.band === '500-1000')).toBe(true);
    await rejects(ctx.api.listPods({ band: 'nope' as never }), 'INVALID');
  });

  it('creates a group at 3 members, caps at 4, and notifies', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    const pod = (await ctx.api.listPods({ band: 'under-500' })).find((p) => p.memberCount === 2)!;
    await register(ctx, 'Pat');
    await rejects(ctx.api.joinPod(pod.id, { displayName: '', address: 'x' }), 'INVALID');
    await rejects(ctx.api.joinPod('pod_nope', { displayName: 'Pat', address: 'x' }), 'NOT_FOUND');
    const res = await ctx.api.joinPod(pod.id, { displayName: 'Pat', address: 'Parcel locker, Pune' });
    expect(res.podId).toBe(pod.id);
    expect(res.groupId).toBeTruthy();
    const g = await ctx.api.getGroup(res.groupId!);
    expect(g).toMatchObject({
      matchMode: 'random', podId: pod.id, state: 'WISHLISTS', wishlistDeadline: '2026-12-08', drawDate: '2026-12-11', allowReciprocal: false,
      budgetMin: 0, budgetMax: 500, role: 'participant', memberCount: 3, myAddressDone: true,
    });
    expect(g.organiserId).not.toBe(ctx.ids.Pat);
    expect((await ctx.api.listNotices(g.id)).map((n) => n.kind)).toContain('POD_READY');
    expect((await ctx.api.listPods()).find((p) => p.id === pod.id)).toMatchObject({ memberCount: 3, joined: true });
    // idempotent rejoin updates the stored address
    await ctx.api.joinPod(pod.id, { displayName: 'Pat', address: 'New locker' });
    expect((await ctx.api.getMyMembership(g.id))!.address).toBe('New locker');
    // a 4th joins the existing group, then it is full
    await register(ctx, 'Quinn');
    const r2 = await ctx.api.joinPod(pod.id, { displayName: 'Quinn', address: 'Q locker' });
    expect(r2.groupId).toBe(g.id);
    expect((await ctx.api.getGroup(g.id)).memberCount).toBe(4);
    expect((await ctx.api.listNotices(g.id)).map((n) => n.kind)).toContain('POD_READY');
    await register(ctx, 'Rae');
    await rejects(ctx.api.joinPod(pod.id, { displayName: 'Rae', address: 'R' }), 'CONFLICT');
  });

  it('runs the draw by itself when due, on getGroup and listGroups', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    const pod = (await ctx.api.listPods({ band: '1000-2000' })).find((p) => p.memberCount === 2)!;
    await register(ctx, 'Pat');
    const { groupId } = await ctx.api.joinPod(pod.id, { displayName: 'Pat', address: 'Locker' });
    await ctx.api.saveWishlist(groupId!, [1, 2, 3].map((i) => ({ id: `p${i}`, title: `Thing ${i}` })));
    vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
    expect((await ctx.api.getGroup(groupId!)).state).toBe('WISHLISTS');
    vi.setSystemTime(new Date('2026-12-11T10:00:00Z'));
    expect((await ctx.api.listGroups())[0]!.state).toBe('DRAWN');
    const reveal = await ctx.api.getReveal(groupId!);
    expect(reveal!.receiverName).not.toBe('Pat');
    expect(reveal!.wishlist).toHaveLength(3);
    expect((await ctx.api.listNotices(groupId!)).map((n) => n.kind)).toContain('DRAW_READY');
  });

  it('puts people without a wishlist out at the automatic draw', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
    const pod = (await ctx.api.listPods({ band: 'under-500' })).find((p) => p.memberCount === 2)!;
    await register(ctx, 'Pat');
    const { groupId } = await ctx.api.joinPod(pod.id, { displayName: 'Pat', address: 'Locker' });
    vi.setSystemTime(new Date('2026-12-12T10:00:00Z'));
    // 2 demo members remain, which is below the minimum: no draw, no crash.
    expect((await ctx.api.getGroup(groupId!)).myStatus).toBe('out');
  });

  it('leavePod removes the member and the pod count drops', async () => {
    const pod = (await ctx.api.listPods({ band: 'under-500' })).find((p) => p.memberCount === 2)!;
    await register(ctx, 'Pat');
    const { groupId } = await ctx.api.joinPod(pod.id, { displayName: 'Pat', address: 'Locker' });
    await ctx.api.leavePod(pod.id);
    expect((await ctx.api.listPods()).find((p) => p.id === pod.id)).toMatchObject({ memberCount: 2, joined: false });
    await rejects(ctx.api.getGroup(groupId!), 'FORBIDDEN');
    await ctx.api.leavePod(pod.id);
    await rejects(ctx.api.leavePod('pod_nope'), 'NOT_FOUND');
  });
});

describe('reminders', () => {
  it('creates REMINDER notices once when a deadline is within 2 days', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
    await register(ctx, 'Olga');
    const g = await ctx.api.createGroup({
      name: 'R', budgetMin: 100, budgetMax: 500, currency: 'INR', wishlistDeadline: '2026-12-18', drawDate: '2026-12-20',
      allowReciprocal: false, organiserParticipates: true,
    });
    await ctx.api.getGroup(g.id);
    expect(await ctx.api.listNotices(g.id)).toEqual([]);
    vi.setSystemTime(new Date('2026-12-17T10:00:00Z'));
    await ctx.api.getGroup(g.id);
    await ctx.api.listGroups();
    const notes = (await ctx.api.listNotices(g.id)).filter((n) => n.kind === 'REMINDER');
    expect(notes).toHaveLength(1);
    expect(notes[0]!.text).toContain('2026-12-18');
    vi.setSystemTime(new Date('2026-12-19T10:00:00Z'));
    await ctx.api.getGroup(g.id);
    const later = (await ctx.api.listNotices(g.id)).filter((n) => n.kind === 'REMINDER');
    expect(later).toHaveLength(2); // the draw-date reminder joins the wishlist one
    await ctx.api.getGroup(g.id);
    expect((await ctx.api.listNotices(g.id)).filter((n) => n.kind === 'REMINDER')).toHaveLength(2);
  });
});

describe('gift ideas (FR-11.3)', () => {
  it('is disabled unless the flag is on', async () => {
    const id = await setupGroup(ctx, ['Pat', 'Quinn']);
    await ctx.api.runDraw(id);
    expect(await ctx.api.getGiftIdeas(id)).toEqual({ enabled: false, ideas: [], source: 'sample' });
  });

  it('returns 3 to 5 plain ideas from the receiver wishlist without their identity', async () => {
    vi.stubEnv('VITE_FEATURE_IDEAS', 'true');
    const names = ['Olga', 'Pat', 'Quinn'];
    const id = await setupGroup(ctx, ['Pat', 'Quinn']);
    for (const n of names) {
      await as(ctx, n);
      await ctx.api.saveWishlist(id, [1, 2, 3].map((i) => ({ id: `w${i}`, title: `Gadget ${i}`, price: 100 * i })));
    }
    await as(ctx, 'Olga');
    await rejects(ctx.api.getGiftIdeas(id), 'CONFLICT');
    await ctx.api.runDraw(id);
    const gives = await whoGivesTo(ctx, names);
    for (const n of names) {
      await as(ctx, n);
      const res = await ctx.api.getGiftIdeas(id);
      expect(res.enabled).toBe(true);
      expect(res.source).toBe('sample');
      expect(res.ideas.length).toBeGreaterThanOrEqual(3);
      expect(res.ideas.length).toBeLessThanOrEqual(5);
      const joined = res.ideas.join(' ');
      for (const other of names) expect(joined).not.toContain(other);
      expect(joined).not.toContain(gives[n]!);
      expect(joined).toContain('Gadget');
    }
  });

  it('flags a wishlist item above the budget', async () => {
    vi.stubEnv('VITE_FEATURE_IDEAS', 'true');
    const id = await setupGroup(ctx, ['Pat', 'Quinn']);
    for (const n of ['Olga', 'Pat', 'Quinn']) {
      await as(ctx, n);
      await ctx.api.saveWishlist(id, [{ id: 'a', title: 'Fancy watch', price: 9000 }, { id: 'b', title: 'Socks', price: 200 }, { id: 'c', title: 'Mug', price: 300 }]);
    }
    await as(ctx, 'Olga');
    await ctx.api.runDraw(id);
    const res = await ctx.api.getGiftIdeas(id);
    expect(res.ideas.some((i) => i.includes('Fancy watch') && i.includes('above the budget'))).toBe(true);
  });
});
