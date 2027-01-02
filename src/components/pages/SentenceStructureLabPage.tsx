import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Search, Check, X, RotateCcw } from 'lucide-react';
import {
  SENTENCE_STRUCTURE_BANK,
  SENTENCE_STRUCTURE_COUNT,
  SentenceCategory,
  SentenceCefr,
  SentenceSkill,
  SentenceStructurePattern
} from '../../data/sentenceStructureBank';
import {
  breakPunctuation,
  buildChooseStructureQuestion,
  buildFillStructureQuestion,
  buildSentenceQuestion,
  filterSentenceStructures,
  isBuildOrderCorrect,
  scorePunctuationFix,
  scoreTypingDrill,
  SENTENCE_CATEGORY_LABELS,
  SENTENCE_CATEGORY_LIST,
  SENTENCE_CEFR_LEVELS,
  SENTENCE_SKILLS
} from '../../utils/sentenceStructurePractice';
import { useLexicalVoice } from '../vocab/useLexicalVoice';
import { SentenceStructureCard } from '../learn/SentenceStructureCard';
import { SentenceStructureDailyCountSelector } from '../daily/SentenceStructureDailyCountSelector';
import {
  DAILY_SPRINT_SYNCED_EVENT,
  loadDailySprintProgress,
  saveDailySprintProgress,
  SentenceStructureDailyCount,
  setSentenceStructureDailyCount
} from '../../utils/dailySprintProgressStore';

interface SentenceStructureLabPageProps {
  onBack: () => void;
  onShowToast?: (msg: string) => void;
}

const PAGE_SIZE = 24;
type LabMode = 'browse' | 'build' | 'fill' | 'punctuation' | 'choose' | 'typing';
const MODES: Array<{ id: LabMode; label: string }> = [
  { id: 'browse', label: 'Browse patterns' },
  { id: 'build', label: 'Build the sentence' },
  { id: 'fill', label: 'Fill the structure' },
  { id: 'punctuation', label: 'Fix punctuation & capital' },
  { id: 'choose', label: 'Choose the structure' },
  { id: 'typing', label: 'Typing drill' }
];

