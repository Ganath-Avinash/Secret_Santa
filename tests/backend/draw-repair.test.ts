import { describe, expect, it } from 'vitest';
import type { Dashboard, GroupDetail, MessageItem, Notice } from '../../src/domain/types';
import { World } from './world';

const givesSnapshot = (w: World, id: string) =>
  new Map(w.env.store.forGroup(id).filter((i) => /^(GIVES|GETSFROM)#/.test(i.SK)).map((i) => [i.SK, JSON.stringify(i)] as const));

const validCycle = (rec: Map<string, string | null>, members: string[]) => {
  const receivers = members.map((m) => rec.get(m));
  expect(receivers.every((r) => r && members.includes(r))).toBe(true);
  expect(new Set(receivers).size).toBe(members.length);
  for (const m of members) expect(rec.get(m)).not.toBe(m);
};

describe('draw through the handler', () => {
  it('gives everyone one receiver and one giver, never themselves, for several seeds and sizes', async () => {
    for (const [seed, n] of [[1, 4], [2, 7], [3, 12], [4, 30]] as const) {
      const w = new World(seed);
      const { id, users } = await w.group(n);
      const r = await w.drawIt(id);
      expect(r.body.ok, `seed ${seed} n ${n}`).toBe(true);
      validCycle(await w.receivers(id, users), users);
      // 30 members: 30 GIVES + 30 GETSFROM + 30 notices + group update fit in one transaction.
      if (n === 30) expect(w.env.store.transactCount).toBeGreaterThan(0);
    }
  });

  it('respects off-limits pairs in both directions and the reciprocal rule', async () => {
    for (let seed = 1; seed <= 25; seed++) {
      const w = new World(seed);
      const { id, users } = await w.group(5, { allowReciprocal: false });
      await w.req('org', 'PUT', `/v1/groups/${id}/offlimits`, { pairs: [['org', 'u1'], ['u2', 'u3']] });
      expect((await w.drawIt(id)).body.ok).toBe(true);
      const rec = await w.receivers(id, users);
      expect(rec.get('org')).not.toBe('u1');
      expect(rec.get('u1')).not.toBe('org');
      expect(rec.get('u2')).not.toBe('u3');
      expect(rec.get('u3')).not.toBe('u2');
      for (const [g, r] of rec) expect(rec.get(r!), `${g}<->${r}`).not.toBe(g);
    }
  });

  it('writes every assignment, notice and the state change in one transaction', async () => {
    const w = new World(40);
    const { id } = await w.group(6);
    const before = w.env.store.transactCount;
    await w.drawIt(id);
    expect(w.env.store.transactCount).toBe(before + 1);
    const notices = w.env.store.forGroup(id).filter((i) => i.kind === 'DRAW_READY');
    expect(notices).toHaveLength(6);
  });

  it('leaves the group undrawn when the transaction fails (conditional state)', async () => {
    const w = new World(41);
    const { id } = await w.group(5);
    // A concurrent edit lands between the read and the write.
    w.env.store.beforeTransact = () => {
      const meta = w.env.store.find(`GROUP#${id}`, 'META')!;
      meta.version = Number(meta.version) + 1;
    };
    const r = await w.drawIt(id);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ error: { code: 'CONFLICT' } });
    expect(w.env.store.forGroup(id).filter((i) => /^(GIVES|GETSFROM)#/.test(i.SK))).toHaveLength(0);
    expect(w.env.store.find(`GROUP#${id}`, 'META')!.state).not.toBe('DRAWN');
    // Trying again works.
    expect((await w.drawIt(id)).body.ok).toBe(true);
  });

  it('two draws at the same moment: exactly one wins', async () => {
    const w = new World(42);
    const { id } = await w.group(6);
    const [a, b] = await Promise.all([w.drawIt(id), w.drawIt(id)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(w.env.store.forGroup(id).filter((i) => i.SK.startsWith('GIVES#'))).toHaveLength(6);
  });

  it('only the organiser can draw', async () => {
    const w = new World(43);
    const { id } = await w.group(5);
    const r = await w.req('u1', 'POST', `/v1/groups/${id}/draw`);
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ error: { code: 'FORBIDDEN' } });
  });
});

describe('repair after a dropout', () => {
  it('changes only a few assignments, leaves the rest byte-identical, and tells only the affected givers', async () => {
    const w = new World(50);
    const { id, users } = await w.group(12);
    await w.drawIt(id);
    const before = givesSnapshot(w, id);
    const recBefore = await w.receivers(id, users);
    const dropout = 'u5';
    const dash0 = await w.req<Dashboard>('org', 'GET', `/v1/groups/${id}/dashboard`);
    const versionBefore = dash0.body.group.version;

    const r = await w.req('org', 'POST', `/v1/groups/${id}/members/${dropout}/out`);
    expect(r.status).toBe(200);

    const after = givesSnapshot(w, id);
    const survivors = users.filter((u) => u !== dropout);
    const recAfter = await w.receivers(id, survivors);
    validCycle(recAfter, survivors);

    const changedGivers = survivors.filter((u) => recAfter.get(u) !== recBefore.get(u));
    expect(changedGivers.length).toBeGreaterThan(0);
    expect(changedGivers.length).toBeLessThanOrEqual(5); // G, R and up to 2 bystanders, FR-6.3
    // Unchanged givers: their GIVES item is untouched, byte for byte (FR-6.5).
    for (const u of survivors.filter((x) => !changedGivers.includes(x))) {
      expect(after.get(`GIVES#${u}`)).toBe(before.get(`GIVES#${u}`));
    }
    expect(after.has(`GIVES#${dropout}`)).toBe(false);
    expect(after.has(`GETSFROM#${dropout}`)).toBe(false);

    // Notices: exactly the changed givers, text without names (FR-6.6).
    for (const u of survivors) {
      const n = (await w.req<Notice[]>(u, 'GET', `/v1/groups/${id}/notices`)).body.filter((x) => x.kind === 'ASSIGNMENT_UPDATED');
      expect(n.length, u).toBe(changedGivers.includes(u) ? 1 : 0);
      for (const x of n) expect(x.text).toBe('Your assignment was updated.');
    }

    // The dropout lost access; their address is gone; the version moved on.
    expect((await w.req(dropout, 'GET', `/v1/groups/${id}`)).status).toBe(403);
    const m = w.env.store.find(`GROUP#${id}`, `MEMBER#${dropout}`)!;
    expect(m.status).toBe('out');
    expect(m.address).toBeUndefined();
    const dash1 = await w.req<Dashboard>('org', 'GET', `/v1/groups/${id}/dashboard`);
    expect(dash1.body.group.version).toBe(versionBefore + 1);
    const detail = await w.req<GroupDetail>('org', 'GET', `/v1/groups/${id}`);
    expect(detail.body.memberCount).toBe(11);
  });

  it('old threads close and new givers start a new thread (FR-8.6)', async () => {
    const w = new World(51);
    const { id, users } = await w.group(8);
    await w.drawIt(id);
    const rec = await w.receivers(id, users);
    const dropout = 'u2';
    const droppedGiver = [...rec.entries()].find(([, r]) => r === dropout)![0]; // G
    const droppedReceiver = rec.get(dropout)!; // R
    await w.req(droppedGiver, 'POST', `/v1/groups/${id}/messages`, { body: 'old message', as: 'santa' });
    await w.req(dropout, 'POST', `/v1/groups/${id}/messages`, { body: 'from dropout to R', as: 'santa' });
    await w.req('org', 'POST', `/v1/groups/${id}/members/${dropout}/out`);

    // R keeps seeing the old thread, marked closed, and never learns the new giver.
    const seenByR = await w.req<MessageItem[]>(droppedReceiver, 'GET', `/v1/groups/${id}/messages`);
    expect(seenByR.body.filter((m) => m.closed)).toHaveLength(1);
    expect(seenByR.body[0]!.body).toBe('from dropout to R');
    // G has a new receiver, and sees the old thread (with their own message) as closed.
    const seenByG = await w.req<MessageItem[]>(droppedGiver, 'GET', `/v1/groups/${id}/messages`);
    expect(seenByG.body.every((m) => m.closed)).toBe(true);
    const sendNew = await w.req(droppedGiver, 'POST', `/v1/groups/${id}/messages`, { body: 'new thread', as: 'santa' });
    expect(sendNew.status).toBe(201);
    // Whoever receives from G now sees only the new message, never the old giver's messages.
    const newRecv = (await w.receivers(id, users.filter((u) => u !== dropout))).get(droppedGiver)!;
    const seenByNew = await w.req<MessageItem[]>(newRecv, 'GET', `/v1/groups/${id}/messages`);
    expect(seenByNew.body.map((m) => m.body)).toContain('new thread');
    expect(seenByNew.body.map((m) => m.body)).not.toContain('old message');
  });

  it('a giver can withdraw after the draw (FR-6.7) and the same repair runs', async () => {
    const w = new World(52);
    const { id, users } = await w.group(7);
    await w.drawIt(id);
    const r = await w.req('u3', 'POST', `/v1/groups/${id}/leave-after-draw`);
    expect(r.status).toBe(200);
    const survivors = users.filter((u) => u !== 'u3');
    validCycle(await w.receivers(id, survivors), survivors);
    expect((await w.req('u3', 'GET', `/v1/groups/${id}/reveal`)).status).toBe(403);
  });

  it('an organiser who takes part can withdraw and still run the group', async () => {
    const w = new World(53);
    const { id, users } = await w.group(6);
    await w.drawIt(id);
    expect((await w.req('org', 'POST', `/v1/groups/${id}/leave-after-draw`)).status).toBe(200);
    const survivors = users.filter((u) => u !== 'org');
    validCycle(await w.receivers(id, survivors), survivors);
    const dash = await w.req<Dashboard>('org', 'GET', `/v1/groups/${id}/dashboard`);
    expect(dash.status).toBe(200);
    expect(dash.body.members.map((m) => m.userId)).not.toContain('org');
  });

  it('refuses when fewer than 3 people would remain, and changes nothing', async () => {
    const w = new World(54);
    const { id } = await w.group(3);
    await w.drawIt(id);
    const before = givesSnapshot(w, id);
    const r = await w.req('org', 'POST', `/v1/groups/${id}/members/u1/out`);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ error: { code: 'CONFLICT' } });
    expect(givesSnapshot(w, id)).toEqual(before);
  });

  it('retries when another writer wins the version race once, and gives up with CONFLICT if it keeps losing', async () => {
    const bump = (w: World, id: string) => () => {
      const meta = w.env.store.find(`GROUP#${id}`, 'META')!;
      meta.version = Number(meta.version) + 1;
    };
    // Loses once, then succeeds.
    const w1 = new World(55);
    const g1 = await w1.group(8);
    await w1.drawIt(g1.id);
    w1.env.store.beforeTransact = bump(w1, g1.id);
    expect((await w1.req('org', 'POST', `/v1/groups/${g1.id}/members/u1/out`)).status).toBe(200);
    expect(w1.env.logs.some((l) => l.includes('repair.retry'))).toBe(true);

    // Loses every time.
    const w2 = new World(56);
    const g2 = await w2.group(8);
    await w2.drawIt(g2.id);
    const snap = givesSnapshot(w2, g2.id);
    const orig = w2.env.store.transact.bind(w2.env.store);
    w2.env.store.transact = async (ops, isTx) => {
      bump(w2, g2.id)();
      return orig(ops, isTx);
    };
    const r = await w2.req('org', 'POST', `/v1/groups/${g2.id}/members/u1/out`);
    expect(r.status).toBe(409);
    expect(givesSnapshot(w2, g2.id)).toEqual(snap);
    expect(w2.env.store.find(`GROUP#${g2.id}`, 'MEMBER#u1')!.status).not.toBe('out');
  });

  it('two dropouts at the same moment both land and leave a valid draw', async () => {
    const w = new World(57);
    const { id, users } = await w.group(10);
    await w.drawIt(id);
    const [a, b] = await Promise.all([
      w.req('org', 'POST', `/v1/groups/${id}/members/u1/out`),
      w.req('org', 'POST', `/v1/groups/${id}/members/u2/out`),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const survivors = users.filter((u) => u !== 'u1' && u !== 'u2');
    validCycle(await w.receivers(id, survivors), survivors);
  });

  it('before the draw, marking a member out only removes them', async () => {
    const w = new World(58);
    const { id } = await w.group(5);
    expect((await w.req('org', 'POST', `/v1/groups/${id}/members/u1/out`)).status).toBe(200);
    expect(w.env.store.find(`GROUP#${id}`, 'MEMBER#u1')!.status).toBe('out');
    const r = await w.drawIt(id);
    expect(r.body.ok).toBe(true);
    expect(w.env.store.forGroup(id).filter((i) => i.SK.startsWith('GIVES#'))).toHaveLength(4);
  });

  it('rejects a server-side engine result that breaks a rule', async () => {
    // Defence in depth: the invariant check is what protects the database from a faulty engine.
    const { checkPairs } = await import('../../amplify/functions/shared/invariants');
    const members = ['a', 'b', 'c', 'd'];
    expect(checkPairs([{ giver: 'a', receiver: 'b' }, { giver: 'b', receiver: 'c' }, { giver: 'c', receiver: 'd' }, { giver: 'd', receiver: 'a' }], members, [], false)).toBeNull();
    expect(checkPairs([{ giver: 'a', receiver: 'a' }, { giver: 'b', receiver: 'c' }, { giver: 'c', receiver: 'd' }, { giver: 'd', receiver: 'b' }], members, [], false)).toBe('self draw');
    expect(checkPairs([{ giver: 'a', receiver: 'b' }, { giver: 'b', receiver: 'a' }, { giver: 'c', receiver: 'd' }, { giver: 'd', receiver: 'c' }], members, [], false)).toBe('reciprocal pair drawn');
    expect(checkPairs([{ giver: 'a', receiver: 'b' }, { giver: 'b', receiver: 'c' }, { giver: 'c', receiver: 'd' }, { giver: 'd', receiver: 'a' }], members, [['a', 'b']], false)).toBe('off-limits pair drawn');
    expect(checkPairs([{ giver: 'a', receiver: 'b' }, { giver: 'b', receiver: 'c' }, { giver: 'c', receiver: 'b' }, { giver: 'd', receiver: 'a' }], members, [], true)).toBe('receiver appears twice');
  });
});
