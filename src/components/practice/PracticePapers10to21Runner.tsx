import { shuffleOptionsWithKeys } from '../../utils/optionShuffle';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkCheck,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  Flag,
  LayoutGrid,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import {
  buildPracticePaper,
  isPracticePaperAnswerCorrect,
  PaperEdition,
  PaperSkill,
  PRACTICE_10_21_NOTICE,
} from '../../data/practicePapers10to21';
import { convertRawToIeltsBand } from '../../utils/cambridgeScoreBands';
import { addMistake } from '../../utils/vaultStorage';
import { soundManager } from '../../utils/audioEffects';
import {
  clearPracticePaperDraft,
  getPracticePaperDraft,
  loadSmartPaperAttempts,
  makePaperId,
  PRACTICE_10_21_ATTEMPTS_EVENT,
  saveLastPaperSelection,
  savePracticePaperDraft,
  saveSmartPaperAttempt,
  SmartPaperAttempt,
} from '../../utils/smartTestProgress';
import {
  CDContrastTheme,
  CDExamToolkitBar,
  CDTextScale,
  getCDTextScaleClass,
  getCDThemeClasses,
} from '../cdielts/CDExamToolkitBar';
import { SmartTestLibrarySelector } from './SmartTestLibrarySelector';
import {
  buildOfficialStyleTurns,
  MultiSpeakerAudioPlayer,
  parseDialogueTurns,
  playExamSectionChime,
} from '../../utils/multiSpeakerAudio';
import { OfficialAudioAttachBar } from '../audio/OfficialAudioAttachBar';
import {
  captionSpeakerDisplay,
  DEFAULT_LISTENING_SPEED,
  formatSpeedLabel,
} from '../../utils/listeningCaptions';
import { Captions } from 'lucide-react';
import { getOfficialAudio, type OfficialAudioEntry } from '../../utils/officialAudioStore';

interface PracticePapers10to21RunnerProps {
  skill: PaperSkill;
  initialVolume?: number;
  initialEdition?: PaperEdition;
  initialTestNumber?: 1 | 2 | 3 | 4;
  initialFullLength?: boolean;
  onBack?: () => void;
  onShowToast?: (msg: string) => void;
}

