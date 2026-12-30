/**
 * Mobile voice (2026-12-30 OPPO verdict): Edge 429 self-harm stops,
 * one-liners never degraded, cache upgrade-not-lock-in, dialogue
 * never downgrades clean turns, listening rescue is delayed, and
 * the Android device voice picks Google/network voices at natural
 * pitch/rate after waiting for the async voice list.
 */
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it } from 'node:test';
import {
  EDGE_MIN_START_INTERVAL_MS,
  EDGE_TTS_DEFAULT_CONCURRENCY,
  FAST_VOICE_SERVER_WAIT_MS,
  LISTENING_DEGRADED_RESCUE_DELAY_MS,
  LISTENING_SECTION_DEFAULT_CONCURRENCY,
  LISTENING_SEGMENT_DEFAULT_CONCURRENCY,
  SIBLING_VOICE_FALLBACKS,
  countCleanVoiceSamples,
  edgeCandidateProbeLimit,
  edgeVoiceCandidates,
  effectivePrewarmBudget,
  planDialogueProviders,
  planEdgeRetryWaitMs,
  resolveAllowDegraded,
  shouldRevalidateDegradedPreview,
  shouldRunDegradedRescue,
} from '../edgeVoicePolicy.ts';
import {
  EdgeVoiceCircuitRegistry,
  PriorityAudioScheduler,
} from '../audioScheduling.ts';
import {
  DEGRADED_AUDIO_CACHE_TTL_MS,
  NON_PRIMARY_AUDIO_CACHE_TTL_MS,
  isNonPrimaryCacheEntryFresh,
} from '../../config/voiceTruth.ts';
import {
  PREVIEW_DEGRADED_CLIP_CACHE_TTL_MS,
  previewClipTtlMs,
} from '../previewAudioCache.ts';
import {
  DEGRADED_SECTION_UPGRADE_AFTER_MS,
  ListeningAudioLibrary,
} from '../listeningAudioLibrary.ts';
import { TTS_FAST_SYNTH_WAIT_MS } from '../routes/ttsRoutes.ts';
import {
  FAST_VOICE_SYNTHESIS_DEADLINE_MS,
  TTS_DEGRADED_CACHE_TTL_MS,
  TTS_NON_PRIMARY_CACHE_TTL_MS,
  ttsCacheTtlMs,
} from '../../services/ttsClient.ts';
import {
  devicePersonaProsody,
  deviceVoiceListNeedsWait,
  deviceVoiceQualityScore,
  selectDeviceVoiceForPersona,
  sortDeviceVoicesByQuality,
  waitForDeviceVoices,
} from '../../config/voiceConfig.ts';
import { deviceFallbackProsody } from '../../services/deviceVoiceFallback.ts';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const tmp = (prefix: string) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

