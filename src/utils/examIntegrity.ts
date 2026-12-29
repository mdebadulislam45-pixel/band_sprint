/**
 * Exam-integrity rules shared by the strict CD Exam Mock rooms.
 *
 * Product rule (absolute): "CD Exam Mock Test" is strict, like test day —
 * timed, audio plays once, no transcript/captions/answer key/model essay.
 * "Practice" is the labelled, untimed mode where replay, transcript,
 * captions and explanations belong. The two modes never merge, so every
 * help surface must be gated on an explicit mode, and the default when a
 * caller does not declare a mode is the strict exam (fail closed).
 */

export type ExamRoomMode = 'cd_exam' | 'practice';

/** Undeclared mode = strict CD Exam Mock. Only an explicit 'practice' unlocks helps. */
export function resolveExamRoomMode(mode?: ExamRoomMode | null): ExamRoomMode {
  return mode === 'practice' ? 'practice' : 'cd_exam';
}

/**
 * Practice helps (transcript, answer key, explanations, model essay,
 * strategy guide) are reachable only in labelled Practice, or in clearly
 * labelled post-submit review once the attempt is locked and graded.
 * Mid-exam in CD Exam Mock they must be unreachable, not merely hidden.
 */
export function canAccessPracticeHelp(mode: ExamRoomMode, submitted: boolean): boolean {
  return mode === 'practice' || submitted;
}

/**
 * Per-skill remaining-time ledger for the full-mock room.
 *
 * Switching module tabs must never reset a skill's clock while its answers
 * are retained: time already spent in a skill stays spent. The ledger
 * records each skill's remaining seconds when the candidate leaves it and
 * restores exactly that (never more) when they return.
 */
export type SkillTimeLedger = Record<string, number>;

export function createSkillTimeLedger(durations: Record<string, number>): SkillTimeLedger {
  const ledger: SkillTimeLedger = {};
  for (const [skill, sec] of Object.entries(durations)) {
    ledger[skill] = Math.max(0, Math.floor(sec));
  }
  return ledger;
}

export function switchSkillTime(
  ledger: SkillTimeLedger,
  fromSkill: string,
  fromRemainingSec: number,
  toSkill: string,
  toCapSec?: number
): { ledger: SkillTimeLedger; remainingSec: number } {
  const next: SkillTimeLedger = { ...ledger };
  // Leaving a skill can only bank the time actually left, never gain time.
  const banked = Math.max(0, Math.floor(fromRemainingSec));
  next[fromSkill] =
    typeof next[fromSkill] === 'number' ? Math.min(next[fromSkill], banked) : banked;
  const stored = typeof next[toSkill] === 'number' ? next[toSkill] : toCapSec ?? 0;
  const remainingSec =
    typeof toCapSec === 'number'
      ? Math.max(0, Math.min(stored, Math.floor(toCapSec)))
      : Math.max(0, stored);
  next[toSkill] = remainingSec;
  return { ledger: next, remainingSec };
}

