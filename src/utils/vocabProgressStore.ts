import { recordCompletionActivity, XP_VOCAB_WORD } from '../services/streakService';

export const VOCAB_PROGRESS_KEY = 'bandsprint_vocab_progress_v1';
/** Must exceed the shipped deck (2,797 items) or mastered counts silently cap. */
export const MAX_MASTERED_VOCAB_IDS = 4000;
export const VOCAB_PROGRESS_SAVED_EVENT = 'bandsprint_vocab_progress_saved';
export const VOCAB_PROGRESS_SYNCED_EVENT = 'bandsprint_vocab_progress_synced';

export interface VocabProgressState {
  masteredVocabIds: string[];
  savedVocabIds: string[];
  c1MasteredIds: string[];
  /** Local YYYY-MM-DD each word was first mastered (today's progress). */
  masteredAtById: Record<string, string>;
  updatedAt: number;
}

export function localTodayKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function sanitizeMasteredAt(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) out[k.slice(0, 64)] = v;
    if (Object.keys(out).length >= MAX_MASTERED_VOCAB_IDS) break;
  }
  return out;
}

function sanitizeIdArray(raw: unknown, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = String(item ?? '').trim().slice(0, 64);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxLen) break;
  }
  return out;
}

export function sanitizeVocabProgress(raw: unknown): VocabProgressState {
  if (!raw || typeof raw !== 'object') {
    return {
      masteredVocabIds: [],
      savedVocabIds: [],
      c1MasteredIds: [],
      masteredAtById: {},
      updatedAt: 0
    };
  }
  const obj = raw as Record<string, unknown>;
  const masteredVocabIds = sanitizeIdArray(obj.masteredVocabIds, MAX_MASTERED_VOCAB_IDS);
  const savedVocabIds = sanitizeIdArray(obj.savedVocabIds, 300);
  const c1MasteredIds = sanitizeIdArray(obj.c1MasteredIds, 500);
  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) && obj.updatedAt >= 0
      ? Math.floor(obj.updatedAt)
      : Date.now();

  return {
    masteredVocabIds,
    savedVocabIds,
    c1MasteredIds,
    masteredAtById: sanitizeMasteredAt(obj.masteredAtById),
    updatedAt
  };
}

function hydrateFromLegacyKeys(): VocabProgressState {
  let masteredVocabIds: string[] = [];
  let savedVocabIds: string[] = [];
  let c1MasteredIds: string[] = [];

  if (typeof localStorage !== 'undefined') {
    try {
      const rawCards =
        localStorage.getItem('ielts_vocab_cards_v5') || localStorage.getItem('ielts_vocab_cards_v4');
      if (rawCards) {
        const parsed = JSON.parse(rawCards);
        if (Array.isArray(parsed)) {
          masteredVocabIds = parsed
            .filter((c: any) => Boolean(c?.mastered) && typeof c?.id === 'string')
            .map((c: any) => String(c.id))
            .slice(0, MAX_MASTERED_VOCAB_IDS);
        }
      }
    } catch {}

    try {
      const rawSaved = localStorage.getItem('ielts_saved_vocab_ids');
      if (rawSaved) {
        const parsed = JSON.parse(rawSaved);
        if (Array.isArray(parsed)) {
          savedVocabIds = sanitizeIdArray(parsed, 300);
        }
      }
    } catch {}

    try {
      const rawC1 = localStorage.getItem('c1_idioms_mastered_ids_v1');
      if (rawC1) {
        const parsed = JSON.parse(rawC1);
        if (Array.isArray(parsed)) {
          c1MasteredIds = sanitizeIdArray(parsed, 500);
        }
      }
    } catch {}
  }

  return {
    masteredVocabIds,
    savedVocabIds,
    c1MasteredIds,
    masteredAtById: {},
    updatedAt: Date.now()
  };
}

export function loadVocabProgress(): VocabProgressState {
  if (typeof localStorage === 'undefined') {
    return sanitizeVocabProgress(null);
  }
  try {
    const raw = localStorage.getItem(VOCAB_PROGRESS_KEY);
    if (raw) {
      return sanitizeVocabProgress(JSON.parse(raw));
    }
  } catch {}
  return hydrateFromLegacyKeys();
}