describe('Edge pacing/concurrency defaults stop self-inflicted 429s', () => {
  it('serial Edge, 500ms interactive / 1000ms prewarm pacing, capped listening fan-out', () => {
    assert.equal(EDGE_TTS_DEFAULT_CONCURRENCY, 1);
    assert.deepEqual({ ...EDGE_MIN_START_INTERVAL_MS }, { ondemand: 500, prewarm: 1000 });
    assert.equal(LISTENING_SEGMENT_DEFAULT_CONCURRENCY, 2);
    assert.equal(LISTENING_SECTION_DEFAULT_CONCURRENCY, 1);
    const server = read('server.ts');
    assert.match(server, /EDGE_TTS_DEFAULT_CONCURRENCY, 6\)/);
    assert.match(server, /minStartIntervalMsByPriority/);
    assert.match(server, /LISTENING_SEGMENT_DEFAULT_CONCURRENCY, LISTENING_SEGMENT_DEFAULT_CONCURRENCY/);
    assert.doesNotMatch(server, /clampConcurrency\(process\.env\.EDGE_TTS_CONCURRENCY, 3/);
  });

  it('scheduler spaces prewarm starts wider than interactive starts', async () => {
    let now = 1_000_000;
    const sched = new PriorityAudioScheduler({
      concurrency: 2,
      minStartIntervalMsByPriority: { ondemand: 500, prewarm: 1000 },
      now: () => now,
    });
    const starts: Array<{ priority: string; at: number }> = [];
    const task = (priority: 'ondemand' | 'prewarm') => async () => {
      starts.push({ priority, at: now });
    };
    await sched.run(task('ondemand'), { priority: 'ondemand' });
    const prewarm = sched.run(task('prewarm'), { priority: 'prewarm' });
    now += 500; // interactive pacing elapsed, prewarm pacing has not
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(starts.length, 1, 'prewarm must not start at the 500ms mark');
    now += 500;
    await prewarm;
    assert.equal(starts.length, 2);
    assert.ok(starts[1].at - starts[0].at >= 1000);
    assert.deepEqual(sched.snapshot().minStartIntervalMs, { ondemand: 500, prewarm: 1000 });
  });

  it('prewarm budget is never bypassed to Infinity when Edge serves', () => {
    assert.equal(effectivePrewarmBudget(100, true), 100);
    assert.equal(effectivePrewarmBudget(100, false), 100);
    assert.equal(effectivePrewarmBudget(0, true), 0);
    const lib = read('src/server/listeningAudioLibrary.ts');
    assert.doesNotMatch(lib, /effectiveBudget = edgeServing/);
    assert.match(lib, /effectivePrewarmBudget\(this\.prewarmBudget, edgeServing\)/);
    // Audit 6.9: charging is progress-based (new clean segments +
    // failure toll), never the full section size up front.
    assert.match(lib, /chargeForGeneration\(plan, missingSegments\)/);
    assert.doesNotMatch(lib, /chargeBudget\(plan\.segments\.length\)/);
  });

  it('library hard-caps segment/section concurrency even if options ask for more', () => {
    const lib = new ListeningAudioLibrary(tmp('bs-caps-'),
      async () => null, async () => Buffer.alloc(8192), [],
      { env: {}, log: () => {}, ffmpegVersion: null, segmentConcurrency: 8, sectionConcurrency: 4 });
    assert.equal(lib.sectionSlotSnapshot().sectionConcurrency, 1);
  });
});

