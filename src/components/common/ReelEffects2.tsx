import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Loader2, Sparkles, Trash2 } from 'lucide-react';
import { usePremiumEffectsEnabled } from './PremiumEffects';
import {
  comparisonDelta,
  cursorFollowStep,
  easingPath,
  flipTransform,
  flowNodePositions,
  kineticActiveWord,
  REEL_EASINGS,
  ringDash,
  segmentFills,
  slidingTabIndicator,
  sparkleParticles,
  stepStates,
  submitMorphLayout,
  swipeDeleteDecision,
  swipeRevealWidth,
  type SubmitMorphState
} from './reelEffects2Logic';

/**
 * 8-reel effects layer: segmented progress, numbered step cards,
 * kinetic captions, easing graph, submit morph check, sliding tab,
 * swipe delete, 3D flip, comparison panels, floating glass cards,
 * flow diagram, progress rings, sparkle burst, cursor follower.
 * Decoration only — usePremiumEffectsEnabled gates animation off
 * for reduced motion (OS/in-app), touch, and active exams; the
 * information itself always renders. bs-exam-quiet CSS stills the
 * rest inside timed rooms.
 */

/** Segmented progress bar (story-style segments, partial fill). */
export const SegmentedProgress: React.FC<{
  value: number;
  max: number;
  segments?: number;
  label?: string;
  className?: string;
}> = ({ value, max, segments = 10, label, className = '' }) => {
  const enabled = usePremiumEffectsEnabled();
  const fills = segmentFills(value, max, segments);
  return (
    <div className={className} role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)} aria-label={label}>
      <div className="flex gap-1" aria-hidden="true">
        {fills.map((fill, i) => (
          <span key={i} className="bs-segment-track">
            <span
              className="bs-segment-fill"
              style={{
                transform: `scaleX(${fill})`,
                transitionDelay: enabled ? `${i * 45}ms` : '0ms'
              }}
            />
          </span>
        ))}
      </div>
      {label ? <p className="mt-1.5 text-[11px] font-medium opacity-80">{label}</p> : null}
    </div>
  );
};

/** Numbered step cards with done/active/upcoming states + connector. */
export const NumberedStepCards: React.FC<{
  steps: Array<{ title: string; description: string }>;
  activeIndex?: number;
  className?: string;
}> = ({ steps, activeIndex = 0, className = '' }) => {
  const states = stepStates(steps.length, activeIndex);
  return (
    <ol className={`bs-step-cards ${className}`}>
      {steps.map((step, i) => (
        <li key={step.title} className={`bs-step-card bs-step-card--${states[i]}`}>
          <span className="bs-step-number" aria-hidden="true">
            {states[i] === 'done' ? <Check className="w-4 h-4" /> : String(i + 1).padStart(2, '0')}
          </span>
          <span className="min-w-0">
            <span className="block font-display text-base font-bold">{step.title}</span>
            <span className="mt-1 block text-sm leading-relaxed opacity-80">{step.description}</span>
          </span>
          <span className="sr-only">{states[i] === 'done' ? 'completed' : states[i] === 'active' ? 'current step' : 'upcoming'}</span>
        </li>
      ))}
    </ol>
  );
};

/**
 * Kinetic captions: words highlight in sequence while `playing`;
 * ratio is driven by the caller (audio progress) or auto-advances
 * over durationMs for demos. Static full text when gated off.
 */
