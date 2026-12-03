import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  Flag,
  HelpCircle,
  Highlighter,
  RotateCcw,
  StickyNote,
  XCircle
} from 'lucide-react';
import { useFullScreenSection } from '../../hooks/useFullScreenSection';
import {
  checkSingleReadingQuestion,
  getReadingModeSets,
  getReadingPartForQuestionIndex,
  stripReadingQuestionPrefix,
  type ReadingModeTestSet,
  type ReadingNoteItem
} from '../../utils/readingModeContent';

interface ReadingPracticeModeProps {
  onShowToast?: (msg: string) => void;
  onBack?: () => void;
  initialSetId?: string;
}

function formatElapsedTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

export const ReadingPracticeMode: React.FC<ReadingPracticeModeProps> = ({
  onBack,
  initialSetId
}) => {
  const sets = useMemo(() => getReadingModeSets(), []);
  const [selectedSetId, setSelectedSetId] = useState<string>(() => {
    if (initialSetId && sets.some((s) => s.id === initialSetId)) return initialSetId;
    return sets[0]?.id || 'gt-test-1';
  });

  const activeSet: ReadingModeTestSet = useMemo(
    () => sets.find((s) => s.id === selectedSetId) || sets[0],
    [sets, selectedSetId]
  );

  const [activePart, setActivePart] = useState<1 | 2 | 3>(1);
  const [activeQuestionIdx, setActiveQuestionIdx] = useState<number>(0);
  const [userAnswers, setUserAnswers] = useState<Record<number, string>>({});
  const [checkedQuestions, setCheckedQuestions] = useState<Record<number, boolean>>({});
  const [flaggedQuestions, setFlaggedQuestions] = useState<Set<number>>(new Set());

  // Untimed mode: optional relaxed study elapsed timer that can be shown/hidden anytime (zero countdown pressure)
  const [showStudyClock, setShowStudyClock] = useState<boolean>(false);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  // Study annotations (highlights & notes)
  const [highlights, setHighlights] = useState<string[]>([]);
  const [notes, setNotes] = useState<ReadingNoteItem[]>([]);
  const [showNotesPanel, setShowNotesPanel] = useState<boolean>(false);
  const [noteInput, setNoteInput] = useState<string>('');
  const [mobilePane, setMobilePane] = useState<'left' | 'right'>('left');

  const questionRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const leftPaneRef = useRef<HTMLDivElement | null>(null);
  const { overlayClassName } = useFullScreenSection(true);

  const allQuestions = activeSet.allQuestions;
  const activePartBundle = activeSet.parts[activePart];
  const currentQuestion = allQuestions[activeQuestionIdx] || allQuestions[0];

  useEffect(() => {
    const interval = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  const jumpToQuestionIndex = useCallback(
    (globalIdx: number) => {
      const bounded = Math.max(0, Math.min(allQuestions.length - 1, globalIdx));
      const targetQ = allQuestions[bounded];
      if (!targetQ) return;
      const targetPart = getReadingPartForQuestionIndex(targetQ, bounded);
      if (targetPart !== activePart) {
        setActivePart(targetPart);
        if (leftPaneRef.current) leftPaneRef.current.scrollTop = 0;
      }
      setActiveQuestionIdx(bounded);
      window.setTimeout(() => {
        questionRefs.current[targetQ.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 40);
    },
    [allQuestions, activePart]
  );

  const handleSelectSet = (newSetId: string) => {
    setSelectedSetId(newSetId);
    setActivePart(1);
    setActiveQuestionIdx(0);
    setUserAnswers({});
    setCheckedQuestions({});
    setFlaggedQuestions(new Set());
    setHighlights([]);
    setNotes([]);
    setElapsedSeconds(0);
  };

  const handleResetProgress = () => {
    setUserAnswers({});
    setCheckedQuestions({});
    setFlaggedQuestions(new Set());
    setElapsedSeconds(0);
  };

  const handleCheckQuestion = (questionId: number) => {
    setCheckedQuestions((prev) => ({ ...prev, [questionId]: true }));
  };

  const handleCheckPart = () => {
    const next: Record<number, boolean> = { ...checkedQuestions };
    activePartBundle.questions.forEach((q) => {
      next[q.id] = true;
    });
    setCheckedQuestions(next);
  };

  const handleHighlightSelection = () => {
    if (typeof window === 'undefined') return;
    const selected = (window.getSelection()?.toString() || '').trim();
    if (!selected) return;
    setHighlights((prev) =>
      prev.some((h) => h.toLowerCase() === selected.toLowerCase()) ? prev : [...prev, selected]
    );
    window.getSelection()?.removeAllRanges();
  };

  const renderHighlighted = useCallback(
    (text: string): React.ReactNode => {
      if (!text || highlights.length === 0) return text;
      const active = highlights
        .filter((h) => h && text.toLowerCase().includes(h.toLowerCase()))
        .sort((a, b) => b.length - a.length);
      if (active.length === 0) return text;

      let chunks: { text: string; hl: boolean }[] = [{ text, hl: false }];
      active.forEach((phrase) => {
        const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(${escaped})`, 'gi');
        const next: { text: string; hl: boolean }[] = [];
        chunks.forEach((c) => {
          if (c.hl) {
            next.push(c);
            return;
          }
          c.text.split(re).forEach((part) => {
            if (!part) return;
            next.push({ text: part, hl: part.toLowerCase() === phrase.toLowerCase() });
          });
        });
        chunks = next;
      });

      return chunks.map((c, idx) =>
        c.hl ? (
          <mark key={idx} className="bg-[#FCE8C4] text-[#0E1F1E] px-0.5 rounded-[2px]">
            {c.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{c.text}</React.Fragment>
        )
      );
    },
    [highlights]
  );

  const partGroups = useMemo(
    () =>
      ([1, 2, 3] as const).map((partNum) => ({
        partNum,
        items: allQuestions
          .map((q, globalIdx) => ({ q, globalIdx, displayNum: globalIdx + 1 }))
          .filter(({ q, globalIdx }) => getReadingPartForQuestionIndex(q, globalIdx) === partNum)
      })),
    [allQuestions]
  );

  const currentPartItems = partGroups.find((g) => g.partNum === activePart)?.items || [];
  const totalChecked = Object.keys(checkedQuestions).filter((k) => checkedQuestions[Number(k)]).length;
  const totalCheckedCorrect = allQuestions.filter(
    (q) => checkedQuestions[q.id] && checkSingleReadingQuestion(q, userAnswers[q.id] || '')
  ).length;

  return (
    <div
      data-testid="reading-practice-mode-screen"
      className={`${overlayClassName} flex flex-col bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] font-sans overflow-hidden`}
    >
      {/* Top Practice Bar — Explicitly badged "Practice" (Untimed learning mode) */}
      <header className="w-full px-3 sm:px-5 py-2.5 bg-white dark:bg-[#11201E] border-b border-[#D3DDDA] dark:border-[#1F8A70]/30 shrink-0 flex flex-wrap items-center justify-between gap-2.5 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="px-2.5 py-1.5 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-[#F7F9F8] dark:bg-[#0B1514] text-xs font-semibold flex items-center gap-1 cursor-pointer hover:border-[#0F4C45]"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          )}

          <span className="px-2.5 py-1 rounded-md bg-[#F4A62A] text-[#0E1F1E] text-[11px] font-mono font-bold uppercase tracking-wider shrink-0">
            Practice
          </span>

          <span className="hidden md:inline text-xs text-[#566664] dark:text-slate-300 truncate">
            Untimed learning mode · Free navigation &amp; per-question explanations (not a timed exam)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select Reading Practice Test"
            value={selectedSetId}
            onChange={(e) => handleSelectSet(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-white dark:bg-[#0B1514] text-xs font-semibold cursor-pointer outline-none"
          >
            {sets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} ({s.format})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowStudyClock((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-[#EEF3F1] dark:bg-[#0B1514] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            {showStudyClock ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{showStudyClock ? `Hide Clock (${formatElapsedTime(elapsedSeconds)})` : 'Untimed · Show Clock'}</span>
          </button>

          <button
            type="button"
            onClick={handleHighlightSelection}
            title="Highlight selected text in the passage"
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-white dark:bg-[#0B1514] text-xs font-semibold cursor-pointer"
          >
            <Highlighter className="w-3.5 h-3.5 text-[#D0891F]" />
            <span>Highlight</span>
          </button>

          <button
            type="button"
            onClick={() => setShowNotesPanel((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer ${
              showNotesPanel
                ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                : 'border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-white dark:bg-[#0B1514]'
            }`}
          >
            <StickyNote className="w-3.5 h-3.5" />
            <span>Notes ({notes.length})</span>
          </button>

          <button
            type="button"
            onClick={handleResetProgress}
            title="Clear current answers and explanations"
            className="px-2.5 py-1.5 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-white dark:bg-[#0B1514] text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>
      </header>

      {/* Secondary Part Bar + Mobile Split Toggle */}
      <div className="w-full px-3 sm:px-5 py-2 bg-[#EEF3F1] dark:bg-[#0E1B1A] border-b border-[#D3DDDA] dark:border-[#1F8A70]/30 shrink-0 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          {([1, 2, 3] as const).map((partNum) => {
            const pBundle = activeSet.parts[partNum];
            const isActive = activePart === partNum;
            return (
              <button
                key={partNum}
                type="button"
                onClick={() => {
                  const firstIdx = partGroups.find((g) => g.partNum === partNum)?.items[0]?.globalIdx ?? 0;
                  jumpToQuestionIndex(firstIdx);
                }}
                className={`px-3 py-1 rounded-lg font-bold cursor-pointer transition ${
                  isActive
                    ? 'bg-[#0F4C45] text-white'
                    : 'bg-white dark:bg-[#11201E] text-[#0E1F1E] dark:text-slate-200 border border-[#D3DDDA] dark:border-[#1F8A70]/30'
                }`}
              >
                Part {partNum} (Q{pBundle.startQuestionNum}–{pBundle.endQuestionNum})
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          {totalChecked > 0 && (
            <span className="font-mono font-bold text-[#0F4C45] dark:text-[#F4A62A] tabular-nums">
              Checked: {totalCheckedCorrect}/{totalChecked} correct
            </span>
          )}
          <button
            type="button"
            onClick={handleCheckPart}
            className="px-3 py-1 rounded-lg bg-[#0F4C45] hover:bg-[#0B3833] text-white font-bold text-xs cursor-pointer"
          >
            Check All in Part {activePart}
          </button>
        </div>
      </div>

      {/* Narrow Screen Pane Toggle */}
      <div className="md:hidden w-full flex border-b border-[#D3DDDA] dark:border-[#1F8A70]/30 bg-white dark:bg-[#11201E] shrink-0 text-xs">
        <button
          type="button"
          onClick={() => setMobilePane('left')}
          className={`flex-1 py-2 font-bold border-b-2 cursor-pointer ${
            mobilePane === 'left'
              ? 'border-[#0F4C45] text-[#0F4C45] dark:text-[#F4A62A]'
              : 'border-transparent opacity-65'
          }`}
        >
          Passage {activePart}
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('right')}
          className={`flex-1 py-2 font-bold border-b-2 cursor-pointer ${
            mobilePane === 'right'
              ? 'border-[#0F4C45] text-[#0F4C45] dark:text-[#F4A62A]'
              : 'border-transparent opacity-65'
          }`}
        >
          Questions ({activePartBundle.startQuestionNum}–{activePartBundle.endQuestionNum})
        </button>
      </div>

      {/* Split Screen Workspace: Independent Scrolling Passage Left & Guided Questions Right */}
      <div className="flex-1 min-h-0 w-full flex flex-col md:flex-row overflow-hidden">
        {/* Left Pane: Active Passage */}
        <div
          ref={leftPaneRef}
          className={`${
            mobilePane === 'left' ? 'flex w-full md:w-1/2 h-full' : 'hidden md:flex md:w-1/2 h-full'
          } overflow-y-auto p-4 sm:p-6 border-b md:border-b-0 md:border-r border-[#D3DDDA] dark:border-[#1F8A70]/30`}
        >
          <article className="max-w-2xl w-full mx-auto bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 rounded-2xl p-5 sm:p-7 space-y-5 shadow-2xs h-max">
            <header className="border-b border-[#E2EBE8] dark:border-[#1F8A70]/25 pb-3 space-y-1">
              <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A] font-semibold">
                <BookOpen className="w-3.5 h-3.5" />
                <span>{activePartBundle.badge}</span>
              </div>
              <h1 className="font-display text-lg sm:text-xl font-bold leading-snug">
                {activePartBundle.title}
              </h1>
            </header>

            <div className="space-y-4 text-[15px] leading-[1.75] select-text">
              {activePartBundle.paragraphs.map((paragraph, pIdx) => {
                const tagMatch = paragraph.match(/^(\[[A-Z]\])\s+([\s\S]+)$/);
                return (
                  <p key={pIdx}>
                    {tagMatch ? (
                      <>
                        <span className="font-bold mr-2 text-[#0F4C45] dark:text-[#F4A62A]">
                          {tagMatch[1]}
                        </span>
                        {renderHighlighted(tagMatch[2])}
                      </>
                    ) : (
                      renderHighlighted(paragraph)
                    )}
                  </p>
                );
              })}
            </div>
          </article>
        </div>

        {/* Right Pane: Questions with Per-Question Check Answer & Explanation */}
        <div
          className={`${
            mobilePane === 'right' ? 'flex w-full md:w-1/2 h-full' : 'hidden md:flex md:w-1/2 h-full'
          } overflow-y-auto p-4 sm:p-6 flex-col`}
        >
          <div className="max-w-2xl w-full mx-auto space-y-4 pb-8">
            <div className="flex items-center justify-between text-xs text-[#566664] dark:text-slate-300">
              <span className="font-bold text-[#0E1F1E] dark:text-white">
                Questions {activePartBundle.startQuestionNum}–{activePartBundle.endQuestionNum}
              </span>
              <span className="flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-[#F4A62A]" />
                <span>No timer limit · Check each question anytime</span>
              </span>
            </div>

            {currentPartItems.map(({ q, globalIdx, displayNum }) => {
              const userVal = userAnswers[q.id] || '';
              const isChecked = Boolean(checkedQuestions[q.id]);
              const isCorrect = isChecked && checkSingleReadingQuestion(q, userVal);
              const isFocused = currentQuestion?.id === q.id;
              const isFlagged = flaggedQuestions.has(q.id);
              const cleanPrompt = stripReadingQuestionPrefix(q.prompt, displayNum);

              return (
                <div
                  key={q.id}
                  ref={(el) => {
                    questionRefs.current[q.id] = el;
                  }}
                  onClick={() => setActiveQuestionIdx(globalIdx)}
                  className={`p-4 rounded-2xl bg-white dark:bg-[#11201E] border transition space-y-3 ${
                    isFocused
                      ? 'border-[#0F4C45] dark:border-[#F4A62A] shadow-xs'
                      : 'border-[#D3DDDA] dark:border-[#1F8A70]/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <span className="inline-flex items-center justify-center min-w-[28px] h-7 px-1.5 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] text-xs font-mono font-bold text-[#0F4C45] dark:text-[#F4A62A] shrink-0">
                        Q{displayNum}
                      </span>
                      <div className="space-y-0.5">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-[#566664] dark:text-slate-400">
                          {q.type}
                        </span>
                        <p className="text-sm font-medium leading-snug">{cleanPrompt}</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFlaggedQuestions((prev) => {
                          const next = new Set(prev);
                          if (next.has(q.id)) next.delete(q.id);
                          else next.add(q.id);
                          return next;
                        });
                      }}
                      title="Bookmark question"
                      className={`p-1.5 rounded-lg border cursor-pointer shrink-0 ${
                        isFlagged
                          ? 'border-[#F4A62A] bg-[#FEF6E8] text-[#9B6314]'
                          : 'border-transparent text-[#566664] hover:border-[#D3DDDA]'
                      }`}
                    >
                      <Flag className={`w-3.5 h-3.5 ${isFlagged ? 'fill-current' : ''}`} />
                    </button>
                  </div>

                  {/* Answer Input / Options */}
                  {q.options && q.options.length > 0 ? (
                    <div className="grid grid-cols-1 gap-1.5 pl-9">
                      {q.options.map((opt) => {
                        const isSelected = userVal === opt;
                        return (
                          <label
                            key={opt}
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveQuestionIdx(globalIdx);
                              setUserAnswers((prev) => ({ ...prev, [q.id]: opt }));
                            }}
                            className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border text-xs sm:text-sm cursor-pointer transition ${
                              isSelected
                                ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                                : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45]'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`practice_q_${q.id}`}
                              checked={isSelected}
                              onChange={() => {}}
                              className="w-4 h-4 accent-[#F4A62A] cursor-pointer shrink-0"
                            />
                            <span>{opt}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="pl-9">
                      <input
                        type="text"
                        value={userVal}
                        onChange={(e) =>
                          setUserAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                        }
                        placeholder={`Type answer for Q${displayNum}...`}
                        className="w-full sm:w-72 px-3 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-[#F7F9F8] dark:bg-[#0B1514] text-sm outline-none focus:border-[#0F4C45]"
                      />
                    </div>
                  )}

                  {/* Per-Question Check & Immediate Explanation */}
                  <div className="pl-9 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCheckQuestion(q.id)}
                      className="px-3 py-1.5 rounded-lg bg-[#FEF6E8] hover:bg-[#FCE8C4] border border-[#F4A62A] text-[#0E1F1E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition"
                    >
                      <HelpCircle className="w-3.5 h-3.5 text-[#D0891F]" />
                      <span>Check Answer &amp; Explain</span>
                    </button>

                    {isChecked && (
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-lg ${
                          isCorrect
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}
                      >
                        {isCorrect ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        <span>{isCorrect ? 'Correct' : 'Incorrect'}</span>
                      </span>
                    )}
                  </div>

                  {isChecked && (
                    <div className="ml-9 p-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs space-y-1.5">
                      <div>
                        <span className="font-bold text-[#0F4C45] dark:text-[#F4A62A]">
                          Answer: {q.correctAnswer}
                        </span>
                      </div>
                      {q.explanation && (
                        <p className="text-[#384543] dark:text-slate-300 leading-relaxed">
                          {q.explanation}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Optional Study Notes Side Drawer */}
        {showNotesPanel && (
          <aside className="w-80 h-full border-l border-[#D3DDDA] dark:border-[#1F8A70]/30 bg-white dark:bg-[#11201E] p-4 flex flex-col gap-3 overflow-y-auto shrink-0">
            <div className="flex items-center justify-between font-bold text-xs uppercase text-[#0F4C45] dark:text-[#F4A62A]">
              <span>Study Notes (Part {activePart})</span>
              <button
                type="button"
                onClick={() => setShowNotesPanel(false)}
                className="text-xs underline cursor-pointer"
              >
                Close
              </button>
            </div>
            <textarea
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Write a vocabulary or paragraph clue note..."
              className="w-full p-2.5 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-[#F7F9F8] dark:bg-[#0B1514] text-xs h-24 resize-none outline-none"
            />
            <button
              type="button"
              onClick={() => {
                if (!noteInput.trim()) return;
                setNotes((prev) => [
                  {
                    id: `pn_${Date.now()}`,
                    partNumber: activePart,
                    selectedQuote: '',
                    text: noteInput.trim(),
                    createdAt: formatElapsedTime(elapsedSeconds)
                  },
                  ...prev
                ]);
                setNoteInput('');
              }}
              className="px-3 py-2 rounded-xl bg-[#0F4C45] text-white text-xs font-bold cursor-pointer"
            >
              Add Study Note
            </button>
            <div className="space-y-2 text-xs">
              {notes.map((n) => (
                <div key={n.id} className="p-2.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 space-y-1">
                  <div className="flex justify-between text-[10px] opacity-70">
                    <span>Part {n.partNumber}</span>
                    <button
                      type="button"
                      onClick={() => setNotes((prev) => prev.filter((item) => item.id !== n.id))}
                      className="text-rose-600 cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                  <p>{n.text}</p>
                </div>
              ))}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom Free Navigation Bar (All 40 Questions + Prev/Next Arrows) */}
      <footer className="w-full px-3 sm:px-5 py-2 bg-white dark:bg-[#11201E] border-t border-[#D3DDDA] dark:border-[#1F8A70]/30 shrink-0 flex items-center justify-between gap-2">
        <div className="flex-1 min-w-0 overflow-x-auto py-0.5">
          <div className="flex items-center gap-1 w-max mx-auto">
            {allQuestions.map((q, globalIdx) => {
              const displayNum = globalIdx + 1;
              const isAnswered = Boolean(userAnswers[q.id]?.trim());
              const isChecked = Boolean(checkedQuestions[q.id]);
              const isCorrect = isChecked && checkSingleReadingQuestion(q, userAnswers[q.id] || '');
              const isFlagged = flaggedQuestions.has(q.id);
              const isCurrent = activeQuestionIdx === globalIdx;

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => jumpToQuestionIndex(globalIdx)}
                  className={`w-7 h-7 flex items-center justify-center text-[11px] font-bold tabular-nums cursor-pointer transition shrink-0 ${
                    isFlagged ? 'rounded-full border-2 border-[#F4A62A]' : 'rounded-md border'
                  } ${
                    isChecked
                      ? isCorrect
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'bg-rose-600 text-white border-rose-700'
                      : isAnswered
                      ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                      : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-slate-200 border-[#D3DDDA] dark:border-[#1F8A70]/30'
                  } ${isCurrent ? 'ring-2 ring-[#F4A62A] ring-offset-1' : ''}`}
                >
                  {displayNum}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={activeQuestionIdx <= 0}
            onClick={() => jumpToQuestionIndex(activeQuestionIdx - 1)}
            aria-label="Previous question"
            className="w-8 h-8 flex items-center justify-center rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-white dark:bg-[#0B1514] cursor-pointer disabled:opacity-35"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={activeQuestionIdx >= allQuestions.length - 1}
            onClick={() => jumpToQuestionIndex(activeQuestionIdx + 1)}
            aria-label="Next question"
            className="w-8 h-8 flex items-center justify-center rounded-lg bg-[#0F4C45] text-white cursor-pointer disabled:opacity-35"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </footer>
    </div>
  );
};
