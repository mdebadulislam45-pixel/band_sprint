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
 * Standard indicative IELTS raw (/40) -> Band conversion tables.
 */
export function convertRawToIeltsBand(rawScore: number, module: ByobModule): number {
  const raw = Math.max(0, Math.min(40, Math.floor(rawScore)));

  if (module === 'listening') {
    if (raw >= 39) return 9.0;
    if (raw >= 37) return 8.5;
    if (raw >= 35) return 8.0;
    if (raw >= 32) return 7.5;
    if (raw >= 30) return 7.0;
    if (raw >= 26) return 6.5;
    if (raw >= 23) return 6.0;
    if (raw >= 18) return 5.5;
    if (raw >= 16) return 5.0;
    if (raw >= 13) return 4.5;
    if (raw >= 10) return 4.0;
    if (raw >= 8) return 3.5;
    if (raw >= 6) return 3.0;
    if (raw >= 4) return 2.5;
    return raw > 0 ? 2.0 : 0;
  }

  if (module === 'reading_gt') {
    if (raw >= 40) return 9.0;
    if (raw >= 39) return 8.5;
    if (raw >= 37) return 8.0;
    if (raw >= 36) return 7.5;
    if (raw >= 34) return 7.0;
    if (raw >= 32) return 6.5;
    if (raw >= 30) return 6.0;
    if (raw >= 27) return 5.5;
    if (raw >= 23) return 5.0;
    if (raw >= 19) return 4.5;
    if (raw >= 15) return 4.0;
    if (raw >= 12) return 3.5;
    if (raw >= 9) return 3.0;
    if (raw >= 6) return 2.5;
    return raw > 0 ? 2.0 : 0;
  }

  // Academic Reading
  if (raw >= 39) return 9.0;
  if (raw >= 37) return 8.5;
  if (raw >= 35) return 8.0;
  if (raw >= 33) return 7.5;
  if (raw >= 30) return 7.0;
  if (raw >= 27) return 6.5;
  if (raw >= 23) return 6.0;
  if (raw >= 19) return 5.5;
  if (raw >= 15) return 5.0;
  if (raw >= 13) return 4.5;
  if (raw >= 10) return 4.0;
  if (raw >= 8) return 3.5;
  if (raw >= 6) return 3.0;
  if (raw >= 4) return 2.5;
  return raw > 0 ? 2.0 : 0;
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
