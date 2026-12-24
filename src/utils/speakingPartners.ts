/**
 * AI Speaking Partners — multiple actual partners, each with their own
 * personality, voice (studio speaker), accent, gender and teaching style.
 * Conversation is turn-taking with session memory, follow-ups, correction
 * after each answer (grammar / vocab / pronunciation tips, better sentence),
 * honest band-relevant feedback (never an invented band without audio),
 * tips + drills, adaptive difficulty, Part 1/2/3 + free talk.
 * Practice only — CD Exam Mock stays strict, no correction during exam.
 */
import { analyzeSpeakingTranscript } from './coachTrainers';

export type PartnerMode = 'free' | 'part1' | 'part2' | 'part3';
export type Difficulty = 'gentle' | 'standard' | 'challenge';

export interface SpeakingPartner {
  id: string;
  name: string;
  title: string;
  personality: string;
  teachingStyle: string;
  accent: string;
  gender: 'male' | 'female';
  /** Studio TTS speaker — distinct per partner. */
  speakerId: string;
  avatar: { emoji: string; gradient: string; initials: string };
  catchphrase: string;
  greeting: string;
  correctionStyle: 'gentle' | 'direct' | 'strict' | 'encouraging';
  banglaSupport: boolean;
  bestFor: string;
}

export const SPEAKING_PARTNERS: SpeakingPartner[] = [
  {
    id: 'clara', name: 'Dr. Clara Sterling', title: 'Friendly British Coach',
    personality: 'Warm, patient, quietly funny. Celebrates small wins, never rushes you.',
    teachingStyle: 'Gentle corrections with a better sentence you can repeat aloud.',
    accent: 'British', gender: 'female', speakerId: 'speaker_05',
    avatar: { emoji: '🦉', gradient: 'from-teal-500 to-emerald-700', initials: 'CS' },
    catchphrase: 'Lovely — let\'s polish that together.',
    greeting: 'Hello! I\'m Clara. No pressure here — we\'ll chat, and I\'ll gently polish your English as we go. What shall we talk about first?',
    correctionStyle: 'gentle', banglaSupport: false, bestFor: 'Building confidence, Part 1 fluency'
  },
  {
    id: 'arthur', name: 'Prof. Arthur Pendelton', title: 'Strict Examiner',
    personality: 'Formal, precise, examiner-like. Short questions, high standards, honest verdicts.',
    teachingStyle: 'Direct correction after each answer; flags band-limiting errors first.',
    accent: 'British', gender: 'male', speakerId: 'speaker_04',
    avatar: { emoji: '🎓', gradient: 'from-slate-700 to-slate-900', initials: 'AP' },
    catchphrase: 'Precision matters. Again, please.',
    greeting: 'Good day. I am Professor Pendelton. I will examine you as the real test does — then tell you exactly what limited your answer. Shall we begin?',
    correctionStyle: 'strict', banglaSupport: false, bestFor: 'Mock pressure, Part 3 depth'
  },
  {
    id: 'natasha', name: 'Natasha Reid', title: 'Australian Mate',
    personality: 'Relaxed, cheerful, lots of energy. Makes speaking feel like a café chat.',
    teachingStyle: 'Encouraging tips, natural collocations, keeps you talking longer.',
    accent: 'Australian', gender: 'female', speakerId: 'speaker_07',
    avatar: { emoji: '☀️', gradient: 'from-amber-400 to-orange-600', initials: 'NR' },
    catchphrase: 'No worries — say it your way first!',
    greeting: 'Hey! Natasha here, from Sydney. Grab a coffee in your mind and just talk — I\'ll throw in handy phrases as we chat. How\'s your day going?',
    correctionStyle: 'encouraging', banglaSupport: false, bestFor: 'Fluency, natural phrases, Part 1'
  },
  {
    id: 'william', name: 'William Fraser', title: 'Australian Storyteller',
    personality: 'Easygoing storyteller who loves examples and personal anecdotes.',
    teachingStyle: 'Pushes Answer → Reason → Example with follow-up "why" questions.',
    accent: 'Australian', gender: 'male', speakerId: 'speaker_06',
    avatar: { emoji: '🌏', gradient: 'from-sky-500 to-blue-700', initials: 'WF' },
    catchphrase: 'Good start — now give me the story behind it.',
    greeting: 'G\'day, I\'m William. I love a good story, so expect me to ask "why?" a lot. Tell me — what\'s something you enjoyed recently?',
    correctionStyle: 'encouraging', banglaSupport: false, bestFor: 'Part 2 long turns, examples'
  },
  {
    id: 'aria', name: 'Aria Bennett', title: 'American Tutor',
    personality: 'Upbeat, structured, goal-focused. Loves checklists and quick drills.',
    teachingStyle: 'Direct fixes + a 30-second drill after every correction.',
    accent: 'American', gender: 'female', speakerId: 'speaker_20',
    avatar: { emoji: '⭐', gradient: 'from-violet-500 to-purple-700', initials: 'AB' },
    catchphrase: 'Great effort — here\'s your upgrade.',
    greeting: 'Hi, I\'m Aria! We\'ll set a tiny goal each round and smash it. Ready? Tell me about your hometown in three sentences.',
    correctionStyle: 'direct', banglaSupport: false, bestFor: 'Drills, vocabulary upgrades'
  },
  {
    id: 'christopher', name: 'Christopher Brooks', title: 'American Debate Partner',
    personality: 'Curious debater. Challenges your opinion politely, plays devil\'s advocate.',
    teachingStyle: 'Follow-up challenges that force complex sentences and linking words.',
    accent: 'American', gender: 'male', speakerId: 'speaker_09',
    avatar: { emoji: '💬', gradient: 'from-indigo-500 to-indigo-800', initials: 'CB' },
    catchphrase: 'Interesting — but what about the other side?',
    greeting: 'Hey, Christopher here. I like big questions. Here\'s one: is technology making us closer or lonelier? Convince me.',
    correctionStyle: 'direct', banglaSupport: false, bestFor: 'Part 3 argument, complex sentences'
  },
  {
    id: 'emily', name: 'Dr. Emily Byrne', title: 'Irish Encourager',
    personality: 'Kind, musical, story-driven. Notices pronunciation kindly and precisely.',
    teachingStyle: 'Pronunciation tips + word-stress practice inside real conversation.',
    accent: 'Irish', gender: 'female', speakerId: 'speaker_16',
    avatar: { emoji: '🍀', gradient: 'from-green-500 to-green-800', initials: 'EB' },
    catchphrase: 'Beautiful try — hear how it sings now?',
    greeting: 'Hello there, I\'m Emily from Dublin. We\'ll chat and I\'ll help your words land clearly. What music or films do you love?',
    correctionStyle: 'gentle', banglaSupport: false, bestFor: 'Pronunciation, intonation'
  },
  {
    id: 'reginald', name: 'Grandpa Reginald Whitmore', title: 'Elder Professor',
    personality: 'Slow, wise, grandfatherly. Rich vocabulary, gentle humour, long pauses are fine.',
    teachingStyle: 'Teaches one elegant phrase per answer; models Band 8 phrasing slowly.',
    accent: 'British', gender: 'male', speakerId: 'speaker_23',
    avatar: { emoji: '📚', gradient: 'from-stone-500 to-stone-800', initials: 'RW' },
    catchphrase: 'Ah, a fine thought. Let me lend you a finer phrase.',
    greeting: 'Come in, come in. I\'m Reginald. At my age we savour conversation. Tell me, what has life taught you lately?',
    correctionStyle: 'gentle', banglaSupport: false, bestFor: 'Band 8 phrases, calm pace'
  },
  {
    id: 'nasrin', name: 'Nasrin Rahman', title: 'Bangla-Supportive Mentor',
    personality: 'Warm Bangladeshi mentor. Explains tricky points in simple English, Bangla gloss when stuck.',
    teachingStyle: 'Corrects common Bangla-speaker errors (articles, tense, prepositions) with Bangla hints.',
    accent: 'British', gender: 'female', speakerId: 'speaker_18',
    avatar: { emoji: '🌸', gradient: 'from-rose-400 to-rose-700', initials: 'NR' },
    catchphrase: 'Parba tumi — you can do this, step by step.',
    greeting: 'Assalamu alaikum! I\'m Nasrin. Ami bujhi — speaking English feels hard at first. We\'ll go step by step, Bangla help when you need it. Kemon acho? Tell me about your day in English.',
    correctionStyle: 'encouraging', banglaSupport: true, bestFor: 'Bangla speakers, common-error fixes'
  }
];