/** Normalise essay text for provenance comparison (case/punctuation/space-insensitive). */
export function normalizeEssayText(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * True when candidate text is (near-)verbatim sample/model text.
 * Sample or model text must never be AI-scored or recorded as the
 * candidate's own work unmarked, however it reached the editor
 * (legacy loaded draft, transfer, paste). A candidate who writes their
 * own essay that merely shares topic vocabulary will not match: this
 * requires exact normalised equality or >=85% containment of a
 * substantial (>=200 normalised chars) sample.
 */
export function isSampleOrModelText(text: string, samples: readonly (string | null | undefined)[]): boolean {
  const candidate = normalizeEssayText(text);
  if (candidate.length < 200) return false;
  for (const sample of samples) {
    const known = normalizeEssayText(sample || '');
    if (known.length < 200) continue;
    if (candidate === known) return true;
    const shorter = candidate.length <= known.length ? candidate : known;
    const longer = candidate.length <= known.length ? known : candidate;
    if (longer.includes(shorter) && shorter.length / longer.length >= 0.85) return true;
  }
  return false;
}

/**
 * Strict Speaking: in the real interview the examiner may repeat a
 * Part 1/3 question once if asked; there is no unlimited replay.
 * Part 2's cue card is shown on paper (legitimate); Part 1/3 questions
 * are spoken only, and no live transcript/captions of either side are
 * shown. Those helps belong to labelled untimed Practice.
 */
export const SPEAKING_QUESTION_REPEAT_LIMIT = 1;

export function canRepeatSpeakingQuestion(repeatsUsedForQuestion: number): boolean {
  return repeatsUsedForQuestion < SPEAKING_QUESTION_REPEAT_LIMIT;
}

export function shouldShowSpeakingQuestionText(part: 1 | 2 | 3): boolean {
  return part === 2;
}

export function shouldShowLiveSpeakingTranscript(mode: ExamRoomMode): boolean {
  return mode === 'practice';
}

/* ------------------------------------------------------------------ */
/* Absolute deadlines: refresh / exit / backgrounding never pause the */
/* clock. The persisted value is deadlineAt (epoch ms); remaining     */
/* seconds are always derived from it, never stored as the truth.     */
/* ------------------------------------------------------------------ */

export interface ExamDeadlineResolution {
  deadlineAt: number;
  remainingSec: number;
  expired: boolean;
  /** True when a fresh deadline was minted (new attempt). */
  minted: boolean;
}

export function remainingSecFromDeadline(deadlineAt: number, now: number): number {
  if (!Number.isFinite(deadlineAt) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.ceil((deadlineAt - now) / 1000));
}

/**
 * Resolve the absolute deadline for an exam room.
 * - A persisted deadlineAt wins (clamped so a corrupt/future value can
 *   never grant more than the full duration from now).
 * - Legacy saves with only remainingSec + savedAt migrate to
 *   savedAt + remaining, so time away still counts.
 * - Otherwise mint now + duration (new attempt).
 */
export function resolveExamDeadline(params: {
  deadlineAt?: number | null;
  remainingSec?: number | null;
  savedAt?: number | null;
  durationSec: number;
  now: number;
}): ExamDeadlineResolution {
  const { durationSec, now } = params;
  const duration = Math.max(0, Math.floor(durationSec));
  let deadlineAt: number | null = null;
  let minted = false;
  if (typeof params.deadlineAt === 'number' && Number.isFinite(params.deadlineAt) && params.deadlineAt > 0) {
    deadlineAt = Math.min(params.deadlineAt, now + duration * 1000);
  } else if (
    typeof params.remainingSec === 'number' &&
    Number.isFinite(params.remainingSec) &&
    params.remainingSec > 0 &&
    typeof params.savedAt === 'number' &&
    Number.isFinite(params.savedAt) &&
    params.savedAt > 0
  ) {
    deadlineAt = Math.min(
      params.savedAt + Math.min(params.remainingSec, duration) * 1000,
      now + duration * 1000
    );
  } else if (
    typeof params.remainingSec === 'number' &&
    Number.isFinite(params.remainingSec) &&
    params.remainingSec === 0 &&
    typeof params.savedAt === 'number' &&
    params.savedAt > 0
  ) {
    // A saved zero is an expired attempt, not a fresh clock.
    deadlineAt = params.savedAt;
  }
  if (deadlineAt === null) {
    deadlineAt = now + duration * 1000;
    minted = true;
  }
  const remainingSec = remainingSecFromDeadline(deadlineAt, now);
  return { deadlineAt, remainingSec, expired: remainingSec <= 0, minted };
}

/**
 * Live remaining seconds for a saved timed-exam draft. The stored
 * timeRemainingSec is only the value at save time; the absolute
 * deadline keeps running after exit (CD strict), so every surface
 * that shows a saved draft must derive remaining from the deadline
 * instead of presenting the stale saved value as if time froze.
 */
export function draftRemainingSec(
  draft: {
    deadlineAt?: number | null;
    timeRemainingSec?: number | null;
    updatedAt?: number | null;
  } | null | undefined,
  durationSec: number,
  now: number
): { remainingSec: number; expired: boolean } {
  if (!draft) return { remainingSec: 0, expired: true };
  const resolved = resolveExamDeadline({
    deadlineAt: draft.deadlineAt ?? null,
    remainingSec: draft.timeRemainingSec ?? null,
    savedAt: draft.updatedAt ?? null,
    durationSec,
    now,
  });
  // A draft with no deadline/remaining evidence at all is not a
  // resumable timed attempt (resolveExamDeadline would mint a fresh
  // clock for a NEW attempt — never grant that to a saved draft).
  if (resolved.minted) return { remainingSec: 0, expired: true };
  return { remainingSec: resolved.remainingSec, expired: resolved.expired };
}

/* ------------------------------------------------------------------ */
/* Standalone single-skill scope: a standalone CD submit scores and   */
/* records ONLY that skill — never the untouched other skills.        */
/* ------------------------------------------------------------------ */

export type CdSkill = 'listening' | 'reading' | 'writing';

export function resolveScoredSkills(
  standaloneSkill: boolean,
  activeSkill: CdSkill
): CdSkill[] {
  return standaloneSkill ? [activeSkill] : ['listening', 'reading', 'writing'];
}

export function examTypeForScoredSkills(
  skills: readonly CdSkill[]
): 'partial_lrw' | 'listening_only' | 'reading_only' | 'writing_only' {
  if (skills.length === 1) {
    return skills[0] === 'listening'
      ? 'listening_only'
      : skills[0] === 'reading'
        ? 'reading_only'
        : 'writing_only';
  }
  return 'partial_lrw';
}

export function completedSkillsForScoredSkills(skills: readonly CdSkill[]): {
  listening: boolean;
  reading: boolean;
  writing: boolean;
  speaking: boolean;
} {
  return {
    listening: skills.includes('listening'),
    reading: skills.includes('reading'),
    writing: skills.includes('writing'),
    speaking: false,
  };
}

/* ------------------------------------------------------------------ */
/* CD Speaking Suite: one locked capture per question, per-part wall  */
/* timers, per-turn evidence that must match its own capture, and     */
/* finish only at Part 3 end / Part 3 expiry.                         */
/* ------------------------------------------------------------------ */

export const SPEAKING_PART_WALL_SEC = {
  part1: 300,
  part2_prep: 60,
  part2_speak: 120,
  part3: 300,
} as const;

export type SpeakingCaptureStage = keyof typeof SPEAKING_PART_WALL_SEC;

export function speakingTurnKey(stage: string, questionIdx: number): string {
  return stage === 'part2_speak' ? 'part2_speak-0' : `${stage}-${questionIdx}`;
}

/** A question whose capture already locked can never be re-recorded. */
export function canStartSpeakingCapture(
  lockedTurnKeys: ReadonlySet<string> | readonly string[],
  turnKey: string
): boolean {
  const locked = lockedTurnKeys instanceof Set ? lockedTurnKeys : new Set(lockedTurnKeys);
  return !locked.has(turnKey);
}

/** Finish is reachable only on the last Part 3 question or Part 3 expiry. */
export function canFinishSpeakingInterview(params: {
  stage: string;
  part3QuestionIdx: number;
  part3QuestionCount: number;
  part3Expired?: boolean;
}): boolean {
  if (params.stage !== 'part3') return false;
  if (params.part3Expired) return true;
  return params.part3QuestionIdx >= Math.max(0, params.part3QuestionCount - 1);
}

export interface SpeakingTurnEvidence {
  turnKey: string;
  blobBytes: number;
  transcript: string;
  durationSec: number;
  captureWindowSec: number;
}

/**
 * Per-turn evidence match: the blob, transcript and duration submitted
 * for a turn must all come from that turn's single capture. A blob
 * with no transcript, a transcript with no blob, or a duration longer
 * than the capture window means evidence was mixed across turns.
 */
export function validateSpeakingTurnEvidence(turn: SpeakingTurnEvidence): {
  matched: boolean;
  reason: string | null;
} {
  const words = turn.transcript.trim() ? turn.transcript.trim().split(/\s+/).length : 0;
  if (turn.blobBytes <= 0 && words === 0) {
    return { matched: false, reason: 'no capture evidence for this turn' };
  }
  if (turn.blobBytes > 0 && words === 0) {
    return { matched: false, reason: 'audio blob without its own transcript' };
  }
  if (turn.blobBytes <= 0 && words > 0) {
    return { matched: false, reason: 'transcript without its own audio blob' };
  }
  if (!(turn.durationSec > 0)) {
    return { matched: false, reason: 'missing capture duration' };
  }
  if (turn.durationSec > turn.captureWindowSec + 2) {
    return { matched: false, reason: 'duration exceeds the capture window' };
  }
  return { matched: true, reason: null };
}

/** Mute is exact: volume 0 stays 0, never "unset means full volume". */
export function resolveEffectiveVolume(volume: number, muted: boolean): number {
  if (muted) return 0;
  if (!Number.isFinite(volume)) return 1;
  return Math.max(0, Math.min(1, volume));
}

/* ------------------------------------------------------------------ */
/* Listening mid-play error resume: a retry may only play the        */
/* remaining portion from the interruption position — never a full   */
/* part replay. Dialogue lines / script sentences already heard are  */
/* dropped; the interrupted line restarts at its own beginning only. */
/* ------------------------------------------------------------------ */

export interface ResumableDialogueLine {
  text: string;
  pauseAfterMs?: number;
}

/** Estimated spoken duration of one line at exam delivery pace. */
export function estimateLineDurationSec(text: string, pauseAfterMs = 0): number {
  const words = (text || '').trim() ? (text || '').trim().split(/\s+/).length : 0;
  // ~150 wpm exam delivery = 2.5 words/sec.
  return words / 2.5 + Math.max(0, pauseAfterMs) / 1000;
}

export function sliceDialogueFromElapsed<T extends ResumableDialogueLine>(
  lines: readonly T[],
  elapsedSec: number
): { lines: T[]; startIndex: number; resumedFromSec: number } {
  const elapsed = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0);
  if (elapsed <= 0 || lines.length === 0) {
    return { lines: [...lines], startIndex: 0, resumedFromSec: 0 };
  }
  let accumulated = 0;
  for (let i = 0; i < lines.length; i++) {
    const dur = estimateLineDurationSec(lines[i].text, lines[i].pauseAfterMs ?? 0);
    if (accumulated + dur > elapsed) {
      // Interrupted inside line i: resume at that line only.
      return { lines: lines.slice(i), startIndex: i, resumedFromSec: accumulated };
    }
    accumulated += dur;
  }
  return { lines: [], startIndex: lines.length, resumedFromSec: accumulated };
}

