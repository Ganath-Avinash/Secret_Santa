import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useApi, useSession } from '../../app/session';
import { Button, Card, Field, Notice } from '../../components';
import { EMAIL_RE, messageOf, safeNext } from './AuthFrame';

export default function SignIn() {
  const api = useApi();
  const { refresh } = useSession();
  const nav = useNavigate();
  const loc = useLocation();
  const from = safeNext((loc.state as { from?: string } | null)?.from) ?? '/groups';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [keep, setKeep] = useState(true);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next: typeof errors = {};
    if (!EMAIL_RE.test(email.trim())) next.email = 'Enter a valid email address.';
    if (!password) next.password = 'Enter your password.';
    setErrors(next);
    setFailure('');
    if (next.email || next.password) return;
    setBusy(true);
    try {
      await api.signIn(email.trim(), password);
      await refresh();
      nav(from, { replace: true });
    } catch (err) {
      setFailure(messageOf(err, 'We could not sign you in. Check your email and password.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto grid w-full max-w-6xl min-[900px]:grid-cols-2">
      <div className="mx-auto w-full max-w-md px-5 py-16 sm:py-24">
        <h1 className="text-[34px] font-semibold leading-tight tracking-tight sm:text-[44px]">Sign in</h1>
        <p className="mt-3 text-[17px] text-muted">Welcome back. Pick up where your group left off.</p>
        <form onSubmit={submit} noValidate className="mt-10 space-y-5">
          {failure && <Notice tone="error">{failure}</Notice>}
          <Field label="Email" type="email" autoComplete="email" value={email} error={errors.email}
            onChange={(e) => setEmail(e.target.value)} />
          <div>
            <Field label="Password" type={show ? 'text' : 'password'} autoComplete="current-password" value={password}
              error={errors.password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" aria-pressed={show} onClick={() => setShow((s) => !s)}
              className="mt-2 rounded text-[14px] text-accent hover:underline">
              {show ? 'Hide password' : 'Show password'}
            </button>
          </div>
          <label className="flex items-center gap-3 text-[15px]">
            <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="h-5 w-5 accent-[rgb(var(--accent))]" />
            Keep me signed in
          </label>
          <Button type="submit" busy={busy} className="w-full">Sign in</Button>
        </form>
        <div className="mt-8 space-y-2 text-[15px]">
          <p><Link to="/reset" className="text-accent hover:underline">Forgot your password?</Link></p>
          <p className="text-muted">New here? <Link to="/sign-up" state={loc.state} className="text-accent hover:underline">Create an account</Link></p>
        </div>
      </div>
      <aside aria-label="What the app does" className="hidden bg-surface px-10 py-24 min-[900px]:flex min-[900px]:flex-col min-[900px]:justify-center">
        <div className="mx-auto w-full max-w-md space-y-5">
          <Card className="bg-bg">
            <h2 className="text-[21px] font-semibold tracking-tight">Draw names without anyone seeing the list</h2>
            <p className="mt-2 text-[16px] text-muted">The app picks every pair at once. You see only the person you give to.</p>
          </Card>
          <Card className="bg-bg">
            <h2 className="text-[21px] font-semibold tracking-tight">Keep wishlists and budgets in one place</h2>
            <p className="mt-2 text-[16px] text-muted">Everyone adds ideas before the draw, so your Santa knows what to buy.</p>
          </Card>
        </div>
      </aside>
    </div>
  );
}
