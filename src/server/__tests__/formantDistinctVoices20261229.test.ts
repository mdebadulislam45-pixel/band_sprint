import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  ROSTER_FORMANT_PROFILES,
  formantFilterFragment,
  formantVoiceProfile,
} from '../formantVoice.ts';
import { isTranslateTtsFallbackEnabled } from '../../config/voiceTruth.ts';
import { degradedTranslatePitchRatio } from '../voiceProviderDiagnostics.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('12 roster formant profiles are unique, gender-banded, never raw base', () => {
  const entries = Object.entries(ROSTER_FORMANT_PROFILES).filter(([id]) =>
    id.startsWith('voice_v2_')
  );
  assert.equal(entries.length, 12);
  const signatures = new Set(
    entries.map(([, p]) => `${p.pitchRatio}/${p.bassDb}/${p.trebleDb}/${p.tempo}`)
  );
  assert.equal(signatures.size, 12, 'every roster voice has a distinct profile');
  for (const [id, p] of entries) {
    assert.notEqual(p.pitchRatio, 1, `${id} must never serve the raw base voice`);
    if (id.endsWith('_m')) assert.ok(p.pitchRatio <= 0.86, `${id} male band`);
    if (id.endsWith('_f')) assert.ok(p.pitchRatio >= 0.94, `${id} female band`);
  }
  const maleMax = Math.max(...entries.filter(([id]) => id.endsWith('_m')).map(([, p]) => p.pitchRatio));
  const femaleMin = Math.min(...entries.filter(([id]) => id.endsWith('_f')).map(([, p]) => p.pitchRatio));
  assert.ok(femaleMin - maleMax >= 0.08, 'male/female bands audibly separated');
});

test('generic personas derive deterministic distinct-band profiles', () => {
  for (const gender of ['male', 'female'] as const) {
    const a = formantVoiceProfile('speaker_99', gender);
    assert.deepEqual(a, formantVoiceProfile('speaker_99', gender));
    assert.notEqual(a.pitchRatio, 1);
    assert.equal(degradedTranslatePitchRatio('speaker_99', gender), a.pitchRatio);
  }
  assert.ok(formantFilterFragment(formantVoiceProfile('voice_v2_gb_m', 'male')).includes('asetrate=17280'));
});

test('formant fallback on by default, explicit false disables', () => {
  assert.equal(isTranslateTtsFallbackEnabled({}), true);
  assert.equal(isTranslateTtsFallbackEnabled({ ENABLE_TRANSLATE_TTS_FALLBACK: 'true' }), true);
  assert.equal(isTranslateTtsFallbackEnabled({ ENABLE_TRANSLATE_TTS_FALLBACK: 'false' }), false);
});

test('preview fast path is a chain, never Edge-only into device voice', () => {
  const routes = read('src/server/routes/ttsRoutes.ts');
  assert.ok(routes.includes('fastVoicePath: Boolean(providerHint)'));
  assert.ok(!routes.includes("forceProvider: providerHint ? 'edge-neural' : undefined"));
  const server = read('server.ts');
  assert.ok(server.includes("fast-voice-chain-v2"));
  assert.ok(server.includes('VOICE_SAMPLE_LINES'));
  assert.ok(server.includes('startBackgroundPrewarm(90_000)'));
  assert.ok(server.includes("import('ffmpeg-static')"));
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.dependencies['ffmpeg-static'], 'bundled ffmpeg for Render native runtime');
});
