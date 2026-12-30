/**
 * Voice truth — ONE provider story for every surface.
 *
 * Pure helpers shared by the server TTS pipeline, the client voice config and
 * the studio UI so no surface invents its own provider order or disclosure:
 *
 * - Gemini AI Studio TTS is PRIMARY: every persona in the 21-persona
 *   studio grid has its OWN prebuilt Gemini voice (audit 6.4: Fenrir was
 *   sold as both Australian William and North American Roger; Roger now
 *   has his own voice and Fenrir is William only, Leda is Molly only).
 *   The wider 33-persona roster exceeds the 30-voice Gemini catalogue
 *   (and its 16 male voices), so a few elder/non-grid personas still
 *   share a Gemini base voice with a non-grid persona — disclosed per
 *   card, never counted as a distinct voice. Accent on Gemini is style
 *   direction toward the target accent, not a native-accent recording.
 * - Edge neural locale voices serve first when Gemini is quota-backed-off
 *   and are otherwise the FALLBACK. Each studio persona has a distinct
 *   Edge voice+prosody config; where a locale catalogue offers only one
 *   voice for a gender/accent (Australian female, Irish male) the base
 *   voice is shared with distinct prosody and disclosed as shared.
 *   Accent approximations (Scottish via an Irish en-IE voice, Northern
 *   via standard en-GB) and elder pitch-shifting are properties of that
 *   Edge path, not of the Gemini primary, and are disclosed per provider.
 * - Google Translate TTS is the degraded last resort (on by default,
 *   ENABLE_TRANSLATE_TTS_FALLBACK=false disables): one female base
 *   voice per locale, NEVER served raw — every persona gets a distinct
 *   formant/EQ/tempo profile (formantVoice.ts) and the result is
 *   labelled degraded. Raw identical base audio is refused.
 * - Non-primary audio is never canonical disk cache. Clean Edge clips
 *   keep a 2h memory TTL (discarding good audio after 10min while
 *   degraded previews persisted 6h was backwards); degraded Translate
 *   clips expire in 30min so a recovered Edge/Gemini replaces them.
 */

export const VOICE_PROVIDER_ORDER = [
  'gemini-neural-tts',
  'edge-neural',
  'translate-tts-fallback'
] as const;

export type VoiceProviderId = (typeof VOICE_PROVIDER_ORDER)[number] | 'neural-vocal-tract-studio';

export const VOICE_PROVIDER_ORDER_LABEL =
  'Gemini AI Studio voice first (distinct per studio persona, accent-directed; a few elder/non-grid personas share a base voice, disclosed per card); Edge locale voice with per-persona prosody when Gemini is quota-backed-off or as fallback (shared base voice only where the locale catalogue has one voice, disclosed); degraded Translate TTS with a distinct per-persona formant profile as last resort (never the raw identical base voice)';

/**
 * Translate TTS serves ONE female base voice per locale. Served raw
 * that is the exact "all voices sound the same" failure, so the raw
 * base is always refused; with the per-persona formant profile
 * applied (formantVoice.ts, bundled ffmpeg) it is the only free
 * provider that serves when Gemini quota is exhausted and Edge is
 * rate-limited, so it is ON by default as the labelled degraded
 * last resort for long-form/listening rescue only — one-line
 * preview/partner/Barnaby/sample synthesis refuses it outright
 * (edgeVoicePolicy.resolveAllowDegraded). ENABLE_TRANSLATE_TTS_FALLBACK=false
 * disables it everywhere (honest 503 + device voice instead).
 */
export function isTranslateTtsFallbackEnabled(
  env: Record<string, string | undefined> = {}
): boolean {
  return env.ENABLE_TRANSLATE_TTS_FALLBACK !== 'false';
}

/** The primary provider. Everything else is non-primary (short-TTL cache). */
export const PRIMARY_VOICE_PROVIDER = 'gemini-neural-tts';

export function isPrimaryVoiceProvider(provider: string | undefined | null): boolean {
  return provider === PRIMARY_VOICE_PROVIDER;
}

/**
 * Fallback-status vocabulary (single source; server + routes + client):
 * - 'primary': Gemini primary voice for a non-elder persona.
 * - 'gemini-shared-elder-voice': Gemini primary, but this elder persona
 *   shares its Gemini base voice with a younger persona.
 * - 'edge-fallback': Edge locale voice because Gemini was unavailable.
 * - 'sibling-neural-fallback': Edge sibling voice for the persona's Edge voice.
 * - 'vocal-tract-studio-fallback': opt-in community studio voice.
 * - 'degraded-translate-fallback': degraded Translate TTS last resort.
 * Legacy cached 'gemini-shared-voice-fallback' means Gemini primary audio
 * mislabelled by the old ordering; readers must normalise it, never display
 * it as a fallback.
 */
