import { SendEmailCommand } from '@aws-sdk/client-sesv2';
import { describe, expect, it } from 'vitest';
import { atExpression } from '../../amplify/functions/shared/aws/scheduler';
import { parseJobEvent } from '../../amplify/functions/jobs/handler';
import { renderEmail } from '../../amplify/functions/shared/mail/templates';
import { SesSender } from '../../amplify/functions/shared/mail/ses';
import type { Notice } from '../../src/domain/types';
import { FakeSesClient } from './fakes';
import { ADDRESS, NAME, World } from './world';

const G = (id: string, p = '') => `/v1/groups/${id}${p}`;
const DAY = 86_400_000;
/** The group's own schedules (the draw and reminders), without queued-mail wake-ups. */
const mine = (w: World, id: string) => [...w.env.scheduler.schedules.keys()].filter((k) => k.startsWith(`g-${id}-`)).sort();

describe('schedules (SDD 6.5)', () => {
  it('creating a group creates the draw and reminder schedules at the right IST times', async () => {
    const w = new World(201);
    const { id } = await w.createGroup('org');
    const s = w.env.scheduler.schedules;
    expect(mine(w, id)).toEqual([`g-${id}-draw`, `g-${id}-drawday`, `g-${id}-exchange`, `g-${id}-wishlist`]);
    expect(s.get(`g-${id}-draw`)).toMatchObject({ payload: { task: 'draw', groupId: id } });
    // Deadline 2026-12-15, draw 2026-12-16 (IST wall clock, shown as UTC here).
    expect(s.get(`g-${id}-draw`)!.at.toISOString()).toBe('2026-12-16T03:30:00.000Z');
    expect(s.get(`g-${id}-wishlist`)!.at.toISOString()).toBe('2026-12-14T03:30:00.000Z');
    expect(s.get(`g-${id}-drawday`)!.at.toISOString()).toBe('2026-12-16T02:30:00.000Z');
    expect(s.get(`g-${id}-exchange`)!.at.toISOString()).toBe('2026-12-23T03:30:00.000Z');
    expect(s.get(`g-${id}-exchange`)!.payload).toEqual({ task: 'reminder', groupId: id, kind: 'exchange' });
    expect(atExpression(s.get(`g-${id}-draw`)!.at)).toBe('at(2026-12-16T09:00:00)');
    // A fallback bucket for the daily job exists too.
    expect(w.env.store.find('DUE#2026-12-16', `GROUP#${id}`)).toBeDefined();
  });

  it('editing a date replaces the schedule under the same name; a date in the past removes it', async () => {
    const w = new World(202);
    const { id } = await w.createGroup('org');
    expect((await w.req('org', 'PATCH', G(id), { wishlistDeadline: '2026-12-20', drawDate: '2026-12-22' })).status).toBe(200);
    expect(w.env.scheduler.schedules.get(`g-${id}-draw`)!.at.toISOString()).toBe('2026-12-22T03:30:00.000Z');
    expect(mine(w, id)).toHaveLength(4);
    w.env.advance(30 * DAY); // now 2 Jan 2027
    expect((await w.req('org', 'PATCH', G(id), { notes: 'x', drawDate: '2026-12-23' })).status).toBe(200);
    expect(mine(w, id)).toEqual([]); // every time is now in the past
    expect(w.env.scheduler.removed).toContain(`g-${id}-draw`);
  });

  it('a Scheduler outage never fails the request, and the daily job still draws an overdue group', async () => {
    const w = new World(203);
    w.env.scheduler.failing = true;
    const { id, users } = await w.group(4);
    expect(w.env.scheduler.schedules.size).toBe(0);
    expect(w.env.logs.some((l) => l.includes('schedule.upsert_failed'))).toBe(true);
    expect(w.env.logs.join('\n')).not.toContain('scheduler down'); // only the error name is logged
    w.env.advance(16 * DAY); // 17 Dec, the draw date (16 Dec) has passed
    const r = await w.jobs({ task: 'daily' });
    expect(r).toMatchObject({ drawsRun: 1, failures: 0 });
    expect((await w.receivers(id, users)).get('u1')).not.toBeNull();
  });

  it('after the draw only the exchange reminder is kept', async () => {
    const w = new World(204);
    const { id } = await w.group(4);
    await w.drawIt(id);
    await w.req('org', 'PATCH', G(id), { notes: 'bring snacks', drawDate: '2026-12-17' });
    expect(mine(w, id)).toEqual([`g-${id}-exchange`]);
  });
});

