/**
 * VOICE WAVE3 — settings/playback contracts.
 * Single voice preference + legacy migration, playback arbiter,
 * POST synthesis (no utterance text in GET URL), 401 prompt/no-retry,
 * degraded/TTL cache rules, Barnaby long-reply safety timer.
 */
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// --- browser shims (must exist before service imports run) ---
const store = new Map<string, string>();
const dispatched: Array<{ type: string; detail: any }> = [];
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => store.set(k, String(v)),
  removeItem: (k: string) => store.delete(k),
  clear: () => store.clear()
};
(globalThis as any).window = {
  localStorage: (globalThis as any).localStorage,
  dispatchEvent: (ev: any) => {
    dispatched.push({ type: ev.type, detail: ev.detail });
    return true;
  },
  addEventListener: () => {},
  removeEventListener: () => {}
};
(globalThis as any).CustomEvent = class CustomEvent {
  type: string;
  detail: any;
  constructor(type: string, opts?: { detail?: any }) {
    this.type = type;
    this.detail = opts?.detail;
  }
};

const voiceConfig = await import('../../config/voiceConfig');
const arbiter = await import('../../services/playbackArbiter');
const tts = await import('../../services/ttsClient');
const { audioService } = await import('../../services/audioService');
const bangla = await import('../../utils/banglaSpeech');
const { barnabySafetyTimeoutMs } = await import('../../hooks/useBarnabyLipSync');
const { completionWatchdogMs } = await import('../../services/IELTSAudioEngine');

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

function audioResponse(headers: Record<string, string> = {}): Response {
  return new Response(new Uint8Array(1024).fill(7), {
    status: 200,
    headers: {
      'Content-Type': 'audio/mpeg',
      'x-actual-voice': 'en-GB-RyanNeural',
      'x-audio-provider': 'edge-neural',
      'x-fallback-status': 'primary',
      ...headers
    }
  });
}

beforeEach(() => {
  store.clear();
  dispatched.length = 0;
  arbiter.resetPlaybackArbiterForTesting();
  tts.resetTtsAuthPromptForTesting();
  audioService.clearAudioCache();
  audioService.setFetchForTesting(null);
});

describe('VOICE WAVE3 single preference + legacy migration', () => {
  it('examiner legacy gender wins; canonical record + mirrors written', () => {
    store.set('ielts_selected_examiner_gender_v1', 'female');
    store.set('ielts_sprint_preferred_voice_gender_v2', 'male');
    store.set('bandsprint_bangla_voice_gender_v2', 'male');
    store.set('ielts_sprint_preferred_accent_v2', 'Australian');
    store.set('ielts_speaking_british_regional_accent_v1', 'scottish');
    const pref = voiceConfig.getVoicePreference();
    assert.equal(pref.gender, 'female');
    assert.equal(pref.accent, 'Australian');
    assert.equal(pref.regionalAccent, 'scottish');
    assert.ok(store.has(voiceConfig.VOICE_PREFERENCE_STORAGE_KEY));
    assert.equal(store.get('bandsprint_bangla_voice_gender_v2'), 'female');
    assert.equal(store.get('bandsprint_listening_accent_v1'), 'au');
    assert.equal(voiceConfig.getPreferredVoiceGender(), 'female');
  });

  it('Bangla-only legacy migrates; Bangla toggle is the global switch', () => {
    store.set('bandsprint_bangla_voice_gender', 'female');
    assert.equal(voiceConfig.getPreferredVoiceGender(), 'female');
    bangla.setPreferredBanglaVoiceGender('male');
    assert.equal(voiceConfig.getPreferredVoiceGender(), 'male');
    assert.equal(bangla.getPreferredBanglaVoiceGender(), 'male');
    voiceConfig.setPreferredVoiceGender('female');
    assert.equal(bangla.getPreferredBanglaVoiceGender(), 'female');
    assert.equal(store.get('ielts_selected_examiner_gender_v1'), 'female');
  });

  it('listening-accent legacy migrates; studio speaker gender-validated', () => {
    store.set('bandsprint_listening_accent_v1', 'us');
    store.set('ielts_selected_examiner_gender_v1', 'male');
    store.set('ielts_sprint_preferred_studio_speaker_v1', 'speaker_05'); // female persona
    const pref = voiceConfig.getVoicePreference();
    assert.equal(pref.accent, 'American');
    const persona = voiceConfig.PROFESSIONAL_STUDIO_VOICES.find(
      (v) => v.speakerId === pref.studioSpeakerId
    );
    assert.equal(persona?.gender, 'male');
  });
});

