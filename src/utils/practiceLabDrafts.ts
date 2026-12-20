import type { ReadingNoteItem } from './readingModeContent';
import type {
  AcousticTelemetry,
  InstantSpeakingFeedback,
  SpeakingPart
} from '../types/speakingTypes';

export type LabSelectionMode =
  | 'listening_practice'
  | 'reading_practice'
  | 'listening_exam'
  | 'reading_exam'
  | 'writing_exam'
  | 'writing_practice'
  | 'speaking_exam'
  | 'speaking_practice';

const LAST_LAB_SET_PREFIX = 'bandsprint_last_lab_set_v1_';
const LISTENING_PRACTICE_DRAFTS_KEY = 'bandsprint_listening_practice_drafts_v1';
const READING_PRACTICE_DRAFTS_KEY = 'bandsprint_reading_practice_drafts_v1';
const SPEAKING_PRACTICE_DRAFTS_KEY = 'bandsprint_speaking_practice_drafts_v1';
const WRITING_VOLUME_SEL_KEY = 'bandsprint_writing_volume_sel_v1';

export interface ListeningPracticeDraft {
  setId: string;
  activePart: 1 | 2 | 3 | 4;
  userAnswers: Record<number, string>;
  checkedQuestions: Record<number, boolean>;
  elapsedSeconds: number;
  answeredCount: number;
  updatedAt: number;
}

export interface ReadingPracticeDraft {
  setId: string;
  activePart: 1 | 2 | 3;
  activeQuestionIdx: number;
  userAnswers: Record<number, string>;
  checkedQuestions: Record<number, boolean>;
  flaggedQuestions: number[];
  highlights: string[];
  notes: ReadingNoteItem[];
  elapsedSeconds: number;
  answeredCount: number;
  updatedAt: number;
}

export interface SpeakingPracticeTurnSummary {
  questionId: string;
  part: SpeakingPart;
  topic: string;
  questionText: string;
  transcript: string;
  durationSec: number;
  wordCount: number;
  pauseCount?: number | null;
  longPauseCount?: number | null;
  clarityScore?: number;
  acousticMetrics?: AcousticTelemetry;
  sampleAnswer?: string;
  sampleKeyPhrases?: string[];
  mispronouncedWords?: Array<{
    word: string;
    observedIssue: string;
    ipaTarget: string;
    fixTipBn?: string;
  }>;
  aiPronunciationBand?: number | null;
  aiPronunciationSummary?: string;
  feedback?: InstantSpeakingFeedback | null;
}

export interface SpeakingPracticeDraft {
  setId: string;
  activePart: SpeakingPart;
  part1Index: number;
  part3Index: number;
  practiceNotes: string;
  showStudyClock: boolean;
  showPart2Outline: boolean;
  part2GuidePhase: 'prep' | 'talk';
  volumePromptVol: number | null;
  turns: Record<string, SpeakingPracticeTurnSummary>;
  answeredCount: number;
  updatedAt: number;
}

export interface WritingVolumeSelection {
  volume: number;
  taskCategory: 'task2' | 'task1_ac' | 'task1_gt';
  updatedAt: number;
}

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function loadLastLabSetId(mode: LabSelectionMode): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(`${LAST_LAB_SET_PREFIX}${mode}`) || null;
  } catch {
    return null;
  }
}

export function saveLastLabSetId(mode: LabSelectionMode, setId: string): void {
  if (typeof localStorage === 'undefined' || !setId) return;
  try {
    localStorage.setItem(`${LAST_LAB_SET_PREFIX}${mode}`, setId);
  } catch {}
}

export function loadAllListeningPracticeDrafts(): Record<string, ListeningPracticeDraft> {
  const map = safeReadJson<Record<string, ListeningPracticeDraft>>(LISTENING_PRACTICE_DRAFTS_KEY, {});
  return map && typeof map === 'object' ? map : {};
}

export function getListeningPracticeDraft(setId: string): ListeningPracticeDraft | null {
  return loadAllListeningPracticeDrafts()[setId] || null;
}

export function saveListeningPracticeDraft(draft: ListeningPracticeDraft): void {
  if (!draft.setId) return;
  const all = { ...loadAllListeningPracticeDrafts(), [draft.setId]: draft };
  const sorted = Object.entries(all)
    .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
    .slice(0, 8);
  safeWriteJson(LISTENING_PRACTICE_DRAFTS_KEY, Object.fromEntries(sorted));
}

export function clearListeningPracticeDraft(setId: string): void {
  const all = { ...loadAllListeningPracticeDrafts() };
  delete all[setId];
  safeWriteJson(LISTENING_PRACTICE_DRAFTS_KEY, all);
}

