import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SPEAKING_PARTNERS } from '../../utils/speakingPartners';
import { buildPartnerCallPath, PARTNER_SELECTION_PATH, PARTNER_CALL_PATH } from '../../utils/livePartnerCall';
import { partnerCallParamsFromSearch, resolvePath, isKnownRoute } from '../../router/useAppRouter';
import { PROFESSIONAL_STUDIO_VOICES } from '../../config/voiceConfig';

const read = (p: string) => fs.readFileSync(p, 'utf8');

describe('partner selection and call are separate pages', () => {
  it('routes exist and resolve with partner/mode/difficulty preserved', () => {
    assert.ok(isKnownRoute(PARTNER_SELECTION_PATH));
    assert.ok(isKnownRoute(PARTNER_CALL_PATH));
    const path = buildPartnerCallPath('william', 'part1', 'challenge');
    assert.equal(path, '/learn/coaches/partners/call?partner=william&mode=part1&difficulty=challenge');
    assert.equal(resolvePath(path), path);
    assert.deepEqual(partnerCallParamsFromSearch('?partner=william&mode=part1&difficulty=challenge'),
      { partner: 'william', mode: 'part1', difficulty: 'challenge' });
  });

  it('junk query values are dropped, never propagated', () => {
    assert.deepEqual(partnerCallParamsFromSearch('?partner=<script>&mode=hack&difficulty=../../etc'),
      { partner: undefined, mode: undefined, difficulty: undefined });
    assert.equal(resolvePath('/learn/coaches/partners/call?partner=william&token=secret'),
      '/learn/coaches/partners/call?partner=william');
  });

  it('selection page has no call/chat; call page has no selection grid', () => {
    const panel = read('src/components/coaches/SpeakingPartnersPanel.tsx');
    const selection = panel.slice(panel.indexOf('export const PartnerSelectionPage'), panel.indexOf('export const PartnerCallPage'));
    assert.match(selection, /Choose your speaking partner/);
    assert.match(selection, /Hear \{first\}/);
    assert.match(selection, /buildPartnerCallPath/);
    assert.doesNotMatch(selection, /LivePartnerCall/);
    assert.doesNotMatch(selection, /chat turn-by-turn/);
    const call = panel.slice(panel.indexOf('export const PartnerCallPage'));
    assert.match(call, /LivePartnerCall/);
    assert.match(call, /All partners/);
    assert.doesNotMatch(call, /SPEAKING_PARTNERS\.map/);
  });

  it('correction cards are collapsed rows so chat stays visible', () => {
    const panel = read('src/components/coaches/SpeakingPartnersPanel.tsx');
    const live = read('src/components/coaches/LivePartnerCall.tsx');
    for (const src of [panel, live]) {
      assert.match(src, /<details/);
      assert.match(src, /<summary/);
      assert.doesNotMatch(src, /<details[^>]*\bopen\b/);
    }
    // Live transcript interleaves turns + corrections in one timeline,
    // never corrections as a block after all turns.
    assert.match(live, /timeline\.map/);
    assert.doesNotMatch(live, /corrections\.map/);
    assert.doesNotMatch(live, /turns\.map/);
  });
});

describe('voice preview matches the actual live voice', () => {
  it('every partner preview speaker uses the same Gemini voice as the live call', () => {
    for (const p of SPEAKING_PARTNERS) {
      const studio = PROFESSIONAL_STUDIO_VOICES.find((v: any) => v.speakerId === p.speakerId);
      assert.ok(studio, `${p.id} speaker ${p.speakerId} in studio registry`);
      assert.equal((studio as any).geminiVoice, p.liveVoice,
        `${p.id} preview voice must equal live voice ${p.liveVoice}`);
    }
  });

  it('preview uses conversational delivery at saved pace, not examiner style', () => {
    const panel = read('src/components/coaches/SpeakingPartnersPanel.tsx');
    assert.match(panel, /deliveryProfile: 'partner_conversation'/);
    assert.match(panel, /rate: getPreferredSpeakingRate\(\)/);
    assert.match(panel, /accent: partner\.accent/);
    const server = read('server.ts');
    assert.match(server, /deliveryProfileId === 'partner_conversation'/);
    assert.match(server, /never formal, never examiner-like/);
  });

  it('coaches trainers use studio voice, not raw device speechSynthesis', () => {
    const coaches = read('src/components/pages/CoachesPage.tsx');
    assert.doesNotMatch(coaches, /SpeechSynthesisUtterance/);
    assert.match(coaches, /audioService\.speakText/);
    assert.match(coaches, /onNavigate\('\/learn\/coaches\/partners'\)/);
  });
});
