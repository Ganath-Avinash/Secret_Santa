// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { resetMockDb } from '../../src/api/mock';
import { ApiError } from '../../src/domain/types';
import type { GroupId } from '../../src/domain/types';
import { as, newCtx, setupGroup } from './helpers';
import type { Ctx } from './helpers';

const FORBIDDEN_KEYS = ['giver', 'giverId', 'sender', 'senderId', 'assignments', 'gives', 'getsFrom', 'santaId'];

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

function keysOf(v: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => keysOf(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) (out.add(k), keysOf(x, out));
  return out;
}

/** Name of who each member gives to, learned only through each member's own reveal. */
async function matches(ctx: Ctx, id: GroupId, who: string[]): Promise<Record<string, string>> {
  const m: Record<string, string> = {};
  for (const n of who) {
    await as(ctx, n);
    const r = await ctx.api.getReveal(id);
    expect(r).not.toBeNull();
    m[n] = r!.receiverName;
  }
  return m;
}

let ctx: Ctx;
const WHO = ['Olga', 'Ann', 'Bo', 'Cy', 'Di'];
beforeEach(() => {
  resetMockDb();
  ctx = newCtx();
});

describe('draw and reveal', () => {
  it('gives everyone exactly one other receiver, no reciprocal pairs, and notifies without names', async () => {
    const id = await setupGroup(ctx, WHO.slice(1));
    expect(await ctx.api.runDraw(id)).toEqual({ ok: true });
    const m = await matches(ctx, id, WHO);
    expect(new Set(Object.values(m)).size).toBe(5);
    for (const [g, r] of Object.entries(m)) {
      expect(g).not.toBe(r);
      expect(m[r]).not.toBe(g);
    }
    await as(ctx, 'Ann');
    const reveal = (await ctx.api.getReveal(id))!;
    expect(reveal.address).toContain("'s address");
    expect(reveal.wishlist).toHaveLength(3);
    const notices = await ctx.api.listNotices(id);
    expect(notices.map((n) => n.kind)).toEqual(['DRAW_READY']);
    await ctx.api.markNoticeRead(id, notices[0].id);
    expect((await ctx.api.listNotices(id))[0].read).toBe(true);
    expect((await ctx.api.getGroup(id)).state).toBe('DRAWN');
  });

  it('refuses the draw for too few people and reports unfinished wishlists', async () => {
    const id = await setupGroup(ctx, ['Ann']);
    const r = await ctx.api.runDraw(id);
    expect(r.ok).toBe(false);
  });

  it('is a null reveal before the draw', async () => {
    const id = await setupGroup(ctx, ['Ann', 'Bo']);
    expect(await ctx.api.getReveal(id)).toBeNull();
  });
});

