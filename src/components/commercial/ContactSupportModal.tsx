import React from 'react';
import { X, Mail, HelpCircle, FileText, Lock } from 'lucide-react';
import { soundManager } from '../../utils/audioEffects';

interface ContactSupportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

/**
 * Contact & Candidate Support.
 *
 * Honest by construction: BandSprint has no support mailbox connected
 * yet, so this dialog collects nothing. The previous version took a
 * name, email and message, pretended to send, and quietly parked the
 * text in a localStorage queue nobody reads — collecting personal data
 * for a send that never happens. Until a real mailbox is connected
 * there is no form, no input and no send button here; when one opens,
 * it will be listed on the public /support page first.
 */
export const ContactSupportModal: React.FC<ContactSupportModalProps> = ({
  isOpen,
  onClose
}) => {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="contact-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg rounded-3xl bg-white dark:bg-[#0B1224] border border-slate-200 dark:border-slate-800 shadow-2xl p-5 sm:p-6 space-y-5 text-slate-800 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/80 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <h2 id="contact-modal-title" className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                Contact &amp; Candidate Support
              </h2>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Help routes that work today — no mailbox yet
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              soundManager.playBeep(450, 0.03);
              onClose();
            }}
            className="p-2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition cursor-pointer"
            aria-label="Close Contact Modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          <p>
            <strong className="text-slate-800 dark:text-slate-100">Honest note:</strong>{' '}
            BandSprint does not have a support mailbox connected yet, so there is no message
            form here — anything typed into one would go nowhere, and we will not collect your
            name, email or message just to store it on this device. When a real support
            channel opens, it will be listed on the support page first. The routes below work
            today: in-app help for study and account questions, and Settings for voice/accent
            choices plus data export and account deletion.
          </p>
          <p>
            Everything on BandSprint is free right now — no card, no payment — so no billing
            reference is ever needed for help.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href="/support"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 px-4 text-sm font-bold text-white transition"
          >
            <HelpCircle className="w-4 h-4" /> Help &amp; Support page
          </a>
          <a
            href="/profile/help"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-sm font-bold text-slate-700 dark:text-slate-200 hover:underline"
          >
            <HelpCircle className="w-4 h-4" /> In-app help
          </a>
          <a
            href="/profile/settings"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-sm font-bold text-slate-700 dark:text-slate-200 hover:underline"
          >
            <HelpCircle className="w-4 h-4" /> Settings &amp; data
          </a>
          <a
            href="/privacy"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-sm font-bold text-slate-700 dark:text-slate-200 hover:underline"
          >
            <Lock className="w-4 h-4" /> Privacy
          </a>
          <a
            href="/terms"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 text-sm font-bold text-slate-700 dark:text-slate-200 hover:underline"
          >
            <FileText className="w-4 h-4" /> Terms
          </a>
        </div>

        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs transition cursor-pointer"
          >
            Back to Practice
          </button>
        </div>
      </div>
    </div>
  );
};
