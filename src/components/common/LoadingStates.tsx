import React, { useEffect, useState } from 'react';

/**
 * Shared loading UI for Suspense fallbacks and async views.
 * One look everywhere: an immediate, clearly-labelled skeleton (neutral
 * bars, aria-hidden, with a spinner + honest label) so a route change
 * or cold load never shows a blank white page. The skeleton is generic
 * on purpose — it claims no specific content — and it renders on the
 * first frame, not after a delay: the old 250ms invisible placeholder
 * was exactly the blank flash students reported.
 *
 * A page must never sit on a silent loader forever either: after ~13s
 * the loader says it is taking long, suggests checking the connection,
 * and offers a Retry (reload) button.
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

export const PageLoader: React.FC<{ label?: string }> = ({
  label = 'Loading BandSprint…'
}) => {
  const [isTakingLong, setIsTakingLong] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setIsTakingLong(true), PAGE_LOADER_SLOW_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={isTakingLong ? 'This is taking longer than usual' : label}
      data-testid="page-loader-skeleton"
      className="bs-skeleton-handoff w-full max-w-5xl mx-auto px-3 sm:px-6 py-8 sm:py-12 min-h-[60vh] bg-[#F7F9F8] dark:bg-[#0B1514] rounded-3xl"
    >
      <div className="flex items-center gap-3 pb-6">
        <LoadingSpinner label={label} />
      </div>
      {/* Neutral skeleton bars: shape only, no invented content. */}
      <div aria-hidden="true" className="space-y-4">
        <div className="h-8 w-2/5 max-w-xs rounded-xl bs-skeleton" />
        <div
          className="h-4 w-3/5 max-w-md rounded-lg bs-skeleton"
          style={{ '--bs-skeleton-delay': '0.12s' } as React.CSSProperties}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="bs-card space-y-3"
            >
              {/* Staggered shimmer wave across the grid (premium
                  layer); reduced motion stills it in index.css. */}
              <div
                className="h-10 w-10 rounded-xl bs-skeleton"
                style={{ '--bs-skeleton-delay': `${i * 0.14}s` } as React.CSSProperties}
              />
              <div
                className="h-4 w-3/4 rounded-lg bs-skeleton"
                style={{ '--bs-skeleton-delay': `${i * 0.14 + 0.07}s` } as React.CSSProperties}
              />
              <div
                className="h-3 w-full rounded-lg bs-skeleton"
                style={{ '--bs-skeleton-delay': `${i * 0.14 + 0.14}s` } as React.CSSProperties}
              />
              <div
                className="h-3 w-2/3 rounded-lg bs-skeleton"
                style={{ '--bs-skeleton-delay': `${i * 0.14 + 0.21}s` } as React.CSSProperties}
              />
            </div>
          ))}
        </div>
      </div>
      {isTakingLong && (
        <div className="flex flex-col items-center gap-3 text-center max-w-md mx-auto pt-8">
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
