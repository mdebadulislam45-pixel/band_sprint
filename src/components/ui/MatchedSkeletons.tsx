import React from 'react';

/**
 * Matched skeletons: placeholders with the same geometry (padding,
 * radius, control heights) as the surface they stand in for, so
 * content landing causes no layout shift. Neutral bars only — a
 * skeleton never invents titles, scores, or question text.
 * Shimmer is .bs-skeleton (index.css), stilled by reduced motion.
 */

const Bar: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div aria-hidden="true" className={`bs-skeleton rounded-lg ${className}`} />
);

/** Matches IELTSAudioPlayer: header row, scrubber, waveform strip, controls. */
export const PlayerSkeleton: React.FC<{ label?: string }> = ({
  label = 'Loading audio player…'
}) => (
  <div
    role="status"
    aria-busy="true"
    aria-label={label}
    data-testid="player-skeleton"
    className="bs-panel p-4 sm:p-5"
  >
    <div className="flex items-center gap-3 mb-3">
      <Bar className="w-10 h-10 rounded-2xl shrink-0" />
      <div className="flex-1 space-y-2 min-w-0">
        <Bar className="h-4 w-2/5 max-w-[220px]" />
        <Bar className="h-3 w-3/5 max-w-[320px]" />
      </div>
      <Bar className="h-6 w-24 rounded-full shrink-0" />
    </div>
    <Bar className="h-2 w-full rounded-full my-2" />
    <div className="flex justify-between my-1">
      <Bar className="h-3 w-10" />
      <Bar className="h-3 w-10" />
    </div>
    <Bar className="h-[44px] w-full rounded-2xl my-2" />
    <div className="flex items-center justify-between pt-1">
      <div className="flex items-center gap-2">
        <Bar className="w-12 h-12 rounded-2xl" />
        <Bar className="w-9 h-9 rounded-xl" />
        <Bar className="w-9 h-9 rounded-xl" />
      </div>
      <Bar className="w-24 h-4 rounded-full" />
    </div>
  </div>
);

/** Matches a question card: prompt lines + 44px choice rows. */
export const QuestionSkeleton: React.FC<{ choices?: number; label?: string }> = ({
  choices = 4,
  label = 'Loading question…'
}) => (
  <div
    role="status"
    aria-busy="true"
    aria-label={label}
    data-testid="question-skeleton"
    className="bs-panel p-4 space-y-3"
  >
    <Bar className="h-4 w-11/12" />
    <Bar className="h-4 w-2/3" />
    <div className="grid grid-cols-1 gap-2 pt-1">
      {Array.from({ length: Math.max(1, choices) }, (_, i) => (
        <Bar key={i} className="h-[44px] w-full rounded-xl" />
      ))}
    </div>
  </div>
);

/** Matches .bs-card stat/content cards used across hubs. */
export const CardSkeleton: React.FC<{ label?: string }> = ({ label = 'Loading…' }) => (
  <div
    role="status"
    aria-busy="true"
    aria-label={label}
    data-testid="card-skeleton"
    className="bs-card space-y-3"
  >
    <Bar className="h-10 w-10 rounded-xl" />
    <Bar className="h-4 w-3/4" />
    <Bar className="h-3 w-full" />
    <Bar className="h-3 w-2/3" />
  </div>
);
