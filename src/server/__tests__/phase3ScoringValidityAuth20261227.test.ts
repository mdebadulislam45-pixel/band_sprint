import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  analyzeTextQualitySignals,
  assessTopicRelevance,
  validateWritingAiPayload,
  validateSpeakingAiPayload
} from '../../utils/scoringIntegrity.ts';
import {
  convertListeningRawScoreToBand,
  convertAcademicReadingRawScoreToBand,
  convertGeneralTrainingReadingRawScoreToBand,
  evaluateRawScoreDetailed
} from '../../utils/ieltsBandConversion.ts';
import {
  calculateOfficialListeningBand,
  calculateOfficialAcademicReadingBand,
  calculateOfficialGeneralTrainingReadingBand
} from '../../utils/listeningAnswerEvaluator.ts';
import { convertRawToIeltsBand } from '../../utils/cambridgeScoreBands.ts';
import { evaluateWritingSubmission } from '../../services/WritingEvaluationService.ts';
import { evaluateSingleWritingTask } from '../../utils/cdieltsEvaluationEngine.ts';
import {
  evaluateWritingParagraphLive,
  SAMPLE_BAND6_DRAFT,
  SAMPLE_BAND8_DRAFT
} from '../../components/landing/landingData.ts';

const read = (p: string) => fs.readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');

/**
 * Phase 3 scoring-validity validation.
 *
 * Honest limits: every gate exercised here is a deterministic heuristic
 * (lexical overlap, repetition ratios, common-word density). These tests
 * prove the gates fire on the sample classes below and do not fire on
 * the genuine samples — they do NOT prove agreement with a human IELTS
 * examiner, and no band produced by these heuristics is a human band.
 * Real-email auth delivery, live Gemini scoring and student outcomes
 * are NOT TESTED here.
 */

const PROMPT =
  'Some people think university education should be free for all students. To what extent do you agree or disagree?';

const GENUINE_ESSAY = `Whether university education should be free for all students is widely debated. In my view, removing tuition fees would widen access, although governments must fund universities properly if quality is to be maintained.

The strongest argument for free education is equality of opportunity. When students from poor families face large debts, many capable young people choose not to apply to university at all, so society loses their talent. If education were free, admission would depend on ability rather than family income, and graduates in fields such as medicine and teaching could serve their communities without heavy loans.

However, free university education is expensive, and the money must come from taxation. If funding does not increase with student numbers, classes become overcrowded and lecturers have less time for each student. There is also a risk that some students would study for many years without a clear purpose because the course costs them nothing.

A further benefit is that free education encourages students to choose subjects that society needs rather than only those with the highest salaries. For example, more graduates might become teachers, nurses or social workers if they were not worried about repaying large loans, and these professions are essential in every region of the country.

Overall, I agree that university education should be free for students, provided that governments protect teaching quality and students meet clear academic standards. This approach is fairer and benefits the whole country in the long term.`;

const OFF_TOPIC_ESSAY = `Cooking rice well is a skill that every home cook should learn, because a good meal often depends on simple dishes being prepared with care and patience.

First, the grains should be rinsed in cold water until the water runs clear, which removes extra starch and stops the rice becoming sticky. The cook then measures the water carefully, since too much liquid makes the result soft and heavy, while too little leaves the centre hard. A tight lid keeps the steam inside the pot, and the heat should be lowered as soon as the water begins to boil.

After the cooking time has finished, the pot must rest away from the flame for at least ten minutes. During this time the moisture spreads evenly through the grains, so the texture becomes light and separate. Finally, the rice is lifted gently with a fork rather than stirred with a spoon, which would break the grains.

In conclusion, careful rinsing, accurate measurement and patient resting produce rice that is fluffy, fragrant and ready to serve with any curry or grilled dish.`;

const GIBBERISH_ESSAY = Array.from({ length: 60 }, (_, i) =>
  ['flumora', 'brendalix', 'quorvane', 'zelmira', 'tavundro', 'silqema'][i % 6]
).join(' ');

