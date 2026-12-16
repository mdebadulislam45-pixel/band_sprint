import React, { useState, useEffect, useMemo } from 'react';
import { Gauge, Volume2, AlertTriangle, CheckCircle2, Sparkles, Flame } from 'lucide-react';
import {
  RealtimeShadowingTelemetry,
  SyllableHeatLevel,
  SyllableHeatmapCell,
  WordPhonemeAnalysis
} from '../../utils/phonemeComparison';
import { SoundWaveIndicator } from '../audio/SoundWaveIndicator';

interface RealtimePhonemePacePanelProps {
  mode: 'live' | 'final';
  telemetry: RealtimeShadowingTelemetry;
  playbackSpeed: number;
  onSpeakWord?: (word: string) => void;
  speakingWord?: string | null;
}

function getPaceMarkerPercent(paceRatio: number): number {
  if (!paceRatio || paceRatio <= 0) return 50;
  const clamped = Math.max(0.4, Math.min(1.6, paceRatio));
  return Math.round(((clamped - 0.4) / 1.2) * 92 + 4);
}

function getSyllableHeatClasses(level: SyllableHeatLevel): {
  tile: string;
  bar: string;
  mismatchBadge: string;
} {
  switch (level) {
    case 'perfect':
      return {
        tile: 'bg-emerald-50/90 dark:bg-emerald-950/45 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100',
        bar: 'bg-emerald-500',
        mismatchBadge: 'text-emerald-800 dark:text-emerald-200'
      };
    case 'mild':
      return {
        tile: 'bg-amber-50/95 dark:bg-amber-950/45 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100',
        bar: 'bg-amber-400',
        mismatchBadge: 'text-amber-900 dark:text-amber-200'
      };
    case 'moderate':
      return {
        tile: 'bg-orange-100/90 dark:bg-orange-950/55 border-orange-400 dark:border-orange-700 text-orange-950 dark:text-orange-100',
        bar: 'bg-orange-500',
        mismatchBadge: 'text-orange-900 dark:text-orange-200'
      };
    case 'critical':
      return {
        tile: 'bg-rose-100/95 dark:bg-rose-950/60 border-rose-400 dark:border-rose-700 text-rose-950 dark:text-rose-100',
        bar: 'bg-rose-600',
        mismatchBadge: 'text-rose-900 dark:text-rose-200'
      };
    default:
      return {
        tile: 'bg-[#EEF3F1]/75 dark:bg-[#0B1514]/80 border-[#D3DDDA] dark:border-[#1E3330] text-[#566664] dark:text-[#96B0AC]',
        bar: 'bg-[#D3DDDA] dark:bg-[#1E3330]',
        mismatchBadge: 'text-[#566664] dark:text-[#96B0AC]'
      };
  }
}

function formatMismatchChip(cell: SyllableHeatmapCell): string | null {
  if (cell.mismatches.length === 0) return null;
  const first = cell.mismatches[0];
  const extraCount = cell.mismatches.length - 1;
  let tag = '';
  if (first.kind === 'substituted') {
    tag = `${first.expected}→${first.heard}`;
  } else if (first.kind === 'missing') {
    tag = `∅${first.expected}`;
  } else {
    tag = `+${first.heard}`;
  }
  return extraCount > 0 ? `${tag} +${extraCount}` : tag;
}

