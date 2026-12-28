/**
 * Test Paper Library (JumpInto-style organisation, original content).
 * Papers are BandSprint's own Cambridge-style sets — never copied
 * Cambridge book material, and never labelled with Cambridge book
 * numbers. Pure logic so cards/filters/scores are unit-testable.
 */
import type { MockExamSet } from '../types/mockExam';
import type { ExamHistoryRecord } from '../types';

export type LibraryTrack = 'Academic' | 'General Training';
export type LibraryMode = 'exam' | 'practice';
export type LibrarySkill = 'listening' | 'reading' | 'writing' | 'speaking';

export interface TestPaperCard {
  setId: string;
  /**
   * The paper's ACTUAL identity, e.g. "Academic Set 16" for practice-16 —
   * never its ordinal position in the filtered list (the first Academic
   * card used to read "Set 1" while opening Set 16).
   */
  label: string;
  title: string;
  track: LibraryTrack;
  difficulty: string;
  listeningQuestions: number;
  readingQuestions: number;
  listeningSections: number;
  attempts: number;
  bestOverallBand: number | null;
  lastAttemptAt: number | null;
  done: boolean;
}

export const LIBRARY_SKILLS: { id: LibrarySkill; label: string; meta: string; practicePath: string }[] = [
  { id: 'listening', label: 'Listening', meta: '40 Qs · 27–33 min by set', practicePath: '/practice/listening/practice' },
  { id: 'reading', label: 'Reading', meta: '40 Qs · 60 min', practicePath: '/practice/reading/practice' },
  { id: 'writing', label: 'Writing', meta: 'Task 1 & 2 · 60 min', practicePath: '/practice/writing/practice' },
  { id: 'speaking', label: 'Speaking', meta: 'Parts 1–3 · 11–14 min', practicePath: '/practice/speaking/practice' },
];

/**
 * Actual paper identity for a library card, derived from the paper
 * itself (its title/track), never from list position:
 *  - practice-16 "Academic Practice Set 16 · …"      → "Academic Set 16"
 *  - gt-test-1   "General Training Practice Mock 1"  → "General Training Mock 1"
 *  - bc-practice-3 "Advanced Academic Practice Exam 3" → "Advanced Academic Exam 3"
 * Papers whose title carries no Set/Mock/Test/Exam number fall back to
 * the title's first segment — still the paper's own name, not an ordinal.
 */
export function paperIdentityLabel(set: Pick<MockExamSet, 'id' | 'title' | 'format'>): string {
  const track: LibraryTrack =
    set.format === 'General Training' ? 'General Training' : 'Academic';
  const title = String(set.title || '').trim();
  const match = title.match(/\b(Set|Mock|Test|Exam)\s+(\d+)\b/i);
  if (match) {
    const noun = match[1][0].toUpperCase() + match[1].slice(1).toLowerCase();
    const advanced = /\badvanced\b/i.test(title) && track === 'Academic' ? 'Advanced ' : '';
    return `${advanced}${track} ${noun} ${match[2]}`;
  }
  const head = title.split('·')[0].trim();
  return head || `${track} paper (${set.id})`;
}

/** Practice-room path carrying the exact chosen paper as ?set=. */
export function libraryPracticePath(skill: LibrarySkill, setId: string): string {
  const base = LIBRARY_SKILLS.find((s) => s.id === skill)?.practicePath;
  if (!base) return '/practice';
  return setId ? `${base}?set=${encodeURIComponent(setId)}` : base;
}

export function difficultyLabel(level?: string): string {
  const l = (level || '').toUpperCase().replace(/\s+/g, '');
  // Preserve the paper's full CEFR range: B2-C1 cards must not read
  // plain C1 while the selector above reads B2-C1 (Gemini 7.3).
  if (l.includes('B2') && l.includes('C1')) return 'Hard · B2–C1';
  if (l.includes('B1') && l.includes('B2')) return 'Foundation · B1–B2';
  if (l.includes('C1')) return 'Hard · C1';
  if (l.includes('B2')) return 'Medium · B2';
  if (l.includes('B1')) return 'Foundation · B1';
  return level ? `Level ${level}` : 'Full test level';
}

/** Best overall band + attempts for one paper; only records stamped with
 *  that setId count (older records without a setId are never guessed). */
export function paperHistory(
  history: ExamHistoryRecord[],
  setId: string
): { attempts: number; bestOverallBand: number | null; lastAttemptAt: number | null } {
  const mine = history.filter((h) => h.setId === setId);
  const bands = mine
    .map((h) => h.overallBand)
    .filter((b): b is number => typeof b === 'number' && Number.isFinite(b));
  return {
    attempts: mine.length,
    bestOverallBand: bands.length ? Math.max(...bands) : null,
    lastAttemptAt: mine.length ? Math.max(...mine.map((h) => h.timestamp || 0)) : null,
  };
}

