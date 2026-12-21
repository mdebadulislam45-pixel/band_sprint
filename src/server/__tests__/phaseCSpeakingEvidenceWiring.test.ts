import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

// Phase C5: every remaining Speaking surface must attach recorded-audio
// evidence on its spoken path and withhold it on typed/edited/sample paths,
// so the Prompt 10 server gate can award bands only for real speech.

const root = join(process.cwd());

function read(rel: string): string {
  return readFileSync(join(root, rel), 'utf8');
}

const SURFACES: Array<{ name: string; file: string }> = [
  { name: 'CueScratchpad', file: 'src/components/CueScratchpad.tsx' },
  { name: 'LiveMockTest', file: 'src/components/LiveMockTest.tsx' },
  { name: 'VoiceExaminer', file: 'src/components/VoiceExaminer.tsx' },
  { name: 'SpeakingLabPage', file: 'src/components/pages/SpeakingLabPage.tsx' },
  {
    name: 'LiveAvatarSpeakingPartner',
    file: 'src/components/speaking/LiveAvatarSpeakingPartner.tsx',
  },
  {
    name: 'SprintLibraryPage',
    file: 'src/server/components/sprint/SprintLibraryPage.tsx',
  },
];

for (const surface of SURFACES) {
  test(`${surface.name} converts recorded audio to evidence`, () => {
    const src = read(surface.file);
    assert.match(src, /audioBlobToEvidence/, `${surface.name} must use audioBlobToEvidence`);
    assert.match(src, /audioEvidence/, `${surface.name} must pass audioEvidence`);
  });

  test(`${surface.name} labels typed text unscored`, () => {
    const src = read(surface.file);
    assert.match(
      src,
      /typed (notes|text|or edited text)[^'"]*unscored|unscored practice/i,
      `${surface.name} must label typed input unscored`
    );
  });
}

test('shared recorder surfaces use SpeakingRecorder', () => {
  for (const file of [
    'src/components/CueScratchpad.tsx',
    'src/components/LiveMockTest.tsx',
    'src/components/VoiceExaminer.tsx',
    'src/components/pages/SpeakingLabPage.tsx',
    'src/components/speaking/LiveAvatarSpeakingPartner.tsx',
  ]) {
    assert.match(read(file), /SpeakingRecorder/, `${file} must use SpeakingRecorder`);
  }
});

test('typed edits invalidate recorded capture', () => {
  assert.match(read('src/components/CueScratchpad.tsx'), /discard\(\)/);
  assert.match(
    read('src/components/LiveMockTest.tsx'),
    /delete captureByQIdRef\.current\[qId\]/
  );
  assert.match(
    read('src/server/components/sprint/SprintLibraryPage.tsx'),
    /delete speakingBlobsRef\.current\[qKey\]/
  );
  assert.match(
    read('src/components/speaking/LiveAvatarSpeakingPartner.tsx'),
    /Sample-clicked text was never spoken/
  );
  // Mixed existing-text prefix + new speech is ineligible on both surfaces
  // that append recognition to pre-existing text.
  assert.match(
    read('src/components/speaking/LiveAvatarSpeakingPartner.tsx'),
    /captureEligible \? 'spoken' : 'typed'/
  );
  assert.match(
    read('src/server/components/sprint/SprintLibraryPage.tsx'),
    /capture!\.eligible/
  );
});

test('no fabricated Speaking duration or WPM remains on wired surfaces', () => {
  assert.doesNotMatch(
    read('src/components/pages/SpeakingLabPage.tsx'),
    /Math\.round\(words \/ 2\.2\)/
  );
  assert.doesNotMatch(
    read('src/components/speaking/LiveAvatarSpeakingPartner.tsx'),
    /Math\.min\(185, Math\.max\(85/
  );
});

test('Prompt 10 server gate is not weakened', () => {
  const gate = read('src/utils/speakingAudioEvidence.ts');
  assert.match(gate, /validateRecordedAudioEvidence/);
  assert.match(gate, /MIN_RECORDED_AUDIO_BYTES = 2048/);
  const service = read('src/services/SpeakingEvaluationService.ts');
  assert.match(service, /audioEvidence/);
});
