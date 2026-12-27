import { analyzeTextQualitySignals } from '../../utils/scoringIntegrity';

export type PreviewTabId = 'listening' | 'reading' | 'writing' | 'speaking';

export interface ListeningTurn {
  speaker: string;
  accent: string;
  line: string;
}

export const LISTENING_SAMPLE_TURNS: ListeningTurn[] = [
  {
    speaker: 'Receptionist',
    accent: 'British RP',
    line: 'Good morning, Westford Community Library. Are you calling about the weekend archival workshop?'
  },
  {
    speaker: 'Applicant',
    accent: 'Candidate',
    line: 'Yes, hello. Does the session still begin at nine-thirty on Saturday morning?'
  },
  {
    speaker: 'Receptionist',
    accent: 'British RP',
    line: 'We originally listed nine-thirty on the flyer, but the lead curator moved registration to ten-fifteen in Room B14.'
  }
];

export const SPEAKING_SAMPLE_PARTS = [
  {
    part: 'Part 1 · Introduction & Interview',
    examiner: 'Prof. Arthur Pendelton (British RP)',
    prompt: 'Let us talk about reading habits. Do you prefer reading printed books or digital articles on a screen, and why?',
    sampleResponse:
      'For deep academic study I strongly prefer printed texts because physical page layout aids spatial memory, whereas for daily international news I rely on digital editions.',
    rubricNote:
      'Lexical Resource (Band 8.0 est.): Uses precise collocations ("spatial memory", "deep academic study") and clear contrastive subordination ("whereas") without hesitation.'
  },
  {
    part: 'Part 2 · Individual Long Turn (Cue Card)',
    examiner: 'Dr. Clara Sterling (British RP)',
    prompt: 'Describe a skill you learned outside formal education that proved practical in your daily life. You have 1 minute to prepare and up to 2 minutes to speak.',
    sampleResponse:
      'A pivotal skill I acquired independently was touch-typing and structured note-taking during university lectures, which doubled my drafting speed for timed essays.',
    rubricNote:
      'Coherence & Cohesion (Band 8.0 est.): Establishes clear context immediately and links the learned skill directly to measurable academic outcomes.'
  },
  {
    part: 'Part 3 · Two-Way Abstract Discussion',
    examiner: 'Prof. Arthur Pendelton (British RP)',
    prompt: 'To what extent should universities prioritize practical workplace communication over traditional written examinations?',
    sampleResponse:
      'Rather than treating them as mutually exclusive, curricula should integrate analytical writing with collaborative oral defense so graduates can articulate complex findings clearly.',
    rubricNote:
      'Grammatical Range & Accuracy (Band 8.5 est.): Employs non-finite framing ("Rather than treating...") and balanced complex clauses accurately.'
  }
];

export const SAMPLE_BAND6_DRAFT =
  'Many people think public transport should be free in big cities. Firstly, it will reduce traffic jams on the road because car drivers will take buses. Secondly, it is good for the environment and stops air pollution.';

export const SAMPLE_BAND8_DRAFT =
  'Subsidizing municipal transit offers a pragmatic remedy for metropolitan gridlock. By eliminating fare barriers, commuters are incentivized to shift from private vehicles to high-capacity rail networks, thereby curbing particulate emissions and easing peak-hour congestion.';

const ACADEMIC_LINKERS = [
  'however', 'therefore', 'consequently', 'whereas', 'although', 'moreover',
  'furthermore', 'thereby', 'nevertheless', 'conversely', 'subsequently',
  'by eliminating', 'rather than', 'in contrast', 'as a result', 'notwithstanding'
];

