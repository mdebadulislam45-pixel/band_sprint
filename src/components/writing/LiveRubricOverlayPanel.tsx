import React, { useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  CheckCircle2,
  Loader2,
  Scale,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { soundManager } from '../../utils/audioEffects';
import {
  captureWordToVocabDeck,
  extractWeakVocabFromText,
} from '../../utils/vocabAutoCapture';

interface LiveRubricOverlayPanelProps {
  initialDraft?: string;
  taskLabel?: string;
  onShowToast?: (msg: string) => void;
}

interface DecisionEntry {
  decision?: boolean | string | number;
  score?: number;
  expectedScore?: number;
  probabilities?: Record<string, number>;
  confidence?: number;
}

export const LiveRubricOverlayPanel: React.FC<LiveRubricOverlayPanelProps> = ({
  initialDraft = '',
  taskLabel = 'Task 1 & 2',
  onShowToast,
}) => {
  const [draft, setDraft] = useState(initialDraft);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, DecisionEntry> | null>(null);
  const [questions, setQuestions] = useState<Record<string, any> | null>(null);
  const [capturedWords, setCapturedWords] = useState<string[]>([]);

  const wordCount = draft.trim().split(/\s+/).filter(Boolean).length;

  const handleRunRubricCheck = async () => {
    if (wordCount < 10 || loading) {
      onShowToast?.('Paste at least 10 words to run the live rubric check.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    soundManager.playBeep(600, 0.03);

    try {
      const res = await fetch('/api/ai/decisions/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preset: 'writing_rubric_check',
          input: draft.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || `Rubric evaluation failed (${res.status}).`);
      }
      setAnswers(data.answers || {});
      setQuestions(data.questions || {});
      soundManager.playSuccess();
      onShowToast?.('Live rubric gates evaluated via gemini-decision-1.');
    } catch (err: any) {
      setAnswers(null);
      setErrorMsg(
        err?.message ||
          'Live rubric evaluation is currently unavailable. No fallback score was generated.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleAutoCaptureWords = () => {
    const terms = extractWeakVocabFromText(draft, 'writing', 5);
    let added = 0;
    for (const w of terms) {
      const res = captureWordToVocabDeck({
        word: w,
        source: 'writing',
        exampleSentence: `Review "${w}" from your ${taskLabel} draft for precise academic usage.`,
      });
      if (res.added) added += 1;
    }
    setCapturedWords(terms);
    soundManager.playSuccess();
    onShowToast?.(
      added > 0
        ? `Captured ${added} new word(s) into your bilingual Vocab Deck!`
        : 'Extracted key terms are already saved in your Vocab Deck.'
    );
  };

  const entries = answers ? Object.entries(answers) : [];

  return (
    <section
      data-testid="writing-live-rubric-overlay"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#D3DDDA]/70 dark:border-[#1F8A70]/25">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#0F4C45] dark:text-[#6EE7B7] font-bold">
            <Scale className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>Live Rubric Overlay · {taskLabel}</span>
          </div>
          <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
            Instant Task Response, Register &amp; Cohesion Gates
          </h3>
          <p className="text-xs text-[#566664] dark:text-slate-400">
            Powered by <span className="font-mono">gemini-decision-1</span> for calibrated yes/no rubric checks before you request a full band report.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleAutoCaptureWords}
            disabled={wordCount < 4}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#D3DDDA] dark:hover:bg-[#17302C] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0F4C45] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 transition"
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>Capture Vocab</span>
          </button>

          <button
            type="button"
            data-testid="run-live-rubric-btn"
            onClick={handleRunRubricCheck}
            disabled={loading || wordCount < 10}
            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 transition"
          >
            {loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Checking...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5 text-[#F4A62A]" />
                <span>Check Rubric Gates</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={4}
          placeholder="Paste or type your Task 1 overview or Task 2 body paragraph to run instant rubric gates..."
          className="w-full rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-3.5 text-sm text-[#0E1F1E] dark:text-[#EEF3F1] placeholder:text-[#566664] focus:outline-none focus:border-[#0F4C45] resize-y"
        />
        <div className="flex items-center justify-between text-[11px] font-mono text-[#566664] dark:text-slate-400 tabular-nums">
          <span>{wordCount} words (min 10 for rubric check)</span>
          {capturedWords.length > 0 && (
            <span className="text-[#0F4C45] dark:text-[#6EE7B7]">
              Captured: {capturedWords.slice(0, 4).join(', ')}
            </span>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-800 dark:text-rose-200">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {entries.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {entries.map(([key, ans]) => {
            const qMeta = questions?.[key];
            const isBool = typeof ans?.decision === 'boolean';
            const isPass = ans?.decision === true;
            const label = key
              .replace(/[_-]+/g, ' ')
              .replace(/\b\w/g, (c) => c.toUpperCase());
            const displayVal = isBool
              ? isPass
                ? 'Pass'
                : 'Needs Work'
              : typeof ans?.expectedScore === 'number'
              ? `${ans.expectedScore.toFixed(1)} / ${(qMeta?.criteria?.length || 4)}`
              : typeof ans?.score === 'number'
              ? ans.score.toFixed(1)
              : String(ans?.decision ?? '—');

            return (
              <div
                key={key}
                className="p-3.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#566664] dark:text-slate-400 truncate">
                    {label}
                  </span>
                  {isBool &&
                    (isPass ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-amber-600 dark:text-[#F4A62A] shrink-0" />
                    ))}
                </div>
                <div className="text-base font-black font-mono text-[#0E1F1E] dark:text-white tabular-nums">
                  {displayVal}
                </div>
                {qMeta?.instructions && (
                  <p className="text-[11px] text-[#566664] dark:text-slate-400 line-clamp-2">
                    {qMeta.instructions}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
