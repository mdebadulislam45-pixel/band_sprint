/**
 * Dedupe key for lexical terms, shared by the vocab deck, Idiom Lab and
 * Useful Phrases so all three collapse the same duplicates. Lives in a
 * tiny module on purpose: importing it from VocabDeck pulled the whole
 * deck (every vocab database) into the Idiom/Phrases chunks and made
 * the Vocabulary first load compete with that shared weight.
 * Beyond case/punctuation it strips ONE leading article/infinitive
 * marker ("A change of heart" = "Change of heart") and a
 * plural/3rd-person -s on each word. -ss/-us/-is/-ics endings and
 * non-plural -s words (news, means, robotics…) stay intact.
 */
const NON_PLURAL_S_WORDS = new Set(['news', 'means', 'goods', 'clothes', 'series', 'species', 'thanks']);

/**
 * Placeholder/object variants of the same item, canonicalised so the
 * deck, Idiom Lab and Useful Phrases count each once instead of
 * shipping both spellings as separate cards.
 */
const VOCAB_TERM_ALIASES: Record<string, string> = {
  'come out of the blue': 'out of the blue',
  'hold someone accountable': 'hold accountable',
  'take something for granted': 'take for granted',
  'take initiative': 'take the initiative',
  'meet someone halfway': 'meet halfway',
  'get along like a house on fire': 'get on like a house on fire',
  'burn yourself out': 'burn out',
  'know somewhere like the back of your hand': 'know something like the back of your hand',
  'that is a rather intriguing question to consider': 'that is an intriguing question to consider',
  'it is widely contended that whereas my own conviction is that':
    'it is widely contended that whereas my own view is',
  'pave the way for breakthrough innovation': 'pave the way for',
  'pave the way for sustainable development': 'pave the way for',
  'in term of affordability': 'in term of',
  'in the wider context of society': 'in the context of',
  'in comparison with': 'in comparison to',
  'stand one ground': 'hold one ground',
  'take its toll': 'take toll',
  'take a toll on': 'take toll',
  'put thing into perspective': 'put into perspective',
  'feel on top of the world': 'on top of the world'
};

export const normalizeVocabTerm = (t: string) => {
  const base = t
    .toLowerCase()
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/[^a-z0-9 ]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^(?:a|the|to) (?=\S)/, '')
    .split(' ')
    .map((w) =>
      w.endsWith('ies')
        ? `${w.slice(0, -3)}y`
        : w.length > 3 && w.endsWith('s') && !/(?:ss|us|is|ics)$/.test(w) && !NON_PLURAL_S_WORDS.has(w)
        ? w.slice(0, -1)
        : w
    )
    .join(' ');
  return VOCAB_TERM_ALIASES[base] ?? base;
};
