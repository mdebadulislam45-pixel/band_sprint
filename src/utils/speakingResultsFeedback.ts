import {
  DetailedGrammarError,
  SpeakingAnswerRecord,
  SpeakingEvaluationReport,
  SpeakingPart
} from '../types/speakingTypes';
import {
  generateDiagnosticTurnFeedback,
  getIELTSBandDescriptor
} from '../services/SpeakingEvaluationService';
import { roundOfficialIELTSBand } from './scoringIntegrity';
import { getSampleAnswerForPrompt } from './speakingModeContent';

export type SpeakingCriterionName =
  | 'Fluency and Coherence'
  | 'Lexical Resource'
  | 'Grammatical Range and Accuracy'
  | 'Pronunciation';

export interface SpeakingMarkLossMoment {
  id: string;
  questionId: string;
  part: SpeakingPart;
  criterion: SpeakingCriterionName;
  exactQuote: string;
  startIndex: number;
  endIndex: number;
  issueLabel: string;
  whyMarksLost: string;
  betterAlternative: string;
}

export interface SpeakingTurnReviewItem {
  questionId: string;
  part: SpeakingPart;
  topic: string;
  questionText: string;
  transcript: string;
  wordCount: number;
  durationSec: number;
  audioUrl?: string | null;
  audioBytes: number;
  hasRecordedAudio: boolean;
  markLossMoments: SpeakingMarkLossMoment[];
  sampleAnswer: string;
  sampleKeyPhrases: string[];
  examinerRationale?: string;
}

export interface CriterionBreakdownCard {
  id: 'fc' | 'lr' | 'gra' | 'pr';
  name: SpeakingCriterionName;
  band: number | null;
  descriptor: string;
  rationale: string;
  strengths: string[];
  improvement: string;
  markLossCount: number;
}

export interface EnrichedSpeakingResults {
  hasAnySpeech: boolean;
  hasRecordedAudio: boolean;
  overallBand: number | null;
  overallDescriptor: string;
  criteria: CriterionBreakdownCard[];
  allMarkLossMoments: SpeakingMarkLossMoment[];
  turnReviews: SpeakingTurnReviewItem[];
  honestStatusNotice: string | null;
}

export interface SpeakingReviewTurnInput {
  record: SpeakingAnswerRecord;
  audioUrl?: string | null;
  audioBytes?: number;
  sampleAnswer?: string;
  sampleKeyPhrases?: string[];
  aiGrammaticalErrors?: DetailedGrammarError[];
  aiModelAnswer?: string;
  aiExaminerRationale?: string;
  mispronouncedWords?: Array<{
    word: string;
    observedIssue: string;
    ipaTarget: string;
    fixTipBn?: string;
  }>;
}

export interface SpeakingAiSummaryOverride {
  fluencyBand?: number | null;
  lexicalBand?: number | null;
  grammarBand?: number | null;
  pronunciationBand?: number | null;
  criterionNotes?: {
    fluency?: string;
    lexical?: string;
    grammar?: string;
    pronunciation?: string;
  };
  pronunciationSummary?: string;
  grammaticalErrors?: DetailedGrammarError[];
  vocabUpgrades?: Array<{ original: string; upgraded: string; reason?: string }>;
}

