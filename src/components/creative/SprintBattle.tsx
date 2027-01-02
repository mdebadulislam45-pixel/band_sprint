import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Flame, Loader2, Play, RotateCcw, Trophy, Volume2, X } from 'lucide-react';
import {
  battleStreakFire,
  mergeBattleBest,
  scoreBattle,
  REWARD_AMBER,
  type BattlePool
} from '../../utils/creativeBundle';
import { getUserScopedKey } from '../../utils/userStorage';
import { useLexicalVoice } from '../vocab/useLexicalVoice';
import { BarnabyReaction } from './BarnabyReaction';
import { CARD_CLASS, usePrefersReducedMotion } from './shared';

export interface SprintBattleProps {
  /** Pool preselected on mount; student can still switch before starting. */
  initialPool?: BattlePool;
  /** Battle length in seconds (default 60). */
  durationSec?: number;
  className?: string;
}

interface BattleQuestion {
  prompt: string;
  promptHint?: string;
  options: string[];
  answer: string;
  /** Text for the optional Hear button (word/example — never the answer spelled out for spelling). */
  speakText?: string;
  explain?: string;
}

const POOLS: { id: BattlePool; label: string; bangla: string }[] = [
  { id: 'synonyms', label: 'Synonyms', bangla: 'সমার্থক শব্দ' },
  { id: 'sentences', label: 'Sentences', bangla: 'বাক্যের গঠন' },
  { id: 'spelling', label: 'Spelling', bangla: 'বানান' }
];

const BEST_KEY_BASE = 'bandsprint_sprint_battle_best_v1';

function shuffle<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
const sample = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];

/** Plausible misspellings when the bank's authored error is not enough. */
function mutateWord(word: string): string[] {
  const out = new Set<string>();
  const lower = word.toLowerCase();
  const dbl = lower.match(/(.)\1/);
  if (dbl && dbl.index !== undefined) out.add(lower.slice(0, dbl.index) + lower.slice(dbl.index + 1));
  if (/ie/.test(lower)) out.add(lower.replace('ie', 'ei'));
  if (/ei/.test(lower)) out.add(lower.replace('ei', 'ie'));
  if (/er$/.test(lower)) out.add(lower.replace(/er$/, 're'));
  if (/re$/.test(lower)) out.add(lower.replace(/re$/, 'er'));
  if (/tion$/.test(lower)) out.add(lower.replace(/tion$/, 'sion'));
  if (/able$/.test(lower)) out.add(lower.replace(/able$/, 'ible'));
  if (/ible$/.test(lower)) out.add(lower.replace(/ible$/, 'able'));
  const vowel = lower.search(/[aeiou]/);
  if (vowel > 0) out.add(lower.slice(0, vowel) + lower.slice(vowel + 1));
  if (lower.length > 4) out.add(lower.slice(0, -2) + lower.slice(-1) + lower.slice(-2, -1));
  out.delete(lower);
  return [...out];
}

