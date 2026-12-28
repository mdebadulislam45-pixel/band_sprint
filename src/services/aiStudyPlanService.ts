/**
 * AI Study Plan Service for BandSprint
 * Provides dynamic AI curriculum generation, calendar (.ICS) export,
 * adaptive rescheduling, and progress tracking.
 */

import { DailyStudyTask, THIRTY_DAY_STUDY_PLAN } from '../data/studyPlanData';
import { HOURS_PER_BAND_POINT } from '../data/studyPlanNumbers';
import {
  calculateDaysUntilExam as examStoreDaysUntilExam,
  getSavedExamDate,
  isValidExamDateString
} from './examDateStore';

export interface StudyPlanConfig {
  targetBand: number; // e.g. 7.5
  currentBand: number; // e.g. 6.5
  examDate: string; // YYYY-MM-DD, or '' when no exam is scheduled
  dailyMinutes: number; // 45, 60, 90, 120
  weakness: 'writing' | 'speaking' | 'reading' | 'listening' | 'balanced';
  examType: 'academic' | 'general';
  candidateName?: string;
}

export interface GeneratedCustomPlan {
  id: string;
  createdAt: number;
  config: StudyPlanConfig;
  weeksRemaining: number;
  /** Plan length in days (syllabus length). NOT a countdown: when no
   *  exam is scheduled this is the default 30-day syllabus. */
  daysRemaining: number;
  planDays: number;
  /** Real countdown from the single exam-date source, or null when
   *  no exam is scheduled / the date has passed. */
  daysUntilExam: number | null;
  examDate: string | null;
  totalPlannedHours: number;
  /** Share of estimated hours needed that the plan covers (0-100). Not a probability of achieving the band. */
  readinessProbability: number;
  executiveSummary: string;
  weeklyThemes: {
    week: number;
    title: string;
    focus: string;
    targetMilestone: string;
  }[];
  customDailyTasks: DailyStudyTask[];
}

const STORAGE_CUSTOM_PLAN_KEY = 'ielts_sprint_custom_ai_study_plan_v2';
const STORAGE_PLAN_CONFIG_KEY = 'ielts_sprint_study_plan_config_v2';

export const DEFAULT_PLAN_DAYS = 30;

export const DEFAULT_PLAN_CONFIG: StudyPlanConfig = {
  targetBand: 7.5,
  currentBand: 6.5,
  // No invented exam date: '' = not scheduled, exactly what the
  // dashboard shows. The old +30-day default made Study Plan claim
  // "31 Days" while the dashboard said "Not scheduled".
  examDate: '',
  dailyMinutes: 75,
  weakness: 'writing',
  examType: 'academic',
  candidateName: 'Candidate'
};

/**
 * Real countdown to the exam, from the single exam-date source
 * (examDateStore). Null when unscheduled/invalid/passed — never an
 * invented 30/31 days.
 */
export function calculateDaysUntilExam(examDateStr: string | null | undefined): number | null {
  return examStoreDaysUntilExam(examDateStr);
}

/**
 * Generates or adapts a personalized AI Study Plan
 */