describe('VOICE WAVE3 playback arbiter', () => {
  it('Barnaby cannot acquire or stop exam audio; examiner stops Barnaby', () => {
    let examStopped = false;
    const exam = arbiter.acquirePlayback('exam', () => { examStopped = true; });
    assert.ok(exam);
    assert.equal(arbiter.acquirePlayback('barnaby', () => {}), null);
    assert.equal(arbiter.stopPlaybackOwner('barnaby'), false);
    assert.equal(examStopped, false);
    assert.equal(arbiter.getActivePlaybackOwner(), 'exam');
    exam!.release();

    let barnabyStopped = false;
    const barnaby = arbiter.acquirePlayback('barnaby', () => { barnabyStopped = true; });
    assert.ok(barnaby);
    const examiner = arbiter.acquirePlayback('examiner', () => {});
    assert.ok(examiner);
    assert.equal(barnabyStopped, true);
    assert.equal(arbiter.getActivePlaybackOwner(), 'examiner');
    // Stale lease cannot release the newer owner.
    barnaby!.release();
    assert.equal(arbiter.getActivePlaybackOwner(), 'examiner');
    examiner!.release();
    assert.equal(arbiter.getActivePlaybackOwner(), null);
  });

  it('overlap prevented: latest non-exam owner preempts previous', () => {
    let practiceStopped = false;
    arbiter.acquirePlayback('practice', () => { practiceStopped = true; });
    const device = arbiter.acquirePlayback('device', () => {});
    assert.equal(practiceStopped, true);
    assert.equal(arbiter.getActivePlaybackOwner(), 'device');
    device!.release();
  });
});

describe('VOICE WAVE3 POST synthesis client', () => {
  it('text travels in POST body, never the URL; cache key has no text', async () => {
    let seenUrl = '';
    let seenInit: any = null;
    const fetchImpl = (async (url: any, init: any) => {
      seenUrl = String(url);
      seenInit = init;
      return audioResponse();
    }) as typeof fetch;
    const request = {
      text: 'A secret utterance about housing.',
      speakerId: 'speaker_04',
      gender: 'male' as const
    };
    const result = await tts.fetchTtsAudio(request, { fetchImpl });
    assert.equal(seenUrl, '/api/tts');
    assert.ok(!seenUrl.includes('secret'));
    assert.equal(seenInit.method, 'POST');
    assert.equal(JSON.parse(seenInit.body).text, request.text);
    assert.equal(result.degraded, false);
    const key = tts.buildTtsCacheKey(request);
    assert.ok(!key.includes('secret') && !key.includes('housing'));
    assert.ok(!tts.buildTtsPersistentCacheUrl(request).includes('secret'));
  });

  it('401 throws typed error with exactly one fetch (no retry)', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response(JSON.stringify({ error: 'Sign in required' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' }
      });
    }) as typeof fetch;
    await assert.rejects(
      tts.fetchTtsAudio(
        { text: 'Hello there.', speakerId: 'speaker_04', gender: 'male' },
        { fetchImpl }
      ),
      (err: any) => tts.isTtsAuthRequiredError(err)
    );
    assert.equal(calls, 1);
  });

  it('synthesis timeout aborts a hung request', async () => {
    const fetchImpl = ((_url: any, init: any) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () =>
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        );
      })) as typeof fetch;
    await assert.rejects(
      tts.fetchTtsAudio(
        { text: 'Hung synthesis.', speakerId: 'speaker_04', gender: 'male' },
        { fetchImpl, timeoutMs: 30 }
      ),
      (err: any) => err instanceof tts.TtsSynthesisTimeoutError
    );
  });

  it('degraded detection + TTL: degraded 30m, normal 120m', () => {
    const now = 1_000_000_000;
    assert.equal(tts.isTtsCacheEntryFresh(now - 29 * 60_000, true, now), true);
    assert.equal(tts.isTtsCacheEntryFresh(now - 31 * 60_000, true, now), false);
    assert.equal(tts.isTtsCacheEntryFresh(now - 119 * 60_000, false, now), true);
    assert.equal(tts.isTtsCacheEntryFresh(now - 121 * 60_000, false, now), false);
    assert.equal(
      tts.isDegradedTtsHeaders(new Headers({ 'x-audio-provider': 'translate-tts-fallback' })),
      true
    );
  });

  it('sign-in prompt deduped', () => {
    tts.promptSignInForTts('practice');
    tts.promptSignInForTts('practice');
    const events = dispatched.filter((d) => d.type === tts.TTS_AUTH_REQUIRED_EVENT);
    assert.equal(events.length, 1);
    assert.match(events[0].detail.message, /Studio voices need a signed-in session/);
  });
});