async function buildQuestions(pool: BattlePool, count = 40): Promise<BattleQuestion[]> {
  if (pool === 'synonyms') {
    const { IELTS_SYNONYM_GROUPS } = await import('../../data/synonymBank');
    return shuffle(IELTS_SYNONYM_GROUPS)
      .slice(0, count)
      .map((g) => {
        const correct = sample(g.synonyms).word;
        const own = new Set([g.headword.toLowerCase(), ...g.synonyms.map((s) => s.word.toLowerCase())]);
        const distractors: string[] = [];
        for (const other of shuffle(IELTS_SYNONYM_GROUPS)) {
          if (distractors.length >= 3) break;
          const cand = sample(other.synonyms).word;
          if (!own.has(cand.toLowerCase()) && !distractors.includes(cand)) distractors.push(cand);
        }
        return {
          prompt: `Closest synonym for “${g.headword}” (${g.partOfSpeech})?`,
          promptHint: g.banglaMeaning ? `বাংলা অর্থ: ${g.banglaMeaning}` : undefined,
          options: shuffle([correct, ...distractors]),
          answer: correct,
          speakText: g.headword,
          explain: g.trap
        };
      })
      .filter((q) => q.options.length === 4);
  }
  if (pool === 'sentences') {
    const { SENTENCE_STRUCTURE_BANK } = await import('../../data/sentenceStructureBank');
    return shuffle(SENTENCE_STRUCTURE_BANK)
      .slice(0, count)
      .map((p) => {
        const distractors = shuffle(SENTENCE_STRUCTURE_BANK.filter((o) => o.id !== p.id))
          .slice(0, 3)
          .map((o) => o.name);
        return {
          prompt: `Which structure is this? “${sample(p.examples)}”`,
          promptHint: p.formula,
          options: shuffle([p.name, ...distractors]),
          answer: p.name,
          speakText: p.examples[0],
          explain: p.whenToUse
        };
      })
      .filter((q) => q.options.length === 4);
  }
  const { IELTS_SPELLING_TRAPS } = await import('../../data/ieltsSpellingData');
  return shuffle(IELTS_SPELLING_TRAPS)
    .slice(0, count)
    .map((item) => {
      const wrong = new Set<string>();
      if (item.commonError && item.commonError.toLowerCase() !== item.word.toLowerCase()) {
        wrong.add(item.commonError.toLowerCase());
      }
      for (const m of shuffle(mutateWord(item.word))) {
        if (wrong.size >= 3) break;
        wrong.add(m);
      }
      const blanked = item.dictationSentence
        ? item.dictationSentence.replace(new RegExp(item.word, 'i'), '_____')
        : undefined;
      return {
        prompt: `Choose the correct spelling${item.meaning_bn ? ` — ${item.meaning_bn}` : ''}`,
        promptHint: blanked && blanked.includes('_____') ? blanked : item.phonetic,
        options: shuffle([item.word.toLowerCase(), ...[...wrong].slice(0, 3)]),
        answer: item.word.toLowerCase(),
        speakText: item.word,
        explain: item.memoryTrick
      };
    })
    .filter((q) => q.options.length === 4);
}


type Phase = 'idle' | 'loading' | 'playing' | 'done' | 'error';

/**
 * Sprint Battle — 60 seconds against your own personal best.
 * No fake opponents: the only rival is your previous score, stored
 * user-scoped and merged through mergeBattleBest. Questions come
 * from the real synonym / sentence-structure / spelling banks,
 * dynamically imported so the heavy data stays out of first paint.
 */