export async function generatePersonalizedStudyPlan(
  config: StudyPlanConfig
): Promise<GeneratedCustomPlan> {
  // Exam date is single-source: a date the caller confirmed wins,
  // otherwise the saved exam date; never a fabricated default.
  const examDate = isValidExamDateString(config.examDate)
    ? config.examDate
    : getSavedExamDate();
  const daysUntilExam = calculateDaysUntilExam(examDate);
  // Syllabus length: calibrated to the countdown when scheduled,
  // otherwise the standard 30-day plan (labelled as plan length,
  // not as days left).
  const daysUntil = daysUntilExam !== null && daysUntilExam > 0 ? daysUntilExam : DEFAULT_PLAN_DAYS;
  const weeksRemaining = Math.max(1, Math.round(daysUntil / 7));
  const totalPlannedHours = Math.round((daysUntil * config.dailyMinutes) / 60);

  // Hours-coverage estimate only: planned hours vs the shared rough
  // hours-per-band assumption (studyPlanNumbers). This is NOT a
  // probability of achieving the target band and is labelled as
  // coverage wherever it is shown.
  const bandGap = Math.max(0, config.targetBand - config.currentBand);
  const neededHours = bandGap * HOURS_PER_BAND_POINT;
  const readiness = neededHours > 0
    ? Math.min(100, Math.round((totalPlannedHours / neededHours) * 100))
    : 100;

  // Scale the 30-day curriculum to the actual days available: compress by
  // sampling evenly when fewer days remain, extend by cycling review days
  // (labelled as review) when more remain. Day numbers always run 1..daysUntil.
  const scaledBase: DailyStudyTask[] = Array.from({ length: daysUntil }, (_, i) => {
    if (daysUntil <= THIRTY_DAY_STUDY_PLAN.length) {
      const idx = Math.floor((i * THIRTY_DAY_STUDY_PLAN.length) / daysUntil);
      return { ...THIRTY_DAY_STUDY_PLAN[idx], day: i + 1 };
    }
    const base = THIRTY_DAY_STUDY_PLAN[i % THIRTY_DAY_STUDY_PLAN.length];
    const cycle = Math.floor(i / THIRTY_DAY_STUDY_PLAN.length);
    return cycle === 0
      ? { ...base, day: i + 1 }
      : { ...base, day: i + 1, title: `Review cycle ${cycle}: ${base.title}` };
  });

  // Each day costs exactly the chosen daily budget, so task minutes
  // sum to totalPlannedHours. (Weakness days previously ran 15% over
  // budget while the headline hours ignored the overrun.)
  const customizedTasks: DailyStudyTask[] = scaledBase.map((base) => ({
    ...base,
    estimatedMinutes: config.dailyMinutes
  }));

  // One theme per actual week of the plan (previously always 4, even
  // for a 7-day or 180-day plan), with no guaranteed outcomes.
  const themeCycle = [
    {
      title: 'Diagnostic Baseline & Macro Structure',
      focus: config.weakness === 'writing' ? 'Task 1 Overview + Task 2 Skeletons' : 'Listening & Reading Core Traps',
      targetMilestone: `Establish a diagnostic benchmark toward Band ${config.targetBand}`
    },
    {
      title: 'Speed, Precision & Distractor Defense',
      focus: config.weakness === 'speaking' ? 'Part 2 Cue Card Fluency' : 'Matching Headings & True/False/Not Given',
      targetMilestone: 'Review Section 1 & 2 errors and log the patterns in your Mistake Vault'
    },
    {
      title: 'Complex Synthesis & Lexical Nuance',
      focus: 'Passage 3 Reasoning & Inversion Syntax',
      targetMilestone: `Practise timed papers and compare estimates with Band ${config.targetBand}`
    },
    {
      title: 'Full Exam Simulation & Review',
      focus: 'Timed Sprint Mocks + Mistake Review',
      targetMilestone: `Sit a full timed mock and review every logged error`
    }
  ];
  const weeklyThemes = Array.from({ length: weeksRemaining }, (_, i) => ({
    week: i + 1,
    ...themeCycle[i % themeCycle.length]
  }));

  const plan: GeneratedCustomPlan = {
    id: `plan_${Date.now()}`,
    createdAt: Date.now(),
    config: { ...config, examDate: examDate || '' },
    weeksRemaining,
    daysRemaining: daysUntil,
    planDays: daysUntil,
    daysUntilExam,
    examDate,
    totalPlannedHours,
    readinessProbability: readiness,
    executiveSummary: `${daysUntil}-day plan${daysUntilExam === null ? ' (exam date not scheduled — set it to calibrate the length)' : ''} targeting Band ${config.targetBand}: ${totalPlannedHours} planned hours (${readiness}% of a rough ${neededHours}h estimate for a ${bandGap.toFixed(1)}-band gap — coverage, not a success probability), emphasis on ${config.weakness.toUpperCase()}.`,
    weeklyThemes,
    customDailyTasks: customizedTasks
  };

  try {
    localStorage.setItem(STORAGE_CUSTOM_PLAN_KEY, JSON.stringify(plan));
    localStorage.setItem(STORAGE_PLAN_CONFIG_KEY, JSON.stringify(plan.config));
  } catch {}

  return plan;
}

