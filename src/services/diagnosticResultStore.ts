/**
 * Diagnostic result storage — tiny standalone module.
 *
 * Kept separate from the DiagnosticTest component on purpose: the exam setup
 * service, dashboard and study plan only need to READ the saved result. If
 * they imported it from DiagnosticTest.tsx, the bundler would drag the whole
 * diagnostic component (and its heavy imports) into their chunks.
 */

import { recordCompletionActivity, XP_DIAGNOSTIC } from './streakService';

export type DiagnosticSkill = 'listening' | 'reading' | 'writing' | 'speaking';

export type SpeakingRatingKey = 'fluency' | 'vocabulary' | 'grammar' | 'pronunciation';

export const SPEAKING_RATING_KEYS: SpeakingRatingKey[] = [
  'fluency',
  'vocabulary',
  'grammar',
  'pronunciation'
];

/**
 * Speaking self-rating evidence: only sliders the learner actually moved
 * count. Untouched sliders (still at their default) are not a self-rated
 * baseline — with none touched there is no speaking band at all (null),
 * never a fabricated mid-scale estimate.
 */
export function deriveDiagnosticSpeaking(
  ratings: Record<SpeakingRatingKey, number>,
  touchedKeys: readonly SpeakingRatingKey[]
): { band: number | null; selfRated: boolean; touchedKeys: SpeakingRatingKey[] } {
  const touched = SPEAKING_RATING_KEYS.filter((k) => touchedKeys.includes(k));
  if (touched.length === 0) return { band: null, selfRated: false, touchedKeys: [] };
  const avg =
    touched.reduce((sum, k) => {
      const v = ratings[k];
      return sum + (typeof v === 'number' && Number.isFinite(v) ? Math.min(5, Math.max(1, v)) : 3);
    }, 0) / touched.length;
  const raw = 3.0 + (avg - 1) * 1.125;
  const band = Math.min(9, Math.max(1, Math.round(raw * 2) / 2));
  return { band, selfRated: true, touchedKeys: touched };
}

export interface DiagnosticResult {
  id: string;
  createdAt: number;
  targetBand: number;
  examDate: string;
  dailyMinutes: number;
  examType: 'Academic' | 'General Training';
  scores: Record<DiagnosticSkill, number> & { overall: number };
  correct: { listening: number; reading: number };
  weakest: DiagnosticSkill;
  writingWords: number;
  speakingRecorded: boolean;
  /** False when no speaking slider was touched — scores.speaking is then 0
   *  (not evidenced) and must never read as a self-rated baseline.
   *  Absent on legacy records saved before the flag existed. */
  speakingSelfRated?: boolean;
  speakingRatingsTouched?: SpeakingRatingKey[];
  /** Actual elapsed seconds / questions attempted, for honest activity. */
  elapsedSeconds?: number;
  attemptedCount?: number;
}

export const DIAGNOSTIC_STORAGE_KEY = 'bandsprint_diagnostic_result_v1';

const DIAGNOSTIC_SKILLS: DiagnosticSkill[] = ['listening', 'reading', 'writing', 'speaking'];

/** Shape guard: a legacy/corrupt stored record must read as "no diagnostic"
 *  instead of crashing every page that renders scores.overall / weakest. */
export function isValidDiagnosticResult(value: unknown): value is DiagnosticResult {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<DiagnosticResult>;
  const scores = v.scores as Record<string, unknown> | undefined;
  if (!scores || typeof scores !== 'object') return false;
  if (![...DIAGNOSTIC_SKILLS, 'overall'].every(
    (k) => typeof scores[k] === 'number' && Number.isFinite(scores[k] as number)
  )) return false;
  if (!v.weakest || !DIAGNOSTIC_SKILLS.includes(v.weakest)) return false;
  return true;
}

export function loadDiagnosticResult(): DiagnosticResult | null {
  try {
    const raw = localStorage.getItem(DIAGNOSTIC_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidDiagnosticResult(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveDiagnosticResult(
  res: DiagnosticResult,
  options?: { skipCloud?: boolean }
): void {
  try {
    localStorage.setItem(DIAGNOSTIC_STORAGE_KEY, JSON.stringify(res));
  } catch {
    // Private mode / full storage — the result simply is not persisted.
  }
  if (!options?.skipCloud) {
    // A real completion (not a cloud restore) logs XP/minutes once, keyed by
    // the diagnostic id; minutes only from measured elapsed time.
    try {
      recordCompletionActivity({
        source: 'diagnostic',
        completionId: res.id,
        xp: XP_DIAGNOSTIC,
        elapsedSeconds: res.elapsedSeconds,
        attemptedCount:
          res.attemptedCount ??
          (res.correct.listening + res.correct.reading > 0 || res.writingWords > 0 ? 1 : 0)
      });
    } catch {
      // Activity logging must never block saving the result.
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bandsprint_diagnostic_saved', { detail: res }));
    }
  }
}