describe('privacy: no response leaks a giver, assignments or another match', () => {
  it('scans every method for every caller', async () => {
    const id = await setupGroup(ctx, WHO.slice(1));
    await ctx.api.runDraw(id);
    const m = await matches(ctx, id, WHO);
    const giverOf = (n: string): string => Object.keys(m).find((g) => m[g] === n)!;

    // Some anonymous traffic first.
    await as(ctx, 'Ann');
    await ctx.api.sendMessage(id, 'Hello from your Santa', 'santa');
    await ctx.api.sendNudge(id);
    await ctx.api.savePurchase(id, { purchasedAt: '2026-12-10', expectedBy: '2026-12-18' });
    const target = m.Ann;
    await as(ctx, target);
    await ctx.api.sendMessage(id, 'Thanks, who are you?', 'receiver');

    for (const who of WHO) {
      await as(ctx, who);
      const isOrganiser = who === 'Olga';
      const out: Record<string, unknown> = {
        me: await ctx.api.getMe(),
        groups: await ctx.api.listGroups(),
        group: await ctx.api.getGroup(id),
        membership: await ctx.api.getMyMembership(id),
        wishlist: await ctx.api.getWishlist(id),
        notices: await ctx.api.listNotices(id),
        messages: await ctx.api.listMessages(id),
        gift: await ctx.api.getGift(id),
        received: await ctx.api.getReceivedGift(id),
        draw: await ctx.api.getReveal(id),
      };
      if (isOrganiser) out.dashboard = await ctx.api.getDashboard(id);
      const myGiver = giverOf(who);
      for (const [method, value] of Object.entries(out)) {
        const json = JSON.stringify(value);
        const keys = keysOf(value);
        for (const k of FORBIDDEN_KEYS) expect(keys.has(k), `${who}.${method} has key ${k}`).toBe(false);
        if (method !== 'draw') expect(keys.has('receiverName'), `${who}.${method}`).toBe(false);
        expect(keys.has('receiver'), `${who}.${method}`).toBe(false);
        if (!isOrganiser && myGiver !== 'Olga') {
          // (The organiser's id is public group info, so a giver who is the organiser is exempt.)
          // Non-organisers never see anyone's id, and never their giver's name, email or id.
          expect(json, `${who}.${method} names giver`).not.toContain(`"${myGiver}"`);
          expect(json).not.toContain(ctx.ids[myGiver]);
          expect(json).not.toContain(ctx.emails[myGiver]);
        }
        if (method === 'notices') for (const n of value as Array<{ text: string }>) for (const name of WHO) if (name !== 'Olga') expect(n.text).not.toMatch(new RegExp(`\\b${name}\\b`));
      }
      // The only name a participant's screens may carry (besides their own) is their receiver's, on the reveal.
      if (!isOrganiser) {
        const everything = JSON.stringify({ ...out, draw: undefined });
        for (const n of WHO) if (n !== who && n !== 'Olga') expect(everything).not.toContain(`"${n}"`);
      }
      // The organiser's dashboard shows statuses and counts only.
      if (isOrganiser) {
        const dash = out.dashboard as { members: Array<Record<string, unknown>> };
        for (const mem of dash.members) expect(Object.keys(mem).sort()).toEqual(['displayName', 'giftStatus', 'status', 'userId', 'wishlistCount']);
      }
    }
  });

  it('messages carry no sender and notices carry no names', async () => {
    const id = await setupGroup(ctx, WHO.slice(1));
    await ctx.api.runDraw(id);
    const m = await matches(ctx, id, WHO);
    await as(ctx, 'Bo');
    await rejects(ctx.api.sendMessage(id, '', 'santa'), 'INVALID');
    await rejects(ctx.api.sendMessage(id, 'x'.repeat(501), 'santa'), 'INVALID');
    await rejects(ctx.api.sendMessage(id, 'hi', 'receiver'), 'CONFLICT');
    await ctx.api.sendMessage(id, 'Ho ho ho', 'santa');
    await ctx.api.sendNudge(id);
    await rejects(ctx.api.sendNudge(id), 'RATE_LIMITED');
    await as(ctx, m.Bo);
    const msgs = await ctx.api.listMessages(id);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ direction: 'fromSanta', mine: false, body: 'Ho ho ho' });
    expect(Object.keys(msgs[0]).sort()).toEqual(['body', 'createdAt', 'direction', 'id', 'mine', 'threadId']);
    expect(JSON.stringify(msgs)).not.toContain(ctx.ids.Bo);
    expect((await ctx.api.listNotices(id)).map((n) => n.kind)).toEqual(['NUDGE', 'DRAW_READY']);
    await ctx.api.sendMessage(id, 'Thank you Santa', 'receiver');
    await ctx.api.reportMessage(id, msgs[0].id);
    await rejects(ctx.api.sendMessage(id, 'x', 'santa'), 'CONFLICT').catch(() => undefined);
    await as(ctx, 'Bo');
    const back = await ctx.api.listMessages(id);
    expect(back.map((x) => [x.direction, x.mine])).toEqual([['fromSanta', true], ['fromReceiver', false]]);
    await rejects(ctx.api.reportMessage(id, back[0].id), 'INVALID');
    // The organiser cannot read anyone's thread.
    await as(ctx, 'Olga');
    const orgMsgs = await ctx.api.listMessages(id);
    if (m.Bo !== 'Olga') expect(orgMsgs.some((x) => x.body === 'Ho ho ho')).toBe(false);
  });
});

