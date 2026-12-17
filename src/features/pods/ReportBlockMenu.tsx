import { useState } from 'react';
import { Button, Field, Notice } from '../../components';
import { useApi } from '../../app/session';
import type { GroupMemberLite } from '../../domain/types';

type Action = 'report' | 'block';

function errText(e: unknown): string {
  return e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.';
}

export function ReportBlockMenu({ groupId, members, onDone }: { groupId: string; members: GroupMemberLite[]; onDone?: () => void }) {
  const api = useApi();
  const [userId, setUserId] = useState('');
  const [action, setAction] = useState<Action>('report');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const person = members.find((m) => m.userId === userId);

  async function submit() {
    setBusy(true);
    setMsg(null);
    try {
      if (action === 'report') await api.reportMember(groupId, userId, reason.trim());
      else await api.blockMember(groupId, userId);
      setMsg({ tone: 'ok', text: action === 'report' ? 'Thank you. Your report was sent.' : 'Done. This person is blocked.' });
      setConfirming(false);
      setReason('');
      setUserId('');
      onDone?.();
    } catch (e) {
      setMsg({ tone: 'error', text: errText(e) });
    } finally {
      setBusy(false);
    }
  }

  function next(e: React.FormEvent) {
    e.preventDefault();
    if (!userId) { setMsg({ tone: 'error', text: 'Choose a person first.' }); return; }
    if (action === 'report' && !reason.trim()) { setMsg({ tone: 'error', text: 'Please tell us what happened.' }); return; }
    setMsg(null);
    if (action === 'block') setConfirming(true); else void submit();
  }

  return (
    <section aria-labelledby="rb-title" className="rounded-3xl bg-surface p-6">
      <h2 id="rb-title" className="text-[22px] font-semibold">Report or block someone</h2>
      <p className="mt-1 text-[15px] text-muted">Only the people running this service see a report. The other person is not told.</p>
      {confirming ? (
        <div className="mt-4 space-y-4">
          <p>
            Block {person?.displayName ?? 'this person'}? If the draw has not happened yet, you and this person will not be paired in it.
            If it has already happened, nothing changes for this round.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button variant="danger" busy={busy} onClick={() => void submit()}>Yes, block</Button>
            <Button variant="secondary" onClick={() => setConfirming(false)} disabled={busy}>Go back</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={next} className="mt-4 space-y-4" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="rb-person" className="block text-[15px] font-medium">Person</label>
            <select id="rb-person" value={userId} onChange={(e) => setUserId(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-line bg-bg px-4 text-[17px] text-fg focus:border-accent">
              <option value="">Choose a person</option>
              {members.map((m) => <option key={m.userId} value={m.userId}>{m.displayName}</option>)}
            </select>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-[15px] font-medium">What would you like to do?</legend>
            <label className="flex min-h-11 items-center gap-3">
              <input type="radio" name="rb-action" checked={action === 'report'} onChange={() => setAction('report')} className="h-5 w-5" />
              Report
            </label>
            <label className="flex min-h-11 items-center gap-3">
              <input type="radio" name="rb-action" checked={action === 'block'} onChange={() => setAction('block')} className="h-5 w-5" />
              Block
            </label>
          </fieldset>
          {action === 'report' && (
            <Field label="Reason" multiline value={reason} onChange={(e) => setReason(e.target.value)} hint="Say what happened in a few words." />
          )}
          <Button type="submit" busy={busy}>{action === 'report' ? 'Send report' : 'Continue'}</Button>
        </form>
      )}
      <div aria-live="polite" className="mt-4">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</div>
    </section>
  );
}

export default ReportBlockMenu;
