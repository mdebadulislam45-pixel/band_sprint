/**
 * Creative Bundle 1 — core logic (2027-01-02).
 *
 * Pure, dependency-light derivations for the journey track, today's plan,
 * the mistake monster, the streak ramp, 60-second battles and the share
 * card. No React, no storage, no network: UI/integration layers feed real
 * counts in and render what comes back.
 *
 * Honesty rules baked in (BandSprint never fakes progress):
 * - No evidence -> no band position, no band line, "Not assessed yet".
 * - An estimate is always labelled an estimate, never a mock result.
 * - A step is `done` only from a real count, never from absence of data
 *   (e.g. zero open mistakes does not mark the review step done).
 * - Streak copy never guilts; freezes are framed as rest-day cover.
 */

/** Amber used for reward moments (streak fire, PB, monster damage). */
export const REWARD_AMBER = '#F4A62A';

/* ------------------------------------------------------------------ */
/* Shared sanitizers                                                   */
/* ------------------------------------------------------------------ */

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Non-negative integer count; NaN/Infinity/negatives become 0. */
const sanitizeCount = (value: number | null | undefined): number => {
  if (value === null || value === undefined || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
};

/**
 * IELTS band sanitized to 0-9 in half steps.
 * Returns null for missing/non-finite input so callers can stay honest
 * instead of inventing a band.
 */
const sanitizeBand = (value: number | null | undefined): number | null => {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return clamp(Math.round(value * 2) / 2, 0, 9);
};

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
/** "7" -> "৭", "7.5" -> "৭.৫" for Bangla copy. */
const toBnDigits = (value: number | string): string =>
  String(value).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);

export type JourneySkill = 'listening' | 'reading' | 'writing' | 'speaking';

const SKILL_ORDER: JourneySkill[] = ['listening', 'reading', 'writing', 'speaking'];
const SKILL_LABEL: Record<JourneySkill, string> = {
  listening: 'Listening',
  reading: 'Reading',
  writing: 'Writing',
  speaking: 'Speaking'
};
const SKILL_BANGLA: Record<JourneySkill, string> = {
  listening: 'শোনা',
  reading: 'পড়া',
  writing: 'লেখা',
  speaking: 'বলা'
};

/* ------------------------------------------------------------------ */
/* Journey track (Band 5.5 -> 8.0)                                     */
/* ------------------------------------------------------------------ */

export type JourneyEvidence = 'none' | 'estimate' | 'mock-proven';

export interface JourneyInput {
  currentBand: number | null;
  targetBand: number;
  evidence: JourneyEvidence;
  skillBands?: Partial<Record<JourneySkill, number | null>>;
  dailyDone?: number;
  dailyTotal?: number;
}

export interface JourneyStation {
  id: JourneySkill | 'daily';
  label: string;
  bangla: string;
  /** Sanitized skill band, or null when unknown (always null for daily). */
  band: number | null;
  state: 'done' | 'current' | 'ahead' | 'unknown';
}

export interface Journey {
  startBand: 5.5;
  endBand: 8;
  targetBand: number;
  /** Null unless there is real evidence behind it — never faked. */
  currentBand: number | null;
  evidence: JourneyEvidence;
  /** 0-100 along the 5.5-8 track; null when there is no evidence. */
  positionPct: number | null;
  targetPct: number;
  stations: JourneyStation[];
  label: string;
  nextStep: string;
}

const JOURNEY_START = 5.5;
const JOURNEY_END = 8;
const DEFAULT_TARGET_BAND = 7;

const bandToTrackPct = (band: number): number =>
  Math.round(clamp(((band - JOURNEY_START) / (JOURNEY_END - JOURNEY_START)) * 100, 0, 100) * 10) / 10;