export type VoiceFallbackStatus =
  | 'primary'
  | 'gemini-shared-elder-voice'
  | 'edge-fallback'
  | 'sibling-neural-fallback'
  | 'vocal-tract-studio-fallback'
  | 'degraded-translate-fallback';

export function normalizeVoiceFallbackStatus(
  provider: string | undefined | null,
  status: string | undefined | null
): VoiceFallbackStatus {
  if (status === 'gemini-shared-voice-fallback') return 'primary';
  if (
    status === 'primary' ||
    status === 'gemini-shared-elder-voice' ||
    status === 'edge-fallback' ||
    status === 'sibling-neural-fallback' ||
    status === 'vocal-tract-studio-fallback' ||
    status === 'degraded-translate-fallback'
  ) {
    return status;
  }
  if (provider === 'gemini-neural-tts') return 'primary';
  if (provider === 'edge-neural') return 'edge-fallback';
  if (provider === 'translate-tts-fallback') return 'degraded-translate-fallback';
  if (provider === 'neural-vocal-tract-studio') return 'vocal-tract-studio-fallback';
  return 'primary';
}

/** Memory TTL for clean non-primary (Edge/community) audio: long
 *  enough that good clips are not discarded and re-synthesized
 *  against the rate limit, short enough that Gemini recovery wins. */
export const NON_PRIMARY_AUDIO_CACHE_TTL_MS = 2 * 60 * 60 * 1000;
/** Degraded Translate audio: 30min max, never canonical. */
export const DEGRADED_AUDIO_CACHE_TTL_MS = 30 * 60 * 1000;

export function nonPrimaryAudioCacheTtlMs(
  provider: string | undefined | null
): number {
  return provider === 'translate-tts-fallback'
    ? DEGRADED_AUDIO_CACHE_TTL_MS
    : NON_PRIMARY_AUDIO_CACHE_TTL_MS;
}

export function isNonPrimaryCacheEntryFresh(
  provider: string | undefined | null,
  storedAt: number | undefined | null,
  now: number = Date.now()
): boolean {
  if (isPrimaryVoiceProvider(provider)) return true;
  return typeof storedAt === 'number'
    && now - storedAt < nonPrimaryAudioCacheTtlMs(provider);
}

