/**
 * VOICE WAVE4 — mic/STT, live WS, offline honesty, polish queue.
 * Synthetic only: OPPO ear/mic, iOS Safari and live Gemini are NOT TESTED.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => store.set(k, String(v)),
  removeItem: (k: string) => store.delete(k),
  clear: () => store.clear(),
};
(globalThis as any).window = {
  localStorage: (globalThis as any).localStorage,
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
};

const mic = await import('../../utils/micCapture');
const livePcm = await import('../../utils/livePcmAudio');
const tts = await import('../../services/ttsClient');
const barnaby = await import('../../utils/barnabyAgent');
const vocabStore = await import('../../utils/vocabProgressStore');
const official = await import('../../utils/officialAudioStore');
const { zeroRepetitionEngine } = await import('../../services/ZeroRepetitionEngine');
const smart = await import('../ai/geminiSmartServices');
const { transcriptTokens, transcriptSimilarity } = await import(
  '../../utils/speakingAudioEvidence'
);

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('mic/STT accumulation and restart guard', () => {
  it('transcript survives a Chrome restart without wipe or duplication', () => {
    const acc = new mic.TranscriptAccumulator();
    let out = acc.ingest([
      { isFinal: true, transcript: 'I live in Dhaka' },
      { isFinal: false, transcript: 'and I' },
    ]);
    assert.equal(out.fullText, 'I live in Dhaka and I');
    acc.commitSession();
    // Restarted session: fresh result list.
    out = acc.ingest([{ isFinal: true, transcript: 'study every day' }]);
    assert.equal(out.fullText, 'I live in Dhaka study every day');
    // Re-delivered final at same index does not double.
    out = acc.ingest([{ isFinal: true, transcript: 'study every day' }]);
    assert.equal(out.fullText, 'I live in Dhaka study every day');
  });

  it('restart backoff is exponential, capped and bounded', () => {
    assert.equal(mic.recognitionRestartDelayMs(0), 250);
    assert.equal(mic.recognitionRestartDelayMs(1), 500);
    assert.equal(mic.recognitionRestartDelayMs(10), 4000);
    const guard = new mic.RecognitionRestartGuard();
    let exhausted = 0;
    for (let i = 0; i < mic.MAX_RECOGNITION_RESTARTS; i++) {
      assert.equal(guard.scheduleRestart(() => {}), true);
      guard.cancelPending();
    }
    assert.equal(guard.scheduleRestart(() => {}, () => { exhausted += 1; }), false);
    assert.equal(exhausted, 1);
    guard.noteResult();
    assert.equal(guard.restartAttempts, 0);
    guard.markFatal();
    assert.equal(guard.scheduleRestart(() => {}), false);
  });

  it('AEC constraints everywhere; no bare audio:true mic capture remains', () => {
    assert.deepEqual(mic.MIC_AUDIO_CONSTRAINTS, {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    });
    const files = [
      'src/components/VoiceExaminer.tsx',
      'src/components/cdielts/CDIELTSSpeakingSuite.tsx',
      'src/components/speaking/SpeakingPracticeMode.tsx',
      'src/components/speaking/SpeakingExamMockMode.tsx',
      'src/services/SpeechRecognitionService.ts',
      'src/utils/speakingRecorder.ts',
    ];
    for (const f of files) {
      assert.doesNotMatch(read(f), /getUserMedia\(\{ audio: true \}\)/, f);
    }
  });

  it('bn-BD/Banglish STT toggle persists; exam rooms stay en-GB', () => {
    store.clear();
    assert.equal(mic.loadSttLanguage(), 'en-GB');
    assert.equal(mic.saveSttLanguage('bn-BD'), 'bn-BD');
    assert.equal(mic.loadSttLanguage(), 'bn-BD');
    assert.match(read('src/components/VoiceExaminer.tsx'), /stt-language-toggle/);
    assert.match(read('src/components/speaking/SpeakingPracticeMode.tsx'), /stt-language-toggle/);
    assert.match(read('src/components/cdielts/CDIELTSSpeakingSuite.tsx'), /rec\.lang = 'en-GB'/);
  });

  it('Bangla is not stripped from mixed text', () => {
    const tokens = mic.tokenizeMixedText('আমি Dhaka-তে থাকি, I study English');
    assert.ok(tokens.includes('আমি'));
    assert.ok(tokens.includes('ঢাকা') || tokens.some((t) => /[\u0980-\u09FF]/.test(t)));
    assert.ok(mic.countMixedWords('আমি ভালো আছি today') >= 4);
    assert.ok(transcriptTokens('আমি school যাই').length >= 3);
    assert.ok(transcriptSimilarity('আমি school যাই', 'আমি school যাই') > 0.9);
  });

  it('honest acoustic proxy: no floor, silence reads zero', () => {
    assert.equal(mic.expressivenessProxyScore(0), 0);
    assert.equal(mic.expressivenessProxyScore(null), null);
    assert.ok((mic.expressivenessProxyScore(2) ?? 99) < 10);
    assert.equal(mic.micLevelFromRms(0), 0);
    assert.doesNotMatch(read('src/services/SpeechRecognitionService.ts'), /Math\.max\(42/);
    assert.doesNotMatch(read('src/utils/speakingAudioAnalyzer.ts'), /Math\.max\(25/);
    assert.match(read('src/utils/speakingAudioAnalyzer.ts'), /pitchHz: 0/);
    // No fake fixed mic meter in CD suite.
    assert.doesNotMatch(
      read('src/components/cdielts/CDIELTSSpeakingSuite.tsx'),
      /candidateVolumeRms=\{isRecording \? (50|60)/
    );
  });

  it('beeps are not recorded and repeat is disabled while recording', () => {
    const ve = read('src/components/VoiceExaminer.tsx');
    assert.match(ve, /Cue beep BEFORE the recorder/);
    assert.match(ve, /disabled=\{isExaminerSpeaking \|\| isRecording\}/);
    assert.match(read('src/components/cdielts/CDIELTSSpeakingSuite.tsx'),
      /disabled=\{isExaminerSpeaking \|\| isRecording \|\| !canRepeatCurrentQuestion\}/);
    assert.match(read('src/components/speaking/SpeakingExamMockMode.tsx'),
      /disabled=\{isExaminerSpeaking \|\| isRecording \|\| !canRepeatCurrentQuestion\}/);
  });

  it('silent signal is rejected from measured frames', () => {
    assert.equal(mic.assessMicSignal([0, 0.001, 0.002]).usable, false);
    assert.equal(mic.assessMicSignal([0.05, 0.08, 0.06, 0.07]).usable, true);
    assert.match(read('src/components/cdielts/PreExamHardwareCheck.tsx'), /assessMicSignal/);
    assert.match(read('src/components/cdielts/PreExamHardwareCheck.tsx'), /RAW microphone signal/);
  });
});

describe('live WS client and server guards', () => {
  it('PCM base64 validation and robustness', () => {
    assert.equal(livePcm.isValidPcmBase64('AAAA'), true);
    assert.equal(livePcm.isValidPcmBase64('!!!not-base64!!!'), false);
    assert.equal(livePcm.base64ToPcmFloat32('!!!').length, 0);
    const samples = livePcm.base64ToPcmFloat32(livePcm.float32ToPcm16Base64(new Float32Array([0, 0.5, -0.5, NaN])));
    assert.equal(samples.length, 4);
    assert.ok(Number.isFinite(samples[3]));
    // Upsample 8k -> 16k doubles length instead of mislabelling rate.
    const up = livePcm.float32ToPcm16Base64(new Float32Array(80).fill(0.1), 8000);
    assert.equal(livePcm.base64ToPcmFloat32(up).length, 160);
  });

  it('server PCM frame validation and frame quota', () => {
    assert.equal(smart.isValidPcm16Base64Frame('AAAAAA=='), true);
    assert.equal(smart.isValidPcm16Base64Frame('AAAA'), false); // 3 bytes, not PCM16-aligned
    assert.equal(smart.isValidPcm16Base64Frame('!!!'), false);
    assert.equal(smart.isValidPcm16Base64Frame('A'), false);
    const quota = new smart.LiveFrameQuota();
    for (let i = 0; i < smart.WS_MAX_AUDIO_FRAMES_PER_SEC; i++) {
      assert.equal(quota.allowAudio(100, 1000), true);
    }
    assert.equal(quota.allowAudio(100, 1000), false);
    assert.equal(quota.allowAudio(100, 2500), true);
  });

  it('auth before mic, generation guards, backpressure, echo guard in panels', () => {
    for (const f of [
      'src/components/ai/LiveVoiceConversationPanel.tsx',
      'src/components/ai/LiveTranslationPanel.tsx',
    ]) {
      const src = read(f);
      assert.match(src, /Auth before mic/, f);
      assert.match(src, /readyPromise/, f);
      assert.match(src, /generationRef/, f);
      assert.match(src, /bufferedAmount < 262_144/, f);
    }
    assert.match(read('src/components/ai/LiveTranslationPanel.tsx'), /Echo guard/);
    const server = read('src/server/ai/geminiSmartServices.ts');
    assert.match(server, /WS_HEARTBEAT_MS/);
    assert.match(server, /WS_IDLE_TIMEOUT_MS/);
    assert.match(server, /WS_MAX_PENDING_FRAMES/);
    assert.match(server, /bufferedAmount/);
  });

  it('hub recorders are capped and released on unmount', () => {
    const hub = read('src/components/ai/GeminiLiveAndTranscribeHub.tsx');
    assert.match(hub, /3 \* 60_000/);
    assert.match(hub, /5 \* 60_000/);
    assert.match(hub, /recorderGenerationRef/);
  });
});

describe('offline honesty and official audio', () => {
  it('one shared cache name across pack writer and playback reader', () => {
    assert.equal(tts.OFFLINE_AUDIO_CACHE_NAME, 'bandsprint-audio-pack-v4');
    assert.match(read('src/services/offlinePackService.ts'), /OFFLINE_AUDIO_CACHE_NAME/);
    assert.doesNotMatch(read('src/services/offlinePackService.ts'),
      /const AUDIO_CACHE_NAME = 'bandsprint-offline-study/);
    assert.match(read('src/utils/banglaSpeech.ts'), /OFFLINE_AUDIO_CACHE_NAME/);
  });

  it('readable clip check rejects missing/stale/degraded/tiny', async () => {
    const fresh = new Response(new Uint8Array(1024), {
      headers: {
        [tts.OFFLINE_AUDIO_CACHED_AT_HEADER]: String(Date.now()),
        [tts.OFFLINE_AUDIO_PROVIDER_HEADER]: 'gemini-neural-tts',
      },
    });
    assert.equal(await tts.isReadableCachedAudioClip(fresh), true);
    // Non-primary (Edge fallback) clips are never readable from persistent cache.
    const edgeClip = new Response(new Uint8Array(1024), {
      headers: {
        [tts.OFFLINE_AUDIO_CACHED_AT_HEADER]: String(Date.now()),
        [tts.OFFLINE_AUDIO_PROVIDER_HEADER]: 'edge-neural',
      },
    });
    assert.equal(await tts.isReadableCachedAudioClip(edgeClip), false);
    assert.equal(await tts.isReadableCachedAudioClip(null), false);
    const tiny = new Response(new Uint8Array(10), {
      headers: { [tts.OFFLINE_AUDIO_CACHED_AT_HEADER]: String(Date.now()) },
    });
    assert.equal(await tts.isReadableCachedAudioClip(tiny), false);
    const stale = new Response(new Uint8Array(1024), {
      headers: {
        [tts.OFFLINE_AUDIO_CACHED_AT_HEADER]: String(Date.now() - 8 * 24 * 3600_000),
      },
    });
    assert.equal(await tts.isReadableCachedAudioClip(stale), false);
    assert.match(read('src/services/offlinePackService.ts'), /isReady: readableClips >= total/);
    assert.match(read('src/services/offlinePackService.ts'), /isReady: cachedClips >= total/);
  });

  it('official audio clear unregisters and labels user file honestly', () => {
    const entry = official.setOfficialAudioUrl(
      'wave4-key',
      'https://example.com/paper1.mp3'
    );
    assert.ok(entry);
    assert.ok(official.getOfficialAudio('wave4-key'));
    official.clearOfficialAudio('wave4-key');
    assert.equal(official.getOfficialAudio('wave4-key'), null);
    assert.equal(zeroRepetitionEngine.getAuthorizedOfficialAudio('wave4-key'), undefined);
    const src = read('src/utils/officialAudioStore.ts');
    assert.match(src, /not verified as official/);
    assert.doesNotMatch(src, /Licensed Recording/);
  });
});

describe('polish queue', () => {
  const grounding = {
    overallBand: 6.5,
    targetBand: 7.5,
    skillBands: { listening: 7.0, reading: 5.5, writing: 6.5, speaking: 5.5 },
    hasBaseline: true,
    streakDays: 3,
    activeToday: true,
    todayMinutes: 20,
    weeklyXp: 100,
    activeDaysLast30: 5,
    mistakesDue: 1,
    mistakesUnmastered: 4,
    vocabMastered: 25,
    vocabMasteredDeck: 5,
    vocabMasteredDaily: 20,
    vocabSaved: 2,
    daysUntilExam: 30,
    completedFullMocks: 1,
    route: '/',
  } as any;

  it('Barnaby states overall/target and tied weakest Reading+Speaking', () => {
    assert.deepEqual(barnaby.deriveWeakestSkills(grounding.skillBands), ['reading', 'speaking']);
    assert.match(barnaby.weakestSkillsLabel(grounding) || '', /Reading and Speaking \(tied weakest at Band 5\.5\)/);
    assert.equal(barnaby.overallTargetLabel(grounding), 'overall Band 6.5, target Band 7.5');
    const reply = barnaby.answerAsBarnaby({
      message: 'What is my weakest skill?',
      grounding,
    } as any);
    assert.match(reply.text, /overall Band 6\.5, target Band 7\.5/);
    assert.match(reply.text, /Reading and Speaking/);
    assert.match(reply.text, /tied/);
  });

  it('vocab count matches Daily 20 with breakdown; no invented saved words', () => {
    const reply = barnaby.answerAsBarnaby({
      message: 'How many words have I mastered?',
      grounding,
    } as any);
    assert.match(reply.text, /mastered 25 words \(5 in the vocabulary deck \+ 20 in Daily Sprint/);
    const clean = vocabStore.sanitizeVocabProgress(null);
    assert.deepEqual(clean.savedVocabIds, []);
    assert.match(read('src/components/BarnabyTutorDrawer.tsx'), /deriveVocabMastered/);
  });

  it('due queue scopes are labelled separately, never summed', () => {
    const daily = read('src/components/pages/DailySprintPage.tsx');
    assert.match(daily, /SR \$\{dueQueueItems\.length\} due · Rescue \$\{rescueQueueDueCount\} due/);
    assert.doesNotMatch(daily, /totalDueReviewCount/);
    assert.match(read('src/components/daily/MistakeRescueSession.tsx'), /Rescue scope only/);
    assert.match(read('src/components/MistakeVault.tsx'), /Vault Due Now/);
    assert.match(read('src/components/daily/QuickSmartDrillModal.tsx'), /not a due count/);
  });

  it('Daily Balanced Band 8.0 is labelled stretch above a 7.5 target', () => {
    assert.match(read('src/components/daily/PomodoroDailySprintHub.tsx'),
      /stretch above your \$\{user\.progress\.targetBand\.toFixed\(1\)\} target/);
    assert.match(read('src/components/daily/SmartSprintIntelligenceOverlay.tsx'),
      /stretch if your target is below 8\.0/);
  });
});
