import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  FileText,
  HelpCircle,
  Lock,
  LogIn,
} from 'lucide-react';
import { SubmitMorphButton } from '../common/ReelEffects2';
import { canonicalUrl } from '../../config/siteUrl';

/**
 * THE Help & Support page (/support; /help and the old /profile/help
 * both alias here — one canonical route for students, privacy and
 * terms alike). Rendered signed-out, no account needed.
 *
 * Honest contact only: BandSprint has no support mailbox connected
 * yet, so this page invents no email address and promises no reply.
 * What it does offer is real: the self-service routes that work
 * today, an FAQ, and a feedback form that stores the message in the
 * same server-side review queue as in-test question reports
 * (POST /api/feedback/report-question, admin-listed). The form says
 * exactly that before sending: stored for review, reference ID on
 * success, no guaranteed reply or response time — and a reply is
 * only possible at all when the sender is signed in, because the
 * server then attaches the account email to the stored report.
 */

const SUPPORT_CATEGORIES = [
  'Account & sign-in',
  'Audio or voice',
  'A question or answer looks wrong',
  'Speaking / microphone',
  'Progress or data',
  'Something else'
] as const;

// Server stores at most 1000 chars of comment; keep the whole
// prefixed message inside that so nothing is silently truncated.
const MAX_COMMENT_CHARS = 1000;

const FAQ: Array<{ q: string; a: React.ReactNode }> = [
  {
    q: 'I forgot my password, or sign-in is not working.',
    a: (
      <>
        Use &ldquo;Forgot password&rdquo; on the{' '}
        <a href="/login" className="font-bold text-[#0F4C45] dark:text-teal-300 hover:underline">
          sign-in page
        </a>
        , or continue with Google if you signed up that way. You sign in once and stay signed
        in — audio and practice never ask you to log in again. If the reset email does not
        arrive, check spam/promotions, then send feedback below saying which sign-in method
        you used (never send your password).
      </>
    )
  },
  {
    q: 'There is no voice, the wrong accent, or audio will not play.',
    a: (
      <>
        First check your device volume and this site&rsquo;s sound permission in the browser.
        Then open{' '}
        <a
          href="/profile/settings"
          className="font-bold text-[#0F4C45] dark:text-teal-300 hover:underline"
        >
          Profile → Settings
        </a>{' '}
        for the voice studio and examiner accent choices, and preview the voice there — the
        preview is the voice practice uses. If a voice still fails, send feedback below with
        your device and browser; that detail is what makes the report fixable.
      </>
    )
  },
  {
    q: 'The microphone does not work in Speaking practice.',
    a: (
      <>
        Allow microphone permission for this site in your browser (usually the lock/site icon
        in the address bar), close other apps using the mic, and retry. Typed answers remain
        available in Practice if recording is not possible on your device. Speaking feedback
        needs real recorded speech — without it, BandSprint says so instead of inventing a
        score.
      </>
    )
  },
  {
    q: 'What is the difference between CD Exam Mock and Practice?',
    a: (
      <>
        They are deliberately separate. <strong>CD Exam Mock</strong> follows strict
        computer-delivered exam rules: timed, single-play listening, no help mid-test.{' '}
        <strong>Practice</strong> is for learning: replay, transcripts, captions, explanations
        and untimed retakes. A Practice score and a CD mock score are not the same measurement.
      </>
    )
  },
  {
    q: 'A question, answer key or audio looks wrong.',
    a: (
      <>
        Use the &ldquo;Report a problem&rdquo; button inside the test itself — it attaches the
        exact question, module and paper, which is far more useful than describing it here.
        Reports are stored server-side for item review. If you are no longer in the test, use
        the feedback form below and name the module and paper as precisely as you can.
      </>
    )
  },
  {
    q: 'Are these real Cambridge IELTS tests? Is my band official?',
    a: (
      <>
        No. BandSprint tests are original IELTS-style practice, not official Cambridge,
        British Council or IDP papers, and band figures are diagnostic estimates from your
        practice — useful for deciding what to study next, not a substitute for an official
        result.
      </>
    )
  },
  {
    q: 'Is BandSprint free? I was asked to pay.',
    a: (
      <>
        Everything is free right now, with no card taken, so there is never a charge to
        dispute or a billing reference to find. If anything ever asks you for payment details
        in BandSprint&rsquo;s name today, do not enter them — report it through the form below.
      </>
    )
  },
  {
    q: 'My progress, streak or saved draft is missing.',
    a: (
      <>
        Check you are signed in with the same account and method (Google vs email) as before,
        then refresh once. Saved drafts live on the device where you wrote them, so a draft
        started on your phone will not appear on a different browser. If progress is still
        missing on the same account and device, send feedback below naming the module and
        roughly when you completed it.
      </>
    )
  },
  {
    q: 'How do I export or delete my data?',
    a: (
      <>
        Signed-in students can export their data and delete their account themselves from the
        Data Backup card in{' '}
        <a
          href="/profile/settings"
          className="font-bold text-[#0F4C45] dark:text-teal-300 hover:underline"
        >
          Profile → Settings
        </a>{' '}
        — no email request needed, and no waiting on a reply.
      </>
    )
  },
  {
    q: 'Why does Google say "to continue to ...firebaseapp.com" when I sign in?',
    a: (
      <>
        That line names the sign-in helper domain our Google login runs through
        (my-exam-portal-668a9.firebaseapp.com), not a different app — Google prints a
        domain there, never the app name. It is expected for now; moving it to our own
        domain is on the list. Safety check that always applies: only enter your Google
        password on a google.com page, and start sign-in from BandSprint itself — if a
        page asking for your password is on any other address, close it and report it
        through the form below.
      </>
    )
  },
  {
    q: 'The site is very slow to open the first time, then fine.',
    a: (
      <>
        That is the free hosting waking up: after a quiet period the server sleeps, so the
        first load can take noticeably longer than usual. Give it a moment rather than
        tapping repeatedly — your sign-in and saved progress are not lost while it wakes.
        Once loaded, pages you have opened before can also work offline. If it stays
        broken after a full minute and one refresh, send feedback below with your device
        and browser.
      </>
    )
  },
  {
    q: 'What happens after I send feedback? Can I track it?',
    a: (
      <>
        Your message is stored in the team&rsquo;s server-side review queue with the
        reference ID shown on this page. There is no ticket page and no status tracker —
        keep the reference if you follow up. Feedback is read for fixes; a reply is only
        possible when you were signed in (your account email is attached), and even then
        it is not guaranteed. Nothing you send here is published.
      </>
    )
  },
  {
    q: 'Can I install BandSprint like an app?',
    a: (
      <>
        BandSprint is a web app: if your browser offers &ldquo;Add to Home screen&rdquo; or
        &ldquo;Install app&rdquo; in its menu, that shortcut opens BandSprint full-screen and
        keeps your sign-in. Nothing needs to be downloaded from an app store.
      </>
    )
  }
];

