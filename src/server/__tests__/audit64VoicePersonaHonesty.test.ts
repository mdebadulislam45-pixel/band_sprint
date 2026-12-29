/**
 * Audit 6.4 — voice persona registry/labels/honesty.
 * Fenrir was sold as British Reginald / Australian William / North
 * American Roger and Leda as Australian Freya / NZ Molly; "21 voices,
 * 6 accents" counted personas, not distinct voices. Contract tests
 * only: ear quality NOT TESTED.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PROFESSIONAL_STUDIO_VOICES,
  STUDIO_VOICE_COUNTS,
  getStudioVoiceDisclosure
} from '../../config/voiceConfig.ts';
import {
  distinctVoiceCounts,
  edgeBaseVoiceHash,
  edgeConfigHash,
  geminiConfigHash,
  type PersonaVoiceConfig
} from '../../config/voiceTruth.ts';
import { SPEAKING_PARTNERS } from '../../utils/speakingPartners.ts';
import { IELTS_SPEAKERS } from '../../services/audioService.ts';
import { IELTS_CHARACTERS, EDGE_PERSONA_PROSODY } from '../../../server.ts';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const byId = (id: string) => PROFESSIONAL_STUDIO_VOICES.find((v) => v.speakerId === id)!;
const configs: PersonaVoiceConfig[] = PROFESSIONAL_STUDIO_VOICES.map((v) => ({
  speakerId: v.speakerId,
  gender: v.gender,
  claimedAccent: v.accent,
  geminiVoice: v.geminiVoice,
  edgeVoice: v.edgeVoice,
  edgePitchHz: v.edgeProsody.pitchHz,
  edgeRateOffset: v.edgeProsody.rateOffset
}));

describe('audit 6.4 — no undisclosed Fenrir/Leda sharing', () => {
  it('Fenrir is William only; Leda is Molly only, across all registries', () => {
    for (const [name, voices] of [
      ['studio', PROFESSIONAL_STUDIO_VOICES.map((v) => [v.speakerId, v.geminiVoice])],
      ['server', Object.values(IELTS_CHARACTERS).map((c) => [c.id, c.voiceName])],
      ['client', Object.values(IELTS_SPEAKERS).map((s) => [s.id, s.geminiVoiceName])]
    ] as const) {
      assert.deepEqual(voices.filter(([, v]) => v === 'Fenrir').map(([id]) => id), ['speaker_06'], name);
      assert.deepEqual(voices.filter(([, v]) => v === 'Leda').map(([id]) => id), ['speaker_14'], name);
    }
    assert.equal(byId('speaker_23').geminiVoice, 'Schedar'); // Reginald, not Fenrir
    assert.equal(byId('speaker_24').geminiVoice, 'Iapetus'); // Roger, not Fenrir
    assert.equal(byId('speaker_21').geminiVoice, 'Vindemiatrix'); // Freya, not Leda
    assert.equal(SPEAKING_PARTNERS.find((p) => p.id === 'william')!.liveVoice, 'Fenrir');
  });

  it('every studio persona has a distinct Gemini config hash', () => {
    const hashes = configs.map(geminiConfigHash);
    assert.equal(new Set(hashes).size, hashes.length);
    assert.equal(STUDIO_VOICE_COUNTS.distinctGeminiVoices, STUDIO_VOICE_COUNTS.personas);
  });

  it('preset labels never sell a voice as another accent/persona', () => {
    for (const rel of [
      'src/server/ai/geminiSmartServices.ts',
      'src/components/ai/LiveVoiceConversationPanel.tsx',
      'src/components/ai/LiveTranslationPanel.tsx',
      'src/components/pages/AIToolsPage.tsx'
    ]) {
      const src = read(rel);
      assert.doesNotMatch(src, /Fenrir · British|Fenrir \/ British|Arthur \/ Fenrir/, rel);
      assert.doesNotMatch(src, /Leda · Irish|Aoede · Australian|Callirrhoe · Bangla/, rel);
    }
    assert.match(read('src/server/ai/geminiSmartServices.ts'), /Fenrir · William \(Australian\)/);
    assert.match(read('src/server/ai/geminiSmartServices.ts'), /Leda · Molly \(New Zealand\)/);
  });
});

describe('audit 6.4 — Edge distinct voice+prosody, shared only where unavoidable', () => {
  it('distinct Edge config hashes for every studio persona', () => {
    const hashes = configs.map(edgeConfigHash);
    assert.equal(new Set(hashes).size, hashes.length, hashes.join(','));
    assert.equal(STUDIO_VOICE_COUNTS.distinctEdgeConfigs, STUDIO_VOICE_COUNTS.personas);
  });

  it('shared Edge base voices are exactly the disclosed unavoidable pairs', () => {
    const byHash = new Map<string, string[]>();
    for (const c of configs) {
      byHash.set(edgeBaseVoiceHash(c), [...(byHash.get(edgeBaseVoiceHash(c)) || []), c.speakerId]);
    }
    const shared = [...byHash.values()].filter((ids) => ids.length > 1).map((ids) => ids.sort().join('+')).sort();
    // en-AU catalogue has one female voice; en-IE one male voice.
    assert.deepEqual(shared, ['speaker_07+speaker_21', 'speaker_15+speaker_26']);
    assert.equal(STUDIO_VOICE_COUNTS.distinctEdgeBaseVoices, STUDIO_VOICE_COUNTS.personas - 2);
    for (const id of ['speaker_21', 'speaker_26']) {
      const d = getStudioVoiceDisclosure(byId(id));
      assert.ok(d.sharedEdgeVoiceWith.length > 0, id);
      assert.match(d.edgeSummary, /distinct prosody on the shared base voice, not a distinct base voice/);
    }
  });

  it('Irish Emily is native en-IE; Reginald/Eleanor have own en-GB voices', () => {
    assert.equal(byId('speaker_16').edgeVoice, 'en-IE-EmilyNeural');
    assert.match(getStudioVoiceDisclosure(byId('speaker_16')).edgeSummary, /en-IE-EmilyNeural/);
    assert.equal(byId('speaker_23').edgeVoice, 'en-GB-OliverNeural');
    assert.equal(byId('speaker_18').edgeVoice, 'en-GB-HollieNeural');
    // William/Graham same-speaker family is disclosed, not sold as unrelated.
    assert.match(getStudioVoiceDisclosure(byId('speaker_06')).edgeSummary, /William voice family/);
    assert.match(getStudioVoiceDisclosure(byId('speaker_25')).edgeSummary, /William voice family/);
  });

  it('client edgeProsody mirrors the server prosody actually applied', () => {
    for (const v of PROFESSIONAL_STUDIO_VOICES) {
      const server = IELTS_CHARACTERS[v.speakerId];
      const prosody = EDGE_PERSONA_PROSODY[v.speakerId];
      assert.ok(server && prosody, v.speakerId);
      assert.equal(v.edgeVoice, server.edgeVoice, v.speakerId);
      assert.equal(v.geminiVoice, server.voiceName, v.speakerId);
      assert.equal(v.edgeProsody.pitchHz, prosody.pitchHz, v.speakerId);
      assert.equal(
        v.edgeProsody.rateOffset,
        prosody.rateOffset + (server.defaultRateOffset ?? 0),
        v.speakerId
      );
    }
  });

  it('full-roster sharing is disclosed, never counted distinct', () => {
    const all = Object.values(IELTS_CHARACTERS);
    const counts = distinctVoiceCounts(all.map((c) => ({
      speakerId: c.id,
      gender: c.gender,
      claimedAccent: c.accent,
      geminiVoice: c.voiceName || '',
      edgeVoice: c.edgeVoice,
      edgePitchHz: EDGE_PERSONA_PROSODY[c.id]?.pitchHz ?? 0,
      edgeRateOffset: (EDGE_PERSONA_PROSODY[c.id]?.rateOffset ?? 0) + (c.defaultRateOffset ?? 0)
    })));
    assert.ok(counts.distinctGeminiVoices < counts.personas, 'catalogue sharing exists and is not hidden');
    assert.equal(counts.distinctEdgeConfigs, counts.personas, 'every persona config distinct');
    for (const c of all) assert.ok(c.voiceDisclosure?.summary.length, c.id);
  });
});

describe('audit 6.4 — counts and partner honesty', () => {
  it('counts derive from distinct voices, not personas', () => {
    assert.deepEqual(STUDIO_VOICE_COUNTS, distinctVoiceCounts(configs));
    assert.equal(STUDIO_VOICE_COUNTS.accentTargets, 6);
    for (const rel of [
      'src/components/profile/AccentAndVoiceStudioPanel.tsx',
      'src/components/audio/AccentAuditionModal.tsx',
      'src/components/pages/ProfilePage.tsx'
    ]) {
      const src = read(rel);
      assert.match(src, /STUDIO_VOICE_COUNTS\.distinctGeminiVoices/, rel);
      assert.match(src, /STUDIO_VOICE_COUNTS\.distinctEdgeBaseVoices/, rel);
      assert.doesNotMatch(src, /\b21 (voices|personas)\b|\b6 accents\b/, rel);
    }
  });

  it('partners: distinct within partners; Nasrin sharing with Eleanor disclosed', () => {
    assert.equal(new Set(SPEAKING_PARTNERS.map((p) => p.liveVoice)).size, SPEAKING_PARTNERS.length);
    assert.equal(new Set(SPEAKING_PARTNERS.map((p) => p.speakerId)).size, SPEAKING_PARTNERS.length);
    const nasrin = SPEAKING_PARTNERS.find((p) => p.id === 'nasrin')!;
    assert.match(nasrin.accent, /shared with Eleanor Vance/);
    for (const p of SPEAKING_PARTNERS) {
      const studio = byId(p.speakerId);
      assert.equal(studio.geminiVoice, p.liveVoice, p.id);
    }
  });
});
