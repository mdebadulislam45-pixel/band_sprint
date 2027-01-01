import {
  BYOB_ATTEMPTS_KEY,
  BYOB_ATTEMPTS_EVENT,
  ByobAttemptRecord,
} from './cambridgeScoreBands';
import {
  PRACTICE_10_21_ATTEMPTS_KEY,
  PRACTICE_10_21_ATTEMPTS_EVENT,
  PRACTICE_PAPER_DRAFTS_EVENT,
  PracticePaperDraft,
  LastPaperSelection,
  SmartPaperAttempt,
  sanitizeDraftMap,
  loadPracticePaperDrafts,
  writePracticePaperDraftsMap,
  sanitizeLastPaperSelection,
  loadLastPaperSelection,
  saveLastPaperSelection,
  PaperDraftTombstones,
  sanitizePaperDraftTombstones,
  mergePaperDraftTombstones,
  applyPaperDraftTombstones,
  loadPaperDraftTombstones,
  writePaperDraftTombstones,
} from './smartTestProgress';
import {
  TYPE_WISE_STATS_KEY,
  TYPE_WISE_STATS_EVENT,
  DrillQuestionTypeId,
  TypeWiseStatEntry,
} from './typeWiseStatsStore';
import {
  SM2_STORAGE_KEY,
  SM2_UPDATED_EVENT,
  Sm2ReviewRecord,
} from './sm2Scheduler';

export const SMART_PRACTICE_SAVED_EVENT = 'bandsprint_smart_practice_saved';

export interface SmartPracticeSyncState {
  practiceAttempts: SmartPaperAttempt[];
  byobAttempts: ByobAttemptRecord[];
  typeWiseStats: Partial<Record<DrillQuestionTypeId, TypeWiseStatEntry>>;
  sm2Records: Record<string, Sm2ReviewRecord>;
  paperDrafts: Record<string, PracticePaperDraft>;
  /** Cleared paper drafts (key -> deletedAt); absent on legacy payloads. */
  paperDraftTombstones?: PaperDraftTombstones;
  lastSelection: LastPaperSelection | null;
  updatedAt: number;
}

const VALID_TYPE_IDS: ReadonlySet<string> = new Set([
  'tfng',
  'ynng',
  'matching_headings',
  'matching_info',
  'summary_completion',
  'multiple_choice',
  'form_note_completion',
  'sentence_completion',
  'map_labelling',
  'short_answer',
]);

function readJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, val: unknown): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {}
}

export function sanitizeSmartPracticeState(raw: unknown): SmartPracticeSyncState {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const rawPractice = Array.isArray(src.practiceAttempts) ? src.practiceAttempts : [];
  const practiceAttempts: SmartPaperAttempt[] = rawPractice
    .slice(0, 40)
    .map((item) => {
      const a = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        paperId: String(a.paperId || '').slice(0, 64),
        label: String(a.label || '').slice(0, 80),
        correct: Math.min(200, Math.max(0, Number(a.correct) || 0)),
        total: Math.min(200, Math.max(1, Number(a.total) || 12)),
        band: Math.min(9, Math.max(0, Number(a.band) || 0)),
        completedAt: Math.max(0, Number(a.completedAt) || 0),
      };
    })
    .filter((a) => Boolean(a.paperId));

  const rawByob = Array.isArray(src.byobAttempts) ? src.byobAttempts : [];
  const byobAttempts: ByobAttemptRecord[] = rawByob
    .slice(0, 30)
    .map((item) => {
      const b = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const mod: ByobAttemptRecord['module'] =
        b.module === 'reading_academic' || b.module === 'reading_gt' ? b.module : 'listening';
      return {
        id: String(b.id || '').slice(0, 80),
        volume: Math.min(25, Math.max(10, Math.round(Number(b.volume) || 20))),
        testNumber: Math.min(4, Math.max(1, Math.round(Number(b.testNumber) || 1))) as 1 | 2 | 3 | 4,
        module: mod,
        answeredCount: Math.min(40, Math.max(0, Math.round(Number(b.answeredCount) || 0))),
        correctCount:
          b.correctCount === null || b.correctCount === undefined
            ? null
            : Math.min(40, Math.max(0, Math.round(Number(b.correctCount) || 0))),
        bandScore:
          b.bandScore === null || b.bandScore === undefined
            ? null
            : Math.min(9, Math.max(0, Number(b.bandScore) || 0)),
        durationSeconds: Math.min(86400, Math.max(0, Math.round(Number(b.durationSeconds) || 0))),
        flaggedCount: Math.min(40, Math.max(0, Math.round(Number(b.flaggedCount) || 0))),
        completedAt: Math.max(0, Number(b.completedAt) || 0),
      };
    })
    .filter((b) => Boolean(b.id));

  const typeWiseStats: Partial<Record<DrillQuestionTypeId, TypeWiseStatEntry>> = {};
  if (src.typeWiseStats && typeof src.typeWiseStats === 'object') {
    for (const [k, v] of Object.entries(src.typeWiseStats as Record<string, unknown>)) {
      if (!VALID_TYPE_IDS.has(k) || !v || typeof v !== 'object') continue;
      const e = v as Record<string, unknown>;
      const typeId = k as DrillQuestionTypeId;
      typeWiseStats[typeId] = {
        typeId,
        attempts: Math.min(100000, Math.max(0, Math.round(Number(e.attempts) || 0))),
        correct: Math.min(100000, Math.max(0, Math.round(Number(e.correct) || 0))),
        totalSeconds: Math.min(10000000, Math.max(0, Math.round(Number(e.totalSeconds) || 0))),
        lastPracticedAt: Math.max(0, Number(e.lastPracticedAt) || 0),
      };
    }
  }

  const sm2Records: Record<string, Sm2ReviewRecord> = {};
  if (src.sm2Records && typeof src.sm2Records === 'object') {
    const entries = Object.entries(src.sm2Records as Record<string, unknown>).slice(0, 120);
    for (const [k, v] of entries) {
      if (!v || typeof v !== 'object') continue;
      const r = v as Record<string, unknown>;
      const kind =
        r.kind === 'vocab' || r.kind === 'idiom' || r.kind === 'phrase' || r.kind === 'confusion'
          ? r.kind
          : 'spelling';
      const cleanKey = String(k).slice(0, 96);
      sm2Records[cleanKey] = {
        id: String(r.id || '').slice(0, 80),
        kind,
        label: String(r.label || '').slice(0, 80),
        hint: r.hint ? String(r.hint).slice(0, 160) : undefined,
        repetitions: Math.min(1000, Math.max(0, Math.round(Number(r.repetitions) || 0))),
        intervalDays: Math.min(365, Math.max(0, Math.round(Number(r.intervalDays) || 0))),
        easeFactor: Math.min(5, Math.max(1.3, Number(r.easeFactor) || 2.5)),
        dueAt: Math.max(0, Number(r.dueAt) || 0),
        lastReviewedAt: Math.max(0, Number(r.lastReviewedAt) || 0),
        lapses: Math.min(1000, Math.max(0, Math.round(Number(r.lapses) || 0))),
      };
    }
  }

  const paperDraftTombstones = sanitizePaperDraftTombstones(src.paperDraftTombstones);
  const paperDrafts = applyPaperDraftTombstones(
    sanitizeDraftMap(src.paperDrafts),
    paperDraftTombstones
  );
  const lastSelection = sanitizeLastPaperSelection(src.lastSelection);

  return {
    practiceAttempts,
    byobAttempts,
    typeWiseStats,
    sm2Records,
    paperDrafts,
    ...(Object.keys(paperDraftTombstones).length > 0 ? { paperDraftTombstones } : {}),
    lastSelection,
    updatedAt: Math.max(0, Number(src.updatedAt) || 0),
  };
}