describe('scheduled draw (FR-10.3 and private groups)', () => {
  it('draws on the date, once, and tells people without names', async () => {
    const w = new World(210);
    const { id, users } = await w.group(5);
    expect((await w.jobs({ task: 'draw', groupId: id })).result).toBe('skipped'); // before the date
    w.env.advance(15 * DAY);
    expect((await w.jobs({ task: 'draw', groupId: id })).result).toBe('drawn');
    expect((await w.jobs({ task: 'draw', groupId: id })).result).toBe('skipped');
    expect((await w.jobs({ task: 'draw', groupId: 'no-such-group' })).result).toBe('missing');
    const rec = await w.receivers(id, users);
    expect(new Set(rec.values()).size).toBe(5);
    const n = await w.req<Notice[]>('u1', 'GET', G(id, '/notices'));
    expect(n.body.map((x) => x.kind)).toEqual(['DRAW_READY']);
    expect((await w.drawIt(id)).status).toBe(409); // the organiser's button agrees
  });

  it('when the draw cannot run, the organiser gets a notice without names and the group stays undrawn', async () => {
    const w = new World(211);
    const { id } = await w.group(4);
    await w.createGroup('someone'); // unrelated group
    // u2 loses a wishlist item: below the minimum.
    await w.req('u2', 'PUT', G(id, '/wishlist'), { items: [{ title: 'a' }, { title: 'b' }, { title: 'c' }] });
    const wl = [...w.env.store.items.values()].filter((i) => i.PK === `GROUP#${id}` && i.SK.startsWith('WISH#u2#'));
    w.env.store.items.delete(`${wl[0]!.PK}\u0000${wl[0]!.SK}`);
    w.env.advance(15 * DAY);
    expect((await w.jobs({ task: 'draw', groupId: id })).result).toBe('could_not_draw');
    expect(w.env.store.find(`GROUP#${id}`, 'META')!.state).not.toBe('DRAWN');
    const n = await w.req<Notice[]>('org', 'GET', G(id, '/notices'));
    const failure = n.body.find((x) => x.kind === 'REMINDER')!;
    expect(failure.text).toMatch(/scheduled draw could not run/);
    for (const u of ['org', 'u1', 'u2', 'u3']) expect(n.raw).not.toContain(NAME(u));
    expect(w.env.logs.join('\n')).not.toContain(NAME('u2'));
  });

  it('a schedule that fires after the date moved later does nothing', async () => {
    const w = new World(212);
    const { id } = await w.group(4);
    await w.req('org', 'PATCH', G(id), { wishlistDeadline: '2026-12-28', drawDate: '2026-12-30' });
    w.env.advance(15 * DAY); // 16 Dec: an old schedule would fire now
    expect((await w.jobs({ task: 'draw', groupId: id })).result).toBe('skipped');
  });
});

