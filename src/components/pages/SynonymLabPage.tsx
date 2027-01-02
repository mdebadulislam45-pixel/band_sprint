import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Search, Volume2, Loader2, AlertTriangle, Check, X } from 'lucide-react';
import {
  filterSynonymGroups,
  SYNONYM_CEFR_LEVELS,
  SYNONYM_GROUP_COUNT,
  SYNONYM_SKILLS,
  SYNONYM_TOPICS,
  SynonymCefr,
  SynonymGroup,
  SynonymSkill
} from '../../data/synonymBank';
import { useLexicalVoice } from '../vocab/useLexicalVoice';
import { SynonymDailyCountSelector } from '../daily/SynonymDailyCountSelector';
import {
  DAILY_SPRINT_SYNCED_EVENT,
  loadDailySprintProgress,
  saveDailySprintProgress,
  setSynonymDailyCount,
  SynonymDailyCount
} from '../../utils/dailySprintProgressStore';

interface SynonymLabPageProps {
  onBack: () => void;
  onShowToast?: (msg: string) => void;
}

const PAGE_SIZE = 30;

/** Deterministic quiz options: correct alternative + two from neighbours. */
export function synonymQuizOptions(group: SynonymGroup, pool: SynonymGroup[]): string[] {
  const correct = group.synonyms[0].word;
  const distractors: string[] = [];
  const start = pool.findIndex((item) => item.id === group.id);
  for (let step = 1; distractors.length < 2 && step <= pool.length; step++) {
    const candidate = pool[(start + step * 7) % pool.length]?.synonyms[0]?.word;
    if (candidate && candidate !== correct && !distractors.includes(candidate)) {
      distractors.push(candidate);
    }
  }
  const options = [correct, ...distractors];
  const shift = group.headword.length % options.length;
  return [...options.slice(shift), ...options.slice(0, shift)];
}