export const KineticCaption: React.FC<{
  text: string;
  ratio?: number;
  playing?: boolean;
  durationMs?: number;
  className?: string;
}> = ({ text, ratio, playing = false, durationMs = 3200, className = '' }) => {
  const enabled = usePremiumEffectsEnabled();
  const words = useMemo(() => text.split(/\s+/).filter(Boolean), [text]);
  const [autoRatio, setAutoRatio] = useState(0);
  useEffect(() => {
    if (!playing || !enabled || ratio !== undefined) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const r = Math.min(1, (now - start) / Math.max(400, durationMs));
      setAutoRatio(r);
      if (r < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, enabled, ratio, durationMs]);
  const active = enabled ? kineticActiveWord(words.length, ratio ?? autoRatio) : -1;
  return (
    <p className={`bs-kinetic-caption ${className}`} aria-label={text}>
      {words.map((word, i) => (
        <span
          key={`${word}-${i}`}
          aria-hidden="true"
          className={`bs-kinetic-word${i === active ? ' is-active' : ''}${active >= 0 && i < active ? ' is-past' : ''}`}
        >
          {word}{' '}
        </span>
      ))}
    </p>
  );
};

/** Easing graph: the site's real cubic-bezier curves, selectable. */
export const EasingGraph: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [selected, setSelected] = useState<(typeof REEL_EASINGS)[number]['id']>('editorial');
  const current = REEL_EASINGS.find((e) => e.id === selected) ?? REEL_EASINGS[0];
  return (
    <div className={`bs-easing-graph ${className}`}>
      <svg viewBox="0 0 100 100" className="h-28 w-full" role="img" aria-label={`${current.label} easing curve`}>
        <path d="M0,100 L100,0" className="bs-easing-diagonal" fill="none" />
        {REEL_EASINGS.map((easing) => (
          <path
            key={easing.id}
            d={easingPath(easing.bezier[0], easing.bezier[1], easing.bezier[2], easing.bezier[3])}
            fill="none"
            className={easing.id === selected ? 'bs-easing-curve is-active' : 'bs-easing-curve'}
          />
        ))}
        <circle cx={current.bezier[0] * 100} cy={100 - current.bezier[1] * 100} r="2.4" className="bs-easing-handle" />
        <circle cx={current.bezier[2] * 100} cy={100 - current.bezier[3] * 100} r="2.4" className="bs-easing-handle" />
      </svg>
      <div className="mt-2 flex gap-1.5" role="tablist" aria-label="Easing curve">
        {REEL_EASINGS.map((easing) => (
          <button
            key={easing.id}
            type="button"
            role="tab"
            aria-selected={easing.id === selected}
            onClick={() => setSelected(easing.id)}
            className={`bs-easing-tab${easing.id === selected ? ' is-active' : ''}`}
          >
            {easing.label}
          </button>
        ))}
      </div>
    </div>
  );
};

/** Submit button that morphs narrower → spinner → drawn check. */
export const SubmitMorphButton: React.FC<{
  state: SubmitMorphState;
  label: string;
  doneLabel?: string;
  onClick?: () => void;
  disabled?: boolean;
  type?: 'button' | 'submit';
  className?: string;
}> = ({ state, label, doneLabel = 'Done', onClick, disabled, type = 'button', className = '' }) => {
  const enabled = usePremiumEffectsEnabled();
  const layout = submitMorphLayout(state);
  return (
    <motion.button
      type={type}
      onClick={onClick}
      disabled={disabled || state === 'busy'}
      aria-live="polite"
      data-submit-state={state}
      className={`bs-submit-morph ${className}`}
      animate={enabled ? { scaleX: layout.widthScale } : { scaleX: 1 }}
      transition={{ type: 'spring', stiffness: 320, damping: 24 }}
    >
      {layout.showSpinner ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : layout.showCheck ? (
        <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
          <path d="M4 12.5 L9.5 18 L20 6.5" fill="none" className="bs-submit-check" />
        </svg>
      ) : null}
      <span>{state === 'done' ? doneLabel : label}</span>
    </motion.button>
  );
};

/** Sliding tab bar: indicator glides under the active tab. */
export const SlidingTabs: React.FC<{
  tabs: string[];
  activeIndex: number;
  onSelect: (index: number) => void;
  label: string;
  idPrefix?: string;
  className?: string;
}> = ({ tabs, activeIndex, onSelect, label, idPrefix, className = '' }) => {
  const indicator = slidingTabIndicator(tabs.length, activeIndex);
  return (
    <div className={`bs-sliding-tabs ${className}`} role="tablist" aria-label={label}>
      <span
        aria-hidden="true"
        className="bs-sliding-tab-indicator"
        style={{ left: `${indicator.leftPct}%`, width: `${indicator.widthPct}%` }}
      />
      {tabs.map((tab, i) => (
        <button
          key={tab}
          type="button"
          role="tab"
          id={idPrefix ? `${idPrefix}-${tab.toLowerCase()}` : undefined}
          aria-selected={i === activeIndex}
          aria-controls={idPrefix ? `${idPrefix.replace('-tab', '-panel')}-${tab.toLowerCase()}` : undefined}
          onClick={() => onSelect(i)}
          className={`bs-sliding-tab${i === activeIndex ? ' is-active' : ''}`}
        >
          {tab}
        </button>
      ))}
    </div>
  );
};

