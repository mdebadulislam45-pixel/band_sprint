import type {
  BarnabyAuraTone,
  BarnabyCanonicalPose,
  BarnabyEmoteEventDetail,
  BarnabyEmoteId,
  BarnabyExpression,
  BarnabyExpressionConfig,
  BarnabyMode,
  BarnabyVisibilitySetting,
} from '../types/barnaby';
import { recordLabScoreAndCheckPersonalBest } from './barnabyPerformanceFlair';
import type { BarnabyPoseState } from './getBarnabyState';

export const BARNABY_VISIBILITY_STORAGE_KEY = 'bandsprint_barnaby_visibility_v1';
export const BARNABY_VISIBILITY_EVENT = 'bandsprint_barnaby_visibility_updated';
export const BARNABY_FOCUS_MODE_STORAGE_KEY = 'bandsprint_barnaby_focus_mode_v1';
export const BARNABY_FOCUS_MODE_EVENT = 'bandsprint_barnaby_focus_mode_updated';
export const BARNABY_CELEBRATION_EVENT = 'bandsprint_barnaby_celebration_triggered';
export const BARNABY_CELEBRATION_DURATION_MS = 4000;
export const BARNABY_EMOTE_EVENT = 'bandsprint_barnaby_emote_triggered';
export const BARNABY_EXAMINER_SPEAKING_EVENT = 'bandsprint_examiner_speaking';
export const BARNABY_USER_AFFIRMATION_EVENT = 'bandsprint_user_affirmation';
export const BARNABY_THINKING_EVENT = 'bandsprint_barnaby_thinking';

export interface BarnabyExaminerSpeakingDetail {
  speaking: boolean;
  source?: string;
  speakerId?: string;
  text?: string;
  simulatedDurationMs?: number;
}

export interface BarnabyUserAffirmationDetail {
  label?: string;
  source?: string;
}

export interface BarnabyThinkingDetail {
  thinking: boolean;
  source?: string;
  label?: string;
}

export function estimateSimulatedSpeechMs(text?: string | null): number {
  const words = (text || '').trim().split(/\s+/).filter(Boolean).length;
  if (words <= 0) return 2800;
  return Math.max(2000, Math.min(5400, Math.round((words / 2.6) * 1000)));
}

export function notifyExaminerFeedbackSpeaking(
  detail: BarnabyExaminerSpeakingDetail
): void {
  if (typeof window === 'undefined') return;
  const simulatedDurationMs =
    detail.speaking && detail.simulatedDurationMs === undefined
      ? estimateSimulatedSpeechMs(detail.text)
      : detail.simulatedDurationMs;
  window.dispatchEvent(
    new CustomEvent<BarnabyExaminerSpeakingDetail>(BARNABY_EXAMINER_SPEAKING_EVENT, {
      detail: {
        ...detail,
        simulatedDurationMs,
      },
    })
  );
}

export function notifyUserAffirmation(label?: string, source?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<BarnabyUserAffirmationDetail>(BARNABY_USER_AFFIRMATION_EVENT, {
      detail: { label, source },
    })
  );
}

export function notifyBarnabyThinking(
  thinking: boolean,
  source?: string,
  label?: string
): void {
  if (typeof window === 'undefined') return;
  const win = window as unknown as Record<string, unknown>;
  const currentCount =
    typeof win.__BANDSPRINT_BARNABY_THINKING_COUNT__ === 'number'
      ? (win.__BANDSPRINT_BARNABY_THINKING_COUNT__ as number)
      : 0;
  const nextCount = thinking ? currentCount + 1 : Math.max(0, currentCount - 1);
  win.__BANDSPRINT_BARNABY_THINKING_COUNT__ = nextCount;
  const isThinking = nextCount > 0;
  win.__BANDSPRINT_BARNABY_THINKING__ = isThinking;
  window.dispatchEvent(
    new CustomEvent<BarnabyThinkingDetail>(BARNABY_THINKING_EVENT, {
      detail: { thinking: isThinking, source, label },
    })
  );
}

