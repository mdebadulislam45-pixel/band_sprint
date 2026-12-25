import React, { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  MicOff,
  Quote,
  RotateCcw,
  Volume2
} from 'lucide-react';
import {
  EnrichedSpeakingResults,
  SpeakingMarkLossMoment,
  SpeakingTurnReviewItem
} from '../../utils/speakingResultsFeedback';
import { formatSpeakingClock } from '../../utils/speakingModeContent';

export interface SpeakingResultsBreakdownProps {
  results: EnrichedSpeakingResults;
  title?: string;
  subtitle?: string;
  /** Retake is strictly restricted to untimed Practice only; scored exam paths keep this false */
  allowRetake?: boolean;
  onRetakeTurn?: (questionId: string, part: number) => void;
}

interface TranscriptSegment {
  text: string;
  moment?: SpeakingMarkLossMoment;
}

function buildTranscriptSegments(
  transcript: string,
  moments: SpeakingMarkLossMoment[]
): TranscriptSegment[] {
  if (!transcript) return [];
  if (!moments.length) return [{ text: transcript }];

  // Sort by startIndex and avoid overlapping spans
  const sorted = [...moments].sort((a, b) => a.startIndex - b.startIndex);
  const nonOverlapping: SpeakingMarkLossMoment[] = [];
  let cursor = 0;
  for (const m of sorted) {
    if (m.startIndex >= cursor && m.endIndex > m.startIndex && m.endIndex <= transcript.length) {
      nonOverlapping.push(m);
      cursor = m.endIndex;
    }
  }

  const segments: TranscriptSegment[] = [];
  let pos = 0;
  for (const m of nonOverlapping) {
    if (m.startIndex > pos) {
      segments.push({ text: transcript.slice(pos, m.startIndex) });
    }
    segments.push({
      text: transcript.slice(m.startIndex, m.endIndex),
      moment: m
    });
    pos = m.endIndex;
  }
  if (pos < transcript.length) {
    segments.push({ text: transcript.slice(pos) });
  }
  return segments;
}

function renderCriterionTagStyle(criterion: SpeakingMarkLossMoment['criterion']): string {
  switch (criterion) {
    case 'Grammatical Range and Accuracy':
      return 'bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-700/50';
    case 'Fluency and Coherence':
      return 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-700/50';
    case 'Lexical Resource':
      return 'bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-700/50';
    case 'Pronunciation':
      return 'bg-purple-100 text-purple-900 border-purple-300 dark:bg-purple-950/50 dark:text-purple-200 dark:border-purple-700/50';
  }
}

