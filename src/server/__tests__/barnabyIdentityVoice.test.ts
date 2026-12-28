import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BARNABY_VOICE_PROFILE, BARNABY_VOICE_SAMPLES } from '../../config/voiceConfig';
import { BARNABY_VISUAL_REFERENCE } from '../../config/avatarReferenceRegistry';

test('Barnaby voice matches purple fox/cat character', () => {
  assert.match(BARNABY_VISUAL_REFERENCE.appearance, /purple fox\/cat/i);
  assert.doesNotMatch(BARNABY_VISUAL_REFERENCE.appearance, /dragon|owl/i);
  assert.equal(BARNABY_VOICE_PROFILE.gender, 'male');
  assert.equal(BARNABY_VOICE_PROFILE.geminiVoiceName, 'Puck');
  assert.equal(BARNABY_VOICE_PROFILE.edgeNeuralVoiceId, 'en-GB-RyanNeural');
  assert.match(BARNABY_VOICE_PROFILE.styleInstruction, /purple fox\/cat/i);
  assert.match(BARNABY_VOICE_PROFILE.styleInstruction, /clever/i);
  assert.match(BARNABY_VOICE_PROFILE.styleInstruction, /young-adult/i);
  assert.match(BARNABY_VOICE_PROFILE.styleInstruction, /playful/i);
  assert.doesNotMatch(BARNABY_VOICE_PROFILE.styleInstruction, /dragon|owl|old professor(?!.*never)/i);
  assert.equal(BARNABY_VOICE_SAMPLES.length, 3);
  const server = fs.readFileSync(new URL('../../../server.ts', import.meta.url), 'utf8');
  assert.match(fs.readFileSync(new URL('../studioVoiceIdentity.ts', import.meta.url), 'utf8'), /v10_barnaby_foxcat_studio/);
  assert.doesNotMatch(server, /sky-blue baby dragon|barnaby_dragon/i);
  assert.match(server, /speaker_barnaby: \{[\s\S]*?edgeVoice: 'en-GB-RyanNeural',\s+voiceName: 'Puck'/);
  const profile = fs.readFileSync(new URL('../../components/pages/ProfilePage.tsx', import.meta.url), 'utf8');
  assert.match(profile, /barnaby-voice-preview/);
});
