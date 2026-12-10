import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Moon, MoreHorizontal } from 'lucide-react';
import type { UserProfile } from '../types';
import type {
  BarnabyAnimationState,
  BarnabyEmoteEventDetail,
  BarnabyEmoteId,
  BarnabyExpression,
  BarnabyFelineBehavior,
  BarnabyMode,
  BarnabyMoodState,
  BarnabyVisibilitySetting,
} from '../types/barnaby';
import {
  AMBIENT_TIPS,
  BORED_PHASE_DURATION_MS,
  DASHBOARD_PATHS,
  DEEP_SLEEP_IDLE_MS,
  ENERGETIC_DURATION_MS,
  IDLE_INITIAL_REST_MAX_MS,
  IDLE_INITIAL_REST_MIN_MS,
  IDLE_REST_MAX_MS,
  IDLE_REST_MIN_MS,
  MICRO_BUBBLE_DURATION_MS,
  MINIMIZED_STORAGE_KEY,
  NATURAL_MOTION_CLASS_MAP,
  PAW_LICK_DURATION_MS,
  SETTLING_DURATION_MS,
  SLEEP_PHASE_DURATION_MS,
  STUDY_FATIGUE_INTERVAL_MS,
  TIMED_EXAM_PATHS,
  WRITING_TYPING_IDLE_WAKE_MS,
  computeSafePatrolBounds,
  isGlobalExamRunning,
  pickNextIdleMicroAction,
  pickNextNaturalMotion,
  readBubbleCollapsedPreference,
  readBubbleOffsetPreference,
  readMinimizedPreference,
  resolveBarnabyCssAnimationClass,
  saveBubbleCollapsedPreference,
  saveBubbleOffsetPreference,
  type AutonomousPhase,
  type BarnabyIdleMicroAction,
  type BarnabyNaturalMotion,
} from './barnaby/barnabyFloatingConfig';
import { BarnabyDockedBadge } from './barnaby/BarnabyDockedBadge';
import { BarnabyMicroBubble } from './barnaby/BarnabyMicroBubble';
import { BarnabyQuickMenu } from './barnaby/BarnabyQuickMenu';
import {
  BARNABY_CELEBRATION_DURATION_MS,
  BARNABY_CELEBRATION_EVENT,
  BARNABY_EMOTE_EVENT,
  BARNABY_EMOTE_META,
  BARNABY_FOCUS_MODE_EVENT,
  BARNABY_THINKING_EVENT,
  BARNABY_USER_AFFIRMATION_EVENT,
  BARNABY_VISIBILITY_EVENT,
  type BarnabyThinkingDetail,
  type BarnabyUserAffirmationDetail,
  getBarnabyFocusMode,
  getBarnabyVisibility,
  getGlobalBarnabyThinking,
  resolveBarnabyExpression,
  resolveBarnabyMode,
  setBarnabyFocusMode,
} from '../utils/barnabyStateEngine';
import {
  BARNABY_ANALYZING_EVENT,
  BarnabyAnalyzingDetail,
  computeDaysInactive,
  getGlobalBarnabyAnalyzing,
} from '../utils/getBarnabyState';
import {
  BARNABY_BORED_IDLE_MS,
  BARNABY_ENCOURAGING_PROMPTS,
  BARNABY_INACTIVITY_ENCOURAGE_MS,
  BARNABY_MOOD_APPEAR_DWELL_MS,
  BARNABY_STREAK_CELEBRATION_DAYS,
  evaluateDailyGoalProgress,
  resolveBarnabyMoodMachine,
} from '../utils/barnabyMoodMachine';
import {
  DAILY_SPRINT_SAVED_EVENT,
  DAILY_SPRINT_SYNCED_EVENT,
  loadDailySprintProgress,
} from '../utils/dailySprintProgressStore';
import { LEARNING_PATH_UPDATED_EVENT } from './learn/InteractiveLearningPath';
import { getBarnabyScreenContext, resolveWeaknessPracticeRoute } from '../services/barnabyBrain';
import { loadDiagnosticResult } from '../services/diagnosticResultStore';
import { aggregateExamHistory, validateOptionalHalfBand } from '../utils/historyAggregation';
import { sanitizeCandidateName } from '../utils/nameSanitizer';
import { getTopWeakness, TOP_WEAKNESS_UPDATED_EVENT } from '../utils/userStorage';
import { getDueMistakes, getHighestFrequencyErrorCategory } from '../utils/vaultStorage';
import { getCompletedMissionsToday, getStreakState } from '../services/streakService';
import { useBarnabyDragPhysics } from '../hooks/useBarnabyDragPhysics';
import { BARNABY_VOICE_LABEL_EVENT } from '../hooks/useBarnabyLipSync';
import { BarnabyRig } from './BarnabyRig';
import type { BarnabyGazeRefValue } from './Barnaby3DCanvas';
import {
  BARNABY_STRIDE_BASE_OMEGA,
  BarnabyPawDustEmitter,
} from './BarnabyPawDustEmitter';
import { BarnabyDrawerTab, BarnabyTutorDrawer } from './BarnabyTutorDrawer';
import { ACHIEVEMENTS_SAVED_EVENT, loadAchievementsState } from '../services/achievementService';
import {
  BARNABY_ANIMATION_BADGES,
  BARNABY_BADGE_ANIM_PREVIEW_EVENT,
  BARNABY_BADGE_ANIM_UPDATED_EVENT,
  getBarnabyBadgeSpecById,
  loadEquippedBarnabyBadgeAnimation,
  type BarnabyBadgeAnimationId,
  type BarnabyBadgeCssClass,
} from '../utils/barnabyBadgeAnimations';
import {
  BARNABY_PERFORMANCE_FLAIR_EVENT,
  loadActiveBarnabyPerformanceFlair,
  type BarnabyPerformanceFlairState,
} from '../utils/barnabyPerformanceFlair';

export interface FloatingBarnabyProps {
  currentPath: string;
  user?: UserProfile | null;
  examMode?: 'Academic' | 'General Training';
  onNavigate: (path: string) => void;
  isLoading?: boolean;
}