describe('reminders (FR-7.2)', () => {
  it('the wishlist reminder goes only to people who still need to finish, once', async () => {
    const w = new World(220);
    const { id } = await w.createGroup('org');
    for (const u of ['u1', 'u2']) await w.req(u, 'POST', '/v1/join', { code: w.env.store.find(`GROUP#${id}`, 'META')!.inviteCode });
    await w.fillMember('org', id);
    await w.fillMember('u1', id);
    await w.req('u2', 'PUT', G(id, '/membership'), { displayName: NAME('u2'), address: ADDRESS('u2') }); // no wishlist
    const r = await w.jobs({ task: 'reminder', groupId: id, kind: 'wishlist' });
    expect(r.sent).toBe(1);
    expect((await w.req<Notice[]>('u2', 'GET', G(id, '/notices'))).body.map((n) => n.kind)).toEqual(['REMINDER']);
    expect((await w.req<Notice[]>('u1', 'GET', G(id, '/notices'))).body).toEqual([]);
    expect((await w.jobs({ task: 'reminder', groupId: id, kind: 'wishlist' })).sent).toBe(0); // duplicate delivery
    expect((await w.req<Notice[]>('u2', 'GET', G(id, '/notices'))).body).toHaveLength(1);
  });

  it('draw-day and exchange reminders respect the state of the group', async () => {
    const w = new World(221);
    const { id } = await w.group(4);
    expect((await w.jobs({ task: 'reminder', groupId: id, kind: 'exchange' })).sent).toBe(0); // not drawn
    expect((await w.jobs({ task: 'reminder', groupId: id, kind: 'draw_day' })).sent).toBe(4);
    await w.drawIt(id);
    expect((await w.jobs({ task: 'reminder', groupId: id, kind: 'draw_day' })).sent).toBe(0); // already sent, and drawn
    expect((await w.jobs({ task: 'reminder', groupId: id, kind: 'wishlist' })).sent).toBe(0);
    expect((await w.jobs({ task: 'reminder', groupId: id, kind: 'exchange' })).sent).toBe(4);
    await w.req('org', 'POST', G(id, '/close'));
    expect((await w.jobs({ task: 'reminder', groupId: id, kind: 'exchange' })).sent).toBe(0);
  });

  it('reminder notices and emails carry no names and no giver information', async () => {
    const w = new World(222);
    const { id, users } = await w.group(4);
    await w.jobs({ task: 'reminder', groupId: id, kind: 'draw_day' });
    const n = await w.req<Notice[]>('u1', 'GET', G(id, '/notices'));
    for (const u of users) expect(n.raw).not.toContain(NAME(u));
    await w.flushMail(); // the invitation sent when the group was made
    const reminders = w.env.ses.sent.filter((m) => /draw is today/.test(m.subject)); // the jobs Lambda sends these in place
    expect(reminders.map((m) => m.to).sort()).toEqual(users.map((u) => `${u}@example.com`).sort());
    for (const m of reminders) for (const u of users) expect(m.text + m.html).not.toContain(NAME(u));
  });
});