describe('one-liners never degraded', () => {
  it('resolveAllowDegraded refuses preview/partner/Barnaby/sample/listening lines', () => {
    assert.equal(resolveAllowDegraded({ fastVoicePath: true }), false);
    assert.equal(resolveAllowDegraded({ previewClip: true }), false);
    assert.equal(resolveAllowDegraded({ isBarnaby: true }), false);
    assert.equal(resolveAllowDegraded({ deliveryProfile: 'partner_conversation' }), false);
    assert.equal(resolveAllowDegraded({ deliveryProfile: 'barnaby_companion' }), false);
    assert.equal(resolveAllowDegraded({ deliveryProfile: 'listening_dialogue' }), false);
    assert.equal(resolveAllowDegraded({ allowDegraded: false, deliveryProfile: 'default' }), false);
    // Explicit opt-in is the delayed listening rescue only.
    assert.equal(resolveAllowDegraded({ allowDegraded: true, deliveryProfile: 'listening_dialogue' }), true);
    assert.equal(resolveAllowDegraded({ deliveryProfile: 'natural_conversation' }), true);
  });

  it('server threads allowDegraded through getOrGenerateAudio to synthesis', () => {
    const server = read('server.ts');
    assert.match(server, /resolveAllowDegraded\(\{/);
    assert.match(server, /allowDegraded\n      \)/);
    assert.match(server, /Degraded fallback refused for one-line synthesis/);
    assert.match(server, /:no-degraded/);
    const routes = read('src/server/routes/ttsRoutes.ts');
    assert.match(routes, /allowDegraded: oneLineVoice \? false : undefined/);
    assert.match(routes, /allowDegraded: false,\n          synthesisPriority: 'ondemand'/);
  });

  it('fast bound is 15s server / 17s client so clean chain can land', () => {
    assert.equal(FAST_VOICE_SERVER_WAIT_MS, 15_000);
    assert.equal(TTS_FAST_SYNTH_WAIT_MS, 15_000);
    assert.equal(FAST_VOICE_SYNTHESIS_DEADLINE_MS, 17_000);
    assert.ok(FAST_VOICE_SYNTHESIS_DEADLINE_MS > TTS_FAST_SYNTH_WAIT_MS);
  });

  it('every roster Edge voice has same-gender distinct siblings (incl. Brian/Emma)', () => {
    const server = read('server.ts');
    const roster = [...new Set(
      [...server.matchAll(/edgeVoice: '([a-z]{2}-[A-Z]{2}-[A-Za-z]+Neural)'/g)].map((m) => m[1]),
    )];
    assert.ok(roster.length >= 20, `roster voices ${roster.length}`);
    for (const voice of roster) {
      const siblings = SIBLING_VOICE_FALLBACKS[voice];
      assert.ok(siblings?.length >= 1, `${voice} has no sibling chain`);
      assert.ok(!siblings.includes(voice), `${voice} sibling is itself`);
      assert.equal(new Set(siblings).size, siblings.length, `${voice} duplicate siblings`);
    }
    assert.ok(edgeVoiceCandidates('en-US-BrianNeural').length >= 3);
    assert.ok(edgeVoiceCandidates('en-US-EmmaNeural').length >= 3);
    // Full chain, never sliced to primary+1.
    assert.doesNotMatch(server, /slice\(0, 2\)/);
    assert.match(server, /edgeVoiceCandidates\(edgeVoice\)/);
  });

  it('audit 6.9: expanded chains, no dead Libby slot, prewarm probe cap', () => {
    // Libby is proven unsupported and never re-probed: it must not
    // occupy a sibling slot in any other voice's chain.
    for (const [voice, siblings] of Object.entries(SIBLING_VOICE_FALLBACKS)) {
      assert.ok(!siblings.includes('en-GB-LibbyNeural'),
        `${voice} chain wastes a slot on unsupported Libby`);
    }
    // English chains deep enough that 2-3 cooling voices cannot
    // exhaust them into degraded Translate (Gemini quota-dead live).
    for (const [voice, siblings] of Object.entries(SIBLING_VOICE_FALLBACKS)) {
      if (voice.startsWith('en-')) {
        assert.ok(siblings.length >= 4, `${voice} chain only ${siblings.length} deep`);
      }
    }
    assert.deepEqual(SIBLING_VOICE_FALLBACKS['en-GB-LibbyNeural'], [
      'en-GB-SoniaNeural', 'en-GB-HollieNeural', 'en-IE-EmilyNeural',
      'en-AU-NatashaNeural', 'en-NZ-MollyNeural', 'en-CA-ClaraNeural',
      'en-US-JennyNeural',
    ]);
    // Background prewarm probes at most 3 voices per attempt so an
    // egress 429 window cannot cool the whole roster; a waiting
    // learner still gets the full chain.
    assert.equal(edgeCandidateProbeLimit('prewarm'), 3);
    assert.equal(edgeCandidateProbeLimit('ondemand'), Infinity);
    const server = read('server.ts');
    assert.match(server, /edgeCandidateProbeLimit\(priority\)/);
    assert.match(server, /candidateProbes >= candidateProbeLimit/);
  });

  it('cooldown voices are waited out with jitter, budget-bounded', () => {
    const now = 100_000;
    // 45s cooldown, 11s budget: wait the whole remaining budget.
    assert.equal(planEdgeRetryWaitMs({
      earliestCooldownUntilMs: now + 45_000, nowMs: now,
      remainingBudgetMs: 11_000, attempt: 0, jitterMs: 200,
    }), 11_000);
    // Short cooldown: wait it out plus jitter.
    assert.equal(planEdgeRetryWaitMs({
      earliestCooldownUntilMs: now + 2_000, nowMs: now,
      remainingBudgetMs: 11_000, attempt: 0, jitterMs: 200,
    }), 2_200);
    // No cooldown: spaced backoff, doubling.
    assert.equal(planEdgeRetryWaitMs({
      earliestCooldownUntilMs: 0, nowMs: now, remainingBudgetMs: 11_000, attempt: 0,
    }), 400);
    assert.equal(planEdgeRetryWaitMs({
      earliestCooldownUntilMs: 0, nowMs: now, remainingBudgetMs: 11_000, attempt: 2,
    }), 1_600);
    assert.equal(planEdgeRetryWaitMs({
      earliestCooldownUntilMs: now + 5_000, nowMs: now, remainingBudgetMs: 0, attempt: 0,
    }), 0);
    const registry = new EdgeVoiceCircuitRegistry({ knownUnsupported: [] });
    registry.markRateLimited('en-GB-RyanNeural', 45_000);
    assert.ok(registry.cooldownUntilMs('en-GB-RyanNeural') > Date.now());
    assert.equal(registry.cooldownUntilMs('en-GB-ThomasNeural'), 0);
  });
});

describe('cache upgrade, not lock-in', () => {
  it('degraded TTL 30min everywhere; clean Edge memory TTL 2h', () => {
    assert.equal(PREVIEW_DEGRADED_CLIP_CACHE_TTL_MS, 30 * 60 * 1000);
    assert.equal(previewClipTtlMs('translate-tts-fallback', 7 * 24 * 3600e3), 30 * 60 * 1000);
    assert.equal(DEGRADED_AUDIO_CACHE_TTL_MS, 30 * 60 * 1000);
    assert.equal(NON_PRIMARY_AUDIO_CACHE_TTL_MS, 2 * 60 * 60 * 1000);
    assert.equal(DEGRADED_SECTION_UPGRADE_AFTER_MS, 30 * 60 * 1000);
    assert.equal(TTS_DEGRADED_CACHE_TTL_MS, 30 * 60 * 1000);
    assert.equal(TTS_NON_PRIMARY_CACHE_TTL_MS, 2 * 60 * 60 * 1000);
    assert.equal(ttsCacheTtlMs({ degraded: true, nonPrimary: true }), 30 * 60 * 1000);
    assert.equal(ttsCacheTtlMs({ degraded: false, nonPrimary: true }), 2 * 60 * 60 * 1000);
    const now = Date.now();
    assert.equal(isNonPrimaryCacheEntryFresh('edge-neural', now - 90 * 60_000, now), true);
    assert.equal(isNonPrimaryCacheEntryFresh('translate-tts-fallback', now - 31 * 60_000, now), false);
  });

  it('stale degraded preview revalidates clean-first; fresh serves cache', () => {
    const now = 10_000_000;
    assert.equal(shouldRevalidateDegradedPreview({
      providerUsed: 'translate-tts-fallback', storedAtMs: now - 16 * 60_000,
      nowMs: now, edgeCircuitOpen: false, allowDegraded: true,
    }), true);
    assert.equal(shouldRevalidateDegradedPreview({
      providerUsed: 'translate-tts-fallback', storedAtMs: now - 5 * 60_000,
      nowMs: now, edgeCircuitOpen: false, allowDegraded: true,
    }), false);
    assert.equal(shouldRevalidateDegradedPreview({
      providerUsed: 'translate-tts-fallback', storedAtMs: now - 16 * 60_000,
      nowMs: now, edgeCircuitOpen: true, allowDegraded: true,
    }), false);
    // Clean-only one-liner: always revalidate, never serve degraded.
    assert.equal(shouldRevalidateDegradedPreview({
      providerUsed: 'translate-tts-fallback', storedAtMs: now,
      nowMs: now, edgeCircuitOpen: true, allowDegraded: false,
    }), true);
    assert.equal(shouldRevalidateDegradedPreview({
      providerUsed: 'edge-neural', storedAtMs: 0,
      nowMs: now, edgeCircuitOpen: false, allowDegraded: true,
    }), false);
  });

  it('voice-sample prewarm counts only clean toward ready', () => {
    const counts = countCleanVoiceSamples([
      { providerUsed: 'edge-neural' },
      { providerUsed: 'gemini-neural-tts' },
      { providerUsed: 'translate-tts-fallback', fallbackStatus: 'degraded-translate-fallback' },
      null,
    ]);
    assert.deepEqual(counts, { readyClean: 2, degraded: 1, missing: 1 });
    const server = read('server.ts');
    assert.match(server, /readyClean: 0, degraded: 0/);
    assert.match(server, /countCleanVoiceSamples\(artifacts\)/);
    assert.match(server, /counts\.readyClean >= voiceSamplePrewarmStatus\.total/);
  });

  it('cache namespaces bust legacy robotic clips', () => {
    assert.match(read('src/server/studioVoiceIdentity.ts'), /v35_clean_voice_first/);
    assert.match(read('src/services/ttsClient.ts'), /tts-cache-v14-clean-voice-first/);
    assert.match(read('src/services/ttsClient.ts'), /bandsprint-audio-pack-v9/);
  });
});

describe('dialogue never downgrades clean turns', () => {
  it('plan retries degraded turns on Edge, downgrade target always null', () => {
    const plan = planDialogueProviders(
      ['gemini-neural-tts', 'translate-tts-fallback', 'edge-neural']);
    assert.deepEqual(plan.retryDegradedIndexes, [1]);
    assert.equal(plan.downgradeTarget, null);
    assert.equal(plan.mixed, true);
    assert.equal(plan.hasDegraded, true);
    const routes = read('src/server/routes/ttsRoutes.ts');
    assert.doesNotMatch(routes, /synthesizeTurn\(entry\.line, target\)/);
    assert.doesNotMatch(routes, /Translate unification/);
    assert.match(routes, /planDialogueProviders\(/);
    assert.match(routes, /X-Dialogue-Providers/);
    assert.match(routes, /'mixed'/);
  });
});

describe('listening degraded rescue is delayed', () => {
  it('gate: later pass + cooldown-scale delay only', () => {
    const t0 = 1_000_000;
    assert.equal(shouldRunDegradedRescue({
      priorPasses: 0, firstFailureAtMs: t0, nowMs: t0 + 999_999,
    }), false, 'first pass never rescues');
    assert.equal(shouldRunDegradedRescue({
      priorPasses: 1, firstFailureAtMs: t0, nowMs: t0 + 1_000,
    }), false, 'same cooldown window');
    assert.equal(shouldRunDegradedRescue({
      priorPasses: 1, firstFailureAtMs: t0,
      nowMs: t0 + LISTENING_DEGRADED_RESCUE_DELAY_MS,
    }), true);
    assert.equal(LISTENING_DEGRADED_RESCUE_DELAY_MS, 45_000);
  });

  it('first pass publishes nothing degraded; delayed pass rescues labelled', async () => {
    const plan = {
      setId: 'rescue-delay', setTitle: 'x', section: 1, title: 'S1',
      questionRange: '1-10', speakers: [], spokenChars: 100, estimatedSeconds: 60,
      planHash: 'rescuedelay1', audioUrl: '/x/rescue-delay/1',
      segments: [0, 1].map((i) => ({
        index: i, kind: 'dialogue', speaker: i ? 'B' : 'A',
        speakerId: i ? 'speaker_05' : 'speaker_04',
        gender: i ? 'female' : 'male', text: `line ${i}`, pauseAfterMs: 380,
        deliveryProfile: 'listening_dialogue',
      })),
    } as any;
    const stitch = async (turns: Array<{ buffer: Buffer }>) =>
      Buffer.concat(turns.map((t) => Buffer.concat([t.buffer, Buffer.alloc(3072, 9)])));
    let now = new Date('2026-12-30T00:00:00Z');
    const allowDegradedSeen: boolean[] = [];
    const lib = new ListeningAudioLibrary(tmp('bs-rescue-delay-'),
      async (_t, speakerId, _g, _d, opts) => {
        allowDegradedSeen.push(Boolean(opts?.allowDegraded));
        if (!opts?.allowDegraded) return null; // clean chain down (429)
        return {
          buffer: Buffer.alloc(1024, 3), providerUsed: 'translate-tts-fallback',
          actualVoiceId: `translate:${speakerId}`,
        };
      },
      stitch, [plan],
      { env: {}, log: () => {}, ffmpegVersion: null, sleep: async () => {},
        providerHint: () => 'edge-neural', now: () => now });
    const first = await lib.generate(plan, 'prewarm');
    assert.equal(first, null, 'first-pass 429s leave section pending, never degraded');
    assert.ok(allowDegradedSeen.every((v) => v === false), 'no rescue attempt in first pass');
    assert.equal((await lib.readinessCounts()).degraded, 0);
    // Immediate second pass: still inside the cooldown delay.
    const immediate = await lib.generate(plan, 'prewarm');
    assert.equal(immediate, null);
    // Delayed pass: rescue allowed, labelled degraded.
    now = new Date(now.getTime() + LISTENING_DEGRADED_RESCUE_DELAY_MS + 1_000);
    const rescued = await lib.generate(plan, 'prewarm');
    assert.ok(rescued);
    assert.deepEqual(rescued!.providers, ['translate-tts-fallback']);
    const readiness = await lib.readinessCounts();
    assert.deepEqual(
      [readiness.readyClean, readiness.degraded], [0, 1]);
  });
});

describe('device voice ranking (OPPO Android)', () => {
  const voice = (name: string, lang: string, localService: boolean, isDefault = false) =>
    ({ name, lang, localService, default: isDefault, voiceURI: name }) as SpeechSynthesisVoice;

  it('Google/network/neural beats local default and eSpeak/Pico', () => {
    const google = voice('Google UK English Male', 'en-GB', false);
    const localDefault = voice('English (United Kingdom)', 'en-GB', true, true);
    const espeak = voice('eSpeak English', 'en', true);
    const pico = voice('Pico TTS en-GB', 'en-GB', true);
    assert.ok(deviceVoiceQualityScore(google) > deviceVoiceQualityScore(localDefault));
    assert.ok(deviceVoiceQualityScore(localDefault) > deviceVoiceQualityScore(espeak));
    const ranked = sortDeviceVoicesByQuality([espeak, localDefault, pico, google]);
    assert.equal(ranked[0].name, 'Google UK English Male');
    assert.deepEqual(new Set(ranked.slice(-2).map((v) => v.name)),
      new Set(['eSpeak English', 'Pico TTS en-GB']));
  });

  it('accent locale matches with fallback chain; gender truth holds', () => {
    const voices = [
      voice('Google US English', 'en-US', false),
      voice('Google UK English Female', 'en-GB', false),
      voice('eSpeak English', 'en', true),
    ];
    const femaleGb = selectDeviceVoiceForPersona('voice_v2_gb_f', 'female', 'en-GB', voices);
    assert.equal(femaleGb.voice?.name, 'Google UK English Female');
  });

  it('waits for voiceschanged when only the local default is listed', async () => {
    const localDefault = voice('English (United Kingdom)', 'en-GB', true, true);
    const google = voice('Google UK English Male', 'en-GB', false);
    assert.equal(deviceVoiceListNeedsWait([localDefault]), true);
    assert.equal(deviceVoiceListNeedsWait([localDefault, google]), false);
    let list = [localDefault];
    const listeners = new Set<() => void>();
    const synth = {
      getVoices: () => list,
      addEventListener: (_t: string, fn: () => void) => { listeners.add(fn); },
      removeEventListener: (_t: string, fn: () => void) => { listeners.delete(fn); },
    };
    const waiting = waitForDeviceVoices(2_000, synth);
    setTimeout(() => {
      list = [localDefault, google];
      listeners.forEach((fn) => fn());
    }, 30);
    const voices = await waiting;
    assert.equal(voices.length, 2);
    // Already-good list returns immediately.
    assert.equal((await waitForDeviceVoices(2_000, synth)).length, 2);
  });

  it('pitch/rate stay in the natural band, pairs distinct per persona', () => {
    for (const gender of ['male', 'female'] as const) {
      const pairs = new Set<string>();
      for (let i = 0; i < 8; i++) {
        const p = devicePersonaProsody(`persona_${gender}_${i}`, gender);
        if (gender === 'male') assert.ok(p.pitch >= 0.92 && p.pitch <= 0.98, `male pitch ${p.pitch}`);
        else assert.ok(p.pitch >= 1.0 && p.pitch <= 1.06, `female pitch ${p.pitch}`);
        assert.ok(p.rate >= 0.96 && p.rate <= 1.02, `rate ${p.rate}`);
        pairs.add(`${p.pitch}/${p.rate}`);
      }
      assert.ok(pairs.size >= 6, `${gender} distinct pairs ${pairs.size}`);
    }
    // Explicit pitch clamps into the gender band too.
    assert.equal(deviceFallbackProsody({ gender: 'male', pitch: 0.7 }).pitch, 0.92);
    assert.equal(deviceFallbackProsody({ gender: 'female', pitch: 1.4 }).pitch, 1.06);
  });
});

describe('dialogue route: mixed serve, clean turns untouched', () => {
  it('one degraded turn never re-synthesizes clean turns on Translate', async () => {
    const express = (await import('express')).default;
    const { createTtsRouter } = await import('../routes/ttsRoutes.ts');
    const { resetQuotaCountersForTests } = await import('../quota.ts');
    resetQuotaCountersForTests();
    const calls: Array<{ text: string; forceProvider?: string; allowDegraded?: boolean }> = [];
    const artifact = (providerUsed: string, speakerId: string) => ({
      buffer: Buffer.alloc(2048, 3), mimeType: 'audio/mpeg', cacheHash: 'abcdef0123456789',
      character: { id: speakerId, name: 'Test', gender: 'female', accent: 'British', edgeVoice: 'en-GB-SoniaNeural' },
      providerUsed, actualVoiceId: `${providerUsed}:${speakerId}`,
      fallbackStatus: providerUsed === 'translate-tts-fallback'
        ? 'degraded-translate-fallback' : 'primary',
      failureCategory: 'none', deliveryProfile: 'listening_dialogue', cacheStatus: 'MISS',
      audioSha256: 'x'.repeat(64), estimatedDurationMs: 1000,
    });
    const app = express();
    app.use(express.json());
    app.use('/api/tts', createTtsRouter({
      enforceTtsGuard: () => true,
      getOrGenerateAudio: async (text: string, speakerId: any, _sp: any, _g: any, ctx: any) => {
        calls.push({ text, forceProvider: ctx?.forceProvider, allowDegraded: ctx?.allowDegraded });
        if (ctx?.forceProvider === 'gemini-neural-tts') return null; // upgrade fails
        if (ctx?.forceProvider === 'edge-neural') return null; // degraded retry fails
        return text.includes('DEGRADED')
          ? artifact('translate-tts-fallback', speakerId)
          : artifact('gemini-neural-tts', speakerId);
      },
      getCharacterGeminiVoiceName: () => 'Aoede',
      extractAuthUser: () => ({ user: { id: 'dlg-user' }, session: {} }) as any,
      checkRateLimit: () => true,
      ttsRateLimitMap: new Map(),
      ttsMaxDialogueTurns: 40,
      ttsMaxDialogueChars: 20000,
      studioMasteringVersion: 'test-mastering',
      audioMemoryCache: new Map(),
      setAudioMemoryCache: () => {},
      deleteAudioMemoryCache: () => {},
      cacheDir: tmp('bs-dlg-mixed-'),
      stitchDialogueMp3Segments: async () => Buffer.alloc(4096, 4),
      ieltsCharacters: {},
    } as any));
    const server = await new Promise<any>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/tts/dialogue`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          dialogue: [
            { speakerId: 'speaker_04', gender: 'male', text: 'Clean turn one.' },
            { speakerId: 'speaker_05', gender: 'female', text: 'DEGRADED turn two.' },
          ],
        }),
      });
      assert.equal(res.status, 200);
      await res.arrayBuffer();
      assert.equal(res.headers.get('x-audio-provider'), 'mixed');
      assert.match(res.headers.get('x-dialogue-providers') || '', /gemini-neural-tts/);
      assert.match(res.headers.get('x-dialogue-providers') || '', /translate-tts-fallback/);
      assert.equal(res.headers.get('x-provider-consistent'), 'false');
      assert.equal(res.headers.get('x-fallback-status'), 'degraded-translate-fallback');
      // Clean turn was never forced onto Translate to unify.
      assert.ok(!calls.some((c) => c.forceProvider === 'translate-tts-fallback'),
        `no downgrade calls: ${JSON.stringify(calls)}`);
      // Every synthesis refused degraded by default.
      assert.ok(calls.every((c) => c.allowDegraded === false));
      // Degraded turn was retried on Edge.
      assert.ok(calls.some((c) => c.text.includes('DEGRADED') && c.forceProvider === 'edge-neural'));
    } finally {
      resetQuotaCountersForTests();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
