import React from 'react';
import {
  ArrowRight,
  Clock,
  HelpCircle,
  MessageSquare,
  Mic,
  RotateCcw,
  ShieldCheck,
  UserCheck
} from 'lucide-react';
import { audioManager } from '../../services/AudioManager';
import { SPEAKING_HUMAN_EXAMINER_DISCLOSURE } from '../../utils/speakingModeContent';

interface SpeakingModeSelectorProps {
  onSelectExamMock: () => void;
  onSelectPractice: () => void;
  onBack?: () => void;
}

export const SpeakingModeSelector: React.FC<SpeakingModeSelectorProps> = ({
  onSelectExamMock,
  onSelectPractice,
  onBack
}) => {
  // No fade-in animation here (opacity-0 keyframe, fill both): if the
  // animation never progresses the whole Speaking page is blank.
  return (
    <div
      data-testid="speaking-mode-selector"
      className="w-full max-w-5xl mx-auto py-4 sm:py-6 space-y-6"
    >
      <div className="rounded-2xl bg-[#0F4C45] text-white p-5 sm:p-7 border border-[#0B3833] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#F4A62A] font-semibold">
            IELTS Speaking · Choose Your Mode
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
          Two separate Speaking modes
        </h1>
        <p className="text-xs sm:text-sm text-[#EEF3F1]/90 max-w-3xl leading-relaxed">
          {SPEAKING_HUMAN_EXAMINER_DISCLOSURE} Choose between a timed{' '}
          <strong className="text-white">Practice Simulation</strong> of the 3-part interview or{' '}
          <strong className="text-white">untimed Practice</strong> with tips and retakes.
        </p>
      </div>

      {/* Explicit Face-to-Face Human Examiner Disclosure Banner */}
      <div
        data-testid="speaking-selector-disclosure"
        className="rounded-xl bg-[#FEF6E6] dark:bg-[#1A2926] border border-[#F4A62A]/60 px-4 py-3 flex items-start gap-3 text-xs sm:text-sm text-[#0E1F1E] dark:text-[#EEF3F1]"
      >
        <UserCheck className="w-4 h-4 text-[#B45309] dark:text-[#F4A62A] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="font-bold">Important Exam Fact:</strong>{' '}
          {SPEAKING_HUMAN_EXAMINER_DISCLOSURE} Neither mode here is an official test-day computer exam. Spoken responses are recorded by microphone only — typed text is never accepted as speech.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* MODE A: CD Exam Mock Test (Practice Simulation) */}
        <div
          data-testid="speaking-mode-card-exam"
          className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 sm:p-6 flex flex-col min-w-0 justify-between space-y-5 shadow-2xs"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="w-11 h-11 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A]">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider px-2.5 py-1 rounded-md bg-[#0F4C45] text-white">
                Practice Simulation
              </span>
            </div>

            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-bold text-[#0E1F1E] dark:text-white">
                CD Exam Mock Test
              </h2>
              <p className="text-xs sm:text-sm text-[#566664] dark:text-slate-300 leading-relaxed">
                A timed <strong>Practice Simulation</strong> mirroring the real face-to-face 3-part IELTS Speaking interview with strict examiner control.
              </p>
            </div>

            <ul className="space-y-2 text-xs text-[#0E1F1E] dark:text-slate-200 pt-1">
              <li className="flex items-start gap-2">
                <Clock className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>
                  Part 1 (4–5 min interview on familiar topics), Part 2 (Task card + examiner-controlled 1-min prep + 2-min talk stopped by examiner), and Part 3 (4–5 min discussion).
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Mic className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>
                  Microphone-only answers: zero typed text as speech, zero examiner picker, and zero cartoon avatars.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <MessageSquare className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>
                  Scored simulation path — no practice tips during the interview and no question or test retakes once recorded.
                </span>
              </li>
            </ul>
          </div>

          <button
            type="button"
            data-testid="open-speaking-exam-btn"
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

        {/* MODE B: Practice (Untimed Learning Mode) */}
        <div
          data-testid="speaking-mode-card-practice"
          className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 sm:p-6 flex flex-col min-w-0 justify-between space-y-5 shadow-2xs"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="w-11 h-11 rounded-xl bg-[#FEF6E6] dark:bg-[#0B1514] border border-[#F4A62A]/40 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A]">
                <Mic className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider px-2.5 py-1 rounded-md bg-[#F4A62A] text-[#0E1F1E]">
                Untimed Practice
              </span>
            </div>

            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-bold text-[#0E1F1E] dark:text-white">
                Practice
              </h2>
              <p className="text-xs sm:text-sm text-[#566664] dark:text-slate-300 leading-relaxed">
                Explicitly untimed guided speaking practice with examiner tips, outlines, and unlimited retakes.
              </p>
            </div>

            <ul className="space-y-2 text-xs text-[#0E1F1E] dark:text-slate-200 pt-1">
              <li className="flex items-start gap-2">
                <Clock className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>
                  Completely untimed with optional hideable timer and flexible navigation across Parts 1, 2, and 3.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <RotateCcw className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>
                  Unlimited retakes on any question so you can refine fluency, coherence, and vocabulary.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <HelpCircle className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>
                  Examiner tips, C1/Band 8 speaking outlines, and immediate turn-by-turn AI feedback shown anytime.
                </span>
              </li>
            </ul>
          </div>

          <button
            type="button"
            data-testid="open-speaking-practice-btn"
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
