import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Server } from 'node:http';
import { app } from '../../../server.ts';
import {
  FULLSCREEN_ACTIVE_CLASS,
  FULLSCREEN_SECTION_CLASS,
  FULLSCREEN_WORKSPACE_CLASS,
  FULLSCREEN_SCROLL_CLASS,
  FULLSCREEN_OVERLAY_CLASS,
} from '../../hooks/useFullScreenSection.ts';
import {
  EXAMINER_VOICE_REGISTRY,
  getPreferredVoiceGender,
  setPreferredVoiceGender,
  getPreferredStudioSpeakerId,
  setPreferredAccent,
  resolveExaminerVoiceProfile,
} from '../../config/voiceConfig.ts';
import {
  getPreferredBanglaVoiceGender,
  setPreferredBanglaVoiceGender,
} from '../../utils/banglaSpeech.ts';
import {
  BARNABY_EXAMINER_SPEAKING_EVENT,
  BARNABY_FOCUS_MODE_EVENT,
  BARNABY_THINKING_EVENT,
  BARNABY_USER_AFFIRMATION_EVENT,
  estimateSimulatedSpeechMs,
  getBarnabyFocusMode,
  setBarnabyFocusMode,
  triggerBarnabyPerformanceReaction,
} from '../../utils/barnabyStateEngine.ts';
import {
  BARNABY_PERFORMANCE_FLAIR_EVENT,
  loadActiveBarnabyPerformanceFlair,
  recordLabScoreAndCheckPersonalBest,
} from '../../utils/barnabyPerformanceFlair.ts';
import {
  BARNABY_ANIMATION_BADGES,
  evaluateBarnabyAnimationBadges,
} from '../../utils/barnabyBadgeAnimations.ts';
import {
  NATURAL_MOTION_POOL,
  IDLE_MICRO_ACTION_POOL,
  pickNextNaturalMotion,
  pickNextIdleMicroAction,
  resolveBarnabyCssAnimationClass,
} from '../../components/barnaby/barnabyFloatingConfig.ts';
import {
  evaluateWritingParagraphLive,
  COACHING_COMPARISON_ROWS,
  FAQ_ITEMS,
} from '../../components/landing/landingData.ts';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    get length() {
      return store.size;
    },
  };
}

