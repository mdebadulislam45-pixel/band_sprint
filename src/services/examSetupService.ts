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
  /** Last local change (epoch ms); sync conflict key. Absent on legacy. */
  updatedAt?: number;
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
  // Same fallback every other surface uses (Home/Progress/Barnaby: 7.5),
  // so Practice never shows a different target by default.
  targetBand: 7.5,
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

/** A band is only evidence when it is a real half-band in range. */
export function validTargetBand(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 4 && value <= 9
    ? Math.round(value * 2) / 2
    : null;
}

/**
 * THE target-band precedence, shared by Practice/Home/Progress/Barnaby:
 * signed-in profile (canonical account goal) -> diagnostic -> saved
 * exam setup -> survey -> 7.5 default. Every writer
 * (ExamSetup, diagnostic finish, survey) writes through saveExamSetup,
 * which mirrors into the profile, so the sources converge instead of
 * each page picking its own.
 */
export function resolveTargetBand(sources: {
  diagnosticTargetBand?: number | null;
  profileTargetBand?: number | null;
  savedTargetBand?: number | null;
  surveyTargetBand?: number | null;
}): { targetBand: number; source: 'diagnostic' | 'profile' | 'saved-setup' | 'survey' | 'default' } {
  const order = [
    ['profile', sources.profileTargetBand],
    ['diagnostic', sources.diagnosticTargetBand],
    ['saved-setup', sources.savedTargetBand],
    ['survey', sources.surveyTargetBand],
  ] as const;
  for (const [source, value] of order) {
    const band = validTargetBand(value);
    if (band !== null) return { targetBand: band, source };
  }
  return { targetBand: DEFAULT_EXAM_SETUP.targetBand, source: 'default' };
}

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
    updatedAt:
      typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) && r.updatedAt > 0
        ? Math.floor(r.updatedAt)
        : undefined,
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
  let saved: ExamSetup | null = null;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(EXAM_SETUP_STORAGE_KEY) : null;
    if (raw) saved = sanitiseSetup(JSON.parse(raw));
  } catch {
    // fall through
  }

  const unifiedDate = getSavedExamDate();
  const diag = typeof localStorage !== 'undefined' ? loadDiagnosticResult() : null;
  let profileTargetBand: number | null = null;
  let profileExamMode: ExamMode | null = null;
  try {
    const user = getActiveUser();
    if (user && user.id && user.id !== 'default_candidate') {
      profileTargetBand = validTargetBand(user.progress?.targetBand);
      if (user.progress?.intendedFormat === 'Academic' || user.progress?.intendedFormat === 'General Training') {
        profileExamMode = user.progress.intendedFormat;
      }
    }
  } catch {
    // storage unavailable
  }
  // Never let a stale saved setup outrank the diagnostic/profile goal:
  // Practice previously showed the saved/default band while Home and
  // Progress showed the profile/diagnostic one.
  const { targetBand } = resolveTargetBand({
    diagnosticTargetBand: diag?.targetBand,
    profileTargetBand,
    savedTargetBand: saved?.targetBand,
  });

  if (saved) {
    // Profile track wins over a stale saved setup (Practice showed
    // General Training while Profile/dashboard showed Academic).
    return {
      ...saved,
      targetBand,
      examMode: profileExamMode ?? saved.examMode,
      examDate: unifiedDate ?? saved.examDate,
    };
  }

  const targetExamDate = unifiedDate || (isValidExamDateString(diag?.examDate) ? diag.examDate : null);
  return sanitiseSetup({
    targetBand,
    examDate: targetExamDate,
    examMode: profileExamMode ?? diag?.examType ?? DEFAULT_EXAM_SETUP.examMode,
    mockSetId: (profileExamMode ?? diag?.examType) === 'General Training' ? 'gt-test-1' : 'practice-16',
    scope: 'full',
  });
}

export function saveExamSetup(
  setup: ExamSetup,
  options?: { skipCloud?: boolean }
): void {
  const clean = sanitiseSetup({
    ...setup,
    // Local edits stamp now; cloud hydration (skipCloud) preserves the
    // remote stamp so a stale snapshot cannot look freshly edited.
    updatedAt: options?.skipCloud ? setup.updatedAt : Date.now()
  });
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(EXAM_SETUP_STORAGE_KEY, JSON.stringify(clean));
      const user = getActiveUser();
      if (user && user.id && user.id !== 'default_candidate' && user.progress) {
        // Write-through: the profile is the same single source, so Home,
        // Progress and Barnaby move with an ExamSetup/diagnostic change.
        user.progress.examDate = clean.examDate || undefined;
        user.progress.targetBand = clean.targetBand;
        // Track write-through too: explicit ExamSetup/header selection
        // becomes the profile track every other surface reads.
        user.progress.intendedFormat = clean.examMode;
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
