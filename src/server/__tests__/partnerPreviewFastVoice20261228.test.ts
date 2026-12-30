import test, { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import express from 'express';
import {
  fetchTtsAudio,
  buildTtsCacheKey,
  FAST_VOICE_SYNTHESIS_DEADLINE_MS,
} from '../../services/ttsClient.ts';
import {
  createTtsRouter,
  parseProviderHint,
  TTS_FAST_SYNTH_WAIT_MS,
  TTS_SINGLE_SYNTH_WAIT_MS,
} from '../routes/ttsRoutes.ts';
import { resetQuotaCountersForTests } from '../quota.ts';

const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

/**
 * Partner Hear/reply + studio preview fast voice (2026-12-28):
 * "voice unavailable" / "Could not stream" came from one-line clips
 * waiting on a Gemini-first probe (25s server bound, 12-20s client
 * deadline, no deadline at all on preview) before Edge/device voice.
 * Now: Edge-primary hint up front (same serving listening uses in
 * Gemini quota backoff), 8s client deadline, 6.5s server bound,
 * labelled fallback + explicit retry, same speakerId as the call.
 */

describe('fast voice client contract', () => {
  it('deadline is short and providerHint travels in the POST body', async () => {
    assert.equal(FAST_VOICE_SYNTHESIS_DEADLINE_MS, 17000);
    let seen: any;
    const fetchImpl = async (_u: any, init: any) => {
      seen = init;
      return new Response(new Uint8Array(512), {
        status: 200,
        headers: { 'content-type': 'audio/mpeg', 'x-audio-provider': 'edge-neural' },
      });
    };
    const r = await fetchTtsAudio(
      { text: 'Hello, shall we practise?', speakerId: 'speaker_05', providerHint: 'edge-primary' },
      { fetchImpl: fetchImpl as any, disableAuthRecovery: true },
    );
    assert.equal(JSON.parse(seen.body).providerHint, 'edge-primary');
    assert.equal(r.provider, 'edge-neural');
    assert.equal(r.nonPrimary, true, 'Edge fast-path audio stays labelled non-primary');
  });

  it('fast-path clips never share the canonical cache entry', () => {
    const base = { text: 'Hello there.', speakerId: 'speaker_05' };
    assert.notEqual(
      buildTtsCacheKey(base),
      buildTtsCacheKey({ ...base, providerHint: 'edge-primary' }),
    );
  });

  it('partner Hear/reply: hint + deadline + labelled fallback + Retry button', () => {
    const panel = read('../../components/coaches/SpeakingPartnersPanel.tsx');
    assert.match(panel, /providerHint: 'edge-primary'/);
    assert.match(panel, /synthesisDeadlineMs: FAST_VOICE_SYNTHESIS_DEADLINE_MS/);
    assert.match(panel, /device fallback used for/);
    assert.match(panel, /fast fallback voice \(same partner, not the live-call studio voice\)/);
    assert.match(panel, /Retry voice/);
    assert.doesNotMatch(panel, /synthesisDeadlineMs: 12000/);
    assert.doesNotMatch(panel, /\}, 25000\);/);
  });

  it('studio preview surfaces: hint + deadline + honest onStart label + retry wording', () => {
    for (const rel of [
      '../../components/profile/AccentAndVoiceStudioPanel.tsx',
      '../../components/audio/AccentAuditionModal.tsx',
      '../../components/home/AISpeakingPartnerCard.tsx',
    ]) {
      const src = read(rel);
      assert.match(src, /providerHint: 'edge-primary'/, rel);
      assert.match(src, /synthesisDeadlineMs: FAST_VOICE_SYNTHESIS_DEADLINE_MS/, rel);
      assert.match(src, /classifyVoiceLabel/, rel);
      assert.match(src, /labelled device voice/, rel);
      assert.match(src, /retry/i, rel);
    }
    // Preview must not claim the studio voice when a fallback spoke.
    const panel = read('../../components/profile/AccentAndVoiceStudioPanel.tsx');
    assert.match(panel, /fast fallback voice preview/);
  });

  it('hint/deadline plumbing reaches speakText (britishVoice + lexical hook)', () => {
    const british = read('../../utils/britishVoice.ts');
    assert.match(british, /providerHint: options\.providerHint/);
    assert.match(british, /synthesisDeadlineMs: options\.synthesisDeadlineMs/);
    const hook = read('../../components/vocab/useLexicalVoice.ts');
    assert.match(hook, /providerHint: options\.providerHint/);
    const audio = read('../../services/audioService.ts');
    assert.match(audio, /providerHint: options\?\.providerHint/);
    assert.match(audio, /timeoutMs: options\?\.deadlineMs \? options\.deadlineMs \+ 4000 : undefined/);
  });
});

