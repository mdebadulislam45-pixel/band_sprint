import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Flame } from 'lucide-react';
import confetti from 'canvas-confetti';
import { AnimatedNumber } from './MotionPrimitives';
import { confettiAllowed } from './premiumEffectsLogic';
import { playStreakCelebrationIfEnabled } from '../../utils/audioEffects';
import type { StreakUpdateEventDetail } from '../../services/streakService';

export interface StreakCounterBadgeProps {
  streakDays: number;
  variant?: 'inline' | 'hero' | 'stat' | 'compact' | 'light-text';
  unit?: string;
  showFlame?: boolean;
  enableConfetti?: boolean;
  className?: string;
  testId?: string;
}

interface ParticleSpec {
  id: string;
  tx: string;
  ty: string;
  rot: string;
  delay: string;
  color: string;
  shape: 'dot' | 'diamond' | 'spark';
  sizeClass: string;
}

const CELEBRATION_PARTICLES: ParticleSpec[] = [
  { id: 'p1', tx: '-34px', ty: '-28px', rot: '-45deg', delay: '0ms', color: '#F4A62A', shape: 'diamond', sizeClass: 'w-2 h-2' },
  { id: 'p2', tx: '0px', ty: '-38px', rot: '20deg', delay: '25ms', color: '#FDE68A', shape: 'spark', sizeClass: 'w-2.5 h-2.5' },
  { id: 'p3', tx: '34px', ty: '-26px', rot: '52deg', delay: '15ms', color: '#1F8A70', shape: 'diamond', sizeClass: 'w-2 h-2' },
  { id: 'p4', tx: '42px', ty: '2px', rot: '90deg', delay: '40ms', color: '#F4A62A', shape: 'dot', sizeClass: 'w-1.5 h-1.5' },
  { id: 'p5', tx: '30px', ty: '26px', rot: '130deg', delay: '55ms', color: '#6EE7B7', shape: 'spark', sizeClass: 'w-2 h-2' },
  { id: 'p6', tx: '-2px', ty: '34px', rot: '175deg', delay: '35ms', color: '#F4A62A', shape: 'diamond', sizeClass: 'w-1.5 h-1.5' },
  { id: 'p7', tx: '-30px', ty: '26px', rot: '-120deg', delay: '60ms', color: '#1F8A70', shape: 'dot', sizeClass: 'w-1.5 h-1.5' },
  { id: 'p8', tx: '-42px', ty: '-2px', rot: '-85deg', delay: '30ms', color: '#FDE68A', shape: 'spark', sizeClass: 'w-2 h-2' },
  { id: 'p9', tx: '-18px', ty: '-36px', rot: '-25deg', delay: '75ms', color: '#6EE7B7', shape: 'dot', sizeClass: 'w-1.5 h-1.5' },
  { id: 'p10', tx: '20px', ty: '-34px', rot: '35deg', delay: '80ms', color: '#F4A62A', shape: 'diamond', sizeClass: 'w-1.5 h-1.5' },
];

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Premium-effects gate: no confetti under reduced motion (OS or
 *  in-app), inside an active exam, or into a hidden tab. */
