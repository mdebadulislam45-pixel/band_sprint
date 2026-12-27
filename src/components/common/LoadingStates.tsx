import React, { useEffect, useState } from 'react';

/**
 * Shared loading UI for Suspense fallbacks and async views.
 * One look everywhere: a branded spinner and a short, honest label.
 * No fake skeleton cards: the old pulsing placeholder layout matched
 * no real page (hub, modal and auth fallbacks all showed the same
 * invented dashboard), so it read as content that never arrived.
 *
 * Wave 1 speed: a page must never sit on a silent loader forever. After
 * ~13s the loader says it is taking long, suggests checking the
 * connection, and offers a Retry (reload) button.
 */

export const PAGE_LOADER_SLOW_MS = 13_000;

export const LoadingSpinner: React.FC<{ label?: string; className?: string }> = ({
  label,
  className = ''
}) => (
  <span
    role="status"
    aria-label={label || 'Loading'}
    className={`inline-flex items-center gap-2.5 ${className}`}
  >
    <span
      aria-hidden="true"
      className="w-5 h-5 rounded-full border-[3px] border-slate-300 dark:border-slate-700 border-t-[#0F4C45] dark:border-t-amber-400 animate-spin"
    />
    {label && (
      <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">{label}</span>
    )}
  </span>
);

export const PAGE_LOADER_DELAY_MS = 250;
export const PageLoader: React.FC<{ label?: string }> = ({
  label = 'Loading BandSprint…'
}) => {
  const [isTakingLong, setIsTakingLong] = useState(false);
  // Keep-previous: fast route loads never flash a loader that then
  // lingers in perception; only show loading UI after a short delay.
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), PAGE_LOADER_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);
  // Hooks must run unconditionally — this effect previously sat after the
  // early return below, crashing (React #310) any route whose chunk took
  // longer than PAGE_LOADER_DELAY_MS, looping the error boundary on reload.
  useEffect(() => {
    const timer = window.setTimeout(() => setIsTakingLong(true), PAGE_LOADER_SLOW_MS);
    return () => window.clearTimeout(timer);
  }, []);
  if (!visible) return <div aria-hidden="true" className="min-h-[60vh]" />;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={isTakingLong ? 'This is taking longer than usual' : label}
      className="w-full max-w-5xl mx-auto px-3 sm:px-6 py-16 flex flex-col items-center gap-6 select-none min-h-[60vh] bg-[#F7F9F8] dark:bg-[#0B1514] rounded-3xl"
    >
      <LoadingSpinner label={label} />
      {isTakingLong && (
        <div className="flex flex-col items-center gap-3 text-center max-w-md">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            This is taking longer than usual.
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Your connection may be slow or interrupted. Check your connection, then try again —
            your saved progress is on this device and will not be lost.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-sm font-semibold transition cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}
    </div>
  );
};

export const SectionLoader: React.FC<{ label?: string }> = ({
  label = 'Loading…'
}) => (
  <div
    role="status"
    aria-live="polite"
    aria-label={label}
    className="w-full py-10 flex items-center justify-center"
  >
    <LoadingSpinner label={label} />
  </div>
);

/**
 * Shared fallback for user-triggered lazy modals/dialogs: clicking a
 * button must never appear to do nothing while its chunk loads.
 * (Background mounts — Barnaby, reminders — keep a null fallback.)
 */
export const ModalLoadingFallback: React.FC<{ label?: string }> = ({
  label = 'Loading…'
}) => (
  <div
    className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4"
    role="status"
    aria-live="polite"
    aria-label={label}
  >
    <span className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/40 px-5 py-4 shadow-2xl">
      <LoadingSpinner label={label} />
    </span>
  </div>
);
