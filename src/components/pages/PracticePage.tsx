import React, { useEffect, useState } from 'react';
import {
  Headphones,
  BookOpen,
  Mic,
  PenTool,
  FileText,
  LucideIcon,
  Play,
  ArrowRight,
  Zap,
  RotateCcw
} from 'lucide-react';
import { audioManager } from '../../services/AudioManager';
import { ExamSetup } from '../cdielts/ExamSetup';
import {
  loadExamSetup,
  type ExamSetup as ExamSetupData
} from '../../services/examSetupService';
import { subscribeToExamDate, useExamDate } from '../../services/examDateStore';
import { StreakCounterBadge } from '../common/StreakCounterBadge';
import { QuickSmartDrillModal } from '../daily/QuickSmartDrillModal';
import {
  getStreakState,
  WEEKLY_XP_GOAL,
  type StreakState
} from '../../services/streakService';
import { deriveActivitySummary } from '../../utils/studentNumbers';
import { getCurrentUser } from '../../utils/userStorage';
import {
  loadPracticePaperDrafts,
  saveLastPaperSelection,
  PRACTICE_PAPER_DRAFTS_EVENT
} from '../../utils/smartTestProgress';
import {
  loadAllListeningPracticeDrafts,
  loadAllReadingPracticeDrafts,
  loadAllSpeakingPracticeDrafts,
  saveLastLabSetId
} from '../../utils/practiceLabDrafts';

interface PracticeItem {
  id: string;
  path: string;
  title: string;
  shortName: string;
  description: string;
  icon: LucideIcon;
  meta: string;
}

interface PracticePageProps {
  onNavigate: (path: string) => void;
  onShowToast?: (msg: string) => void;
}

const EXAM_AND_DRILL_ROOMS: PracticeItem[] = [
  {
    id: 'question-bank',
    path: '/practice/question-bank',
    title: 'Question Bank',
    shortName: 'Question Bank',
    description: 'Focused practice repository filtered by skill, question type, and topic.',
    icon: FileText,
    meta: 'Topic Drills'
  },
];

interface ResumeSessionItem {
  key: string;
  skillLabel: string;
  title: string;
  progressLabel: string;
  updatedAt: number;
  onResume: () => void;
}

const LAB_CARD_ELEVATION_CLASS =
  'rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 shadow-2xs transition-[transform,box-shadow,border-color] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] transform-gpu hover:-translate-y-1 hover:scale-[1.015] hover:border-[#0F4C45] dark:hover:border-[#F4A62A]/75 hover:shadow-[0_18px_36px_-10px_rgba(15,76,69,0.2)] dark:hover:shadow-[0_20px_40px_-12px_rgba(0,0,0,0.6)] motion-reduce:hover:translate-y-0 motion-reduce:hover:scale-100';

function collectSavedPracticeSessions(onNavigate: (path: string) => void): ResumeSessionItem[] {
  if (typeof localStorage === 'undefined') return [];
  const items: ResumeSessionItem[] = [];

  try {
    const paperDrafts = Object.values(loadPracticePaperDrafts());
    for (const d of paperDrafts) {
      if (d.answeredCount <= 0) continue;
      items.push({
        key: `paper:${d.paperId}:${d.fullLength ? '40' : '12'}`,
        skillLabel: d.skill === 'reading' ? 'Reading' : 'Listening',
        title: `Vol ${d.volume} · Test ${d.testNumber} (${d.edition === 'General Training' ? 'GT' : 'Academic'})`,
        progressLabel: `${d.answeredCount}/${d.totalQuestions} answered`,
        updatedAt: d.updatedAt || 0,
        onResume: () => {
          saveLastPaperSelection({
            volume: d.volume,
            edition: d.edition,
            testNumber: d.testNumber,
            skill: d.skill,
            fullLength: d.fullLength
          });
          onNavigate(d.skill === 'reading' ? '/practice/reading/practice' : '/practice/listening/practice');
        }
      });
    }

    for (const d of Object.values(loadAllListeningPracticeDrafts())) {
      if (d.answeredCount <= 0) continue;
      items.push({
        key: `list:${d.setId}`,
        skillLabel: 'Listening',
        title: d.setId.replace(/[-_]/g, ' '),
        progressLabel: `${d.answeredCount} answered`,
        updatedAt: d.updatedAt || 0,
        onResume: () => {
          saveLastLabSetId('listening_practice', d.setId);
          onNavigate('/practice/listening/practice');
        }
      });
    }

    for (const d of Object.values(loadAllReadingPracticeDrafts())) {
      if (d.answeredCount <= 0) continue;
      items.push({
        key: `read:${d.setId}`,
        skillLabel: 'Reading',
        title: d.setId.replace(/[-_]/g, ' '),
        progressLabel: `${d.answeredCount} answered`,
        updatedAt: d.updatedAt || 0,
        onResume: () => {
          saveLastLabSetId('reading_practice', d.setId);
          onNavigate('/practice/reading/practice');
        }
      });
    }

    for (const d of Object.values(loadAllSpeakingPracticeDrafts())) {
      if (d.answeredCount <= 0) continue;
      items.push({
        key: `spk:${d.setId}`,
        skillLabel: 'Speaking',
        title: d.volumePromptVol ? `Vol ${d.volumePromptVol} Cue Card` : d.setId.replace(/^spk-/, '').replace(/-/g, ' '),
        progressLabel: `${d.answeredCount} Qs saved`,
        updatedAt: d.updatedAt || 0,
        onResume: () => {
          saveLastLabSetId('speaking_practice', d.setId);
          onNavigate('/practice/speaking/practice');
        }
      });
    }
  } catch {
    return [];
  }

  return items.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3);
}

