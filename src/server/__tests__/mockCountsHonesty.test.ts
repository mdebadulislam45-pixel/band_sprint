import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ACADEMIC_COLLOCATION_COUNT,
  FULL_MOCK_SET_COUNT
} from '../../data/contentCounts';
import { MOCK_EXAM_SETS } from '../../data/mockExams';
import { ACADEMIC_COLLOCATIONS } from '../../data/collocationsData';
import {
  PRACTICE_LIBRARY_COUNTS,
  PRACTICE_UNIQUE_QUESTION_COUNTS,
  PRACTICE_VOLUME_LIST,
  buildPracticePaper
} from '../../data/practicePapers10to21';
import { LISTENING_1200_TRAPS_COUNT } from '../../data/ieltsSpellingData';
import { deriveSkillBands, resolveTargetBand } from '../../utils/studentNumbers';
import type { DiagnosticResult } from '../../services/diagnosticResultStore';
import type { MistakeItem } from '../../types';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const readSrc = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('mock/content counts honesty', () => {
  it('lightweight headline counts equal the real shipped arrays', () => {
    assert.equal(FULL_MOCK_SET_COUNT, MOCK_EXAM_SETS.length);
    assert.equal(ACADEMIC_COLLOCATION_COUNT, ACADEMIC_COLLOCATIONS.length);
    // The old "500+ dictionary" claim was inflated: 315 ship today.
    assert.ok(ACADEMIC_COLLOCATION_COUNT < 500);
  });

  it('every full mock set really carries 40 Listening + 40 Reading questions', () => {
    for (const set of MOCK_EXAM_SETS) {
      assert.equal(set.questions.filter((q) => q.section === 'listening').length, 40, set.id);
      assert.equal(set.questions.filter((q) => q.section === 'reading').length, 40, set.id);
    }
  });

  it('practice library: combinations are rotations, not distinct papers', () => {
    assert.equal(PRACTICE_LIBRARY_COUNTS.volumes, PRACTICE_VOLUME_LIST.length);
    assert.equal(
      PRACTICE_LIBRARY_COUNTS.combinationsPerSkill,
      PRACTICE_VOLUME_LIST.length * 2 * 4
    );
    assert.equal(
      PRACTICE_LIBRARY_COUNTS.combinationsPerEdition,
      PRACTICE_VOLUME_LIST.length * 4
    );
    // 96 combinations rotate a far smaller distinct bank — the headline
    // must never present combinations as distinct papers/questions.
    assert.ok(
      PRACTICE_LIBRARY_COUNTS.combinationsPerSkill >
        PRACTICE_UNIQUE_QUESTION_COUNTS.listening
    );
    // Academic and General Training Listening share the one bank: the
    // union of every combination's questions is exactly the distinct
    // bank, however many combinations rotate it.
    const union = new Set<string>();
    for (const volume of PRACTICE_VOLUME_LIST) {
      for (const edition of ['Academic', 'General Training'] as const) {
        for (const testNumber of [1, 2, 3, 4] as const) {
          const paper = buildPracticePaper(volume, edition, testNumber, 'listening', {
            fullLength: true
          });
          for (const section of paper.sections) {
            for (const q of section.questions) union.add(q.prompt);
          }
        }
      }
    }
    assert.equal(union.size, PRACTICE_UNIQUE_QUESTION_COUNTS.listening);
  });

  it('spelling set count is derived, and is not the 1,200 its internal name suggests', () => {
    assert.ok(LISTENING_1200_TRAPS_COUNT > 0);
    assert.notEqual(LISTENING_1200_TRAPS_COUNT, 1200);
    const drill = readSrc('src/components/daily/QuickSmartDrillModal.tsx');
    assert.doesNotMatch(drill, /1200 Listening PDF/);
    assert.match(drill, /LISTENING_1200_TRAPS_COUNT/);
  });

  it('inflated headline claims are gone from the surfaces that carried them', () => {
    const listening = readSrc('src/components/listening/ListeningPracticeMode.tsx');
    assert.doesNotMatch(listening, /96 BandSprint/);
    assert.match(listening, /PRACTICE_UNIQUE_QUESTION_COUNTS\.listening/);
    assert.match(listening, /not \{PRACTICE_LIBRARY_COUNTS\.combinationsPerSkill\} distinct papers/);

    const reading = readSrc('src/components/reading/ReadingPracticeMode.tsx');
    assert.doesNotMatch(reading, /48 Academic \+ 24 General Training/);
    assert.match(reading, /PRACTICE_UNIQUE_QUESTION_COUNTS\.readingAcademic/);

    const finder = readSrc('src/components/home/AcademicCollocationFinder.tsx');
    assert.doesNotMatch(finder, /500\+/);
    assert.match(finder, /ACADEMIC_COLLOCATION_COUNT/);
    // The dock's flashcards card routes to /learn/vocabulary, so its
    // count is the vocab deck count, not the collocation count.
    const dock = readSrc('src/components/home/AdvancedLabsDock.tsx');
    assert.doesNotMatch(dock, /500\+/);
    assert.match(dock, /VOCAB_ITEM_COUNT/);

    const landing = readSrc('src/components/landing/PreLoginLanding.tsx');
    assert.doesNotMatch(landing, /Sit 5 full/);
    assert.match(landing, /FULL_MOCK_SET_COUNT/);

    const selector = readSrc('src/components/practice/SmartTestLibrarySelector.tsx');
    assert.doesNotMatch(selector, /\/48 /);
    assert.match(selector, /PRACTICE_LIBRARY_COUNTS\.combinationsPerEdition/);
  });
});

