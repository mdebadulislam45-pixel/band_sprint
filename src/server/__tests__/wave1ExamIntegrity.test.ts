/**
 * Wave 1 exam-integrity regression suite (2026-12-23 audit P0 + Speaking P2).
 *
 * CD Exam Mock Test is strict: no Listening transcript, Reading answer
 * key/explanations, Writing model/sample, or Barnaby strategy guide
 * mid-exam; paper/format locked once the attempt starts; module/paper
 * switches never reset a clock while answers are retained; sample/model
 * text is never scored as candidate work; Speaking Part 1/3 questions
 * are spoken only with at most one examiner repeat and no live
 * transcript/captions. Labelled Practice keeps its helps.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  canAccessPracticeHelp,
  canRepeatSpeakingQuestion,
  createSkillTimeLedger,
  isSampleOrModelText,
  resolveExamRoomMode,
  shouldShowLiveSpeakingTranscript,
  shouldShowSpeakingQuestionText,
  switchSkillTime
} from '../../utils/examIntegrity';
import { CDIELTSWritingExamRoom, ACADEMIC_WRITING_SETS } from '../../components/cdielts/CDIELTSWritingExamRoom';
import { CDIELTSExamMode } from '../../components/cdielts/CDIELTSExamMode';

class MemoryStorage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  key(index: number) { return Array.from(this.map.keys())[index] ?? null; }
  getItem(key: string) { return this.map.get(key) ?? null; }
  setItem(key: string, val: string) { this.map.set(key, String(val)); }
  removeItem(key: string) { this.map.delete(key); }
  clear() { this.map.clear(); }
}
Object.defineProperty(globalThis, 'localStorage', {
  value: new MemoryStorage(),
  writable: true,
  configurable: true
});

const read = (rel: string) => fs.readFileSync(path.resolve(rel), 'utf-8');
const examSrc = read('src/components/cdielts/CDIELTSExamMode.tsx');
const writingSrc = read('src/components/cdielts/CDIELTSWritingExamRoom.tsx');
const speakingSrc = read('src/components/speaking/SpeakingExamMockMode.tsx');

test('mode resolution fails closed to strict CD Exam Mock', () => {
  assert.equal(resolveExamRoomMode(undefined), 'cd_exam');
  assert.equal(resolveExamRoomMode(null), 'cd_exam');
  assert.equal(resolveExamRoomMode('cd_exam'), 'cd_exam');
  assert.equal(resolveExamRoomMode('practice'), 'practice');
});

test('practice helps: unreachable mid-exam in CD mode, present in Practice and post-submit review', () => {
  assert.equal(canAccessPracticeHelp('cd_exam', false), false);
  assert.equal(canAccessPracticeHelp('practice', false), true);
  assert.equal(canAccessPracticeHelp('cd_exam', true), true);
});

test('CDIELTSExamMode gates transcript/key/model/Barnaby guide on practiceHelpAllowed', () => {
  assert.ok(examSrc.includes('mode?: ExamRoomMode'), 'explicit mode prop exists');
  assert.ok(examSrc.includes('resolveExamRoomMode(modeProp)'), 'default is strict');
  assert.ok(examSrc.includes('const practiceHelpAllowed = canAccessPracticeHelp'));
  assert.ok(examSrc.includes('if (!practiceHelpAllowed) return;'), 'handler gate, not just visual');
  assert.ok(examSrc.includes("{practiceHelpAllowed && activePracticeModal && ("), 'modal render gate');
  assert.ok(examSrc.includes('{practiceHelpAllowed && showBarnabyGuide && ('), 'Barnaby guide gate');
  for (const modal of ["openPracticeModal('transcript')", "openPracticeModal('reading_guide')", "openPracticeModal('writing_model')"]) {
    assert.ok(examSrc.includes(modal), `${modal} routed through guarded opener`);
  }
  assert.ok(!examSrc.includes("setActivePracticeModal('transcript')"));
  assert.ok(!examSrc.includes("setActivePracticeModal('reading_guide')"));
  assert.ok(!examSrc.includes("setActivePracticeModal('writing_model')"));
  assert.ok(examSrc.includes('Practice Resources (Practice mode)'), 'helps labelled Practice');
});

test('CDIELTSExamMode locks paper in strict mode; Practice switch clears work', () => {
  assert.ok(examSrc.includes('data-testid="exam-paper-locked"'));
  assert.ok(examSrc.includes('{!customPilotSet && isStrictExam && ('));
  assert.ok(examSrc.includes('{!customPilotSet && !isStrictExam && ('), 'picker only in Practice');
  assert.ok(examSrc.includes('if (idx < 0 || isStrictExam) return;'), 'handler lock');
  assert.ok(examSrc.includes('setUserAnswers({});\n                                setTask1Essay(\'\');'), 'practice switch clears answers+essays');
});

test('module switch never resets a skill clock while answers are retained', () => {
  let ledger = createSkillTimeLedger({ listening: 1800, reading: 3600, writing: 3600 });
  // Spend 20 min in Reading, switch to Writing: fresh Writing clock is fine (unvisited).
  let r = switchSkillTime(ledger, 'reading', 2400, 'writing', 3600);
  ledger = r.ledger;
  assert.equal(r.remainingSec, 3600);
  // Spend 10 min in Writing, switch back to Reading: exactly banked 2400, not 3600.
  r = switchSkillTime(ledger, 'writing', 3000, 'reading', 3600);
  ledger = r.ledger;
  assert.equal(r.remainingSec, 2400);
  // Bounce repeatedly: time never increases for either skill.
  r = switchSkillTime(ledger, 'reading', 2300, 'writing', 3600);
  ledger = r.ledger;
  assert.equal(r.remainingSec, 3000);
  r = switchSkillTime(ledger, 'writing', 2900, 'reading', 3600);
  assert.equal(r.remainingSec, 2300);
  // Cap (e.g. synchronised Listening) can only reduce, never grant.
  r = switchSkillTime(ledger, 'reading', 2300, 'listening', 900);
  assert.equal(r.remainingSec, 900);
  assert.ok(examSrc.includes('bankAndRestoreSkillTime'), 'room uses the ledger');
  assert.ok(!/handleSwitchModule[\s\S]{0,1200}setTimeRemainingSec\(dur\)/.test(examSrc), 'no fresh-clock module switch');
});

test('retake clears essays before resetting the clock', () => {
  const retake = examSrc.slice(examSrc.indexOf('onRetake={() => {'));
  assert.ok(retake.indexOf("setTask1Essay('')") > -1);
  assert.ok(retake.indexOf("setTask1Essay('')") < retake.indexOf('setTimeRemainingSec(retakeDur)'));
});

test('Writing exam room has no sample-load or model-guide path', () => {
  assert.ok(!writingSrc.includes('Load Sample Draft'));
  assert.ok(!writingSrc.includes('Load Sample into Editor'));
  assert.ok(!writingSrc.includes('handleLoadTutorialSample'));
  assert.ok(!writingSrc.includes('showPracticeGuideModal'));
  assert.ok(!writingSrc.includes('Model Response &amp; Structure Guide'));
  assert.ok(!writingSrc.includes('writing-practice-set-select'), 'no mid-exam set picker');
  assert.ok(writingSrc.includes('data-testid="writing-paper-locked"'));
  assert.ok(writingSrc.includes('Format is locked for this CD Exam Mock attempt'));
  assert.ok(!/onSelect=\{\(nextId\)[\s\S]{0,600}setTimeRemainingSec\(60 \* 60\)/.test(writingSrc), 'no set-switch timer reset');
});

test('Writing exam room SSR shows no sample/model/practice-set controls', () => {
  const html = renderToStaticMarkup(
    React.createElement(CDIELTSWritingExamRoom, { onExit: () => {}, onShowToast: () => {} })
  );
  assert.ok(!html.includes('Load Sample'));
  assert.ok(!html.includes('Model Response'));
  assert.ok(!html.includes('writing-practice-set-select'));
});

test('sample/model provenance: verbatim sample blocked, own essay not blocked', () => {
  const sample = ACADEMIC_WRITING_SETS[0].task2SampleCandidateDraft;
  assert.ok(sample.length > 200);
  assert.equal(isSampleOrModelText(sample, [sample]), true);
  assert.equal(isSampleOrModelText(sample.toUpperCase(), [sample]), true, 'case-insensitive');
  assert.equal(isSampleOrModelText(`${sample} In conclusion, I agree.`, [sample]), true, 'near-verbatim containment');
  const own = 'University fees are a difficult topic for many families in my country. '.repeat(8);
  assert.equal(isSampleOrModelText(own, [sample]), false);
  assert.equal(isSampleOrModelText('Too short to be a sample.', [sample]), false);
  assert.ok(writingSrc.includes('blockSampleTextScoring'), 'writing scoring funnel guarded');
  assert.ok(examSrc.includes('isSampleOrModelText(submittedTask1Essay'), 'full-mock writing guarded');
  assert.ok(examSrc.includes('sampleTextExcluded'), 'provenance marked in results');
});

test('Speaking strict: one repeat, spoken-only Part 1/3, cue card shown, no live transcript', () => {
  assert.equal(canRepeatSpeakingQuestion(0), true);
  assert.equal(canRepeatSpeakingQuestion(1), false);
  assert.equal(canRepeatSpeakingQuestion(5), false);
  assert.equal(shouldShowSpeakingQuestionText(1), false);
  assert.equal(shouldShowSpeakingQuestionText(2), true);
  assert.equal(shouldShowSpeakingQuestionText(3), false);
  assert.equal(shouldShowLiveSpeakingTranscript('cd_exam'), false);
  assert.equal(shouldShowLiveSpeakingTranscript('practice'), true);

  assert.ok(!speakingSrc.includes('Hear Question Again'), 'unlimited replay label gone');
  assert.ok(speakingSrc.includes('Ask Examiner to Repeat (once)'));
  assert.ok(speakingSrc.includes('canRepeatSpeakingQuestion(repeatsUsedForCurrent)'), 'handler guard');
  assert.ok(!speakingSrc.includes('&ldquo;{activeSet.part1Questions[part1Index]?.question}&rdquo;'));
  assert.ok(!speakingSrc.includes('&ldquo;{activeSet.part3Questions[part3Index]?.question}&rdquo;'));
  assert.ok(!speakingSrc.includes('&ldquo;{activeExaminerUtterance}&rdquo;'), 'no examiner captions');
  assert.ok(speakingSrc.includes('showLiveTranscript && liveTranscript'), 'live transcript render gated off in exam');
  assert.ok(speakingSrc.includes('No Live Transcript in CD Exam Mock'));
  assert.ok(speakingSrc.includes('allowRetake={false}'), 'retake lock preserved');
  assert.ok(speakingSrc.includes('part2CueCard.prompt'), 'Part 2 cue card still shown');
});

test('CDIELTSExamMode SSR (default strict) renders exam room without practice helps', () => {
  const html = renderToStaticMarkup(
    React.createElement(CDIELTSExamMode, {
      onExit: () => {},
      onShowToast: () => {},
      initialSkill: 'reading',
      standaloneSkill: true
    })
  );
  assert.ok(!html.includes('Audio Transcript'));
  assert.ok(!html.includes('Answer Key'));
  assert.ok(!html.includes('Model Response'));
  assert.ok(!html.includes("Barnaby's exam guide") && !html.includes('Barnaby’s exam guide'));
});

test('CDIELTSSpeakingSuite (strict full-mock Speaking) has no mid-exam helps', () => {
  const suiteSrc = read('src/components/cdielts/CDIELTSSpeakingSuite.tsx');
  // No toggles to reveal question text / metrics / sample answers
  assert.ok(!suiteSrc.includes('hidePromptText'), 'no question-text toggle');
  assert.ok(!suiteSrc.includes('showLiveMetrics'), 'no live-metrics toggle');
  assert.ok(!suiteSrc.includes('showPracticeGuideModal'), 'no Band 8 sample guide mid-exam');
  assert.ok(!suiteSrc.includes('Band 8 Sample Answers'));
  assert.ok(!suiteSrc.includes('Live Speech Metrics'));
  assert.ok(!suiteSrc.includes('Audio-Only Questions'));
  // Part 1/3 spoken only; Part 2 cue card stays
  assert.ok(suiteSrc.includes('shouldShowSpeakingQuestionText(1)'));
  assert.ok(suiteSrc.includes('shouldShowSpeakingQuestionText(3)'));
  assert.ok(!suiteSrc.includes('`"${part1Questions[part1QuestionIdx]}"`'));
  assert.ok(!suiteSrc.includes('`"${part3Questions[part3QuestionIdx]}"`'));
  assert.ok(suiteSrc.includes('Candidate Task Card'), 'Part 2 cue card still shown');
  // Repeat once per question with counter + handler guard
  assert.ok(!suiteSrc.includes('<span>Repeat Question</span>'), 'unlimited repeat label gone');
  assert.ok(suiteSrc.includes('Ask Examiner to Repeat (once)'));
  assert.ok(suiteSrc.includes('canRepeatSpeakingQuestion(repeatsUsedForCurrent)'));
  assert.ok(suiteSrc.includes('handleRepeatQuestion(part1Questions[part1QuestionIdx])'));
  assert.ok(suiteSrc.includes('handleRepeatQuestion(part3Questions[part3QuestionIdx])'));
  // Live own-transcript never rendered/editable mid-exam; typed path unreachable
  assert.ok(!suiteSrc.includes('handleManualTranscriptEdit'), 'typed-edit path removed');
  assert.ok(!suiteSrc.includes('value={spokenTranscript}'), 'no editable transcript textarea');
  assert.ok(suiteSrc.includes('showLiveTranscript'), 'transcript render gated by examIntegrity helper');
  assert.ok(suiteSrc.includes("shouldShowLiveSpeakingTranscript('cd_exam')"));
  assert.ok(suiteSrc.includes('No Live Transcript in CD Exam Mock'));
  assert.ok(suiteSrc.includes('data-testid="speaking-live-capture-status"'));
  // Topic set locked once interview starts
  assert.ok(suiteSrc.includes('data-testid="speaking-topic-set-locked"'));
});
