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
