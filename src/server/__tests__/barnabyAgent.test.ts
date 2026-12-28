import assert from 'node:assert/strict';
import test from 'node:test';
import {
  answerAsBarnaby,
  buildBarnabyAgentContextForAi,
  deriveWeakestSkill,
  detectBarnabyIntent,
  EMPTY_BARNABY_MEMORY,
  extractLexicalTerm,
  isBarnabyExamSuppressed,
  isValidBarnabyActionRoute,
  lookupLexical,
  BARNABY_AGENT_ROUTES,
  type BarnabyGrounding,
  type BarnabyLexicalEntry,
} from '../../utils/barnabyAgent';
import {
  EXPANSION_COLLOCATIONS,
  EXPANSION_DECK_ENTRIES,
} from '../../data/lexicalExpansion';

const EMPTY: BarnabyGrounding = {
  userName: 'Imran',
  overallBand: null,
  targetBand: null,
  skillBands: { listening: null, reading: null, writing: null, speaking: null },
  basisLabel: null,
  hasBaseline: false,
  topWeaknessLabel: null,
  streakDays: 0,
  activeToday: false,
  todayMinutes: 0,
  weeklyXp: 0,
  activeDaysLast30: 0,
  mistakesDue: 0,
  mistakesUnmastered: 0,
  topMistakeSummary: null,
  vocabMastered: 0,
  vocabSaved: 0,
  daysUntilExam: null,
  examDate: null,
  completedFullMocks: 0,
  route: '/',
};

const RICH: BarnabyGrounding = {
  ...EMPTY,
  overallBand: 6.5,
  targetBand: 7.5,
  skillBands: { listening: 7.0, reading: 6.0, writing: 6.5, speaking: null },
  basisLabel: 'Based on 10-Min Diagnostic',
  hasBaseline: true,
  streakDays: 4,
  activeToday: true,
  todayMinutes: 25,
  weeklyXp: 180,
  activeDaysLast30: 12,
  mistakesDue: 3,
  mistakesUnmastered: 9,
  vocabMastered: 120,
  vocabSaved: 40,
  daysUntilExam: 18,
  examDate: '2027-01-11',
  completedFullMocks: 2,
  route: '/practice/reading',
};

const LEXICAL: BarnabyLexicalEntry[] = [
  {
    term: 'predicament',
    kind: 'word',
    meaning: 'a difficult situation',
    meaningBn: 'দুর্দশা',
    example: 'They found themselves in a predicament.',
    level: 'C1',
    topic: 'society',
  },
  {
    term: 'break the ice',
    kind: 'idiom',
    meaning: 'to ease initial social awkwardness',
    example: 'A short game helped break the ice.',
    level: 'B2',
  },
];

test('empty data: Barnaby never fabricates a band, gap, streak or due count', () => {
  const progress = answerAsBarnaby({ message: 'What is my band? How am I doing?', grounding: EMPTY });
  assert.match(progress.text, /no assessed overall band/i);
  assert.match(progress.text, /not assessed/i);
  assert.doesNotMatch(progress.text, /Band \d/);

  const gap = answerAsBarnaby({ message: 'How far am I from my target band?', grounding: EMPTY });
  assert.match(gap.text, /not set a target band/i);

  const weak = answerAsBarnaby({ message: 'What is my weakest skill?', grounding: EMPTY });
  assert.match(weak.text, /No skill has been assessed yet/i);
  assert.ok(weak.actions.some((a) => a.route === '/learn/diagnostic'));

  const plan = answerAsBarnaby({ message: 'Give me a study plan', grounding: EMPTY });
  assert.match(plan.text, /no exam date set/i);
  assert.doesNotMatch(plan.text, /\d+ days until/i);

  const vocab = answerAsBarnaby({ message: 'How many vocab words are due?', grounding: EMPTY });
  assert.match(vocab.text, /does not keep per-card due dates/i);
});

