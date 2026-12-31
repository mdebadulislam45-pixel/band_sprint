/**
 * CD Exam Mock session sequencing + persistence (pure logic, no React).
 *
 * Fixes the audit findings that a browser refresh destroyed CD exam
 * sequencing: the full session (stage/section order, completed/locked
 * sections, answers, essays, per-section ABSOLUTE deadlines as epoch ms,
 * startedAt, Speaking outcome) is persisted to localStorage on every
 * change and restored on mount. Locked sections stay locked/read-only
 * after refresh, an expired deadline auto-advances/submits its section,
 * and refresh/tab-sleep can never extend a deadline because remaining
 * time is always derived from the stored absolute timestamp — there is
 * no decrement counter to pause.
 *
 * Early Finish: skills the candidate never reached are "Unassessed" —
 * not scored 0, not band-averaged. The overall band is computed from
 * assessed skills only and labelled partial when any skill is
 * unassessed. A skill whose time expired WAS presented, so it is
 * assessed (even with zero answers) — expiry is not "untouched".
 *
 * Practice mode does not use this module; its behaviour is untouched.
 */

export type CdStage = 'listening' | 'reading' | 'writing' | 'speaking';
export type CdWrittenSkill = 'listening' | 'reading' | 'writing';

export const CD_STAGE_ORDER: readonly CdStage[] = [
  'listening',
  'reading',
  'writing',
  'speaking',
];

export const CD_STAGE_LABELS: Record<CdStage, string> = {
  listening: 'Listening',
  reading: 'Reading',
  writing: 'Writing',
  speaking: 'Speaking',
};

/** Speaking stage window (interview itself is ~11–14 min). */
export const CD_SPEAKING_STAGE_SEC = 20 * 60;

export type SpeakingOutcome = 'pending' | 'completed' | 'skipped' | 'expired';

/**
 * Server-anchored deadline grant for a stage (see
 * src/services/examDeadlineClient.ts). Persisted with the session so
 * a refresh re-presents/re-requests the SAME idempotent issuance —
 * it can never mint a later deadline. token is null only for the
 * labelled offline fallback.
 */
export interface CdDeadlineGrant {
  stage: CdStage;
  sessionId: string;
  token: string | null;
  source: 'server' | 'offline-fallback';
  deadlineAt: number;
  clientDeadlineAt: number;
  issuedAt: number | null;
  reused: boolean;
}

export interface CdExamSessionState {
  version: 1;
  sessionId: string;
  mode: 'cd_exam';
  standaloneSkill: boolean;
  selectedSetIdx: number;
  setId: string | null;
  /** Current stage in the fixed sequence. */
  stage: CdStage;
  sectionOrder: CdStage[];
  /** Sections finished (proceeded past / submitted); locked forever. */
  completedSections: CdStage[];
  /** Sections whose inputs are read-only (completed ∪ expired). */
  lockedSections: CdStage[];
  /** Sections that ended by deadline expiry (assessed, not untouched). */
  expiredSections: CdStage[];
  /** Skills marked Unassessed by an early Finish / Speaking skip. */
  unassessedSkills: CdStage[];
  answers: Record<string, string>;
  flaggedQuestions: number[];
  task1Essay: string;
  task2Essay: string;
  highlights: string[];
  underlines: string[];
  notes: unknown[];
  /** Absolute epoch-ms deadline per stage; minted once on entry. */
  deadlines: Partial<Record<CdStage, number>>;
  /** Server deadline grants per stage (strict CD only). */
  deadlineGrants?: Partial<Record<CdStage, CdDeadlineGrant>>;
  startedAt: number;
  sectionStartedAt: Partial<Record<CdStage, number>>;
  speakingOutcome: SpeakingOutcome;
  /** Only set if a Speaking band is ever handed back to the sequence. */
  speakingBand: number | null;
  updatedAt: number;
}

export const CD_EXAM_SESSION_STORAGE_BASE_KEY = 'cdielts_exam_session_v1';