export const RealtimePhonemePacePanel: React.FC<RealtimePhonemePacePanelProps> = ({
  mode,
  telemetry,
  playbackSpeed,
  onSpeakWord,
  speakingWord
}) => {
  const [selectedWordIdx, setSelectedWordIdx] = useState<number | null>(null);
  const [selectedSyllableIdx, setSelectedSyllableIdx] = useState<number | null>(null);
  const [heatmapFilter, setHeatmapFilter] = useState<'all' | 'mismatches'>('all');

  // Auto-select first diverged word & syllable in final review
  useEffect(() => {
    if (mode !== 'final') {
      setSelectedWordIdx(null);
      setSelectedSyllableIdx(null);
      setHeatmapFilter('all');
      return;
    }
    const firstIssueWordIdx = telemetry.wordAnalyses.findIndex(
      (w) =>
        w.alignmentStatus === 'substituted' ||
        w.alignmentStatus === 'near_match' ||
        w.alignmentStatus === 'missing'
    );
    const resolvedWordIdx = firstIssueWordIdx >= 0 ? firstIssueWordIdx : 0;
    setSelectedWordIdx(resolvedWordIdx);

    const targetWord = telemetry.wordAnalyses[resolvedWordIdx];
    const firstIssueSylIdx =
      targetWord?.syllables.findIndex((s) => s.mismatches.length > 0) ?? -1;
    setSelectedSyllableIdx(firstIssueSylIdx >= 0 ? firstIssueSylIdx : 0);
  }, [mode, telemetry.wordAnalyses]);

  const mismatchWordCount = useMemo(
    () =>
      telemetry.wordAnalyses.filter(
        (w) =>
          w.alignmentStatus !== 'pending' &&
          w.syllables.some((s) => s.mismatches.length > 0)
      ).length,
    [telemetry.wordAnalyses]
  );

  const visibleWords = useMemo(() => {
    const indexed = telemetry.wordAnalyses.map((word, idx) => ({ word, idx }));
    if (heatmapFilter === 'mismatches' && mismatchWordCount > 0) {
      return indexed.filter(
        ({ word }) =>
          word.alignmentStatus !== 'pending' &&
          word.syllables.some((s) => s.mismatches.length > 0)
      );
    }
    return indexed;
  }, [telemetry.wordAnalyses, heatmapFilter, mismatchWordCount]);

  const markerLeftPct = getPaceMarkerPercent(telemetry.paceRatio);
  const selectedAnalysis: WordPhonemeAnalysis | undefined =
    selectedWordIdx !== null ? telemetry.wordAnalyses[selectedWordIdx] : undefined;
  const selectedSyllable: SyllableHeatmapCell | undefined =
    selectedAnalysis && selectedSyllableIdx !== null
      ? selectedAnalysis.syllables[selectedSyllableIdx]
      : undefined;

  const paceBadgeClass =
    telemetry.paceStatus === 'on_pace'
      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
      : telemetry.paceStatus === 'too_slow'
      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800'
      : telemetry.paceStatus === 'too_fast'
      ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800'
      : 'bg-[#EEF3F1] dark:bg-[#0B1514] text-[#566664] dark:text-[#96B0AC] border-[#D3DDDA] dark:border-[#1E3330]';

  const paceLabel =
    telemetry.paceStatus === 'on_pace'
      ? 'Ideal Cadence'
      : telemetry.paceStatus === 'too_slow'
      ? 'Too Slow'
      : telemetry.paceStatus === 'too_fast'
      ? 'Too Fast'
      : 'Listening...';

  return (
    <div className="rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] p-3.5 sm:p-4 space-y-3.5">
      {/* Top Row: Live Pace Gauge + Live Phoneme Match Score */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
        {/* Pace Cadence Meter */}
        <div className="md:col-span-7 p-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#0E1F1E] dark:text-[#EEF3F1] flex items-center gap-1.5">
              <Gauge className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
              <span>{mode === 'live' ? 'Real-Time Pace Monitor' : 'Pace & Cadence Match'}</span>
            </span>

            <div className="flex items-center gap-2 font-mono tabular-nums">
              <span className="font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                {telemetry.liveWpm > 0 ? `${telemetry.liveWpm} WPM` : '— WPM'}
              </span>
              <span className="text-[#566664] dark:text-[#96B0AC]">
                (Target {telemetry.targetWpm} @ {playbackSpeed}×)
              </span>
              <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${paceBadgeClass}`}>
                {paceLabel}
              </span>
            </div>
          </div>

          {/* 3-Zone Cadence Track */}
          <div className="relative h-3 rounded-md overflow-hidden flex border border-[#D3DDDA] dark:border-[#1E3330]">
            <div className="w-[27%] bg-amber-200/75 dark:bg-amber-900/40" title="Slow zone (< 72% target pace)" />
            <div className="w-[44%] bg-emerald-200/85 dark:bg-emerald-900/45" title="Ideal cadence zone" />
            <div className="w-[29%] bg-rose-200/80 dark:bg-rose-900/40" title="Fast / rushed zone (> 124% target pace)" />
            <div
              className="absolute top-0 bottom-0 -translate-x-1/2 w-2 rounded-xs bg-[#0E1F1E] dark:bg-[#F4A62A] shadow-xs transition-[left] duration-150"
              style={{ left: `${markerLeftPct}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-[#566664] dark:text-[#96B0AC]">
            <span>{telemetry.paceGuidance}</span>
            {telemetry.syllableRatePerSec > 0 && (
              <span className="font-mono shrink-0 ml-2 tabular-nums">
                {telemetry.syllableRatePerSec} syl/s
              </span>
            )}
          </div>
        </div>

        {/* Live Phoneme Accuracy Summary */}
        <div className="md:col-span-5 p-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] flex items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#566664] dark:text-[#96B0AC]">
              {mode === 'live' ? 'Live Phoneme Match' : 'Phoneme Sequence Match'}
            </div>
            <div className="flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl font-bold font-mono text-[#0F4C45] dark:text-[#F4A62A]">
                {telemetry.totalEvaluatedPhonemes > 0 ? `${telemetry.phonemeAccuracyPct}%` : '—'}
              </span>
              <span className="text-xs font-mono text-[#566664] dark:text-[#96B0AC]">
                {telemetry.matchedPhonemes}/{telemetry.totalEvaluatedPhonemes || 0} phonemes
              </span>
            </div>
            <div className="text-[11px] text-[#566664] dark:text-[#96B0AC]">
              {telemetry.coveredWordCount}/{telemetry.targetWordCount} words · STT IPA check
            </div>
          </div>

          <div className="text-right font-mono tabular-nums shrink-0">
            <div className="text-[10px] uppercase text-[#566664] dark:text-[#96B0AC]">Pace Delta</div>
            <div
              className={`text-sm font-bold ${
                telemetry.liveWpm === 0
                  ? 'text-[#566664] dark:text-[#96B0AC]'
                  : Math.abs(telemetry.paceDeltaWpm) <= 22
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {telemetry.liveWpm === 0
                ? '0 WPM'
                : `${telemetry.paceDeltaWpm > 0 ? '+' : ''}${telemetry.paceDeltaWpm} WPM`}
            </div>
          </div>
        </div>
      </div>

      {/* Color-Coded Syllable Phonetic Heatmap */}
      <div className="p-3 sm:p-3.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
            <Flame className="w-4 h-4 text-[#F4A62A]" />
            <span>
              {mode === 'live'
                ? 'Live Syllable Phonetic Heatmap'
                : 'Syllable Phonetic Mismatch Heatmap (Tap any syllable)'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Compact Color Heat Scale Legend */}
            <div className="flex items-center gap-2 text-[10px] font-mono text-[#566664] dark:text-[#96B0AC]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
                <span>100%</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block" />
                <span>70–99%</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-orange-500 inline-block" />
                <span>40–69%</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-xs bg-rose-600 inline-block" />
                <span>&lt;40%</span>
              </span>
            </div>

            {mismatchWordCount > 0 && (
              <div className="inline-flex items-center p-0.5 rounded-md bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setHeatmapFilter('all')}
                  className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                    heatmapFilter === 'all'
                      ? 'bg-[#0F4C45] text-white'
                      : 'text-[#566664] dark:text-[#96B0AC]'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setHeatmapFilter('mismatches')}
                  className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                    heatmapFilter === 'mismatches'
                      ? 'bg-rose-600 text-white'
                      : 'text-rose-700 dark:text-rose-300'
                  }`}
                >
                  Mismatches ({mismatchWordCount})
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Word-Grouped Syllable Heat Tiles */}
        <div className="flex flex-wrap items-start gap-x-2.5 gap-y-2.5">
          {visibleWords.map(({ word, idx: wordIdx }) => {
            const isWordSelected = selectedWordIdx === wordIdx;
            return (
              <div
                key={`${wordIdx}-${word.targetWord}`}
                className={`inline-flex flex-col gap-0.5 p-1 rounded-lg border transition-colors ${
                  isWordSelected
                    ? 'bg-white dark:bg-[#11201E] border-[#0F4C45] dark:border-[#F4A62A]'
                    : 'bg-white/60 dark:bg-[#11201E]/60 border-[#D3DDDA]/80 dark:border-[#1E3330]'
                }`}
              >
                <div className="flex items-stretch gap-0.5">
                  {word.syllables.map((syl, sylIdx) => {
                    const palette = getSyllableHeatClasses(syl.heatLevel);
                    const mismatchTag = formatMismatchChip(syl);
                    const isSylSelected = isWordSelected && selectedSyllableIdx === sylIdx;

                    return (
                      <button
                        key={`${wordIdx}-${sylIdx}-${syl.label}`}
                        type="button"
                        onClick={() => {
                          setSelectedWordIdx(wordIdx);
                          setSelectedSyllableIdx(sylIdx);
                        }}
                        title={
                          syl.heatLevel === 'pending'
                            ? `Upcoming syllable "${syl.label}" (${syl.expectedIpa})`
                            : mismatchTag
                            ? `Syllable "${syl.label}": Expected ${syl.expectedIpa}, heard ${syl.heardIpa || 'dropped'} (${mismatchTag})`
                            : `Syllable "${syl.label}": 100% phoneme match (${syl.expectedIpa})`
                        }
                        className={`relative min-w-[44px] px-2 py-1.5 rounded-md border text-center transition-colors cursor-pointer flex flex-col justify-between gap-0.5 ${
                          palette.tile
                        } ${isSylSelected ? 'ring-2 ring-[#0F4C45] dark:ring-[#F4A62A]' : ''}`}
                      >
                        <div className="text-xs font-bold leading-none">{syl.label}</div>
                        <div className="text-[10px] font-mono opacity-80 leading-none">
                          {syl.expectedIpa || '—'}
                        </div>
                        {mismatchTag ? (
                          <div
                            className={`text-[10px] font-mono font-bold leading-none pt-0.5 ${palette.mismatchBadge}`}
                          >
                            {mismatchTag}
                          </div>
                        ) : syl.heatLevel !== 'pending' ? (
                          <div className="text-[9px] font-mono opacity-75 leading-none pt-0.5">
                            100%
                          </div>
                        ) : null}

                        {/* Bottom Heat Intensity Strip */}
                        <span
                          className={`mt-1 h-1 w-full rounded-xs ${palette.bar}`}
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>

                {/* Heard word caption underneath substituted words */}
                {word.spokenWord && word.alignmentStatus === 'substituted' && (
                  <div className="px-1 text-[10px] font-mono text-rose-700 dark:text-rose-300 truncate max-w-[160px]">
                    heard: &ldquo;{word.spokenWord}&rdquo;
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected Word & Syllable Phoneme-by-Phoneme Comparison Drawer */}
      {selectedAnalysis && selectedAnalysis.alignmentStatus !== 'pending' && (
        <div className="p-3.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                {selectedSyllable && selectedAnalysis.syllables.length > 1
                  ? `Syllable "${selectedSyllable.label}" in "${selectedAnalysis.targetWord}"`
                  : `Phonemes for "${selectedAnalysis.targetWord}"`}
              </span>
              <span className="font-mono text-[#0F4C45] dark:text-[#F4A62A] bg-white dark:bg-[#11201E] px-2 py-0.5 rounded border border-[#D3DDDA] dark:border-[#1E3330]">
                Target {selectedSyllable?.expectedIpa || selectedAnalysis.expectedIpa}
              </span>
              <span className="font-mono text-[#566664] dark:text-[#96B0AC]">
                Heard:{' '}
                <strong className="text-[#0E1F1E] dark:text-[#EEF3F1]">
                  {selectedSyllable && selectedAnalysis.syllables.length > 1
                    ? selectedSyllable.heardIpa || 'Dropped'
                    : selectedAnalysis.spokenWord
                    ? `${selectedAnalysis.spokenWord} (${selectedAnalysis.spokenIpa || '—'})`
                    : 'Not captured'}
                </strong>
              </span>
            </div>

            {onSpeakWord && (
              <button
                type="button"
                onClick={() => onSpeakWord(selectedAnalysis.targetWord)}
                className="min-h-[34px] px-3 py-1 rounded-lg bg-[#0F4C45] hover:bg-[#145E55] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Hear Word (0.75×)</span>
                {speakingWord === selectedAnalysis.targetWord && (
                  <SoundWaveIndicator active={true} size="sm" tone="light" />
                )}
              </button>
            )}
          </div>

          {/* Per-Phoneme Side-by-Side Alignment Cells (grouped by selected syllable or full word) */}
          <div className="flex flex-wrap gap-1.5">
            {(selectedSyllable?.phonemes.length
              ? selectedSyllable.phonemes
              : selectedAnalysis.phonemes
            ).map((unit, pIdx) => {
              const cellStyle =
                unit.status === 'match'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : unit.status === 'substituted'
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200';

              return (
                <div
                  key={pIdx}
                  className={`px-2.5 py-1 rounded-md border font-mono text-center min-w-[44px] ${cellStyle}`}
                  title={
                    unit.status === 'match'
                      ? `Phoneme /${unit.expected}/ matched`
                      : unit.status === 'substituted'
                      ? `Expected /${unit.expected}/, heard /${unit.heard}/`
                      : unit.status === 'missing'
                      ? `Dropped phoneme /${unit.expected}/`
                      : `Extra phoneme /${unit.heard}/`
                  }
                >
                  <div className="text-xs font-bold">/{unit.expected || '∅'}/</div>
                  <div className="text-[10px] opacity-90">
                    {unit.status === 'match'
                      ? '✓ match'
                      : unit.heard
                      ? `→ /${unit.heard}/`
                      : 'dropped'}
                  </div>
                </div>
              );
            })}
          </div>

          {selectedAnalysis.contrastNote ? (
            <div className="text-xs text-[#354745] dark:text-[#C5D6D3] flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-[#9A5B06] dark:text-[#F4A62A] shrink-0 mt-0.5" />
              <span>{selectedAnalysis.contrastNote}</span>
            </div>
          ) : (
            selectedAnalysis.alignmentStatus === 'matched' && (
              <div className="text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>Lexical phoneme sequence aligned cleanly with the target model.</span>
              </div>
            )
          )}
        </div>
      )}

      {/* Sound Substitution Hotspots */}
      {telemetry.hotspots.length > 0 && (
        <div className="p-3 rounded-xl bg-[#FEF6E6]/70 dark:bg-[#231D10]/60 border border-[#F4A62A]/40 space-y-2">
          <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#9A5B06] dark:text-[#F4A62A] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Detected Phoneme Focus Areas</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {telemetry.hotspots.map((spot, idx) => (
              <div
                key={`${spot.word}-${idx}`}
                className="p-2.5 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                    {spot.word}{' '}
                    <span className="font-mono text-[#566664] dark:text-[#96B0AC]">
                      ({spot.expectedIpa})
                    </span>
                  </span>
                  <span className="font-mono text-[11px] font-bold text-[#9A5B06] dark:text-[#F4A62A]">
                    /{spot.expectedPhoneme}/ → /{spot.heardPhoneme}/
                  </span>
                </div>
                <p className="text-[11px] text-[#354745] dark:text-[#C5D6D3] leading-snug">{spot.tip}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
