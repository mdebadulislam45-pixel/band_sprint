import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useExamDialogFocusTrap } from '../../hooks/useExamDialogFocusTrap';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  HelpCircle,
  Highlighter,
  Settings,
  StickyNote,
  Trash2,
  X
} from 'lucide-react';
import { useFullScreenSection } from '../../hooks/useFullScreenSection';
import { CDIELTSReadingSheet } from '../cdielts/CDIELTSReadingSheet';
import type { ColorScheme, ZoomLevel } from '../cdielts/CDIELTSExamMode';
import { getCurrentUser, recordExamAttempt } from '../../utils/userStorage';
import {
  clearReadingExamDraft,
  evaluateReadingExam,
  getReadingModeSets,
  getReadingPartForQuestionIndex,
  loadReadingExamDraft,
  READING_EXAM_DURATION_SEC,
  saveReadingExamDraft,
  type ReadingExamDraft,
  type ReadingExamEvaluationSummary,
  type ReadingModeTestSet,
  type ReadingNoteItem
} from '../../utils/readingModeContent';
import { MockSetCardsPicker } from '../common/MockSetCardsPicker';
import { loadLastLabSetId, saveLastLabSetId } from '../../utils/practiceLabDrafts';
import { resolveTrackDefaultSetId } from '../../utils/trackDefaultSet';
import { draftRemainingSec, resolveExamDeadline } from '../../utils/examIntegrity';
import { replaceSetIdInUrl } from '../../router/useAppRouter';
import {
  HIGHLIGHTER_COLORS,
  decodeHighlight,
  encodeHighlight,
  highlighterMarkClass,
  type HighlighterColorId
} from '../../utils/dashboardBlueprint';

interface ReadingExamMockModeProps {
  onShowToast?: (msg: string) => void;
  onBack?: () => void;
  initialSetId?: string;
}

type ExamStage = 'info' | 'active' | 'submitted' | 'closed';

interface ContextMenuState {
  x: number;
  y: number;
  text: string;
  partNumber: 1 | 2 | 3;
  isHighlighted: boolean;
}