export const SpeakingResultsBreakdown: React.FC<SpeakingResultsBreakdownProps> = ({
  results,
  title = 'Speaking Criteria & Detailed Transcript Feedback',
  subtitle,
  allowRetake = false,
  onRetakeTurn
}) => {
  const [activeMomentId, setActiveMomentId] = useState<string | null>(null);

  return (
    <div data-testid="speaking-results-breakdown" className="space-y-6">
      {/* Honest No-Audio / Unassessed Banner */}
      {results.honestStatusNotice && (
        <div
          data-testid="speaking-unassessed-notice"
          className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/40 flex items-start gap-3 text-xs sm:text-sm text-amber-950 dark:text-amber-200"
        >
          <MicOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" />
          <div className="space-y-0.5">
            <div className="font-bold">Honest Assessment Status</div>
            <p className="leading-relaxed opacity-95">{results.honestStatusNotice}</p>
          </div>
        </div>
      )}

      {/* 1. Overall Band + All 4 Official Criteria Cards */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#0E1F1E] dark:text-white">
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs text-[#566664] dark:text-slate-300 mt-0.5">{subtitle}</p>
            )}
          </div>
          <span className="text-[11px] font-mono font-semibold text-[#566664] dark:text-slate-400">
            4 Criteria · Equal 25% Weighting
          </span>
        </div>

        {/* Scorecard Grid: Overall + 4 Criteria */}
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          {/* Overall Band Card */}
          <div
            data-testid="speaking-overall-band-card"
            className="p-4 rounded-xl bg-[#0F4C45] text-white flex flex-col justify-between gap-2"
          >
            <div className="text-[11px] font-mono uppercase tracking-wider opacity-85">
              Overall Band
            </div>
            <div>
              <div
                data-testid="speaking-overall-band-value"
                className="text-2xl sm:text-3xl font-mono font-bold tabular-nums"
              >
                {results.overallBand !== null ? results.overallBand.toFixed(1) : 'Unassessed'}
              </div>
              <div className="text-xs opacity-90 mt-1">{results.overallDescriptor}</div>
            </div>
            <div className="text-[11px] opacity-80 border-t border-white/20 pt-2">
              {results.overallBand !== null
                ? 'Calculated from all 4 Speaking criteria.'
                : 'Requires recorded audio & speech across all 4 criteria.'}
            </div>
          </div>

          {/* 4 Official Criteria Cards */}
          {results.criteria.map((c) => (
            <div
              key={c.id}
              data-testid={`speaking-criterion-card-${c.id}`}
              className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex flex-col justify-between gap-2.5"
            >
              <div>
                <div className="text-xs font-bold text-[#0E1F1E] dark:text-white leading-snug">
                  {c.name}
                </div>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span
                    data-testid={`speaking-criterion-band-${c.id}`}
                    className={`text-xl font-mono font-bold tabular-nums ${
                      c.band !== null
                        ? 'text-[#0F4C45] dark:text-[#F4A62A]'
                        : 'text-amber-700 dark:text-amber-300 text-base'
                    }`}
                  >
                    {c.band !== null ? c.band.toFixed(1) : 'Unassessed'}
                  </span>
                  {c.band !== null && (
                    <span className="text-[11px] font-mono text-[#566664] dark:text-slate-400">
                      / 9.0
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5 text-xs leading-relaxed border-t border-[#D3DDDA]/80 dark:border-[#1F8A70]/20 pt-2">
                <p className="text-[#0E1F1E] dark:text-slate-200 font-medium">{c.rationale}</p>
                <p className="text-[11px] text-[#566664] dark:text-slate-400">{c.improvement}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 2. Exact Moments Where You Lost Marks Summary */}
      <div
        data-testid="speaking-mark-loss-summary"
        className="rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
            <AlertCircle className="w-4 h-4" />
            <span>Exact Moments Where You Lost Marks ({results.allMarkLossMoments.length})</span>
          </div>
          <span className="text-[11px] text-[#566664] dark:text-slate-400">
            Quoted directly from your spoken transcript
          </span>
        </div>

        {results.allMarkLossMoments.length === 0 ? (
          <p className="text-xs text-[#566664] dark:text-slate-300 leading-relaxed">
            {results.hasAnySpeech
              ? 'No clear hesitation fillers, repeated words, or grammar slips were flagged in your captured words. Compare your phrasing directly against the Band 8 sample answers below to push lexical nuance higher.'
              : 'No speech transcript was recorded, so no exact mark-loss moments could be quoted.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {results.allMarkLossMoments.map((m) => (
              <div
                key={m.id}
                className={`p-3.5 rounded-xl bg-white dark:bg-[#11201E] border text-xs space-y-2 transition ${
                  activeMomentId === m.id
                    ? 'border-[#0F4C45] ring-1 ring-[#0F4C45]'
                    : 'border-[#D3DDDA] dark:border-[#1F8A70]/30'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded border text-[10px] font-bold ${renderCriterionTagStyle(
                      m.criterion
                    )}`}
                  >
                    {m.criterion}
                  </span>
                  <span className="text-[10px] font-mono text-[#566664] dark:text-slate-400">
                    Part {m.part} · {m.issueLabel}
                  </span>
                </div>

                <div className="p-2 rounded-lg bg-[#FEF6E6] dark:bg-[#0B1514] border border-[#F4A62A]/40 font-medium text-[#0E1F1E] dark:text-slate-100">
                  <span className="text-[10px] font-mono uppercase text-[#9A5B00] dark:text-[#F4A62A] block mb-0.5">
                    Spoken Exact Quote:
                  </span>
                  &ldquo;{m.exactQuote}&rdquo;
                </div>

                <p className="text-[#566664] dark:text-slate-300 leading-relaxed">
                  {m.whyMarksLost}
                </p>

                <div className="text-[11px] font-semibold text-[#0F4C45] dark:text-[#6EE7B7] flex items-start gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>Better option: {m.betterAlternative}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Turn-by-Turn Speech-to-Text Transcript (may contain recognition errors) & Sample Answer Comparison */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#566664] dark:text-slate-400">
            Speech-to-Text Transcript (may contain recognition errors) &amp; Sample Answer Comparison ({results.turnReviews.length}{' '}
            {results.turnReviews.length === 1 ? 'Response' : 'Responses'})
          </h3>
        </div>

        {results.turnReviews.map((turn: SpeakingTurnReviewItem, idx: number) => {
          const segments = buildTranscriptSegments(turn.transcript, turn.markLossMoments);
          return (
            <div
              key={`${turn.questionId}_${idx}`}
              data-testid={`speaking-turn-review-${turn.questionId}`}
              className="rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 sm:p-5 space-y-4"
            >
              {/* Question Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#D3DDDA] dark:border-[#1F8A70]/20 pb-3">
                <div className="space-y-1">
                  <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
                    Part {turn.part} · {turn.topic}
                  </div>
                  <div className="text-sm font-bold text-[#0E1F1E] dark:text-white">
                    {turn.questionText}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#566664] dark:text-slate-400 shrink-0">
                  <span>
                    {formatSpeakingClock(turn.durationSec)} · {turn.wordCount} words
                  </span>
                  {allowRetake && onRetakeTurn && (
                    <button
                      type="button"
                      onClick={() => onRetakeTurn(turn.questionId, turn.part)}
                      className="px-2.5 py-1 rounded-lg bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E] font-sans font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Retake Answer</span>
                    </button>
                  )}
                </div>
              </div>

              {turn.audioUrl && (
                <div className="flex items-center gap-2">
                  <Volume2 className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A] shrink-0" />
                  <audio src={turn.audioUrl} controls className="w-full h-8" />
                </div>
              )}

              {/* Side-by-Side Transcript vs Sample Answer */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Word-for-Word Student Transcript */}
                <div
                  data-testid={`speaking-word-transcript-${turn.questionId}`}
                  className="p-4 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono font-bold uppercase tracking-wider text-[#566664] dark:text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <Quote className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A]" />
                      <span>Speech-to-Text Transcript (may contain recognition errors) (What You Said)</span>
                    </span>
                    {!turn.hasRecordedAudio && (
                      <span className="text-amber-700 dark:text-amber-300">No Audio Recorded</span>
                    )}
                  </div>

                  {turn.transcript ? (
                    <p className="text-xs sm:text-sm leading-relaxed text-[#0E1F1E] dark:text-slate-200">
                      {segments.map((seg, sIdx) =>
                        seg.moment ? (
                          <mark
                            key={seg.moment.id + '_' + sIdx}
                            onClick={() => setActiveMomentId(seg.moment!.id)}
                            title={`${seg.moment.criterion}: ${seg.moment.issueLabel} — Click for details`}
                            className="px-1 py-0.5 mx-0.5 rounded bg-amber-200/80 dark:bg-amber-900/60 text-[#0E1F1E] dark:text-amber-100 underline decoration-rose-600 decoration-wavy underline-offset-2 cursor-pointer"
                          >
                            {seg.text}
                          </mark>
                        ) : (
                          <React.Fragment key={sIdx}>{seg.text}</React.Fragment>
                        )
                      )}
                    </p>
                  ) : turn.audioBytes > 0 ? (
                    <p className="text-xs italic text-[#566664] dark:text-slate-300 leading-relaxed">
                      Microphone audio recorded ({Math.max(1, Math.round(turn.audioBytes / 1024))} KB),
                      though live browser speech-to-text did not capture written words in this browser.
                    </p>
                  ) : (
                    <p className="text-xs italic text-[#566664] dark:text-slate-400">
                      No spoken audio or transcript was recorded for this question.
                    </p>
                  )}

                  {turn.markLossMoments.length > 0 && (
                    <div className="pt-2 border-t border-[#D3DDDA]/70 dark:border-[#1F8A70]/20 text-[11px] text-[#566664] dark:text-slate-400">
                      Highlighted phrases ({turn.markLossMoments.length}) show exact moments where
                      marks were lost.
                    </div>
                  )}
                </div>

                {/* Sample Answer to Compare */}
                <div
                  data-testid={`speaking-sample-answer-${turn.questionId}`}
                  className="p-4 rounded-xl bg-[#EEF3F1] dark:bg-[#162724] border border-[#0F4C45]/30 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
                    <span className="flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Sample Answer to Compare (Band 8.0–8.5)</span>
                    </span>
                  </div>

                  <p className="text-xs sm:text-sm leading-relaxed text-[#0E1F1E] dark:text-slate-100">
                    {turn.sampleAnswer}
                  </p>

                  {turn.sampleKeyPhrases.length > 0 && (
                    <div className="pt-2 border-t border-[#0F4C45]/15 flex flex-wrap gap-1.5">
                      {turn.sampleKeyPhrases.map((phrase) => (
                        <span
                          key={phrase}
                          className="px-2 py-0.5 rounded bg-white dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[11px] font-medium text-[#0F4C45] dark:text-[#F4A62A]"
                        >
                          {phrase}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