export function deriveJourney(input: JourneyInput): Journey {
  const targetBand = sanitizeBand(input.targetBand) ?? DEFAULT_TARGET_BAND;
  const rawBand = sanitizeBand(input.currentBand);
  // Evidence without a band (or a band without evidence) proves nothing:
  // downgrade to 'none' so no surface can display an unsupported band.
  const evidence: JourneyEvidence =
    rawBand !== null && input.evidence !== 'none' ? input.evidence : 'none';
  const currentBand = evidence === 'none' ? null : rawBand;

  const skillBands = SKILL_ORDER.map((skill) => ({
    skill,
    band: sanitizeBand(input.skillBands?.[skill])
  }));
  const known = skillBands.filter(
    (entry): entry is { skill: JourneySkill; band: number } => entry.band !== null
  );
  const weakest =
    known.length > 0
      ? known.reduce((min, entry) => (entry.band < min.band ? entry : min), known[0])
      : null;

  const stations: JourneyStation[] = skillBands.map(({ skill, band }) => ({
    id: skill,
    label: SKILL_LABEL[skill],
    bangla: SKILL_BANGLA[skill],
    band,
    state:
      band === null
        ? 'unknown'
        : band >= targetBand
          ? 'done'
          : weakest !== null && weakest.skill === skill
            ? 'current'
            : 'ahead'
  }));

  const dailyTotal = sanitizeCount(input.dailyTotal);
  const dailyDone = sanitizeCount(input.dailyDone);
  stations.push({
    id: 'daily',
    label: 'Daily Sprint',
    bangla: 'দৈনিক স্প্রিন্ট',
    band: null,
    state:
      dailyTotal === 0
        ? 'unknown'
        : dailyDone >= dailyTotal
          ? 'done'
          : dailyDone > 0
            ? 'current'
            : 'ahead'
  });

  const label =
    evidence === 'mock-proven'
      ? 'Mock-proven'
      : evidence === 'estimate'
        ? 'Estimate — not a mock result'
        : 'Not assessed yet';

  let nextStep: string;
  if (evidence === 'none') {
    nextStep = 'Take the short diagnostic or a mock test to find your real starting band.';
  } else if (evidence === 'estimate') {
    nextStep = weakest
      ? `Practise ${SKILL_LABEL[weakest.skill]}, then take a full mock to turn this estimate into a proven band.`
      : 'Take a full mock test to turn this estimate into a proven band.';
  } else if (currentBand !== null && currentBand >= targetBand) {
    nextStep = 'Target reached on a mock — keep it warm with daily practice and another mock soon.';
  } else if (weakest) {
    nextStep = `Focus on ${SKILL_LABEL[weakest.skill]} next — it is your lowest skill right now.`;
  } else {
    nextStep = 'Practise your weakest skill, then re-mock to check your progress.';
  }

  return {
    startBand: JOURNEY_START,
    endBand: JOURNEY_END,
    targetBand,
    currentBand,
    evidence,
    positionPct: currentBand === null ? null : bandToTrackPct(currentBand),
    targetPct: bandToTrackPct(targetBand),
    stations,
    label,
    nextStep
  };
}

/* ------------------------------------------------------------------ */
/* Today's plan (4 steps, done only from real counts)                  */
/* ------------------------------------------------------------------ */

export interface TodayPlanInput {
  dailyDone: number;
  dailyTotal: number;
  weakSkill: JourneySkill | null;
  /** Optional: true only when the weak skill was really practised today. */
  weakSkillPractisedToday?: boolean;
  openMistakes: number;
  mistakesReviewedToday: number;
  mockDoneToday: boolean;
  hasMockEvidence: boolean;
}

export interface TodayPlanStep {
  id: 'daily' | 'weak-skill' | 'mistakes' | 'mock';
  label: string;
  bangla: string;
  href: string;
  done: boolean;
  detail: string;
}

