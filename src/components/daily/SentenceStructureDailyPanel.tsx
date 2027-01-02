import React from 'react';
import { ArrowRight } from 'lucide-react';
import type { SentenceStructurePattern } from '../../data/sentenceStructureBank';
import { useLexicalVoice } from '../vocab/useLexicalVoice';
import { SentenceStructureCard } from '../learn/SentenceStructureCard';

interface SentenceStructureDailyPanelProps {
  items: SentenceStructurePattern[];
  masteredIds: string[];
  onToggleMastered: (id: string) => void;
  onNavigate?: (path: string) => void;
}

/**
 * Today's sentence-structure set in Daily Sprint. Study the pattern,
 * hear both examples, then mark it practised — the count only moves
 * when the learner says so; no fake mastery is claimed.
 */
export const SentenceStructureDailyPanel: React.FC<SentenceStructureDailyPanelProps> = ({
  items,
  masteredIds,
  onToggleMastered,
  onNavigate
}) => {
  const { voiceTurn, play } = useLexicalVoice();
  const done = items.filter((item) => masteredIds.includes(item.id)).length;

  if (items.length === 0) {
    return (
      <div
        data-testid="sprint-panel-sentence-structures"
        className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-center text-xs text-[#566664] dark:text-slate-400"
      >
        No sentence structures match your current filter.
      </div>
    );
  }

  return (
    <div data-testid="sprint-panel-sentence-structures" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#566664] dark:text-slate-300">
        <p className="tabular-nums">
          <strong className="text-[#0E1F1E] dark:text-white">{done}/{items.length}</strong> practised
          today · read the formula, hear the examples, say your own sentence aloud, then mark it.
        </p>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('/learn/sentence-structures')}
            className="min-h-[44px] px-3 rounded-xl bg-[#F4A62A] text-[#0B2522] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            Open practice drills <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <section className="grid grid-cols-1 md:grid-cols-2 gap-3.5" aria-label="Today's sentence structures">
        {items.map((pattern) => (
          <SentenceStructureCard
            key={pattern.id}
            pattern={pattern}
            practised={masteredIds.includes(pattern.id)}
            onTogglePractised={onToggleMastered}
            activeVoiceId={voiceTurn?.id ?? null}
            voiceLoading={voiceTurn?.phase === 'loading'}
            onSpeakExample={(item, example, index) =>
              play(`${item.id}-ex${index}`, example, {
                audioCategory: 'sentence_structure',
                deliveryProfile: 'vocabulary_example',
                deviceFallbackOnError: true
              })
            }
          />
        ))}
      </section>
    </div>
  );
};