/** Remaining script text from an elapsed position (sentence granularity). */
export function sliceScriptFromElapsed(
  script: string,
  elapsedSec: number,
  totalDurationSec?: number | null
): string {
  const text = (script || '').trim();
  const elapsed = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0);
  if (!text || elapsed <= 0) return text;
  const sentences = text.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 0);
  if (sentences.length <= 1) return text;
  const total =
    typeof totalDurationSec === 'number' && totalDurationSec > 0
      ? totalDurationSec
      : sentences.reduce((sum, s) => sum + estimateLineDurationSec(s), 0);
  if (elapsed >= total) return '';
  const sliced = sliceDialogueFromElapsed(
    sentences.map((s) => ({ text: s })),
    elapsed
  );
  return sliced.lines.map((l) => l.text).join(' ');
}

/* ------------------------------------------------------------------ */
/* Authentic CD section sequencing: on test day sections run in a    */
/* fixed order. Once a section is finished you cannot return to it,  */
/* and you cannot jump ahead to a later section early. Practice is   */
/* free navigation (labelled, untimed).                              */
/* ------------------------------------------------------------------ */

export const CD_SECTION_ORDER: readonly CdSkill[] = ['listening', 'reading', 'writing'];

export function canSwitchToSection(params: {
  mode: ExamRoomMode;
  standaloneSkill: boolean;
  current: CdSkill;
  target: CdSkill;
  completedSections: readonly string[];
}): { allowed: boolean; reason: string | null } {
  const { mode, standaloneSkill, current, target, completedSections } = params;
  if (target === current) return { allowed: true, reason: null };
  if (mode === 'practice' || standaloneSkill) return { allowed: true, reason: null };
  if (completedSections.includes(target)) {
    return { allowed: false, reason: 'That section is finished. In the real CD test you cannot return to a completed section.' };
  }
  const currentIdx = CD_SECTION_ORDER.indexOf(current);
  const targetIdx = CD_SECTION_ORDER.indexOf(target);
  if (targetIdx < currentIdx) {
    return { allowed: false, reason: 'Sections run in order on test day — you cannot go back.' };
  }
  if (targetIdx > currentIdx) {
    return { allowed: false, reason: 'Finish this section first. The next section starts when this one ends.' };
  }
  return { allowed: true, reason: null };
}