export function loadSmartPracticeState(): SmartPracticeSyncState {
  const practiceAttempts = readJson<SmartPaperAttempt[]>(PRACTICE_10_21_ATTEMPTS_KEY, []);
  const byobAttempts = readJson<ByobAttemptRecord[]>(BYOB_ATTEMPTS_KEY, []);
  const typeWiseStats = readJson<Partial<Record<DrillQuestionTypeId, TypeWiseStatEntry>>>(
    TYPE_WISE_STATS_KEY,
    {}
  );
  const sm2Records = readJson<Record<string, Sm2ReviewRecord>>(SM2_STORAGE_KEY, {});
  const paperDrafts = loadPracticePaperDrafts();
  const paperDraftTombstones = loadPaperDraftTombstones();
  const lastSelection = loadLastPaperSelection();
  return sanitizeSmartPracticeState({
    practiceAttempts,
    byobAttempts,
    typeWiseStats,
    sm2Records,
    paperDrafts,
    paperDraftTombstones,
    lastSelection,
    updatedAt: Date.now(),
  });
}

export function mergeSmartPracticeState(
  local: SmartPracticeSyncState,
  remoteRaw: unknown
): SmartPracticeSyncState {
  const remote = sanitizeSmartPracticeState(remoteRaw);

  // Deduplicate practice attempts by paperId + completedAt, newest first
  const pMap = new Map<string, SmartPaperAttempt>();
  for (const a of [...remote.practiceAttempts, ...local.practiceAttempts]) {
    const key = `${a.paperId}_${a.completedAt}`;
    if (!pMap.has(key)) pMap.set(key, a);
  }
  const practiceAttempts = Array.from(pMap.values())
    .sort((a, b) => b.completedAt - a.completedAt)
    .slice(0, 40);

  // Deduplicate BYOB attempts by id, newest first
  const bMap = new Map<string, ByobAttemptRecord>();
  for (const b of [...remote.byobAttempts, ...local.byobAttempts]) {
    if (!bMap.has(b.id)) bMap.set(b.id, b);
  }
  const byobAttempts = Array.from(bMap.values())
    .sort((a, b) => b.completedAt - a.completedAt)
    .slice(0, 30);

  // Merge Type-Wise stats by keeping max counts / most recent timestamp
  const typeWiseStats: Partial<Record<DrillQuestionTypeId, TypeWiseStatEntry>> = {};
  const allTypeKeys = new Set([
    ...Object.keys(remote.typeWiseStats),
    ...Object.keys(local.typeWiseStats),
  ]) as Set<DrillQuestionTypeId>;
  for (const k of allTypeKeys) {
    const r = remote.typeWiseStats[k];
    const l = local.typeWiseStats[k];
    if (r && l) {
      typeWiseStats[k] = {
        typeId: k,
        attempts: Math.max(r.attempts, l.attempts),
        correct: Math.max(r.correct, l.correct),
        totalSeconds: Math.max(r.totalSeconds, l.totalSeconds),
        lastPracticedAt: Math.max(r.lastPracticedAt, l.lastPracticedAt),
      };
    } else if (r || l) {
      typeWiseStats[k] = r || l;
    }
  }

  // Merge SM-2 cards keeping whichever record was reviewed most recently
  const sm2Records: Record<string, Sm2ReviewRecord> = {};
  const allSm2Keys = new Set([
    ...Object.keys(remote.sm2Records),
    ...Object.keys(local.sm2Records),
  ]);
  for (const k of Array.from(allSm2Keys).slice(0, 120)) {
    const r = remote.sm2Records[k];
    const l = local.sm2Records[k];
    if (r && l) {
      sm2Records[k] = r.lastReviewedAt >= l.lastReviewedAt ? r : l;
    } else if (r || l) {
      sm2Records[k] = (r || l)!;
    }
  }

  // Merge in-progress Practice 10-21 drafts keeping whichever draft was updated more recently (max 8)
  const mergedDraftsRaw: Record<string, PracticePaperDraft> = {};
  const allDraftKeys = new Set([
    ...Object.keys(remote.paperDrafts),
    ...Object.keys(local.paperDrafts),
  ]);
  for (const k of allDraftKeys) {
    const r = remote.paperDrafts[k];
    const l = local.paperDrafts[k];
    if (r && l) {
      mergedDraftsRaw[k] = l.updatedAt >= r.updatedAt ? l : r;
    } else if (r || l) {
      mergedDraftsRaw[k] = (r || l)!;
    }
  }
  const paperDraftTombstones = mergePaperDraftTombstones(
    local.paperDraftTombstones ?? {},
    remote.paperDraftTombstones ?? {}
  );
  const paperDrafts = applyPaperDraftTombstones(
    sanitizeDraftMap(mergedDraftsRaw),
    paperDraftTombstones
  );

  let lastSelection: LastPaperSelection | null = null;
  if (local.lastSelection && remote.lastSelection) {
    lastSelection =
      local.lastSelection.updatedAt >= remote.lastSelection.updatedAt
        ? local.lastSelection
        : remote.lastSelection;
  } else {
    lastSelection = local.lastSelection || remote.lastSelection || null;
  }

  return {
    practiceAttempts,
    byobAttempts,
    typeWiseStats,
    sm2Records,
    paperDrafts,
    ...(Object.keys(paperDraftTombstones).length > 0 ? { paperDraftTombstones } : {}),
    lastSelection,
    updatedAt: Math.max(local.updatedAt, remote.updatedAt),
  };
}

