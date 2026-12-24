/**
 * VOICE WAVE2 — voice truth.
 *
 * Pure helpers shared by the server TTS pipeline, the client voice config and
 * the studio UI so every surface tells the same story about which real base
 * voice sits behind a persona:
 *
 * - Edge neural voices are primary because they carry a real locale accent
 *   (en-AU, en-IE, ...). Gemini TTS voices (Charon/Aoede/Kore/Fenrir/Orus/
 *   Puck) are shared across many personas and do not by themselves guarantee
 *   the persona's accent, so Gemini is a labelled fallback, never primary.
 * - Google Translate TTS is a degraded last resort with a single female base
 *   voice per locale; pitch-shifting it for a male persona is disclosed.
 * - Personas that share one base voice, or whose accent is an approximation
 *   (Scottish via an Irish voice, Northern via standard en-GB), say so.
 */

export const VOICE_PROVIDER_ORDER = [
  'gemini-neural-tts',
  'edge-neural',
  'translate-tts-fallback'
] as const;

export type VoiceProviderId = (typeof VOICE_PROVIDER_ORDER)[number] | 'neural-vocal-tract-studio';

export const VOICE_PROVIDER_ORDER_LABEL =
  'Gemini AI Studio voice (unique per persona, accent-directed) first; Edge locale voice fallback; degraded Translate TTS last resort';

export function describeVoiceProvider(provider: string | undefined | null): string {
  switch (provider) {
    case 'edge-neural':
      return 'Edge neural locale voice (fallback)';
    case 'gemini-neural-tts':
      return 'Gemini AI Studio voice (primary; unique per persona, accent-directed)';
    case 'translate-tts-fallback':
      return 'Degraded Translate TTS fallback (single female base voice per locale)';
    case 'neural-vocal-tract-studio':
      return 'Community studio voice fallback (opt-in)';
    case 'browser-speech-synthesis':
      return 'Device browser voice (fallback)';
    default:
      return 'Computer voice';
  }
}

export interface PersonaVoiceFacts {
  speakerId: string;
  personaName: string;
  gender: 'male' | 'female';
  /** Accent the persona is presented as, e.g. 'Scottish', 'Australian'. */
  claimedAccent: string;
  edgeVoice: string;
  geminiVoice: string;
  /** Non-zero when the persona is the shared base voice pitch-shifted (Hz). */
  pitchShiftHz?: number;
}

export interface VoiceDisclosure {
  speakerId: string;
  edgeVoice: string;
  geminiVoice: string;
  /** Other persona names using the exact same Edge base voice. */
  sharedEdgeVoiceWith: string[];
  /** Other persona names using the exact same Gemini base voice. */
  sharedGeminiVoiceWith: string[];
  /** Set when the base voice does not natively carry the claimed accent. */
  accentApproximation: string | null;
  /** Set when this persona is a pitch-shifted copy of a shared base voice. */
  pitchShiftDisclosure: string | null;
  /** One honest sentence for UI cards and response headers. */
  summary: string;
}

/**
 * Regional personas with no dedicated native voice in the Edge catalogue.
 * The approximation must be named, not hidden behind the persona label.
 */
export const ACCENT_APPROXIMATIONS: Record<string, string> = {
  speaker_uk_scottish_m:
    'Accent approximation: no dedicated Scottish voice is used; this persona speaks with the Irish en-IE voice (en-IE-ConnorNeural), the same base voice as the Irish personas.',
  speaker_uk_scottish_f:
    'Accent approximation: no dedicated Scottish voice is used; this persona speaks with the Irish en-IE voice (en-IE-EmilyNeural), the same base voice as the Irish personas.',
  speaker_uk_northern_m:
    'Accent approximation: no dedicated Northern English voice is used; this persona speaks with a standard en-GB voice (en-GB-ThomasNeural) shared with other British personas.',
  speaker_uk_northern_f:
    'Accent approximation: no dedicated Northern English voice is used; this persona speaks with a standard en-GB voice (en-GB-LibbyNeural) shared with other British personas.'
};

const ACCENT_EXPECTED_LOCALE: Record<string, string> = {
  british: 'en-gb',
  australian: 'en-au',
  american: 'en-us',
  'north american': 'en-us',
  canadian: 'en-ca',
  'new zealand': 'en-nz',
  irish: 'en-ie',
  bengali: 'bn-bd',
  scottish: 'en-gb',
  northern: 'en-gb',
  welsh: 'en-gb'
};

function edgeVoiceLocale(edgeVoice: string): string {
  const match = edgeVoice.match(/^([a-z]{2}-[a-z]{2})-/i);
  return match ? match[1].toLowerCase() : '';
}

