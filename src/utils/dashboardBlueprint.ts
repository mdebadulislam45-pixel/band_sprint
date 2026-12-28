/**
 * Dashboard blueprint extras — pure derivations, no invented numbers.
 *
 * 4-skill readiness bars, daily-goal sprint-budget filtering, Mistake
 * Vault due-by-trap grouping, weekly momentum (this week vs last),
 * offline pack snapshot (vault due + spelling wrong + today's vocab),
 * printable weekly-report rows, CD highlighter colours and the
 * writing draft-autosave cadence/timestamp label. Storage helpers take
 * an injectable store so tests never touch real localStorage.
 */
import type { MistakeItem } from '../types';
import {
  classifyMistakeRootCause,
  DISTRACTOR_ROOT_CAUSES,
  type DistractorRootCauseId
} from './distractorRootCause';
import { deriveDueMistakes, SKILL_KEYS } from './studentNumbers';
import type { DiagnosticSkill } from '../services/diagnosticResultStore';
import type { SmartSkill } from './smartDashboard';

/** One colour per skill everywhere: trend lines, readiness bars, cards. */
export const SKILL_TREND_COLORS: Record<DiagnosticSkill, string> = {
  listening: '#0F766E',
  reading: '#2563EB',
  writing: '#D97706',
  speaking: '#7C3AED'
};

export const SKILL_DISPLAY_LABEL: Record<DiagnosticSkill, string> = {
  listening: 'Listening',
  reading: 'Reading',
  writing: 'Writing',
  speaking: 'Speaking'
};

/* ------------------------------------------------------------------ */
/* 4-skill readiness bar                                               */
/* ------------------------------------------------------------------ */

export interface SkillReadinessRow {
  skill: DiagnosticSkill;
  label: string;
  /** Null = not assessed; the bar stays empty and says so. */
  band: number | null;
  targetBand: number;
  /** Band as % of target, capped 100; null when not assessed. */
  pctOfTarget: number | null;
  /** target - band, floored at 0; null when not assessed. */
  gap: number | null;
  isWeakest: boolean;
  statusLabel: string;
  /** Trend-line colour for this skill (SKILL_TREND_COLORS). */
  color: string;
}

export function deriveSkillReadinessBars(params: {
  skillBands: Partial<Record<DiagnosticSkill, number | null>>;
  targetBand: number;
}): SkillReadinessRow[] {
  const target =
    typeof params.targetBand === 'number' && params.targetBand > 0
      ? params.targetBand
      : 7.5;
  const assessed = SKILL_KEYS.map((s) => params.skillBands[s]).filter(
    (b): b is number => typeof b === 'number' && b > 0
  );
  const weakestBand = assessed.length > 0 ? Math.min(...assessed) : null;
  return SKILL_KEYS.map((skill) => {
    const raw = params.skillBands[skill];
    const band = typeof raw === 'number' && raw > 0 ? raw : null;
    if (band === null) {
      return {
        skill,
        label: SKILL_DISPLAY_LABEL[skill],
        band: null,
        targetBand: target,
        pctOfTarget: null,
        gap: null,
        isWeakest: false,
        color: SKILL_TREND_COLORS[skill],
        statusLabel: 'Not assessed yet'
      };
    }
    const gap = Math.max(0, Math.round((target - band) * 10) / 10);
    return {
      skill,
      label: SKILL_DISPLAY_LABEL[skill],
      band,
      targetBand: target,
      pctOfTarget: Math.min(100, Math.round((band / target) * 100)),
      gap,
      isWeakest: weakestBand !== null && band === weakestBand && assessed.length > 1,
      color: SKILL_TREND_COLORS[skill],
      statusLabel:
        gap === 0
          ? 'At target'
          : `${gap.toFixed(1)} below target Band ${target.toFixed(1)}`
    };
  });
}

/* ------------------------------------------------------------------ */
/* Sprint-budget selector: quick / daily goal / long                  */
/* ------------------------------------------------------------------ */

export const SPRINT_BUDGETS = [10, 30, 60] as const;
/** Any sane minute budget; the middle option is the learner's daily goal. */
export type SprintBudgetMinutes = number;

export function isSprintBudget(value: unknown): value is SprintBudgetMinutes {
  return typeof value === 'number' && Number.isFinite(value) && value >= 5 && value <= 180;
}

