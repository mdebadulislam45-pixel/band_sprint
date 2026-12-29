/**
 * Saved practice sessions — ONE collector for every "resume" surface.
 *
 * Dashboard skill cards, the dashboard resume strip and the Practice
 * hub resume strip previously read different stores (the dashboard
 * read only profile.activeSession, which nothing writes, while
 * Practice read the local draft stores), so a saved Set 16 draft
 * showed on Practice while the dashboard skill card still said
 * "No attempts yet" and offered no resume. Every surface now reads
 * this list, so they cannot disagree about what is saved.
 *
 * Sources (all on-device drafts with real answered/written content;
 * empty drafts never count as an attempt):
 *  - Vol 10–21 practice paper drafts (Listening/Reading)
 *  - Listening/Reading/Speaking practice-lab drafts (by set id)
 *  - CD Reading exam draft (user-scoped key, timed exam)
 *  - Writing draft (CD room store and/or Practice lab store — the
 *    Practice room mirrors into both, so they collapse to ONE
 *    session, newest wins, instead of two resume cards)
 *
 * Reads raw localStorage keys instead of importing the paper/lab
 * modules, so the dashboard chunk does not pull the paper content
 * pools in just to list drafts.
 */

export type SavedPracticeSkill = 'listening' | 'reading' | 'writing' | 'speaking';