describe('VOICE WAVE3 audioService 401 / Barnaby gender', () => {
  it('401 returns authRequired once, prompts, no second fetch', async () => {
    let calls = 0;
    audioService.setFetchForTesting((async () => {
      calls += 1;
      return new Response(JSON.stringify({ error: 'Sign in required' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' }
      });
    }) as typeof fetch);
    const req = audioService.buildTtsRequest('Signed out prompt.', 'speaker_04', 'male');
    const res = await audioService.fetchAudioWithTelemetry(req, 'British English', {
      owner: 'practice'
    });
    assert.equal(res.authRequired, true);
    assert.equal(res.audioSrc, '');
    assert.match(res.voiceLabel, /Studio voices need a signed-in session/);
    assert.equal(calls, 1);
    assert.equal(
      dispatched.filter((d) => d.type === tts.TTS_AUTH_REQUIRED_EVENT).length,
      1
    );
  });

  it('Barnaby request gender locked male even if caller passes female', () => {
    const req = audioService.buildTtsRequest(
      'Hello, I am Barnaby.',
      'speaker_barnaby',
      'female'
    );
    assert.equal(req.gender, 'male');
    assert.equal(voiceConfig.BARNABY_VOICE_PROFILE.gender, 'male');
  });
});

describe('VOICE WAVE3 long-reply safety timers', () => {
  it('Barnaby long reply not cut at 22s', () => {
    const longText = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
    assert.ok(barnabySafetyTimeoutMs(longText) > 22_000);
    assert.ok(barnabySafetyTimeoutMs('short reply', 45) >= 45_000);
    assert.ok(barnabySafetyTimeoutMs('hi') >= 15_000);
  });

  it('engine completion watchdog scales with text', () => {
    const longText = Array.from({ length: 180 }, () => 'word').join(' ');
    assert.ok(completionWatchdogMs(longText, 15_000) > 60_000);
    assert.equal(completionWatchdogMs(longText, 0), 0);
  });
});

describe('VOICE WAVE3 static contracts', () => {
  it('no client GET stream URL construction outside server/tests', () => {
    const clientFiles = [
      'src/services/audioService.ts',
      'src/services/offlinePackService.ts',
      'src/utils/banglaSpeech.ts',
      'src/utils/multiSpeakerAudio.ts',
      'src/hooks/useBarnabyLipSync.ts'
    ];
    for (const rel of clientFiles) {
      const src = read(rel);
      assert.doesNotMatch(src, /buildStreamUrl|tts\/stream\?/, rel);
    }
  });

  it('SW excludes TTS from cache; degraded server headers no-store', () => {
    const vite = read('vite.config.ts');
    assert.doesNotMatch(vite, /tts-audio-stream/);
    assert.match(vite, /handler: 'NetworkOnly'/);
    const routes = read('src/server/routes/ttsRoutes.ts');
    assert.match(routes, /private, no-store/);
    assert.match(routes, /no-store, no-cache, must-revalidate/);
    assert.doesNotMatch(routes, /public, max-age=86400/);
  });

  it('persistent caches check non-primary + TTL; settings surfaces not hardcoded', () => {
    for (const rel of ['src/utils/banglaSpeech.ts', 'src/services/offlinePackService.ts']) {
      const src = read(rel);
      // Cached-at header/TTL are single-sourced in ttsClient (WAVE4 cache fix).
      assert.match(src, /OFFLINE_AUDIO_CACHED_AT_HEADER|x-bandsprint-cached-at/, rel);
      assert.match(src, /nonPrimary|isNonPrimary/, rel);
      assert.match(src, /PERSISTENT_AUDIO_TTL_MS|isReadableCachedAudioClip/, rel);
    }
    assert.match(read('src/services/ttsClient.ts'), /x-bandsprint-cached-at/);
    for (const rel of [
      'src/components/daily/DailySprintChallengeModal.tsx',
      'src/components/ai/GeminiLiveAndTranscribeHub.tsx',
      'src/components/pages/AIToolsPage.tsx',
      'src/components/cdielts/PreExamHardwareCheck.tsx'
    ]) {
      assert.doesNotMatch(read(rel), /speakerId: 'speaker_0[45]'/, rel);
    }
    assert.doesNotMatch(read('src/hooks/useBarnabyLipSync.ts'), /22000/);
    assert.match(read('src/App.tsx'), /TTS_AUTH_REQUIRED_EVENT/);
  });
});