const diagnostic: DiagnosticResult = {
  id: 'diag-counts',
  createdAt: 1_700_000_000_000,
  targetBand: 7.5,
  examDate: '2027-02-19',
  dailyMinutes: 60,
  examType: 'Academic',
  scores: { listening: 7.5, reading: 5.5, writing: 7.0, speaking: 5.5, overall: 6.5 },
  correct: { listening: 4, reading: 3 },
  weakest: 'reading',
  writingWords: 210,
  speakingRecorded: false
};

describe('band/target numbers single source', () => {
  it('a stored profile target of 0 means unset, never a Band 4.0 goal', () => {
    const bands = deriveSkillBands({
      examHistory: [],
      diagnostic: null,
      profileTargetBand: 0,
      surveyTargetBand: 7.0
    });
    assert.equal(bands.targetBand, 7.0);
    assert.equal(bands.targetSource, 'survey');
    assert.equal(bands.targetIsDefault, false);
  });

  it('all-zero targets fall back to the labelled 7.5 default', () => {
    const bands = deriveSkillBands({
      examHistory: [],
      diagnostic: null,
      profileTargetBand: 0,
      surveyTargetBand: 0
    });
    assert.equal(bands.targetBand, 7.5);
    assert.equal(bands.targetSource, 'default');
    assert.equal(bands.targetIsDefault, true);
    assert.equal(resolveTargetBand({ profile: 0 }).isDefault, true);
  });

  it('profile target wins over stale diagnostic and survey everywhere', () => {
    const bands = deriveSkillBands({
      examHistory: [],
      diagnostic,
      profileTargetBand: 8.0,
      surveyTargetBand: 6.5
    });
    assert.equal(bands.targetBand, 8.0);
    assert.equal(bands.targetSource, 'profile');
    assert.equal(
      resolveTargetBand({ diagnostic: 7.5, profile: 8.0, survey: 6.5 }).band,
      bands.targetBand
    );
  });

  it('seeded sample mistakes never inflate predictor weakness counts', () => {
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
    const bands = deriveSkillBands({
      examHistory: [],
      diagnostic,
      mistakes: [sample, sample, real]
    });
    const reading = bands.predictor.orderedSkills.find((s) => s.skill === 'reading');
    assert.equal(reading?.unresolvedMistakeCount, 1);
  });

  it('divergent surfaces now resolve through studentNumbers', () => {
    assert.match(
      readSrc('src/components/pages/CandidateAnalyticsPage.tsx'),
      /surveyTargetBand: loadOnboardingSurvey\(\)\?\.targetBand/
    );
    assert.match(
      readSrc('src/components/navigation/MobileSidebarDrawer.tsx'),
      /resolveTargetBand\(/
    );
    assert.match(readSrc('src/components/pages/ProfilePage.tsx'), /resolveTargetBand\(/);
    assert.doesNotMatch(
      readSrc('src/components/home/WeeklyReadinessDigestCard.tsx'),
      /Math\.round\(xp \/ 4\)/
    );
    const backup = readSrc('src/components/profile/DataBackupAndSyncCard.tsx');
    assert.match(backup, /deriveVocabMastered\(/);
    assert.match(backup, /deriveVaultCounts\(/);
    assert.doesNotMatch(backup, /targetBand \?\? 7\.5/);
  });
});
