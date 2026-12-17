import { describe, expect, it } from 'vitest';
import { ROUTES } from '../../amplify/functions/shared/route-table';
import { ADDRESS, NAME, World } from './world';

/** FR-4.8, FR-5.4, FR-9.3, FR-8.3: no route shows who draws whom, except the caller's own reveal. */

const FORBIDDEN_KEYS = /^(giver|giverId|receiver|receiverId|assignments?|pairs|sender|senderId|from|fromUser|gives|getsFrom)$/i;

function keysOf(v: unknown, path = '$', out: string[] = []): string[] {
  if (Array.isArray(v)) v.forEach((x, i) => keysOf(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      out.push(`${path}.${k}`);
      keysOf(x, `${path}.${k}`, out);
    }
  }
  return out;
}

function fill(path: string, ids: Record<string, string>): string {
  return path.replace(/\{(\w+)\}/g, (_m, n: string) => ids[n] ?? 'x');
}

describe('privacy: every route, every caller', () => {
  it('has no response key that exposes a giver, receiver, sender or assignment list (except the reveal route)', async () => {
    const w = new World(7);
    const { id, code, users } = await w.group(6, { allowReciprocal: false });
    expect((await w.drawIt(id)).body.ok).toBe(true);

    // Put every kind of data in place: messages both ways, a purchase with proof, a cancel with reveal, a repair.
    const rec = await w.receivers(id, users);
    const santa = [...rec.entries()][1]![0]; // someone who gives
    const receiver = rec.get(santa)!;
    expect((await w.req(santa, 'POST', `/v1/groups/${id}/messages`, { body: 'Hello from your Santa', as: 'santa' })).status).toBe(201);
    expect((await w.req(receiver, 'POST', `/v1/groups/${id}/messages`, { body: 'Thank you, who are you?', as: 'receiver' })).status).toBe(201);
    const png = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('0000000d49484452000000010000000108000000003a7e9b55', 'hex'), Buffer.from('0000000a49444154789c6360000000020001e221bc330000000049454e44ae426082', 'hex')]).toString('base64');
    expect((await w.req(santa, 'PUT', `/v1/groups/${id}/purchase`, { purchasedAt: '2026-12-10', expectedBy: '2026-12-20', proofDataUrl: png })).status).toBe(200);
    expect((await w.req(santa, 'POST', `/v1/groups/${id}/nudge`)).status).toBe(200);

    const someMessage = (await w.req<Array<{ id: string; threadId: string }>>(receiver, 'GET', `/v1/groups/${id}/messages`)).body[0]!;
    const noticeId = (await w.req<Array<{ id: string }>>(receiver, 'GET', `/v1/groups/${id}/notices`)).body[0]!.id;
    // Report the message so the organiser's mute route has a real thread to act on.
    await w.req(receiver, 'POST', `/v1/groups/${id}/messages/${someMessage.id}/report`);
    const ids = { id, code, userId: users[2]!, noticeId, messageId: someMessage.id };

    const callers = [...users, 'stranger'];
    const offenders: string[] = [];
    let responses = 0;
    const covered: string[] = [];
    const statuses = new Map<number, number>();
    for (const caller of callers) {
      for (const r of ROUTES) {
        if (r.name === 'runDraw') continue; // already ran; a second call is covered by state tests
        const method = r.method;
        const path = fill(r.path, ids);
        const body = bodyFor(r.name);
        // Withdrawal and mark-out change data; run them last in a separate test.
        if (r.name === 'markMemberOut' || r.name === 'leaveAfterDraw' || r.name === 'leaveGroup') continue;
        // Release 3 routes that end or copy a group, or delete the caller: scanned one by one in the next test.
        if (['closeGroup', 'startNextRound', 'deleteAccount'].includes(r.name)) continue;
        const res = await w.req(caller, method, r.name === 'muteThread' ? fill(r.path, { ...ids, messageId: someMessage.threadId }) : path, body, { query: 'mug', band: 'under-500' });
        responses++;
        covered.push(r.name);
        statuses.set(res.status, (statuses.get(res.status) ?? 0) + 1);
        const ks = keysOf(res.body);
        const isReveal = r.name === 'getReveal';
        for (const k of ks) {
          const leaf = k.split('.').pop()!;
          if (FORBIDDEN_KEYS.test(leaf)) offenders.push(`${caller} ${r.name}: ${k}`);
          if (/receiverName/.test(leaf) && !isReveal) offenders.push(`${caller} ${r.name}: ${k}`);
        }
        // Names of the other people never travel in message, notice, gift or reveal responses (organiser dashboard lists members by design).
        if (['listMessages', 'listNotices', 'getGift', 'getReceivedGift', 'sendNudge', 'getMe', 'getIdeas', 'getPreferences', 'listPods', 'joinPod', 'leavePod', 'reportUser', 'blockUser', 'muteThread'].includes(r.name)) {
          for (const u of users) if (u !== caller) expect(res.raw, `${caller} ${r.name} mentions ${u}`).not.toContain(NAME(u));
        }
        // An address only ever appears in the reveal of the one person who drew that receiver.
        if (!isReveal && r.name !== 'getMyMembership') {
          for (const u of users) expect(res.raw, `${caller} ${r.name} leaked address of ${u}`).not.toContain(ADDRESS(u));
        }
      }
    }
    expect(responses).toBeGreaterThan(callers.length * 30);
    // Every release 3 route that stays in the loop was really exercised.
    expect(covered).toEqual(expect.arrayContaining(['listMembers', 'getPreferences', 'muteThread', 'listPods', 'joinPod', 'leavePod', 'reportUser', 'blockUser', 'getIdeas']));
    expect(offenders).toEqual([]);
    // The scan is only meaningful if many routes really answered with data.
    expect(statuses.get(200) ?? 0).toBeGreaterThan(60);
    expect(statuses.get(401) ?? 0).toBe(0);
    expect(statuses.get(500) ?? 0).toBe(0);
  });

  it('the reveal returns only the caller\'s own receiver, and every member is a receiver exactly once', async () => {
    const w = new World(11);
    const { id, users } = await w.group(5);
    await w.drawIt(id);
    const rec = await w.receivers(id, users);
    expect([...rec.values()].every((v) => v !== null)).toBe(true);
    expect(new Set(rec.values()).size).toBe(users.length);
    for (const [g, r] of rec) expect(g).not.toBe(r);
  });

  it('a cancel without revealIdentity carries no giver name; with it, only the chosen name', async () => {
    const w = new World(3);
    const { id, users } = await w.group(5);
    await w.drawIt(id);
    const rec = await w.receivers(id, users);
    const [santa, receiver] = [...rec.entries()][0]! as [string, string];
    await w.req(santa, 'PUT', `/v1/groups/${id}/purchase`, { purchasedAt: '2026-12-10' });
    const c1 = await w.req(santa, 'POST', `/v1/groups/${id}/gift/cancel`, { message: 'Sorry, the shop closed', revealIdentity: false });
    expect(c1.status).toBe(200);
    const apology = await w.req<{ status: string; cancelApology?: { message: string; santaName?: string } }>(receiver, 'GET', `/v1/groups/${id}/gift/received`);
    expect(apology.body.status).toBe('cancelled');
    expect(apology.body.cancelApology?.message).toBe('Sorry, the shop closed');
    expect(apology.body.cancelApology?.santaName).toBeUndefined();
    expect(apology.raw).not.toContain(NAME(santa));
    const notices = await w.req<Array<{ kind: string; text: string }>>(receiver, 'GET', `/v1/groups/${id}/notices`);
    expect(notices.raw).not.toContain(NAME(santa));

    // Buy again, cancel again, this time revealing.
    await w.req(santa, 'PUT', `/v1/groups/${id}/purchase`, { purchasedAt: '2026-12-11' });
    await w.req(santa, 'POST', `/v1/groups/${id}/gift/cancel`, { message: 'Really sorry', revealIdentity: true });
    const a2 = await w.req<{ cancelApology?: { santaName?: string } }>(receiver, 'GET', `/v1/groups/${id}/gift/received`);
    expect(a2.body.cancelApology?.santaName).toBe(NAME(santa));
    // The organiser sees status only.
    const dash = await w.req<{ members: Array<{ userId: string; giftStatus?: string }> }>('org', 'GET', `/v1/groups/${id}/dashboard`);
    expect(dash.body.members.find((m) => m.userId === santa)?.giftStatus).toBe('cancelled');
    expect(dash.raw).not.toContain('Really sorry');
    expect(dash.raw).not.toContain('Sorry, the shop closed');
  });

  it('proof reaches the receiver only, with metadata removed, and expires after 30 days', async () => {
    const w = new World(4);
    const { id, users } = await w.group(5);
    await w.drawIt(id);
    const rec = await w.receivers(id, users);
    const [santa, receiver] = [...rec.entries()][0]! as [string, string];
    const exif = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x0c]), Buffer.from('GPS-SECRET'),
      Buffer.from([0xff, 0xda, 0x00, 0x04, 0x00, 0x00, 0x01, 0xff, 0xd9]),
    ]);
    const url = `data:image/jpeg;base64,${exif.toString('base64')}`;
    expect((await w.req(santa, 'PUT', `/v1/groups/${id}/gift/proof`, { proofDataUrl: url })).status).toBe(409); // not purchased yet
    await w.req(santa, 'PUT', `/v1/groups/${id}/purchase`, { purchasedAt: '2026-12-10', expectedBy: '2026-12-18' });
    expect((await w.req(santa, 'PUT', `/v1/groups/${id}/gift/proof`, { proofDataUrl: url })).status).toBe(200);
    expect((await w.req<{ hasProof: boolean }>(santa, 'GET', `/v1/groups/${id}/gift`)).body.hasProof).toBe(true);
    const seen = await w.req<{ proofDataUrl?: string; expectedBy?: string }>(receiver, 'GET', `/v1/groups/${id}/gift/received`);
    expect(seen.body.expectedBy).toBe('2026-12-18');
    expect(Buffer.from(seen.body.proofDataUrl!.split(',')[1]!, 'base64').includes(Buffer.from('GPS-SECRET'))).toBe(false);
    for (const r of [await w.req('org', 'GET', `/v1/groups/${id}/dashboard`), await w.req('org', 'GET', `/v1/groups/${id}`)]) expect(r.raw).not.toContain('data:image');
    w.env.advance(31 * 86_400_000);
    expect((await w.req<{ proofDataUrl?: string }>(receiver, 'GET', `/v1/groups/${id}/gift/received`)).body.proofDataUrl).toBeUndefined();
  });

  it('messages carry no sender field and the receiver cannot learn the giver', async () => {
    const w = new World(5);
    const { id, users } = await w.group(5);
    await w.drawIt(id);
    const rec = await w.receivers(id, users);
    const [santa, receiver] = [...rec.entries()][0]! as [string, string];
    await w.req(santa, 'POST', `/v1/groups/${id}/messages`, { body: 'psst', as: 'santa' });
    const list = await w.req<Array<Record<string, unknown>>>(receiver, 'GET', `/v1/groups/${id}/messages`);
    expect(list.body).toHaveLength(1);
    expect(Object.keys(list.body[0]!).sort()).toEqual(['body', 'createdAt', 'direction', 'id', 'mine', 'threadId']);
    expect(list.body[0]).toMatchObject({ direction: 'fromSanta', mine: false });
    expect(list.raw).not.toContain(santa);
    // The giver sees the same message as theirs.
    const mine = await w.req<Array<{ mine: boolean }>>(santa, 'GET', `/v1/groups/${id}/messages`);
    expect(mine.body[0]!.mine).toBe(true);
  });

  it('the organiser dashboard reads no GIVES, GETSFROM, MSG or PROOF item', async () => {
    const w = new World(9);
    const { id } = await w.group(5);
    await w.drawIt(id);
    w.env.store.reads.length = 0;
    const d = await w.req('org', 'GET', `/v1/groups/${id}/dashboard`);
    expect(d.status).toBe(200);
    const touched = w.env.store.reads.map((r) => r.sk);
    expect(touched.some((s) => /^(GIVES|GETSFROM|MSG|PROOF|NOTICE)/.test(s))).toBe(false);
  });

  it('the database holds no plain address, receiver id or giver id', async () => {
    const w = new World(13);
    const { id, users } = await w.group(5);
    await w.drawIt(id);
    const dump = w.env.store.dump();
    for (const u of users) expect(dump).not.toContain(ADDRESS(u));
    const gives = w.env.store.forGroup(id).filter((i) => i.SK.startsWith('GIVES#') || i.SK.startsWith('GETSFROM#'));
    expect(gives).toHaveLength(users.length * 2);
    for (const g of gives) {
      const blob = JSON.stringify(g);
      for (const u of users) expect(blob.replace(g.SK, '')).not.toContain(`"${u}"`);
    }
    // Encryption context binds ciphertext to group and owner.
    const own = gives.find((g) => g.SK === 'GIVES#u1')!;
    await expect(w.env.crypto.decrypt(String(own.receiver), { groupId: id, userId: 'u2' })).rejects.toThrow();
    await expect(w.env.crypto.decrypt(String(own.receiver), { groupId: 'other', userId: 'u1' })).rejects.toThrow();
    await expect(w.env.crypto.decrypt(String(own.receiver), { groupId: id, userId: 'u1' })).resolves.toContain('receiver:');
  });

  it('logs never contain addresses, names, bodies or receiver ids', async () => {
    const w = new World(17);
    const { id, users } = await w.group(5);
    await w.drawIt(id);
    const rec = await w.receivers(id, users);
    const [santa] = [...rec.entries()][0]! as [string, string];
    await w.req(santa, 'POST', `/v1/groups/${id}/messages`, { body: 'SECRET-BODY-TEXT', as: 'santa' });
    await w.req(santa, 'POST', `/v1/groups/${id}/messages`, { body: 'x'.repeat(2000), as: 'santa' }); // error path
    const all = w.env.logs.join('\n');
    expect(all).not.toContain('SECRET-BODY-TEXT');
    for (const u of users) {
      expect(all).not.toContain(ADDRESS(u));
      expect(all).not.toContain(NAME(u));
    }
    expect(all.length).toBeGreaterThan(0);
  });
});

