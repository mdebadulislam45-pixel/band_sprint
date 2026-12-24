import { shuffleOptionsWithKeys } from '../../utils/optionShuffle';
import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Ear,
  Volume2,
  XCircle,
} from 'lucide-react';
import { PHONETIC_CONFUSION_PAIRS } from '../../data/dictationAndConfusionData';
import { speakBritish } from '../../utils/britishVoice';
import { soundManager } from '../../utils/audioEffects';
import { recordSm2Review } from '../../utils/sm2Scheduler';

interface PhoneticConfusionDrillPanelProps {
  onShowToast?: (msg: string) => void;
}

export const PhoneticConfusionDrillPanel: React.FC<PhoneticConfusionDrillPanelProps> = ({
  onShowToast,
}) => {
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState({ correct: 0, total: 0 });

  const item = PHONETIC_CONFUSION_PAIRS[idx % PHONETIC_CONFUSION_PAIRS.length];

  // Deterministic order per pair so SSR matches hydration cleanly
  const options = useMemo(() => {
    return idx % 2 === 0 ? [item.target, item.confusable] : [item.confusable, item.target];
  }, [idx, item]);

  const handleSelect = (choice: string) => {
    if (picked !== null) return;
    setPicked(choice);
    const isOk = choice === item.target;
    setScore((prev) => ({ correct: prev.correct + (isOk ? 1 : 0), total: prev.total + 1 }));
    recordSm2Review({
      id: item.id,
      kind: 'confusion',
      label: `${item.target} vs ${item.confusable}`,
      hint: item.tipBn,
      isCorrect: isOk,
    });
    if (isOk) {
      soundManager.playSuccess();
      onShowToast?.(`Spot-on! "${item.target}" fits the context.`);
    } else {
      soundManager.playBeep(340, 0.08);
      onShowToast?.(`Watch the trap: "${item.target}" vs "${item.confusable}".`);
    }
  };

  return (
    <section
      data-testid="phonetic-confusion-drill"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#D3DDDA]/70 dark:border-[#1F8A70]/25">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-xs font-mono font-bold text-[#0F4C45] dark:text-[#6EE7B7]">
            <Ear className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>Phonetic Confusion Drill · Sound-Alike Traps</span>
          </div>
          <h3 className="text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-white">
            Pair {idx + 1} of {PHONETIC_CONFUSION_PAIRS.length} — Choose by Audio &amp; Context
          </h3>
        </div>

        <div className="text-xs font-mono text-[#566664] dark:text-slate-300 tabular-nums">
          Score <strong className="text-[#0E1F1E] dark:text-white">{score.correct}/{score.total}</strong>
        </div>
      </div>

      <div className="p-4 sm:p-5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 space-y-4 text-center">
        <p className="text-base sm:text-lg font-semibold text-[#0E1F1E] dark:text-white leading-relaxed">
          “{picked ? item.fullSentence : item.sentenceWithBlank}”
        </p>

        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={() => speakBritish(item.fullSentence, { rate: 0.9 })}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F4C45] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Volume2 className="w-4 h-4 text-[#F4A62A]" />
            <span>Listen to Sentence (UK)</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 max-w-md mx-auto">
          {shuffleOptionsWithKeys(options, `phonetic-${item.target}`).map((s) => { const opt = s.original;
            const isTarget = opt === item.target;
            const isSelected = picked === opt;
            let cls =
              'bg-white dark:bg-[#11201E] border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0E1F1E] dark:text-white hover:border-[#0F4C45]';
            if (picked !== null) {
              if (isTarget) {
                cls =
                  'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200';
              } else if (isSelected) {
                cls =
                  'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-800 dark:text-rose-200';
              } else {
                cls = 'opacity-55 border-[#D3DDDA] dark:border-[#1F8A70]/20';
              }
            }
            return (
              <button
                key={opt}
                type="button"
                disabled={picked !== null}
                onClick={() => handleSelect(opt)}
                className={`min-h-[48px] px-4 py-2.5 rounded-xl border-2 font-mono text-base font-bold cursor-pointer transition ${cls}`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      </div>

      {picked !== null && (
        <div className="p-4 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-2 text-xs">
          <div className="flex items-center gap-2 font-bold text-[#0E1F1E] dark:text-white">
            {picked === item.target ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <span>{item.tipEn}</span>
          </div>
          <p className="text-[#566664] dark:text-slate-300">{item.tipBn}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 font-mono">
            <div className="p-2 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA]/60 dark:border-[#1F8A70]/20">
              <strong className="text-[#0F4C45] dark:text-[#6EE7B7]">{item.target}</strong> — {item.meaningTargetBn}
            </div>
            <div className="p-2 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA]/60 dark:border-[#1F8A70]/20">
              <strong className="text-amber-700 dark:text-[#F4A62A]">{item.confusable}</strong> — {item.meaningConfusableBn}
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => {
                setPicked(null);
                setIdx((prev) => (prev + 1) % PHONETIC_CONFUSION_PAIRS.length);
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F4A62A] hover:bg-[#e1961f] text-[#0E1F1E] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Next Pair</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
