import React from 'react';
import { Check, Flag, Gauge, ShieldCheck } from 'lucide-react';
import { REWARD_AMBER, type Journey, type JourneyStation } from '../../utils/creativeBundle';
import { BarnabyAvatar } from '../common/BarnabyAvatar';
import { CARD_CLASS, PINE, clampPct, usePrefersReducedMotion } from './shared';

export interface BandJourneyMapProps {
  journey: Journey;
  compact?: boolean;
  /** Where the no-evidence diagnostic CTA goes (or use onNavigate). */
  diagnosticHref?: string;
  onNavigate?: (href: string) => void;
  className?: string;
}

const TICKS = [5.5, 6.0, 6.5, 7.0, 7.5, 8.0];
const bandToPct = (band: number) => clampPct(((band - 5.5) / 2.5) * 100);

function StationChip({ station }: { station: JourneyStation }) {
  const { label, bangla, band, state } = station;
  const styles: Record<JourneyStation['state'], string> = {
    done: 'border-[#0F4C45]/30 dark:border-emerald-500/40 bg-[#0F4C45]/5 dark:bg-emerald-500/10 text-[#0F4C45] dark:text-emerald-300',
    current:
      'border-[#0F4C45] dark:border-emerald-400 bg-white dark:bg-slate-900 text-[#0F4C45] dark:text-emerald-300 ring-1 ring-[#0F4C45]/30 dark:ring-emerald-400/30',
    ahead:
      'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 text-slate-600 dark:text-slate-300',
    unknown:
      'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 text-slate-400 dark:text-slate-500'
  };
  return (
    <li
      className={`inline-flex items-center gap-1.5 px-2.5 min-h-[28px] rounded-full border text-xs font-bold ${styles[state]}`}
      aria-label={`${label}${band !== null ? ` band ${band.toFixed(1)}` : ''}, ${state}`}
    >
      {state === 'done' && (
        <span
          className="inline-flex items-center justify-center w-4 h-4 rounded-full text-[#3A2703]"
          style={{ backgroundColor: REWARD_AMBER }}
          aria-hidden="true"
        >
          <Check className="w-3 h-3" strokeWidth={3.5} />
        </span>
      )}
      <span>{label}</span>
      <span lang="bn" className="font-semibold opacity-75">
        {bangla}
      </span>
      {band !== null ? (
        <span className="tabular-nums font-black">{band.toFixed(1)}</span>
      ) : state === 'current' ? (
        <span className="font-black">now</span>
      ) : null}
    </li>
  );
}

/**
 * Band Journey Map — Sprint Track from Band 5.5 to 8.0.
 * Pine emerald is the track/progress; amber is reward-only (Barnaby
 * marker ring, target flag, done stations). Barnaby rides ABOVE the
 * track and all labels sit below it, so the marker never occludes
 * text. With no evidence (positionPct null) Barnaby waits at the
 * start gate — no invented position.
 */