const isStage = (v: unknown): v is CdStage =>
  v === 'listening' || v === 'reading' || v === 'writing' || v === 'speaking';

const stageList = (v: unknown): CdStage[] => {
  if (!Array.isArray(v)) return [];
  const seen = new Set<CdStage>();
  for (const item of v) if (isStage(item)) seen.add(item);
  return CD_STAGE_ORDER.filter((s) => seen.has(s));
};

const finitePositive = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;

const stringList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/** Stages expected for this attempt (standalone = only its own skill). */
export function expectedStages(
  standaloneSkill: boolean,
  standaloneStage?: CdWrittenSkill
): CdStage[] {
  if (standaloneSkill && standaloneStage) return [standaloneStage];
  return [...CD_STAGE_ORDER];
}

/** First stage not completed/locked/skipped, or null when sequence done. */
export function firstOpenStage(
  state: Pick<CdExamSessionState, 'sectionOrder' | 'completedSections' | 'unassessedSkills'>
): CdStage | null {
  for (const stage of state.sectionOrder) {
    if (!state.completedSections.includes(stage) && !state.unassessedSkills.includes(stage)) {
      return stage;
    }
  }
  return null;
}

/**
 * Validate/sanitise a parsed persisted session. Returns null for
 * anything unusable. Sequencing is repaired here: if the stored stage
 * is already completed/locked (the refresh-into-Listening bug), the
 * stage moves to the first open stage — a locked section can never
 * become the editable current section again.
 */