export function loadAllReadingPracticeDrafts(): Record<string, ReadingPracticeDraft> {
  const map = safeReadJson<Record<string, ReadingPracticeDraft>>(READING_PRACTICE_DRAFTS_KEY, {});
  return map && typeof map === 'object' ? map : {};
}

export function getReadingPracticeDraft(setId: string): ReadingPracticeDraft | null {
  return loadAllReadingPracticeDrafts()[setId] || null;
}

export function saveReadingPracticeDraft(draft: ReadingPracticeDraft): void {
  if (!draft.setId) return;
  const all = { ...loadAllReadingPracticeDrafts(), [draft.setId]: draft };
  const sorted = Object.entries(all)
    .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
    .slice(0, 8);
  safeWriteJson(READING_PRACTICE_DRAFTS_KEY, Object.fromEntries(sorted));
}

export function clearReadingPracticeDraft(setId: string): void {
  const all = { ...loadAllReadingPracticeDrafts() };
  delete all[setId];
  safeWriteJson(READING_PRACTICE_DRAFTS_KEY, all);
}

export function loadAllSpeakingPracticeDrafts(): Record<string, SpeakingPracticeDraft> {
  const map = safeReadJson<Record<string, SpeakingPracticeDraft>>(SPEAKING_PRACTICE_DRAFTS_KEY, {});
  return map && typeof map === 'object' ? map : {};
}

export function getSpeakingPracticeDraft(setId: string): SpeakingPracticeDraft | null {
  return loadAllSpeakingPracticeDrafts()[setId] || null;
}

export function saveSpeakingPracticeDraft(draft: SpeakingPracticeDraft): void {
  if (!draft.setId) return;
  const cleanTurns: Record<string, SpeakingPracticeTurnSummary> = {};
  for (const [key, turn] of Object.entries(draft.turns || {})) {
    if (!turn || typeof turn !== 'object') continue;
    cleanTurns[key] = {
      questionId: turn.questionId,
      part: turn.part,
      topic: turn.topic,
      questionText: turn.questionText,
      transcript: turn.transcript || '',
      durationSec: Math.max(0, Number(turn.durationSec) || 0),
      wordCount: Math.max(0, Number(turn.wordCount) || 0),
      pauseCount: turn.pauseCount ?? null,
      longPauseCount: turn.longPauseCount ?? null,
      clarityScore: turn.clarityScore,
      acousticMetrics: turn.acousticMetrics,
      sampleAnswer: turn.sampleAnswer,
      sampleKeyPhrases: turn.sampleKeyPhrases,
      mispronouncedWords: turn.mispronouncedWords,
      aiPronunciationBand: turn.aiPronunciationBand ?? null,
      aiPronunciationSummary: turn.aiPronunciationSummary,
      feedback: turn.feedback ?? null
    };
  }
  const cleanDraft: SpeakingPracticeDraft = {
    ...draft,
    volumePromptVol:
      typeof draft.volumePromptVol === 'number' &&
      draft.volumePromptVol >= 10 &&
      draft.volumePromptVol <= 21
        ? Math.round(draft.volumePromptVol)
        : null,
    turns: cleanTurns,
    answeredCount: Object.keys(cleanTurns).length,
    updatedAt: draft.updatedAt || Date.now()
  };
  const all = { ...loadAllSpeakingPracticeDrafts(), [draft.setId]: cleanDraft };
  const sorted = Object.entries(all)
    .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
    .slice(0, 8);
  safeWriteJson(SPEAKING_PRACTICE_DRAFTS_KEY, Object.fromEntries(sorted));
}

export function clearSpeakingPracticeDraft(setId: string): void {
  const all = { ...loadAllSpeakingPracticeDrafts() };
  delete all[setId];
  safeWriteJson(SPEAKING_PRACTICE_DRAFTS_KEY, all);
}

export function loadWritingVolumeSelection(): WritingVolumeSelection {
  const raw = safeReadJson<WritingVolumeSelection | null>(WRITING_VOLUME_SEL_KEY, null);
  const vol =
    raw && typeof raw.volume === 'number' && raw.volume >= 10 && raw.volume <= 21
      ? Math.round(raw.volume)
      : 21;
  const cat =
    raw && (raw.taskCategory === 'task1_ac' || raw.taskCategory === 'task1_gt' || raw.taskCategory === 'task2')
      ? raw.taskCategory
      : 'task2';
  return {
    volume: vol,
    taskCategory: cat,
    updatedAt: raw?.updatedAt || 0
  };
}

export function saveWritingVolumeSelection(sel: WritingVolumeSelection): void {
  safeWriteJson(WRITING_VOLUME_SEL_KEY, {
    volume: Math.max(10, Math.min(21, Math.round(sel.volume))),
    taskCategory: sel.taskCategory,
    updatedAt: sel.updatedAt || Date.now()
  });
}