export const BandJourneyMap: React.FC<BandJourneyMapProps> = ({
  journey,
  compact = false,
  diagnosticHref = '#diagnostic',
  onNavigate,
  className
}) => {
  const reducedMotion = usePrefersReducedMotion();
  const { positionPct, targetPct, targetBand, currentBand, evidence, stations, label, nextStep } = journey;
  const hasEvidence = positionPct !== null && evidence !== 'none';
  const pos = hasEvidence ? clampPct(positionPct) : 0;
  const tgt = clampPct(targetPct);
  const markerLeft = `clamp(20px, ${pos}%, calc(100% - 20px))`;
  const flagLeft = `clamp(14px, ${tgt}%, calc(100% - 14px))`;

  return (
    <section className={`${CARD_CLASS} ${className ?? ''}`} aria-label="Band journey map">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">Band journey</h3>
        {hasEvidence ? (
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-black ${
              evidence === 'mock-proven'
                ? 'bg-[#0F4C45] text-white'
                : 'bg-[#0F4C45]/10 dark:bg-emerald-500/15 text-[#0F4C45] dark:text-emerald-300'
            }`}
          >
            {evidence === 'mock-proven' ? (
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Gauge className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {label}
            {currentBand !== null && <span className="tabular-nums">· Band {currentBand.toFixed(1)}</span>}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-black">
            Not assessed yet
          </span>
        )}
      </div>

      {/* Track: marker + flag above, labels below — nothing occluded. */}
      <div className={`relative mx-1 ${compact ? 'mt-2' : 'mt-3'}`}>
        <div className="relative h-12" aria-hidden="true">
          <div
            className={`absolute bottom-0 -translate-x-1/2 flex flex-col items-center ${
              reducedMotion ? '' : 'transition-[left] duration-700 ease-out'
            }`}
            style={{ left: markerLeft }}
          >
            <div className="rounded-full p-[2px]" style={{ backgroundColor: REWARD_AMBER }}>
              <BarnabyAvatar
                state={hasEvidence ? 'encouraging' : 'idle'}
                size={compact ? 'xs' : 'sm'}
                framed="circle"
                paused={reducedMotion}
              />
            </div>
            <div
              className="w-0 h-0 border-l-[5px] border-r-[5px] border-t-[6px] border-l-transparent border-r-transparent"
              style={{ borderTopColor: REWARD_AMBER }}
            />
          </div>
          <div className="absolute bottom-0 -translate-x-1/2 flex flex-col items-center" style={{ left: flagLeft }}>
            <Flag className="w-5 h-5" style={{ color: REWARD_AMBER, fill: REWARD_AMBER }} aria-hidden="true" />
            <div className="w-[2px] h-3 bg-slate-300 dark:bg-slate-600" />
          </div>
        </div>

        <div
          className="relative h-3 rounded-full bg-slate-200 dark:bg-slate-800"
          role="progressbar"
          aria-valuemin={5.5}
          aria-valuemax={8}
          aria-valuenow={hasEvidence && currentBand !== null ? currentBand : undefined}
          aria-label={
            hasEvidence
              ? `Current band ${currentBand?.toFixed(1)} on the road to Band ${targetBand.toFixed(1)}`
              : 'Not assessed yet — Barnaby is at the start gate'
          }
        >
          <div
            className={`absolute inset-y-0 left-0 rounded-full ${
              reducedMotion ? '' : 'transition-[width] duration-700 ease-out'
            }`}
            style={{ width: `${pos}%`, backgroundColor: PINE }}
          />
          {TICKS.map((tick) => (
            <span
              key={tick}
              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600"
              style={{ left: `${bandToPct(tick)}%` }}
              aria-hidden="true"
            />
          ))}
          <span
            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-[3px] bg-white dark:bg-slate-900"
            style={{ left: `${tgt}%`, borderColor: REWARD_AMBER }}
            aria-hidden="true"
          />
        </div>

        <div className="relative h-5 mt-1" aria-hidden="true">
          {TICKS.map((tick, i) => (
            <span
              key={tick}
              className={`absolute -translate-x-1/2 text-[10px] font-bold text-slate-400 dark:text-slate-500 tabular-nums ${
                i % 2 === 1 ? 'hidden min-[420px]:block' : ''
              }`}
              style={{ left: `clamp(14px, ${bandToPct(tick)}%, calc(100% - 14px))` }}
            >
              {tick.toFixed(1)}
            </span>
          ))}
          <span
            className="absolute right-0 text-[10px] font-black tabular-nums"
            style={{ color: '#9B6314' }}
          >
            Target {targetBand.toFixed(1)}
          </span>
        </div>
      </div>

      {stations.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 mt-2" aria-label="Skill stations">
          {stations.map((s) => (
            <StationChip key={s.id} station={s} />
          ))}
        </ul>
      )}

      {!hasEvidence ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-snug flex-1 min-w-[200px]">
            Barnaby is at the start gate. {nextStep}
          </p>
          {onNavigate ? (
            <button
              type="button"
              onClick={() => onNavigate(diagnosticHref)}
              className="inline-flex items-center min-h-[44px] px-5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3A34] text-white text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] focus-visible:ring-offset-2 dark:focus-visible:ring-emerald-400"
            >
              Take the diagnostic
            </button>
          ) : (
            <a
              href={diagnosticHref}
              className="inline-flex items-center min-h-[44px] px-5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3A34] text-white text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] focus-visible:ring-offset-2 dark:focus-visible:ring-emerald-400"
            >
              Take the diagnostic
            </a>
          )}
        </div>
      ) : (
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-snug">
          <span className="font-bold text-[#0F4C45] dark:text-emerald-300">Next: </span>
          {nextStep}
        </p>
      )}
    </section>
  );
};

export default BandJourneyMap;
