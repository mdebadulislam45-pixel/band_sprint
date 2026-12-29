import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PROFESSIONAL_STUDIO_VOICES, STUDIO_VOICE_COUNTS } from '../../config/voiceConfig.ts';
import { IELTS_CHARACTERS, EDGE_PERSONA_PROSODY } from '../../../server.ts';

test('new roster: 12 voices, 6 accents x M/F, no old names', () => {
  assert.equal(PROFESSIONAL_STUDIO_VOICES.length, 12);
  const old = /Pendelton|Sterling|Reginald|Seamus|Graham|Elder|Grandpa/;
  for (const v of PROFESSIONAL_STUDIO_VOICES) assert.ok(!old.test(v.name), v.name);
  for (const accent of ['British','Australian','American','Canadian','New Zealand','Irish']) {
    assert.equal(PROFESSIONAL_STUDIO_VOICES.filter(v=>v.accent===accent&&v.gender==='male').length,1,accent);
    assert.equal(PROFESSIONAL_STUDIO_VOICES.filter(v=>v.accent===accent&&v.gender==='female').length,1,accent);
  }
});
test('distinct gemini + edge config each; server mirror exists', () => {
  assert.equal(new Set(PROFESSIONAL_STUDIO_VOICES.map(v=>v.geminiVoice)).size,12);
  assert.equal(new Set(PROFESSIONAL_STUDIO_VOICES.map(v=>`${v.edgeVoice}:${v.edgeProsody.pitchHz}:${v.edgeProsody.rateOffset}`)).size,12);
  assert.equal(STUDIO_VOICE_COUNTS.personas,12);
  for (const v of PROFESSIONAL_STUDIO_VOICES) {
    const s = IELTS_CHARACTERS[v.speakerId];
    assert.ok(s, v.speakerId);
    assert.equal(s.edgeVoice, v.edgeVoice);
    assert.equal(s.voiceName, v.geminiVoice);
    assert.deepEqual(EDGE_PERSONA_PROSODY[v.speakerId], v.edgeProsody);
  }
});
test('mobile save renews session; server accepts provider tokens', () => {
  const client = fs.readFileSync(new URL('../../services/authService.ts', import.meta.url),'utf8');
  assert.match(client, /savePhoneNumber[\s\S]*ensureServerSessionOnce/);
  const server = fs.readFileSync(new URL('../routes/authRoutes.ts', import.meta.url),'utf8');
  assert.match(server, /resolvePhoneAuth/);
  assert.match(server, /x-firebase-id-token/);
});
