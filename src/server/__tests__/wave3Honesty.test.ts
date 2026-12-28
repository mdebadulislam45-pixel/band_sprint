import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { evaluateSpeakingSession } from '../../services/SpeakingEvaluationService';
import type { SpeakingAnswerRecord } from '../../types/speakingTypes';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const TOUCHED_SURFACES = [
  'src/components/commercial/CommercialShowcaseModal.tsx',
  'src/components/commercial/LaunchSeoGuideModal.tsx',
  'src/components/landing/PreLoginLanding.tsx',
  'src/components/landing/landingData.ts',
  'src/components/landing/LandingHeader.tsx',
  'src/components/landing/LandingFooter.tsx',
  'src/utils/speakingAudioAnalyzer.ts',
  'src/services/SpeakingEvaluationService.ts',
  'src/components/speaking/SpeakingExamMockMode.tsx',
  'src/components/pages/ProfilePage.tsx',
  'src/services/streakService.ts'
];

describe('Wave 3C — no fabricated social proof or stale limits', () => {
  it('commercial showcase has no invented reviews, ratings or success stories', () => {
    const src = read('src/components/commercial/CommercialShowcaseModal.tsx');
    assert.doesNotMatch(src, /testimonial|Candidate Success Stories/i);
    assert.doesNotMatch(src, /4\.9\s*\/\s*5|1,240|Tanvir H\.|Sumaiya K\./);
    assert.match(src, /No candidate reviews or ratings are published yet/);
  });

  it('landing hero and SEO guide advertise everything-free, not daily caps', () => {
    for (const rel of [
      'src/components/landing/PreLoginLanding.tsx',
      'src/components/commercial/LaunchSeoGuideModal.tsx'
    ]) {
      const src = read(rel);
      assert.doesNotMatch(src, /2 AI Speaking|1 AI Writing|Free Tier/i, rel);
      assert.match(src, /[Ee]verything is free right now/, rel);
    }
  });

  it('touched surfaces carry no Premium / subscription-limit residue', () => {
    for (const rel of TOUCHED_SURFACES) {
      const src = read(rel);
      assert.doesNotMatch(src, /\bPremium\b|Subscription & Billing/, rel);
      assert.doesNotMatch(
        src,
        /Active subscription|daily allowance required|Evaluation Limit Reached/,
        rel
      );
    }
  });
});

describe('Wave 3C — mic volume is never intelligibility or a band', () => {
  const loudAnswer: SpeakingAnswerRecord = {
    questionId: 'p1_q1',
    part: 1,
    topic: 'Hometown',
    questionText: 'Where do you live?',
    transcript:
      'I currently reside in a quiet coastal suburb where public parks and libraries make everyday life quite peaceful and convenient for families.',
    startTime: Date.now() - 12000,
    endTime: Date.now(),
    durationSec: 12,
    wordCount: 23,
    wordsPerMinute: 115,
    pauseCount: 0,
    longPauseCount: 0,
    fillerCount: 0,
    detectedFillers: [],
    // Very loud, steady microphone: previously converted into a PR band.
    clarityScore: 96,
    acousticMetrics: {
      isMeasured: true,
      expressivenessScore: 90,
      energyDropOffs: 0
    } as SpeakingAnswerRecord['acousticMetrics']
  };

  it('loud mic volume leaves Pronunciation and overall unassessed', () => {
    const report = evaluateSpeakingSession([loudAnswer]);
    assert.equal(report.pronunciationBand, null);
    assert.equal(report.criteria.pr, null);
    assert.equal(report.criteria.pronunciation.band, null);
    assert.equal(report.overallBand, null);
    assert.equal(report.pronunciationObservable, false);
    assert.equal(report.isPartialAssessment, true);
    assert.deepEqual(report.unassessedCriteria, ['Pronunciation']);
    assert.equal(typeof report.partialThreeCriterionIndex, 'number');
  });

  it('volume metric is labelled mic level / clarity estimate, not intelligibility', () => {
    const report = evaluateSpeakingSession([loudAnswer]);
    const label = report.criteria.pronunciation.strengths[0];
    assert.match(label, /Mic level \/ clarity estimate: 96%/);
    assert.match(label, /not intelligibility and not a Pronunciation band/);
    assert.doesNotMatch(JSON.stringify(report), /intelligibility index/i);
    const analyzer = read('src/utils/speakingAudioAnalyzer.ts');
    assert.match(analyzer, /Mic level \/ clarity estimate/);
    assert.match(analyzer, /NOT intelligibility/);
  });

  it('exam mock persists only AI-verified pronunciation/overall, no local fallback', () => {
    const src = read('src/components/speaking/SpeakingExamMockMode.tsx');
    assert.doesNotMatch(src, /nextOverride\.pronunciationBand \?\? localReport\.pronunciationBand/);
    assert.match(src, /nextOverride\.pronunciationBand \?\? null/);
    assert.match(src, /persistedOverallBand/);
    assert.doesNotMatch(src, /recordTestSubmission\([\s\S]{0,200}localReport\.overallBand/);
  });

  it('403 speaking copy does not blame subscription or a daily limit', () => {
    const src = read('src/services/SpeakingEvaluationService.ts');
    assert.match(src, /not a payment or subscription issue/);
    assert.doesNotMatch(src, /daily allowance|Evaluation Limit Reached/);
  });
});

describe('Wave 3C — guest fallback and streak floor', () => {
  it('guest is Guest / not assessed / 0 with no invented email or target', () => {
    const src = read('src/components/pages/ProfilePage.tsx');
    assert.doesNotMatch(src, /guest@bandsprint\.app/);
    assert.match(src, /name: 'Guest'/);
    assert.match(src, /email: ''/);
    assert.match(src, /targetBand: 0/);
    assert.match(src, /streakDays: 0/);
    assert.match(src, /'Not set'/); // unresolved target goal label, never a default 7.5
    assert.doesNotMatch(src, /targetBand \|\| 7\.5/);
  });

  it('streak freeze never floors a 0 streak up to 1', () => {
    const src = read('src/services/streakService.ts');
    assert.doesNotMatch(src, /Math\.max\(1, state\.currentStreak\)/);
    assert.match(src, /if \(restoredCount <= 0\) return \{ applied: false, state \}/);
  });
});