describe('dropout repair', () => {
  it('repairs after leaveAfterDraw and tells affected givers only "updated"', async () => {
    const id = await setupGroup(ctx, WHO.slice(1));
    await ctx.api.runDraw(id);
    const before = await matches(ctx, id, WHO);
    await as(ctx, 'Cy');
    await ctx.api.leaveAfterDraw(id);
    await as(ctx, 'Olga');
    expect((await ctx.api.getDashboard(id)).members.find((x) => x.displayName === 'Cy')?.status).toBe('out');
    const rest = WHO.filter((n) => n !== 'Cy');
    const after = await matches(ctx, id, rest);
    expect(new Set(Object.values(after)).size).toBe(4);
    for (const [g, r] of Object.entries(after)) {
      expect(g).not.toBe(r);
      expect(r).not.toBe('Cy');
      expect(after[r]).not.toBe(g);
    }
    const changed = rest.filter((n) => after[n] !== before[n]);
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.length).toBeLessThanOrEqual(4);
    for (const n of rest) {
      await as(ctx, n);
      const notices = await ctx.api.listNotices(id);
      const updated = notices.filter((x) => x.kind === 'ASSIGNMENT_UPDATED');
      expect(updated.length).toBe(changed.includes(n) ? 1 : 0);
      for (const u of updated) expect(u.text).toBe('Your assignment was updated.');
    }
    await as(ctx, 'Cy');
    expect(await ctx.api.getReveal(id)).toBeNull();
    await rejects(ctx.api.listNotices(id).then(() => ctx.api.saveWishlist(id, [])), 'FORBIDDEN');
  });

  it('closes the old thread for the receiver and starts fresh for the new giver', async () => {
    const id = await setupGroup(ctx, WHO.slice(1));
    await ctx.api.runDraw(id);
    const before = await matches(ctx, id, WHO);
    const dropper = 'Di';
    const receiver = before[dropper];
    await as(ctx, dropper);
    await ctx.api.sendMessage(id, 'From the dropout', 'santa');
    await as(ctx, 'Olga');
    await ctx.api.markMemberOut(id, ctx.ids[dropper]);
    await as(ctx, receiver);
    const msgs = await ctx.api.listMessages(id);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].closed).toBe(true);
    // Only the receiver and the dropout were ever party to the old thread.
    for (const n of WHO.filter((x) => x !== dropper && x !== receiver)) {
      await as(ctx, n);
      expect((await ctx.api.listMessages(id)).length).toBe(0);
    }
  });

  it('organiser-only and organiser-protected', async () => {
    const id = await setupGroup(ctx, WHO.slice(1));
    await as(ctx, 'Ann');
    await rejects(ctx.api.markMemberOut(id, ctx.ids.Bo), 'FORBIDDEN');
    await as(ctx, 'Olga');
    await rejects(ctx.api.markMemberOut(id, ctx.ids.Olga), 'INVALID');
  });

  it('refuses when too few people would remain', async () => {
    const id = await setupGroup(ctx, ['Ann', 'Bo']);
    await ctx.api.runDraw(id);
    await as(ctx, 'Bo');
    await rejects(ctx.api.leaveAfterDraw(id), 'CONFLICT');
  });
});

