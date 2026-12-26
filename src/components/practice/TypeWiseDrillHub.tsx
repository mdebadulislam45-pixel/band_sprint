import { shuffleOptionsWithKeys } from '../../utils/optionShuffle';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Crosshair,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  TYPE_WISE_DRILL_QUESTIONS,
  TYPE_WISE_META,
} from '../../data/typeWiseDrillsData';
import {
  DrillQuestionTypeId,
  loadTypeWiseStats,
  recordTypeWiseAttempt,
  summarizeTypeWiseStats,
  TYPE_WISE_STATS_EVENT,
  TypeWiseStatEntry,
} from '../../utils/typeWiseStatsStore';
import { soundManager } from '../../utils/audioEffects';
import { speakBritish } from '../../utils/britishVoice';
import {
  CDContrastTheme,
  CDExamToolkitBar,
  CDTextScale,
  getCDTextScaleClass,
  getCDThemeClasses,
} from '../cdielts/CDExamToolkitBar';

interface TypeWiseDrillHubProps {
  onShowToast?: (msg: string) => void;
}

export const TypeWiseDrillHub: React.FC<TypeWiseDrillHubProps> = ({ onShowToast }) => {
  const [selectedType, setSelectedType] = useState<DrillQuestionTypeId | 'all'>('all');
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<string>('');
  const [typed, setTyped] = useState<string>('');
  const [submitted, setSubmitted] = useState<boolean | null>(null);
  const [stats, setStats] = useState<Partial<Record<DrillQuestionTypeId, TypeWiseStatEntry>>>({});
  const [theme, setTheme] = useState<CDContrastTheme>('standard');
  const [textScale, setTextScale] = useState<CDTextScale>('base');
  const [notes, setNotes] = useState<string>('');
  const startedAtRef = useRef<number>(Date.now());

  useEffect(() => {
    const sync = () => setStats(loadTypeWiseStats());
    sync();
    window.addEventListener(TYPE_WISE_STATS_EVENT, sync);
    return () => window.removeEventListener(TYPE_WISE_STATS_EVENT, sync);
  }, []);

  const filteredQuestions = useMemo(() => {
    if (selectedType === 'all') return TYPE_WISE_DRILL_QUESTIONS;
    return TYPE_WISE_DRILL_QUESTIONS.filter((q) => q.typeId === selectedType);
  }, [selectedType]);

  const currentQ = filteredQuestions[idx % Math.max(1, filteredQuestions.length)];
  const currentMeta = useMemo(
    () => TYPE_WISE_META.find((m) => m.id === currentQ?.typeId),
    [currentQ?.typeId]
  );

  const summary = useMemo(() => summarizeTypeWiseStats(stats), [stats]);
  const weakestMeta = useMemo(
    () => TYPE_WISE_META.find((m) => m.id === summary.weakestType),
    [summary.weakestType]
  );

  const palette = getCDThemeClasses(theme);
  const scaleClass = getCDTextScaleClass(textScale);

  const evaluate = (rawAnswer: string) => {
    if (!currentQ || submitted !== null) return;
    const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
    const validAnswers = [currentQ.answer, ...(currentQ.acceptVariants || [])].map(norm);
    const ok = validAnswers.includes(norm(rawAnswer));
    const elapsedSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));

    recordTypeWiseAttempt({
      typeId: currentQ.typeId,
      isCorrect: ok,
      elapsedSeconds: elapsedSec,
    });
    setStats(loadTypeWiseStats());
    setSubmitted(ok);

    if (ok) {
      soundManager.playSuccess();
      onShowToast?.(`Accurate! ${currentMeta?.shortLabel || 'Drill'} updated.`);
    } else {
      soundManager.playBeep(330, 0.08);
    }
  };

  const handleNext = () => {
    setIdx((prev) => (prev + 1) % Math.max(1, filteredQuestions.length));
    setPicked('');
    setTyped('');
    setSubmitted(null);
    startedAtRef.current = Date.now();
  };

  return (
    <div data-testid="type-wise-drill-hub" className={`space-y-4 rounded-2xl p-4 sm:p-5 border ${palette.surface} ${palette.border}`}>
      {/* Header & Lifetime Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-current/15">
        <div className="space-y-0.5">
          <div className="text-[11px] font-mono uppercase tracking-wider font-semibold text-[#0F4C45] dark:text-[#F4A62A] inline-flex items-center gap-1.5">
            <Crosshair className="w-3.5 h-3.5" />
            <span>Type-Wise Question Mastery · Lifetime Accuracy Matrix</span>
          </div>
          <h2 className="font-display text-lg sm:text-xl font-bold">
            Drill by Exact IELTS Question Type
          </h2>
        </div>

        <div className={`text-xs font-mono tabular-nums flex flex-wrap items-center gap-3 ${palette.muted}`}>
          <span>Attempts {summary.totalAttempts}</span>
          <span aria-hidden="true">·</span>
          <span>Accuracy {summary.overallAccuracy}%</span>
          {weakestMeta && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-700 dark:text-[#F4A62A] font-bold">
                Focus: {weakestMeta.shortLabel}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Type Matrix Pills (Interactive Filters + Live %) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <button
          type="button"
          onClick={() => {
            setSelectedType('all');
            setIdx(0);
            setSubmitted(null);
            setPicked('');
            setTyped('');
          }}
          className={`p-2.5 rounded-xl border text-left text-xs cursor-pointer transition ${
            selectedType === 'all'
              ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
              : `${palette.panel}`
          }`}
        >
          <div className="font-bold">All Types</div>
          <div className="font-mono text-[11px] opacity-80 tabular-nums">
            {TYPE_WISE_DRILL_QUESTIONS.length} drills
          </div>
        </button>

        {TYPE_WISE_META.map((m) => {
          const entry = stats[m.id];
          const acc = entry && entry.attempts > 0 ? Math.round((entry.correct / entry.attempts) * 100) : null;
          const active = selectedType === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setSelectedType(m.id);
                setIdx(0);
                setSubmitted(null);
                setPicked('');
                setTyped('');
                startedAtRef.current = Date.now();
              }}
              className={`p-2.5 rounded-xl border text-left text-xs cursor-pointer transition ${
                active
                  ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                  : `${palette.panel}`
              }`}
            >
              <div className="font-bold truncate">{m.shortLabel}</div>
              <div className="font-mono text-[11px] opacity-80 tabular-nums">
                {m.skill} · {acc !== null ? `${acc}%` : 'New'}
              </div>
            </button>
          );
        })}
      </div>

      {/* Accessibility Bar */}
      <CDExamToolkitBar
        theme={theme}
        onThemeChange={setTheme}
        textScale={textScale}
        onTextScaleChange={setTextScale}
        notes={notes}
        onNotesChange={setNotes}
      />

      {/* Active Drill Card */}
      {currentQ && currentMeta && (
        <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${palette.panel}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className={`font-mono tabular-nums ${palette.muted}`}>
              {currentMeta.label} · {currentMeta.skill} · {(idx % filteredQuestions.length) + 1}/{filteredQuestions.length}
            </div>
            {currentQ.skill === 'Listening' && (
              <button
                type="button"
                onClick={() => speakBritish(currentQ.contextPassage, { rate: 0.94 })}
                className="min-h-[36px] px-3 py-1 rounded-lg bg-[#0F4C45] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5 text-[#F4A62A]" />
                <span>Play Audio Script</span>
              </button>
            )}
          </div>

          <div className="space-y-1">
            <h3 className="font-display text-base font-bold">{currentQ.title}</h3>
            <p className={`${scaleClass} opacity-90`}>{currentQ.contextPassage}</p>
          </div>

          <div className={`pt-3 border-t border-current/15 space-y-3`}>
            <div className="text-sm font-bold">{currentQ.prompt}</div>

            {currentQ.options ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {shuffleOptionsWithKeys(currentQ.options, currentQ.id ?? currentQ.prompt).map((shuffled) => { const opt = shuffled.original; const displayOpt = shuffled.display;
                  const isCorrect = opt === currentQ.answer;
                  const isSelected = picked === opt;
                  let cls = `${palette.panel} hover:border-[#0F4C45]`;
                  if (submitted !== null) {
                    if (isCorrect) cls = 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200';
                    else if (isSelected) cls = 'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-800 dark:text-rose-200';
                  }
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={submitted !== null}
                      onClick={() => {
                        setPicked(opt);
                        evaluate(opt);
                      }}
                      className={`min-h-[44px] px-3.5 py-2.5 rounded-xl border-2 text-left text-xs sm:text-sm font-semibold cursor-pointer transition ${cls}`}
                    >
                      {displayOpt}
                    </button>
                  );
                })}
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (submitted !== null) handleNext();
                  else if (typed.trim()) evaluate(typed);
                }}
                className="flex flex-wrap gap-2"
              >
                <input
                  type="text"
                  disabled={submitted !== null}
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  placeholder="Type your exact answer..."
                  className={`flex-1 min-w-0 sm:min-w-[200px] min-h-[44px] px-3.5 rounded-xl border-2 font-mono text-sm font-bold ${palette.input}`}
                />
                {submitted === null && (
                  <button
                    type="submit"
                    disabled={!typed.trim()}
                    className="min-h-[44px] px-5 rounded-xl bg-[#0F4C45] text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                  >
                    Check Answer
                  </button>
                )}
              </form>
            )}
          </div>

          {submitted !== null && (
            <div
              className={`p-4 rounded-xl border space-y-2 text-xs ${
                submitted
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-700'
                  : 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-300 dark:border-amber-700'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm">
                {submitted ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <XCircle className="w-4 h-4 text-amber-600" />
                )}
                <span>Answer: {currentQ.answer}</span>
              </div>
              <p className="text-[#0E1F1E] dark:text-slate-200">{currentQ.explanationEn}</p>
              <p className="text-[#0F4C45] dark:text-[#6EE7B7] font-medium">
                {currentQ.explanationBn}
              </p>
              <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] opacity-80">Strategy: {currentMeta.tipBn}</span>
                <button
                  type="button"
                  onClick={handleNext}
                  className="min-h-[38px] px-4 rounded-xl bg-[#F4A62A] text-[#0E1F1E] text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>Next Drill</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