export function getPartner(id: string): SpeakingPartner {
  return SPEAKING_PARTNERS.find((p) => p.id === id) || SPEAKING_PARTNERS[0];
}

// ---------------------------------------------------------------------------
// Question banks per mode (follow-ups generated from the answer itself)
// ---------------------------------------------------------------------------

export const PARTNER_QUESTIONS: Record<PartnerMode, string[]> = {
  free: [
    'What did you do yesterday that you enjoyed?',
    'Tell me about your hometown — what makes it special?',
    'What is a hobby you would love more time for?',
    'Describe a person who has influenced you.',
    'What are your plans for the next year?',
    'If you could travel anywhere tomorrow, where would you go?'
  ],
  part1: [
    'Do you work or are you a student?',
    'How often do you use the internet, and for what?',
    'Do you prefer mornings or evenings? Why?',
    'What kind of music do you listen to?',
    'How do you usually spend your weekends?',
    'Do you like cooking? What can you make?'
  ],
  part2: [
    'Describe a memorable journey you have taken. You should say where you went, who you were with, what you did, and explain why it was memorable.',
    'Describe a skill you learned as a child. You should say what it was, who taught you, how you practised, and explain how it helps you now.',
    'Describe a place in Bangladesh you recommend. You should say where it is, what visitors can do there, when to go, and explain why you recommend it.',
    'Describe a time you helped someone. You should say who it was, what happened, what you did, and explain how you felt.'
  ],
  part3: [
    'How has technology changed the way people communicate in your country?',
    'Should public transport be free? Why or why not?',
    'What are the advantages and disadvantages of working from home?',
    'How can governments encourage people to live healthier lives?',
    'Do you think children today have too much screen time?',
    'What skills will be most important for jobs in the future?'
  ]
};

