export type SmartCoachFocusMode =
  | 'daily_plan'
  | 'weakness_fix'
  | 'band8_push'
  | 'exam_strategy';

import { withBarnabyThinking } from '../utils/barnabyStateEngine';

export interface SmartCoachMicroStep {
  title: string;
  detail: string;
  durationMinutes: number;
  route: string;
}

export interface SmartCoachBrief {
  headline: string;
  diagnosis: string;
  priorityAction: {
    label: string;
    route: string;
    durationMinutes: number;
  };
  microSteps: SmartCoachMicroStep[];
  banglaInsight: string;
  bandImpactNote: string;
  focusMode: SmartCoachFocusMode;
  modelUsed?: string;
  generatedAt: string;
}

export interface SmartCoachRequestPayload {
  candidateName: string;
  examTrack: 'Academic' | 'General Training';
  currentBand: number | null;
  targetBand: number;
  daysRemaining: number | null;
  weakestSkill: string | null;
  unresolvedMistakes: number;
  topMistakeTopics: string[];
  todayCompletedTasks: number;
  todayTotalTasks: number;
  streakDays: number;
  focusMode: SmartCoachFocusMode;
  customQuestion?: string;
}

const SESSION_CACHE_PREFIX = 'bandsprint_ai_smart_coach_v1_';

export function readCachedSmartCoachBrief(focusMode: SmartCoachFocusMode): SmartCoachBrief | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(`${SESSION_CACHE_PREFIX}${focusMode}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SmartCoachBrief;
    if (!parsed || typeof parsed.headline !== 'string' || !Array.isArray(parsed.microSteps)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeCachedSmartCoachBrief(
  focusMode: SmartCoachFocusMode,
  brief: SmartCoachBrief
): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(`${SESSION_CACHE_PREFIX}${focusMode}`, JSON.stringify(brief));
  } catch {
    // Ignore storage quota errors
  }
}

export function generateLocalSmartCoachBrief(payload: SmartCoachRequestPayload): SmartCoachBrief {
  const weakest = payload.weakestSkill || 'Reading';
  const hasData = payload.currentBand !== null || payload.todayCompletedTasks > 0 || payload.streakDays > 0;

  if (!hasData) {
    return {
      headline: 'Welcome to BandSprint · Calibrate Your Baseline',
      diagnosis: 'No practice sessions or diagnostic scores recorded yet. Complete a quick Reading, Listening, or Writing lab to generate your AI coaching trajectory.',
      priorityAction: {
        label: 'Take Diagnostic Test',
        route: '/practice/mock-tests',
        durationMinutes: 15
      },
      microSteps: [
        {
          title: 'Complete 60s Warm-Up',
          detail: 'Get warmed up with rapid vocabulary and collocations.',
          durationMinutes: 3,
          route: '/learn/vocabulary'
        },
        {
          title: 'Start Reading Practice Lab',
          detail: 'Practice passage skimming and True/False/Not Given questions.',
          durationMinutes: 15,
          route: '/practice/reading'
        },
        {
          title: 'Review Mistake Vault',
          detail: 'Track and master every error pattern as you practice.',
          durationMinutes: 5,
          route: '/progress/mistakes'
        }
      ],
      banglaInsight: 'প্রথমে একটি ছোট প্র্যাকটিস টেস্ট বা ডায়াগনস্টিক দিয়ে আপনার বর্তমান স্কোর যাচাই করুন।',
      bandImpactNote: 'Establishes accurate baseline and target trajectory',
      focusMode: payload.focusMode,
      generatedAt: new Date().toISOString()
    };
  }

  return {
    headline: `Boost ${weakest} Accuracy & Secure Band ${payload.targetBand.toFixed(1)}`,
    diagnosis: `Based on your recent study pace (${payload.todayCompletedTasks}/${payload.todayTotalTasks} tasks today) and Vault items, focusing on ${weakest} will yield the fastest band gain.`,
    priorityAction: {
      label: `Targeted ${weakest} Sprint`,
      route: weakest.toLowerCase().includes('listen') ? '/practice/listening' : weakest.toLowerCase().includes('read') ? '/practice/reading' : weakest.toLowerCase().includes('writ') ? '/practice/writing' : '/practice/speaking',
      durationMinutes: 20
    },
    microSteps: [
      {
        title: `Review ${weakest} Distractor Traps`,
        detail: 'Examine common exam distractors that reverse statements.',
        durationMinutes: 10,
        route: '/progress/mistakes'
      },
      {
        title: 'Timed Mini-Drill',
        detail: 'Complete a timed practice set under strict exam pacing.',
        durationMinutes: 15,
        route: '/learn/daily-sprint'
      },
      {
        title: 'Vocabulary Collocations',
        detail: 'Integrate C1 academic collocations to boost lexical score.',
        durationMinutes: 8,
        route: '/learn/vocabulary'
      }
    ],
    banglaInsight: `${weakest}-এ কাঙ্ক্ষিত ব্যান্ড পেতে প্রতিদিন নিয়মিত মাইনর মিস্টেক গুলো রিভিশন দিন।`,
    bandImpactNote: `Targets +0.5 band gain in ${weakest}`,
    focusMode: payload.focusMode,
    generatedAt: new Date().toISOString()
  };
}

export async function requestSmartCoachBrief(
  payload: SmartCoachRequestPayload,
  signal?: AbortSignal
): Promise<SmartCoachBrief> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 12_000);

  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const res = await withBarnabyThinking(
      () =>
        fetch('/api/ai/smart-coach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal
        }),
      'smart_coach'
    );

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.brief) {
      // Graceful fallback instead of throwing forever error. Cache it too
      // (Phase A4) so repeat visits do not sit on "Analysing..." again.
      const fallback = generateLocalSmartCoachBrief(payload);
      if (!payload.customQuestion?.trim()) {
        writeCachedSmartCoachBrief(payload.focusMode, fallback);
      }
      return fallback;
    }

    const brief = data.brief as SmartCoachBrief;
    if (!payload.customQuestion?.trim()) {
      writeCachedSmartCoachBrief(payload.focusMode, brief);
    }
    return brief;
  } catch {
    // Return robust local fallback so coach never gets stuck; cache it so
    // the next visit renders instantly instead of re-waiting (Phase A4).
    const fallback = generateLocalSmartCoachBrief(payload);
    if (!payload.customQuestion?.trim()) {
      writeCachedSmartCoachBrief(payload.focusMode, fallback);
    }
    return fallback;
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}