describe('fast voice server route', () => {
  let server: Server;
  let base = '';
  const seenContexts: any[] = [];
  const artifact = () => ({
    buffer: Buffer.alloc(2048, 3), mimeType: 'audio/mpeg', cacheHash: 'abcdef0123456789',
    character: { id: 'speaker_05', name: 'Test', gender: 'female', accent: 'British', edgeVoice: 'en-GB-SoniaNeural' },
    providerUsed: 'edge-neural', actualVoiceId: 'en-GB-SoniaNeural', fallbackStatus: 'edge-fallback',
    failureCategory: 'none', deliveryProfile: 'partner_conversation', cacheStatus: 'MISS',
    audioSha256: 'x'.repeat(64), estimatedDurationMs: 1000,
  });

  before(async () => {
    resetQuotaCountersForTests();
    const app = express();
    app.use(express.json());
    app.use('/api/tts', createTtsRouter({
      enforceTtsGuard: () => true,
      getOrGenerateAudio: async (text: string, _s: any, _sp: any, _g: any, ctx: any) => {
        seenContexts.push(ctx);
        return text.includes('FAIL') ? null : artifact();
      },
      getCharacterGeminiVoiceName: () => 'Aoede',
      extractAuthUser: () => ({ user: { id: 'fast-voice-user' }, session: {} }) as any,
      checkRateLimit: () => true,
      ttsRateLimitMap: new Map(),
      ttsMaxDialogueTurns: 40,
      ttsMaxDialogueChars: 20000,
      studioMasteringVersion: 'test-mastering',
      audioMemoryCache: new Map(),
      setAudioMemoryCache: () => {},
      deleteAudioMemoryCache: () => {},
      cacheDir: fs.mkdtempSync(path.join(os.tmpdir(), 'bs-fastvoice-')),
      stitchDialogueMp3Segments: async () => Buffer.alloc(4096, 4),
      ieltsCharacters: {},
    } as any));
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });

  after(async () => {
    resetQuotaCountersForTests();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const post = (body: any) => fetch(`${base}/api/tts`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });

  it('hint allowlist: only exact edge-primary reorders providers', () => {
    assert.equal(parseProviderHint('edge-primary'), 'edge-primary');
    assert.equal(parseProviderHint('gemini-neural-tts'), undefined);
    assert.equal(parseProviderHint('edge-neural'), undefined);
    assert.equal(parseProviderHint(undefined), undefined);
    assert.ok(TTS_FAST_SYNTH_WAIT_MS < TTS_SINGLE_SYNTH_WAIT_MS);
    assert.ok(TTS_FAST_SYNTH_WAIT_MS < FAST_VOICE_SYNTHESIS_DEADLINE_MS);
  });

  it('hinted request takes fast chain (Edge first, degraded refused), labelled fallback', async () => {
    seenContexts.length = 0;
    const res = await post({ text: 'Hello partner.', speakerId: 'speaker_05', providerHint: 'edge-primary' });
    assert.equal(res.status, 200);
    await res.arrayBuffer();
    // Fast chain, degraded refused: clean sibling chain or honest
    // failure, never a robotic clip as the persona.
    assert.equal(seenContexts[0].fastVoicePath, true);
    assert.equal(seenContexts[0].allowDegraded, false);
    assert.equal(seenContexts[0].forceProvider, undefined);
    assert.equal(res.headers.get('x-fast-voice-path'), 'edge-primary');
    assert.equal(res.headers.get('x-audio-provider'), 'edge-neural');
    assert.equal(res.headers.get('x-fallback-status'), 'edge-fallback');
  });

  it('unhinted / bogus-hint requests keep provider order untouched', async () => {
    seenContexts.length = 0;
    for (const body of [
      { text: 'Hello partner.', speakerId: 'speaker_05' },
      { text: 'Hello partner.', speakerId: 'speaker_05', providerHint: 'gemini-neural-tts' },
    ]) {
      const res = await post(body);
      assert.equal(res.status, 200);
      await res.arrayBuffer();
      assert.equal(res.headers.get('x-fast-voice-path'), null);
    }
    assert.equal(seenContexts[0].forceProvider, undefined);
    assert.equal(seenContexts[1].forceProvider, undefined);
  });

  it('hinted failure is an honest fast 503 + Retry-After, never fake audio', async () => {
    const res = await post({ text: 'FAIL please.', speakerId: 'speaker_05', providerHint: 'edge-primary' });
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('retry-after'), '2');
    assert.equal(res.headers.get('x-fast-voice-path'), 'edge-primary');
    const body = await res.json() as any;
    assert.equal(body.retryAfterSeconds, 2);
  });
});