describe('email (FR-7.1, FR-8.3, SDD 6.4)', () => {
  it('invitations go to the invited addresses through the queue, with the link and nothing else', async () => {
    const w = new World(230);
    const { id } = await w.createGroup('org'); // sends one invite to a@example.com
    const meta = w.env.store.find(`GROUP#${id}`, 'META')!;
    await w.req('org', 'POST', G(id, '/invites'), { emails: ['b@example.com', 'c@example.com', 'B@example.com'] });
    expect(w.env.ses.sent).toHaveLength(0); // the api Lambda never calls SES
    const queued = [...w.env.store.items.values()].filter((i) => i.PK.startsWith('OUTBOX#'));
    expect(queued).toHaveLength(2);
    expect([...w.env.scheduler.schedules.keys()].filter((k) => k.startsWith('mail-'))).toHaveLength(2);
    const sent = await w.flushMail();
    expect(sent.map((m) => m.to).sort()).toEqual(['a@example.com', 'b@example.com', 'c@example.com']);
    for (const m of sent) {
      expect(m.from).toBe('santa@example.com');
      expect(m.text).toContain(`https://app.example/join/${meta.inviteCode}`);
      expect(m.subject).toBe('You are invited to a Secret Santa group');
    }
    expect([...w.env.store.items.values()].some((i) => i.PK.startsWith('OUTBOX#'))).toBe(false); // claimed and removed
  });

  it('draw complete and assignment updated reach members only, and no email holds a name, a group name or a giver', async () => {
    const w = new World(231);
    const { id, users } = await w.group(6);
    await w.flushMail(); // the invitation
    w.env.ses.sent.length = 0;
    await w.drawIt(id);
    const drawMail = await w.flushMail();
    expect(drawMail.map((m) => m.to).sort()).toEqual(users.map((u) => `${u}@example.com`).sort());
    expect(new Set(drawMail.map((m) => m.subject))).toEqual(new Set(['The Secret Santa draw is done']));
    const before = await w.receivers(id, users);
    await w.req('u2', 'POST', G(id, '/leave-after-draw'));
    const repairMail = await w.flushMail();
    expect(repairMail.length).toBeGreaterThan(0);
    expect(repairMail.every((m) => m.subject === 'Your Secret Santa assignment was updated')).toBe(true);
    const after = await w.receivers(id, users.filter((u) => u !== 'u2'));
    const changedGivers = [...after].filter(([g, r]) => before.get(g) !== r).map(([g]) => `${g}@example.com`);
    expect(repairMail.map((m) => m.to).sort()).toEqual(changedGivers.sort());
    await w.jobs({ task: 'reminder', groupId: id, kind: 'exchange' });
    const everything = JSON.stringify(w.env.ses.sent);
    for (const u of users) {
      expect(everything).not.toContain(NAME(u));
      expect(everything).not.toContain(ADDRESS(u));
    }
    expect(everything).not.toContain('Office Santa');
    expect(everything).not.toContain('Person-');
    // Receiver and giver ids are not in any body either.
    for (const m of w.env.ses.sent) expect(m.text + m.html).not.toMatch(/\bu[0-9]\b|\borg\b/);
  });

  it('templates are the same for every recipient and escape the link', () => {
    const a = renderEmail({ template: 'invite', groupId: 'g1', link: 'https://x.test/join/AB"CD<' }, 'a@x.test');
    const b = renderEmail({ template: 'invite', groupId: 'g1', link: 'https://x.test/join/AB"CD<' }, 'b@x.test');
    expect({ ...a, to: '' }).toEqual({ ...b, to: '' });
    expect(a.html).not.toContain('"CD<');
    for (const t of ['draw_ready', 'assignment_updated', 'reminder'] as const) {
      const m = renderEmail({ template: t, groupId: 'g1', reminder: 'draw_day' }, 'a@x.test', { appBaseUrl: 'https://app.test/' });
      expect(m.text).toContain('https://app.test/groups/g1');
    }
  });

  it('sends at most one message a second, and logs instead of sending when no sender address is set', async () => {
    let t = 1_000_000;
    const slept: number[] = [];
    const ses = new FakeSesClient();
    const logs: string[] = [];
    const log = (_l: string, e: string) => { logs.push(e); };
    const s = new SesSender({ from: 'santa@example.com', client: ses as never, now: () => t, sleep: async (ms) => { slept.push(ms); t += ms; }, log });
    const m = { to: 'a@x.test', subject: 's', text: 't', html: 'h' };
    expect(await s.send(m)).toBe('sent');
    expect(await s.send(m)).toBe('sent');
    t += 400;
    expect(await s.send(m)).toBe('sent');
    expect(slept).toEqual([1000, 600]);
    expect(ses.sent).toHaveLength(3);

    const off = new SesSender({ client: ses as never, log });
    expect(off.enabled).toBe(false);
    expect(await off.send(m)).toBe('skipped');
    expect(ses.sent).toHaveLength(3);
    expect(logs).toContain('mail.disabled');
    expect(SendEmailCommand).toBeDefined();
  });

  it('SES sandbox: an unverified recipient is skipped, others still get their email, other failures are counted not thrown', async () => {
    const w = new World(232);
    const { id } = await w.createGroup('org');
    await w.flushMail();
    w.env.ses.sent.length = 0;
    w.env.ses.unverified.add('stranger@example.com');
    await w.req('org', 'POST', G(id, '/invites'), { emails: ['stranger@example.com', 'ok@example.com'] });
    const sent = await w.flushMail();
    expect(sent.map((m) => m.to)).toEqual(['ok@example.com']);
    expect(w.env.logs.some((l) => l.includes('mail.rejected'))).toBe(true);
    expect(w.env.logs.join('\n')).not.toContain('stranger@example.com');
    w.env.ses.failWith = 'ThrottlingException';
    await w.req('org', 'POST', G(id, '/invites'), { emails: ['x@example.com'] });
    await expect(w.flushMail()).resolves.toEqual([]);
    expect(w.env.logs.some((l) => l.includes('mail.failed'))).toBe(true);
  });

  it('a queue or Scheduler failure never fails the request that wanted to send email', async () => {
    const w = new World(233);
    const { id } = await w.createGroup('org');
    w.env.scheduler.failing = true;
    expect((await w.req('org', 'POST', G(id, '/invites'), { emails: ['b@example.com'] })).status).toBe(200);
    expect(w.env.logs.some((l) => l.includes('mail.enqueue_failed'))).toBe(true);
  });
});