export const SynonymLabPage: React.FC<SynonymLabPageProps> = ({ onBack, onShowToast }) => {
  const [query, setQuery] = useState('');
  const [skill, setSkill] = useState<SynonymSkill | 'All'>('All');
  const [topic, setTopic] = useState('All');
  const [cefr, setCefr] = useState<SynonymCefr | 'All'>('All');
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [quizMode, setQuizMode] = useState(false);
  const [quizIndex, setQuizIndex] = useState(0);
  const [quizPick, setQuizPick] = useState<string | null>(null);
  const [quizScore, setQuizScore] = useState({ correct: 0, answered: 0 });
  const { voiceTurn, play } = useLexicalVoice();
  const [synonymDailyCount, setSynonymDailyCountState] = useState<SynonymDailyCount>(
    () => loadDailySprintProgress().synonymDailyCount
  );
  useEffect(() => {
    const sync = () => setSynonymDailyCountState(loadDailySprintProgress().synonymDailyCount);
    window.addEventListener(DAILY_SPRINT_SYNCED_EVENT, sync);
    window.addEventListener('bandsprint_cloud_sync_updated', sync);
    return () => {
      window.removeEventListener(DAILY_SPRINT_SYNCED_EVENT, sync);
      window.removeEventListener('bandsprint_cloud_sync_updated', sync);
    };
  }, []);
  const handleSynonymCountChange = (count: SynonymDailyCount) => {
    if (count === synonymDailyCount) return;
    const next = saveDailySprintProgress(setSynonymDailyCount(loadDailySprintProgress(), count));
    setSynonymDailyCountState(next.synonymDailyCount);
    onShowToast?.(`Synonyms set to ${count} per day in Daily Sprint.`);
  };

  const filtered = useMemo(
    () => filterSynonymGroups({ query, skill, topic, cefr }),
    [query, skill, topic, cefr]
  );
  const quizGroup = filtered[quizIndex % Math.max(1, filtered.length)];
  const quizOptions = useMemo(
    () => (quizGroup ? synonymQuizOptions(quizGroup, filtered) : []),
    [quizGroup, filtered]
  );

  const speak = (group: SynonymGroup) =>
    play(group.id, `${group.headword}. ${group.synonyms.map((alt) => alt.word).join(', ')}. ${group.example}`, {
      audioCategory: 'synonym',
      deliveryProfile: 'vocabulary_example',
      deviceFallbackOnError: true
    });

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
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
          IELTS Synonyms &amp; Paraphrase
        </h1>
        <p className="text-xs sm:text-sm text-[#EEF3F1]/80 leading-relaxed max-w-2xl">
          {SYNONYM_GROUP_COUNT} original synonym groups for Reading/Listening paraphrase,
          Writing upgrades and natural Speaking alternatives — with nuance, register,{' '}
          <span lang="bn">বাংলা অর্থ</span> and false-synonym traps. Original BandSprint
          content in a Cambridge-style thesaurus format; not official Cambridge material.
          Daily Sprint gives you {synonymDailyCount} groups every day — you choose how many.
        </p>
        <div className="pt-2 max-w-full">
          <SynonymDailyCountSelector dark value={synonymDailyCount} onChange={handleSynonymCountChange} />
        </div>
      </section>

      <section className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center" aria-label="Synonym filters">
        <label className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#566664]" />
          <input
            value={query}
            onChange={(event) => { setQuery(event.target.value); setVisible(PAGE_SIZE); }}
            placeholder="Search word, synonym or বাংলা…"
            aria-label="Search synonyms"
            className="w-full min-h-[44px] rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 bg-white dark:bg-[#11201E] pl-9 pr-3 text-sm text-[#0E1F1E] dark:text-[#EEF3F1]"
          />
        </label>
        <select aria-label="Filter by skill" className={selectClass} value={skill}
          onChange={(event) => { setSkill(event.target.value as SynonymSkill | 'All'); setVisible(PAGE_SIZE); }}>
          <option value="All">All skills</option>
          {SYNONYM_SKILLS.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <select aria-label="Filter by topic" className={selectClass} value={topic}
          onChange={(event) => { setTopic(event.target.value); setVisible(PAGE_SIZE); }}>
          <option value="All">All topics</option>
          {SYNONYM_TOPICS.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <select aria-label="Filter by CEFR level" className={selectClass} value={cefr}
          onChange={(event) => { setCefr(event.target.value as SynonymCefr | 'All'); setVisible(PAGE_SIZE); }}>
          <option value="All">All CEFR</option>
          {SYNONYM_CEFR_LEVELS.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <button
          type="button"
          aria-pressed={quizMode}
          onClick={() => { setQuizMode((value) => !value); setQuizPick(null); }}
          className="min-h-[44px] px-4 rounded-xl bg-[#F4A62A] text-[#0B2522] text-xs font-bold cursor-pointer"
        >
          {quizMode ? 'Browse groups' : 'Quiz mode'}
        </button>
      </section>

      <p className="text-xs text-[#566664] dark:text-slate-400 tabular-nums" role="status">
        {filtered.length} of {SYNONYM_GROUP_COUNT} groups
      </p>

      {quizMode && quizGroup ? (
        <section className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 sm:p-6 space-y-4" aria-label="Synonym quiz">
          <p className="text-xs font-mono uppercase tracking-wider text-[#0F4C45] dark:text-[#6EE7B7]">
            Score {quizScore.correct}/{quizScore.answered}
          </p>
          <h2 className="font-display text-xl font-bold text-[#0E1F1E] dark:text-white">
            Which word best paraphrases “{quizGroup.headword}”?
          </h2>
          <p lang="bn" className="text-sm text-[#566664] dark:text-slate-300">{quizGroup.banglaMeaning}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {quizOptions.map((option) => {
              const isCorrect = option === quizGroup.synonyms[0].word;
              const picked = quizPick === option;
              return (
                <button
                  key={option}
                  type="button"
                  disabled={quizPick !== null}
                  onClick={() => {
                    setQuizPick(option);
                    setQuizScore((score) => ({
                      correct: score.correct + (isCorrect ? 1 : 0),
                      answered: score.answered + 1
                    }));
                  }}
                  className={`min-h-[44px] rounded-xl border px-3 text-sm font-bold cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                    quizPick && isCorrect
                      ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                      : picked
                        ? 'bg-red-50 text-red-700 border-red-300'
                        : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] border-[#D3DDDA] dark:border-[#1F8A70]/30'
                  }`}
                >
                  {quizPick && isCorrect ? <Check className="w-4 h-4" /> : picked ? <X className="w-4 h-4" /> : null}
                  {option}
                </button>
              );
            })}
          </div>
          {quizPick && (
            <div className="space-y-3">
              <p className="text-xs text-[#384543] dark:text-slate-300">
                {quizGroup.synonyms[0].word} — {quizGroup.synonyms[0].nuance}. {quizGroup.trap}
              </p>
              <button
                type="button"
                onClick={() => { setQuizIndex((index) => index + 1); setQuizPick(null); }}
                className="min-h-[44px] px-4 rounded-xl bg-[#0F4C45] text-white text-xs font-bold cursor-pointer"
              >
                Next question
              </button>
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5" aria-label="Synonym groups">
            {filtered.slice(0, visible).map((group) => (
              <article
                key={group.id}
                className="bs-card rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 space-y-3 min-w-0"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white break-words">
                      {group.headword}
                      <span className="ml-2 text-[11px] font-mono font-semibold text-[#566664] dark:text-slate-400">
                        {group.partOfSpeech} · {group.cefr} · {group.bandUsefulness}
                      </span>
                    </h2>
                    <p lang="bn" className="text-sm text-[#0F4C45] dark:text-[#6EE7B7]">{group.banglaMeaning}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => speak(group)}
                    aria-label={`Listen to ${group.headword} and its synonyms`}
                    className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0F4C45] dark:text-[#F4A62A] inline-flex items-center justify-center cursor-pointer"
                  >
                    {voiceTurn?.id === group.id && voiceTurn.phase === 'loading'
                      ? <Loader2 className="w-4 h-4 animate-spin" />
                      : <Volume2 className="w-4 h-4" />}
                  </button>
                </div>
                <ul className="space-y-1.5">
                  {group.synonyms.map((alt) => (
                    <li key={alt.word} className="text-xs leading-relaxed text-[#384543] dark:text-slate-300">
                      <strong className="text-[#0E1F1E] dark:text-white">{alt.word}</strong>
                      {' '}— {alt.nuance}
                      <span className="ml-1 font-mono text-[10px] uppercase tracking-wide text-[#9B6314] dark:text-[#F4A62A]">
                        {alt.register}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs italic text-[#566664] dark:text-slate-400">“{group.example}”</p>
                <p className="text-xs leading-relaxed text-[#384543] dark:text-slate-300 flex gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#9B6314] dark:text-[#F4A62A]" />
                  <span>{group.trap}</span>
                </p>
                <p className="text-[11px] font-mono text-[#566664] dark:text-slate-400">
                  {group.topic} · {group.skills.join(' · ')}
                </p>
              </article>
            ))}
          </section>
          {filtered.length === 0 && (
            <p className="text-sm text-[#566664] dark:text-slate-400">No synonym groups match. Clear a filter and try again.</p>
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
      )}
    </div>
  );
};