const LEXICAL_WEAKNESS_RULES: Array<{
  regex: RegExp;
  label: string;
  why: string;
  upgrade: string;
}> = [
  {
    regex: /\bvery important\b/gi,
    label: 'Generic intensifier + adjective',
    why: 'Relies on "very + simple adjective" rather than C1 academic lexis, keeping Lexical Resource near Band 5.5–6.0.',
    upgrade: 'of paramount importance / indispensable / crucial'
  },
  {
    regex: /\bvery good\b/gi,
    label: 'Basic evaluative phrasing',
    why: 'High-frequency everyday wording lowers precision where examiners expect specific qualitative adjectives.',
    upgrade: 'exceptionally effective / rewarding / commendable'
  },
  {
    regex: /\bvery bad\b/gi,
    label: 'Basic negative phrasing',
    why: 'Generic "very bad" limits Lexical Resource flexibility compared with context-specific negatives.',
    upgrade: 'detrimental / counterproductive / deeply concerning'
  },
  {
    regex: /\bvery big\b/gi,
    label: 'Basic size modifier',
    why: 'Using "very big" signals limited lexical range.',
    upgrade: 'substantial / considerable / large-scale'
  },
  {
    regex: /\bbig problem\b/gi,
    label: 'Informal collocation',
    why: 'Colloquial noun phrase "big problem" lacks register control in Part 2/3 discussions.',
    upgrade: 'pressing challenge / formidable obstacle / systemic issue'
  },
  {
    regex: /\bgood idea\b/gi,
    label: 'Everyday phrasing',
    why: 'Plain everyday phrasing misses an opportunity for C1 evaluative collocations.',
    upgrade: 'viable approach / judicious policy / constructive initiative'
  },
  {
    regex: /\ba lot of\b/gi,
    label: 'Conversational quantifier',
    why: 'Heavy reliance on "a lot of" narrows quantifier variety.',
    upgrade: 'a substantial number of / a wide range of / a considerable volume of'
  },
  {
    regex: /\bmany things\b/gi,
    label: 'Vague placeholder noun ("things")',
    why: 'Vague noun "things" lowers lexical specificity and clarity.',
    upgrade: 'multiple factors / key aspects / practical commitments'
  },
  {
    regex: /\bthings like that\b|\bstuff like that\b|\band things\b/gi,
    label: 'Vague trailing filler phrase',
    why: 'Trailing vague phrases weaken precision and leave ideas half-specified.',
    upgrade: 'specifically naming 1–2 concrete examples instead'
  },
  {
    regex: /\bnice place\b/gi,
    label: 'Uninformative adjective ("nice")',
    why: '"Nice" conveys minimal descriptive imagery for IELTS Part 1/2.',
    upgrade: 'tranquil setting / welcoming neighbourhood / scenic spot'
  }
];

