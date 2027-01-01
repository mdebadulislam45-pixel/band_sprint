import React, { useEffect, useState } from 'react';
import { reauthForServerSession, reauthWithGoogleForServerSession, requestPasswordReset } from '../../services/authService';
import { SESSION_RESTORED_EVENT, SESSION_REAUTH_CANCELLED_EVENT } from '../../services/ttsClient';
import { useModalDialog } from '../common/useModalDialog';

export const SessionReauthModal: React.FC<{ email?: string; name?: string; onClose: () => void; onShowToast: (m: string) => void }> = ({ email = '', name, onClose, onShowToast }) => {
  const [password, setPassword] = useState('');
  const [emailInput, setEmailInput] = useState(email);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // confirm = enter password; forgot = send reset email; sent = check inbox.
  const [mode, setMode] = useState<'confirm' | 'forgot' | 'sent'>('confirm');
  const [resendIn, setResendIn] = useState(0);
  // Busy watchdog: reset/confirm/google can never spin forever.
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => { setBusy(false); setError('That took too long — the server may be waking up. Tap try again, or continue with device voice.'); }, 25000);
    return () => clearTimeout(t);
  }, [busy]);
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((v) => v - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);
  const cancel = () => { window.dispatchEvent(new CustomEvent(SESSION_REAUTH_CANCELLED_EVENT)); onClose(); };
  // Escape, focus trap, initial + return focus, scroll lock. This modal
  // is mounted only while shown, so isOpen is constant true; Escape
  // takes the same cancel path as "Not now" (cancelled event + close).
  // The password field's autoFocus is inside the dialog, so the hook
  // does not steal it.
  const dialogRef = useModalDialog({ isOpen: true, onClose: cancel });
  const done = () => { window.dispatchEvent(new CustomEvent(SESSION_RESTORED_EVENT)); onShowToast('Studio voices restored — playing now.'); onClose(); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy) return; setBusy(true); setError('');
    const res = await reauthForServerSession(emailInput.trim().toLowerCase(), password);
    setBusy(false);
    if (res.success && res.serverAuthenticated) done(); else setError(res.error || 'Could not verify. Try Google sign-in, or use Forgot password below.');
  };
  const google = async () => {
    if (busy) return; setBusy(true); setError('');
    const res = await reauthWithGoogleForServerSession();
    setBusy(false);
    if (res.success && res.serverAuthenticated) done(); else setError(res.error || 'Google sign-in failed.');
  };
  const sendReset = async () => {
    if (busy || resendIn > 0) return; setBusy(true); setError('');
    const res = await requestPasswordReset(emailInput.trim().toLowerCase());
    setBusy(false);
    if (res.success) { setMode('sent'); setResendIn(60); }
    else setError(res.error || 'The reset email could not be sent.');
  };
  return (
    <div ref={dialogRef} tabIndex={-1} className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Restore studio voices">
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#11201E] p-6 shadow-2xl text-[#0E1F1E] dark:text-white">
        {mode === 'confirm' && (<>
          <h2 className="text-xl font-black">Set your new password</h2>
          <p className="mt-2 text-sm opacity-80">Enter the new password you just set. Your progress is safe — no data loss.</p>
          <form onSubmit={submit} className="mt-5 space-y-3">
            <label className="block text-sm font-semibold">Email<input value={emailInput} onChange={(e) => setEmailInput(e.target.value)} autoComplete="email" className="mt-1 w-full rounded-xl border px-3 py-3 bg-black/5 dark:bg-white/10" /></label>
            <label className="block text-sm font-semibold">Password<input type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-3 dark:bg-white/10" placeholder="Your BandSprint password" /></label>
            {error && <p className="text-sm font-semibold text-red-600" role="alert">{error}</p>}
            <button disabled={busy || password.length < 6 || !emailInput.includes('@')} className="w-full rounded-xl bg-emerald-600 py-3 font-black text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save and continue'}</button>
          </form>
          <button type="button" onClick={() => { setError(''); setMode('forgot'); }} disabled={busy} className="mt-3 w-full py-1 text-sm font-bold text-emerald-700 dark:text-emerald-300 underline disabled:opacity-50">Forgot password?</button>
        </>)}
        {mode === 'forgot' && (<>
          <h2 className="text-xl font-black">Reset your password</h2>
          <p className="mt-2 text-sm opacity-80">We will email a secure reset link to <strong>{emailInput}</strong>. Open it, set a new password, then come back here and enter it once — studio voices restore and the voice plays. No progress is lost.</p>
          {error && <p className="mt-3 text-sm font-semibold text-red-600" role="alert">{error}</p>}
          <button type="button" onClick={sendReset} disabled={busy} className="mt-5 w-full rounded-xl bg-emerald-600 py-3 font-black text-white disabled:opacity-50">{busy ? 'Sending reset email…' : 'Email me a reset link'}</button>
          <button type="button" onClick={() => { setError(''); setMode('confirm'); }} className="mt-3 w-full py-1 text-sm font-semibold opacity-70">Back — I remember it</button>
        </>)}
        {mode === 'sent' && (<>
          <h2 className="text-xl font-black">Check your email 📩</h2>
          <p className="mt-2 text-sm opacity-80">Reset link sent to <strong>{emailInput}</strong>. Check inbox first, then <strong>spam / promotions</strong> — it can take a minute. Open the link, set your new password, then return here.</p>
          {error && <p className="mt-3 text-sm font-semibold text-red-600" role="alert">{error}</p>}
          <button type="button" onClick={() => { setError(''); setPassword(''); setMode('confirm'); }} className="mt-5 w-full rounded-xl bg-emerald-600 py-3 font-black text-white">I set a new password — enter it</button>
          <button type="button" onClick={sendReset} disabled={busy || resendIn > 0} className="mt-3 w-full rounded-xl border py-3 font-black disabled:opacity-50">{resendIn > 0 ? `Resend link in ${resendIn}s` : busy ? 'Sending…' : 'Resend reset link'}</button>
        </>)}
        <button onClick={google} className="mt-3 w-full rounded-xl border py-3 font-black disabled:opacity-50">Continue with Google instead</button>
        <button onClick={cancel} className="mt-3 w-full py-2 text-sm font-semibold opacity-70">Not now — use device voice</button>
      </div>
    </div>
  );
};
