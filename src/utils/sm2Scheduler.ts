export const SM2_STORAGE_KEY = 'bandsprint_sm2_scheduler_v1';
export const SM2_UPDATED_EVENT = 'bandsprint_sm2_updated';

export type Sm2ItemKind = 'spelling' | 'vocab' | 'idiom' | 'phrase' | 'confusion' | 'synonym';

export interface Sm2ReviewRecord {
  id: string;
  kind: Sm2ItemKind;
  label: string;
  hint?: string;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  dueAt: number;
  lastReviewedAt: number;
  lapses: number;
}

export interface Sm2Summary {
  totalTracked: number;
  dueNow: number;
  masteredLongTerm: number;
  strugglingCount: number;
  nextDueInHours: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function makeSm2Key(kind: Sm2ItemKind, rawId: string): string {
  return `${kind}:${String(rawId ?? '').trim().toLowerCase()}`;
}

export function loadSm2Store(): Record<string, Sm2ReviewRecord> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SM2_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, Sm2ReviewRecord>) : {};
  } catch {
    return {};
  }
}

export function saveSm2Store(store: Record<string, Sm2ReviewRecord>): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(SM2_STORAGE_KEY, JSON.stringify(store));
    } catch {}
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SM2_UPDATED_EVENT, { detail: store }));
  }
}

/**
 * Pure SM-2 scheduling calculation tailored for IELTS sprint retention (1d -> 3d -> 7d -> 14d+).
 * quality: 0-2 = incorrect/lapse (reset to immediate/1d retry), 3 = hard, 4 = good, 5 = easy.
 */
export function computeNextSm2State(
  prev: Sm2ReviewRecord | undefined,
  params: {
    id: string;
    kind: Sm2ItemKind;
    label: string;
    hint?: string;
    quality: 0 | 1 | 2 | 3 | 4 | 5;
    now?: number;
  }
): Sm2ReviewRecord {
  const now = params.now ?? Date.now();
  const baseEase = prev?.easeFactor ?? 2.5;
  const prevReps = prev?.repetitions ?? 0;
  const prevLapses = prev?.lapses ?? 0;

  let repetitions = prevReps;
  let intervalDays = 1;
  let lapses = prevLapses;
  let easeFactor = baseEase;

  if (params.quality < 3) {
    // Missed: reset interval to immediate/next-day review
    repetitions = 0;
    intervalDays = 0;
    lapses = prevLapses + 1;
    easeFactor = Math.max(1.3, Number((baseEase - 0.2).toFixed(2)));
  } else {
    // Passed: advance along curated 1 -> 3 -> 7 -> 14 -> scaled intervals
    const qDelta = 0.1 - (5 - params.quality) * (0.08 + (5 - params.quality) * 0.02);
    easeFactor = Math.max(1.3, Number((baseEase + qDelta).toFixed(2)));
    repetitions = prevReps + 1;
    if (repetitions === 1) intervalDays = 1;
    else if (repetitions === 2) intervalDays = 3;
    else if (repetitions === 3) intervalDays = 7;
    else if (repetitions === 4) intervalDays = 14;
    else intervalDays = Math.min(60, Math.round((prev?.intervalDays || 14) * easeFactor));
  }

  return {
    id: params.id,
    kind: params.kind,
    label: params.label,
    hint: params.hint,
    repetitions,
    intervalDays,
    easeFactor,
    // Lapsed items are due right away (within 10 min or immediately)
    dueAt: intervalDays === 0 ? now - 1000 : now + intervalDays * DAY_MS,
    lastReviewedAt: now,
    lapses,
  };
}

export function recordSm2Review(params: {
  id: string;
  kind: Sm2ItemKind;
  label: string;
  hint?: string;
  isCorrect: boolean;
  hard?: boolean;
  now?: number;
}): Sm2ReviewRecord {
  const store = loadSm2Store();
  const key = makeSm2Key(params.kind, params.id);
  const quality: 0 | 1 | 2 | 3 | 4 | 5 = params.isCorrect ? (params.hard ? 3 : 4) : 1;
  const next = computeNextSm2State(store[key], {
    id: params.id,
    kind: params.kind,
    label: params.label,
    hint: params.hint,
    quality,
    now: params.now,
  });
  store[key] = next;
  saveSm2Store(store);
  return next;
}

export function getDueSm2Items(now = Date.now(), kind?: Sm2ItemKind): Sm2ReviewRecord[] {
  const store = loadSm2Store();
  return Object.values(store)
    .filter((rec) => (!kind || rec.kind === kind) && rec.dueAt <= now)
    .sort((a, b) => a.dueAt - b.dueAt);
}

export function getSm2Summary(now = Date.now()): Sm2Summary {
  const records = Object.values(loadSm2Store());
  let dueNow = 0;
  let masteredLongTerm = 0;
  let strugglingCount = 0;
  let earliestFuture: number | null = null;

  for (const r of records) {
    if (r.dueAt <= now) dueNow += 1;
    else if (earliestFuture === null || r.dueAt < earliestFuture) earliestFuture = r.dueAt;
    if (r.intervalDays >= 7 && r.repetitions >= 3) masteredLongTerm += 1;
    if (r.lapses >= 2) strugglingCount += 1;
  }

  return {
    totalTracked: records.length,
    dueNow,
    masteredLongTerm,
    strugglingCount,
    nextDueInHours:
      earliestFuture !== null ? Math.max(1, Math.round((earliestFuture - now) / (60 * 60 * 1000))) : null,
  };
}
