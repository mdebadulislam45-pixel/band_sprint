import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { deriveCanonicalNextAction } from '../../utils/smartSprintBrief';
import type { SmartDashboardInput } from '../../utils/smartDashboard';
import {
  IELTS_QUESTION_BANK,
  QUESTION_BANK_COUNT,
  QUESTION_BANK_MERGED_COUNT,
  QUESTION_BANK_MERGED_INTO
} from '../../data/ieltsQuestionBankData';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const base: SmartDashboardInput = {
  hasBaseline: false,
  weakestSkill: 'listening',
  weakestBand: null,
  dueVaultCount: 3,
  dueDailyReviewCount: 4,
  streakDays: 2,
  activeToday: false,
  todayMinutes: 0,
  dailyGoalMinutes: 25,
  examDaysRemaining: null,
  examDateLabel: null,
  activeSession: null
};

test('canonical: resume Set 16 beats diagnostic, due reviews and spelling sprint everywhere', () => {
  const action = deriveCanonicalNextAction(
    {
      ...base,
      activeSession: { title: 'Listening Set 16', route: '/practice/listening' }
    },
    { sprintTabLabel: 'spelling' }
  );
  assert.equal(action.kind, 'resume');
  assert.match(action.label, /Resume Listening Set 16/);
  // Barnaby tip, Daily Sprint header and predictor all say the same first move.
  assert.match(action.barnabyHeadline, /First move: Resume Listening Set 16/);
  assert.match(action.dailySprintHeadline, /^First: Resume Listening Set 16 — then today's Spelling sprint\./);
  assert.match(action.predictorHeadline, /^First move: Resume Listening Set 16\./);
  assert.doesNotMatch(action.barnabyHeadline, /diagnostic/i);
  assert.doesNotMatch(action.dailySprintHeadline, /^First: (?!Resume)/);
});

test('canonical: no resume + no baseline -> diagnostic is the shared first move', () => {
  const action = deriveCanonicalNextAction(
    { ...base, dueVaultCount: 0, dueDailyReviewCount: 0 },
    { sprintTabLabel: 'vocabulary' }
  );
  assert.equal(action.kind, 'diagnostic');
  assert.match(action.barnabyHeadline, /diagnostic/i);
  assert.match(action.dailySprintHeadline, /^First: .*diagnostic/i);
  assert.match(action.predictorHeadline, /diagnostic/i);
});

test('canonical: dashboard surfaces render the one derivation', () => {
  const home = read('src/components/HomeDashboard.tsx');
  assert.match(home, /const canonicalAction = smartBrief\.nextAction/);
  assert.match(home, /<SmartNextActionCard[\s\S]*?nextAction=\{canonicalAction\}/);
  assert.match(home, /<ScorePredictorCard[^>]*nextAction=\{canonicalAction\}/);
  const card = read('src/components/home/SmartNextActionCard.tsx');
  assert.doesNotMatch(card, /deriveBarnabyTip/);
  assert.match(card, /action\.barnabyHeadline/);
  const predictor = read('src/components/home/ScorePredictorCard.tsx');
  assert.match(predictor, /firstMove\.predictorHeadline/);
  const brief = read('src/utils/smartSprintBrief.ts');
  assert.match(brief, /coachHeadline =\s*\n?\s*nextAction\.kind === 'resume'/);
  assert.doesNotMatch(brief, /Recommended first:/);
});

test('honest audio wording in search + landing cards', () => {
  const files = [
    'src/components/modals/GlobalSearchModal.tsx',
    'src/components/HomeDashboard.tsx',
    'src/components/home/HomeExtendedBlocks.tsx',
    'src/components/home/AdvancedLabsDock.tsx',
    'src/components/home/AcademicCollocationFinder.tsx',
    'src/components/home/AISpeakingPartnerCard.tsx',
    'src/components/home/DailySprintMissionHub.tsx'
  ];
  for (const rel of files) {
    const src = read(rel);
    assert.doesNotMatch(src, /Realistic British Audio/i, rel);
    assert.doesNotMatch(src, /British voice examiner|British RP Voice|British-style voice/i, rel);
  }
  const search = read('src/components/modals/GlobalSearchModal.tsx');
  assert.match(search, /Studio voices when available, labelled device-voice fallback/);
});

test('question bank: deduped count is derived, no zero-repeats claim', () => {
  assert.equal(QUESTION_BANK_COUNT, IELTS_QUESTION_BANK.length);
  assert.equal(QUESTION_BANK_COUNT, 106);
  assert.equal(QUESTION_BANK_MERGED_COUNT, 10);
  assert.equal(Object.keys(QUESTION_BANK_MERGED_INTO).length, QUESTION_BANK_MERGED_COUNT);
  const ids = new Set(IELTS_QUESTION_BANK.map((q) => q.id));
  assert.equal(ids.size, IELTS_QUESTION_BANK.length);
  // The natural-place cue card survives exactly once.
  const naturalPlace = IELTS_QUESTION_BANK.filter(
    (q) => q.module === 'Speaking Part 2' && /natural place|place near water/i.test(q.title)
  );
  assert.equal(naturalPlace.length, 1);
  const page = read('src/components/pages/QuestionBankPage.tsx');
  assert.doesNotMatch(page, /zero repeats/i);
  assert.match(page, /QUESTION_BANK_COUNT\} items after merging \{QUESTION_BANK_MERGED_COUNT\} near-duplicates/);
  assert.match(page, /themes can still recur/);
});