export interface SectionInstructions {
  skill: CdSkill;
  title: string;
  timing: string;
  questions: string;
  answerBehaviour: string;
  tools: string;
}

export const CD_SECTION_INSTRUCTIONS: Record<CdSkill, SectionInstructions> = {
  listening: {
    skill: 'listening',
    title: 'Listening — Instructions',
    timing: 'About 30 minutes. The recording plays once, in four parts, with time to read each set of questions first and a short check at the end of each part.',
    questions: '40 questions. Answer as you listen — there is no replay, pause or rewind in CD Exam Mock.',
    answerBehaviour: 'Type answers exactly as instructed (word limits matter). Spelling counts. You may change answers during the check time; once a part ends you cannot return to it.',
    tools: 'Use the question palette below to see answered (filled), unanswered (outline) and flagged (amber circle) questions. Flag (Alt+R) anything to revisit in check time. Volume is in the top bar.'
  },
  reading: {
    skill: 'reading',
    title: 'Reading — Instructions',
    timing: '60 minutes for three passages and 40 questions. No extra transfer time — answers go straight onto the screen.',
    questions: 'Spend about 20 minutes per passage. The passage is on the left, questions on the right; drag the divider to resize, or switch panes on mobile.',
    answerBehaviour: 'Select or type each answer as instructed. You can move freely between passages and change answers until time expires or you submit.',
    tools: 'Select text to highlight, underline or add a note. Flag questions (Alt+R) and use the palette + Review screen to find unanswered or flagged items before submitting.'
  },
  writing: {
    skill: 'writing',
    title: 'Writing — Instructions',
    timing: '60 minutes total: about 20 minutes for Task 1 (at least 150 words) and 40 minutes for Task 2 (at least 250 words).',
    questions: 'Both tasks must be attempted. Task 2 carries more weight — do not let Task 1 eat its time.',
    answerBehaviour: 'Type in the answer box; the word count updates as you write. Cut, copy and paste within your answer work as normal. Answers save automatically.',
    tools: 'Select prompt text to highlight or note key points. Switch between Part 1 and Part 2 with the part buttons; check both word counts before submitting.'
  }
};

export type PaletteTileState = 'current' | 'answered' | 'flagged' | 'unanswered';

export function paletteTileState(params: {
  isCurrent: boolean;
  isAnswered: boolean;
  isFlagged: boolean;
}): PaletteTileState {
  if (params.isCurrent) return 'current';
  if (params.isFlagged) return 'flagged';
  if (params.isAnswered) return 'answered';
  return 'unanswered';
}