export function describeVoiceProvider(provider: string | undefined | null): string {
  switch (provider) {
    case 'edge-neural':
      return 'Edge neural locale voice (fallback)';
    case 'gemini-neural-tts':
      return 'Gemini AI Studio voice (primary; distinct per studio persona, accent-directed; elder/non-grid sharing disclosed)';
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

/** Elder personas: shared Gemini voice + pitch-shifted Edge fallback. */
export const ELDER_SPEAKER_IDS = ['speaker_23', 'speaker_24', 'speaker_25', 'speaker_26'] as const;

export function isElderSpeakerId(speakerId: string | undefined | null): boolean {
  return Boolean(speakerId) && (ELDER_SPEAKER_IDS as readonly string[]).includes(speakerId as string);
}

export interface PersonaVoiceFacts {
  speakerId: string;
  personaName: string;
  gender: 'male' | 'female';
  /** Accent the persona is presented as, e.g. 'Scottish', 'Australian'. */
  claimedAccent: string;
  edgeVoice: string;
  geminiVoice: string;
  /** Edge pitch offset (Hz) actually applied; large negative for elders. */
  pitchShiftHz?: number;
  /** Edge rate offset (%) actually applied for this persona. */
  edgeRateOffset?: number;
  /** Elder persona: shares its Gemini voice; Edge fallback is pitch-shifted. */
  isElderPersona?: boolean;
}

export interface VoiceDisclosure {
  speakerId: string;
  edgeVoice: string;
  geminiVoice: string;
  /** Other persona names using the exact same Edge base voice. */
  sharedEdgeVoiceWith: string[];
  /** Other persona names using the exact same Gemini base voice. */
  sharedGeminiVoiceWith: string[];
  /**
   * Set when the EDGE FALLBACK voice does not natively carry the claimed
   * accent (Scottish via Irish en-IE, Northern via standard en-GB). The
   * Gemini primary is accent-directed instead; never apply this to it.
   */
  accentApproximation: string | null;
  /** Edge-fallback pitch shift (elder personas); not a Gemini property. */
  pitchShiftDisclosure: string | null;
  isElderPersona: boolean;
  /** True only for elder personas sharing a Gemini base voice. */
  geminiSharedElderVoice: boolean;
  /** The ONE disclosure for UI cards (both providers, labelled). */
  summary: string;
  /** Disclosure for audio actually served by the Gemini primary. */
  geminiSummary: string;
  /** Disclosure for audio actually served by the Edge fallback. */
  edgeSummary: string;
}

/** The one disclosure sentence for the provider that actually served audio. */
export function disclosureForProvider(
  disclosure: VoiceDisclosure,
  provider: string | undefined | null
): string {
  if (provider === 'gemini-neural-tts') return disclosure.geminiSummary;
  if (provider === 'edge-neural') return disclosure.edgeSummary;
  if (provider === 'translate-tts-fallback') {
    return 'Degraded Translate TTS fallback: female base voice pitch-shifted by a per-persona ratio; accent and persona identity are approximate.';
  }
  return disclosure.summary;
}

/**
 * Regional personas with no dedicated native voice in the Edge catalogue.
 * The approximation must be named, not hidden behind the persona label.
 */
export const ACCENT_APPROXIMATIONS: Record<string, string> = {
  speaker_uk_scottish_m:
    'Edge fallback accent approximation: no dedicated Scottish Edge voice is used; the fallback speaks with the Irish en-IE voice (en-IE-ConnorNeural), the same base voice as the Irish personas; not a Scottish voice. The Gemini primary is accent-directed toward Scottish.',
  speaker_uk_scottish_f:
    'Edge fallback accent approximation: no dedicated Scottish Edge voice is used; the fallback speaks with the Irish en-IE voice (en-IE-EmilyNeural), the same base voice as the Irish personas; not a Scottish voice. The Gemini primary is accent-directed toward Scottish.',
  speaker_uk_northern_m:
    'Edge fallback accent approximation: no dedicated Northern English Edge voice is used; the fallback speaks with a standard en-GB voice (en-GB-ThomasNeural) shared with other British personas; not a Northern voice. The Gemini primary is accent-directed toward Northern English.',
  speaker_uk_northern_f:
    'Edge fallback accent approximation: no dedicated Northern English Edge voice is used; the fallback speaks with a standard en-GB voice (en-GB-LibbyNeural) shared with other British personas; not a Northern voice. The Gemini primary is accent-directed toward Northern English.'
};

/**
 * Same-speaker voice-family variants: distinct voice IDs, same underlying
 * speaker family. Counted as distinct configs, never sold as unrelated
 * voices (audit 6.4: William vs Graham elder).
 */
export const VOICE_FAMILY_NOTES: Record<string, string> = {
  speaker_06:
    'Voice-family note: en-AU-WilliamMultilingualNeural is the William voice family also used, elder-prosodied, for Graham Reid; distinct config, same speaker family.',
  speaker_25:
    'Voice-family note: en-AU-WilliamNeural is the William voice family also used for William Fraser; elder prosody on a shared speaker family, not an unrelated recorded elder voice.'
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
  allPersonas: PersonaVoiceFacts[],
  options?: {
    /**
     * Names the surface actually lists (e.g. the voice-settings grid).
     * Sharing with personas outside that list is still disclosed, but
     * generically — naming "ghost" personas the student cannot find on
     * the page (Alistair, the Northern variants) read as broken text.
     * The shared* arrays always keep the full roster either way.
     */
    displayPersonaNames?: ReadonlySet<string>;
  }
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
        `Edge fallback accent approximation: presented as ${facts.claimedAccent}, but the fallback base voice is ` +
        `${facts.edgeVoice} (${actual}), not a native ${facts.claimedAccent} voice. The Gemini primary is accent-directed.`;
    }
  }

  const isElderPersona = Boolean(facts.isElderPersona);
  const geminiSharedElderVoice = isElderPersona && sharedGeminiVoiceWith.length > 0;
  // Pitch-shifting is an Edge-fallback property (elders -14/-16Hz; small
  // offsets elsewhere). Gemini elder audio is style-directed, not Hz-shifted.
  // Only elder pitch-shifting gets its own disclosure; ordinary persona
  // prosody offsets are stated in the Edge summary prosody note.
  const pitchShiftDisclosure =
    isElderPersona && facts.pitchShiftHz && facts.pitchShiftHz !== 0
      ? `Edge fallback pitch-shifted elder persona: ${facts.edgeVoice} shifted by ${facts.pitchShiftHz}Hz; it is not a separate recorded elder voice.`
      : null;

  const describeSharers = (names: string[]): string => {
    const display = options?.displayPersonaNames;
    // No display list = no names: naming sharers the student cannot find
    // in the studio list (ghost personas) reads as broken text. Sharing
    // is still disclosed, generically, with the sharer count in the
    // shared* arrays for anyone auditing the full roster.
    if (!display) {
      return `other BandSprint persona${names.length === 1 ? '' : 's'}`;
    }
    const listed = names.filter((n) => display.has(n));
    const unlisted = names.length - listed.length;
    const generic =
      unlisted > 0
        ? `other BandSprint persona${unlisted === 1 ? '' : 's'} not listed here`
        : '';
    return [...listed, ...(generic ? [generic] : [])].join(', ');
  };

  const geminiSummary =
    `Gemini studio voice (primary): ${facts.geminiVoice}, accent-directed toward ${facts.claimedAccent}` +
    (geminiSharedElderVoice
      ? `, shared with ${describeSharers(sharedGeminiVoiceWith)} as an elder persona (elder style direction, not a separate recorded elder voice).`
      : sharedGeminiVoiceWith.length > 0
        ? `; the same Gemini voice is also used, elder-directed, for ${describeSharers(sharedGeminiVoiceWith)}.`
        : ', unique to this persona.');
  const edgeProsodyNote =
    typeof facts.edgeRateOffset === 'number' || (facts.pitchShiftHz && facts.pitchShiftHz !== 0)
      ? ` Persona prosody: pitch ${facts.pitchShiftHz ?? 0}Hz, rate ${facts.edgeRateOffset ?? 0}%` +
        (sharedEdgeVoiceWith.length > 0
          ? ' (distinct prosody on the shared base voice, not a distinct base voice).'
          : '.')
      : '';
  const edgeSummary =
    `Edge locale voice (fallback): ${facts.edgeVoice}` +
    (sharedEdgeVoiceWith.length > 0
      ? `, shared with ${describeSharers(sharedEdgeVoiceWith)}`
      : ', unique to this persona') +
    '.' +
    edgeProsodyNote +
    (accentApproximation ? ` ${accentApproximation}` : '') +
    (pitchShiftDisclosure ? ` ${pitchShiftDisclosure}` : '') +
    (VOICE_FAMILY_NOTES[facts.speakerId] ? ` ${VOICE_FAMILY_NOTES[facts.speakerId]}` : '');

  return {
    speakerId: facts.speakerId,
    edgeVoice: facts.edgeVoice,
    geminiVoice: facts.geminiVoice,
    sharedEdgeVoiceWith,
    sharedGeminiVoiceWith,
    accentApproximation,
    pitchShiftDisclosure,
    isElderPersona,
    geminiSharedElderVoice,
    summary: `${geminiSummary} ${edgeSummary}`,
    geminiSummary,
    edgeSummary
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
    ? 'Degraded Translate TTS fallback: female base voice pitch-shifted down by a per-persona ratio for this male persona; not a native male voice.'
    : 'Degraded Translate TTS fallback: female base voice pitch-shifted by a per-persona ratio; accent and persona identity are approximate.';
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

/**
 * Distinctness accounting (audit 6.4): a persona count is never a voice
 * count. Counts shown to students are derived from the distinct provider
 * voices / voice+prosody configs below, so personas sharing a base voice
 * (even with distinct prosody) are not counted as distinct voices.
 */
export interface PersonaVoiceConfig {
  speakerId: string;
  gender: 'male' | 'female';
  claimedAccent: string;
  geminiVoice: string;
  edgeVoice: string;
  edgePitchHz: number;
  edgeRateOffset: number;
}

/** Stable FNV-1a hash of one provider config; equal hash = same config. */
export function personaVoiceConfigHash(config: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < config.length; i++) {
    h ^= config.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function geminiConfigHash(p: PersonaVoiceConfig): string {
  return personaVoiceConfigHash(`gemini|${p.geminiVoice}|${p.gender}`);
}

export function edgeBaseVoiceHash(p: PersonaVoiceConfig): string {
  return personaVoiceConfigHash(`edge-base|${p.edgeVoice}|${p.gender}`);
}

export function edgeConfigHash(p: PersonaVoiceConfig): string {
  return personaVoiceConfigHash(
    `edge|${p.edgeVoice}|${p.gender}|pitch${p.edgePitchHz}Hz|rate${p.edgeRateOffset}%`
  );
}

export interface DistinctVoiceCounts {
  personas: number;
  distinctGeminiVoices: number;
  distinctEdgeBaseVoices: number;
  distinctEdgeConfigs: number;
  accentTargets: number;
}

export function distinctVoiceCounts(personas: PersonaVoiceConfig[]): DistinctVoiceCounts {
  return {
    personas: personas.length,
    distinctGeminiVoices: new Set(personas.map(geminiConfigHash)).size,
    distinctEdgeBaseVoices: new Set(personas.map(edgeBaseVoiceHash)).size,
    distinctEdgeConfigs: new Set(personas.map(edgeConfigHash)).size,
    accentTargets: new Set(personas.map((p) => p.claimedAccent)).size
  };
}
