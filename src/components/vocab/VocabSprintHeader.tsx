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
      <div className="w-full bg-gradient-to-br from-indigo-950 via-slate-900 to-indigo-900 text-white rounded-3xl p-5 sm:p-7 shadow-md border border-indigo-800/60 relative overflow-hidden">
        {/* Subtle decorative glow */}
        <div className="absolute -right-16 -top-16 w-56 h-56 rounded-full bg-blue-500/10 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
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
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-indigo-200 text-xs font-medium border border-white/10 mt-1">
                <AlertCircle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span className="truncate">Focus: {weakAreaNote}</span>
              </div>
            )}
          </div>

          {/* Quick Action Box */}
          <div className="flex flex-col sm:flex-row md:flex-col gap-2.5 shrink-0 min-w-[200px]">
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
        <div className="mt-5 pt-4 border-t border-indigo-800/60 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center sm:text-left">
          <div className="space-y-0.5">
            <div className="text-[10px] uppercase font-mono text-indigo-300 font-bold">Today's vocabulary progress</div>
            <div className="text-sm font-black text-white font-mono">
              {todayCompleted} / {todayTarget} completed
            </div>
            <div className="w-full bg-indigo-950 rounded-full h-1.5 overflow-hidden mt-1 border border-indigo-800/40">
              <div
                className="bg-amber-400 h-1.5 rounded-full transition-all duration-500"
                style={{ width: `${percentComplete}%` }}
              />
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[10px] uppercase font-mono text-indigo-300 font-bold">Total Mastered</div>
            <div className="text-sm font-black text-emerald-400 font-mono">
              {masteredCount} words ({Math.round((masteredCount / (totalCards || 1)) * 100)}%)
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[10px] uppercase font-mono text-indigo-300 font-bold">Not mastered yet</div>
            <div className="text-sm font-black text-amber-300 font-mono">
              {notMasteredCount.toLocaleString()} cards · no due dates, review any time
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[10px] uppercase font-mono text-indigo-300 font-bold">Vocabulary streak</div>
            <div className="text-sm font-black text-white flex items-center justify-center sm:justify-start gap-1 font-mono">
              <Flame className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
              <span>{streakDays} {streakDays === 1 ? 'day' : 'days'} · vocabulary only, separate from your main study streak</span>
            </div>
          </div>
        </div>
      </div>

      {/* ================= PRIMARY NAVIGATION SEGMENT TABS ================= */}
      <div className="w-full max-w-full bg-slate-100/90 p-1.5 rounded-2xl border border-slate-200 flex items-center gap-1 overflow-x-auto snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
              className={`min-h-[44px] px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 flex-1 justify-center ${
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
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono shrink-0 ${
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
