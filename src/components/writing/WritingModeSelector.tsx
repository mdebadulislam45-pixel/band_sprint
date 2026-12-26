import React from 'react';
import {
  ArrowRight,
  BookOpen,
  Clock,
  MonitorCheck,
  PenTool,
  ShieldCheck,
  Sparkles
} from 'lucide-react';
import { audioManager } from '../../services/AudioManager';

interface WritingModeSelectorProps {
  onSelectExamMock: () => void;
  onSelectPractice: () => void;
  onBack?: () => void;
}

export const WritingModeSelector: React.FC<WritingModeSelectorProps> = ({
  onSelectExamMock,
  onSelectPractice,
  onBack
}) => {
  return (
    <div className="w-full max-w-5xl mx-auto py-4 sm:py-6 space-y-6 animate-fade-in">
      <div className="rounded-2xl bg-[#0F4C45] text-white p-5 sm:p-7 border border-[#0B3833] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#F4A62A] font-semibold">
            IELTS Writing · Choose Your Mode
          </div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white cursor-pointer"
            >
              Dashboard
            </button>
          )}
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
          Two separate Writing modes
        </h1>
        <p className="text-xs sm:text-sm text-[#EEF3F1]/85 max-w-2xl leading-relaxed">
          Keep strict IELTS on Computer exam conditions and untimed guided writing practice cleanly separate.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* MODE A: CD Exam Mock Test */}
        <div
          data-testid="writing-mode-card-exam"
          className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 sm:p-6 flex flex-col min-w-0 justify-between space-y-5 shadow-2xs"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="w-11 h-11 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A]">
                <ShieldCheck className="w-5 h-5" />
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
                Matches the official IELTS on Computer Writing workstation with 60-minute countdown, Task 1 &amp; Task 2, and live AI evaluation.
              </p>
            </div>

            <ul className="space-y-2 text-xs text-[#0E1F1E] dark:text-slate-200 pt-1">
              <li className="flex items-start gap-2">
                <MonitorCheck className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>Dual-task workstation with Task 1 interactive chart/table and Task 2 essay editor.</span>
              </li>
              <li className="flex items-start gap-2">
                <Clock className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>60-minute countdown clock with 10m &amp; 5m alerts; auto-save and draft preservation.</span>
              </li>
              <li className="flex items-start gap-2">
                <Sparkles className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>Structural precheck and server-side deep evaluation across TA, CC, LR, and GRA criteria.</span>
              </li>
            </ul>
          </div>

          <button
            type="button"
            data-testid="open-writing-exam-btn"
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
          data-testid="writing-mode-card-practice"
          className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 sm:p-6 flex flex-col min-w-0 justify-between space-y-5 shadow-2xs"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="w-11 h-11 rounded-xl bg-[#FEF6E6] dark:bg-[#0B1514] border border-[#F4A62A]/40 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A]">
                <BookOpen className="w-5 h-5" />
              </div>
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider px-2.5 py-1 rounded-md bg-[#F4A62A] text-[#0E1F1E]">
                Untimed Learning Mode
              </span>
            </div>

            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-bold text-[#0E1F1E] dark:text-white">
                Practice
              </h2>
              <p className="text-xs sm:text-sm text-[#566664] dark:text-slate-300 leading-relaxed">
                Untimed writing labs, Task 1 graph visualizers, PESTLE idea generators, and AI writing pilot generators.
              </p>
            </div>

            <ul className="space-y-2 text-xs text-[#0E1F1E] dark:text-slate-200 pt-1">
              <li className="flex items-start gap-2">
                <PenTool className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>Practice sandbox with instant word count and structural checks.</span>
              </li>
              <li className="flex items-start gap-2">
                <Sparkles className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                <span>Task 1 visualizer, Idea generator matrix, and administrator-approved AI writing pilots.</span>
              </li>
            </ul>
          </div>

          <button
            type="button"
            data-testid="open-writing-practice-btn"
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