export const FloatingBarnaby: React.FC<FloatingBarnabyProps> = ({
  currentPath,
  user,
  examMode = 'Academic',
  onNavigate,
}) => {
  const [visibility, setVisibility] = useState<BarnabyVisibilitySetting>(() =>
    getBarnabyVisibility()
  );
  const [globalExamActive, setGlobalExamActive] = useState<boolean>(() => isGlobalExamRunning());
  const [analyzingState, setAnalyzingState] = useState<BarnabyAnalyzingDetail>(() =>
    getGlobalBarnabyAnalyzing()
  );
  const [isCelebrating, setIsCelebrating] = useState(false);
  const [isMinimized, setIsMinimized] = useState<boolean>(() => readMinimizedPreference());
  const [isFocusMode, setIsFocusMode] = useState<boolean>(() => getBarnabyFocusMode());
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [drawerInitialTab, setDrawerInitialTab] = useState<BarnabyDrawerTab>('coach');
  const [isQuickMenuOpen, setIsQuickMenuOpen] = useState(false);

  // Autonomous feline state machine phases (starts calm & friendly in 'settling')
  const [autonomousPhase, setAutonomousPhase] = useState<AutonomousPhase>('settling');
  const [isDeepSleeping, setIsDeepSleeping] = useState(false);
  const [isSessionBored, setIsSessionBored] = useState(false);
  const [isUserTyping, setIsUserTyping] = useState(false);
  const [isListeningMic, setIsListeningMic] = useState(false);
  const [isEnergetic, setIsEnergetic] = useState(false);
  const [isSelectionThinking, setIsSelectionThinking] = useState(false);
  const [isAiThinking, setIsAiThinking] = useState<boolean>(() => getGlobalBarnabyThinking());
  const [isPurring, setIsPurring] = useState(false);

  const [hopSignal, setHopSignal] = useState(0);
  const [affectionSignal, setAffectionSignal] = useState(0);
  const [activePerformanceEmote, setActivePerformanceEmote] = useState<{
    emote: BarnabyEmoteId;
    label: string;
    lab?: string;
  } | null>(null);
  const [emoteSignal, setEmoteSignal] = useState(0);
  const [microBubbleText, setMicroBubbleText] = useState<string | null>(null);
  const [microBubbleAction, setMicroBubbleAction] = useState<{
    label: string;
    route: string;
  } | null>(null);
  const [activeVoiceLabel, setActiveVoiceLabel] = useState<string | null>(null);
  const [isBubbleCollapsed, setIsBubbleCollapsed] = useState<boolean>(() =>
    readBubbleCollapsedPreference()
  );
  const isBubbleCollapsedRef = useRef(isBubbleCollapsed);
  isBubbleCollapsedRef.current = isBubbleCollapsed;
  const [bubbleDragOffset, setBubbleDragOffset] = useState<{ dx: number; dy: number }>(() =>
    readBubbleOffsetPreference()
  );
  const tipIndexRef = useRef(0);
  const lastProactiveNudgeKeyRef = useRef<string | null>(null);
  const quickMenuRef = useRef<HTMLDivElement | null>(null);

  // Voice cue & tutor speech state (zero autoplay)
  const [isSpeakingCue, setIsSpeakingCue] = useState(false);
  const isSpeakingCueRef = useRef(false);
  isSpeakingCueRef.current = isSpeakingCue;
  const [speakCueSignal, setSpeakCueSignal] = useState(0);
  const [stopCueSignal, setStopCueSignal] = useState(0);
  const [isExternalSpeaking, setIsExternalSpeaking] = useState(false);
  const [isSpeechSynthSpeaking, setIsSpeechSynthSpeaking] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isNodding, setIsNodding] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1200
  );

  // Patrol & facing state (patrol position mutates DOM ref directly during walk to prevent 60fps React re-renders)
  const [patrolDx, setPatrolDx] = useState(0);
  const [facingDirection, setFacingDirection] = useState<'left' | 'right'>('left');
  const [isLandingToIdle, setIsLandingToIdle] = useState(false);
  const [isCelebratingSpin, setIsCelebratingSpin] = useState(false);
  // Randomized calm idle micro-movement state ('rest' keeps Barnaby peacefully still between subtle actions)
  const [idleMicroAction, setIdleMicroAction] = useState<BarnabyIdleMicroAction>('rest');
  // Independent natural blink-state controller (short-lived 220ms .barnaby-rig-blink while idle motion stays active)
  const [isBlinking, setIsBlinking] = useState(false);
  // Independent organic motion layer (continuous soft breathing + occasional ear twitch, head tilt, weight shift, stretch)
  const [naturalMotion, setNaturalMotion] = useState<BarnabyNaturalMotion>('breathe');

  const patrolDxRef = useRef(0);
  const drawerClearDxRef = useRef(0);
  const dragOffsetRef = useRef({ dx: 0, dy: 0 });
  const rootPositionRef = useRef<HTMLDivElement | null>(null);
  const characterBoxRef = useRef<HTMLDivElement | null>(null);
  const gazeRef = useRef<BarnabyGazeRefValue>({ rotDeg: 0, x: 0, y: 0 });
  const didActuallyWalkRef = useRef(false);
  const activeParticleTimeoutsRef = useRef<Set<number>>(new Set());
  const landingTimerRef = useRef<number | null>(null);
  const spinTimerRef = useRef<number | null>(null);
  const prevAutonomousPhaseRef = useRef<AutonomousPhase>(autonomousPhase);

  const prefersReducedMotion = useReducedMotion();
  // Threshold-driven inactivity flag (avoids 1Hz full-tree re-renders!)
  const [isInactiveOverFiveMin, setIsInactiveOverFiveMin] = useState(false);
  const [isHoveredOnBarnaby, setIsHoveredOnBarnaby] = useState(false);
  const [encouragementWindowActive, setEncouragementWindowActive] = useState(false);
  const [streakState, setStreakState] = useState(() => getStreakState());
  const [equippedBadgeAnimId, setEquippedBadgeAnimId] = useState<BarnabyBadgeAnimationId>(() =>
    loadEquippedBarnabyBadgeAnimation()
  );
  const [previewBadgeAnimId, setPreviewBadgeAnimId] = useState<
    Exclude<BarnabyBadgeAnimationId, 'classic_calm'> | null
  >(null);
  const [performanceFlair, setPerformanceFlair] = useState<BarnabyPerformanceFlairState | null>(() =>
    loadActiveBarnabyPerformanceFlair()
  );
  const [dailyGoalEval, setDailyGoalEval] = useState(() =>
    evaluateDailyGoalProgress(
      loadDailySprintProgress(),
      getCompletedMissionsToday(getStreakState()).length
    )
  );
  const celebratedDashboardStreakRef = useRef<number | null>(null);
  const badgePreviewTimerRef = useRef<number | null>(null);
  const knownUnlockedBadgeIdsRef = useRef<Set<string>>(
    new Set(Object.keys(loadAchievementsState().unlockedAtById))
  );

  const lastInteractionTsRef = useRef(Date.now());
  const prevDailyGoalMetRef = useRef(dailyGoalEval.isDailyGoalMet);
  const encouragementNotifiedRef = useRef(false);
  const encouragementPromptIdxRef = useRef(0);
  const encouragementHideTimerRef = useRef<number | null>(null);
  const celebrationTimerRef = useRef<number | null>(null);
  const energeticTimerRef = useRef<number | null>(null);
  const purrTimerRef = useRef<number | null>(null);
  const bubbleTimerRef = useRef<number | null>(null);
  const drawerTimerRef = useRef<number | null>(null);
  const writingIdleWakeTimerRef = useRef<number | null>(null);
  const selectionThinkingTimerRef = useRef<number | null>(null);
  const emoteTimerRef = useRef<number | null>(null);
  const walkRafRef = useRef<number | null>(null);
  const phaseTimerRef = useRef<number | null>(null);
  const idleMicroStartTimerRef = useRef<number | null>(null);
  const idleMicroResetTimerRef = useRef<number | null>(null);
  const lastIdleMicroActionRef = useRef<BarnabyIdleMicroAction | null>(null);
  const blinkStartTimerRef = useRef<number | null>(null);
  const blinkEndTimerRef = useRef<number | null>(null);
  const blinkFollowupTimerRef = useRef<number | null>(null);
  const naturalMotionStartTimerRef = useRef<number | null>(null);
  const naturalMotionResetTimerRef = useRef<number | null>(null);
  const lastNaturalMotionRef = useRef<BarnabyNaturalMotion | null>(null);
  const nodTimerRef = useRef<number | null>(null);

  // Petting stroke refs
  const petReversalsRef = useRef(0);
  const lastStrokeDirRef = useRef<'left' | 'right' | null>(null);
  const lastStrokeTimeRef = useRef(0);
  const lastStrokeXRef = useRef(0);
  const petCooldownRef = useRef(false);

  const normalizedPath = (currentPath || '/').replace(/\/+$/, '') || '/';

  const mode: BarnabyMode = useMemo(
    () =>
      resolveBarnabyMode({
        globalExamActive,
        currentPath: normalizedPath,
        isCelebrating: isCelebrating || isEnergetic,
        isDrawerOpen,
        timedPaths: TIMED_EXAM_PATHS,
      }),
    [globalExamActive, normalizedPath, isCelebrating, isEnergetic, isDrawerOpen]
  );

  const isFocusModeActive = isFocusMode || mode === 'focus';

  const syncRootTransform = useCallback((pDx: number, dDx: number, dDy: number) => {
    const el = rootPositionRef.current;
    if (el) {
      el.style.transform = `translate3d(${Math.round(
        dDx + pDx + drawerClearDxRef.current
      )}px, ${Math.round(dDy)}px, 0)`;
    }
  }, []);

  const showMicroBubble = useCallback(
    (
      text: string,
      durationMs = MICRO_BUBBLE_DURATION_MS,
      action?: { label: string; route: string } | null
    ) => {
      if (isFocusModeActive || isBubbleCollapsedRef.current) return;
      setMicroBubbleText(text);
      setMicroBubbleAction(action ?? null);
      setActiveVoiceLabel(null);
      if (bubbleTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(bubbleTimerRef.current);
      }
      if (typeof window !== 'undefined') {
        const scheduleHide = (waitMs: number) => {
          bubbleTimerRef.current = window.setTimeout(() => {
            if (isSpeakingCueRef.current) {
              scheduleHide(1800);
              return;
            }
            setMicroBubbleText(null);
            setMicroBubbleAction(null);
            setActiveVoiceLabel(null);
            bubbleTimerRef.current = null;
          }, waitMs);
        };
        scheduleHide(durationMs);
      }
    },
    [isFocusModeActive]
  );

  const registerActivity = useCallback(() => {
    lastInteractionTsRef.current = Date.now();
    encouragementNotifiedRef.current = false;
    setIsInactiveOverFiveMin(false);
    setEncouragementWindowActive(false);
    setIsSessionBored(false);
    setIsDeepSleeping(false);
    setAutonomousPhase((prev) =>
      prev === 'bored' || prev === 'sleeping' ? 'settling' : prev
    );
  }, []);

  const openDrawerTab = useCallback(
    (tab: BarnabyDrawerTab) => {
      registerActivity();
      setIsQuickMenuOpen(false);
      setDrawerInitialTab(tab);
      setIsDrawerOpen(true);
    },
    [registerActivity]
  );

  const triggerLandingSquash = useCallback(() => {
    setIsLandingToIdle(true);
    if (landingTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(landingTimerRef.current);
    }
    if (typeof window !== 'undefined') {
      landingTimerRef.current = window.setTimeout(() => {
        setIsLandingToIdle(false);
        landingTimerRef.current = null;
      }, 420);
    }
  }, []);

  /** Unified celebration trigger with zero competing timers */
  const triggerCelebrationSpinAndStars = useCallback(
    (bubbleMsg?: string, durationMs = ENERGETIC_DURATION_MS) => {
      registerActivity();
      setAutonomousPhase('settling');
      setIsCelebrating(true);
      setIsEnergetic(true);
      setIsCelebratingSpin(true);
      setAffectionSignal((n) => n + 1);
      setHopSignal((n) => n + 1);
      if (bubbleMsg) {
        showMicroBubble(bubbleMsg, Math.max(durationMs, 4000));
      }

      if (spinTimerRef.current !== null) window.clearTimeout(spinTimerRef.current);
      if (energeticTimerRef.current !== null) window.clearTimeout(energeticTimerRef.current);
      if (celebrationTimerRef.current !== null) window.clearTimeout(celebrationTimerRef.current);

      if (typeof window !== 'undefined') {
        spinTimerRef.current = window.setTimeout(() => {
          setIsCelebratingSpin(false);
          spinTimerRef.current = null;
        }, 820);

        const settledDur = Math.max(1200, durationMs);
        celebrationTimerRef.current = window.setTimeout(() => {
          setIsEnergetic(false);
          setIsCelebrating(false);
          triggerLandingSquash();
          celebrationTimerRef.current = null;
        }, settledDur);
      }
    },
    [registerActivity, showMicroBubble, triggerLandingSquash]
  );

  // Only fire landing squash when Barnaby actually walked a non-zero distance
  useEffect(() => {
    const prev = prevAutonomousPhaseRef.current;
    if (
      (prev === 'walking_out' || prev === 'walking_back') &&
      autonomousPhase !== 'walking_out' &&
      autonomousPhase !== 'walking_back' &&
      didActuallyWalkRef.current
    ) {
      didActuallyWalkRef.current = false;
      triggerLandingSquash();
    }
    prevAutonomousPhaseRef.current = autonomousPhase;
  }, [autonomousPhase, triggerLandingSquash]);

  const triggerEnergeticBurst = useCallback(
    (durationMs = ENERGETIC_DURATION_MS) => {
      registerActivity();
      setAutonomousPhase('settling');
      setIsEnergetic(true);
      setAffectionSignal((n) => n + 1);
      setHopSignal((n) => n + 1);
      if (energeticTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(energeticTimerRef.current);
      }
      if (typeof window !== 'undefined') {
        energeticTimerRef.current = window.setTimeout(() => {
          setIsEnergetic(false);
          triggerLandingSquash();
          energeticTimerRef.current = null;
        }, durationMs);
      }
    },
    [registerActivity, triggerLandingSquash]
  );

  const toggleMinimized = useCallback((nextVal: boolean) => {
    setIsMinimized(nextVal);
    if (nextVal) {
      setMicroBubbleText(null);
      setStopCueSignal((n) => n + 1);
    }
    try {
      localStorage.setItem(MINIMIZED_STORAGE_KEY, String(nextVal));
    } catch {}
  }, []);

  const toggleFocusMode = useCallback((nextVal: boolean) => {
    setIsFocusMode(nextVal);
    setBarnabyFocusMode(nextVal);
  }, []);

  const handleToggleSpeakCue = useCallback(() => {
    if (isSpeakingCue) {
      setStopCueSignal((n) => n + 1);
    } else {
      setSpeakCueSignal((n) => n + 1);
    }
  }, [isSpeakingCue]);

  const handleSingleTap = useCallback(() => {
    setIsQuickMenuOpen(false);
    const wasResting =
      isDeepSleeping ||
      isSessionBored ||
      autonomousPhase === 'bored' ||
      autonomousPhase === 'sleeping';
    registerActivity();
    if (wasResting) {
      setAutonomousPhase('settling');
      triggerEnergeticBurst(1500);
      showMicroBubble('Ready when you are. Tap anytime for focused guidance on this screen.', 3200);
      return;
    }
    setStopCueSignal((n) => n + 1);
    setHopSignal((n) => n + 1);
    if (drawerTimerRef.current !== null) {
      window.clearTimeout(drawerTimerRef.current);
    }
    drawerTimerRef.current = window.setTimeout(() => {
      setDrawerInitialTab('coach');
      setIsDrawerOpen(true);
    }, 110);
  }, [
    autonomousPhase,
    isDeepSleeping,
    isSessionBored,
    registerActivity,
    showMicroBubble,
    triggerEnergeticBurst,
  ]);

  const handleCollapseBubble = useCallback(() => {
    setMicroBubbleText(null);
    setMicroBubbleAction(null);
    setActiveVoiceLabel(null);
    setStopCueSignal((n) => n + 1);
    setIsBubbleCollapsed(true);
    isBubbleCollapsedRef.current = true;
    saveBubbleCollapsedPreference(true);
  }, []);

  const handleBubbleDragChange = useCallback((dx: number, dy: number, persist: boolean) => {
    setBubbleDragOffset({ dx, dy });
    if (persist) {
      saveBubbleOffsetPreference(dx, dy);
    }
  }, []);

  const resetToCornerRef = useRef<() => void>(() => {});

  // Double-tap -> Snap back cleanly to corner anchor
  const handleDoubleTap = useCallback(() => {
    registerActivity();
    patrolDxRef.current = 0;
    setPatrolDx(0);
    setBubbleDragOffset({ dx: 0, dy: 0 });
    saveBubbleOffsetPreference(0, 0);
    setIsBubbleCollapsed(false);
    isBubbleCollapsedRef.current = false;
    saveBubbleCollapsedPreference(false);
    resetToCornerRef.current();
    triggerEnergeticBurst(1800);
    showMicroBubble('Returned to anchor. Tap anytime to open guidance.', 2600);
  }, [registerActivity, showMicroBubble, triggerEnergeticBurst]);

  const handleLongPress = useCallback(() => {
    toggleMinimized(true);
  }, [toggleMinimized]);

  const { pos, effSize, dragOffset, dragVelocity, isDragging, dockSide, resetToSafeCorner, handlers } =
    useBarnabyDragPhysics({
      characterSize: 96,
      mobileCharacterSize: 60,
      desktopBottomOffset: 12,
      desktopRightOffset: 12,
      mobileBottomOffset: 76,
      mobileRightOffset: 10,
      minTop: 76,
      minBottom: 76,
      edgeMargin: 10,
      onSingleTap: handleSingleTap,
      onDoubleTap: handleDoubleTap,
      onLongPress: handleLongPress,
    });

  resetToCornerRef.current = resetToSafeCorner;
  dragOffsetRef.current = dragOffset;

  // Keep DOM transform synced whenever dragOffset or patrolDx settles
  useEffect(() => {
    syncRootTransform(patrolDxRef.current, dragOffset.dx, dragOffset.dy);
  }, [dragOffset.dx, dragOffset.dy, patrolDx, syncRootTransform]);

  // Hovering wakes Barnaby gently
  const handleHoverWake = useCallback(() => {
    setIsHoveredOnBarnaby(true);
    if (autonomousPhase === 'bored') {
      registerActivity();
    }
  }, [autonomousPhase, registerActivity]);

  const handleHoverLeave = useCallback(() => {
    setIsHoveredOnBarnaby(false);
  }, []);

  // Tactile calm response to gentle cursor interaction
  const handlePettingPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (isDragging || petCooldownRef.current) return;
      if (autonomousPhase === 'bored') registerActivity();
      if (isDeepSleeping || autonomousPhase === 'sleeping') return;

      const now = performance.now();
      const currentX = e.clientX;

      if (lastStrokeTimeRef.current === 0 || now - lastStrokeTimeRef.current > 500) {
        lastStrokeXRef.current = currentX;
        lastStrokeTimeRef.current = now;
        petReversalsRef.current = 0;
        lastStrokeDirRef.current = null;
        return;
      }

      const dx = currentX - lastStrokeXRef.current;
      if (Math.abs(dx) > 6) {
        const currentDir = dx > 0 ? 'right' : 'left';
        if (lastStrokeDirRef.current && lastStrokeDirRef.current !== currentDir) {
          petReversalsRef.current += 1;
          if (petReversalsRef.current >= 3) {
            petReversalsRef.current = 0;
            petCooldownRef.current = true;
            setIsPurring(true);
            triggerEnergeticBurst(2200);

            const mentorNotes = [
              'Steady daily practice builds reliable Band 8+ habits.',
              'Focus on one recurring error pattern at a time.',
              'Accuracy under calm pacing beats rushing through questions.',
              'Tap me anytime for a clue on your current task.',
            ];
            showMicroBubble(mentorNotes[Math.floor(Math.random() * mentorNotes.length)], 3200);

            if (purrTimerRef.current !== null) window.clearTimeout(purrTimerRef.current);
            purrTimerRef.current = window.setTimeout(() => {
              setIsPurring(false);
              purrTimerRef.current = null;
            }, 2200);

            window.setTimeout(() => {
              petCooldownRef.current = false;
            }, 5000);
          }
        }
        lastStrokeDirRef.current = currentDir;
        lastStrokeXRef.current = currentX;
        lastStrokeTimeRef.current = now;
      }
    },
    [
      autonomousPhase,
      isDeepSleeping,
      isDragging,
      registerActivity,
      showMicroBubble,
      triggerEnergeticBurst,
    ]
  );

  useEffect(() => {
    if (isDragging) {
      registerActivity();
      patrolDxRef.current = 0;
      setPatrolDx(0);
      setAutonomousPhase('settling');
    }
  }, [isDragging, registerActivity]);

  // Listen to visibility, focus mode, global active exam, external open trigger, analyzing & speaking events
  useEffect(() => {
    const onVis = (e: Event) => {
      const next = (e as CustomEvent<BarnabyVisibilitySetting>).detail;
      if (next) setVisibility(next);
    };
    const onFocusModeChanged = (e: Event) => {
      const next = Boolean((e as CustomEvent<boolean>).detail);
      setIsFocusMode(next);
    };
    window.addEventListener(BARNABY_VISIBILITY_EVENT, onVis);
    window.addEventListener(BARNABY_FOCUS_MODE_EVENT, onFocusModeChanged);
    return () => {
      window.removeEventListener(BARNABY_VISIBILITY_EVENT, onVis);
      window.removeEventListener(BARNABY_FOCUS_MODE_EVENT, onFocusModeChanged);
    };
  }, []);

  useEffect(() => {
    if (!isFocusModeActive) return;
    setMicroBubbleText(null);
    setMicroBubbleAction(null);
    setActiveVoiceLabel(null);
    setIsQuickMenuOpen(false);
    if (isFocusMode) {
      setIsDrawerOpen(false);
    }
    setStopCueSignal((n) => n + 1);
    setIsSpeakingCue(false);
    setIsExternalSpeaking(false);
    setIsSpeaking(false);
    setIsUserTyping(false);
    setIsListeningMic(false);
    setIsNodding(false);
    setIsBlinking(false);
    setIsCelebrating(false);
    setIsCelebratingSpin(false);
    setIsEnergetic(false);
    setIsPurring(false);
    setIsLandingToIdle(false);
    setActivePerformanceEmote(null);
    setPreviewBadgeAnimId(null);
    setNaturalMotion('breathe');
    setIdleMicroAction('rest');
    patrolDxRef.current = 0;
    setPatrolDx(0);
  }, [isFocusMode, isFocusModeActive]);

  useEffect(() => {
    const onHide = () => setGlobalExamActive(true);
    const onShow = () => setGlobalExamActive(false);
    const onOpen = () => {
      registerActivity();
      if (isMinimized) toggleMinimized(false);
      setIsDrawerOpen(true);
    };
    window.addEventListener('barnaby-float-hide', onHide);
    window.addEventListener('barnaby-float-show', onShow);
    window.addEventListener('barnaby-float-open', onOpen);
    return () => {
      window.removeEventListener('barnaby-float-hide', onHide);
      window.removeEventListener('barnaby-float-show', onShow);
      window.removeEventListener('barnaby-float-open', onOpen);
    };
  }, [isMinimized, registerActivity, toggleMinimized]);

  useEffect(() => {
    const onAnalyzing = (e: Event) => {
      const detail = (e as CustomEvent<BarnabyAnalyzingDetail>).detail;
      if (detail) {
        const nextAnalyzing = Boolean(detail.isAnalyzing);
        setAnalyzingState({ isAnalyzing: nextAnalyzing, label: detail.label });
        if (nextAnalyzing) {
          showMicroBubble(detail.label || 'Analyzing your response...', MICRO_BUBBLE_DURATION_MS);
        }
      }
    };
    const onThinking = (e: Event) => {
      const detail = (e as CustomEvent<BarnabyThinkingDetail>).detail;
      if (detail) {
        setIsAiThinking(Boolean(detail.thinking));
      }
    };
    window.addEventListener(BARNABY_ANALYZING_EVENT, onAnalyzing);
    window.addEventListener(BARNABY_THINKING_EVENT, onThinking);
    return () => {
      window.removeEventListener(BARNABY_ANALYZING_EVENT, onAnalyzing);
      window.removeEventListener(BARNABY_THINKING_EVENT, onThinking);
    };
  }, [showMicroBubble]);

  // Sync speech state ONLY from Barnaby's own voice (never unrelated Listening/Examiner playback)
  useEffect(() => {
    const onTutorSpeaking = (e: Event) => {
      const detail = (e as CustomEvent<{ speaking?: boolean }>).detail;
      setIsExternalSpeaking(Boolean(detail?.speaking));
    };

    const onVoiceLabel = (e: Event) => {
      const detail = (e as CustomEvent<{ voiceLabel?: string | null; active?: boolean }>).detail;
      if (!detail) return;
      if (detail.active && detail.voiceLabel) {
        setActiveVoiceLabel(detail.voiceLabel);
      } else if (detail.active === false && detail.voiceLabel) {
        setActiveVoiceLabel(detail.voiceLabel);
      }
    };

    const onMicLevel = (e: Event) => {
      const detail = (e as CustomEvent<{ level?: number; active?: boolean }>).detail;
      if (!detail || detail.active === false) {
        setIsListeningMic(false);
      } else {
        setIsListeningMic(Number(detail.level || 0) > 0.04);
      }
    };

    const onDrawerTyping = (e: Event) => {
      const detail = (e as CustomEvent<{ typing?: boolean }>).detail;
      if (!detail) return;
      if (detail.typing) {
        setIsUserTyping(true);
        if (writingIdleWakeTimerRef.current !== null) {
          window.clearTimeout(writingIdleWakeTimerRef.current);
        }
        writingIdleWakeTimerRef.current = window.setTimeout(() => {
          setIsUserTyping(false);
          writingIdleWakeTimerRef.current = null;
        }, 1800);
      } else {
        setIsUserTyping(false);
      }
    };

    window.addEventListener('bandsprint_barnaby_speaking', onTutorSpeaking);
    window.addEventListener(BARNABY_VOICE_LABEL_EVENT, onVoiceLabel);
    window.addEventListener('bandsprint_barnaby_mic_level', onMicLevel);
    window.addEventListener('bandsprint_barnaby_user_typing', onDrawerTyping);
    return () => {
      window.removeEventListener('bandsprint_barnaby_speaking', onTutorSpeaking);
      window.removeEventListener(BARNABY_VOICE_LABEL_EVENT, onVoiceLabel);
      window.removeEventListener('bandsprint_barnaby_mic_level', onMicLevel);
      window.removeEventListener('bandsprint_barnaby_user_typing', onDrawerTyping);
    };
  }, []);

  // Track browser speechSynthesis speaking state directly while Barnaby is active
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      isFocusModeActive ||
      isMinimized ||
      !('speechSynthesis' in window)
    ) {
      setIsSpeechSynthSpeaking(false);
      return;
    }

    const syncBrowserSpeech = () => {
      try {
        const synth = window.speechSynthesis;
        const active = Boolean(synth && synth.speaking && !synth.paused);
        setIsSpeechSynthSpeaking((prev) => (prev === active ? prev : active));
      } catch {
        setIsSpeechSynthSpeaking(false);
      }
    };

    syncBrowserSpeech();
    const timer = window.setInterval(syncBrowserSpeech, 90);
    window.addEventListener('bandsprint_barnaby_speaking', syncBrowserSpeech);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('bandsprint_barnaby_speaking', syncBrowserSpeech);
    };
  }, [isFocusModeActive, isMinimized, speakCueSignal, stopCueSignal]);

  // Keep viewportWidth synced so expanded Barnaby clears the open right drawer cleanly on desktop/tablet
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Synchronize unified isSpeaking state across voice cues, tutor drawer speech, and browser speechSynthesis
  useEffect(() => {
    setIsSpeaking(Boolean(isSpeakingCue || isExternalSpeaking || isSpeechSynthSpeaking));
  }, [isSpeakingCue, isExternalSpeaking, isSpeechSynthSpeaking]);

  // Positive Affirmation Listener -> Triggers .barnaby-rig-nod on clicks like 'Complete' or 'Got it'
  const triggerAffirmationNod = useCallback(() => {
    registerActivity();
    setIsNodding(true);
    if (nodTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(nodTimerRef.current);
    }
    if (typeof window !== 'undefined') {
      nodTimerRef.current = window.setTimeout(() => {
        setIsNodding(false);
        nodTimerRef.current = null;
      }, 1900);
    }
  }, [registerActivity]);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof document === 'undefined' ||
      isFocusModeActive ||
      isMinimized
    ) {
      return;
    }

    const POSITIVE_AFFIRMATION_RE =
      /\b(complete|completed|mark\s+completed|mark\s+(?:day\s+)?complete|got\s+it|done|understood|makes\s+sense|sounds\s+good|i\s+understand|confirm|accept|let'?s\s+go)\b/i;
    const NEGATIVE_EXCLUSION_RE =
      /\b(incomplete|uncomplete|hide\s+completed|hiding\s+completed|cancel|delete|remove)\b/i;

    const onDocumentClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement | null)?.closest(
        'button, [role="button"], a, [data-barnaby-affirmation]'
      ) as HTMLElement | null;
      if (!target) return;
      if ((target as HTMLButtonElement).disabled) return;
      if (
        target.closest(
          '[data-testid="floating-barnaby-root"], [data-testid="floating-barnaby-quick-menu"], [data-testid="floating-barnaby-docked"]'
        )
      ) {
        return;
      }

      if (target.hasAttribute('data-barnaby-affirmation')) {
        triggerAffirmationNod();
        return;
      }

      const rawLabel = (target.getAttribute('aria-label') || target.textContent || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!rawLabel || rawLabel.length > 80) return;
      if (NEGATIVE_EXCLUSION_RE.test(rawLabel)) return;
      if (POSITIVE_AFFIRMATION_RE.test(rawLabel)) {
        triggerAffirmationNod();
      }
    };

    const onCustomAffirmation = (_e: Event) => {
      const _detail = (_e as CustomEvent<BarnabyUserAffirmationDetail>).detail;
      triggerAffirmationNod();
    };

    document.addEventListener('click', onDocumentClick, true);
    window.addEventListener(BARNABY_USER_AFFIRMATION_EVENT, onCustomAffirmation);
    return () => {
      document.removeEventListener('click', onDocumentClick, true);
      window.removeEventListener(BARNABY_USER_AFFIRMATION_EVENT, onCustomAffirmation);
      if (nodTimerRef.current !== null) {
        window.clearTimeout(nodTimerRef.current);
        nodTimerRef.current = null;
      }
    };
  }, [isFocusModeActive, isMinimized, triggerAffirmationNod]);

  useEffect(() => {
    if (typeof window === 'undefined' || isFocusModeActive || isMinimized) return;
    const onCelebrate = (e: Event) => {
      const detail = (e as CustomEvent<{ reason?: string; durationMs?: number }>).detail;
      const dur = detail?.durationMs ?? BARNABY_CELEBRATION_DURATION_MS;
      triggerCelebrationSpinAndStars(
        detail?.reason ? `${detail.reason}.` : 'Milestone reached.',
        dur
      );
    };
    const onDiagnosticSaved = () => {
      triggerCelebrationSpinAndStars(
        'Baseline calibrated. Your study plan is ready.',
        BARNABY_CELEBRATION_DURATION_MS
      );
    };
    const onEmoteTriggered = (e: Event) => {
      const detail = (e as CustomEvent<BarnabyEmoteEventDetail>).detail;
      if (!detail || !detail.emote) return;
      const meta = BARNABY_EMOTE_META[detail.emote];
      if (!meta) return;

      const dur = detail.durationMs ?? meta.defaultDurationMs;
      registerActivity();
      setAutonomousPhase('settling');
      setActivePerformanceEmote({
        emote: detail.emote,
        label: meta.label,
        lab: detail.lab,
      });
      setEmoteSignal((n) => n + 1);

      if (detail.emote === 'celebrating') {
        triggerCelebrationSpinAndStars(detail.message, dur);
      } else {
        if (detail.emote === 'proud' || detail.emote === 'surprised') {
          setHopSignal((n) => n + 1);
        }
        if (detail.emote === 'proud') {
          setAffectionSignal((n) => n + 1);
        }
        if (detail.message) {
          showMicroBubble(detail.message, dur);
        }
      }

      if (emoteTimerRef.current !== null) {
        window.clearTimeout(emoteTimerRef.current);
      }
      emoteTimerRef.current = window.setTimeout(() => {
        setActivePerformanceEmote(null);
        emoteTimerRef.current = null;
      }, dur);
    };

    window.addEventListener(BARNABY_CELEBRATION_EVENT, onCelebrate);
    window.addEventListener('bandsprint_diagnostic_saved', onDiagnosticSaved);
    window.addEventListener(BARNABY_EMOTE_EVENT, onEmoteTriggered);
    return () => {
      window.removeEventListener(BARNABY_CELEBRATION_EVENT, onCelebrate);
      window.removeEventListener('bandsprint_diagnostic_saved', onDiagnosticSaved);
      window.removeEventListener(BARNABY_EMOTE_EVENT, onEmoteTriggered);
      if (celebrationTimerRef.current !== null) window.clearTimeout(celebrationTimerRef.current);
      if (emoteTimerRef.current !== null) window.clearTimeout(emoteTimerRef.current);
    };
  }, [
    isFocusModeActive,
    isMinimized,
    registerActivity,
    showMicroBubble,
    triggerCelebrationSpinAndStars,
  ]);

  // Daily Goal & Streak Monitor -> Triggers joyful celebratory spin on goal completion and keeps streak live
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncDailyGoal = () => {
      const latestStreak = getStreakState();
      setStreakState(latestStreak);
      const nextEval = evaluateDailyGoalProgress(
        loadDailySprintProgress(),
        getCompletedMissionsToday(latestStreak).length
      );
      setDailyGoalEval(nextEval);
      if (!prevDailyGoalMetRef.current && nextEval.isDailyGoalMet && !isFocusModeActive && !isMinimized) {
        triggerCelebrationSpinAndStars(`Daily goal met! ${nextEval.metSummary}`);
      }
      prevDailyGoalMetRef.current = nextEval.isDailyGoalMet;
    };

    window.addEventListener(DAILY_SPRINT_SAVED_EVENT, syncDailyGoal);
    window.addEventListener(DAILY_SPRINT_SYNCED_EVENT, syncDailyGoal);
    window.addEventListener('bandsprint_tasks_updated', syncDailyGoal);
    window.addEventListener('bandsprint_streak_updated', syncDailyGoal);
    window.addEventListener(LEARNING_PATH_UPDATED_EVENT, syncDailyGoal);
    return () => {
      window.removeEventListener(DAILY_SPRINT_SAVED_EVENT, syncDailyGoal);
      window.removeEventListener(DAILY_SPRINT_SYNCED_EVENT, syncDailyGoal);
      window.removeEventListener('bandsprint_tasks_updated', syncDailyGoal);
      window.removeEventListener('bandsprint_streak_updated', syncDailyGoal);
      window.removeEventListener(LEARNING_PATH_UPDATED_EVENT, syncDailyGoal);
    };
  }, [isFocusModeActive, isMinimized, triggerCelebrationSpinAndStars]);

  // 7-Day Streak Dashboard Celebration Trigger -> Visibly excites Barnaby when viewing the dashboard
  useEffect(() => {
    if (typeof window === 'undefined' || isMinimized || isFocusModeActive) return;
    const latestStreak = getStreakState();
    setStreakState(latestStreak);

    const onDashboard = DASHBOARD_PATHS.has(normalizedPath);
    if (!onDashboard) {
      celebratedDashboardStreakRef.current = null;
      return;
    }

    if (
      latestStreak.currentStreak >= BARNABY_STREAK_CELEBRATION_DAYS &&
      celebratedDashboardStreakRef.current !== latestStreak.currentStreak
    ) {
      celebratedDashboardStreakRef.current = latestStreak.currentStreak;
      const timer = window.setTimeout(() => {
        setHopSignal((n) => n + 1);
        setAffectionSignal((n) => n + 1);
        showMicroBubble(
          `${latestStreak.currentStreak}-day study streak recorded. Quiet consistency pays off.`,
          5000
        );
      }, 650);
      return () => window.clearTimeout(timer);
    }
  }, [isFocusModeActive, isMinimized, normalizedPath, streakState.currentStreak, showMicroBubble]);

  // Unlockable Milestone Badge Animations Listener -> Sync equipped animation, live previews & new unlocks
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const onBadgeAnimUpdated = (e: Event) => {
      const detail = (e as CustomEvent<BarnabyBadgeAnimationId>).detail;
      setEquippedBadgeAnimId(detail || loadEquippedBarnabyBadgeAnimation());
    };

    const onBadgeAnimPreview = (e: Event) => {
      if (isFocusModeActive || isMinimized) return;
      const detail = (e as CustomEvent<{ animId?: Exclude<BarnabyBadgeAnimationId, 'classic_calm'> }>)
        .detail;
      const animId = detail?.animId;
      if (!animId) return;
      const spec = getBarnabyBadgeSpecById(animId);
      if (!spec) return;
      registerActivity();
      setPreviewBadgeAnimId(animId);
      setHopSignal((n) => n + 1);
      setAffectionSignal((n) => n + 1);
      showMicroBubble(`Previewing animation: ${spec.animationName}.`, 4400);
      if (badgePreviewTimerRef.current !== null) {
        window.clearTimeout(badgePreviewTimerRef.current);
      }
      badgePreviewTimerRef.current = window.setTimeout(() => {
        setPreviewBadgeAnimId(null);
        badgePreviewTimerRef.current = null;
      }, 4500);
    };

    const onAchievementsSaved = () => {
      setEquippedBadgeAnimId(loadEquippedBarnabyBadgeAnimation());
      if (isFocusModeActive || isMinimized) return;
      const unlockedMap = loadAchievementsState().unlockedAtById;
      for (const spec of BARNABY_ANIMATION_BADGES) {
        if (unlockedMap[spec.milestoneId] && !knownUnlockedBadgeIdsRef.current.has(spec.milestoneId)) {
          knownUnlockedBadgeIdsRef.current.add(spec.milestoneId);
          setPreviewBadgeAnimId(spec.id);
          setHopSignal((n) => n + 1);
          setAffectionSignal((n) => n + 1);
          showMicroBubble(
            `${spec.badgeTitle} unlocked: ${spec.animationName}.`,
            5600,
            { label: 'View Badges', route: '/progress/badges' }
          );
          if (badgePreviewTimerRef.current !== null) {
            window.clearTimeout(badgePreviewTimerRef.current);
          }
          badgePreviewTimerRef.current = window.setTimeout(() => {
            setPreviewBadgeAnimId(null);
            badgePreviewTimerRef.current = null;
          }, 4800);
          break;
        }
      }
    };

    window.addEventListener(BARNABY_BADGE_ANIM_UPDATED_EVENT, onBadgeAnimUpdated);
    window.addEventListener(BARNABY_BADGE_ANIM_PREVIEW_EVENT, onBadgeAnimPreview);
    window.addEventListener(ACHIEVEMENTS_SAVED_EVENT, onAchievementsSaved);
    return () => {
      window.removeEventListener(BARNABY_BADGE_ANIM_UPDATED_EVENT, onBadgeAnimUpdated);
      window.removeEventListener(BARNABY_BADGE_ANIM_PREVIEW_EVENT, onBadgeAnimPreview);
      window.removeEventListener(ACHIEVEMENTS_SAVED_EVENT, onAchievementsSaved);
      if (badgePreviewTimerRef.current !== null) {
        window.clearTimeout(badgePreviewTimerRef.current);
      }
    };
  }, [isFocusModeActive, isMinimized, registerActivity, showMicroBubble]);

  // Personal High-Score Performance Flair Listener -> Activates subtle barnaby-flair-aura-pulse glow
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let expiryTimer: number | null = null;

    const applyFlairState = (flair: BarnabyPerformanceFlairState | null, announce: boolean) => {
      if (expiryTimer !== null) {
        window.clearTimeout(expiryTimer);
        expiryTimer = null;
      }
      if (!flair || !flair.active || Date.now() >= flair.expiresAt) {
        setPerformanceFlair(null);
        return;
      }
      setPerformanceFlair(flair);
      const remaining = Math.max(0, flair.expiresAt - Date.now());
      expiryTimer = window.setTimeout(() => {
        setPerformanceFlair(null);
        expiryTimer = null;
      }, remaining);

      if (announce && !isFocusModeActive && !isMinimized) {
        registerActivity();
        setHopSignal((n) => n + 1);
        setAffectionSignal((n) => n + 1);
        const deltaNote = flair.previousBestLabel
          ? ` (up from ${flair.previousBestLabel})`
          : '';
        showMicroBubble(
          `Personal high in ${flair.labLabel}: ${flair.scoreLabel}${deltaNote}.`,
          5200
        );
      }
    };

    applyFlairState(loadActiveBarnabyPerformanceFlair(), false);

    const onPerformanceFlair = (e: Event) => {
      const detail = (e as CustomEvent<BarnabyPerformanceFlairState | null>).detail;
      applyFlairState(detail ?? null, Boolean(detail && detail.active));
    };

    window.addEventListener(BARNABY_PERFORMANCE_FLAIR_EVENT, onPerformanceFlair);
    return () => {
      window.removeEventListener(BARNABY_PERFORMANCE_FLAIR_EVENT, onPerformanceFlair);
      if (expiryTimer !== null) {
        window.clearTimeout(expiryTimer);
      }
    };
  }, [isFocusModeActive, isMinimized, registerActivity, showMicroBubble]);

  // Circadian greeting on initial mount
  const circadianGreetedRef = useRef(false);
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      circadianGreetedRef.current ||
      isMinimized ||
      isFocusModeActive
    ) {
      return;
    }
    circadianGreetedRef.current = true;

    const timer = window.setTimeout(() => {
      const hour = new Date().getHours();
      const displayName = user ? sanitizeCandidateName(user.name, user.email) : 'Candidate';
      let greet = '';
      if (hour >= 5 && hour < 12) {
        greet = `Good morning, ${displayName}. A focused 15-minute block sets the pace for today.`;
      } else if (hour >= 12 && hour < 17) {
        greet = `Good afternoon, ${displayName}. Short, deliberate drills keep retention sharp.`;
      } else if (hour >= 17 && hour < 22) {
        greet = `Good evening, ${displayName}. Reviewing recent mistakes consolidates memory.`;
      } else {
        greet = `Late session, ${displayName}. Keep this block concise and rest well afterward.`;
      }
      showMicroBubble(greet, 4200);
    }, 950);

    return () => window.clearTimeout(timer);
  }, [isFocusModeActive, isMinimized, showMicroBubble, user]);

  // Study Fatigue Monitor (35 continuous minutes)
  const sessionStartRef = useRef(Date.now());
  const lastFatigueNoticeRef = useRef(0);
  useEffect(() => {
    if (typeof window === 'undefined' || isFocusModeActive || isMinimized) return;
    const fatigueTimer = window.setInterval(() => {
      const now = Date.now();
      if (
        now - sessionStartRef.current >= STUDY_FATIGUE_INTERVAL_MS &&
        now - lastFatigueNoticeRef.current >= 25 * 60 * 1000
      ) {
        lastFatigueNoticeRef.current = now;
        showMicroBubble('35 minutes of focused study complete. Take a brief 60-second rest.', 4600);
      }
    }, 30000);
    return () => window.clearInterval(fatigueTimer);
  }, [isFocusModeActive, isMinimized, showMicroBubble]);

  // Reset route-scoped states cleanly on navigation
  useEffect(() => {
    setIsUserTyping(false);
    patrolDxRef.current = 0;
    setPatrolDx(0);
    setAutonomousPhase('settling');
    registerActivity();
  }, [normalizedPath, registerActivity]);

  // Threshold-based Inactivity & Active Typing Posture Monitor
  useEffect(() => {
    if (typeof window === 'undefined' || isFocusModeActive || isMinimized) return;

    const onWindowActivity = () => {
      lastInteractionTsRef.current = Date.now();
      encouragementNotifiedRef.current = false;
      setIsInactiveOverFiveMin((prev) => (prev ? false : prev));
      setEncouragementWindowActive((prev) => (prev ? false : prev));
      setIsSessionBored((prev) => (prev ? false : prev));
      if (encouragementHideTimerRef.current !== null) {
        window.clearTimeout(encouragementHideTimerRef.current);
        encouragementHideTimerRef.current = null;
      }
      setIsDeepSleeping((prev) => {
        if (prev) setAutonomousPhase('settling');
        return false;
      });
    };

    const onLearnerKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'TEXTAREA' ||
          target.tagName === 'INPUT' ||
          target.isContentEditable)
      ) {
        setIsUserTyping(true);
        setAutonomousPhase('settling');
        if (writingIdleWakeTimerRef.current !== null) {
          window.clearTimeout(writingIdleWakeTimerRef.current);
        }
        writingIdleWakeTimerRef.current = window.setTimeout(() => {
          setIsUserTyping(false);
          writingIdleWakeTimerRef.current = null;
        }, 1800);
      }
    };

    window.addEventListener('pointerdown', onWindowActivity, { passive: true });
    window.addEventListener('keydown', onWindowActivity, { passive: true });
    window.addEventListener('keydown', onLearnerKeyDown, { passive: true });
    window.addEventListener('touchstart', onWindowActivity, { passive: true });
    window.addEventListener('scroll', onWindowActivity, { passive: true });

    const idleCheckTimer = window.setInterval(() => {
      const idleMs = Date.now() - lastInteractionTsRef.current;

      if (isDragging || isDrawerOpen || isMinimized || isCelebrating || isEnergetic) return;

      // 5+ minutes of user inactivity -> wake Barnaby into 'encouraging' cheer mood!
      if (idleMs >= BARNABY_INACTIVITY_ENCOURAGE_MS && !encouragementNotifiedRef.current) {
        encouragementNotifiedRef.current = true;
        setIsInactiveOverFiveMin(true);
        setIsSessionBored(false);
        setIsDeepSleeping(false);
        setAutonomousPhase('settling');
        setEncouragementWindowActive(true);

        const prompt =
          BARNABY_ENCOURAGING_PROMPTS[
            encouragementPromptIdxRef.current % BARNABY_ENCOURAGING_PROMPTS.length
          ];
        encouragementPromptIdxRef.current += 1;
        showMicroBubble(prompt, 6200);

        if (encouragementHideTimerRef.current !== null) {
          window.clearTimeout(encouragementHideTimerRef.current);
        }
        encouragementHideTimerRef.current = window.setTimeout(() => {
          setEncouragementWindowActive(false);
          encouragementHideTimerRef.current = null;
        }, BARNABY_MOOD_APPEAR_DWELL_MS);
        return;
      }

      if (idleMs >= DEEP_SLEEP_IDLE_MS && idleMs < BARNABY_INACTIVITY_ENCOURAGE_MS) {
        setIsSessionBored(false);
        setIsDeepSleeping((prev) => (prev ? prev : true));
      } else if (idleMs >= BARNABY_BORED_IDLE_MS && idleMs < DEEP_SLEEP_IDLE_MS) {
        setIsSessionBored((prev) => (prev ? prev : true));
      }
    }, 3000);

    return () => {
      window.removeEventListener('pointerdown', onWindowActivity);
      window.removeEventListener('keydown', onWindowActivity);
      window.removeEventListener('keydown', onLearnerKeyDown);
      window.removeEventListener('touchstart', onWindowActivity);
      window.removeEventListener('scroll', onWindowActivity);
      window.clearInterval(idleCheckTimer);
      if (writingIdleWakeTimerRef.current !== null) {
        window.clearTimeout(writingIdleWakeTimerRef.current);
      }
    };
  }, [
    isCelebrating,
    isDragging,
    isDrawerOpen,
    isEnergetic,
    isFocusModeActive,
    isMinimized,
    normalizedPath,
    showMicroBubble,
  ]);

  // Smooth, Flicker-Free Autonomous State Machine Loop
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      isFocusModeActive ||
      isMinimized ||
      isDragging ||
      isDrawerOpen ||
      isDeepSleeping ||
      isUserTyping ||
      isListeningMic ||
      isEnergetic ||
      isCelebrating ||
      isSpeakingCue ||
      isExternalSpeaking ||
      isSelectionThinking ||
      isAiThinking ||
      Boolean(activePerformanceEmote) ||
      analyzingState.isAnalyzing
    ) {
      if (walkRafRef.current !== null) {
        cancelAnimationFrame(walkRafRef.current);
        walkRafRef.current = null;
      }
      if (phaseTimerRef.current !== null) {
        window.clearTimeout(phaseTimerRef.current);
        phaseTimerRef.current = null;
      }
      return;
    }

    if (prefersReducedMotion) return;

    if (autonomousPhase === 'settling') {
      phaseTimerRef.current = window.setTimeout(() => {
        phaseTimerRef.current = null;
        if (patrolDxRef.current < -16) {
          setAutonomousPhase('walking_back');
          return;
        }
        // Keep Barnaby anchored cleanly in the bottom-right corner so he never drifts over dashboard cards
        setAutonomousPhase('settling');
      }, SETTLING_DURATION_MS);
      return () => {
        if (phaseTimerRef.current !== null) {
          window.clearTimeout(phaseTimerRef.current);
          phaseTimerRef.current = null;
        }
      };
    }

    if (autonomousPhase === 'paw_licking') {
      phaseTimerRef.current = window.setTimeout(() => {
        phaseTimerRef.current = null;
        if (Math.abs(patrolDxRef.current) >= 12) {
          setAutonomousPhase('walking_back');
        } else {
          setAutonomousPhase('bored');
        }
      }, PAW_LICK_DURATION_MS);
      return () => {
        if (phaseTimerRef.current !== null) {
          window.clearTimeout(phaseTimerRef.current);
          phaseTimerRef.current = null;
        }
      };
    }

    if (autonomousPhase === 'bored') {
      phaseTimerRef.current = window.setTimeout(() => {
        phaseTimerRef.current = null;
        setAutonomousPhase('sleeping');
      }, BORED_PHASE_DURATION_MS);
      return () => {
        if (phaseTimerRef.current !== null) {
          window.clearTimeout(phaseTimerRef.current);
          phaseTimerRef.current = null;
        }
      };
    }

    if (autonomousPhase === 'sleeping') {
      phaseTimerRef.current = window.setTimeout(() => {
        phaseTimerRef.current = null;
        setAutonomousPhase('settling');
      }, SLEEP_PHASE_DURATION_MS);
      return () => {
        if (phaseTimerRef.current !== null) {
          window.clearTimeout(phaseTimerRef.current);
          phaseTimerRef.current = null;
        }
      };
    }

    // Active directional walking strictly within the empty right-hand viewport gutter
    const bounds = computeSafePatrolBounds(dragOffsetRef.current.dx, dragOffsetRef.current.dy);
    const startDx = patrolDxRef.current;
    let targetDx = 0;

    if (autonomousPhase === 'walking_out') {
      if (bounds.isMobile || bounds.availableSpan < 64) {
        setAutonomousPhase('paw_licking');
        return;
      }
      const legDistRatio = 0.45 + Math.random() * 0.25;
      targetDx = Math.max(bounds.minRelDx, Math.round(-bounds.availableSpan * legDistRatio));
    } else {
      targetDx = 0;
    }

    if (Math.abs(targetDx - startDx) < 12) {
      patrolDxRef.current = targetDx;
      setPatrolDx(targetDx);
      setAutonomousPhase(autonomousPhase === 'walking_out' ? 'paw_licking' : 'bored');
      return;
    }

    didActuallyWalkRef.current = true;
    const walkDir: 'left' | 'right' = targetDx < startDx ? 'left' : 'right';
    setFacingDirection(walkDir);

    let curDx = startDx;
    let lastTs = performance.now();
    let localStridePhase = 0;
    let lastPeakCycle = -1;
    const totalLegDistance = Math.max(12, Math.abs(targetDx - startDx));
    const baseWalkSpeedPxPerSec = 42;

    const emitStrideDust = () => {
      const container = characterBoxRef.current;
      if (!container || typeof document === 'undefined' || typeof window === 'undefined') return;
      const boxW = container.clientWidth || 104;
      const boxH = container.clientHeight || 104;
      const pawX = Math.round(walkDir === 'left' ? boxW * 0.34 : boxW * 0.66);
      const pawY = Math.round(boxH * 0.86);

      const dustDiv = document.createElement('div');
      dustDiv.className =
        'animate-barnaby-particle pointer-events-none select-none absolute w-2.5 h-2.5 rounded-full bg-[#1F8A70]/25 dark:bg-[#6EE7B7]/25 z-20';
      dustDiv.setAttribute('data-testid', 'barnaby-stride-dust-puff');
      dustDiv.style.left = `${pawX}px`;
      dustDiv.style.top = `${pawY}px`;
      container.appendChild(dustDiv);

      const removeTimer = window.setTimeout(() => {
        activeParticleTimeoutsRef.current.delete(removeTimer);
        if (dustDiv.parentNode) {
          dustDiv.parentNode.removeChild(dustDiv);
        }
      }, 1300);
      activeParticleTimeoutsRef.current.add(removeTimer);
    };

    const stepWalk = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;
      const diff = targetDx - curDx;
      const traveled = Math.abs(curDx - startDx);
      const progress = Math.max(0, Math.min(1, traveled / totalLegDistance));

      const easeEnvelope = 0.52 + 0.62 * Math.sin(progress * Math.PI);
      localStridePhase += dt * BARNABY_STRIDE_BASE_OMEGA * easeEnvelope;
      const pawPushModulation = 1 + 0.14 * Math.sin(localStridePhase * 2);

      // Update CSS stride cycle & transform directly via DOM ref (zero 60fps React re-renders!)
      const rootEl = rootPositionRef.current;
      if (rootEl) {
        const cycleSec = ((Math.PI * 2) / (BARNABY_STRIDE_BASE_OMEGA * Math.max(0.55, easeEnvelope))).toFixed(2);
        rootEl.style.setProperty('--barnaby-stride-cycle', `${cycleSec}s`);
      }

      // Emit paw dust at stride sine peak
      const sinVal = Math.sin(localStridePhase);
      const cycleIndex = Math.floor((localStridePhase + Math.PI * 0.5) / (Math.PI * 2));
      if (sinVal >= 0.92 && cycleIndex > lastPeakCycle) {
        lastPeakCycle = cycleIndex;
        emitStrideDust();
      }

      const step = baseWalkSpeedPxPerSec * easeEnvelope * pawPushModulation * dt;

      if (Math.abs(diff) <= step + 0.6) {
        curDx = targetDx;
        patrolDxRef.current = curDx;
        syncRootTransform(curDx, dragOffsetRef.current.dx, dragOffsetRef.current.dy);
        setPatrolDx(curDx);
        walkRafRef.current = null;
        setAutonomousPhase(autonomousPhase === 'walking_out' ? 'paw_licking' : 'bored');
        return;
      }

      curDx += Math.sign(diff) * step;
      patrolDxRef.current = curDx;
      syncRootTransform(curDx, dragOffsetRef.current.dx, dragOffsetRef.current.dy);
      walkRafRef.current = requestAnimationFrame(stepWalk);
    };

    walkRafRef.current = requestAnimationFrame(stepWalk);
    return () => {
      if (walkRafRef.current !== null) {
        cancelAnimationFrame(walkRafRef.current);
        walkRafRef.current = null;
      }
    };
  }, [
    analyzingState.isAnalyzing,
    autonomousPhase,
    isCelebrating,
    isDeepSleeping,
    isDragging,
    isDrawerOpen,
    isEnergetic,
    isExternalSpeaking,
    isFocusModeActive,
    isMinimized,
    isSelectionThinking,
    isAiThinking,
    isSpeakingCue,
    isUserTyping,
    isListeningMic,
    activePerformanceEmote,
    normalizedPath,
    prefersReducedMotion,
    syncRootTransform,
  ]);

  // Snap patrol back to the clean viewport dock on route change or viewport resize
  useEffect(() => {
    patrolDxRef.current = 0;
    setPatrolDx(0);
    setAutonomousPhase('settling');

    const handleViewportResize = () => {
      if (patrolDxRef.current !== 0) {
        patrolDxRef.current = 0;
        setPatrolDx(0);
        setAutonomousPhase('settling');
      }
    };
    window.addEventListener('resize', handleViewportResize, { passive: true });
    return () => window.removeEventListener('resize', handleViewportResize);
  }, [normalizedPath]);

  useEffect(() => {
    const timeouts = activeParticleTimeoutsRef.current;
    return () => {
      timeouts.forEach((id) => window.clearTimeout(id));
      timeouts.clear();
    };
  }, []);

  // Close quick-action popover on outside click or Escape
  useEffect(() => {
    if (!isQuickMenuOpen || typeof document === 'undefined') return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        quickMenuRef.current &&
        target &&
        !quickMenuRef.current.contains(target) &&
        !(rootPositionRef.current && rootPositionRef.current.contains(target))
      ) {
        setIsQuickMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsQuickMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isQuickMenuOpen]);

  // Zero-Re-Render 60fps Viewport Mouse Gaze-Tracking Effect via CSS Variable Mapping:
  // Listens for `mousemove` on `window`, calculates mouse position relative to the viewport,
  // and updates `--barnaby-gaze-x` & `--barnaby-gaze-y` so Barnaby's head & eyes follow the cursor.
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      isFocusModeActive ||
      isMinimized ||
      prefersReducedMotion
    ) {
      return;
    }

    let rafId: number | null = null;
    let latestClientX = window.innerWidth * 0.5;
    let latestClientY = window.innerHeight * 0.5;

    const resetLookHeadGaze = () => {
      gazeRef.current = { rotDeg: 0, x: 0, y: 0 };
      const container = characterBoxRef.current;
      const targets: HTMLElement[] = [];
      if (container) {
        targets.push(container);
        const lookHeadEl = container.querySelector<HTMLElement>('.barnaby-rig-look-head');
        if (lookHeadEl) {
          lookHeadEl.dataset.gazeTracking = 'false';
          lookHeadEl.dataset.gazeRotation = '0';
          targets.push(lookHeadEl);
        }
      }
      for (const el of targets) {
        el.style.setProperty('--barnaby-gaze-x', '0px');
        el.style.setProperty('--barnaby-gaze-y', '0px');
        el.style.setProperty('--barnaby-gaze-rot-x', '0deg');
        el.style.setProperty('--barnaby-gaze-rot-y', '0deg');
        el.style.setProperty('--barnaby-gaze-rotate', '0deg');
      }
    };

    const applyGazeFromCursor = () => {
      rafId = null;
      const container = characterBoxRef.current;
      if (!container) return;

      if (isDeepSleeping || autonomousPhase === 'sleeping') {
        resetLookHeadGaze();
        return;
      }

      const vw = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
      const vh = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);

      // Mouse position normalized relative to the viewport (-1 .. +1 from viewport center)
      const viewportNormX = Math.max(-1, Math.min(1, (latestClientX - vw * 0.5) / (vw * 0.5)));
      const viewportNormY = Math.max(-1, Math.min(1, (latestClientY - vh * 0.5) / (vh * 0.5)));

      // Refine direction toward Barnaby's own stage when visible so nearby cursors also aim accurately
      const rect = container.getBoundingClientRect();
      let blendedNormX = viewportNormX;
      let blendedNormY = viewportNormY;
      let weightedProximity = 0.85;

      if (rect.width > 0 && rect.height > 0) {
        const centerX = rect.left + rect.width * 0.5;
        const centerY = rect.top + rect.height * 0.42;
        const dx = latestClientX - centerX;
        const dy = latestClientY - centerY;
        const dist = Math.hypot(dx, dy);

        const localNormX = Math.max(-1, Math.min(1, dx / Math.max(240, vw * 0.25)));
        const localNormY = Math.max(-1, Math.min(1, dy / Math.max(200, vh * 0.25)));

        blendedNormX = Math.max(-1, Math.min(1, localNormX * 0.72 + viewportNormX * 0.28));
        blendedNormY = Math.max(-1, Math.min(1, localNormY * 0.72 + viewportNormY * 0.28));

        const maxTrackingRadius = Math.max(960, Math.hypot(vw, vh));
        const proximity = Math.max(0.25, Math.min(1, 1 - dist / maxTrackingRadius));
        weightedProximity = proximity * (0.45 + 0.55 * proximity);
      }

      const nextOffsetX = Number((blendedNormX * 4.8 * weightedProximity).toFixed(2));
      const nextOffsetY = Number((blendedNormY * 3.4 * weightedProximity).toFixed(2));
      const nextRotY = Number((blendedNormX * 13.0 * weightedProximity).toFixed(2));
      const nextRotX = Number((-blendedNormY * 9.5 * weightedProximity).toFixed(2));
      const nextRotDeg = Number((blendedNormX * 4.5 * weightedProximity).toFixed(2));

      gazeRef.current = { rotDeg: nextRotDeg, x: nextOffsetX, y: nextOffsetY };

      const targets: HTMLElement[] = [container];
      const lookHeadEl = container.querySelector<HTMLElement>('.barnaby-rig-look-head');
      if (lookHeadEl) {
        lookHeadEl.dataset.gazeTracking = weightedProximity > 0.02 ? 'true' : 'false';
        lookHeadEl.dataset.gazeRotation = String(nextRotDeg);
        targets.push(lookHeadEl);
      }
      for (const el of targets) {
        el.style.setProperty('--barnaby-gaze-x', `${nextOffsetX}px`);
        el.style.setProperty('--barnaby-gaze-y', `${nextOffsetY}px`);
        el.style.setProperty('--barnaby-gaze-rot-x', `${nextRotX}deg`);
        el.style.setProperty('--barnaby-gaze-rot-y', `${nextRotY}deg`);
        el.style.setProperty('--barnaby-gaze-rotate', `${nextRotDeg}deg`);
      }
    };

    const handleMouseMove = (e: MouseEvent | PointerEvent) => {
      latestClientX = e.clientX;
      latestClientY = e.clientY;
      if (rafId === null) {
        rafId = window.requestAnimationFrame(applyGazeFromCursor);
      }
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('pointermove', handleMouseMove, { passive: true });
    window.addEventListener('pointerdown', handleMouseMove, { passive: true });
    document.addEventListener('mouseleave', resetLookHeadGaze);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('pointermove', handleMouseMove);
      window.removeEventListener('pointerdown', handleMouseMove);
      document.removeEventListener('mouseleave', resetLookHeadGaze);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      resetLookHeadGaze();
    };
  }, [
    autonomousPhase,
    isDeepSleeping,
    isFocusModeActive,
    isMinimized,
    prefersReducedMotion,
  ]);

  // Live BandSprint Study Event Reactions
  useEffect(() => {
    if (typeof window === 'undefined' || isFocusModeActive || isMinimized) return;

    const onMistakeUpserted = () => {
      registerActivity();
      setHopSignal((n) => n + 1);
      showMicroBubble('Logged to Mistake Vault. Reviewing patterns prevents repeat drops.', 3800);
    };
    const onStreakUpdated = () => {
      triggerEnergeticBurst(ENERGETIC_DURATION_MS);
      showMicroBubble('Daily streak updated.', 3500);
    };
    const onTasksUpdated = () => {
      showMicroBubble('Study plan updated.', 3200);
    };
    const onTopWeaknessUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ topic?: string; skill?: string }>).detail;
      const label = detail?.topic || detail?.skill || 'focus area';
      showMicroBubble(`Priority focus updated: ${label}.`, 3800);
    };
    const onSpellingSaved = () => {
      showMicroBubble('Spelling drill saved. Accurate spelling protects Band marks.', 3500);
    };
    const onDrillCorrect = () => {
      triggerEnergeticBurst(2000);
      showMicroBubble('Accurate response. Keep this steady pace.', 3000);
    };
    const onDrillMistake = () => {
      showMicroBubble('Check the distractor clue before moving to the next item.', 3500);
    };
    const onWritingWordCount = (e: Event) => {
      const detail = (e as CustomEvent<{ count?: number }>).detail;
      if (detail?.count === 150) {
        triggerEnergeticBurst(2000);
        showMicroBubble('150 words reached—Task 1 minimum met.', 3600);
      } else if (detail?.count === 250) {
        triggerEnergeticBurst(2400);
        showMicroBubble('250 words reached—Task 2 target met.', 3800);
      }
    };

    let selectionTimer: number | null = null;
    const onSelectionChange = () => {
      if (selectionTimer !== null) window.clearTimeout(selectionTimer);
      selectionTimer = window.setTimeout(() => {
        const activeEl = document.activeElement;
        if (
          activeEl &&
          (activeEl.tagName === 'INPUT' ||
            activeEl.tagName === 'TEXTAREA' ||
            (activeEl as HTMLElement).isContentEditable)
        ) {
          return;
        }
        const sel = window.getSelection()?.toString().trim();
        if (sel && sel.length >= 3 && sel.length <= 35 && !sel.includes('\n')) {
          const truncated = sel.length > 18 ? sel.slice(0, 18) + '...' : sel;
          setIsSelectionThinking(true);
          if (selectionThinkingTimerRef.current !== null) {
            window.clearTimeout(selectionThinkingTimerRef.current);
          }
          selectionThinkingTimerRef.current = window.setTimeout(() => {
            setIsSelectionThinking(false);
            selectionThinkingTimerRef.current = null;
          }, 3600);
          showMicroBubble(`Need an academic paraphrase for "${truncated}"? Tap to ask.`, 3600);
        }
      }, 850);
    };

    const onPomodoroCompleted = (e: Event) => {
      const detail = (e as CustomEvent<{ minutes?: number; blocks?: number }>).detail;
      const mins = detail?.minutes ?? 25;
      triggerCelebrationSpinAndStars(
        `${mins}-minute focus block complete. Take a short rest or review one item.`
      );
    };
    const onMasteryExamCompleted = (e: Event) => {
      const detail = (e as CustomEvent<{ scorePct?: number; bandEst?: number }>).detail;
      const score = detail?.scorePct ?? 100;
      triggerCelebrationSpinAndStars(
        `Daily Mastery Exam complete (${score}%). Well paced.`
      );
    };

    window.addEventListener('bandsprint_mistake_upserted', onMistakeUpserted);
    window.addEventListener('bandsprint_streak_updated', onStreakUpdated);
    window.addEventListener('bandsprint_tasks_updated', onTasksUpdated);
    window.addEventListener(TOP_WEAKNESS_UPDATED_EVENT, onTopWeaknessUpdated);
    window.addEventListener('bandsprint_spelling_progress_saved', onSpellingSaved);
    window.addEventListener('bandsprint_drill_correct', onDrillCorrect);
    window.addEventListener('bandsprint_drill_mistake', onDrillMistake);
    window.addEventListener('bandsprint_writing_word_count', onWritingWordCount);
    window.addEventListener('bandsprint_pomodoro_completed', onPomodoroCompleted);
    window.addEventListener('bandsprint_mastery_exam_completed', onMasteryExamCompleted);
    document.addEventListener('selectionchange', onSelectionChange);

    return () => {
      window.removeEventListener('bandsprint_mistake_upserted', onMistakeUpserted);
      window.removeEventListener('bandsprint_streak_updated', onStreakUpdated);
      window.removeEventListener('bandsprint_tasks_updated', onTasksUpdated);
      window.removeEventListener(TOP_WEAKNESS_UPDATED_EVENT, onTopWeaknessUpdated);
      window.removeEventListener('bandsprint_spelling_progress_saved', onSpellingSaved);
      window.removeEventListener('bandsprint_drill_correct', onDrillCorrect);
      window.removeEventListener('bandsprint_drill_mistake', onDrillMistake);
      window.removeEventListener('bandsprint_writing_word_count', onWritingWordCount);
      window.removeEventListener('bandsprint_pomodoro_completed', onPomodoroCompleted);
      window.removeEventListener('bandsprint_mastery_exam_completed', onMasteryExamCompleted);
      document.removeEventListener('selectionchange', onSelectionChange);
      if (selectionTimer !== null) window.clearTimeout(selectionTimer);
    };
  }, [
    isFocusModeActive,
    isMinimized,
    registerActivity,
    showMicroBubble,
    triggerCelebrationSpinAndStars,
    triggerEnergeticBurst,
  ]);

  // Ambient study tips & Proactive Mistake-Aware Coaching Nudges
  const isSleepActive =
    isFocusModeActive ||
    isDeepSleeping ||
    autonomousPhase === 'sleeping';
  const isBoredActive = !isSleepActive && (autonomousPhase === 'bored' || isSessionBored);
  const isThinking =
    !isSleepActive &&
    Boolean(
      isAiThinking ||
        analyzingState.isAnalyzing ||
        isSelectionThinking ||
        activePerformanceEmote?.emote === 'thinking'
    );

  // Proactive Mistake-Aware Nudge: spots recurring Mistake Vault patterns after a calm dwell
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      isFocusModeActive ||
      isMinimized ||
      isDrawerOpen ||
      isSleepActive ||
      isDragging
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      const topErr = getHighestFrequencyErrorCategory();
      const dueCount = getDueMistakes().length;
      if (!topErr || (topErr.count < 2 && dueCount < 2)) return;

      const nudgeKey = `${normalizedPath}:${topErr.category}:${topErr.count}`;
      if (lastProactiveNudgeKeyRef.current === nudgeKey) return;
      lastProactiveNudgeKeyRef.current = nudgeKey;

      const targetRoute = resolveWeaknessPracticeRoute(topErr.category || topErr.module);
      const shortCat =
        topErr.category.length > 34 ? `${topErr.category.slice(0, 32)}…` : topErr.category;
      showMicroBubble(
        `Noticed ${topErr.count} unresolved misses in ${shortCat}. Ready for a quick 2-minute fix?`,
        6800,
        { label: 'Fix now', route: targetRoute }
      );
    }, 14500);

    return () => window.clearTimeout(timer);
  }, [
    isDragging,
    isDrawerOpen,
    isFocusModeActive,
    isMinimized,
    isSleepActive,
    normalizedPath,
    showMicroBubble,
  ]);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      isFocusModeActive ||
      isMinimized ||
      isSleepActive ||
      isBoredActive ||
      isDrawerOpen ||
      prefersReducedMotion
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      tipIndexRef.current = (tipIndexRef.current + 1) % AMBIENT_TIPS.length;
      showMicroBubble(AMBIENT_TIPS[tipIndexRef.current], MICRO_BUBBLE_DURATION_MS);
    }, 28000);
    return () => window.clearInterval(timer);
  }, [
    isBoredActive,
    isDrawerOpen,
    isFocusModeActive,
    isMinimized,
    isSleepActive,
    prefersReducedMotion,
    showMicroBubble,
  ]);

  useEffect(() => {
    return () => {
      if (celebrationTimerRef.current !== null) window.clearTimeout(celebrationTimerRef.current);
      if (energeticTimerRef.current !== null) window.clearTimeout(energeticTimerRef.current);
      if (purrTimerRef.current !== null) window.clearTimeout(purrTimerRef.current);
      if (bubbleTimerRef.current !== null) window.clearTimeout(bubbleTimerRef.current);
      if (drawerTimerRef.current !== null) window.clearTimeout(drawerTimerRef.current);
      if (landingTimerRef.current !== null) window.clearTimeout(landingTimerRef.current);
      if (spinTimerRef.current !== null) window.clearTimeout(spinTimerRef.current);
      if (writingIdleWakeTimerRef.current !== null) {
        window.clearTimeout(writingIdleWakeTimerRef.current);
      }
      if (selectionThinkingTimerRef.current !== null) {
        window.clearTimeout(selectionThinkingTimerRef.current);
      }
      if (emoteTimerRef.current !== null) {
        window.clearTimeout(emoteTimerRef.current);
      }
      if (encouragementHideTimerRef.current !== null) {
        window.clearTimeout(encouragementHideTimerRef.current);
      }
      if (phaseTimerRef.current !== null) window.clearTimeout(phaseTimerRef.current);
      if (idleMicroStartTimerRef.current !== null) {
        window.clearTimeout(idleMicroStartTimerRef.current);
      }
      if (idleMicroResetTimerRef.current !== null) {
        window.clearTimeout(idleMicroResetTimerRef.current);
      }
      if (blinkStartTimerRef.current !== null) {
        window.clearTimeout(blinkStartTimerRef.current);
      }
      if (blinkEndTimerRef.current !== null) {
        window.clearTimeout(blinkEndTimerRef.current);
      }
      if (blinkFollowupTimerRef.current !== null) {
        window.clearTimeout(blinkFollowupTimerRef.current);
      }
      if (naturalMotionStartTimerRef.current !== null) {
        window.clearTimeout(naturalMotionStartTimerRef.current);
      }
      if (naturalMotionResetTimerRef.current !== null) {
        window.clearTimeout(naturalMotionResetTimerRef.current);
      }
      if (nodTimerRef.current !== null) {
        window.clearTimeout(nodTimerRef.current);
      }
      if (walkRafRef.current !== null) cancelAnimationFrame(walkRafRef.current);
    };
  }, []);

  // Randomized calm idle micro-movement scheduler:
  // Keeps Barnaby peacefully still ('rest') most of the time, triggering occasional subtle
  // movements (eye-blinks, gentle breaths, wing-taps, curious nods) at randomized intervals.
  const canRunIdleMicroMovements =
    !isFocusModeActive &&
    visibility !== 'hidden_focus_only' &&
    !isMinimized &&
    !prefersReducedMotion &&
    !isDragging &&
    !isDrawerOpen &&
    !isSleepActive &&
    !isBoredActive &&
    !isEnergetic &&
    !isCelebrating &&
    !isCelebratingSpin &&
    !isPurring &&
    !isLandingToIdle &&
    !isSpeaking &&
    !isNodding &&
    !isThinking &&
    !activePerformanceEmote &&
    !encouragementWindowActive &&
    autonomousPhase === 'settling';

  useEffect(() => {
    const clearIdleMicroTimers = () => {
      if (idleMicroStartTimerRef.current !== null) {
        window.clearTimeout(idleMicroStartTimerRef.current);
        idleMicroStartTimerRef.current = null;
      }
      if (idleMicroResetTimerRef.current !== null) {
        window.clearTimeout(idleMicroResetTimerRef.current);
        idleMicroResetTimerRef.current = null;
      }
    };

    if (typeof window === 'undefined' || !canRunIdleMicroMovements) {
      clearIdleMicroTimers();
      setIdleMicroAction((prev) => (prev === 'rest' ? prev : 'rest'));
      return;
    }

    let cancelled = false;

    const scheduleNextAction = (isFirstCycle: boolean) => {
      if (cancelled) return;
      const minWait = isFirstCycle ? IDLE_INITIAL_REST_MIN_MS : IDLE_REST_MIN_MS;
      const maxWait = isFirstCycle ? IDLE_INITIAL_REST_MAX_MS : IDLE_REST_MAX_MS;
      const restDelayMs = Math.round(minWait + Math.random() * (maxWait - minWait));

      idleMicroStartTimerRef.current = window.setTimeout(() => {
        idleMicroStartTimerRef.current = null;
        if (cancelled) return;

        const chosen = pickNextIdleMicroAction(lastIdleMicroActionRef.current);
        lastIdleMicroActionRef.current = chosen.id;
        setIdleMicroAction(chosen.id);

        idleMicroResetTimerRef.current = window.setTimeout(() => {
          idleMicroResetTimerRef.current = null;
          if (cancelled) return;
          setIdleMicroAction('rest');
          scheduleNextAction(false);
        }, chosen.durationMs);
      }, restDelayMs);
    };

    scheduleNextAction(true);

    return () => {
      cancelled = true;
      clearIdleMicroTimers();
    };
  }, [canRunIdleMicroMovements]);

  // Independent Blink-State Controller:
  // Randomly triggers a short-lived (220ms) .barnaby-rig-blink eye blink (with occasional natural
  // double-blinks) while keeping all idle and organic body movements continuously active.
  const canRunNaturalBlink =
    !isFocusModeActive &&
    visibility !== 'hidden_focus_only' &&
    !isMinimized &&
    !prefersReducedMotion &&
    !isSleepActive;

  useEffect(() => {
    const clearBlinkTimers = () => {
      if (blinkStartTimerRef.current !== null) {
        window.clearTimeout(blinkStartTimerRef.current);
        blinkStartTimerRef.current = null;
      }
      if (blinkEndTimerRef.current !== null) {
        window.clearTimeout(blinkEndTimerRef.current);
        blinkEndTimerRef.current = null;
      }
      if (blinkFollowupTimerRef.current !== null) {
        window.clearTimeout(blinkFollowupTimerRef.current);
        blinkFollowupTimerRef.current = null;
      }
    };

    if (typeof window === 'undefined' || !canRunNaturalBlink) {
      clearBlinkTimers();
      setIsBlinking(false);
      return;
    }

    let cancelled = false;

    const triggerSingleBlink = (afterDone: () => void) => {
      if (cancelled) return;
      setIsBlinking(true);
      blinkEndTimerRef.current = window.setTimeout(() => {
        blinkEndTimerRef.current = null;
        if (cancelled) return;
        setIsBlinking(false);
        afterDone();
      }, 210);
    };

    const scheduleNextBlink = (isInitial: boolean) => {
      if (cancelled) return;
      const minMs = isInitial ? 2200 : 2800;
      const maxMs = isInitial ? 4200 : 6500;
      const delayMs = Math.round(minMs + Math.random() * (maxMs - minMs));

      blinkStartTimerRef.current = window.setTimeout(() => {
        blinkStartTimerRef.current = null;
        if (cancelled) return;

        const doDoubleBlink = Math.random() < 0.14;
        triggerSingleBlink(() => {
          if (cancelled) return;
          if (doDoubleBlink) {
            blinkFollowupTimerRef.current = window.setTimeout(() => {
              blinkFollowupTimerRef.current = null;
              triggerSingleBlink(() => scheduleNextBlink(false));
            }, 180);
          } else {
            scheduleNextBlink(false);
          }
        });
      }, delayMs);
    };

    scheduleNextBlink(true);

    return () => {
      cancelled = true;
      clearBlinkTimers();
    };
  }, [canRunNaturalBlink]);

  // Independent Inactive Natural Motion Switcher:
  // Periodically switches on a randomized interval between .barnaby-rig-breathe,
  // .barnaby-natural-ear-twitch, and .barnaby-natural-head-tilt when Barnaby is inactive.
  const canRunOrganicNaturalMotion =
    !isFocusModeActive &&
    visibility !== 'hidden_focus_only' &&
    !isMinimized &&
    !prefersReducedMotion &&
    !isDragging &&
    !isSleepActive &&
    !isThinking &&
    !isSpeaking &&
    !isCelebratingSpin &&
    autonomousPhase !== 'walking_out' &&
    autonomousPhase !== 'walking_back';

  useEffect(() => {
    const clearNaturalTimers = () => {
      if (naturalMotionStartTimerRef.current !== null) {
        window.clearTimeout(naturalMotionStartTimerRef.current);
        naturalMotionStartTimerRef.current = null;
      }
      if (naturalMotionResetTimerRef.current !== null) {
        window.clearTimeout(naturalMotionResetTimerRef.current);
        naturalMotionResetTimerRef.current = null;
      }
    };

    if (typeof window === 'undefined' || !canRunOrganicNaturalMotion) {
      clearNaturalTimers();
      setNaturalMotion('breathe');
      return;
    }

    let cancelled = false;

    const scheduleNextGesture = (isInitial: boolean) => {
      if (cancelled) return;
      const minMs = isInitial ? 2400 : 3400;
      const maxMs = isInitial ? 5200 : 7800;
      const waitMs = Math.round(minMs + Math.random() * (maxMs - minMs));

      naturalMotionStartTimerRef.current = window.setTimeout(() => {
        naturalMotionStartTimerRef.current = null;
        if (cancelled) return;

        const nextGesture = pickNextNaturalMotion(lastNaturalMotionRef.current);
        lastNaturalMotionRef.current = nextGesture.id;
        setNaturalMotion(nextGesture.id);

        naturalMotionResetTimerRef.current = window.setTimeout(() => {
          naturalMotionResetTimerRef.current = null;
          if (cancelled) return;
          setNaturalMotion('breathe');
          scheduleNextGesture(false);
        }, nextGesture.durationMs);
      }, waitMs);
    };

    scheduleNextGesture(true);

    return () => {
      cancelled = true;
      clearNaturalTimers();
    };
  }, [canRunOrganicNaturalMotion]);

  const isCdExamRoute =
    normalizedPath.endsWith('/exam') ||
    normalizedPath.includes('/exam/') ||
    normalizedPath === '/practice/reading/exam' ||
    normalizedPath === '/practice/listening/exam' ||
    normalizedPath === '/practice/speaking/exam';

  // Strict unmounting during full-screen CD-IELTS exam overlays, exam routes, or Hidden preference
  if (globalExamActive || isCdExamRoute || visibility === 'hidden_focus_only') {
    return null;
  }

  const diagnostic = loadDiagnosticResult();
  const agg = aggregateExamHistory(user?.progress?.examHistory || []);
  const currentEstimate =
    agg.overall.latest ??
    validateOptionalHalfBand(diagnostic?.scores?.overall, 1.0) ??
    validateOptionalHalfBand(user?.progress?.currentBandEstimate, 1.0);
  const targetBand = diagnostic?.targetBand || user?.progress?.targetBand || 7.5;
  const topWeakness =
    getTopWeakness() || diagnostic?.weakest || user?.progress?.weakestSkill || null;
  const userName = user ? sanitizeCandidateName(user.name, user.email) : 'Candidate';
  const streak = streakState;
  const isViewingDashboard = DASHBOARD_PATHS.has(normalizedPath);
  const daysInactive = computeDaysInactive(streak.lastActiveDate);
  const allDailyTasksCompleted = getCompletedMissionsToday(streak).length >= 3;
  const topErrorPattern = getHighestFrequencyErrorCategory();
  const dueMistakesCount = getDueMistakes().length;
  const hasRepeatedMistakes = (topErrorPattern?.count ?? 0) >= 2;

  // Compute recent verified band delta (latest vs previous exam sitting) for proud/encouraging states
  const historyBands = (user?.progress?.examHistory || [])
    .map((entry) => validateOptionalHalfBand(entry.overallBand, 1.0))
    .filter((b): b is number => b !== null);
  const recentBandDelta =
    historyBands.length >= 2
      ? Number((historyBands[0] - historyBands[1]).toFixed(1))
      : null;

  const baseExpression = resolveBarnabyExpression({
    mode,
    isAnalyzing: analyzingState.isAnalyzing,
    isDrawerOpen,
    currentEstimate,
    targetBand,
    daysInactive,
    allDailyTasksCompleted,
    topWeakness,
  });

  const moodResolution = resolveBarnabyMoodMachine({
    dailyGoalMet: dailyGoalEval.isDailyGoalMet || allDailyTasksCompleted,
    isCelebrating: isCelebrating || isCelebratingSpin || activePerformanceEmote?.emote === 'celebrating',
    userInactiveMs: isInactiveOverFiveMin ? BARNABY_INACTIVITY_ENCOURAGE_MS : 0,
    companionIdleMs: 0,
    isUserEngagedWithBarnaby:
      isHoveredOnBarnaby ||
      isDragging ||
      isDrawerOpen ||
      isQuickMenuOpen ||
      isSpeaking ||
      isUserTyping ||
      isListeningMic ||
      isNodding ||
      Boolean(activePerformanceEmote),
    isAnalyzingOrFocused: isThinking,
    isManuallyMinimized: isMinimized,
    encouragementWindowActive,
    currentStreak: streak.currentStreak,
    recentBandDelta,
    daysInactive,
    hasRepeatedMistakes,
    isSessionBored,
    isViewingDashboard,
  });

  const isSevenDayStreakCelebration =
    moodResolution.isSevenDayStreakCelebration && !isDragging && !isSleepActive;

  // Deterministic active feline behavior including celebratory, proud, encouraging, and bored states
  const activeFelineBehavior: BarnabyFelineBehavior =
    activePerformanceEmote?.emote === 'celebrating' ||
    activePerformanceEmote?.emote === 'surprised'
      ? 'energetic'
      : activePerformanceEmote?.emote === 'proud'
      ? 'proud'
      : activePerformanceEmote?.emote === 'thinking'
      ? 'thinking'
      : activePerformanceEmote?.emote === 'encouraging'
      ? 'encouraging'
      : moodResolution.mood === 'happy'
      ? 'energetic'
      : isCelebrating || isEnergetic || isPurring
      ? 'energetic'
      : isSpeaking
      ? 'speaking'
      : isThinking
      ? 'thinking'
      : isSleepActive
      ? 'sleeping'
      : moodResolution.mood === 'encouraging'
      ? 'encouraging'
      : moodResolution.mood === 'proud'
      ? 'proud'
      : isBoredActive || moodResolution.mood === 'bored'
      ? 'bored'
      : autonomousPhase === 'walking_out' || autonomousPhase === 'walking_back'
      ? 'walking'
      : autonomousPhase === 'paw_licking'
      ? 'paw-licking'
      : 'idle';

  const expression: BarnabyExpression =
    activePerformanceEmote
      ? BARNABY_EMOTE_META[activePerformanceEmote.emote].expression
      : moodResolution.mood === 'happy'
      ? 'celebrating'
      : activeFelineBehavior === 'proud'
      ? 'proud'
      : activeFelineBehavior === 'encouraging'
      ? 'encouraging'
      : activeFelineBehavior === 'sleeping'
      ? 'sleepy'
      : activeFelineBehavior === 'energetic'
      ? 'excited'
      : activeFelineBehavior === 'speaking'
      ? 'welcoming'
      : (isUserTyping || isListeningMic) && !isThinking
      ? 'listening'
      : activeFelineBehavior === 'bored'
      ? 'sleepy'
      : isDragging
      ? 'playful'
      : baseExpression;

  const animationState: BarnabyAnimationState =
    moodResolution.mood === 'happy' || isSevenDayStreakCelebration
      ? 'celebratory'
      : activeFelineBehavior === 'proud'
      ? 'proud'
      : activeFelineBehavior === 'encouraging'
      ? 'encouraging'
      : activeFelineBehavior === 'sleeping'
      ? 'sleeping'
      : activeFelineBehavior === 'energetic'
      ? 'energetic'
      : activeFelineBehavior === 'paw-licking'
      ? 'paw-licking'
      : activeFelineBehavior === 'walking'
      ? 'walking'
      : activeFelineBehavior === 'bored'
      ? 'bored'
      : activeFelineBehavior === 'speaking'
      ? 'speaking'
      : activeFelineBehavior === 'thinking'
      ? 'thinking'
      : 'idle';

  const moodState: BarnabyMoodState =
    moodResolution.mood === 'happy' || isSevenDayStreakCelebration
      ? 'celebratory'
      : activeFelineBehavior === 'proud' || moodResolution.mood === 'proud'
      ? 'proud'
      : activeFelineBehavior === 'encouraging' || moodResolution.mood === 'encouraging'
      ? 'encouraging'
      : activeFelineBehavior === 'energetic'
      ? 'celebratory'
      : activeFelineBehavior === 'sleeping'
      ? 'sleepy'
      : activeFelineBehavior === 'bored' || moodResolution.mood === 'bored'
      ? 'bored'
      : isThinking || isDrawerOpen
      ? 'focused'
      : 'neutral';

  const showCollapsedCrest = isFocusModeActive || isMinimized || visibility === 'minimal_badge';
  const screenCtx = getBarnabyScreenContext();

  const shouldClearOpenDrawer = Boolean(
    isDrawerOpen && !showCollapsedCrest && viewportWidth >= 600
  );
  const drawerEdgeClearX = viewportWidth - 448 - 14 - effSize;
  const drawerClearDx =
    shouldClearOpenDrawer && pos.x + patrolDx + effSize > viewportWidth - 456
      ? Math.round(
          Math.max(
            12 - (pos.x + patrolDx),
            Math.min(0, drawerEdgeClearX - (pos.x + patrolDx))
          )
        )
      : 0;
  drawerClearDxRef.current = drawerClearDx;

  useEffect(() => {
    syncRootTransform(patrolDxRef.current, dragOffset.dx, dragOffset.dy);
  }, [drawerClearDx, dragOffset.dx, dragOffset.dy, syncRootTransform]);

  const combinedDx = Math.round(dragOffset.dx + patrolDx + drawerClearDx);
  const shouldPlayHappySpin = !prefersReducedMotion && (moodResolution.shouldSpin || isCelebratingSpin);
  const shouldPlayEncouragingIdle =
    !prefersReducedMotion &&
    !shouldPlayHappySpin &&
    !isSevenDayStreakCelebration &&
    moodResolution.shouldEncourageIdle;
  const shouldPlayProud =
    !prefersReducedMotion &&
    !shouldPlayHappySpin &&
    !isSevenDayStreakCelebration &&
    moodResolution.shouldShowProud;
  const shouldPlayBored =
    !prefersReducedMotion &&
    !shouldPlayHappySpin &&
    !isSevenDayStreakCelebration &&
    (moodResolution.shouldShowBored || isBoredActive);

  const activePreviewBadgeSpec = previewBadgeAnimId
    ? getBarnabyBadgeSpecById(previewBadgeAnimId)
    : null;
  const equippedBadgeSpec =
    equippedBadgeAnimId !== 'classic_calm'
      ? getBarnabyBadgeSpecById(equippedBadgeAnimId)
      : null;
  const activeBadgeRewardSpec = activePreviewBadgeSpec ?? equippedBadgeSpec;
  const showBadgeRewardSparkles =
    !prefersReducedMotion &&
    !isSleepActive &&
    !isDragging &&
    Boolean(activeBadgeRewardSpec);

  // Strictly mapped single CSS animation class from index.css (zero transform conflict with Framer Motion!)
  const cssAnimationClass = resolveBarnabyCssAnimationClass({
    isDragging,
    shouldPlayHappySpin,
    isSevenDayStreakCelebration: !prefersReducedMotion && isSevenDayStreakCelebration,
    previewBadgeCssClass:
      !prefersReducedMotion && activePreviewBadgeSpec ? activePreviewBadgeSpec.cssClass : '',
    equippedBadgeCssClass:
      !prefersReducedMotion && equippedBadgeSpec ? equippedBadgeSpec.cssClass : '',
    activeEmote: activePerformanceEmote?.emote ?? null,
    isEnergetic,
    isPurring,
    isLandingToIdle,
    activeFelineBehavior,
    isSleepActive,
    shouldPlayEncouragingIdle,
    shouldPlayProud,
    shouldPlayBored,
    idleMicroAction,
  });

  return (
    <>
      <AnimatePresence mode="wait">
        {showCollapsedCrest ? (
          <motion.div
            key="floating-barnaby-docked"
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.88 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.88 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          >
            <BarnabyDockedBadge
              isFocusMode={isFocusMode}
              isFocusModeActive={isFocusModeActive}
              mode={mode}
              expression={expression}
              moodMachineMood={moodResolution.mood}
              visibility={visibility}
              hasPerformanceFlair={Boolean(performanceFlair)}
              onActivate={() => {
                registerActivity();
                if (isFocusMode) {
                  toggleFocusMode(false);
                  toggleMinimized(false);
                } else if (isFocusModeActive) {
                  openDrawerTab('coach');
                } else if (visibility === 'minimal_badge') {
                  handleSingleTap();
                } else {
                  toggleMinimized(false);
                }
              }}
            />
          </motion.div>
        ) : (
          <motion.div
            key="floating-barnaby-active"
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.9 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          >
            {/* Collapsible, draggable & viewport-clamped micro-bubble anchored near Barnaby */}
            <BarnabyMicroBubble
              text={microBubbleText}
              visible={Boolean(
                microBubbleText && !isBubbleCollapsed && !isDragging && !isQuickMenuOpen
              )}
              performanceEmote={activePerformanceEmote}
              action={microBubbleAction}
              isSpeakingCue={isSpeakingCue}
              voiceLabel={activeVoiceLabel}
              anchorPos={{ x: pos.x + patrolDx, y: pos.y, size: effSize }}
              bubbleDragOffset={bubbleDragOffset}
              onBubbleDragChange={handleBubbleDragChange}
              onCollapse={handleCollapseBubble}
              onActionNavigate={(route) => {
                registerActivity();
                setMicroBubbleText(null);
                setMicroBubbleAction(null);
                setActiveVoiceLabel(null);
                onNavigate(route);
              }}
              onToggleSpeakCue={() => {
                registerActivity();
                handleToggleSpeakCue();
              }}
            />

            {/* Interactive One-Tap Quick-Action Popover Menu anchored near Barnaby */}
            {isQuickMenuOpen && !isDragging && (
              <BarnabyQuickMenu
                menuRef={quickMenuRef}
                anchorPos={{ x: pos.x + patrolDx, y: pos.y, size: effSize }}
                dueMistakesCount={dueMistakesCount}
                topWeakness={topWeakness}
                onOpenDrawerTab={openDrawerTab}
                onNavigateDrill={() => {
                  registerActivity();
                  setIsQuickMenuOpen(false);
                  if (dueMistakesCount > 0) {
                    onNavigate('/progress/saved');
                  } else if (topWeakness) {
                    onNavigate(resolveWeaknessPracticeRoute(topWeakness));
                  } else {
                    onNavigate('/practice');
                  }
                }}
                onOpenBadges={() => {
                  registerActivity();
                  setIsQuickMenuOpen(false);
                  onNavigate('/progress/badges');
                }}
                onEnableFocusMode={() => {
                  setIsQuickMenuOpen(false);
                  toggleFocusMode(true);
                }}
                onMinimize={() => {
                  setIsQuickMenuOpen(false);
                  toggleMinimized(true);
                }}
              />
            )}

            {/* Positioning container: exclusively owns translate3d(dx, dy, 0) */}
            <div
              ref={rootPositionRef}
              data-testid="floating-barnaby-root"
              data-barnaby-mode={mode}
              data-barnaby-mood-machine={moodResolution.mood}
              data-barnaby-auto-hidden="false"
              data-barnaby-mood-state={moodState}
              data-barnaby-animation-state={animationState}
              data-barnaby-css-anim={cssAnimationClass || 'rest'}
              data-barnaby-idle-action={activeFelineBehavior === 'idle' ? idleMicroAction : 'none'}
              data-barnaby-natural-motion={canRunOrganicNaturalMotion ? naturalMotion : 'paused'}
              data-barnaby-blinking={isBlinking && canRunNaturalBlink ? 'true' : 'false'}
              data-barnaby-speaking={isSpeaking && !isSleepActive ? 'true' : 'false'}
              data-barnaby-thinking={isThinking ? 'true' : 'false'}
              data-barnaby-nodding={
                isNodding && !prefersReducedMotion && !isSleepActive && !isDragging
                  ? 'true'
                  : 'false'
              }
              data-barnaby-behavior={activeFelineBehavior}
              data-barnaby-emote={activePerformanceEmote?.emote ?? 'none'}
              data-barnaby-facing={facingDirection}
              data-barnaby-expression={expression}
              data-barnaby-dragging={isDragging ? 'true' : 'false'}
              data-barnaby-streak-celebration={isSevenDayStreakCelebration ? 'true' : 'false'}
              data-barnaby-performance-flair={performanceFlair ? 'true' : 'false'}
              data-barnaby-dock-side={dockSide}
              onPointerEnter={handleHoverWake}
              onPointerLeave={handleHoverLeave}
              onPointerDown={handlers.onPointerDown}
              onPointerMove={handlers.onPointerMove}
              onPointerUp={handlers.onPointerUp}
              onPointerCancel={handlers.onPointerCancel}
              onContextMenu={(e) => {
                e.preventDefault();
                registerActivity();
                setIsQuickMenuOpen((prev) => !prev);
              }}
              style={
                {
                  transform: `translate3d(${combinedDx}px, ${Math.round(dragOffset.dy)}px, 0)`,
                  touchAction: 'none',
                  '--barnaby-stride-cycle': '0.52s',
                } as React.CSSProperties
              }
              className={`fixed right-[10px] bottom-[76px] md:right-[12px] md:bottom-[12px] ${
                shouldClearOpenDrawer ? 'z-[55]' : 'z-30'
              } select-none group flex flex-col items-end ${
                prefersReducedMotion ? 'barnaby-anim-paused' : ''
              }`}
            >
              {/* Interactive hit area & CSS animation stage (strictly isolated from Framer Motion transforms) */}
              <div
                ref={characterBoxRef}
                role="button"
                tabIndex={0}
                data-testid="floating-barnaby-character"
                data-barnaby-landing={isLandingToIdle ? 'true' : 'false'}
                data-barnaby-celebrating-spin={shouldPlayHappySpin ? 'true' : 'false'}
                data-barnaby-encouraging-idle={shouldPlayEncouragingIdle ? 'true' : 'false'}
                onPointerMove={handlePettingPointerMove}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleSingleTap();
                  }
                }}
                aria-label="Ask Barnaby IELTS mentor. Tap to chat, right-click for quick actions, double-tap to reset corner, drag to move, or long-press to dock."
                title="Ask Barnaby · Right-click for Quick Actions · Drag to move"
                className={`relative w-[60px] h-[60px] sm:w-[76px] sm:h-[76px] md:w-[96px] md:h-[96px] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]/80 rounded-full md:rounded-2xl bg-white/80 dark:bg-[#0B1514]/80 md:bg-transparent backdrop-blur-sm md:backdrop-blur-none shadow-md md:shadow-none border border-[#D3DDDA]/80 dark:border-[#1F8A70]/40 md:border-none transition-transform duration-200 hover:scale-[1.04] hover:-rotate-2 ${
                  isDragging ? 'cursor-grabbing' : 'cursor-pointer'
                }`}
              >
                <div
                  data-testid="floating-barnaby-anim-stage"
                  className={`relative z-10 w-full h-full flex items-center justify-center ${cssAnimationClass}`}
                >
                  <div
                    data-testid="floating-barnaby-nod-stage"
                    className={`w-full h-full flex items-center justify-center ${
                      isNodding && !prefersReducedMotion && !isSleepActive && !isDragging
                        ? 'barnaby-rig-nod'
                        : ''
                    }`}
                  >
                    <div
                      data-testid="floating-barnaby-ponder-stage"
                      className={`w-full h-full flex items-center justify-center ${
                        isThinking && !prefersReducedMotion && !isSleepActive && !isDragging
                          ? 'barnaby-rig-ponder'
                          : ''
                      }`}
                    >
                      <div
                        data-testid="floating-barnaby-natural-motion"
                        className={`w-full h-full flex items-center justify-center ${
                          canRunOrganicNaturalMotion && naturalMotion !== 'breathe'
                            ? NATURAL_MOTION_CLASS_MAP[naturalMotion]
                            : ''
                        }`}
                      >
                        <BarnabyRig
                          expression={expression}
                          mode={mode}
                          felineBehavior={activeFelineBehavior}
                          animationState={animationState}
                          moodState={moodState}
                          locomotion={activeFelineBehavior === 'walking' ? 'walk' : 'stand'}
                          walkSpeedFactor={1}
                          facingDirection={facingDirection}
                          spokenText={microBubbleText}
                          speakSignal={speakCueSignal}
                          stopSpeakSignal={stopCueSignal}
                          enableVoiceCues={false}
                          onSpeakingChange={setIsSpeakingCue}
                          isSpeaking={isSpeaking}
                          isUserTyping={isUserTyping}
                          hasPerformanceFlair={Boolean(performanceFlair)}
                          isBlinking={isBlinking && canRunNaturalBlink}
                          paused={prefersReducedMotion}
                          isGlassesShimmering={
                            canRunNaturalBlink && idleMicroAction === 'eye_blink'
                          }
                          interactive
                          priority3D
                          dragVelocity={dragVelocity}
                          isDragging={isDragging}
                          hopSignal={hopSignal}
                          affectionSignal={affectionSignal}
                          isAffectionate={isEnergetic || moodResolution.mood === 'happy'}
                          isSleeping={isSleepActive && moodResolution.mood !== 'encouraging'}
                          isPurring={isPurring}
                          isCelebratingSpin={shouldPlayHappySpin}
                          isEncouragingIdle={shouldPlayEncouragingIdle}
                          activeEmote={activePerformanceEmote?.emote ?? null}
                          emoteSignal={emoteSignal}
                          showCelestialStars
                          gazeRef={gazeRef}
                          testId="floating-barnaby-rig"
                          className="relative w-full h-full"
                          canvasClassName="w-[60px] h-[60px] sm:w-[76px] sm:h-[76px] md:w-[96px] md:h-[96px] pointer-events-none select-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>
                {/* 7-Day Streak Dashboard or Equipped Milestone Badge Celebratory Sparkles */}
                {(isSevenDayStreakCelebration || showBadgeRewardSparkles) && (
                  <span
                    aria-hidden="true"
                    data-testid="floating-barnaby-streak-celebration-sparkles"
                    className="pointer-events-none select-none absolute inset-0 z-20"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      className="barnaby-rig-sparkle absolute -top-1.5 -left-1 w-3.5 h-3.5 text-[#F59E0B]"
                    >
                      <path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z" />
                    </svg>
                    <svg
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      style={{ animationDelay: '0.55s' }}
                      className="animate-barnaby-celebratory-sparkle absolute -top-1 right-0 w-3 h-3 text-[#F59E0B]"
                    >
                      <path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z" />
                    </svg>
                  </span>
                )}
                <BarnabyPawDustEmitter
                  isWalking={activeFelineBehavior === 'walking'}
                  facingDirection={facingDirection}
                  walkSpeedFactor={1}
                  hopSignal={hopSignal + affectionSignal}
                  isDragging={isDragging}
                />
              </div>

              {/* Subtle Hover/Focus Utility Strip: Quick Actions & Edge-Dock */}
              <div
                className={`mt-1 flex items-center gap-1 transition-opacity duration-200 ${
                  isQuickMenuOpen
                    ? 'opacity-100'
                    : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                }`}
              >
                <button
                  type="button"
                  data-no-drag="true"
                  data-testid="floating-barnaby-quick-menu-trigger"
                  aria-expanded={isQuickMenuOpen}
                  aria-haspopup="menu"
                  onClick={(e) => {
                    e.stopPropagation();
                    registerActivity();
                    setIsQuickMenuOpen((prev) => !prev);
                  }}
                  aria-label="Open Barnaby quick actions"
                  title="Quick Actions"
                  className="flex items-center justify-center px-1.5 py-0.5 rounded-full bg-white/95 dark:bg-[#11201E]/95 border border-[#134E41]/20 dark:border-[#1F8A70]/40 text-[#566664] dark:text-[#EEF3F1] hover:text-[#134E41] dark:hover:text-[#F59E0B] shadow-xs cursor-pointer"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-no-drag="true"
                  data-testid="floating-barnaby-focus-mode-toggle"
                  aria-pressed={isFocusMode}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsQuickMenuOpen(false);
                    toggleFocusMode(true);
                  }}
                  aria-label="Enable Focus Mode (sleeping static Barnaby)"
                  title="Focus Mode (sleep & hide animations)"
                  className="flex items-center gap-1 justify-center px-2 py-0.5 rounded-full bg-white/95 dark:bg-[#11201E]/95 border border-[#134E41]/20 dark:border-[#1F8A70]/40 text-[10px] font-medium text-[#566664] dark:text-[#EEF3F1] hover:text-[#134E41] dark:hover:text-[#F59E0B] shadow-xs cursor-pointer"
                >
                  <Moon className="w-3 h-3" />
                  <span>Focus</span>
                </button>
                <button
                  type="button"
                  data-no-drag="true"
                  data-testid="floating-barnaby-dock-action"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsQuickMenuOpen(false);
                    toggleMinimized(true);
                  }}
                  aria-label="Minimize Barnaby"
                  className="flex items-center justify-center px-2 py-0.5 rounded-full bg-white/95 dark:bg-[#11201E]/95 border border-[#134E41]/20 dark:border-[#1F8A70]/40 text-[10px] font-medium text-[#566664] dark:text-[#EEF3F1] hover:text-[#134E41] dark:hover:text-[#F59E0B] shadow-xs cursor-pointer"
                >
                  Hide
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <BarnabyTutorDrawer
        isOpen={isDrawerOpen}
        initialTab={drawerInitialTab}
        onClose={() => {
          setIsDrawerOpen(false);
          registerActivity();
        }}
        onNavigate={onNavigate}
        userName={userName}
        currentEstimate={currentEstimate}
        targetBand={targetBand}
        examMode={examMode}
        topWeakness={topWeakness}
        screenContextOverride={screenCtx}
      />
    </>
  );
};
