import React from 'react';
import { ArrowRight, Menu, X } from 'lucide-react';
import { BandSprintMark } from '../common/BandSprintMark';
import { BUILD_VERSION, formatBuildVersion } from '../../config/buildVersion';

export interface LandingHeaderProps {
  focusRing: string;
  mobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
  onCloseMobileMenu: () => void;
  onSignIn: (targetRoute?: string) => void;
  onStartFree: (targetRoute?: string) => void;
}

export const LandingHeader: React.FC<LandingHeaderProps> = ({
  focusRing,
  mobileMenuOpen,
  onToggleMobileMenu,
  onCloseMobileMenu,
  onSignIn,
  onStartFree,
}) => (
  <header data-build-version={BUILD_VERSION} className="sticky top-0 z-40 border-b border-[#D8E3DF] bg-[#F7F9F8]/90 backdrop-blur-xl shadow-[0_8px_24px_-22px_rgba(15,76,69,0.5)]">
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-[68px] sm:h-[76px] flex items-center justify-between gap-2 sm:gap-8 min-w-0">
      <a
        href="#top"
        className={`inline-flex min-h-[44px] min-w-0 items-center gap-2 sm:gap-2.5 whitespace-nowrap shrink rounded-lg py-1 ${focusRing}`}
        aria-label="BandSprint Home"
      >
        <BandSprintMark size={30} />
        <span className="flex min-w-0 flex-col items-start leading-none">
          <span className="font-display text-base sm:text-lg font-bold tracking-tight text-[#0E1F1E] whitespace-nowrap">
            BandSprint
          </span>
          <span
            data-testid="landing-header-build-version"
            title={`Build ${BUILD_VERSION}`}
            className="mt-0.5 font-mono text-[9px] font-medium text-[#566664] whitespace-nowrap"
          >
            {formatBuildVersion()}
          </span>
        </span>
      </a>

      <nav
        aria-label="Primary Navigation"
        className="hidden lg:flex items-center gap-8 text-[13px] font-semibold text-[#566664]"
      >
        <a
          href="#practice"
          className={`hover:text-[#0E1F1E] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${focusRing}`}
        >
          Live Demo
        </a>
        <a
          href="#how-it-works"
          className={`hover:text-[#0E1F1E] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${focusRing}`}
        >
          How It Works
        </a>
        <a
          href="#library"
          className={`hover:text-[#0E1F1E] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${focusRing}`}
        >
          Library
        </a>
        <a
          href="#why-bandsprint"
          className={`hover:text-[#0E1F1E] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${focusRing}`}
        >
          vs. Coaching
        </a>
        <a
          href="#pricing"
          className={`hover:text-[#0E1F1E] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${focusRing}`}
        >
          Plans
        </a>
      </nav>

      <div className="hidden lg:flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={() => onSignIn('/')}
          className={`min-h-[44px] px-4 py-2 rounded-xl border border-[#D3DDDA] bg-white hover:bg-[#EEF3F1] text-[#0E1F1E] text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${focusRing}`}
        >
          Log in
        </button>
        <button
          type="button"
          onClick={() => onStartFree('/learn/diagnostic')}
          className={`min-h-[46px] px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-sm font-bold shadow-[0_8px_18px_-10px_rgba(15,76,69,0.8)] transition-all hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0 flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${focusRing}`}
        >
          <span>Start free diagnostic</span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </button>
      </div>

      <div className="flex lg:hidden items-center gap-1.5 sm:gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onSignIn('/')}
          className={`min-h-[44px] px-3 sm:px-3.5 py-2 rounded-xl text-xs font-semibold text-[#0E1F1E] border border-[#D3DDDA] bg-white whitespace-nowrap ${focusRing}`}
        >
          Log in
        </button>
        <button
          type="button"
          onClick={onToggleMobileMenu}
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-nav-drawer"
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-[#D3DDDA] bg-white text-[#0E1F1E] ${focusRing}`}
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>
    </div>

    {mobileMenuOpen && (
      <nav
        id="mobile-nav-drawer"
        aria-label="Mobile Navigation"
        className="lg:hidden border-t border-[#D3DDDA] bg-white px-4 pt-3 pb-5 space-y-3"
      >
        <div className="grid grid-cols-1 gap-1">
          {[
            { label: 'Live Feedback Demo', href: '#practice' },
            { label: 'How It Works', href: '#how-it-works' },
            { label: 'Learn', href: '#library' },
            { label: 'BandSprint vs. Coaching', href: '#why-bandsprint' },
            { label: 'Plans & Access', href: '#pricing' },
            { label: 'FAQ', href: '#faq' }
          ].map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={onCloseMobileMenu}
              className={`min-h-[44px] flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-semibold text-[#0E1F1E] hover:bg-[#EEF3F1] ${focusRing}`}
            >
              <span>{item.label}</span>
              <ArrowRight className="w-4 h-4 text-[#566664]" />
            </a>
          ))}
        </div>
        <div className="pt-2 border-t border-[#D3DDDA] grid grid-cols-1 min-[420px]:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onSignIn('/')}
            className={`min-h-[44px] w-full rounded-xl border border-[#D3DDDA] bg-[#F7F9F8] text-[#0E1F1E] text-sm font-semibold ${focusRing}`}
          >
            Log in
          </button>
          <button
            type="button"
            onClick={() => onStartFree('/learn/diagnostic')}
            className={`min-h-[44px] w-full rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-sm font-semibold flex items-center justify-center gap-1.5 ${focusRing}`}
          >
            <span>Start free diagnostic</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </nav>
    )}
  </header>
);