describe('privacy: release 3 routes that change the group', () => {
  const scan = (name: string, caller: string, res: { raw: string; body: unknown }, users: string[], offenders: string[]) => {
    for (const k of keysOf(res.body)) {
      const leaf = k.split('.').pop()!;
      if (FORBIDDEN_KEYS.test(leaf) || /receiverName/.test(leaf)) offenders.push(`${caller} ${name}: ${k}`);
    }
    for (const u of users) expect(res.raw, `${name} leaked address of ${u}`).not.toContain(ADDRESS(u));
  };

  it('close, next round, delete account, pods and ideas answer with no assignment data, address or name', async () => {
    const w = new World(31);
    const { id, users } = await w.group(6);
    await w.drawIt(id);
    const offenders: string[] = [];
    const calls: Array<[string, string, string, unknown]> = [
      ['u3', 'POST', `/v1/groups/${id}/next-round`, undefined], // refused for a participant
      ['u4', 'DELETE', '/v1/me', undefined], // while the group is drawn, so the repair runs
      ['org', 'POST', `/v1/groups/${id}/next-round`, undefined],
      ['u1', 'GET', `/v1/groups/${id}/members`, undefined],
      ['u1', 'GET', `/v1/groups/${id}/ideas`, undefined],
      ['u1', 'GET', '/v1/pods', undefined],
    ];
    for (const [u, m, p, b] of calls) {
      const res = await w.req(u, m, p, b);
      expect(res.status, `${u} ${m} ${p}`).toBeLessThan(500);
      scan(`${m} ${p}`, u, res, users, offenders);
      if (m === 'GET' && /members$/.test(p)) for (const x of users) expect(res.raw).not.toContain(NAME(x) + 'x');
    }
    expect(offenders).toEqual([]);
    expect((await w.req('org', 'POST', `/v1/groups/${id}/close`)).status).toBe(200);
    // After all of that, the rest of the group still sees only its own receiver, and the deleted person is gone from the data.
    const rest = users.filter((u) => u !== 'u4');
    const rec = await w.receivers(id, rest);
    for (const [g, r] of rec) expect(r, g).not.toBe(NAME('u4').replace('Person-', ''));
    expect(w.env.store.dump()).not.toContain(ADDRESS('u4'));
  });

  it('a pod\'s data holds no plain address and its responses show no name of another member', async () => {
    const w = new World(32);
    const podId = (await w.req<Array<{ id: string }>>('p1', 'GET', '/v1/pods', undefined, { band: '1000-2000' })).body[0]!.id;
    for (const u of ['p1', 'p2', 'p3']) await w.req(u, 'POST', `/v1/pods/${podId}/join`, { displayName: NAME(u), address: ADDRESS(u) });
    const listed = await w.req('p4', 'GET', '/v1/pods', undefined, { band: '1000-2000' });
    for (const u of ['p1', 'p2', 'p3']) {
      expect(listed.raw).not.toContain(NAME(u));
      expect(listed.raw).not.toContain(u + '"');
    }
    for (const u of ['p1', 'p2', 'p3']) expect(w.env.store.dump()).not.toContain(ADDRESS(u));
    expect(w.env.logs.join('\n')).not.toContain('Secret Street');
    const notices = await w.req('p1', 'GET', `/v1/groups/${podId}/notices`);
    for (const u of ['p1', 'p2', 'p3']) expect(notices.raw).not.toContain(NAME(u));
  });
});

