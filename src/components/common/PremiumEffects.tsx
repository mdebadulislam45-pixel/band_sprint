import React, { useEffect, useRef, useState } from 'react';
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform
} from 'framer-motion';
import {
  magneticOffset,
  parallaxOffset,
  premiumEffectsAllowed,
  spotlightPosition
} from './premiumEffectsLogic';

/**
 * Premium effects layer: magnetic hover, spotlight gradient glow,
 * subtle parallax and an aurora backdrop. Decoration only — the
 * shared gate (premiumEffectsLogic) turns everything off for
 * reduced motion (OS or in-app toggle), touch pointers, and any
 * active exam, and the bs-exam-quiet CSS scope stills the rest.
 */

function examFlagActive(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__)
  );
}

export function usePremiumEffectsEnabled(): boolean {
  const reduceMotion = useReducedMotion();
  const [finePointer, setFinePointer] = useState(false);
  const [examActive, setExamActive] = useState(examFlagActive);
  const [inAppReduce, setInAppReduce] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia?.('(pointer: fine)');
    const syncPointer = () => setFinePointer(Boolean(mq?.matches));
    syncPointer();
    mq?.addEventListener?.('change', syncPointer);

    const syncExam = () => setExamActive(examFlagActive());
    syncExam();
    window.addEventListener('barnaby-float-hide', syncExam);
    window.addEventListener('barnaby-float-show', syncExam);

    const syncReduce = () =>
      setInAppReduce(document.documentElement.classList.contains('bandsprint-reduce-motion'));
    syncReduce();
    const observer = new MutationObserver(syncReduce);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    return () => {
      mq?.removeEventListener?.('change', syncPointer);
      window.removeEventListener('barnaby-float-hide', syncExam);
      window.removeEventListener('barnaby-float-show', syncExam);
      observer.disconnect();
    };
  }, []);

  return premiumEffectsAllowed({
    reducedMotion: Boolean(reduceMotion),
    inAppReduceMotion: inAppReduce,
    coarsePointer: !finePointer,
    examActive
  });
}

/**
 * Magnetic hover wrapper for primary CTAs: the control leans a few
 * pixels toward the cursor and springs back on leave. Renders a
 * plain inline-block span when effects are gated off.
 */
export const Magnetic: React.FC<{
  children: React.ReactNode;
  className?: string;
  strength?: number;
  maxPx?: number;
}> = ({ children, className = '', strength = 0.28, maxPx = 7 }) => {
  const enabled = usePremiumEffectsEnabled();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const springX = useSpring(x, { stiffness: 260, damping: 18, mass: 0.55 });
  const springY = useSpring(y, { stiffness: 260, damping: 18, mass: 0.55 });
  const [pressed, setPressed] = useState(false);

  useEffect(() => {
    if (!enabled) {
      x.set(0);
      y.set(0);
    }
  }, [enabled, x, y]);

  return (
    <motion.span
      data-premium-magnetic={enabled ? 'on' : 'off'}
      className={`bs-magnetic-cta inline-block max-w-full ${className}`}
      data-pressed={pressed ? 'true' : 'false'}
      style={enabled ? { x: springX, y: springY, scale: pressed ? 0.97 : 1 } : undefined}
      onPointerDown={enabled ? () => setPressed(true) : undefined}
      onPointerUp={enabled ? () => setPressed(false) : undefined}
      onPointerMove={
        enabled
          ? (event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              const offset = magneticOffset(
                rect,
                { x: event.clientX, y: event.clientY },
                strength,
                maxPx
              );
              x.set(offset.x);
              y.set(offset.y);
            }
          : undefined
      }
      onPointerLeave={
        enabled
          ? () => {
              setPressed(false);
              x.set(0);
              y.set(0);
            }
          : undefined
      }
    >
      {children}
    </motion.span>
  );
};

/**
 * Spotlight gradient glow card: a radial highlight + gradient edge
 * follow the cursor via CSS custom properties (see .bs-premium-glow
 * in index.css). Pointer handlers only attach when gated on.
 */
export const GlowSpotlight: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => {
  const enabled = usePremiumEffectsEnabled();
  const ref = useRef<HTMLDivElement | null>(null);

  return (
    <div
      ref={ref}
      data-premium-glow={enabled ? 'on' : 'off'}
      className={`bs-premium-glow ${className}`}
      onPointerMove={
        enabled
          ? (event) => {
              const el = ref.current;
              if (!el) return;
              const pos = spotlightPosition(el.getBoundingClientRect(), {
                x: event.clientX,
                y: event.clientY
              });
              el.style.setProperty('--bs-spot-x', `${pos.xPct}%`);
              el.style.setProperty('--bs-spot-y', `${pos.yPct}%`);
              el.style.setProperty('--bs-spot-opacity', '1');
            }
          : undefined
      }
      onPointerLeave={
        enabled
          ? () => ref.current?.style.setProperty('--bs-spot-opacity', '0')
          : undefined
      }
    >
      {children}
    </div>
  );
};

/**
 * Subtle scroll parallax for decorative layers (aurora orbs, hero
 * art). Depth capped at 16px by the logic layer; static when gated.
 */
export const ParallaxLayer: React.FC<{
  children: React.ReactNode;
  className?: string;
  depth?: number;
}> = ({ children, className = '', depth = 12 }) => {
  const enabled = usePremiumEffectsEnabled();
  const ref = useRef<HTMLDivElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start']
  });
  const rawY = useTransform(scrollYProgress, (progress) =>
    enabled ? parallaxOffset(progress, depth) : 0
  );
  const y = useSpring(rawY, { stiffness: 120, damping: 28, mass: 0.8 });

  return (
    <motion.div
      ref={ref}
      data-premium-parallax={enabled ? 'on' : 'off'}
      className={className}
      style={{ y }}
    >
      {children}
    </motion.div>
  );
};

/**
 * Aurora gradient backdrop: two slow-drifting teal/amber glows for
 * hero surfaces. Purely decorative (aria-hidden, pointer-events
 * none, overflow clipped by the parent), stilled by reduced motion
 * and inside bs-exam-quiet via CSS.
 */
export const AuroraBackdrop: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span aria-hidden="true" className={`bs-aurora ${className}`}>
    <span className="bs-aurora-orb bs-aurora-orb--teal" />
    <span className="bs-aurora-orb bs-aurora-orb--amber" />
  </span>
);