export function getGlobalBarnabyThinking(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as Record<string, unknown>;
  return Boolean(win.__BANDSPRINT_BARNABY_THINKING__);
}

export async function withBarnabyThinking<T>(
  task: () => Promise<T>,
  source?: string,
  label?: string
): Promise<T> {
  notifyBarnabyThinking(true, source, label);
  try {
    return await task();
  } finally {
    notifyBarnabyThinking(false, source, label);
  }
}

export const BARNABY_EMOTE_META: Record<
  BarnabyEmoteId,
  {
    label: string;
    expression: BarnabyExpression;
    defaultDurationMs: number;
    auraTone: BarnabyAuraTone;
  }
> = {
  celebrating: {
    label: 'Celebrating',
    expression: 'celebrating',
    defaultDurationMs: 4200,
    auraTone: 'gold',
  },
  proud: {
    label: 'Proud',
    expression: 'proud',
    defaultDurationMs: 3200,
    auraTone: 'gold',
  },
  thinking: {
    label: 'Thinking',
    expression: 'thinking',
    defaultDurationMs: 3800,
    auraTone: 'lavender',
  },
  encouraging: {
    label: 'Encouraging',
    expression: 'encouraging',
    defaultDurationMs: 3600,
    auraTone: 'emerald',
  },
  surprised: {
    label: 'Trap Alert',
    expression: 'surprised',
    defaultDurationMs: 3200,
    auraTone: 'lavender',
  },
};

const AURA_STYLES: Record<
  BarnabyAuraTone,
  { hex: string; ringClasses: string; pillClasses: string }
> = {
  emerald: {
    hex: '#134E41',
    ringClasses: 'ring-2 ring-[#134E41]/30 border-[#134E41]/25',
    pillClasses:
      'bg-[#134E41]/10 text-[#134E41] dark:bg-[#1F8A70]/20 dark:text-[#6EE7B7]',
  },
  gold: {
    hex: '#F59E0B',
    ringClasses: 'ring-2 ring-[#F59E0B]/40 border-[#F59E0B]/35',
    pillClasses:
      'bg-[#F59E0B]/15 text-[#B45309] dark:bg-[#F59E0B]/20 dark:text-[#FBBF24]',
  },
  lavender: {
    hex: '#A78BFA',
    ringClasses: 'ring-2 ring-[#A78BFA]/40 border-[#A78BFA]/35',
    pillClasses:
      'bg-[#A78BFA]/15 text-[#5B21B6] dark:bg-[#A78BFA]/20 dark:text-[#DDD6FE]',
  },
};

function makeExpr(
  expression: BarnabyExpression,
  pose: BarnabyCanonicalPose,
  statusLabel: string,
  auraTone: BarnabyAuraTone,
  hoverDurationSec: number
): BarnabyExpressionConfig {
  const aura = AURA_STYLES[auraTone];
  return {
    expression,
    pose,
    spritePath: `/assets/barnaby/${pose}.png`,
    statusLabel,
    auraTone,
    auraHex: aura.hex,
    ringClasses: aura.ringClasses,
    pillClasses: aura.pillClasses,
    hoverDurationSec,
  };
}

/**
 * Deterministic 20-expression registry mapping every emotional state to:
 * - One of the 5 canonical Barnaby sprites
 * - Distinct plain-text status label (zero emojis)
 * - Subtle aura ring (#134E41 emerald / #F59E0B gold / #A78BFA celestial lavender)
 * - Weightless floating physics speed
 */
