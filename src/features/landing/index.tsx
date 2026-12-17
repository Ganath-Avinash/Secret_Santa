import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSession } from '../../app/session';
import { Button } from '../../components';

const STEPS = [
  ['Create a group', 'Set a name, a budget range, a wishlist deadline and a draw date.'],
  ['Invite people', 'Share a link or a code. Everyone joins with their own account.'],
  ['Add wishlists', 'Each person lists ideas and sizes, and an address if they want a gift sent.'],
  ['Draw the names', 'The app matches everyone in one step and respects your off-limits pairs.'],
  ['Reveal and share', 'Each person opens their own match and can share it when they choose.'],
] as const;

export default function Landing() {
  const { session } = useSession();
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  function join(e: FormEvent) {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (!c) { setError('Enter the invite code.'); return; }
    nav(`/join/${encodeURIComponent(c)}`);
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-5">
      <section className="py-20 text-center sm:py-32">
        <h1 className="mx-auto max-w-3xl text-[44px] font-semibold leading-[1.05] tracking-tight sm:text-[72px]">
          Secret Santa, sorted.
        </h1>
        <p className="mx-auto mt-6 max-w-xl text-[19px] text-muted sm:text-[24px]">
          Draw names for your group, share wishlists and keep every match secret.
        </p>
        <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row sm:items-start">
          <Link to={session ? '/groups/new' : '/sign-up'}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-accent px-6 text-[17px] font-medium text-accent-ink hover:opacity-90 sm:w-auto">
            Organise a group
          </Link>
          <form onSubmit={join} noValidate aria-label="Join a group" className="w-full max-w-sm sm:w-auto">
            <div className="flex items-center gap-2">
              <label htmlFor="invite-code" className="sr-only">Invite code</label>
              <input id="invite-code" value={code} autoComplete="off" autoCapitalize="characters" placeholder="Enter invite code"
                aria-invalid={error ? true : undefined} aria-describedby={error ? 'invite-code-e' : undefined}
                onChange={(e) => { setCode(e.target.value); setError(''); }}
                className="min-h-11 min-w-0 flex-1 rounded-full border border-line bg-bg px-5 text-[17px] text-fg placeholder:text-muted/70 focus:border-accent" />
              <Button type="submit" variant="secondary" className="shrink-0 px-6 text-[17px]">Join a group</Button>
            </div>
            {error && <p id="invite-code-e" role="alert" className="mt-2 text-left text-[14px] text-danger">{error}</p>}
          </form>
        </div>
      </section>

      <section aria-labelledby="how" className="border-t border-line py-16 sm:py-24">
        <h2 id="how" className="text-[32px] font-semibold tracking-tight sm:text-[44px]">How it works</h2>
        <ol className="mt-10 grid gap-x-12 gap-y-8 sm:grid-cols-2">
          {STEPS.map(([title, body], i) => (
            <li key={title} className="flex gap-4">
              <span aria-hidden="true" className="w-6 shrink-0 text-[21px] font-semibold text-accent">{i + 1}</span>
              <div>
                <h3 className="text-[21px] font-semibold tracking-tight">{title}</h3>
                <p className="mt-1 text-[17px] text-muted">{body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="privacy" className="border-t border-line py-16 sm:py-24">
        <h2 id="privacy" className="text-[32px] font-semibold tracking-tight sm:text-[44px]">Your match stays yours</h2>
        <p className="mt-4 max-w-2xl text-[19px] text-muted">
          The app shows each person only their own match. Not even the organiser gets the full list.{' '}
          <Link to="/about" className="text-accent hover:underline">Read how it works</Link>.
        </p>
      </section>
    </div>
  );
}