const REPETITIVE_ESSAY = Array.from(
  { length: 12 },
  () => 'University education should be free for all students because it is good for society.'
).join(' ');

describe('Phase 3: writing gibberish / repetition / off-topic gates', () => {
  it('flags invented-vocabulary gibberish and passes a genuine essay', () => {
    assert.equal(analyzeTextQualitySignals(GIBBERISH_ESSAY).isGibberish, true);
    assert.equal(analyzeTextQualitySignals(GENUINE_ESSAY).isGibberish, false);
    const gib = evaluateWritingSubmission(GIBBERISH_ESSAY, 'task2', PROMPT);
    assert.equal(gib.isValidAttempt, false);
    assert.equal(gib.overallBand, 0.0);
    const genuine = evaluateWritingSubmission(GENUINE_ESSAY, 'task2', PROMPT);
    assert.equal(genuine.isValidAttempt, true);
    assert.ok(genuine.overallBand >= 5.0, `genuine essay band ${genuine.overallBand}`);
  });

  it('caps a repeated-sentence essay instead of rewarding length', () => {
    const signals = analyzeTextQualitySignals(REPETITIVE_ESSAY);
    assert.equal(signals.isHighlyRepetitive, true);
    const report = evaluateWritingSubmission(REPETITIVE_ESSAY, 'task2', PROMPT);
    assert.ok(report.overallBand <= 3.5, `repetitive band ${report.overallBand}`);
    const audit = evaluateSingleWritingTask(2, REPETITIVE_ESSAY, PROMPT);
    assert.ok(audit.finalBand <= 3.5, `CD repetitive band ${audit.finalBand}`);
  });

  it('detects a polished off-topic essay and caps Task Response only', () => {
    const topic = assessTopicRelevance(OFF_TOPIC_ESSAY, PROMPT);
    assert.equal(topic.assessable, true);
    assert.equal(topic.isClearlyOffTopic, true, JSON.stringify(topic));
    assert.equal(assessTopicRelevance(GENUINE_ESSAY, PROMPT).isClearlyOffTopic, false);

    const report = evaluateWritingSubmission(OFF_TOPIC_ESSAY, 'task2', PROMPT);
    assert.ok(report.taScore <= 4.5, `off-topic TA ${report.taScore}`);
    assert.match(report.feedbackEn, /topical overlap/);

    const audit = evaluateSingleWritingTask(2, OFF_TOPIC_ESSAY, PROMPT);
    assert.ok(audit.criteria[0].band <= 4.5, `CD off-topic TR ${audit.criteria[0].band}`);
  });

  it('does not flag a paraphrased on-topic paragraph (synonym clusters)', () => {
    const topic = assessTopicRelevance(
      SAMPLE_BAND8_DRAFT,
      'Should public transport be free in big cities? Discuss traffic, buses, trains, fares and the environment.',
      { minResponseWords: 20 }
    );
    assert.equal(topic.isClearlyOffTopic, false, JSON.stringify(topic));
  });

  it('AI payload validator caps off-topic TA even if the model returns 8s', () => {
    const modelPayload = { trScore: 8, ccScore: 8, lrScore: 8, graScore: 8, overallBand: 8 };
    const offTopic = validateWritingAiPayload(modelPayload, {
      essayText: OFF_TOPIC_ESSAY,
      taskType: 'task2',
      promptText: PROMPT
    });
    assert.equal(offTopic.valid, true);
    assert.ok((offTopic.criteria.ta ?? 9) <= 4.5);
    assert.ok((offTopic.overallBand ?? 9) < 8);
    assert.ok(offTopic.calibrationNotes.some((n) => /topical overlap/.test(n)));

    const genuine = validateWritingAiPayload(modelPayload, {
      essayText: GENUINE_ESSAY,
      taskType: 'task2',
      promptText: PROMPT
    });
    assert.equal(genuine.criteria.ta, 8);
  });

  it('AI payload validator refuses gibberish before trusting model scores', () => {
    const res = validateWritingAiPayload(
      { trScore: 8, ccScore: 8, lrScore: 8, graScore: 8 },
      { essayText: GIBBERISH_ESSAY, taskType: 'task2', promptText: PROMPT }
    );
    assert.equal(res.valid, false);
    assert.equal(res.overallBand, null);
    assert.equal(res.assessmentStatus, 'insufficient_evidence');
  });
});