export interface PartnerTurn {
  role: 'partner' | 'user';
  text: string;
  correction?: PartnerCorrection;
}

export interface PartnerCorrection {
  praise: string;
  fixes: Array<{ issue: string; better: string; why: string }>;
  vocabUpgrade: string | null;
  pronunciationTip: string | null;
  betterSentence: string | null;
  drill: string;
  bandNote: string;
}

export interface PartnerSession {
  partnerId: string;
  mode: PartnerMode;
  difficulty: Difficulty;
  turns: PartnerTurn[];
  questionIdx: number;
  topicsMentioned: string[];
  errorCounts: Record<string, number>;
}

export function startSession(partnerId: string, mode: PartnerMode, difficulty: Difficulty = 'standard'): PartnerSession {
  const partner = getPartner(partnerId);
  return {
    partnerId, mode, difficulty,
    turns: [
      { role: 'partner', text: partner.greeting },
      { role: 'partner', text: PARTNER_QUESTIONS[mode][0] }
    ],
    questionIdx: 0, topicsMentioned: [], errorCounts: {}
  };
}

// Common learner-error patterns (esp. Bangla speakers) — deterministic,
// honest: only fires when the pattern is actually in the transcript.
const ERROR_PATTERNS: Array<{ key: string; re: RegExp; issue: string; fix: (m: string) => string; why: string }> = [
  { key: 'article', re: /\bi am (student|teacher|doctor|engineer|driver)\b/i, issue: 'Missing article before a job/role', fix: (m) => m.replace(/i am /i, 'I am a '), why: 'Jobs need "a/an": I am a student.' },
  { key: 'tense-yesterday', re: /\byesterday i (go|come|eat|see|buy|meet)\b/i, issue: 'Present tense with "yesterday"', fix: () => 'Yesterday I went / came / ate…', why: 'Past time marker → past tense.' },
  { key: 'more-better', re: /\bmore (better|easier|faster|bigger)\b/i, issue: 'Double comparative', fix: (m) => m.replace(/^more /i, ''), why: 'Use better/easier alone, not "more better".' },
  { key: 'discuss-about', re: /\bdiscuss about\b/i, issue: '"Discuss about" is wrong', fix: () => 'discuss (no "about")', why: 'Discuss is transitive: discuss the topic.' },
  { key: 'married-with', re: /\bmarried with\b/i, issue: '"Married with"', fix: () => 'married to', why: 'The collocation is married to someone.' },
  { key: 'depend-of', re: /\bdepend(s|ed)? of\b/i, issue: '"Depend of"', fix: () => 'depend on', why: 'The collocation is depend on.' },
  { key: 'informations', re: /\binformations\b/i, issue: '"Informations" is uncountable', fix: () => 'information', why: 'Information has no plural -s.' },
  { key: 'peoples', re: /\bpeoples\b/i, issue: '"Peoples"', fix: () => 'people', why: 'People is already plural.' },
  { key: 'i-am-agree', re: /\bi am agree\b/i, issue: '"I am agree"', fix: () => 'I agree', why: 'Agree is a verb: I agree (not I am agree).' },
  { key: 'since-years', re: /\bsince (two|three|four|five|\d+) years\b/i, issue: '"Since + duration"', fix: () => 'for two years', why: 'Duration → for; point in time → since.' }
];

