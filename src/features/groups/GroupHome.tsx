import { Suspense, lazy, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, Card, Empty, Field, Notice, Page } from '../../components';
import { useApi, useSession } from '../../app/session';
import { ApiError, LIMITS, occasionPreset } from '../../domain/types';
import type { ActivityItem, Dashboard, SantaReveal, TurnOrder, GroupDetail, GroupMemberLite, MembershipInput, Notice as NoticeItem, UserId } from '../../domain/types';
import GroupFields from './GroupFields';
import {
  BEFORE_DRAW, Check, Chip, InviteBox, OffLimitsEditor, ROLE_LABEL, STATE_LABEL, budgetText,
  errorText, formatDate, inviteLink, ordinal, relativeTime, selectClass, useLoad, validateGroup,
} from './shared';
import type { GroupFormValues } from './shared';

const ReportBlockMenu = lazy(() => import('../pods/ReportBlockMenu'));

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="space-y-5 border-t border-line pt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-[24px] font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export default function GroupHome() {
  const { id = '' } = useParams();
  const api = useApi();
  const group = useLoad(() => api.getGroup(id), [api, id]);
  const dash = useLoad(async () => (group.data?.role === 'organiser' ? api.getDashboard(id) : null), [api, id, group.data?.role]);

  if (group.loading) return <Page><p role="status" className="py-10 text-muted">Loading your group…</p></Page>;
  if (group.error || !group.data) {
    return (
      <Page title="Group" narrow>
        <div className="space-y-4" aria-live="polite">
          <Notice tone="error">We could not open this group. {group.error}</Notice>
          <div className="flex gap-3">
            <Button variant="secondary" onClick={() => void group.reload()}>Try again</Button>
            <Link to="/groups" className="inline-flex min-h-11 items-center px-3 text-accent">Back to your groups</Link>
          </div>
        </div>
      </Page>
    );
  }
  const g = group.data;
  const out = g.myStatus === 'out';
  const elephant = g.exchangeType === 'white-elephant';
  const refresh = async () => { await Promise.all([group.reload(), dash.reload()]); };

  return (
    <Page>
      <Link to="/groups" className="text-[15px] text-accent">All groups</Link>
      <header className="mt-4">
        <h1 className="text-[34px] sm:text-[44px]">{g.name}</h1>
        <div className="mt-4 flex flex-wrap gap-2">
          {out
            ? <Chip>Out of this group</Chip>
            : <Chip tone={g.role === 'organiser' ? 'accent' : 'plain'}>{ROLE_LABEL[g.role]}</Chip>}
          <Chip tone={g.state === 'DRAWN' ? 'ok' : 'plain'}>{STATE_LABEL[g.state]}</Chip>
        </div>
        <dl className="mt-6 grid gap-x-10 gap-y-3 text-[15px] sm:grid-cols-3">
          <div><dt className="text-muted">Gift amount</dt><dd>{budgetText(g.budgetMin, g.budgetMax, g.currency)}</dd></div>
          <div><dt className="text-muted">Wishlists due</dt><dd>{formatDate(g.wishlistDeadline)}</dd></div>
          <div><dt className="text-muted">{elephant ? 'Turn order set' : 'Names drawn'}</dt><dd>{formatDate(g.drawDate)}</dd></div>
        </dl>
        {g.notes && <p className="mt-6 max-w-2xl text-[17px] text-muted">{g.notes}</p>}
      </header>

      {out ? (
        <div className="mt-12 max-w-2xl space-y-3" data-testid="out-state">
          <h2 className="text-[24px]">Out of this group</h2>
          <p className="text-[17px] text-muted">
            You are no longer taking part in this group. You will not draw or be drawn, and there is nothing more for you to do here.
            If you think this is a mistake, ask the organiser.
          </p>
        </div>
      ) : (
      <div className="mt-12 space-y-12">
        <Notices groupId={id} />
        {g.myStatus === 'active' && <NextSteps g={g} onChanged={refresh} />}
        {g.myStatus === 'active' && elephant && <TurnOrderPanel g={g} />}
        {g.myStatus === 'active' && !elephant && <RevealSanta g={g} />}
        {g.myStatus === 'active' && !elephant && g.matchMode === 'choose' && BEFORE_DRAW.includes(g.state) && <Preferences g={g} />}
        {g.podId && g.myStatus === 'active' && <PodPanel g={g} />}
        {!g.podId && g.role === 'organiser' && (
          <OrganiserPanel g={g} dash={dash.data} loading={dash.loading} error={dash.error} onChanged={refresh} />
        )}
        <ActivityFeed g={g} />
        {!g.podId && g.role === 'participant' && g.myStatus === 'active' && BEFORE_DRAW.includes(g.state) && <LeaveGroup g={g} />}
      </div>
      )}
    </Page>
  );
}

