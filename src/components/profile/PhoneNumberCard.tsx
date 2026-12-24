import React, { useEffect, useState } from 'react';
import { Smartphone, ShieldCheck, Trash2 } from 'lucide-react';
import type { UserProfile } from '../../types';
import {
  fetchPhoneVerificationStatus,
  normalizeBangladeshPhoneClient,
  removePhoneNumber,
  requestServerPhoneOtp,
  savePhoneNumber,
  verifyServerPhoneOtp
} from '../../services/authService';

interface Props {
  user?: UserProfile | null;
  onShowToast?: (msg: string) => void;
  onUserUpdated?: (user: UserProfile) => void;
}

/**
 * Optional Bangladesh mobile number. Saved unverified with explicit consent;
 * OTP verification is offered only when the server reports a real SMS
 * provider. Email/Google remain the sign-in identity.
 */
export const PhoneNumberCard: React.FC<Props> = ({ user, onShowToast, onUserUpdated }) => {
  const [phone, setPhone] = useState(user?.phone || '');
  const [consent, setConsent] = useState(Boolean(user?.phone));
  const [smsConfigured, setSmsConfigured] = useState<boolean | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedPhone, setSavedPhone] = useState(user?.phone || '');
  const [verified, setVerified] = useState(Boolean(user?.isPhoneVerified));

  useEffect(() => { setPhone(user?.phone || ''); setSavedPhone(user?.phone || ''); setVerified(Boolean(user?.isPhoneVerified)); }, [user?.phone, user?.isPhoneVerified]);
  useEffect(() => {
    void fetchPhoneVerificationStatus().then((s) => setSmsConfigured(Boolean(s.smsProviderConfigured)));
  }, []);

  if (!user) {
    return (
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 bg-white dark:bg-[#11201E]" aria-label="Mobile number">
        <p className="text-xs text-slate-500 dark:text-slate-400">Sign in with email or Google to add an optional mobile number.</p>
      </section>
    );
  }

  const normalized = phone.trim() ? normalizeBangladeshPhoneClient(phone) : null;

  const handleSave = async () => {
    setError(null);
    if (!normalized?.valid || !normalized.e164) { setError(normalized?.error || 'Enter a valid Bangladesh mobile number.'); return; }
    if (!consent) { setError('Please tick the consent box so we may store your number.'); return; }
    setBusy(true);
    const result = await savePhoneNumber(normalized.e164, consent);
    setBusy(false);
    if (result.success && result.user) {
      onUserUpdated?.(result.user);
      setSavedPhone(result.user.phone || ''); setVerified(Boolean(result.user.isPhoneVerified));
      onShowToast?.(result.user.isPhoneVerified ? 'Mobile number saved.' : 'Mobile number saved (not yet verified).');
    } else setError(result.error || 'Could not save number.');
  };

  const handleRemove = async () => {
    setBusy(true);
    const result = await removePhoneNumber();
    setBusy(false);
    if (result.success && result.user) {
      setPhone(''); setSavedPhone(''); setVerified(false); setConsent(false); setOtpSent(false);
      onUserUpdated?.(result.user);
      onShowToast?.('Mobile number removed.');
    } else setError(result.error || 'Could not remove number.');
  };

  const handleSendOtp = async () => {
    if (!consent) { setError('Please tick the consent box before we send an SMS code.'); return; }
    if (!normalized?.e164 || normalized.e164 !== savedPhone) { setError('Save this number first, then verify it by SMS.'); return; }
    setBusy(true); setError(null);
    const result = await requestServerPhoneOtp(normalized.e164);
    setBusy(false);
    if (result.success) { setOtpSent(true); onShowToast?.('Verification code sent by SMS.'); }
    else setError(result.error || 'Could not send SMS code.');
  };

  const handleVerify = async () => {
    if (!normalized?.e164) return;
    setBusy(true); setError(null);
    const result = await verifyServerPhoneOtp(normalized.e164, otpCode.trim());
    setBusy(false);
    if (result.success && result.user) {
      setOtpSent(false); setOtpCode(''); setVerified(true); setSavedPhone(result.user.phone || savedPhone);
      onUserUpdated?.(result.user);
      onShowToast?.('Mobile number verified.');
    } else setError(result.error || 'Verification failed.');
  };

  return (
    <section aria-labelledby="phone-heading" className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-white dark:bg-[#11201E]">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#0F4C45]/10 dark:bg-[#1F8A70]/20 text-[#0F4C45] dark:text-[#F4A62A] flex items-center justify-center shrink-0">
          <Smartphone className="w-5 h-5" aria-hidden />
        </div>
        <div>
          <h3 id="phone-heading" className="text-sm font-bold text-slate-900 dark:text-white">
            Mobile number <span className="font-semibold text-slate-500">(optional)</span>
            {savedPhone && (
              <span className={`ml-2 text-[11px] font-bold px-2 py-0.5 rounded-full ${verified ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200' : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'}`}>
                {verified ? 'Verified' : 'Not verified'}
              </span>
            )}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Bangladesh numbers only (013–019). Used only for account security and reminders you opt into.
            Sign-in stays email/Google — this never replaces your account.
            {smsConfigured === false && ' SMS verification is not switched on yet, so numbers are stored unverified for now.'}
          </p>
        </div>
      </div>

      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
        Mobile number
        <input
          type="tel" inputMode="tel" autoComplete="tel" placeholder="01712 345678 or +8801712345678"
          value={phone} onChange={(e) => setPhone(e.target.value)}
          aria-invalid={Boolean(normalized && !normalized.valid)}
          className="mt-1 block w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 text-sm"
        />
      </label>
      {normalized?.valid && <p className="text-[11px] text-slate-500">Will be stored as {normalized.e164}</p>}
      {normalized && !normalized.valid && phone.trim().length >= 6 && (
        <p className="text-[11px] text-rose-600 dark:text-rose-400" role="alert">{normalized.error}</p>
      )}

      <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer min-h-[44px]">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[#0F4C45]" />
        I agree BandSprint may store this number for account security and reminders I opt into. I can remove it any time.
      </label>

      {error && <p className="text-xs text-rose-600 dark:text-rose-400" role="alert">{error}</p>}

      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || !phone.trim() || !normalized?.valid || !consent} onClick={handleSave}
          className="min-h-[44px] px-4 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] disabled:opacity-50 text-white text-xs font-bold cursor-pointer">
          Save number
        </button>
        {(!phone.trim() || !normalized?.valid || !consent) && <span className="text-[11px] text-slate-500 self-center">Enter a valid number and tick consent to save.</span>}
        {savedPhone && (
          <button type="button" disabled={busy} onClick={handleRemove}
            className="min-h-[44px] px-4 rounded-xl border border-rose-300 text-rose-700 dark:text-rose-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
            <Trash2 className="w-4 h-4" aria-hidden /> Remove
          </button>
        )}
        {smsConfigured && savedPhone && !verified && !otpSent && (
          <button type="button" disabled={busy || !consent || normalized?.e164 !== savedPhone} onClick={handleSendOtp}
            className="min-h-[44px] px-4 rounded-xl border border-[#0F4C45] text-[#0F4C45] dark:text-[#F4A62A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
            <ShieldCheck className="w-4 h-4" aria-hidden /> Verify by SMS
          </button>
        )}
      </div>

      {otpSent && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            6-digit SMS code
            <input value={otpCode} onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric" autoComplete="one-time-code"
              className="mt-1 block min-h-[44px] w-40 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 text-sm tracking-widest" />
          </label>
          <button type="button" disabled={busy || otpCode.length !== 6} onClick={handleVerify}
            className="min-h-[44px] px-4 rounded-xl bg-[#0F4C45] disabled:opacity-50 text-white text-xs font-bold cursor-pointer">
            Confirm code
          </button>
        </div>
      )}
    </section>
  );
};
