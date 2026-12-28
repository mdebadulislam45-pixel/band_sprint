import React, { useEffect } from 'react';
import { ArrowLeft, FileText, HelpCircle, Lock, LogIn } from 'lucide-react';

/**
 * THE Help & Support page (/support; /help and the old /profile/help
 * both alias here — one canonical route for students, privacy and
 * terms alike). Rendered signed-out, no account needed. Honest
 * contact only — BandSprint has no support mailbox connected yet
 * (same disclosure as ContactSupportModal and the Privacy Policy),
 * so this page offers no send form and invents no email address.
 * It points to the routes that actually work: sign-in/password
 * reset, Profile → Settings (voice, data export, account deletion),
 * Barnaby for study help, and the legal pages.
 */
export const SupportPage: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  useEffect(() => {
    document.title = 'Help & Support — BandSprint';
    const setMeta = (selector: string, attr: string, value: string) => {
      document.querySelector(selector)?.setAttribute(attr, value);
    };
    setMeta(
      'meta[name="description"]',
      'content',
      'BandSprint help and support: account, audio and practice help, plus privacy and terms.'
    );
    setMeta('meta[name="robots"]', 'content', 'index, follow');
    setMeta('meta[property="og:title"]', 'content', 'Help & Support — BandSprint');
    setMeta('meta[property="og:url"]', 'content', 'https://band-sprint.onrender.com/support');
    setMeta('link[rel="canonical"]', 'href', 'https://band-sprint.onrender.com/support');
  }, []);

  return (
    <main className={embedded
      ? 'text-[#0E1F1E] dark:text-[#EEF3F1] font-sans'
      : 'min-h-dvh bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] font-sans px-4 py-8 sm:py-12'}>
      <article className="mx-auto w-full min-w-0 max-w-3xl rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] shadow-sm p-5 sm:p-10">
        <a href="/" className="inline-flex min-h-[44px] items-center gap-2 text-sm font-bold text-[#0F4C45] dark:text-teal-300 hover:underline">
          <ArrowLeft className="w-4 h-4" /> BandSprint home
        </a>
        <header className="mt-4 flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-teal-50 dark:bg-teal-950 text-[#0F4C45] dark:text-teal-300 flex items-center justify-center shrink-0">
            <HelpCircle className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-black break-words">Help &amp; Support</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Everything on BandSprint is free right now — no card, no payment, so no billing
              reference is ever needed for help.
            </p>
          </div>
        </header>

        <div className="mt-6 space-y-5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          <section className="space-y-1">
            <h2 className="font-bold text-sm text-slate-900 dark:text-white">Contacting us</h2>
            <p>
              Honest status: BandSprint does not have a support mailbox connected yet, so there
              is no email address or message form here that would actually reach the team — we
              will not pretend otherwise, and we will not publish a personal inbox as
              &ldquo;support&rdquo;. When a real support channel opens, it will be listed on this
              page first. Until then, the help routes below are the ones that actually work —
              most problems can be fixed from inside your account in under a minute.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-bold text-sm text-slate-900 dark:text-white">
              Fastest help, by problem
            </h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong className="text-slate-800 dark:text-slate-100">Account, sign-in or password:</strong>{' '}
                use &ldquo;Forgot password&rdquo; on the{' '}
                <a href="/login" className="font-bold text-[#0F4C45] dark:text-teal-300 hover:underline">sign-in page</a>,
                or continue with Google if you signed up that way. You sign in once and stay
                signed in — audio never asks you to log in again.
              </li>
              <li>
                <strong className="text-slate-800 dark:text-slate-100">Voice, accent or no audio:</strong>{' '}
                open{' '}
                <a href="/profile/settings" className="font-bold text-[#0F4C45] dark:text-teal-300 hover:underline">Profile → Settings</a>{' '}
                for the voice studio and examiner accent choices, and check your device volume
                and browser sound permission for this site.
              </li>
              <li>
                <strong className="text-slate-800 dark:text-slate-100">Your data — export or delete:</strong>{' '}
                signed-in students can export their data and delete their account themselves
                from the Data Backup card in{' '}
                <a href="/profile/settings" className="font-bold text-[#0F4C45] dark:text-teal-300 hover:underline">Profile → Settings</a>{' '}
                — no email request needed.
              </li>
              <li>
                <strong className="text-slate-800 dark:text-slate-100">Study help:</strong>{' '}
                Barnaby (Ask Barnaby, inside the app) and the{' '}
                <a href="/practice/ai-tools" className="font-bold text-[#0F4C45] dark:text-teal-300 hover:underline">AI Coach page</a>{' '}
                answer practice, band and study-plan questions from your own results.
              </li>
              <li>
                <strong className="text-slate-800 dark:text-slate-100">Billing:</strong>{' '}
                everything is free right now and no card is taken, so there is never a charge to
                dispute or a billing reference to find.
              </li>
            </ul>
          </section>

          <section className="space-y-1">
            <h2 className="font-bold text-sm text-slate-900 dark:text-white">Help inside the app</h2>
            <p>
              This is the one Help &amp; Support page, signed in or out — the old in-app help
              address now lands here too. Account, voice and data controls live in
              Profile → Settings. Sign in once and you stay signed in — audio never asks you
              to log in again.
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              <a
                href="/profile/settings"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#0F4C45] px-4 text-sm font-bold text-white hover:opacity-90"
              >
                <HelpCircle className="w-4 h-4" /> Profile → Settings &amp; data
              </a>
              <a
                href="/login?next=%2Fprofile%2Fsettings"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-sm font-bold text-[#0F4C45] dark:text-teal-300 hover:underline"
              >
                <LogIn className="w-4 h-4" /> Sign in
              </a>
            </div>
          </section>

          <section className="space-y-1">
            <h2 className="font-bold text-sm text-slate-900 dark:text-white">Common questions</h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong className="text-slate-800 dark:text-slate-100">Forgot your password?</strong>{' '}
                Use “Forgot password” on the sign-in page, or continue with Google if you signed
                up that way.
              </li>
              <li>
                <strong className="text-slate-800 dark:text-slate-100">No voice or wrong accent?</strong>{' '}
                After signing in, open Profile → Settings for the voice studio and examiner accent
                choices.
              </li>
              <li>
                <strong className="text-slate-800 dark:text-slate-100">Is this the official IELTS test?</strong>{' '}
                No — BandSprint is original IELTS-style practice with diagnostic band estimates,
                not affiliated with Cambridge, British Council, or IDP.
              </li>
            </ul>
          </section>

          <nav aria-label="Legal pages" className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-100 dark:border-slate-800 pt-4">
            <a href="/terms" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-[#0F4C45] dark:text-teal-300 hover:underline">
              <FileText className="w-4 h-4" /> Terms of Service
            </a>
            <a href="/privacy" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-[#0F4C45] dark:text-teal-300 hover:underline">
              <Lock className="w-4 h-4" /> Privacy Policy
            </a>
          </nav>
        </div>
      </article>
    </main>
  );
};