export const BARNABY_EXPRESSION_MAP: Record<BarnabyExpression, BarnabyExpressionConfig> = {
  neutral: makeExpr('neutral', 'studying', 'Ready', 'emerald', 4.2),
  happy: makeExpr('happy', 'greeting', 'Pleased', 'gold', 3.9),
  curious: makeExpr('curious', 'analyzing', 'Curious', 'lavender', 4.0),
  thinking: makeExpr('thinking', 'analyzing', 'Thinking', 'lavender', 4.6),
  analytical: makeExpr('analytical', 'analyzing', 'Analyzing', 'emerald', 4.5),
  focused: makeExpr('focused', 'studying', 'Focused', 'emerald', 5.0),
  encouraging: makeExpr('encouraging', 'encouraging', 'Encouraging', 'emerald', 4.2),
  proud: makeExpr('proud', 'celebrating', 'Proud', 'gold', 3.6),
  excited: makeExpr('excited', 'celebrating', 'Excited', 'gold', 3.2),
  celebrating: makeExpr('celebrating', 'celebrating', 'Milestone', 'gold', 3.1),
  confused: makeExpr('confused', 'analyzing', 'Checking', 'lavender', 4.5),
  surprised: makeExpr('surprised', 'greeting', 'Noticed', 'gold', 3.5),
  sleepy: makeExpr('sleepy', 'encouraging', 'Calm Pace', 'lavender', 5.6),
  relaxed: makeExpr('relaxed', 'studying', 'Steady', 'emerald', 5.2),
  empathetic: makeExpr('empathetic', 'encouraging', 'With You', 'lavender', 4.8),
  determined: makeExpr('determined', 'studying', 'Targeted', 'emerald', 3.8),
  playful: makeExpr('playful', 'greeting', 'Light Sprint', 'gold', 3.4),
  shy: makeExpr('shy', 'greeting', 'Quiet Support', 'lavender', 4.8),
  listening: makeExpr('listening', 'analyzing', 'Listening', 'emerald', 4.4),
  welcoming: makeExpr('welcoming', 'greeting', 'Welcome Back', 'gold', 4.1),
};

export function getBarnabyExpressionConfig(
  expression: BarnabyExpression
): BarnabyExpressionConfig {
  return BARNABY_EXPRESSION_MAP[expression] || BARNABY_EXPRESSION_MAP.neutral;
}

export function poseToDefaultExpression(pose: BarnabyPoseState): BarnabyExpression {
  switch (pose) {
    case 'analyzing':
      return 'analytical';
    case 'greeting':
      return 'welcoming';
    case 'celebrating':
      return 'celebrating';
    case 'encouraging':
      return 'encouraging';
    case 'studying':
    default:
      return 'focused';
  }
}

export interface ResolveBarnabyExpressionInput {
  mode: BarnabyMode;
  pose?: BarnabyPoseState;
  isAnalyzing?: boolean;
  isDrawerOpen?: boolean;
  isTutorHint?: boolean;
  currentEstimate: number | null;
  targetBand: number | null;
  daysInactive?: number;
  allDailyTasksCompleted?: boolean;
  topWeakness?: string | null;
  bandDelta?: number | null;
  emotionalCue?:
    | 'overwhelmed_or_tired'
    | 'repeated_mistakes'
    | 'genuine_achievement'
    | 'neutral';
}

export function resolveBarnabyExpression(
  input: ResolveBarnabyExpressionInput
): BarnabyExpression {
  if (input.mode === 'celebration') return 'celebrating';
  if (input.isAnalyzing) return 'analytical';
  if (input.emotionalCue === 'overwhelmed_or_tired') return 'sleepy';
  if (input.emotionalCue === 'repeated_mistakes') return 'empathetic';
  if (input.emotionalCue === 'genuine_achievement') return 'proud';
  if (input.isTutorHint) return 'curious';
  if (input.isDrawerOpen) return 'listening';

  if (input.pose) {
    if (input.pose === 'analyzing' && typeof input.bandDelta === 'number') {
      if (input.bandDelta >= 0.5) return 'proud';
      if (input.bandDelta < 0) return 'analytical';
      return 'thinking';
    }
    if (input.pose === 'studying' && input.topWeakness) {
      return 'determined';
    }
    return poseToDefaultExpression(input.pose);
  }

  if (input.currentEstimate === null) return 'welcoming';
  if ((input.daysInactive ?? 0) >= 3) return 'welcoming';
  if (input.allDailyTasksCompleted || (input.targetBand !== null && input.currentEstimate >= input.targetBand)) {
    return 'celebrating';
  }
  if (input.topWeakness) return 'determined';
  if (input.targetBand !== null && input.currentEstimate < input.targetBand) return 'encouraging';
  return 'focused';
}