/**
 * Swipe-to-delete row: drag left reveals the delete action;
 * commit past threshold/flick, otherwise springs back. A real
 * button remains for keyboard/screen-reader users.
 */
export const SwipeDeleteRow: React.FC<{
  children: React.ReactNode;
  onDelete: () => void;
  deleteLabel: string;
  className?: string;
}> = ({ children, onDelete, deleteLabel, className = '' }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [offset, setOffset] = useState(0);
  const drag = useRef<{ startX: number; lastX: number; lastT: number; velocity: number } | null>(null);
  const reveal = swipeRevealWidth(offset, ref.current?.clientWidth ?? 320);
  const finish = () => {
    const width = ref.current?.clientWidth ?? 320;
    const decision = swipeDeleteDecision(offset, drag.current?.velocity ?? 0, width);
    drag.current = null;
    setOffset(0);
    if (decision === 'delete') onDelete();
  };
  return (
    <div ref={ref} className={`bs-swipe-row ${className}`}>
      <div className="bs-swipe-delete" style={{ width: Math.max(reveal, 0) }} aria-hidden={reveal < 8}>
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </div>
      <div
        className="bs-swipe-content"
        style={{ transform: `translateX(${offset}px)`, transition: drag.current ? 'none' : 'transform .32s cubic-bezier(.22,1,.36,1)' }}
        onPointerDown={(event) => {
          drag.current = { startX: event.clientX, lastX: event.clientX, lastT: performance.now(), velocity: 0 };
        }}
        onPointerMove={(event) => {
          const d = drag.current;
          if (!d) return;
          const now = performance.now();
          d.velocity = (event.clientX - d.lastX) / Math.max(1, now - d.lastT);
          d.lastX = event.clientX;
          d.lastT = now;
          setOffset(Math.min(0, event.clientX - d.startX));
        }}
        onPointerUp={finish}
        onPointerCancel={() => {
          drag.current = null;
          setOffset(0);
        }}
      >
        {children}
      </div>
      <button type="button" onClick={onDelete} aria-label={deleteLabel} className="bs-swipe-delete-btn">
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
};

/** 3D flip card (perspective scene, preserve-3d, backface hidden). */
export const FlipCard3D: React.FC<{
  front: React.ReactNode;
  back: React.ReactNode;
  flipped: boolean;
  onFlip?: () => void;
  label: string;
  className?: string;
}> = ({ front, back, flipped, onFlip, label, className = '' }) => {
  const enabled = usePremiumEffectsEnabled();
  const { rotateY, frontVisible } = flipTransform(flipped);
  return (
    <button
      type="button"
      onClick={onFlip}
      aria-label={label}
      aria-pressed={flipped}
      className={`bs-flip3d-scene ${className}`}
    >
      <span
        className="bs-flip3d-inner"
        style={{
          transform: `rotateY(${rotateY}deg)`,
          transition: enabled ? 'transform .62s cubic-bezier(.22,1,.36,1)' : 'none'
        }}
      >
        <span className="bs-flip3d-face" aria-hidden={!frontVisible}>{front}</span>
        <span className="bs-flip3d-face bs-flip3d-face--back" aria-hidden={frontVisible}>{back}</span>
      </span>
    </button>
  );
};

/** Comparison panels: two values, honest delta, leader glow (tie = none). */
export const ComparisonPanels: React.FC<{
  left: { label: string; value: number; display: string };
  right: { label: string; value: number; display: string };
  className?: string;
}> = ({ left, right, className = '' }) => {
  const { delta, leader } = comparisonDelta(left.value, right.value);
  const panel = (side: 'left' | 'right', data: typeof left) => (
    <div className={`bs-compare-panel${leader === side ? ' is-leader' : ''}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wide opacity-70">{data.label}</p>
      <p className="mt-1 font-display text-2xl font-bold tabular-nums">{data.display}</p>
    </div>
  );
  return (
    <div className={`bs-compare ${className}`}>
      {panel('left', left)}
      <div className="bs-compare-delta" aria-label={leader === 'tie' ? 'Equal' : `${leader === 'right' ? right.label : left.label} ahead by ${Math.abs(delta)}`}>
        {leader === 'tie' ? '=' : `${delta > 0 ? '+' : ''}${delta}`}
      </div>
      {panel('right', right)}
    </div>
  );
};

/** Floating glass card: frosted panel, gentle float (gated). */
export const FloatingGlassCard: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => {
  const enabled = usePremiumEffectsEnabled();
  return (
    <div data-floating-glass={enabled ? 'on' : 'off'} className={`bs-glass-card${enabled ? ' bs-glass-card--floating' : ''} ${className}`}>
      {children}
    </div>
  );
};

/** Flow diagram: nodes on an S-curve with a drawn connector path. */
export const FlowDiagram: React.FC<{
  nodes: string[];
  activeIndex?: number;
  className?: string;
}> = ({ nodes, activeIndex = 0, className = '' }) => {
  const positions = flowNodePositions(nodes.length);
  const path = positions.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.xPct},${p.yPct}`).join(' ');
  const states = stepStates(nodes.length, activeIndex);
  return (
    <div className={`bs-flow ${className}`} role="list" aria-label="Progress flow">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="bs-flow-line" aria-hidden="true">
        <path d={path} fill="none" className="bs-flow-path" />
      </svg>
      {nodes.map((node, i) => (
        <span
          key={node}
          role="listitem"
          className={`bs-flow-node bs-flow-node--${states[i]}`}
          style={{ left: `${positions[i].xPct}%`, top: `${positions[i].yPct}%` }}
        >
          <span className="bs-flow-dot" aria-hidden="true">{states[i] === 'done' ? <Check className="h-3 w-3" /> : i + 1}</span>
          <span className="bs-flow-label">{node}</span>
        </span>
      ))}
    </div>
  );
};

/** Progress ring with centre label. */
export const ProgressRing: React.FC<{
  value: number;
  max: number;
  size?: number;
  label: string;
  sublabel?: string;
  className?: string;
}> = ({ value, max, size = 84, label, sublabel, className = '' }) => {
  const enabled = usePremiumEffectsEnabled();
  const radius = 34;
  const { circumference, dashOffset } = ringDash(value, max, radius);
  return (
    <div className={`bs-progress-ring ${className}`} role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)} aria-label={label} style={{ width: size, height: size }}>
      <svg viewBox="0 0 84 84" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="42" cy="42" r={radius} className="bs-ring-track" fill="none" />
        <circle
          cx="42"
          cy="42"
          r={radius}
          fill="none"
          className="bs-ring-fill"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: enabled ? 'stroke-dashoffset .8s cubic-bezier(.22,1,.36,1)' : 'none' }}
        />
      </svg>
      <span className="bs-ring-centre">
        <span className="font-display text-base font-bold tabular-nums">{label}</span>
        {sublabel ? <span className="text-[10px] opacity-75">{sublabel}</span> : null}
      </span>
    </div>
  );
};