describe('Full-screen workspace, voice profile sync, Barnaby, and modular server contracts', () => {
  const repoRoot = path.resolve(import.meta.dirname, '../../..');
  const origWindow = (globalThis as any).window;
  const origLocalStorage = (globalThis as any).localStorage;
  const origCustomEvent = (globalThis as any).CustomEvent;
  let dispatchedEvents: Array<{ type: string; detail: unknown }> = [];

  beforeEach(() => {
    dispatchedEvents = [];
    const memStorage = createMemoryStorage();
    class MockCustomEvent<T = unknown> {
      type: string;
      detail: T;
      constructor(type: string, init?: { detail?: T }) {
        this.type = type;
        this.detail = init?.detail as T;
      }
    }
    const mockWindow = {
      localStorage: memStorage,
      dispatchEvent(ev: { type: string; detail?: unknown }) {
        dispatchedEvents.push({ type: ev.type, detail: ev.detail });
        return true;
      },
    };
    (globalThis as any).localStorage = memStorage;
    (globalThis as any).window = mockWindow;
    (globalThis as any).CustomEvent = MockCustomEvent;
  });

  afterEach(() => {
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origLocalStorage;
    (globalThis as any).CustomEvent = origCustomEvent;
  });

  it('defines unified full-screen CSS classes in hook and src/index.css', () => {
    assert.equal(FULLSCREEN_ACTIVE_CLASS, 'bandsprint-fullscreen-active');
    assert.equal(FULLSCREEN_SECTION_CLASS, 'bandsprint-fullscreen-section');
    assert.equal(FULLSCREEN_WORKSPACE_CLASS, 'bandsprint-fullscreen-workspace');
    assert.equal(FULLSCREEN_SCROLL_CLASS, 'bandsprint-fullscreen-scroll');
    assert.equal(FULLSCREEN_OVERLAY_CLASS, 'bandsprint-fullscreen-overlay');

    const indexCss = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');
    assert.match(indexCss, /html\.bandsprint-fullscreen-active,\s*\n?body\.bandsprint-fullscreen-active/);
    assert.match(indexCss, /overflow:\s*hidden\s*!important/);
    assert.match(indexCss, /\.bandsprint-fullscreen-section\s*\{/);
    assert.match(indexCss, /\.bandsprint-fullscreen-workspace\s*\{/);
    assert.match(indexCss, /\.bandsprint-fullscreen-scroll\s*\{/);
    assert.match(indexCss, /\.bandsprint-fullscreen-overlay\s*\{/);

    const appTsx = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
    assert.match(appTsx, /useFullScreenSection\(/);
    assert.match(appTsx, /isFullScreenSection/);
    assert.match(appTsx, /data-fullscreen-section=/);
  });

  it('synchronizes Male/Female voice profile across localStorage, studio speaker, and Bangla helper', () => {
    // Default resolves cleanly
    assert.equal(resolveExaminerVoiceProfile('male').gender, 'male');
    assert.equal(resolveExaminerVoiceProfile('female').gender, 'female');
    assert.equal(EXAMINER_VOICE_REGISTRY.arthur.edgeNeuralVoiceId, 'en-GB-RyanNeural');
    assert.equal(EXAMINER_VOICE_REGISTRY.clara.edgeNeuralVoiceId, 'en-GB-SoniaNeural');

    // Switch to female and verify persistence + studio speaker + bangla sync
    setPreferredAccent('British');
    setPreferredVoiceGender('female');
    assert.equal(getPreferredVoiceGender(), 'female');
    assert.equal(getPreferredBanglaVoiceGender(), 'female');
    assert.equal(getPreferredStudioSpeakerId(), 'voice_v2_gb_f');
    assert.equal(localStorage.getItem('ielts_sprint_preferred_voice_gender_v2'), 'female');
    assert.equal(localStorage.getItem('ielts_selected_examiner_gender_v1'), 'female');
    assert.equal(localStorage.getItem('bandsprint_bangla_voice_gender_v2'), 'female');

    // Switch back to male and verify Bangla male selection and male British speaker sync
    setPreferredVoiceGender('male');
    assert.equal(getPreferredVoiceGender(), 'male');
    assert.equal(getPreferredBanglaVoiceGender(), 'male');
    assert.equal(getPreferredStudioSpeakerId(), 'voice_v2_gb_m');
    assert.ok(
      dispatchedEvents.some(
        (ev) => ev.type === 'ielts_voice_gender_changed' && (ev.detail as any)?.gender === 'male'
      )
    );
    assert.ok(
      dispatchedEvents.some(
        (ev) => ev.type === 'bandsprint_bangla_voice_changed' && (ev.detail as any)?.gender === 'male'
      )
    );

    // Direct Bangla setter stays consistent
    setPreferredBanglaVoiceGender('male');
    assert.equal(getPreferredBanglaVoiceGender(), 'male');

    // Verify server.ts keeps separate male/female Bangla Neural voices
    const serverSrc = fs.readFileSync(path.join(repoRoot, 'server.ts'), 'utf8');
    assert.match(serverSrc, /bn-BD-PradeepNeural/);
    assert.match(serverSrc, /bn-BD-NabanitaNeural/);
    assert.match(fs.readFileSync(path.join(repoRoot, 'src/server/edgeVoicePolicy.ts'), 'utf8'), /bn-IN-BashkarNeural/);
  });

  it('tracks Barnaby personal high-score flair, Focus Mode, natural motion, and badge specs', () => {
    // 1. Performance flair triggers on first >=5.0 score and on beating previous personal best
    const firstFlair = recordLabScoreAndCheckPersonalBest({
      labKey: 'listening_lab',
      labLabel: 'Listening Lab',
      bandScore: 6.5,
    });
    assert.ok(firstFlair?.active);
    assert.equal(firstFlair?.scoreLabel, 'Band 6.5');

    const lowerAttempt = recordLabScoreAndCheckPersonalBest({
      labKey: 'listening_lab',
      labLabel: 'Listening Lab',
      bandScore: 6.0,
    });
    assert.equal(lowerAttempt, null);

    const higherAttempt = recordLabScoreAndCheckPersonalBest({
      labKey: 'listening_lab',
      labLabel: 'Listening Lab',
      bandScore: 7.5,
    });
    assert.ok(higherAttempt?.active);
    assert.equal(higherAttempt?.previousBestLabel, 'Band 6.5');
    assert.ok(loadActiveBarnabyPerformanceFlair()?.active);
    assert.ok(dispatchedEvents.some((ev) => ev.type === BARNABY_PERFORMANCE_FLAIR_EVENT));

    // Performance summary reaction preserves celebrating emote on personal best
    const summaryEmote = triggerBarnabyPerformanceReaction({
      lab: 'Writing Lab',
      outcome: 'summary',
      bandScore: 8.0,
    });
    assert.equal(summaryEmote, 'celebrating');

    // 2. Focus Mode persistence & event broadcast
    assert.equal(getBarnabyFocusMode(), false);
    setBarnabyFocusMode(true);
    assert.equal(getBarnabyFocusMode(), true);
    assert.ok(
      dispatchedEvents.some((ev) => ev.type === BARNABY_FOCUS_MODE_EVENT && ev.detail === true)
    );

    // 3. Natural motion, idle micro-action, and CSS state classes
    assert.ok(NATURAL_MOTION_POOL.some((m) => m.cssClass === 'barnaby-natural-ear-twitch'));
    assert.ok(NATURAL_MOTION_POOL.some((m) => m.cssClass === 'barnaby-natural-head-tilt'));
    assert.notEqual(pickNextNaturalMotion('ear_twitch').id, 'ear_twitch');
    assert.notEqual(pickNextIdleMicroAction('eye_blink').id, 'eye_blink');
    assert.ok(IDLE_MICRO_ACTION_POOL.length >= 6);

    assert.equal(
      resolveBarnabyCssAnimationClass({
        isDragging: false,
        shouldPlayHappySpin: false,
        isSevenDayStreakCelebration: false,
        previewBadgeCssClass: '',
        equippedBadgeCssClass: '',
        activeEmote: null,
        isEnergetic: false,
        isPurring: false,
        isLandingToIdle: false,
        activeFelineBehavior: 'idle',
        isSleepActive: true,
        shouldPlayEncouragingIdle: false,
        shouldPlayProud: false,
        shouldPlayBored: false,
        idleMicroAction: 'rest',
      }),
      'animate-barnaby-nap'
    );

    // 4. CSS keyframes & classes for blink, jaw speak, nod, ponder, gaze, and flair exist in src/index.css
    const indexCss = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');
    for (const token of [
      '.barnaby-flair-aura',
      'barnaby-flair-aura-pulse',
      '.barnaby-rig-blink',
      '.barnaby-rig-speak-jaw',
      '.barnaby-rig-nod',
      '.barnaby-rig-ponder',
      '.barnaby-rig-breathe',
      '.barnaby-natural-ear-twitch',
      '.barnaby-natural-head-tilt',
      '--barnaby-gaze-x',
      '--barnaby-gaze-y',
    ]) {
      assert.ok(indexCss.includes(token), `Expected CSS token ${token} in src/index.css`);
    }

    assert.equal(BARNABY_EXAMINER_SPEAKING_EVENT, 'bandsprint_examiner_speaking');
    assert.equal(BARNABY_USER_AFFIRMATION_EVENT, 'bandsprint_user_affirmation');
    assert.equal(BARNABY_THINKING_EVENT, 'bandsprint_barnaby_thinking');
    assert.ok(estimateSimulatedSpeechMs('Hello candidate, let us begin Part 1.') >= 2000);
    assert.equal(BARNABY_ANIMATION_BADGES.length, 6);
    assert.equal(evaluateBarnabyAnimationBadges(null, 0).length, 6);
  });

  it('enforces living-companion rig layers, exact CSS cycle timings, and audio-energy-only lip sync', async () => {
    const win = (globalThis as unknown as { window: Record<string, unknown> }).window;
    if (win) {
      if (typeof win.addEventListener !== 'function') win.addEventListener = () => {};
      if (typeof win.removeEventListener !== 'function') win.removeEventListener = () => {};
    }
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { BarnabyAvatar } = await import('../../components/common/BarnabyAvatar.tsx');
    const { sampleAudioEnvelopeAtTime } = await import('../../utils/barnabyAudioEvents.ts');

    const lipSyncSrc = fs.readFileSync(path.join(repoRoot, 'src/hooks/useBarnabyLipSync.ts'), 'utf8');
    const rigSrc = fs.readFileSync(path.join(repoRoot, 'src/components/BarnabyRig.tsx'), 'utf8');
    const audioSrc = fs.readFileSync(path.join(repoRoot, 'src/services/audioService.ts'), 'utf8');
    const dashboardCompanionSrc = fs.readFileSync(
      path.join(repoRoot, 'src/components/home/DashboardBarnabyCompanion.tsx'),
      'utf8'
    );
    const indexCss = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');

    // No fixed-rate Math.sin mouth flapping in lip-sync engine
    assert.doesNotMatch(lipSyncSrc, /Math\.sin\(/);

    // Exact CSS keyframe duration alignment for natural motion & idle pools
    assert.equal(NATURAL_MOTION_POOL.find((m) => m.id === 'ear_twitch')?.durationMs, 900);
    assert.equal(NATURAL_MOTION_POOL.find((m) => m.id === 'head_tilt')?.durationMs, 2200);
    assert.equal(IDLE_MICRO_ACTION_POOL.find((m) => m.id === 'gentle_breathe')?.durationMs, 5200);
    assert.equal(IDLE_MICRO_ACTION_POOL.find((m) => m.id === 'soft_float')?.durationMs, 3600);

    // Continuous living-rig CSS classes exist in index.css and reduced-motion rule
    for (const token of [
      '.barnaby-rig-idle-breathe',
      '.barnaby-rig-sleep-breathe',
      '.barnaby-rig-hover-float',
      '.barnaby-rig-ear-left',
      '.barnaby-rig-ear-right',
      '.barnaby-rig-cat-tail',
      '.barnaby-rig-cat-tail-happy',
    ]) {
      assert.ok(indexCss.includes(token), `Expected ${token} in src/index.css`);
    }

    // AudioService emits RMS telemetry for Barnaby and cleans up on pause/stop
    assert.match(audioSrc, /emitBarnabyAudioRms/);
    assert.match(audioSrc, /stopBarnabyRmsMonitor/);
    assert.match(dashboardCompanionSrc, /onStart:\s*\(\)\s*=>/);
    assert.match(dashboardCompanionSrc, /triggerBriefCelebration/);

    // Real PCM envelope sampling returns rest in silence and tracks energy peaks cleanly
    const mockEnvelope = {
      stepSec: 0.02,
      rms: new Float32Array([0, 0.45, 0.72, 0]),
      visemes: ['rest', 'open-ah', 'open-ah', 'rest'] as const,
    };
    assert.deepEqual(sampleAudioEnvelopeAtTime(mockEnvelope as any, -0.1), {
      rms: 0,
      viseme: 'rest',
    });
    assert.equal(sampleAudioEnvelopeAtTime(mockEnvelope as any, 0.02).viseme, 'open-ah');
    assert.ok(sampleAudioEnvelopeAtTime(mockEnvelope as any, 0.04).rms > 0.65);
    assert.deepEqual(sampleAudioEnvelopeAtTime(mockEnvelope as any, 0.2), {
      rms: 0,
      viseme: 'rest',
    });

    // Rig preserves fox/cat companion identity, continuous layered idle, and strict silent/paused mouth closure
    assert.match(rigSrc, /barnaby-celestial-familiar/);
    const idleHtml = renderToStaticMarkup(
      React.createElement(BarnabyAvatar, {
        variant: 'full',
        framed: 'none',
        state: 'idle',
        isSpeaking: false,
      })
    );
    assert.match(idleHtml, /barnaby-rig-idle-breathe/);
    assert.match(idleHtml, /barnaby-rig-ear-left/);
    assert.match(idleHtml, /barnaby-rig-cat-tail/);
    assert.doesNotMatch(idleHtml, /data-mouth-state="speaking-active"/);

    const pausedHtml = renderToStaticMarkup(
      React.createElement(BarnabyAvatar, {
        variant: 'full',
        framed: 'none',
        state: 'speaking',
        isSpeaking: true,
        paused: true,
      })
    );
    assert.match(pausedHtml, /barnaby-anim-paused/);
    assert.doesNotMatch(pausedHtml, /data-mouth-state="speaking-active"/);
  });

  it('defaults floating Barnaby to CSS-docked badge, expanded per-session, bubble clamps across viewports', async () => {
    const {
      MINIMIZED_STORAGE_KEY,
      EXPANDED_SESSION_KEY,
      saveExpandedSessionPreference,
      readMinimizedPreference,
      readBubbleCollapsedPreference,
      saveBubbleCollapsedPreference,
      readBubbleOffsetPreference,
      saveBubbleOffsetPreference,
      computeSafeOverlayScreenPosition,
    } = await import('../../components/barnaby/barnabyFloatingConfig.ts');
    const {
      findNonObstructiveSpot,
      isPositionObstructed,
      getBarnabySize,
    } = await import('../../services/barnabyRoamEngine.ts');

    // Docked by default; expanded is per-session only, never persisted
    (globalThis as any).sessionStorage = createMemoryStorage();
    localStorage.removeItem(MINIMIZED_STORAGE_KEY);
    assert.equal(readMinimizedPreference(), true);
    localStorage.setItem(MINIMIZED_STORAGE_KEY, 'false');
    assert.equal(readMinimizedPreference(), true, 'legacy persisted expand is ignored');
    saveExpandedSessionPreference(true);
    assert.equal(readMinimizedPreference(), false);
    assert.equal(localStorage.getItem(MINIMIZED_STORAGE_KEY), null);
    saveExpandedSessionPreference(false);
    assert.equal(readMinimizedPreference(), true);
    assert.ok(EXPANDED_SESSION_KEY.length > 0);

    // Collapsible bubble preference & dragged position persist cleanly
    assert.equal(readBubbleCollapsedPreference(), false);
    saveBubbleCollapsedPreference(true);
    assert.equal(readBubbleCollapsedPreference(), true);
    saveBubbleCollapsedPreference(false);
    assert.equal(readBubbleCollapsedPreference(), false);

    assert.deepEqual(readBubbleOffsetPreference(), { dx: 0, dy: 0 });
    saveBubbleOffsetPreference(-140, -64);
    assert.deepEqual(readBubbleOffsetPreference(), { dx: -140, dy: -64 });

    // Overlay clamping & obstacle evasion keep Barnaby and bubbles clear of interactive elements at 375px, 900px, 1200px, 1440px
    for (const vw of [375, 900, 1200, 1440]) {
      const vh = 800;
      const overlayW = 268;
      const overlayH = 92;
      const posCorner = computeSafeOverlayScreenPosition({
        anchorX: vw - 108,
        anchorY: vh - 108,
        anchorSize: 96,
        overlayWidth: overlayW,
        overlayHeight: overlayH,
        viewportWidth: vw,
        viewportHeight: vh,
      });
      assert.ok(posCorner.x >= 10, `vw=${vw} corner x=${posCorner.x} should stay inside left margin`);
      assert.ok(
        posCorner.x + overlayW <= vw - 10,
        `vw=${vw} corner x+w=${posCorner.x + overlayW} should stay inside right margin`
      );
      assert.ok(posCorner.y >= 72, `vw=${vw} corner y=${posCorner.y} should clear header`);

      const size = getBarnabySize(vw);
      const centerCardObstacle = {
        left: Math.round(vw * 0.15),
        top: 140,
        right: Math.round(vw * 0.85),
        bottom: 420,
        priority: 'high' as const,
      };
      const safeSpot = findNonObstructiveSpot({
        current: { x: Math.round(vw * 0.45), y: 240 },
        viewportWidth: vw,
        viewportHeight: vh,
        obstacles: [centerCardObstacle],
      });
      assert.ok(safeSpot, `vw=${vw} should find unobstructed spot`);
      assert.equal(isPositionObstructed(safeSpot!, size, [centerCardObstacle]), false);

      // When dragged near top-left or pushed past edges, clamps within viewport bounds
      const posExtremeDrag = computeSafeOverlayScreenPosition({
        anchorX: 16,
        anchorY: 76,
        anchorSize: 96,
        overlayWidth: overlayW,
        overlayHeight: overlayH,
        viewportWidth: vw,
        viewportHeight: vh,
        dragDx: -500,
        dragDy: -500,
      });
      assert.ok(posExtremeDrag.x >= 10);
      assert.ok(posExtremeDrag.y >= 72);
      assert.ok(posExtremeDrag.x + overlayW <= vw - 10);
    }

    const floatSrc = fs.readFileSync(
      path.join(repoRoot, 'src/components/FloatingBarnaby.tsx'),
      'utf8'
    );
    const dockedSrc = fs.readFileSync(
      path.join(repoRoot, 'src/components/barnaby/BarnabyDockedBadge.tsx'),
      'utf8'
    );
    const bubbleSrc = fs.readFileSync(
      path.join(repoRoot, 'src/components/barnaby/BarnabyMicroBubble.tsx'),
      'utf8'
    );
    assert.match(floatSrc, /bg-transparent border-0 shadow-none backdrop-blur-none/);
    assert.doesNotMatch(floatSrc, /onLongPress:\s*\(\)\s*=>\s*toggleMinimized\(true\)/);
    // Obstacle avoidance is back by design: expanded Barnaby moves to
    // the nearest safe spot instead of covering a real control.
    assert.match(floatSrc, /pickSafeParkSpot/);
    assert.match(floatSrc, /pickDockSpot/); // docked badge shifts too
    assert.doesNotMatch(dockedSrc, /useBarnabyDragPhysics/);
    assert.match(dockedSrc, /clearLegacyBarnabyPositionKeys/);
    assert.match(dockedSrc, /env\(safe-area-inset-right/);
    assert.match(bubbleSrc, /floating-barnaby-bubble-collapse/);
    assert.match(bubbleSrc, /onBubbleDragChange/);
  });

  it('drives BarnabyRig speaking mouth animation from speechSynthesis and isSpeaking while resting closed when idle, sleeping, or paused', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { BarnabyRig } = await import('../../components/BarnabyRig.tsx');

    const indexCss = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');
    const rigSrc = fs.readFileSync(path.join(repoRoot, 'src/components/BarnabyRig.tsx'), 'utf8');
    const floatSrc = fs.readFileSync(path.join(repoRoot, 'src/components/FloatingBarnaby.tsx'), 'utf8');

    assert.ok(indexCss.includes('@keyframes barnaby-jaw-talk-cadence'));
    assert.ok(indexCss.includes('.barnaby-rig-speak-jaw-talking'));
    assert.ok(indexCss.includes('.barnaby-silhouette-contrast'));
    assert.doesNotMatch(indexCss, /\.barnaby-silhouette-contrast[\s\S]{0,360}rgba\(\s*255\s*,\s*255\s*,\s*255/);
    assert.match(rigSrc, /window\.speechSynthesis/);
    assert.match(rigSrc, /barnaby-rig-speak-jaw-talking/);
    assert.match(rigSrc, /barnaby-silhouette-contrast/);
    assert.match(floatSrc, /window\.speechSynthesis/);
    assert.match(floatSrc, /drawer \(z-\[45\]\) simply covers Barnaby/);

    const speakingHtml = renderToStaticMarkup(
      React.createElement(BarnabyRig, {
        isSpeaking: true,
        paused: false,
        isSleeping: false,
      })
    );
    assert.match(speakingHtml, /data-barnaby-speaking="true"/);
    assert.match(speakingHtml, /data-mouth-state="speaking-active"/);
    assert.match(speakingHtml, /barnaby-rig-speak-jaw-talking/);
    assert.match(speakingHtml, /barnaby-silhouette-contrast/);

    const idleHtml = renderToStaticMarkup(
      React.createElement(BarnabyRig, {
        isSpeaking: false,
        paused: false,
        isSleeping: false,
      })
    );
    assert.match(idleHtml, /data-barnaby-speaking="false"/);
    assert.doesNotMatch(idleHtml, /data-mouth-state="speaking-active"/);
    assert.doesNotMatch(idleHtml, /barnaby-rig-speak-jaw-talking/);
    assert.match(idleHtml, /barnaby-silhouette-contrast/);

    const sleepingHtml = renderToStaticMarkup(
      React.createElement(BarnabyRig, {
        isSpeaking: true,
        isSleeping: true,
        isBlinking: true,
      })
    );
    assert.match(sleepingHtml, /data-barnaby-speaking="false"/);
    assert.doesNotMatch(sleepingHtml, /data-mouth-state="speaking-active"/);
    assert.doesNotMatch(sleepingHtml, /data-testid="barnaby-rig-eye-blink-overlay"/);
    assert.match(sleepingHtml, /barnaby-silhouette-contrast/);

    // Blink overlay renders in resting/idle, walking, and speaking states with per-eye eyelids (never when paused)
    for (const blinkProps of [
      { isBlinking: true, isSpeaking: false, felineBehavior: 'idle' as const },
      { isBlinking: true, isSpeaking: false, felineBehavior: 'bored' as const, expression: 'sleepy' as const },
      { isBlinking: true, isSpeaking: false, locomotion: 'walk' as const },
      { isBlinking: true, isSpeaking: true },
    ]) {
      const html = renderToStaticMarkup(React.createElement(BarnabyRig, blinkProps));
      assert.match(html, /data-barnaby-blinking="true"/);
      assert.match(html, /data-testid="barnaby-rig-eye-blink-overlay"/);
      assert.match(html, /barnaby-eyelid-blink/);
    }

    const pausedBlinkHtml = renderToStaticMarkup(
      React.createElement(BarnabyRig, {
        isBlinking: true,
        paused: true,
      })
    );
    assert.doesNotMatch(pausedBlinkHtml, /data-testid="barnaby-rig-eye-blink-overlay"/);
  });

  it('evaluates landing Writing sandbox drafts cleanly', () => {
    const emptyEval = evaluateWritingParagraphLive('   ');
    assert.equal(emptyEval.words, 0);
    assert.equal(emptyEval.scores.overall, 0);

    const strongEval = evaluateWritingParagraphLive(
      'Subsidizing municipal transit offers a pragmatic remedy for metropolitan gridlock. By eliminating fare barriers, commuters are incentivized to shift from private vehicles to high-capacity rail networks, thereby curbing particulate emissions.'
    );
    assert.ok(strongEval.words >= 28);
    assert.ok(strongEval.scores.overall >= 7.0);
    assert.ok(COACHING_COMPARISON_ROWS.length >= 4);
    assert.ok(FAQ_ITEMS.length >= 4);
  });

  it('keeps PDF.js and dashboard/companion chunks lazy-loaded out of initial static entry', () => {
    const appSrc = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
    assert.match(appSrc, /const HomeDashboard = lazyWithRetry/);
    assert.match(appSrc, /const FloatingBarnaby = lazyWithRetry/);
    assert.match(appSrc, /const DailyReminderManager = lazyWithRetry/);

    const bankSrc = fs.readFileSync(path.join(repoRoot, 'src/services/verifiedQuestionBankService.ts'), 'utf8');
    assert.doesNotMatch(bankSrc, /^import \* as pdfjsLib from ['"]pdfjs-dist['"]/m);
    assert.match(bankSrc, /async function loadPdfJs\(\)/);
  });

  it('prevents AI Smart Coach StrictMode Analysing deadlock and generates partial-data recommendations with steps and Bangla tips', async () => {
    const coachSrc = fs.readFileSync(
      path.join(repoRoot, 'src/components/home/AISmartCoachCard.tsx'),
      'utf8'
    );
    assert.doesNotMatch(coachSrc, /hasInitializedRef/);
    assert.match(coachSrc, /requestIdRef/);
    assert.match(coachSrc, /isMountedRef\.current = true/);

    const { generateLocalSmartCoachBrief } = await import('../../services/smartCoachService.ts');
    const partialBrief = generateLocalSmartCoachBrief({
      candidateName: 'Candidate',
      examTrack: 'Academic',
      currentBand: null,
      targetBand: 7.5,
      daysRemaining: 45,
      weakestSkill: 'Writing',
      unresolvedMistakes: 0,
      topMistakeTopics: [],
      todayCompletedTasks: 0,
      todayTotalTasks: 4,
      streakDays: 1,
      focusMode: 'daily_plan',
    });
    assert.ok(partialBrief.headline.includes('Writing'));
    assert.equal(partialBrief.microSteps.length, 3);
    assert.ok(partialBrief.banglaInsight.trim().length > 0);
    assert.equal(partialBrief.priorityAction.route, '/practice/writing');

    const emptyBrief = generateLocalSmartCoachBrief({
      candidateName: 'Candidate',
      examTrack: 'Academic',
      currentBand: null,
      targetBand: 7.5,
      daysRemaining: null,
      weakestSkill: null,
      unresolvedMistakes: 0,
      topMistakeTopics: [],
      todayCompletedTasks: 0,
      todayTotalTasks: 4,
      streakDays: 0,
      focusMode: 'daily_plan',
    });
    assert.equal(emptyBrief.microSteps.length, 3);
    assert.ok(emptyBrief.banglaInsight.trim().length > 0);
  });

  it('calls all React hooks before any early return in FloatingBarnaby and CD exam room components', async () => {
    const ts = await import('typescript');
    const hookNames = new Set([
      'useState',
      'useEffect',
      'useLayoutEffect',
      'useMemo',
      'useCallback',
      'useRef',
      'useContext',
      'useReducer',
      'useId',
      'useTransition',
      'useDeferredValue',
      'useImperativeHandle',
    ]);

    const filesToCheck = [
      'src/components/FloatingBarnaby.tsx',
      'src/components/cdielts/CDIELTSWritingExamRoom.tsx',
      'src/components/cdielts/CDIELTSExamMode.tsx',
      'src/components/pages/WritingLabPage.tsx',
    ];

    for (const relPath of filesToCheck) {
      const code = fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
      const sf = ts.createSourceFile(relPath, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const violations: string[] = [];

      const checkBlockStatements = (block: import('typescript').Block, fnLabel: string) => {
        let sawEarlyReturn = false;
        const scanForHooksAfterReturn = (node: import('typescript').Node) => {
          if (ts.isFunctionLike(node)) return;
          if (ts.isCallExpression(node)) {
            const expr = node.expression;
            const name = ts.isIdentifier(expr)
              ? expr.text
              : ts.isPropertyAccessExpression(expr)
              ? expr.name.text
              : '';
            if (hookNames.has(name) || /^use[A-Z]/.test(name)) {
              const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
              violations.push(`${relPath}:${line} ${name}() called after early return in ${fnLabel}`);
            }
          }
          ts.forEachChild(node, scanForHooksAfterReturn);
        };

        for (const stmt of block.statements) {
          if (sawEarlyReturn) {
            scanForHooksAfterReturn(stmt);
          } else if (ts.isIfStatement(stmt)) {
            let hasReturn = false;
            const findReturn = (n: import('typescript').Node) => {
              if (ts.isFunctionLike(n)) return;
              if (ts.isReturnStatement(n)) hasReturn = true;
              ts.forEachChild(n, findReturn);
            };
            findReturn(stmt);
            if (hasReturn) {
              sawEarlyReturn = true;
            }
          } else if (ts.isReturnStatement(stmt)) {
            sawEarlyReturn = true;
          }
        }
      };

      const visit = (node: import('typescript').Node) => {
        if (
          (ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node)) &&
          node.body &&
          ts.isBlock(node.body)
        ) {
          const fnName =
            (ts.isFunctionDeclaration(node) && node.name?.text) ||
            (ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)
              ? node.parent.name.text
              : 'anonymous');
          if (/^[A-Z]/.test(fnName) || fnName.startsWith('use')) {
            checkBlockStatements(node.body, fnName);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);

      assert.deepEqual(violations, [], `Hook-order violations in ${relPath}: ${violations.join('; ')}`);
    }
  });

  it('lands Barnaby at the exact drop point without opposite-direction jumps, shortfall, or post-drop evasion snapback', async () => {
    const { computeDragDropPoint } = await import('../../hooks/useBarnabyDragPhysics.ts');
    const cfg = {
      characterSize: 96,
      mobileCharacterSize: 60,
      desktopBottomOffset: 12,
      desktopRightOffset: 12,
      mobileBottomOffset: 76,
      mobileRightOffset: 10,
      edgeMargin: 10,
      viewportWidth: 1200,
      viewportHeight: 800,
    };

    // Dragging left and up lands at the exact dropped coordinates (not opposite, not short)
    const leftUpDrop = computeDragDropPoint({
      originX: 980,
      originY: 620,
      startX: 1020,
      startY: 660,
      clientX: 440,
      clientY: 280,
      minTop: 76,
      cfg,
    });
    assert.equal(leftUpDrop.x, 980 + (440 - 1020));
    assert.equal(leftUpDrop.y, 620 + (280 - 660));
    assert.equal(leftUpDrop.x, 400);
    assert.equal(leftUpDrop.y, 240);

    // Dragging right and down also lands at the exact dropped coordinates
    const rightDownDrop = computeDragDropPoint({
      originX: 240,
      originY: 160,
      startX: 288,
      startY: 204,
      clientX: 768,
      clientY: 544,
      minTop: 76,
      cfg,
    });
    assert.equal(rightDownDrop.x, 720);
    assert.equal(rightDownDrop.y, 500);

    const floatSrc = fs.readFileSync(
      path.join(repoRoot, 'src/components/FloatingBarnaby.tsx'),
      'utf8'
    );
    const dragPhysicsSrc = fs.readFileSync(
      path.join(repoRoot, 'src/hooks/useBarnabyDragPhysics.ts'),
      'utf8'
    );

    // Live origin syncs from actual rendered transform and handleDragEnd commits exact drop point without evading off it
    assert.match(floatSrc, /getDragOrigin/);
    assert.match(floatSrc, /hasManualDropHoldRef\.current\s*=\s*true/);
    assert.match(floatSrc, /handleRootPointerDown/);
    assert.match(dragPhysicsSrc, /window\.addEventListener\('pointermove'/);
    assert.match(dragPhysicsSrc, /window\.addEventListener\('pointerup'/);
    assert.match(dragPhysicsSrc, /computeDragDropPoint/);
  });
});

describe('Modular Express routers mounted in server.ts enforce auth and route contracts', () => {
  let server: Server;
  let baseUrl = '';

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr !== 'string') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  it('serves /api/auth/config, /api/billing/plans, /api/did/config and rejects unauthenticated protected calls with 401', async () => {
    const [authCfg, billingPlans, didCfg] = await Promise.all([
      fetch(`${baseUrl}/api/auth/config`),
      fetch(`${baseUrl}/api/billing/plans`),
      fetch(`${baseUrl}/api/did/config`),
    ]);

    assert.equal(authCfg.status, 200);
    const authJson = (await authCfg.json()) as Record<string, unknown>;
    assert.equal(typeof authJson.configured, 'boolean');

    assert.equal(billingPlans.status, 200);
    const plansJson = (await billingPlans.json()) as {
      plans?: Record<string, { id?: string }>;
    };
    assert.equal(plansJson.plans?.free?.id, 'free');
    assert.equal(plansJson.plans?.pro?.id, 'pro');
    assert.equal(plansJson.plans?.master?.id, 'master');

    assert.equal(didCfg.status, 200);
    const didJson = (await didCfg.json()) as { provider?: string };
    assert.equal(didJson.provider, 'd-id');

    // Unauthenticated protected endpoints across auth, billing, and D-ID routers must return 401
    const [meRes, subRes, didStreamRes] = await Promise.all([
      fetch(`${baseUrl}/api/auth/me`),
      fetch(`${baseUrl}/api/billing/subscription-status`),
      fetch(`${baseUrl}/api/did/streams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gender: 'male' }),
      }),
    ]);

    assert.equal(meRes.status, 401);
    assert.equal(subRes.status, 401);
    assert.equal(didStreamRes.status, 401);
  });
});