export function resolveBarnabyMode(params: {
  isActiveExam?: boolean;
  globalExamActive?: boolean;
  currentPath?: string;
  isCelebrating?: boolean;
  isTutorHint?: boolean;
  isDrawerOpen?: boolean;
  timedPaths?: ReadonlySet<string>;
}): BarnabyMode {
  const normalized = (params.currentPath || '/').replace(/\/+$/, '') || '/';
  if (params.isActiveExam || params.globalExamActive) {
    return 'focus';
  }
  if (params.isCelebrating) return 'celebration';
  if (params.timedPaths?.has(normalized)) {
    return 'focus';
  }
  if (params.isTutorHint) return 'tutor';
  if (params.isDrawerOpen) return 'companion';
  return 'ambient';
}

export function getBarnabyVisibility(): BarnabyVisibilitySetting {
  if (typeof localStorage === 'undefined') return 'ambient_and_tutor';
  try {
    const raw = localStorage.getItem(BARNABY_VISIBILITY_STORAGE_KEY);
    if (
      raw === 'ambient_and_tutor' ||
      raw === 'minimal_badge' ||
      raw === 'hidden_focus_only'
    ) {
      return raw;
    }
  } catch {
    // ignore storage read errors
  }
  return 'ambient_and_tutor';
}

export function setBarnabyVisibility(setting: BarnabyVisibilitySetting): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(BARNABY_VISIBILITY_STORAGE_KEY, setting);
    }
  } catch {
    // ignore storage write errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<BarnabyVisibilitySetting>(BARNABY_VISIBILITY_EVENT, {
        detail: setting,
      })
    );
  }
}

export function getBarnabyFocusMode(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(BARNABY_FOCUS_MODE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setBarnabyFocusMode(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(BARNABY_FOCUS_MODE_STORAGE_KEY, String(enabled));
    }
  } catch {
    // ignore storage write errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<boolean>(BARNABY_FOCUS_MODE_EVENT, {
        detail: enabled,
      })
    );
  }
}

export function triggerBarnabyCelebration(reason?: string): void {
  if (typeof window === 'undefined') return;
  const cleanNote =
    reason === 'spoken_warmup_complete'
      ? '60-second spoken warm-up completed successfully — fluency boosted.'
      : reason && reason.includes('_') && !reason.includes(' ')
      ? 'Milestone achieved — steady progress recorded.'
      : reason;
  window.dispatchEvent(
    new CustomEvent<{ reason?: string; note?: string; durationMs: number }>(
      BARNABY_CELEBRATION_EVENT,
      {
        detail: {
          reason,
          note: cleanNote,
          durationMs: BARNABY_CELEBRATION_DURATION_MS,
        },
      }
    )
  );
}

export function triggerBarnabyEmote(detail: BarnabyEmoteEventDetail): void {
  if (typeof window === 'undefined') return;
  const meta = BARNABY_EMOTE_META[detail.emote];
  window.dispatchEvent(
    new CustomEvent<BarnabyEmoteEventDetail>(BARNABY_EMOTE_EVENT, {
      detail: {
        ...detail,
        durationMs: detail.durationMs ?? meta.defaultDurationMs,
        intensity: detail.intensity ?? 'normal',
      },
    })
  );
}

export interface BarnabyPerformanceReactionInput {
  lab: string;
  outcome: 'correct' | 'wrong' | 'hint' | 'thinking' | 'streak' | 'summary';
  streakCount?: number;
  brokenStreak?: number;
  scorePct?: number;
  bandScore?: number;
  detailText?: string;
}

/**
 * Translates real practice-lab user performance into a specific 3D Barnaby emote
 * (celebrating, proud, thinking, encouraging, or surprised) with a concise coaching cue.
 */