export function saveSmartPracticeState(
  state: SmartPracticeSyncState,
  opts?: { skipCloud?: boolean }
): void {
  const clean = sanitizeSmartPracticeState(state);
  writeJson(PRACTICE_10_21_ATTEMPTS_KEY, clean.practiceAttempts);
  writeJson(BYOB_ATTEMPTS_KEY, clean.byobAttempts);
  writeJson(TYPE_WISE_STATS_KEY, clean.typeWiseStats);
  writeJson(SM2_STORAGE_KEY, clean.sm2Records);
  if (clean.paperDraftTombstones) {
    writePaperDraftTombstones(
      mergePaperDraftTombstones(loadPaperDraftTombstones(), clean.paperDraftTombstones)
    );
  }
  writePracticePaperDraftsMap(clean.paperDrafts, { silent: true });
  if (clean.lastSelection) {
    saveLastPaperSelection(clean.lastSelection, { silent: true });
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(PRACTICE_10_21_ATTEMPTS_EVENT, { detail: clean.practiceAttempts })
    );
    window.dispatchEvent(new CustomEvent(BYOB_ATTEMPTS_EVENT, { detail: clean.byobAttempts }));
    window.dispatchEvent(new CustomEvent(TYPE_WISE_STATS_EVENT, { detail: clean.typeWiseStats }));
    window.dispatchEvent(new CustomEvent(SM2_UPDATED_EVENT, { detail: clean.sm2Records }));
    window.dispatchEvent(
      new CustomEvent(PRACTICE_PAPER_DRAFTS_EVENT, {
        detail: { drafts: clean.paperDrafts, lastSelection: clean.lastSelection },
      })
    );

    if (!opts?.skipCloud) {
      window.dispatchEvent(new CustomEvent(SMART_PRACTICE_SAVED_EVENT, { detail: clean }));
    }
  }
}

export function emitSmartPracticeCloudSync(): void {
  if (typeof window === 'undefined') return;
  const payload = loadSmartPracticeState();
  window.dispatchEvent(new CustomEvent(SMART_PRACTICE_SAVED_EVENT, { detail: payload }));
}
