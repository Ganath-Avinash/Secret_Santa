import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useApi } from '../../app/session';
import { Button, Field, Notice } from '../../components';
import { AuthFrame, messageOf, safeNext } from './AuthFrame';

export default function Verify() {
  const api = useApi();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const email = params.get('email') ?? '';
  const next = safeNext(params.get('next'));
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const demo = import.meta.env.VITE_API_MODE !== 'http';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFailure('');
    if (!/^\d{6}$/.test(code)) { setError('Enter the 6-digit code.'); return; }
    setError('');
    setBusy(true);
    try {
      await api.confirmSignUp(email, code);
      nav('/sign-in', { replace: true, state: next ? { from: next } : undefined });
    } catch (err) {
      setFailure(messageOf(err, 'That code did not work. Check it and try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame title="Check your email" lead={email ? <>We sent a 6-digit code to <strong className="text-fg">{email}</strong>.</> : 'Enter the 6-digit code we sent you.'}>
      <form onSubmit={submit} noValidate className="space-y-5">
        {failure && <Notice tone="error">{failure}</Notice>}
        <Field label="Confirmation code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} error={error}
          hint={demo ? 'In this demo, the code is 123456.' : undefined}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        <Button type="submit" busy={busy} className="w-full">Confirm</Button>
      </form>
      <p className="mt-8 text-[15px] text-muted">Wrong email? <Link to="/sign-up" state={next ? { from: next } : undefined} className="text-accent hover:underline">Start again</Link></p>
    </AuthFrame>
  );
}