export function evaluateWritingParagraphLive(text: string) {
  const cleaned = text.trim();
  if (!cleaned) {
    return {
      words: 0,
      sentences: 0,
      uniqueRatio: 0,
      linkersFound: [] as string[],
      scores: { tr: 0, cc: 0, lr: 0, gra: 0, overall: 0 },
      summary: 'Type or paste an IELTS Task 2 paragraph above to see an instant heuristic rubric estimate.'
    };
  }

  if (analyzeTextQualitySignals(cleaned).isGibberish) {
    return {
      words: cleaned.split(/\s+/).filter(Boolean).length,
      sentences: 0,
      uniqueRatio: 0,
      linkersFound: [] as string[],
      scores: { tr: 0, cc: 0, lr: 0, gra: 0, overall: 0 },
      summary: 'This does not read as assessable English yet, so no band estimate is shown. Write real sentences about the topic and the estimate will appear.'
    };
  }
  const wordTokens: string[] = cleaned.toLowerCase().match(/[a-z']+/g) ?? [];
  const words = wordTokens.length;
  const sentences = cleaned.split(/[.!?]+/).filter((s) => s.trim().length > 3).length || 1;
  const avgWordsPerSentence = words / sentences;
  const uniqueWords = new Set(wordTokens.filter((w) => w.length > 3));
  const contentWords = wordTokens.filter((w) => w.length > 3).length || 1;
  const uniqueRatio = Math.round((uniqueWords.size / contentWords) * 100);
  const longWords = wordTokens.filter((w) => w.length >= 8).length;
  const lower = cleaned.toLowerCase();
  const linkersFound = ACADEMIC_LINKERS.filter((l) => lower.includes(l));
  const mechanicalLinkers = ['firstly', 'secondly', 'thirdly', 'lastly'].filter((l) => lower.includes(l));

  const clampBand = (val: number) => Math.round(Math.min(8.5, Math.max(4.5, val)) * 2) / 2;

  const tr = clampBand(5.0 + (words >= 35 ? 1.5 : words / 25) + (longWords >= 6 ? 1.5 : longWords >= 4 ? 1.0 : longWords * 0.2));
  const cc = clampBand(5.5 + linkersFound.length * 1.0 - mechanicalLinkers.length * 0.4 + (sentences >= 2 ? 0.5 : 0) + (longWords >= 6 && mechanicalLinkers.length === 0 ? 1.0 : 0));
  const lr = clampBand(5.0 + (uniqueRatio >= 75 ? 1.5 : uniqueRatio / 60) + Math.min(1.5, longWords * 0.25));
  const gra = clampBand(5.0 + (avgWordsPerSentence >= 16 && avgWordsPerSentence <= 28 ? 2.0 : 1.0) + (lower.includes(',') ? 0.5 : 0) + (longWords >= 6 && mechanicalLinkers.length === 0 ? 0.5 : 0));
  const overall = clampBand((tr + cc + lr + gra) / 4);

  let summary = '';
  if (overall >= 7.5) {
    summary = 'Strong lexical precision and organic cohesion. Inside BandSprint Writing, AI evaluation also checks full essay structure, thesis consistency, and exact sentence rewrites.';
  } else if (mechanicalLinkers.length > 0) {
    summary = `Detected mechanical enumerators (${mechanicalLinkers.join(', ')}). Replacing them with causal subordination ("thereby", "whereas") typically lifts Coherence & Cohesion above Band 6.5.`;
  } else if (words < 25) {
    summary = 'Expand this paragraph with a clear causal mechanism or concrete example (aim for 45–80 words per body paragraph) to demonstrate Task Response depth.';
  } else {
    summary = 'Clear meaning, with room to upgrade everyday verbs into academic collocations and vary subordinate clauses for Band 7.5+.';
  }

  return {
    words,
    sentences,
    uniqueRatio,
    linkersFound,
    scores: { tr, cc, lr, gra, overall },
    summary
  };
}

export const COACHING_COMPARISON_ROWS = [
  {
    factor: 'Course Fee & Risk',
    coaching: '৳15,000–৳25,000+ paid upfront for a fixed 2-month batch.',
    bandsprint: 'Everything is free right now (৳0): all features unlocked, full mocks and AI feedback included, no card needed.'
  },
  {
    factor: 'Writing Essay Checking',
    coaching: 'Wait 3–7 days for a teacher to write general comments like "improve cohesion".',
    bandsprint: 'Instant 4-criteria IELTS rubric breakdown (TR, CC, LR, GRA), exact grammar fixes & Band 8+ rewrites.'
  },
  {
    factor: 'Speaking Practice',
    coaching: '5–10 minutes per week in front of 35 classmates, causing hesitation.',
    bandsprint: 'Private 24/7 AI British Examiner (Parts 1–3), live grammar HUD & pronunciation shadowing drills.'
  },
  {
    factor: 'Study Plan & Focus',
    coaching: 'One-size-fits-all syllabus — Band 5.5 and Band 7.5 students sit through the same slides.',
    bandsprint: 'Adaptive roadmap built around your Aim Band, exam countdown, and #1 weakest module.'
  },
  {
    factor: 'Bilingual Trap Clarity',
    coaching: 'Fast English-only answer keys without explaining why distractors trick candidates.',
    bandsprint: 'Built-in English + বাংলা distractor explanations for Reading, Listening, and B2–C2 vocabulary.'
  }
];

export const FAQ_ITEMS = [
  {
    question: 'Is BandSprint really free?',
    answer:
      'Yes — everything is free right now. Every account gets all features unlocked at ৳0 with no card: the ~10-minute (estimated) 4-skill diagnostic, a personalised daily study plan, full original mock tests, the full Learn library (Vocabulary with বাংলা meanings, Grammar, Idioms & Phrases, Collocations, Spelling, Bangla IELTS Guide, Beginner 101), and AI Speaking and Writing evaluations. Paid plans may come later; if they do, pricing will be announced in the app before anything is charged.'
  },
  {
    question: 'Does BandSprint support both Academic and General Training formats?',
    answer:
      'Yes. Inside your workspace you can switch between IELTS Academic and General Training modes. Academic mode focuses on Task 1 data/diagram reports and academic reading passages, while General Training provides Task 1 letter prompts and workplace/social reading texts.'
  },
  {
    question: 'How are Writing and Speaking responses evaluated?',
    answer:
      'Writing submissions and Speaking transcripts are analyzed against the four IELTS assessment criteria: Task Achievement / Task Response (or Fluency & Coherence in Speaking), Coherence & Cohesion, Lexical Resource, and Grammatical Range & Accuracy. You receive criterion-level estimates, grammar fixes, and model revisions.'
  },
  {
    question: 'How do the bilingual English and বাংলা explanations work?',
    answer:
      'Reading and Listening practice sets include distractor analysis in both English and বাংলা so candidates in Bangladesh can quickly identify why a trap answer (such as a time reversal, negation shift, or qualifier mismatch) is wrong, alongside B2–C2 vocabulary meanings.'
  },
  {
    question: 'Is BandSprint affiliated with Cambridge, the British Council, or IDP?',
    answer:
      'No. BandSprint is an independent exam preparation platform. All mocks are original Cambridge-style practice simulations — not the official IELTS test. BandSprint is not affiliated with Cambridge, British Council, or IDP.'
  }
];
