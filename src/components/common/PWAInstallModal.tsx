import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Smartphone, CheckCircle2, X, Sparkles, WifiOff, Share } from 'lucide-react';
import { BandSprintMark } from './BandSprintMark';
import { soundManager } from '../../utils/audioEffects';

interface PWAInstallModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Resolves 'accepted' | 'dismissed' | 'unavailable' (or legacy boolean). */
  onInstall: () => Promise<string | boolean> | void;
  isInstallable: boolean;
  isInstalled: boolean;
  /** Show iPhone/iPad steps first (and only) on iOS-family browsers. */
  isIOS?: boolean;
}

export const PWAInstallModal: React.FC<PWAInstallModalProps> = ({
  isOpen,
  onClose,
  onInstall,
  isInstallable,
  isInstalled,
  isIOS = false
}) => {
  const [installing, setInstalling] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocusedRef.current?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleInstallClick = async () => {
    if (installing) return;
    setInstalling(true);
    try {
    soundManager.playSuccess();
    const outcome = await onInstall();
    // Only close on acceptance; a dismissed native prompt keeps the manual
    // steps visible instead of silently closing the dialog.
    if (outcome === 'accepted' || outcome === true) {
      onClose();
    }
    } finally { setInstalling(false); }
  };

  // Portal to body: callers include the mobile drawer (transformed +
  // overflow-hidden), which would otherwise confine/clip this fixed dialog.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071110]/70 backdrop-blur-xs animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Install BandSprint App"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/40 rounded-2xl p-5 sm:p-6 shadow-2xl space-y-5 text-[#0E1F1E] dark:text-[#EEF3F1]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BandSprintMark size={40} />
            <div className="min-w-0">
              <h3 className="font-display text-base sm:text-lg font-bold tracking-tight">
                Install BandSprint
              </h3>
              <p className="text-xs text-[#566664] dark:text-slate-400">
                Home-screen / desktop app · already-opened pages can work offline
              </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={() => {
              soundManager.playBeep(450, 0.04);
              onClose();
            }}
            aria-label="Close install dialog"
            className="min-w-[44px] min-h-[44px] shrink-0 inline-flex items-center justify-center rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#D3DDDA] dark:hover:bg-[#182C29] text-[#566664] dark:text-slate-300 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Features Checklist */}
        <div className="space-y-2.5 p-4 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs">
          <div className="flex items-center gap-2 font-bold text-[#0F4C45] dark:text-[#4DB6A4]">
            <Sparkles className="w-4 h-4 text-[#F4A62A] shrink-0" aria-hidden="true" />
            <span>What installing does — and does not — do</span>
          </div>
          <ul className="space-y-2 text-[#384543] dark:text-slate-300">
            <li className="flex items-start gap-2">
              <WifiOff className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" aria-hidden="true" />
              <span><strong>Offline, honestly:</strong> pages and audio you have already opened can keep working when your connection drops. AI feedback and new audio still need a connection and sign-in.</span>
            </li>
            <li className="flex items-start gap-2">
              <Smartphone className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" aria-hidden="true" />
              <span><strong>App window:</strong> launches from your home screen or desktop in its own window, without browser tabs or address bar.</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#1F8A70] shrink-0 mt-0.5" aria-hidden="true" />
              <span><strong>Same Account:</strong> Sign in with your BandSprint account in the installed app to pick up your progress.</span>
            </li>
          </ul>
        </div>

        {/* Action Button or Manual Guided Steps */}
        {isInstalled ? (
          <div className="p-3.5 rounded-xl bg-[#EEF3F1] dark:bg-[#0F4C45]/35 border border-[#9EBEB8] dark:border-[#1F8A70]/50 text-[#0F4C45] dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-2 text-center">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>BandSprint is already installed on this device!</span>
          </div>
        ) : isInstallable ? (
          <button
            type="button"
            onClick={handleInstallClick}
            disabled={installing}
            className="w-full min-h-[46px] disabled:opacity-60 py-3 px-4 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] focus-visible:ring-offset-2"
          >
            <Download className="w-4 h-4 text-[#F4A62A]" aria-hidden="true" />
            <span>{installing ? 'Opening install…' : 'Install BandSprint Now'}</span>
          </button>
        ) : (
          <div className="space-y-2.5 text-xs text-[#384543] dark:text-slate-300">
            <p className="font-bold text-[#0E1F1E] dark:text-white">
              {isIOS ? 'Add BandSprint to your Home Screen:' : 'Quick Browser Install Steps:'}
            </p>
            <div className="p-3.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-2 leading-relaxed">
              {isIOS ? (
                <>
                  <div className="flex items-start gap-2">
                    <Share className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" aria-hidden="true" />
                    <span>1. Tap the <strong>Share</strong> icon in your browser toolbar (Safari on iPhone: bottom bar; iPad: top bar). Apple does not allow websites to install directly, so this manual step is the only route on iPhone/iPad.</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <Smartphone className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" aria-hidden="true" />
                    <span>2. Choose <strong>“Add to Home Screen”</strong>, then tap <strong>Add</strong>.</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-start gap-2">
                    <Download className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" aria-hidden="true" />
                    <span><strong>Chrome / Edge (Desktop &amp; Android):</strong> Click the install icon in the address bar or open browser menu (⋮) → <strong>“Install BandSprint”</strong> / <strong>“Add to Home screen”</strong>.</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <Share className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" aria-hidden="true" />
                    <span><strong>iPhone / iPad:</strong> Tap the <strong>Share</strong> icon, then choose <strong>“Add to Home Screen”</strong>, then <strong>Add</strong>.</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <Download className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" aria-hidden="true" />
                    <span><strong>Safari on Mac:</strong> use <strong>File → “Add to Dock”</strong> (macOS Sonoma or later). <strong>Firefox:</strong> desktop Firefox cannot install web apps — bookmark BandSprint, or open it in Chrome/Edge to install.</span>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