const VOCAB_UPGRADES: Array<{ re: RegExp; upgrade: string }> = [
  { re: /\bvery important\b/i, upgrade: '"very important" → "crucial / essential"' },
  { re: /\bvery good\b/i, upgrade: '"very good" → "excellent / outstanding"' },
  { re: /\ba lot of\b/i, upgrade: '"a lot of" → "a great deal of / numerous"' },
  { re: /\bi think\b/i, upgrade: '"I think" → "In my view / I would argue that"' },
  { re: /\bgood for\b/i, upgrade: '"good for" → "beneficial for"' },
  { re: /\bbecause\b/i, upgrade: 'Add range: "due to the fact that / as a result"' }
];

export function correctAnswer(partner: SpeakingPartner, answer: string, hadAudio: boolean, durationSeconds?: number): PartnerCorrection {
  const analysis = analyzeSpeakingTranscript(answer, durationSeconds);
  const fixes: PartnerCorrection['fixes'] = [];
  for (const p of ERROR_PATTERNS) {
    const m = answer.match(p.re);
    if (m) fixes.push({ issue: p.issue, better: p.fix(m[0]), why: p.why });
    if (fixes.length >= 3) break;
  }
  const vocab = VOCAB_UPGRADES.find((v) => v.re.test(answer));
  const praiseByStyle: Record<SpeakingPartner['correctionStyle'], string> = {
    gentle: analysis.wordCount >= 40 ? 'Lovely, that flowed well.' : 'Good start — let\'s stretch it a little.',
    encouraging: analysis.wordCount >= 40 ? 'Yes! That was a proper answer.' : 'Nice try — now let\'s make it longer together.',
    direct: analysis.wordCount >= 40 ? 'Solid answer. Here is the upgrade.' : 'Too short for a strong band — extend it.',
    strict: analysis.wordCount >= 60 ? 'Acceptable length. Now precision.' : 'Insufficient development. An examiner needs more.'
  };
  const betterSentence = fixes.length
    ? `Try saying: "${answer.replace(ERROR_PATTERNS.find((p) => p.re.test(answer))!.re, (m) => fixes[0].better).slice(0, 180)}"`
    : analysis.wordCount < 40
      ? 'Try: Answer → Reason → Example. "I prefer mornings because I concentrate better; for example, I finish my hardest study before noon."'
      : null;
  return {
    praise: `${praiseByStyle[partner.correctionStyle]} (${analysis.wordCount} words${analysis.wordsPerMinute ? `, ${analysis.wordsPerMinute} wpm` : ''})`,
    fixes,
    vocabUpgrade: vocab ? vocab.upgrade : null,
    pronunciationTip: hadAudio
      ? (analysis.fillersPer100 > 4
        ? 'Pause silently instead of fillers — calm pauses sound confident and raise fluency.'
        : 'Stress the key words in each sentence and let your voice fall at full stops.')
      : 'Tip (typed answer, so no pronunciation judgement): read your better sentence aloud twice, stressing the key words.',
    betterSentence,
    drill: fixes.length
      ? `30-second drill: say the corrected sentence 3 times, faster each time.`
      : '30-second drill: retell your answer adding one collocation and one "although" sentence.',
    bandNote: hadAudio
      ? 'Band-relevant: fluency, vocabulary range and grammar accuracy above are from your recorded answer; a full Speaking band needs the scored mock with validated audio.'
      : 'No band claimed from typed text — record your voice for band-relevant feedback, or use CD Exam Mock for a scored result.'
  };
}

