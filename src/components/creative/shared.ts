import { useEffect, useState } from 'react';

/**
 * Shared bits for Creative Bundle 1 components.
 * Palette: pine emerald #0F4C45 is the working colour; amber #F4A62A
 * (REWARD_AMBER in utils/creativeBundle) is reward-only — Barnaby
 * marker, target flag, streak fire, done checks.
 */
export const PINE = '#0F4C45';
export const PINE_BRIGHT = '#1F8A70';

export const CARD_CLASS =
  'rounded-2xl sm:rounded-3xl bg-white dark:bg-[#0B1224] border border-slate-200/90 dark:border-slate-800 shadow-sm p-4 sm:p-5';

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return reduced;
}

export function clampPct(v: number): number {
  return Math.min(100, Math.max(0, v));
}
