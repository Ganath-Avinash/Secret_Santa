import { createHandler as createApi } from '../../amplify/functions/api/handler';
import { createHandler as createDraw } from '../../amplify/functions/draw-repair/handler';
import { createJobsHandler } from '../../amplify/functions/jobs/handler';
import { call, makeEnv, type Res, type TestEnv } from './fakes';

export const ADDRESS = (u: string) => `Flat 4B, Secret Street of ${u}, Pune 411001`;
export const NAME = (u: string) => `Person-${u}`;

export const wishItems = (n = 3) =>
  Array.from({ length: n }, (_, i) => ({ id: `w${i + 1}`, title: `Gift idea ${i + 1}`, price: 500 + i }));

export class World {
  readonly env: TestEnv;
  readonly api: ReturnType<typeof createApi>;
  readonly draw: ReturnType<typeof createDraw>;
  readonly jobs: ReturnType<typeof createJobsHandler>;

  constructor(seed = 1) {
    this.env = makeEnv(seed);
    this.api = createApi(this.env.deps);
    this.draw = createDraw(this.env.deps);
    this.jobs = createJobsHandler(this.env.jobsDeps, this.env.sender);
  }

  /** Calls the right Lambda for the route, as API Gateway would. */
  async req<T = unknown>(user: string | null, method: string, path: string, body?: unknown, query?: Record<string, string>): Promise<Res<T>> {
    const drawRoute = (/\/draw$|\/members\/[^/]+\/out$|\/leave-after-draw$/.test(path) && method === 'POST') || (method === 'DELETE' && path === '/v1/me');
    return call<T>(drawRoute ? this.draw : this.api, method, path, user, body, query);
  }

  async createGroup(organiser: string, over: Record<string, unknown> = {}): Promise<{ id: string; code: string }> {
    const r = await this.req<{ id: string; inviteCode: string }>(organiser, 'POST', '/v1/groups', {
      name: 'Office Santa', budgetMin: 500, budgetMax: 1500, currency: 'INR',
      wishlistDeadline: '2026-12-15', drawDate: '2026-12-16', allowReciprocal: false, organiserParticipates: true, ...over,
    });
    if (r.status !== 201) throw new Error(`createGroup failed: ${r.raw}`);
    await this.req(organiser, 'POST', `/v1/groups/${r.body.id}/invites`, { emails: ['a@example.com'] });
    return { id: r.body.id, code: r.body.inviteCode };
  }

  async fillMember(user: string, groupId: string, items = 3) {
    const m = await this.req(user, 'PUT', `/v1/groups/${groupId}/membership`, { displayName: NAME(user), address: ADDRESS(user), phone: '+91 98765 43210' });
    if (m.status !== 200) throw new Error(`membership failed: ${m.raw}`);
    if (items > 0) {
      const w = await this.req(user, 'PUT', `/v1/groups/${groupId}/wishlist`, { items: wishItems(items) });
      if (w.status !== 200) throw new Error(`wishlist failed: ${w.raw}`);
    }
  }

  /** Organiser 'org' plus u1..u(n-1), all joined with address and wishlist. */
  async group(n = 5, over: Record<string, unknown> = {}) {
    const { id, code } = await this.createGroup('org', over);
    const users = ['org', ...Array.from({ length: n - 1 }, (_, i) => `u${i + 1}`)];
    for (const u of users.slice(1)) {
      const j = await this.req(u, 'POST', '/v1/join', { code });
      if (j.status !== 200) throw new Error(`join failed: ${j.raw}`);
    }
    for (const u of users) await this.fillMember(u, id);
    return { id, code, users };
  }

  async drawIt(id: string) {
    return this.req<{ ok: boolean; reason?: string }>('org', 'POST', `/v1/groups/${id}/draw`);
  }

  /** Runs every queued mail batch through the jobs Lambda, as Scheduler would, and returns what SES was asked to send. */
  async flushMail() {
    const before = this.env.ses.sent.length;
    for (const [name, s] of [...this.env.scheduler.schedules]) {
      if (!name.startsWith('mail-')) continue;
      this.env.scheduler.schedules.delete(name);
      await this.jobs(s.payload);
    }
    return this.env.ses.sent.slice(before);
  }

  /** Who each user gives to, read through the public reveal route as each user (what the app can see). */
  async receivers(id: string, users: string[]): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    for (const u of users) {
      const r = await this.req<{ receiverName: string } | null>(u, 'GET', `/v1/groups/${id}/reveal`);
      out.set(u, r.body ? r.body.receiverName.replace('Person-', '') : null);
    }
    return out;
  }
}
