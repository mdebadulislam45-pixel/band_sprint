import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  PROFESSIONAL_STUDIO_VOICES,
  devicePersonaProsody,
  selectDeviceVoiceForPersona
} from '../../config/voiceConfig';

const read = (path: string) => readFileSync(path, 'utf8');

describe('Voice Lab samples distinct by ear', () => {
  it('every persona has a unique device-fallback pitch+rate within its gender', () => {
    for (const gender of ['male', 'female'] as const) {
      const personas = PROFESSIONAL_STUDIO_VOICES.filter((v) => v.gender === gender);
      const pairs = personas.map((v) => {
        const p = devicePersonaProsody(v.speakerId, gender);
        return `${p.pitch}/${p.rate}`;
      });
      assert.equal(new Set(pairs).size, pairs.length, `${gender} pairs must be unique`);
      const pitches = personas.map((v) => devicePersonaProsody(v.speakerId, gender).pitch);
      // Natural band (robotic verdict): audible spread, but pitch
      // stays near 1.0 — extreme device pitch is the robotic tell.
      assert.ok(Math.max(...pitches) - Math.min(...pitches) >= 0.03, 'pitch spread audible within near-natural band');
      const [lo, hi] = gender === 'male' ? [0.92, 0.98] : [1.0, 1.06];
      assert.ok(pitches.every((p) => p >= lo && p <= hi), `pitch near-natural band: ${pitches}`);
      const rates = personas.map((v) => devicePersonaProsody(v.speakerId, gender).rate);
      assert.ok(rates.every((r) => r >= 0.96 && r <= 1.02), `rate near-natural band: ${rates}`);
    }
  });

  it('device voice rotates across locale voices per persona', () => {
    const mk = (name: string) =>
      ({ name, lang: 'en-GB', voiceURI: name, localService: true, default: false }) as SpeechSynthesisVoice;
    const voices = [mk('Microsoft Ryan Online'), mk('Microsoft Thomas Online'), mk('Google UK English Male')];
    const chosen = new Set(
      PROFESSIONAL_STUDIO_VOICES.filter((v) => v.gender === 'male').map(
        (v) => selectDeviceVoiceForPersona(v.speakerId, 'male', 'en-GB', voices).voice?.name
      )
    );
    assert.ok(chosen.size >= 2, `expected rotation, got ${[...chosen].join(',')}`);
  });

  it('one Edge voice 429 no longer circuit-breaks every persona', () => {
    const server = read('server.ts');
    // Audit 6.4: per-voice circuits live in EdgeVoiceCircuitRegistry;
    // a 429 cools down only that voice, siblings keep serving.
    assert.match(server, /edgeVoiceCircuits\.markRateLimited\(voiceName\)/);
    assert.match(read('src/server/audioScheduling.ts'), /markRateLimited\(voice: string/);
    assert.match(server, /if \(edgeVoiceCircuitOpen\(candidateVoice\)\) \{\s*continue;/);
    assert.doesNotMatch(server, /edgeTtsCircuitBrokenUntil = Date\.now\(\) \+ 8_000/);
  });

  it('Edge pacing is gentle enough to avoid self-inflicted 429s', () => {
    const server = read('server.ts');
    // Serial Edge + 500ms interactive / 1000ms prewarm pacing:
    // 3-wide at 250ms rate-limited the shared egress (2026-12-30).
    assert.match(server, /EDGE_TTS_DEFAULT_CONCURRENCY, 6\)/);
    const policy = read('src/server/edgeVoicePolicy.ts');
    assert.match(policy, /EDGE_TTS_DEFAULT_CONCURRENCY = 1/);
    assert.match(policy, /ondemand: 500,\s*prewarm: 1_000/);
  });

  it('identical cached samples are purged by namespace bump', () => {
    assert.match(read('src/services/ttsClient.ts'), /tts-cache-v14-clean-voice-first/);
    assert.match(read('src/server/studioVoiceIdentity.ts'), /v35_clean_voice_first/);
  });
});