/**
 * Loads saved plan from localStorage
 */
export function getSavedStudyPlan(): GeneratedCustomPlan | null {
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOM_PLAN_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Loads saved configuration
 */
export function getSavedPlanConfig(): StudyPlanConfig {
  let saved: Partial<StudyPlanConfig> = {};
  try {
    const raw = localStorage.getItem(STORAGE_PLAN_CONFIG_KEY);
    if (raw) saved = JSON.parse(raw) as Partial<StudyPlanConfig>;
  } catch {
    saved = {};
  }
  return {
    ...DEFAULT_PLAN_CONFIG,
    ...saved,
    // Single source: the saved exam date (examDateStore) always wins
    // over any date parked in the plan config — including the old
    // invented +30-day default still sitting in saved configs.
    examDate: getSavedExamDate() || ''
  };
}

export function hasSavedPlanConfig(): boolean {
  try {
    return Boolean(localStorage.getItem(STORAGE_PLAN_CONFIG_KEY));
  } catch {
    return false;
  }
}

/**
 * Generates an RFC 5545 compliant .ICS calendar file for the candidate's schedule
 */
export function exportStudyPlanToICS(
  tasks: DailyStudyTask[],
  config: StudyPlanConfig
): void {
  const startDate = new Date();
  const formatICSDate = (d: Date): string => {
    return d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  };

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//BandSprint//Sprint AI Study Plan//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:BandSprint Study Plan (Target Band ${config.targetBand})`,
    'X-WR-TIMEZONE:UTC'
  ];

  tasks.slice(0, 30).forEach((task, index) => {
    const eventDate = new Date(startDate.getTime() + index * 24 * 60 * 60 * 1000);
    // Set daily study session at 19:00 UTC (or local evening)
    eventDate.setHours(19, 0, 0, 0);
    const endDate = new Date(eventDate.getTime() + task.estimatedMinutes * 60 * 1000);

    const appOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://band-sprint.onrender.com';
    const taskList = task.tasks.map((t, idx) => `${idx + 1}. ${t.description}`).join('\\n');
    const description = `Phase: ${task.phase}\\nSkill: ${task.focusSkill}\\nDuration: ${task.estimatedMinutes} Mins\\n\\nChecklist:\\n${taskList}\\n\\nStrategy Tip: ${task.tipOfDay}\\n\\nLaunch in BandSprint: ${appOrigin}`;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:ielts_sprint_day_${task.day}_${Date.now()}@bandsprint.app`);
    lines.push(`DTSTAMP:${formatICSDate(new Date())}`);
    lines.push(`DTSTART:${formatICSDate(eventDate)}`);
    lines.push(`DTEND:${formatICSDate(endDate)}`);
    lines.push(`SUMMARY:BandSprint: Day ${task.day} - ${task.title}`);
    lines.push(`DESCRIPTION:${description}`);
    lines.push('STATUS:CONFIRMED');

    // Add 15-minute alarm reminder
    lines.push('BEGIN:VALARM');
    lines.push('TRIGGER:-PT15M');
    lines.push('ACTION:DISPLAY');
    lines.push(`DESCRIPTION:Upcoming BandSprint: Day ${task.day} (${task.focusSkill})`);
    lines.push('END:VALARM');

    lines.push('END:VEVENT');
  });

  lines.push('END:VCALENDAR');

  const icsContent = lines.join('\r\n');
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `BandSprint_Band_${config.targetBand}_Schedule.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