describe('Phase 3: landing demo gates', () => {
  it('keeps the labelled samples scoring, band8 above band6', () => {
    const b6 = evaluateWritingParagraphLive(SAMPLE_BAND6_DRAFT);
    const b8 = evaluateWritingParagraphLive(SAMPLE_BAND8_DRAFT);
    assert.ok(b6.scores.overall > 0 && b8.scores.overall > b6.scores.overall);
  });

  it('shows no estimate for short, repetitive, gibberish or off-topic text', () => {
    assert.equal(evaluateWritingParagraphLive('Cats are nice animals.').scores.overall, 0);
    assert.equal(
      evaluateWritingParagraphLive(
        'Public transport should be free in big cities because buses reduce traffic. '.repeat(6)
      ).scores.overall,
      0
    );
    assert.equal(evaluateWritingParagraphLive(GIBBERISH_ESSAY).scores.overall, 0);
    assert.equal(
      evaluateWritingParagraphLive(
        'Cooking rice properly requires rinsing the grains, measuring water carefully, and letting the pot rest after the heat is turned off so the texture stays fluffy and separate for serving.'
      ).scores.overall,
      0
    );
  });
});

describe('Phase 3: one canonical band-conversion table per module', () => {
  it('all converters agree for every raw score 0-40', () => {
    for (let raw = 0; raw <= 40; raw++) {
      assert.equal(calculateOfficialListeningBand(raw, 40), convertListeningRawScoreToBand(raw), `L ${raw}`);
      assert.equal(calculateOfficialAcademicReadingBand(raw, 40), convertAcademicReadingRawScoreToBand(raw), `AR ${raw}`);
      assert.equal(calculateOfficialGeneralTrainingReadingBand(raw, 40), convertGeneralTrainingReadingRawScoreToBand(raw), `GTR ${raw}`);
      assert.equal(convertRawToIeltsBand(raw, 'listening'), convertListeningRawScoreToBand(raw), `BYOB L ${raw}`);
      assert.equal(convertRawToIeltsBand(raw, 'reading_academic'), convertAcademicReadingRawScoreToBand(raw), `BYOB AR ${raw}`);
      assert.equal(convertRawToIeltsBand(raw, 'reading_gt'), convertGeneralTrainingReadingRawScoreToBand(raw), `BYOB GTR ${raw}`);
    }
  });

  it('published anchor points and low-end values are not inflated', () => {
    // IELTS-published approximate anchors: Listening 16/23/30/35 -> 5/6/7/8.
    assert.equal(convertListeningRawScoreToBand(16), 5.0);
    assert.equal(convertListeningRawScoreToBand(23), 6.0);
    assert.equal(convertListeningRawScoreToBand(30), 7.0);
    assert.equal(convertListeningRawScoreToBand(35), 8.0);
    assert.equal(convertListeningRawScoreToBand(7), 3.0);
    assert.equal(convertListeningRawScoreToBand(1), 1.0);
    assert.equal(convertGeneralTrainingReadingRawScoreToBand(2), 1.5);
    assert.equal(convertAcademicReadingRawScoreToBand(30), 7.0);
    assert.equal(convertGeneralTrainingReadingRawScoreToBand(40), 9.0);
    assert.equal(convertGeneralTrainingReadingRawScoreToBand(39), 8.5);
  });

  it('attempted 0/40 is unavailable, unattempted is Band 0', () => {
    const attempted = evaluateRawScoreDetailed(0, 'listening', { isAttempted: true });
    assert.equal(attempted.band, null);
    assert.equal(attempted.status, 'zero_attempted');
    const unattempted = evaluateRawScoreDetailed(0, 'listening', { isAttempted: false });
    assert.equal(unattempted.band, 0.0);
    assert.equal(evaluateRawScoreDetailed(41, 'reading').status, 'invalid_input');
    assert.equal(evaluateRawScoreDetailed(12.5, 'reading').status, 'invalid_input');
  });
});