export function buildVoiceDisclosure(
  facts: PersonaVoiceFacts,
  allPersonas: PersonaVoiceFacts[]
): VoiceDisclosure {
  const others = allPersonas.filter((p) => p.speakerId !== facts.speakerId);
  const sharedEdgeVoiceWith = others
    .filter((p) => p.edgeVoice === facts.edgeVoice)
    .map((p) => p.personaName);
  const sharedGeminiVoiceWith = others
    .filter((p) => p.geminiVoice === facts.geminiVoice)
    .map((p) => p.personaName);

  let accentApproximation = ACCENT_APPROXIMATIONS[facts.speakerId] || null;
  if (!accentApproximation) {
    const expected = ACCENT_EXPECTED_LOCALE[facts.claimedAccent.trim().toLowerCase()];
    const actual = edgeVoiceLocale(facts.edgeVoice);
    if (expected && actual && expected !== actual) {
      accentApproximation =
        `Accent approximation: presented as ${facts.claimedAccent}, but the base voice is ` +
        `${facts.edgeVoice} (${actual}), not a native ${facts.claimedAccent} voice.`;
    }
  }

  const pitchShiftDisclosure =
    facts.pitchShiftHz && facts.pitchShiftHz !== 0
      ? `Pitch-shifted persona: the shared base voice ${facts.edgeVoice} is shifted by ${facts.pitchShiftHz}Hz; it is not a separate recorded elder voice.`
      : null;

  const parts: string[] = [
    `Base voice: ${facts.edgeVoice} (Edge, fallback)` +
      (sharedEdgeVoiceWith.length > 0
        ? `, shared with ${sharedEdgeVoiceWith.join(', ')}`
        : ', unique to this persona') +
      '.',
    `Gemini studio voice (primary): ${facts.geminiVoice}` +
      (sharedGeminiVoiceWith.length > 0
        ? `, shared with ${sharedGeminiVoiceWith.join(', ')} (pitch-shifted elder persona).`
        : ', unique to this persona.')
  ];
  if (accentApproximation) parts.push(accentApproximation);
  if (pitchShiftDisclosure) parts.push(pitchShiftDisclosure);

  return {
    speakerId: facts.speakerId,
    edgeVoice: facts.edgeVoice,
    geminiVoice: facts.geminiVoice,
    sharedEdgeVoiceWith,
    sharedGeminiVoiceWith,
    accentApproximation,
    pitchShiftDisclosure,
    summary: parts.join(' ')
  };
}

/**
 * Child voices must never be locked for an adult examiner/mentor persona.
 * Maisie (en-GB) and Ana (en-US) are Microsoft child voices; several device
 * engines also label voices with child/kid/junior wording.
 */
export const CHILD_VOICE_PATTERNS: RegExp[] = [
  /\bmaisie\b/i,
  /maisieNeural/i,
  /\bana\b.*\b(neural|natural|online)\b/i,
  /anaNeural/i,
  /\b(child|children|kid|kids|junior|young\s+(girl|boy|child))\b/i
];

export function isChildVoiceName(name: string | undefined | null): boolean {
  if (!name) return false;
  return CHILD_VOICE_PATTERNS.some((pattern) => pattern.test(name));
}

const FEMALE_LABEL_WORDS =
  /\b(female|woman|women|girl|lady|ms|mrs|miss|clara|charlotte|sonia|libby|eleanor|sarah|elena|fiona|claire|hannah|rachel|emily|sophia|natasha|maisie|molly|beatrice|aria|freya|jenny|kore|aoede|nabanita)\b/i;
const MALE_LABEL_WORDS =
  /\b(male|man|men|boy|guy|mr|arthur|thomas|oliver|ryan|william|liam|connor|mitchell|alistair|george|david|julian|marcus|tariq|daniel|james|christopher|andrew|barnaby|reginald|roger|graham|seamus|pradeep|charon|fenrir|orus|puck)\b/i;

/**
 * Word-boundary gender inference for speaker labels. Substring matching is a
 * trap here: "female" contains "male" and "woman" contains "man", so naive
 * includes() checks classify female speakers as male (or as both, which some
 * callers treated as unknown and alternated). Returns null when the label
 * carries no gender signal instead of guessing.
 */
export function inferGenderFromLabel(
  label: string | undefined | null
): 'male' | 'female' | null {
  if (!label) return null;
  const female = FEMALE_LABEL_WORDS.test(label);
  const male = MALE_LABEL_WORDS.test(label);
  if (female && !male) return 'female';
  if (male && !female) return 'male';
  return null;
}

/** True when the label contains the exact gender word (not a substring). */
export function hasGenderWord(
  label: string | undefined | null,
  gender: 'male' | 'female'
): boolean {
  if (!label) return false;
  return gender === 'female' ? /\bfemale\b/i.test(label) : /\bmale\b/i.test(label);
}

/**
 * Disclosure for the degraded Translate fallback. Its base voice is female;
 * male personas are pitch-shifted down, which must be labelled rather than
 * presented as a genuine male voice.
 */
export function translateFallbackDisclosure(gender: 'male' | 'female'): string {
  return gender === 'male'
    ? 'Degraded Translate TTS fallback: female base voice pitch-shifted down (x0.84) for this male persona; not a native male voice.'
    : 'Degraded Translate TTS fallback: single female base voice for this locale; accent and persona identity are approximate.';
}

/** Header-safe ASCII version of a disclosure string. */
export function headerSafeDisclosure(text: string, maxLength = 480): string {
  const ascii = text
    .replace(/[—–]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return ascii.length > maxLength ? `${ascii.slice(0, maxLength - 3)}...` : ascii;
}
