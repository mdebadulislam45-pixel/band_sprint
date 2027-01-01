import React from 'react';
import {
  X,
  Sparkles,
  Award,
  CheckCircle2,
  Mic,
  Headphones,
  BookOpen,
  PenTool,
  Globe2,
  ShieldCheck,
  ArrowRight
} from 'lucide-react';
import { soundManager } from '../../utils/audioEffects';
import { useModalDialog } from '../common/useModalDialog';

interface CommercialShowcaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateToPractice: () => void;
}

export const CommercialShowcaseModal: React.FC<CommercialShowcaseModalProps> = ({
  isOpen,
  onClose,
  onNavigateToPractice
}) => {
  // Escape, focus trap, initial + return focus, scroll lock.
  const dialogRef = useModalDialog({ isOpen, onClose });

  if (!isOpen) return null;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="commercial-showcase-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#0B1224] border border-slate-200 dark:border-slate-800 shadow-2xl p-5 sm:p-7 space-y-6 text-slate-800 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={() => {
            soundManager.playBeep(450, 0.03);
            onClose();
          }}
          className="absolute top-4 right-4 p-2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition cursor-pointer"
          aria-label="Close Showcase"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Hero Header */}
        <div className="space-y-2 pr-8">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/80 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 text-xs font-bold uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            <span>BandSprint Overview</span>
          </div>
          <h2
            id="commercial-showcase-title"
            className="text-xl sm:text-2xl lg:text-3xl font-black text-slate-900 dark:text-white tracking-tight"
          >
            BandSprint — AI-Powered IELTS Practice
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Engineered for ambitious candidates targeting <strong>Band 7.5 to 9.0</strong> in both Academic and General Training modules. Combines IELTS-style practice with British voice examiners and rubric-based feedback. BandSprint is an independent practice tool, not an official IELTS test.
          </p>
        </div>

        {/* Free Access Notice */}
        <div className="p-4 rounded-2xl bg-[#1F8A70]/10 border border-emerald-500/30 flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-md">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">
                Everything Free Right Now — No Card Needed
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300">
                Everything is free right now: all features are unlocked for every account — full mock tests, AI Speaking and Writing evaluations and the full Learn library, with no payment taken. Paid plans may come later.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              soundManager.playBeep(650, 0.04);
              onClose();
              onNavigateToPractice();
            }}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition flex items-center gap-1.5 shrink-0 shadow cursor-pointer"
          >
            <span>Start Practice</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* 4 Core Pillars */}
        <div className="space-y-3">
          <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            What You Can Practise
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Pillar 1 */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 font-bold text-sm">
                <Mic className="w-4 h-4 shrink-0" />
                <span>AI Practice Voice Examiner</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Practise speaking interviews with British RP pronunciation, structured Part 1-3 prompts, and real-time fluency & vocabulary diagnostics.
              </p>
            </div>

            {/* Pillar 2 */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-bold text-sm">
                <Headphones className="w-4 h-4 shrink-0" />
                <span>Realistic 4-Section Listening</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                40-question timed exams with realistic multi-accent audio, live transcript toggles, and instant Practice raw-to-band conversion.
              </p>
            </div>

            {/* Pillar 3 */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center gap-2 text-purple-600 dark:text-purple-400 font-bold text-sm">
                <PenTool className="w-4 h-4 shrink-0" />
                <span>Writing Diagnostic</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                In-depth automated assessment scored against IELTS descriptors: Task Achievement, Coherence & Cohesion, Lexical Resource, and GRA.
              </p>
            </div>

            {/* Pillar 4 */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-bold text-sm">
                <BookOpen className="w-4 h-4 shrink-0" />
                <span>C1/C2 Lexical Vault with Bangla</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Academic words, high-scoring idioms, and collocations with precise Bengali explanations for swift comprehension and retention.
              </p>
            </div>
          </div>
        </div>

        {/* Practice Alignment & Trust Badges */}
        <div className="p-4 rounded-2xl bg-slate-100 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/60 space-y-2">
          <div className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <span>Practice Format</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span>IELTS-Style Practice Format</span>
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span>Four-Skill Practice</span>
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span>Academic & General</span>
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span>PWA Offline Ready</span>
            </div>
          </div>
        </div>

        {/* Reviews: none published yet — never invent ratings or stories */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200/70 dark:border-slate-800 space-y-1">
          <div className="text-xs font-mono font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Candidate Reviews
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            No candidate reviews or ratings are published yet, so none are shown here. Judge BandSprint by trying the free practice yourself.
          </p>
        </div>

        {/* Footer Actions */}
        <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              soundManager.playBeep(650, 0.04);
              onClose();
              onNavigateToPractice();
            }}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md hover:shadow-lg transition flex items-center gap-2 cursor-pointer"
          >
            <span>Start BandSprint Now</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