export function buildTestPaperCards(
  sets: MockExamSet[],
  history: ExamHistoryRecord[]
): TestPaperCard[] {
  return sets.map((set) => {
    const track: LibraryTrack =
      set.format === 'General Training' ? 'General Training' : 'Academic';
    const hist = paperHistory(history, set.id);
    return {
      setId: set.id,
      label: paperIdentityLabel(set),
      title: set.title,
      track,
      difficulty: difficultyLabel(set.level),
      listeningQuestions: set.questions.filter((q) => q.section === 'listening').length,
      readingQuestions: set.questions.filter((q) => q.section === 'reading').length,
      listeningSections: set.listeningSections
        ? Object.values(set.listeningSections).filter((s) => s.isAvailable).length
        : 0,
      attempts: hist.attempts,
      bestOverallBand: hist.bestOverallBand,
      lastAttemptAt: hist.lastAttemptAt,
      done: hist.attempts > 0,
    };
  });
}

export function filterCardsByTrack(
  cards: TestPaperCard[],
  track: LibraryTrack | 'All'
): TestPaperCard[] {
  return track === 'All' ? cards : cards.filter((c) => c.track === track);
}

/** In-progress CD session → resume target, or null. */
export function resumeTargetFromSession(raw: string | null): {
  setId: string | null;
  stage: LibrarySkill;
  standaloneSkill: boolean;
} | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw);
    if (!s || s.mode !== 'cd_exam') return null;
    const stage = s.stage;
    if (!['listening', 'reading', 'writing', 'speaking'].includes(stage)) return null;
    const completed: string[] = Array.isArray(s.completedSections) ? s.completedSections : [];
    const unassessed: string[] = Array.isArray(s.unassessedSkills) ? s.unassessedSkills : [];
    const order: string[] = Array.isArray(s.sectionOrder) ? s.sectionOrder : [stage];
    if (order.every((x) => completed.includes(x) || unassessed.includes(x))) return null;
    return {
      setId: typeof s.setId === 'string' ? s.setId : null,
      stage,
      standaloneSkill: Boolean(s.standaloneSkill),
    };
  } catch {
    return null;
  }
}

/**
 * Persisted absolute deadline for the resume banner. The banner must
 * show the REAL remaining time (deadline - now, ticking), never a
 * snapshot taken when the session was saved — the CD clock kept
 * running while the candidate was away. Returns null for legacy
 * sessions without a persisted deadline (banner then shows no timer
 * rather than inventing one). The deadline is for the first open
 * stage, matching how the exam room restores sequencing.
 */
export function resumeDeadlineFromSession(raw: string | null): {
  stage: LibrarySkill;
  deadlineAt: number;
} | null {
  const target = resumeTargetFromSession(raw);
  if (!target || !raw) return null;
  try {
    const s = JSON.parse(raw);
    const completed: string[] = Array.isArray(s.completedSections) ? s.completedSections : [];
    const unassessed: string[] = Array.isArray(s.unassessedSkills) ? s.unassessedSkills : [];
    const order: string[] = Array.isArray(s.sectionOrder) ? s.sectionOrder : [target.stage];
    const openStage =
      order.find((x) => !completed.includes(x) && !unassessed.includes(x)) || target.stage;
    const deadlines =
      s.deadlines && typeof s.deadlines === 'object'
        ? (s.deadlines as Record<string, unknown>)
        : {};
    const rawDeadline = deadlines[openStage] ?? deadlines[target.stage];
    if (typeof rawDeadline !== 'number' || !Number.isFinite(rawDeadline) || rawDeadline <= 0) {
      return null;
    }
    const stage = (['listening', 'reading', 'writing', 'speaking'].includes(openStage)
      ? openStage
      : target.stage) as LibrarySkill;
    return { stage, deadlineAt: rawDeadline };
  } catch {
    return null;
  }
}

/** Remaining seconds from an absolute deadline; 0 once expired. */
export function resumeRemainingSec(deadlineAt: number, now: number): number {
  if (!Number.isFinite(deadlineAt) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.ceil((deadlineAt - now) / 1000));
}

/** h:mm:ss at/over an hour, else mm:ss — same shape as the exam clock. */
export function formatResumeTimer(remainingSec: number): string {
  const total = Math.max(0, Math.floor(remainingSec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const mm = String(m).padStart(2, '0');
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}