describe('Phase 3: speaking band requires recorded audio evidence', () => {
  it('transcript-only payload never yields an overall speaking band', () => {
    const res = validateSpeakingAiPayload(
      { estimatedBands: { fluency: 8, lexical: 8, grammar: 8, pronunciation: 8 } },
      {
        transcript:
          'I live in a small town near the river and I usually spend my weekends reading books or walking with my friends in the park.',
        hasAudioEvidence: false,
        part: 1
      }
    );
    assert.equal(res.overallBand, null);
    assert.equal(res.criteria.pr, null);
    assert.equal(res.assessmentStatus, 'partial_transcript_only');
  });

  it('server speaking route gates on verified recording bytes before Gemini', () => {
    const server = read('server.ts');
    const gateIdx = server.indexOf('validateRecordedAudioEvidence');
    const noAudioIdx = server.indexOf('NO_RECORDED_AUDIO_EVIDENCE');
    assert.ok(gateIdx > -1 && noAudioIdx > gateIdx);
    assert.match(server, /Typed text is never scored as Speaking/);
  });

  it('server writing route gates gibberish before the model and fabricates no fallback', () => {
    const server = read('server.ts');
    const handler = server.slice(server.indexOf('const handleEvaluateWriting'));
    const gateIdx = handler.indexOf('textSignals.isGibberish');
    const modelIdx = handler.indexOf('generateContentWithFallback');
    assert.ok(gateIdx > -1 && modelIdx > gateIdx, 'gibberish gate must precede model call');
    assert.match(handler, /No fallback score was fabricated/);
    assert.match(handler, /AI writing assessment service is currently unavailable\. No score was generated/);
  });
});

describe('Phase 3: diagnostic vs mock honesty', () => {
  it('diagnostic labels its capped estimate and unassessed writing', () => {
    const src = read('src/components/diagnostic/DiagnosticTest.tsx');
    assert.match(src, /NOT\s*\n?\s*\* the 40-question|not the 40-question mock conversion/);
    assert.match(src, /Not assessed/);
    assert.match(src, /not a four-skill overall band/);
    assert.match(src, /assessTopicRelevance/);
  });
});

describe('Phase 3: auth signup confirm/terms wiring', () => {
  it('legacy AuthModal requires terms + matching confirm password', () => {
    const src = read('src/components/AuthModal.tsx');
    assert.match(src, /agreeTerms/);
    assert.match(src, /regPass !== regPassConfirm/);
    assert.match(src, /termsAcceptedAt: new Date\(\)\.toISOString\(\)/);
    assert.match(src, /needsEmailConfirm/);
    // Confirmation-pending must not fall through to local registration.
    const confirmIdx = src.indexOf('srvReg.needsEmailConfirm');
    const localIdx = src.indexOf('const res = registerUser(');
    assert.ok(confirmIdx > -1 && localIdx > confirmIdx);
  });

  it('RegisterScreen records terms acceptance and treats confirm-pending as success', () => {
    const src = read('src/components/auth/RegisterScreen.tsx');
    assert.match(src, /termsAcceptedAt: new Date\(\)\.toISOString\(\)/);
    assert.match(src, /result\.needsEmailConfirm/);
    assert.match(src, /confirmPendingNotice/);
  });

  it('sign-out clears server, Supabase and local session state', () => {
    const src = read('src/services/authService.ts');
    const logout = src.slice(src.indexOf('export async function logoutCandidate'));
    assert.match(logout, /\/api\/auth\/logout/);
    assert.match(logout, /supabaseSignOut/);
    assert.match(logout, /clearSessionToken\(\)/);
    assert.match(logout, /bandsprint_supabase_session_v1/);
  });
});
