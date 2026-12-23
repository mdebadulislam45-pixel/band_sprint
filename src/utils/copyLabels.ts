/**
 * Shared plain-English copy labels (Wave 4 polish).
 *
 * One wording for the same idea everywhere, so Home / Progress / Badges
 * never describe the same number two different ways, and two different
 * datasets never share one ambiguous name.
 */

/** A diagnostic result is an estimate, never an evaluated score. */
export const DIAGNOSTIC_ESTIMATE_LABEL =
  'Diagnostic estimate — not an evaluated score';

/** A score from a completed, evaluated session. */
export const EVALUATED_SCORE_LABEL = 'Evaluated score';

/** Shown where a band badge/stat has no evaluated evidence yet. */
export const NO_EVALUATED_SCORE_LABEL =
  'No evaluated score yet (a diagnostic estimate does not count)';

/** The Learn-page phrase dataset (discourse packs). */
export const USEFUL_PHRASE_PACKS_LABEL = 'Useful phrase packs';

/** The Vocabulary-tab phrase dataset (a different, larger bank). */
export const VOCABULARY_PHRASE_BANK_LABEL = 'Vocabulary phrase bank';

/**
 * Plain-English expansions for IELTS jargon, for first visible use.
 * Keep the abbreviation in brackets so learners still recognise it
 * in official materials.
 */
export const JARGON_LABELS = {
  PESTLE:
    'PESTLE idea lenses (Political, Economic, Social, Technological, Legal, Environmental)',
  TA: 'Task Achievement (TA — answering the Task 1 prompt fully)',
  TR: 'Task Response (TR — answering the Task 2 question fully)',
  CC: 'Coherence & Cohesion (CC — how clearly ideas link together)',
  LR: 'Lexical Resource (LR — vocabulary range and accuracy)',
  GRA: 'Grammatical Range & Accuracy (GRA — sentence variety and correctness)',
  TFNG: 'True / False / Not Given (TFNG)',
  YNNG: 'Yes / No / Not Given (YNNG)',
  CD: 'Computer-Delivered (CD — taken on a computer)',
  OSR: 'One Skill Retake (OSR — retake one module only)'
} as const;

/**
 * Honorifics / name fragments that are never a usable first name.
 * "Md Imran Hossain" greeted as "Hello Md." is the bug this prevents:
 * skip fragments and greet with the first real given name, or not at all.
 */
const NAME_FRAGMENTS = new Set([
  'md',
  'md.',
  'mr',
  'mr.',
  'mrs',
  'mrs.',
  'ms',
  'ms.',
  'miss',
  'dr',
  'dr.',
  'prof',
  'prof.',
  'sir',
  'madam',
  'candidate',
  'student',
  'user'
]);

/**
 * First usable given name for a greeting, or '' when there is none.
 * Never returns a truncated fragment or a bare initial.
 */
export function greetingFirstName(fullName?: string | null): string {
  if (!fullName) return '';
  for (const token of fullName.trim().split(/\s+/)) {
    const clean = token.replace(/^[^\p{L}]+|[^\p{L}.'-]+$/gu, '');
    if (!clean) continue;
    if (NAME_FRAGMENTS.has(clean.toLowerCase())) continue;
    // Bare initials ("M", "M.") are fragments, not names.
    if (/^\p{L}\.?$/u.test(clean)) continue;
    return clean.replace(/\.$/, '');
  }
  return '';
}

/** "Hello, Imran" — or just "Hello" when no usable name exists. */
export function greetingWithName(
  fullName?: string | null,
  salutation = 'Hello'
): string {
  const name = greetingFirstName(fullName);
  return name ? `${salutation}, ${name}` : salutation;
}
