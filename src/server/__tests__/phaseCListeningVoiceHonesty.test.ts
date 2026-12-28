import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatAudioVoiceLabel } from '../../services/audioService';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('Phase C4 / Prompt 11 — Listening voice honesty + audio caching', () => {
  it('label describes the actual voice state in plain language', () => {
    // Unconfirmed audio must not claim "studio" (honesty): the base
    // label is generic; only confirmed Gemini telemetry says studio.
    assert.equal(
      formatAudioVoiceLabel(null),
      'Practice audio uses computer voices, not real exam recordings.'
    );
    assert.equal(
      formatAudioVoiceLabel({
        isConfirmed: true,
        actualVoice: 'translate-tts:en-GB:x',
        provider: 'translate-tts-fallback',
        fallbackStatus: 'degraded-translate-fallback',
      }),
      'Practice audio uses a degraded fallback computer voice, not real exam recordings.'
    );
    assert.equal(
      formatAudioVoiceLabel({
        isConfirmed: true,
        actualVoice: 'browser-speech-synthesis',
        provider: 'browser-speech-synthesis',
      }),
      'Practice audio uses computer voices (browser voice), not real exam recordings.'
    );
    // No raw voice IDs ever reach the label.
    const label = formatAudioVoiceLabel({
      isConfirmed: true,
      actualVoice: 'en-GB-RyanNeural:official-uk-rp-male-arthur-examiner-v18',
      provider: 'edge-neural',
    });
    assert.doesNotMatch(label, /RyanNeural|arthur|v18/);
  });

  it('multi-speaker player reads telemetry from the exact response it plays', () => {
    const player = read('src/utils/multiSpeakerAudio.ts');
    assert.match(player, /result\.actualVoice/);
    assert.match(player, /result\.provider/);
    assert.match(player, /result\.fallbackStatus/);
    assert.match(player, /onVoiceLabel/);
    assert.match(player, /formatAudioVoiceLabel\(this\.turnTelemetryCache\.get\(cacheKey\)/);
  });

  it('papers runner shows the honest label, not a requested persona', () => {
    const runner = read('src/components/practice/PracticePapers10to21Runner.tsx');
    assert.doesNotMatch(runner, /resolveTurnVoiceLabel/);
    assert.doesNotMatch(runner, /Studio MP3|Studio Voice/);
    assert.match(runner, /onVoiceLabel: \(label\) => setActiveVoiceLabel\(label\)/);
  });

  it('audioService prewarm reuses the telemetry fetch instead of a discarded probe', () => {
    const svc = read('src/services/audioService.ts');
    assert.doesNotMatch(svc, /fetch\(url, \{ method: 'GET' \}\)/);
    assert.match(svc, /void this\.fetchAudioWithTelemetry\(request\)/);
    // onplay voice identity comes from confirmed telemetry only
    assert.match(svc, /activeVoiceId: confirmedTelemetry\.isConfirmed/);
  });

  it('non-primary audio is memory-cached short-TTL only, never disk-canonical', () => {
    const server = read('server.ts');
    assert.match(server, /NON_PRIMARY_AUDIO_CACHE_TTL_MS/);
    assert.match(server, /isNonPrimaryCacheEntryFresh\(hit\.providerUsed, hit\.storedAt\)/);
    assert.match(server, /Only Gemini-primary audio enters the canonical disk cache/);
    const routes = read('src/server/routes/ttsRoutes.ts');
    assert.match(routes, /NON_PRIMARY_DIALOGUE_CACHE_TTL_MS = NON_PRIMARY_AUDIO_CACHE_TTL_MS/);
    assert.match(routes, /isNonPrimaryCacheEntryFresh/);
  });
});
