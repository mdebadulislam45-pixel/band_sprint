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
  assert.match(r1.partnerText, /family|memorable|picture/i, 'follow-up remembers answer content');
  const r2 = partnerReply(r1.session, 'We spent two days there and my mother cooked for everyone in the evening.', { hadAudio: true, durationSeconds: 12 });
  assert.ok(r2.session.turns.length > r1.session.turns.length);
});

test('correction catches grammar, vocab, better sentence, drill', () => {
  const c = correctAnswer(getPartner('nasrin'), 'I am student and yesterday I go to market because it is more better and I discuss about informations with peoples.', false);
  assert.ok(c.fixes.length >= 2, JSON.stringify(c.fixes));
  assert.ok(c.betterSentence);
  assert.match(c.drill, /drill/i);
  assert.match(c.bandNote, /No band claimed from typed text/);
});

test('audio answer gets band-relevant note, still no invented band', () => {
  const c = correctAnswer(getPartner('arthur'), 'In my view, public transport should be subsidised because it reduces congestion, although governments must balance the cost against other priorities such as healthcare and education.', true, 25);
  assert.match(c.bandNote, /scored mock/);
  assert.doesNotMatch(c.bandNote, /Band [0-9]/);
  assert.ok(c.pronunciationTip);
});

test('part modes and summary', () => {
  for (const mode of ['part1', 'part2', 'part3'] as const) {
    const s = startSession('aria', mode);
    assert.ok(s.turns[1].text.length > 10);
  }
  let s = startSession('natasha', 'part1');
  for (let i = 0; i < 3; i++) {
    s = partnerReply(s, 'I am student and I study every day with my friends at the library near my home.', { hadAudio: false }).session;
  }
  const summary = sessionSummary(s);
  assert.match(summary[0], /3 answers/);
  assert.match(summary.join(' '), /article/i);
});
