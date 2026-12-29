import React, { useEffect, useRef, useState } from 'react';
import { BARNABY_AUDIO_RMS_EVENT, type BarnabyAudioRmsDetail } from '../../utils/barnabyAudioEvents';
import { clampLevel, fiveBarScales, pushLevelSample, sampleDue } from '../../utils/waveformLevel';

export interface AudioPlaybackWaveformProps {
  isPlaying: boolean;
  isLoading?: boolean;
  height?: number;
  barCount?: number;
  variant?: 'bars' | 'wave' | 'compact' | 'glow' | 'five';
  color?: string; // Tailwind color class or hex
  label?: string;
  showLabel?: boolean;
  className?: string;
  /** Real measured level 0..1 (e.g. from an analyser). When provided,
   *  a true level meter renders; when absent no level is claimed —
   *  the bars are a playback-activity indicator, not a measurement. */
  level?: number;
}


/**
 * 5-bar meter from real measured amplitude only. Subscribes to the
 * decoded-RMS envelope events audioService emits for line/dialogue
 * playback (and short file playback); the envelope is detached from
 * the output graph, so metering can never silence or reroute audio.
 * No signal (e.g. a long studio section file, which is not decoded)
 * means bars rest at the floor — no simulated dancing.
 */
const FiveBarWaveform: React.FC<AudioPlaybackWaveformProps> = ({
  isPlaying,
  isLoading = false,
  height = 28,
  label,
  showLabel = false,
  className = '',
  level
}) => {
  const [history, setHistory] = useState<number[]>([]);
  const [latest, setLatest] = useState(0);
  const [hasSignal, setHasSignal] = useState(false);
  const lastSampleRef = useRef(0);
  const levelRef = useRef(level);
  levelRef.current = level;

  useEffect(() => {
    if (!isPlaying) {
      setHistory([]);
      setLatest(0);
      setHasSignal(false);
      return;
    }
    const onRms = (event: Event) => {
      const detail = (event as CustomEvent<BarnabyAudioRmsDetail>).detail;
      if (!detail?.active) return;
      const measured = clampLevel(
        typeof levelRef.current === 'number' ? levelRef.current : detail.rms
      );
      setLatest(measured);
      if (measured > 0) setHasSignal(true);
      const now = performance.now();
      if (sampleDue(lastSampleRef.current, now)) {
        lastSampleRef.current = now;
        setHistory((prev) => pushLevelSample(prev, measured));
      }
    };
    window.addEventListener(BARNABY_AUDIO_RMS_EVENT, onRms);
    return () => window.removeEventListener(BARNABY_AUDIO_RMS_EVENT, onRms);
  }, [isPlaying]);

  const scales = fiveBarScales(isPlaying ? history : []);
  return (
    <div className={`inline-flex items-center gap-2 select-none ${className}`}>
      <span
        role="meter"
        aria-label={hasSignal ? 'Audio level' : 'Audio level unavailable for this recording'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={hasSignal ? Math.round(latest * 100) : 0}
        data-testid="five-bar-waveform"
        data-has-signal={hasSignal ? 'true' : 'false'}
        className={`inline-flex items-center justify-center gap-[3px] overflow-hidden bs-rounded-control px-2.5 border border-slate-200/50 dark:border-slate-700/50 bg-slate-900/5 dark:bg-slate-800/40 ${isLoading ? 'animate-pulse motion-reduce:animate-none' : ''}`}
        style={{ height }}
      >
        {scales.map((scale, i) => (
          <span
            key={i}
            aria-hidden="true"
            className={`w-[3px] rounded-full origin-center transition-transform duration-100 ease-out motion-reduce:transition-none ${
              isPlaying && hasSignal
                ? 'bs-waveform-bar bs-waveform-bar--playing'
                : 'bg-slate-400 dark:bg-slate-500'
            }`}
            style={{ height: Math.max(8, height - 10), transform: `scaleY(${scale})` }}
          />
        ))}
      </span>
      {showLabel && (
        <span className="text-xs font-mono font-bold tracking-tight text-slate-500 dark:text-slate-400">
          {label || (isLoading ? 'Buffering…' : isPlaying ? 'Playing' : 'Ready')}
        </span>
      )}
    </div>
  );
};

/**
 * AudioPlaybackWaveform - Studio-grade Frequency Waveform Animation
 * Provides clear, immediate visual feedback that audio is processing, buffering, or actively playing.
 */
const CanvasWaveform: React.FC<AudioPlaybackWaveformProps> = ({
  isPlaying,
  isLoading = false,
  height = 32,
  barCount = 20,
  variant = 'bars',
  color = '#1F8A70',
  label,
  showLabel = false,
  className = '',
  level
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const barHeightsRef = useRef<number[]>([]);
  const targetHeightsRef = useRef<number[]>([]);
  const phaseRef = useRef<number>(0);

  // Initialize bar heights
  useEffect(() => {
    const count = variant === 'compact' ? 8 : barCount;
    barHeightsRef.current = new Array(count).fill(2);
    targetHeightsRef.current = new Array(count).fill(2);
  }, [barCount, variant]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let isRunning = true;
    const count = variant === 'compact' ? 8 : barCount;
    const reduceMotion =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ||
        document.documentElement.classList.contains('bandsprint-reduce-motion') ||
        document.body.classList.contains('bandsprint-reduce-motion'));

    // Render loop
    const render = () => {
      if (!isRunning) return;

      const width = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, width, h);

      phaseRef.current += isPlaying ? 0.08 : isLoading ? 0.04 : 0.01;
      const phase = phaseRef.current;

      // Update target heights based on simulated vocal frequency bands
      if (isPlaying) {
        for (let i = 0; i < count; i++) {
          const normIdx = i / count;
          // Human vocal formant simulation (peaks in mid-range 300Hz-2500Hz)
          const formantEnvelope = Math.sin(normIdx * Math.PI);
          const wave1 = Math.sin(phase * 2.2 + i * 0.45);
          const wave2 = Math.cos(phase * 1.5 - i * 0.3);
          const wave3 = Math.sin(phase * 3.7 + i * 0.8);
          
          const energy = Math.abs((wave1 * 0.5 + wave2 * 0.35 + wave3 * 0.15) * formantEnvelope);
          // Scale between 4px and (h - 2)px
          targetHeightsRef.current[i] = Math.max(4, energy * (h - 4));
        }
      } else if (isLoading) {
        // Scanning pulse wave indicating audio generation/processing
        for (let i = 0; i < count; i++) {
          const pulse = Math.sin(phase * 3 - i * 0.4);
          const energy = Math.max(0, pulse);
          targetHeightsRef.current[i] = Math.max(3, energy * (h * 0.7));
        }
      } else {
        // Resting baseline
        for (let i = 0; i < count; i++) {
          targetHeightsRef.current[i] = 3;
        }
      }

      // Smooth interpolation (lerp) for organic vocal fluid movement
      const lerpSpeed = reduceMotion ? 1 : isPlaying ? 0.22 : 0.12;
      for (let i = 0; i < count; i++) {
        const cur = barHeightsRef.current[i] || 3;
        const target = targetHeightsRef.current[i] || 3;
        barHeightsRef.current[i] = cur + (target - cur) * lerpSpeed;
      }

      // Draw Waveform or Bars
      if (variant === 'wave') {
        // Continuous harmonic spline curve
        ctx.beginPath();
        const step = width / (count - 1);
        ctx.moveTo(0, h / 2);

        for (let i = 0; i < count; i++) {
          const x = i * step;
          const barH = barHeightsRef.current[i];
          const y = (h / 2) + (i % 2 === 0 ? barH * 0.5 : -barH * 0.5);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        ctx.strokeStyle = isPlaying ? '#1F8A70' : isLoading ? '#F4A62A' : '#94A3B8';
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      } else {
        // Multi-band frequency bars
        const totalGap = (count - 1) * 2.5;
        const barWidth = Math.max(2, (width - totalGap) / count);

        for (let i = 0; i < count; i++) {
          const x = i * (barWidth + 2.5);
          const barH = Math.max(2, barHeightsRef.current[i]);
          const y = (h - barH) / 2;

          // Brand gradient: mint peak → emerald → pine base, with a
          // soft glow while playing (premium layer; shadow is
          // skipped under reduced motion, where the frame is static).
          const grad = ctx.createLinearGradient(0, y, 0, y + barH);
          if (isPlaying) {
            grad.addColorStop(0, '#6EE7B7'); // Mint peak
            grad.addColorStop(0.5, '#1F8A70'); // Emerald mid
            grad.addColorStop(1, '#0F4C45'); // Pine base
          } else if (isLoading) {
            grad.addColorStop(0, '#FDE68A'); // Pale amber peak
            grad.addColorStop(1, '#D97706'); // Warm gold
          } else {
            grad.addColorStop(0, '#CBD5E1'); // Slate idle
            grad.addColorStop(1, '#94A3B8');
          }

          ctx.fillStyle = grad;
          ctx.shadowColor = isPlaying && !reduceMotion ? 'rgba(31, 138, 112, 0.55)' : 'transparent';
          ctx.shadowBlur = isPlaying && !reduceMotion ? 6 : 0;
          // Rounded rect
          const radius = Math.min(barWidth / 2, 2);
          ctx.beginPath();
          ctx.roundRect(x, y, barWidth, barH, radius);
          ctx.fill();
        }
      }

      // Reduced motion: one static frame, no loop. Hidden tab: pause
      // the loop (visibilitychange below restarts it) — no CPU burn
      // animating bars nobody can see.
      if (!reduceMotion && !document.hidden) {
        animFrameRef.current = requestAnimationFrame(render);
      }
    };

    const onVisibility = () => {
      if (!document.hidden && isRunning && !reduceMotion) render();
    };
    document.addEventListener('visibilitychange', onVisibility);
    render();

    return () => {
      isRunning = false;
      document.removeEventListener('visibilitychange', onVisibility);
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, [isPlaying, isLoading, barCount, variant]);

  return (
    <div className={`inline-flex items-center gap-2 select-none ${className}`}>
      <div
        className="relative flex items-center justify-center overflow-hidden rounded-lg px-1.5 py-0.5 bg-slate-900/5 dark:bg-slate-800/40 border border-slate-200/50 dark:border-slate-700/50"
        style={{ height }}
      >
        <canvas
          aria-hidden="true"
          ref={canvasRef}
          width={variant === 'compact' ? 56 : variant === 'bars' ? 120 : 160}
          height={height - 4}
          className="block"
        />

        {/* Glowing aura overlay when playing */}
        {isPlaying && (
          <div className="absolute inset-0 pointer-events-none bg-emerald-500/10 dark:bg-emerald-400/10 blur-sm rounded-lg" />
        )}
      </div>

      {typeof level === 'number' && Number.isFinite(level) && (
        <span
          role="meter"
          aria-label="Audio level"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(Math.max(0, Math.min(1, level)) * 100)}
          className="relative block w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"
        >
          <span
            className="absolute inset-y-0 left-0 rounded-full bg-[#0F4C45] dark:bg-[#7CD4C4] transition-[width] duration-75 motion-reduce:transition-none"
            style={{ width: `${Math.max(0, Math.min(1, level)) * 100}%` }}
          />
        </span>
      )}

      {showLabel && (
        <div className="flex items-center gap-1.5 text-xs font-mono font-bold tracking-tight">
          {isLoading ? (
            <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" />
              <span>{label || 'Processing Audio...'}</span>
            </span>
          ) : isPlaying ? (
            <span className="text-blue-600 dark:text-cyan-400 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>{label || 'Live Audio Processing'}</span>
            </span>
          ) : (
            <span className="text-slate-400 font-normal">
              <span>{label || 'Ready'}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
};

/** variant='five' is the real-amplitude meter; other variants are the
 *  legacy canvas activity indicator (kept for existing callers). */
export const AudioPlaybackWaveform: React.FC<AudioPlaybackWaveformProps> = (props) =>
  props.variant === 'five' ? <FiveBarWaveform {...props} /> : <CanvasWaveform {...props} />;