/**
 * Budget options anchored to the daily goal, so Up Next/Daily Sprint
 * default to the same minutes the study-goal ring shows (Gemini 7.3:
 * goal 30 vs pills 25). Quick 10 and long 60 flank the goal.
 */
export function sprintBudgetOptions(dailyGoalMinutes?: number | null): SprintBudgetMinutes[] {
  const goal =
    typeof dailyGoalMinutes === 'number' && Number.isFinite(dailyGoalMinutes) && dailyGoalMinutes > 0
      ? Math.round(dailyGoalMinutes)
      : 30;
  return Array.from(new Set([10, goal, 60])).sort((a, b) => a - b);
}

export interface SprintPlanItem {
  id: string;
  title: string;
  detail: string;
  /** Rough time estimate for this item, never a measured duration. */
  minutes: number;
  route: string;
  /** True when only part of this item fits the chosen budget. */
  isPartial?: boolean;
}

export interface SprintPlan {
  budget: SprintBudgetMinutes;
  items: SprintPlanItem[];
  totalMinutes: number;
  /** Candidates that did not fit the budget (honest overflow count). */
  deferredCount: number;
}

/**
 * Filter today's candidate work into the chosen time budget, priority
 * first: due reviews (decay fastest) -> weakest skill -> recommended
 * Daily Sprint tab -> spelling/vocab maintenance -> timed section
 * (60 only). Items are only included whole; total never exceeds the
 * budget, and a 10-minute plan is a strict prefix-style subset.
 */
export function buildSprintPlan(params: {
  budget: SprintBudgetMinutes;
  dueVaultCount: number;
  dueDailyReviewCount: number;
  weakestSkill: SmartSkill | null;
  weakestLabel?: string | null;
  recommendedTabLabel?: string | null;
  hasBaseline: boolean;
}): SprintPlan {
  const dueVault = Math.max(0, Math.floor(params.dueVaultCount || 0));
  const dueDaily = Math.max(0, Math.floor(params.dueDailyReviewCount || 0));
  const candidates: Array<SprintPlanItem & { divisible?: boolean }> = [];

  if (!params.hasBaseline && dueVault + dueDaily === 0) {
    candidates.push({
      id: 'diagnostic',
      title: '10-minute diagnostic',
      detail: 'Measure all four skills so the plan stops guessing.',
      minutes: 10,
      route: '/learn/diagnostic'
    });
  }
  if (dueDaily > 0) {
    candidates.push({
      id: 'due-daily',
      title: `Clear ${dueDaily} due Daily Sprint ${dueDaily === 1 ? 'card' : 'cards'}`,
      detail: 'Spaced reviews fade fastest — first, always.',
      minutes: Math.min(15, Math.max(5, dueDaily)),
      route: '/learn/daily-sprint',
      divisible: true
    });
  }
  if (dueVault > 0) {
    candidates.push({
      id: 'due-vault',
      title: `Review ${dueVault} due Mistake Vault ${dueVault === 1 ? 'card' : 'cards'}`,
      detail: 'Re-drill the traps you already paid for once.',
      minutes: Math.min(15, Math.max(5, dueVault * 2)),
      route: '/progress/mistakes',
      divisible: true
    });
  }
  // Measured weakest only: without a baseline there is no measured
  // weakest skill, whatever a survey focus preference says.
  if (params.hasBaseline && params.weakestSkill) {
    const label = params.weakestLabel || SKILL_DISPLAY_LABEL[params.weakestSkill];
    candidates.push({
      id: 'weakest-drill',
      title: `${label} focused drill`,
      detail: `Your weakest measured skill — one timed set.`,
      minutes: 15,
      route: `/practice/${params.weakestSkill}`,
      divisible: true
    });
  }
  candidates.push({
    id: 'daily-sprint-tab',
    title: params.recommendedTabLabel
      ? `Daily Sprint: ${params.recommendedTabLabel}`
      : 'Daily Sprint targets',
    detail: 'Vocabulary, spelling and grammar targets for today.',
    minutes: 10,
    route: '/learn/daily-sprint',
    divisible: true
  });
  candidates.push({
    id: 'timed-section',
    title: 'One timed CD section',
    detail: 'Exam conditions: split screen, highlighter, no pausing.',
    minutes: 20,
    route: '/practice/mock-tests'
  });
  candidates.push({
    id: 'spelling-vocab',
    title: 'Spelling + vocab maintenance',
    detail: 'Wrong-word list and today’s vocab, Bangla meanings on.',
    minutes: 10,
    route: '/learn/vocabulary',
    divisible: true
  });

  const items: SprintPlanItem[] = [];
  let total = 0;
  let partialCount = 0;
  for (const candidate of candidates) {
    const { divisible, ...item } = candidate;
    if (total + item.minutes <= params.budget) {
      items.push(item);
      total += item.minutes;
    } else if (divisible && params.budget - total >= 5) {
      // Priority order is real: a divisible top item (due cards, a
      // drill, daily targets) is started partially inside the budget
      // instead of being skipped for lower-priority work.
      const minutes = params.budget - total;
      items.push({
        ...item,
        minutes,
        isPartial: true,
        detail: `${item.detail} First ~${minutes} min only — the rest stays due.`
      });
      total += minutes;
      partialCount += 1;
    }
  }
  // A budget must never render an empty plan: shrink the top item.
  if (items.length === 0 && candidates.length > 0) {
    const { divisible: _divisible, ...firstItem } = candidates[0];
    const first = { ...firstItem, minutes: params.budget, isPartial: true };
    items.push(first);
    total = params.budget;
  }
  return {
    budget: params.budget,
    items,
    totalMinutes: total,
    deferredCount: candidates.length - items.length + partialCount
  };
}

