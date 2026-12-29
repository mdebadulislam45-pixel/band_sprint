import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Clock3, DownloadCloud, Gauge, WifiOff } from 'lucide-react';
import {
  buildOfflinePackSnapshot,
  buildSprintPlan,
  cacheOfflinePackSnapshot,
  deriveSkillReadinessBars,
  isSprintBudget,
  loadOfflinePackSnapshot,
  SPRINT_BUDGETS,
  summarizeOfflinePack,
  type SprintBudgetMinutes
} from '../../utils/dashboardBlueprint';
import type { DiagnosticSkill } from '../../services/diagnosticResultStore';
import type { SmartSkill } from '../../utils/smartDashboard';
import type { CanonicalNextAction } from '../../utils/smartSprintBrief';
import { getMistakes } from '../../utils/vaultStorage';
import { loadSpellingProgress } from '../../utils/spellingProgressStore';
import { soundManager } from '../../utils/audioEffects';

const CARD =
  'rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 sm:p-5 space-y-3';

/** 4-skill readiness vs target — one bar per skill, honest when unassessed. */
export const SkillReadinessBar: React.FC<{
  skillBands: Partial<Record<DiagnosticSkill, number | null>>;
  targetBand: number;
  /** True when targetBand is the 7.5 default, not the learner's choice. */
  targetIsDefault?: boolean;
  onNavigate: (path: string) => void;
}> = ({ skillBands, targetBand, targetIsDefault = false, onNavigate }) => {
  const rows = useMemo(
    () => deriveSkillReadinessBars({ skillBands, targetBand }),
    [skillBands, targetBand]
  );
  return (
    <section data-testid="skill-readiness-bar" className={CARD} aria-label="Four-skill readiness">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-base font-bold text-[#0E1F1E] dark:text-[#EEF3F1] inline-flex items-center gap-1.5">
          <Gauge className="w-4 h-4 text-[#0F4C45] dark:text-[#6EE7B7]" aria-hidden="true" />
          4-Skill Readiness
        </h2>
        <span className="text-[11px] text-[#566664] dark:text-slate-400">
          Gap to {targetIsDefault ? 'default ' : ''}target Band {targetBand.toFixed(1)} · estimated bands from your diagnostic/mocks
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3">
        {rows.map((row) => (
          <button
            key={row.skill}
            type="button"
            data-testid={`readiness-${row.skill}`}
            onClick={() => onNavigate(`/practice/${row.skill}`)}
            className="text-left space-y-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] cursor-pointer min-h-[44px]"
            aria-label={`${row.label}: ${row.band === null ? 'not assessed' : `estimated Band ${row.band.toFixed(1)}, ${row.gap === 0 ? 'at target' : `${(row.gap ?? 0).toFixed(1)} below target`}`}. Practise ${row.label}.`}
          >
            <span className="flex items-baseline justify-between gap-2 text-xs">
              <span className="font-bold text-[#0E1F1E] dark:text-[#EEF3F1] inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: row.color }}
                />
                {row.label}
                {row.isWeakest && (
                  <span className="ml-1.5 text-[10px] font-semibold text-[#9B6314] dark:text-[#F4A62A]">
                    weakest
                  </span>
                )}
              </span>
              <span className="font-mono tabular-nums text-[#566664] dark:text-slate-400">
                {row.band === null
                  ? 'Not assessed'
                  : `est. ${row.band.toFixed(1)} · ${row.gap === 0 ? 'at target' : `${(row.gap ?? 0).toFixed(1)} gap`}`}
              </span>
            </span>
            <span
              className="block w-full h-2 rounded-full bg-[#EEF3F1] dark:bg-[#0B1514] overflow-hidden"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={row.pctOfTarget ?? 0}
              aria-valuetext={row.band === null ? 'Not assessed' : row.gap === 0 ? 'At target' : `${(row.gap ?? 0).toFixed(1)} below target`}
              aria-label={`${row.label} progress toward target`}
            >
              <span
                className="block h-full rounded-full transition-all duration-300"
                style={{
                  width: `${row.pctOfTarget ?? 0}%`,
                  backgroundColor: row.color,
                  opacity: row.isWeakest ? 1 : 0.85
                }}
              />
            </span>
            <span className="block text-[11px] text-[#566664] dark:text-slate-400">
              {row.statusLabel}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
};

export const SPRINT_BUDGET_STORAGE_KEY = 'bandsprint_sprint_budget_v1';

export function loadSprintBudget(dailyGoalMinutes?: number | null): SprintBudgetMinutes {
  const goal =
    typeof dailyGoalMinutes === 'number' && Number.isFinite(dailyGoalMinutes) && dailyGoalMinutes > 0
      ? Math.round(dailyGoalMinutes)
      : 30;
  try {
    const raw = localStorage.getItem(SPRINT_BUDGET_STORAGE_KEY);
    const saved = Number(raw);
    // No saved choice -> the daily goal itself, never a rival default.
    return raw !== null && isSprintBudget(saved) ? saved : goal;
  } catch {
    return goal;
  }
}

export function saveSprintBudget(budget: SprintBudgetMinutes): void {
  try {
    localStorage.setItem(SPRINT_BUDGET_STORAGE_KEY, String(budget));
  } catch {}
}

/** Daily-goal-anchored selector — filters today's sprint candidates. */
export const SprintBudgetSelector: React.FC<{
  dueVaultCount: number;
  dueDailyReviewCount: number;
  weakestSkill: SmartSkill | null;
  weakestLabel?: string | null;
  recommendedTabLabel?: string | null;
  hasBaseline: boolean;
  /** Canonical first move — this plan is what follows it, never a rival first. */
  nextAction?: CanonicalNextAction;
  /** Controlled by Home so the Up Next hero and this plan agree. */
  budget?: SprintBudgetMinutes;
  budgetOptions?: SprintBudgetMinutes[];
  onBudgetChange?: (budget: SprintBudgetMinutes) => void;
  onNavigate: (path: string) => void;
}> = ({
  dueVaultCount,
  dueDailyReviewCount,
  weakestSkill,
  weakestLabel,
  recommendedTabLabel,
  hasBaseline,
  nextAction,
  budget: controlledBudget,
  budgetOptions,
  onBudgetChange,
  onNavigate
}) => {
  const [internalBudget, setInternalBudget] = useState<SprintBudgetMinutes>(loadSprintBudget);
  const budget = controlledBudget ?? internalBudget;
  const plan = useMemo(
    () =>
      buildSprintPlan({
        budget,
        dueVaultCount,
        dueDailyReviewCount,
        weakestSkill,
        weakestLabel,
        recommendedTabLabel,
        hasBaseline
      }),
    [budget, dueVaultCount, dueDailyReviewCount, weakestSkill, weakestLabel, recommendedTabLabel, hasBaseline]
  );
  const choose = (next: SprintBudgetMinutes) => {
    setInternalBudget(next);
    onBudgetChange?.(next);
    soundManager.playBeep(540, 0.03);
    saveSprintBudget(next);
  };
  return (
    <section data-testid="sprint-budget-selector" className={CARD} aria-label="Sprint time budget">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-base font-bold text-[#0E1F1E] dark:text-[#EEF3F1] inline-flex items-center gap-1.5">
          <Clock3 className="w-4 h-4 text-[#0F4C45] dark:text-[#6EE7B7]" aria-hidden="true" />
          How much time do you have?
        </h2>
        <div
          className="inline-flex max-w-full flex-wrap rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 overflow-hidden"
          role="group"
          aria-label="Sprint minutes"
        >
          {(budgetOptions && budgetOptions.length ? budgetOptions : SPRINT_BUDGETS).map((minutes) => (
            <button
              key={minutes}
              type="button"
              data-testid={`sprint-budget-${minutes}`}
              aria-pressed={budget === minutes}
              onClick={() => choose(minutes)}
              className={`min-h-[44px] px-3.5 py-2 text-xs font-bold tabular-nums cursor-pointer transition ${
                budget === minutes
                  ? 'bg-[#0F4C45] text-white'
                  : 'bg-white dark:bg-[#0B1514] text-[#566664] dark:text-slate-300 hover:bg-[#EEF3F1] dark:hover:bg-[#17302C]'
              }`}
            >
              {minutes} min
            </button>
          ))}
        </div>
      </div>
      {nextAction && nextAction.kind !== 'daily-goal' && nextAction.kind !== 'streak' && (
        <p className="text-[11px] font-semibold text-[#0F4C45] dark:text-[#6EE7B7]" data-testid="sprint-plan-first-move">
          First move (Up Next): {nextAction.label} — this sprint plan is what follows.
        </p>
      )}
      <ol className="space-y-1.5" data-testid="sprint-budget-plan">
        {plan.items.map((item, idx) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => onNavigate(item.route)}
              className="w-full min-h-[44px] flex items-center gap-3 rounded-xl px-3 py-2 text-left bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#EEF3F1] dark:border-[#1F8A70]/20 hover:border-[#0F4C45]/50 transition cursor-pointer"
            >
              <span className="font-mono text-[11px] font-bold text-[#0F4C45] dark:text-[#6EE7B7] tabular-nums shrink-0">
                {idx + 1}. ~{item.minutes}m{item.isPartial ? ' partial' : ''}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1] break-words">
                  {item.title}
                </span>
                <span className="block text-[11px] text-[#566664] dark:text-slate-400 break-words">
                  {item.detail}
                </span>
              </span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0 text-[#566664]" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
      <p className="text-[11px] text-[#566664] dark:text-slate-400 tabular-nums">
        About {plan.totalMinutes} of {plan.budget} minutes planned (time estimates)
        {plan.deferredCount > 0
          ? ` · ${plan.deferredCount} more ${plan.deferredCount === 1 ? 'item' : 'items'} deferred to a longer sprint`
          : ' · everything fits'}
        .
      </p>
    </section>
  );
};

/**
 * Offline packs: cache due vault cards + spelling wrong-words + today's
 * vocab (Word of the Day) to local storage so they survive offline.
 */
export const OfflinePacksCard: React.FC<{
  todayVocab?: { word: string; meaning: string; bangla?: string } | null;
  onShowToast: (msg: string) => void;
}> = ({ todayVocab, onShowToast }) => {
  const [summary, setSummary] = useState(() =>
    summarizeOfflinePack(loadOfflinePackSnapshot())
  );
  useEffect(() => {
    const refresh = () => setSummary(summarizeOfflinePack(loadOfflinePackSnapshot()));
    window.addEventListener('vault_updated', refresh);
    return () => window.removeEventListener('vault_updated', refresh);
  }, []);

  const cacheNow = () => {
    let mistakes: ReturnType<typeof getMistakes> = [];
    try {
      mistakes = getMistakes();
    } catch {}
    const snapshot = buildOfflinePackSnapshot({
      mistakes,
      spellingWrongWords: loadSpellingProgress().wrongWords,
      todayVocab: todayVocab ? [todayVocab] : []
    });
    const ok = cacheOfflinePackSnapshot(snapshot);
    setSummary(summarizeOfflinePack(ok ? snapshot : loadOfflinePackSnapshot()));
    soundManager.playBeep(ok ? 620 : 340, 0.04);
    onShowToast(
      ok
        ? `Offline pack cached: ${snapshot.vaultDue.length} vault due · ${snapshot.spellingWords.length} spelling · ${snapshot.todayVocab.length} vocab.`
        : 'Offline pack could not be cached (storage unavailable).'
    );
  };

  return (
    <section data-testid="offline-packs-card" className={CARD} aria-label="Offline study packs">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1] inline-flex items-center gap-1.5">
          <WifiOff className="w-4 h-4 text-[#0F4C45] dark:text-[#6EE7B7]" aria-hidden="true" />
          Offline Packs
        </h3>
        <span className="font-mono text-[11px] tabular-nums text-[#566664] dark:text-slate-400">
          {summary.cachedAt
            ? summary.isStale
              ? 'cached · stale (>24h)'
              : 'cached · fresh'
            : 'not cached yet'}
        </span>
      </div>
      <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed tabular-nums">
        {summary.totalCount > 0
          ? `${summary.vaultDueCount} Mistake Vault due · ${summary.spellingCount} spelling wrong-words · ${summary.vocabCount} today vocab — readable without internet.`
          : 'Cache your due Mistake Vault cards, spelling wrong-words and today’s vocab for offline review.'}
      </p>
      <button
        type="button"
        data-testid="offline-packs-cache-btn"
        onClick={cacheNow}
        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-semibold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <DownloadCloud className="w-3.5 h-3.5" aria-hidden="true" />
        <span>{summary.cachedAt ? 'Refresh offline pack' : 'Cache offline pack'}</span>
      </button>
    </section>
  );
};
