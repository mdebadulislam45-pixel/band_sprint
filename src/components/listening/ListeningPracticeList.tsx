import React, { Suspense, lazy, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { MockSetCardsPicker } from '../common/MockSetCardsPicker';
import { PageLoader } from '../common/LoadingStates';
import {
  LISTENING_LIBRARY_COUNTS,
  LISTENING_SET_CATALOG,
  LISTENING_UNIQUE_QUESTION_COUNTS,
} from '../../data/listeningSetCatalog';
import { loadAllListeningPracticeDrafts } from '../../utils/practiceLabDrafts';
import { loadChunkWithRetry } from '../../utils/lazyChunk';
import type { PaperEdition } from '../../data/practicePapers10to21';

/**
 * Listening practice LIST (audit 6.4): renders from the lightweight
 * catalog with no heavy chunk / blocking fetch, so first load paints
 * immediately. The full practice room (mock-exam banks, player) and
 * the Practice Papers 10–21 library/runner load only after the
 * student picks a set / opens the library, with a skeleton fallback
 * and bounded chunk retry (1 retry).
 * Playback logic stays in ListeningPracticeMode — untouched here.
 */
const SmartTestLibrarySelector = lazy(() =>
  loadChunkWithRetry(
    () =>
      import('../practice/SmartTestLibrarySelector').then((m) => ({
        default: m.SmartTestLibrarySelector,
      })),
    { retries: 1 }
  )
);
const PracticePapers10to21Runner = lazy(() =>
  loadChunkWithRetry(
    () =>
      import('../practice/PracticePapers10to21Runner').then((m) => ({
        default: m.PracticePapers10to21Runner,
      })),
    { retries: 1 }
  )
);

interface ListeningPracticeListProps {
  onSelectSet: (setId: string) => void;
  onBack?: () => void;
  onShowToast: (msg: string) => void;
}

/** Last library selection, read directly: smartTestProgress imports
 *  the heavy practice-papers bank, which the list must not pull. */
function loadLastSelectionLite(): {
  volume: number;
  edition: PaperEdition;
  testNumber: 1 | 2 | 3 | 4;
  fullLength?: boolean;
} {
  const fallback = { volume: 21, edition: 'Academic' as PaperEdition, testNumber: 1 as const };
  try {
    const raw = localStorage.getItem('bandsprint_smart_last_selection_v1');
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const volume = Math.min(21, Math.max(10, Math.round(Number(parsed.volume) || 21)));
    const testNumber = ([1, 2, 3, 4].includes(Number(parsed.testNumber))
      ? Number(parsed.testNumber)
      : 1) as 1 | 2 | 3 | 4;
    return {
      volume,
      edition: parsed.edition === 'General Training' ? 'General Training' : 'Academic',
      testNumber,
      fullLength: Boolean(parsed.fullLength),
    };
  } catch {
    return fallback;
  }
}

export const ListeningPracticeList: React.FC<ListeningPracticeListProps> = ({
  onSelectSet,
  onBack,
  onShowToast,
}) => {
  const [showPapers10to21, setShowPapers10to21] = useState(false);
  const [pickedPaper, setPickedPaper] = useState<{
    volume: number;
    edition: PaperEdition;
    testNumber: 1 | 2 | 3 | 4;
    fullLength: boolean;
  } | null>(null);
  const [libraryFilterEdition, setLibraryFilterEdition] = useState<PaperEdition>(
    () => loadLastSelectionLite().edition
  );

  if (showPapers10to21) {
    if (!pickedPaper) {
      const lastSel = loadLastSelectionLite();
      return (
        <div
          data-testid="listening-library-first-picker"
          className="overflow-y-auto bg-[#F7F9F8] dark:bg-[#0B1514] p-4 sm:p-6"
        >
          <div className="max-w-6xl mx-auto">
            <Suspense fallback={<PageLoader label="Loading practice paper library…" />}>
              <SmartTestLibrarySelector
                skill="listening"
                selectedVolume={lastSel.volume}
                selectedEdition={libraryFilterEdition}
                onEditionChange={setLibraryFilterEdition}
                selectedTestNumber={lastSel.testNumber}
                selectedFullLength={lastSel.fullLength}
                onBack={() => setShowPapers10to21(false)}
                backLabel="Back to Practice Lab"
                onSelectPaper={({ volume, edition, testNumber, fullLength }) => {
                  setPickedPaper({ volume, edition, testNumber, fullLength });
                }}
              />
            </Suspense>
          </div>
        </div>
      );
    }
    return (
      <div className="overflow-y-auto bg-[#F7F9F8] dark:bg-[#0B1514]">
        <Suspense fallback={<PageLoader label="Loading practice paper…" />}>
          <PracticePapers10to21Runner
            key={`l-${pickedPaper.volume}-${pickedPaper.edition}-${pickedPaper.testNumber}-${pickedPaper.fullLength ? '40' : '12'}`}
            skill="listening"
            initialVolume={pickedPaper.volume}
            initialEdition={pickedPaper.edition}
            initialTestNumber={pickedPaper.testNumber}
            initialFullLength={pickedPaper.fullLength}
            onBack={() => setPickedPaper(null)}
            onShowToast={onShowToast}
          />
        </Suspense>
      </div>
    );
  }

  const drafts = loadAllListeningPracticeDrafts();
  return (
    <div
      data-testid="listening-practice-initial-picker"
      className="h-dvh max-h-dvh overflow-y-auto bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] font-sans"
    >
      <header className="sticky top-0 z-20 w-full bg-white dark:bg-[#11201E] border-b border-[#B9CBC6] dark:border-[#1F8A70]/40 px-3 py-3 sm:px-6">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="min-h-[44px] px-3 py-1.5 rounded-lg border border-[#B9CBC6] dark:border-[#1F8A70]/40 bg-[#EEF3F1] dark:bg-[#0B1514] hover:border-[#0F4C45] text-xs font-semibold flex items-center gap-1 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-[#F4A62A] cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            )}
            <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#9B6314] dark:text-[#F4A62A] shrink-0">
              Practice
            </span>
            <span aria-hidden="true" className="text-[#566664] shrink-0">·</span>
            <h1 className="font-display text-sm sm:text-base font-bold truncate">
              Choose a Listening Test
            </h1>
          </div>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-16 space-y-6">
        <div className="rounded-2xl bg-[#0F4C45] text-white p-5 sm:p-6 border border-[#0B3833] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#F4A62A] font-semibold">
              Practice Paper Library
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold">
              Listening practice library — {LISTENING_UNIQUE_QUESTION_COUNTS.listening} unique
              questions from {LISTENING_UNIQUE_QUESTION_COUNTS.scenarioSets} recordings
            </h2>
            <p className="text-xs text-[#EEF3F1]/90 leading-relaxed">
              {LISTENING_LIBRARY_COUNTS.combinationsPerSkill} Volume (10–21) × Edition × Test
              (1–4) combinations rotate that one shared bank for re-practice — Academic and
              General Training use the same Listening questions, so combinations overlap and
              are not {LISTENING_LIBRARY_COUNTS.combinationsPerSkill} distinct papers. Multi-speaker
              UK, AU &amp; CA audio with auto-saved progress.
            </p>
          </div>
          <button
            type="button"
            data-testid="listening-open-papers-10-21-btn"
            onClick={() => {
              setPickedPaper(null);
              setShowPapers10to21(true);
            }}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#F4A62A] hover:bg-[#e1961f] text-[#0E1F1E] text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer transition"
          >
            Browse practice papers
          </button>
        </div>

        <section className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#B9CBC6] dark:border-[#1F8A70]/40 shadow-sm p-5 sm:p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="font-display text-base sm:text-lg font-bold">
              Full 40-Question Listening Practice Sets
            </h2>
            <p className="text-xs text-[#3E4F4C] dark:text-slate-200">
              Select any test set below to start with pause, replay, speed control, live captions, and explanations.
            </p>
          </div>

          <MockSetCardsPicker
            variant="practice"
            testIdPrefix="listening-practice-set-card"
            selectedId=""
            onSelect={onSelectSet}
            items={LISTENING_SET_CATALOG.map((s) => {
              const d = drafts[s.id];
              return {
                id: s.id,
                title: s.title,
                format: s.format,
                questionCount: s.questionCount,
                draftSummary: d && d.answeredCount > 0 ? `Saved ${d.answeredCount}/40` : null,
              };
            })}
          />
        </section>
      </div>
    </div>
  );
};