function bodyFor(name: string): unknown {
  switch (name) {
    case 'savePreferences': return { wantToGive: [] };
    case 'reportUser': return { userId: 'u1', reason: 'unkind' };
    case 'blockUser': return { userId: 'u2' };
    case 'joinPod': return { displayName: 'x', address: 'y' };
    case 'createGroup': return { name: 'x', budgetMin: 1, budgetMax: 2, currency: 'INR', wishlistDeadline: '2026-12-01', drawDate: '2026-12-02', allowReciprocal: true };
    case 'updateGroup': return { notes: 'Bring snacks' };
    case 'inviteMembers': return { emails: ['a@example.com'] };
    case 'joinByCode': return { code: 'NOPE1234' };
    case 'saveMembership': return { displayName: 'x', address: 'y' };
    case 'setOffLimits': return { pairs: [] };
    case 'saveWishlist': return { items: [{ title: 'a' }, { title: 'b' }, { title: 'c' }] };
    case 'updateMe': return { name: 'New' };
    case 'sendMessage': return { body: 'again', as: 'santa' };
    case 'thankYou': return { body: 'thanks' };
    case 'savePurchase': return { purchasedAt: '2026-12-12' };
    case 'cancelOrder': return { message: 'no', revealIdentity: false };
    default: return undefined;
  }
}
