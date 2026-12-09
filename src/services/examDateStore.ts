import { useEffect, useState } from 'react';
import type { UserProfile } from '../types';
import { loadDiagnosticResult } from './diagnosticResultStore';
import { getActiveUser, saveUser } from '../utils/userStorage';

export const EXAM_SETUP_STORAGE_KEY = 'bandsprint_exam_setup_v1';
export const EXAM_DATE_UPDATED_EVENT = 'bandsprint_exam_date_updated';

const ONBOARDING_SURVEY_STORAGE_KEY = 'bandsprint_onboarding_survey_v1';

export interface ExamDateSnapshot {
  examDate: string | null;
  isScheduled: boolean;
  formattedDate: string;
  daysRemaining: number | null;
  statusLabel: string;
}

export function isValidExamDateString(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return false;
  return (
    parsed.getFullYear() === y &&
    parsed.getMonth() + 1 === m &&
    parsed.getDate() === d
  );
}

/**
 * Whole calendar days from today (local midnight) until the exam date,
 * or null when unscheduled / invalid / already passed.
 */
export function calculateDaysUntilExam(
  examDate: string | null | undefined,
  referenceDate?: Date
): number | null {
  if (!isValidExamDateString(examDate)) return null;
  const today = referenceDate ? new Date(referenceDate) : new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${examDate}T00:00:00`);
  const diff = Math.round((target.getTime() - today.getTime()) / 86400000);
  return diff >= 0 ? diff : null;
}

/** e.g. "12 Dec 2026", or "Not scheduled" when no valid date is saved. */
export function formatExamDateLabel(examDate: string | null | undefined): string {
  if (!isValidExamDateString(examDate)) return 'Not scheduled';
  const d = new Date(`${examDate}T00:00:00`);
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Single authoritative reader for the learner's exam date.
 * Primary source is the learner's saved exam setup (`bandsprint_exam_setup_v1`).
 * When saved exam setup explicitly records `examDate: null`, returns `null`
 * so screens never resurrect stale dates or invent a countdown.
 * Only when saved exam setup does not exist yet does it check profile/diagnostic/survey.
 */
export function getSavedExamDate(userOverride?: UserProfile | null): string | null {
  if (typeof localStorage !== 'undefined') {
    try {
      const rawSetup = localStorage.getItem(EXAM_SETUP_STORAGE_KEY);
      if (rawSetup) {
        const parsed = JSON.parse(rawSetup) as Record<string, unknown> | null;
        if (parsed && typeof parsed === 'object' && 'examDate' in parsed) {
          return isValidExamDateString(parsed.examDate) ? parsed.examDate : null;
        }
      }
    } catch {
      // ignore malformed storage
    }
  }

  try {
    const active = userOverride ?? (typeof localStorage !== 'undefined' ? getActiveUser() : null);
    if (isValidExamDateString(active?.progress?.examDate)) {
      return active.progress.examDate;
    }
  } catch {
    // ignore storage errors
  }

  if (typeof localStorage !== 'undefined') {
    try {
      const diag = loadDiagnosticResult();
      if (isValidExamDateString(diag?.examDate)) {
        return diag.examDate;
      }
    } catch {
      // ignore storage errors
    }

    try {
      const rawSurvey = localStorage.getItem(ONBOARDING_SURVEY_STORAGE_KEY);
      if (rawSurvey) {
        const parsedSurvey = JSON.parse(rawSurvey) as { examDate?: unknown } | null;
        if (isValidExamDateString(parsedSurvey?.examDate)) {
          return parsedSurvey.examDate;
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  return null;
}

export function getExamDateSnapshot(userOverride?: UserProfile | null): ExamDateSnapshot {
  const examDate = getSavedExamDate(userOverride);
  const daysRemaining = calculateDaysUntilExam(examDate);
  const formattedDate = formatExamDateLabel(examDate);
  const isScheduled = examDate !== null && daysRemaining !== null;
  const statusLabel = examDate
    ? daysRemaining !== null
      ? `${formattedDate} (${daysRemaining}d)`
      : `${formattedDate} (Passed)`
    : 'Not scheduled';

  return {
    examDate,
    isScheduled,
    formattedDate,
    daysRemaining,
    statusLabel,
  };
}

export function notifyExamDateUpdated(examDate: string | null): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(EXAM_DATE_UPDATED_EVENT, { detail: { examDate } })
  );
}

/**
 * Updates the saved exam date in the learner's saved exam setup and mirrors it
 * to the active user profile, broadcasting an immediate UI refresh event.
 */
export function setSavedExamDate(
  examDate: string | null,
  options?: { skipCloud?: boolean }
): string | null {
  const cleanDate = isValidExamDateString(examDate) ? examDate : null;

  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(EXAM_SETUP_STORAGE_KEY);
      const existing = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      const nextSetup = {
        targetBand: typeof existing?.targetBand === 'number' ? existing.targetBand : 7.0,
        examMode: existing?.examMode === 'General Training' ? 'General Training' : 'Academic',
        mockSetId: typeof existing?.mockSetId === 'string' ? existing.mockSetId : 'practice-16',
        scope: typeof existing?.scope === 'string' ? existing.scope : 'full',
        ...existing,
        examDate: cleanDate,
      };
      localStorage.setItem(EXAM_SETUP_STORAGE_KEY, JSON.stringify(nextSetup));

      const user = getActiveUser();
      if (user && user.progress) {
        user.progress.examDate = cleanDate || undefined;
        saveUser(user);
      }

      if (!options?.skipCloud && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('bandsprint_exam_setup_saved', { detail: nextSetup })
        );
      }
    } catch {
      // storage unavailable
    }
  }

  notifyExamDateUpdated(cleanDate);
  return cleanDate;
}

export function subscribeToExamDate(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const events = [
    EXAM_DATE_UPDATED_EVENT,
    'bandsprint_exam_setup_saved',
    'bandsprint_cloud_sync_updated',
    'bandsprint_diagnostic_saved',
    'bandsprint_onboarding_survey_saved',
    'user_auth_updated',
    'user_progress_updated',
    'storage',
  ];
  for (const evt of events) {
    window.addEventListener(evt, onChange);
  }
  return () => {
    for (const evt of events) {
      window.removeEventListener(evt, onChange);
    }
  };
}

export function useExamDate(userOverride?: UserProfile | null): ExamDateSnapshot {
  const [snapshot, setSnapshot] = useState<ExamDateSnapshot>(() =>
    getExamDateSnapshot(userOverride)
  );

  useEffect(() => {
    setSnapshot(getExamDateSnapshot(userOverride));
  }, [userOverride, userOverride?.id, userOverride?.progress?.examDate]);

  useEffect(() => {
    const sync = () => setSnapshot(getExamDateSnapshot(userOverride));
    return subscribeToExamDate(sync);
  }, [userOverride]);

  return snapshot;
}
