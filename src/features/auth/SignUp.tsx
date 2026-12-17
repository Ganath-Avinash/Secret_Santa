import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useApi } from '../../app/session';
import { Button, Field, Notice } from '../../components';
import { AuthFrame, EMAIL_RE, messageOf, safeNext } from './AuthFrame';

export default function SignUp() {
  const api = useApi();
  const nav = useNavigate();
  const loc = useLocation();
  const [params] = useSearchParams();
  const next = safeNext((loc.state as { from?: string } | null)?.from) ?? safeNext(params.get('next'));
  const q = next ? `&next=${encodeURIComponent(next)}` : '';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ name?: string; email?: string; password?: string }>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next: typeof errors = {};
    if (!name.trim()) next.name = 'Enter your name.';
    if (!EMAIL_RE.test(email.trim())) next.email = 'Enter a valid email address.';
    if (password.length < 8) next.password = 'Use at least 8 characters.';
    setErrors(next);
    setFailure('');
    if (next.name || next.email || next.password) return;
    setBusy(true);
    try {
      await api.signUp({ name: name.trim(), email: email.trim(), password });
      nav(`/verify?email=${encodeURIComponent(email.trim())}${q}`);
    } catch (err) {
      setFailure(messageOf(err, 'We could not create your account. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame title="Create your account" lead="It takes a minute. We send a code to confirm your email.">
      <form onSubmit={submit} noValidate className="space-y-5">
        {failure && <Notice tone="error">{failure}</Notice>}
        <Field label="Name" autoComplete="name" value={name} error={errors.name} onChange={(e) => setName(e.target.value)} />
        <Field label="Email" type="email" autoComplete="email" value={email} error={errors.email} onChange={(e) => setEmail(e.target.value)} />
        <Field label="Password" type="password" autoComplete="new-password" value={password} error={errors.password}
          hint="At least 8 characters." onChange={(e) => setPassword(e.target.value)} />
        <Button type="submit" busy={busy} className="w-full">Create account</Button>
      </form>
      <p className="mt-8 text-[15px] text-muted">Already have an account? <Link to="/sign-in" state={next ? { from: next } : undefined} className="text-accent hover:underline">Sign in</Link></p>
    </AuthFrame>
  );
}
