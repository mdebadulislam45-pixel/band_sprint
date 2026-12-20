import React, { useState } from 'react';
import { Headphones, Play, Volume2 } from 'lucide-react';
import { TRANSCRIPT_TRAP_REVIEW_SETS } from '../../data/transcriptTrapReviewData';

interface ClickableTranscriptTrapReviewProps {
  onShowToast?: (msg: string) => void;
}

export const ClickableTranscriptTrapReview: React.FC<ClickableTranscriptTrapReviewProps> = ({
  onShowToast,
}) => {
  const [setIdx, setSetIdx] = useState(0);
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const [activeQNum, setActiveQNum] = useState<number | null>(null);

  const reviewSet = TRANSCRIPT_TRAP_REVIEW_SETS[setIdx % TRANSCRIPT_TRAP_REVIEW_SETS.length];

  const speakTurn = (text: string, accent: 'en-GB' | 'en-AU' | 'en-CA') => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = accent;
      utter.rate = 0.96;
      const voices = window.speechSynthesis.getVoices();
      const exact = voices.find((v) => v.lang.toLowerCase() === accent.toLowerCase());
      if (exact) utter.voice = exact;
      window.speechSynthesis.speak(utter);
    } catch {}
  };

  const handleJumpToTrap = (turnId: string, qNumber: number, text: string, accent: 'en-GB' | 'en-AU' | 'en-CA') => {
    setActiveTurnId(turnId);
    setActiveQNum(qNumber);
    speakTurn(text, accent);
    document.getElementById(`transcript-turn-${turnId}`)?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
    });
    onShowToast?.(`Jumped to Q${qNumber} distractor line in transcript.`);
  };

  return (
    <section
      data-testid="clickable-transcript-trap-review"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 sm:p-6 space-y-4"
    >
      {/* Header & Set Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#EEF3F1] dark:border-[#1F8A70]/25">
        <div className="space-y-0.5">
          <div className="text-[11px] font-mono uppercase tracking-wider font-semibold text-[#0F4C45] dark:text-[#F4A62A] inline-flex items-center gap-1.5">
            <Headphones className="w-3.5 h-3.5" />
            <span>Clickable Transcript Trap Review · Multi-Speaker</span>
          </div>
          <h2 className="font-display text-lg font-bold text-[#0E1F1E] dark:text-white">
            {reviewSet.title}
          </h2>
          <p className="text-xs text-[#566664] dark:text-slate-400">
            Click any question below to highlight and replay the exact distractor/self-correction turn in the transcript.
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {TRANSCRIPT_TRAP_REVIEW_SETS.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setSetIdx(i);
                setActiveTurnId(null);
                setActiveQNum(null);
              }}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition ${
                i === setIdx
                  ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#566664] dark:text-slate-300 border-[#D3DDDA] dark:border-[#1F8A70]/30'
              }`}
            >
              Set {i + 1}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Question Distractor Cards */}
        <div className="lg:col-span-5 space-y-2.5">
          {reviewSet.questions.map((q) => {
            const linkedTurn = reviewSet.turns.find((t) => t.id === q.linkedTurnId);
            const active = activeQNum === q.qNumber;
            return (
              <button
                key={q.qNumber}
                type="button"
                onClick={() =>
                  linkedTurn &&
                  handleJumpToTrap(linkedTurn.id, q.qNumber, linkedTurn.text, linkedTurn.accent)
                }
                className={`w-full text-left p-3.5 rounded-xl border transition cursor-pointer space-y-1.5 ${
                  active
                    ? 'bg-[#F4A62A]/12 border-[#F4A62A]'
                    : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/25 hover:border-[#0F4C45]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-bold text-[#0F4C45] dark:text-[#6EE7B7]">
                    Q{q.qNumber} · {q.trapType}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F4C45] dark:text-[#F4A62A]">
                    <Play className="w-3 h-3" /> Jump &amp; Hear
                  </span>
                </div>
                <div className="text-xs font-bold text-[#0E1F1E] dark:text-white">{q.prompt}</div>
                <div className="text-[11px] font-mono flex flex-wrap items-center gap-2">
                  <span className="text-rose-700 dark:text-rose-300 line-through">
                    Trap: {q.userWrongDistractor}
                  </span>
                  <span aria-hidden="true">→</span>
                  <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                    Real: {q.correctAnswer}
                  </span>
                </div>
                <p className="text-[11px] text-[#566664] dark:text-slate-300">{q.explanationEn}</p>
                <p className="text-[11px] text-[#0F4C45] dark:text-[#6EE7B7] font-medium">
                  {q.explanationBn}
                </p>
              </button>
            );
          })}
        </div>

        {/* Right: Clickable Multi-Speaker Transcript */}
        <div className="lg:col-span-7 space-y-2.5">
          {reviewSet.turns.map((turn) => {
            const isHighlighted = activeTurnId === turn.id;
            return (
              <div
                key={turn.id}
                id={`transcript-turn-${turn.id}`}
                className={`p-3.5 rounded-xl border transition space-y-1.5 ${
                  isHighlighted
                    ? 'bg-amber-50/90 dark:bg-amber-950/30 border-[#F4A62A]'
                    : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA]/80 dark:border-[#1F8A70]/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-bold text-[#0F4C45] dark:text-[#F4A62A] tabular-nums">
                    {turn.speaker} · {turn.timestampLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => speakTurn(turn.text, turn.accent)}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Volume2 className="w-3 h-3 text-[#0F4C45] dark:text-[#F4A62A]" />
                    <span>Replay Line</span>
                  </button>
                </div>
                <p className="text-xs sm:text-sm text-[#0E1F1E] dark:text-[#EEF3F1] leading-relaxed">
                  {turn.text}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
