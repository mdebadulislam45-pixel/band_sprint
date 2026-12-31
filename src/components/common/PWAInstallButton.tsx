import React, { Suspense, lazy, useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { decideInstallAction, usePWAInstallState } from './pwaInstall';
// Install modal + beep load on click, not with the shell/landing.
const PWAInstallModal = lazy(() => import('./PWAInstallModal').then(m => ({ default: m.PWAInstallModal })));

interface PWAInstallButtonProps {
  /**
   * sidebar/drawer: full-width row inside signed-in navigation.
   * landing: quiet secondary action on the signed-out landing — it must
   * never compete with the one primary diagnostic CTA (Phase B rule).
   */
  variant?: 'sidebar' | 'drawer' | 'landing';
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] focus-visible:ring-offset-2';

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'sidebar' }) => {
  const { isInstallable, isInstalled, isIOS, promptInstall } = usePWAInstallState();
  const [modalOpen, setModalOpen] = useState(false);
  const [prompting, setPrompting] = useState(false);

  // Already installed: say so instead of vanishing (user screenshot:
  // missing Install button read as broken). Shown on every surface.
  if (isInstalled) {
    return (
      <div className="w-full p-2.5 rounded-xl bg-[#0F4C45]/10 text-[#0F4C45] dark:text-[#EEF3F1] border border-[#0F4C45]/25 text-left text-xs font-semibold flex items-center justify-between min-h-[44px]" aria-label="BandSprint app installed">
        <span className="flex items-center gap-2"><Download className="w-4 h-4" /> App installed ✓</span>
        <span className="text-[10px] font-mono uppercase opacity-75">PWA</span>
      </div>
    );
  }

  const action = decideInstallAction({ isInstallable, isInstalled, isIOS });

  const handleClick = async () => {
    if (prompting) return;
    void import('../../utils/audioEffects').then(m => m.soundManager.playBeep(620, 0.04)).catch(() => {});
    if (action === 'prompt') {
      setPrompting(true);
      try {
        const outcome = await promptInstall();
        // Accepted: the button unmounts via isInstalled. Dismissed or the
        // prompt was unavailable: fall back to manual install steps.
        if (outcome !== 'accepted') {
          setModalOpen(true);
        }
      } finally {
        setPrompting(false);
      }
      return;
    }
    // iOS Safari / browsers without beforeinstallprompt: guided steps.
    setModalOpen(true);
  };

  const label = variant === 'landing' ? 'Install BandSprint app' : 'Install BandSprint App';
  const ariaLabel =
    action === 'ios-instructions'
      ? 'Install BandSprint app — shows Add to Home Screen steps'
      : 'Install BandSprint app on this device';

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={prompting}
        aria-label={ariaLabel}
        aria-haspopup={action === 'prompt' ? undefined : 'dialog'}
        data-testid={variant === 'landing' ? 'landing-install-button' : undefined}
        className={
          variant === 'landing'
            ? `inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#D3DDDA] bg-transparent px-4 py-2.5 text-sm font-semibold text-[#0F4C45] transition-colors hover:bg-[#EEF3F1] disabled:opacity-60 cursor-pointer ${FOCUS_RING} focus-visible:ring-offset-[#F7F9F8]`
            : variant === 'drawer'
              ? `w-full px-3 py-2.5 rounded-lg bg-[#0F4C45] hover:bg-[#0B3833] text-white text-left text-xs font-semibold flex items-center justify-between transition disabled:opacity-60 cursor-pointer min-h-[44px] ${FOCUS_RING}`
              : `w-full p-2.5 rounded-xl bg-[#0F4C45]/10 dark:bg-[#1F8A70]/20 hover:bg-[#0F4C45] hover:text-white text-[#0F4C45] dark:text-[#EEF3F1] border border-[#0F4C45]/25 dark:border-[#1F8A70]/40 text-left text-xs font-semibold flex items-center justify-between transition disabled:opacity-60 cursor-pointer min-h-[44px] group ${FOCUS_RING}`
        }
        title="Install BandSprint on this device — already-opened pages may work offline"
      >
        <span className="flex items-center gap-2 min-w-0">
          {isIOS ? (
            <Smartphone className="w-4 h-4 shrink-0 text-[#F4A62A]" aria-hidden="true" />
          ) : (
            <Download
              className={
                variant === 'landing'
                  ? 'w-4 h-4 shrink-0 text-[#0F4C45]'
                  : 'w-4 h-4 shrink-0 text-[#0F4C45] dark:text-[#F4A62A] group-hover:text-[#F4A62A]'
              }
              aria-hidden="true"
            />
          )}
          <span className="truncate">{prompting ? 'Opening install…' : label}</span>
        </span>
        {variant !== 'landing' && (
          <span className="text-[10px] font-mono uppercase opacity-75 shrink-0" aria-hidden="true">
            PWA
          </span>
        )}
      </button>

      {modalOpen && (
      <Suspense fallback={null}>
      <PWAInstallModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onInstall={promptInstall}
        isInstallable={isInstallable}
        isInstalled={isInstalled}
        isIOS={isIOS}
      />
      </Suspense>
      )}
    </>
  );
};
