import { analyzeTextQualitySignals, assessTopicRelevance } from '../../utils/scoringIntegrity';
import { VOCAB_CEFR_RANGE_LABEL } from '../../data/contentCounts';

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
      'Lexical Resource note (short sample, not examiner-marked): uses collocations ("spatial memory", "deep academic study") and contrastive subordination ("whereas").'
  },
  {
    part: 'Part 2 · Individual Long Turn (Cue Card)',
    examiner: 'Dr. Clara Sterling (British RP)',
    prompt: 'Describe a skill you learned outside formal education that proved practical in your daily life. You have 1 minute to prepare and up to 2 minutes to speak.',
    sampleResponse:
      'A pivotal skill I acquired independently was touch-typing and structured note-taking during university lectures, which doubled my drafting speed for timed essays.',
    rubricNote:
      'Coherence note (opening only — a full Part 2 turn runs 1–2 minutes): establishes context and links the skill to a practical outcome.'
  },
  {
    part: 'Part 3 · Two-Way Abstract Discussion',
    examiner: 'Prof. Arthur Pendelton (British RP)',
    prompt: 'To what extent should universities prioritize practical workplace communication over traditional written examinations?',
    sampleResponse:
      'Rather than treating them as mutually exclusive, curricula should integrate analytical writing with collaborative oral defense so graduates can articulate complex findings clearly.',
    rubricNote:
      'Grammar note (short sample, not examiner-marked): non-finite framing ("Rather than treating...") with balanced complex clauses.'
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

  const demoSignals = analyzeTextQualitySignals(cleaned);
  const demoWordCount = cleaned.split(/\s+/).filter(Boolean).length;
  const noEstimate = (summary: string) => ({
    words: demoWordCount,
    sentences: 0,
    uniqueRatio: 0,
    linkersFound: [] as string[],
    scores: { tr: 0, cc: 0, lr: 0, gra: 0, overall: 0 },
    summary
  });
  if (demoSignals.isGibberish) {
    return noEstimate('This does not read as assessable English yet, so no band estimate is shown. Write real sentences about the topic and the estimate will appear.');
  }
  // A paragraph demo needs a paragraph: a few words cannot evidence a
  // band, however polished. (Previously any non-gibberish text was
  // floored at Band 4.5+ by the clamp below.)
  if (demoWordCount < 20) {
    return noEstimate(`Write at least 20 words (a short paragraph) for a demo estimate — ${demoWordCount} written so far. This is a heuristic preview, not an examiner band.`);
  }
  if (demoSignals.isHighlyRepetitive || demoSignals.repeatedSentenceRatio >= 0.35) {
    return noEstimate('This repeats the same sentence or phrases, so no band estimate is shown. Write original sentences that develop the idea.');
  }
  // The demo topic is free public transport; an unrelated paragraph
  // must not collect a Task Response estimate for answering it.
  const demoTopic = assessTopicRelevance(
    cleaned,
    'Should public transport be free in big cities? Discuss traffic, buses, trains, fares and the environment.',
    { minResponseWords: 20 }
  );
  if (demoTopic.isClearlyOffTopic) {
    return noEstimate('This paragraph does not address the demo topic (free public transport in big cities), so no band estimate is shown. Write about that topic to see the preview.');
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

  const clampBand = (val: number) => Math.round(Math.min(8.5, Math.max(3.5, val)) * 2) / 2;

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
    coaching: 'A course fee is usually paid in advance for a fixed batch schedule, before you know whether the class level suits you.',
    bandsprint: 'Everything is free right now (৳0): full mocks and AI feedback included for every account, no bKash payment and no card needed.'
  },
  {
    factor: 'Writing Essay Checking',
    coaching: 'Essay feedback can take days and arrive as general comments like "improve cohesion".',
    bandsprint: '4-criteria practice breakdown (TR, CC, LR, GRA) with grammar fixes and model rewrites when the AI service is available.'
  },
  {
    factor: 'Speaking Practice',
    coaching: 'Short speaking turns in front of a whole class, which can cause hesitation.',
    bandsprint: 'Speaking practice on your own phone (Parts 1–3), at home, without an audience — useful if speaking English in front of a class is the hard part.'
  },
  {
    factor: 'Study Plan & Focus',
    coaching: 'One syllabus for the whole batch — a Band 5.5 student and a Band 7.5 student sit through the same lessons.',
    bandsprint: 'Daily minutes divided by your target band, test date, and weakest skill from the diagnostic.'
  },
  {
    factor: 'Bilingual Trap Clarity',
    coaching: 'Fast English-only answer keys without explaining why distractors trick candidates.',
    bandsprint: `English + বাংলা explanations of why each wrong option is wrong, plus the article and preposition errors Bangla speakers make because Bangla has no a/the. Covers Reading, Listening, and ${VOCAB_CEFR_RANGE_LABEL} vocabulary.`
  }
];

export const FAQ_ITEMS = [
  {
    question: 'Is BandSprint really free?',
    answer:
      'Yes — everything is free right now. Every account gets the same features at ৳0, with no bKash payment and no card: the ~10-minute (estimated) 4-skill diagnostic, a daily study plan based on your diagnostic, full original mock tests, the full Learn library (Vocabulary with বাংলা meanings, Grammar, Idioms & Phrases, Collocations, Spelling, Bangla IELTS Guide, Beginner 101), and AI Speaking and Writing evaluations. Paid plans may come later; if they do, pricing will be announced in the app before anything is charged.'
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
      `Reading and Listening practice sets explain, in English and বাংলা, why a trap answer (a reversed time, a negation, a qualifier such as 'some' instead of 'all') is wrong. Grammar notes do the same for errors that come from Bangla itself: missing a/the, because Bangla has no articles, and prepositions translated word for word, such as 'discuss about'. Vocabulary meanings (${VOCAB_CEFR_RANGE_LABEL}) are given in বাংলা as well.`
  },
  {
    question: 'I finished HSC recently. Is this the right level to start?',
    answer:
      'Yes. HSC English often rewards memorised paragraphs; IELTS rewards timed answers marked on four criteria, which is a different skill. The diagnostic shows where you stand now, and Beginner 101 explains the test format and band descriptors in plain language before you sit a full mock.'
  },
  {
    question: 'Where do I sit the real test?',
    answer:
      'Not here. BandSprint is practice only: you book the official test yourself through the British Council or IDP, at a centre in Dhaka, Chattogram, or another city. Practise in the computer-delivered format here so the screen, timer and question types are familiar on the day.'
  },
  {
    question: 'Is BandSprint affiliated with Cambridge, the British Council, or IDP?',
    answer:
      'No. BandSprint is an independent exam preparation platform. All mocks are original Cambridge-style practice simulations — not the official IELTS test. BandSprint is not affiliated with Cambridge, British Council, or IDP.'
  }
];
