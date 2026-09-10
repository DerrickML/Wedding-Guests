'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Mail, RefreshCw } from 'lucide-react';
import { api, ApiError } from '@/lib/api-client';

type ResetRequest = { message: string; retryAfterSeconds: number; expiresInSeconds: number };
type ResetConfirmation = { reset: true; username: string };
type PasswordRecoveryProps = { onBack: () => void; onSuccess: (username: string) => void };

export function PasswordRecovery({ onBack, onSuccess }: PasswordRecoveryProps) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [busy, setBusy] = useState<'request' | 'confirm' | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const [expiresAt, setExpiresAt] = useState(0);
  const [now, setNow] = useState(0);
  const codeInput = useRef<HTMLInputElement>(null);
  const resendSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const expiresSeconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const codeExpired = step === 'code' && expiresAt > 0 && expiresSeconds === 0;

  useEffect(() => {
    if (step !== 'code') return;
    codeInput.current?.focus();
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [step, resendAt]);

  function describeError(caught: unknown) {
    return caught instanceof ApiError ? caught.message : 'We couldn’t connect. Check your internet connection and try again.';
  }

  async function requestCode(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy || (step === 'code' && resendSeconds > 0)) return;
    if (!navigator.onLine) { setError('You’re offline. Connect to the internet to request a reset code.'); return; }
    const address = email.trim().toLowerCase();
    setBusy('request'); setError('');
    try {
      const result = await api<ResetRequest>('/api/auth/password-reset/request', { method: 'POST', body: JSON.stringify({ email: address }) });
      const timestamp = Date.now();
      setEmail(address); setCode(''); setNow(timestamp);
      setResendAt(timestamp + Math.max(1, result.retryAfterSeconds || 60) * 1000);
      setExpiresAt(timestamp + Math.max(1, result.expiresInSeconds || 600) * 1000);
      setMessage(result.message || 'If an active account uses this email, a code is on its way.');
      setStep('code'); codeInput.current?.focus();
    } catch (caught) {
      setError(describeError(caught));
      if (caught instanceof ApiError && caught.status === 429) { const timestamp = Date.now(); setNow(timestamp); setResendAt(timestamp + 60_000); }
    } finally { setBusy(null); }
  }

  async function confirmReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (!navigator.onLine) { setError('You’re offline. Connect to the internet to reset your password.'); return; }
    if (!/^\d{6}$/.test(code)) { setError('Enter the six-digit code from your email.'); codeInput.current?.focus(); return; }
    if (codeExpired) { setError('That code has expired. Request a new code to continue.'); return; }
    if (password.length < 12) { setError('Choose a password with at least 12 characters.'); return; }
    if (new TextEncoder().encode(password).byteLength > 72) { setError('That password is too long. Try a shorter passphrase.'); return; }
    if (password !== confirmation) { setError('The passwords don’t match. Enter the same new password in both fields.'); return; }
    setBusy('confirm');
    try {
      const result = await api<ResetConfirmation>('/api/auth/password-reset/confirm', { method: 'POST', body: JSON.stringify({ email, code, password }) });
      setPassword(''); setConfirmation(''); setCode(''); onSuccess(result.username);
    } catch (caught) { setError(describeError(caught)); }
    finally { setBusy(null); }
  }

  return <>
    <button type="button" onClick={onBack} disabled={Boolean(busy)} className="mb-5 inline-flex min-h-11 items-center gap-2 rounded-lg text-xs font-semibold text-[#526d59] hover:text-forest"><ArrowLeft size={16}/>Back to sign in</button>
    <span className="login-form-icon !mb-5">{step === 'email' ? <KeyRound size={23}/> : <Mail size={23}/>}</span>
    <p className="eyebrow">A LITTLE HELP GETTING BACK IN</p>
    <h2>{step === 'email' ? 'Let’s get you back in.' : 'Check your inbox.'}</h2>
    <p className="login-subtitle">{step === 'email' ? 'Enter the email address linked to your account. We’ll send a code to help you choose a new password.' : 'Use the six-digit code from your email to create a new password.'}</p>

    {step === 'email' ? <form className="login-form !gap-5" onSubmit={requestCode}>
      <label className="field"><span>Email address</span><input className="input" type="email" name="recovery-email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="you@example.com" required maxLength={254} disabled={Boolean(busy)} autoFocus aria-describedby="recovery-email-hint"/></label>
      <p id="recovery-email-hint" className="-mt-2 text-xs leading-relaxed text-[#657759]">Use the address your event administrator added to your account.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="submit" className="button button-primary login-submit" disabled={Boolean(busy)}>{busy ? <><span className="spinner spinner-light"/>Sending your code…</> : <>Send a reset code<ArrowRight size={18}/></>}</button>
      <p className="text-center text-xs leading-relaxed text-[#657759]">No email linked to your account?<br/>Your event administrator can reset your password.</p>
    </form> : <form className="login-form !mt-6 !gap-4" onSubmit={confirmReset}>
      <div className="rounded-xl border border-[#dde7d6] bg-[#f3f7ef] px-4 py-3.5 text-xs leading-relaxed text-[#526d46]" role="status"><p className="flex items-start gap-2"><CheckCircle2 size={16} className="mt-0.5"/><span>{message}</span></p><div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1"><span className="min-w-0 break-all font-semibold">{email}</span><button type="button" className="min-h-11 shrink-0 rounded-md font-semibold underline underline-offset-4 hover:text-forest" disabled={Boolean(busy)} onClick={() => { setStep('email'); setCode(''); setPassword(''); setConfirmation(''); setError(''); setMessage(''); }}>Change email</button></div></div>
      <label className="field"><span>Email code</span><input ref={codeInput} className="input !text-center !text-2xl !font-semibold !tracking-[0.3em]" type="text" name="recovery-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} onPaste={event => { event.preventDefault(); setCode(event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6)); }} placeholder="000000" pattern="[0-9]{6}" minLength={6} maxLength={6} required disabled={Boolean(busy)} aria-describedby="recovery-code-hint"/></label>
      <div id="recovery-code-hint" className="-mt-2 flex flex-wrap items-center justify-between gap-x-3 text-xs text-[#657759]"><span>{codeExpired ? 'Code expired. Request a new one.' : `Expires in ${Math.floor(expiresSeconds / 60)}:${String(expiresSeconds % 60).padStart(2, '0')}`}</span><button type="button" className="inline-flex min-h-11 items-center gap-1.5 rounded-md font-semibold text-[#526d46] hover:text-forest disabled:no-underline" disabled={Boolean(busy) || resendSeconds > 0} onClick={() => void requestCode()}>{busy === 'request' ? <><span className="spinner"/>Sending…</> : resendSeconds > 0 ? `Resend in ${resendSeconds}s` : <><RefreshCw size={13}/>Resend code</>}</button></div>
      <label className="field"><span>New password</span><div className="password-field"><input className="input" aria-label="New password" type={showPassword ? 'text' : 'password'} name="new-password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="new-password" placeholder="At least 12 characters" minLength={12} maxLength={72} required disabled={Boolean(busy)} aria-describedby="recovery-password-hint"/><button type="button" className="icon-button" aria-label={showPassword ? 'Hide new password' : 'Show new password'} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={18}/> : <Eye size={18}/>}</button></div></label>
      <label className="field"><span>Confirm new password</span><div className="password-field"><input className="input" aria-label="Confirm new password" type={showConfirmation ? 'text' : 'password'} name="confirm-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} autoComplete="new-password" placeholder="Enter the same password again" minLength={12} maxLength={72} required disabled={Boolean(busy)}/><button type="button" className="icon-button" aria-label={showConfirmation ? 'Hide password confirmation' : 'Show password confirmation'} aria-pressed={showConfirmation} onClick={() => setShowConfirmation(value => !value)}>{showConfirmation ? <EyeOff size={18}/> : <Eye size={18}/>}</button></div></label>
      <p id="recovery-password-hint" className="text-xs leading-relaxed text-[#657759]">Choose a long password you haven’t used elsewhere. You’ll sign in again after it’s updated.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="submit" className="button button-primary login-submit" disabled={Boolean(busy) || codeExpired}>{busy === 'confirm' ? <><span className="spinner spinner-light"/>Updating your password…</> : <>Set my new password<ArrowRight size={18}/></>}</button>
      <p className="text-center text-xs leading-relaxed text-[#657759]">Can’t find the email? Check your spam folder,<br/>or ask your event administrator for help.</p>
    </form>}
  </>;
}
