import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  RotateCcw,
  Volume2,
  XCircle,
} from 'lucide-react';
import { CONTEXTUAL_SENTENCE_DICTATION } from '../../data/dictationAndConfusionData';
import {
  computeSpellingCharDiff,
  summarizeSpellingDiff,
} from '../../utils/spellingDiff';
import { isSpellingAnswerMatch } from '../../data/ieltsSpellingData';
import { speakBritish } from '../../utils/britishVoice';
import { soundManager } from '../../utils/audioEffects';
import { recordSm2Review } from '../../utils/sm2Scheduler';

interface SentenceDictationReplayPanelProps {
  onShowToast?: (msg: string) => void;
}

export const SentenceDictationReplayPanel: React.FC<SentenceDictationReplayPanelProps> = ({
  onShowToast,
}) => {
  const [idx, setIdx] = useState(0);
  const [mode, setMode] = useState<'word' | 'sentence'>('word');
  const [input, setInput] = useState('');
  const [checked, setChecked] = useState<boolean | null>(null);

  const item = CONTEXTUAL_SENTENCE_DICTATION[idx % CONTEXTUAL_SENTENCE_DICTATION.length];
  const expectedText = mode === 'word' ? item.targetWord : item.sentence;

  const maskedSentence = useMemo(() => {
    const escaped = item.targetWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return item.sentence.replace(new RegExp(escaped, 'i'), '__________');
  }, [item]);

  const diffTokens = useMemo(() => {
    if (checked !== false || !input.trim()) return [];
    return computeSpellingCharDiff(input, expectedText);
  }, [checked, input, expectedText]);

  const diffSummary = useMemo(() => summarizeSpellingDiff(diffTokens), [diffTokens]);

  const handleCheck = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    const isOk =
      mode === 'word'
        ? isSpellingAnswerMatch(input, item.targetWord)
        : input.trim().toLowerCase().replace(/[.,!?]/g, '') ===
          item.sentence.trim().toLowerCase().replace(/[.,!?]/g, '');

    setChecked(isOk);
    recordSm2Review({
      id: item.id,
      kind: 'spelling',
      label: item.targetWord,
      hint: item.meaningBn,
      isCorrect: isOk,
    });
    if (isOk) {
      soundManager.playSuccess();
      onShowToast?.(`Exact match on "${item.targetWord}"!`);
    } else {
      soundManager.playBeep(340, 0.08);
      onShowToast?.('Replay the highlighted mistake at slow speed.');
    }
  };

  return (
    <section
      data-testid="sentence-dictation-replay"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#D3DDDA]/70 dark:border-[#1F8A70]/25">
        <div className="space-y-0.5">
          <div className="text-xs font-mono font-bold text-[#0F4C45] dark:text-[#6EE7B7]">
            Contextual Sentence Dictation &amp; Error Replay
          </div>
          <h3 className="text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-white">
            {item.sectionTag} · {item.meaningBn}
          </h3>
        </div>

        <div className="inline-flex rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] p-0.5 border border-[#D3DDDA] dark:border-[#1F8A70]/25">
          {(['word', 'sentence'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setInput('');
                setChecked(null);
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition ${
                mode === m
                  ? 'bg-[#0F4C45] text-white'
                  : 'text-[#566664] dark:text-slate-300'
              }`}
            >
              {m === 'word' ? 'Missing Word' : 'Full Sentence'}
            </button>
          ))}
        </div>
      </div>

      <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 text-center space-y-3">
        <p className="text-sm sm:text-base font-medium text-[#0E1F1E] dark:text-slate-100 leading-relaxed">
          {checked !== null ? item.sentence : mode === 'word' ? maskedSentence : 'Listen carefully and type the complete sentence you hear.'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => speakBritish(item.sentence, { rate: 0.92 })}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F4C45] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Volume2 className="w-4 h-4 text-[#F4A62A]" />
            <span>Play Sentence (1.0x)</span>
          </button>
          <button
            type="button"
            onClick={() => speakBritish(item.sentence, { rate: 0.7 })}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold text-[#0E1F1E] dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>Slow Replay (0.7x)</span>
          </button>
        </div>
      </div>

      <form onSubmit={handleCheck} className="space-y-3">
        <input
          type="text"
          value={input}
          disabled={checked !== null}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            mode === 'word'
              ? 'Type the missing target word...'
              : 'Type the complete sentence...'
          }
          className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border-2 border-[#D3DDDA] dark:border-[#1F8A70]/35 focus:border-[#0F4C45] font-mono text-sm sm:text-base font-semibold text-[#0E1F1E] dark:text-white focus:outline-none"
        />

        {checked === null ? (
          <button
            type="submit"
            disabled={!input.trim()}
            className="w-full min-h-[44px] rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-sm font-bold cursor-pointer disabled:opacity-45 transition"
          >
            Check Dictation
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setChecked(null);
              setInput('');
              setIdx((prev) => (prev + 1) % CONTEXTUAL_SENTENCE_DICTATION.length);
            }}
            className="w-full min-h-[44px] rounded-xl bg-[#F4A62A] hover:bg-[#e1961f] text-[#0E1F1E] text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
          >
            <span>Next Sentence</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
      </form>

      {checked !== null && (
        <div
          className={`p-4 rounded-xl border space-y-2.5 text-xs ${
            checked
              ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800/60'
              : 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/60'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-[#0E1F1E] dark:text-white">
              {checked ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <XCircle className="w-4 h-4 text-amber-600 shrink-0" />
              )}
              <span>
                Syllable Stress:{' '}
                <span className="font-mono text-[#0F4C45] dark:text-[#6EE7B7]">
                  {item.syllables}
                </span>
              </span>
            </div>

            <button
              type="button"
              onClick={() => speakBritish(item.targetWord, { rate: 0.68 })}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 font-semibold text-[#0F4C45] dark:text-[#6EE7B7] inline-flex items-center gap-1 cursor-pointer"
            >
              <Volume2 className="w-3 h-3" />
              <span>Replay Target Word</span>
            </button>
          </div>

          {!checked && diffTokens.length > 0 && mode === 'word' && (
            <div className="space-y-1.5 pt-1">
              <div className="font-mono text-[11px] text-[#566664] dark:text-slate-300 tabular-nums">
                Mismatch: {diffSummary.missing} missing · {diffSummary.extra} extra · {diffSummary.wrong} wrong
              </div>
              <div className="flex flex-wrap gap-1 font-mono text-sm font-bold">
                {diffTokens.map((tok, i) => (
                  <span
                    key={i}
                    className={`px-1.5 py-0.5 rounded border ${
                      tok.kind === 'match'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                        : tok.kind === 'missing'
                        ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-400 text-amber-900 dark:text-[#F4A62A] border-dashed'
                        : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 text-rose-800 dark:text-rose-300'
                    }`}
                  >
                    {tok.char}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
