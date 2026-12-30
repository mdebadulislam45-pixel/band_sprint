import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { ROSTER_FORMANT_PROFILES } from '../formantVoice.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('Render 2026-12-29 live audio resilience fixes', () => {
  it('female Edge sibling chains escape all 4 Render-unsupported voices + Sonia cooldown', () => {
    const server = read('server.ts');
    const blockMatch = server.match(/const SIBLING_VOICE_FALLBACKS: Record<string, string\[\]> = \{([\s\S]*?)\n\};/);
    assert.ok(blockMatch, 'SIBLING_VOICE_FALLBACKS map must exist');
    const mapText = blockMatch[1];
    const renderDown = new Set([
      'en-AU-NatashaNeural',
      'en-GB-LibbyNeural',
      'en-IE-EmilyNeural',
      'en-US-JennyNeural',
      'en-GB-SoniaNeural',
    ]);
    const femalePrimaries = [
      'en-GB-SoniaNeural',
      'en-GB-LibbyNeural',
      'en-AU-NatashaNeural',
      'en-US-JennyNeural',
      'en-US-AriaNeural',
      'en-US-MichelleNeural',
      'en-CA-ClaraNeural',
      'en-NZ-MollyNeural',
      'en-IE-EmilyNeural',
      'en-GB-HollieNeural',
    ];
    for (const primary of femalePrimaries) {
      const lineMatch = mapText.match(new RegExp(`'${primary}':\\s*\\[([^\\]]+)\\]`));
      assert.ok(lineMatch, `missing fallback chain for ${primary}`);
      const candidates = [...lineMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
      const surviving = candidates.filter((v) => !renderDown.has(v));
      assert.ok(
        surviving.length >= 1,
        `${primary} dead-ends when Render-down voices + Sonia are unavailable: ${candidates.join(', ')}`
      );
    }
  });

  it('male Edge sibling chains always provide cross-accent backup voices', () => {
    const server = read('server.ts');
    const blockMatch = server.match(/const SIBLING_VOICE_FALLBACKS: Record<string, string\[\]> = \{([\s\S]*?)\n\};/);
    assert.ok(blockMatch);
    const mapText = blockMatch[1];
    for (const primary of [
      'en-GB-RyanNeural',
      'en-GB-ThomasNeural',
      'en-AU-WilliamNeural',
      'en-US-ChristopherNeural',
      'en-CA-LiamNeural',
      'en-IE-ConnorNeural',
    ]) {
      const lineMatch = mapText.match(new RegExp(`'${primary}':\\s*\\[([^\\]]+)\\]`));
      assert.ok(lineMatch, `missing fallback chain for ${primary}`);
      const candidates = [...lineMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
      assert.ok(candidates.length >= 3, `${primary} needs >=3 male fallbacks, got ${candidates.length}`);
    }
  });

  it('voice_v2_us_f formant profile is non-flat (|ratio - 1| >= 0.05) and all 12 stay unique', () => {
    assert.ok(Math.abs(ROSTER_FORMANT_PROFILES.voice_v2_us_f.pitchRatio - 1) >= 0.05);
    const entries = Object.entries(ROSTER_FORMANT_PROFILES).filter(([id]) => id.startsWith('voice_v2_'));
    assert.equal(entries.length, 12);
    const ratios = new Set(entries.map(([, p]) => p.pitchRatio));
    assert.equal(ratios.size, 12, 'every roster voice must have a unique pitchRatio');
  });

  it('resolveFfmpegBinary checks executable permission and surfaces safe diagnostic slugs', () => {
    const server = read('server.ts');
    assert.match(server, /fs\.constants\.X_OK/);
    assert.match(server, /pitch-shift-unavailable:\$\{lastFfmpegFailureSlug\}/);
  });

  it('CD exam listening mode keeps practice controls out', () => {
    const exam = read('src/components/listening/ListeningExamMockMode.tsx');
    assert.doesNotMatch(exam, /seekRelative|LISTENING_PRACTICE_SPEEDS/);
  });
});
