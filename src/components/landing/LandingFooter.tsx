import React from 'react';
import { FileText, HelpCircle, Mail, ShieldCheck } from 'lucide-react';
import { BandSprintMark } from '../common/BandSprintMark';

export interface LandingFooterProps {
  focusRing: string;
  onStartFree: (targetRoute?: string) => void;
  onSignIn: (targetRoute?: string) => void;
  onLegalClick: (tab: 'terms' | 'privacy') => void;
  onContactClick: () => void;
}

export const LandingFooter: React.FC<LandingFooterProps> = ({
  focusRing,
  onStartFree,
  onSignIn,
  onLegalClick,
  onContactClick
}) => (
  <footer className="border-t border-[#D3DDDA] bg-[#EEF3F1] text-[#566664] text-xs">
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2">
            <BandSprintMark size={26} />
            <span className="font-display font-bold text-base text-[#0E1F1E]">BandSprint</span>
          </div>
          <p className="text-xs text-[#566664] leading-relaxed">
            Original IELTS-style practice tools, 4-criteria Writing and Speaking feedback, and bilingual English/<span lang="bn">বাংলা</span> explanations.
          </p>
        </div>

        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold text-[#0E1F1E]">Platform</h3>
          <ul>
            <li>
              <a href="#practice" className={`inline-flex min-h-[44px] items-center hover:text-[#0E1F1E] transition-colors ${focusRing}`}>
                Live Feedback Demo
              </a>
            </li>
            <li>
              <a href="#how-it-works" className={`inline-flex min-h-[44px] items-center hover:text-[#0E1F1E] transition-colors ${focusRing}`}>
                How It Works
              </a>
            </li>
            <li>
              <a href="#library" className={`inline-flex min-h-[44px] items-center hover:text-[#0E1F1E] transition-colors ${focusRing}`}>
                Learn
              </a>
            </li>
            <li>
              <a href="#pricing" className={`inline-flex min-h-[44px] items-center hover:text-[#0E1F1E] transition-colors ${focusRing}`}>
                Plans &amp; Free Access
              </a>
            </li>
          </ul>
        </div>

        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold text-[#0E1F1E]">Account</h3>
          <ul>
            <li>
              <button
                type="button"
                onClick={() => onStartFree('/learn/diagnostic')}
                className={`inline-flex min-h-[44px] items-center text-left hover:text-[#0E1F1E] transition-colors cursor-pointer ${focusRing}`}
              >
                Start free diagnostic
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onSignIn('/')}
                className={`inline-flex min-h-[44px] items-center text-left hover:text-[#0E1F1E] transition-colors cursor-pointer ${focusRing}`}
              >
                Sign in with Google or Email
              </button>
            </li>
            <li>
              <a href="#faq" className={`inline-flex min-h-[44px] items-center hover:text-[#0E1F1E] transition-colors ${focusRing}`}>
                FAQ
              </a>
            </li>
          </ul>
        </div>

        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold text-[#0E1F1E]">Legal &amp; Support</h3>
          <ul>
            <li>
              <a
                href="/terms"
                className={`inline-flex min-h-[44px] items-center gap-1.5 hover:text-[#0E1F1E] transition-colors cursor-pointer ${focusRing}`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Terms of Service</span>
              </a>
            </li>
            <li>
              <a
                href="/privacy"
                className={`inline-flex min-h-[44px] items-center gap-1.5 hover:text-[#0E1F1E] transition-colors cursor-pointer ${focusRing}`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Privacy Policy</span>
              </a>
            </li>
            <li>
              <a
                href="/support"
                className={`inline-flex min-h-[44px] items-center gap-1.5 hover:text-[#0E1F1E] transition-colors cursor-pointer ${focusRing}`}
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>Help &amp; Support</span>
              </a>
            </li>
            <li>
              <button
                type="button"
                onClick={onContactClick}
                className={`inline-flex min-h-[44px] items-center gap-1.5 hover:text-[#0E1F1E] transition-colors cursor-pointer ${focusRing}`}
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Contact Support</span>
              </button>
            </li>
          </ul>
        </div>
      </div>

      <div className="pt-6 border-t border-[#D3DDDA] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-[11px] text-[#566664]">
        <p>© {new Date().getFullYear()} BandSprint. All rights reserved.</p>
        <p>
          Practice simulation — not the official IELTS test. Not affiliated with Cambridge, British Council, or IDP.
        </p>
      </div>
    </div>
  </footer>
);
