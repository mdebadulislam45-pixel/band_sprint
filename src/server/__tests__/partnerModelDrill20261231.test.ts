import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  comparePartnerDrillAttempt,
  extractPartnerModelAnswer,
  isModelComplaint,
  parseRequestedModelBand,
  partnerDrillSentence,
} from '../../utils/partnerTurnIntent';
import {
  correctAnswer,
  getPartner,
  normalizePartnerModelBand,
  partnerReply,
  startSession,
} from '../../utils/speakingPartners';
import { liveCallUrl } from '../../utils/livePartnerCall';
import {
  buildLiveVoiceSessionConfig,
  buildPartnerSystemInstruction,
} from '../ai/geminiSmartServices';

const christopher = getPartner('christopher');

test('Christopher prompt: Band 8 first-person model, self-check, exact drill', () => {
  const si = buildPartnerSystemInstruction(christopher, 'part3', 'standard', 'en', 8);
  assert.match(si, /MODEL TARGET: Band 8\.0 model/);
  assert.match(si, /student's OWN answer rewritten in FIRST PERSON/);
  assert.match(si, /3-5 sentence model/);
  assert.match(si, /MODEL SELF-CHECK/);
  assert.match(si, /You highlighted the irreplaceable value of human empathy/);
  assert.match(si, /That is praise, not the student's answer/);
  assert.match(si, /No, AI cannot fully replace human teachers/);
  assert.match(si, /repeat only this key sentence/);
  assert.match(si, /Never ask them to repeat the whole multi-sentence model/);
  assert.match(si, /stopped before 'speaking practice'/);
  assert.match(si, /complains that you repeated your own sentence/);
  assert.match(si, /Never explain your job, defend the bad model, or move to the next question/);
  assert.match(si, /switch to that requested model level immediately/);
});

test('model band follows user need, minimum Band 7', () => {
  assert.equal(normalizePartnerModelBand(6.5), 7);
  assert.equal(normalizePartnerModelBand(7), 7);
  assert.equal(normalizePartnerModelBand(7.5), 7.5);
  assert.equal(normalizePartnerModelBand(8), 8);
  assert.equal(normalizePartnerModelBand(8.5), 8.5);
  assert.equal(parseRequestedModelBand('Give me a Band 8 answer'), 8);
  const cfg = buildLiveVoiceSessionConfig({ partner: 'christopher', targetBand: 8 });
  assert.match(cfg.config.systemInstruction, /saved target is Band 8\.0/);
  assert.match(
    liveCallUrl(
      { protocol: 'https:', host: 'band-sprint.onrender.com' },
      { partnerId: 'christopher', mode: 'part3', difficulty: 'standard', targetBand: 8 }
    ),
    /targetBand=8/
  );
});

test('drill comparison names exact missing tail, never guesses exact', () => {
  const expected =
    'People are very enthusiastic at first, but they eventually lose focus and neglect speaking practice.';
  const incomplete = comparePartnerDrillAttempt(
    expected,
    'People are very enthusiastic at first. But they eventually lose focus and neglect.'
  );
  assert.equal(incomplete.status, 'incomplete');
  assert.deepEqual(incomplete.missingWords, ['speaking', 'practice']);
  assert.equal(comparePartnerDrillAttempt(expected, expected).status, 'exact');
  const wrong = comparePartnerDrillAttempt(expected, 'People lose focus and neglect speaking practise.');
  assert.equal(wrong.status, 'wrong');
  assert.ok(wrong.missingWords.includes('practice'));
});

test('model extraction and one key drill sentence', () => {
  const partnerText =
    'One fix. Band 8.0 target model — say it like this: “No, AI cannot fully replace human teachers. Although it can provide instant practice, a teacher can notice why a student is struggling.” Now you try — repeat only this key sentence: “Although it can provide instant practice, a teacher can notice why a student is struggling.”';
  const model = extractPartnerModelAnswer(partnerText);
  assert.match(model || '', /^No, AI cannot fully replace/);
  assert.doesNotMatch(model || '', /Now you try/);
  assert.match(partnerDrillSentence(model || ''), /Although it can provide instant practice/);
});

test('fallback: Band 8 model is first-person, incomplete drill repaired by ending', () => {
  const answer =
    "No, it can't replace the human language teacher because human teachers have their emotion. They don't only teach the student the rules and regulation, also find out the weaknesses of the student, help them to break the ice. AI is helpful. AI can assist. But it can't totally replace a human language teacher.";
  const r1 = partnerReply(
    startSession('christopher', 'part3', 'standard', 8),
    answer,
    { hadAudio: true, targetBand: 8 }
  );
  assert.equal(r1.correction.modelBand, 8);
  assert.match(r1.partnerText, /Band 8\.0 target model — say it like this:/);
  assert.doesNotMatch(r1.correction.modelAnswer || '', /^You highlighted/);
  assert.ok(r1.session.pendingDrill?.sentence);
  assert.match(r1.partnerText, /repeat only this key sentence/);
  assert.doesNotMatch(r1.partnerText, /do you think|next question/i);

  const key = r1.session.pendingDrill!.sentence;
  const words = key.replace(/[.!?]$/, '').split(/\s+/);
  const missing = words.slice(-2).join(' ');
  const incompleteAttempt = words.slice(0, -2).join(' ');
  const r2 = partnerReply(r1.session, incompleteAttempt, { hadAudio: true });
  assert.match(r2.partnerText, /Almost — you stopped before/);
  assert.ok(r2.partnerText.includes(missing.toLowerCase()), r2.partnerText);
  assert.ok(r2.session.pendingDrill, 'stays in drill for one repair');
  const r3 = partnerReply(r2.session, missing, { hadAudio: true });
  assert.match(r3.partnerText, /Exact — every word was there/);
  assert.equal(r3.session.pendingDrill, null);
});

test('fallback: model complaint repairs previous answer at requested Band 8', () => {
  const complaint = 'Uh, I think instead of giving answer, you repeat your sentence. Repeat.';
  assert.equal(isModelComplaint(complaint), true);
  const r1 = partnerReply(
    startSession('christopher', 'part3', 'standard', 7),
    'Technology makes learning easier because shy students can practise without fear.',
    { hadAudio: true }
  );
  const r2 = partnerReply(r1.session, 'Instead of giving an answer, you repeat your sentence. Give me a Band 8 answer.', {
    hadAudio: true,
  });
  assert.match(r2.partnerText, /You're right — sorry, that was my comment, not your model answer/);
  assert.match(r2.partnerText, /Band 8\.0 target model/);
  assert.match(r2.partnerText, /Technology makes learning easier/);
  assert.doesNotMatch(r2.partnerText, /My job is/);
  assert.equal(r2.session.targetBand, 8);
  assert.ok(r2.session.pendingDrill);
});

test('correct answer always carries labelled target model and drill', () => {
  const c7 = correctAnswer(christopher, 'Living abroad is helpful to achieving fluency.', true, 8, 7);
  assert.equal(c7.modelBand, 7);
  assert.match(c7.betterSentence || '', /Band 7\.0 target model/);
  assert.match(c7.modelAnswer || '', /helpful for achieving fluency/);
  assert.ok(c7.drillSentence);
  const c8 = correctAnswer(christopher, 'Living abroad is helpful to achieving fluency.', true, 8, 8);
  assert.equal(c8.modelBand, 8);
  assert.match(c8.bandNote, /not a score/);
});

test('live UI wiring: target, complaint, exact drill phase', () => {
  const call = readFileSync(new URL('../../components/coaches/LivePartnerCall.tsx', import.meta.url), 'utf8');
  assert.match(call, /targetBand/);
  assert.match(call, /extractPartnerModelAnswer/);
  assert.match(call, /comparePartnerDrillAttempt\(expected, userText\)/);
  assert.match(call, /intent === 'model-complaint'/);
  assert.match(call, /expectedDrillRef\.current = comparison\.missingWords\.join\(' '\)/);
  const panel = readFileSync(new URL('../../components/coaches/SpeakingPartnersPanel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /loadExamSetup\(\)\.targetBand/);
  assert.match(panel, /targetBand=\{targetBand\}/);
});