function streakConfettiAllowed(): boolean {
  if (typeof window === 'undefined') return false;
  return confettiAllowed({
    reducedMotion: prefersReducedMotion(),
    inAppReduceMotion: document.documentElement.classList.contains('bandsprint-reduce-motion'),
    examActive: Boolean(
      (window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__
    ),
    documentHidden: document.hidden
  });
}

export const StreakCounterBadge: React.FC<StreakCounterBadgeProps> = ({
  streakDays,
  variant = 'inline',
  unit = 'd streak',
  showFlame = true,
  enableConfetti = true,
  className = '',
  testId,
}) => {
  const safeStreak = Math.max(0, Math.round(streakDays || 0));
  const [burstId, setBurstId] = useState<number>(0);
  const prevStreakRef = useRef<number>(safeStreak);
  const lastBurstAtRef = useRef<number>(0);
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const clearTimerRef = useRef<number | null>(null);

  const triggerCelebration = useCallback(() => {
    const now = Date.now();
    if (now - lastBurstAtRef.current < 260) return;
    lastBurstAtRef.current = now;

    if (clearTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(clearTimerRef.current);
    }

    setBurstId((prev) => prev + 1);

    if (typeof window !== 'undefined') {
      clearTimerRef.current = window.setTimeout(() => {
        setBurstId(0);
      }, 920);
      playStreakCelebrationIfEnabled();
    }

    if (enableConfetti && streakConfettiAllowed()) {
      const el = containerRef.current;
      let origin = { x: 0.72, y: 0.35 };
      if (el && window.innerWidth > 0 && window.innerHeight > 0) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          origin = {
            x: Math.min(0.95, Math.max(0.05, (rect.left + rect.width / 2) / window.innerWidth)),
            y: Math.min(0.92, Math.max(0.08, (rect.top + rect.height / 2) / window.innerHeight)),
          };
        }
      }
      try {
        confetti({
          particleCount: 24,
          spread: 58,
          startVelocity: 20,
          scalar: 0.68,
          ticks: 85,
          origin,
          colors: ['#F4A62A', '#FDE68A', '#0F4C45', '#1F8A70', '#6EE7B7'],
          disableForReducedMotion: true,
        });
        // Second, smaller side bursts for a premium finish.
        window.setTimeout(() => {
          if (!streakConfettiAllowed()) return;
          confetti({
            particleCount: 14,
            angle: 60,
            spread: 55,
            startVelocity: 22,
            scalar: 0.6,
            ticks: 80,
            origin: { x: Math.max(0.05, origin.x - 0.12), y: origin.y },
            colors: ['#F4A62A', '#1F8A70', '#6EE7B7'],
            disableForReducedMotion: true,
          });
          confetti({
            particleCount: 14,
            angle: 120,
            spread: 55,
            startVelocity: 22,
            scalar: 0.6,
            ticks: 80,
            origin: { x: Math.min(0.95, origin.x + 0.12), y: origin.y },
            colors: ['#FDE68A', '#0F4C45', '#F4A62A'],
            disableForReducedMotion: true,
          });
        }, 160);
      } catch {
        // Non-fatal in headless/SSR contexts
      }
    }
  }, [enableConfetti]);

  // Trigger automatically whenever the streak count prop increases
  useEffect(() => {
    if (safeStreak > prevStreakRef.current) {
      triggerCelebration();
    }
    prevStreakRef.current = safeStreak;
  }, [safeStreak, triggerCelebration]);

  // Also listen for explicit streak update events fired across modules
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStreakEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<StreakUpdateEventDetail | undefined>).detail;
      if (detail?.streakIncremented || detail?.celebratedUpdate) {
        triggerCelebration();
      }
    };
    window.addEventListener('bandsprint_streak_updated', handleStreakEvent);
    return () => {
      window.removeEventListener('bandsprint_streak_updated', handleStreakEvent);
      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
      }
    };
  }, [triggerCelebration]);

  const isCelebrating = burstId > 0;

  const wrapperPresetClass =
    variant === 'hero'
      ? 'px-3.5 py-2.5 rounded-xl bg-[#11201E]/60 border border-[#1F8A70]/40 inline-flex items-center gap-2 text-xs font-mono font-semibold text-[#F4A62A]'
      : variant === 'stat'
      ? 'inline-flex items-baseline gap-1 text-sm sm:text-base font-black text-amber-600 dark:text-amber-400 font-mono'
      : variant === 'compact'
      ? 'inline-flex items-center gap-1 text-[#B45309] dark:text-[#F4A62A] font-semibold tabular-nums'
      : variant === 'light-text'
      ? 'inline-flex items-center gap-1.5 font-mono font-bold text-base text-white tabular-nums'
      : 'inline-flex items-center gap-1 text-xs font-mono font-bold text-[#9B6314] dark:text-[#F4A62A] tabular-nums';

  const flameSizeClass =
    variant === 'compact' ? 'w-3 h-3 fill-current' : 'w-4 h-4 fill-[#F4A62A] text-[#F4A62A]';

  return (
    <span
      ref={containerRef}
      data-testid={testId}
      data-streak-celebrating={isCelebrating ? 'true' : 'false'}
      className={`relative overflow-visible select-none ${wrapperPresetClass} ${
        isCelebrating ? 'bs-streak-bounce' : ''
      } ${className}`}
    >
      {/* Celebratory Ring & Radial Particle Burst */}
      {isCelebrating && (
        <span
          key={`burst-${burstId}`}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible z-20"
        >
          <span className="absolute w-9 h-9 rounded-full border-2 border-[#F4A62A]/75 bs-streak-ring-burst" />
          {CELEBRATION_PARTICLES.map((p) => (
            <span
              key={p.id}
              className={`absolute bs-streak-particle ${p.sizeClass}`}
              style={
                {
                  '--tx': p.tx,
                  '--ty': p.ty,
                  '--rot': p.rot,
                  '--delay': p.delay,
                  backgroundColor: p.shape === 'spark' ? 'transparent' : p.color,
                  borderRadius: p.shape === 'dot' ? '9999px' : p.shape === 'diamond' ? '2px' : undefined,
                } as React.CSSProperties
              }
            >
              {p.shape === 'spark' && (
                <svg viewBox="0 0 12 12" className="w-full h-full" fill={p.color}>
                  <path d="M6 0L7.5 4.5L12 6L7.5 7.5L6 12L4.5 7.5L0 6L4.5 4.5Z" />
                </svg>
              )}
            </span>
          ))}
        </span>
      )}

      {showFlame && (
        <Flame
          className={`shrink-0 transition-transform ${flameSizeClass} ${
            isCelebrating ? 'bs-streak-flame-pop' : ''
          }`}
        />
      )}

      <span className="inline-flex items-baseline gap-1 tabular-nums">
        <AnimatedNumber value={safeStreak} decimals={0} />
        {unit && (
          <span className={variant === 'stat' ? 'text-xs font-normal text-slate-400' : ''}>
            {unit.startsWith(' ') || unit === 'd' || unit.startsWith('d ') ? unit : ` ${unit}`}
          </span>
        )}
      </span>
    </span>
  );
};
