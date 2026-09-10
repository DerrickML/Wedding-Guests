'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Eye, EyeOff, LockKeyhole, Heart, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { BrandMark, Botanical } from '@/components/brand';
import { api } from '@/lib/api-client';
import type { SafeUser } from '@/lib/client-types';
import { useReception } from '@/components/reception-provider';
import { PasswordRecovery } from '@/components/password-recovery';

export default function LoginPage() {
  const router = useRouter();
  const { refresh } = useReception();
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [recovering, setRecovering] = useState(false);
  const [username, setUsername] = useState('');
  const [passwordReset, setPasswordReset] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const form = new FormData(event.currentTarget);
    try {
      const user = await api<SafeUser>('/api/auth/login', {method: 'POST', body: JSON.stringify({username: form.get('username'), password: form.get('password')})});
      await refresh(); router.replace(user.role === 'admin' ? '/admin' : '/usher/search');
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'We couldn’t sign you in. Please try again.'); }
    finally { setBusy(false); }
  }
  return <main className="login-page">
    <section className="login-story"><a className="brand login-brand" href="/login"><BrandMark/><span><strong>ever after.</strong><small>THE RECEPTION COMPANION</small></span></a><div className="login-story-content"><span className="login-kicker">FOR THE PEOPLE WHO MAKE IT SPECIAL</span><h1>Every guest.<br/>Every little detail.<br/><em>All the love.</em></h1><p>A thoughtful welcome, a seat at the table, and a celebration they’ll always remember.</p><div className="login-love"><span/><Heart size={16}/><span/></div></div><Botanical className="login-botanical"/><p className="login-story-footer">A warm welcome is where the magic begins.</p></section>
    <section className="login-form-side"><div className="login-form-wrap">{recovering ? <PasswordRecovery onBack={() => { setRecovering(false); setError(''); }} onSuccess={resetUsername => { setUsername(resetUsername); setPasswordReset(true); setRecovering(false); setShowPassword(false); setError(''); }}/> : <><span className="login-form-icon"><LockKeyhole size={23}/></span><p className="eyebrow">YOUR RECEPTION DESK AWAITS</p><h2>Welcome to the team.</h2><p className="login-subtitle">Sign in and help make their day unforgettable.</p>
      {passwordReset && <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#d6e4cc] bg-[#f0f6ea] px-4 py-3 text-xs leading-relaxed text-[#426236]" role="status"><CheckCircle2 size={18} className="mt-0.5"/><span><strong className="block">Your password is updated.</strong>Your username is filled in. Sign in with your new password.</span></div>}
      <form onSubmit={submit} className="login-form"><label className="field"><span>Username</span><input className="input" name="username" value={username} onChange={event => setUsername(event.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="Enter your username" required autoFocus={!passwordReset} maxLength={80}/></label><label className="field"><span>Password</span><div className="password-field"><input className="input" name="password" aria-label="Password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" required maxLength={128} autoFocus={passwordReset}/><button type="button" className="icon-button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={19}/> : <Eye size={19}/>}</button></div></label>
        <button type="button" className="-mt-4 inline-flex min-h-11 self-end items-center rounded-md text-xs font-semibold text-[#526d59] hover:underline hover:underline-offset-4" disabled={busy} onClick={() => { setRecovering(true); setError(''); setPasswordReset(false); }}>Forgot password?</button>
        {error && <p className="form-error" role="alert">{error}</p>}<button type="submit" className="button button-primary login-submit" disabled={busy}>{busy ? <><span className="spinner spinner-light"/>Signing in…</> : <>Open my reception desk<ArrowRight size={19}/></>}</button>
      </form><p className="login-help">Need an account for the celebration?<br/><strong>Your event administrator can help.</strong></p></>}<div className="login-secure"><ShieldCheck size={15}/><span>Private, secure, and ready for your celebration.</span></div></div><p className="login-footer">Made for a day to remember. <Heart size={12}/></p></section>
  </main>;
}
