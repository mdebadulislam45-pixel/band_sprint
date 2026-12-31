import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  classifyPartnerUserTurn,
  isIncompleteUserTurn,
  isRepeatQuestionRequest,
  isTranscriptRewrite,
} from '../../utils/partnerTurnIntent';
import { LiveTranscript, shouldCorrect } from '../../utils/livePartnerCall';
import { correctAnswer, getPartner, partnerReply, startSession } from '../../utils/speakingPartners';
import { buildLiveVoiceSessionConfig, buildPartnerSystemInstruction } from '../ai/geminiSmartServices';

const WRONG_INCOMPLETE =
  'Yes, certainly I find myself with enjoying to disconnect from the other distracting activities while listening music, so I think';
const GUESSED_CORRECTED =
  "Yes, certainly. I find myself enjoying disconnecting from other distracting activities while listening to music, so I think it's a great way to unwind.";

test('intent: didn\'t-get-the-question is a repeat request, never an answer', () => {
  for (const text of [
    "I didn't get the question",
    "Sorry, I did not understand the question.",
    'Can you repeat the question please?',
    'Say that again',
    'ami bujhi nai, abar bolen',
  ]) {
    assert.equal(isRepeatQuestionRequest(text), true, text);
    assert.equal(classifyPartnerUserTurn(text), 'repeat-question', text);
    assert.equal(shouldCorrect(text), false, text);
  }
  // Mentioning it and then answering anyway is an answer.
  assert.equal(
    classifyPartnerUserTurn(
      "I didn't understand the question at first, but I think music helps me relax because it blocks out noise and stress."
    ),
    'answer'
  );
});

test('intent: trailing-off sentence is incomplete — wait, do not correct', () => {
  assert.equal(isIncompleteUserTurn(WRONG_INCOMPLETE), true);
  assert.equal(classifyPartnerUserTurn(WRONG_INCOMPLETE), 'incomplete');
  assert.equal(shouldCorrect(WRONG_INCOMPLETE), false);
  assert.equal(isIncompleteUserTurn('I enjoy listening to music because'), true);
  assert.equal(isIncompleteUserTurn('Music helps me relax after a long day.'), false);
  assert.equal(classifyPartnerUserTurn('Music helps me relax after a long day.'), 'answer');
  assert.equal(shouldCorrect('Yesterday I go to the market with my mother.'), true);
});

test('live transcript: guessed corrected completion never replaces exact wrong words', () => {
  assert.equal(isTranscriptRewrite(WRONG_INCOMPLETE, GUESSED_CORRECTED), true);
  const t = new LiveTranscript();
  t.append('partner', 'Do you find that listening to music helps you relax enough to disconnect after a long day?');
  t.closeTurn();
  t.append('you', WRONG_INCOMPLETE);
  t.closeTurn();
  t.append('partner', "Hello! I'm still right here. Please, do continue your thought about disconnecting with music.");
  t.closeTurn();
  // The exact reported failure: he said he didn't get the question,
  // the transcript invented this polished answer instead.
  t.append('you', GUESSED_CORRECTED);
  const userTurns = t.turns.filter((x) => x.role === 'you');
  assert.equal(userTurns.length, 1, 'guessed bubble must not appear');
  assert.equal(userTurns[0].text, WRONG_INCOMPLETE, 'exact wrong/unfinished words stay');
  assert.equal(t.peekPendingUserText(), WRONG_INCOMPLETE);
});

test('live transcript: cumulative divergent chunk cannot rewrite the open user turn', () => {
  const t = new LiveTranscript();
  t.append('you', 'Yesterday I go to the market and we was very happy');
  t.append('you', 'Yesterday I went to the market and we were very happy because the weather was nice.');
  assert.equal(t.turns.length, 1);
  assert.equal(t.turns[0].text, 'Yesterday I go to the market and we was very happy');
  // Exact extension still appends.
  const t2 = new LiveTranscript();
  t2.append('you', 'Yesterday I go ');
  t2.append('you', 'Yesterday I go to the market.');
  assert.equal(t2.turns[0].text, 'Yesterday I go to the market.');
});