test('grounded answers use the actual numbers', () => {
  const progress = answerAsBarnaby({ message: 'Interpret my band progress honestly.', grounding: RICH });
  assert.match(progress.text, /Band 6\.5/);
  assert.match(progress.text, /Reading 6\.0/);
  assert.match(progress.text, /Speaking not assessed/);
  assert.match(progress.text, /gap is 1\.0 band/);

  const streak = answerAsBarnaby({ message: 'What is my streak?', grounding: RICH });
  assert.match(streak.text, /4 days/);
  assert.match(streak.text, /25 logged minutes today/);

  const mistakes = answerAsBarnaby({ message: 'Any mistakes due for review?', grounding: RICH });
  assert.match(mistakes.text, /3 of your 9 unmastered mistakes are due/);
  assert.ok(mistakes.actions.some((a) => a.route === '/progress/mistakes'));

  const plan = answerAsBarnaby({ message: 'Give me a 10-minute plan for my weakest skill.', grounding: RICH });
  assert.match(plan.text, /18 days until your exam/);
  assert.match(plan.text, /Reading/);
});

test('weakest skill derives only from assessed bands', () => {
  assert.equal(deriveWeakestSkill(RICH.skillBands), 'reading');
  assert.equal(deriveWeakestSkill(EMPTY.skillBands), null);
});

test('exam suppression: CD exam routes and global exam give no help or actions', () => {
  for (const route of [
    '/practice/reading/exam',
    '/practice/listening/exam',
    '/practice/writing/exam',
    '/practice/speaking/exam',
  ]) {
    assert.equal(isBarnabyExamSuppressed(route), true, route);
    const reply = answerAsBarnaby({
      message: 'What does predicament mean? Give me a tip',
      grounding: { ...RICH, route },
      lexicalEntries: LEXICAL,
    });
    assert.equal(reply.suppressed, true);
    assert.equal(reply.intent, 'exam_suppressed');
    assert.deepEqual(reply.actions, []);
    assert.doesNotMatch(reply.text, /difficult situation/);
  }
  assert.equal(isBarnabyExamSuppressed('/', true), true);
  assert.equal(isBarnabyExamSuppressed('/practice/reading'), false);
  assert.equal(isBarnabyExamSuppressed('/practice/mock-tests'), false);
});

test('every action route Barnaby can emit is a real app route', () => {
  const messages = [
    'hello',
    'what is my band',
    'how far from target',
    'weakest skill',
    'my streak',
    'mistakes due',
    'how many vocab mastered',
    'study plan',
    'what should I do next',
    'should I take a full mock test next or drill',
    'what does predicament mean',
    'explain grammar conditionals',
    'reading tips',
    'what should I do on this page',
    'I feel tired and overwhelmed',
    'what can you do',
    'who won the football match yesterday',
  ];
  for (const grounding of [EMPTY, RICH]) {
    for (const message of messages) {
      const reply = answerAsBarnaby({ message, grounding, lexicalEntries: LEXICAL });
      for (const a of reply.actions) {
        assert.ok(isValidBarnabyActionRoute(a.route), `${message} -> ${a.route}`);
        assert.ok((BARNABY_AGENT_ROUTES as readonly string[]).includes(a.route));
      }
    }
  }
});

test('lexical lookup: meaning/example from deck, honest miss, real expansion deck', () => {
  assert.equal(extractLexicalTerm('What does "predicament" mean?'), 'predicament');
  assert.equal(extractLexicalTerm('meaning of break the ice'), 'break the ice');

  const hit = answerAsBarnaby({
    message: 'What does predicament mean?',
    grounding: RICH,
    lexicalEntries: LEXICAL,
  });
  assert.equal(hit.intent, 'lexical_lookup');
  assert.match(hit.text, /a difficult situation/);
  assert.match(hit.text, /In use:/);
  assert.ok(hit.actions.some((a) => a.route === '/learn/vocabulary'));

  const idiom = answerAsBarnaby({
    message: 'What does break the ice mean?',
    grounding: RICH,
    lexicalEntries: LEXICAL,
  });
  assert.ok(idiom.actions.some((a) => a.route === '/learn/idioms'));

  const miss = answerAsBarnaby({
    message: 'What does zqxwvut mean?',
    grounding: RICH,
    lexicalEntries: LEXICAL,
  });
  assert.match(miss.text, /not in our decks yet/i);

  // Against the real expansion deck the drawer lazy-loads (1,697 deck
  // entries + 298 collocations = 1,995; pinned in lexicalExpansion tests).
  const realEntries: BarnabyLexicalEntry[] = [
    ...EXPANSION_DECK_ENTRIES.map((e) => ({
      term: e.word,
      kind: 'word' as const,
      meaning: e.definition,
      example: e.example,
    })),
    ...EXPANSION_COLLOCATIONS.map((c) => ({
      term: c.phrase,
      kind: 'collocation' as const,
      meaning: c.definition,
      example: c.ieltsExample,
    })),
  ];
  assert.equal(realEntries.length, 1995);
  const sample = EXPANSION_DECK_ENTRIES[0];
  const found = lookupLexical(sample.word, realEntries);
  assert.ok(found);
  assert.equal(found!.meaning, sample.definition);
  assert.equal(lookupLexical('definitely-not-a-real-term-xyz', realEntries), null);
});

