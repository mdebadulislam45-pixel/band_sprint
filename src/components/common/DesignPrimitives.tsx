import React from 'react';

/**
 * Shared design primitives (Part B): one card, one header hierarchy,
 * one empty state and one skeleton, so every surface reads as the same
 * product. Styling lives in index.css (.bs-card etc.) so plain markup
 * can use the same tokens without importing React components.
 */

export const SectionCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  testId?: string;
  labelledBy?: string;
  /** Floating Barnaby's guard treats this card as a no-park zone. */
  barnabyAvoid?: boolean;
}> = ({ children, className = '', testId, labelledBy, barnabyAvoid }) => (
  <section
    data-testid={testId}
    data-barnaby-avoid={barnabyAvoid ? 'true' : undefined}
    aria-labelledby={labelledBy}
    className={`bs-card ${className}`}
  >
    {children}
  </section>
);

export const CardHeader: React.FC<{
  eyebrow?: string;
  title: string;
  titleId?: string;
  subtitle?: string;
  action?: React.ReactNode;
}> = ({ eyebrow, title, titleId, subtitle, action }) => (
  // Stack on mobile: a shrink-0 action (UI-sounds toggle ~170px) beside
  // the title squeezed heading/subtitle into a narrow left column at
  // 360-412px. Text gets full width; action drops below it. sm+ keeps
  // the side-by-side desktop row.
  <div className="flex flex-col gap-3 min-w-0 sm:flex-row sm:items-start sm:justify-between">
    <div className="min-w-0 w-full space-y-1">
      {eyebrow && <p className="bs-eyebrow">{eyebrow}</p>}
      <h2 id={titleId} className="font-display text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-[#EEF3F1] leading-snug">
        {title}
      </h2>
      {subtitle && (
        <p className="text-xs sm:text-sm text-[#566664] dark:text-slate-400 leading-relaxed">
          {subtitle}
        </p>
      )}
    </div>
    {action && <div className="w-full shrink-0 sm:w-auto">{action}</div>}
  </div>
);

/** Honest empty state: says what is missing and offers the one next step. */
export const EmptyState: React.FC<{
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}> = ({ title, body, actionLabel, onAction, icon }) => (
  <div className="rounded-xl border border-dashed border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-[#F7F9F8] dark:bg-[#0B1514] px-4 py-5 text-center space-y-2">
    {icon && <div className="flex justify-center text-[#0F4C45] dark:text-[#6EE7B7]" aria-hidden="true">{icon}</div>}
    <p className="text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">{title}</p>
    <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed max-w-sm mx-auto">{body}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="btn-secondary cursor-pointer min-h-[44px]"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

/** Skeleton block — shape only, never invented content. */
export const SkeletonBlock: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div aria-hidden="true" className={`bs-skeleton ${className}`} />
);

/** Card-shaped skeleton matching SectionCard geometry (no layout jank). */
export const CardSkeleton: React.FC<{ label?: string }> = ({ label = 'Loading…' }) => (
  <div role="status" aria-live="polite" aria-label={label} className="bs-card space-y-3">
    <SkeletonBlock className="h-3 w-24 rounded-md" />
    <SkeletonBlock className="h-5 w-3/5 rounded-lg" />
    <SkeletonBlock className="h-4 w-full rounded-lg" />
    <SkeletonBlock className="h-4 w-2/3 rounded-lg" />
    <SkeletonBlock className="h-11 w-40 rounded-xl" />
  </div>
);
