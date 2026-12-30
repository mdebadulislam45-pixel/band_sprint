import React from 'react';
import {
  Sparkles,
  Flame,
  Award,
  CheckCircle2,
  Clock,
  ArrowRight,
  RotateCcw,
  BookOpen,
  Lightbulb,
  Compass,
  AlertCircle,
  Bookmark
} from 'lucide-react';
import { soundManager } from '../../utils/audioEffects';

interface VocabSprintHeaderProps {
  todayCompleted: number;
  todayTarget: number;
  notMasteredCount: number;
  reviewSessionCount: number;
  masteredCount: number;
  totalCards: number;
  streakDays?: number;
  weakAreaNote?: string;
  onStartSprint: () => void;
  onStartReview: () => void;
  activeTab: 'sprint' | 'vocab' | 'quiz' | 'savedQuiz' | 'idioms' | 'phrases' | 'review';
  onSelectTab: (tab: 'sprint' | 'vocab' | 'quiz' | 'savedQuiz' | 'idioms' | 'phrases' | 'review') => void;
}

export const VocabSprintHeader: React.FC<VocabSprintHeaderProps> = ({
  todayCompleted,
  todayTarget = 10,
  notMasteredCount = 0,
  reviewSessionCount = 0,
  masteredCount = 0,
  totalCards = 100,
  streakDays = 0,
  weakAreaNote = 'Academic Collocations need practice',
  onStartSprint,
  onStartReview,
  activeTab,
  onSelectTab
}) => {
  const percentComplete = Math.min(100, Math.round((todayCompleted / todayTarget) * 100));

  return (
    <div className="w-full space-y-4">
      {/* ================= HERO SPRINT BANNER ================= */}
      <div className="w-full bg-gradient-to-br from-indigo-950 via-slate-900 to-indigo-900 text-white rounded-2xl sm:rounded-3xl p-3.5 sm:p-7 shadow-md border border-indigo-800/60 relative overflow-hidden">
        {/* Subtle decorative glow */}
        <div className="absolute -right-16 -top-16 w-56 h-56 rounded-full bg-blue-500/10 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-5">
          <div className="space-y-2 max-w-xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30 text-xs font-mono font-bold">
                <Flame className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                <span>DAILY BANDSPRINT</span>
              </span>

              <span className="text-xs text-indigo-200 font-medium flex items-center gap-1">
                <Clock className="w-3 h-3 text-indigo-300" /> ~12 mins
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              Master Band 7–9 Lexical Resource
            </h1>

            <p className="text-xs sm:text-sm text-indigo-200/90 leading-relaxed">
              Targeted high-frequency academic vocabulary, natural British discourse phrases, and contextual idioms with active recall.
            </p>

            {/* Weak Area Insight Pill */}
            {weakAreaNote && (
              <div className="flex w-full items-start gap-1.5 px-3 py-2 rounded-xl bg-white/10 text-indigo-200 text-xs font-medium border border-white/10 mt-1 sm:inline-flex sm:w-auto sm:items-center">
                <AlertCircle className="mt-0.5 w-3.5 h-3.5 text-amber-300 shrink-0 sm:mt-0" />
                <span className="min-w-0 break-words leading-snug">Focus: {weakAreaNote}</span>
              </div>
            )}
          </div>

          {/* Quick Action Box */}
          <div className="flex w-full flex-col gap-2.5 sm:flex-row md:w-auto md:min-w-[220px] md:flex-col md:shrink-0 [&>*]:flex-1 md:[&>*]:flex-none">
            <button
              type="button"
              onClick={() => {
                soundManager.playBeep(650, 0.08);
                onStartSprint();
              }}
              className="min-h-[46px] w-full px-5 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs sm:text-sm shadow-md transition active:scale-95 flex items-center justify-center gap-2"
            >
              <Sparkles className="w-4 h-4 fill-slate-950" />
              <span>Start Today's Sprint</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                soundManager.playBeep(620, 0.06);
                onSelectTab('quiz');
              }}
              className="min-h-[44px] w-full px-4 py-2.5 rounded-2xl bg-indigo-500/30 hover:bg-indigo-500/40 text-white font-bold text-xs border border-indigo-400/40 transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Award className="w-3.5 h-3.5 text-amber-300" />
              <span>C1/C2 Flashcard Quiz</span>
            </button>

            {notMasteredCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  soundManager.playBeep(550, 0.05);
                  onStartReview();
                }}
                className="min-h-[44px] w-full px-4 py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs border border-white/20 transition active:scale-95 flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5 text-amber-300" />
                <span>Review {reviewSessionCount} not-mastered cards</span>
              </button>
            )}
          </div>
        </div>

        {/* Today's Sprint Mini Telemetry Bar */}
        <div className="mt-3.5 sm:mt-5 grid grid-cols-2 gap-2 border-t border-indigo-800/60 pt-3 sm:pt-4 text-left sm:grid-cols-4 sm:gap-3 [&>*]:min-w-0">
          <div className="space-y-1 rounded-2xl bg-white/5 p-3 sm:bg-transparent sm:p-0">
            <div className="text-[10px] font-bold uppercase leading-tight tracking-wide text-indigo-300">Today's vocabulary progress</div>
            <div className="text-base font-black tabular-nums text-white">
              {todayCompleted} / {todayTarget}
              <span className="ml-1 text-[11px] font-semibold text-indigo-200">completed</span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full border border-indigo-800/40 bg-indigo-950">
              <div
                className="bg-amber-400 h-1.5 rounded-full transition-all duration-500"
                style={{ width: `${percentComplete}%` }}
              />
            </div>
          </div>

          <div className="space-y-1 rounded-2xl bg-white/5 p-3 sm:bg-transparent sm:p-0">
            <div className="text-[10px] font-bold uppercase leading-tight tracking-wide text-indigo-300">Total Mastered</div>
            <div className="text-base font-black tabular-nums text-emerald-400">
              {masteredCount.toLocaleString()} words
            </div>
            <div className="text-[11px] leading-snug text-indigo-200">
              {Math.round((masteredCount / (totalCards || 1)) * 100)}% of {totalCards.toLocaleString()} cards
            </div>
          </div>

          <div className="space-y-1 rounded-2xl bg-white/5 p-3 sm:bg-transparent sm:p-0">
            <div className="text-[10px] font-bold uppercase leading-tight tracking-wide text-indigo-300">Not mastered yet</div>
            <div className="text-base font-black tabular-nums text-amber-300">
              {notMasteredCount.toLocaleString()} cards
            </div>
            <div className="text-[11px] leading-snug text-indigo-200">no due dates, review any time</div>
          </div>

          <div className="space-y-1 rounded-2xl bg-white/5 p-3 sm:bg-transparent sm:p-0">
            <div className="text-[10px] font-bold uppercase leading-tight tracking-wide text-indigo-300">Vocabulary streak</div>
            <div className="flex items-center gap-1 text-base font-black tabular-nums text-white">
              <Flame className="w-4 h-4 shrink-0 fill-amber-400 text-amber-400" />
              <span>{streakDays} {streakDays === 1 ? 'day' : 'days'}</span>
            </div>
            <div className="text-[11px] leading-snug text-indigo-200">vocabulary only, separate from your main study streak</div>
          </div>
        </div>
      </div>

      {/* ================= PRIMARY NAVIGATION SEGMENT TABS ================= */}
      <div className="flex w-full max-w-full snap-x items-center gap-1 overflow-x-auto overscroll-x-contain rounded-2xl border border-slate-200 bg-slate-100/90 p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible">
        {[
          { id: 'sprint' as const, label: "Today's Sprint", icon: Flame, badge: `${todayCompleted}/${todayTarget}` },
          { id: 'vocab' as const, label: 'Vocabulary', icon: BookOpen, badge: 'Words' },
          { id: 'savedQuiz' as const, label: 'Saved Vocab Quiz', icon: Bookmark, badge: 'Bangla→En' },
          { id: 'quiz' as const, label: 'C1/C2 Quiz', icon: Award, badge: 'C1/C2' },
          { id: 'idioms' as const, label: 'Idioms', icon: Lightbulb, badge: 'Speaking' },
          { id: 'phrases' as const, label: 'Phrase bank', icon: Sparkles, badge: 'Vocabulary' },
          { id: 'review' as const, label: 'Review & Mastery', icon: RotateCcw, badge: reviewSessionCount > 0 ? `${reviewSessionCount}/session` : undefined }
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                soundManager.playBeep(600, 0.04);
                onSelectTab(tab.id);
              }}
              className={`min-h-[44px] shrink-0 snap-start px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 justify-center sm:flex-1 sm:shrink sm:px-4 ${
                isActive
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80 font-black'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/40'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 shrink-0 ${
                  isActive ? 'text-indigo-600' : 'text-slate-400'
                }`}
              />
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono shrink-0 ${
                    isActive
                      ? 'bg-indigo-100 text-indigo-800 font-bold'
                      : tab.id === 'review' && reviewSessionCount > 0
                      ? 'bg-amber-100 text-amber-800 font-bold'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