export function parseCdExamSession(raw: unknown): CdExamSessionState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.version !== 1 || r.mode !== 'cd_exam') return null;
  if (typeof r.sessionId !== 'string' || !r.sessionId) return null;
  if (typeof r.selectedSetIdx !== 'number' || !Number.isFinite(r.selectedSetIdx)) return null;

  const standaloneSkill = r.standaloneSkill === true;
  const orderRaw = stageList(r.sectionOrder);
  const sectionOrder = orderRaw.length > 0 ? orderRaw : [...CD_STAGE_ORDER];
  const completedSections = stageList(r.completedSections).filter((s) =>
    sectionOrder.includes(s)
  );
  const expiredSections = stageList(r.expiredSections).filter((s) => sectionOrder.includes(s));
  const unassessedSkills = stageList(r.unassessedSkills).filter((s) =>
    sectionOrder.includes(s)
  );
  // Locked = completed ∪ expired, whatever the stored list claimed.
  const lockedSections = CD_STAGE_ORDER.filter(
    (s) => completedSections.includes(s) || expiredSections.includes(s)
  );

  const deadlines: Partial<Record<CdStage, number>> = {};
  const sectionStartedAt: Partial<Record<CdStage, number>> = {};
  const rawDeadlines =
    r.deadlines && typeof r.deadlines === 'object'
      ? (r.deadlines as Record<string, unknown>)
      : {};
  const rawStarted =
    r.sectionStartedAt && typeof r.sectionStartedAt === 'object'
      ? (r.sectionStartedAt as Record<string, unknown>)
      : {};
  for (const stage of CD_STAGE_ORDER) {
    const d = finitePositive(rawDeadlines[stage]);
    if (d !== null) deadlines[stage] = d;
    const s = finitePositive(rawStarted[stage]);
    if (s !== null) sectionStartedAt[stage] = s;
  }

  const deadlineGrants: Partial<Record<CdStage, CdDeadlineGrant>> = {};
  const rawGrants =
    r.deadlineGrants && typeof r.deadlineGrants === 'object'
      ? (r.deadlineGrants as Record<string, unknown>)
      : {};
  for (const stage of CD_STAGE_ORDER) {
    const g = rawGrants[stage] as Record<string, unknown> | null;
    if (!g || typeof g !== 'object') continue;
    // A grant is only honoured for its own session+stage; anything
    // else is dropped rather than trusted.
    if (g.stage !== stage || g.sessionId !== r.sessionId) continue;
    const deadlineAt = finitePositive(g.deadlineAt);
    const clientDeadlineAt = finitePositive(g.clientDeadlineAt);
    if (deadlineAt === null || clientDeadlineAt === null) continue;
    const source = g.source === 'server' && typeof g.token === 'string' && g.token
      ? 'server' as const
      : 'offline-fallback' as const;
    deadlineGrants[stage] = {
      stage,
      sessionId: r.sessionId as string,
      token: source === 'server' ? (g.token as string) : null,
      source,
      deadlineAt,
      clientDeadlineAt,
      issuedAt: finitePositive(g.issuedAt),
      reused: g.reused === true,
    };
  }

  const answers: Record<string, string> = {};
  if (r.answers && typeof r.answers === 'object') {
    for (const [k, v] of Object.entries(r.answers as Record<string, unknown>)) {
      if (typeof v === 'string') answers[k] = v;
    }
  }

  const speakingOutcome: SpeakingOutcome =
    r.speakingOutcome === 'completed' ||
    r.speakingOutcome === 'skipped' ||
    r.speakingOutcome === 'expired'
      ? r.speakingOutcome
      : 'pending';
  const speakingBandRaw = r.speakingBand;
  const speakingBand =
    typeof speakingBandRaw === 'number' &&
    Number.isFinite(speakingBandRaw) &&
    speakingBandRaw >= 1 &&
    speakingBandRaw <= 9
      ? speakingBandRaw
      : null;

  const state: CdExamSessionState = {
    version: 1,
    sessionId: r.sessionId,
    mode: 'cd_exam',
    standaloneSkill,
    selectedSetIdx: Math.max(0, Math.floor(r.selectedSetIdx)),
    setId: typeof r.setId === 'string' && r.setId ? r.setId : null,
    stage: isStage(r.stage) ? r.stage : sectionOrder[0],
    sectionOrder,
    completedSections,
    lockedSections,
    expiredSections,
    unassessedSkills,
    answers,
    flaggedQuestions: Array.isArray(r.flaggedQuestions)
      ? r.flaggedQuestions.filter(
          (x): x is number => typeof x === 'number' && Number.isFinite(x)
        )
      : [],
    task1Essay: typeof r.task1Essay === 'string' ? r.task1Essay : '',
    task2Essay: typeof r.task2Essay === 'string' ? r.task2Essay : '',
    highlights: stringList(r.highlights),
    underlines: stringList(r.underlines),
    notes: Array.isArray(r.notes) ? r.notes : [],
    deadlines,
    deadlineGrants,
    startedAt: finitePositive(r.startedAt) ?? finitePositive(r.updatedAt) ?? 0,
    sectionStartedAt,
    speakingOutcome,
    speakingBand,
    updatedAt: finitePositive(r.updatedAt) ?? 0,
  };

  // Sequencing repair: current stage must be open and in the order.
  const open = firstOpenStage(state);
  if (
    !sectionOrder.includes(state.stage) ||
    completedSections.includes(state.stage) ||
    unassessedSkills.includes(state.stage)
  ) {
    state.stage = open ?? sectionOrder[sectionOrder.length - 1];
  }
  return state;
}

export function createCdExamSession(params: {
  sessionId: string;
  standaloneSkill: boolean;
  standaloneStage?: CdWrittenSkill;
  selectedSetIdx: number;
  setId: string | null;
  now: number;
  firstStageDurationSec: number;
}): CdExamSessionState {
  const sectionOrder = expectedStages(params.standaloneSkill, params.standaloneStage);
  const stage = sectionOrder[0];
  return {
    version: 1,
    sessionId: params.sessionId,
    mode: 'cd_exam',
    standaloneSkill: params.standaloneSkill,
    selectedSetIdx: params.selectedSetIdx,
    setId: params.setId,
    stage,
    sectionOrder,
    completedSections: [],
    lockedSections: [],
    expiredSections: [],
    unassessedSkills: [],
    answers: {},
    flaggedQuestions: [],
    task1Essay: '',
    task2Essay: '',
    highlights: [],
    underlines: [],
    notes: [],
    deadlines: { [stage]: params.now + Math.max(0, params.firstStageDurationSec) * 1000 },
    deadlineGrants: {},
    startedAt: params.now,
    sectionStartedAt: { [stage]: params.now },
    speakingOutcome: 'pending',
    speakingBand: null,
    updatedAt: params.now,
  };
}

