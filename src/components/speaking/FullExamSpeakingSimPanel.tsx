import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Mic,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { LiveVoiceConversationPanel } from '../ai/LiveVoiceConversationPanel';
import { exportScorecardPdf } from '../../utils/pdfExport';
import { getCurrentUser } from '../../utils/userStorage';
import { resolveTargetBand } from '../../utils/studentNumbers';
import { loadDiagnosticResult } from '../../services/diagnosticResultStore';
import { loadOnboardingSurvey } from '../../services/onboardingSurveyStore';
import { soundManager } from '../../utils/audioEffects';

interface FullExamSpeakingSimPanelProps {
  onShowToast?: (msg: string) => void;
  onVoiceActivityChange?: (active: boolean) => void;
}

type SimPhase = 'part1' | 'part2_prep' | 'part2_speak' | 'part3' | 'complete';

const SIM_CUE_CARD = {
  topic: 'A Place Where You Enjoy Studying or Working',
  prompt: 'Describe a quiet place where you like to study, read, or focus on an important project.',
  bullets: [
    'Where this place is located and how you discovered it',
    'What it looks and sounds like inside',
    'How often you visit it and what you usually do there',
    'And explain why this place helps you concentrate better than others',
  ],
};

const PHASE_ORDER: Array<{ id: SimPhase; label: string; duration: string }> = [
  { id: 'part1', label: 'Part 1: Warm-up', duration: '4 min' },
  { id: 'part2_prep', label: 'Part 2: Prep', duration: '1 min' },
  { id: 'part2_speak', label: 'Part 2: Long Turn', duration: '2 min' },
  { id: 'part3', label: 'Part 3: Discussion', duration: '4 min' },
  { id: 'complete', label: 'PDF Summary', duration: 'Report' },
];

