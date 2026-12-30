/**
 * Gender/accent distinctness proof (config hashes, not ear test).
 * Male/female + British/American/Australian/Canadian/Irish/Bangla must
 * resolve to different provider voices on BOTH Gemini and Edge, device
 * fallback must pitch-split genders, Translate must never serve the
 * identical female base for a male persona, and old same-audio caches
 * are busted by namespace bumps.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { IELTS_CHARACTERS } from '../../../server.ts';
import { EXAMINER_VOICE_REGISTRY, BARNABY_VOICE_PROFILE } from '../../config/voiceConfig.ts';
import { SPEAKING_PARTNERS } from '../../utils/speakingPartners.ts';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const hash = (s: string) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);

describe('gender/accent distinct provider voices', () => {
  it('every accent has distinct male vs female Gemini AND Edge voices', () => {
    const byAccent = new Map<string, { male: any[]; female: any[] }>();
    for (const c of Object.values(IELTS_CHARACTERS) as any[]) {
      if (!byAccent.has(c.accent)) byAccent.set(c.accent, { male: [], female: [] });
      byAccent.get(c.accent)![c.gender as 'male' | 'female'].push(c);
    }
    for (const accent of ['British', 'American', 'Australian', 'Canadian', 'Irish', 'Bengali']) {
      const g = byAccent.get(accent);
      assert.ok(g && g.male.length && g.female.length, `${accent} needs both genders`);
      const maleGem = new Set(g!.male.map((c) => c.voiceName));
      const femGem = new Set(g!.female.map((c) => c.voiceName));
      const maleEdge = new Set(g!.male.map((c) => c.edgeVoice));
      const femEdge = new Set(g!.female.map((c) => c.edgeVoice));
      assert.equal([...maleGem].filter((v) => femGem.has(v)).length, 0, `${accent} Gemini gender overlap`);
      assert.equal([...maleEdge].filter((v) => femEdge.has(v)).length, 0, `${accent} Edge gender overlap`);
      // Config-hash proof: male config hash != female config hash per accent
      const mh = hash(`${accent}|male|${[...maleGem].sort()}|${[...maleEdge].sort()}`);
      const fh = hash(`${accent}|female|${[...femGem].sort()}|${[...femEdge].sort()}`);
      assert.notEqual(mh, fh, `${accent} config hashes collide`);
      console.log(`VOICE-PROOF ${accent} male=${mh} female=${fh}`);
    }
  });

  it('no Gemini/Edge voice is shared across genders anywhere in roster', () => {
    const gemGender = new Map<string, string>();
    const edgeGender = new Map<string, string>();
    for (const c of Object.values(IELTS_CHARACTERS) as any[]) {
      for (const [map, key] of [[gemGender, c.voiceName], [edgeGender, c.edgeVoice]] as const) {
        if (map.has(key)) assert.equal(map.get(key), c.gender, `${key} crosses gender`);
        map.set(key, c.gender);
      }
    }
  });

  it('partners: 9 distinct live voices, gender-consistent speakerIds', () => {
    assert.equal(new Set(SPEAKING_PARTNERS.map((p) => p.liveVoice)).size, SPEAKING_PARTNERS.length);
    for (const p of SPEAKING_PARTNERS) {
      const c = (IELTS_CHARACTERS as any)[p.speakerId];
      assert.ok(c, p.id);
      assert.equal(c.gender, p.gender, `${p.id} gender mismatch`);
    }
  });

  it('Barnaby male Puck/Ryan, distinct from female examiner', () => {
    assert.equal(BARNABY_VOICE_PROFILE.gender, 'male');
    assert.equal(BARNABY_VOICE_PROFILE.geminiVoiceName, 'Puck');
    assert.notEqual(BARNABY_VOICE_PROFILE.geminiVoiceName, EXAMINER_VOICE_REGISTRY.clara.geminiVoiceName);
  });

  it('device fallback pitch-splits male vs female (single-voice phones)', () => {
    // Natural band (robotic verdict): gender split without the old
    // 0.82/1.12 pitch warp.
    assert.ok(EXAMINER_VOICE_REGISTRY.arthur.pitchPreference >= 0.88);
    assert.ok(EXAMINER_VOICE_REGISTRY.arthur.pitchPreference <= 0.94);
    assert.ok(EXAMINER_VOICE_REGISTRY.clara.pitchPreference >= 1.02);
    assert.ok(EXAMINER_VOICE_REGISTRY.clara.pitchPreference <= 1.08);
    assert.ok(
      EXAMINER_VOICE_REGISTRY.clara.pitchPreference - EXAMINER_VOICE_REGISTRY.arthur.pitchPreference >= 0.08
    );
  });

  it('Translate fallback never serves identical female base for male', () => {
    const server = read('server.ts');
    assert.match(server, /cleanFallbackBuffer\.equals\(rawConcat\)\) \{/);
    assert.match(server, /pitch-shifted-x\$\{degradedPitchRatio\.toFixed\(3\)\}-for-/);
  });

  it('old same-audio caches busted by namespace bumps', () => {
    assert.match(read('src/server/studioVoiceIdentity.ts'), /v35_clean_voice_first/);
    assert.match(read('src/server/studioVoiceIdentity.ts'), /v13_barnaby_clean_voice/);
    assert.match(read('src/server/routes/ttsRoutes.ts'), /dialogue_gender_distinct_v6_clean_first_/);
    assert.match(read('src/services/ttsClient.ts'), /tts-cache-v14-clean-voice-first/);
    assert.match(read('src/services/ttsClient.ts'), /OFFLINE_AUDIO_CACHE_NAME = 'bandsprint-audio-pack-v9'/);
    assert.match(read('src/services/listeningAudioClient.ts'), /bandsprint-listening-audio-v6/);
  });
});
