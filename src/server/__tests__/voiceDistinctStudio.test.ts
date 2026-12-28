import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server = fs.readFileSync(new URL('../../../server.ts', import.meta.url), 'utf8');
describe('distinct studio voices', () => {
  it('uses real Gemini TTS models, never invented ones', () => {
    assert.match(server, /gemini-2\.5-flash-preview-tts/);
    assert.doesNotMatch(server, /gemini-3\.8-flash(-lite)?-tts/);
  });
  it('accent/gender personas map to distinct Gemini voices', () => {
    const pairs = [...server.matchAll(/id: '(speaker_[^']+)',[\s\S]*?voiceName: '([A-Za-z]+)',\s*\n\s*accent: '([^']+)',(?:\s*\n\s*accentCode: '[^']+',)?\s*\n\s*gender: '(male|female)'/g)]
      .map(m => ({ id: m[1], voice: m[2], accent: m[3], gender: m[4] }));
    assert.ok(pairs.length >= 30, `personas ${pairs.length}`);
    const main = pairs.filter(p => !/speaker_2[3-6]/.test(p.id));
    const voices = new Set(main.map(p => p.voice));
    assert.ok(voices.size >= 28, `distinct voices ${voices.size}`);
    const combos = new Set(main.map(p => `${p.accent}/${p.gender}/${p.voice}`));
    assert.equal(combos.size, main.length);
  });
  it('Gemini studio primary, style direction embedded, cache namespace bumped', () => {
    assert.match(server, /PRIMARY: Gemini AI Studio TTS/);
    assert.match(server, /Read aloud with this voice direction/);
    assert.match(server, /STUDIO_CACHE_NAMESPACE/);
    assert.match(fs.readFileSync(new URL('../studioVoiceIdentity.ts', import.meta.url), 'utf8'), /v29_distinct_persona_studio/);
  });
});