/**
 * Mint a stage deadline on first entry only. An existing deadline is
 * returned unchanged — re-entry/refresh/tab-sleep never extends it.
 */
export function ensureStageDeadline(
  state: CdExamSessionState,
  stage: CdStage,
  durationSec: number,
  now: number
): CdExamSessionState {
  if (finitePositive(state.deadlines[stage]) !== null) return state;
  return {
    ...state,
    deadlines: { ...state.deadlines, [stage]: now + Math.max(0, durationSec) * 1000 },
    sectionStartedAt: { ...state.sectionStartedAt, [stage]: state.sectionStartedAt[stage] ?? now },
    updatedAt: now,
  };
}

export function remainingSecFromAbsoluteDeadline(
  deadlineAt: number | null | undefined,
  now: number
): number {
  if (typeof deadlineAt !== 'number' || !Number.isFinite(deadlineAt)) return 0;
  return Math.max(0, Math.ceil((deadlineAt - now) / 1000));
}

export function isStageExpired(
  state: Pick<CdExamSessionState, 'deadlines'>,
  stage: CdStage,
  now: number
): boolean {
  const d = state.deadlines[stage];
  return typeof d === 'number' && Number.isFinite(d) && d > 0 && now >= d;
}

export interface RestoreResolution {
  state: CdExamSessionState;
  /** Stage that expired while away and must auto-advance/submit, if any. */
  expiredStage: CdStage | null;
  /** True when every stage is completed/unassessed (ready for results). */
  sequenceComplete: boolean;
}

/**
 * Resolve a restored session against the wall clock. If the current
 * stage's absolute deadline passed while the tab was closed/asleep,
 * that section is locked+expired (assessed) and the sequence advances
 * to the next open stage — time away counts, it never pauses.
 */
export function resolveRestoredSession(
  input: CdExamSessionState,
  now: number
): RestoreResolution {
  let state = input;
  let expiredStage: CdStage | null = null;
  const current = state.stage;
  if (
    !state.completedSections.includes(current) &&
    !state.unassessedSkills.includes(current) &&
    isStageExpired(state, current, now)
  ) {
    expiredStage = current;
    state = completeStage(state, current, { expired: true, now });
  }
  const open = firstOpenStage(state);
  if (open && state.stage !== open && state.completedSections.includes(state.stage)) {
    state = { ...state, stage: open };
  }
  return { state, expiredStage, sequenceComplete: open === null };
}

/** Mark a stage completed+locked and move to the next open stage. */
export function completeStage(
  state: CdExamSessionState,
  stage: CdStage,
  opts: { expired?: boolean; now: number }
): CdExamSessionState {
  const completedSections = CD_STAGE_ORDER.filter(
    (s) => s === stage || state.completedSections.includes(s)
  );
  const expiredSections = opts.expired
    ? CD_STAGE_ORDER.filter((s) => s === stage || state.expiredSections.includes(s))
    : state.expiredSections;
  const lockedSections = CD_STAGE_ORDER.filter(
    (s) => completedSections.includes(s) || expiredSections.includes(s)
  );
  const next: CdExamSessionState = {
    ...state,
    completedSections,
    expiredSections,
    lockedSections,
    speakingOutcome:
      stage === 'speaking'
        ? opts.expired
          ? 'expired'
          : state.speakingOutcome === 'pending'
            ? 'completed'
            : state.speakingOutcome
        : state.speakingOutcome,
    updatedAt: opts.now,
  };
  const open = firstOpenStage(next);
  next.stage = open ?? stage;
  return next;
}

