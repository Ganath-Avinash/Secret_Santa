import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Empty, Field, Loading, Notice, Page } from '../../components';
import { useApi } from '../../app/session';
import { BUDGET_BANDS } from '../../domain/types';
import type { BudgetBand, PodSummary } from '../../domain/types';

export { ReportBlockMenu } from './ReportBlockMenu';

function errText(e: unknown): string {
  return e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.';
}

const bandLabel = (b: BudgetBand) => BUDGET_BANDS.find((x) => x.id === b)?.label ?? b;

function JoinForm({ pod, onCancel, onJoined }: { pod: PodSummary; onCancel: () => void; onJoined: (r: { podId: string; groupId?: string }) => void }) {
  const api = useApi();
  const [displayName, setDisplayName] = useState('');
  const [address, setAddress] = useState('');
  const [errors, setErrors] = useState<{ name?: string; address?: string }>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const next: typeof errors = {};
    if (!displayName.trim()) next.name = 'Enter a display name.';
    if (!address.trim()) next.address = 'Enter an address, a locker or a city.';
    setErrors(next);
    if (next.name || next.address) return;
    setBusy(true);
    setErr('');
    try {
      onJoined(await api.joinPod(pod.id, { displayName: displayName.trim(), address: address.trim() }));
    } catch (x) {
      setErr(errText(x));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate aria-label={`Join ${pod.occasion} pod`} className="mt-5 space-y-4 border-t border-line pt-5">
      <Field label="Display name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} error={errors.name}
        hint="Your pod sees this name, not your account name." autoComplete="nickname" />
      <Field label="Address" multiline value={address} onChange={(e) => setAddress(e.target.value)} error={errors.address}
        hint="Only your Santa sees this, after the draw. A parcel locker or a city-level address is fine." autoComplete="street-address" />
      <div aria-live="polite">{err && <Notice tone="error">{err}</Notice>}</div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" busy={busy}>Join pod</Button>
        <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>Cancel</Button>
      </div>
    </form>
  );
}

export default function Pods() {
  const api = useApi();
  const navigate = useNavigate();
  const [band, setBand] = useState<BudgetBand | undefined>();
  const [pods, setPods] = useState<PodSummary[] | null>(null);
  const [error, setError] = useState('');
  const [joining, setJoining] = useState<string | null>(null);
  const [leaveBusy, setLeaveBusy] = useState<string | null>(null);
  const [status, setStatus] = useState('');

  const load = useCallback(() => {
    setPods(null);
    setError('');
    api.listPods(band ? { band } : undefined).then(setPods, (e) => setError(errText(e)));
  }, [api, band]);
  useEffect(load, [load]);

  async function leave(pod: PodSummary) {
    setLeaveBusy(pod.id);
    setStatus('');
    try {
      await api.leavePod(pod.id);
      setStatus(`You left the ${pod.occasion} pod.`);
      load();
    } catch (e) {
      setStatus(errText(e));
    } finally {
      setLeaveBusy(null);
    }
  }

  function joined(r: { podId: string; groupId?: string }) {
    if (r.groupId) { navigate(`/groups/${r.groupId}`); return; }
    setJoining(null);
    setStatus('You are in. We will tell you when the pod fills.');
    load();
  }

  return (
    <Page title="Public pods" lead="Join a small group of strangers, matched in 3s or 4s by budget. Nobody organises: the app runs the draw automatically, and your address is shown only to your Santa after the draw. A locker or city-level address is fine.">
      <div role="group" aria-label="Filter by budget" className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={!band} onClick={() => setBand(undefined)}
          className={`min-h-11 rounded-full px-4 text-[15px] font-medium ${!band ? 'bg-accent text-accent-ink' : 'bg-surface text-fg'}`}>All budgets</button>
        {BUDGET_BANDS.map((b) => (
          <button key={b.id} type="button" aria-pressed={band === b.id} onClick={() => setBand(b.id)}
            className={`min-h-11 rounded-full px-4 text-[15px] font-medium ${band === b.id ? 'bg-accent text-accent-ink' : 'bg-surface text-fg'}`}>{b.label}</button>
        ))}
      </div>
      <div aria-live="polite" className="mt-4">{status && <Notice>{status}</Notice>}</div>
      <div className="mt-6">
        {error ? (
          <div className="space-y-3"><Notice tone="error">{error}</Notice><Button variant="secondary" onClick={load}>Try again</Button></div>
        ) : !pods ? (
          <Loading label="Loading pods" />
        ) : pods.length === 0 ? (
          <Empty title="No open pods here yet">Try another budget, or check back soon.</Empty>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {pods.map((p) => (
              <li key={p.id} className="rounded-3xl bg-surface p-6">
                <h2 className="text-[22px] font-semibold">{p.occasion}</h2>
                <p className="mt-1 text-[15px] text-muted">{bandLabel(p.band)} {p.currency}</p>
                <p className="mt-3 text-[17px]">{p.memberCount} of {p.capacity} joined</p>
                <p className="mt-1 text-[15px] text-muted">{p.note}</p>
                {p.joined ? (
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <span className="text-[15px] font-medium text-ok">You have joined</span>
                    <Button variant="secondary" busy={leaveBusy === p.id} onClick={() => void leave(p)} aria-label={`Leave ${p.occasion} pod`}>Leave pod</Button>
                  </div>
                ) : joining === p.id ? (
                  <JoinForm pod={p} onCancel={() => setJoining(null)} onJoined={joined} />
                ) : (
                  <div className="mt-4"><Button onClick={() => setJoining(p.id)} aria-label={`Join ${p.occasion} pod`}>Join</Button></div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Page>
  );
}
