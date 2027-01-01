/**
 * Reaudit 6.1 fixes (support contact, ghost voice text, stale Listening
 * 0.0, Pronounce Page count, partner-chat grammar). Contract tests only;
 * ear/device behaviour is NOT TESTED here.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PROFESSIONAL_STUDIO_VOICES, getStudioVoiceDisclosure } from '../../config/voiceConfig.ts';
import { IELTS_SPEAKERS } from '../../services/audioService.ts';
import { IELTS_CHARACTERS } from '../../../server.ts';
import { deriveSkillBands } from '../../utils/studentNumbers.ts';
import { describeExamHistoryDisplay } from '../../utils/userStorage.ts';
import { deriveWeakestSkills } from '../../utils/barnabyAgent.ts';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('reaudit 6.1 — support contact honesty', () => {
  it('no invented mailbox; working in-app routes are listed', () => {
    const page = read('src/components/pages/SupportPage.tsx');
    // No support email exists in legal/support pages, so none is invented.
    assert.doesNotMatch(page, /mailto:|support@|mdebadulislam45/);
    assert.match(page, /does not have a support mailbox connected yet/);
    assert.doesNotMatch(page, /href="\/profile\/help"/, 'one canonical /support route');
    assert.match(page, /href="\/profile\/settings"/);
    assert.match(page, /href="\/login"/);
    assert.match(page, /export their data and delete their account/);
    const modal = read('src/components/commercial/ContactSupportModal.tsx');
    assert.doesNotMatch(modal, /mailto:|support@/);
    assert.match(modal, /href="\/profile\/settings"/);
  });
});

describe('reaudit 6.1 — ghost voice text', () => {
  it('no disclosure summary names Alistair or a Northern UK group', () => {
    for (const persona of PROFESSIONAL_STUDIO_VOICES) {
      const d = getStudioVoiceDisclosure(persona);
      assert.doesNotMatch(d.summary, /Alistair|Northern UK/, persona.speakerId);
    }
    for (const sp of Object.values(IELTS_SPEAKERS)) {
      assert.ok(sp.voiceDisclosure, sp.id);
      assert.doesNotMatch(sp.voiceDisclosure!.summary, /Alistair|Northern UK/, sp.id);
    }
    for (const c of Object.values(IELTS_CHARACTERS)) {
      assert.ok(c.voiceDisclosure, c.id);
      assert.doesNotMatch(c.voiceDisclosure!.summary, /Alistair|Northern UK/, c.id);
    }
    // Sharing is still disclosed, just without ghost names.
    const declan = PROFESSIONAL_STUDIO_VOICES.find((v) => v.speakerId === 'voice_v2_ie_m')!;
    assert.match(getStudioVoiceDisclosure(declan).summary, /shared with|also used/);
    // Shadowing voice picker only offers studio personas.
    const shadowing = read('src/components/speaking/ShadowingPractice.tsx');
    assert.doesNotMatch(shadowing, /Alistair/);
  });

  it('personas/shared-underlying wording is unified', () => {
    const profile = read('src/components/pages/ProfilePage.tsx');
    assert.match(profile, /studio personas \(\{STUDIO_VOICE_COUNTS\.distinctGeminiVoices\} distinct Gemini voices/);
    assert.doesNotMatch(profile, /studio neural voices/);
    assert.match(
      read('src/components/profile/AccentAndVoiceStudioPanel.tsx'),
      /shared base voices disclosed per card, never counted as distinct/
    );
    assert.match(
      read('src/components/audio/AccentAuditionModal.tsx'),
      /shared base voices disclosed on each card, never counted as distinct/
    );
  });
});

describe('reaudit 6.1 — 0.0 displays as Not assessed', () => {
  const zeroListeningHistory = [
    {
      id: 'zero-l',
      timestamp: 1_700_000_000_000,
      examType: 'listening_only',
      listeningBand: 0.0,
      correctCount: 0,
      totalQuestions: 40,
      completedSkills: { listening: true, reading: false, writing: false, speaking: false }
    }
  ] as never[];

  it('shared display derivation maps Listening 0.0 to null', () => {
    const derived = deriveSkillBands({ examHistory: zeroListeningHistory });
    assert.equal(derived.skillBands.listening, null);
    assert.equal(derived.skillBands.reading, null);
  });

  it('mock/history descriptor reads Not assessed, never Band 0.0', () => {
    const desc = describeExamHistoryDisplay(zeroListeningHistory[0] as never, 1);
    assert.equal(desc.lBand, null);
    assert.doesNotMatch(desc.skillSummaryParts.join(' '), /0\.0/);
    assert.equal(desc.statusNote, 'Not assessed');
  });

  it('Barnaby weakest-skill grounding ignores a 0.0 band', () => {
    assert.deepEqual(
      deriveWeakestSkills({ listening: 0.0, reading: null, writing: null, speaking: null }),
      []
    );
    const store = read('src/services/barnabyCompanionStore.ts');
    assert.match(store, /displayBand\(agg\.skills\.listening\.latest\)/);
    assert.match(store, /'Listening: Not assessed'/);
  });

  it('home/scorecard surfaces gate on > 0', () => {
    assert.match(read('src/components/home/AIBandScorecard.tsx'), /skillBands\?\.listening, 0\.5/);
    const home = read('src/components/home/HomeExtendedBlocks.tsx');
    assert.match(home, /historyLatest > 0/);
    assert.match(home, /source: 'Not assessed'/);
  });
});

describe('reaudit 6.1 — Pronounce Page count + partner grammar', () => {
  it('count derives from actual page items, no 20 cap', () => {
    const toolbar = read('src/components/vocab/LexicalAudioToolbar.tsx');
    assert.doesNotMatch(toolbar, /slice\(0, 20\)|Math\.min\(items\.length, 20\)/);
    assert.match(toolbar, /Pronounce Page \(\{items\.length\}/);
    // VocabDeck passes the visible page (48), not the whole filtered deck.
    assert.match(read('src/components/VocabDeck.tsx'), /items=\{visibleListCards\.map/);
  });

  it('partner chat template grammar', () => {
    const panel = read('src/components/coaches/SpeakingPartnersPanel.tsx');
    assert.doesNotMatch(panel, /Next one question is below/);
    assert.match(panel, /The next question is below/);
  });
});
