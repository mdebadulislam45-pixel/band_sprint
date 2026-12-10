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
    assert.equal(getPreferredStudioSpeakerId(), 'speaker_05');
    assert.equal(localStorage.getItem('ielts_sprint_preferred_voice_gender_v2'), 'female');
    assert.equal(localStorage.getItem('ielts_selected_examiner_gender_v1'), 'female');
    assert.equal(localStorage.getItem('bandsprint_bangla_voice_gender_v2'), 'female');

    // Switch back to male and verify Bangla male selection and male British speaker sync
    setPreferredVoiceGender('male');
    assert.equal(getPreferredVoiceGender(), 'male');
    assert.equal(getPreferredBanglaVoiceGender(), 'male');
    assert.equal(getPreferredStudioSpeakerId(), 'speaker_04');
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
    assert.match(serverSrc, /bn-IN-BashkarNeural/);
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
    const { BarnabyDragonAvatar } = await import('../../components/common/BarnabyDragonAvatar.tsx');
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
      React.createElement(BarnabyDragonAvatar, {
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
      React.createElement(BarnabyDragonAvatar, {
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

  it('defaults floating Barnaby to collapsed dock, persists collapsible/draggable bubble position, and clamps overlays across 900px/1200px viewports', async () => {
    const {
      MINIMIZED_STORAGE_KEY,
      readMinimizedPreference,
      readBubbleCollapsedPreference,
      saveBubbleCollapsedPreference,
      readBubbleOffsetPreference,
      saveBubbleOffsetPreference,
      computeSafeOverlayScreenPosition,
    } = await import('../../components/barnaby/barnabyFloatingConfig.ts');

    // Collapsed/minimised default state prevents page overlap on load, while respecting explicit opt-in
    assert.equal(readMinimizedPreference(), true);
    localStorage.setItem(MINIMIZED_STORAGE_KEY, 'false');
    assert.equal(readMinimizedPreference(), false);
    localStorage.setItem(MINIMIZED_STORAGE_KEY, 'true');
    assert.equal(readMinimizedPreference(), true);

    // Collapsible bubble preference & dragged position persist cleanly
    assert.equal(readBubbleCollapsedPreference(), false);
    saveBubbleCollapsedPreference(true);
    assert.equal(readBubbleCollapsedPreference(), true);
    saveBubbleCollapsedPreference(false);
    assert.equal(readBubbleCollapsedPreference(), false);

    assert.deepEqual(readBubbleOffsetPreference(), { dx: 0, dy: 0 });
    saveBubbleOffsetPreference(-140, -64);
    assert.deepEqual(readBubbleOffsetPreference(), { dx: -140, dy: -64 });

    // Overlay clamping keeps bubble & quick menu safely inside 375px, 900px, and 1200px viewports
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

    const dockedSrc = fs.readFileSync(
      path.join(repoRoot, 'src/components/barnaby/BarnabyDockedBadge.tsx'),
      'utf8'
    );
    const bubbleSrc = fs.readFileSync(
      path.join(repoRoot, 'src/components/barnaby/BarnabyMicroBubble.tsx'),
      'utf8'
    );
    assert.match(dockedSrc, /useBarnabyDragPhysics/);
    assert.match(dockedSrc, /DOCKED_POS_STORAGE_KEY/);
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
    assert.match(rigSrc, /window\.speechSynthesis/);
    assert.match(rigSrc, /barnaby-rig-speak-jaw-talking/);
    assert.match(floatSrc, /window\.speechSynthesis/);
    assert.match(floatSrc, /shouldClearOpenDrawer/);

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

    const sleepingHtml = renderToStaticMarkup(
      React.createElement(BarnabyRig, {
        isSpeaking: true,
        isSleeping: true,
      })
    );
    assert.match(sleepingHtml, /data-barnaby-speaking="false"/);
    assert.doesNotMatch(sleepingHtml, /data-mouth-state="speaking-active"/);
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
