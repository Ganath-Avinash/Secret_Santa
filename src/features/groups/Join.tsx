import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, Card, Empty, Field, Notice, Page } from '../../components';
import { useSession } from '../../app/session';
import { budgetText, errorText, formatDate, useLoad } from './shared';

export default function Join() {
  const { code = '' } = useParams();
  const { api, session, ready } = useSession();
  const nav = useNavigate();
  const preview = useLoad(async () => (api ? api.previewInvite(code) : null), [api, code]);
  const [groupId, setGroupId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [errors, setErrors] = useState<{ name?: string; address?: string }>({});

  if (!ready || preview.loading) {
    return <Page narrow><p role="status" className="py-10 text-muted">Looking up your invite…</p></Page>;
  }
  const p = preview.data;
  if (preview.error || !p) {
    return (
      <Page title="Join a group" narrow>
        <Empty title="We could not find that invite">
          <p>Check the code or ask the organiser to send it again.</p>
          <p className="mt-4"><Link className="text-accent" to="/groups">Go to your groups</Link></p>
        </Empty>
      </Page>
    );
  }

  async function join() {
    if (!api) return;
    setBusy(true);
    setProblem('');
    try {
      const r = await api.joinByCode(code);
      setGroupId(r.groupId);
      setName((n) => n || session?.name || '');
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveDetails(e: FormEvent) {
    e.preventDefault();
    if (!api || !groupId) return;
    const errs: typeof errors = {};
    if (!name.trim()) errs.name = 'Tell the group what to call you.';
    if (!address.trim()) errs.address = 'Add the address where your gift should be sent.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setProblem('');
    try {
      await api.saveMembership(groupId, {
        displayName: name.trim(), address: address.trim(), phone: phone.trim() || undefined,
      });
      nav(`/groups/${groupId}`);
    } catch (err) {
      setProblem(errorText(err));
      setBusy(false);
    }
  }

  const summary = (
    <Card>
      <h2 className="text-[26px] font-semibold">{p.groupName}</h2>
      <dl className="mt-4 space-y-2 text-[15px]">
        <div className="flex justify-between gap-4"><dt className="text-muted">Gift amount</dt><dd>{budgetText(p.budgetMin, p.budgetMax, p.currency)}</dd></div>
        <div className="flex justify-between gap-4"><dt className="text-muted">Names are drawn on</dt><dd>{formatDate(p.drawDate)}</dd></div>
      </dl>
    </Card>
  );

  if (!session) {
    return (
      <Page title="You are invited" lead="Sign in to join this group." narrow>
        <div className="space-y-6">
          {summary}
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => nav('/sign-in', { state: { from: `/join/${code}` } })}>Sign in to join</Button>
            <Link to="/sign-up" state={{ from: `/join/${code}` }}
              className="inline-flex min-h-11 items-center rounded-full px-5 text-[15px] font-medium text-accent hover:bg-surface">
              Create an account
            </Link>
          </div>
        </div>
      </Page>
    );
  }

  if (!groupId) {
    return (
      <Page title="You are invited" lead="Take a look, then join when you are ready." narrow>
        <div className="space-y-6">
          {summary}
          <div aria-live="polite">{problem && <Notice tone="error">{problem}</Notice>}</div>
          <Button onClick={join} busy={busy}>Join this group</Button>
        </div>
      </Page>
    );
  }

  return (
    <Page title="Your details" lead={`You are in ${p.groupName}. Add where your gift should go.`} narrow>
      <form onSubmit={saveDetails} noValidate className="space-y-5">
        <Field label="Name shown to the group" value={name} error={errors.name} autoComplete="name"
          onChange={(e) => setName(e.target.value)} />
        <Field label="Delivery address" multiline value={address} error={errors.address} autoComplete="street-address"
          hint="Only the person who draws you will see this, after the draw."
          onChange={(e) => setAddress(e.target.value)} />
        <Field label="Phone (optional)" type="tel" value={phone} autoComplete="tel"
          hint="Helps a courier reach you."
          onChange={(e) => setPhone(e.target.value)} />
        <div aria-live="polite">{problem && <Notice tone="error">{problem}</Notice>}</div>
        <Button type="submit" busy={busy}>Save and go to the group</Button>
      </form>
    </Page>
  );
}
