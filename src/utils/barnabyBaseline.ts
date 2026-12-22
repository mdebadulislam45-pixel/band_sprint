/**
 * Barnaby baseline / study-plan / hint helpers — pure, read-only.
 *
 * Root-cause context (Phase D): Barnaby claimed "no baseline" even with a
 * stored Writing Band 4.5 because the weakest-skill derivation required at
 * least two scored skills, and the study plan was a generic template with a
 * hard-coded "Band 4.5" for every learner. These helpers read the existing
 * local stores (never write, wipe or migrate them), treat a single evaluated
 * skill as a real baseline for that skill, label diagnostic estimates
 * separately from evaluated attempts, and build plans/hints from the
 * learner's actual weak skills and stored exam date. No band is ever
 * invented: unknown skills stay null and are named "not assessed yet".
 */

export type BarnabySkill = 'listening' | 'reading' | 'writing' | 'speaking';

export const BARNABY_SKILLS: readonly BarnabySkill[] = [
  'listening',
  'reading',
  'writing',
  'speaking',
];

export const BARNABY_SKILL_LABELS: Record<BarnabySkill, string> = {
  listening: 'Listening',
  reading: 'Reading',
  writing: 'Writing',
  speaking: 'Speaking',
};

export type BarnabyBaselineSource =
  | 'evaluated_attempt'
  | 'diagnostic_estimate'
  | 'self_reported'
  | 'none';

export interface BarnabyBaseline {
  /** Latest evaluated band per skill from stored attempts; null = not assessed. */
  skillBands: Record<BarnabySkill, number | null>;
  evaluatedSkillCount: number;
  evaluatedAttemptCount: number;
  /** Diagnostic estimate kept strictly separate from evaluated attempts. */
  diagnosticOverall: number | null;
  diagnosticSkillBands: Record<BarnabySkill, number | null>;
  /** Lowest evaluated skill — a single evaluated skill still counts. */
  weakestSkill: BarnabySkill | null;
  weakestSource: BarnabyBaselineSource;
  /** All evaluated skills sorted weakest-first. */
  weakSkillsRanked: BarnabySkill[];
  targetBand: number | null;
  examDate: string | null;
  daysUntilExam: number | null;
  hasBaseline: boolean;
  /** Honest one-line summary; never claims an overall from one skill. */
  summary: string;
}

/** Existing local-store keys (read-only; do not rename — user data lives here). */
export const BARNABY_BASELINE_STORAGE_KEYS = {
  usersDirectory: 'ielts_users_directory_v1',
  activeUserId: 'ielts_active_user_id_v1',
  legacyUser: 'bandsprint_user_v1',
  diagnostic: 'bandsprint_diagnostic_result_v1',
  examSetup: 'bandsprint_exam_setup_v1',
  onboardingSurvey: 'bandsprint_onboarding_survey_v1',
} as const;

export interface BarnabyStorageLike {
  getItem(key: string): string | null;
}

const NON_EVALUATED_STATUSES = new Set([
  'unavailable',
  'insufficient_evidence',
  'partial_transcript_only',
  'structural_precheck',
  'precheck_ready',
  'diagnostic_only',
  'not_assessed',
]);

/** Strict half-band validation: finite, 1.0–9.0, on a 0.5 step. */
export function validHalfBand(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < 1.0 || value > 9.0) return null;
  if (Math.abs(value * 2 - Math.round(value * 2)) > 1e-6) return null;
  return Math.round(value * 2) / 2;
}

