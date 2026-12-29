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
      assert.ok(Math.max(...pitches) - Math.min(...pitches) >= 0.3, 'pitch spread must be audible');
    }
  });

  it('device voice rotates across locale voices per persona', () => {
    const mk = (name: string) =>
      ({ name, lang: 'en-GB', voiceURI: name, localService: true, default: false }) as SpeechSynthesisVoice;
    const voices = [mk('Microsoft Ryan Online'), mk('Microsoft Thomas Online'), mk('Google UK English Male')];
    const chosen = new Set(
      PROFESSIONAL_STUDIO_VOICES.filter((v) => v.gender === 'male' && v.accent === 'British').map(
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
    // 3-wide / 250ms stagger (audit 6.7 first-Play fix): still paced
    // against self-inflicted 429s, per-voice circuits absorb the rest.
    assert.match(server, /EDGE_TTS_CONCURRENCY, 3, 6/);
    assert.match(server, /MIN_EDGE_START_INTERVAL_MS = 250/);
  });

  it('identical cached samples are purged by namespace bump', () => {
    assert.match(read('src/services/ttsClient.ts'), /tts-cache-v10-voice-lab-distinct/);
    assert.match(read('src/server/studioVoiceIdentity.ts'), /v31_voice_lab_distinct/);
  });
});