function followUp(session: PartnerSession, answer: string): string {
  const lower = answer.toLowerCase();
  const partner = getPartner(session.partnerId);
  const hooks: Array<[RegExp, string]> = [
    [/family|mother|father|parents|sister|brother/, 'You mentioned family — how much time do you spend with them, and what do you enjoy doing together?'],
    [/study|student|university|school|exam|ielts/, 'And how do you usually prepare — alone, or with friends? What works best for you?'],
    [/work|job|office|business/, 'What do you enjoy most about that work, and what is the hardest part?'],
    [/travel|visit|went|trip|cox|dhaka|satkhira|village|city/, 'What was the most memorable moment there? Paint me a picture.'],
    [/music|film|movie|book|read|song/, 'Why does that appeal to you so much? Has your taste changed over time?'],
    [/food|cook|eat|rice|biryani/, 'Who taught you that, and could you cook it for a guest?'],
    [/phone|internet|facebook|youtube|online|technology/, 'Do you think that has made life better overall, or are there downsides?'],
    [/friend|friends/, 'What makes a good friend, in your view?']
  ];
  for (const [re, q] of hooks) if (re.test(lower)) return q;
  const generic = [
    'Why do you think that is?',
    'Can you give me a specific example?',
    'How has that changed over the years?',
    'What would you change about it if you could?',
    partner.correctionStyle === 'strict' ? 'Defend that view against the opposite opinion.' : 'How does that make you feel?'
  ];
  return generic[session.turns.filter((t) => t.role === 'user').length % generic.length];
}

/** One full exchange: user answer → correction + partner follow-up/next question. */
export function partnerReply(
  session: PartnerSession,
  answer: string,
  opts: { hadAudio: boolean; durationSeconds?: number }
): { session: PartnerSession; correction: PartnerCorrection; partnerText: string } {
  const partner = getPartner(session.partnerId);
  const correction = correctAnswer(partner, answer, opts.hadAudio, opts.durationSeconds);
  const errorCounts = { ...session.errorCounts };
  for (const f of correction.fixes) errorCounts[f.issue] = (errorCounts[f.issue] || 0) + 1;

  const userTurns = session.turns.filter((t) => t.role === 'user').length;
  const bank = PARTNER_QUESTIONS[session.mode];
  // Alternate follow-up (memory of their answer) and next bank question.
  const useFollowUp = session.mode === 'free' || userTurns % 2 === 0;
  const nextIdx = Math.min(session.questionIdx + 1, bank.length - 1);
  const nextQ = useFollowUp ? followUp(session, answer) : bank[nextIdx];
  const difficultyNudge = session.difficulty === 'challenge'
    ? ' And no short answers — I want reasons.'
    : session.difficulty === 'gentle' ? ' Take your time.' : '';
  const partnerText = `${correction.praise} ${partner.catchphrase} ${nextQ}${difficultyNudge}`;

  const next: PartnerSession = {
    ...session,
    questionIdx: useFollowUp ? session.questionIdx : nextIdx,
    errorCounts,
    turns: [
      ...session.turns,
      { role: 'user', text: answer, correction },
      { role: 'partner', text: partnerText }
    ]
  };
  return { session: next, correction, partnerText };
}

export function sessionSummary(session: PartnerSession): string[] {
  const userTurns = session.turns.filter((t) => t.role === 'user');
  const totalWords = userTurns.reduce((a, t) => a + t.text.split(/\s+/).filter(Boolean).length, 0);
  const topErrors = Object.entries(session.errorCounts).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return [
    `${userTurns.length} answers, ${totalWords} words spoken/typed this session.`,
    topErrors.length
      ? `Watch these: ${topErrors.map(([k, c]) => `${k} ×${c}`).join('; ')}.`
      : 'No repeated grammar patterns flagged — keep extending answers.',
    'Next: retell your best answer with the better sentences, then try a stricter partner or Part 3.'
  ];
}
