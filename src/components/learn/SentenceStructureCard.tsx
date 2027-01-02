import React from 'react';
import { AlertTriangle, Check, Loader2, Volume2 } from 'lucide-react';
import type { SentenceStructurePattern } from '../../data/sentenceStructureBank';
import { SENTENCE_CATEGORY_LABELS } from '../../utils/sentenceStructurePractice';

interface SentenceStructureCardProps {
  pattern: SentenceStructurePattern;
  /** Play one example sentence (audioCategory 'sentence_structure'). */
  onSpeakExample: (pattern: SentenceStructurePattern, example: string, index: number) => void;
  /** Id of the clip currently loading/playing, e.g. `${pattern.id}-ex0`. */
  activeVoiceId?: string | null;
  voiceLoading?: boolean;
  /** Daily Sprint only: practised-today toggle. */
  practised?: boolean;
  onTogglePractised?: (id: string) => void;
}

/** One sentence-structure pattern: formula, use, Bangla, examples, trap. */
export const SentenceStructureCard: React.FC<SentenceStructureCardProps> = ({
  pattern,
  onSpeakExample,
  activeVoiceId,
  voiceLoading,
  practised,
  onTogglePractised
}) => (
  <article className="bs-card rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-4 space-y-3 min-w-0">
    <div className="min-w-0 space-y-1">
      <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white break-words">
        {pattern.name}
        <span className="ml-2 text-[11px] font-mono font-semibold text-[#566664] dark:text-slate-400">
          {pattern.cefr} · {pattern.bandUsefulness}
        </span>
      </h3>
      <p className="text-[11px] font-mono text-[#566664] dark:text-slate-400">
        {SENTENCE_CATEGORY_LABELS[pattern.category]} · {pattern.skills.join(' · ')}
      </p>
    </div>

    <p className="rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] px-3 py-2 text-xs font-mono font-semibold text-[#0F4C45] dark:text-[#6EE7B7] break-words">
      {pattern.formula}
    </p>
    <p className="text-xs leading-relaxed text-[#384543] dark:text-slate-300">{pattern.whenToUse}</p>
    <p lang="bn" className="text-sm leading-relaxed text-[#0F4C45] dark:text-[#6EE7B7]">
      {pattern.bangla}
    </p>

    <ul className="space-y-2">
      {pattern.examples.map((example, index) => {
        const voiceId = `${pattern.id}-ex${index}`;
        const active = activeVoiceId === voiceId;
        return (
          <li key={voiceId} className="flex items-start gap-2 min-w-0">
            <p className="flex-1 min-w-0 text-xs italic leading-relaxed text-[#384543] dark:text-slate-300">
              “{example}”
            </p>
            <button
              type="button"
              onClick={() => onSpeakExample(pattern, example, index)}
              aria-label={`Listen to example ${index + 1} for ${pattern.name}`}
              className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0F4C45] dark:text-[#F4A62A] inline-flex items-center justify-center cursor-pointer"
            >
              {active && voiceLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
          </li>
        );
      })}
    </ul>

    <p className="text-xs leading-relaxed text-[#384543] dark:text-slate-300 flex gap-1.5">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#9B6314] dark:text-[#F4A62A]" />
      <span>{pattern.trap}</span>
    </p>
    <p className="text-xs leading-relaxed text-[#566664] dark:text-slate-400">
      <strong className="text-[#0E1F1E] dark:text-white">Punctuation:</strong> {pattern.punctuation}
    </p>

    {onTogglePractised && (
      <button
        type="button"
        aria-pressed={Boolean(practised)}
        onClick={() => onTogglePractised(pattern.id)}
        className={`min-h-[44px] w-full px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
          practised
            ? 'bg-[#0F4C45] text-white'
            : 'bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0F4C45] dark:text-[#6EE7B7] border border-[#D3DDDA] dark:border-[#1F8A70]/30'
        }`}
      >
        {practised ? <Check className="w-4 h-4" /> : null}
        {practised ? 'Practised today' : 'Mark practised today'}
      </button>
    )}
  </article>
);