describe('daily job: clean-up (FR-2.10, SDD 4.3)', () => {
  it('deletes addresses and phones 30 days after CLOSED, not before, and keeps the rest', async () => {
    const w = new World(240);
    const { id } = await w.group(4);
    await w.drawIt(id);
    await w.req('org', 'POST', G(id, '/close'));
    w.env.advance(20 * DAY);
    expect((await w.jobs({ task: 'daily' })).addressesDeleted).toBe(0);
    expect(w.env.store.find(`GROUP#${id}`, 'MEMBER#u1')!.address).toBeDefined();
    w.env.advance(11 * DAY);
    const r = await w.jobs({ task: 'daily' });
    expect(r).toMatchObject({ addressesDeleted: 1, failures: 0 });
    for (const u of ['org', 'u1', 'u2', 'u3']) {
      const m = w.env.store.find(`GROUP#${id}`, `MEMBER#${u}`)!;
      expect(m.address, u).toBeUndefined();
      expect(m.phone, u).toBeUndefined();
      expect(m.displayName).toBe(NAME(u));
    }
    expect(w.env.store.find(`GROUP#${id}`, 'META')!.addressesDeletedAt).toBeDefined();
    expect(w.env.store.dump()).not.toContain('Secret Street');
    expect((await w.jobs({ task: 'daily' })).addressesDeleted).toBe(0); // nothing left to do
  });

  it('catches up after a missed day', async () => {
    const w = new World(241);
    const { id } = await w.group(3);
    await w.req('org', 'POST', G(id, '/close'));
    w.env.advance(34 * DAY); // due on day 30; the job did not run for four days
    expect((await w.jobs({ task: 'daily' })).addressesDeleted).toBe(1);
    expect(w.env.store.find(`GROUP#${id}`, 'MEMBER#u1')!.address).toBeUndefined();
  });

  it('deletes expired proof images even if the table\'s own expiry has not run yet', async () => {
    const w = new World(242);
    const { id, users } = await w.group(4);
    await w.drawIt(id);
    const rec = await w.receivers(id, users);
    const santa = [...rec.keys()][1]!;
    await w.req(santa, 'PUT', G(id, '/purchase'), { purchasedAt: '2026-12-10' });
    const png = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('0000000d49484452000000010000000108000000003a7e9b55', 'hex'), Buffer.from('0000000a49444154789c6360000000020001e221bc330000000049454e44ae426082', 'hex')]).toString('base64');
    expect((await w.req(santa, 'PUT', G(id, '/gift/proof'), { proofDataUrl: png })).status).toBe(200);
    expect(w.env.store.find(`GROUP#${id}`, `PROOF#${santa}`)).toBeDefined();
    w.env.advance(29 * DAY);
    expect((await w.jobs({ task: 'daily' })).proofsDeleted).toBe(0);
    w.env.advance(2 * DAY);
    expect((await w.jobs({ task: 'daily' })).proofsDeleted).toBe(1);
    expect(w.env.store.find(`GROUP#${id}`, `PROOF#${santa}`)).toBeUndefined();
  });

  it('closes a pod\'s group 30 days after its draw, and then its addresses go 30 days later', async () => {
    const w = new World(243);
    const podId = (await w.req<Array<{ id: string }>>('p1', 'GET', '/v1/pods', undefined, { band: 'under-500' })).body[0]!.id;
    for (const u of ['p1', 'p2', 'p3']) await w.req(u, 'POST', `/v1/pods/${podId}/join`, { displayName: NAME(u), address: ADDRESS(u) });
    for (const u of ['p1', 'p2', 'p3']) await w.fillMember(u, podId);
    w.env.advance(3 * DAY);
    await w.jobs({ task: 'draw', groupId: podId });
    w.env.advance(31 * DAY);
    expect((await w.jobs({ task: 'daily' })).groupsClosed).toBe(1);
    expect(w.env.store.find(`GROUP#${podId}`, 'META')!.state).toBe('CLOSED');
    w.env.advance(31 * DAY);
    expect((await w.jobs({ task: 'daily' })).addressesDeleted).toBe(1);
    expect(w.env.store.dump()).not.toContain('Secret Street');
  });

  it('one failing item does not stop the others, and the run reports the failure', async () => {
    const w = new World(244);
    const a = await w.group(3);
    await w.req('org', 'POST', G(a.id, '/close'));
    const bucket = [...w.env.store.items.values()].find((i) => i.PK.startsWith('CLEANUP#') && i.groupId === a.id)!;
    // A bucket entry that cannot be processed (no giver id): reading it throws.
    w.env.store.items.set(`${bucket.PK}\u0000POISON`, { PK: bucket.PK, SK: 'POISON', kind: 'proof', groupId: 'g', giverId: undefined });
    w.env.advance(31 * DAY);
    const spy = w.env.store.get.bind(w.env.store);
    w.env.store.get = async (k) => { if (k.SK === 'PROOF#undefined') throw new Error('boom'); return spy(k); };
    await expect(w.jobs({ task: 'daily' })).rejects.toThrow('daily job had failures');
    expect(w.env.store.find(`GROUP#${a.id}`, 'MEMBER#u1')!.address).toBeUndefined();
  });
});

describe('jobs handler input', () => {
  it('accepts the four task shapes and rejects anything else', () => {
    expect(parseJobEvent({ task: 'daily' })).toEqual({ task: 'daily' });
    expect(parseJobEvent({ task: 'draw', groupId: 'abc-1' })).toEqual({ task: 'draw', groupId: 'abc-1' });
    expect(parseJobEvent({ task: 'reminder', groupId: 'abc', kind: 'exchange' })).toMatchObject({ kind: 'exchange' });
    expect(parseJobEvent({ task: 'mail', outboxId: 'm1' })).toEqual({ task: 'mail', outboxId: 'm1' });
    for (const bad of [null, {}, { task: 'nope' }, { task: 'draw' }, { task: 'draw', groupId: 'bad id' }, { task: 'reminder', groupId: 'a', kind: 'x' }, 'daily']) {
      expect(() => parseJobEvent(bad), JSON.stringify(bad)).toThrow('Unknown job event');
    }
  });

  it('a mail task for an unknown or already-sent batch does nothing', async () => {
    const w = new World(250);
    expect(await w.jobs({ task: 'mail', outboxId: 'gone' })).toEqual({ task: 'mail', found: false });
    expect(w.env.ses.sent).toHaveLength(0);
  });
});