export const SentenceStructureLabPage: React.FC<SentenceStructureLabPageProps> = ({ onBack, onShowToast }) => {
  const [query, setQuery] = useState('');
  const [skill, setSkill] = useState<SentenceSkill | 'All'>('All');
  const [category, setCategory] = useState<SentenceCategory | 'All'>('All');
  const [cefr, setCefr] = useState<SentenceCefr | 'All'>('All');
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [mode, setMode] = useState<LabMode>('browse');
  const [practiceIndex, setPracticeIndex] = useState(0);
  const [score, setScore] = useState({ correct: 0, answered: 0 });
  const { voiceTurn, play } = useLexicalVoice();

  const [dailyCount, setDailyCountState] = useState<SentenceStructureDailyCount>(
    () => loadDailySprintProgress().sentenceStructureDailyCount
  );
  useEffect(() => {
    const sync = () => setDailyCountState(loadDailySprintProgress().sentenceStructureDailyCount);
    window.addEventListener(DAILY_SPRINT_SYNCED_EVENT, sync);
    window.addEventListener('bandsprint_cloud_sync_updated', sync);
    return () => {
      window.removeEventListener(DAILY_SPRINT_SYNCED_EVENT, sync);
      window.removeEventListener('bandsprint_cloud_sync_updated', sync);
    };
  }, []);
  const handleDailyCountChange = (count: SentenceStructureDailyCount) => {
    if (count === dailyCount) return;
    const next = saveDailySprintProgress(setSentenceStructureDailyCount(loadDailySprintProgress(), count));
    setDailyCountState(next.sentenceStructureDailyCount);
    onShowToast?.(`Sentence structures set to ${count} per day in Daily Sprint.`);
  };

  const filtered = useMemo(
    () => filterSentenceStructures(SENTENCE_STRUCTURE_BANK, { query, skill, category, cefr }),
    [query, skill, category, cefr]
  );
  const pattern: SentenceStructurePattern | undefined =
    filtered.length > 0 ? filtered[practiceIndex % filtered.length] : undefined;
  const exampleIndex = Math.floor(practiceIndex / Math.max(1, filtered.length)) % 2;

  const speakExample = (item: SentenceStructurePattern, example: string, index: number) =>
    play(`${item.id}-ex${index}`, example, {
      audioCategory: 'sentence_structure',
      deliveryProfile: 'vocabulary_example',
      deviceFallbackOnError: true
    });

  const recordAnswer = (correct: boolean) =>
    setScore((s) => ({ correct: s.correct + (correct ? 1 : 0), answered: s.answered + 1 }));
  const nextQuestion = () => setPracticeIndex((i) => i + 1);
  const resetFilters = () => {
    setVisible(PAGE_SIZE);
    setPracticeIndex(0);
  };

  const selectClass =
    'min-h-[44px] rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 bg-white dark:bg-[#11201E] px-3 text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]';

  return (
    <div className="w-full min-w-0 space-y-5 animate-fade-in pb-16">
      <section className="rounded-2xl bg-[#0F4C45] text-white p-4 sm:p-7 border border-[#0B3833] space-y-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-bold text-[#F4A62A] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Learn
        </button>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">IELTS Sentence Structures</h1>
        <p className="text-xs sm:text-sm text-[#EEF3F1]/80 leading-relaxed max-w-2xl">
          {SENTENCE_STRUCTURE_COUNT} original sentence patterns for Writing and Speaking range —
          formula, when to use it, <span lang="bn">বাংলা ব্যাখ্যা</span>, two examples with audio,
          the common trap and the punctuation rule. Original BandSprint content; not official
          Cambridge material. Daily Sprint gives you {dailyCount} patterns every day — you choose
          how many. Practise punctuation and capitals here too: full stop, then Shift+capital.
        </p>
        <div className="pt-2 max-w-full">
          <SentenceStructureDailyCountSelector dark value={dailyCount} onChange={handleDailyCountChange} />
        </div>
      </section>

      <section className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center" aria-label="Sentence structure filters">
        <label className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#566664]" />
          <input
            value={query}
            onChange={(event) => { setQuery(event.target.value); resetFilters(); }}
            placeholder="Search name, formula or বাংলা…"
            aria-label="Search sentence structures"
            className="w-full min-h-[44px] rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 bg-white dark:bg-[#11201E] pl-9 pr-3 text-sm text-[#0E1F1E] dark:text-[#EEF3F1]"
          />
        </label>
        <select aria-label="Filter by skill" className={selectClass} value={skill}
          onChange={(event) => { setSkill(event.target.value as SentenceSkill | 'All'); resetFilters(); }}>
          <option value="All">All skills</option>
          {SENTENCE_SKILLS.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <select aria-label="Filter by category" className={selectClass} value={category}
          onChange={(event) => { setCategory(event.target.value as SentenceCategory | 'All'); resetFilters(); }}>
          <option value="All">All categories</option>
          {SENTENCE_CATEGORY_LIST.map((item) => (
            <option key={item} value={item}>{SENTENCE_CATEGORY_LABELS[item]}</option>
          ))}
        </select>
        <select aria-label="Filter by CEFR level" className={selectClass} value={cefr}
          onChange={(event) => { setCefr(event.target.value as SentenceCefr | 'All'); resetFilters(); }}>
          <option value="All">All CEFR</option>
          {SENTENCE_CEFR_LEVELS.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </section>

      <div role="tablist" aria-label="Sentence structure practice modes" className="flex gap-1.5 overflow-x-auto max-w-full pb-1 snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {MODES.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={mode === item.id}
            data-testid={`sentence-mode-${item.id}`}
            onClick={() => { setMode(item.id); setPracticeIndex(0); }}
            className={`min-h-[44px] shrink-0 snap-start px-3.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition ${
              mode === item.id
                ? 'bg-[#0F4C45] text-white'
                : 'bg-[#EEF3F1] dark:bg-[#11201E] text-[#566664] dark:text-slate-300 border border-[#D3DDDA] dark:border-[#1F8A70]/30'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <p className="text-xs text-[#566664] dark:text-slate-400 tabular-nums" role="status">
        {filtered.length} of {SENTENCE_STRUCTURE_COUNT} patterns
        {mode !== 'browse' && score.answered > 0
          ? ` · Practice score ${score.correct}/${score.answered} this session (honest count, no mastery claimed)`
          : ''}
      </p>

      {SENTENCE_STRUCTURE_COUNT === 0 ? (
        <p className="text-sm text-[#566664] dark:text-slate-400">
          Sentence-structure patterns are being added. Check back shortly.
        </p>
      ) : mode === 'browse' ? (
        <>
          <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5" aria-label="Sentence structure patterns">
            {filtered.slice(0, visible).map((item) => (
              <SentenceStructureCard
                key={item.id}
                pattern={item}
                onSpeakExample={speakExample}
                activeVoiceId={voiceTurn?.id ?? null}
                voiceLoading={voiceTurn?.phase === 'loading'}
              />
            ))}
          </section>
          {filtered.length === 0 && (
            <p className="text-sm text-[#566664] dark:text-slate-400">No patterns match. Clear a filter and try again.</p>
          )}
          {visible < filtered.length && (
            <button
              type="button"
              onClick={() => setVisible((value) => value + PAGE_SIZE)}
              className="min-h-[44px] px-4 rounded-xl bg-[#0F4C45] text-white text-xs font-bold cursor-pointer"
            >
              Show more ({filtered.length - visible} left)
            </button>
          )}
        </>
      ) : !pattern ? (
        <p className="text-sm text-[#566664] dark:text-slate-400">No patterns match these filters, so there is nothing to practise. Clear a filter.</p>
      ) : (
        <PracticePanel
          key={`${mode}-${pattern.id}-${practiceIndex}`}
          mode={mode}
          pattern={pattern}
          pool={filtered}
          exampleIndex={exampleIndex}
          onAnswer={recordAnswer}
          onNext={nextQuestion}
        />
      )}
    </div>
  );
};

interface PracticePanelProps {
  mode: Exclude<LabMode, 'browse'>;
  pattern: SentenceStructurePattern;
  pool: SentenceStructurePattern[];
  exampleIndex: number;
  onAnswer: (correct: boolean) => void;
  onNext: () => void;
}

const panelClass =
  'rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 sm:p-6 space-y-4 min-w-0';
const primaryBtn =
  'min-h-[44px] px-4 rounded-xl bg-[#0F4C45] text-white text-xs font-bold cursor-pointer disabled:opacity-50';
const optionBtn = (state: 'idle' | 'correct' | 'wrong' | 'picked') =>
  `min-h-[44px] rounded-xl border px-3 py-2 text-sm font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 break-words ${
    state === 'correct'
      ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
      : state === 'wrong'
        ? 'bg-red-50 text-red-700 border-red-300'
        : state === 'picked'
          ? 'bg-[#F4A62A] text-[#0B2522] border-[#F4A62A]'
          : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] border-[#D3DDDA] dark:border-[#1F8A70]/30'
  }`;

const PracticePanel: React.FC<PracticePanelProps> = ({ mode, pattern, pool, exampleIndex, onAnswer, onNext }) => {
  const [picked, setPicked] = useState<string | null>(null);
  const [chunksPicked, setChunksPicked] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [checked, setChecked] = useState<null | { correct: boolean; feedback: string[] }>(null);

  const example = pattern.examples[exampleIndex % pattern.examples.length];
  const buildQ = useMemo(() => buildSentenceQuestion(pattern, exampleIndex), [pattern, exampleIndex]);
  const fillQ = useMemo(() => buildFillStructureQuestion(pattern, exampleIndex), [pattern, exampleIndex]);
  const chooseQ = useMemo(
    () => buildChooseStructureQuestion(pattern, pool.length >= 4 ? pool : SENTENCE_STRUCTURE_BANK, exampleIndex),
    [pattern, pool, exampleIndex]
  );

  const finishChoice = (correct: boolean) => {
    if (picked !== null) return;
    onAnswer(correct);
  };

  const header = (
    <div className="space-y-1">
      <p className="text-xs font-mono uppercase tracking-wider text-[#0F4C45] dark:text-[#6EE7B7]">
        {SENTENCE_CATEGORY_LABELS[pattern.category]} · {pattern.cefr}
      </p>
      {mode !== 'choose' && (
        <>
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#0E1F1E] dark:text-white break-words">{pattern.name}</h2>
          <p className="text-xs font-mono text-[#566664] dark:text-slate-400 break-words">{pattern.formula}</p>
          <p lang="bn" className="text-sm text-[#0F4C45] dark:text-[#6EE7B7]">{pattern.bangla}</p>
        </>
      )}
    </div>
  );

  const nextBtn = (
    <button type="button" onClick={onNext} className={primaryBtn}>Next question</button>
  );

  if (mode === 'build') {
    const remaining = [...buildQ.shuffled];
    for (const chunk of chunksPicked) {
      const at = remaining.indexOf(chunk);
      if (at >= 0) remaining.splice(at, 1);
    }
    const done = chunksPicked.length === buildQ.chunks.length;
    const correct = done && isBuildOrderCorrect(chunksPicked, buildQ.chunks);
    return (
      <section className={panelClass} aria-label="Build the sentence practice">
        {header}
        <p className="text-sm text-[#384543] dark:text-slate-300">Tap the chunks in order to build a correct example sentence.</p>
        <div className="min-h-[52px] rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] p-3 text-sm text-[#0E1F1E] dark:text-[#EEF3F1] break-words" aria-live="polite">
          {chunksPicked.length > 0 ? chunksPicked.join(' ') : 'Your sentence will appear here…'}
        </div>
        <div className="flex flex-wrap gap-2">
          {remaining.map((chunk, i) => (
            <button
              key={`${chunk}-${i}`}
              type="button"
              disabled={checked !== null}
              onClick={() => setChunksPicked((prev) => [...prev, chunk])}
              className={optionBtn('idle')}
            >
              {chunk}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={chunksPicked.length === 0 || checked !== null}
            onClick={() => setChunksPicked((prev) => prev.slice(0, -1))} className={optionBtn('idle')}>
            Undo last
          </button>
          <button type="button" disabled={!done || checked !== null}
            onClick={() => { setChecked({ correct, feedback: [] }); onAnswer(correct); }} className={primaryBtn}>
            Check order
          </button>
          {checked && nextBtn}
        </div>
        {checked && (
          <p className={`text-sm flex gap-1.5 ${checked.correct ? 'text-[#0F4C45] dark:text-[#6EE7B7]' : 'text-red-700 dark:text-red-300'}`} role="status">
            {checked.correct ? <Check className="w-4 h-4 shrink-0 mt-0.5" /> : <X className="w-4 h-4 shrink-0 mt-0.5" />}
            <span>{checked.correct ? 'Correct order.' : `Not quite. Correct sentence: “${buildQ.answer}”`} {pattern.trap}</span>
          </p>
        )}
      </section>
    );
  }

  if (mode === 'fill') {
    return (
      <section className={panelClass} aria-label="Fill the structure practice">
        {header}
        <p className="text-sm text-[#384543] dark:text-slate-300">
          Choose the missing {fillQ.kind === 'verb-form' ? 'verb form' : fillQ.kind === 'linker' ? 'linker' : 'word'}.
        </p>
        <p className="text-base sm:text-lg font-semibold text-[#0E1F1E] dark:text-white break-words">{fillQ.prompt}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {fillQ.options.map((option) => {
            const isCorrect = option.toLowerCase() === fillQ.answer.toLowerCase();
            const state = picked === null ? 'idle' : isCorrect ? 'correct' : picked === option ? 'wrong' : 'idle';
            return (
              <button key={option} type="button" disabled={picked !== null}
                onClick={() => { setPicked(option); finishChoice(isCorrect); }} className={optionBtn(state)}>
                {picked !== null && isCorrect ? <Check className="w-4 h-4" /> : picked === option ? <X className="w-4 h-4" /> : null}
                {option}
              </button>
            );
          })}
        </div>
        {picked !== null && (
          <div className="space-y-3">
            <p className="text-xs text-[#384543] dark:text-slate-300" role="status">
              “{example}” {pattern.trap}
            </p>
            {nextBtn}
          </div>
        )}
      </section>
    );
  }

  if (mode === 'choose') {
    return (
      <section className={panelClass} aria-label="Choose the correct structure practice">
        {header}
        <p className="text-sm text-[#384543] dark:text-slate-300">Which sentence structure is this example using?</p>
        <p className="text-base sm:text-lg font-semibold italic text-[#0E1F1E] dark:text-white break-words">“{chooseQ.promptExample}”</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {chooseQ.options.map((option) => {
            const isCorrect = option.id === chooseQ.answerId;
            const state = picked === null ? 'idle' : isCorrect ? 'correct' : picked === option.id ? 'wrong' : 'idle';
            return (
              <button key={option.id} type="button" disabled={picked !== null}
                onClick={() => { setPicked(option.id); finishChoice(isCorrect); }} className={optionBtn(state)}>
                {picked !== null && isCorrect ? <Check className="w-4 h-4 shrink-0" /> : picked === option.id ? <X className="w-4 h-4 shrink-0" /> : null}
                {option.name}
              </button>
            );
          })}
        </div>
        {picked !== null && (
          <div className="space-y-3">
            <p className="text-xs text-[#384543] dark:text-slate-300" role="status">
              {pattern.formula} — {pattern.whenToUse} <span lang="bn">{pattern.bangla}</span>
            </p>
            {nextBtn}
          </div>
        )}
      </section>
    );
  }

  // punctuation + typing share the typed-answer flow
  const isTyping = mode === 'typing';
  const broken = breakPunctuation(example);
  const checkTyped = () => {
    if (checked) return;
    const result = isTyping ? scoreTypingDrill(typed, example) : scorePunctuationFix(typed, example);
    const feedback = isTyping
      ? [`Accuracy ${(result as ReturnType<typeof scoreTypingDrill>).accuracy}% — ${result.correct ? 'exact match.' : 'not exact yet.'}`, ...result.feedback]
      : [`Score ${result.score}/100 — ${result.correct ? 'exact match.' : 'not exact yet.'}`, ...result.feedback];
    setChecked({ correct: result.correct, feedback });
    onAnswer(result.correct);
  };

  return (
    <section className={panelClass} aria-label={isTyping ? 'Typing drill practice' : 'Fix punctuation and capital practice'}>
      {header}
      {isTyping ? (
        <>
          <p className="text-sm text-[#384543] dark:text-slate-300">
            Type this sentence exactly — capital letter (Shift), commas, apostrophes and the final
            full stop all count. Look at the keyboard as little as you can.
          </p>
          <p className="text-base sm:text-lg font-semibold text-[#0E1F1E] dark:text-white break-words select-none">{example}</p>
        </>
      ) : (
        <>
          <p className="text-sm text-[#384543] dark:text-slate-300">
            Rewrite this sentence correctly: capital first letter (Shift), commas and apostrophes
            where they belong, and a full stop at the end.
          </p>
          <p className="text-base sm:text-lg font-semibold text-[#0E1F1E] dark:text-white break-words">{broken}</p>
          <p className="text-xs text-[#566664] dark:text-slate-400">Hint: {pattern.punctuation}</p>
        </>
      )}
      <label className="block space-y-1">
        <span className="text-xs font-bold text-[#0E1F1E] dark:text-white">Your sentence</span>
        <textarea
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          disabled={checked !== null}
          rows={3}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Type the full sentence here…"
          aria-label={isTyping ? 'Type the sentence exactly' : 'Type the corrected sentence'}
          className="w-full min-h-[44px] rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 bg-[#F7F9F8] dark:bg-[#0B1514] px-3 py-2 text-sm text-[#0E1F1E] dark:text-[#EEF3F1]"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={typed.trim().length === 0 || checked !== null} onClick={checkTyped} className={primaryBtn}>
          Check exactly
        </button>
        {checked && !checked.correct && (
          <button type="button" onClick={() => { setChecked(null); setTyped(''); }} className={optionBtn('idle')}>
            <RotateCcw className="w-4 h-4" /> Try again (new attempt counts separately)
          </button>
        )}
        {checked && nextBtn}
      </div>
      {checked && (
        <div className="space-y-1" role="status">
          {checked.feedback.map((line) => (
            <p key={line} className={`text-sm flex gap-1.5 ${checked.correct ? 'text-[#0F4C45] dark:text-[#6EE7B7]' : 'text-[#384543] dark:text-slate-300'}`}>
              {checked.correct ? <Check className="w-4 h-4 shrink-0 mt-0.5" /> : null}
              <span>{line}</span>
            </p>
          ))}
          {!checked.correct && (
            <p className="text-xs text-[#566664] dark:text-slate-400">Correct sentence: “{example}”</p>
          )}
        </div>
      )}
    </section>
  );
};