export const FullExamSpeakingSimPanel: React.FC<FullExamSpeakingSimPanelProps> = ({
  onShowToast,
  onVoiceActivityChange,
}) => {
  const [phase, setPhase] = useState<SimPhase>('part1');
  const [secondsLeft, setSecondsLeft] = useState<number>(60);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);
  const [notes, setNotes] = useState<string>('');
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);

  useEffect(() => {
    if (!timerRunning || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          soundManager.playChimeTimeUp();
          onShowToast?.(
            phase === 'part2_prep'
              ? '1-minute prep finished! Begin your Part 2 monologue now.'
              : '2-minute speaking turn finished! Advance to Part 3.'
          );
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, secondsLeft, phase, onShowToast]);

  const enterPhase = (next: SimPhase) => {
    setPhase(next);
    if (next === 'part2_prep') {
      setSecondsLeft(60);
      setTimerRunning(true);
      soundManager.playBeep(620, 0.05);
    } else if (next === 'part2_speak') {
      setSecondsLeft(120);
      setTimerRunning(true);
      soundManager.playBeep(680, 0.05);
    } else {
      setTimerRunning(false);
      if (next === 'complete') {
        soundManager.playCelebration();
      }
    }
  };

  const handleExportPdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const user = getCurrentUser();
      await exportScorecardPdf({
        fileName: `bandsprint-speaking-simulation-${new Date().toISOString().slice(0, 10)}.pdf`,
        reportTitle: 'Full Exam-Day Speaking Simulation Summary',
        subtitle: 'Part 1 → Part 2 (1-min Prep & Cue Card) → Part 3 Live Session',
        candidateName: user?.name || 'IELTS Candidate',
        candidateEmailOrId: user?.email,
        examMode: user?.progress?.intendedFormat || 'Academic',
        // Diagnostic -> profile -> survey; the 7.5 default is omitted
        // from the PDF rather than printed as the learner's goal.
        targetBand: (() => {
          const resolved = resolveTargetBand({
            diagnostic: loadDiagnosticResult()?.targetBand,
            profile: user?.progress?.targetBand,
            survey: loadOnboardingSurvey()?.targetBand
          });
          return resolved.isDefault ? undefined : resolved.band;
        })(),
        overallBand: null,
        summaryText:
          'Completed continuous 3-part live IELTS Speaking simulation. For an evidence-backed band estimate across all four criteria, submit a recorded spoken response for AI evaluation.',
        skills: [
          { label: 'Part 1: Introduction & Interview', band: null, note: 'Completed' },
          { label: 'Part 2: Cue Card Long Turn', band: null, note: SIM_CUE_CARD.topic },
          { label: 'Part 3: Abstract Discussion', band: null, note: 'Completed' },
        ],
        priorities: [
          'Review Fluency & Coherence: aim for smooth 130–145 WPM pacing without long mid-clause pauses.',
          'Check Lexical Resource: incorporate 3–4 topic-specific C1 collocations per Part 3 response.',
          notes.trim()
            ? `Part 2 Scratchpad Notes: ${notes.trim().slice(0, 160)}`
            : 'Use your 60-second prep window to jot down 4 concise bullet keywords.',
        ],
      });
      soundManager.playSuccess();
      onShowToast?.('Downloaded Speaking Simulation PDF summary.');
    } catch {
      onShowToast?.('Could not export PDF summary right now.');
    } finally {
      setExportingPdf(false);
    }
  };

  const activeIdx = PHASE_ORDER.findIndex((p) => p.id === phase);

  return (
    <section
      data-testid="full-exam-speaking-sim"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 space-y-5"
    >
      {/* Header & Progress Bar */}
      <div className="space-y-3 pb-3 border-b border-[#D3DDDA]/70 dark:border-[#1F8A70]/25">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#0F4C45] dark:text-[#6EE7B7] font-bold">
              <Mic className="w-3.5 h-3.5 text-[#F4A62A]" />
              <span>Full Exam-Day Speaking Simulation</span>
            </div>
            <h3 className="font-display text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-white mt-0.5">
              Continuous Part 1 → Part 2 (1-Min Prep) → Part 3 Flow
            </h3>
          </div>

          <button
            type="button"
            onClick={() => enterPhase('part1')}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-bold text-[#0E1F1E] dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restart Simulation</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {PHASE_ORDER.map((step, idx) => {
            const isCurrent = step.id === phase;
            const isDone = idx < activeIdx;
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => enterPhase(step.id)}
                className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                  isCurrent
                    ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                    : isDone
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200'
                    : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/25 text-[#566664] dark:text-slate-400'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[10px] font-mono uppercase">
                  <span>{step.duration}</span>
                  {isDone && <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />}
                </div>
                <div className="text-xs font-bold truncate mt-0.5">{step.label}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Phase Guidance & Cue Card */}
      {(phase === 'part2_prep' || phase === 'part2_speak') && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono font-bold uppercase text-[#0F4C45] dark:text-[#F4A62A] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" />
                <span>Part 2 Cue Card</span>
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[#0F4C45] text-white font-mono text-xs font-bold tabular-nums inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-[#F4A62A]" />
                {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
              </span>
            </div>
            <div className="text-sm font-bold text-[#0E1F1E] dark:text-white">
              {SIM_CUE_CARD.prompt}
            </div>
            <ul className="space-y-1 text-xs text-[#566664] dark:text-slate-300 list-disc pl-5">
              {SIM_CUE_CARD.bullets.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          </div>

          <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex flex-col gap-2">
            <label className="text-[11px] font-mono font-bold uppercase text-[#566664] dark:text-slate-400">
              1-Minute Preparation Scratchpad
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={5}
              placeholder="Jot down keywords (Place, atmosphere, frequency, reason)..."
              className="flex-1 w-full rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-3 text-xs text-[#0E1F1E] dark:text-white focus:outline-none focus:border-[#0F4C45]"
            />
          </div>
        </div>
      )}

      {phase === 'complete' ? (
        <div className="p-6 rounded-2xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#0F4C45] text-[#F4A62A] flex items-center justify-center mx-auto">
            <Sparkles className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h4 className="text-base font-bold text-[#0E1F1E] dark:text-white">
              Full Exam-Day Simulation Complete!
            </h4>
            <p className="text-xs text-[#566664] dark:text-slate-400 max-w-lg mx-auto">
              Export your session summary PDF including your Part 2 cue card notes and examiner readiness checklist.
            </p>
          </div>
          <button
            type="button"
            data-testid="export-speaking-sim-pdf-btn"
            onClick={handleExportPdf}
            disabled={exportingPdf}
            className="min-h-[42px] px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 transition"
          >
            <Download className="w-4 h-4 text-[#F4A62A]" />
            <span>{exportingPdf ? 'Generating PDF...' : 'Download PDF Simulation Summary'}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <LiveVoiceConversationPanel
            onShowToast={onShowToast}
            onVoiceActivityChange={onVoiceActivityChange}
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                const next = PHASE_ORDER[Math.min(PHASE_ORDER.length - 1, activeIdx + 1)];
                enterPhase(next.id);
              }}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F4A62A] hover:bg-[#df931e] text-[#0E1F1E] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition"
            >
              <span>
                Next: {PHASE_ORDER[Math.min(PHASE_ORDER.length - 1, activeIdx + 1)]?.label}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
