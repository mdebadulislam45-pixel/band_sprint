/**
 * VOICE/CONTENT wave (2026-12-24): provider-truth unification, non-primary
 * short-TTL cache, partial-audio fail, MCQ shuffle on CD/LiveMock/grammar/
 * daily, fabricated collocations removed, dead premium claims removed,
 * honest Band 9 target labels. Acoustic quality NOT TESTED.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  buildVoiceDisclosure,
  disclosureForProvider,
  isNonPrimaryCacheEntryFresh,
  normalizeVoiceFallbackStatus,
  NON_PRIMARY_AUDIO_CACHE_TTL_MS,
} from '../../config/voiceTruth.ts';
import { getStudioVoiceDisclosure, PROFESSIONAL_STUDIO_VOICES } from '../../config/voiceConfig.ts';
import { formatAudioVoiceLabel, IELTS_SPEAKERS } from '../../services/audioService.ts';
import {
  isNonPrimaryTtsHeaders,
  isReadableCachedAudioClip,
  OFFLINE_AUDIO_CACHE_NAME,
  OFFLINE_AUDIO_CACHED_AT_HEADER,
  OFFLINE_AUDIO_PROVIDER_HEADER,
  ttsCacheTtlMs,
  TTS_NON_PRIMARY_CACHE_TTL_MS,
} from '../../services/ttsClient.ts';
import { shuffleOptionsWithKeys } from '../../utils/optionShuffle.ts';
import { createTtsRouter, type TtsAudioArtifact } from '../routes/ttsRoutes.ts';
import { IELTS_CHARACTERS } from '../../../server.ts';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('provider truth: one disclosure, per provider', () => {
  it('Scottish: Gemini accent-directed, Edge fallback Irish approximation', () => {
    const d = IELTS_CHARACTERS['speaker_uk_scottish_m'].voiceDisclosure!;
    assert.match(d.geminiSummary, /Gemini studio voice \(primary\): Algenib, accent-directed toward Scottish/);
    assert.doesNotMatch(d.geminiSummary, /Irish en-IE|approximation/);
    assert.match(d.edgeSummary, /Edge locale voice \(fallback\): en-IE-ConnorNeural/);
    assert.match(d.edgeSummary, /Edge fallback accent approximation.*not a Scottish voice/);
    assert.equal(disclosureForProvider(d, 'gemini-neural-tts'), d.geminiSummary);
    assert.equal(disclosureForProvider(d, 'edge-neural'), d.edgeSummary);
    // One summary contains both, labelled.
    assert.ok(d.summary.includes(d.geminiSummary) && d.summary.includes(d.edgeSummary));
  });

  it('elder: Gemini sharing only with non-grid persona; pitch shift is Edge-only', () => {
    const reginald = PROFESSIONAL_STUDIO_VOICES.find((v) => v.speakerId === 'speaker_23')!;
    const d = getStudioVoiceDisclosure(reginald);
    assert.equal(d.isElderPersona, true);
    assert.equal(d.geminiSharedElderVoice, true);
    // Schedar is shared with non-grid Alistair: sharing is disclosed, but
    // the voice-settings summary must not name ghost personas (2026-12-27).
    assert.match(d.geminiSummary, /shared with other BandSprint personas? not listed here as an elder persona/);
    assert.doesNotMatch(d.summary, /Alistair/);
    assert.ok(d.sharedGeminiVoiceWith.some((n) => n.includes('Alistair')), d.summary);
    assert.doesNotMatch(d.geminiSummary, /-12Hz/);
    assert.match(d.edgeSummary, /pitch-shifted elder persona: en-GB-OliverNeural shifted by -12Hz/);
    // Graham's Orus is shared with non-studio Thomas (full-roster disclosure).
    const graham = PROFESSIONAL_STUDIO_VOICES.find((v) => v.speakerId === 'speaker_25')!;
    const gd = getStudioVoiceDisclosure(graham);
    assert.ok(gd.sharedGeminiVoiceWith.some((n) => n.includes('Thomas')), gd.summary);
    assert.equal(gd.geminiSharedElderVoice, true);
  });

  it('non-elder Gemini primary is not shared-fallback; legacy status normalised', () => {
    assert.equal(normalizeVoiceFallbackStatus('gemini-neural-tts', 'gemini-shared-voice-fallback'), 'primary');
    assert.equal(normalizeVoiceFallbackStatus('edge-neural', 'primary'), 'primary');
    assert.equal(normalizeVoiceFallbackStatus('edge-neural', undefined), 'edge-fallback');
    const arthur = IELTS_SPEAKERS['speaker_04'].voiceDisclosure!;
    assert.equal(arthur.geminiSharedElderVoice, false);
    assert.match(arthur.geminiSummary, /Charon.*unique to this persona/); // Reginald moved to Schedar: partners must not sound alike
    assert.equal(
      formatAudioVoiceLabel({ isConfirmed: true, actualVoice: 'gemini:Charon', provider: 'gemini-neural-tts', fallbackStatus: 'primary' }),
      'Practice audio uses studio computer voices, not real exam recordings.'
    );
    assert.match(
      formatAudioVoiceLabel({ isConfirmed: true, actualVoice: 'en-GB-RyanNeural', provider: 'edge-neural', fallbackStatus: 'edge-fallback' }),
      /fallback computer voice, not real/
    );
  });

  it('no stale prompt meta anywhere in server personas or style prompt', () => {
    const server = read('server.ts');
    assert.doesNotMatch(server, /locale Edge voice primary|Gemini fallback voice shared/);
    assert.doesNotMatch(server, /base voice is Irish en-IE, shared with the Irish personas; do not claim/);
    for (const c of Object.values(IELTS_CHARACTERS)) {
      assert.doesNotMatch(c.personaPrompt, /Edge voice primary|Gemini fallback|Irish en-IE Connor voice/, c.id);
    }
    assert.match(read('src/components/audio/AccentAuditionModal.tsx'), /distinct Gemini voices/);
    assert.doesNotMatch(read('src/components/audio/AccentAuditionModal.tsx'), /Edge locale voices first/);
  });
});

describe('non-primary cache: short TTL, never persistent', () => {
  it('freshness: primary always, non-primary only inside TTL', () => {
    const now = 1_000_000_000;
    assert.equal(isNonPrimaryCacheEntryFresh('gemini-neural-tts', now - 999_999_999, now), true);
    assert.equal(isNonPrimaryCacheEntryFresh('edge-neural', now - 1000, now), true);
    assert.equal(isNonPrimaryCacheEntryFresh('edge-neural', now - NON_PRIMARY_AUDIO_CACHE_TTL_MS - 1, now), false);
    assert.equal(isNonPrimaryCacheEntryFresh('translate-tts-fallback', undefined, now), false);
    assert.equal(ttsCacheTtlMs(true), 30 * 60 * 1000, 'degraded: 30min max');
    assert.equal(ttsCacheTtlMs({ nonPrimary: true }), TTS_NON_PRIMARY_CACHE_TTL_MS);
    assert.equal(TTS_NON_PRIMARY_CACHE_TTL_MS, 2 * 60 * 60 * 1000, 'clean Edge kept 2h');
    assert.equal(isNonPrimaryTtsHeaders(new Headers({ 'x-audio-provider': 'edge-neural' })), true);
    assert.equal(isNonPrimaryTtsHeaders(new Headers({ 'x-audio-provider': 'gemini-neural-tts' })), false);
    assert.equal(isNonPrimaryTtsHeaders(new Headers()), true);
  });

  it('persistent offline cache is v4 and provider-stamped primary only', async () => {
    assert.equal(OFFLINE_AUDIO_CACHE_NAME, 'bandsprint-audio-pack-v9');
    const mk = (provider?: string) =>
      new Response(new Uint8Array(1024), {
        headers: {
          [OFFLINE_AUDIO_CACHED_AT_HEADER]: String(Date.now()),
          ...(provider ? { [OFFLINE_AUDIO_PROVIDER_HEADER]: provider } : {}),
        },
      });
    assert.equal(await isReadableCachedAudioClip(mk('gemini-neural-tts')), true);
    assert.equal(await isReadableCachedAudioClip(mk('edge-neural')), false);
    assert.equal(await isReadableCachedAudioClip(mk()), false);
    const server = read('server.ts');
    assert.match(server, /isNonPrimaryCacheEntryFresh\(hit\.providerUsed, hit\.storedAt\)/);
    assert.match(server, /Only Gemini-primary audio enters the canonical disk cache/);
    assert.match(read('src/server/routes/ttsRoutes.ts'), /Non-primary dialogue audio on disk is never canonical/);
  });
});

function artifact(provider: TtsAudioArtifact['providerUsed'], speakerId = 'speaker_04'): TtsAudioArtifact {
  const character = IELTS_CHARACTERS[speakerId];
  return {
    buffer: Buffer.alloc(1024, 1),
    mimeType: 'audio/mpeg',
    cacheHash: 'x'.repeat(32),
    character: {
      id: character.id, name: character.name, gender: character.gender,
      accent: character.accent, edgeVoice: character.edgeVoice,
      voiceDisclosure: character.voiceDisclosure,
    },
    providerUsed: provider,
    actualVoiceId: provider === 'gemini-neural-tts' ? 'gemini:Charon' : character.edgeVoice,
    fallbackStatus:
      provider === 'gemini-neural-tts' ? 'primary'
      : provider === 'edge-neural' ? 'edge-fallback'
      : 'degraded-translate-fallback',
    failureCategory: 'none',
    deliveryProfile: 'listening_dialogue',
    cacheStatus: 'MISS',
    audioSha256: 'y'.repeat(64),
    estimatedDurationMs: 1000,
    voiceDisclosure: character.voiceDisclosure,
  };
}

async function withDialogueServer(
  generate: (text: string, speakerId?: string, speed?: number, gender?: 'male' | 'female', ctx?: any) => Promise<TtsAudioArtifact | null>,
  run: (base: string, cache: Map<string, any>) => Promise<void>
) {
  const cache = new Map<string, any>();
  const app = express();
  app.use(express.json());
  app.use('/api/tts', createTtsRouter({
    enforceTtsGuard: () => true,
    getOrGenerateAudio: generate as any,
    getCharacterGeminiVoiceName: () => 'Charon',
    extractAuthUser: () => ({ user: { id: 'u1' }, session: {} }) as any,
    checkRateLimit: () => true,
    ttsRateLimitMap: new Map(),
    ttsMaxDialogueTurns: 40,
    ttsMaxDialogueChars: 20000,
    studioMasteringVersion: 'test-v1',
    audioMemoryCache: cache,
    setAudioMemoryCache: (k, e) => { cache.set(k, e); },
    deleteAudioMemoryCache: (k) => { cache.delete(k); },
    cacheDir: fs.mkdtempSync(path.join('/tmp', 'tts-dialogue-')),
    stitchDialogueMp3Segments: async (segs) => Buffer.concat(segs.map((s) => s.buffer)),
    ieltsCharacters: IELTS_CHARACTERS,
  }));
  const server = app.listen(0);
  try {
    const addr = server.address() as { port: number };
    await run(`http://127.0.0.1:${addr.port}`, cache);
  } finally {
    server.close();
  }
}

const postDialogue = (base: string, dialogue: any[]) =>
  fetch(`${base}/api/tts/dialogue`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ dialogue, testId: 't1' }),
  });

describe('dialogue: partial fails flagged, coherence upgrade-first, cache TTL', () => {
  it('missing turn -> partial flag JSON, no partial audio served', async () => {
    await withDialogueServer(
      async (text) => (text.includes('fail') ? null : artifact('gemini-neural-tts')),
      async (base) => {
        const res = await postDialogue(base, [
          { speakerId: 'speaker_04', text: 'Hello there.' },
          { speakerId: 'speaker_05', text: 'fail this turn' },
        ]);
        assert.equal(res.headers.get('x-audio-complete'), 'false');
        const body = await res.json() as any;
        assert.equal(body.fallback, true);
        assert.equal(body.partial, true);
        assert.equal(body.failedTurns, 1);
      }
    );
  });

  it('mixed providers upgrade fallback turns to Gemini primary', async () => {
    await withDialogueServer(
      async (_t, speakerId, _s, _g, ctx) =>
        artifact(ctx?.forceProvider === 'gemini-neural-tts' || speakerId === 'speaker_04'
          ? 'gemini-neural-tts' : 'edge-neural', speakerId),
      async (base, cache) => {
        const res = await postDialogue(base, [
          { speakerId: 'speaker_04', text: 'One.' },
          { speakerId: 'speaker_05', text: 'Two.' },
        ]);
        assert.equal(res.headers.get('x-audio-provider'), 'gemini-neural-tts');
        assert.equal(res.headers.get('x-fallback-status'), 'primary');
        assert.equal(res.headers.get('x-audio-complete'), 'true');
        assert.match(res.headers.get('x-voice-disclosure') || '', /Gemini studio voices \(primary\)/);
        assert.equal(cache.size, 1);
      }
    );
  });

  it('all-Edge dialogue is edge-fallback, memory short-TTL only', async () => {
    await withDialogueServer(
      async (_t, speakerId) => artifact('edge-neural', speakerId),
      async (base, cache) => {
        const res = await postDialogue(base, [{ speakerId: 'speaker_04', text: 'One.' }]);
        assert.equal(res.headers.get('x-fallback-status'), 'edge-fallback');
        assert.equal(res.headers.get('x-cache-status'), 'MISS-EPHEMERAL');
        const entry = [...cache.values()][0];
        assert.equal(typeof entry.storedAt, 'number');
        // Expire it: next request must regenerate, not serve stale fallback.
        entry.storedAt = Date.now() - NON_PRIMARY_AUDIO_CACHE_TTL_MS - 1000;
        const res2 = await postDialogue(base, [{ speakerId: 'speaker_04', text: 'One.' }]);
        assert.equal(res2.headers.get('x-cache-status'), 'MISS-EPHEMERAL');
      }
    );
  });

  it('server Translate partial segments fail instead of serving truncated audio', () => {
    const server = read('server.ts');
    assert.match(server, /rawChunks\.length !== segments\.length/);
    assert.match(server, /Partial audio must never be served as a complete utterance/);
  });
});

describe('MCQ shuffle with preserved keys', () => {
  it('relabels display letters, keeps original index/letter/value', () => {
    const opts = ['A) one', 'B) two', 'C) three', 'D) four'];
    for (let i = 0; i < 40; i++) {
      const shuffled = shuffleOptionsWithKeys(opts, `q-${i}`);
      assert.deepEqual(shuffled.map((s) => s.displayLetter), ['A', 'B', 'C', 'D']);
      for (const s of shuffled) {
        assert.equal(s.original, opts[s.originalIndex]);
        assert.equal(s.originalLetter, 'ABCD'[s.originalIndex]);
        assert.ok(s.display.startsWith(`${s.displayLetter}) `));
        assert.ok(s.display.endsWith(s.original.slice(3)));
      }
    }
    // Correct position actually moves across seeds.
    const positions = new Set(
      Array.from({ length: 40 }, (_, i) =>
        shuffleOptionsWithKeys(opts, `q-${i}`).findIndex((s) => s.originalIndex === 0))
    );
    assert.ok(positions.size >= 3, `correct answer stuck: ${[...positions]}`);
  });

  it('TFNG and roman-numeral lists keep canonical order', () => {
    assert.deepEqual(
      shuffleOptionsWithKeys(['A) TRUE', 'B) FALSE', 'C) NOT GIVEN'], 'x').map((s) => s.originalIndex),
      [0, 1, 2]
    );
    assert.deepEqual(
      shuffleOptionsWithKeys(['i) Alpha', 'ii) Beta', 'iii) Gamma', 'iv) Delta'], 'x').map((s) => s.originalIndex),
      [0, 1, 2, 3]
    );
  });

  it('CD, LiveMock, grammar and daily surfaces all shuffle via optionShuffle', () => {
    for (const f of [
      'src/components/cdielts/CDIELTSListeningSheet.tsx',
      'src/components/cdielts/CDIELTSReadingSheet.tsx',
      'src/components/LiveMockTest.tsx',
      'src/components/pages/GrammarLabPage.tsx',
      'src/components/daily/DailyMasteryExamModal.tsx',
      'src/components/daily/DailySprintChallengeModal.tsx',
      'src/components/daily/PomodoroDailySprintHub.tsx',
    ]) {
      assert.match(read(f), /shuffleOptionsWithKeys\(/, f);
    }
  });
});

describe('content honesty: collocations, premium, Band 9 labels', () => {
  it('PhrasesView never fabricates collocations', () => {
    const src = read('src/components/vocab/PhrasesView.tsx');
    assert.doesNotMatch(src, /examiner-approved collocation|adopt a \$\{|profound \$\{|getGuaranteedCollocations/);
    assert.match(src, /getAuthoredCollocations/);
    assert.match(src, /collocations\.length > 0/);
  });

  it('dead PremiumPricingModal carries no pricing/tier claims', () => {
    const src = read('src/components/modals/PremiumPricingModal.tsx');
    assert.match(src, /ALL_FEATURES_FREE/);
    assert.doesNotMatch(src, /৳|Free Trial|certified British|official model|unlimited|Band 9 Model Answer Vaults|checkout/i);
  });

  it('AI/model answers are labelled Band 9 target, not verified Band 9', () => {
    for (const f of [
      'src/components/AIMockSuite.tsx',
      'src/components/LiveMockTest.tsx',
      'src/components/cdielts/CDIELTSWritingExamRoom.tsx',
      'src/components/cdielts/PostTestDiagnosticReport.tsx',
      'src/components/pages/AIToolsPage.tsx',
      'src/components/writing/Band9EssayArchitect.tsx',
    ]) {
      const src = read(f);
      assert.doesNotMatch(src, /Band 9\.0 Exemplar/, f);
      assert.match(src, /Band 9 target/, f);
    }
    assert.doesNotMatch(read('src/data/band9ModelAnswers.ts'), /flawless Band 9|textbook Band 9/);
    assert.match(read('src/components/pages/ModelAnswersPage.tsx'), /not marked by an IELTS examiner/);
  });

  it('buildVoiceDisclosure generic locale mismatch is Edge-scoped', () => {
    const d = buildVoiceDisclosure(
      { speakerId: 'x', personaName: 'X', gender: 'male', claimedAccent: 'Australian', edgeVoice: 'en-GB-RyanNeural', geminiVoice: 'Charon' },
      []
    );
    assert.match(d.accentApproximation || '', /^Edge fallback accent approximation/);
    assert.doesNotMatch(d.geminiSummary, /approximation/);
  });
});