export const PracticePage: React.FC<PracticePageProps> = ({ onNavigate, onShowToast }) => {
  const [setup, setSetup] = useState<ExamSetupData>(() => loadExamSetup());
  const [isSetupOpen, setIsSetupOpen] = useState(false);
  const [isQuickDrillOpen, setIsQuickDrillOpen] = useState(false);
  const [streakState, setStreakState] = useState<StreakState>(() => getStreakState());
  const [resumeSessions, setResumeSessions] = useState<ResumeSessionItem[]>(() =>
    collectSavedPracticeSessions(onNavigate)
  );
  const examDateSnapshot = useExamDate();

  const refreshSetup = () => setSetup(loadExamSetup());

  useEffect(() => {
    const syncMomentum = () => {
      setSetup(loadExamSetup());
      setStreakState(getStreakState());
      setResumeSessions(collectSavedPracticeSessions(onNavigate));
    };
    const unsubDate = subscribeToExamDate(syncMomentum);
    if (typeof window !== 'undefined') {
      window.addEventListener('bandsprint_streak_updated', syncMomentum);
      window.addEventListener(PRACTICE_PAPER_DRAFTS_EVENT, syncMomentum);
      window.addEventListener('bandsprint_cloud_sync_updated', syncMomentum);
    }
    return () => {
      unsubDate();
      if (typeof window !== 'undefined') {
        window.removeEventListener('bandsprint_streak_updated', syncMomentum);
        window.removeEventListener(PRACTICE_PAPER_DRAFTS_EVENT, syncMomentum);
        window.removeEventListener('bandsprint_cloud_sync_updated', syncMomentum);
      }
    };
  }, [onNavigate]);

  const activity = deriveActivitySummary({
    streakState,
    examHistory: getCurrentUser()?.progress?.examHistory
  });
  const weeklyXp = activity.weeklyXp;
  const weeklyPct = Math.min(100, Math.round((weeklyXp / WEEKLY_XP_GOAL) * 100));
  const streakDays = activity.streakDays;
  const freezesAvailable = streakState.streakFreezesAvailable || 0;

  const renderCard = (item: PracticeItem) => {
    const Icon = item.icon;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          audioManager.playUiClick('soft');
          onNavigate(item.path);
        }}
        className={`p-5 text-left flex flex-col justify-between space-y-4 group cursor-pointer min-h-[150px] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] ${LAB_CARD_ELEVATION_CLASS}`}
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="w-10 h-10 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-105">
              <Icon className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-mono font-semibold text-[#566664] dark:text-slate-400">
              {item.meta}
            </span>
          </div>

          <div className="space-y-1">
            <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white group-hover:text-[#0F4C45] dark:group-hover:text-[#F4A62A] transition-colors">
              {item.title}
            </h3>
            <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed line-clamp-2">
              {item.description}
            </p>
          </div>
        </div>

        <div className="text-xs font-semibold text-[#0F4C45] dark:text-[#F4A62A] flex items-center gap-1">
          <span>Open {item.shortName}</span>
          <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]" />
        </div>
      </button>
    );
  };

  return (
    <div className="w-full min-w-0 space-y-7 animate-fade-in pb-16">
      {/* Practice header */}
      <section className="rounded-2xl bg-[#0F4C45] text-white p-4 sm:p-7 border border-[#0B3833] space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#F4A62A] font-semibold">
              Practice · {setup.examMode} Track
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Mock tests when you're ready. Practice when you're learning.
            </h1>
            <p className="text-xs sm:text-sm text-[#EEF3F1]/80 leading-relaxed">
              Pick a skill below, or sit a full mock when you want a test-day run.
            </p>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                audioManager.playUiClick('check');
                setIsSetupOpen(true);
              }}
              className="min-h-[46px] max-w-full px-4 sm:px-5 py-2.5 rounded-xl bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E] font-bold text-sm transition inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Play className="w-4 h-4 fill-[#0E1F1E]" />
              <span>Start a Full Mock Test</span>
            </button>

            <button
              type="button"
              data-testid="practice-header-practice-skill"
              onClick={() => {
                audioManager.playUiClick('soft');
                document
                  .getElementById('practice-skills')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="min-h-[46px] max-w-full px-4 sm:px-5 py-2.5 rounded-xl bg-white hover:bg-[#EEF3F1] text-[#0F4C45] font-bold text-sm transition inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <span>Practice a Skill</span>
            </button>

          </div>
        </div>

        {/* Clean Tabular Exam Setup Readout Strip */}
        <div className="pt-4 border-t border-white/15 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs min-w-0 [&>*]:min-w-0 [&>*]:break-words">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#EEF3F1]/65">
              Target Band
            </div>
            <div className="font-mono font-bold text-base text-[#F4A62A] tabular-nums">
              Band {setup.targetBand.toFixed(1)}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#EEF3F1]/65">
              Test Format
            </div>
            <div className="font-semibold text-sm text-white">{setup.examMode}</div>
          </div>

          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#EEF3F1]/65">
              Exam Countdown
            </div>
            <div className="font-semibold text-sm text-white tabular-nums">
              {examDateSnapshot.statusLabel}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#EEF3F1]/65">
              Active Scope
            </div>
            <div className="font-semibold text-sm text-white capitalize">
              {setup.scope === 'full' ? 'Full Mock Test' : `${setup.scope} Focus`}
            </div>
          </div>
        </div>
      </section>

      {/* Two modes explained where the choice is made (Phase B3) */}
      <section
        data-testid="practice-mode-explainer"
        className="grid grid-cols-1 sm:grid-cols-2 gap-3.5"
        aria-label="The two practice modes"
      >
        <div className="rounded-2xl bg-[#0F4C45] text-white p-4 sm:p-5 space-y-2 min-w-0">
          <h2 className="font-display text-base font-bold">CD Exam Mock Test (Computer-Delivered)</h2>
          <p className="text-xs sm:text-sm text-[#EEF3F1]/85 leading-relaxed">
            Strict, like test day: timed, audio plays once, no transcript, captions, or
            explanations until you finish.
          </p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 sm:p-5 space-y-2 min-w-0">
          <h2 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
            Practice
          </h2>
          <p className="text-xs sm:text-sm text-[#566664] dark:text-slate-400 leading-relaxed">
            Learn with help: replay, transcript, captions, and explanations, untimed.
          </p>
        </div>
      </section>

      {/* Daily Momentum Strip + 5-Min Smart Warm-Up */}
      <section
        data-testid="practice-momentum-strip"
        className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-2xs"
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 min-w-0">
          <StreakCounterBadge
            streakDays={streakDays}
            unit="day streak"
            testId="practice-streak-badge"
          />

          <div className="flex items-center gap-3 min-w-0 flex-1 sm:min-w-[200px]">
            <div className="space-y-1 flex-1">
              <div className="flex items-center justify-between gap-3 text-[11px] font-mono text-[#566664] dark:text-slate-400 tabular-nums">
                <span>Weekly XP: {weeklyXp} / {WEEKLY_XP_GOAL}</span>
                {freezesAvailable > 0 && (
                  <span className="text-[#0F4C45] dark:text-[#6EE7B7] font-semibold">
                    {freezesAvailable} freeze{freezesAvailable > 1 ? 's' : ''}
                  </span>
                )}
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#EEF3F1] dark:bg-[#0B1514] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#0F4C45] dark:bg-[#F4A62A] transition-[width] duration-300"
                  style={{ width: `${weeklyPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        <button
          type="button"
          data-testid="practice-quick-sprint-btn"
          onClick={() => {
            audioManager.playUiClick('check');
            setIsQuickDrillOpen(true);
          }}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#E1EAE6] dark:hover:bg-[#172C29] border border-[#D3DDDA] dark:border-[#1F8A70]/35 hover:border-[#0F4C45] text-[#0F4C45] dark:text-[#F4A62A] text-xs font-bold inline-flex items-center justify-center gap-2 transition-[transform,background-color,border-color] duration-150 active:scale-[0.985] cursor-pointer whitespace-nowrap shrink-0"
        >
          <Zap className="w-4 h-4 text-[#F4A62A]" />
          <span>5-Min Smart Warm-Up (+25 XP)</span>
        </button>
      </section>

      {/* Auto-Saved Resume Strip (only rendered when saved drafts exist) */}
      {resumeSessions.length > 0 && (
        <section data-testid="practice-resume-strip" className="space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 min-w-0">
            <h2 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
              Pick Up Where You Left Off
            </h2>
            <span className="text-xs text-[#566664] dark:text-slate-400">
              Auto-saved drafts on this device
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {resumeSessions.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  audioManager.playUiClick('check');
                  item.onResume();
                }}
                className={`p-4 text-left flex items-center justify-between gap-3 group cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] ${LAB_CARD_ELEVATION_CLASS}`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-[11px] font-mono text-[#0F4C45] dark:text-[#F4A62A] font-semibold flex items-center gap-1.5 tabular-nums">
                    <span>{item.skillLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.progressLabel}</span>
                  </div>
                  <div className="text-sm font-bold text-[#0E1F1E] dark:text-white truncate capitalize">
                    {item.title}
                  </div>
                </div>
                <span className="w-8 h-8 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A] shrink-0 transition-transform duration-200 group-hover:scale-105">
                  <RotateCcw className="w-4 h-4" />
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Section 1: Four skills, two modes each */}
      <section id="practice-skills" className="space-y-3 scroll-mt-24">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-[#0E1F1E] dark:text-white">
            Skills
          </h2>
          <button
            type="button"
            onClick={() => {
              audioManager.playUiClick('soft');
              onNavigate('/practice/speed-reading');
            }}
            className="text-xs font-semibold text-[#0F4C45] dark:text-[#4DB6A4] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Speed Reading</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Dedicated Two-Mode Listening Card: CD Exam Mock Test & Practice kept clearly separate */}
          <div
            data-testid="practice-listening-card"
            className={`group p-5 text-left flex flex-col justify-between space-y-4 min-h-[150px] ${LAB_CARD_ELEVATION_CLASS}`}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="w-10 h-10 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-105">
                  <Headphones className="w-5 h-5" />
                </div>
                <span className="text-[11px] font-mono font-semibold text-[#566664] dark:text-slate-400">
                  40 questions
                </span>
              </div>

              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
                  Listening
                </h3>
                <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
                  4 sections, 40 questions: form completion, maps, and multiple choice.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 pt-1">
              <button
                type="button"
                data-testid="practice-open-cd-exam-mock"
                onClick={() => {
                  audioManager.playUiClick('check');
                  onNavigate('/practice/listening/exam');
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold flex items-center justify-between cursor-pointer transition"
              >
                <span>CD Exam Mock Test</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="practice-open-listening-practice"
                onClick={() => {
                  audioManager.playUiClick('soft');
                  onNavigate('/practice/listening/practice');
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#E1EAE6] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0F4C45] dark:text-[#F4A62A] text-xs font-bold flex items-center justify-between cursor-pointer transition"
              >
                <span>Practice</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Dedicated Two-Mode Reading Card: CD Exam Mock Test & Practice kept clearly separate */}
          <div
            data-testid="practice-reading-card"
            className={`group p-5 text-left flex flex-col justify-between space-y-4 min-h-[150px] ${LAB_CARD_ELEVATION_CLASS}`}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="w-10 h-10 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-105">
                  <BookOpen className="w-5 h-5" />
                </div>
                <span className="text-[11px] font-mono font-semibold text-[#566664] dark:text-slate-400">
                  40 questions
                </span>
              </div>

              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
                  Reading
                </h3>
                <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
                  3 passages, 40 questions: True/False/Not Given, headings, and matching.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 pt-1">
              <button
                type="button"
                data-testid="practice-open-reading-exam"
                onClick={() => {
                  audioManager.playUiClick('check');
                  onNavigate('/practice/reading/exam');
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold flex items-center justify-between cursor-pointer transition"
              >
                <span>CD Exam Mock Test</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="practice-open-reading-practice"
                onClick={() => {
                  audioManager.playUiClick('soft');
                  onNavigate('/practice/reading/practice');
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#E1EAE6] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0F4C45] dark:text-[#F4A62A] text-xs font-bold flex items-center justify-between cursor-pointer transition"
              >
                <span>Practice</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Dedicated Two-Mode Writing Card: CD Exam Mock Test & Practice kept clearly separate */}
          <div
            data-testid="practice-writing-card"
            className={`group p-5 text-left flex flex-col justify-between space-y-4 min-h-[150px] ${LAB_CARD_ELEVATION_CLASS}`}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="w-10 h-10 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-105">
                  <PenTool className="w-5 h-5" />
                </div>
                <span className="text-[11px] font-mono font-semibold text-[#566664] dark:text-slate-400">
                  Task 1 &amp; 2
                </span>
              </div>

              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
                  Writing
                </h3>
                <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
                  Task 1 and Task 2 essays with marking-criteria feedback.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 pt-1">
              <button
                type="button"
                data-testid="practice-open-writing-exam"
                onClick={() => {
                  audioManager.playUiClick('check');
                  onNavigate('/practice/writing/exam');
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold flex items-center justify-between cursor-pointer transition"
              >
                <span>CD Exam Mock Test</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="practice-open-writing-practice"
                onClick={() => {
                  audioManager.playUiClick('soft');
                  onNavigate('/practice/writing/practice');
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#E1EAE6] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0F4C45] dark:text-[#F4A62A] text-xs font-bold flex items-center justify-between cursor-pointer transition"
              >
                <span>Practice</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Dedicated Two-Mode Speaking Card: Practice Simulation (CD Exam Mock) & Untimed Practice kept clearly separate */}
          <div
            data-testid="practice-speaking-card"
            className={`group p-5 text-left flex flex-col justify-between space-y-4 min-h-[150px] ${LAB_CARD_ELEVATION_CLASS}`}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="w-10 h-10 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-105">
                  <Mic className="w-5 h-5" />
                </div>
                <span className="text-[11px] font-mono font-semibold text-[#566664] dark:text-slate-400">
                  Parts 1–3
                </span>
              </div>

              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
                  Speaking
                </h3>
                <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
                  Parts 1–3 with a voice examiner. Real Speaking is face-to-face with a human examiner.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 pt-1">
              <button
                type="button"
                data-testid="practice-open-speaking-exam"
                onClick={() => {
                  audioManager.playUiClick('check');
                  onNavigate('/practice/speaking/exam');
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold flex items-center justify-between cursor-pointer transition"
              >
                <span>CD Exam Mock Test</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="practice-open-speaking-practice"
                onClick={() => {
                  audioManager.playUiClick('soft');
                  onNavigate('/practice/speaking/practice');
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#E1EAE6] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0F4C45] dark:text-[#F4A62A] text-xs font-bold flex items-center justify-between cursor-pointer transition"
              >
                <span>Practice</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="practice-open-speaking-partners"
                onClick={() => {
                  audioManager.playUiClick('soft');
                  onNavigate('/learn/coaches/partners');
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#E1EAE6] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0F4C45] dark:text-[#F4A62A] text-xs font-bold flex items-center justify-between cursor-pointer transition"
              >
                <span>Speaking Partners (conversation practice)</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Question bank (full mock entry is the header CTA) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 min-w-0">
          <h2 className="font-display text-lg font-bold text-[#0E1F1E] dark:text-white">
            Question Bank
          </h2>
          <span className="text-xs text-[#566664] dark:text-slate-400">
            Topic drills by skill, question type, and topic
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {EXAM_AND_DRILL_ROOMS.map(renderCard)}
        </div>
      </section>

      {/* Honest Non-Affiliation Disclaimer */}
      <p className="text-[11px] text-[#566664] dark:text-slate-400 text-center pt-2">
        Practice simulation — not the official IELTS test. BandSprint is not affiliated with Cambridge, British Council, or IDP.
      </p>

      <ExamSetup
        isOpen={isSetupOpen}
        onClose={() => {
          setIsSetupOpen(false);
          refreshSetup();
        }}
        onNavigate={onNavigate}
      />

      <QuickSmartDrillModal
        isOpen={isQuickDrillOpen}
        onClose={() => {
          setIsQuickDrillOpen(false);
          setStreakState(getStreakState());
        }}
        onShowToast={(msg) => onShowToast?.(msg)}
      />
    </div>
  );
};
