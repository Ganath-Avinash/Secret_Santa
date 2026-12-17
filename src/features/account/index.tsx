import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi, useSession } from '../../app/session';
import { Button, Card, Field, Loading, Notice, Page } from '../../components';
import type { Profile } from '../../domain/types';
import { Select } from '../lists/shared';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n: number) => String(n).padStart(2, '0');

function ProfileForm({ profile }: { profile: Profile }) {
  const api = useApi();
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [month, setMonth] = useState(profile.birthday?.split('-')[0] ?? '');
  const [day, setDay] = useState(profile.birthday?.split('-')[1] ?? '');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [nameError, setNameError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    setError('');
    if (!name.trim()) { setNameError('Enter your name.'); return; }
    setNameError('');
    if (!!month !== !!day) { setError('Choose both a month and a day for your birthday, or leave both empty.'); return; }
    setBusy(true);
    try {
      const p = await api.updateMe({ name: name.trim(), ...(phone.trim() ? { phone: phone.trim() } : {}), ...(month && day ? { birthday: `${month}-${day}` } : {}) });
      setName(p.name);
      setPhone(p.phone ?? '');
      setSaved(true);
    } catch {
      setError('We could not save your profile. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="text-[24px]">Profile</h2>
      <form onSubmit={submit} className="mt-6 space-y-5" noValidate>
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" error={nameError} />
        <Field label="Email" value={profile.email} readOnly hint="Your email is how you sign in. It cannot be changed here." />
        <Field label="Phone (optional)" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
        <fieldset className="space-y-2">
          <legend className="text-[15px] font-medium">Birthday (optional)</legend>
          <p className="text-[14px] text-muted">People who follow your lists can see when it is coming up. We never ask for the year.</p>
          <div className="grid grid-cols-2 gap-4">
            <Select label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
              <option value="">Month</option>
              {MONTHS.map((m, i) => <option key={m} value={pad(i + 1)}>{m}</option>)}
            </Select>
            <Select label="Day" value={day} onChange={(e) => setDay(e.target.value)}>
              <option value="">Day</option>
              {Array.from({ length: 31 }, (_, i) => <option key={i} value={pad(i + 1)}>{i + 1}</option>)}
            </Select>
          </div>
        </fieldset>
        {error && <Notice tone="error">{error}</Notice>}
        {saved && <Notice tone="ok">Saved</Notice>}
        <Button type="submit" busy={busy}>Save profile</Button>
      </form>
    </Card>
  );
}

function YourData() {
  return (
    <Card>
      <h2 className="text-[24px]">Your data</h2>
      <ul className="mt-4 list-disc space-y-3 pl-5 text-[17px] text-muted">
        <li>We store your name, your email and, if you add one, your phone number.</li>
        <li>For each group you also give an address. It belongs to that group only, and it is deleted 30 days after the group closes.</li>
        <li>We store your wishlists and the messages you send inside a group.</li>
        <li>Nobody can list who is matched with whom. That includes organisers and us.</li>
      </ul>
    </Card>
  );
}

function DeleteAccount({ email }: { email: string }) {
  const api = useApi();
  const { refresh } = useSession();
  const navigate = useNavigate();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const matches = typed.trim().toLowerCase() === email.toLowerCase();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!matches) return;
    setBusy(true);
    setError('');
    try {
      await api.deleteAccount();
    } catch {
      setError('We could not delete your account. Nothing was changed. Please try again.');
      setBusy(false);
      return;
    }
    try { await refresh(); } catch { /* signed out below regardless */ }
    navigate('/', { replace: true });
  }

  return (
    <section aria-labelledby="del-h" className="rounded-3xl border border-danger p-6 sm:p-8">
      <h2 id="del-h" className="text-[24px] text-danger">Delete my account</h2>
      <p className="mt-3 text-[17px] text-muted">This permanently deletes your profile, wishlists, messages and addresses. It cannot be undone.</p>
      <ul className="mt-4 list-disc space-y-3 pl-5 text-[17px] text-muted">
        <li>You are removed from every group you are in.</li>
        <li>If a draw already happened, your Santa and the person you give to are re-matched. They are not told why.</li>
        <li>You do not need to hand over or close the groups you organise. They carry on without you if at least 3 people remain. If fewer remain, the organiser is told.</li>
      </ul>
      <form onSubmit={submit} className="mt-6 space-y-5" noValidate>
        <Field label={`Type ${email} to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" variant="danger" busy={busy} disabled={!matches}>Delete my account</Button>
      </form>
    </section>
  );
}

export default function Account() {
  const api = useApi();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setError('');
    api.getMe().then((p) => { if (live) setProfile(p); }).catch(() => { if (live) setError('We could not load your account.'); });
    return () => { live = false; };
  }, [api, attempt]);

  return (
    <Page title="Account" narrow>
      {error ? (
        <div className="space-y-4">
          <Notice tone="error">{error}</Notice>
          <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
        </div>
      ) : !profile ? <Loading label="Loading your account" /> : (
        <div className="space-y-8">
          <ProfileForm profile={profile} />
          <YourData />
          <DeleteAccount email={profile.email} />
        </div>
      )}
    </Page>
  );
}
