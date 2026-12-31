import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEAKING_PARTNERS, startSession, partnerReply, correctAnswer, getPartner, sessionSummary
} from '../../utils/speakingPartners';

test('multiple partners, distinct voices/personalities/accents', () => {
  assert.ok(SPEAKING_PARTNERS.length >= 8);
  assert.equal(new Set(SPEAKING_PARTNERS.map((p) => p.speakerId)).size, SPEAKING_PARTNERS.length, 'distinct studio voice each');
  assert.equal(new Set(SPEAKING_PARTNERS.map((p) => p.name)).size, SPEAKING_PARTNERS.length);
  assert.ok(new Set(SPEAKING_PARTNERS.map((p) => p.accent)).size >= 4);
  assert.ok(SPEAKING_PARTNERS.some((p) => p.banglaSupport), 'Bangla mentor exists');
  assert.ok(SPEAKING_PARTNERS.some((p) => p.correctionStyle === 'strict'));
  for (const p of SPEAKING_PARTNERS) {
    assert.ok(p.personality.length > 20 && p.greeting.length > 20 && p.teachingStyle.length > 10);
  }
});

test('conversation turn-taking with memory follow-up', () => {
  const s = startSession('clara', 'free');
  assert.equal(s.turns[0].role, 'partner');
  const r1 = partnerReply(s, 'Yesterday I go to Cox\'s Bazar with my family and it was very good because the sea was beautiful and we ate a lot of food together.', { hadAudio: true, durationSeconds: 30 });
  assert.equal(r1.session.turns.filter((t) => t.role === 'user').length, 1);
  assert.match(r1.partnerText, /Cox's Bazar|family|sea/i, 'model references answer content');
  const drillDone = partnerReply(r1.session, r1.correction.drillSentence!, { hadAudio: true });
  assert.match(drillDone.partnerText, /Exact — every word was there/);
  const r2 = partnerReply(drillDone.session, 'We spent two days there and my mother cooked for everyone in the evening.', { hadAudio: true, durationSeconds: 12 });
  assert.ok(r2.session.turns.length > r1.session.turns.length);
});

test('correction catches grammar, vocab, better sentence, drill', () => {
  const c = correctAnswer(getPartner('nasrin'), 'I am student and yesterday I go to market because it is more better and I discuss about informations with peoples.', false);
  assert.ok(c.fixes.length >= 2, JSON.stringify(c.fixes));
  assert.ok(c.betterSentence);
  assert.match(c.drill, /drill/i);
  assert.match(c.bandNote, /no band is claimed from typed text/);
});

test('audio answer gets band-relevant note, still no invented band', () => {
  const c = correctAnswer(getPartner('arthur'), 'In my view, public transport should be subsidised because it reduces congestion, although governments must balance the cost against other priorities such as healthcare and education.', true, 25);
  assert.match(c.bandNote, /scored mock/);
  assert.match(c.bandNote, /not a score for your answer/);
  assert.ok(c.pronunciationTip);
});

test('part modes and summary', () => {
  for (const mode of ['part1', 'part2', 'part3'] as const) {
    const s = startSession('aria', mode);
    // One opening turn with one question (audit 6.6 duplicate opening).
    assert.equal(s.turns.length, 1);
    assert.ok(s.turns[0].text.length > 10);
  }
  let s = startSession('natasha', 'part1');
  for (let i = 0; i < 3; i++) {
    const reply = partnerReply(s, 'I am student and I study every day with my friends at the library near my home.', { hadAudio: false });
    s = partnerReply(reply.session, reply.correction.drillSentence!, { hadAudio: false }).session;
  }
  const summary = sessionSummary(s);
  assert.match(summary[0], /3 answers/);
  assert.match(summary.join(' '), /article/i);
});

// --- Correction quality: every error fixed, clean better sentence -----------

const better = (answer: string) =>
  correctAnswer(getPartner('nasrin'), answer, false).betterSentence || '';

test('go/was/is subject-verb and tense errors are actually fixed', () => {
  assert.match(better('I go to school yesterday'), /I went to school yesterday/);
  assert.match(better('He was go to school'), /He went to school/);
  assert.match(better('She is goes to school every day'), /She goes to school every day/);
  assert.match(better('She is go to school yesterday'), /She went to school yesterday/);
  assert.match(better('I am go to school every day'), /I go to school every day/);
  assert.match(better('I am go to school now'), /I am going to school now/);
  assert.match(better('He go to school and they was happy'), /He goes to school and they were happy/);
  assert.match(better('She have two book'), /She has two books/);
  assert.match(better('My brother go to office every day'), /My brother goes to the office every day/);
  assert.match(better('They doesnt goes to school'), /They don't go to school/);
  assert.match(better("She dont likes cricket"), /She doesn't like cricket/);
  assert.match(better('I have went to Dhaka yesterday'), /I went to Dhaka yesterday/);
  assert.match(better('She has ate rice'), /She has eaten rice/);
  assert.match(better('I did not went to college yesterday'), /I did not go to college yesterday/);
  assert.match(better('Tomorrow I went to my village'), /Tomorrow I will go to my village/);
  assert.match(better('I will meets my grandmother tomorrow'), /I will meet my grandmother tomorrow/);
  assert.match(better('I can to swim but I cannot to speak English'), /I can swim but I cannot speak English/);
  assert.match(better('Where you go yesterday?'), /Where did you go yesterday\?/);
  assert.match(better('What he wants?'), /What does he want\?/);
  assert.match(better('Why you are late today?'), /Why are you late today\?/);
});

test('tense agreement covers subordinate clauses and noun subjects (weather is → was)', () => {
  assert.match(better('Yesterday I go to the park and the weather is nice.'),
    /Yesterday I went to the park and the weather was nice\./);
  assert.match(better('Yesterday I go to the park because the weather is nice.'),
    /Yesterday I went to the park because the weather was nice\./);
  assert.match(better('Yesterday the weather is nice and the food is good and my friends are happy.'),
    /Yesterday the weather was nice and the food was good and my friends were happy\./);
  assert.match(better('Last week she go to Dhaka because the weather is nice and the people are kind.'),
    /Last week she went to Dhaka because the weather was nice and the people were kind\./);
  assert.match(better('Yesterday I am happy because it is sunny.'),
    /Yesterday I was happy because it was sunny\./);
  assert.match(better('Although the weather is nice, I stay home yesterday.'),
    /Although the weather was nice, I stayed home yesterday\./);
  assert.match(better('Yesterday the students play cricket and the weather changes quickly.'),
    /Yesterday the students played cricket and the weather changed quickly\./);
  // Past-narrative carryover into the following state sentences.
  assert.match(better('Yesterday I go to the park. The weather is nice and people are friendly. I am very happy.'),
    /Yesterday I went to the park\. The weather was nice and people were friendly\. I was delighted\./);
  // Explicit present/habitual contrast and general facts stay present.
  assert.match(better('Yesterday I go to school because I usually walk there every day.'),
    /Yesterday I went to school because I usually walk there every day\./);
  const facts = correctAnswer(getPartner('clara'),
    'Yesterday I went to Dhaka. It is the capital of Bangladesh. I am a student.', true, 30);
  assert.equal(facts.fixes.length, 0, JSON.stringify(facts.fixes));
  assert.match(better('Tomorrow the weather was nice.'), /Tomorrow the weather will be nice\./);
});

test('articles, plurals, quantifiers and collocations are fixed', () => {
  assert.match(better('I am student and he is a engineer'), /I am a student and he is an engineer/);
  assert.match(better('She is an university student'), /She is a university student/);
  assert.match(better('Many student is absent and there is many problem'), /Many students are absent and there are many problems/);
  assert.match(better('Each students have a books'), /Each student has a book/);
  assert.match(better('One of my friend is absent'), /One of my friends is absent/);
  assert.match(better('I have many money and many informations'), /much money/);
  assert.match(better('I have many money and many informations'), /much information/);
  assert.match(better('He is married with a doctor and he depend of her'), /married to a doctor/);
  assert.match(better('We discussed about the problem'), /We discussed the problem/);
  assert.match(better('I live in Dhaka since five years'), /I have lived in Dhaka for five years/);
  assert.match(better('I am agree with you'), /I agree with you/);
  assert.match(better('It is more better and more easier'), /It is better and easier/);
  assert.match(better('He is more smarter then me'), /He is smarter than me/);
  assert.match(better('I want go home and I enjoy to play football'), /I want to go home and I enjoy playing football/);
  assert.match(better('I look forward to meet you'), /I look forward to meeting you/);
  assert.match(better('My mother she cooks very well'), /My mother cooks very well/);
  assert.match(better('She speaks English very good'), /She speaks English very well/);
  assert.match(better('I was go to market yesterday and I buyed two mango'), /I went to the market yesterday and I bought two mangoes/);
});

test('better sentence fixes ALL errors, no placeholders or wordy duplication', () => {
  const c = correctAnswer(getPartner('nasrin'),
    'I am student and yesterday I go to market because it is more better and I discuss about informations with peoples.', false);
  // Subordinate/coordinate clauses of a past narrative backshift with it:
  // because it was better … and I discussed … (present identity "I am a
  // student" before the marker clause stays present).
  assert.match(c.betterSentence || '', /I am a student and yesterday I went to the market because it was better and I discussed information with people\./);
  assert.doesNotMatch(c.betterSentence || '', /…|\.\.\.|\/|\bwent \/ came/);
  assert.ok(c.fixes.length >= 5, JSON.stringify(c.fixes));
  for (const f of c.fixes) assert.doesNotMatch(f.better, /…|\//, `placeholder in fix: ${f.better}`);

  const wordy = better('In my opinion, I think due to the fact that technology is important, people return back home');
  assert.doesNotMatch(wordy, /due to the fact|return back|I think/);

  const repeated = better('I I go to the the school every day');
  assert.match(repeated, /I go to the school every day/);
});

test('correct sentences are not flagged (no false corrections)', () => {
  const correct = [
    'I live in Dhaka with my family and I study English every day because I want a good job.',
    'Yesterday I went to the market with my mother and we bought some fish.',
    'She is like her mother in many ways, and she was like a sister to me.',
    'If I were rich, I would travel around the world with my family.',
    'Tomorrow I go to school early and I read a book yesterday.',
    'One of my friends lives in London and works as a nurse.',
    'Each student has a different reason for learning English.',
    'I have lived in this area for five years and I know most of my neighbours.',
    'There are many students in my class, but there is only one teacher.',
    'I went out yesterday, but today I am resting at home because I feel tired.',
    'A university degree is important, and an honest effort matters even more.'
  ];
  for (const sentence of correct) {
    const c = correctAnswer(getPartner('clara'), sentence, true, 30);
    assert.equal(c.fixes.length, 0, `${sentence} -> ${JSON.stringify(c.fixes)}`);
    assert.match(c.betterSentence || '', /Band 7\.5 target model/, sentence);
    assert.ok(c.modelAnswer && c.drillSentence, sentence);
  }
});

test('follow-up stays on the user topic and does not repeat itself', () => {
  let s = startSession('clara', 'free');
  const r1 = partnerReply(s, 'I love playing cricket with my friends every Friday.', { hadAudio: false });
  assert.match(r1.partnerText, /cricket|match|player/i);
  assert.doesNotMatch(r1.partnerText, /family|food|cook/i);
  const afterDrill1 = partnerReply(r1.session, r1.correction.drillSentence!, { hadAudio: false });
  assert.match(afterDrill1.partnerText, /cricket|match|player/i, 'follow-up remembers answer content');
  const r2 = partnerReply(afterDrill1.session, 'Cricket is my favourite sport and I watch every match.', { hadAudio: false });
  assert.match(r2.partnerText, /player|match|cricket/i);
  assert.notEqual(r2.partnerText, r1.partnerText);
  const afterDrill2 = partnerReply(r2.session, r2.correction.drillSentence!, { hadAudio: false });
  const r3 = partnerReply(afterDrill2.session, 'I play cricket with my friends on Fridays.', { hadAudio: false });
  assert.match(r3.partnerText, /cricket/i, 'third turn still on cricket, not drifting to friends');

  const hometownAnswer = partnerReply(startSession('clara', 'free'),
    'My hometown is Satkhira and it is a small, quiet town.', { hadAudio: false });
  const hometown = partnerReply(hometownAnswer.session, hometownAnswer.correction.drillSentence!, { hadAudio: false });
  assert.match(hometown.partnerText, /living there|visited/i);

  const tripAnswer = partnerReply(startSession('clara', 'free'),
    "Yesterday I go to Cox's Bazar with my family and we ate a lot of food together.", { hadAudio: false });
  const trip = partnerReply(tripAnswer.session, tripAnswer.correction.drillSentence!, { hadAudio: false });
  assert.match(trip.partnerText, /memorable|picture|go back/i, 'trip topic, not the incidental food mention');

  const anchoredAnswer = partnerReply(startSession('clara', 'free'),
    'I am learning photography these days and I take pictures of rivers.', { hadAudio: false });
  const anchored = partnerReply(anchoredAnswer.session, anchoredAnswer.correction.drillSentence!, { hadAudio: false });
  assert.match(anchored.partnerText, /started|how often/i);

  const short = partnerReply(startSession('clara', 'part1'), 'Yes, I do.', { hadAudio: false });
  assert.doesNotMatch(short.partnerText, /You mentioned (What|Where|How)/);
});
