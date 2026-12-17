import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApi } from '../../app/session';
import { Button, Field, Notice } from '../../components';
import { AuthFrame, EMAIL_RE, messageOf } from './AuthFrame';

export default function Reset() {
  const api = useApi();
  const nav = useNavigate();
  const [step, setStep] = useState<'request' | 'confirm'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; code?: string; password?: string }>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);

  async function request(e: FormEvent) {
    e.preventDefault();
    setFailure('');
    if (!EMAIL_RE.test(email.trim())) { setErrors({ email: 'Enter a valid email address.' }); return; }
    setErrors({});
    setBusy(true);
    try {
      await api.requestPasswordReset(email.trim());
      setStep('confirm');
    } catch (err) {
      setFailure(messageOf(err, 'We could not send a code. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(e: FormEvent) {
    e.preventDefault();
    setFailure('');
    const next: typeof errors = {};
    if (!/^\d{6}$/.test(code)) next.code = 'Enter the 6-digit code.';
    if (password.length < 8) next.password = 'Use at least 8 characters.';
    setErrors(next);
    if (next.code || next.password) return;
    setBusy(true);
    try {
      await api.confirmPasswordReset(email.trim(), code, password);
      nav('/sign-in', { replace: true });
    } catch (err) {
      setFailure(messageOf(err, 'We could not reset your password. Check the code and try again.'));
    } finally {
      setBusy(false);
    }
  }

  return step === 'request' ? (
    <AuthFrame title="Reset your password" lead="Enter your email. We send a code that lets you choose a new password.">
      <form onSubmit={request} noValidate className="space-y-5">
        {failure && <Notice tone="error">{failure}</Notice>}
        <Field label="Email" type="email" autoComplete="email" value={email} error={errors.email} onChange={(e) => setEmail(e.target.value)} />
        <Button type="submit" busy={busy} className="w-full">Send code</Button>
      </form>
      <p className="mt-8 text-[15px]"><Link to="/sign-in" className="text-accent hover:underline">Back to sign in</Link></p>
    </AuthFrame>
  ) : (
    <AuthFrame title="Choose a new password" lead={<>We sent a code to <strong className="text-fg">{email}</strong>.</>}>
      <form onSubmit={confirm} noValidate className="space-y-5">
        {failure && <Notice tone="error">{failure}</Notice>}
        <Field label="Confirmation code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} error={errors.code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        <Field label="New password" type="password" autoComplete="new-password" value={password} error={errors.password}
          hint="At least 8 characters." onChange={(e) => setPassword(e.target.value)} />
        <Button type="submit" busy={busy} className="w-full">Save new password</Button>
      </form>
      <p className="mt-8 text-[15px]"><button type="button" onClick={() => setStep('request')} className="text-accent hover:underline">Use a different email</button></p>
    </AuthFrame>
  );
}
