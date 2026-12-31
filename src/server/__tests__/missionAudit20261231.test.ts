/**
 * Full-mission audit fixes (2026-12-31): manufactured scores, session
 * cookie leak, promo stacking, offline/blur honesty.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { evaluateCDIELTSWritingSuite } from '../../utils/cdieltsEvaluationEngine.ts';
import {
  convertListeningRawScoreToBand,
  convertGeneralTrainingReadingRawScoreToBand,
} from '../../utils/ieltsBandConversion.ts';
import { extractValidFullMockOverallBand } from '../../utils/historyAggregation.ts';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');
const SENTENCE =
  'Education plays an important role in modern society because it helps people develop skills and find better opportunities in life. ';
const words = (n: number) => SENTENCE.repeat(Math.ceil(n / 20)).split(' ').slice(0, n).join(' ');

test('writing overall band requires Task1>=150 and Task2>=250 words', () => {
  const partial = evaluateCDIELTSWritingSuite(words(1), words(399), 'prompt', 'prompt');
  assert.equal(partial.overallWritingBand, 0);
  const full = evaluateCDIELTSWritingSuite(words(160), words(260), 'prompt', 'prompt');
  assert.ok(full.overallWritingBand > 0);
});

test('canonical converters do not floor low scores at 3.5', () => {
  assert.equal(convertListeningRawScoreToBand(5), 2.5);
  assert.equal(convertGeneralTrainingReadingRawScoreToBand(5), 2.0);
  const calc = read('src/components/BandCalculatorModal.tsx');
  assert.match(calc, /convertListeningRawScoreToBand/);
  assert.doesNotMatch(calc, /return 3\.5/);
});

test('stored overall band is recomputed, disagreement rejected', () => {
  const base: any = {
    id: 'x', examType: 'full_mock', wordCount: 420, writingTasksCompleted: 2,
    listeningBand: 6.0, readingBand: 6.0, writingBand: 6.0, speakingBand: 6.0,
    overallBand: 9.0, completedSkills: { listening: true, reading: true, writing: true, speaking: true },
  };
  assert.equal(extractValidFullMockOverallBand(base), null);
  assert.equal(extractValidFullMockOverallBand({ ...base, overallBand: 6.0 }), 6.0);
});

test('firebase auth proxy never forwards cookies and caps bodies', () => {
  const src = read('src/server/firebaseAuthProxy.ts');
  assert.doesNotMatch(src, /\['accept', 'accept-language', 'content-type', 'cookie'/);
  assert.match(src, /64 \* 1024/);
  assert.match(src, /status\(413\)/);
});

test('promo/payment stacking only on paid plans', () => {
  const src = read('src/server/db.ts');
  const hits = src.match(/sub\.planId !== 'free' && \(sub\.status === 'active'/g) || [];
  assert.equal(hits.length, 2);
});

test('no manufactured completion surfaces', () => {
  const hub = read('src/components/daily/PomodoroDailySprintHub.tsx');
  assert.doesNotMatch(hub, /mark-category-complete-btn/);
  assert.doesNotMatch(hub, /Mark All Reviewed/);
  assert.match(hub, /handleManualPomodoroFinish/);
  assert.match(hub, /elapsedSec < 60/);

  const mastery = read('src/components/daily/DailyMasteryExamModal.tsx');
  assert.match(mastery, /Object\.keys\(answers\)\.length === 0/);

  const c1 = read('src/components/vocab/C1C2FlashcardQuiz.tsx');
  assert.doesNotMatch(c1, /attempts\.length > 0 \? Math\.round\(\(correctCount \/ attempts\.length\) \* 100\) : 100/);
  assert.match(c1, /Not assessed — no cards answered/);

  const vault = read('src/components/MistakeVault.tsx');
  assert.doesNotMatch(vault, /correctVal\.includes\(userVal\)/);
});

test('offline honesty, no blur route transitions, rotation-set naming', () => {
  assert.doesNotMatch(read('src/components/common/OfflineStatusIndicator.tsx'), /stay ready/);
  assert.doesNotMatch(read('src/components/common/PWAInstallButton.tsx'), /Install Offline App/);
  const css = read('src/index.css');
  assert.doesNotMatch(css, /@keyframes bs-genz-route \{[^}]*blur/);
  assert.doesNotMatch(css, /\.bs-reveal \{ filter: blur/);
  const selector = read('src/components/practice/SmartTestLibrarySelector.tsx');
  assert.doesNotMatch(selector, /getVolumeYear|All Years|Search volume, year/);
  assert.match(selector, /Rotation set/);
  const runner = read('src/components/practice/PracticePapers10to21Runner.tsx');
  assert.match(runner, /isCompleteFullPaper/);
  assert.doesNotMatch(runner, /Check Full Paper &amp; Band Score/);
});

test('diagnostic conversion is module-aware and never scales drills', () => {
  const src = read('src/components/cdielts/PostTestDiagnosticReport.tsx');
  assert.match(src, /module: 'listening' \| 'reading'/);
  assert.match(src, /total === 40/);
  assert.doesNotMatch(src, /Benchmark scaled ratio/);
  assert.match(src, /cefrLabelFromBand\(objectiveBand\)/);
});
