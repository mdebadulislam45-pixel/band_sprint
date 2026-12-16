import { IELTS_SPELLING_TRAPS, SpellingTrapItem } from '../data/ieltsSpellingData';
import { MistakeItem } from '../types';
import { getMistakes, recordSM2Review } from './vaultStorage';
import {
  loadSpellingProgress,
  recordSpellingAttempt
} from './spellingProgressStore';

export const MISTAKE_RESCUE_KEY = 'bandsprint_mistake_rescue_v1';
export const MISTAKE_RESCUE_SAVED_EVENT = 'bandsprint_mistake_rescue_saved';
export const MISTAKE_RESCUE_SYNCED_EVENT = 'bandsprint_mistake_rescue_synced';

export type RescueIntervalDays = 1 | 3 | 7;
export type RescueSourceType = 'spelling' | 'reading_listening' | 'writing_grammar';

export interface MistakeRescueState {
  intervalDaysByKey: Record<string, RescueIntervalDays>;
  nextDueAtByKey: Record<string, number>;
  graduatedKeys: string[];
  rescuedTodayCount: number;
  lastSessionDate: string;
  updatedAt: number;
}

export interface MistakeRescueItem {
  key: string;
  sourceType: RescueSourceType;
  moduleLabel: string;
  prompt: string;
  targetAnswer: string;
  userPreviousAnswer?: string;
  hintBn?: string;
  explanationEn: string;
  contextExcerpt?: string;
  spellingWord?: SpellingTrapItem;
  vaultMistakeId?: string;
  currentIntervalDays: RescueIntervalDays;
  nextDueAt: number;
  isDueNow: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function normalizeInterval(val: unknown): RescueIntervalDays {
  if (val === 7 || val === 3 || val === 1) return val;
  const num = Number(val);
  if (num >= 7) return 7;
  if (num >= 3) return 3;
  return 1;
}

export function sanitizeMistakeRescueState(raw: unknown): MistakeRescueState {
  const today = getTodayIsoDate();
  if (!raw || typeof raw !== 'object') {
    return {
      intervalDaysByKey: {},
      nextDueAtByKey: {},
      graduatedKeys: [],
      rescuedTodayCount: 0,
      lastSessionDate: today,
      updatedAt: 0
    };
  }
  const obj = raw as Record<string, unknown>;

  const intervalDaysByKey: Record<string, RescueIntervalDays> = {};
  if (obj.intervalDaysByKey && typeof obj.intervalDaysByKey === 'object') {
    const entries = Object.entries(obj.intervalDaysByKey as Record<string, unknown>).slice(0, 120);
    for (const [k, v] of entries) {
      const cleanKey = String(k).trim().slice(0, 100);
      if (cleanKey) intervalDaysByKey[cleanKey] = normalizeInterval(v);
    }
  }

  const nextDueAtByKey: Record<string, number> = {};
  if (obj.nextDueAtByKey && typeof obj.nextDueAtByKey === 'object') {
    const entries = Object.entries(obj.nextDueAtByKey as Record<string, unknown>).slice(0, 120);
    for (const [k, v] of entries) {
      const cleanKey = String(k).trim().slice(0, 100);
      const ts = Number(v);
      if (cleanKey && Number.isFinite(ts) && ts >= 0) {
        nextDueAtByKey[cleanKey] = Math.floor(ts);
      }
    }
  }

  const graduatedSet = new Set<string>();
  const graduatedKeys: string[] = [];
  if (Array.isArray(obj.graduatedKeys)) {
    for (const rawKey of obj.graduatedKeys) {
      const cleanKey = String(rawKey ?? '').trim().slice(0, 100);
      if (!cleanKey || graduatedSet.has(cleanKey)) continue;
      graduatedSet.add(cleanKey);
      graduatedKeys.push(cleanKey);
      if (graduatedKeys.length >= 250) break;
    }
  }

  const lastSessionDate =
    typeof obj.lastSessionDate === 'string' && obj.lastSessionDate.trim()
      ? obj.lastSessionDate.trim().slice(0, 16)
      : today;

  const rescuedTodayCount =
    lastSessionDate === today && typeof obj.rescuedTodayCount === 'number' && Number.isFinite(obj.rescuedTodayCount)
      ? Math.max(0, Math.min(500, Math.floor(obj.rescuedTodayCount)))
      : 0;

  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) && obj.updatedAt >= 0
      ? Math.floor(obj.updatedAt)
      : Date.now();