test('session follow-up memory: "and then?" and "example please" stay in thread', () => {
  const first = answerAsBarnaby({
    message: 'What does predicament mean?',
    grounding: RICH,
    lexicalEntries: LEXICAL,
  });
  assert.equal(first.memory.lastTerm, 'predicament');
  const follow = answerAsBarnaby({
    message: 'example please',
    grounding: RICH,
    memory: first.memory,
    lexicalEntries: LEXICAL,
  });
  assert.equal(follow.intent, 'follow_up');
  assert.match(follow.text, /predicament/);

  const plan = answerAsBarnaby({ message: 'Give me a study plan', grounding: RICH });
  const then = answerAsBarnaby({
    message: 'and then?',
    grounding: RICH,
    memory: plan.memory,
  });
  assert.equal(then.intent, 'follow_up');
  assert.match(then.text, /due mistakes first \(3 waiting\)/);

  // No thread yet: clarify honestly instead of pretending to remember.
  const orphan = answerAsBarnaby({ message: 'and then?', grounding: RICH });
  assert.notEqual(orphan.intent, 'follow_up');
});

test('varied replies: same question across turns does not loop one canned line', () => {
  const replies = new Set<string>();
  let memory = EMPTY_BARNABY_MEMORY;
  for (let i = 0; i < 6; i += 1) {
    const reply = answerAsBarnaby({
      message: 'How am I doing? What is my progress?',
      grounding: RICH,
      memory,
    });
    replies.add(reply.text);
    memory = reply.memory;
  }
  assert.ok(replies.size >= 3, `expected varied openers, got ${replies.size}`);

  // No emoji, no hype filler, at most one exclamation mark (Barnaby rules).
  for (const text of replies) {
    assert.doesNotMatch(text, /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
    assert.ok((text.match(/!/g) || []).length <= 1);
    assert.doesNotMatch(text, /great job|awesome|crush it|as an ai/i);
  }
});

test('intent detection covers the drawer quick prompts', () => {
  assert.equal(detectBarnabyIntent('Interpret my band progress honestly.').intent, 'progress');
  assert.equal(detectBarnabyIntent('Should I take a full mock test next or drill one skill?').intent, 'mock_or_drill');
  assert.equal(detectBarnabyIntent('Explain True / False / Not Given traps simply.').intent, 'general_ielts');
  assert.equal(detectBarnabyIntent('I feel overwhelmed—break today into one 5-minute step.').intent, 'motivation');
  assert.equal(detectBarnabyIntent('Which deck helps most with reading?').intent, 'vocab_status');

  const tfng = answerAsBarnaby({
    message: 'Explain True / False / Not Given traps simply.',
    grounding: RICH,
  });
  assert.equal(tfng.answeredLocally, true);
  assert.match(tfng.text, /Not Given means the passage never mentions it/);
});

test('AI grounding context carries facts and limits, no invented values', () => {
  const ctx = buildBarnabyAgentContextForAi(EMPTY);
  assert.match(ctx, /Overall band: not assessed yet/);
  assert.match(ctx, /no exam date set/);
  assert.match(ctx, /never invent/i);
  const richCtx = buildBarnabyAgentContextForAi(RICH);
  assert.match(richCtx, /Overall band: 6\.5/);
  assert.match(richCtx, /Weakest assessed skill\(s\): Reading/);
});