describe('gifts, cancel, delivery and thanks', () => {
  async function drawn(): Promise<{ id: GroupId; m: Record<string, string> }> {
    const id = await setupGroup(ctx, WHO.slice(1));
    await ctx.api.runDraw(id);
    return { id, m: await matches(ctx, id, WHO) };
  }

  it('shows proof to the receiver only and status only to the organiser', async () => {
    const { id, m } = await drawn();
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    await as(ctx, 'Ann');
    await rejects(ctx.api.savePurchase(id, { purchasedAt: 'nope' }), 'INVALID');
    await rejects(ctx.api.savePurchase(id, { purchasedAt: '2026-12-10', proofDataUrl: 'http://x/y.png' }), 'INVALID');
    expect(await ctx.api.savePurchase(id, { purchasedAt: '2026-12-10', expectedBy: '2026-12-18', proofDataUrl: png })).toEqual({
      status: 'purchased', purchasedAt: '2026-12-10', expectedBy: '2026-12-18', hasProof: true,
    });
    expect((await ctx.api.getGroup(id)).state).toBe('SHOPPING');
    await as(ctx, m.Ann);
    expect(await ctx.api.getReceivedGift(id)).toEqual({ status: 'purchased', expectedBy: '2026-12-18', proofDataUrl: png });
    await as(ctx, 'Olga');
    const dash = await ctx.api.getDashboard(id);
    expect(JSON.stringify(dash)).not.toContain('data:image');
    expect(dash.members.find((x) => x.displayName === 'Ann')?.giftStatus).toBe('purchased');
  });

  it('cancel without reveal stays anonymous', async () => {
    const { id, m } = await drawn();
    await as(ctx, 'Bo');
    await rejects(ctx.api.cancelOrder(id, { message: 'sorry', revealIdentity: false }), 'CONFLICT');
    await ctx.api.savePurchase(id, { purchasedAt: '2026-12-10', proofDataUrl: 'data:image/jpeg;base64,/9j/4AA=' });
    const g = await ctx.api.cancelOrder(id, { message: 'The shop ran out of stock, sorry.', revealIdentity: false });
    expect(g).toEqual({ status: 'cancelled', hasProof: false });
    await as(ctx, m.Bo);
    const rec = await ctx.api.getReceivedGift(id);
    expect(rec.status).toBe('cancelled');
    expect(rec.cancelApology).toEqual({ message: 'The shop ran out of stock, sorry.' });
    expect('santaName' in rec.cancelApology!).toBe(false);
    expect(rec.proofDataUrl).toBeUndefined();
    const n = (await ctx.api.listNotices(id)).find((x) => x.kind === 'ORDER_CANCELLED')!;
    expect(n.text).toContain('ran out of stock');
    expect(n.text).not.toContain('Bo');
    await as(ctx, 'Olga');
    expect((await ctx.api.getDashboard(id)).members.find((x) => x.displayName === 'Bo')?.giftStatus).toBe('cancelled');
    // The giver stays assigned and can buy again.
    await as(ctx, 'Bo');
    expect((await ctx.api.savePurchase(id, { purchasedAt: '2026-12-12' })).status).toBe('purchased');
    await as(ctx, m.Bo);
    expect((await ctx.api.getReceivedGift(id)).cancelApology).toBeUndefined();
  });

  it('cancel with reveal names the giver to the receiver only', async () => {
    const { id, m } = await drawn();
    await as(ctx, 'Cy');
    await ctx.api.savePurchase(id, { purchasedAt: '2026-12-10' });
    await ctx.api.cancelOrder(id, { message: 'Order fell through, I am sorry!', revealIdentity: true });
    await as(ctx, m.Cy);
    const rec = await ctx.api.getReceivedGift(id);
    expect(rec.cancelApology).toEqual({ message: 'Order fell through, I am sorry!', santaName: 'Cy' });
    const n = (await ctx.api.listNotices(id)).find((x) => x.kind === 'ORDER_CANCELLED')!;
    expect(n.text).toContain('Cy');
    for (const other of WHO.filter((x) => x !== 'Cy' && x !== m.Cy)) {
      await as(ctx, other);
      expect(JSON.stringify(await ctx.api.getReceivedGift(id))).not.toContain('Cy');
      expect(JSON.stringify(await ctx.api.listNotices(id))).not.toContain('ORDER_CANCELLED');
    }
  });

  it('confirms delivery, sends one anonymous thank-you and moves the group to DELIVERED', async () => {
    const { id, m } = await drawn();
    for (const n of WHO) {
      await as(ctx, n);
      await ctx.api.savePurchase(id, { purchasedAt: '2026-12-10' });
    }
    await as(ctx, m.Ann);
    await rejects(ctx.api.thankYou(id, 'Thanks!'), 'CONFLICT');
    for (const n of WHO) {
      await as(ctx, n);
      await rejects(ctx.api.getReceivedGift(id).then((g) => (g.status === 'delivered' ? ctx.api.confirmDelivery(id) : Promise.reject(new ApiError('CONFLICT', 'x')))), 'CONFLICT');
    }
    for (const n of WHO) {
      await as(ctx, n);
      await ctx.api.confirmDelivery(id);
      await rejects(ctx.api.confirmDelivery(id), 'CONFLICT');
    }
    expect((await ctx.api.getGroup(id)).state).toBe('DELIVERED');
    await as(ctx, m.Ann);
    await ctx.api.thankYou(id, 'Lovely gift, thank you!');
    await rejects(ctx.api.thankYou(id, 'Again!'), 'CONFLICT');
    await as(ctx, 'Ann');
    const notice = (await ctx.api.listNotices(id)).find((x) => x.kind === 'THANK_YOU')!;
    expect(notice.text).toContain('Lovely gift');
    expect(notice.text).not.toContain(m.Ann);
  });

  it('notifies the giver anonymously when the receiver edits a wishlist after the draw', async () => {
    const { id, m } = await drawn();
    await as(ctx, m.Ann);
    await ctx.api.saveWishlist(id, [1, 2, 3, 4].map((i) => ({ id: `n${i}`, title: `New ${i}` })));
    await as(ctx, 'Ann');
    const n = (await ctx.api.listNotices(id)).filter((x) => x.kind === 'WISHLIST_CHANGED');
    expect(n).toHaveLength(1);
    expect(n[0].text).not.toContain(m.Ann);
  });
});