  return {
    intervalDaysByKey,
    nextDueAtByKey,
    graduatedKeys,
    rescuedTodayCount,
    lastSessionDate: lastSessionDate === today ? lastSessionDate : today,
    updatedAt
  };
}

export function loadMistakeRescueState(): MistakeRescueState {
  if (typeof localStorage === 'undefined') {
    return sanitizeMistakeRescueState(null);
  }
  try {
    const raw = localStorage.getItem(MISTAKE_RESCUE_KEY);
    if (raw) return sanitizeMistakeRescueState(JSON.parse(raw));
  } catch {}
  return sanitizeMistakeRescueState(null);
}

export function saveMistakeRescueState(
  next: MistakeRescueState,
  options?: { skipCloud?: boolean }
): MistakeRescueState {
  const sanitized = sanitizeMistakeRescueState(next);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(MISTAKE_RESCUE_KEY, JSON.stringify(sanitized));
    } catch {}
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MISTAKE_RESCUE_SYNCED_EVENT, { detail: sanitized }));
    if (!options?.skipCloud) {
      window.dispatchEvent(new CustomEvent(MISTAKE_RESCUE_SAVED_EVENT, { detail: sanitized }));
    }
  }
  return sanitized;
}

export function mergeMistakeRescueState(localRaw: unknown, remoteRaw: unknown): MistakeRescueState {
  const local = sanitizeMistakeRescueState(localRaw);
  const remote = sanitizeMistakeRescueState(remoteRaw);
  const today = getTodayIsoDate();
  const primary = remote.updatedAt >= local.updatedAt ? remote : local;
  const secondary = primary === remote ? local : remote;

  const intervalDaysByKey: Record<string, RescueIntervalDays> = {
    ...secondary.intervalDaysByKey,
    ...primary.intervalDaysByKey
  };
  const nextDueAtByKey: Record<string, number> = {
    ...secondary.nextDueAtByKey,
    ...primary.nextDueAtByKey
  };

  return sanitizeMistakeRescueState({
    intervalDaysByKey,
    nextDueAtByKey,
    graduatedKeys: Array.from(new Set([...remote.graduatedKeys, ...local.graduatedKeys])),
    rescuedTodayCount:
      primary.lastSessionDate === today && secondary.lastSessionDate === today
        ? Math.max(primary.rescuedTodayCount, secondary.rescuedTodayCount)
        : primary.lastSessionDate === today
        ? primary.rescuedTodayCount
        : secondary.rescuedTodayCount,
    lastSessionDate: today,
    updatedAt: Math.max(local.updatedAt, remote.updatedAt)
  });
}

const SPELLING_BY_WORD = new Map<string, SpellingTrapItem>(
  IELTS_SPELLING_TRAPS.map((w) => [w.word.toLowerCase(), w])
);

/**
 * Builds the unified 5-Minute Mistake Rescue Queue across:
 * 1) Missed Spelling traps (dictation re-type)
 * 2) Missed Reading / Listening / Vocab questions (active recall)
 * 3) Writing grammar / cohesion corrections (sentence repair)
 */
