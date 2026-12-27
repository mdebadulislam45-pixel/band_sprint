import {
  convertListeningRawScoreToBand,
  convertAcademicReadingRawScoreToBand,
  convertGeneralTrainingReadingRawScoreToBand
} from './ieltsBandConversion';

export type ByobModule = 'listening' | 'reading_academic' | 'reading_gt';

export const BYOB_ATTEMPTS_KEY = 'bandsprint_byob_attempts_v1';
export const BYOB_ATTEMPTS_EVENT = 'bandsprint_byob_attempts_updated';

export interface ByobAttemptRecord {
  id: string;
  volume: number; // 10 - 21
  testNumber: 1 | 2 | 3 | 4;
  module: ByobModule;
  answeredCount: number;
  correctCount: number | null;
  bandScore: number | null;
  durationSeconds: number;
  flaggedCount: number;
  completedAt: number;
}

export const CAMBRIDGE_VOLUMES: number[] = Array.from({ length: 12 }, (_, i) => 21 - i); // 21..10

/**
 * Standard indicative IELTS raw (/40) -> Band conversion.
 * Delegates to the canonical tables in ieltsBandConversion so BYOB /
 * practice-paper bands can never drift from mock Listening/Reading
 * bands (the previous local copy inflated low raw scores, e.g.
 * Listening 1/40 -> 2.0 and GT Reading 2-3/40 -> 2.0).
 * Raw 0 returns 0.0 here for storage compatibility; callers that need
 * attempted-vs-unattempted semantics use evaluateRawScoreDetailed.
 */
export function convertRawToIeltsBand(rawScore: number, module: ByobModule): number {
  if (typeof rawScore !== 'number' || !Number.isFinite(rawScore) || rawScore <= 0) return 0;
  const raw = Math.min(40, Math.floor(rawScore));
  if (module === 'listening') return convertListeningRawScoreToBand(raw);
  if (module === 'reading_gt') return convertGeneralTrainingReadingRawScoreToBand(raw);
  return convertAcademicReadingRawScoreToBand(raw);
}

export function normalizeAnswerToken(value: string): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Parses a pasted answer key separated by newlines, commas, or numbered lines (e.g., "1. forest").
 */
export function parseAnswerKeyText(rawText: string): Record<number, string> {
  const result: Record<number, string> = {};
  const lines = String(rawText ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 1 && lines[0].includes(',')) {
    lines[0]
      .split(',')
      .map((s) => s.trim())
      .forEach((entry, idx) => {
        if (idx < 40 && entry) result[idx + 1] = entry.replace(/^\d+[\.\)\-:\s]+/, '').trim();
      });
    return result;
  }

  let seq = 1;
  for (const line of lines) {
    const numbered = line.match(/^(\d{1,2})\s*[\.\)\-:]\s*(.+)$/);
    if (numbered) {
      const qNum = Number(numbered[1]);
      if (qNum >= 1 && qNum <= 40) {
        result[qNum] = numbered[2].trim();
        seq = qNum + 1;
      }
    } else if (seq <= 40) {
      result[seq] = line;
      seq += 1;
    }
  }
  return result;
}

export function loadByobAttempts(): ByobAttemptRecord[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(BYOB_ATTEMPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ByobAttemptRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveByobAttempt(record: ByobAttemptRecord): ByobAttemptRecord[] {
  const next = [record, ...loadByobAttempts()].slice(0, 50);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(BYOB_ATTEMPTS_KEY, JSON.stringify(next));
    } catch {}
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(BYOB_ATTEMPTS_EVENT, { detail: next }));
  }
  return next;
}
