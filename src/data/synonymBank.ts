/**
 * IELTS synonym / paraphrase bank — original BandSprint content.
 *
 * Research basis (2027-01-02): IELTS paraphrase is tested in every
 * paper (Reading/Listening questions reword the source; Writing
 * introductions paraphrase the task; Speaking rewards range over
 * repetition), and the main failure mode is the false synonym —
 * wrong partner (collocation), wrong strength, wrong register.
 * Cambridge-style thesaurus practice (grouping near-synonyms with
 * difference notes + CEFR levels) informed the shape only: no
 * Cambridge Dictionary definitions, examples or lists are copied,
 * and nothing here is official Cambridge material.
 */
import { SYNONYM_SEGMENT_A } from './synonymsSegmentA';
import { SYNONYM_SEGMENT_B } from './synonymsSegmentB';
import { SYNONYM_SEGMENT_C } from './synonymsSegmentC';
import { SYNONYM_SEGMENT_D } from './synonymsSegmentD';
import { SYNONYM_SEGMENT_E } from './synonymsSegmentE';
import { SYNONYM_SEGMENT_F } from './synonymsSegmentF';
import { SYNONYM_SEGMENT_G } from './synonymsSegmentG';

export type SynonymSkill = 'Reading' | 'Listening' | 'Writing' | 'Speaking';
export type SynonymCefr = 'B2' | 'C1' | 'C2';

export interface SynonymAlternative {
  word: string;
  nuance: string;
  register: string;
}

export interface SynonymGroup {
  id: string;
  headword: string;
  partOfSpeech: string;
  synonyms: SynonymAlternative[];
  banglaMeaning: string;
  cefr: SynonymCefr;
  bandUsefulness: string;
  skills: SynonymSkill[];
  topic: string;
  example: string;
  trap: string;
}

interface RawGroup {
  headword: string;
  partOfSpeech: string;
  synonyms: SynonymAlternative[];
  banglaMeaning: string;
  cefr: string;
  bandUsefulness: string;
  skills: string[];
  topic: string;
  example: string;
  trap: string;
}

const normalize = (value: string): string =>
  value.trim().toLowerCase().replace(/\s+/g, ' ');

const slug = (value: string): string =>
  normalize(value).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function buildBank(): SynonymGroup[] {
  const seenHeadwords = new Set<string>();
  const groups: SynonymGroup[] = [];
  const raw = [
    ...SYNONYM_SEGMENT_A,
    ...SYNONYM_SEGMENT_B,
    ...SYNONYM_SEGMENT_C,
    ...SYNONYM_SEGMENT_D,
    ...SYNONYM_SEGMENT_E,
    ...SYNONYM_SEGMENT_F,
    ...SYNONYM_SEGMENT_G
  ] as RawGroup[];
  for (const entry of raw) {
    const key = normalize(entry.headword);
    if (!key || seenHeadwords.has(key)) continue;
    // Quality gate: a group only enters the bank with three distinct
    // alternatives, a real Bangla gloss, an example and a trap note.
    const alternatives = entry.synonyms.filter(
      (alt, index, all) =>
        alt.word.trim() &&
        normalize(alt.word) !== key &&
        all.findIndex((other) => normalize(other.word) === normalize(alt.word)) === index
    );
    if (alternatives.length < 3) continue;
    if (!/[\u0980-\u09FF]/.test(entry.banglaMeaning)) continue;
    if (!entry.example.trim() || !entry.trap.trim()) continue;
    seenHeadwords.add(key);
    groups.push({
      id: `syn_${slug(entry.headword)}`,
      headword: entry.headword,
      partOfSpeech: entry.partOfSpeech,
      synonyms: alternatives.slice(0, 4),
      banglaMeaning: entry.banglaMeaning,
      cefr: (['B2', 'C1', 'C2'].includes(entry.cefr) ? entry.cefr : 'B2') as SynonymCefr,
      bandUsefulness: entry.bandUsefulness,
      skills: Array.from(
        new Set(
          entry.skills
            .map((skill) =>
              (['Reading', 'Listening', 'Writing', 'Speaking'] as SynonymSkill[]).find((known) =>
                skill.toLowerCase().startsWith(known.toLowerCase())
              )
            )
            .filter((skill): skill is SynonymSkill => Boolean(skill))
        )
      ),
      topic: entry.topic,
      example: entry.example,
      trap: entry.trap
    });
  }
  return groups;
}

export const IELTS_SYNONYM_GROUPS: SynonymGroup[] = buildBank();
export const SYNONYM_GROUP_COUNT = IELTS_SYNONYM_GROUPS.length;
export const SYNONYM_TOPICS: string[] = Array.from(
  new Set(IELTS_SYNONYM_GROUPS.map((group) => group.topic))
).sort();
export const SYNONYM_SKILLS: SynonymSkill[] = ['Reading', 'Listening', 'Writing', 'Speaking'];
export const SYNONYM_CEFR_LEVELS: SynonymCefr[] = ['B2', 'C1', 'C2'];

export interface SynonymFilter {
  query?: string;
  skill?: SynonymSkill | 'All';
  topic?: string;
  cefr?: SynonymCefr | 'All';
}

export function filterSynonymGroups(filter: SynonymFilter): SynonymGroup[] {
  const query = normalize(filter.query ?? '');
  return IELTS_SYNONYM_GROUPS.filter((group) => {
    if (filter.skill && filter.skill !== 'All' && !group.skills.includes(filter.skill)) return false;
    if (filter.topic && filter.topic !== 'All' && group.topic !== filter.topic) return false;
    if (filter.cefr && filter.cefr !== 'All' && group.cefr !== filter.cefr) return false;
    if (!query) return true;
    const haystack = [
      group.headword,
      group.banglaMeaning,
      group.topic,
      ...group.synonyms.map((alt) => alt.word)
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}
