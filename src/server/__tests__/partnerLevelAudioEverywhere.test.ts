import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');
function tsxFiles(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((n) => {
    const p = join(dir, n);
    return statSync(join(root, p)).isDirectory() ? tsxFiles(p) : p.endsWith('.tsx') ? [p] : [];
  });
}
describe('partner-level audio everywhere', () => {
  it('no component uses raw device SpeechSynthesisUtterance', () => {
    for (const f of tsxFiles('src/components')) assert.doesNotMatch(read(f), /new SpeechSynthesisUtterance/, f);
  });
  it('speakWithWebSpeech routes to studio, not device synth', () => {
    const s = read('src/utils/britishVoice.ts');
    const body = s.slice(s.indexOf('export function speakWithWebSpeech'), s.indexOf('Speaks a single text passage'));
    assert.match(body, /speakBritish\(/);
    assert.doesNotMatch(body, /SpeechSynthesisUtterance/);
    assert.match(body, /partner_conversation/);
  });
  it('diagnostic dialogue is studio multi-speaker', () => {
    const s = read('src/components/diagnostic/DiagnosticTest.tsx');
    assert.match(s, /speakDialogue\(/);
    assert.doesNotMatch(s, /SpeechSynthesisUtterance/);
  });
  it('server style is natural human for every profile + cache bust', () => {
    const s = read('server.ts');
    assert.match(s, /STUDIO_CACHE_NAMESPACE/);
    assert.match(read('src/server/studioVoiceIdentity.ts'), /v29_distinct_persona_studio/);
    assert.match(s, /never flat or robotic/);
    assert.match(s, /Partner-level live-call quality/);
  });
  it('conversational profiles at natural partner pace', async () => {
    const { SPEECH_DELIVERY_PROFILES } = await import('../../config/speechDirection');
    assert.equal(SPEECH_DELIVERY_PROFILES.natural_conversation.rateOffsetPercent, 0);
    assert.equal(SPEECH_DELIVERY_PROFILES.listening_dialogue.rateOffsetPercent, 0);
    assert.equal(SPEECH_DELIVERY_PROFILES.partner_conversation.rateOffsetPercent, 0);
  });
});