/* ---------- notices ---------- */

const NOTICE_LABEL: Partial<Record<NoticeItem['kind'], string>> = {
  REMINDER: 'Reminder',
  POD_READY: 'Your pod is ready',
};

function Notices({ groupId }: { groupId: string }) {
  const api = useApi();
  const list = useLoad(() => api.listNotices(groupId), [api, groupId]);
  const [problem, setProblem] = useState('');
  const items: NoticeItem[] = list.data ?? [];

  async function read(n: NoticeItem) {
    setProblem('');
    try {
      await api.markNoticeRead(groupId, n.id);
      await list.reload();
    } catch (e) {
      setProblem(errorText(e));
    }
  }

  if (list.loading || (!list.error && items.length === 0)) return null;
  return (
    <Section title="Updates">
      {list.error && <Notice tone="error">We could not load your updates. {list.error}</Notice>}
      <ul className="divide-y divide-line">
        {items.map((n) => (
          <li key={n.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div>
              {NOTICE_LABEL[n.kind] && <p className="text-[13px] font-medium uppercase tracking-wide text-muted">{NOTICE_LABEL[n.kind]}</p>}
              <p className={n.read ? 'text-muted' : 'font-medium'}>{n.text}</p>
              <p className="text-[14px] text-muted">{formatDate(n.createdAt)}</p>
            </div>
            {!n.read && (
              <Button variant="ghost" aria-label={`Mark as read: ${n.text}`} onClick={() => void read(n)}>Mark as read</Button>
            )}
          </li>
        ))}
      </ul>
      <div aria-live="polite">{problem && <Notice tone="error">{problem}</Notice>}</div>
    </Section>
  );
}

/* ---------- member next steps ---------- */

function Step({ n, done, title, children }: { n: number; done?: boolean; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-4 py-5">
      <span aria-hidden className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[14px] font-semibold ${done ? 'bg-ok text-accent-ink' : 'bg-surface text-muted'}`}>
        {done ? '✓' : n}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-[17px] font-medium">
          {title}
          <span className="ml-2 text-[14px] font-normal text-muted">{done ? 'Done' : 'To do'}</span>
        </p>
        {children}
      </div>
    </li>
  );
}

function NextSteps({ g, onChanged }: { g: GroupDetail; onChanged: () => Promise<void> }) {
  const drawn = !BEFORE_DRAW.includes(g.state);
  const r2 = g.state === 'SHOPPING' || g.state === 'DELIVERED';
  const [editing, setEditing] = useState(false);
  const elephant = g.exchangeType === 'white-elephant';
  const linkCls = 'inline-flex min-h-11 items-center rounded-full bg-surface px-5 text-[15px] font-medium hover:bg-line/60';

  return (
    <Section title="Your next steps">
      <ol className="divide-y divide-line">
        <Step n={1} done={g.myAddressDone} title="Add your details and address">
          {editing ? (
            <DetailsForm groupId={g.id} onSaved={async () => { setEditing(false); await onChanged(); }} onCancel={() => setEditing(false)} />
          ) : (
            <Button variant="secondary" onClick={() => setEditing(true)}>{g.myAddressDone ? 'Change my details' : 'Add my details'}</Button>
          )}
        </Step>
        <Step n={2} done={g.myWishlistDone} title="Write your wishlist">
          <p className="text-[15px] text-muted">Add {LIMITS.wishlistMin} to {LIMITS.wishlistMax} things you would enjoy.</p>
          <Link to={`/groups/${g.id}/wishlist`} className={linkCls}>{g.myWishlistDone ? 'Edit my wishlist' : 'Write my wishlist'}</Link>
        </Step>
        {!elephant && (
        <Step n={3} done={drawn} title="See your person">
          {drawn ? (
            <Link to={`/groups/${g.id}/reveal`} className={linkCls}>See who you drew</Link>
          ) : (
            <p className="text-[15px] text-muted">Opens after the draw on {formatDate(g.drawDate)}, or sooner if the organiser runs it.</p>
          )}
        </Step>
        )}
        {r2 && !elephant && (
          <Step n={4} title="Messages and gifts">
            <div className="flex flex-wrap gap-3">
              <Link to={`/groups/${g.id}/messages`} className={linkCls}>Anonymous messages</Link>
              <Link to={`/groups/${g.id}/gift`} className={linkCls}>Your gift</Link>
            </div>
          </Step>
        )}
      </ol>
    </Section>
  );
}

function DetailsForm({ groupId, onSaved, onCancel }: { groupId: string; onSaved: () => Promise<void>; onCancel: () => void }) {
  const api = useApi();
  const { session } = useSession();
  const mine = useLoad<MembershipInput | null>(() => api.getMyMembership(groupId), [api, groupId]);
  const [form, setForm] = useState<Partial<MembershipInput> | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [errors, setErrors] = useState<{ name?: string; address?: string }>({});

  if (mine.loading) return <p role="status" className="text-muted">Loading…</p>;
  const v = {
    displayName: form?.displayName ?? mine.data?.displayName ?? session?.name ?? '',
    address: form?.address ?? mine.data?.address ?? '',
    phone: form?.phone ?? mine.data?.phone ?? '',
  };
  const set = (p: Partial<MembershipInput>) => setForm((o) => ({ ...o, ...p }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!v.displayName.trim()) errs.name = 'Tell the group what to call you.';
    if (!v.address.trim()) errs.address = 'Add the address where your gift should be sent.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setProblem('');
    try {
      await api.saveMembership(groupId, { displayName: v.displayName.trim(), address: v.address.trim(), phone: v.phone.trim() || undefined });
      await onSaved();
    } catch (err) {
      setProblem(errorText(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4 rounded-2xl bg-surface p-5">
      <Field label="Name shown to the group" value={v.displayName} error={errors.name} onChange={(e) => set({ displayName: e.target.value })} />
      <Field label="Delivery address" multiline value={v.address} error={errors.address} onChange={(e) => set({ address: e.target.value })} />
      <Field label="Phone (optional)" type="tel" value={v.phone} onChange={(e) => set({ phone: e.target.value })} />
      <div aria-live="polite">{problem && <Notice tone="error">{problem}</Notice>}</div>
      <div className="flex gap-3">
        <Button type="submit" busy={busy}>Save</Button>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}


/* ---------- preferences (choose your giver) ---------- */

function Preferences({ g }: { g: GroupDetail }) {
  const api = useApi();
  const { session } = useSession();
  const data = useLoad(async () => {
    const [members, prefs] = await Promise.all([api.listMembers(g.id), api.getPreferences(g.id)]);
    return { members, prefs };
  }, [api, g.id]);
  const [picks, setPicks] = useState<UserId[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState(false);

  const others: GroupMemberLite[] = (data.data?.members ?? []).filter((m) => m.userId !== session?.userId);
  const current = picks ?? (data.data?.prefs.wantToGive ?? []).filter((id) => others.some((m) => m.userId === id));
  const name = (id: UserId) => others.find((m) => m.userId === id)?.displayName ?? 'Someone';
  const update = (next: UserId[]) => { setPicks(next); setSaved(false); };
  const move = (i: number, d: number) => {
    const next = [...current];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    update(next);
  };

  async function save() {
    setBusy(true);
    setProblem('');
    try {
      await api.savePreferences(g.id, { wantToGive: current });
      setSaved(true);
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Who would you like to give to?">
      <p className="max-w-2xl text-[15px] text-muted">
        Pick up to 3 people, most wanted first. This is a wish, not a promise. The draw follows it where the rules allow,
        and you may be matched with someone else. Nobody sees your picks.
      </p>
      {data.loading && <p role="status" className="text-muted">Loading members…</p>}
      {data.error && (
        <div className="space-y-3"><Notice tone="error">We could not load the members. {data.error}</Notice>
          <Button variant="secondary" onClick={() => void data.reload()}>Try again</Button></div>
      )}
      {data.data && (
        <div className="space-y-4">
          {others.length === 0 ? <Notice>Nobody else has joined yet. Come back once they have.</Notice> : (
            <>
              {current.length > 0 && (
                <ol className="space-y-2" aria-label="Your picks, most wanted first">
                  {current.map((id, i) => (
                    <li key={id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface px-4 py-2">
                      <span className="text-[17px]">{i + 1}. {name(id)}</span>
                      <span className="flex flex-wrap gap-1">
                        <Button variant="ghost" disabled={i === 0} aria-label={`Move ${name(id)} up`} onClick={() => move(i, -1)}>Up</Button>
                        <Button variant="ghost" disabled={i === current.length - 1} aria-label={`Move ${name(id)} down`} onClick={() => move(i, 1)}>Down</Button>
                        <Button variant="ghost" aria-label={`Remove ${name(id)}`} onClick={() => update(current.filter((x) => x !== id))}>Remove</Button>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              {current.length < 3 && (
                <div>
                  <label htmlFor="pref-add" className="block text-[15px] font-medium">Add a person</label>
                  <select id="pref-add" className={`${selectClass} mt-1 min-h-11 sm:w-auto`} value=""
                    onChange={(e) => e.target.value && update([...current, e.target.value])}>
                    <option value="">Choose someone</option>
                    {others.filter((m) => !current.includes(m.userId)).map((m) => (
                      <option key={m.userId} value={m.userId}>{m.displayName}</option>
                    ))}
                  </select>
                </div>
              )}
              <Button onClick={() => void save()} busy={busy}>Save my wishes</Button>
            </>
          )}
          <div aria-live="polite">
            {saved && <p className="text-ok">Saved. Remember it is a wish, not a promise.</p>}
            {problem && <Notice tone="error">{problem}</Notice>}
          </div>
        </div>
      )}
    </Section>
  );
}

/* ---------- pods ---------- */

function PodPanel({ g }: { g: GroupDetail }) {
  const api = useApi();
  const { session } = useSession();
  const members = useLoad(() => api.listMembers(g.id), [api, g.id]);
  const others = (members.data ?? []).filter((m) => m.userId !== session?.userId);
  return (
    <Section title="This pod">
      <p className="text-[17px]">This pod runs itself. The draw happens automatically on {formatDate(g.drawDate)}.</p>
      <p className="text-[15px] text-muted">There is no organiser. If someone makes you uncomfortable, you can report or block them.</p>
      {members.error && <Notice tone="error">We could not load the members. {members.error}</Notice>}
      {members.data && (
        <Suspense fallback={<p role="status" className="text-muted">Loading report and block options…</p>}>
          <ReportBlockMenu groupId={g.id} members={others} onDone={() => void members.reload()} />
        </Suspense>
      )}
    </Section>
  );
}

/* ---------- leave ---------- */

function LeaveGroup({ g }: { g: GroupDetail }) {
  const api = useApi();
  const nav = useNavigate();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function leave() {
    setBusy(true);
    setProblem('');
    try {
      await api.leaveGroup(g.id);
      nav('/groups');
    } catch (e) {
      setProblem(errorText(e));
      setBusy(false);
    }
  }

  return (
    <Section title="Leave this group">
      <p className="text-[15px] text-muted">You can leave until the names are drawn. Your wishlist and address are removed.</p>
      {asking ? (
        <div className="flex flex-wrap gap-3">
          <Button variant="danger" busy={busy} onClick={leave}>Yes, leave {g.name}</Button>
          <Button variant="ghost" onClick={() => setAsking(false)}>Stay in the group</Button>
        </div>
      ) : (
        <Button variant="secondary" onClick={() => setAsking(true)}>Leave group</Button>
      )}
      <div aria-live="polite">{problem && <Notice tone="error">{problem}</Notice>}</div>
    </Section>
  );
}

/* ---------- organiser ---------- */

function OrganiserPanel({ g, dash, loading, error, onChanged }: {
  g: GroupDetail; dash: Dashboard | null; loading: boolean; error: string | null; onChanged: () => Promise<void>;
}) {
  const [panel, setPanel] = useState<null | 'invite' | 'edit' | 'offlimits'>(null);
  const toggle = (p: 'invite' | 'edit' | 'offlimits') => setPanel((cur) => (cur === p ? null : p));
  const drawn = !BEFORE_DRAW.includes(g.state);

  return (
    <>
      <Section title="Organiser dashboard"
        aside={g.exchangeType === 'white-elephant' ? undefined : <p className="text-[14px] text-muted">You never see who drew whom.</p>}>
        <p className="text-[15px]">Where things stand: {STATE_LABEL[g.state]}.</p>
        {loading && <p role="status" className="text-muted">Loading the dashboard…</p>}
        {error && (
          <div className="space-y-3" aria-live="polite">
            <Notice tone="error">We could not load the dashboard. {error}</Notice>
            <Button variant="secondary" onClick={() => void onChanged()}>Try again</Button>
          </div>
        )}
        {dash && <Members g={g} dash={dash} onChanged={onChanged} />}
        {dash && g.exchangeType !== 'white-elephant' && <DrawPanel g={g} dash={dash} onChanged={onChanged} />}
        {dash && <ReportedThreads g={g} dash={dash} onChanged={onChanged} />}
        <LifecyclePanel g={g} onChanged={onChanged} />
        <div className="flex flex-wrap gap-3 pt-2">
          <Button variant="secondary" aria-expanded={panel === 'invite'} onClick={() => toggle('invite')}>Invite people</Button>
          <Button variant="secondary" aria-expanded={panel === 'edit'} onClick={() => toggle('edit')}>Edit group</Button>
          {!drawn && g.exchangeType !== 'white-elephant' && (
            <Button variant="secondary" aria-expanded={panel === 'offlimits'} onClick={() => toggle('offlimits')}>Off-limits pairs</Button>
          )}
        </div>
        {panel === 'invite' && (
          <Card><InviteBox code={g.inviteCode} link={inviteLink(g.inviteCode)} groupName={g.name} /></Card>
        )}
        {panel === 'edit' && (
          <Card><EditGroup g={g} onSaved={async () => { setPanel(null); await onChanged(); }} /></Card>
        )}
        {panel === 'offlimits' && dash && (
          <Card><EditOffLimits g={g} dash={dash} onSaved={async () => { setPanel(null); await onChanged(); }} /></Card>
        )}
      </Section>
    </>
  );
}

function ReportedThreads({ g, dash, onChanged }: { g: GroupDetail; dash: Dashboard; onChanged: () => Promise<void> }) {
  const api = useApi();
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const open = (dash.reportedThreads ?? []).filter((t) => !t.muted);
  if (open.length === 0) return null;

  async function mute(threadId: string) {
    setBusy(threadId);
    setProblem('');
    try {
      await api.muteThread(g.id, threadId);
      await onChanged();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <h3 className="text-[19px] font-semibold">Reported conversations</h3>
      <ul className="mt-3 divide-y divide-line">
        {open.map((t) => (
          <li key={t.threadId} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <p className="text-[15px]">
              {t.reports} {t.reports === 1 ? 'member' : 'members'} reported a conversation. You can mute it without reading it.
            </p>
            <Button variant="secondary" busy={busy === t.threadId} aria-label={`Mute reported conversation (${t.reports} ${t.reports === 1 ? 'report' : 'reports'})`}
              onClick={() => void mute(t.threadId)}>Mute</Button>
          </li>
        ))}
      </ul>
      <div aria-live="polite">{problem && <Notice tone="error">{problem}</Notice>}</div>
    </Card>
  );
}

function LifecyclePanel({ g, onChanged }: { g: GroupDetail; onChanged: () => Promise<void> }) {
  const api = useApi();
  const nav = useNavigate();
  const [asking, setAsking] = useState<null | 'close' | 'next'>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const finished = g.state === 'DELIVERED' || g.state === 'CLOSED';

  async function close() {
    setBusy(true);
    setProblem('');
    try {
      await api.closeGroup(g.id);
      setAsking(null);
      await onChanged();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function next() {
    setBusy(true);
    setProblem('');
    try {
      const r = await api.startNextRound(g.id);
      nav(`/groups/${r.groupId}`);
    } catch (e) {
      setProblem(errorText(e));
      setBusy(false);
    }
  }

  return (
    <Card>
      <h3 className="text-[19px] font-semibold">Close or renew</h3>
      {g.state === 'CLOSED' && (
        <p className="mt-2 text-[15px] text-muted">This group is closed. Addresses are deleted 30 days after closing.</p>
      )}
      <div className="mt-4 flex flex-wrap gap-3">
        {g.state !== 'CLOSED' && asking !== 'close' && (
          <Button variant="secondary" onClick={() => setAsking('close')}>Close group</Button>
        )}
        {finished && asking !== 'next' && (
          <Button variant="secondary" onClick={() => setAsking('next')}>Start a new round</Button>
        )}
      </div>
      {asking === 'close' && (
        <div className="mt-4 space-y-3 rounded-2xl bg-bg p-4">
          <p className="text-[15px]">
            Close this group? Nothing more can happen in it, and everyone&apos;s addresses are deleted 30 days later.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button variant="danger" busy={busy} onClick={() => void close()}>Yes, close {g.name}</Button>
            <Button variant="ghost" onClick={() => setAsking(null)}>Keep it open</Button>
          </div>
        </div>
      )}
      {asking === 'next' && (
        <div className="mt-4 space-y-3 rounded-2xl bg-bg p-4">
          <p className="text-[15px]">
            This makes a new group with the same people. Last round&apos;s pairings are avoided, so nobody draws the same person twice in a row.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button busy={busy} onClick={() => void next()}>Start the new round</Button>
            <Button variant="ghost" onClick={() => setAsking(null)}>Not now</Button>
          </div>
        </div>
      )}
      <div aria-live="polite">{problem && <Notice tone="error">{problem}</Notice>}</div>
    </Card>
  );
}

function Members({ g, dash, onChanged }: { g: GroupDetail; dash: Dashboard; onChanged: () => Promise<void> }) {
  const api = useApi();
  const { session } = useSession();
  const [asking, setAsking] = useState<UserId | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const joined = dash.members.filter((m) => m.status === 'active');
  const done = joined.filter((m) => m.wishlistCount >= LIMITS.wishlistMin);

  async function out(userId: UserId) {
    setBusy(true);
    setProblem('');
    try {
      await api.markMemberOut(g.id, userId);
      setAsking(null);
      await onChanged();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (dash.members.length === 0) {
    return <Empty title="Nobody has joined yet">Use Invite people to share the code or link.</Empty>;
  }
  return (
    <div className="space-y-4">
      <p className="text-[17px]">
        {joined.length} joined, {done.length} finished their wishlist.
      </p>
      <ul className="divide-y divide-line rounded-3xl bg-surface px-5" aria-label="Members">
        {dash.members.map((m) => (
          <li key={m.userId} data-status={m.status} className={`flex flex-wrap items-center justify-between gap-3 py-4 ${m.status === 'out' ? 'opacity-60' : ''}`}>
            <div>
              <p className={m.status === 'out' ? 'line-through' : 'font-medium'}>
                {m.displayName}{m.status === 'out' && <> <Chip>Out</Chip></>}
              </p>
              <p className="text-[14px] text-muted">
                {m.status === 'invited' ? 'Invited, has not joined yet'
                  : m.status === 'out' ? 'Out of the group'
                  : m.wishlistCount >= LIMITS.wishlistMin ? `Wishlist done, ${m.wishlistCount} items`
                  : m.wishlistCount === 0 ? 'Wishlist not started'
                  : `Wishlist has ${m.wishlistCount} of ${LIMITS.wishlistMin} items needed`}
              </p>
            </div>
            {m.status !== 'out' && m.userId !== session?.userId && (
              asking === m.userId ? (
                <div className="flex flex-wrap gap-2">
                  <Button variant="danger" busy={busy} onClick={() => void out(m.userId)}>Yes, mark {m.displayName} out</Button>
                  <Button variant="ghost" onClick={() => setAsking(null)}>Cancel</Button>
                </div>
              ) : (
                <Button variant="ghost" aria-label={`Mark ${m.displayName} out`} onClick={() => setAsking(m.userId)}>Mark out</Button>
              )
            )}
          </li>
        ))}
      </ul>
      <div aria-live="polite">{problem && <Notice tone="error">{problem}</Notice>}</div>
    </div>
  );
}

function DrawPanel({ g, dash, onChanged }: { g: GroupDetail; dash: Dashboard; onChanged: () => Promise<void> }) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [confirmThin, setConfirmThin] = useState(false);
  const [failure, setFailure] = useState<{ reason: string; suggestions: string[] } | null>(null);
  const [problem, setProblem] = useState('');
  const [success, setSuccess] = useState(false);

  if (dash.drawn || !BEFORE_DRAW.includes(g.state)) {
    return (
      <Card>
        <h3 className="text-[19px] font-semibold">The draw is done</h3>
        <p className="mt-2 text-[15px] text-muted">
          Everyone can now see the person they drew. As organiser you do not see who drew whom, and nobody can see who drew them.
        </p>
        <div aria-live="polite">{success && <p className="mt-3 text-ok">The names are drawn. Everyone has been told.</p>}</div>
      </Card>
    );
  }

  const active = dash.members.filter((m) => m.status === 'active');
  const thin = active.filter((m) => m.wishlistCount < LIMITS.wishlistMin);
  const tooFew = active.length < LIMITS.minGroupSize;

  async function run() {
    setBusy(true);
    setFailure(null);
    setProblem('');
    try {
      const r = await api.runDraw(g.id);
      if (r.ok) {
        setSuccess(true);
        await onChanged();
      } else {
        setFailure({ reason: r.reason, suggestions: r.suggestions });
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'NO_VALID_DRAW') {
        setFailure({ reason: e.message, suggestions: [] });
      } else {
        setProblem(errorText(e));
      }
    } finally {
      setBusy(false);
      setConfirmThin(false);
    }
  }

  return (
    <Card>
      <h3 className="text-[19px] font-semibold">Run the draw</h3>
      <p className="mt-2 text-[15px] text-muted">
        The names are drawn on {formatDate(g.drawDate)}. You can run it earlier once everyone is ready. It can only be run once.
      </p>
      {tooFew && (
        <p className="mt-4 text-[15px]">You need at least {LIMITS.minGroupSize} people who have joined. {active.length} so far.</p>
      )}
      {thin.length > 0 && !tooFew && (
        <div className="mt-4 rounded-2xl bg-bg p-4 text-[15px]">
          <p className="font-medium">Some wishlists are short.</p>
          <p className="text-muted">
            These people have fewer than {LIMITS.wishlistMin} items: {thin.map((m) => m.displayName).join(', ')}. Their {occasionPreset(g.occasion.toLowerCase()).giver} will have less to go on.
          </p>
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        {thin.length > 0 && !confirmThin ? (
          <Button disabled={tooFew} onClick={() => setConfirmThin(true)}>Run the draw</Button>
        ) : (
          <Button disabled={tooFew} busy={busy} onClick={() => void run()}>
            {thin.length > 0 ? 'Run the draw anyway' : 'Run the draw'}
          </Button>
        )}
        {confirmThin && <Button variant="ghost" onClick={() => setConfirmThin(false)}>Wait for wishlists</Button>}
      </div>
      <div aria-live="polite" className="mt-4">
        {failure && (
          <div className="space-y-2 rounded-2xl bg-bg p-4">
            <p className="font-medium text-danger">The draw could not run.</p>
            <p className="text-[15px]">{failure.reason}</p>
            {failure.suggestions.length > 0 && (
              <>
                <p className="text-[15px] text-muted">Things you could change:</p>
                <ul className="list-disc space-y-1 pl-5 text-[15px]">
                  {failure.suggestions.map((s) => <li key={s}>{s}</li>)}
                </ul>
              </>
            )}
          </div>
        )}
        {problem && <Notice tone="error">{problem}</Notice>}
      </div>
    </Card>
  );
}

function EditGroup({ g, onSaved }: { g: GroupDetail; onSaved: () => Promise<void> }) {
  const api = useApi();
  const locked = !BEFORE_DRAW.includes(g.state);
  const [v, setV] = useState<GroupFormValues>({
    name: g.name, budgetMin: String(g.budgetMin), budgetMax: String(g.budgetMax), currency: g.currency,
    wishlistDeadline: g.wishlistDeadline.slice(0, 10), drawDate: g.drawDate.slice(0, 10),
  });
  const [allowReciprocal, setAllowReciprocal] = useState(g.allowReciprocal);
  const [notes, setNotes] = useState(g.notes ?? '');
  const [errors, setErrors] = useState<ReturnType<typeof validateGroup>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs = validateGroup(v, { checkMoney: !locked });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setProblem('');
    try {
      await api.updateGroup(g.id, locked
        ? { wishlistDeadline: v.wishlistDeadline, drawDate: v.drawDate, notes }
        : {
            name: v.name.trim(), budgetMin: Number(v.budgetMin), budgetMax: Number(v.budgetMax),
            wishlistDeadline: v.wishlistDeadline, drawDate: v.drawDate, allowReciprocal, notes,
          });
      await onSaved();
    } catch (err) {
      setProblem(errorText(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      {locked && <p className="text-[15px] text-muted">The names are drawn, so only the dates and the note can change now.</p>}
      <GroupFields values={v} errors={errors} lockRules={locked} onChange={(p) => setV((o) => ({ ...o, ...p }))} />
      {g.exchangeType !== 'white-elephant' && (
        <Check label="Allow two people to draw each other" checked={allowReciprocal} disabled={locked} onChange={setAllowReciprocal} />
      )}
      <Field label="Note for the group" multiline value={notes} onChange={(e) => setNotes(e.target.value)} />
      <div aria-live="polite">{problem && <Notice tone="error">{problem}</Notice>}</div>
      <Button type="submit" busy={busy}>Save changes</Button>
    </form>
  );
}

function EditOffLimits({ g, dash, onSaved }: { g: GroupDetail; dash: Dashboard; onSaved: () => Promise<void> }) {
  const api = useApi();
  const [pairs, setPairs] = useState<Array<[UserId, UserId]>>(dash.offLimits);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const people = dash.members.filter((m) => m.status !== 'out');

  async function save() {
    setBusy(true);
    setProblem('');
    try {
      await api.setOffLimits(g.id, pairs);
      await onSaved();
    } catch (e) {
      setProblem(errorText(e));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <p className="text-[15px] text-muted">
        People on a pair will never be matched with each other. You can add people who have not joined yet once they do.
      </p>
      {people.length < 2 ? <Notice>At least two people need to be in the group first.</Notice>
        : <OffLimitsEditor people={people} pairs={pairs} onChange={setPairs} />}
      <div aria-live="polite">{problem && <Notice tone="error">{problem}</Notice>}</div>
      <Button onClick={() => void save()} busy={busy}>Save pairs</Button>
    </div>
  );
}

/* ---------- white elephant turn order ---------- */

function TurnOrderPanel({ g }: { g: GroupDetail }) {
  const api = useApi();
  const { session } = useSession();
  const order = useLoad<TurnOrder>(() => api.getTurnOrder(g.id), [api, g.id]);
  const members = useLoad(() => (g.role === 'organiser' ? api.getDashboard(g.id) : Promise.resolve(null)), [api, g.id, g.role]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const activeCount = (members.data?.members ?? []).filter((m) => m.status === 'active').length || g.memberCount;
  const tooFew = activeCount < LIMITS.minGroupSize;
  const t = order.data;
  const mine = t?.myPosition ?? t?.order.find((e) => e.userId === session?.userId)?.position;

  async function set() {
    setBusy(true);
    setProblem('');
    try {
      await api.setTurnOrder(g.id);
      await order.reload();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Turn order">
      {order.loading && <p role="status" className="text-muted">Loading the turn order…</p>}
      {order.error && (
        <div className="space-y-3"><Notice tone="error">We could not load the turn order. {order.error}</Notice>
          <Button variant="secondary" onClick={() => void order.reload()}>Try again</Button></div>
      )}
      {t && !t.set && (
        <div className="space-y-4">
          <p className="text-[17px]">The turn order has not been set yet.</p>
          {g.role === 'organiser' && (
            <>
              <p className="text-[15px] text-muted">
                Setting it picks a random order for everyone who has joined. You need at least {LIMITS.minGroupSize} people. {activeCount} so far.
              </p>
              <Button disabled={tooFew} busy={busy} onClick={() => void set()}>Set the turn order</Button>
            </>
          )}
        </div>
      )}
      {t?.set && (
        <div className="space-y-4">
          {mine !== undefined && <p className="text-[19px] font-semibold">You go {ordinal(mine)}</p>}
          <ol className="divide-y divide-line rounded-3xl bg-surface px-5" aria-label="Turn order">
            {t.order.map((e) => (
              <li key={e.userId} className="flex min-h-11 items-center gap-4 py-3">
                <span className="w-8 text-[15px] text-muted">{e.position}</span>
                <span className={e.userId === session?.userId ? 'font-semibold' : ''}>
                  {e.displayName}{e.userId === session?.userId ? ' (you)' : ''}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {t && (
        <div className="space-y-1 text-[15px] text-muted">
          <p className="font-medium text-fg">How it works</p>
          <p>
            On your turn you open a new gift or steal one that is already open. Each gift can be stolen up to {t.stealLimit}{' '}
            {t.stealLimit === 1 ? 'time' : 'times'}. After that it stays with its owner.
          </p>
        </div>
      )}
      <div aria-live="polite">{problem && <Notice tone="error">{problem}</Notice>}</div>
    </Section>
  );
}

/* ---------- reveal after the exchange ---------- */

function RevealSanta({ g }: { g: GroupDetail }) {
  const api = useApi();
  const giver = occasionPreset(g.occasion.toLowerCase()).giver;
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SantaReveal | null>(null);
  const [problem, setProblem] = useState('');
  if (!g.revealAfterExchange || (g.state !== 'DELIVERED' && g.state !== 'CLOSED')) return null;

  async function reveal() {
    setBusy(true);
    setProblem('');
    try {
      setResult(await api.getSantaReveal(g.id));
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={`Your ${giver}`}>
      <p className="text-[15px] text-muted">The exchange is over. If you want to know who gave to you, you can look now.</p>
      {!result && <Button variant="secondary" busy={busy} onClick={() => void reveal()}>Reveal my {giver}</Button>}
      <div aria-live="polite">
        {result && (result.santaName
          ? <p className="text-[19px] font-semibold">Your {giver} was {result.santaName}.</p>
          : <p className="text-[15px] text-muted">This is not available for your group.</p>)}
        {problem && <Notice tone="error">{problem}</Notice>}
      </div>
    </Section>
  );
}

/* ---------- activity feed ---------- */

const ANNOUNCE_MAX = 280;

function ActivityFeed({ g }: { g: GroupDetail }) {
  const api = useApi();
  const feed = useLoad<ActivityItem[]>(() => api.listActivity(g.id), [api, g.id]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [posted, setPosted] = useState(false);
  const items = [...(feed.data ?? [])].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  async function post(e: FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return setProblem('Write something to share first.');
    setBusy(true);
    setProblem('');
    setPosted(false);
    try {
      await api.postAnnouncement(g.id, t);
      setText('');
      setPosted(true);
      await feed.reload();
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Activity">
      {g.role === 'organiser' && (
        <form onSubmit={post} noValidate className="space-y-3">
          <Field label="Announcement" multiline value={text} maxLength={ANNOUNCE_MAX}
            onChange={(e) => { setText(e.target.value); setPosted(false); }}
            hint="Shown to everyone in the group. Keep it short." />
          <p className="text-[14px] text-muted">{text.length} of {ANNOUNCE_MAX} characters</p>
          <Button type="submit" variant="secondary" busy={busy}>Post announcement</Button>
          <div aria-live="polite">
            {posted && <p className="text-ok">Announcement posted.</p>}
            {problem && <Notice tone="error">{problem}</Notice>}
          </div>
        </form>
      )}
      {feed.loading && <p role="status" className="text-muted">Loading activity…</p>}
      {feed.error && (
        <div className="space-y-3"><Notice tone="error">We could not load the activity. {feed.error}</Notice>
          <Button variant="secondary" onClick={() => void feed.reload()}>Try again</Button></div>
      )}
      {feed.data && items.length === 0 && <Empty title="Nothing has happened yet">News about your group will show up here.</Empty>}
      {items.length > 0 && (
        <ul className="divide-y divide-line" aria-label="Recent activity">
          {items.map((a) => (
            <li key={a.id} className="py-3">
              <p className="text-[15px]">{a.text}</p>
              <p className="text-[14px] text-muted"><time dateTime={a.at}>{relativeTime(a.at)}</time></p>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
