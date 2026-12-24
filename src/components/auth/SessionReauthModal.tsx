import React, { useState } from 'react';
import { reauthForServerSession, reauthWithGoogleForServerSession } from '../../services/authService';
import { SESSION_RESTORED_EVENT, SESSION_REAUTH_CANCELLED_EVENT } from '../../services/ttsClient';

export const SessionReauthModal: React.FC<{ email?: string; name?: string; onClose: () => void; onShowToast: (m: string) => void }> = ({ email = '', name, onClose, onShowToast }) => {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cancel = () => { window.dispatchEvent(new CustomEvent(SESSION_REAUTH_CANCELLED_EVENT)); onClose(); };
  const done = () => { window.dispatchEvent(new CustomEvent(SESSION_RESTORED_EVENT)); onShowToast('Studio voices restored — playing now.'); onClose(); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy) return; setBusy(true); setError('');
    const res = await reauthForServerSession(email, password);
    setBusy(false);
    if (res.success && res.serverAuthenticated) done(); else setError(res.error || 'Could not verify. Try Google sign-in.');
  };
  const google = async () => {
    if (busy) return; setBusy(true); setError('');
    const res = await reauthWithGoogleForServerSession();
    setBusy(false);
    if (res.success && res.serverAuthenticated) done(); else setError(res.error || 'Google sign-in failed.');
  };
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Restore studio voices">
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#11201E] p-6 shadow-2xl text-[#0E1F1E] dark:text-white">
        <h2 className="text-xl font-black">Confirm it is you{name ? `, ${name.split(' ')[0]}` : ''}</h2>
        <p className="mt-2 text-sm opacity-80">Your BandSprint progress is safe and you are still signed in here. The server session for studio voices expired, so confirm once — no sign-out, no data loss. The voice will play right after.</p>
        <form onSubmit={submit} className="mt-5 space-y-3">
          <label className="block text-sm font-semibold">Email<input value={email} readOnly className="mt-1 w-full rounded-xl border px-3 py-3 bg-black/5 dark:bg-white/10" /></label>
          <label className="block text-sm font-semibold">Password<input type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-3 dark:bg-white/10" placeholder="Your BandSprint password" /></label>
          {error && <p className="text-sm font-semibold text-red-600" role="alert">{error}</p>}
          <button disabled={busy || password.length < 6} className="w-full rounded-xl bg-emerald-600 py-3 font-black text-white disabled:opacity-50">{busy ? 'Restoring…' : 'Restore studio voices'}</button>
        </form>
        <button onClick={google} disabled={busy} className="mt-3 w-full rounded-xl border py-3 font-black disabled:opacity-50">Continue with Google instead</button>
        <button onClick={cancel} disabled={busy} className="mt-3 w-full py-2 text-sm font-semibold opacity-70">Not now — use device voice</button>
      </div>
    </div>
  );
};
