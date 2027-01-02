import React from 'react';
import { BarnabyAvatar, type BarnabyAvatarState } from '../common/BarnabyAvatar';
import { usePrefersReducedMotion } from './shared';

export type BarnabyReactionMood = 'correct' | 'wrong' | 'streak' | 'milestone' | 'idle';

export interface BarnabyReactionProps {
  mood: BarnabyReactionMood;
  message?: string;
  className?: string;
}

const MOOD_STATE: Record<BarnabyReactionMood, BarnabyAvatarState> = {
  correct: 'celebrating',
  wrong: 'correcting',
  streak: 'celebrating',
  milestone: 'celebrating',
  idle: 'idle'
};

const MOOD_LINE: Record<BarnabyReactionMood, string> = {
  correct: 'Yes — that one is yours.',
  wrong: 'Not quite. Look at the fix, then go again.',
  streak: 'Streak alive. Keep the rhythm.',
  milestone: 'Milestone reached — earned, not given.',
  idle: 'Ready when you are.'
};

/**
 * Small inline Barnaby reaction. Always in normal flow — never
 * fixed-position, never occluding content.
 */
export const BarnabyReaction: React.FC<BarnabyReactionProps> = ({ mood, message, className }) => {
  const reducedMotion = usePrefersReducedMotion();
  return (
    <div
      className={`flex items-center gap-2.5 min-w-0 ${className ?? ''}`}
      role="status"
      aria-live="polite"
    >
      <div className="shrink-0" aria-hidden="true">
        <BarnabyAvatar state={MOOD_STATE[mood]} size="sm" framed="circle" paused={reducedMotion} />
      </div>
      <p className="text-sm font-medium text-slate-700 dark:text-slate-200 leading-snug min-w-0">
        {message ?? MOOD_LINE[mood]}
      </p>
    </div>
  );
};

export default BarnabyReaction;