function emptySkillBands(): Record<BarnabySkill, number | null> {
  return { listening: null, reading: null, writing: null, speaking: null };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseJson(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function recordTimestamp(record: Record<string, unknown>): number {
  const ts = record.timestamp ?? record.createdAt ?? record.completedAt;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function skillBandFromRecord(
  record: Record<string, unknown>,
  skill: BarnabySkill
): number | null {
  // Provenance guards mirror historyAggregation: precheck / diagnostic-only /
  // transcript-only results are not evaluated bands.
  const statusFields = [
    record.assessmentStatus,
    record[`${skill}AssessmentStatus`],
    record.evaluationSource,
    record[`${skill}EvaluationSource`],
  ];
  for (const status of statusFields) {
    if (typeof status === 'string' && NON_EVALUATED_STATUSES.has(status)) return null;
  }
  if (record.isDiagnosticOnly === true || record.isNonScoring === true) return null;
  if (skill === 'speaking' && record.speakingPronunciationObservable === false) return null;
  if (record.isValidAttempt === false) return null;

  const direct = validHalfBand(record[`${skill}Band`]);
  if (direct !== null) return direct;
  const scores = record.scores;
  if (isRecord(scores)) return validHalfBand(scores[skill]);
  const skillBands = record.skillBands;
  if (isRecord(skillBands)) return validHalfBand(skillBands[skill]);
  return null;
}

export interface ExtractedHistoryBands {
  skillBands: Record<BarnabySkill, number | null>;
  evaluatedAttemptCount: number;
}

/**
 * Latest evaluated band per skill from stored exam-history records.
 * A single-skill attempt (e.g. one Writing Band 4.5) is a real baseline for
 * that skill — it is never discarded for lacking a second scored skill.
 */
export function extractSkillBandsFromHistory(history: unknown): ExtractedHistoryBands {
  const skillBands = emptySkillBands();
  const latestAt: Record<BarnabySkill, number> = {
    listening: -Infinity,
    reading: -Infinity,
    writing: -Infinity,
    speaking: -Infinity,
  };
  let evaluatedAttemptCount = 0;
  if (!Array.isArray(history)) return { skillBands, evaluatedAttemptCount };

  for (const entry of history) {
    if (!isRecord(entry)) continue;
    const ts = recordTimestamp(entry);
    let counted = false;
    for (const skill of BARNABY_SKILLS) {
      const band = skillBandFromRecord(entry, skill);
      if (band === null) continue;
      counted = true;
      if (ts >= latestAt[skill]) {
        latestAt[skill] = ts;
        skillBands[skill] = band;
      }
    }
    if (counted) evaluatedAttemptCount += 1;
  }
  return { skillBands, evaluatedAttemptCount };
}

export function isValidExamDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const parsed = new Date(`${value}T00:00:00`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.getFullYear() === y &&
    parsed.getMonth() + 1 === m &&
    parsed.getDate() === d
  );
}

/** Whole calendar days until the exam date; null when unset/invalid/past. */
export function daysUntilExamDate(
  examDate: string | null | undefined,
  reference: Date = new Date()
): number | null {
  if (!isValidExamDate(examDate)) return null;
  const today = new Date(reference);
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${examDate}T00:00:00`);
  const diff = Math.round((target.getTime() - today.getTime()) / 86400000);
  return diff >= 0 ? diff : null;
}

function formatBand(band: number): string {
  return band.toFixed(1);
}

export function summarizeBaseline(params: {
  skillBands: Record<BarnabySkill, number | null>;
  diagnosticOverall: number | null;
  weakestSkill: BarnabySkill | null;
}): string {
  const assessed = BARNABY_SKILLS.filter((s) => params.skillBands[s] !== null);
  if (assessed.length > 0) {
    const parts = assessed.map(
      (s) => `${BARNABY_SKILL_LABELS[s]} Band ${formatBand(params.skillBands[s] as number)}`
    );
    const missing = BARNABY_SKILLS.filter((s) => params.skillBands[s] === null);
    const missingNote =
      missing.length > 0
        ? ` ${missing.map((s) => BARNABY_SKILL_LABELS[s]).join(', ')} not assessed yet.`
        : '';
    return `Your evaluated baseline: ${parts.join(', ')}.${missingNote}`;
  }
  if (params.diagnosticOverall !== null) {
    return `Your practice diagnostic estimate is Band ${formatBand(
      params.diagnosticOverall
    )} (diagnostic estimate, not a verified mock score).`;
  }
  if (params.weakestSkill) {
    return `No evaluated score yet — you marked ${BARNABY_SKILL_LABELS[params.weakestSkill]} as your priority.`;
  }
  return 'No evaluated score recorded yet — a quick diagnostic will set your baseline.';
}

/**
 * Read the learner's baseline from existing local stores. Read-only: this
 * never writes, wipes or migrates stored data. Only the active user's
 * history is read (no cross-account bleed on shared devices).
 */
export function readBarnabyBaseline(
  storage?: BarnabyStorageLike | null,
  reference: Date = new Date()
): BarnabyBaseline {
  const store: BarnabyStorageLike | null =
    storage ??
    (typeof localStorage !== 'undefined' ? (localStorage as BarnabyStorageLike) : null);
  const get = (key: string): unknown => {
    if (!store) return null;
    try {
      return parseJson(store.getItem(key));
    } catch {
      return null;
    }
  };

  // Active profile only.
  let profile: Record<string, unknown> | null = null;
  const activeId = (() => {
    try {
      return store?.getItem(BARNABY_BASELINE_STORAGE_KEYS.activeUserId) ?? null;
    } catch {
      return null;
    }
  })();
  const directory = get(BARNABY_BASELINE_STORAGE_KEYS.usersDirectory);
  if (activeId && Array.isArray(directory)) {
    const found = directory.find((u) => isRecord(u) && String(u.id) === activeId);
    if (isRecord(found)) profile = found;
  }
  if (!profile && !activeId) {
    const legacy = get(BARNABY_BASELINE_STORAGE_KEYS.legacyUser);
    if (isRecord(legacy)) profile = legacy;
  }
  const progress = isRecord(profile?.progress) ? profile.progress : null;

  const { skillBands, evaluatedAttemptCount } = extractSkillBandsFromHistory(
    progress?.examHistory
  );

  // Diagnostic estimate (separate label, never merged into evaluated bands).
  const diagnostic = get(BARNABY_BASELINE_STORAGE_KEYS.diagnostic);
  const diagnosticSkillBands = emptySkillBands();
  let diagnosticOverall: number | null = null;
  let diagnosticWeakest: BarnabySkill | null = null;
  if (isRecord(diagnostic)) {
    const scores = isRecord(diagnostic.scores) ? diagnostic.scores : null;
    if (scores) {
      diagnosticOverall = validHalfBand(scores.overall);
      for (const skill of BARNABY_SKILLS) {
        diagnosticSkillBands[skill] = validHalfBand(scores[skill]);
      }
    }
    if (
      typeof diagnostic.weakest === 'string' &&
      (BARNABY_SKILLS as readonly string[]).includes(diagnostic.weakest)
    ) {
      diagnosticWeakest = diagnostic.weakest as BarnabySkill;
    }
  }

  const setup = get(BARNABY_BASELINE_STORAGE_KEYS.examSetup);
  const survey = get(BARNABY_BASELINE_STORAGE_KEYS.onboardingSurvey);

  const targetBand =
    validHalfBand(progress?.targetBand) ??
    (isRecord(setup) ? validHalfBand(setup.targetBand) : null) ??
    (isRecord(diagnostic) ? validHalfBand(diagnostic.targetBand) : null) ??
    (isRecord(survey) ? validHalfBand(survey.targetBand) : null);

  // Exam date: explicit setup wins (including explicit null = unscheduled),
  // then profile, diagnostic, survey. Never invented.
  let examDate: string | null = null;
  if (isRecord(setup) && 'examDate' in setup) {
    examDate = isValidExamDate(setup.examDate) ? setup.examDate : null;
  } else if (isValidExamDate(progress?.examDate)) {
    examDate = progress.examDate;
  } else if (isRecord(diagnostic) && isValidExamDate(diagnostic.examDate)) {
    examDate = diagnostic.examDate;
  } else if (isRecord(survey) && isValidExamDate(survey.examDate)) {
    examDate = survey.examDate;
  }

  const evaluated = BARNABY_SKILLS.filter((s) => skillBands[s] !== null).sort(
    (a, b) => (skillBands[a] as number) - (skillBands[b] as number)
  );

  let weakestSkill: BarnabySkill | null = null;
  let weakestSource: BarnabyBaselineSource = 'none';
  if (evaluated.length >= 1) {
    // One evaluated skill is enough to name the current priority honestly.
    weakestSkill = evaluated[0];
    weakestSource = 'evaluated_attempt';
  } else if (diagnosticWeakest) {
    weakestSkill = diagnosticWeakest;
    weakestSource = 'diagnostic_estimate';
  } else if (
    isRecord(survey) &&
    typeof survey.weakestSkill === 'string' &&
    (BARNABY_SKILLS as readonly string[]).includes(survey.weakestSkill)
  ) {
    weakestSkill = survey.weakestSkill as BarnabySkill;
    weakestSource = 'self_reported';
  } else if (
    typeof progress?.weakestSkill === 'string' &&
    (BARNABY_SKILLS as readonly string[]).includes(progress.weakestSkill)
  ) {
    weakestSkill = progress.weakestSkill as BarnabySkill;
    weakestSource = 'self_reported';
  }

  const weakSkillsRanked =
    evaluated.length > 0 ? evaluated : weakestSkill ? [weakestSkill] : [];

  return {
    skillBands,
    evaluatedSkillCount: evaluated.length,
    evaluatedAttemptCount,
    diagnosticOverall,
    diagnosticSkillBands,
    weakestSkill,
    weakestSource,
    weakSkillsRanked,
    targetBand,
    examDate,
    daysUntilExam: daysUntilExamDate(examDate, reference),
    hasBaseline: evaluated.length > 0 || diagnosticOverall !== null,
    summary: summarizeBaseline({ skillBands, diagnosticOverall, weakestSkill }),
  };
}

const SKILL_PLAN_STEPS: Record<BarnabySkill, string[]> = {
  writing: [
    'Plan the essay: paraphrase, clear position, two main ideas',
    'Write body paragraph 1 with one concrete example',
    'Write body paragraph 2 and a short conclusion',
    'Self-check articles, tense and cohesion in the final minutes',
  ],
  reading: [
    'Skim headings and first sentences to map the passage',
    'Answer in order, underlining the evidence for each answer',
    'For True/False/Not Given: False = contradicted, Not Given = absent',
    'Review every miss against the exact passage line',
  ],
  listening: [
    'Read the questions first and predict answer types',
    'Listen for signposts and self-corrections before locking answers',
    'Check spelling, plurals and word limits on transfer',
    'Replay missed sections and note why the distractor tempted you',
  ],
  speaking: [
    'Part 1: answer directly, then add one reason or example',
    'Part 2: use the minute to note a beginning, middle and end',
    'Part 3: opinion, reason, example, contrast',
    'Record one answer and fix repeated grammar slips',
  ],
};

export interface BarnabyStudyPlan {
  headline: string;
  steps: string[];
  route: string;
  text: string;
}

/**
 * Study plan from actual weak skills + stored exam countdown.
 * Uses only stored bands; when nothing is assessed it routes to the
 * diagnostic instead of inventing a starting band.
 */
export function buildBarnabyStudyPlan(
  baseline: BarnabyBaseline,
  options: { minutes?: number } = {}
): BarnabyStudyPlan {
  const minutes = Math.max(5, Math.min(120, Math.round(options.minutes ?? 30)));
  const countdown =
    baseline.daysUntilExam !== null
      ? `${baseline.daysUntilExam} day${baseline.daysUntilExam === 1 ? '' : 's'} to exam day`
      : 'no exam date set yet';
  const target =
    baseline.targetBand !== null ? ` toward Band ${formatBand(baseline.targetBand)}` : '';

  if (!baseline.weakestSkill) {
    const steps = [
      'Take the quick 4-skill diagnostic so the plan targets your real weak skill',
      'Review the result with Barnaby and pick one priority skill',
      'Do one focused drill in that skill',
    ];
    return {
      headline: `${minutes}-minute plan: set your baseline first (${countdown})`,
      steps,
      route: '/learn/diagnostic',
      text: `${minutes}-minute plan (${countdown}): ${steps.join('; ')}.`,
    };
  }

  const weak = baseline.weakestSkill;
  const weakBand = baseline.skillBands[weak];
  const bandNote =
    weakBand !== null
      ? `${BARNABY_SKILL_LABELS[weak]} Band ${formatBand(weakBand)}`
      : baseline.weakestSource === 'diagnostic_estimate'
        ? `${BARNABY_SKILL_LABELS[weak]} (diagnostic estimate)`
        : `${BARNABY_SKILL_LABELS[weak]} (your stated priority)`;
  const second = baseline.weakSkillsRanked[1];
  const steps = [...SKILL_PLAN_STEPS[weak]];
  if (second && second !== weak) {
    steps.push(
      `Finish with a short ${BARNABY_SKILL_LABELS[second]} drill (Band ${formatBand(
        baseline.skillBands[second] as number
      )}, your next weakest)`
    );
  }
  const headline = `${minutes}-minute ${BARNABY_SKILL_LABELS[weak]} plan — ${bandNote}${target}, ${countdown}`;
  return {
    headline,
    steps,
    route: `/practice/${weak}`,
    text: `${headline}: ${steps.map((s, i) => `${i + 1}. ${s}`).join(' ')}`,
  };
}

/**
 * Exam-integrity gate for hints: answers are revealed in Practice, never on
 * CD Exam Mock / timed exam routes or while a global exam is running.
 */
export function isBarnabyExamRoute(path: string | null | undefined): boolean {
  const p = (path || '/').toLowerCase();
  return (
    p.endsWith('/exam') ||
    p.includes('/exam/') ||
    p.includes('cd-exam') ||
    p.includes('cdielts') ||
    p.includes('/mock-tests') ||
    p.includes('full-mock') ||
    p.includes('/practice/listening/exam') ||
    p.includes('/practice/reading/exam') ||
    p.includes('/practice/writing/exam') ||
    p.includes('/practice/speaking/exam')
  );
}

export function shouldRevealHintAnswer(params: {
  path?: string | null;
  globalExamActive?: boolean;
  mode?: string | null;
}): boolean {
  if (params.globalExamActive) return false;
  if (params.mode === 'focus' || params.mode === 'exam') return false;
  return !isBarnabyExamRoute(params.path);
}

export interface BarnabyHint {
  revealsAnswer: boolean;
  text: string;
}

/**
 * Direct hint: when the learner asks for a hint in Practice, give the answer
 * and the explanation — do not withhold it behind Socratic nudges. In exam
 * context, refuse to reveal and say why. When no stored answer exists, give
 * the direct rule for the question type instead of a vague nudge.
 */
export function buildBarnabyHint(params: {
  path?: string | null;
  globalExamActive?: boolean;
  mode?: string | null;
  question?: string | null;
  correctAnswer?: string | null;
  explanation?: string | null;
  questionType?: string | null;
}): BarnabyHint {
  if (!shouldRevealHintAnswer(params)) {
    return {
      revealsAnswer: false,
      text: 'Hints are off during the exam so your score stays honest. Finish this section, then ask me and I will explain every answer.',
    };
  }

  const answer = params.correctAnswer?.trim();
  const explanation = params.explanation?.trim();
  if (answer) {
    return {
      revealsAnswer: true,
      text: explanation
        ? `Answer: ${answer}. Why: ${explanation}`
        : `Answer: ${answer}.`,
    };
  }

  const haystack = `${params.questionType ?? ''} ${params.question ?? ''}`.toLowerCase();
  if (/true\s*\/\s*false|not given|tfng/.test(haystack)) {
    return {
      revealsAnswer: true,
      text: 'Direct rule: FALSE means the passage contradicts the statement; NOT GIVEN means the passage never states it. If you cannot point to a line that denies it, the answer is NOT GIVEN.',
    };
  }
  if (/matching headings|heading/.test(haystack)) {
    return {
      revealsAnswer: true,
      text: 'Direct approach: read the first and last sentences of the paragraph, name its main idea in your own words, then pick the heading that paraphrases that idea — ignore headings that only match one keyword.',
    };
  }
  if (/task 1|overview/.test(haystack)) {
    return {
      revealsAnswer: true,
      text: 'Direct answer: Task 1 must have an overview paragraph summarising the main trends without data. No overview caps Task Achievement, however good the details are.',
    };
  }
  if (explanation) {
    return { revealsAnswer: true, text: explanation };
  }
  return {
    revealsAnswer: false,
    text: 'I do not have the stored answer for this question on this screen yet. Open the question in Practice and tap Hint there, or tell me the question and I will answer it directly.',
  };
}