export function triggerBarnabyPerformanceReaction(
  input: BarnabyPerformanceReactionInput
): BarnabyEmoteId {
  const { lab, outcome, streakCount = 0, brokenStreak = 0, scorePct, bandScore, detailText } = input;

  let emote: BarnabyEmoteId = 'proud';
  let message = detailText;
  let intensity: BarnabyEmoteEventDetail['intensity'] = 'normal';

  if (outcome === 'streak' || (outcome === 'correct' && streakCount >= 3)) {
    emote = 'celebrating';
    intensity = 'high';
    message =
      detailText ||
      `${streakCount >= 3 ? `${streakCount} accurate answers in a row` : 'Consistent accuracy'} in ${lab}.`;
  } else if (outcome === 'summary') {
    const newPersonalBest = recordLabScoreAndCheckPersonalBest({
      labKey: lab,
      labLabel: lab,
      bandScore,
      scorePct,
    });
    const isHighBand = typeof bandScore === 'number' && bandScore >= 7.0;
    const isHighPct = typeof scorePct === 'number' && scorePct >= 75;
    const hasAnyCorrect =
      (typeof scorePct === 'number' && scorePct > 0) ||
      (typeof bandScore === 'number' && bandScore >= 4.0);
    const isSolidBand = typeof bandScore === 'number' && bandScore >= 6.0;
    const isSolidPct = typeof scorePct === 'number' && scorePct >= 55;

    if (newPersonalBest || isHighBand || isHighPct || hasAnyCorrect) {
      emote = 'celebrating';
      intensity = 'high';
      const metric =
        typeof bandScore === 'number'
          ? `Band ${bandScore.toFixed(1)}`
          : typeof scorePct === 'number'
          ? `${scorePct}%`
          : 'a strong result';
      message =
        detailText ||
        (newPersonalBest
          ? `New personal best in ${lab} (${metric}). Consistent precision is showing.`
          : `Strong ${lab} result (${metric}). Keep your pacing steady on the next set.`);
    } else if (isSolidBand || isSolidPct) {
      emote = 'proud';
      intensity = 'normal';
      const metric =
        typeof bandScore === 'number'
          ? `Band ${bandScore.toFixed(1)}`
          : typeof scorePct === 'number'
          ? `${scorePct}%`
          : 'solid progress';
      message = detailText || `Solid ${lab} run (${metric}). Review the missed traps to push higher.`;
    } else {
      emote = 'encouraging';
      intensity = 'normal';
      const metric =
        typeof bandScore === 'number'
          ? `Band ${bandScore.toFixed(1)}`
          : typeof scorePct === 'number'
          ? `${scorePct}%`
          : 'this round';
      message =
        detailText ||
        `Useful diagnostic effort in ${lab} (${metric}). Each trap identified now protects exam marks.`;
    }
  } else if (outcome === 'correct') {
    emote = 'proud';
    intensity = 'normal';
    message = detailText || `Accurate read in ${lab}. Good attention to the evidence.`;
  } else if (outcome === 'hint' || outcome === 'thinking') {
    emote = 'thinking';
    intensity = 'subtle';
    message =
      detailText ||
      (outcome === 'hint'
        ? `Let us examine the clue together in ${lab}.`
        : `Analysing your ${lab} response carefully...`);
  } else if (outcome === 'wrong') {
    if (brokenStreak >= 3) {
      emote = 'surprised';
      intensity = 'normal';
      message =
        detailText ||
        `A subtle IELTS distractor broke your ${brokenStreak}-answer run. Check the exact trap cue.`;
    } else {
      emote = 'encouraging';
      intensity = 'normal';
      message =
        detailText ||
        `Close in ${lab}. Compare the trap wording with the passage before moving on.`;
    }
  }

  if (emote === 'celebrating') {
    triggerBarnabyCelebration(message);
  }

  triggerBarnabyEmote({
    emote,
    lab,
    message,
    intensity,
    durationMs: emote === 'celebrating' ? 4800 : undefined,
  });

  return emote;
}
