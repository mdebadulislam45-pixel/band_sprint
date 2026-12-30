/**
 * 2026-12-29 ear verdict: "Audio is robotic".
 *
 * Root causes pinned here so they cannot regress:
 * 1. Device fallback pitch ran male 0.66-1.15 / female 0.98-1.61 —
 *    extreme speechSynthesis pitch is the biggest robotic tell.
 * 2. Edge persona prosody ran to -28Hz / -13% (elders stacking to
 *    -21% rate) — slow, pitch-warped neural speech.
 * 3. Degraded Translate formant chain used deep asetrate ratios
 *    (male 0.68-0.86) + atempo WSOLA + heavy EQ.
 * 4. Robotic clips could replay from every cache layer.
 * Distinctness must survive inside the natural band: unique
 * pitch+rate pairs per persona, gender bands never overlapping,
 * degraded label unchanged. Ear verdict still required — these
 * tests prove bounds and uniqueness, not how it sounds.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { EDGE_PERSONA_PROSODY, IELTS_CHARACTERS } from '../../../server.ts';
import {
  PROFESSIONAL_STUDIO_VOICES,
  devicePersonaProsody,
  deviceVoiceQualityScore,
  selectDeviceVoiceForPersona,
} from '../../config/voiceConfig.ts';
import {
  ROSTER_FORMANT_PROFILES,
  formantFilterFragment,
  formantVoiceProfile,
} from '../formantVoice.ts';
import { BARNABY_CACHE_NAMESPACE, STUDIO_CACHE_NAMESPACE } from '../studioVoiceIdentity.ts';
import { LISTENING_AUDIO_VERSION } from '../../listeningAudio/pipeline.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Edge prosody: natural band, every persona pair still unique', () => {
  const entries = Object.entries(EDGE_PERSONA_PROSODY);
  assert.ok(entries.length >= 40);
  const pairs = new Set<string>();
  for (const [id, p] of entries) {
    assert.ok(p.pitchHz >= -13 && p.pitchHz <= 9, `${id} pitch ${p.pitchHz}Hz outside natural band`);
    assert.ok(p.rateOffset >= -8 && p.rateOffset <= 5, `${id} rate ${p.rateOffset}% outside natural band`);
    pairs.add(`${p.pitchHz}:${p.rateOffset}`);
  }
  assert.equal(pairs.size, entries.length, 'sibling fallback cannot collapse personas');
  // Final-stack clamps in the synthesis path (persona+character+profile).
  const server = read('server.ts');
  assert.match(server, /Math\.max\(-8, Math\.min\(6,/);
  assert.match(server, /const maxPitch = 10;/);
  assert.match(server, /const minPitch = -14;/);
  // No SSML break tags: plain text in one prosody element.
  assert.ok(!/<break\s+time=/.test(server), 'no fixed-length SSML breaks');
  for (const c of Object.values(IELTS_CHARACTERS)) {
    assert.ok(EDGE_PERSONA_PROSODY[c.id], `${c.id} has Edge prosody`);
  }
});

test('device fallback: pitch/rate natural band, gender bands separated, pairs unique', () => {
  const byGender: Record<string, number[]> = { male: [], female: [] };
  for (const gender of ['male', 'female'] as const) {
    const personas = PROFESSIONAL_STUDIO_VOICES.filter((v) => v.gender === gender);
    const pairs = personas.map((v) => {
      const p = devicePersonaProsody(v.speakerId, gender);
      byGender[gender].push(p.pitch);
      assert.ok(p.pitch >= 0.88 && p.pitch <= 1.1, `${v.speakerId} pitch ${p.pitch}`);
      assert.ok(p.rate >= 0.95 && p.rate <= 1.03, `${v.speakerId} rate ${p.rate}`);
      return `${p.pitch}/${p.rate}`;
    });
    assert.equal(new Set(pairs).size, pairs.length, `${gender} pairs unique`);
  }
  assert.ok(
    Math.max(...byGender.male) < Math.min(...byGender.female),
    'male/female device pitch bands never overlap'
  );
  // Hash personas (partners/dialogue speakers) stay in band too.
  for (const id of ['partner_1', 'speaker_99', 'dialogue_a', 'x']) {
    for (const gender of ['male', 'female'] as const) {
      const p = devicePersonaProsody(id, gender);
      assert.ok(p.pitch >= 0.88 && p.pitch <= 1.1, `${id}/${gender} pitch ${p.pitch}`);
      assert.ok(p.rate >= 0.95 && p.rate <= 1.03, `${id}/${gender} rate ${p.rate}`);
    }
  }
});

test('device voice quality: neural/Google/network outrank old local voices', () => {
  const mk = (name: string, localService = true) =>
    ({ name, lang: 'en-GB', voiceURI: name, localService, default: false }) as SpeechSynthesisVoice;
  assert.ok(
    deviceVoiceQualityScore(mk('Microsoft Ryan Online (Natural) - English (United Kingdom)', false)) >
      deviceVoiceQualityScore(mk('Microsoft David - English (United States)'))
  );
  assert.ok(
    deviceVoiceQualityScore(mk('Google UK English Male', false)) >
      deviceVoiceQualityScore(mk('eSpeak English'))
  );
  // Rotation never lands on the robotic local voice when better
  // same-locale/gender voices exist.
  const voices = [
    mk('eSpeak English Male'),
    mk('Microsoft David Male'),
    mk('Google UK English Male', false),
    mk('Microsoft Ryan Online (Natural) Male', false),
    mk('Microsoft Thomas Online (Natural) Male', false),
    mk('Microsoft George Male'),
  ];
  const chosen = new Set(
    PROFESSIONAL_STUDIO_VOICES.filter((v) => v.gender === 'male').map(
      (v) => selectDeviceVoiceForPersona(v.speakerId, 'male', 'en-GB', voices).voice?.name
    )
  );
  assert.ok(!chosen.has('eSpeak English Male'), `rotation chose ${[...chosen]}`);
  assert.ok(chosen.size >= 2, 'personas still rotate across voices');
});

test('formant fallback: milder ratios, hybrid rubberband chain, honest label kept', () => {
  for (const [id, p] of Object.entries(ROSTER_FORMANT_PROFILES)) {
    assert.ok(p.pitchRatio >= 0.78 && p.pitchRatio <= 1.05, `${id} ratio ${p.pitchRatio}`);
    assert.notEqual(p.pitchRatio, 1, `${id} never raw base`);
  }
  for (const id of ['speaker_04', 'speaker_23', 'partner_7']) {
    for (const gender of ['male', 'female'] as const) {
      const p = formantVoiceProfile(id, gender);
      if (gender === 'male') assert.ok(p.pitchRatio >= 0.78 && p.pitchRatio <= 0.9, `${id} ${p.pitchRatio}`);
      else assert.ok(p.pitchRatio >= 0.96 && p.pitchRatio <= 1.05, `${id} ${p.pitchRatio}`);
      assert.ok(p.tempo >= 0.98 && p.tempo <= 1.02, `${id} tempo ${p.tempo}`);
    }
  }
  const chain = formantFilterFragment(formantVoiceProfile('voice_v2_us_m', 'male'), {
    rubberband: true,
    soxr: true,
  });
  assert.match(chain, /rubberband=pitch=/);
  assert.match(chain, /formant=preserved/);
  assert.match(chain, /deesser=/);
  assert.ok(!chain.includes('atempo'), 'no WSOLA in preferred chain');
  const server = read('server.ts');
  assert.match(server, /resolveFfmpegCaps/);
  assert.match(server, /degraded-translate-fallback/);
});

test('robotic-era caches busted at every layer', () => {
  assert.equal(STUDIO_CACHE_NAMESPACE, 'v35_clean_voice_first');
  assert.equal(BARNABY_CACHE_NAMESPACE, 'v13_barnaby_clean_voice');
  assert.equal(LISTENING_AUDIO_VERSION, 'listening-audio-v5-clean-first');
  assert.match(read('server.ts'), /STUDIO_MASTERING_VERSION = 'v28_natural_voice'/);
  assert.match(read('src/server/routes/ttsRoutes.ts'), /dialogue_gender_distinct_v6_clean_first_/);
  assert.match(read('src/services/ttsClient.ts'), /tts-cache-v14-clean-voice-first/);
  assert.match(read('src/services/ttsClient.ts'), /OFFLINE_AUDIO_CACHE_NAME = 'bandsprint-audio-pack-v9'/);
  assert.match(read('src/services/listeningAudioClient.ts'), /bandsprint-listening-audio-v6/);
  assert.match(read('vite.config.ts'), /listening-audio-mp3-v4/);
});