export function deriveTodayPlan(input: TodayPlanInput): TodayPlanStep[] {
  const dailyTotal = sanitizeCount(input.dailyTotal);
  const dailyDone = sanitizeCount(input.dailyDone);
  const openMistakes = sanitizeCount(input.openMistakes);
  const reviewedToday = sanitizeCount(input.mistakesReviewedToday);
  const weakSkill = input.weakSkill;

  const dailyStep: TodayPlanStep = {
    id: 'daily',
    label: 'Daily Sprint',
    bangla: 'দৈনিক স্প্রিন্ট',
    href: '/learn/daily-sprint',
    done: dailyTotal > 0 && dailyDone >= dailyTotal,
    detail:
      dailyTotal === 0
        ? 'No daily tasks set yet'
        : `${Math.min(dailyDone, dailyTotal)}/${dailyTotal} done today`
  };

  const weakSkillStep: TodayPlanStep =
    weakSkill === null
      ? {
          id: 'weak-skill',
          label: 'Find your weak skill',
          bangla: 'দুর্বল দক্ষতা খুঁজুন',
          href: '/learn/diagnostic',
          done: false,
          detail: 'Take the short diagnostic to find where to focus.'
        }
      : {
          id: 'weak-skill',
          label: `Practise ${SKILL_LABEL[weakSkill]}`,
          bangla: `দুর্বল দক্ষতা: ${SKILL_BANGLA[weakSkill]}`,
          href: `/practice/${weakSkill}`,
          done: input.weakSkillPractisedToday === true,
          detail:
            input.weakSkillPractisedToday === true
              ? 'Practised today — nice work.'
              : `${SKILL_LABEL[weakSkill]} is your weakest skill right now.`
        };

  const mistakesStep: TodayPlanStep = {
    id: 'mistakes',
    label: 'Review mistakes',
    bangla: 'ভুলগুলো আবার দেখুন',
    href: '/progress/mistakes',
    // Done only when something was actually reviewed today. Having zero
    // open mistakes is good news, not proof of today's review.
    done: reviewedToday > 0,
    detail:
      openMistakes === 0
        ? 'No open mistakes'
        : `${openMistakes} open mistake${openMistakes === 1 ? '' : 's'} waiting` +
          (reviewedToday > 0 ? ` · ${reviewedToday} reviewed today` : '')
  };

  const mockStep: TodayPlanStep = {
    id: 'mock',
    label: 'Mock test',
    bangla: 'মক টেস্ট',
    href: '/practice/mock-tests',
    done: input.mockDoneToday === true,
    detail:
      input.mockDoneToday === true
        ? 'Mock done today.'
        : input.hasMockEvidence
          ? 'Prove your band again with a timed mock.'
          : 'No mock yet — take one to prove your band.'
  };

  return [dailyStep, weakSkillStep, mistakesStep, mockStep];
}

/* ------------------------------------------------------------------ */
/* Mistake monster                                                     */
/* ------------------------------------------------------------------ */

export interface MonsterInput {
  open: number;
  /** Open mistakes repeated at least once (subset of `open`). */
  repeated: number;
  mastered: number;
  /** Open mistakes due for review now (subset of `open`). */
  due: number;
}

export interface MistakeMonster {
  /** open + repeated: a repeated mistake costs an extra HP to clear. */
  hp: number;
  /** mastered + hp, so the bar honestly shows total work done vs left. */
  maxHp: number;
  level: number;
  state: 'none' | 'weak' | 'strong' | 'boss';
  label: string;
  bangla: string;
  detail: string;
}

/**
 * HP bands: 0 none · 1-5 weak (Lv1) · 6-10 strong (Lv2) ·
 * 11-15 strong (Lv3) · 16-30 boss (Lv4) · 31+ boss (Lv5).
 */