export const SupportPage: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const [category, setCategory] = useState<string>(SUPPORT_CATEGORIES[0]);
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sentReference, setSentReference] = useState<string | null>(null);
  const [sendError, setSendError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    document.title = 'Help & Support — BandSprint';
    const setMeta = (selector: string, attr: string, value: string) => {
      document.querySelector(selector)?.setAttribute(attr, value);
    };
    setMeta(
      'meta[name="description"]',
      'content',
      'BandSprint help and support: account, audio and practice help, FAQ, feedback, plus privacy and terms.'
    );
    setMeta('meta[name="robots"]', 'content', 'index, follow');
    setMeta('meta[property="og:title"]', 'content', 'Help & Support — BandSprint');
    const canonical = canonicalUrl('/support', import.meta.env.VITE_SITE_URL);
    setMeta('meta[property="og:url"]', 'content', canonical);
    setMeta('link[rel="canonical"]', 'href', canonical);
  }, []);

  const prefix = `[Support · ${category}] `;
  const maxMessageChars = MAX_COMMENT_CHARS - prefix.length;
  const trimmedMessage = message.trim();
  const canSend = trimmedMessage.length >= 10 && !isSending && !sentReference;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    setIsSending(true);
    setSendError('');
    try {
      let token = '';
      try {
        token = localStorage.getItem('ielts_session_token_v2') || '';
      } catch {
        // Cookie session (if any) still identifies the sender server-side.
      }
      const res = await fetch('/api/feedback/report-question', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          questionId: 'support-page',
          moduleId: 'support',
          examTitle: `Support feedback · ${category}`,
          issueType: 'other',
          comment: `${prefix}${trimmedMessage}`.slice(0, MAX_COMMENT_CHARS)
        })
      });
      const data: { success?: boolean; error?: string; reportId?: string } | null =
        await res.json().catch((): null => null);
      if (!res.ok || !data?.success) {
        throw new Error(
          data?.error ||
            'The message could not be stored. Your text is still here — copy it and try again in a few minutes.'
        );
      }
      setSentReference(typeof data.reportId === 'string' ? data.reportId : 'stored');
    } catch (err) {
      setSendError(
        err instanceof Error
          ? err.message
          : 'The message could not be stored. Your text is still here — copy it and try again in a few minutes.'
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(`${prefix}${trimmedMessage}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setSendError('Copy failed in this browser — select the text and copy it manually.');
    }
  };

  return (
    <main
      className={
        embedded
          ? 'text-[#0E1F1E] dark:text-[#EEF3F1] font-sans'
          : 'min-h-dvh bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] font-sans px-4 py-8 sm:py-12'
      }
    >
      <article className="mx-auto w-full min-w-0 max-w-3xl rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] shadow-sm p-5 sm:p-10">
        <a
          href="/"
          className="inline-flex min-h-[44px] items-center gap-2 text-sm font-bold text-[#0F4C45] dark:text-teal-300 hover:underline"
        >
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

        <div className="mt-6 space-y-6 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          <section className="space-y-1">
            <h2 className="font-bold text-sm text-slate-900 dark:text-white">Contacting us</h2>
            <p>
              Honest status: BandSprint does not have a support mailbox connected yet, so there
              is no email address here that would actually reach the team — we will not pretend
              otherwise, and we will not publish a personal inbox as &ldquo;support&rdquo;.
              What does work today: the self-service routes and FAQ below fix most problems in
              under a minute, and the feedback form stores your message in the team&rsquo;s
              server-side review queue (the same queue as in-test question reports). When a
              real support channel opens, it will be listed on this page first.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-bold text-sm text-slate-900 dark:text-white">
              Fastest help, by problem
            </h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong className="text-slate-800 dark:text-slate-100">
                  Account, sign-in or password:
                </strong>{' '}
                use &ldquo;Forgot password&rdquo; on the{' '}
                <a
                  href="/login"
                  className="font-bold text-[#0F4C45] dark:text-teal-300 hover:underline"
                >
                  sign-in page
                </a>
                , or continue with Google if you signed up that way.
              </li>
              <li>
                <strong className="text-slate-800 dark:text-slate-100">
                  Voice, accent or no audio:
                </strong>{' '}
                open{' '}
                <a
                  href="/profile/settings"
                  className="font-bold text-[#0F4C45] dark:text-teal-300 hover:underline"
                >
                  Profile → Settings
                </a>{' '}
                for the voice studio and examiner accent choices, and check your device volume
                and browser sound permission for this site.
              </li>
              <li>
                <strong className="text-slate-800 dark:text-slate-100">
                  Your data — export or delete:
                </strong>{' '}
                from the Data Backup card in{' '}
                <a
                  href="/profile/settings"
                  className="font-bold text-[#0F4C45] dark:text-teal-300 hover:underline"
                >
                  Profile → Settings
                </a>{' '}
                — no email request needed.
              </li>
              <li>
                <strong className="text-slate-800 dark:text-slate-100">Study help:</strong>{' '}
                Barnaby (Ask Barnaby, inside the app) and the{' '}
                <a
                  href="/practice/ai-tools"
                  className="font-bold text-[#0F4C45] dark:text-teal-300 hover:underline"
                >
                  AI Coach page
                </a>{' '}
                answer practice, band and study-plan questions from your own results.
              </li>
              <li>
                <strong className="text-slate-800 dark:text-slate-100">Billing:</strong>{' '}
                everything is free right now and no card is taken, so there is never a charge to
                dispute.
              </li>
            </ul>
            <div className="flex flex-wrap gap-2 pt-1">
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

          <section className="space-y-2" aria-labelledby="support-faq-heading">
            <h2
              id="support-faq-heading"
              className="font-bold text-sm text-slate-900 dark:text-white"
            >
              Common questions
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800">
              {FAQ.map((item) => (
                <details key={item.q} className="group px-4">
                  <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 py-2 font-bold text-slate-800 dark:text-slate-100 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 break-words">{item.q}</span>
                    <span
                      aria-hidden="true"
                      className="shrink-0 text-[#0F4C45] dark:text-teal-300 transition-transform group-open:rotate-45"
                    >
                      +
                    </span>
                  </summary>
                  <p className="pb-4">{item.a}</p>
                </details>
              ))}
            </div>
          </section>

          <section className="space-y-3" aria-labelledby="support-feedback-heading">
            <h2
              id="support-feedback-heading"
              className="font-bold text-sm text-slate-900 dark:text-white"
            >
              Send feedback or report a problem
            </h2>
            <p>
              This form stores your message on the BandSprint server in the review queue the
              team checks for question reports. Please read the expectations before sending:
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                <strong className="text-slate-800 dark:text-slate-100">
                  No guaranteed reply and no response-time promise.
                </strong>{' '}
                There is no support mailbox yet; stored feedback is read for fixes, not answered
                like email.
              </li>
              <li>
                If you are <strong className="text-slate-800 dark:text-slate-100">signed in</strong>,
                your account email is attached to the stored message, so a reply is possible if
                one is needed. Signed out, we have no way to reach you.
              </li>
              <li>
                Never include your password or payment details. Device, browser, module and
                paper name help most.
              </li>
            </ul>

            {sentReference ? (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 p-4 text-emerald-800 dark:text-emerald-200"
              >
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <p>
                  <strong>Stored for review.</strong> Reference:{' '}
                  <span className="font-mono break-all">{sentReference}</span>. Keep it if you
                  follow up. As explained above, this is not an email thread — no reply is
                  guaranteed.
                </p>
              </div>
            ) : (
              <form onSubmit={handleSend} className="space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="support-category"
                    className="block font-bold text-slate-800 dark:text-slate-100"
                  >
                    What is this about?
                  </label>
                  <select
                    id="support-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1514] px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F4C45]"
                  >
                    {SUPPORT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="support-message"
                    className="block font-bold text-slate-800 dark:text-slate-100"
                  >
                    Your message
                  </label>
                  <textarea
                    id="support-message"
                    value={message}
                    onChange={(e) => setMessage(e.target.value.slice(0, maxMessageChars))}
                    rows={5}
                    maxLength={maxMessageChars}
                    placeholder="What happened, where (module/paper/page), and your device + browser. Example: Listening Set 2 audio stopped at Section 3 on my Android phone in Chrome."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1514] p-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F4C45]"
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {message.length} / {maxMessageChars} characters
                    {trimmedMessage.length > 0 && trimmedMessage.length < 10
                      ? ' · please add a little more detail (at least 10 characters)'
                      : ''}
                  </p>
                </div>
                {sendError && (
                  <p
                    role="alert"
                    className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3 text-red-700 dark:text-red-300"
                  >
                    {sendError}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {/* 8-reel submit morph: narrows to spinner, check on stored. */}
                  <SubmitMorphButton
                    type="submit"
                    state={isSending ? 'busy' : sentReference ? 'done' : 'idle'}
                    label="Store feedback for review"
                    doneLabel="Stored"
                    disabled={!canSend}
                  />
                  <button
                    type="button"
                    onClick={handleCopy}
                    disabled={trimmedMessage.length === 0}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-sm font-bold text-[#0F4C45] dark:text-teal-300 transition hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    {copied ? 'Copied' : 'Copy my message'}
                  </button>
                </div>
              </form>
            )}
          </section>

          <nav
            aria-label="Legal pages"
            className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-100 dark:border-slate-800 pt-4"
          >
            <a
              href="/terms"
              className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-[#0F4C45] dark:text-teal-300 hover:underline"
            >
              <FileText className="w-4 h-4" /> Terms of Service
            </a>
            <a
              href="/privacy"
              className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-[#0F4C45] dark:text-teal-300 hover:underline"
            >
              <Lock className="w-4 h-4" /> Privacy Policy
            </a>
          </nav>
        </div>
      </article>
    </main>
  );
};
