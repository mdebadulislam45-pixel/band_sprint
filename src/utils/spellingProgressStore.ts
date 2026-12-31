/**
 * Cross-device Spelling Lab mastery storage.
 * Kept lightweight so pre-login chunks never import Firebase directly.
 */

import { getUserScopedKey } from './userStorage';

export interface SpellingProgressState {
  correctCount: number;
  attemptedCount: number;
  masteredWords: string[];
  wrongWords: string[];
  updatedAt?: number;
}

const getSpellingKey = () => getUserScopedKey('bandsprint_spelling_progress_v1');

const DEFAULT_SPELLING_PROGRESS: SpellingProgressState = {
  correctCount: 0,
  attemptedCount: 0,
  masteredWords: [],
  wrongWords: []
};

function sanitizeWordList(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item === 'string') {
      const clean = item.trim().slice(0, 64);
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
        if (out.length >= 750) break;
      }
    }
  }
  return out;
}

export function sanitizeSpellingProgress(raw: unknown): SpellingProgressState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<SpellingProgressState>;
  return {
    correctCount:
      typeof r.correctCount === 'number' && Number.isFinite(r.correctCount) && r.correctCount >= 0
        ? Math.min(100000, Math.floor(r.correctCount))
        : 0,
    attemptedCount:
      typeof r.attemptedCount === 'number' && Number.isFinite(r.attemptedCount) && r.attemptedCount >= 0
        ? Math.min(100000, Math.floor(r.attemptedCount))
        : 0,
    masteredWords: sanitizeWordList(r.masteredWords),
    wrongWords: sanitizeWordList(r.wrongWords),
    updatedAt:
      typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) && r.updatedAt > 0
        ? Math.floor(r.updatedAt)
        : undefined
  };
}

export function loadSpellingProgress(): SpellingProgressState {
  try {
    const raw = localStorage.getItem(getSpellingKey());
    if (!raw) return { ...DEFAULT_SPELLING_PROGRESS };
    return sanitizeSpellingProgress(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SPELLING_PROGRESS };
  }
}

export function saveSpellingProgress(
  state: SpellingProgressState,
  options?: { skipCloud?: boolean }
): SpellingProgressState {
  const clean = sanitizeSpellingProgress({
    ...state,
    updatedAt: options?.skipCloud ? state.updatedAt : Date.now()
  });
  try {
    localStorage.setItem(getSpellingKey(), JSON.stringify(clean));
  } catch {
    // Private mode / storage full
  }
  if (!options?.skipCloud && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bandsprint_spelling_progress_saved', { detail: clean }));
  }
  return clean;
}

export function recordSpellingAttempt(word: string, isCorrect: boolean): SpellingProgressState {
  const cleanWord = String(word || '').trim().slice(0, 64);
  const current = loadSpellingProgress();
  if (!cleanWord) return current;

  const lower = cleanWord.toLowerCase();
  const nextMastered = isCorrect
    ? Array.from(new Set([...current.masteredWords, cleanWord]))
    : current.masteredWords;
  const nextWrong = isCorrect
    ? current.wrongWords.filter((w) => w.toLowerCase() !== lower)
    : Array.from(new Set([...current.wrongWords, cleanWord]));

  return saveSpellingProgress({
    correctCount: current.correctCount + (isCorrect ? 1 : 0),
    attemptedCount: current.attemptedCount + 1,
    masteredWords: nextMastered,
    wrongWords: nextWrong
  });
}

/**
 * Per-record spelling merge: mastered/wrong word sets union (a word
 * mastered anywhere stays mastered and leaves the wrong set); aggregate
 * counts merge by max so a stale device cannot rewind them.
 */
export function mergeSpellingProgress(
  localRaw: unknown,
  remoteRaw: unknown
): SpellingProgressState {
  const local = sanitizeSpellingProgress(localRaw);
  const remote = sanitizeSpellingProgress(remoteRaw);
  const masteredWords = Array.from(
    new Set([...remote.masteredWords, ...local.masteredWords])
  ).slice(0, 750);
  const masteredLower = new Set(masteredWords.map((w) => w.toLowerCase()));
  const wrongWords = Array.from(new Set([...remote.wrongWords, ...local.wrongWords]))
    .filter((w) => !masteredLower.has(w.toLowerCase()))
    .slice(0, 750);
  return sanitizeSpellingProgress({
    correctCount: Math.max(local.correctCount, remote.correctCount),
    attemptedCount: Math.max(local.attemptedCount, remote.attemptedCount),
    masteredWords,
    wrongWords,
    updatedAt: Math.max(local.updatedAt ?? 0, remote.updatedAt ?? 0) || undefined
  });
}
