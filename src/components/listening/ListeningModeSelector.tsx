import React from 'react';
import { Headphones, BookOpen, ShieldCheck, ArrowRight, Play, RotateCcw, MessageSquareText, Clock } from 'lucide-react';
import { audioManager } from '../../services/AudioManager';

interface ListeningModeSelectorProps {
  onSelectExamMock: () => void;
  onSelectPractice: () => void;
  onBack?: () => void;
}

export const ListeningModeSelector: React.FC<ListeningModeSelectorProps> = ({
  onSelectExamMock,
  onSelectPractice,
  onBack
}) => {
  return (
    <div className="w-full max-w-5xl mx-auto py-4 sm:py-6 space-y-6 animate-fade-in">
      {/* Header matching BandSprint Pine / Warm Paper theme */}
      <div className="rounded-2xl bg-[#0F4C45] text-white p-5 sm:p-7 border border-[#0B3833] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#F4A62A] font-semibold">
            IELTS Listening · Choose Your Mode
          </div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white cursor-pointer"
            >
              Back
            </button>
          )}
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
          Two separate Listening modes
        </h1>
        <p className="text-xs sm:text-sm text-[#EEF3F1]/85 max-w-2xl leading-relaxed">
          Both modes use the exact same Listening test sets (Parts 1–4, 40 questions). Keep exam conditions and guided study strictly separate by choosing one below.
        </p>
      </div>

      {/* Two Separate Mode Cards — Never Merged */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* MODE A: CD Exam Mock Test */}
        <div
          data-testid="mode-card-cd-exam-mock"
          className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 sm:p-6 flex flex-col min-w-0 justify-between space-y-5 shadow-2xs"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="w-11 h-11 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A]">
                <Headphones className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider px-2.5 py-1 rounded-md bg-[#0F4C45] text-white">
                Strict Exam Rules
              </span>
            </div>

            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-bold text-[#0E1F1E] dark:text-white">
                CD Exam Mock Test
              </h2>
              <p className="text-xs sm:text-sm text-[#566664] dark:text-slate-300 leading-relaxed">
                Matches the IELTS on Computer test layout and rules with zero study aids.
              </p>
            </div>

            <ul className="space-y-2 text-xs text-[#0E1F1E] dark:text-slate-200 pt-1">
              <li className="flex items-start gap-2">
                <Play className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>Single play button per section — audio plays once only (no pause, replay, or scrubbing).</span>
              </li>
              <li className="flex items-start gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>Parts 1–4 and questions strictly in order — no out-of-order jumping, no transcript, no live captions.</span>
              </li>
              <li className="flex items-start gap-2">
                <Clock className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>Top countdown timer with answers typed live and 2-minute final check (no 10-minute transfer time).</span>
              </li>
            </ul>
          </div>

          <button
            type="button"
            data-testid="open-cd-exam-mock-btn"
            onClick={() => {
              audioManager.playUiClick('check');
              onSelectExamMock();
            }}
            className="w-full min-h-[46px] px-5 py-3 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Open CD Exam Mock Test</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {/* MODE B: Practice */}
        <div
          data-testid="mode-card-practice"
          className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 sm:p-6 flex flex-col min-w-0 justify-between space-y-5 shadow-2xs"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="w-11 h-11 rounded-xl bg-[#FEF6E6] dark:bg-[#0B1514] border border-[#F4A62A]/40 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A]">
                <BookOpen className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider px-2.5 py-1 rounded-md bg-[#F4A62A] text-[#0E1F1E]">
                Guided Learning Mode
              </span>
            </div>

            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-bold text-[#0E1F1E] dark:text-white">
                Practice
              </h2>
              <p className="text-xs sm:text-sm text-[#566664] dark:text-slate-300 leading-relaxed">
                Same Listening test content built for active learning without exam timer pressure.
              </p>
            </div>

            <ul className="space-y-2 text-xs text-[#0E1F1E] dark:text-slate-200 pt-1">
              <li className="flex items-start gap-2">
                <RotateCcw className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>Pause, resume, replay, scrub progress, and adjust playback speed anytime.</span>
              </li>
              <li className="flex items-start gap-2">
                <MessageSquareText className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>Live captions during audio, full transcript unlocked after answering, plus explanations after every question.</span>
              </li>
              <li className="flex items-start gap-2">
                <Clock className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>No timer pressure — optional study timer you can show or hide anytime.</span>
              </li>
            </ul>
          </div>

          <button
            type="button"
            data-testid="open-listening-practice-btn"
            onClick={() => {
              audioManager.playUiClick('soft');
              onSelectPractice();
            }}
            className="w-full min-h-[46px] px-5 py-3 rounded-xl bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E] font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Open Practice</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