/** Sparkle burst: seeded particles radiating once when `active`. */
export const SparkleBurst: React.FC<{ active: boolean; seed?: number; className?: string }> = ({
  active,
  seed = 7,
  className = ''
}) => {
  const enabled = usePremiumEffectsEnabled();
  const particles = useMemo(() => sparkleParticles(seed, 12), [seed]);
  if (!active || !enabled) return null;
  return (
    <span className={`bs-sparkle-burst ${className}`} aria-hidden="true">
      <Sparkles className="bs-sparkle-core" />
      {particles.map((p, i) => (
        <span
          key={i}
          className="bs-sparkle-particle"
          style={
            {
              '--bs-sparkle-x': `${Math.cos((p.angleDeg * Math.PI) / 180) * p.distance}px`,
              '--bs-sparkle-y': `${Math.sin((p.angleDeg * Math.PI) / 180) * p.distance}px`,
              width: p.size,
              height: p.size,
              animationDelay: `${p.delayMs}ms`
            } as React.CSSProperties
          }
        />
      ))}
    </span>
  );
};

/**
 * Cursor follower: soft trailing ring, fine pointers only, never
 * replaces the real cursor, pointer-events none, exam/reduced off.
 */
export const CursorFollower: React.FC = () => {
  const enabled = usePremiumEffectsEnabled();
  const ref = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let pos = { x: -100, y: -100 };
    let target = { x: -100, y: -100 };
    let raf = 0;
    const onMove = (event: PointerEvent) => {
      target = { x: event.clientX, y: event.clientY };
    };
    const tick = () => {
      pos = cursorFollowStep(pos, target);
      if (ref.current) {
        ref.current.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0) translate(-50%, -50%)`;
      }
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    raf = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(raf);
    };
  }, [enabled]);
  if (!enabled) return null;
  return <span ref={ref} aria-hidden="true" className="bs-cursor-follower" />;
};