export const PracticePapers10to21Runner: React.FC<PracticePapers10to21RunnerProps> = ({
  skill,
  initialVolume = 21,
  initialEdition = 'Academic',
  initialTestNumber = 1,
  initialFullLength = false,
  onBack,
  onShowToast,
}) => {
  const [volume, setVolume] = useState<number>(initialVolume);
  const [edition, setEdition] = useState<PaperEdition>(initialEdition);
  const [testNumber, setTestNumber] = useState<1 | 2 | 3 | 4>(initialTestNumber);
  const [fullLength, setFullLength] = useState<boolean>(initialFullLength);

  const initialDraft = useMemo(
    () => getPracticePaperDraft(makePaperId(initialVolume, initialEdition, initialTestNumber, skill), initialFullLength),
    // Only evaluate once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const paper = useMemo(
    () => buildPracticePaper(volume, edition, testNumber, skill, { fullLength }),
    [volume, edition, testNumber, skill, fullLength]
  );

  const [activeSectionIdx, setActiveSectionIdx] = useState<number>(() =>
    initialDraft ? Math.min(paper.sections.length - 1, Math.max(0, initialDraft.activeSectionIdx)) : 0
  );
  const [showLibraryPicker, setShowLibraryPicker] = useState<boolean>(false);

  const [answers, setAnswers] = useState<Record<string, string>>(() => initialDraft?.answers || {});
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() => initialDraft?.checkedMap || {});
  const [flaggedMap, setFlaggedMap] = useState<Record<string, boolean>>(() => initialDraft?.flaggedMap || {});
  const [showTranscript, setShowTranscript] = useState<boolean>(false);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [activeTurnIdx, setActiveTurnIdx] = useState<number>(-1);
  const [activeSpeaker, setActiveSpeaker] = useState<string>('');
  // True 1.0x default (exam speed); slower/faster is the student's choice.
  const [audioRate, setAudioRate] = useState<0.8 | 1 | 1.15>(DEFAULT_LISTENING_SPEED as 1);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [showCaptions, setShowCaptions] = useState<boolean>(true);
  const [activeCaption, setActiveCaption] = useState<{ speaker: string; text: string } | null>(null);
  const [examIntroEnabled, setExamIntroEnabled] = useState<boolean>(true);
  const [activeVoiceLabel, setActiveVoiceLabel] = useState<string>('');
  const [audioProvider, setAudioProvider] = useState<'idle' | 'loading' | 'studio' | 'fallback' | 'browser'>('idle');
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(() => initialDraft?.updatedAt || null);
  const audioPlayerRef = useRef<MultiSpeakerAudioPlayer | null>(null);
  if (!audioPlayerRef.current) {
    audioPlayerRef.current = new MultiSpeakerAudioPlayer();
  }
  const officialAudioElRef = useRef<HTMLAudioElement | null>(null);

  // Interactive Countdown Timer
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    initialDraft && initialDraft.secondsLeft > 0
      ? Math.min(paper.recommendedMinutes * 60, initialDraft.secondsLeft)
      : paper.recommendedMinutes * 60
  );
  const [timerRunning, setTimerRunning] = useState<boolean>(false);

  // CD-IELTS Accessibility Toolkit
  const [theme, setTheme] = useState<CDContrastTheme>('standard');
  const [textScale, setTextScale] = useState<CDTextScale>('base');
  const [notes, setNotes] = useState<string>(() => initialDraft?.notes || '');

  // Recent Attempts (synced via shared smartTestProgress store)
  const [recentAttempts, setRecentAttempts] = useState<SmartPaperAttempt[]>([]);

  useEffect(() => {
    const sync = () => setRecentAttempts(loadSmartPaperAttempts());
    sync();
    window.addEventListener(PRACTICE_10_21_ATTEMPTS_EVENT, sync);
    return () => window.removeEventListener(PRACTICE_10_21_ATTEMPTS_EVENT, sync);
  }, []);

  // Sync last picked selection whenever target paper changes
  useEffect(() => {
    saveLastPaperSelection({
      volume,
      edition,
      testNumber,
      skill,
      fullLength,
    });
  }, [volume, edition, testNumber, skill, fullLength]);

  // Helper to hydrate a paper from saved draft (if present) or start fresh
  const loadPaperOrDraft = (
    nextVol: number,
    nextEd: PaperEdition,
    nextTest: 1 | 2 | 3 | 4,
    nextFullLength: boolean,
    opts?: { discardDraft?: boolean }
  ) => {
    audioPlayerRef.current?.stop();
    if (officialAudioElRef.current) {
      officialAudioElRef.current.pause();
      officialAudioElRef.current.currentTime = 0;
    }
    setIsSpeaking(false);
    setIsPaused(false);
    setActiveCaption(null);
    setAudioProvider('idle');
    setActiveTurnIdx(-1);
    setActiveSpeaker('');
    setActiveVoiceLabel('');
    setShowTranscript(false);
    setTimerRunning(false);

    const nextPaper = buildPracticePaper(nextVol, nextEd, nextTest, skill, {
      fullLength: nextFullLength,
    });
    if (opts?.discardDraft) {
      clearPracticePaperDraft(nextPaper.id, nextFullLength);
    }
    const existing = opts?.discardDraft
      ? null
      : getPracticePaperDraft(nextPaper.id, nextFullLength);

    if (existing) {
      setActiveSectionIdx(Math.min(nextPaper.sections.length - 1, Math.max(0, existing.activeSectionIdx)));
      setAnswers(existing.answers || {});
      setCheckedMap(existing.checkedMap || {});
      setFlaggedMap(existing.flaggedMap || {});
      setNotes(existing.notes || '');
      setSecondsLeft(
        existing.secondsLeft > 0
          ? Math.min(nextPaper.recommendedMinutes * 60, existing.secondsLeft)
          : nextPaper.recommendedMinutes * 60
      );
      setDraftSavedAt(existing.updatedAt);
    } else {
      setActiveSectionIdx(0);
      setAnswers({});
      setCheckedMap({});
      setFlaggedMap({});
      setNotes('');
      setSecondsLeft(nextPaper.recommendedMinutes * 60);
      setDraftSavedAt(null);
    }
  };

  // Auto-save active test draft on answer, check, flag, section, or notes changes
  const secondsLeftRef = useRef<number>(secondsLeft);
  secondsLeftRef.current = secondsLeft;
  const fullPaperCheckedRef = useRef<boolean>(false);

  useEffect(() => {
    const answeredCount = Object.values(answers).filter((v) => String(v || '').trim().length > 0).length;
    const hasActivity =
      answeredCount > 0 ||
      Object.values(checkedMap).some(Boolean) ||
      Object.values(flaggedMap).some(Boolean) ||
      notes.trim().length > 0;

    if (!hasActivity || fullPaperCheckedRef.current) return;

    const now = Date.now();
    savePracticePaperDraft({
      paperId: paper.id,
      volume,
      edition,
      testNumber,
      skill,
      fullLength,
      answers,
      checkedMap,
      flaggedMap,
      activeSectionIdx,
      secondsLeft: secondsLeftRef.current,
      notes,
      answeredCount,
      totalQuestions: paper.totalQuestions,
      updatedAt: now,
    });
    setDraftSavedAt(now);
  }, [answers, checkedMap, flaggedMap, activeSectionIdx, notes, paper.id, paper.totalQuestions, volume, edition, testNumber, skill, fullLength]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        const nextVal = prev <= 1 ? 0 : prev - 1;
        if (nextVal > 0 && nextVal % 5 === 0) {
          const answeredCount = Object.values(answers).filter((v) => String(v || '').trim().length > 0).length;
          if (
            answeredCount > 0 ||
            Object.values(checkedMap).some(Boolean) ||
            notes.trim().length > 0 ||
            prev < paper.recommendedMinutes * 60
          ) {
            savePracticePaperDraft({
              paperId: paper.id,
              volume,
              edition,
              testNumber,
              skill,
              fullLength,
              answers,
              checkedMap,
              flaggedMap,
              activeSectionIdx,
              secondsLeft: nextVal,
              notes,
              answeredCount,
              totalQuestions: paper.totalQuestions,
              updatedAt: Date.now(),
            });
          }
        }
        if (prev <= 1) {
          setTimerRunning(false);
          soundManager.playChimeTimeUp();
          onShowToast?.('Timer finished! Check your answers and review explanations.');
          return 0;
        }
        return nextVal;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, onShowToast, answers, checkedMap, flaggedMap, activeSectionIdx, notes, paper.id, paper.totalQuestions, paper.recommendedMinutes, volume, edition, testNumber, skill, fullLength]);

  useEffect(() => {
    const audioEl = officialAudioElRef.current;
    return () => {
      audioPlayerRef.current?.dispose();
      if (audioEl) {
        audioEl.pause();
      }
    };
  }, []);

  const allQuestions = useMemo(
    () => paper.sections.flatMap((s) => s.questions),
    [paper]
  );

  const activeSection = paper.sections[activeSectionIdx] || paper.sections[0];
  const officialAudioKey = `${paper.id}-sec-${activeSection.sectionNumber}`;
  const [officialAudioEntry, setOfficialAudioEntry] = useState<OfficialAudioEntry | null>(() =>
    skill === 'listening' ? getOfficialAudio(`${paper.id}-sec-${activeSection.sectionNumber}`) : null
  );

  useEffect(() => {
    if (skill !== 'listening') {
      setOfficialAudioEntry(null);
      return;
    }
    setOfficialAudioEntry(getOfficialAudio(officialAudioKey));
  }, [skill, officialAudioKey]);

  const activeTurns = useMemo(
    () => (skill === 'listening' ? parseDialogueTurns(activeSection.contentText) : []),
    [skill, activeSection.contentText]
  );

  const playableTurns = useMemo(
    () =>
      skill === 'listening'
        ? buildOfficialStyleTurns(
            activeTurns,
            activeSection.sectionNumber,
            activeSection.title,
            examIntroEnabled
          )
        : [],
    [skill, activeTurns, activeSection.sectionNumber, activeSection.title, examIntroEnabled]
  );

  // When exam intro/outro narrator turns are enabled, buildOfficialStyleTurns prepends 1 intro turn.
  const introTurnOffset = examIntroEnabled && playableTurns.length > activeTurns.length ? 1 : 0;

  const correctCount = useMemo(
    () =>
      allQuestions.filter((q) => checkedMap[q.id] && isPracticePaperAnswerCorrect(answers[q.id] || '', q))
        .length,
    [allQuestions, answers, checkedMap]
  );

  const checkedCount = useMemo(
    () => allQuestions.filter((q) => checkedMap[q.id]).length,
    [allQuestions, checkedMap]
  );

  // Band estimate only for a complete 40-question paper, fully checked.
  // Scaling a partial check (1/1 correct) or a 12/24-Q short set to /40
  // manufactures a band the learner has not earned evidence for.
  const isCompleteFullPaper =
    allQuestions.length >= 40 && checkedCount === allQuestions.length;
  const estimatedBand = isCompleteFullPaper
    ? convertRawToIeltsBand(correctCount, paper.bandModule)
    : null;

  const speakSection = (startIndex = 0, rateOverride?: 0.8 | 1 | 1.15) => {
    if (isSpeaking && startIndex === 0 && !rateOverride) {
      audioPlayerRef.current?.stop();
      setIsSpeaking(false);
      setIsPaused(false);
      setActiveCaption(null);
      setAudioProvider('idle');
      setActiveTurnIdx(-1);
      setActiveSpeaker('');
      setActiveVoiceLabel('');
      return;
    }
    if (officialAudioElRef.current) {
      officialAudioElRef.current.pause();
    }
    const chosenRate = rateOverride ?? audioRate;
    setIsPaused(false);
    setActiveVoiceLabel('');
    const turnsToPlay = playableTurns.length > 0 ? playableTurns : activeTurns;
    const accentCode = activeSection.accent || 'en-GB';
    setIsSpeaking(true);
    if (examIntroEnabled && startIndex === 0 && !rateOverride) {
      playExamSectionChime('start');
    }
    audioPlayerRef.current?.play({
      turns: turnsToPlay,
      cacheKey: `${paper.id}_p${activeSection.sectionNumber}_i${examIntroEnabled ? 1 : 0}_t${startIndex}`,
      startIndex,
      accent: accentCode,
      baseRate: chosenRate,
      onProviderChange: (p) => setAudioProvider(p),
      // Label comes from the telemetry of the audio actually playing
      // (Prompt 11), never from the requested voice persona.
      onVoiceLabel: (label) => setActiveVoiceLabel(label),
      onTurnStart: (turnIdx, turn) => {
        setActiveTurnIdx(turnIdx);
        setActiveSpeaker(turn.speaker);
        setActiveCaption({ speaker: turn.speaker, text: turn.text });
      },
      onError: (msg) => {
        onShowToast?.(msg);
      },
      onComplete: () => {
        if (examIntroEnabled) {
          playExamSectionChime('end');
        }
        setIsSpeaking(false);
        setIsPaused(false);
        setActiveCaption(null);
        setAudioProvider('idle');
        setActiveTurnIdx(-1);
        setActiveSpeaker('');
        setActiveVoiceLabel('');
      },
    });
  };

  const togglePause = () => {
    if (!isSpeaking) return;
    if (isPaused) {
      audioPlayerRef.current?.resume();
      setIsPaused(false);
    } else {
      audioPlayerRef.current?.pause();
      setIsPaused(true);
    }
  };

  const handleCheckOne = (qId: string, isCorrect: boolean) => {
    setCheckedMap((prev) => ({ ...prev, [qId]: true }));
    if (isCorrect) soundManager.playSuccess();
    else soundManager.playBeep(330, 0.08);
  };

  const handleCheckFullPaper = () => {
    const allChecked: Record<string, boolean> = {};
    let hits = 0;
    for (const q of allQuestions) {
      allChecked[q.id] = true;
      if (isPracticePaperAnswerCorrect(answers[q.id] || '', q)) hits += 1;
    }
    setCheckedMap(allChecked);
    setTimerRunning(false);
    const raw40 = Math.round((hits / Math.max(1, allQuestions.length)) * 40);
    const band = convertRawToIeltsBand(raw40, paper.bandModule);

    const record: SmartPaperAttempt = {
      paperId: paper.id,
      label: `Set ${volume} ${edition === 'Academic' ? 'Ac' : 'GT'} T${testNumber} (${skill === 'listening' ? 'L' : 'R'})`,
      correct: hits,
      total: allQuestions.length,
      band,
      completedAt: Date.now(),
    };
    fullPaperCheckedRef.current = true;
    clearPracticePaperDraft(paper.id, fullLength);
    setDraftSavedAt(null);
    const next = saveSmartPaperAttempt(record);
    setRecentAttempts(next);
    soundManager.playCelebration();
    onShowToast?.(
      `Checked ${hits}/${allQuestions.length} · Indicative Band ${band.toFixed(1)}`
    );
  };

  const handleLogMistakes = () => {
    const wrong = allQuestions.filter(
      (q) => checkedMap[q.id] && !isPracticePaperAnswerCorrect(answers[q.id] || '', q)
    );
    if (wrong.length === 0) {
      onShowToast?.('No wrong checked answers to log yet!');
      return;
    }
    wrong.slice(0, 12).forEach((q) => {
      addMistake({
        module: skill,
        title: `BandSprint Practice Set ${volume}-${testNumber} · Q${q.qNum}`,
        userAnswer: answers[q.id] || 'Blank',
        correctAnswer: q.answer,
        explanation: q.explanationEn,
      });
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bandsprint_vault_updated'));
    }
    soundManager.playSuccess();
    onShowToast?.(`Logged ${Math.min(12, wrong.length)} missed items to your Mistake Vault.`);
  };

  const formatTimer = (s: number) => {
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  };

  const palette = getCDThemeClasses(theme);
  const scaleClass = getCDTextScaleClass(textScale);
  const lowTime = secondsLeft <= 300;

  return (
    <div
      data-testid={`practice-10-21-runner-${skill}`}
      className={`min-h-dvh w-full p-4 sm:p-6 pb-16 space-y-4 ${palette.surface}`}
    >
      <div className="max-w-7xl mx-auto space-y-4">
        {/* Top Header + Interactive Timer */}
        <header className={`rounded-2xl border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${palette.panel}`}>
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className={`min-h-[40px] px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-[#F4A62A] cursor-pointer ${palette.border} ${palette.panel}`}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Back to Practice</span>
              </button>
            )}
            <div className="min-w-0">
              <div className="text-[11px] font-mono uppercase tracking-wider font-semibold text-[#0F4C45] dark:text-[#F4A62A] inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>{skill === 'listening' ? 'Listening' : 'Reading'} Practice Papers</span>
              </div>
              <h1 className="font-display text-base sm:text-lg font-bold truncate">
                {paper.title}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              data-testid="practice-paper-timer"
              className={`px-3 py-2 rounded-xl font-mono text-sm sm:text-base font-bold tabular-nums inline-flex items-center gap-1.5 ${
                lowTime ? 'bg-amber-600 text-white' : 'bg-[#0F4C45] text-white'
              }`}
            >
              <Clock className="w-4 h-4 text-[#F4A62A]" />
              <span>{formatTimer(secondsLeft)}</span>
            </div>

            <button
              type="button"
              data-testid="practice-paper-timer-toggle"
              onClick={() => setTimerRunning((r) => !r)}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#F4A62A] hover:bg-[#e1961f] text-[#0E1F1E] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] cursor-pointer"
            >
              {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{timerRunning ? 'Pause' : 'Start Timer'}</span>
            </button>

            <button
              type="button"
              aria-label="Reset paper and timer"
              onClick={() => {
                fullPaperCheckedRef.current = false;
                loadPaperOrDraft(volume, edition, testNumber, fullLength, { discardDraft: true });
                onShowToast?.('Paper reset — previous saved draft cleared.');
              }}
              className={`min-h-[40px] min-w-[40px] px-2.5 py-1.5 rounded-xl border inline-flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-[#F4A62A] cursor-pointer ${palette.border} ${palette.panel}`}
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Non-Affiliation Legal Note */}
        <div className={`text-[11px] px-3 py-2 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${palette.border} ${palette.muted}`}>
          <span>{PRACTICE_10_21_NOTICE}</span>
          {draftSavedAt && (
            <span
              data-testid="practice-paper-autosaved-indicator"
              className="font-mono font-semibold text-[#0F4C45] dark:text-[#6EE7B7] whitespace-nowrap shrink-0"
            >
              Auto-saved
            </span>
          )}
        </div>

        {/* Smart Paper Picker Summary Bar + Collapsible Smart Test Library */}
        <div className="space-y-3">
          <div className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${palette.panel}`}>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs min-w-0">
              <span className="font-mono font-bold text-[#0F4C45] dark:text-[#F4A62A] tabular-nums">
                Practice set {volume} (original BandSprint practice, not a Cambridge paper)
              </span>
              <span aria-hidden="true" className={palette.muted}>·</span>
              <span className="font-semibold">{edition}</span>
              <span aria-hidden="true" className={palette.muted}>·</span>
              <span className="font-semibold">Test {testNumber}</span>
              <span aria-hidden="true" className={palette.muted}>·</span>
              <span className={`font-mono ${palette.muted}`}>{allQuestions.length} questions{allQuestions.length < 40 ? ' (short set, not a full 40-question paper)' : ''}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="inline-flex rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] p-0.5 border border-[#D3DDDA] dark:border-[#1F8A70]/25">
                {(
                  [
                    { val: false, label: '12-Q Sprint' },
                    { val: true, label: 'Full set (distinct Qs)' },
                  ] as const
                ).map((len) => (
                  <button
                    key={String(len.val)}
                    type="button"
                    data-testid={`paper-length-toggle-${len.val ? '40' : '12'}`}
                    onClick={() => {
                      if (len.val === fullLength) return;
                      fullPaperCheckedRef.current = false;
                      setFullLength(len.val);
                      loadPaperOrDraft(volume, edition, testNumber, len.val);
                    }}
                    className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition ${
                      fullLength === len.val
                        ? 'bg-[#F4A62A] text-[#0E1F1E]'
                        : 'text-[#566664] dark:text-slate-300'
                    }`}
                  >
                    {len.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] p-0.5 border border-[#D3DDDA] dark:border-[#1F8A70]/25">
                {(['Academic', 'General Training'] as const).map((ed) => (
                  <button
                    key={ed}
                    type="button"
                    onClick={() => {
                      if (ed === edition) return;
                      fullPaperCheckedRef.current = false;
                      setEdition(ed);
                      loadPaperOrDraft(volume, ed, testNumber, fullLength);
                    }}
                    className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition ${
                      edition === ed
                        ? 'bg-[#0F4C45] text-white'
                        : 'text-[#566664] dark:text-slate-300'
                    }`}
                  >
                    {ed === 'General Training' ? 'General' : 'Academic'}
                  </button>
                ))}
              </div>

              <button
                type="button"
                data-testid="toggle-smart-library-picker-btn"
                onClick={() => setShowLibraryPicker((prev) => !prev)}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#F4A62A] hover:bg-[#e1961f] text-[#0E1F1E] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>{showLibraryPicker ? 'Hide Library' : 'Change practice set'}</span>
                {showLibraryPicker ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          {showLibraryPicker && (
            <SmartTestLibrarySelector
              compact
              skill={skill}
              selectedVolume={volume}
              selectedEdition={edition}
              onEditionChange={(nextEd) => {
                fullPaperCheckedRef.current = false;
                setEdition(nextEd);
                loadPaperOrDraft(volume, nextEd, testNumber, fullLength);
              }}
              selectedTestNumber={testNumber}
              selectedFullLength={fullLength}
              onFullLengthChange={(nextLen) => {
                fullPaperCheckedRef.current = false;
                setFullLength(nextLen);
                loadPaperOrDraft(volume, edition, testNumber, nextLen);
              }}
              onSelectPaper={({ volume: nextVol, edition: nextEd, testNumber: nextTest, fullLength: nextLen }) => {
                fullPaperCheckedRef.current = false;
                setVolume(nextVol);
                setEdition(nextEd);
                setTestNumber(nextTest);
                setFullLength(nextLen);
                loadPaperOrDraft(nextVol, nextEd, nextTest, nextLen);
                setShowLibraryPicker(false);
                onShowToast?.(`Loaded BandSprint Practice Set ${nextVol}-${nextTest} · ${nextEd}`);
              }}
            />
          )}
        </div>

        <CDExamToolkitBar
          theme={theme}
          onThemeChange={setTheme}
          textScale={textScale}
          onTextScaleChange={setTextScale}
          notes={notes}
          onNotesChange={setNotes}
        />

        {/* Section Tabs + Quick Score */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto max-w-full snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {paper.sections.map((sec, sIdx) => (
              <button
                key={sec.sectionNumber}
                type="button"
                onClick={() => {
                  if (sIdx === activeSectionIdx) return;
                  audioPlayerRef.current?.stop();
                  if (officialAudioElRef.current) {
                    officialAudioElRef.current.pause();
                    officialAudioElRef.current.currentTime = 0;
                  }
                  setIsSpeaking(false);
                  setIsPaused(false);
                  setActiveCaption(null);
                  setAudioProvider('idle');
                  setActiveTurnIdx(-1);
                  setActiveSpeaker('');
                  setActiveVoiceLabel('');
                  setActiveSectionIdx(sIdx);
                }}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-[#F4A62A] ${
                  sIdx === activeSectionIdx
                    ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                    : `${palette.panel}`
                }`}
              >
                {skill === 'listening'
                  ? `Part ${sec.sectionNumber}`
                  : edition === 'General Training'
                  ? `Section ${sec.sectionNumber}`
                  : `Passage ${sec.sectionNumber}`}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
            <span>
              Checked {checkedCount}/{allQuestions.length}
            </span>
            {checkedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-bold text-[#0F4C45] dark:text-[#F4A62A]">
                  {correctCount}/{checkedCount}
                  {estimatedBand !== null
                    ? ` · Est. Band ${estimatedBand.toFixed(1)} (practice estimate, not official)`
                    : ' correct so far'}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Split-Screen Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: Audio Player / Reading Passage */}
          <section className={`lg:col-span-5 rounded-2xl border p-4 sm:p-5 space-y-3 ${palette.panel}`}>
            <div className="space-y-0.5">
              <div className={`text-[11px] font-mono ${palette.muted}`}>{activeSection.subtitle}</div>
              <h2 className="font-display text-base font-bold">{activeSection.title}</h2>
            </div>

            {skill === 'listening' ? (
              <div className="space-y-3">
                <OfficialAudioAttachBar
                  compact
                  storageKey={officialAudioKey}
                  currentEntry={officialAudioEntry}
                  onChange={(next) => {
                    audioPlayerRef.current?.stop();
                    setIsSpeaking(false);
                    setAudioProvider('idle');
                    setOfficialAudioEntry(next);
                  }}
                  onNotify={onShowToast}
                />

                {officialAudioEntry?.url && (
                  <div className={`rounded-xl border p-3 space-y-2 ${palette.border} bg-[#F7F9F8] dark:bg-[#0B1514]`}>
                    <div className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-300 truncate">
                      Playing your audio: {officialAudioEntry.label}
                    </div>
                    <audio
                      ref={officialAudioElRef}
                      key={officialAudioEntry.url}
                      src={officialAudioEntry.url}
                      controls
                      preload="metadata"
                      onLoadedMetadata={(e) => {
                        e.currentTarget.playbackRate = audioRate;
                      }}
                      onPlay={() => {
                        audioPlayerRef.current?.stop();
                        setIsSpeaking(false);
                        setAudioProvider('idle');
                        setActiveTurnIdx(-1);
                        setActiveSpeaker('');
                        setActiveVoiceLabel('');
                      }}
                      onError={() => {
                        onShowToast?.('Could not play your attached audio file or link. Please check the file or link.');
                      }}
                      className="w-full h-9"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="practice-multi-speaker-play-btn"
                    onClick={() => speakSection(0)}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0F4C45] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {isSpeaking ? (
                      <>
                        <VolumeX className="w-4 h-4 text-[#F4A62A]" />
                        <span>Stop Audio</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-4 h-4 text-[#F4A62A]" />
                        <span>{officialAudioEntry ? 'Play Studio Backup (Multi-Voice)' : 'Play Part Audio (Multi-Voice)'}</span>
                      </>
                    )}
                  </button>

                  {isSpeaking && (
                    <button
                      type="button"
                      data-testid="listening-pause-resume-btn"
                      aria-pressed={isPaused}
                      onClick={togglePause}
                      className="min-h-[42px] px-4 py-2 rounded-xl border border-[#0F4C45] text-[#0F4C45] dark:text-[#F4A62A] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                      <span>{isPaused ? 'Resume' : 'Pause'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="listening-captions-toggle"
                    aria-pressed={showCaptions}
                    onClick={() => setShowCaptions((v) => !v)}
                    className="min-h-[42px] px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer border-[#D3DDDA] dark:border-[#1F8A70]/25"
                  >
                    <Captions className="w-4 h-4" />
                    <span>Captions: {showCaptions ? 'On' : 'Off'}</span>
                  </button>

                  <div className="inline-flex rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] p-0.5 border border-[#D3DDDA] dark:border-[#1F8A70]/25">
                    {(
                      [
                        { val: 0.8, label: formatSpeedLabel(0.8) },
                        { val: 1, label: formatSpeedLabel(1) },
                        { val: 1.15, label: formatSpeedLabel(1.15) },
                      ] as const
                    ).map((sp) => (
                      <button
                        key={sp.val}
                        type="button"
                        data-testid={`listening-speed-${sp.val}`}
                        aria-pressed={audioRate === sp.val}
                        onClick={() => {
                          setAudioRate(sp.val);
                          if (officialAudioElRef.current) {
                            officialAudioElRef.current.playbackRate = sp.val;
                          }
                          if (isSpeaking) {
                            if (audioProvider === 'studio' || audioProvider === 'fallback' || isPaused) {
                              // Paused: never restart/unpause for a speed
                              // change; it applies on resume/next turn.
                              audioPlayerRef.current?.setPlaybackRate(sp.val);
                            } else {
                              speakSection(Math.max(0, activeTurnIdx), sp.val);
                            }
                          }
                        }}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition ${
                          audioRate === sp.val
                            ? 'bg-[#F4A62A] text-[#0E1F1E]'
                            : 'text-[#566664] dark:text-slate-300'
                        }`}
                      >
                        {sp.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setExamIntroEnabled((v) => !v)}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                      examIntroEnabled
                        ? 'border-[#0F4C45] bg-[#0F4C45]/10 text-[#0F4C45] dark:border-[#F4A62A] dark:text-[#F4A62A]'
                        : `${palette.border} ${palette.panel}`
                    }`}
                  >
                    <span>Exam Intro: {examIntroEnabled ? 'On' : 'Off'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowTranscript((v) => !v)}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${palette.border} ${palette.panel}`}
                  >
                    {showTranscript ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{showTranscript ? 'Hide Script' : 'Show Script'}</span>
                  </button>
                </div>

                {/* Live Active Speaker & Turn Progress */}
                <div className={`rounded-xl border p-3 space-y-2 ${palette.border} bg-[#F7F9F8] dark:bg-[#0B1514]`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                    <span className="font-bold text-[#0F4C45] dark:text-[#F4A62A]">
                      {isPaused
                        ? `Paused · ${activeSpeaker || 'Narrator'}`
                        : audioProvider === 'loading'
                        ? 'Preparing practice audio…'
                        : isSpeaking
                        ? `${activeSpeaker || 'Narrator'} · ${activeVoiceLabel || 'Practice audio uses computer voices, not real exam recordings.'}`
                        : `${new Set(activeTurns.map((t) => t.speaker)).size} speakers + Narrator · ${activeTurns.length} turns`}
                    </span>
                    <span className={palette.muted}>
                      {isSpeaking
                        ? `Turn ${activeTurnIdx + 1}/${(playableTurns.length || activeTurns.length)}`
                        : activeSection.accent || 'en-GB'}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#D3DDDA]/60 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-[#0F4C45] dark:bg-[#F4A62A] transition-all duration-300"
                      style={{
                        width: isSpeaking
                          ? `${Math.min(100, Math.round(((activeTurnIdx + 1) / Math.max(1, playableTurns.length || activeTurns.length)) * 100))}%`
                          : '0%',
                      }}
                    />
                  </div>
                </div>

                {/* Captions box + speaker are always visible while
                    captions are on — before Play, paused, between turns
                    and after finishing, not only mid-turn. Speaker
                    falls back to the first turn's speaker when idle. */}
                {showCaptions && (
                  <div
                    data-testid="listening-live-caption"
                    aria-live="polite"
                    className={`rounded-xl border p-3 space-y-1 ${palette.border} bg-[#0E1F1E] text-white`}
                  >
                    <div
                      data-testid="listening-caption-speaker"
                      className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#F4A62A]"
                    >
                      Speaker:{' '}
                      {captionSpeakerDisplay(
                        activeCaption?.speaker,
                        activeSpeaker,
                        playableTurns[0]?.speaker,
                        activeTurns[0]?.speaker,
                        'Narrator'
                      )}
                      {isPaused ? ' · Paused' : ''}
                    </div>
                    <p className="text-sm leading-relaxed">
                      {activeCaption?.text ||
                        (officialAudioEntry
                          ? 'Captions are unavailable for your attached recording.'
                          : 'Press Play to start the audio with live captions.')}
                    </p>
                  </div>
                )}
                <p className={`text-[11px] ${palette.muted}`}>
                  Speed is playback speed (1.0× = exam speed). Device-voice fallback may vary slightly by speaker.
                  {officialAudioEntry ? ' Captions are unavailable for your attached recording.' : ''}
                </p>

                {showTranscript ? (
                  <div className="space-y-2 pt-2 border-t border-current/15">
                    {activeTurns.map((turn) => {
                      const playableIdx = turn.index + introTurnOffset;
                      const isActive = isSpeaking && activeTurnIdx === playableIdx;
                      return (
                        <button
                          key={turn.index}
                          type="button"
                          onClick={() => speakSection(playableIdx)}
                          className={`w-full text-left p-2.5 rounded-xl border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-[#F4A62A] cursor-pointer ${
                            isActive
                              ? 'bg-[#0F4C45]/10 dark:bg-[#1F8A70]/25 border-[#0F4C45] dark:border-[#F4A62A]'
                              : `${palette.border} hover:border-[#0F4C45]`
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono mb-0.5">
                            <span className="font-bold text-[#0F4C45] dark:text-[#F4A62A]">
                              {turn.speaker}
                            </span>
                            <span className={palette.muted}>
                              {isActive ? 'Playing…' : 'Replay turn'}
                            </span>
                          </div>
                          <p className={scaleClass}>{turn.text}</p>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className={`text-xs ${palette.muted}`}>
                    Audio script is hidden for realistic multi-voice listening practice. Click “Show Script” after checking answers to replay any speaker turn.
                  </p>
                )}
              </div>
            ) : (
              <p className={`${scaleClass} pt-1`}>{activeSection.contentText}</p>
            )}
          </section>

          {/* Right: Interactive Questions with Instant Check */}
          <section className="lg:col-span-7 space-y-3">
            {activeSection.questions.map((q) => {
              const userVal = answers[q.id] || '';
              const isChecked = Boolean(checkedMap[q.id]);
              const isRight = isChecked ? isPracticePaperAnswerCorrect(userVal, q) : null;
              const isFlagged = Boolean(flaggedMap[q.id]);

              return (
                <div
                  key={q.id}
                  id={`pp-q-${q.id}`}
                  className={`p-4 rounded-2xl border space-y-3 ${palette.panel} ${
                    isRight === true
                      ? 'border-emerald-500!'
                      : isRight === false
                      ? 'border-rose-500!'
                      : isFlagged
                      ? 'border-[#F4A62A]!'
                      : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs sm:text-sm font-bold">
                      <span className="font-mono text-[#0F4C45] dark:text-[#F4A62A] mr-1.5 tabular-nums">
                        Q{q.qNum}.
                      </span>
                      {q.prompt}
                    </div>
                    <button
                      type="button"
                      aria-label={`Flag question ${q.qNum}`}
                      onClick={() => setFlaggedMap((prev) => ({ ...prev, [q.id]: !prev[q.id] }))}
                      className={`p-1 rounded cursor-pointer shrink-0 ${
                        isFlagged ? 'text-[#F4A62A]' : 'opacity-40 hover:opacity-100'
                      }`}
                    >
                      <Flag className="w-4 h-4" />
                    </button>
                  </div>

                  {q.options ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {shuffleOptionsWithKeys(q.options, q.id).map((shuffled) => { const opt = shuffled.original; const displayOpt = shuffled.display;
                        const selected = userVal === opt;
                        const isAns = opt === q.answer;
                        let btn = `${palette.panel} hover:border-[#0F4C45]`;
                        if (isChecked) {
                          if (isAns) btn = 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200';
                          else if (selected) btn = 'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-800 dark:text-rose-200';
                        } else if (selected) {
                          btn = 'bg-[#0F4C45] border-[#0F4C45] text-white';
                        }
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={isChecked}
                            onClick={() => {
                              setAnswers((prev) => ({ ...prev, [q.id]: opt }));
                              handleCheckOne(q.id, isPracticePaperAnswerCorrect(opt, q));
                            }}
                            className={`min-h-[42px] px-3 py-2 rounded-xl border-2 text-left text-xs font-semibold cursor-pointer transition ${btn}`}
                          >
                            {displayOpt}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        disabled={isChecked}
                        value={userVal}
                        onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && userVal.trim() && !isChecked) {
                            e.preventDefault();
                            handleCheckOne(q.id, isPracticePaperAnswerCorrect(userVal, q));
                          }
                        }}
                        placeholder="Type your exact answer..."
                        className={`flex-1 min-w-[180px] min-h-[42px] px-3 rounded-xl border font-mono text-sm font-bold ${palette.input}`}
                      />
                      {!isChecked && (
                        <button
                          type="button"
                          disabled={!userVal.trim()}
                          onClick={() =>
                            handleCheckOne(q.id, isPracticePaperAnswerCorrect(userVal, q))
                          }
                          className="min-h-[42px] px-4 rounded-xl bg-[#0F4C45] text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
                        >
                          Check
                        </button>
                      )}
                    </div>
                  )}

                  {isChecked && (
                    <div
                      className={`p-3 rounded-xl border text-xs space-y-1 ${
                        isRight
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-700'
                          : 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-300 dark:border-amber-700'
                      }`}
                    >
                      <div className="font-bold flex items-center gap-1.5">
                        {isRight ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <XCircle className="w-4 h-4 text-amber-600" />
                        )}
                        <span>Practice help — correct answer: {q.answer}</span>
                      </div>
                      <p className="text-[11px] font-mono uppercase tracking-wider opacity-80">
                        Practice explanation — answers and explanations are shown in Practice only, never in a CD Exam Mock Test.
                      </p>
                      <p className="text-[#0E1F1E] dark:text-slate-200">{q.explanationEn}</p>
                      <p className="text-[#0F4C45] dark:text-[#6EE7B7] font-medium">
                        {q.explanationBn}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Action Row */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                data-testid="practice-paper-check-all-btn"
                onClick={handleCheckFullPaper}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Check answers
              </button>

              {checkedCount > 0 && (
                <button
                  type="button"
                  onClick={handleLogMistakes}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F4A62A] hover:bg-[#e1961f] text-[#0E1F1E] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <BookmarkCheck className="w-4 h-4" />
                  <span>Log Wrong Answers to Vault</span>
                </button>
              )}
            </div>
          </section>
        </div>

        {/* Question Palette + Recent Attempts */}
        <footer className={`rounded-2xl border p-4 space-y-3 ${palette.panel}`}>
          <div className="flex flex-wrap gap-1.5">
            {allQuestions.map((q) => {
              const isChecked = Boolean(checkedMap[q.id]);
              const ok = isChecked && isPracticePaperAnswerCorrect(answers[q.id] || '', q);
              const isFlagged = Boolean(flaggedMap[q.id]);
              const filled = Boolean((answers[q.id] || '').trim());
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setActiveSectionIdx(q.section - 1)}
                  className={`w-8 h-8 rounded-lg border font-mono text-xs font-bold cursor-pointer tabular-nums ${
                    isChecked
                      ? ok
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-rose-600 border-rose-600 text-white'
                      : isFlagged
                      ? 'bg-[#F4A62A] border-[#F4A62A] text-[#0E1F1E]'
                      : filled
                      ? 'bg-[#0F4C45] border-[#0F4C45] text-white'
                      : palette.panel
                  }`}
                >
                  {q.qNum}
                </button>
              );
            })}
          </div>

          {recentAttempts.length > 0 && (
            <div className={`text-xs font-mono tabular-nums flex flex-wrap gap-x-4 gap-y-1 ${palette.muted}`}>
              <span className="font-semibold">Recent:</span>
              {recentAttempts.slice(0, 4).map((a) => (
                <span key={a.completedAt + a.paperId}>
                  {a.label} · {a.correct}/{a.total} (Band {a.band.toFixed(1)})
                </span>
              ))}
            </div>
          )}
        </footer>
      </div>
    </div>
  );
};