export interface SavedPracticeSession {
  key: string;
  skill: SavedPracticeSkill;
  skillLabel: string;
  title: string;
  progressLabel: string;
  updatedAt: number;
  route: string;
  /** Selection to restore before navigating, so the room reopens
   *  the exact paper/set the draft belongs to. */
  resume:
    | { kind: 'paper'; volume: number; edition: string; testNumber: number; skill: string; fullLength: boolean }
    | { kind: 'lab-set'; mode: string; setId: string }
    | { kind: 'none' };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const PAPER_DRAFTS_KEY = 'bandsprint_practice_10_21_drafts_v1';
const LAST_PAPER_SELECTION_KEY = 'bandsprint_smart_last_selection_v1';
const LAST_LAB_SET_PREFIX = 'bandsprint_last_lab_set_v1_';
const LISTENING_DRAFTS_KEY = 'bandsprint_listening_practice_drafts_v1';
const READING_DRAFTS_KEY = 'bandsprint_reading_practice_drafts_v1';
const SPEAKING_DRAFTS_KEY = 'bandsprint_speaking_practice_drafts_v1';
const CD_WRITING_DRAFT_KEY = 'cdielts_writing_draft';
const ACTIVE_LAB_DRAFTS_KEY = 'bandsprint_active_lab_drafts_v1';
const CD_READING_EXAM_DRAFT_PREFIX = 'bandsprint_cd_reading_exam_draft_v1_';

export const SAVED_PRACTICE_DRAFT_EVENTS = [
  'bandsprint_practice_10_21_drafts_updated',
  'bandsprint_active_lab_drafts_saved',
  'bandsprint_cloud_sync_updated',
  'storage'
] as const;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function readJson(storage: StorageLike, key: string): unknown {
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function answeredFromAnswers(answers: unknown): number {
  const map = asRecord(answers);
  if (!map) return 0;
  return Object.values(map).filter((v) => String(v ?? '').trim().length > 0).length;
}

function draftAnsweredCount(draft: Record<string, unknown>): number {
  const declared = Math.max(0, Math.round(Number(draft.answeredCount) || 0));
  const fromAnswers = answeredFromAnswers(draft.answers ?? draft.userAnswers);
  return Math.max(declared, fromAnswers);
}

function wordCount(text: unknown): number {
  return typeof text === 'string' ? text.trim().split(/\s+/).filter(Boolean).length : 0;
}

/** practice-16 -> "Set 16"; bc-practice-3 -> "BC Practice 3". */
export function humanizeSetId(setId: string): string {
  const clean = String(setId || '').trim();
  const practiceSet = clean.match(/^practice-(\d+)$/i);
  if (practiceSet) return `Set ${practiceSet[1]}`;
  return clean
    .replace(/^spk-/i, '')
    .replace(/[-_]/g, ' ')
    .replace(/\bbc\b/gi, 'BC')
    .replace(/\bgt\b/gi, 'GT')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim() || 'Saved set';
}

export function collectSavedPracticeSessions(
  storage: StorageLike | null = defaultStorage(),
  userId?: string | null
): SavedPracticeSession[] {
  if (!storage) return [];
  const items: SavedPracticeSession[] = [];

  // Vol 10–21 practice papers.
  const paperDrafts = asRecord(readJson(storage, PAPER_DRAFTS_KEY));
  if (paperDrafts) {
    for (const value of Object.values(paperDrafts)) {
      const d = asRecord(value);
      if (!d) continue;
      const answered = draftAnsweredCount(d);
      if (answered <= 0) continue;
      const skill: SavedPracticeSkill = d.skill === 'reading' ? 'reading' : 'listening';
      const volume = Math.min(21, Math.max(10, Math.round(Number(d.volume) || 21)));
      const testNumber = [1, 2, 3, 4].includes(Number(d.testNumber)) ? Number(d.testNumber) : 1;
      const edition = d.edition === 'General Training' ? 'General Training' : 'Academic';
      const total = Math.max(answered, Math.round(Number(d.totalQuestions) || 0));
      items.push({
        key: `paper:${String(d.paperId || `${volume}-${testNumber}-${skill}`)}:${d.fullLength ? '40' : '12'}`,
        skill,
        skillLabel: skill === 'reading' ? 'Reading' : 'Listening',
        title: `Vol ${volume} · Test ${testNumber} (${edition === 'General Training' ? 'GT' : 'Academic'})`,
        progressLabel: total > 0 ? `${answered}/${total} answered` : `${answered} answered`,
        updatedAt: Math.max(0, Number(d.updatedAt) || 0),
        route: skill === 'reading' ? '/practice/reading/practice' : '/practice/listening/practice',
        resume: { kind: 'paper', volume, edition, testNumber, skill, fullLength: Boolean(d.fullLength) }
      });
    }
  }

  // Practice-lab drafts by set id (Listening / Reading / Speaking).
  const labSources: Array<{
    storageKey: string;
    skill: SavedPracticeSkill;
    skillLabel: string;
    mode: string;
    route: string;
    progress: (answered: number) => string;
    title: (d: Record<string, unknown>) => string;
  }> = [
    {
      storageKey: LISTENING_DRAFTS_KEY,
      skill: 'listening',
      skillLabel: 'Listening',
      mode: 'listening_practice',
      route: '/practice/listening/practice',
      progress: (n) => `${n} answered`,
      title: (d) => humanizeSetId(String(d.setId || ''))
    },
    {
      storageKey: READING_DRAFTS_KEY,
      skill: 'reading',
      skillLabel: 'Reading',
      mode: 'reading_practice',
      route: '/practice/reading/practice',
      progress: (n) => `${n} answered`,
      title: (d) => humanizeSetId(String(d.setId || ''))
    },
    {
      storageKey: SPEAKING_DRAFTS_KEY,
      skill: 'speaking',
      skillLabel: 'Speaking',
      mode: 'speaking_practice',
      route: '/practice/speaking/practice',
      progress: (n) => `${n} Qs saved`,
      title: (d) =>
        typeof d.volumePromptVol === 'number' && d.volumePromptVol > 0
          ? `Vol ${Math.round(d.volumePromptVol)} Cue Card`
          : humanizeSetId(String(d.setId || ''))
    }
  ];
  for (const source of labSources) {
    const drafts = asRecord(readJson(storage, source.storageKey));
    if (!drafts) continue;
    for (const value of Object.values(drafts)) {
      const d = asRecord(value);
      if (!d || !d.setId) continue;
      const answered =
        source.skill === 'speaking'
          ? Math.max(
              Math.max(0, Math.round(Number(d.answeredCount) || 0)),
              Object.keys(asRecord(d.turns) || {}).length
            )
          : draftAnsweredCount(d);
      if (answered <= 0) continue;
      items.push({
        key: `${source.mode}:${String(d.setId)}`,
        skill: source.skill,
        skillLabel: source.skillLabel,
        title: source.title(d),
        progressLabel: source.progress(answered),
        updatedAt: Math.max(0, Number(d.updatedAt) || 0),
        route: source.route,
        resume: { kind: 'lab-set', mode: source.mode, setId: String(d.setId) }
      });
    }
  }

  // CD Reading exam draft (timed; user-scoped key so a shared device
  // never surfaces another account's exam draft).
  const readingExam = asRecord(
    readJson(storage, `${CD_READING_EXAM_DRAFT_PREFIX}${userId || 'guest'}`)
  );
  if (readingExam && readingExam.setId) {
    const answered = draftAnsweredCount(readingExam);
    // CD clock keeps running after exit: remaining is derived from
    // the absolute deadline at read time, and an expired draft is
    // not presented as resumable with its stale saved time.
    const deadlineAt = Number(readingExam.deadlineAt);
    const savedRemaining = Number(readingExam.timeRemainingSec);
    const savedAt = Number(readingExam.updatedAt);
    const liveRemainingSec =
      Number.isFinite(deadlineAt) && deadlineAt > 0
        ? Math.max(0, Math.ceil((deadlineAt - Date.now()) / 1000))
        : Number.isFinite(savedRemaining) && savedRemaining > 0 &&
            Number.isFinite(savedAt) && savedAt > 0
          ? Math.max(
              0,
              Math.ceil((savedAt + Math.min(savedRemaining, 3600) * 1000 - Date.now()) / 1000)
            )
          : 0;
    if (answered > 0 && liveRemainingSec > 0) {
      items.push({
        key: `reading_exam:${String(readingExam.setId)}`,
        skill: 'reading',
        skillLabel: 'Reading · CD Exam',
        title: humanizeSetId(String(readingExam.setId)),
        progressLabel: `${answered} answered · ${Math.ceil(liveRemainingSec / 60)} min left (clock running)`,
        updatedAt: Math.max(0, Number(readingExam.updatedAt) || 0),
        route: '/practice/reading/exam',
        resume: { kind: 'lab-set', mode: 'reading_exam', setId: String(readingExam.setId) }
      });
    }
  }

  // Writing: CD room store + Practice lab store mirror the same
  // draft, so collapse to the newest one session.
  const writingCandidates: SavedPracticeSession[] = [];
  const cdWriting = asRecord(readJson(storage, CD_WRITING_DRAFT_KEY));
  if (cdWriting) {
    const words = wordCount(cdWriting.task1Text) + wordCount(cdWriting.task2Text);
    if (words > 0) {
      const provenance = asRecord(cdWriting.provenance);
      const isPractice = provenance?.mode === 'practice';
      const setId = typeof provenance?.setId === 'string' ? provenance.setId : '';
      writingCandidates.push({
        key: 'writing:cd-room',
        skill: 'writing',
        skillLabel: isPractice ? 'Writing' : 'Writing · CD Exam',
        title: setId ? humanizeSetId(setId) : 'Writing draft',
        progressLabel: `${words} words saved`,
        updatedAt: Math.max(0, Number(cdWriting.updatedAt) || Number(provenance?.updatedAt) || 0),
        route: isPractice ? '/practice/writing/practice' : '/practice/writing/exam',
        resume: setId
          ? { kind: 'lab-set', mode: isPractice ? 'writing_practice' : 'writing_exam', setId }
          : { kind: 'none' }
      });
    }
  }
  const labDrafts = asRecord(readJson(storage, ACTIVE_LAB_DRAFTS_KEY));
  if (labDrafts) {
    const words = wordCount(labDrafts.writingTask1Draft) + wordCount(labDrafts.writingTask2Draft);
    if (words > 0) {
      writingCandidates.push({
        key: 'writing:practice-lab',
        skill: 'writing',
        skillLabel: 'Writing',
        title: 'Writing draft',
        progressLabel: `${words} words saved`,
        updatedAt: Math.max(0, Number(labDrafts.updatedAt) || 0),
        route: '/practice/writing/practice',
        resume: { kind: 'none' }
      });
    }
  }
  if (writingCandidates.length > 0) {
    writingCandidates.sort((a, b) => b.updatedAt - a.updatedAt);
    items.push(writingCandidates[0]);
  }

  return items.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Newest saved session per skill, for skill-card labels/resume. */
export function latestSavedSessionBySkill(
  sessions: SavedPracticeSession[]
): Partial<Record<SavedPracticeSkill, SavedPracticeSession>> {
  const bySkill: Partial<Record<SavedPracticeSkill, SavedPracticeSession>> = {};
  for (const session of sessions) {
    if (!bySkill[session.skill]) bySkill[session.skill] = session;
  }
  return bySkill;
}

/**
 * Restore the exact paper/set selection, then return the route to
 * open. Callers navigate to the returned route.
 */
export function applySavedPracticeResume(
  session: SavedPracticeSession,
  storage: StorageLike | null = defaultStorage()
): string {
  if (storage) {
    try {
      if (session.resume.kind === 'paper') {
        storage.setItem(
          LAST_PAPER_SELECTION_KEY,
          JSON.stringify({
            volume: session.resume.volume,
            edition: session.resume.edition,
            testNumber: session.resume.testNumber,
            skill: session.resume.skill,
            fullLength: session.resume.fullLength,
            updatedAt: Date.now()
          })
        );
      } else if (session.resume.kind === 'lab-set') {
        storage.setItem(`${LAST_LAB_SET_PREFIX}${session.resume.mode}`, session.resume.setId);
      }
    } catch {
      // Selection restore is best-effort; the draft itself is untouched.
    }
  }
  // Practice rooms open the exact set straight from ?set= (the
  // last-set selection alone still lands on the picker).
  if (
    session.resume.kind === 'lab-set' &&
    ['listening_practice', 'reading_practice', 'speaking_practice'].includes(session.resume.mode)
  ) {
    return `${session.route}?set=${encodeURIComponent(session.resume.setId)}`;
  }
  return session.route;
}