export function deriveMistakeMonster(input: MonsterInput): MistakeMonster {
  const open = sanitizeCount(input.open);
  const repeated = Math.min(sanitizeCount(input.repeated), open);
  const due = Math.min(sanitizeCount(input.due), open);
  const mastered = sanitizeCount(input.mastered);

  const hp = open + repeated;
  const maxHp = Math.max(hp, mastered + hp);

  const state: MistakeMonster['state'] =
    hp === 0 ? 'none' : hp <= 5 ? 'weak' : hp <= 15 ? 'strong' : 'boss';
  const level = hp === 0 ? 0 : hp <= 5 ? 1 : hp <= 10 ? 2 : hp <= 15 ? 3 : hp <= 30 ? 4 : 5;

  const counts =
    `${open} open mistake${open === 1 ? '' : 's'}` +
    (repeated > 0 ? `, ${repeated} repeated` : '') +
    (due > 0 ? ` · ${due} due for review` : '');

  switch (state) {
    case 'none':
      return {
        hp,
        maxHp,
        level,
        state,
        label: 'No mistake monster',
        bangla: 'কোনো ভুলের দানব নেই',
        detail:
          mastered > 0
            ? `All clear — ${mastered} mistake${mastered === 1 ? '' : 's'} mastered so far.`
            : 'All clear — no open mistakes right now.'
      };
    case 'weak':
      return {
        hp,
        maxHp,
        level,
        state,
        label: 'Small mistake monster',
        bangla: 'ছোট ভুলের দানব',
        detail: `${counts}. A short review can finish it.`
      };
    case 'strong':
      return {
        hp,
        maxHp,
        level,
        state,
        label: 'Mistake monster',
        bangla: 'ভুলের দানব',
        detail: `${counts}. Review a few today to weaken it.`
      };
    case 'boss':
      return {
        hp,
        maxHp,
        level,
        state,
        label: 'Boss mistake monster',
        bangla: 'বস ভুলের দানব',
        detail: `${counts}. Fixing repeated mistakes deals double damage — take it down in small daily reviews.`
      };
  }
}

/* ------------------------------------------------------------------ */
/* Streak ramp + freezes                                               */
/* ------------------------------------------------------------------ */

export interface StreakRamp {
  phase: 'first-10' | 'building' | 'established';
  /** 1-10 during the first-10 phase (today's day), otherwise null. */
  dayInRamp: number | null;
  message: string;
  bangla: string;
  freezes: number;
  freezeHint: string;
}

/**
 * Total freezes earned from 7-day streak milestones, capped at 2.
 * Integration note: the existing service grants freezes by weekly XP.
 * Reconcile by granting only the difference
 * `max(0, freezeMilestonesReached(streak) - alreadyGrantedByMilestone)`
 * and never removing freezes the XP route already gave.
 */
export function freezeMilestonesReached(streak: number): number {
  return Math.min(2, Math.floor(sanitizeCount(streak) / 7));
}

/** Alias for freezeMilestonesReached (total earned, capped at 2). */
export function earnedFreezeForStreak(streak: number): number {
  return freezeMilestonesReached(streak);
}

export function deriveStreakRamp(currentStreak: number, freezes: number): StreakRamp {
  const streak = sanitizeCount(currentStreak);
  const safeFreezes = clamp(sanitizeCount(freezes), 0, 2);

  const phase: StreakRamp['phase'] =
    streak < 10 ? 'first-10' : streak < 30 ? 'building' : 'established';
  const dayInRamp = phase === 'first-10' ? clamp(Math.max(1, streak), 1, 10) : null;

  let message: string;
  let bangla: string;
  if (streak === 0) {
    message = 'Start today with one small task — day 1 is the easiest win.';
    bangla = 'আজ একটি ছোট কাজ দিয়ে শুরু করুন — প্রথম দিনটাই সবচেয়ে সহজ জয়।';
  } else if (phase === 'first-10') {
    message = `Day ${dayInRamp} of your first 10 — small daily steps build the habit.`;
    bangla = `প্রথম ১০ দিনের ${toBnDigits(dayInRamp ?? 1)} নম্বর দিন — প্রতিদিনের ছোট পদক্ষেপেই অভ্যাস তৈরি হয়।`;
  } else if (phase === 'building') {
    message = `${streak}-day streak — the habit is building. Keep it light and daily.`;
    bangla = `${toBnDigits(streak)} দিনের ধারা — অভ্যাস তৈরি হচ্ছে। হালকা করে প্রতিদিন চালিয়ে যান।`;
  } else {
    message = `${streak}-day streak — this is part of your routine now.`;
    bangla = `${toBnDigits(streak)} দিনের ধারা — এটা এখন আপনার রুটিনের অংশ।`;
  }

  const freezeHint =
    safeFreezes > 0
      ? `You have ${safeFreezes} streak freeze${safeFreezes === 1 ? '' : 's'} — one covers a rest day so your streak stays safe.`
      : streak < 7
        ? 'Reach a 7-day streak to earn your first streak freeze.'
        : 'Streak freezes cover a rest day — earn them through weekly progress.';

  return { phase, dayInRamp, message, bangla, freezes: safeFreezes, freezeHint };
}