export function saveVocabProgress(
  nextState: Partial<VocabProgressState>,
  options?: { skipCloud?: boolean }
): VocabProgressState {
  const current = loadVocabProgress();
  const nextMasteredIds =
    nextState.masteredVocabIds !== undefined ? nextState.masteredVocabIds : current.masteredVocabIds;
  const masteredAtById = { ...current.masteredAtById, ...(nextState.masteredAtById || {}) };
  for (const id of nextMasteredIds) {
    if (!current.masteredVocabIds.includes(id) && !masteredAtById[id]) {
      masteredAtById[id] = localTodayKey();
    }
  }
  const merged = sanitizeVocabProgress({
    masteredAtById,
    masteredVocabIds:
      nextState.masteredVocabIds !== undefined ? nextState.masteredVocabIds : current.masteredVocabIds,
    savedVocabIds: nextState.savedVocabIds !== undefined ? nextState.savedVocabIds : current.savedVocabIds,
    c1MasteredIds: nextState.c1MasteredIds !== undefined ? nextState.c1MasteredIds : current.c1MasteredIds,
    updatedAt: typeof nextState.updatedAt === 'number' ? nextState.updatedAt : Date.now()
  });

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(VOCAB_PROGRESS_KEY, JSON.stringify(merged));
      localStorage.setItem('ielts_saved_vocab_ids', JSON.stringify(merged.savedVocabIds));
      localStorage.setItem(
        'c1_idioms_mastered_ids_v1',
        JSON.stringify(
          merged.c1MasteredIds
            .map((v) => Number(v))
            .filter((n) => Number.isFinite(n) && n > 0)
        )
      );

      // Keep legacy ielts_vocab_cards_v5 mastered flags synchronized if present
      const rawCards = localStorage.getItem('ielts_vocab_cards_v5');
      if (rawCards) {
        const parsed = JSON.parse(rawCards);
        if (Array.isArray(parsed)) {
          const masteredSet = new Set(merged.masteredVocabIds);
          const updatedCards = parsed.map((c: any) =>
            c && typeof c === 'object' ? { ...c, mastered: masteredSet.has(String(c.id)) } : c
          );
          localStorage.setItem('ielts_vocab_cards_v5', JSON.stringify(updatedCards));
        }
      }
    } catch {}
  }

  // Newly mastered items log vocab XP into the single activity record —
  // once ever per item (toggle off/on cannot farm it), never on a cloud
  // restore (skipCloud), and with no invented minutes.
  if (!options?.skipCloud) {
    try {
      const newlyMastered = merged.masteredVocabIds.filter(
        (id) => !current.masteredVocabIds.includes(id)
      );
      const newlyC1 = merged.c1MasteredIds.filter((id) => !current.c1MasteredIds.includes(id));
      for (const id of newlyMastered) {
        recordCompletionActivity({
          source: 'vocab',
          completionId: `mastered:${id}`,
          xp: XP_VOCAB_WORD,
          attemptedCount: 1
        });
      }
      for (const id of newlyC1) {
        recordCompletionActivity({
          source: 'vocab',
          completionId: `c1_mastered:${id}`,
          xp: XP_VOCAB_WORD,
          attemptedCount: 1
        });
      }
    } catch {
      // Activity logging must never block saving vocab progress.
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(VOCAB_PROGRESS_SYNCED_EVENT, { detail: merged }));
    if (!options?.skipCloud) {
      window.dispatchEvent(new CustomEvent(VOCAB_PROGRESS_SAVED_EVENT, { detail: merged }));
    }
  }

  return merged;
}

export function mergeVocabProgress(localRaw: unknown, remoteRaw: unknown): VocabProgressState {
  const local = sanitizeVocabProgress(localRaw);
  const remote = sanitizeVocabProgress(remoteRaw);
  return sanitizeVocabProgress({
    masteredVocabIds: Array.from(new Set([...remote.masteredVocabIds, ...local.masteredVocabIds])),
    savedVocabIds: Array.from(new Set([...remote.savedVocabIds, ...local.savedVocabIds])),
    c1MasteredIds: Array.from(new Set([...remote.c1MasteredIds, ...local.c1MasteredIds])),
    masteredAtById: { ...remote.masteredAtById, ...local.masteredAtById },
    updatedAt: Math.max(local.updatedAt, remote.updatedAt)
  });
}
