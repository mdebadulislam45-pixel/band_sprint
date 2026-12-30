/**
 * AI Studio report merge gaps (2026-12-30): their container fixes
 * never reached this repo. Fast-path circuit filtering and device
 * voice quality ranking were already superseded here; the gaps
 * below were real and are now closed.
 */
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { describe, it } from 'node:test';
import { deviceVoiceQualityScore } from '../../config/voiceConfig.ts';

const read = (p: string) =>
  fs.readFileSync(path.join(process.cwd(), p), 'utf-8');

describe('AI Studio merge gaps', () => {
  it('live PCM falls back to native sample rate, 60ms idle cushion', () => {
    const pcm = read('src/utils/livePcmAudio.ts');
    assert.match(pcm, /createAudioContextWithFallback/);
    assert.match(pcm, /catch \{ return new AudioCtx\(\); \}/);
    assert.doesNotMatch(pcm, /new AudioCtx\(\{ sampleRate: (16000|24000) \}\)/);
    assert.match(pcm, /nextStartTime > now \? 0\.015 : 0\.06/);
    const hub = read('src/components/ai/GeminiLiveAndTranscribeHub.tsx');
    assert.match(hub, /catch \{ ctx = new AudioCtx\(\); \}/);
  });

  it('unlock latches only after play resolves; rejection re-arms', () => {
    const svc = read('src/services/audioService.ts');
    const unlock = svc.slice(svc.indexOf('public unlockAudio'));
    assert.ok(unlock.indexOf('const p = el.play()')
      < unlock.indexOf('this.audioUnlocked = true'));
    assert.match(unlock, /\.catch\(\(\) => \{\s*this\.audioUnlocked = false;/);
    assert.doesNotMatch(svc, /Math\.min\(this\.loadTimeoutMs, 8000\)/);
    assert.match(svc, /Math\.min\(this\.loadTimeoutMs, 12000\)/);
  });

  it('Android -network voices outrank tinny local voices', () => {
    const mk = (name: string, localService: boolean) =>
      ({ name, lang: 'en-GB', localService, default: false, voiceURI: name }) as SpeechSynthesisVoice;
    assert.ok(
      deviceVoiceQualityScore(mk('English (United Kingdom) -network', false))
      > deviceVoiceQualityScore(mk('English (United Kingdom)', true)));
  });

  it('listening sends Bearer, playsInline, blob retry pre-start only', () => {
    const client = read('src/services/listeningAudioClient.ts');
    assert.match(client, /listeningAuthHeaders/);
    assert.ok((client.match(/headers: await listeningAuthHeaders\(\)/g) || []).length >= 5);
    assert.match(client, /playsInline = true/);
    assert.match(client, /webkit-playsinline/);
    assert.match(client, /if \(blob \|\| playbackStarted\) throw firstErr;/);
    assert.match(client, /URL\.createObjectURL\(retryBlob\)/);
  });

  it('every new Audio site is playsInline on mobile', () => {
    for (const p of [
      'src/utils/multiSpeakerAudio.ts',
      'src/hooks/useBarnabyLipSync.ts',
      'src/utils/banglaSpeech.ts',
      'src/components/speaking/ShadowingPractice.tsx',
    ]) assert.match(read(p), /playsInline = true/, p);
  });

  it('AI Studio preview framing allowed only on ais-*.run.app', () => {
    const server = read('server.ts');
    assert.match(server, /isAiStudioPreviewHost\(req\.hostname\)/);
    assert.match(server, /ais-\(dev\|pre\)-\[a-z0-9-\]\+\\\.\[a-z0-9-\]\+\\\.run\\\.app/);
    assert.match(server, /frame-ancestors 'self' https:\/\/aistudio\.google\.com/);
    // Production strictness untouched.
    assert.match(server, /"frame-ancestors 'self'"/);
    assert.match(server, /if \(!aiStudioPreview\) \{\s*res\.setHeader\('X-Frame-Options', 'SAMEORIGIN'\);/);
  });
});
