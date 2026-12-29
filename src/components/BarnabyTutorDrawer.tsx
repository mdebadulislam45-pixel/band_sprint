import React, { useEffect, useRef, useState } from 'react';
import { loadDailySprintProgress } from '../utils/dailySprintProgressStore';
import { TranscriptAccumulator, loadSttLanguage, micStreamConstraints, recognitionResultsFromEvent, resumeAudioContext } from '../utils/micCapture';
import {
  ArrowRight,
  Award,
  Check,
  Clock,
  Eye,
  HelpCircle,
  Loader2,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Moon,
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { BarnabyPoseState } from '../utils/getBarnabyState';
import {
  poseToDefaultExpression,
  setBarnabyFocusMode,
  triggerBarnabyCelebration,
} from '../utils/barnabyStateEngine';
import { askBarnabyCompanion, enforceBarnabyCompanionConstraints } from '../services/geminiService';
import {
  BarnabyActiveScreenContext,
  BarnabyProgressionSnapshot,
  detectEmotionalCueFromMessage,
  getBarnabyProgressionSnapshot,
  getBarnabyScreenContext,
  recordBarnabyMilestone,
} from '../services/barnabyBrain';
import { BARNABY_CORE_TAGLINE } from '../types/barnaby';
import { BarnabyCrest } from './common/BarnabyCrest';
import { soundManager } from '../utils/audioEffects';
import { emitBarnabyAudioRms, useBarnabyLipSync } from '../hooks/useBarnabyLipSync';
import { getStreakState, recordSpokenWarmupComplete } from '../services/streakService';
import {
  answerAsBarnaby,
  buildBarnabyAgentContextForAi,
  detectBarnabyIntent,
  EMPTY_BARNABY_MEMORY,
  type BarnabyAction,
  type BarnabyGrounding,
  type BarnabyLexicalEntry,
  type BarnabySessionMemory,
} from '../utils/barnabyAgent';
import {
  deriveActivitySummary, deriveVocabMastered,
  deriveSkillBands,
  deriveVaultCounts,
} from '../utils/studentNumbers';
import { getCurrentUser } from '../utils/userStorage';
import { deriveExamTrack } from '../utils/studentNumbers';
import { loadOnboardingSurvey } from '../services/onboardingSurveyStore';
import { loadExamSetup } from '../services/examSetupService';
import { loadDiagnosticResult } from '../services/diagnosticResultStore';
import { getMistakes } from '../utils/vaultStorage';
import { loadVocabProgress } from '../utils/vocabProgressStore';
import { isGlobalExamRunning } from './barnaby/barnabyFloatingConfig';

/**
 * Lexical deck entries for Barnaby's word lookup, lazy-loaded on first use
 * so the ~2,000-entry expansion never weighs down the always-mounted
 * floating Barnaby. Cached for the session.
 */
let barnabyLexicalCache: BarnabyLexicalEntry[] | null = null;
async function loadBarnabyLexicalEntries(): Promise<BarnabyLexicalEntry[]> {
  if (barnabyLexicalCache) return barnabyLexicalCache;
  try {
    const mod = await import('../data/lexicalExpansion');
    const fromEntry = (
      e: { word: string; definition: string; meaning_bn?: string; example?: string; level?: string; topic?: string },
      kind: BarnabyLexicalEntry['kind']
    ): BarnabyLexicalEntry => ({
      term: e.word,
      kind,
      meaning: e.definition,
      meaningBn: e.meaning_bn ?? null,
      example: e.example ?? null,
      level: e.level ?? null,
      topic: e.topic ?? null,
    });
    barnabyLexicalCache = [
      ...mod.EXPANSION_VOCAB_WORDS.map((e) => fromEntry(e, 'word')),
      ...mod.EXPANSION_IDIOMS.map((e) => fromEntry(e, 'idiom')),
      ...mod.EXPANSION_PHRASES.map((e) => fromEntry(e, 'phrase')),
      ...mod.EXPANSION_PHRASAL_VERBS.map((e) => fromEntry(e, 'phrasal verb')),
      ...mod.EXPANSION_COLLOCATIONS.map((c) => ({
        term: c.phrase,
        kind: 'collocation' as const,
        meaning: c.definition,
        meaningBn: c.meaning_bn ?? null,
        example: c.ieltsExample ?? null,
        topic: c.topic ?? null,
      })),
    ];
  } catch {
    barnabyLexicalCache = [];
  }
  return barnabyLexicalCache;
}
import {
  ACHIEVEMENTS_SAVED_EVENT,
  loadAchievementsState,
} from '../services/achievementService';
import {
  BARNABY_FLAIRS,
  BarnabyFlairId,
  isBarnabyFlairUnlocked,
  loadSelectedBarnabyFlair,
  saveSelectedBarnabyFlair,
} from '../utils/barnabyFlair';
import {
  BARNABY_ANIMATION_BADGES,
  BARNABY_BADGE_ANIM_UPDATED_EVENT,
  isBarnabyBadgeAnimationUnlocked,
  loadEquippedBarnabyBadgeAnimation,
  saveEquippedBarnabyBadgeAnimation,
  triggerBarnabyBadgeAnimationPreview,
  type BarnabyBadgeAnimationId,
} from '../utils/barnabyBadgeAnimations';

export type BarnabyDrawerTab = 'coach' | 'warmup' | 'flair';

export interface BarnabyTutorDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (path: string) => void;
  userName?: string;
  currentEstimate: number | null;
  targetBand: number | null;
  examMode?: 'Academic' | 'General Training';
  topWeakness?: string | null;
  screenContextOverride?: Partial<BarnabyActiveScreenContext>;
  initialTab?: BarnabyDrawerTab;
}

interface DrawerMessage {
  id: string;
  role: 'user' | 'barnaby';
  text: string;
  strategyTip?: string;
  suggestedNextAction?: { label: string; route: string };
  /** Agent action buttons (real routes) from the local Barnaby brain. */
  actions?: BarnabyAction[];
  isSocraticHint?: boolean;
  originalQuestion?: string;
}

interface WarmupTurn {
  prompt: string;
  answer: string;
  feedback: string;
}

const WARMUP_PROMPTS = [
  'What part of your daily routine helps you stay focused when you have a busy week?',
  'Do you prefer studying in a quiet library or somewhere with light background noise, and why?',
  'Describe a small skill you would like to improve over the next few months.',
];

function getQuickPromptsForScreen(
  screen: BarnabyActiveScreenContext['screen'],
  topWeakness?: string | null
): string[] {
  const weaknessLabel = topWeakness || 'my weakest skill';
  if (screen === 'learn') {
    return [
      `Which deck helps most with ${weaknessLabel}?`,
      'Explain how to spot paraphrase traps in IELTS Reading.',
      'I feel tired today—give me a light 5-minute study win.',
    ];
  }
  if (screen === 'progress') {
    return [
      'Interpret my band progress honestly.',
      `How do I move ${weaknessLabel} up by 0.5 band?`,
      'Should I take a full mock test next or drill one skill?',
    ];
  }
  return [
    `Give me a 10-minute plan for ${weaknessLabel}.`,
    'Explain True / False / Not Given traps simply.',
    'I feel overwhelmed—break today into one 5-minute step.',
  ];
}