const EXTRA_SPOKEN_GRAMMAR_RULES: Array<{
  regex: RegExp;
  label: string;
  why: string;
  fix: (matched: string) => string;
}> = [
  {
    regex: /\b(he|she|it)\s+don't\b/gi,
    label: 'Subject-verb agreement slip',
    why: 'Third-person singular subjects require "doesn’t", marking a visible Band 5–6 accuracy error.',
    fix: (m) => m.replace(/don't/i, "doesn't")
  },
  {
    regex: /\bthere\s+have\b/gi,
    label: 'Existential clause error',
    why: 'Direct transfer error ("there have" instead of "there is / there are") lowers Grammatical Accuracy.',
    fix: () => 'there is / there are'
  },
  {
    regex: /\b(peoples|childrens|informations|advices|equipments)\b/gi,
    label: 'Pluralization / uncountable noun error',
    why: 'Incorrectly pluralizing irregular or uncountable nouns causes noticeable grammatical slips.',
    fix: (m) => {
      const low = m.toLowerCase();
      if (low === 'peoples') return 'people';
      if (low === 'childrens') return 'children';
      if (low === 'informations') return 'information';
      if (low === 'advices') return 'advice';
      return 'equipment';
    }
  },
  {
    regex: /\bmore\s+better\b|\bmore\s+easier\b|\bmore\s+harder\b/gi,
    label: 'Double comparative error',
    why: 'Combining "more" with an "-er" comparative counts as a clear morphological accuracy error.',
    fix: (m) => m.replace(/more\s+/i, '')
  },
  {
    regex: /\bdiscuss\s+about\b/gi,
    label: 'Transitive verb preposition error',
    why: '"Discuss" takes a direct object without "about" — adding "about" marks a common collocation grammar slip.',
    fix: () => 'discuss (without "about")'
  },
  {
    regex: /\bdidn't\s+(went|came|saw|ate|made|had|took|bought)\b/gi,
    label: 'Double past-tense error',
    why: 'After "didn’t", the main verb must stay in base form; double past marking reduces Grammatical Accuracy.',
    fix: (m) => {
      const map: Record<string, string> = {
        went: 'go',
        came: 'come',
        saw: 'see',
        ate: 'eat',
        made: 'make',
        had: 'have',
        took: 'take',
        bought: 'buy'
      };
      const parts = m.split(/\s+/);
      const base = map[(parts[1] || '').toLowerCase()] || parts[1];
      return `didn't ${base}`;
    }
  },
  {
    regex: /\bi\s+am\s+agree\b|\bi\s+am\s+live\b/gi,
    label: 'Auxiliary verb intrusion',
    why: 'Stative/present simple verbs ("agree", "live") should not take "am" before the base verb.',
    fix: (m) => m.replace(/\bam\s+/i, '')
  }
];

function extractTurnMarkLossMoments(
  input: SpeakingReviewTurnInput,
  hasTurnAudio: boolean,
  globalGrammarErrors: DetailedGrammarError[]
): SpeakingMarkLossMoment[] {
  const { record } = input;
  const transcript = (record.transcript || '').trim();
  const moments: SpeakingMarkLossMoment[] = [];
  if (!transcript) return moments;

  const lower = transcript.toLowerCase();
  const seenSpans = new Set<string>();

  const pushMoment = (
    criterion: SpeakingCriterionName,
    startIndex: number,
    endIndex: number,
    issueLabel: string,
    whyMarksLost: string,
    betterAlternative: string
  ) => {
    if (startIndex < 0 || endIndex <= startIndex || endIndex > transcript.length) return;
    const exactQuote = transcript.slice(startIndex, endIndex);
    const key = `${criterion}:${startIndex}:${exactQuote.toLowerCase()}`;
    if (seenSpans.has(key)) return;
    seenSpans.add(key);
    moments.push({
      id: `ml_${record.questionId}_${moments.length + 1}`,
      questionId: record.questionId,
      part: record.part,
      criterion,
      exactQuote,
      startIndex,
      endIndex,
      issueLabel,
      whyMarksLost,
      betterAlternative
    });
  };

  // 1. Grammatical Range & Accuracy — merge AI errors + diagnostic detector + extra spoken rules
  const diag = generateDiagnosticTurnFeedback(
    record.questionId,
    record.questionText,
    record.part,
    record.topic,
    transcript,
    record.durationSec,
    record.wordsPerMinute
  );

  const mergedGrammarErrors: DetailedGrammarError[] = [
    ...(input.aiGrammaticalErrors || []),
    ...globalGrammarErrors,
    ...(diag.grammaticalErrors || [])
  ];

  for (const err of mergedGrammarErrors) {
    const obs = (err.observed || '').trim();
    if (obs.length < 3) continue;
    const idx = lower.indexOf(obs.toLowerCase());
    if (idx !== -1) {
      pushMoment(
        'Grammatical Range and Accuracy',
        idx,
        idx + obs.length,
        err.ruleCategory || 'Grammatical slip',
        err.explanation || 'Visible grammatical inaccuracy reduces Grammatical Range and Accuracy.',
        err.corrected
      );
    }
  }

  for (const rule of EXTRA_SPOKEN_GRAMMAR_RULES) {
    rule.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.regex.exec(transcript)) !== null) {
      pushMoment(
        'Grammatical Range and Accuracy',
        m.index,
        m.index + m[0].length,
        rule.label,
        rule.why,
        rule.fix(m[0])
      );
      if (moments.length >= 12) break;
    }
  }

  // 2. Fluency and Coherence — verbatim fillers, accidental repeats, abrupt under-development
  const fillerPattern = /\b(um+|uh+|er+|erm+|ah+|you know|basically|actually|sort of|kind of|i mean)\b/gi;
  let fm: RegExpExecArray | null;
  while ((fm = fillerPattern.exec(transcript)) !== null) {
    pushMoment(
      'Fluency and Coherence',
      fm.index,
      fm.index + fm[0].length,
      `Vocal filler ("${fm[0]}")`,
      'Overusing hesitation fillers interrupts natural speech flow and signals language-related searching rather than smooth fluency.',
      'Replace with a brief silent breath pause or a purposeful discourse linker (e.g., "Looking at it closely...", "Having said that...").'
    );
  }

  const repeatWordPattern = /\b([a-z]{2,})\s+\1\b/gi;
  let rm: RegExpExecArray | null;
  while ((rm = repeatWordPattern.exec(transcript)) !== null) {
    pushMoment(
      'Fluency and Coherence',
      rm.index,
      rm.index + rm[0].length,
      `Immediate word repetition ("${rm[0]}")`,
      'Self-repeating words mid-clause shows hesitation/self-correction under IELTS Fluency and Coherence.',
      rm[1]
    );
  }

  // Under-developed response check on valid spoken turn (>= 5 words)
  if (record.wordCount >= 5) {
    const minTarget = record.part === 2 ? 60 : 16;
    if (record.wordCount < minTarget) {
      const sampleEnd = Math.min(transcript.length, 95);
      pushMoment(
        'Fluency and Coherence',
        0,
        sampleEnd,
        record.part === 2 ? 'Under-developed Part 2 Long Turn' : 'Abrupt, brief answer',
        record.part === 2
          ? `Only ${record.wordCount} words spoken. Stopping early prevents demonstrating extended discourse control required for Band 6.5+.`
          : `Only ${record.wordCount} words spoken. Examiners penalize overly terse replies that stop before giving a reason and concrete example.`,
        'Extend with 2–3 connected clauses using "because...", "for example...", and a brief contrast.'
      );
    }
  }

  // 3. Lexical Resource — vague/basic collocations & excessive single-word repetition
  for (const lex of LEXICAL_WEAKNESS_RULES) {
    lex.regex.lastIndex = 0;
    const match = lex.regex.exec(transcript);
    if (match) {
      pushMoment(
        'Lexical Resource',
        match.index,
        match.index + match[0].length,
        lex.label,
        lex.why,
        lex.upgrade
      );
    }
  }

  // Detect content words repeated >= 3 times inside a single turn
  const stopWords = new Set([
    'the', 'and', 'that', 'this', 'with', 'for', 'from', 'have', 'they', 'their',
    'what', 'when', 'where', 'which', 'because', 'about', 'there', 'would', 'could',
    'should', 'very', 'more', 'some', 'many', 'much', 'into', 'than', 'also', 'just',
    'really', 'like', 'know', 'think', 'people', 'make', 'time', 'good', 'work'
  ]);
  const wordFreq = new Map<string, number>();
  const cleanTokens = lower.match(/\b[a-z]{4,}\b/g) || [];
  for (const tok of cleanTokens) {
    if (!stopWords.has(tok)) {
      wordFreq.set(tok, (wordFreq.get(tok) || 0) + 1);
    }
  }
  for (const [word, count] of wordFreq.entries()) {
    if (count >= 3) {
      const wRegex = new RegExp(`\\b${word}\\b`, 'i');
      const wm = wRegex.exec(transcript);
      if (wm) {
        pushMoment(
          'Lexical Resource',
          wm.index,
          wm.index + wm[0].length,
          `Repeated word "${wm[0]}" (${count}x)`,
          `Repeating "${word}" ${count} times within one response reduces lexical range and signals limited paraphrasing.`,
          `Vary wording across clauses with contextual synonyms or pronoun referencing.`
        );
      }
      break;
    }
  }

  // 4. Pronunciation — ONLY when audio was genuinely recorded (never invent for text-only/silent)
  if (hasTurnAudio) {
    for (const mw of input.mispronouncedWords || []) {
      const w = (mw.word || '').trim();
      if (!w) continue;
      const idx = lower.indexOf(w.toLowerCase());
      if (idx !== -1) {
        pushMoment(
          'Pronunciation',
          idx,
          idx + w.length,
          `Articulation / Word Stress (${mw.ipaTarget || w})`,
          mw.observedIssue || `Stress placement or phoneme clarity slipped on "${w}" in recorded audio.`,
          `Target ${mw.ipaTarget || w}`
        );
      }
    }

    if (
      (input.mispronouncedWords?.length || 0) === 0 &&
      record.acousticMetrics?.isMeasured &&
      (record.acousticMetrics.energyDropOffs >= 3 || (record.clarityScore ?? 100) < 76)
    ) {
      const sentenceEndRegex = /\b[a-z]{6,}(?=[.!?]|\s*$)/i;
      const sem = sentenceEndRegex.exec(transcript);
      if (sem) {
        pushMoment(
          'Pronunciation',
          sem.index,
          sem.index + sem[0].length,
          'Clause-end vocal drop / reduced clarity',
          `Live audio analysis detected ${record.acousticMetrics.energyDropOffs} volume drop-off(s) toward phrase endings, clipping final consonant clarity.`,
          'Sustain breath support and articulate final consonants clearly right through the end of each clause.'
        );
      }
    }
  }

  return moments.sort((a, b) => a.startIndex - b.startIndex);
}