export const SprintBattle: React.FC<SprintBattleProps> = ({
  initialPool = 'synonyms',
  durationSec = 60,
  className
}) => {
  const reducedMotion = usePrefersReducedMotion();
  const voice = useLexicalVoice();
  const [pool, setPool] = useState<BattlePool>(initialPool);
  const [phase, setPhase] = useState<Phase>('idle');
  const [questions, setQuestions] = useState<BattleQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [correct, setCorrect] = useState(0);
  const [wrong, setWrong] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(durationSec);
  const [finalScore, setFinalScore] = useState<number | null>(null);
  const [accuracyPct, setAccuracyPct] = useState<number | null>(null);
  const [personalBest, setPersonalBest] = useState<number | null>(null);
  const [isNewBest, setIsNewBest] = useState(false);
  const advanceTimer = useRef<number | null>(null);
  const stateRef = useRef({ correct, wrong, bestStreak, pool });
  stateRef.current = { correct, wrong, bestStreak, pool };

  const question = questions[index];
  const fire = useMemo(() => battleStreakFire(streak), [streak]);

  const readBestRecord = useCallback((): Record<string, number> | undefined => {
    try {
      const raw = localStorage.getItem(getUserScopedKey(BEST_KEY_BASE));
      if (!raw) return undefined;
      const parsed = JSON.parse(raw) as Record<string, number>;
      return parsed && typeof parsed === 'object' ? parsed : undefined;
    } catch {
      return undefined;
    }
  }, []);

  useEffect(() => {
    const best = readBestRecord()?.[pool];
    setPersonalBest(typeof best === 'number' && best > 0 ? best : null);
  }, [pool, readBestRecord]);

  const finish = useCallback(() => {
    const { correct: c, wrong: w, bestStreak: bs, pool: p } = stateRef.current;
    void bs;
    const result = scoreBattle({ pool: p, correct: c, attempted: c + w, seconds: durationSec });
    setFinalScore(result.score);
    setAccuracyPct(result.accuracyPct);
    const prevRecord = readBestRecord();
    const prevScore = prevRecord?.[p] ?? 0;
    setIsNewBest(result.score > 0 && result.score > prevScore);
    try {
      const merged = mergeBattleBest(prevRecord, p, result.score);
      localStorage.setItem(getUserScopedKey(BEST_KEY_BASE), JSON.stringify(merged));
      setPersonalBest(merged[p] > 0 ? merged[p] : null);
    } catch {
      /* storage unavailable — score still shown honestly */
    }
    setPhase('done');
  }, [durationSec, readBestRecord]);

  useEffect(() => {
    if (phase !== 'playing') return;
    const startedAt = Date.now();
    const id = window.setInterval(() => {
      const left = durationSec - Math.floor((Date.now() - startedAt) / 1000);
      setSecondsLeft(Math.max(0, left));
      if (left <= 0) {
        window.clearInterval(id);
        finish();
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [phase, durationSec, finish]);

  useEffect(
    () => () => {
      if (advanceTimer.current) window.clearTimeout(advanceTimer.current);
    },
    []
  );

  const start = async () => {
    setPhase('loading');
    setCorrect(0);
    setWrong(0);
    setStreak(0);
    setBestStreak(0);
    setIndex(0);
    setPicked(null);
    setFinalScore(null);
    setAccuracyPct(null);
    setIsNewBest(false);
    setSecondsLeft(durationSec);
    try {
      const qs = await buildQuestions(pool);
      if (qs.length === 0) throw new Error('empty pool');
      setQuestions(qs);
      setPhase('playing');
    } catch {
      setPhase('error');
    }
  };

  const answer = (option: string) => {
    if (phase !== 'playing' || picked !== null || !question) return;
    setPicked(option);
    if (option === question.answer) {
      setCorrect((c) => c + 1);
      setStreak((s) => {
        const next = s + 1;
        setBestStreak((b) => Math.max(b, next));
        return next;
      });
    } else {
      setWrong((w) => w + 1);
      setStreak(0);
    }
    advanceTimer.current = window.setTimeout(
      () => {
        setPicked(null);
        setIndex((i) => (i + 1 >= questions.length ? 0 : i + 1));
      },
      reducedMotion ? 900 : 750
    );
  };

  return (
    <section className={`${CARD_CLASS} ${className ?? ''}`} aria-label="Sprint Battle">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
            Sprint Battle · {durationSec}s
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Beat your own best — no fake opponents.
            {personalBest !== null && (
              <span className="font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                {' '}Best: {personalBest}
              </span>
            )}
          </p>
        </div>
        {phase === 'playing' && (
          <div className="flex items-center gap-2" aria-live="off">
            {fire.tier > 0 && (
              <span
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black text-[#3A2703]"
                style={{ backgroundColor: REWARD_AMBER }}
              >
                <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                {fire.label || `Streak ${streak}`}
              </span>
            )}
            <span
              className={`px-2.5 py-1 rounded-full text-sm font-black tabular-nums ${
                secondsLeft <= 10
                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                  : 'bg-[#0F4C45]/10 dark:bg-emerald-500/15 text-[#0F4C45] dark:text-emerald-300'
              }`}
              role="timer"
              aria-label={`${secondsLeft} seconds left`}
            >
              {secondsLeft}s
            </span>
          </div>
        )}
      </div>

      {phase === 'idle' || phase === 'error' || phase === 'loading' ? (
        <div className="mt-4">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Battle pool">
            {POOLS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={pool === p.id}
                onClick={() => setPool(p.id)}
                className={`min-h-[44px] px-4 rounded-xl border text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-emerald-400 ${
                  pool === p.id
                    ? 'bg-[#0F4C45] border-[#0F4C45] text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 text-slate-700 dark:text-slate-200'
                }`}
              >
                {p.label}{' '}
                <span lang="bn" className="font-semibold opacity-80">
                  · {p.bangla}
                </span>
              </button>
            ))}
          </div>
          {phase === 'error' && (
            <p className="text-sm text-rose-600 dark:text-rose-400 mt-3" role="alert">
              Could not load the question bank. Check your connection and try again.
            </p>
          )}
          <button
            type="button"
            onClick={start}
            disabled={phase === 'loading'}
            className="mt-4 inline-flex items-center gap-2 min-h-[44px] px-6 rounded-xl bg-[#0F4C45] hover:bg-[#0B3A34] disabled:opacity-60 text-white text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] focus-visible:ring-offset-2 dark:focus-visible:ring-emerald-400"
          >
            {phase === 'loading' ? (
              <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : (
              <Play className="w-4 h-4" aria-hidden="true" />
            )}
            {phase === 'loading' ? 'Loading questions…' : `Start ${durationSec}-second battle`}
          </button>
        </div>
      ) : phase === 'playing' && question ? (
        <div className="mt-4">
          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <p className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug">
                {question.prompt}
              </p>
              {question.promptHint && (
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                  {question.promptHint}
                </p>
              )}
            </div>
            {question.speakText && (
              <button
                type="button"
                onClick={() => voice.play(`battle-${pool}-${index}`, question.speakText!)}
                aria-label="Hear it"
                className="shrink-0 inline-flex items-center justify-center w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 text-[#0F4C45] dark:text-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-emerald-400"
              >
                <Volume2 className="w-5 h-5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2 mt-4">
            {question.options.map((option) => {
              const isPicked = picked === option;
              const isAnswer = option === question.answer;
              const showState = picked !== null && (isPicked || isAnswer);
              return (
                <button
                  key={option}
                  type="button"
                  disabled={picked !== null}
                  onClick={() => answer(option)}
                  aria-label={option}
                  className={`min-h-[44px] px-4 py-2.5 rounded-xl border text-left text-sm font-bold leading-snug focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-emerald-400 ${
                    showState && isAnswer
                      ? 'border-[#0F4C45] bg-[#0F4C45] text-white'
                      : showState && isPicked
                        ? 'border-rose-400 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 text-slate-800 dark:text-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {showState && isAnswer && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                    {showState && isPicked && !isAnswer && <X className="w-4 h-4 shrink-0" aria-hidden="true" />}
                    <span className="min-w-0">{option}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between gap-3 flex-wrap">
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums" aria-live="polite">
              {correct} correct · {wrong} wrong · streak {streak}
            </p>
            {picked !== null && question.explain && (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug flex-1 min-w-[180px]">
                {question.explain}
              </p>
            )}
          </div>
        </div>
      ) : phase === 'done' ? (
        <div className="mt-4">
          <div className="flex items-center gap-3 flex-wrap">
            <span
              className="inline-flex items-center justify-center w-12 h-12 rounded-2xl text-[#3A2703]"
              style={{ backgroundColor: isNewBest ? REWARD_AMBER : '#E2E8F0' }}
              aria-hidden="true"
            >
              <Trophy className="w-6 h-6" />
            </span>
            <div>
              <p className="text-2xl font-black text-slate-900 dark:text-white tabular-nums leading-none">
                {finalScore ?? 0}
                <span className="text-sm font-bold text-slate-500 dark:text-slate-400"> points</span>
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 tabular-nums">
                {correct} correct · {wrong} wrong · best streak {bestStreak}
                {accuracyPct !== null && <> · {accuracyPct}% accuracy</>}
                {personalBest !== null && <> · personal best {personalBest}</>}
              </p>
            </div>
          </div>
          <BarnabyReaction
            mood={isNewBest ? 'milestone' : correct > 0 ? 'correct' : 'idle'}
            message={
              isNewBest
                ? 'New personal best. That is the only opponent that matters.'
                : correct === 0
                  ? 'Zero this time — the bank is real, and so is the next run.'
                  : 'Solid run. One more to chase your best?'
            }
            className="mt-4"
          />
          <button
            type="button"
            onClick={() => setPhase('idle')}
            className="mt-4 inline-flex items-center gap-2 min-h-[44px] px-6 rounded-xl bg-[#0F4C45] hover:bg-[#0B3A34] text-white text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] focus-visible:ring-offset-2 dark:focus-visible:ring-emerald-400"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            Battle again
          </button>
        </div>
      ) : null}
    </section>
  );
};

export default SprintBattle;
