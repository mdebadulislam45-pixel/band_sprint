import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ACADEMIC_COLLOCATION_COUNT,
  SPELLING_TRAP_COUNT,
  VOCAB_ITEM_COUNT
} from '../../utils/contentCounts';
import { ACADEMIC_COLLOCATIONS } from '../../data/collocationsData';
import { IELTS_SPELLING_TRAPS } from '../../data/ieltsSpellingData';
import { ALL_COMBINED_VOCAB } from '../../components/VocabDeck';
import { deriveVaultCounts, resolveTargetBand } from '../../utils/studentNumbers';
import type { MistakeItem } from '../../types';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const readSrc = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

const TARGET_BYPASS_FILES = [
  'src/components/cdielts/CDIELTSSpeakingSuite.tsx',
  'src/components/cdielts/CDIELTSWritingExamRoom.tsx',
  'src/components/reports/PrintablePracticeReportModal.tsx',
  'src/components/speaking/FullExamSpeakingSimPanel.tsx',
  'src/components/pages/AIToolsPage.tsx'
];

describe('target band bypasses resolve through studentNumbers', () => {
  it('no surface reads the profile target alone with a 7.5 fallback', () => {
    for (const rel of TARGET_BYPASS_FILES) {
      const src = readSrc(rel);
      assert.match(src, /resolveTargetBand\(\{/, rel);
      assert.match(src, /diagnostic: .*targetBand/, rel);
      assert.match(src, /survey: loadOnboardingSurvey\(\)\?\.targetBand/, rel);
      assert.doesNotMatch(src, /progress\?\.targetBand \|\| 7\.5/, rel);
      assert.doesNotMatch(src, /progress\?\.targetBand \?\? 7\.5/, rel);
    }
  });

  it('survey-only goal wins; profile beats diagnostic; unset stays labelled default', () => {
    assert.equal(resolveTargetBand({ survey: 6.5 }).band, 6.5);
    assert.equal(resolveTargetBand({ diagnostic: 8.0, profile: 7.0, survey: 6.5 }).band, 7.0);
    assert.equal(resolveTargetBand({ profile: 0 }).isDefault, true);
    // Printable report + speaking-sim PDF omit the default instead of
    // printing 7.5 as the learner's goal.
    assert.match(
      readSrc('src/components/reports/PrintablePracticeReportModal.tsx'),
      /targetBand: targetIsDefault \? undefined : targetBand/
    );
    assert.match(
      readSrc('src/components/speaking/FullExamSpeakingSimPanel.tsx'),
      /resolved\.isDefault \? undefined : resolved\.band/
    );
  });

  it('Progress heading never presents the default as a chosen goal', () => {
    const progress = readSrc('src/components/pages/ProgressPage.tsx');
    assert.match(progress, /derivedBands\.targetIsDefault/);
    assert.match(progress, /Set your target band to track your gap/);
    assert.match(progress, /derivedBands\.targetSource/);
  });
});

describe('vault sample counts', () => {
  const sample = {
    id: 'sample_1',
    module: 'reading',
    mastered: false,
    isSample: true,
    sourceContext: 'Sample demo — not your mistake, not counted'
  } as MistakeItem;
  const real = {
    id: 'm_real',
    module: 'reading',
    mastered: false,
    isSample: false
  } as MistakeItem;

  it('deriveVaultCounts excludes seeded samples from every count', () => {
    const counts = deriveVaultCounts([sample, sample, real]);
    assert.equal(counts.total, 1);
    assert.equal(counts.unmastered, 1);
  });

  it('search, warmup and backup surfaces count through the helper', () => {
    const search = readSrc('src/components/modals/GlobalSearchModal.tsx');
    assert.match(search, /deriveVaultCounts\(mistakes\)\.unmastered/);
    assert.doesNotMatch(search, /mistakes\.filter\(\(m\) => !m\.mastered\)/);

    const warmup = readSrc('src/components/daily/WeakSpotWarmupPanel.tsx');
    assert.match(warmup, /!isSampleMistake\(m\)/);
    assert.match(warmup, /deriveVaultCounts\(mistakes\)\.unmastered/);

    const backup = readSrc('src/components/profile/DataBackupAndSyncCard.tsx');
    assert.match(backup, /deriveVaultCounts\(mistakes\)\.total/);
    assert.match(backup, /deriveVaultCounts\(getMistakes\(\)\)/);
    assert.match(backup, /!isSampleMistake\(m\)/);
  });
});

describe('LearnPage content counts without heavy imports', () => {
  it('lightweight counts equal the real shipped arrays', () => {
    assert.equal(VOCAB_ITEM_COUNT, ALL_COMBINED_VOCAB.length);
    assert.equal(SPELLING_TRAP_COUNT, IELTS_SPELLING_TRAPS.length);
    assert.equal(ACADEMIC_COLLOCATION_COUNT, ACADEMIC_COLLOCATIONS.length);
  });

  it('LearnPage imports counts, not the banks, just for lengths', () => {
    const learn = readSrc('src/components/pages/LearnPage.tsx');
    assert.match(learn, /from '..\/..\/utils\/contentCounts'/);
    assert.doesNotMatch(learn, /ieltsSpellingData/);
    assert.doesNotMatch(learn, /collocationsData/);
    assert.doesNotMatch(learn, /import\('..\/VocabDeck'\)/);
    assert.doesNotMatch(learn, /\.length\.toLocaleString\(\)\} Words/);
  });
});