/**
 * Produces complete, strictly evidence-grounded Speaking results across all 4 official
 * criteria + Overall Band, word-for-word transcript, exact mark-loss moments, and sample answers.
 * Never invents scores or pronunciation ratings when no speech/audio was recorded.
 */
export function buildEnrichedSpeakingResults(params: {
  turns: SpeakingReviewTurnInput[];
  baseReport: SpeakingEvaluationReport | null;
  aiOverride?: SpeakingAiSummaryOverride;
}): EnrichedSpeakingResults {
  const { turns, baseReport, aiOverride } = params;

  const totalWords = turns.reduce((acc, t) => acc + (t.record.wordCount || 0), 0);
  const hasAnySpeech = totalWords >= 5;

  const hasRecordedAudio = turns.some(
    (t) =>
      (typeof t.audioBytes === 'number' && t.audioBytes > 0) ||
      Boolean(t.record.acousticMetrics?.isMeasured) ||
      (typeof t.record.clarityScore === 'number' && t.record.clarityScore > 0)
  );

  // Extract per-turn mark-loss moments and pair every question with its Band 8 sample answer
  const globalGrammarErrors = aiOverride?.grammaticalErrors || [];
  const turnReviews: SpeakingTurnReviewItem[] = turns.map((t) => {
    const hasTurnAudio =
      (typeof t.audioBytes === 'number' && t.audioBytes > 0) ||
      Boolean(t.record.acousticMetrics?.isMeasured) ||
      (typeof t.record.clarityScore === 'number' && t.record.clarityScore > 0);
    const moments = extractTurnMarkLossMoments(t, hasTurnAudio && hasAnySpeech, globalGrammarErrors);
    const fallbackSample = getSampleAnswerForPrompt(
      t.record.questionText,
      t.record.part,
      t.record.topic
    );
    const sampleAnswer =
      (t.sampleAnswer && t.sampleAnswer.trim()) ||
      (t.aiModelAnswer && t.aiModelAnswer.trim()) ||
      fallbackSample.sampleAnswer;

    return {
      questionId: t.record.questionId,
      part: t.record.part,
      topic: t.record.topic,
      questionText: t.record.questionText,
      transcript: t.record.transcript,
      wordCount: t.record.wordCount,
      durationSec: t.record.durationSec,
      audioUrl: t.audioUrl,
      audioBytes: t.audioBytes || 0,
      hasRecordedAudio: hasTurnAudio,
      markLossMoments: moments,
      sampleAnswer,
      sampleKeyPhrases:
        t.sampleKeyPhrases && t.sampleKeyPhrases.length > 0
          ? t.sampleKeyPhrases
          : fallbackSample.keyPhrases,
      examinerRationale: t.aiExaminerRationale
    };
  });

  const allMarkLossMoments = turnReviews.flatMap((tr) => tr.markLossMoments);

  // Determine honest criterion bands — strict Unassessed state if no speech or no audio recorded
  const isInsufficient =
    !hasAnySpeech || !baseReport || baseReport.assessmentStatus === 'insufficient_evidence';

  const fcBand = isInsufficient
    ? null
    : typeof aiOverride?.fluencyBand === 'number'
    ? aiOverride.fluencyBand
    : baseReport.fluencyBand ?? null;
  const lrBand = isInsufficient
    ? null
    : typeof aiOverride?.lexicalBand === 'number'
    ? aiOverride.lexicalBand
    : baseReport.lexicalBand ?? null;
  const graBand = isInsufficient
    ? null
    : typeof aiOverride?.grammarBand === 'number'
    ? aiOverride.grammarBand
    : baseReport.grammarBand ?? null;

  // CRITICAL HONESTY RULE: Pronunciation & Overall Band NEVER invent values without recorded speech audio!
  const prCandidate =
    typeof aiOverride?.pronunciationBand === 'number'
      ? aiOverride.pronunciationBand
      : baseReport?.pronunciationBand ?? null;

  const prBand = !isInsufficient && hasRecordedAudio ? prCandidate : null;

  const overallBand =
    fcBand !== null && lrBand !== null && graBand !== null && prBand !== null
      ? roundOfficialIELTSBand((fcBand + lrBand + graBand + prBand) / 4)
      : null;

  const momentsByCriterion = (c: SpeakingCriterionName) =>
    allMarkLossMoments.filter((m) => m.criterion === c);

  const fcMoments = momentsByCriterion('Fluency and Coherence');
  const lrMoments = momentsByCriterion('Lexical Resource');
  const graMoments = momentsByCriterion('Grammatical Range and Accuracy');
  const prMoments = momentsByCriterion('Pronunciation');

  const criteria: CriterionBreakdownCard[] = [
    {
      id: 'fc',
      name: 'Fluency and Coherence',
      band: fcBand,
      descriptor: fcBand !== null ? getIELTSBandDescriptor(fcBand) : 'Unassessed',
      rationale:
        fcBand === null
          ? 'Unassessed — no sustained spoken response was captured.'
          : aiOverride?.criterionNotes?.fluency ||
            (fcMoments.length > 0
              ? `${fcMoments.length} fluency disruption(s) observed in your transcript (fillers, repeats, or brief development) limited cohesion.`
              : baseReport?.criteria.fluency.strengths[0] ||
                'Maintained coherent topic progression with minimal hesitation.'),
      strengths:
        fcBand === null ? [] : baseReport?.criteria.fluency.strengths || ['Maintained understandable flow across turns.'],
      improvement:
        fcBand === null
          ? 'Enable your microphone and answer aloud across full sentences to assess fluency.'
          : fcMoments[0]?.whyMarksLost ||
            baseReport?.criteria.fluency.improvements[0] ||
            'Connect ideas with varied discourse markers.',
      markLossCount: fcMoments.length
    },
    {
      id: 'lr',
      name: 'Lexical Resource',
      band: lrBand,
      descriptor: lrBand !== null ? getIELTSBandDescriptor(lrBand) : 'Unassessed',
      rationale:
        lrBand === null
          ? 'Unassessed — no sustained spoken vocabulary sample was recorded.'
          : aiOverride?.criterionNotes?.lexical ||
            (lrMoments.length > 0
              ? `${lrMoments.length} lexical limitation(s) noted (everyday modifiers, vague nouns, or word repetition).`
              : baseReport?.criteria.lexical.strengths[0] ||
                'Used relevant vocabulary with clear everyday meaning.'),
      strengths:
        lrBand === null ? [] : baseReport?.criteria.lexical.strengths || ['Addressed questions with relevant vocabulary.'],
      improvement:
        lrBand === null
          ? 'Record spoken answers aloud so lexical flexibility and paraphrasing can be evaluated.'
          : lrMoments[0]?.betterAlternative
          ? `Upgrade highlighted phrases (e.g., use "${lrMoments[0].betterAlternative}").`
          : baseReport?.criteria.lexical.improvements[0] || 'Adopt precise C1/C2 topic collocations.',
      markLossCount: lrMoments.length
    },
    {
      id: 'gra',
      name: 'Grammatical Range and Accuracy',
      band: graBand,
      descriptor: graBand !== null ? getIELTSBandDescriptor(graBand) : 'Unassessed',
      rationale:
        graBand === null
          ? 'Unassessed — insufficient spoken syntax recorded to assess grammar.'
          : aiOverride?.criterionNotes?.grammar ||
            (graMoments.length > 0
              ? `${graMoments.length} grammatical slip(s) observed in your spoken clauses lowered structural accuracy.`
              : baseReport?.criteria.grammar.strengths[0] ||
                'Combined simple and complex clauses with steady control.'),
      strengths:
        graBand === null ? [] : baseReport?.criteria.grammar.strengths || ['Formed clear clauses without severe breakdown.'],
      improvement:
        graBand === null
          ? 'Speak complete multi-clause answers into your microphone to evaluate grammatical range.'
          : graMoments[0]
          ? `Fix observed slip: "${graMoments[0].exactQuote}" → "${graMoments[0].betterAlternative}".`
          : baseReport?.criteria.grammar.improvements[0] || 'Mix conditionals, passives, and relative clauses.',
      markLossCount: graMoments.length
    },
    {
      id: 'pr',
      name: 'Pronunciation',
      band: prBand,
      descriptor: prBand !== null ? getIELTSBandDescriptor(prBand) : 'Unassessed',
      rationale:
        prBand === null
          ? hasAnySpeech && !hasRecordedAudio
            ? 'Unassessed — no microphone audio was recorded. Pronunciation is never invented from text alone.'
            : 'Unassessed — no spoken audio was recorded.'
          : aiOverride?.pronunciationSummary ||
            aiOverride?.criterionNotes?.pronunciation ||
            baseReport?.criteria.pronunciation.strengths[0] ||
            'Speech articulation, word stress, and sentence rhythm assessed from recorded microphone audio.',
      strengths:
        prBand === null ? [] : baseReport?.criteria.pronunciation.strengths || ['Audible pronunciation captured from microphone recording.'],
      improvement:
        prBand === null
          ? 'Record live microphone audio while speaking so acoustic pronunciation, stress, and intonation can be assessed.'
          : prMoments[0]?.whyMarksLost ||
            baseReport?.criteria.pronunciation.improvements[0] ||
            'Keep word stress prominent and maintain vocal clarity on final consonants.',
      markLossCount: prMoments.length
    }
  ];

  let honestStatusNotice: string | null = null;
  if (!hasRecordedAudio) {
    honestStatusNotice =
      'No microphone audio was recorded for this attempt. Pronunciation and Overall Band remain Unassessed — no band is invented without recorded speech.';
  } else if (!hasAnySpeech) {
    honestStatusNotice =
      'Insufficient intelligible speech words were captured (< 5 words). Criteria remain Unassessed until clear spoken answers are recorded.';
  } else if (prBand === null) {
    honestStatusNotice =
      'Audio speech verification could not measure acoustic pronunciation clearly, so Pronunciation and Overall Band remain Unassessed.';
  }

  return {
    hasAnySpeech,
    hasRecordedAudio,
    overallBand,
    overallDescriptor: overallBand !== null ? getIELTSBandDescriptor(overallBand) : 'Unassessed',
    criteria,
    allMarkLossMoments,
    turnReviews,
    honestStatusNotice
  };
}
