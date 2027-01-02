/**
 * IELTS sentence-structure bank — original BandSprint content.
 * Research basis: Band 6.5-7.5 Grammatical Range and Accuracy rewards
 * a mix of simple, complex and compound-complex sentences with
 * frequent error-free sentences; variety must stay accurate.
 * Cambridge-style grammar practice (pattern + use + common error)
 * informed the shape only: no Cambridge content/examples copied,
 * nothing here is official Cambridge material.
 */
import { SENTENCE_SEGMENT_A } from './sentenceStructuresSegmentA';
import { SENTENCE_SEGMENT_B } from './sentenceStructuresSegmentB';
import { SENTENCE_SEGMENT_C } from './sentenceStructuresSegmentC';
import { SENTENCE_SEGMENT_D } from './sentenceStructuresSegmentD';

export type SentenceSkill = 'Writing' | 'Speaking' | 'Reading' | 'Listening';
export type SentenceCefr = 'B1' | 'B2' | 'C1' | 'C2';
export type SentenceCategory =
  | 'complex' | 'compound-complex' | 'relative-clause' | 'conditional'
  | 'passive' | 'nominalisation' | 'cleft' | 'inversion'
  | 'participle-clause' | 'linking' | 'task1-trend' | 'task1-comparison'
  | 'task2-opinion' | 'task2-cause-solution' | 'speaking-natural'
  | 'punctuation-capital';

export interface SentenceStructurePattern {
  id: string;
  name: string;
  category: SentenceCategory;
  formula: string;
  whenToUse: string;
  bangla: string;
  examples: [string, string];
  trap: string;
  punctuation: string;
  cefr: SentenceCefr;
  bandUsefulness: string;
  skills: SentenceSkill[];
}

export type RawSentencePattern = Omit<SentenceStructurePattern, 'id'>;

const normalize = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
const slug = (v: string) => normalize(v).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function buildBank(): SentenceStructurePattern[] {
  const seen = new Set<string>();
  const out: SentenceStructurePattern[] = [];
  const raw = [...SENTENCE_SEGMENT_A, ...SENTENCE_SEGMENT_B, ...SENTENCE_SEGMENT_C, ...SENTENCE_SEGMENT_D] as RawSentencePattern[];
  for (const e of raw) {
    const key = normalize(e.name) + '|' + normalize(e.formula);
    if (!e.name || !e.formula || seen.has(key)) continue;
    // Quality gate: Bangla explanation, two distinct examples, trap + punctuation rule.
    if (!/[\u0980-\u09FF]/.test(e.bangla || '')) continue;
    if (!Array.isArray(e.examples) || e.examples.length !== 2) continue;
    if (normalize(e.examples[0]) === normalize(e.examples[1])) continue;
    if (!e.trap || !e.punctuation || !e.whenToUse) continue;
    seen.add(key);
    out.push({ ...e, id: slug(e.name) });
  }
  return out;
}

export const SENTENCE_STRUCTURE_BANK: SentenceStructurePattern[] = buildBank();
export const SENTENCE_STRUCTURE_COUNT = SENTENCE_STRUCTURE_BANK.length;
export const SENTENCE_CATEGORIES = [...new Set(SENTENCE_STRUCTURE_BANK.map(p => p.category))];