function formatTimerMMSS(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function resolveWordAtPoint(clientX: number, clientY: number): string {
  if (typeof document === 'undefined') return '';
  try {
    let range: Range | null = null;
    if (typeof document.caretRangeFromPoint === 'function') {
      range = document.caretRangeFromPoint(clientX, clientY);
    } else if ('caretPositionFromPoint' in document) {
      const pos = (document as unknown as {
        caretPositionFromPoint: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
      }).caretPositionFromPoint(clientX, clientY);
      if (pos) {
        range = document.createRange();
        range.setStart(pos.offsetNode, pos.offset);
      }
    }
    if (!range || range.startContainer.nodeType !== Node.TEXT_NODE) return '';
    const text = range.startContainer.textContent || '';
    const offset = Math.min(Math.max(0, range.startOffset), text.length);
    let start = offset;
    let end = offset;
    while (start > 0 && /[\w'-]/.test(text[start - 1])) start--;
    while (end < text.length && /[\w'-]/.test(text[end])) end++;
    return text.slice(start, end).trim();
  } catch {
    return '';
  }
}

export const ReadingExamMockMode: React.FC<ReadingExamMockModeProps> = ({
  onBack,
  initialSetId
}) => {
  const sets = useMemo(() => getReadingModeSets(), []);
  const [selectedSetId, setSelectedSetId] = useState<string>(() =>
    // Track-correct default (Phase A2): never preselect the wrong module.
    resolveTrackDefaultSetId(sets, {
      initialSetId,
      savedSetId: loadLastLabSetId('reading_exam'),
      track: getCurrentUser()?.progress?.intendedFormat
    })
  );

  useEffect(() => {
    saveLastLabSetId('reading_exam', selectedSetId);
  }, [selectedSetId]);

  const activeSet: ReadingModeTestSet = useMemo(
    () => sets.find((s) => s.id === selectedSetId) || sets[0],
    [sets, selectedSetId]
  );

  const currentUser = useMemo(() => {
    try {
      return getCurrentUser();
    } catch {
      return null;
    }
  }, []);

  const candidateName = currentUser?.name?.trim() || 'Candidate';
  const candidateId = useMemo(
    () => (currentUser?.id ? currentUser.id.slice(-8).toUpperCase() : 'BS-R40CD'),
    [currentUser?.id]
  );

  // Stage lifecycle: Info screen -> Active Exam -> Submitted / Auto-Closed
  const [stage, setStage] = useState<ExamStage>('info');
  const [savedDraft, setSavedDraft] = useState<ReadingExamDraft | null>(() => loadReadingExamDraft());

  // Exam state
  const [activePart, setActivePart] = useState<1 | 2 | 3>(1);
  const [activeQuestionIdx, setActiveQuestionIdx] = useState<number>(0);
  const [userAnswers, setUserAnswers] = useState<Record<number, string>>({});
  const [flaggedQuestions, setFlaggedQuestions] = useState<Set<number>>(new Set());
  const [highlights, setHighlights] = useState<string[]>([]);
  const [highlighterColor, setHighlighterColor] = useState<HighlighterColorId>('yellow');
  const [notes, setNotes] = useState<ReadingNoteItem[]>([]);

  // Timer & UI settings
  const [timeRemainingSec, setTimeRemainingSec] = useState<number>(READING_EXAM_DURATION_SEC);
  const [isTimerHidden, setIsTimerHidden] = useState<boolean>(false);
  const [colorScheme, setColorScheme] = useState<ColorScheme>('standard');
  const [zoomLevel, setZoomLevel] = useState<ZoomLevel>('100%');
  const [showSettingsMenu, setShowSettingsMenu] = useState<boolean>(false);
  const [showHelpModal, setShowHelpModal] = useState<boolean>(false);
  const [showNotesDrawer, setShowNotesDrawer] = useState<boolean>(false);
  const [showSubmitModal, setShowSubmitModal] = useState<boolean>(false);
  const [showExitModal, setShowExitModal] = useState<boolean>(false);
  useExamDialogFocusTrap(Boolean(showHelpModal || showSubmitModal || showExitModal));
  const [lastSavedLabel, setLastSavedLabel] = useState<string>('Auto-save ready');

  // Context menu & anchored note composer state
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [noteQuoteDraft, setNoteQuoteDraft] = useState<string>('');
  const [noteTextDraft, setNoteTextDraft] = useState<string>('');

  // Independent panes, resizable divider & mobile tab
  const [leftPanePercent, setLeftPanePercent] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('cdielts_reading_split_pct'));
      return saved >= 28 && saved <= 72 ? saved : 50;
    } catch {
      return 50;
    }
  });
  const [isDraggingSplitter, setIsDraggingSplitter] = useState<boolean>(false);
  const [mobilePane, setMobilePane] = useState<'left' | 'right'>('left');
  const [scrollTrigger, setScrollTrigger] = useState<{ questionId: number; nonce: number } | null>(null);

  // Results after manual submit or timer expiry
  const [evaluationResult, setEvaluationResult] = useState<ReadingExamEvaluationSummary | null>(null);
  const [reviewFilter, setReviewFilter] = useState<'all' | 'incorrect' | 'unanswered'>('all');

  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const leftPaneScrollRef = useRef<HTMLDivElement | null>(null);
  const rightPaneScrollRef = useRef<HTMLDivElement | null>(null);
  const settingsRef = useRef<HTMLDivElement | null>(null);
  const noteInputRef = useRef<HTMLTextAreaElement | null>(null);
  const endTimeRef = useRef<number>(Date.now() + READING_EXAM_DURATION_SEC * 1000);
  const hasSubmittedRef = useRef<boolean>(false);
  const triggered10mFlashRef = useRef<boolean>(false);
  const triggered5mFlashRef = useRef<boolean>(false);

  const { overlayClassName } = useFullScreenSection(true);

  const allQuestions = activeSet.allQuestions;
  const activePartBundle = activeSet.parts[activePart];
  const currentQuestion = allQuestions[activeQuestionIdx] || allQuestions[0];
  const currentQuestionId = currentQuestion?.id ?? 1;

  // Hide Barnaby completely during entire CD Exam Mock Test lifecycle (including info screen)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    (window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__ = true;
    window.dispatchEvent(new Event('barnaby-float-hide'));
    return () => {
      (window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__ = false;
      window.dispatchEvent(new Event('barnaby-float-show'));
    };
  }, []);

  // Refresh savedDraft notice when Info screen is opened
  useEffect(() => {
    if (stage === 'info') {
      setSavedDraft(loadReadingExamDraft(selectedSetId));
    }
  }, [stage, selectedSetId]);

  // The saved draft's CD clock keeps running after exit (strict
  // mode), so its remaining time on the info screen is derived live
  // from the absolute deadline and ticks down — never the stale
  // value stored at save time (audit 6.6).
  const [infoNowMs, setInfoNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    if (stage !== 'info') return;
    setInfoNowMs(Date.now());
    const interval = window.setInterval(() => setInfoNowMs(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [stage]);

  // Submit & Close / Results handler (supports both manual finish and auto-submit on expiry)
  const submitExam = useCallback(
    (reason: 'manual' | 'timer') => {
      if (hasSubmittedRef.current) return;
      hasSubmittedRef.current = true;

      const summary = evaluateReadingExam(allQuestions, userAnswers, activeSet.format);
      setEvaluationResult(summary);
      setShowSubmitModal(false);
      setShowExitModal(false);
      setShowHelpModal(false);
      setShowSettingsMenu(false);
      setContextMenu(null);
      clearReadingExamDraft();

      try {
        recordExamAttempt({
          id: `reading_${endTimeRef.current}`,
          elapsedSeconds: Math.max(0, READING_EXAM_DURATION_SEC - Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000))),
          examType: 'reading_only',
          overallBand: null,
          readingBand: summary.bandScore,
          wordCount: 0,
          submissionType: reason,
          correctCount: summary.correctCount,
          totalQuestions: summary.totalQuestions,
          completedSkills: {
            listening: false,
            reading: true,
            writing: false,
            speaking: false
          }
        });
      } catch {
        // Ignore storage failure cleanly
      }

      setStage(reason === 'timer' ? 'closed' : 'submitted');
    },
    [allQuestions, userAnswers, activeSet.format]
  );

  // Latest submit ref so countdown closure never restarts or goes stale
  const submitExamRef = useRef(submitExam);
  submitExamRef.current = submitExam;

  // Auto-save continuously whenever answers, flags, highlights, notes, or navigation state changes
  const persistDraftNow = useCallback(
    (overrideTimeSec?: number) => {
      if (stage !== 'active' || hasSubmittedRef.current) return;
      const now = new Date();
      saveReadingExamDraft({
        setId: activeSet.id,
        activePart,
        activeQuestionIdx,
        timeRemainingSec: typeof overrideTimeSec === 'number' ? overrideTimeSec : timeRemainingSec,
        deadlineAt: endTimeRef.current,
        userAnswers,
        flaggedQuestions: Array.from(flaggedQuestions),
        highlights,
        notes,
        updatedAt: Date.now()
      });
      setLastSavedLabel(
        `Saved ${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`
      );
    },
    [stage, activeSet.id, activePart, activeQuestionIdx, timeRemainingSec, userAnswers, flaggedQuestions, highlights, notes]
  );

  useEffect(() => {
    if (stage !== 'active') return;
    persistDraftNow();
  }, [stage, userAnswers, flaggedQuestions, highlights, notes, activePart, activeQuestionIdx, persistDraftNow]);

  // Wall-clock 60:00 countdown during active exam + auto-submit & close at 00:00
  useEffect(() => {
    if (stage !== 'active') return;

    const interval = window.setInterval(() => {
      const diffSec = Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000));
      setTimeRemainingSec(diffSec);

      // Un-hide timer visibly at 10-minute and 5-minute marks (zero sound/toast/modal)
      if (diffSec <= 600 && diffSec > 300 && !triggered10mFlashRef.current) {
        triggered10mFlashRef.current = true;
        setIsTimerHidden(false);
      }
      if (diffSec <= 300 && !triggered5mFlashRef.current) {
        triggered5mFlashRef.current = true;
        setIsTimerHidden(false);
      }

      if (diffSec % 5 === 0) {
        persistDraftNow(diffSec);
      }

      if (diffSec <= 0) {
        window.clearInterval(interval);
        submitExamRef.current('timer');
      }
    }, 500);

    return () => window.clearInterval(interval);
  }, [stage, persistDraftNow]);

  // Warn on browser tab close while active test is running and auto-save
  useEffect(() => {
    if (stage !== 'active') return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      persistDraftNow();
      e.preventDefault();
      e.returnValue = 'Your IELTS Reading test is currently active.';
      return e.returnValue;
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [stage, persistDraftNow]);

  // Close Settings dropdown & Right-Click Context Menu on outside interaction / Escape
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (showSettingsMenu && settingsRef.current && target && !settingsRef.current.contains(target)) {
        setShowSettingsMenu(false);
      }
      if (contextMenu && target && !target.closest('[data-reading-context-menu="true"]')) {
        setContextMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
        setShowSettingsMenu(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showSettingsMenu, contextMenu]);

  // Desktop split-pane drag handlers
  useEffect(() => {
    if (!isDraggingSplitter) return;
    const applyClientX = (clientX: number) => {
      if (!splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      const percent = ((clientX - rect.left) / rect.width) * 100;
      if (percent >= 28 && percent <= 72) {
        setLeftPanePercent(percent);
        try {
          localStorage.setItem('cdielts_reading_split_pct', String(Math.round(percent)));
        } catch {}
      }
    };
    const handleMouseMove = (e: MouseEvent) => applyClientX(e.clientX);
    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) applyClientX(e.touches[0].clientX);
    };
    const handleMouseUp = () => setIsDraggingSplitter(false);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleMouseUp);
    };
  }, [isDraggingSplitter]);

  const navigateToQuestionIndex = useCallback(
    (nextGlobalIdx: number) => {
      if (allQuestions.length === 0) return;
      const bounded = Math.max(0, Math.min(allQuestions.length - 1, nextGlobalIdx));
      const targetQ = allQuestions[bounded];
      if (!targetQ) return;
      const targetPart = getReadingPartForQuestionIndex(targetQ, bounded);
      if (targetPart !== activePart) {
        setActivePart(targetPart);
        if (leftPaneScrollRef.current) leftPaneScrollRef.current.scrollTop = 0;
      }
      setActiveQuestionIdx(bounded);
      setScrollTrigger({ questionId: targetQ.id, nonce: Date.now() });
    },
    [allQuestions, activePart]
  );

  const toggleFlag = useCallback((questionId: number) => {
    setFlaggedQuestions((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });
  }, []);

  // Keyboard shortcuts strictly non-audio: Alt+N (Next), Alt+P (Prev), Alt+R (Review Flag)
  useEffect(() => {
    if (stage !== 'active') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === 'r' || e.key === 'R')) {
        e.preventDefault();
        toggleFlag(currentQuestionId);
      } else if (e.altKey && (e.key === 'n' || e.key === 'N')) {
        e.preventDefault();
        navigateToQuestionIndex(activeQuestionIdx + 1);
      } else if (e.altKey && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        navigateToQuestionIndex(activeQuestionIdx - 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [stage, currentQuestionId, activeQuestionIdx, toggleFlag, navigateToQuestionIndex]);

  // Right-click handler inside passage & question sheet: Highlight / Clear / Notes
  const handleExamContextMenu = useCallback(
    (e: React.MouseEvent) => {
      if (stage !== 'active') return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl && (targetEl.tagName === 'INPUT' || targetEl.tagName === 'TEXTAREA')) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      const markedSpan = targetEl?.closest('[data-highlight-text]') as HTMLElement | null;
      const markedText = markedSpan?.getAttribute('data-highlight-text')?.trim() || '';
      const selectionText = typeof window !== 'undefined' ? (window.getSelection()?.toString() || '').trim() : '';
      const resolvedText = selectionText || markedText || resolveWordAtPoint(e.clientX, e.clientY);

      if (!resolvedText) {
        setContextMenu({
          x: e.clientX,
          y: e.clientY,
          text: '',
          partNumber: activePart,
          isHighlighted: false
        });
        return;
      }

      const isAlreadyHighlighted =
        Boolean(markedText) ||
        highlights.some((h) => decodeHighlight(h).text.toLowerCase() === resolvedText.toLowerCase());

      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        text: resolvedText.slice(0, 160),
        partNumber: activePart,
        isHighlighted: isAlreadyHighlighted
      });
    },
    [stage, activePart, highlights]
  );

  const handleApplyHighlight = useCallback((phrase: string, color: HighlighterColorId = highlighterColor) => {
    const clean = phrase.trim();
    if (!clean) return;
    setHighlighterColor(color);
    setHighlights((prev) => [
      ...prev.filter((h) => decodeHighlight(h).text.toLowerCase() !== clean.toLowerCase()),
      encodeHighlight(clean, color)
    ]);
    if (typeof window !== 'undefined') {
      window.getSelection()?.removeAllRanges();
    }
    setContextMenu(null);
  }, [highlighterColor]);

  const handleRemoveHighlight = useCallback((phrase: string) => {
    const clean = phrase.trim().toLowerCase();
    if (!clean) return;
    setHighlights((prev) => prev.filter((h) => decodeHighlight(h).text.toLowerCase() !== clean));
    setContextMenu(null);
  }, []);

  const handleOpenNoteForQuote = useCallback((quote: string) => {
    setNoteQuoteDraft(quote.trim());
    setShowNotesDrawer(true);
    setContextMenu(null);
    if (typeof window !== 'undefined') {
      window.getSelection()?.removeAllRanges();
      window.setTimeout(() => noteInputRef.current?.focus(), 60);
    }
  }, []);

  const handleSaveNote = useCallback(() => {
    const clean = noteTextDraft.trim();
    if (!clean) return;
    const item: ReadingNoteItem = {
      id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      partNumber: activePart,
      selectedQuote: noteQuoteDraft.trim(),
      text: clean,
      createdAt: formatTimerMMSS(timeRemainingSec)
    };
    setNotes((prev) => [item, ...prev]);
    setNoteTextDraft('');
    setNoteQuoteDraft('');
  }, [noteTextDraft, activePart, noteQuoteDraft, timeRemainingSec]);

  // Highlight renderer preserving exact text integrity
  const renderHighlightedText = useCallback(
    (text: string): React.ReactNode => {
      if (!text || highlights.length === 0) return text;
      const matching = highlights
        .map((h) => decodeHighlight(h))
        .filter((h) => h.text && text.toLowerCase().includes(h.text.toLowerCase()))
        .sort((a, b) => b.text.length - a.text.length);
      if (matching.length === 0) return text;

      interface Chunk {
        text: string;
        highlighted: boolean;
        color?: HighlighterColorId;
      }
      let chunks: Chunk[] = [{ text, highlighted: false }];

      matching.forEach((hl) => {
        const escaped = hl.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`(${escaped})`, 'gi');
        const nextChunks: Chunk[] = [];
        chunks.forEach((chunk) => {
          if (chunk.highlighted) {
            nextChunks.push(chunk);
            return;
          }
          const parts = chunk.text.split(regex);
          parts.forEach((part) => {
            if (!part) return;
            if (part.toLowerCase() === hl.text.toLowerCase()) {
              nextChunks.push({ text: part, highlighted: true, color: hl.color });
            } else {
              nextChunks.push({ text: part, highlighted: false });
            }
          });
        });
        chunks = nextChunks;
      });

      return chunks.map((chunk, idx) =>
        chunk.highlighted ? (
          <mark
            key={idx}
            data-highlight-text={chunk.text}
            className={`bs-annotation-highlight ${highlighterMarkClass(chunk.color ?? 'yellow')} px-0.5 rounded-[1px]`}
          >
            {chunk.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{chunk.text}</React.Fragment>
        )
      );
    },
    [highlights]
  );

  // Start Test from Info screen (fresh or resume auto-saved draft)
  const handleStartTest = (resume: boolean) => {
    hasSubmittedRef.current = false;
    triggered10mFlashRef.current = false;
    triggered5mFlashRef.current = false;

    if (resume && savedDraft && savedDraft.setId === activeSet.id) {
      setActivePart(savedDraft.activePart || 1);
      setActiveQuestionIdx(savedDraft.activeQuestionIdx || 0);
      setUserAnswers(savedDraft.userAnswers || {});
      setFlaggedQuestions(new Set(savedDraft.flaggedQuestions || []));
      setHighlights(savedDraft.highlights || []);
      setNotes(savedDraft.notes || []);
      // Absolute deadline: time away counts; an expired resume
      // auto-submits via the countdown instead of granting a new clock.
      const resolved = resolveExamDeadline({
        deadlineAt: savedDraft.deadlineAt ?? null,
        remainingSec: savedDraft.timeRemainingSec,
        savedAt: savedDraft.updatedAt ?? null,
        durationSec: READING_EXAM_DURATION_SEC,
        now: Date.now(),
      });
      setTimeRemainingSec(resolved.remainingSec);
      endTimeRef.current = resolved.deadlineAt;
    } else {
      clearReadingExamDraft();
      setActivePart(1);
      setActiveQuestionIdx(0);
      setUserAnswers({});
      setFlaggedQuestions(new Set());
      setHighlights([]);
      setNotes([]);
      setTimeRemainingSec(READING_EXAM_DURATION_SEC);
      endTimeRef.current = Date.now() + READING_EXAM_DURATION_SEC * 1000;
    }

    setEvaluationResult(null);
    setStage('active');
  };

  // Visual theme tokens matching CD-IELTS background/contrast settings
  const palette = useMemo(() => {
    switch (colorScheme) {
      case 'black-on-yellow':
        return {
          root: 'bg-[#FFF100] text-black',
          header: 'bg-[#FFEE33] text-black border-black',
          subBar: 'bg-[#FFE600] text-black border-black',
          paneBg: 'bg-[#FFF100] text-black',
          cardBg: 'bg-[#FFF777] text-black border-black',
          btn: 'border-black bg-[#FFF999] text-black hover:bg-[#FFE600]',
          footer: 'bg-[#FFE600] text-black border-black',
          border: 'border-black'
        };
      case 'yellow-on-black':
        return {
          root: 'bg-black text-[#FFF100]',
          header: 'bg-[#111111] text-[#FFF100] border-[#FFF100]',
          subBar: 'bg-[#181818] text-[#FFF100] border-[#FFF100]',
          paneBg: 'bg-black text-[#FFF100]',
          cardBg: 'bg-[#0D0D0D] text-[#FFF100] border-[#FFF100]',
          btn: 'border-[#FFF100] bg-[#1A1A1A] text-[#FFF100] hover:bg-[#2A2A00]',
          footer: 'bg-[#111111] text-[#FFF100] border-[#FFF100]',
          border: 'border-[#FFF100]'
        };
      case 'white-on-black':
        return {
          root: 'bg-black text-white',
          header: 'bg-[#111111] text-white border-white',
          subBar: 'bg-[#181818] text-white border-white',
          paneBg: 'bg-black text-white',
          cardBg: 'bg-[#111111] text-white border-white',
          btn: 'border-white bg-[#1F1F1F] text-white hover:bg-[#2C2C2C]',
          footer: 'bg-[#111111] text-white border-white',
          border: 'border-white'
        };
      case 'standard':
      default:
        return {
          root: 'bg-[#EAEEF2] text-[#111827]',
          header: 'bg-white text-[#111827] border-[#CBD5E1]',
          subBar: 'bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]',
          paneBg: 'bg-[#EAEEF2] text-[#111827]',
          cardBg: 'bg-white text-[#111827] border-[#CBD5E1]',
          btn: 'border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F1F5F9]',
          footer: 'bg-[#F8FAFC] text-[#111827] border-[#CBD5E1]',
          border: 'border-[#CBD5E1]'
        };
    }
  }, [colorScheme]);

  const fontSizeClass =
    zoomLevel === '150%' ? 'text-lg' : zoomLevel === '125%' ? 'text-[17px]' : 'text-[15px]';

  // Timer flash state: flashes at 10-minute mark window (10:00 -> 09:00) and continuously from 05:00 -> 00:00
  const timerWarningState: '5m' | '10m' | 'none' =
    timeRemainingSec <= 300 ? '5m' : timeRemainingSec <= 600 ? '10m' : 'none';
  const shouldFlashTimer =
    timeRemainingSec <= 300 || (timeRemainingSec <= 600 && timeRemainingSec > 540);

  const answeredCount = allQuestions.filter((q) => Boolean(userAnswers[q.id]?.trim())).length;
  const partEntries = useMemo(
    () =>
      ([1, 2, 3] as const).map((partNum) => {
        const items = allQuestions
          .map((q, globalIdx) => ({ q, globalIdx, displayNum: globalIdx + 1 }))
          .filter(({ q, globalIdx }) => getReadingPartForQuestionIndex(q, globalIdx) === partNum);
        return {
          partNum,
          items,
          answered: items.filter(({ q }) => Boolean(userAnswers[q.id]?.trim())).length
        };
      }),
    [allQuestions, userAnswers]
  );

  // =========================================================================
  // 1. PRE-TEST INFO SCREEN (WITH TEST SELECTOR & START TEST BUTTON)
  // =========================================================================
  if (stage === 'info') {
    const matchingDraft = savedDraft && savedDraft.setId === activeSet.id ? savedDraft : null;

    return (
      <div
        data-testid="reading-exam-info-screen"
        className={`${overlayClassName} bg-[#EAEEF2] text-[#111827] flex flex-col font-sans overflow-hidden`}
      >
        <header className="h-12 px-4 sm:px-6 bg-white border-b border-[#CBD5E1] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="min-h-11 px-2.5 py-1 rounded border border-[#CBD5E1] bg-white hover:bg-[#F1F5F9] text-xs font-semibold text-[#334155] flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Exit</span>
              </button>
            )}
            <span className="px-2.5 py-0.5 rounded bg-[#1E293B] text-white text-[11px] font-mono font-bold uppercase tracking-wider">
              CD Exam Mock Test
            </span>
          </div>

          <div className="text-xs font-semibold text-[#475569] tabular-nums">
            {candidateName} · ID {candidateId}
          </div>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-8">
          <div className="max-w-3xl mx-auto bg-white border border-[#CBD5E1] rounded-md shadow-2xs overflow-hidden">
            <div className="px-6 py-4 bg-[#1E293B] text-white flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-300">
                  IELTS on Computer · Candidate Information
                </div>
                <h1 className="text-xl font-bold mt-0.5">
                  IELTS {activeSet.format} Reading
                </h1>
              </div>
              <div className="text-right font-mono text-xs text-slate-200 tabular-nums">
                <div>Time allowed: 60 minutes</div>
                <div>40 questions · 3 parts</div>
              </div>
            </div>

            <div className="p-6 space-y-6">
              {/* Select Test Paper (Only permitted on Info screen before Start Test) */}
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-[#334155]">
                  Select Reading Test Paper
                </div>
                <MockSetCardsPicker
                  variant="exam"
                  testIdPrefix="reading-exam-set-card"
                  selectedId={selectedSetId}
                  onSelect={(nextSetId) => {
                    setSelectedSetId(nextSetId);
                    replaceSetIdInUrl(nextSetId);
                  }}
                  items={sets.map((s) => {
                    const draft = loadReadingExamDraft(s.id);
                    const savedCount = draft
                      ? Object.values(draft.userAnswers || {}).filter((v) => String(v).trim().length > 0).length
                      : 0;
                    return {
                      id: s.id,
                      title: s.title,
                      format: s.format,
                      questionCount: 40,
                      draftSummary: draft ? `Saved Draft · ${savedCount}/40` : null,
                    };
                  })}
                />
                <p className="text-xs text-[#64748B]">
                  Test selection and module settings are locked once you start the test.
                </p>
              </div>

              {/* Official Instructions to Candidates */}
              <div className="p-4 rounded border border-[#CBD5E1] bg-[#F8FAFC] space-y-2.5 text-xs sm:text-sm text-[#1E293B]">
                <div className="font-bold uppercase text-xs tracking-wider text-[#0F172A]">
                  Instructions to Candidates
                </div>
                <ul className="list-disc pl-5 space-y-1.5 leading-relaxed">
                  <li>
                    <strong>Split-Screen Layout:</strong> The reading passage appears on the left and all questions for the active passage appear on the right. Each panel scrolls independently.
                  </li>
                  <li>
                    <strong>Navigation:</strong> Use the 40-question bar and arrows at the bottom to move between questions and switch between Parts 1–3.
                  </li>
                  <li>
                    <strong>Review Flag:</strong> Mark a question for review using the Review control — its indicator in the bottom bar changes from a square to a circle.
                  </li>
                  <li>
                    <strong>Highlight &amp; Notes:</strong> Select any text in the passage or questions and right-click to highlight or add a note.
                  </li>
                  <li>
                    <strong>Timing &amp; Auto-Submit:</strong> You have 60 minutes. The top-centre timer flashes at 10 minutes and 5 minutes remaining. Your answers auto-save continuously and auto-submit when time expires.
                  </li>
                </ul>
              </div>

              {/* Resume Auto-Saved Attempt Notice */}
              {matchingDraft && (() => {
                const live = draftRemainingSec(
                  matchingDraft,
                  READING_EXAM_DURATION_SEC,
                  infoNowMs
                );
                return (
                <div className="p-3.5 rounded border border-amber-400 bg-amber-50 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
                  <div>
                    <strong>Auto-saved session found:</strong>{' '}
                    {Object.values(matchingDraft.userAnswers || {}).filter((v) => String(v).trim().length > 0).length}
                    /40 answered ·{' '}
                    {live.expired
                      ? 'time expired while you were away — resuming will auto-submit your saved answers.'
                      : `${formatTimerMMSS(live.remainingSec)} remaining (the exam clock keeps running while you are away).`}
                  </div>
                  <button
                    type="button"
                    data-testid="reading-resume-test-btn"
                    onClick={() => handleStartTest(true)}
                    className="min-h-11 px-3.5 py-1.5 rounded bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer"
                  >
                    Resume Saved Attempt
                  </button>
                </div>
                );
              })()}

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0]">
                <span className="text-xs text-[#64748B]">
                  Exam mode simulation — no audio beeps, notifications, or practice hints during the test.
                </span>

                <button
                  type="button"
                  data-testid="reading-start-test-btn"
                  onClick={() => handleStartTest(false)}
                  className="min-h-11 px-6 py-2.5 rounded bg-[#0066CC] hover:bg-[#0052A3] text-white font-bold text-sm cursor-pointer transition shadow-2xs"
                >
                  Start Test
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. CLOSED / SUBMITTED SCREEN (AUTO-SUBMIT AT EXPIRY OR MANUAL FINISH)
  // =========================================================================
  if ((stage === 'submitted' || stage === 'closed') && evaluationResult) {
    const filteredDetails = evaluationResult.details.filter((d) => {
      if (reviewFilter === 'incorrect') return d.userAnswer.length > 0 && !d.isCorrect;
      if (reviewFilter === 'unanswered') return d.userAnswer.length === 0;
      return true;
    });

    return (
      <div
        data-testid={stage === 'closed' ? 'reading-exam-closed-screen' : 'reading-exam-results-screen'}
        className={`${overlayClassName} bg-[#EAEEF2] text-[#111827] flex flex-col font-sans overflow-hidden`}
      >
        <header className="h-12 px-4 sm:px-6 bg-white border-b border-[#CBD5E1] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="px-2.5 py-0.5 rounded bg-[#1E293B] text-white text-[11px] font-mono font-bold uppercase tracking-wider">
              CD Exam Mock Test
            </span>
            <span className="text-xs sm:text-sm font-semibold text-[#334155]">
              {stage === 'closed' ? 'Test Expired · Auto-Submitted' : 'Test Submitted'}
            </span>
          </div>

          <button
            type="button"
            data-testid="reading-close-exam-btn"
            onClick={() => (onBack ? onBack() : setStage('info'))}
            className="min-h-11 px-3.5 py-1.5 rounded bg-[#1E293B] hover:bg-[#0F172A] text-white text-xs font-bold cursor-pointer"
          >
            Close
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="max-w-4xl mx-auto space-y-5">
            <div className="bg-white border border-[#CBD5E1] rounded-md p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
                <div>
                  <div className="text-xs font-mono uppercase tracking-wider text-[#64748B]">
                    {activeSet.title} · {activeSet.format} Reading
                  </div>
                  <h1 className="text-xl sm:text-2xl font-bold text-[#0F172A] mt-0.5">
                    {stage === 'closed'
                      ? 'Time Expired — Answers Auto-Submitted & Exam Closed'
                      : 'Reading Test Completed'}
                  </h1>
                </div>

                <div className="flex items-center gap-4 tabular-nums">
                  <div className="px-4 py-2 rounded bg-[#F1F5F9] border border-[#CBD5E1] text-center">
                    <div className="text-[10px] font-mono uppercase text-[#64748B]">Raw Score</div>
                    <div className="text-xl font-bold text-[#0F172A]">
                      {evaluationResult.correctCount} / {evaluationResult.totalQuestions}
                    </div>
                  </div>
                  <div className="px-4 py-2 rounded bg-[#0066CC] text-white text-center">
                    <div className="text-[10px] font-mono uppercase text-blue-100">Reading Band</div>
                    <div className="text-xl font-bold">{evaluationResult.bandScore.toFixed(1)}</div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                {([1, 2, 3] as const).map((p) => (
                  <div key={p} className="p-3 rounded border border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between">
                    <span className="font-bold text-[#334155]">Part {p}</span>
                    <span className="font-mono font-bold tabular-nums text-[#0F172A]">
                      {evaluationResult.perPart[p].correct} / {evaluationResult.perPart[p].total}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Post-Submission Answer Key & Review */}
            <div className="bg-white border border-[#CBD5E1] rounded-md p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold uppercase tracking-wider text-[#0F172A]">
                  Question-by-Question Review (40 Questions)
                </h2>
                <div className="flex items-center gap-1.5 text-xs">
                  {(['all', 'incorrect', 'unanswered'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setReviewFilter(f)}
                      className={`min-h-11 px-2.5 py-1 rounded border font-semibold capitalize cursor-pointer ${
                        reviewFilter === f
                          ? 'bg-[#1E293B] text-white border-[#1E293B]'
                          : 'bg-white text-[#475569] border-[#CBD5E1] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-[#E2E8F0]">
                {filteredDetails.map((item) => (
                  <div key={item.questionId} className="py-3 space-y-1 text-xs sm:text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div className="font-semibold text-[#0F172A]">
                        <span className="inline-block w-8 font-mono text-[#64748B]">Q{item.questionNumber}</span>
                        {item.prompt}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-bold shrink-0 ${
                          item.isCorrect
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : item.userAnswer
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-slate-100 text-slate-600 border border-slate-200'
                        }`}
                      >
                        {item.isCorrect ? 'Correct' : item.userAnswer ? 'Incorrect' : 'Unanswered'}
                      </span>
                    </div>
                    <div className="pl-8 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#475569]">
                      <span>
                        Your answer:{' '}
                        <strong className={item.isCorrect ? 'text-emerald-700' : 'text-rose-700'}>
                          {item.userAnswer || '(blank)'}
                        </strong>
                      </span>
                      <span>
                        Key answer: <strong className="text-[#0F172A]">{item.correctAnswer}</strong>
                      </span>
                    </div>
                    {item.explanation && (
                      <p className="pl-8 text-xs text-[#64748B] leading-relaxed">{item.explanation}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3. ACTIVE CD EXAM MOCK TEST WORKSPACE (INSPERA LAYOUT — ZERO BEEPS/TOASTS/GAMIFICATION)
  // =========================================================================
  const isCurrentFlagged = flaggedQuestions.has(currentQuestionId);

  return (
    <div
      data-testid="reading-exam-active-workspace"
      className={`${overlayClassName} flex flex-col ${palette.root} font-sans overflow-hidden select-none`}
    >
      {/* Top Bar: Candidate + CD Exam Mock badge on left, Flashing Timer at TOP CENTRE, Hide/Help/Settings/Submit on right */}
      <header
        className={`flex min-h-12 w-full flex-wrap items-center gap-x-2 gap-y-1 border-b px-2.5 py-1 shrink-0 z-20 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:px-5 ${palette.header}`}
      >
        {/* Left: Exit + Candidate ID + Mode Label (NO module tabs, NO set selector) */}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            data-testid="reading-exit-btn"
            onClick={() => setShowExitModal(true)}
            className={`min-h-11 px-2.5 py-1 text-xs font-medium rounded border cursor-pointer shrink-0 flex items-center gap-1 ${palette.btn}`}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Exit</span>
          </button>

          <span className="hidden px-2 py-0.5 rounded bg-[#1E293B] text-white text-[10px] font-mono font-bold uppercase tracking-wider shrink-0 min-[560px]:inline">
            CD Exam Mock Test
          </span>

          <span className="hidden lg:inline truncate text-xs font-semibold opacity-80 tabular-nums">
            {candidateName} ({candidateId}) · {lastSavedLabel}
          </span>
        </div>

        {/* Top Centre: Official Countdown Timer (Flashes at 10m & 5m) */}
        <div className="flex items-center justify-center">
          <div
            data-testid="reading-exam-timer"
            data-timer-warning={timerWarningState}
            data-timer-flashing={shouldFlashTimer ? 'true' : 'false'}
            className={`flex items-center gap-2 px-3.5 py-1 rounded border text-xs sm:text-sm font-mono font-bold tabular-nums whitespace-nowrap transition-colors ${
              shouldFlashTimer ? 'reading-timer-flash' : ''
            } ${
              timerWarningState === '5m'
                ? 'bg-rose-600 text-white border-rose-700'
                : timerWarningState === '10m'
                ? 'bg-amber-400 text-black border-amber-600'
                : colorScheme === 'standard'
                ? 'bg-[#F8FAFC] text-[#0F172A] border-[#CBD5E1]'
                : 'bg-black/30 text-current border-current'
            }`}
          >
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>{isTimerHidden ? 'Timer hidden' : formatTimerMMSS(timeRemainingSec)}</span>
            {timerWarningState !== 'none' && !isTimerHidden && (
              <span className="hidden sm:inline text-[10px] uppercase tracking-wider font-bold">
                {timerWarningState === '5m' ? '· 5 min alert' : '· 10 min alert'}
              </span>
            )}
          </div>
        </div>

        {/* Right: Hide, Help, Settings (Font size + Background), Notes, Finish Test */}
        <div className="relative flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1.5 sm:gap-2">
          <button
            type="button"
            data-testid="reading-hide-timer-btn"
            onClick={() => setIsTimerHidden((v) => !v)}
            className={`min-h-11 px-2.5 py-1 text-xs font-medium rounded border cursor-pointer whitespace-nowrap ${palette.btn}`}
          >
            {isTimerHidden ? 'Show' : 'Hide'}
          </button>

          <button
            type="button"
            data-testid="reading-notes-drawer-btn"
            onClick={() => setShowNotesDrawer((v) => !v)}
            className={`min-h-11 hidden md:inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border cursor-pointer whitespace-nowrap ${
              showNotesDrawer ? 'bg-[#0066CC] text-white border-[#0066CC]' : palette.btn
            }`}
            title="View Notes & Highlights"
          >
            <StickyNote className="w-3.5 h-3.5" />
            <span>Notes{notes.length > 0 ? ` (${notes.length})` : ''}</span>
          </button>

          <button
            type="button"
            data-testid="reading-help-btn"
            onClick={() => setShowHelpModal(true)}
            className={`min-h-11 inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border cursor-pointer whitespace-nowrap ${palette.btn}`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Help</span>
          </button>

          <div className="relative" ref={settingsRef}>
            <button
              type="button"
              data-testid="reading-settings-btn"
              onClick={() => setShowSettingsMenu((v) => !v)}
              aria-expanded={showSettingsMenu}
              className={`min-h-11 inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border cursor-pointer whitespace-nowrap ${
                showSettingsMenu ? 'bg-[#1E293B] text-white border-[#1E293B]' : palette.btn
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Settings</span>
            </button>

            {showSettingsMenu && (
              <div
                data-testid="reading-settings-panel"
                className="absolute right-0 mt-1.5 w-72 max-w-[calc(100vw-1.25rem)] max-h-[80dvh] overflow-y-auto bg-white text-[#111827] border border-[#CBD5E1] rounded-md shadow-xl p-3.5 space-y-3.5 z-50 text-xs font-sans"
              >
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
                  <span className="font-bold text-xs text-[#0F172A]">Test Settings</span>
                  <button
                    type="button"
                    onClick={() => setShowSettingsMenu(false)}
                    className="min-h-11 p-0.5 hover:bg-slate-100 rounded cursor-pointer"
                    aria-label="Close Settings"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Font Size */}
                <div className="space-y-1.5">
                  <div className="font-semibold text-[#475569]">Font Size</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['100%', '125%', '150%'] as ZoomLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        data-testid={`reading-font-${lvl}`}
                        onClick={() => setZoomLevel(lvl)}
                        className={`min-h-11 py-1.5 rounded border text-xs font-semibold cursor-pointer ${
                          zoomLevel === lvl
                            ? 'bg-[#0066CC] text-white border-[#0066CC]'
                            : 'bg-white text-[#334155] border-[#CBD5E1] hover:bg-slate-50'
                        }`}
                      >
                        {lvl === '100%' ? 'Standard' : lvl === '125%' ? 'Large' : 'Extra Large'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Background / Colour Scheme */}
                <div className="space-y-1.5">
                  <div className="font-semibold text-[#475569]">Background &amp; Contrast</div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {(
                      [
                        { id: 'standard', label: 'Standard (Black on White)' },
                        { id: 'black-on-yellow', label: 'Black on Yellow' },
                        { id: 'yellow-on-black', label: 'Yellow on Black' },
                        { id: 'white-on-black', label: 'White on Black' }
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`reading-bg-${opt.id}`}
                        onClick={() => setColorScheme(opt.id)}
                        className={`min-h-11 w-full px-2.5 py-1.5 rounded border text-left font-medium flex items-center justify-between cursor-pointer ${
                          colorScheme === opt.id
                            ? 'bg-[#0066CC] text-white border-[#0066CC]'
                            : 'bg-white text-[#334155] border-[#CBD5E1] hover:bg-slate-50'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {colorScheme === opt.id && <Check className="w-3.5 h-3.5" />}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="reading-submit-test-btn"
            onClick={() => setShowSubmitModal(true)}
            className="min-h-11 px-3 py-1 bg-[#1E293B] hover:bg-[#0F172A] text-white font-semibold text-xs rounded cursor-pointer whitespace-nowrap"
          >
            Submit
          </button>
        </div>
      </header>

      {/* Active Part Instruction Banner */}
      <div className={`w-full px-3 sm:px-5 py-1.5 border-b shrink-0 text-xs ${palette.subBar}`}>
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2 font-medium">
            <span className="font-bold">
              {activeSet.format === 'General Training' ? `Section ${activePart}` : `Part ${activePart}`}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              Read the text and answer questions {activePartBundle.startQuestionNum}–{activePartBundle.endQuestionNum}.
            </span>
          </div>
          <span className="hidden sm:inline text-[11px] opacity-75">
            Right-click selected text to Highlight or Add Note
          </span>
        </div>
      </div>

      {/* Narrow Screen Mobile Switcher */}
      <div className={`md:hidden w-full flex border-b shrink-0 text-xs ${palette.header}`}>
        <button
          type="button"
          onClick={() => setMobilePane('left')}
          className={`min-h-11 flex-1 py-2 font-bold border-b-2 cursor-pointer flex items-center justify-center gap-1.5 ${
            mobilePane === 'left' ? 'border-[#0066CC] text-[#0066CC] bg-[#EBF3FE]' : 'border-transparent opacity-70'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>Passage {activePart}</span>
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('right')}
          className={`min-h-11 flex-1 py-2 font-bold border-b-2 cursor-pointer flex items-center justify-center gap-1.5 ${
            mobilePane === 'right' ? 'border-[#0066CC] text-[#0066CC] bg-[#EBF3FE]' : 'border-transparent opacity-70'
          }`}
        >
          <span className="tabular-nums">
            Questions {activePartBundle.startQuestionNum}–{activePartBundle.endQuestionNum} ({answeredCount}/40)
          </span>
        </button>
      </div>

      {/* ================= SPLIT SCREEN: LEFT PASSAGE & RIGHT ALL QUESTIONS (INDEPENDENT SCROLL) ================= */}
      <div
        ref={splitContainerRef}
        style={{
          ['--cd-left-width' as string]: `${leftPanePercent}%`,
          ['--cd-right-width' as string]: `${100 - leftPanePercent}%`
        }}
        className="flex-1 w-full flex flex-col md:flex-row overflow-hidden relative min-h-0"
      >
        {/* LEFT PANE: Active Reading Passage (Independent Scroll + Right-Click Highlight/Notes) */}
        <div
          ref={leftPaneScrollRef}
          data-testid="reading-left-passage"
          onContextMenu={handleExamContextMenu}
          className={`${
            mobilePane === 'left'
              ? 'flex w-full md:w-[var(--cd-left-width)] h-full'
              : 'hidden md:flex md:w-[var(--cd-left-width)] h-full'
          } min-h-0 overflow-y-auto flex-col border-b md:border-b-0 md:border-r p-4 sm:p-5 ${palette.paneBg} ${palette.border}`}
        >
          <article className={`mx-auto w-full min-w-0 max-w-[760px] break-words border shadow-2xs p-3.5 sm:p-7 space-y-5 ${palette.cardBg}`}>
            <header className={`border-b pb-3 space-y-1 ${palette.border}`}>
              <div className="text-xs font-semibold uppercase tracking-wide opacity-70">
                {activePartBundle.badge}
              </div>
              <h1 className="text-lg sm:text-xl font-bold leading-snug tracking-tight">
                {activePartBundle.title}
              </h1>
            </header>

            <div className={`space-y-4 leading-relaxed select-text ${fontSizeClass}`}>
              {activePartBundle.paragraphs.map((paragraph, pIdx) => {
                const tagMatch = paragraph.match(/^(\[[A-Z]\])\s+([\s\S]+)$/);
                return (
                  <p key={pIdx} className="leading-[1.72]">
                    {tagMatch ? (
                      <>
                        <span className="font-bold mr-2">{tagMatch[1]}</span>
                        {renderHighlightedText(tagMatch[2])}
                      </>
                    ) : (
                      renderHighlightedText(paragraph)
                    )}
                  </p>
                );
              })}
            </div>
          </article>
        </div>

        {/* Desktop Draggable Splitter */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize passage and questions panels"
          aria-valuemin={28}
          aria-valuemax={72}
          aria-valuenow={Math.round(leftPanePercent)}
          tabIndex={0}
          data-testid="reading-split-divider"
          title="Drag (mouse or touch) or double-click to reset 50/50"
          onMouseDown={(e) => {
            e.preventDefault();
            setIsDraggingSplitter(true);
          }}
          onTouchStart={() => setIsDraggingSplitter(true)}
          onDoubleClick={() => {
            setLeftPanePercent(50);
            try {
              localStorage.setItem('cdielts_reading_split_pct', '50');
            } catch {}
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setLeftPanePercent((p) => Math.max(28, p - 4));
            if (e.key === 'ArrowRight') setLeftPanePercent((p) => Math.min(72, p + 4));
          }}
          className={`hidden md:flex w-2 hover:w-2.5 cursor-col-resize items-center justify-center shrink-0 transition-colors ${
            isDraggingSplitter ? 'bg-[#0066CC]' : 'bg-[#CBD5E1] hover:bg-[#94A3B8]'
          }`}
        >
          <div className="w-0.5 h-10 rounded-full bg-[#475569]/60" />
        </div>

        {/* RIGHT PANE: ALL Questions for Active Passage (Independent Scroll + Right-Click Highlight/Notes) */}
        <div
          ref={rightPaneScrollRef}
          data-testid="reading-right-questions"
          onContextMenu={handleExamContextMenu}
          className={`${
            mobilePane === 'right'
              ? 'flex w-full md:w-[var(--cd-right-width)] h-full'
              : 'hidden md:flex md:w-[var(--cd-right-width)] h-full'
          } min-h-0 overflow-y-auto flex-col p-0`}
        >
          <CDIELTSReadingSheet
            readingPart={activePart}
            allReadingQuestions={allQuestions}
            examFormat={activeSet.format}
            userAnswers={userAnswers}
            flaggedQuestions={flaggedQuestions}
            activeQuestionId={currentQuestionId}
            colorScheme={colorScheme}
            zoomLevel={zoomLevel}
            onAnswerChange={(qId, value) => {
              setUserAnswers((prev) => ({ ...prev, [qId]: value }));
            }}
            onToggleFlag={toggleFlag}
            onFocusQuestion={(_qId, globalIdx) => {
              setActiveQuestionIdx(globalIdx);
            }}
            renderHighlightedText={renderHighlightedText}
            scrollTrigger={scrollTrigger}
          />
        </div>

        {/* Margin Notes Side Panel (Opened via Right-Click "Notes" or Top Bar) */}
        {showNotesDrawer && (
          <aside
            data-testid="reading-notes-drawer"
            className="w-80 sm:w-96 h-full border-l border-[#94A3B8] bg-white text-[#111827] flex flex-col p-4 shadow-2xl z-30 shrink-0 select-text"
          >
            <div className="flex items-center justify-between border-b border-[#CBD5E1] pb-2 mb-3">
              <div className="flex items-center gap-1.5 font-bold text-xs uppercase text-[#0F172A]">
                <StickyNote className="w-4 h-4 text-amber-600" />
                <span>Notes &amp; Highlights</span>
              </div>
              <button
                type="button"
                onClick={() => setShowNotesDrawer(false)}
                className="min-h-11 p-1 hover:bg-slate-100 rounded cursor-pointer"
                aria-label="Close Notes panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 p-3 border border-[#CBD5E1] bg-[#F8FAFC] rounded mb-4">
              {noteQuoteDraft && (
                <div className="text-[11px] italic bg-yellow-100 text-black p-2 border-l-2 border-amber-500 flex items-start justify-between gap-2">
                  <span>&ldquo;{noteQuoteDraft}&rdquo;</span>
                  <button
                    type="button"
                    onClick={() => setNoteQuoteDraft('')}
                    className="min-h-11 text-slate-500 hover:text-black cursor-pointer shrink-0"
                    aria-label="Clear quote"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}
              <textarea
                ref={noteInputRef}
                data-testid="reading-note-textarea"
                value={noteTextDraft}
                onChange={(e) => setNoteTextDraft(e.target.value)}
                placeholder="Write a note for this section..."
                className="w-full p-2 border border-[#94A3B8] rounded bg-white text-[#111827] text-xs h-20 outline-none focus:border-[#0066CC] resize-none"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  data-testid="reading-save-note-btn"
                  onClick={handleSaveNote}
                  className="min-h-11 px-3 py-1.5 rounded bg-[#0066CC] hover:bg-[#0052A3] text-white font-semibold text-xs cursor-pointer"
                >
                  Save Note
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1 text-xs">
              <div className="font-bold uppercase text-[11px] text-[#475569]">
                Saved Notes ({notes.length})
              </div>
              {notes.length === 0 ? (
                <p className="text-[#64748B] italic">
                  Right-click selected text in the passage or questions and choose &ldquo;Notes&rdquo; to attach a note.
                </p>
              ) : (
                notes.map((n) => (
                  <div key={n.id} className="p-2.5 border border-[#CBD5E1] rounded bg-amber-50/60 space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#64748B]">
                      <span>Part {n.partNumber} · {n.createdAt} left</span>
                      <button
                        type="button"
                        onClick={() => setNotes((prev) => prev.filter((item) => item.id !== n.id))}
                        className="min-h-11 text-rose-700 hover:underline cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                    {n.selectedQuote && (
                      <div className="text-[11px] italic text-[#334155] border-l-2 border-amber-400 pl-2">
                        &ldquo;{n.selectedQuote}&rdquo;
                      </div>
                    )}
                    <p className="font-medium text-[#0F172A]">{n.text}</p>
                  </div>
                ))
              )}

              {highlights.length > 0 && (
                <div className="pt-3 border-t border-[#E2E8F0] space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold uppercase text-[11px] text-[#475569]">
                      Highlights ({highlights.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setHighlights([])}
                      className="min-h-11 text-[11px] text-rose-700 hover:underline cursor-pointer"
                    >
                      Clear all
                    </button>
                  </div>
                  {highlights.map((hl, idx) => (
                    <div
                      key={`${hl}-${idx}`}
                      className={`px-2 py-1.5 rounded border border-[#94A3B8] ${highlighterMarkClass(decodeHighlight(hl).color)} flex items-center justify-between gap-2`}
                    >
                      <span className="truncate">&ldquo;{decodeHighlight(hl).text}&rdquo;</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveHighlight(decodeHighlight(hl).text)}
                        className="min-h-11 text-[10px] text-rose-700 hover:underline shrink-0 cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* ================= 40-QUESTION BOTTOM BAR WITH REVIEW SQUARE->CIRCLE & ARROWS ================= */}
      <footer
        data-testid="reading-bottom-bar"
        className={`w-full border-t px-2.5 sm:px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shrink-0 select-none z-20 ${palette.footer}`}
      >
        <div className="w-full flex items-center justify-between gap-2">
          {/* Review Flag Checkbox/Button for Current Question (Square -> Circle) */}
          <button
            type="button"
            data-testid="reading-review-flag-btn"
            aria-pressed={isCurrentFlagged}
            onClick={() => toggleFlag(currentQuestionId)}
            title="Flag current question for review (changes square to circle)"
            aria-label="Review: flag current question"
            className={`min-h-11 px-2.5 py-1.5 rounded border text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 transition ${
              isCurrentFlagged
                ? 'bg-amber-100 text-amber-900 border-amber-600'
                : palette.btn
            }`}
          >
            <Flag className={`w-3.5 h-3.5 ${isCurrentFlagged ? 'fill-current text-amber-700' : ''}`} />
            <span className="hidden min-[420px]:inline">Review</span>
          </button>

          {/* All 40 Question Buttons Grouped Across Parts 1-3 */}
          <div className="flex-1 min-w-0 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="flex items-center gap-3 w-max mx-auto px-1">
              {partEntries.map((group) => {
                const isViewed = group.partNum === activePart;
                return (
                  <div key={group.partNum} className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      data-testid={`reading-part-tab-${group.partNum}`}
                      onClick={() => {
                        const first = group.items[0];
                        if (first) navigateToQuestionIndex(first.globalIdx);
                      }}
                      className={`min-h-11 px-2 py-1 text-[11px] font-bold rounded border cursor-pointer whitespace-nowrap mr-0.5 ${
                        isViewed
                          ? 'bg-[#1E293B] text-white border-[#1E293B]'
                          : palette.btn
                      }`}
                    >
                      Part {group.partNum}
                    </button>

                    {group.items.map(({ q, globalIdx, displayNum }) => {
                      const isAnswered = Boolean(userAnswers[q.id]?.trim());
                      const isFlagged = flaggedQuestions.has(q.id);
                      const isCurrent = activeQuestionIdx === globalIdx;

                      return (
                        <button
                          key={q.id}
                          type="button"
                          data-testid={`bottom-q-btn-${displayNum}`}
                          data-flagged={isFlagged ? 'true' : 'false'}
                          data-shape={isFlagged ? 'circle' : 'square'}
                          aria-current={isCurrent ? 'step' : undefined}
                          title={`Question ${displayNum} (${isAnswered ? 'Answered' : 'Unanswered'}${isFlagged ? ', Flagged for Review' : ''})`}
                          onClick={() => {
                            navigateToQuestionIndex(globalIdx);
                            if (typeof window !== 'undefined' && window.innerWidth < 768) {
                              setMobilePane('right');
                            }
                          }}
                          className={`min-h-11 min-w-11 w-11 h-11 flex items-center justify-center text-[11px] font-bold tabular-nums cursor-pointer transition shrink-0 ${
                            isFlagged ? 'rounded-full border-2' : 'rounded-[2px] border'
                          } ${
                            isFlagged
                              ? 'border-[#D97706] bg-amber-100 text-[#92400E]'
                              : isAnswered
                              ? 'bg-[#1E293B] text-white border-[#1E293B]'
                              : colorScheme === 'standard'
                              ? 'bg-white text-[#1E293B] border-[#94A3B8] hover:border-[#0066CC]'
                              : palette.btn
                          } ${isCurrent ? 'ring-2 ring-[#0066CC] ring-offset-1 z-10' : ''}`}
                        >
                          {displayNum}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Left / Right Question Step Arrows */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="reading-prev-q-btn"
              disabled={activeQuestionIdx <= 0}
              onClick={() => navigateToQuestionIndex(activeQuestionIdx - 1)}
              aria-label="Previous question"
              title="Previous Question (Alt+P)"
              className={`min-h-11 min-w-11 w-11 h-11 flex items-center justify-center rounded border cursor-pointer disabled:opacity-35 ${palette.btn}`}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              data-testid="reading-next-q-btn"
              disabled={activeQuestionIdx >= allQuestions.length - 1}
              onClick={() => navigateToQuestionIndex(activeQuestionIdx + 1)}
              aria-label="Next question"
              title="Next Question (Alt+N)"
              className="min-h-11 min-w-11 w-11 h-11 flex items-center justify-center rounded border cursor-pointer disabled:opacity-35 bg-[#1E293B] text-white border-[#1E293B] hover:bg-[#0F172A]"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </footer>

      {/* ================= RIGHT-CLICK CONTEXT MENU (HIGHLIGHT & NOTES) ================= */}
      {contextMenu && (
        <div
          data-reading-context-menu="true"
          data-testid="reading-context-menu"
          role="menu"
          aria-label="Text highlight and notes menu"
          style={{
            left: `${Math.min(Math.max(contextMenu.x, 12), (typeof window !== 'undefined' ? window.innerWidth : 1024) - 210)}px`,
            top: `${Math.min(Math.max(contextMenu.y, 12), (typeof window !== 'undefined' ? window.innerHeight : 768) - 180)}px`
          }}
          className="fixed z-50 w-52 max-w-[calc(100vw-24px)] bg-white text-[#111827] border border-[#94A3B8] rounded shadow-xl p-1 text-xs font-sans"
        >
          {contextMenu.text && (
            <div className="px-2.5 py-1 text-[10px] font-mono text-[#64748B] border-b border-[#E2E8F0] truncate">
              &ldquo;{contextMenu.text}&rdquo;
            </div>
          )}

          {contextMenu.text && (
            <div className="px-2.5 py-1.5 space-y-1.5">
              <span className="flex items-center gap-2 font-medium">
                <Highlighter className="w-3.5 h-3.5 text-amber-600" />
                <span>Highlight</span>
              </span>
              <span className="flex items-center gap-1.5" role="group" aria-label="Highlighter colour">
                {HIGHLIGHTER_COLORS.map((color) => (
                  <button
                    key={color.id}
                    type="button"
                    role="menuitem"
                    data-testid={color.id === 'yellow' ? 'context-highlight-btn' : `context-highlight-${color.id}-btn`}
                    aria-label={`Highlight in ${color.label}`}
                    title={`Highlight in ${color.label}`}
                    onClick={() => handleApplyHighlight(contextMenu.text, color.id)}
                    className={`min-h-11 min-w-11 rounded border cursor-pointer ${color.swatchClass} ${
                      highlighterColor === color.id ? 'border-[#0066CC] ring-2 ring-[#0066CC]/40' : 'border-[#94A3B8]'
                    }`}
                  />
                ))}
              </span>
            </div>
          )}

          {contextMenu.isHighlighted && contextMenu.text && (
            <button
              type="button"
              role="menuitem"
              data-testid="context-clear-highlight-btn"
              onClick={() => handleRemoveHighlight(contextMenu.text)}
              className="min-h-11 w-full px-2.5 py-2 rounded hover:bg-rose-50 text-left font-medium text-rose-700 flex items-center gap-2 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Highlight</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            data-testid="context-notes-btn"
            onClick={() => handleOpenNoteForQuote(contextMenu.text)}
            className="min-h-11 w-full px-2.5 py-2 rounded hover:bg-[#F1F5F9] text-left font-medium flex items-center gap-2 cursor-pointer"
          >
            <StickyNote className="w-3.5 h-3.5 text-[#0066CC]" />
            <span>{contextMenu.text ? 'Add Note' : 'Notes'}</span>
          </button>

          {highlights.length > 0 && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setHighlights([]);
                setContextMenu(null);
              }}
              className="min-h-11 w-full px-2.5 py-1.5 border-t border-[#E2E8F0] hover:bg-[#F1F5F9] text-left text-[11px] text-[#64748B] cursor-pointer"
            >
              Clear All Highlights
            </button>
          )}
        </div>
      )}

      {/* ================= HELP MODAL ================= */}
      {showHelpModal && (
        <div data-exam-dialog role="dialog" aria-modal="true" aria-label="Reading exam instructions" tabIndex={-1} className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div
            data-testid="reading-help-modal"
            className="bg-white text-[#111827] border border-[#CBD5E1] rounded-md max-w-lg w-full p-6 space-y-4 shadow-2xl text-xs sm:text-sm"
          >
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
              <h2 className="font-bold text-base text-[#0F172A]">
                IELTS on Computer Reading — Help
              </h2>
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="min-h-11 p-1 hover:bg-slate-100 rounded cursor-pointer"
                aria-label="Close Help"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs text-[#334155] leading-relaxed">
              <p>
                <strong>Split Screen &amp; Scrolling:</strong> The passage is on the left and all questions for the active passage are on the right. Scroll each side independently or drag the centre divider.
              </p>
              <p>
                <strong>Navigation &amp; Review Flag:</strong> Use the 1–40 bar or arrows at the bottom to jump between questions. Click <strong>Review</strong> (or the flag icon) to mark a question — its square changes to a circle.
              </p>
              <p>
                <strong>Highlight &amp; Notes:</strong> Right-click over selected text (or a word) in the passage or questions to highlight or add a note.
              </p>
              <p>
                <strong>Timer, Hide &amp; Settings:</strong> Use <strong>Hide</strong> to conceal the top-centre countdown timer and <strong>Settings</strong> to change font size or colour contrast. The clock automatically flashes at 10 minutes and 5 minutes remaining, and auto-submits when time reaches 00:00.
              </p>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="min-h-11 px-4 py-1.5 rounded bg-[#1E293B] hover:bg-[#0F172A] text-white font-semibold text-xs cursor-pointer"
              >
                Close Help
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= SUBMIT CONFIRMATION MODAL ================= */}
      {showSubmitModal && (
        <div data-exam-dialog role="dialog" aria-modal="true" aria-label="Finish reading exam confirmation" tabIndex={-1} className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-white text-[#111827] border border-[#CBD5E1] rounded-md max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
              <h2 className="font-bold text-base text-[#0F172A]">Submit Reading Test</h2>
              <button
                type="button"
                onClick={() => setShowSubmitModal(false)}
                className="min-h-11 p-1 hover:bg-slate-100 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded border border-[#CBD5E1] bg-[#F8FAFC] text-xs space-y-1 tabular-nums">
              <div>Answered: {answeredCount} of 40</div>
              <div>Unanswered: {Math.max(0, 40 - answeredCount)}</div>
              <div>Flagged for Review: {flaggedQuestions.size}</div>
              <div>Time Remaining: {formatTimerMMSS(timeRemainingSec)}</div>
            </div>

            <p className="text-xs text-[#475569]">
              Once you submit, your answers are locked and scored immediately.
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowSubmitModal(false)}
                className="min-h-11 px-3.5 py-1.5 rounded border border-[#CBD5E1] text-xs font-semibold text-[#334155] hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="reading-confirm-submit-btn"
                onClick={() => submitExam('manual')}
                className="min-h-11 px-4 py-1.5 rounded bg-[#0066CC] hover:bg-[#0052A3] text-white text-xs font-bold cursor-pointer"
              >
                Submit Test
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= EXIT CONFIRMATION MODAL ================= */}
      {showExitModal && (
        <div data-exam-dialog role="dialog" aria-modal="true" aria-label="Leave reading exam confirmation" tabIndex={-1} className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center overflow-y-auto overscroll-contain p-3 sm:p-4">
          <div className="bg-white text-[#111827] border border-[#CBD5E1] rounded-md max-w-md w-full max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain my-auto p-5 sm:p-6 space-y-4 shadow-2xl">
            <h2 className="font-bold text-base text-[#0F172A]">Leave Active Reading Test?</h2>
            <p className="text-xs text-[#475569] leading-relaxed">
              Your answers have been auto-saved, but this is a timed CD exam: the clock keeps running after you exit and does not pause. You currently have {formatTimerMMSS(timeRemainingSec)} remaining — resume from the Reading Test Info screen before it expires, or stay in the test.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowExitModal(false)}
                className="min-h-11 px-3.5 py-1.5 rounded border border-[#CBD5E1] text-xs font-semibold text-[#334155] hover:bg-slate-50 cursor-pointer"
              >
                Stay in Test
              </button>
              <button
                type="button"
                onClick={() => {
                  persistDraftNow();
                  setShowExitModal(false);
                  if (onBack) onBack();
                  else setStage('info');
                }}
                className="min-h-11 px-4 py-1.5 rounded bg-[#1E293B] hover:bg-[#0F172A] text-white text-xs font-bold cursor-pointer"
              >
                Save &amp; Exit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
