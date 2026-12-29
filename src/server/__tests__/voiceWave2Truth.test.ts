/**
 * VOICE WAVE2 — voice truth.
 *
 * Gemini studio voices are primary (elders share); Edge locale voices and
 * degraded Translate TTS are labelled fallbacks. Personas sharing a base
 * voice (or approximating an accent, or pitch-shifted) disclose it. Gender
 * matching is word-boundary, premium device voices are chosen only within the
 * gender-verified adult pool, and child voices are never locked for adults.
 * Ear/acoustic quality is NOT TESTED here - these are contract tests only.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  VOICE_PROVIDER_ORDER,
  buildVoiceDisclosure,
  hasGenderWord,
  inferGenderFromLabel,
  isChildVoiceName,
  translateFallbackDisclosure
} from '../../config/voiceTruth.ts';
import {
  PROFESSIONAL_STUDIO_VOICES,
  BRITISH_REGIONAL_ACCENT_METADATA,
  getStudioVoiceDisclosure,
  pickPremiumVoice,
  resetLockedVoices,
  selectBestDeviceFemaleVoice,
  selectBestDeviceMaleVoice,
  EXAMINER_VOICE_REGISTRY,
  BARNABY_VOICE_PROFILE
} from '../../config/voiceConfig.ts';
import { IELTS_SPEAKERS, formatAudioVoiceLabel } from '../../services/audioService.ts';
import { getSpeakerProfile } from '../../utils/multiSpeakerAudio.ts';
import { IELTS_CHARACTERS } from '../../../server.ts';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

function fakeVoice(name: string, lang = 'en-GB', localService = false): SpeechSynthesisVoice {
  return {
    name,
    lang,
    localService,
    default: false,
    voiceURI: `fake:${name}`
  } as SpeechSynthesisVoice;
}

describe('VOICE WAVE2 — provider order', () => {
  it('Gemini studio is primary, Edge fallback, Translate degraded last', () => {
    assert.deepEqual([...VOICE_PROVIDER_ORDER], [
      'gemini-neural-tts',
      'edge-neural',
      'translate-tts-fallback'
    ]);
    assert.equal(EXAMINER_VOICE_REGISTRY.arthur.preferredCloudVoiceId, 'gemini-2.5-flash-preview-tts:Charon');
    assert.equal(EXAMINER_VOICE_REGISTRY.clara.preferredCloudVoiceId, 'gemini-2.5-flash-preview-tts:Aoede');
    assert.equal(BARNABY_VOICE_PROFILE.preferredCloudVoiceId, 'gemini-2.5-flash-preview-tts:Puck');
  });

  it('server tries Gemini studio before Edge (Edge-primary only in Gemini backoff) and labels fallbacks', () => {
    const server = read('server.ts');
    const gen = server.slice(server.indexOf('async function generateNativeNeuralEdgeMp3'));
    // Normal order: Gemini primary, Edge fallback, Translate last.
    // The only Edge-first path is the fast path when Gemini is known
    // unavailable (quota backoff / no key) — then Gemini is skipped.
    assert.match(gen, /FAST PATH: Gemini known-unavailable/);
    assert.match(gen, /if \(providerDecision\.edgePrimary && forceProvider !== 'edge-neural'\)/);
    assert.match(gen, /!providerDecision\.edgePrimary\) \{\s*\n\s*const geminiResult = await synthesizeWithGeminiNeuralTts\(/);
    const geminiIdx = gen.indexOf('const geminiResult = await synthesizeWithGeminiNeuralTts(');
    const edgeFallbackIdx = gen.indexOf('const edgeResult = await runEdgeNeuralSynthesis()');
    const translateIdx = gen.indexOf("'degraded-translate-fallback'");
    assert.ok(geminiIdx > -1 && edgeFallbackIdx > geminiIdx, 'Gemini studio must be attempted before Edge fallback');
    assert.ok(translateIdx > edgeFallbackIdx, 'Translate must be last');
    assert.match(server, /PRIMARY: Gemini AI Studio TTS/);
    assert.ok(!server.includes('gemini-3.8-flash'), 'invented Gemini model must never return');
    // Cache namespace changed so Edge-era audio is not served as Gemini-primary.
    assert.match(server, /STUDIO_CACHE_NAMESPACE/);
    assert.match(read('src/server/studioVoiceIdentity.ts'), /v31_voice_lab_distinct/);
  });

  it('style prompt is preserved on retry or labelled dropped, never silent', () => {
    const server = read('server.ts');
    assert.match(server, /Voice direction \(do not read aloud\)/);
    assert.match(server, /embedded-retry/);
    assert.match(server, /dropped-labelled/);
    assert.match(server, /style-prompt-dropped/);
    const routes = read('src/server/routes/ttsRoutes.ts');
    assert.match(routes, /X-Style-Prompt-Status/);
    assert.match(routes, /X-Voice-Provider-Order/);
    assert.match(routes, /X-Voice-Disclosure/);
    assert.match(routes, /X-Pitch-Shift-Disclosure/);
    assert.match(routes, /X-Degraded-Fallback/);
  });

  it('degraded Translate pitch shift for male personas is disclosed', () => {
    assert.match(translateFallbackDisclosure('male'), /pitch-shifted down by a per-persona ratio/);
    assert.match(translateFallbackDisclosure('female'), /female base voice pitch-shifted by a per-persona ratio/);
    const server = read('server.ts');
    assert.match(server, /pitch-shifted-x\$\{degradedPitchRatio\.toFixed\(3\)\}-for-/);
    assert.match(server, /female-base-voice/);
  });
});

describe('VOICE WAVE2 — shared persona disclosure', () => {
  it('every studio persona names its real base voices and sharing', () => {
    assert.equal(PROFESSIONAL_STUDIO_VOICES.length, 21);
    for (const persona of PROFESSIONAL_STUDIO_VOICES) {
      assert.ok(persona.edgeVoice.includes('Neural'), persona.speakerId);
      assert.ok(persona.geminiVoice.length > 0, persona.speakerId);
      const d = getStudioVoiceDisclosure(persona);
      assert.match(d.summary, /Edge locale voice \(fallback\):/);
      assert.match(d.summary, /Gemini studio voice \(primary\):/);
    }
    // Oliver's Gemini voice is unique; Natasha (Edge) shared by Freya;
    // Reginald has his own Edge Oliver voice (audit 6.4).
    const oliver = PROFESSIONAL_STUDIO_VOICES.find((v) => v.speakerId === 'speaker_17')!;
    assert.equal(getStudioVoiceDisclosure(oliver).sharedGeminiVoiceWith.length, 0);
    const freya = PROFESSIONAL_STUDIO_VOICES.find((v) => v.speakerId === 'speaker_21')!;
    assert.ok(
      getStudioVoiceDisclosure(freya).sharedEdgeVoiceWith.some((n) => n.includes('Natasha'))
    );
    const reginald = PROFESSIONAL_STUDIO_VOICES.find((v) => v.speakerId === 'speaker_23')!;
    const rd = getStudioVoiceDisclosure(reginald);
    assert.equal(reginald.edgeVoice, 'en-GB-OliverNeural');
    assert.equal(rd.sharedEdgeVoiceWith.length, 0);
    assert.match(rd.pitchShiftDisclosure || '', /-28Hz/);
  });

  it('Gemini voices are distinct per studio persona', () => {
    const gemini = new Set(PROFESSIONAL_STUDIO_VOICES.map((v) => v.geminiVoice));
    assert.equal(gemini.size, PROFESSIONAL_STUDIO_VOICES.length, 'every studio persona has its own Gemini voice');
  });

  it('Scottish/Northern/Welsh approximations are named, not hidden', () => {
    assert.match(BRITISH_REGIONAL_ACCENT_METADATA.scottish.label, /Gemini accent-directed; Edge fallback Irish en-IE/);
    assert.match(BRITISH_REGIONAL_ACCENT_METADATA.scottish.fallbackDisclosure || '', /Edge fallback accent approximation.*not a Scottish voice/);
    assert.match(BRITISH_REGIONAL_ACCENT_METADATA.northern.fallbackDisclosure || '', /Edge fallback accent approximation.*not a Northern voice/);
    assert.match(BRITISH_REGIONAL_ACCENT_METADATA.welsh_west.fallbackDisclosure || '', /not a Welsh voice/);
    assert.equal(BRITISH_REGIONAL_ACCENT_METADATA.scottish.isRegionalVoiceAvailable, true);

    const scottish = IELTS_CHARACTERS['speaker_uk_scottish_m'];
    assert.equal(scottish.edgeVoice, IELTS_CHARACTERS['speaker_15'].edgeVoice);
    assert.match(scottish.voiceDisclosure?.accentApproximation || '', /Irish en-IE/);
    assert.match(scottish.displayName, /Gemini accent-directed; Edge fallback Irish/);
    const northern = IELTS_CHARACTERS['speaker_uk_northern_f'];
    assert.match(northern.voiceDisclosure?.accentApproximation || '', /standard en-GB/);
  });

  it('server, client and studio rosters agree on base voices', () => {
    for (const persona of PROFESSIONAL_STUDIO_VOICES) {
      const serverChar = IELTS_CHARACTERS[persona.speakerId];
      assert.ok(serverChar, persona.speakerId);
      assert.equal(persona.edgeVoice, serverChar.edgeVoice, persona.speakerId);
      assert.equal(persona.geminiVoice, serverChar.voiceName, persona.speakerId);
      const client = IELTS_SPEAKERS[persona.speakerId];
      assert.ok(client, persona.speakerId);
      assert.equal(client.edgeVoiceName, serverChar.edgeVoice, persona.speakerId);
      assert.equal(client.geminiVoiceName, serverChar.voiceName, persona.speakerId);
      assert.ok(client.voiceDisclosure?.summary.includes(serverChar.edgeVoice));
    }
    for (const character of Object.values(IELTS_CHARACTERS)) {
      assert.ok(character.voiceDisclosure, character.id);
      assert.ok(!character.edgeVoice.includes('Maisie'), character.id);
      assert.ok(!character.edgeVoice.includes('AnaNeural'), character.id);
    }
  });

  it('buildVoiceDisclosure flags locale mismatch generically', () => {
    const d = buildVoiceDisclosure(
      {
        speakerId: 'x',
        personaName: 'X',
        gender: 'male',
        claimedAccent: 'Australian',
        edgeVoice: 'en-GB-RyanNeural',
        geminiVoice: 'Charon'
      },
      []
    );
    assert.match(d.accentApproximation || '', /not a native Australian voice/);
  });
});

describe('VOICE WAVE2 — gender word boundaries', () => {
  it('female/woman are not male/man', () => {
    assert.equal(inferGenderFromLabel('Female Examiner'), 'female');
    assert.equal(inferGenderFromLabel('Woman'), 'female');
    assert.equal(inferGenderFromLabel('Male Examiner'), 'male');
    assert.equal(inferGenderFromLabel('Man'), 'male');
    assert.equal(inferGenderFromLabel('Speaker 1'), null);
    assert.equal(hasGenderWord('female', 'male'), false);
    assert.equal(hasGenderWord('female', 'female'), true);
    assert.equal(hasGenderWord('male', 'female'), false);
  });

  it('multi-speaker profile does not alternate female speakers into male', () => {
    const speakers = ['Female Student', 'Male Tutor'];
    assert.equal(getSpeakerProfile('Female Student', speakers).gender, 'female');
    assert.equal(getSpeakerProfile('Male Tutor', speakers).gender, 'male');
    assert.equal(getSpeakerProfile('Woman', ['Woman', 'Man']).gender, 'female');
  });
});

describe('VOICE WAVE2 — device voice selection', () => {
  it('premium child voice is never locked for adult personas', () => {
    resetLockedVoices();
    const voices = [
      fakeVoice('Microsoft Maisie Online (Natural) - English (United Kingdom)'),
      fakeVoice('Microsoft Ryan Online (Natural) - English (United Kingdom)'),
      fakeVoice('Microsoft Sonia Online (Natural) - English (United Kingdom)')
    ];
    const male = selectBestDeviceMaleVoice(voices);
    assert.match(male.voice?.name || '', /Ryan/);
    assert.equal(male.genderVerified, true);
    resetLockedVoices();
    const female = selectBestDeviceFemaleVoice(voices);
    assert.match(female.voice?.name || '', /Sonia/);
    assert.equal(female.genderVerified, true);
    assert.equal(isChildVoiceName('Microsoft Maisie Online (Natural)'), true);
    assert.equal(pickPremiumVoice([voices[0]]), null);
  });

  it('premium opposite-gender voice does not outrank verified gender', () => {
    resetLockedVoices();
    const male = selectBestDeviceMaleVoice([
      fakeVoice('Microsoft Sonia Online (Natural) - English (United Kingdom)'),
      fakeVoice('Microsoft George - English (United Kingdom)', 'en-GB', true)
    ]);
    assert.match(male.voice?.name || '', /George/);
    resetLockedVoices();
    const female = selectBestDeviceFemaleVoice([
      fakeVoice('Microsoft Ryan Online (Natural) - English (United Kingdom)'),
      fakeVoice('Microsoft Hazel - English (United Kingdom)', 'en-GB', true)
    ]);
    assert.match(female.voice?.name || '', /Hazel/);
  });

  it('unknown-gender fallback is labelled unverified, known opposite never chosen', () => {
    resetLockedVoices();
    const male = selectBestDeviceMaleVoice([
      fakeVoice('Microsoft Sonia Online (Natural) - English (United Kingdom)'),
      fakeVoice('Mystery Voice', 'en-GB', true)
    ]);
    assert.match(male.voice?.name || '', /Mystery/);
    assert.equal(male.genderVerified, false);
    assert.match(male.disclosure, /not verified/);
    resetLockedVoices();
    const none = selectBestDeviceFemaleVoice([
      fakeVoice('Microsoft Ryan Online (Natural) - English (United Kingdom)'),
      fakeVoice('Microsoft Maisie Online (Natural) - English (United Kingdom)')
    ]);
    assert.equal(none.voice, null);
  });
});

describe('VOICE WAVE2 — accent trainer and labels', () => {
  it('trainer uses studio speakers and labels Scottish approximation', () => {
    const trainer = read('src/components/audio/ListeningAccentTrainer.tsx');
    assert.match(trainer, /speakBritish/);
    assert.match(trainer, /speaker_uk_scottish_m/);
    assert.match(trainer, /accent-directed toward Scottish/);
    assert.match(trainer, /Edge fallback approximation: Irish en-IE/);
    assert.ok(!trainer.includes('speechSynthesis.getVoices'),
      'trainer must not pick an arbitrary device voice');
    assert.match(trainer, /rate: variant\.rate/);
    assert.match(trainer, /pitch: variant\.pitch/);
  });

  it('browser fallback applies requested rate/pitch without silent cap', () => {
    const audio = read('src/services/audioService.ts');
    assert.ok(!audio.includes('Math.min(requestedRate, targetBrowserRatePref)'));
    assert.match(audio, /utt\.pitch = safeBrowserPitch/);
    const british = read('src/utils/britishVoice.ts');
    assert.match(british, /pitch: options\.pitch/);
  });

  it('voice label discloses shared/degraded/approximation states', () => {
    // Gemini primary is never a shared fallback (legacy status normalised).
    assert.equal(
      formatAudioVoiceLabel({
        isConfirmed: true,
        actualVoice: 'gemini-2.5-flash-preview-tts:Charon',
        provider: 'gemini-neural-tts',
        fallbackStatus: 'gemini-shared-voice-fallback'
      }),
      'Practice audio uses studio computer voices, not real exam recordings.'
    );
    assert.match(
      formatAudioVoiceLabel({
        isConfirmed: true,
        actualVoice: 'gemini-2.5-flash-preview-tts:Charon',
        provider: 'gemini-neural-tts',
        fallbackStatus: 'gemini-shared-elder-voice'
      }),
      /elder persona sharing a studio voice/
    );
    assert.match(
      formatAudioVoiceLabel({
        isConfirmed: true,
        actualVoice: 'translate-tts:en-GB:x:female-base-voice:pitch-shifted-x0.78-for-male-persona',
        provider: 'translate-tts-fallback',
        fallbackStatus: 'degraded-translate-fallback',
        pitchShiftDisclosure: translateFallbackDisclosure('male')
      }),
      /degraded fallback computer voice \(pitch-shifted\)/
    );
    assert.match(
      formatAudioVoiceLabel({
        isConfirmed: true,
        actualVoice: 'en-IE-ConnorNeural',
        provider: 'edge-neural',
        fallbackStatus: 'edge-fallback',
        accentApproximation: 'Accent approximation: Irish voice'
      }),
      /accent approximation/
    );
  });

  it('studio UI renders disclosure on persona cards', () => {
    assert.match(read('src/components/profile/AccentAndVoiceStudioPanel.tsx'), /getStudioVoiceDisclosure\(voice\)\.summary/);
    assert.match(read('src/components/audio/AccentAuditionModal.tsx'), /getStudioVoiceDisclosure\(voice\)\.summary/);
  });
});
