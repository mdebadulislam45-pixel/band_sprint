import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  classifyPartnerUserTurn,
  isTipRequest,
  parseTipTopic,
} from '../../utils/partnerTurnIntent';
import {
  getPartner,
  partnerReply,
  partnerTipsFor,
  startSession,
} from '../../utils/speakingPartners';
import { shouldCorrect } from '../../utils/livePartnerCall';
import { buildPartnerSystemInstruction } from '../ai/geminiSmartServices';

test('tip requests are recognised in English and Banglish', () => {
  for (const text of [
    'Give me some tips',
    'Any tips for Part 2?',
    'How can I speak more fluently?',
    'How do I improve my grammar?',
    'What should I do to get Band 8?',
    'Can you give me advice for pronunciation?',
    'tips dao',
    'Kivabe improve korbo?',
  ]) {
    assert.equal(isTipRequest(text), true, text);
    assert.equal(classifyPartnerUserTurn(text), 'tip-request', text);
    assert.equal(shouldCorrect(text), false, `no correction card for: ${text}`);
  }
});

test('real answers mentioning advice are not hijacked as tip requests', () => {
  const answer =
    'My teacher gave me advice last year, and I think it helped because I practised speaking every day with my friends at college.';
  assert.equal(classifyPartnerUserTurn(answer), 'answer');
  assert.equal(
    classifyPartnerUserTurn('Technology makes learning easier because shy students can practise without fear.'),
    'answer'
  );
});

test('tip topic is specific, tips rotate and try-now sentence exists', () => {
  assert.equal(parseTipTopic('Any tips for Part 2?'), 'part2');
  assert.equal(parseTipTopic('How can I improve my pronunciation?'), 'pronunciation');
  assert.equal(parseTipTopic('Give me some tips'), 'general');
  const a = partnerTipsFor({ request: 'Give me some tips', seed: 0 });
  const b = partnerTipsFor({ request: 'Give me some tips', seed: 2 });
  assert.equal(a.tips.length, 3);
  assert.ok(a.tryNow.length > 20);
  assert.notDeepEqual(a.tips, b.tips, 'asking twice must not repeat the same list');
  const personal = partnerTipsFor({
    request: 'Give me grammar tips',
    seed: 0,
    lastFix: { issue: 'Comparative', better: 'easier', why: 'never say "more easier".' },
  });
  assert.match(personal.tips[0], /From your own last answer/);
  assert.match(personal.tips[0], /easier/);
});

test('chat: asking for tips gives tips and resumes the question, no correction', () => {
  const r = partnerReply(
    startSession('christopher', 'part3', 'standard', 8),
    'Give me some tips for speaking',
    { hadAudio: true }
  );
  assert.match(r.partnerText, /three tips/i);
  assert.match(r.partnerText, /1\. /);
  assert.match(r.partnerText, /3\. /);
  assert.match(r.partnerText, /\?/, 'resumes with a question');
  const userTurn = r.session.turns.filter((t) => t.role === 'user').at(-1);
  assert.equal(userTurn?.correction, undefined, 'tip request is never corrected');
  assert.equal(r.session.pendingDrill, null);
});

test('chat: tip request mid-drill is not judged and drill survives', () => {
  const r1 = partnerReply(
    startSession('christopher', 'part3', 'standard', 8),
    "No, it can't replace the human language teacher because human teachers have their emotion. AI is helpful, but it can't totally replace a human teacher.",
    { hadAudio: true }
  );
  const drill = r1.session.pendingDrill?.sentence;
  assert.ok(drill);
  const r2 = partnerReply(r1.session, 'How can I improve my fluency?', { hadAudio: true });
  assert.match(r2.partnerText, /three tips/i);
  assert.ok(r2.partnerText.includes(drill!), 'same drill sentence offered again');
  assert.doesNotMatch(r2.partnerText, /Not exact|Almost — you stopped/);
  assert.equal(r2.session.pendingDrill?.sentence, drill);
  assert.equal(r2.session.pendingDrill?.attempts, 0, 'tip request does not use up the repair');
  const r3 = partnerReply(r2.session, drill!, { hadAudio: true });
  assert.match(r3.partnerText, /Exact — every word was there/);
});

test('chat: replies react like a human and vary across turns', () => {
  let s = startSession('clara', 'free');
  const answers = [
    'I love playing cricket with my friends every Friday afternoon near my home because it keeps me fit.',
    'Yesterday I went to the market with my mother and we bought fresh fish for the family.',
    'No, I do not think technology can replace teachers because students need human guidance.',
  ];
  const replies: string[] = [];
  for (const a of answers) {
    const r = partnerReply(s, a, { hadAudio: false });
    replies.push(r.partnerText);
    s = partnerReply(r.session, r.correction.drillSentence!, { hadAudio: false }).session;
  }
  assert.match(replies[1], /Oh nice — I can picture that/);
  assert.match(replies[2], /Fair enough — I see where you're coming from/);
  const openings = replies.map((r) => r.split('.')[0]);
  assert.equal(new Set(openings).size, openings.length, replies.join('\n'));
  for (const r of replies) {
    assert.match(r, /say it like this:/, 'model marker kept for extraction');
    assert.match(r, /repeat only this key sentence:/, 'drill marker kept');
  }
});

test('live prompt: human conversation + tips on request rules', () => {
  const si = buildPartnerSystemInstruction(getPartner('christopher'), 'part3', 'standard', 'en', 8);
  assert.match(si, /SOUND HUMAN, NOT LIKE A MARKING MACHINE/);
  assert.match(si, /React to the MEANING first/);
  assert.match(si, /never repeat the same praise/);
  assert.match(si, /TIPS AND QUESTIONS FROM THE STUDENT — always answer them/);
  assert.match(si, /TWO or THREE concrete, practical tips/);
  assert.match(si, /never a drill attempt/);
  assert.match(si, /resume exactly where you left off/);
  assert.match(si, /tips dao/);
});

test('live call client: tip intent bypasses drill judging, Tips button exists', () => {
  const src = readFileSync(
    new URL('../../components/coaches/LivePartnerCall.tsx', import.meta.url),
    'utf8'
  );
  assert.match(src, /intent === 'tip-request'/);
  assert.match(src, /Give me some tips for speaking/);
  const panel = readFileSync(
    new URL('../../components/coaches/SpeakingPartnersPanel.tsx', import.meta.url),
    'utf8'
  );
  assert.match(panel, /for tips/);
});