/* ------------------------------------------------------------------ */
/* 60-second battles                                                   */
/* ------------------------------------------------------------------ */

export type BattlePool = 'synonyms' | 'sentences' | 'spelling';

export interface BattleResult {
  pool: BattlePool;
  correct: number;
  attempted: number;
  seconds: number;
}

export interface BattleScore {
  score: number;
  /** Null when nothing was attempted or the result is invalid. */
  accuracyPct: number | null;
  valid: boolean;
}

/**
 * Score = correct x 10, plus an accuracy bonus of round(accuracy x 20)
 * (max +20) only when at least 5 were attempted, so one lucky answer
 * cannot farm the bonus. Invalid (score 0): negative counts,
 * correct > attempted, non-finite values, or seconds outside 0-75
 * (60s battle + grace; anything longer is not a battle result).
 */
export function scoreBattle(result: BattleResult): BattleScore {
  const { correct, attempted, seconds } = result;
  const finite =
    Number.isFinite(correct) && Number.isFinite(attempted) && Number.isFinite(seconds);
  const safeCorrect = finite ? Math.floor(correct) : 0;
  const safeAttempted = finite ? Math.floor(attempted) : 0;

  const valid =
    finite &&
    safeAttempted >= 0 &&
    safeCorrect >= 0 &&
    safeCorrect <= safeAttempted &&
    seconds >= 0 &&
    seconds <= 75;

  if (!valid) return { score: 0, accuracyPct: null, valid: false };
  if (safeAttempted === 0) return { score: 0, accuracyPct: null, valid: true };

  const accuracy = safeCorrect / safeAttempted;
  const bonus = safeAttempted >= 5 ? Math.round(accuracy * 20) : 0;
  return {
    score: safeCorrect * 10 + bonus,
    accuracyPct: Math.round(accuracy * 100),
    valid: true
  };
}

/**
 * Merge a battle score into the personal-best record, keeping the max.
 * Returns a new record; `prev` is never mutated. A non-finite or
 * negative score never lowers (or creates) a best.
 */
export function mergeBattleBest(
  prev: Record<string, number> | undefined,
  pool: BattlePool,
  score: number
): Record<string, number> {
  const existingRaw = prev?.[pool];
  const existing =
    existingRaw !== undefined && Number.isFinite(existingRaw) && existingRaw > 0
      ? Math.floor(existingRaw)
      : 0;
  const incoming = Number.isFinite(score) && score > 0 ? Math.floor(score) : 0;
  return { ...(prev ?? {}), [pool]: Math.max(existing, incoming) };
}

export interface BattleStreakFire {
  tier: 0 | 1 | 2 | 3;
  /** Empty at tier 0 so the UI can simply hide it. */
  label: string;
}