/** Skip Speaking with confirm: unassessed, sequence returns to results. */
export function skipSpeakingStage(state: CdExamSessionState, now: number): CdExamSessionState {
  const unassessedSkills = CD_STAGE_ORDER.filter(
    (s) => s === 'speaking' || state.unassessedSkills.includes(s)
  );
  return { ...state, unassessedSkills, speakingOutcome: 'skipped', updatedAt: now };
}

export interface SkillTouchEvidence {
  /** Answered question count per objective skill. */
  listeningAnswered: number;
  readingAnswered: number;
  /** Any writing text at all. */
  writingHasText: boolean;
}

/**
 * Skills an early Finish would leave untouched: expected, not
 * completed, not expired, not the current (already presented) stage,
 * and with no evidence of work. Current stage is assessed even if
 * blank — the candidate was in it and chose to finish. Expired stages
 * are assessed even if blank — their time ran.
 */
export function untouchedSkills(
  state: Pick<
    CdExamSessionState,
    'sectionOrder' | 'completedSections' | 'expiredSections' | 'unassessedSkills' | 'stage' | 'speakingOutcome' | 'speakingBand'
  >,
  evidence: SkillTouchEvidence
): CdStage[] {
  return state.sectionOrder.filter((stage) => {
    if (stage === state.stage) return false;
    if (state.completedSections.includes(stage)) return false;
    if (state.expiredSections.includes(stage)) return false;
    if (state.unassessedSkills.includes(stage)) return false;
    switch (stage) {
      case 'listening':
        return evidence.listeningAnswered <= 0;
      case 'reading':
        return evidence.readingAnswered <= 0;
      case 'writing':
        return !evidence.writingHasText;
      case 'speaking':
        return state.speakingOutcome === 'pending' && state.speakingBand === null;
    }
  });
}

/** IELTS overall rounding: .25 rounds up to .5, .75 up to next whole. */
export function roundOverallBand(rawAverage: number): number {
  const clamped = Math.max(0, Math.min(9, rawAverage));
  const floor = Math.floor(clamped);
  const frac = clamped - floor;
  if (frac < 0.25) return floor;
  if (frac < 0.75) return floor + 0.5;
  return Math.min(9, floor + 1);
}

export interface OverallResult {
  /** Null only when no skill was assessed at all. */
  overallBand: number | null;
  /** True when any expected skill is unassessed / has no band. */
  isPartial: boolean;
  assessedSkills: CdStage[];
  unassessedSkills: CdStage[];
}

/**
 * Overall from assessed skills only. Unassessed skills are excluded
 * from the average (never counted as 0) and make the result partial.
 */
export function computeOverallFromAssessed(params: {
  bands: Partial<Record<CdStage, number | null>>;
  expected: readonly CdStage[];
  unassessed: readonly CdStage[];
}): OverallResult {
  const assessedSkills: CdStage[] = [];
  const unassessedSkills: CdStage[] = [];
  let sum = 0;
  for (const stage of params.expected) {
    const band = params.bands[stage];
    if (
      !params.unassessed.includes(stage) &&
      typeof band === 'number' &&
      Number.isFinite(band)
    ) {
      assessedSkills.push(stage);
      sum += band;
    } else {
      unassessedSkills.push(stage);
    }
  }
  return {
    overallBand:
      assessedSkills.length > 0 ? roundOverallBand(sum / assessedSkills.length) : null,
    isPartial: unassessedSkills.length > 0,
    assessedSkills,
    unassessedSkills,
  };
}

/* ------------------------- storage helpers ------------------------- */

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function saveCdExamSession(
  storage: KeyValueStorage,
  key: string,
  state: CdExamSessionState
): boolean {
  try {
    storage.setItem(key, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function loadCdExamSession(
  storage: KeyValueStorage,
  key: string
): CdExamSessionState | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return parseCdExamSession(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function clearCdExamSession(storage: KeyValueStorage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}