/* ------------------------------------------------------------------ */
/* Mistake Vault: due grouped by trap                                  */
/* ------------------------------------------------------------------ */

export interface DueTrapGroup {
  trapId: DistractorRootCauseId;
  label: string;
  shortLabel: string;
  fixRule: string;
  count: number;
  /** Share of all due cards, 0-100. */
  sharePct: number;
  items: MistakeItem[];
}

export function groupDueMistakesByTrap(
  mistakes: readonly MistakeItem[] | null | undefined,
  now: number = Date.now()
): DueTrapGroup[] {
  const due = deriveDueMistakes(mistakes ?? [], now);
  const byTrap = new Map<DistractorRootCauseId, MistakeItem[]>();
  for (const item of due) {
    const trap = classifyMistakeRootCause(item);
    const list = byTrap.get(trap) ?? [];
    list.push(item);
    byTrap.set(trap, list);
  }
  return [...byTrap.entries()]
    .map(([trapId, items]) => ({
      trapId,
      label: DISTRACTOR_ROOT_CAUSES[trapId].label,
      shortLabel: DISTRACTOR_ROOT_CAUSES[trapId].shortLabel,
      fixRule: DISTRACTOR_ROOT_CAUSES[trapId].fixRule,
      count: items.length,
      sharePct: due.length > 0 ? Math.round((items.length / due.length) * 100) : 0,
      items
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/* ------------------------------------------------------------------ */
/* Weekly momentum (this 7 days vs the 7 before)                       */
/* ------------------------------------------------------------------ */

export interface MomentumDay {
  dateKey: string;
  active: boolean;
  minutes: number;
  xp: number;
}

export interface WeeklyMomentum {
  activeDays: number;
  totalMinutes: number;
  totalXp: number;
  /** Minutes this week minus minutes last week; null without prior data. */
  minutesDelta: number | null;
  activeDaysDelta: number | null;
  headline: string;
}

function shiftDateKey(baseKey: string, deltaDays: number): string {
  const d = new Date(`${baseKey}T12:00:00`);
  d.setDate(d.getDate() + deltaDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Last `count` local days (oldest first) from the streak-store records. */
export function buildMomentumDays(params: {
  xpByDate?: Record<string, number> | null;
  minutesByDate?: Record<string, number> | null;
  completedMissionsByDate?: Record<string, string[]> | null;
  /** Extra evidenced active dates (e.g. evaluated exam history). */
  activeDateKeys?: readonly string[] | null;
  todayKey: string;
  count?: number;
}): MomentumDay[] {
  const count = Math.max(1, Math.min(31, Math.floor(params.count ?? 14)));
  const extraActive = new Set(params.activeDateKeys ?? []);
  return Array.from({ length: count }, (_, i) => {
    const dateKey = shiftDateKey(params.todayKey, i - (count - 1));
    const xp = Math.max(0, params.xpByDate?.[dateKey] || 0);
    const minutes = Math.max(0, params.minutesByDate?.[dateKey] || 0);
    const missions = params.completedMissionsByDate?.[dateKey]?.length ?? 0;
    return {
      dateKey,
      active: xp > 0 || minutes > 0 || missions > 0 || extraActive.has(dateKey),
      minutes,
      xp
    };
  });
}

/** `days` oldest-first; the last 7 are this week, the 7 before compare. */
export function deriveWeeklyMomentum(days: readonly MomentumDay[]): WeeklyMomentum {
  const clean = (Array.isArray(days) ? days : []).filter(
    (d) => d && typeof d.dateKey === 'string'
  );
  const thisWeek = clean.slice(-7);
  const lastWeek = clean.length >= 14 ? clean.slice(-14, -7) : null;
  const sum = (list: MomentumDay[], pick: (d: MomentumDay) => number) =>
    list.reduce((acc, d) => acc + Math.max(0, pick(d) || 0), 0);
  const activeDays = thisWeek.filter((d) => d.active).length;
  const totalMinutes = Math.round(sum(thisWeek, (d) => d.minutes));
  const totalXp = Math.round(sum(thisWeek, (d) => d.xp));
  const minutesDelta = lastWeek
    ? totalMinutes - Math.round(sum(lastWeek, (d) => d.minutes))
    : null;
  const activeDaysDelta = lastWeek
    ? activeDays - lastWeek.filter((d) => d.active).length
    : null;
  const headline =
    activeDays === 0
      ? 'No study logged this week yet — today can start it.'
      : minutesDelta === null
        ? `${activeDays} active ${activeDays === 1 ? 'day' : 'days'} · ${totalMinutes} min this week.`
        : minutesDelta > 0
          ? `Momentum up: +${minutesDelta} min vs last week (${activeDays}/7 active days).`
          : minutesDelta < 0
            ? `${Math.abs(minutesDelta)} min behind last week.`
            : `Steady: same minutes as last week (${activeDays}/7 active days).`;
  return { activeDays, totalMinutes, totalXp, minutesDelta, activeDaysDelta, headline };
}

export interface MomentumSparkline {
  /** SVG polyline points for the last 7 days (oldest first). */
  points: string;
  dots: Array<{ x: number; y: number; dateKey: string; minutes: number; active: boolean }>;
  maxMinutes: number;
  /** False when no minutes were logged — render a flat line, say so. */
  hasData: boolean;
}

/**
 * Weekly-momentum sparkline geometry from logged minutes only.
 * No smoothing, no forecast segment: each dot is one real day.
 */
export function buildMomentumSparkline(
  days: readonly MomentumDay[],
  width = 140,
  height = 36,
  padding = 4
): MomentumSparkline {
  const week = (Array.isArray(days) ? days : []).slice(-7);
  const maxMinutes = Math.max(0, ...week.map((d) => Math.max(0, d.minutes || 0)));
  const innerW = Math.max(1, width - padding * 2);
  const innerH = Math.max(1, height - padding * 2);
  const dots = week.map((d, i) => {
    const minutes = Math.max(0, d.minutes || 0);
    const x = week.length > 1 ? padding + (i / (week.length - 1)) * innerW : width / 2;
    const y =
      maxMinutes > 0
        ? padding + innerH - (minutes / maxMinutes) * innerH
        : height - padding;
    return {
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      dateKey: d.dateKey,
      minutes,
      active: d.active
    };
  });
  return {
    points: dots.map((d) => `${d.x},${d.y}`).join(' '),
    dots,
    maxMinutes,
    hasData: maxMinutes > 0
  };
}

/* ------------------------------------------------------------------ */
/* Offline packs: vault due + spelling wrong + today's vocab           */
/* ------------------------------------------------------------------ */

export const OFFLINE_PACKS_CACHE_KEY = 'bandsprint_offline_packs_v2';

export interface OfflinePackSnapshot {
  cachedAt: number;
  vaultDue: Array<{ id: string; title: string; correctAnswer: string; module: string }>;
  spellingWords: string[];
  todayVocab: Array<{ word: string; bangla: string; meaning: string }>;
}

export interface OfflinePackSummary {
  vaultDueCount: number;
  spellingCount: number;
  vocabCount: number;
  totalCount: number;
  cachedAt: number | null;
  /** Older than 24h — refresh before relying on it offline. */
  isStale: boolean;
}

export function buildOfflinePackSnapshot(params: {
  mistakes?: readonly MistakeItem[] | null;
  spellingWrongWords?: readonly string[] | null;
  todayVocab?: Array<{ word: string; bangla?: string; meaning?: string }> | null;
  now?: number;
}): OfflinePackSnapshot {
  const now = params.now ?? Date.now();
  const due = deriveDueMistakes(params.mistakes ?? [], now).slice(0, 50);
  const spelling = [...new Set((params.spellingWrongWords ?? []).map((w) => String(w).trim()).filter(Boolean))].slice(0, 50);
  const vocab = (params.todayVocab ?? [])
    .filter((v) => v && String(v.word || '').trim())
    .slice(0, 20)
    .map((v) => ({
      word: String(v.word).trim(),
      bangla: String(v.bangla || '').trim(),
      meaning: String(v.meaning || '').trim()
    }));
  return {
    cachedAt: now,
    vaultDue: due.map((m) => ({
      id: m.id,
      title: m.title,
      correctAnswer: m.correctAnswer,
      module: m.module
    })),
    spellingWords: spelling,
    todayVocab: vocab
  };
}

export function summarizeOfflinePack(
  snapshot: OfflinePackSnapshot | null,
  now: number = Date.now()
): OfflinePackSummary {
  if (!snapshot) {
    return {
      vaultDueCount: 0,
      spellingCount: 0,
      vocabCount: 0,
      totalCount: 0,
      cachedAt: null,
      isStale: true
    };
  }
  const vaultDueCount = snapshot.vaultDue?.length ?? 0;
  const spellingCount = snapshot.spellingWords?.length ?? 0;
  const vocabCount = snapshot.todayVocab?.length ?? 0;
  return {
    vaultDueCount,
    spellingCount,
    vocabCount,
    totalCount: vaultDueCount + spellingCount + vocabCount,
    cachedAt: snapshot.cachedAt ?? null,
    isStale: !snapshot.cachedAt || now - snapshot.cachedAt > 24 * 60 * 60 * 1000
  };
}

type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStore(): KeyValueStore | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function cacheOfflinePackSnapshot(
  snapshot: OfflinePackSnapshot,
  store: KeyValueStore | null = defaultStore()
): boolean {
  if (!store) return false;
  try {
    store.setItem(OFFLINE_PACKS_CACHE_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

export function loadOfflinePackSnapshot(
  store: KeyValueStore | null = defaultStore()
): OfflinePackSnapshot | null {
  if (!store) return null;
  try {
    const raw = store.getItem(OFFLINE_PACKS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflinePackSnapshot>;
    if (!parsed || typeof parsed.cachedAt !== 'number') return null;
    return {
      cachedAt: parsed.cachedAt,
      vaultDue: Array.isArray(parsed.vaultDue) ? parsed.vaultDue : [],
      spellingWords: Array.isArray(parsed.spellingWords) ? parsed.spellingWords : [],
      todayVocab: Array.isArray(parsed.todayVocab) ? parsed.todayVocab : []
    };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Printable weekly report rows                                        */
/* ------------------------------------------------------------------ */

export interface WeeklyReport {
  headline: string;
  rows: Array<{ label: string; value: string; detail: string }>;
  nextFocus: string;
}

export function buildWeeklyReport(params: {
  momentum: WeeklyMomentum;
  streakDays: number;
  skillBands: Partial<Record<DiagnosticSkill, number | null>>;
  targetBand: number;
  vaultDueCount: number;
  vaultMasteredCount: number;
  spellingMasteredCount: number;
  spellingTotal: number;
}): WeeklyReport {
  const bars = deriveSkillReadinessBars({
    skillBands: params.skillBands,
    targetBand: params.targetBand
  });
  const weakest = bars.find((b) => b.isWeakest) ?? bars.find((b) => b.band !== null);
  const rows: WeeklyReport['rows'] = [
    {
      label: 'Active days (last 7)',
      value: `${params.momentum.activeDays} / 7`,
      detail:
        params.momentum.activeDaysDelta === null
          ? 'No prior-week comparison yet'
          : `${params.momentum.activeDaysDelta >= 0 ? '+' : ''}${params.momentum.activeDaysDelta} vs previous week`
    },
    {
      label: 'Study minutes (last 7)',
      value: `${params.momentum.totalMinutes} min`,
      detail:
        params.momentum.minutesDelta === null
          ? 'Logged minutes only — never estimated'
          : `${params.momentum.minutesDelta >= 0 ? '+' : ''}${params.momentum.minutesDelta} min vs previous week`
    },
    {
      label: 'Current streak',
      value: `${Math.max(0, Math.floor(params.streakDays || 0))} ${params.streakDays === 1 ? 'day' : 'days'}`,
      detail: 'From recorded study activity'
    },
    ...bars.map((bar) => ({
      label: `${bar.label} readiness`,
      value: bar.band === null ? 'Not assessed' : `Band ${bar.band.toFixed(1)} (${bar.pctOfTarget}% of target)`,
      detail: bar.statusLabel
    })),
    {
      label: 'Mistake Vault',
      value: `${Math.max(0, params.vaultDueCount)} due · ${Math.max(0, params.vaultMasteredCount)} mastered`,
      detail: 'Due cards are scheduled by spaced repetition'
    },
    {
      label: 'Listening spelling',
      value: `${Math.max(0, params.spellingMasteredCount)} / ${Math.max(0, params.spellingTotal)} mastered`,
      detail: 'Full spelling bank is the denominator'
    }
  ];
  return {
    headline: params.momentum.headline,
    rows,
    nextFocus:
      params.vaultDueCount > 0
        ? `Clear the ${params.vaultDueCount} due Mistake Vault ${params.vaultDueCount === 1 ? 'card' : 'cards'} first, then ${weakest ? weakest.label : 'your weakest skill'}.`
        : weakest
          ? `${weakest.label} is the next focus (${weakest.statusLabel.toLowerCase()}).`
          : 'Take the diagnostic to set next week’s focus from measured bands.'
  };
}

/* ------------------------------------------------------------------ */
/* CD highlighters + writing draft autosave                            */
/* ------------------------------------------------------------------ */

export const HIGHLIGHTER_COLORS = [
  { id: 'yellow', label: 'Yellow', swatchClass: 'bg-[#FFEB3B]', markClass: 'bg-[#FFEB3B] text-black' },
  { id: 'green', label: 'Green', swatchClass: 'bg-[#A7F3D0]', markClass: 'bg-[#A7F3D0] text-black' },
  { id: 'pink', label: 'Pink', swatchClass: 'bg-[#FBCFE8]', markClass: 'bg-[#FBCFE8] text-black' },
  { id: 'blue', label: 'Blue', swatchClass: 'bg-[#BFDBFE]', markClass: 'bg-[#BFDBFE] text-black' }
] as const;
export type HighlighterColorId = (typeof HIGHLIGHTER_COLORS)[number]['id'];

export function isHighlighterColor(value: unknown): value is HighlighterColorId {
  return HIGHLIGHTER_COLORS.some((c) => c.id === value);
}

/**
 * Highlights persist as strings in exam drafts. New entries encode the
 * colour as `color::text`; legacy plain strings decode as yellow, so
 * old drafts keep rendering exactly as before.
 */
export function encodeHighlight(text: string, color: HighlighterColorId): string {
  return `${color}::${text}`;
}

export function decodeHighlight(entry: string): { text: string; color: HighlighterColorId } {
  const raw = String(entry || '');
  const sep = raw.indexOf('::');
  if (sep > 0) {
    const maybeColor = raw.slice(0, sep);
    if (isHighlighterColor(maybeColor)) {
      return { text: raw.slice(sep + 2), color: maybeColor };
    }
  }
  return { text: raw, color: 'yellow' };
}

export function highlighterMarkClass(color: HighlighterColorId): string {
  return (
    HIGHLIGHTER_COLORS.find((c) => c.id === color)?.markClass ??
    'bg-[#FFEB3B] text-black'
  );
}

/** Draft safety cadence: a crash loses at most ~2 seconds of typing. */
export const DRAFT_AUTOSAVE_INTERVAL_MS = 2000;

export function formatDraftSavedLabel(savedAtMs: number | null, nowMs: number = Date.now()): string {
  if (!savedAtMs || !Number.isFinite(savedAtMs)) return 'Autosave ready · saves every 2s';
  const time = new Date(savedAtMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const ageSec = Math.max(0, Math.round((nowMs - savedAtMs) / 1000));
  const age =
    ageSec < 2 ? 'just now' : ageSec < 60 ? `${ageSec}s ago` : `${Math.floor(ageSec / 60)}m ago`;
  return `Draft saved ${time} · ${age} · autosaves every 2s`;
}