/** Consecutive-correct fire: 3+ warm, 5+ hot, 8+ blazing. */
export function battleStreakFire(correctStreak: number): BattleStreakFire {
  const streak = sanitizeCount(correctStreak);
  if (streak >= 8) return { tier: 3, label: 'Blazing streak' };
  if (streak >= 5) return { tier: 2, label: 'Hot streak' };
  if (streak >= 3) return { tier: 1, label: 'Warm streak' };
  return { tier: 0, label: '' };
}

/* ------------------------------------------------------------------ */
/* Share card                                                          */
/* ------------------------------------------------------------------ */

export interface ShareCardInput {
  name?: string;
  streak: number;
  currentBand: number | null;
  evidence: JourneyEvidence;
  targetBand: number;
  dailyDone: number;
  dailyTotal: number;
  monsterDefeated?: number;
  lang: 'en' | 'bn';
}

export interface ShareCardData {
  title: string;
  /**
   * Streak / daily / monster lines. The band is NOT in here — render
   * `bandLine` separately (it is null when there is no evidence, so a
   * card can never show a faked band).
   */
  lines: string[];
  bandLine: string | null;
  footer: string;
}

export function deriveShareCardData(input: ShareCardInput): ShareCardData {
  const bn = input.lang === 'bn';
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const streak = sanitizeCount(input.streak);
  const dailyTotal = sanitizeCount(input.dailyTotal);
  const dailyDone = Math.min(sanitizeCount(input.dailyDone), dailyTotal);
  const monsterDefeated = sanitizeCount(input.monsterDefeated);
  const targetBand = sanitizeBand(input.targetBand) ?? DEFAULT_TARGET_BAND;
  const rawBand = sanitizeBand(input.currentBand);
  const evidence: JourneyEvidence =
    rawBand !== null && input.evidence !== 'none' ? input.evidence : 'none';

  const title = bn
    ? name
      ? `${name}-এর BandSprint যাত্রা`
      : 'আমার BandSprint যাত্রা'
    : name
      ? `${name}'s BandSprint journey`
      : 'My BandSprint journey';

  let bandLine: string | null = null;
  if (evidence !== 'none' && rawBand !== null) {
    if (bn) {
      const kind = evidence === 'mock-proven' ? 'মক টেস্টে প্রমাণিত' : 'আনুমানিক';
      bandLine = `ব্যান্ড ${toBnDigits(rawBand.toFixed(1))} (${kind}) → লক্ষ্য ${toBnDigits(targetBand.toFixed(1))}`;
    } else {
      const kind = evidence === 'mock-proven' ? 'mock-proven' : 'estimate';
      bandLine = `Band ${rawBand.toFixed(1)} (${kind}) → target ${targetBand.toFixed(1)}`;
    }
  }

  const lines: string[] = [];
  if (streak > 0) {
    lines.push(
      bn ? `🔥 ${toBnDigits(streak)} দিনের ধারা` : `🔥 ${streak}-day streak`
    );
  } else {
    lines.push(bn ? '🌱 নতুন শুরু' : '🌱 Just getting started');
  }
  if (dailyTotal > 0) {
    const icon = dailyDone >= dailyTotal ? '✅' : '📚';
    lines.push(
      bn
        ? `${icon} আজকের ডেইলি স্প্রিন্ট ${toBnDigits(dailyDone)}/${toBnDigits(dailyTotal)}`
        : `${icon} Daily Sprint ${dailyDone}/${dailyTotal} today`
    );
  }
  if (monsterDefeated > 0) {
    lines.push(
      bn
        ? `👹 ${toBnDigits(monsterDefeated)}টি ভুলের দানব পরাজিত`
        : `👹 ${monsterDefeated} mistake monster${monsterDefeated === 1 ? '' : 's'} defeated`
    );
  }

  const footer = bn
    ? 'BandSprint-এ প্রতিদিন IELTS অনুশীলন করছি'
    : 'Practising IELTS daily with BandSprint';

  return { title, lines, bandLine, footer };
}