test('live transcript: genuine completion joins the same bubble; repeat request is separate', () => {
  const t = new LiveTranscript();
  t.append('you', WRONG_INCOMPLETE);
  t.closeTurn();
  t.append('partner', 'Take your time — finish your thought.');
  t.closeTurn();
  t.append('you', "it's a great way to unwind.");
  const userTurns = t.turns.filter((x) => x.role === 'you');
  assert.equal(userTurns.length, 1);
  assert.equal(userTurns[0].text, `${WRONG_INCOMPLETE} it's a great way to unwind.`);
  assert.equal(t.peekPendingUserText(), userTurns[0].text, 'corrected as one answer');

  const t2 = new LiveTranscript();
  t2.append('you', WRONG_INCOMPLETE);
  t2.closeTurn();
  t2.append('partner', 'Please, do continue your thought about disconnecting with music.');
  t2.closeTurn();
  t2.append('you', "I didn't get the question");
  const turns2 = t2.turns.filter((x) => x.role === 'you');
  assert.equal(turns2.length, 2);
  assert.equal(turns2[0].text, WRONG_INCOMPLETE);
  assert.equal(turns2[1].text, "I didn't get the question");
  assert.equal(t2.peekPendingUserText(), "I didn't get the question");
});

test('fallback chat: repeat request repeats exact last question, no correction/next', () => {
  const s = startSession('clara', 'free');
  const opening = s.turns[0].text;
  const r = partnerReply(s, "I didn't get the question", { hadAudio: true });
  assert.equal(r.session.questionIdx, s.questionIdx, 'question does not advance');
  assert.equal(r.session.turns[1].text, "I didn't get the question", 'exact user words');
  assert.equal(r.session.turns[1].correction, undefined, 'no correction card');
  const question = opening.match(/[^.!?]*\?/g)!.pop()!.trim();
  assert.ok(r.partnerText.includes(question), `repeats exact question: ${r.partnerText}`);
});

test('fallback chat: incomplete answer waits, quotes exact words, no correction/next', () => {
  const s = startSession('clara', 'free');
  const r = partnerReply(s, WRONG_INCOMPLETE, { hadAudio: true });
  assert.equal(r.session.questionIdx, s.questionIdx);
  assert.equal(r.session.turns[1].text, WRONG_INCOMPLETE);
  assert.equal(r.session.turns[1].correction, undefined);
  assert.match(r.partnerText, /Take your time — finish your thought/);
  assert.ok(r.partnerText.includes(WRONG_INCOMPLETE), 'quotes exact unfinished words');
  assert.doesNotMatch(r.partnerText, /great way to unwind/, 'never completes it for him');
});

test('correction keeps wrong answer exact and separate from the fix', () => {
  const wrong = 'Yesterday I go to the market and we was very happy because the weather is nice.';
  const c = correctAnswer(getPartner('clara'), wrong, true);
  assert.equal(c.originalAnswer, wrong, 'original never replaced by corrected version');
  assert.ok(c.betterSentence && !c.betterSentence.includes('we was'), 'fix is separate');
  const r = partnerReply(startSession('clara', 'free'), wrong, { hadAudio: true });
  assert.equal(r.session.turns[1].text, wrong);
  assert.equal(r.session.turns[1].correction?.originalAnswer, wrong);
});

test('live config: VERBATIM transcription + silence wait; instruction forbids guessing', () => {
  const cfg = buildLiveVoiceSessionConfig({ partner: 'clara', mode: 'free', difficulty: 'standard' }) as any;
  assert.equal(cfg.config.inputAudioTranscription.mode, 'VERBATIM');
  assert.deepEqual(cfg.config.inputAudioTranscription.languageCodes, ['en', 'bn']);
  assert.equal(cfg.config.outputAudioTranscription.mode, 'VERBATIM');
  const aad = cfg.config.realtimeInputConfig.automaticActivityDetection;
  assert.equal(aad.endOfSpeechSensitivity, 'END_SENSITIVITY_LOW');
  assert.ok(aad.silenceDurationMs >= 1500, 'waits through thinking pauses');
  const si = buildPartnerSystemInstruction(getPartner('clara'), 'free', 'standard');
  assert.match(si, /VERBATIM RULES — never guess the student's answer/);
  assert.match(si, /Never auto-complete, auto-correct, polish or invent/);
  assert.match(si, /WAIT in silence for them to finish/);
  assert.match(si, /repeat your exact last question word for word and nothing else/);
  assert.match(si, /quote their exact attempt, name the missing\/changed words/);
});

test('UI wiring: correction cards quote exact words; live turnComplete honours intent', () => {
  const call = readFileSync(new URL('../../components/coaches/LivePartnerCall.tsx', import.meta.url), 'utf8');
  assert.match(call, /classifyPartnerUserTurn\(pendingText\)/);
  assert.match(call, /intent === 'model-complaint'/);
  assert.match(call, /comparePartnerDrillAttempt\(expected, userText\)/);
  assert.match(call, /You said: “\{item\.correction\.originalAnswer\}”/);
  const panel = readFileSync(new URL('../../components/coaches/SpeakingPartnersPanel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /You said: “\{turn\.correction\.originalAnswer\}”/);
  assert.match(panel, /rec\.maxAlternatives = 1/);
});