export function buildMistakeRescueQueue(options?: { includeScheduledFuture?: boolean }): {
  dueItems: MistakeRescueItem[];
  allItems: MistakeRescueItem[];
  countsBySource: Record<RescueSourceType, number>;
} {
  const state = loadMistakeRescueState();
  const graduatedSet = new Set(state.graduatedKeys);
  const now = Date.now();
  const items: MistakeRescueItem[] = [];

  // 1. Missed Spelling Traps
  const spelling = loadSpellingProgress();
  for (const rawWord of spelling.wrongWords) {
    const key = `spell:${rawWord.toLowerCase()}`;
    if (graduatedSet.has(key)) continue;
    const found = SPELLING_BY_WORD.get(rawWord.toLowerCase());
    const nextDueAt = state.nextDueAtByKey[key] ?? 0;
    const currentIntervalDays = state.intervalDaysByKey[key] ?? 1;
    items.push({
      key,
      sourceType: 'spelling',
      moduleLabel: `Spelling Trap · ${found?.category || 'Academic'}`,
      prompt: `Listen carefully and type the exact IELTS spelling for: "${found?.meaning_bn || rawWord}"`,
      targetAnswer: found?.word || rawWord,
      hintBn: found?.meaning_bn,
      explanationEn: found?.memoryTrick || `Watch double letters and silent vowels in "${found?.word || rawWord}".`,
      contextExcerpt: found?.dictationSentence,
      spellingWord: found,
      currentIntervalDays,
      nextDueAt,
      isDueNow: nextDueAt <= now
    });
  }

  // 2. Mistake Vault items (Reading / Listening / Speaking / Vocab + Writing Grammar)
  const vaultMistakes: MistakeItem[] = getMistakes().filter((m) => !m.mastered);
  for (const m of vaultMistakes) {
    const isWriting = m.module === 'writing';
    const key = `vault:${m.id}`;
    if (graduatedSet.has(key)) continue;

    const nextDueAt = state.nextDueAtByKey[key] ?? m.nextReviewAt ?? 0;
    const currentIntervalDays: RescueIntervalDays =
      state.intervalDaysByKey[key] ??
      (m.intervalDays && m.intervalDays >= 7 ? 7 : m.intervalDays && m.intervalDays >= 3 ? 3 : 1);

    items.push({
      key,
      sourceType: isWriting ? 'writing_grammar' : 'reading_listening',
      moduleLabel: isWriting
        ? `Writing Fix · ${m.questionType || 'Grammar & Lexical'}`
        : `${m.module.toUpperCase()}${m.questionType ? ` · ${m.questionType}` : ''}`,
      prompt: m.title,
      targetAnswer: m.correctAnswer,
      userPreviousAnswer: m.userAnswer,
      hintBn: m.trapExplanationBn,
      explanationEn: m.explanation || 'Review the supporting evidence and verify why distractors are wrong.',
      contextExcerpt: m.sourceContext,
      vaultMistakeId: m.id,
      currentIntervalDays,
      nextDueAt,
      isDueNow: nextDueAt <= now
    });
  }

  // Sort due items first, newest/shortest interval first
  items.sort((a, b) => {
    if (a.isDueNow !== b.isDueNow) return a.isDueNow ? -1 : 1;
    return a.nextDueAt - b.nextDueAt;
  });

  const dueItems = items.filter((i) => i.isDueNow);
  const activePool = options?.includeScheduledFuture ? items : dueItems;

  const countsBySource: Record<RescueSourceType, number> = {
    spelling: activePool.filter((i) => i.sourceType === 'spelling').length,
    reading_listening: activePool.filter((i) => i.sourceType === 'reading_listening').length,
    writing_grammar: activePool.filter((i) => i.sourceType === 'writing_grammar').length
  };

  return {
    dueItems,
    allItems: items,
    countsBySource
  };
}

/**
 * Records a 1 -> 3 -> 7-day spaced-repetition outcome for an item in Mistake Rescue.
 */
export function recordMistakeRescueAttempt(
  item: MistakeRescueItem,
  outcome: 'passed' | 'retry' | 'graduate'
): {
  state: MistakeRescueState;
  nextIntervalLabel: string;
  graduated: boolean;
} {
  const state = loadMistakeRescueState();
  const now = Date.now();
  const nextIntervals = { ...state.intervalDaysByKey };
  const nextDue = { ...state.nextDueAtByKey };
  const graduatedSet = new Set(state.graduatedKeys);

  let graduated = false;
  let nextIntervalLabel = '1 day';

  if (outcome === 'retry') {
    nextIntervals[item.key] = 1;
    // Keep available for re-practice today / tomorrow
    nextDue[item.key] = now + 12 * 60 * 60 * 1000;
    nextIntervalLabel = '1 day (re-queued)';
    if (item.vaultMistakeId) {
      recordSM2Review(item.vaultMistakeId, 1);
    }
  } else if (outcome === 'graduate' || item.currentIntervalDays >= 7) {
    graduated = true;
    graduatedSet.add(item.key);
    delete nextDue[item.key];
    nextIntervalLabel = 'Graduated!';
    if (item.spellingWord) {
      recordSpellingAttempt(item.spellingWord.word, true);
    }
    if (item.vaultMistakeId) {
      recordSM2Review(item.vaultMistakeId, 5);
    }
  } else {
    const nextStep: RescueIntervalDays = item.currentIntervalDays === 1 ? 3 : 7;
    nextIntervals[item.key] = nextStep;
    nextDue[item.key] = now + nextStep * DAY_MS;
    nextIntervalLabel = `${nextStep} days`;
    if (item.vaultMistakeId) {
      recordSM2Review(item.vaultMistakeId, 4);
    }
  }

  const updated = saveMistakeRescueState({
    intervalDaysByKey: nextIntervals,
    nextDueAtByKey: nextDue,
    graduatedKeys: Array.from(graduatedSet),
    rescuedTodayCount: state.rescuedTodayCount + 1,
    lastSessionDate: getTodayIsoDate(),
    updatedAt: now
  });

  return {
    state: updated,
    nextIntervalLabel,
    graduated
  };
}
