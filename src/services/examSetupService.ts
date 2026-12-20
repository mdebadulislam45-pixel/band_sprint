import { loadDiagnosticResult } from '../services/diagnosticResultStore';
import { getActiveUser, saveUser } from '../utils/userStorage';
import {
  EXAM_SETUP_STORAGE_KEY,
  calculateDaysUntilExam,
  formatExamDateLabel,
  getSavedExamDate,
  isValidExamDateString,
  notifyExamDateUpdated,
} from './examDateStore';

export type ExamMode = 'Academic' | 'General Training';
export type ExamScope = 'full' | 'listening' | 'reading' | 'writing' | 'speaking';

export interface ExamSetup {
  /** Aim band, 4.0–9.0 in 0.5 steps. */
  targetBand: number;
  /** Exam date (YYYY-MM-DD) or null when the student has no date yet. */
  examDate: string | null;
  examMode: ExamMode;
  mockSetId: string;
  scope: ExamScope;
}

export { EXAM_SETUP_STORAGE_KEY };

export const AIM_BANDS: number[] = [4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9];

export const MODULE_TIMINGS: Record<ExamScope, { label: string; minutes: string }> = {
  full: { label: 'Full mock test', minutes: 'Listening ~30 min · Reading 60 min · Writing 60 min · Speaking 11–14 min' },
  listening: { label: 'Listening only', minutes: '~30 min audio + 2 min to check your answers' },
  reading: { label: 'Reading only', minutes: '60 min · 3 passages · 40 questions' },
  writing: { label: 'Writing only', minutes: '60 min · Task 1 (20 min) + Task 2 (40 min)' },
  speaking: { label: 'Speaking only', minutes: '11–14 min · Part 1, Part 2 & Part 3' },
};

export const BAND_RAW_SCORE: Record<number, { min: number; max: number }> = {
  4: { min: 10, max: 12 },
  4.5: { min: 13, max: 15 },
  5: { min: 16, max: 19 },
  5.5: { min: 20, max: 22 },
  6: { min: 23, max: 25 },
  6.5: { min: 26, max: 29 },
  7: { min: 30, max: 31 },
  7.5: { min: 32, max: 34 },
  8: { min: 35, max: 36 },
  8.5: { min: 37, max: 38 },
  9: { min: 39, max: 40 },
};

export function correctAnswersNeeded(band: number): string {
  const range = BAND_RAW_SCORE[band];
  if (!range) return '—';
  return `${range.min}–${range.max}`;
}

export const DEFAULT_EXAM_SETUP: ExamSetup = {
  targetBand: 7.0,
  examDate: null,
  examMode: 'Academic',
  mockSetId: 'practice-16',
  scope: 'full',
};

function normaliseBand(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : DEFAULT_EXAM_SETUP.targetBand;
  const rounded = Math.round(n * 2) / 2;
  return Math.min(9, Math.max(4, rounded));
}

const KNOWN_MOCK_SET_IDS = new Set([
  'gt-test-1',
  'practice-16',
  'practice-17',
  'practice-18',
  'bc-practice-3',
]);

function sanitiseSetup(raw: unknown): ExamSetup {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<ExamSetup>;
  return {
    targetBand: normaliseBand(r.targetBand),
    examDate: isValidExamDateString(r.examDate) ? r.examDate : null,
    examMode: r.examMode === 'General Training' ? 'General Training' : 'Academic',
    mockSetId: typeof r.mockSetId === 'string' && KNOWN_MOCK_SET_IDS.has(r.mockSetId) ? r.mockSetId : DEFAULT_EXAM_SETUP.mockSetId,
    scope: ['full', 'listening', 'reading', 'writing', 'speaking'].includes(r.scope as string)
      ? (r.scope as ExamScope)
      : 'full',
  };
}

/** Single unified source of truth for the exam date across all storage layers. */
export function getUnifiedExamDate(): string | null {
  return getSavedExamDate();
}

/**
 * Loads the saved exam setup. When nothing is saved yet, pre-fills the aim
 * band, exam date and exam type from the unified source of truth or diagnostic result.
 */
export function loadExamSetup(): ExamSetup {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(EXAM_SETUP_STORAGE_KEY) : null;
    if (raw) {
      return sanitiseSetup(JSON.parse(raw));
    }
  } catch {
    // fall through
  }

  const unifiedDate = getSavedExamDate();
  const diag = typeof localStorage !== 'undefined' ? loadDiagnosticResult() : null;
  const targetExamDate = unifiedDate || (isValidExamDateString(diag?.examDate) ? diag.examDate : null);

  if (targetExamDate || diag) {
    return sanitiseSetup({
      targetBand: diag?.targetBand ?? DEFAULT_EXAM_SETUP.targetBand,
      examDate: targetExamDate,
      examMode: diag?.examType ?? DEFAULT_EXAM_SETUP.examMode,
      mockSetId: diag?.examType === 'General Training' ? 'gt-test-1' : 'practice-16',
      scope: 'full',
    });
  }

  return { ...DEFAULT_EXAM_SETUP };
}

export function saveExamSetup(
  setup: ExamSetup,
  options?: { skipCloud?: boolean }
): void {
  const clean = sanitiseSetup(setup);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(EXAM_SETUP_STORAGE_KEY, JSON.stringify(clean));
      const user = getActiveUser();
      if (user && user.progress) {
        user.progress.examDate = clean.examDate || undefined;
        saveUser(user);
      }
    }
  } catch {
    // storage unavailable
  }
  notifyExamDateUpdated(clean.examDate);
  if (!options?.skipCloud && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bandsprint_exam_setup_saved', { detail: clean }));
  }
}

export function clearExamSetup(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(EXAM_SETUP_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
  notifyExamDateUpdated(getSavedExamDate());
}

/** Whole days until the exam date, or null when no date is set / date is past. */
export function daysUntilExam(examDate: string | null): number | null {
  return calculateDaysUntilExam(examDate);
}

/** e.g. "12 Dec 2026", or "Not scheduled". */
export function formatExamDate(examDate: string | null): string {
  return formatExamDateLabel(examDate);
}
