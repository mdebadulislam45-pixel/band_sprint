import { useEffect, useRef, useCallback } from 'react';
import { getUserScopedKey } from '../utils/userStorage';

export interface CDIELTSSessionData {
  /** Provenance: which room mode produced this cache. Absent = legacy
   *  unprovenanced — a strict CD room must not restore it as exam work. */
  mode?: 'cd_exam' | 'practice';
  selectedSetIdx: number;
  activeSkill: 'reading' | 'listening' | 'writing';
  userAnswers: Record<number, string>;
  flaggedQuestions: number[];
  task1Essay: string;
  task2Essay: string;
  timeRemainingSec: number;
  /** Absolute epoch-ms deadline; remaining is derived, never the truth. */
  deadlineAt?: number;
  skillTimeLedger?: Record<string, number>;
  expiredSkills?: string[];
  /** Sections finished in strict sequential order; locked on restore. */
  completedSections?: string[];
  highlights: string[];
  underlines?: string[];
  notes: any[];
  savedAtTimestamp?: number;
}

const getAutoSaveKey = () => getUserScopedKey('cdielts_session_data');

/**
 * Custom React hook for the CD-IELTS simulator that performs a background save
 * of the user's progress into localStorage every 30 seconds (and on beforeunload),
 * including question answers, essays, notes, highlights, and countdown timer state.
 */
export function useCDIELTSAutoSave(
  data: CDIELTSSessionData,
  options: {
    intervalMs?: number;
    enabled?: boolean;
    onAutoSaveSuccess?: (timestampFormatted: string) => void;
  } = {}
) {
  const { intervalMs = 30000, enabled = true, onAutoSaveSuccess } = options;
  const dataRef = useRef<CDIELTSSessionData>(data);

  // Synchronize latest state into ref to avoid resetting the timer on every keystroke
  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const saveToStorage = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      const current = dataRef.current;
      const payload: CDIELTSSessionData = {
        ...current,
        savedAtTimestamp: Date.now()
      };
      localStorage.setItem(getAutoSaveKey(), JSON.stringify(payload));
      const timeStr = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
      onAutoSaveSuccess?.(timeStr);
    } catch (err) {
      console.warn('Failed to auto-save CD-IELTS simulator state to localStorage:', err);
    }
  }, [onAutoSaveSuccess]);

  // Debounced reactive save whenever answers, flags, highlights, notes, or essays change
  useEffect(() => {
    if (!enabled) return;
    const debounceTimer = window.setTimeout(() => {
      saveToStorage();
    }, 350);
    return () => {
      window.clearTimeout(debounceTimer);
    };
  }, [
    enabled,
    saveToStorage,
    data.selectedSetIdx,
    data.activeSkill,
    data.userAnswers,
    data.flaggedQuestions,
    data.task1Essay,
    data.task2Essay,
    data.highlights,
    data.underlines,
    data.notes
  ]);

  // 30-Second recurring interval timer
  useEffect(() => {
    if (!enabled) return;

    const timer = window.setInterval(() => {
      saveToStorage();
    }, intervalMs);

    return () => {
      window.clearInterval(timer);
    };
  }, [enabled, intervalMs, saveToStorage]);

  // Accidental tab close / browser refresh beforeunload safety hook
  useEffect(() => {
    if (typeof window === 'undefined' || !enabled) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      saveToStorage();
      const current = dataRef.current;
      const hasContent =
        (current.task1Essay && current.task1Essay.trim().length > 0) ||
        (current.task2Essay && current.task2Essay.trim().length > 0) ||
        (current.userAnswers && Object.keys(current.userAnswers).length > 0);

      if (hasContent) {
        e.preventDefault();
        e.returnValue = '';
        return '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [enabled, saveToStorage]);

  return { saveNow: saveToStorage };
}
