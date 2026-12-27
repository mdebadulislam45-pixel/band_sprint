export type RoadmapTrackDays = 7 | 14 | 30 | 60;

export const ROADMAP_PROGRESS_KEY = 'bandsprint_guided_roadmap_v1';
export const ROADMAP_PROGRESS_EVENT = 'bandsprint_guided_roadmap_updated';

export interface RoadmapTask {
  id: string;
  label: string;
  durationMin: number;
  route: string;
  skillTag: string;
}

export interface RoadmapDayPlan {
  dayNumber: number;
  title: string;
  strategyEn: string;
  strategyBn: string;
  tasks: RoadmapTask[];
}

const DAILY_THEMES: Array<{
  title: string;
  strategyEn: string;
  strategyBn: string;
  tasks: Omit<RoadmapTask, 'id'>[];
}> = [
  {
    title: 'Listening Precision & Spelling Traps',
    strategyEn: 'Before audio plays, circle every number, date, or noun clue in the prompt.',
    strategyBn: 'অডিও শুরুর আগেই প্রশ্নের সংখ্যা, তারিখ বা noun সংকেতগুলো দাগিয়ে নিন।',
    tasks: [
      { label: '5-Min Weak-Spot Warm-Up', durationMin: 5, route: '/learn/daily-sprint', skillTag: 'Review' },
      { label: 'Section 1 Speed Sprints (60s each) + Sound-Alikes', durationMin: 15, route: '/learn/daily-sprint', skillTag: 'Listening' },
      { label: 'Transcript Trap Review (Self-Corrections)', durationMin: 15, route: '/practice/mock-tests', skillTag: 'Listening' },
    ],
  },
  {
    title: 'Reading Speed & TFNG / Headings Mastery',
    strategyEn: 'Treat NOT GIVEN as “unprovable from the text”—never assume common sense.',
    strategyBn: 'প্যাসেজ থেকে নিশ্চিত করা না গেলেই NOT GIVEN—নিজের সাধারণ জ্ঞান দিয়ে অনুমান করবেন না।',
    tasks: [
      { label: 'Type-Wise Drill: TFNG & Matching Headings', durationMin: 20, route: '/practice/mock-tests', skillTag: 'Reading' },
      { label: 'Speed Reading Focus Block', durationMin: 15, route: '/practice/speed-reading', skillTag: 'Reading' },
      { label: 'Review Daily Vocab & Synonyms', durationMin: 10, route: '/learn/daily-sprint', skillTag: 'Vocab' },
    ],
  },
  {
    title: 'Writing Task 1 & 2 Rubric Calibration',
    strategyEn: 'Secure a clear overview (Task 1) and direct thesis (Task 2) before fancy words.',
    strategyBn: 'কঠিন শব্দ ব্যবহারের আগে Task 1-এ পরিষ্কার overview এবং Task 2-এ স্পষ্ট thesis লিখুন।',
    tasks: [
      { label: 'Draft 1 Timed Task 2 with Live Rubric Overlay', durationMin: 35, route: '/practice/writing', skillTag: 'Writing' },
      { label: 'Audit Spelling Lab Weak Words', durationMin: 10, route: '/learn/spelling', skillTag: 'Spelling' },
    ],
  },
  {
    title: 'Speaking Fluency & Accent Ear Training',
    strategyEn: 'Answer Part 1 in 2–3 natural sentences: Direct Answer → Reason → Tiny Example.',
    strategyBn: 'Part 1-এর উত্তর ২–৩টি স্বাভাবিক বাক্যে দিন: সরাসরি উত্তর → কারণ → ছোট উদাহরণ।',
    tasks: [
      { label: 'Full Exam-Day Speaking Simulation', durationMin: 15, route: '/practice/ai-tools', skillTag: 'Speaking' },
      { label: 'Shadowing & Pronunciation Practice', durationMin: 15, route: '/learn/shadowing', skillTag: 'Listening' },
      { label: 'Daily Idioms & Collocations Quiz', durationMin: 10, route: '/learn/daily-sprint', skillTag: 'Speaking' },
    ],
  },
  {
    title: 'Timed Full Mock Stamina & Error Audit',
    strategyEn: 'Never skip post-test review: every wrong answer logged prevents losing the same band twice.',
    strategyBn: 'মক টেস্টের পর ভুল বিশ্লেষণ কখনো বাদ দেবেন না—একই ভুল দ্বিতীয়বার আর হবে না।',
    tasks: [
      { label: 'Complete 1 single-skill practice set (a full 4-skill mock takes ~2h45 — split it)', durationMin: 60, route: '/practice/mock-tests', skillTag: 'Mock' },
      { label: 'Log Weak Questions to Mistake Vault', durationMin: 15, route: '/progress/saved', skillTag: 'Review' },
    ],
  },
];

export function generateGuidedRoadmap(
  trackDays: RoadmapTrackDays,
  currentBand: number | null,
  targetBand: number
): RoadmapDayPlan[] {
  const gap = currentBand !== null ? Math.max(0, targetBand - currentBand) : 1.0;
  const intensityNote =
    gap >= 1.5
      ? 'High-focus track: prioritize accuracy before speed.'
      : gap >= 0.5
      ? 'Balanced track: pair error audits with timed drills.'
      : 'Refinement track: protect Band 8+ precision and pacing.';

  return Array.from({ length: trackDays }, (_, idx) => {
    const dayNumber = idx + 1;
    const isFinalCheck = dayNumber === trackDays;
    const template = isFinalCheck
      ? {
          title: 'Final Exam Readiness & Light Confidence Drill',
          strategyEn: 'Avoid cramming today. Do light spaced-repetition recall and rest your ear and mind.',
          strategyBn: 'আজ অতিরিক্ত চাপ নেবেন না। হালকা রিভিশন করে আত্মবিশ্বাসের সাথে প্রস্তুতি নিন।',
          tasks: [
            { label: 'Review Due Cards Only', durationMin: 10, route: '/learn/daily-sprint', skillTag: 'Review' },
            { label: '10-Min Confidence Speaking Warm-Up', durationMin: 10, route: '/practice/ai-tools', skillTag: 'Speaking' },
            { label: 'Export Practice Report PDF & Check Checklist', durationMin: 5, route: '/progress', skillTag: 'Ready' },
          ],
        }
      : DAILY_THEMES[idx % DAILY_THEMES.length];

    return {
      dayNumber,
      title: `Day ${dayNumber}: ${template.title}`,
      strategyEn: idx === 0 ? `${template.strategyEn} (${intensityNote})` : template.strategyEn,
      strategyBn: template.strategyBn,
      tasks: template.tasks.map((t, tIdx) => ({
        ...t,
        id: `rm_${trackDays}_d${dayNumber}_t${tIdx}`,
      })),
    };
  });
}

export function loadCompletedRoadmapTaskIds(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(ROADMAP_PROGRESS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function toggleRoadmapTaskCompleted(taskId: string): string[] {
  const prev = new Set(loadCompletedRoadmapTaskIds());
  if (prev.has(taskId)) prev.delete(taskId);
  else prev.add(taskId);
  const next = Array.from(prev);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(ROADMAP_PROGRESS_KEY, JSON.stringify(next));
    } catch {}
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ROADMAP_PROGRESS_EVENT, { detail: next }));
  }
  return next;
}