export const BarnabyTutorDrawer: React.FC<BarnabyTutorDrawerProps> = ({
  isOpen,
  onClose,
  onNavigate,
  userName = 'Candidate',
  currentEstimate,
  targetBand,
  examMode: examModeProp,
  topWeakness = null,
  screenContextOverride,
  initialTab = 'coach',
}) => {
  // Omitted prop must not invent Academic for a GT learner.
  const examMode = deriveExamTrack({ selected: examModeProp, profileFormat: getCurrentUser()?.progress?.intendedFormat, surveyTrack: loadOnboardingSurvey()?.examTrack, setupMode: loadExamSetup().examMode });
  const [activeTab, setActiveTab] = useState<BarnabyDrawerTab>(initialTab);
  const [socraticMode, setSocraticMode] = useState(false);
  const [input, setInput] = useState('');
  const [isReplying, setIsReplying] = useState(false);
  // Waiting = no reply text yet (typing indicator); revealing = reply is
  // streaming in, so the typing indicator must already be gone.
  const [replyPhase, setReplyPhase] = useState<'idle' | 'waiting' | 'revealing'>('idle');
  const [pose, setPose] = useState<BarnabyPoseState>('studying');
  const [progression, setProgression] = useState<BarnabyProgressionSnapshot>(() =>
    getBarnabyProgressionSnapshot()
  );
  const [messages, setMessages] = useState<DrawerMessage[]>([]);
  const [spokenMessageId, setSpokenMessageId] = useState<string | null>(null);
  const [isAvatarSpeaking, setIsAvatarSpeaking] = useState(false);
  const [speakAloudEnabled, setSpeakAloudEnabled] = useState(false);

  const {
    speak: lipSpeak,
    stop: lipStop,
    voiceLabel: drawerVoiceLabel,
    voiceState: drawerVoiceState,
    voiceDeviceFallback: drawerVoiceDeviceFallback,
  } = useBarnabyLipSync({
    onSpeakingChange: (speaking) => {
      setIsAvatarSpeaking(speaking);
      if (!speaking) {
        setSpokenMessageId(null);
        emitBarnabyAudioRms(0, false);
      }
    },
    onLipSyncChange: (state) => {
      emitBarnabyAudioRms(state.rms, state.isSpeaking);
    },
  });

  // 60-Second Spoken Warm-Up Micro-Call state
  const [warmupActive, setWarmupActive] = useState(false);
  const [warmupSecondsLeft, setWarmupSecondsLeft] = useState(60);
  const [warmupStep, setWarmupStep] = useState(0);
  const [warmupDraft, setWarmupDraft] = useState('');
  const [warmupTurns, setWarmupTurns] = useState<WarmupTurn[]>([]);
  const [warmupEvaluating, setWarmupEvaluating] = useState(false);
  const [warmupComplete, setWarmupComplete] = useState(false);
  const [isListeningMic, setIsListeningMic] = useState(false);
  const [warmupMicLevel, setWarmupMicLevel] = useState(0);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micRafRef = useRef<number | null>(null);

  // Flair Locker & Badge Animations state
  const [selectedFlair, setSelectedFlair] = useState<BarnabyFlairId>(() =>
    loadSelectedBarnabyFlair()
  );
  const [equippedBadgeAnim, setEquippedBadgeAnim] = useState<BarnabyBadgeAnimationId>(() =>
    loadEquippedBarnabyBadgeAnimation()
  );
  const [unlockedBadgesMap, setUnlockedBadgesMap] = useState<Record<string, number>>(
    () => loadAchievementsState().unlockedAtById
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  // Barnaby agent session memory (last topic/skill/term) for follow-ups.
  const agentMemoryRef = useRef<BarnabySessionMemory>(EMPTY_BARNABY_MEMORY);
  const streamTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // In-flight reply cancellation: closing the drawer aborts the tutor
  // request, stops the reveal stream and invalidates the generation so a
  // late response can never append to (or reset) a reopened drawer.
  const replyAbortRef = useRef<AbortController | null>(null);
  const replyGenerationRef = useRef(0);
  const streamResolveRef = useRef<(() => void) | null>(null);

  const emitUserTyping = (typing: boolean) => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('bandsprint_barnaby_user_typing', { detail: { typing } })
    );
  };

  const cancelReplyStream = () => {
    replyGenerationRef.current += 1;
    replyAbortRef.current?.abort();
    replyAbortRef.current = null;
    if (streamTimerRef.current) {
      clearTimeout(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    streamResolveRef.current?.();
    streamResolveRef.current = null;
    setIsReplying(false);
    setReplyPhase('idle');
    setWarmupEvaluating(false);
    emitUserTyping(false);
  };

  // Sync activeTab when drawer opens with a requested initialTab
  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      const map = loadAchievementsState().unlockedAtById;
      setUnlockedBadgesMap(map);
      setSelectedFlair(loadSelectedBarnabyFlair());
      setEquippedBadgeAnim(loadEquippedBarnabyBadgeAnimation(map));
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    const syncAchievements = () => {
      const map = loadAchievementsState().unlockedAtById;
      setUnlockedBadgesMap(map);
      setSelectedFlair(loadSelectedBarnabyFlair());
      setEquippedBadgeAnim(loadEquippedBarnabyBadgeAnimation(map));
    };
    window.addEventListener(ACHIEVEMENTS_SAVED_EVENT, syncAchievements);
    window.addEventListener(BARNABY_BADGE_ANIM_UPDATED_EVENT, syncAchievements);
    return () => {
      window.removeEventListener(ACHIEVEMENTS_SAVED_EVENT, syncAchievements);
      window.removeEventListener(BARNABY_BADGE_ANIM_UPDATED_EVENT, syncAchievements);
    };
  }, []);

  // Countdown timer during active 60-second spoken warm-up
  useEffect(() => {
    if (!warmupActive || warmupComplete || !isOpen) return;
    if (warmupSecondsLeft <= 0) {
      finishWarmupCall();
      return;
    }
    const id = window.setInterval(() => {
      setWarmupSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [warmupActive, warmupComplete, warmupSecondsLeft, isOpen]);

  const stopMicMeter = () => {
    if (micRafRef.current !== null) {
      cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    }
    if (micStreamRef.current) {
      try {
        micStreamRef.current.getTracks().forEach((track) => track.stop());
      } catch {
        // ignore
      }
      micStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        void audioCtxRef.current.close();
      } catch {
        // ignore
      }
      audioCtxRef.current = null;
    }
    setWarmupMicLevel(0);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('bandsprint_barnaby_mic_level', {
          detail: { level: 0, active: false },
        })
      );
    }
  };

  const startMicMeter = async () => {
    stopMicMeter();
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia(micStreamConstraints());
      micStreamRef.current = stream;
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx: AudioContext = new AudioCtx();
      audioCtxRef.current = ctx;
      await resumeAudioContext(ctx);
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      const data = new Uint8Array(analyser.fftSize);
      let lastEmit = 0;

      const tick = (now: number) => {
        if (!audioCtxRef.current) return;
        if (now - lastEmit >= 48) {
          lastEmit = now;
          analyser.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i++) {
            const centered = (data[i] - 128) / 128;
            sumSq += centered * centered;
          }
          const rms = Math.sqrt(sumSq / data.length);
          const normalized = Math.min(1, Math.max(0, rms * 4.2));
          setWarmupMicLevel(normalized);
          window.dispatchEvent(
            new CustomEvent('bandsprint_barnaby_mic_level', {
              detail: { level: normalized, active: true },
            })
          );
        }
        micRafRef.current = requestAnimationFrame(tick);
      };

      micRafRef.current = requestAnimationFrame(tick);
    } catch {
      // SpeechRecognition can still operate even if raw audio meter permission is unavailable
    }
  };

  const stopWarmupMic = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    stopMicMeter();
    setIsListeningMic(false);
  };

  // Stop mic, speech and any in-flight reply cleanly on close or unmount
  useEffect(() => {
    if (!isOpen) {
      stopWarmupMic();
      lipStop();
      cancelReplyStream();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, lipStop]);

  useEffect(() => {
    return () => {
      stopWarmupMic();
      cancelReplyStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleMessageAudio = (msgId: string, text: string) => {
    if ((isAvatarSpeaking || drawerVoiceState === 'loading') && spokenMessageId === msgId) {
      lipStop();
      setSpokenMessageId(null);
      return;
    }
    setSpokenMessageId(msgId);
    lipSpeak(text);
  };

  const handleToggleSpeakAloudMode = () => {
    if (speakAloudEnabled) {
      setSpeakAloudEnabled(false);
      lipStop();
      setSpokenMessageId(null);
      return;
    }
    setSpeakAloudEnabled(true);
    const latestBarnabyMsg = [...messages].reverse().find((m) => m.role === 'barnaby');
    if (latestBarnabyMsg) {
      setSpokenMessageId(latestBarnabyMsg.id);
      lipSpeak(latestBarnabyMsg.text);
    }
  };

  const mergedContext: BarnabyActiveScreenContext = {
    ...getBarnabyScreenContext(),
    ...screenContextOverride,
    topWeakness: screenContextOverride?.topWeakness ?? topWeakness ?? getBarnabyScreenContext().topWeakness,
    currentEstimate: currentEstimate ?? getBarnabyScreenContext().currentEstimate ?? null,
    targetBand,
    examMode,
  };

  // Refresh progression + greeting when drawer opens
  useEffect(() => {
    if (!isOpen) return;
    const snap = getBarnabyProgressionSnapshot();
    setProgression(snap);
    setPose(mergedContext.screen === 'progress' ? 'analyzing' : 'studying');

    setMessages((prev) => {
      if (prev.length > 0) return prev;
      const firstName = (userName || 'Candidate').trim().split(/\s+/)[0] || 'Candidate';
      const contextDetail = mergedContext.essayDraft
        ? 'I have your active Writing draft in view.'
        : mergedContext.passageSnippet
        ? 'I have your current passage context loaded.'
        : mergedContext.topWeakness
        ? `I have your priority focus (${mergedContext.topWeakness}) and recent mistakes loaded.`
        : targetBand !== null ? `I have your Band ${targetBand.toFixed(1)} ${examMode} plan loaded.` : `I have your ${examMode} plan loaded — no target band set yet, so I will not invent one.`;

      return [
        {
          id: 'barnaby-intro',
          role: 'barnaby',
          text: enforceBarnabyCompanionConstraints(
            `Hello ${firstName}. ${contextDetail} Socratic Hinting is active so I will nudge you toward the clue first—or switch it off anytime for direct walkthroughs.`
          ),
        },
      ];
    });

    if (initialTab === 'coach') {
      const timer = setTimeout(() => inputRef.current?.focus(), 120);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  // Close cleanly on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, isReplying, replyPhase, warmupTurns]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('bandsprint_barnaby_speaking', {
        detail: { speaking: Boolean(isOpen && isAvatarSpeaking) },
      })
    );
    return () => {
      window.dispatchEvent(
        new CustomEvent('bandsprint_barnaby_speaking', {
          detail: { speaking: false },
        })
      );
    };
  }, [isAvatarSpeaking, isOpen]);

  if (!isOpen) return null;

  const quickPrompts = getQuickPromptsForScreen(mergedContext.screen, mergedContext.topWeakness);

  /**
   * Build Barnaby's grounding snapshot from the shared derivations
   * (studentNumbers/activity/vault/vocab) — the same numbers every page
   * shows. Unknown stays unknown; Barnaby never invents a band or count.
   */
  const buildAgentGrounding = (): BarnabyGrounding => {
    const user = getCurrentUser();
    const examHistory = user?.progress?.examHistory || [];
    const diagnostic = loadDiagnosticResult();
    const mistakes = getMistakes();
    const bands = deriveSkillBands({ examHistory, diagnostic, targetBand: targetBand ?? undefined, mistakes });
    const activity = deriveActivitySummary({ streakState: getStreakState(), examHistory });
    const vault = deriveVaultCounts(mistakes);
    const vocab = loadVocabProgress();
    const dailyMasteredIds = loadDailySprintProgress().masteredVocabIds;
    const vocabUnion = deriveVocabMastered(vocab.masteredVocabIds, dailyMasteredIds);
    return {
      userName,
      overallBand: currentEstimate ?? bands.overallBand,
      targetBand,
      skillBands: bands.skillBands,
      basisLabel: bands.basisLabel,
      hasBaseline: bands.hasBaseline,
      topWeaknessLabel: mergedContext.topWeakness ?? null,
      streakDays: activity.streakDays,
      activeToday: activity.activeToday,
      todayMinutes: activity.todayMinutes,
      weeklyXp: activity.weeklyXp,
      activeDaysLast30: activity.activeDaysLast30,
      mistakesDue: vault.due,
      mistakesUnmastered: vault.unmastered,
      topMistakeSummary: mergedContext.mistakeSummary ?? null,
      // One total everywhere: union of deck + Daily Sprint ids (no double count).
      vocabMastered: vocabUnion.total,
      vocabMasteredDeck: vocabUnion.deck,
      vocabMasteredDaily: vocabUnion.daily,
      vocabSaved: vocab.savedVocabIds.length,
      daysUntilExam: mergedContext.daysRemaining ?? null,
      examDate: mergedContext.examDate ?? user?.progress?.examDate ?? null,
      completedFullMocks: bands.completedFullMockCount,
      route:
        typeof window !== 'undefined' ? window.location.pathname : mergedContext.route,
      globalExamActive: isGlobalExamRunning(),
    };
  };

  /**
   * Progressive reveal so replies feel typed by Barnaby, not dumped.
   * Entering the reveal ends the waiting phase, so the typing indicator
   * hides the moment reply text starts streaming. Closing the drawer
   * settles the promise via streamResolveRef instead of leaving it hung.
   */
  const revealBarnabyReply = (
    replyId: string,
    fullText: string,
    extra: Partial<DrawerMessage>,
    generation: number
  ): Promise<void> =>
    new Promise((resolve) => {
      setReplyPhase('revealing');
      streamResolveRef.current = resolve;
      setMessages((prev) => [
        ...prev,
        { id: replyId, role: 'barnaby', text: '', ...extra },
      ]);
      const chunks = fullText.split(/(\s+)/);
      let shown = 0;
      const step = () => {
        if (generation !== replyGenerationRef.current) {
          resolve();
          return;
        }
        shown = Math.min(chunks.length, shown + 7);
        const partial = chunks.slice(0, shown).join('');
        setMessages((prev) =>
          prev.map((m) => (m.id === replyId ? { ...m, text: partial } : m))
        );
        if (shown < chunks.length) {
          streamTimerRef.current = setTimeout(step, 26);
        } else {
          streamTimerRef.current = null;
          streamResolveRef.current = null;
          resolve();
        }
      };
      step();
    });

  const handleSendMessage = async (
    rawText?: string,
    options?: { forceDirectWalkthrough?: boolean }
  ) => {
    const query = (rawText ?? input).trim();
    if (!query || isReplying) return;

    const useSocratic = options?.forceDirectWalkthrough ? false : socraticMode;

    soundManager.playBeep(560, 0.035);
    const cue = detectEmotionalCueFromMessage(query);
    const userMsg: DrawerMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: options?.forceDirectWalkthrough ? `Reveal full walkthrough: ${query}` : query,
    };

    const nextHistory = messages.slice(-8).map((m) => ({
      role: m.role === 'user' ? ('user' as const) : ('model' as const),
      text: m.text,
    }));

    setMessages((prev) => [...prev, userMsg]);
    if (!rawText) setInput('');
    emitUserTyping(false);
    const generation = ++replyGenerationRef.current;
    const abortController = new AbortController();
    replyAbortRef.current = abortController;
    setIsReplying(true);
    setReplyPhase('waiting');
    setPose('analyzing');

    const resolvedPose: BarnabyPoseState =
      cue === 'overwhelmed_or_tired' || cue === 'repeated_mistakes'
        ? 'encouraging'
        : cue === 'genuine_achievement'
        ? 'celebrating'
        : 'studying';

    try {
      const updatedSnap = recordBarnabyMilestone('tutor_question_asked');
      setProgression(updatedSnap);

      // Barnaby agent: local brain first for anything grounded in the
      // learner's own data, lexical lookup, plans and follow-ups. It works
      // offline and signed out. Open walkthroughs still go to the live
      // tutor route when reachable, grounded in the same facts, and fall
      // back to the local answer if that route cannot be reached.
      const grounding = buildAgentGrounding();
      const detected = detectBarnabyIntent(query, agentMemoryRef.current);
      const needsLexical =
        detected.intent === 'lexical_lookup' ||
        (detected.intent === 'follow_up' && Boolean(agentMemoryRef.current.lastTerm));
      const lexicalEntries = needsLexical ? await loadBarnabyLexicalEntries() : undefined;
      if (generation !== replyGenerationRef.current) return; // drawer closed mid-send
      const localReply = answerAsBarnaby({
        message: query,
        grounding,
        memory: agentMemoryRef.current,
        lexicalEntries,
      });
      agentMemoryRef.current = localReply.memory;

      const useLocal =
        localReply.suppressed ||
        (localReply.answeredLocally && !options?.forceDirectWalkthrough);

      if (useLocal) {
        setPose(localReply.suppressed ? 'studying' : resolvedPose);
        const replyId = `b-${Date.now()}`;
        const replyText = enforceBarnabyCompanionConstraints(localReply.text);
        await revealBarnabyReply(replyId, replyText, {
          actions: localReply.actions,
        }, generation);
        if (speakAloudEnabled) {
          setSpokenMessageId(replyId);
          lipSpeak(replyText);
        }
        return;
      }

      try {
        const response = await askBarnabyCompanion({
          signal: abortController.signal,
          message: options?.forceDirectWalkthrough
            ? `Now provide the complete, direct Band 8.0+ walkthrough for: ${query}`
            : query,
          history: nextHistory,
          context: {
            module: mergedContext.screen,
            currentActivity: mergedContext.screenTitle,
            currentPage: mergedContext.route,
            userName,
            targetBand,
            examMode,
            daysUntilExam: mergedContext.daysRemaining ?? null,
            latestVerifiedOverallBand: currentEstimate,
            weakestSkill: mergedContext.topWeakness || '',
            mistakeCount: mergedContext.mistakeCount ?? 0,
            topMistake: mergedContext.mistakeSummary || '',
            currentQuestion: mergedContext.activeQuestion || '',
            passageSnippet: mergedContext.passageSnippet || '',
            essayDraft: mergedContext.essayDraft || '',
            bandTrendSummary: mergedContext.bandTrendSummary || '',
            bondStage: `Stage ${updatedSnap.stage} · ${updatedSnap.title}`,
            emotionalState: cue,
            socraticMode: useSocratic,
            spokenWarmupMode: false,
            // Same grounded facts + limits the local brain answers from.
            agentGrounding: buildBarnabyAgentContextForAi(
              grounding,
              agentMemoryRef.current
            ),
          },
        });

        setPose(resolvedPose);
        const replyId = `b-${Date.now()}`;
        const replyText = enforceBarnabyCompanionConstraints(response.reply);
        await revealBarnabyReply(replyId, replyText, {
          strategyTip: response.strategyTip
            ? enforceBarnabyCompanionConstraints(response.strategyTip)
            : undefined,
          suggestedNextAction: response.suggestedNextAction,
          actions: localReply.actions,
          isSocraticHint: useSocratic,
          originalQuestion: query,
        }, generation);

        if (speakAloudEnabled) {
          setSpokenMessageId(replyId);
          lipSpeak(replyText);
        }
      } catch {
        // Drawer closed while waiting: stay cancelled, no fallback reveal.
        if (generation !== replyGenerationRef.current) return;
        // Live tutor unreachable (offline / signed out / timed out): Barnaby
        // still answers from his local brain instead of a dead-end apology.
        setPose('encouraging');
        const replyId = `b-local-${Date.now()}`;
        const replyText = enforceBarnabyCompanionConstraints(localReply.text);
        await revealBarnabyReply(replyId, replyText, {
          actions: localReply.actions,
        }, generation);
        if (speakAloudEnabled) {
          setSpokenMessageId(replyId);
          lipSpeak(replyText);
        }
      }
    } finally {
      if (generation === replyGenerationRef.current) {
        replyAbortRef.current = null;
        setIsReplying(false);
        setReplyPhase('idle');
      }
    }
  };

  // --- 60-Second Spoken Warm-Up Helpers ---
  const playWarmupPromptAudio = (text: string) => {
    lipSpeak(text);
  };

  const startWarmupCall = () => {
    soundManager.playBeep(620, 0.05);
    setWarmupActive(true);
    setWarmupComplete(false);
    setWarmupSecondsLeft(60);
    setWarmupStep(0);
    setWarmupTurns([]);
    setWarmupDraft('');
    setSpeechNotice(null);
    setPose('studying');
    playWarmupPromptAudio(WARMUP_PROMPTS[0]);
  };

  const finishWarmupCall = () => {
    stopWarmupMic();
    setWarmupActive(false);
    if (warmupTurns.length === 0) {
      setWarmupComplete(false);
      setPose('studying');
      setSpeechNotice('Warm-up ended with no recorded answers. No XP or completion was awarded. Try a quick turn when you are ready.');
      soundManager.playBeep(440, 0.05);
      return;
    }
    setWarmupComplete(true);
    setPose('celebrating');
    recordSpokenWarmupComplete();
    triggerBarnabyCelebration('spoken_warmup_complete');
    soundManager.playBeep(780, 0.08);
  };

  const toggleWarmupMicrophone = () => {
    if (isListeningMic) {
      stopWarmupMic();
      return;
    }
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setSpeechNotice('Voice capture is unavailable in this browser—type your spoken answer below.');
      return;
    }
    setSpeechNotice(null);
    lipStop();
    const recognition = new SpeechRec();
    recognition.lang = loadSttLanguage();
    recognition.continuous = false;
    recognition.interimResults = true;
    const accumulator = new TranscriptAccumulator();
    recognition.onresult = (event: any) => {
      const { fullText } = accumulator.ingest(recognitionResultsFromEvent(event));
      setWarmupDraft(fullText);
    };
    recognition.onerror = () => {
      stopMicMeter();
      setIsListeningMic(false);
      setSpeechNotice('Microphone paused. You can tap the mic again or type your reply.');
    };
    recognition.onend = () => {
      stopMicMeter();
      setIsListeningMic(false);
    };
    recognitionRef.current = recognition;
    setIsListeningMic(true);
    void startMicMeter();
    try {
      recognition.start();
    } catch {
      stopMicMeter();
      setIsListeningMic(false);
    }
  };

  const handleSubmitWarmupReply = async () => {
    const answer = warmupDraft.trim();
    if (!answer || warmupEvaluating) return;
    stopWarmupMic();
    setWarmupEvaluating(true);
    setPose('analyzing');

    const currentPrompt = WARMUP_PROMPTS[warmupStep] || WARMUP_PROMPTS[0];
    let feedbackText = 'Good momentum—aim to add one specific example and a natural discourse marker.';
    const generation = ++replyGenerationRef.current;
    const abortController = new AbortController();
    replyAbortRef.current = abortController;
    try {
      const res = await askBarnabyCompanion({
        signal: abortController.signal,
        message: `Spoken Warm-Up Question: "${currentPrompt}"\nCandidate Spoken Answer: "${answer}"`,
        context: {
          module: 'speaking',
          currentActivity: '60-Second Spoken Warm-Up',
          userName,
          targetBand,
          examMode,
          spokenWarmupMode: true,
          socraticMode: false,
        },
      });
      if (res.reply) {
        feedbackText = enforceBarnabyCompanionConstraints(res.reply);
      }
    } catch {
      // Keep calm built-in fallback feedback
    }
    if (generation !== replyGenerationRef.current) return; // drawer closed mid-warm-up
    replyAbortRef.current = null;

    const nextTurns = [
      ...warmupTurns,
      { prompt: currentPrompt, answer, feedback: feedbackText },
    ];
    setWarmupTurns(nextTurns);
    setWarmupDraft('');
    setWarmupEvaluating(false);

    if (warmupStep + 1 >= WARMUP_PROMPTS.length) {
      finishWarmupCall();
      playWarmupPromptAudio(`${feedbackText} Warm-up complete—plus 15 XP logged.`);
    } else {
      const nextIndex = warmupStep + 1;
      setWarmupStep(nextIndex);
      setPose('studying');
      playWarmupPromptAudio(`${feedbackText} Next question: ${WARMUP_PROMPTS[nextIndex]}`);
    }
  };

  const handleEquipFlair = (flairId: BarnabyFlairId) => {
    if (!isBarnabyFlairUnlocked(flairId, unlockedBadgesMap)) return;
    soundManager.playBeep(680, 0.05);
    const saved = saveSelectedBarnabyFlair(flairId);
    setSelectedFlair(saved);
    setPose('celebrating');
  };

  return (
    <div
      className="fixed inset-0 z-[45] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Ask Barnaby IELTS Tutor Drawer"
      data-testid="barnaby-tutor-drawer"
      data-barnaby-mode="companion"
    >
      {/* Clean Subtle Backdrop */}
      <button
        type="button"
        aria-label="Close Ask Barnaby drawer"
        onClick={onClose}
        className="fixed inset-0 bg-[#0E1F1E]/40 dark:bg-black/65 cursor-pointer"
      />

      {/* Non-Overlapping Slide-Over Panel */}
      <aside className="relative z-10 w-full max-w-md h-full max-h-dvh pb-[env(safe-area-inset-bottom,0px)] bg-white dark:bg-[#0D1A19] border-l border-[#134E41]/15 dark:border-[#1F8A70]/35 flex flex-col shadow-2xl">
        {/* Drawer Header (crest emblem only — single live Barnaby remains in FloatingBarnaby) */}
        <header className="px-5 py-4 border-b border-[#134E41]/15 dark:border-[#1F8A70]/30 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#0F4C45]/10 dark:bg-[#1F8A70]/20 border border-[#134E41]/15 dark:border-[#1F8A70]/30 flex items-center justify-center shrink-0">
              <BarnabyCrest size={26} animated={pose === 'celebrating'} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 className="font-display text-sm font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                  Ask Barnaby
                </h2>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B45309] dark:text-[#FBBF24]">
                  <span>
                    Stage {progression.stage} · {progression.title}
                  </span>
                </span>
              </div>
              <p className="text-[11px] text-[#566664] dark:text-slate-400 break-words mt-0.5">
                Context: {mergedContext.screenTitle}
                {mergedContext.topWeakness ? ` · Focus: ${mergedContext.topWeakness}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activeTab === 'coach' && (
              <button
                type="button"
                data-testid="barnaby-speak-aloud-toggle"
                aria-pressed={speakAloudEnabled}
                onClick={handleToggleSpeakAloudMode}
                title={speakAloudEnabled ? 'Turn off Speak Aloud' : 'One-tap Speak Aloud'}
                className={`inline-flex items-center gap-1 px-2.5 h-9 rounded-xl text-[11px] font-semibold border transition cursor-pointer ${
                  speakAloudEnabled
                    ? 'bg-[#134E41] text-white border-[#134E41] shadow-xs'
                    : 'bg-[#F4F7F6] dark:bg-[#11201E] text-[#0E1F1E] dark:text-[#EEF3F1] border-[#134E41]/15 hover:bg-[#E5ECEA] dark:hover:bg-[#18302C]'
                }`}
              >
                {speakAloudEnabled || isAvatarSpeaking ? (
                  <Volume2 className="w-3.5 h-3.5 text-[#F59E0B]" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-[#566664] dark:text-slate-400" />
                )}
                <span className="hidden sm:inline">Voice</span>
              </button>
            )}
            <button
              type="button"
              data-testid="barnaby-drawer-focus-toggle"
              onClick={() => {
                soundManager.playBeep(440, 0.03);
                setBarnabyFocusMode(true);
                onClose();
              }}
              title="Enable Focus Mode (sleep Barnaby while studying)"
              aria-label="Enable Focus Mode"
              className="inline-flex items-center gap-1 px-2.5 h-9 rounded-xl text-[11px] font-semibold border bg-[#F4F7F6] dark:bg-[#11201E] text-[#0E1F1E] dark:text-[#EEF3F1] border-[#134E41]/15 hover:bg-[#E5ECEA] dark:hover:bg-[#18302C] transition cursor-pointer shrink-0"
            >
              <Moon className="w-3.5 h-3.5 text-[#566664] dark:text-slate-400" />
              <span className="hidden sm:inline">Focus</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Barnaby drawer"
              className="w-9 h-9 rounded-xl bg-[#F4F7F6] dark:bg-[#11201E] hover:bg-[#E5ECEA] dark:hover:bg-[#18302C] text-[#0E1F1E] dark:text-[#EEF3F1] flex items-center justify-center transition cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* 3-Mode Segmented Tab Switcher (Coach / 60s Warm-Up / Flair Locker) */}
        <nav
          aria-label="Barnaby Modes"
          className="px-5 py-2.5 border-b border-[#134E41]/10 dark:border-[#1F8A70]/25 bg-[#F4F7F6] dark:bg-[#11201E] flex items-center gap-1.5 shrink-0"
        >
          {(
            [
              { id: 'coach', label: 'Coach', icon: MessageSquare },
              { id: 'warmup', label: '60s Warm-Up', icon: Mic },
              { id: 'flair', label: 'Flair Locker', icon: Award },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`barnaby-tab-${tab.id}`}
                onClick={() => {
                  soundManager.playBeep(520, 0.03);
                  setActiveTab(tab.id);
                }}
                className={`flex-1 min-h-[34px] px-2.5 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  isSelected
                    ? 'bg-[#0F4C45] text-white shadow-xs'
                    : 'bg-white/70 dark:bg-[#0B1514] text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E] dark:hover:text-white border border-[#134E41]/12 dark:border-[#1F8A70]/25'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* TAB 1: SOCRATIC & DIRECT COACH */}
        {activeTab === 'coach' && (
          <>
            {/* Context + Socratic Hinting Toggle Strip */}
            <div className="px-5 py-2.5 bg-white dark:bg-[#0D1A19] border-b border-[#134E41]/10 dark:border-[#1F8A70]/20 text-[11px] text-[#566664] dark:text-slate-300 space-y-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="tabular-nums">
                  Target <strong className="text-[#0E1F1E] dark:text-white">{targetBand !== null ? targetBand.toFixed(1) : 'not set'}</strong> ·{' '}
                  {currentEstimate !== null ? `Current ${currentEstimate.toFixed(1)}` : 'Not assessed'}
                </span>
                <button
                  type="button"
                  data-testid="barnaby-socratic-toggle"
                  aria-pressed={socraticMode}
                  onClick={() => {
                    soundManager.playBeep(540, 0.03);
                    setSocraticMode((prev) => !prev);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                    socraticMode
                      ? 'bg-[#0F4C45]/10 dark:bg-[#1F8A70]/20 border-[#0F4C45]/30 dark:border-[#1F8A70]/45 text-[#0F4C45] dark:text-[#6EE7B7]'
                      : 'bg-[#F4F7F6] dark:bg-[#11201E] border-[#134E41]/15 text-[#566664] dark:text-slate-400'
                  }`}
                >
                  <HelpCircle className="w-3 h-3 text-[#F4A62A]" />
                  <span>Socratic Hinting: {socraticMode ? 'ON' : 'Direct'}</span>
                </button>
              </div>
              {currentEstimate === null && (
                <p className="text-[11px] italic text-[#134E41]/80 dark:text-[#6EE7B7]/85">
                  {BARNABY_CORE_TAGLINE}
                </p>
              )}
              {drawerVoiceLabel && (
                <div
                  data-testid="barnaby-drawer-voice-label"
                  className="text-[10px] font-mono text-[#566664] dark:text-slate-400 flex items-center gap-1.5"
                >
                  <Volume2 className="w-3 h-3 text-[#134E41] dark:text-[#6EE7B7] shrink-0" />
                  <span className="min-w-0 break-words">{drawerVoiceLabel}</span>
                </div>
              )}
            </div>

            {/* Message Stream */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-4 space-y-3.5 min-h-0">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed space-y-2 ${
                      msg.role === 'user'
                        ? 'bg-[#134E41] text-white'
                        : 'bg-[#F4F7F6] dark:bg-[#11201E] text-[#0E1F1E] dark:text-[#EEF3F1] border border-[#134E41]/12 dark:border-[#1F8A70]/25'
                    }`}
                  >
                    {msg.role === 'barnaby' && msg.isSocraticHint && (
                      <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#9A630B] dark:text-[#F4A62A]">
                        Socratic Nudge
                      </div>
                    )}
                    <p className="whitespace-pre-wrap">{msg.text}</p>
                    {msg.role === 'barnaby' && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        {msg.isSocraticHint && msg.originalQuestion ? (
                          <button
                            type="button"
                            disabled={isReplying}
                            onClick={() =>
                              handleSendMessage(msg.originalQuestion, {
                                forceDirectWalkthrough: true,
                              })
                            }
                            className="inline-flex items-center gap-1 text-[10px] font-bold text-[#0F4C45] dark:text-[#6EE7B7] hover:underline cursor-pointer disabled:opacity-50"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Reveal Full Walkthrough</span>
                          </button>
                        ) : (
                          <span />
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggleMessageAudio(msg.id, msg.text)}
                          aria-busy={drawerVoiceState === 'loading' && spokenMessageId === msg.id}
                          aria-label={
                            drawerVoiceState === 'loading' && spokenMessageId === msg.id
                              ? 'Loading Barnaby studio voice, tap to stop'
                              : isAvatarSpeaking && spokenMessageId === msg.id
                              ? drawerVoiceDeviceFallback
                                ? 'Playing device fallback, tap to stop'
                                : 'Stop reading'
                              : drawerVoiceState === 'error' && spokenMessageId === msg.id
                              ? 'Retry Barnaby studio voice'
                              : 'Read reply aloud'
                          }
                          className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#566664] hover:text-[#134E41] dark:text-slate-400 dark:hover:text-[#6EE7B7] transition-colors cursor-pointer"
                        >
                          {drawerVoiceState === 'loading' && spokenMessageId === msg.id ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>Loading Barnaby…</span>
                            </>
                          ) : isAvatarSpeaking && spokenMessageId === msg.id ? (
                            <>
                              <VolumeX className="w-3 h-3" />
                              <span>{drawerVoiceDeviceFallback ? 'Playing (device fallback) · Stop' : 'Stop'}</span>
                            </>
                          ) : drawerVoiceState === 'error' && spokenMessageId === msg.id ? (
                            <>
                              <Volume2 className="w-3 h-3" />
                              <span>Retry voice</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3 h-3" />
                              <span>Listen</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                    {msg.strategyTip && (
                      <div className="pt-2 border-t border-[#134E41]/12 dark:border-[#1F8A70]/25 text-[11px] text-[#566664] dark:text-slate-300">
                        <span className="font-semibold text-[#134E41] dark:text-[#6EE7B7]">
                          Strategy note:{' '}
                        </span>
                        {msg.strategyTip}
                      </div>
                    )}
                    {msg.actions && msg.actions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {msg.actions.map((act) => (
                          <button
                            key={`${act.route}-${act.label}`}
                            type="button"
                            onClick={() => {
                              onClose();
                              onNavigate(act.route);
                            }}
                            className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-full bg-[#134E41]/8 dark:bg-[#1F8A70]/20 border border-[#134E41]/20 dark:border-[#1F8A70]/40 text-[11px] font-semibold text-[#0F4C45] dark:text-[#6EE7B7] hover:bg-[#134E41]/15 dark:hover:bg-[#1F8A70]/30 transition cursor-pointer"
                          >
                            <span>{act.label}</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        ))}
                      </div>
                    )}
                    {msg.suggestedNextAction?.route && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigate(msg.suggestedNextAction!.route);
                        }}
                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#134E41] dark:text-[#FBBF24] hover:underline cursor-pointer pt-0.5"
                      >
                        <span>{msg.suggestedNextAction.label}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {isReplying && replyPhase === 'waiting' && (
                <div className="flex items-center gap-2 text-xs text-[#566664] dark:text-slate-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#134E41] dark:text-[#FBBF24]" />
                  <span>Barnaby is typing...</span>
                </div>
              )}

              {/* Contextual Quick Prompts */}
              {messages.length <= 2 && !isReplying && (
                <div className="pt-2 space-y-2">
                  <div className="text-[11px] font-semibold text-[#566664] dark:text-slate-400 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#F59E0B]" />
                    <span>Quick questions for this screen</span>
                  </div>
                  <div className="space-y-1.5">
                    {quickPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => handleSendMessage(prompt)}
                        className="w-full text-left px-3 py-2 rounded-xl bg-white dark:bg-[#11201E] hover:bg-[#F4F7F6] dark:hover:bg-[#17302C] border border-[#134E41]/15 dark:border-[#1F8A70]/30 text-xs text-[#0E1F1E] dark:text-[#EEF3F1] transition cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Input Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="p-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] border-t border-[#134E41]/15 dark:border-[#1F8A70]/30 bg-white dark:bg-[#0D1A19] flex items-center gap-2 shrink-0"
            >
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  if (typeof window !== 'undefined') {
                    window.dispatchEvent(
                      new CustomEvent('bandsprint_barnaby_user_typing', {
                        detail: { typing: Boolean(e.target.value.trim()) },
                      })
                    );
                  }
                }}
                placeholder={
                  socraticMode
                    ? 'Ask a question for a Socratic clue...'
                    : 'Ask for a direct Band 8 walkthrough...'
                }
                className="flex-1 min-w-0 min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F4F7F6] dark:bg-[#11201E] border border-[#134E41]/15 dark:border-[#1F8A70]/30 text-xs text-[#0E1F1E] dark:text-[#EEF3F1] placeholder:text-[#566664]/75 focus:outline-none focus:border-[#134E41]"
              />
              <button
                type="submit"
                disabled={isReplying || !input.trim()}
                aria-label="Send message to Barnaby"
                className="min-w-[42px] min-h-[42px] rounded-xl bg-[#134E41] hover:bg-[#0D3A30] disabled:opacity-50 text-white flex items-center justify-center transition cursor-pointer shrink-0"
              >
                {isReplying ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </button>
            </form>
          </>
        )}

        {/* TAB 2: 60-SECOND SPOKEN WARM-UP MICRO-CALL */}
        {activeTab === 'warmup' && (
          <div
            data-testid="barnaby-voice-warmup"
            className="flex-1 overflow-y-auto px-5 py-4 space-y-4 min-h-0"
          >
            <div className="p-4 rounded-2xl bg-[#F4F7F6] dark:bg-[#11201E] border border-[#134E41]/15 dark:border-[#1F8A70]/30 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#0E1F1E] dark:text-white">
                  60-Second Spoken Warm-Up
                </div>
                <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-[#0F4C45] dark:text-[#6EE7B7] tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-[#F4A62A]" />
                  <span>{warmupSecondsLeft}s</span>
                </span>
              </div>
              <p className="text-xs text-[#566664] dark:text-slate-300 leading-relaxed">
                Three brisk Part 1 speaking prompts with spoken audio and 1-sentence
                lexical upgrades from Barnaby. Earns <strong>+15 XP</strong> toward your streak.
              </p>
              {drawerVoiceLabel && (
                <div
                  data-testid="barnaby-warmup-voice-label"
                  className="text-[10px] font-mono text-[#566664] dark:text-slate-400 flex items-center gap-1.5"
                >
                  <Volume2 className="w-3 h-3 text-[#134E41] dark:text-[#6EE7B7] shrink-0" />
                  <span className="min-w-0 break-words">{drawerVoiceLabel}</span>
                </div>
              )}

              {!warmupActive && !warmupComplete && (
                <button
                  type="button"
                  data-testid="start-barnaby-warmup-btn"
                  onClick={startWarmupCall}
                  className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0D3A30] text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <Mic className="w-4 h-4 text-[#F4A62A]" />
                  <span>Start 60-Second Warm-Up</span>
                </button>
              )}

              {warmupComplete && (
                <div className="p-3 rounded-xl bg-[#0F4C45]/10 dark:bg-[#1F8A70]/20 border border-[#0F4C45]/25 dark:border-[#1F8A70]/40 space-y-2">
                  <div className="text-xs font-bold text-[#0F4C45] dark:text-[#6EE7B7]">
                    Warm-Up Complete · +15 XP Logged
                  </div>
                  <p className="text-[11px] text-[#566664] dark:text-slate-300">
                    Your articulation is warmed up and your daily streak progress is updated.
                  </p>
                  <button
                    type="button"
                    onClick={startWarmupCall}
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0F4C45] dark:text-[#F4A62A] hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Run Another 60s Call</span>
                  </button>
                </div>
              )}
            </div>

            {/* Active Prompt Card */}
            {warmupActive && !warmupComplete && (
              <div className="p-4 rounded-2xl bg-white dark:bg-[#11201E] border border-[#0F4C45]/25 dark:border-[#1F8A70]/40 space-y-3">
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#566664] dark:text-slate-400">
                  <span>
                    Prompt {warmupStep + 1} of {WARMUP_PROMPTS.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => playWarmupPromptAudio(WARMUP_PROMPTS[warmupStep])}
                    className="inline-flex items-center gap-1 text-[#0F4C45] dark:text-[#6EE7B7] font-semibold hover:underline cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Replay Prompt Audio</span>
                  </button>
                </div>

                <p className="text-sm font-semibold text-[#0E1F1E] dark:text-white leading-snug">
                  &ldquo;{WARMUP_PROMPTS[warmupStep]}&rdquo;
                </p>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleWarmupMicrophone}
                    className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                      isListeningMic
                        ? 'bg-rose-600 text-white'
                        : 'bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0F4C45] dark:text-[#6EE7B7] border border-[#134E41]/20'
                    }`}
                  >
                    {isListeningMic ? (
                      <>
                        <MicOff className="w-3.5 h-3.5" />
                        <span>Stop Mic</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5" />
                        <span>Speak Answer</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={finishWarmupCall}
                    className="text-[11px] font-semibold text-[#566664] dark:text-slate-400 hover:underline cursor-pointer ml-auto"
                  >
                    Finish Early
                  </button>
                </div>

                {speechNotice && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">{speechNotice}</p>
                )}

                <textarea
                  rows={3}
                  value={warmupDraft}
                  onChange={(e) => {
                    setWarmupDraft(e.target.value);
                    if (typeof window !== 'undefined') {
                      window.dispatchEvent(
                        new CustomEvent('bandsprint_barnaby_user_typing', {
                          detail: { typing: Boolean(e.target.value.trim()) },
                        })
                      );
                    }
                  }}
                  placeholder="Speak using the mic or type 1–2 spoken sentences..."
                  className="w-full p-3 rounded-xl bg-[#F4F7F6] dark:bg-[#0B1514] border border-[#134E41]/15 dark:border-[#1F8A70]/30 text-xs text-[#0E1F1E] dark:text-[#EEF3F1] focus:outline-none focus:border-[#0F4C45]"
                />

                <button
                  type="button"
                  disabled={warmupEvaluating || !warmupDraft.trim()}
                  onClick={handleSubmitWarmupReply}
                  className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0D3A30] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  {warmupEvaluating ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Barnaby is grading your phrasing...</span>
                    </>
                  ) : (
                    <>
                      <span>Send Spoken Turn</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Completed Turn Feedback Log */}
            {warmupTurns.length > 0 && (
              <div className="space-y-2.5">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#566664] dark:text-slate-400">
                  Live Phrasing Feedback
                </div>
                {warmupTurns.map((turn, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-[#F4F7F6] dark:bg-[#11201E] border border-[#134E41]/12 dark:border-[#1F8A70]/25 space-y-1.5 text-xs"
                  >
                    <div className="text-[11px] text-[#566664] dark:text-slate-400">
                      Q{idx + 1}: {turn.prompt}
                    </div>
                    <div className="text-[#0E1F1E] dark:text-white italic">
                      &ldquo;{turn.answer}&rdquo;
                    </div>
                    <div className="pt-1 border-t border-[#134E41]/10 dark:border-[#1F8A70]/20 text-[11px] text-[#0F4C45] dark:text-[#6EE7B7]">
                      <strong>Barnaby:</strong> {turn.feedback}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: ACHIEVEMENT FLAIR LOCKER */}
        {activeTab === 'flair' && (
          <div
            data-testid="barnaby-flair-locker"
            className="flex-1 overflow-y-auto px-5 py-4 space-y-3 min-h-0"
          >
            <div className="space-y-1">
              <h3 className="font-display text-sm font-bold text-[#0E1F1E] dark:text-white">
                Barnaby Academic Flair Locker
              </h3>
              <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
                Unlock real scholarly emblems for Barnaby by earning BandSprint Achievements.
              </p>
            </div>

            <div className="space-y-2.5">
              {BARNABY_FLAIRS.map((item) => {
                const unlocked = isBarnabyFlairUnlocked(item.id, unlockedBadgesMap);
                const equipped = selectedFlair === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => handleEquipFlair(item.id)}
                    className={`w-full text-left p-3.5 rounded-xl border transition flex items-start justify-between gap-3 ${
                      equipped
                        ? 'bg-[#0F4C45]/10 dark:bg-[#1F8A70]/20 border-[#0F4C45] dark:border-[#6EE7B7] cursor-pointer'
                        : unlocked
                        ? 'bg-[#F4F7F6] dark:bg-[#11201E] border-[#134E41]/15 dark:border-[#1F8A70]/30 hover:border-[#0F4C45] cursor-pointer'
                        : 'bg-[#F7F9F8]/60 dark:bg-[#0B1514]/70 border-[#D3DDDA]/60 dark:border-[#1F8A70]/15 opacity-65 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0 mt-0.5"
                        style={{ backgroundColor: unlocked ? item.accentHex : '#64748B' }}
                      >
                        {unlocked ? (
                          <Award className="w-4 h-4" />
                        ) : (
                          <Lock className="w-3.5 h-3.5" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#0E1F1E] dark:text-white">
                          {item.label}
                        </div>
                        <div className="text-[11px] text-[#566664] dark:text-slate-400 mt-0.5">
                          {item.unlockHint}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-[11px] font-bold">
                      {equipped ? (
                        <span className="inline-flex items-center gap-1 text-[#0F4C45] dark:text-[#6EE7B7]">
                          <Check className="w-3.5 h-3.5" />
                          <span>Equipped</span>
                        </span>
                      ) : unlocked ? (
                        <span className="text-[#566664] dark:text-slate-300">Equip</span>
                      ) : (
                        <span className="text-slate-400">Locked</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="pt-3 border-t border-[#134E41]/15 dark:border-[#1F8A70]/30 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="font-display text-xs font-bold text-[#0E1F1E] dark:text-white">
                    Milestone Badge Animations
                  </h4>
                  <p className="text-[11px] text-[#566664] dark:text-slate-400">
                    Unlock custom Barnaby motions via IELTS milestones.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigate('/progress/badges');
                  }}
                  className="text-[11px] font-bold text-[#0F4C45] dark:text-[#F4A62A] hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <span>Full Gallery</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              <div className="space-y-2">
                {BARNABY_ANIMATION_BADGES.map((badge) => {
                  const unlocked = isBarnabyBadgeAnimationUnlocked(badge.id, unlockedBadgesMap);
                  const equipped = equippedBadgeAnim === badge.id;
                  return (
                    <button
                      key={badge.id}
                      type="button"
                      disabled={!unlocked}
                      onClick={() => {
                        if (!unlocked) return;
                        soundManager.playBeep(700, 0.05);
                        const saved = saveEquippedBarnabyBadgeAnimation(
                          equipped ? 'classic_calm' : badge.id,
                          unlockedBadgesMap
                        );
                        setEquippedBadgeAnim(saved);
                        if (saved !== 'classic_calm') {
                          triggerBarnabyBadgeAnimationPreview(saved);
                        }
                        setPose('celebrating');
                      }}
                      className={`w-full text-left p-3 rounded-xl border transition flex items-center justify-between gap-3 ${
                        equipped
                          ? 'bg-[#0F4C45]/10 dark:bg-[#1F8A70]/20 border-[#0F4C45] dark:border-[#6EE7B7] cursor-pointer'
                          : unlocked
                          ? 'bg-[#F4F7F6] dark:bg-[#11201E] border-[#134E41]/15 dark:border-[#1F8A70]/30 hover:border-[#0F4C45] cursor-pointer'
                          : 'bg-[#F7F9F8]/60 dark:bg-[#0B1514]/70 border-[#D3DDDA]/60 dark:border-[#1F8A70]/15 opacity-65 cursor-not-allowed'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#0E1F1E] dark:text-white truncate">
                          {badge.animationName}
                        </div>
                        <div className="text-[11px] text-[#566664] dark:text-slate-400 truncate">
                          {badge.badgeTitle} · {badge.milestoneSubtitle}
                        </div>
                      </div>
                      <div className="shrink-0 text-[11px] font-bold">
                        {equipped ? (
                          <span className="inline-flex items-center gap-1 text-[#0F4C45] dark:text-[#6EE7B7]">
                            <Check className="w-3.5 h-3.5" />
                            <span>Active</span>
                          </span>
                        ) : unlocked ? (
                          <span className="text-[#0F4C45] dark:text-[#F4A62A]">Equip</span>
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-slate-400" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
};
