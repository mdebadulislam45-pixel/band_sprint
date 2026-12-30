import {
  buildVoiceDisclosure,
  distinctVoiceCounts,
  isChildVoiceName,
  isElderSpeakerId,
  type PersonaVoiceConfig,
  type PersonaVoiceFacts,
  type VoiceDisclosure
} from './voiceTruth';

export { isChildVoiceName, type VoiceDisclosure };

/**
 * BandSprint - Centralized Voice Configuration
 *
 * Single source of truth for the entire platform's audio system.
 * Locks and enforces one consistent, natural professional British voice across:
 * - CD-IELTS Listening Test (Parts 1, 2, 3, and 4)
 * - Listening Lab & Section Practice
 * - Vocabulary & Collocation Pronunciation
 * - Idioms, Phrases, Grammar & Spelling Drills
 * - Speaking Lab & Live AI Examiner Mock Tests
 *
 * Provider order: Gemini AI Studio voices are primary (distinct per
 * studio persona, accent-directed; elder/non-grid base-voice sharing
 * disclosed), Edge locale voices with per-persona prosody serve first
 * in Gemini quota backoff and otherwise are the labelled fallback,
 * degraded Translate TTS last. One disclosure per persona via
 * getStudioVoiceDisclosure() (voiceTruth.ts) — no other surface invents
 * its own provider story.
 */

export interface ExaminerVoiceRegistryEntry {
  examinerId: 'arthur' | 'clara';
  speakerId: 'speaker_04' | 'speaker_05';
  personaName: string;
  displayName: string;
  shortLabel: string;
  gender: 'male' | 'female';
  locale: 'en-GB';
  accent: 'British';
  preferredCloudVoiceId:
    | 'gemini-2.5-flash-preview-tts:Charon'
    | 'gemini-2.5-flash-preview-tts:Aoede'
    | 'en-GB-RyanNeural'
    | 'en-GB-SoniaNeural';
  edgeNeuralVoiceId: 'en-GB-RyanNeural' | 'en-GB-SoniaNeural';
  preferredBrowserVoiceNames: string[];
  geminiVoiceName: 'Charon' | 'Fenrir' | 'Aoede';
  acousticSignatureId: 'uk_rp_baritone_arthur_v12' | 'uk_rp_soprano_clara_v12';
  fundamentalFreqTargetHz: number;
  speakingRatePreference: number;
  browserRatePreference: number;
  pitchPreference: number;
  rate: number;
  pitch: number;
  fallbackPolicy: 'error_or_distinct_acoustic' | 'strict_distinct' | 'cloud_then_en_gb_then_en';
  personaDescription: string;
}

export const EXAMINER_VOICE_REGISTRY: Record<'arthur' | 'clara', ExaminerVoiceRegistryEntry> = {
  arthur: {
    examinerId: 'arthur',
    speakerId: 'speaker_04',
    personaName: 'Prof. Arthur Pendelton',
    displayName: 'Prof. Arthur Pendelton · Standard Southern British Examiner Persona',
    shortLabel: 'Prof. Arthur — Male',
    gender: 'male',
    locale: 'en-GB',
    accent: 'British',
    preferredCloudVoiceId: 'gemini-2.5-flash-preview-tts:Charon',
    edgeNeuralVoiceId: 'en-GB-RyanNeural',
    preferredBrowserVoiceNames: [
      'Microsoft Ryan Online (Natural) - English (United Kingdom)',
      'Microsoft George - English (United Kingdom)',
      'Google UK English Male',
      'Daniel',
      'Arthur',
      'Oliver'
    ],
    geminiVoiceName: 'Charon',
    acousticSignatureId: 'uk_rp_baritone_arthur_v12',
    fundamentalFreqTargetHz: 120,
    speakingRatePreference: 1.0,
    browserRatePreference: 0.95,
    // Device-fallback pitch: many phones expose ONE voice; without a
    // gender pitch split male/female personas sound identical. Kept
    // near 1.0 — the old 0.82/1.12 split pitch-warped the device
    // voice into robot speech (2026-12-29 ear verdict).
    pitchPreference: 0.92,
    rate: 1.0,
    pitch: 1.0,
    fallbackPolicy: 'strict_distinct',
    personaDescription:
      'Contemporary standard Southern British pronunciation; thoughtful, measured, composed, and clear.'
  },
  clara: {
    examinerId: 'clara',
    speakerId: 'speaker_05',
    personaName: 'Dr. Clara Sterling',
    displayName: 'Dr. Clara Sterling · Standard Southern British Examiner Persona',
    shortLabel: 'Dr. Clara — Female',
    gender: 'female',
    locale: 'en-GB',
    accent: 'British',
    preferredCloudVoiceId: 'gemini-2.5-flash-preview-tts:Aoede',
    edgeNeuralVoiceId: 'en-GB-SoniaNeural',
    preferredBrowserVoiceNames: [
      'Microsoft Sonia Online (Natural) - English (United Kingdom)',
      'Microsoft Libby Online (Natural) - English (United Kingdom)',
      'Microsoft Hazel - English (United Kingdom)',
      'Google UK English Female',
      'Serena',
      'Kate',
      'Martha'
    ],
    geminiVoiceName: 'Aoede',
    acousticSignatureId: 'uk_rp_soprano_clara_v12',
    fundamentalFreqTargetHz: 210,
    speakingRatePreference: 1.0,
    browserRatePreference: 0.96,
    pitchPreference: 1.04,
    rate: 1.0,
    pitch: 1.0,
    fallbackPolicy: 'strict_distinct',
    personaDescription:
      'Standard Southern British/RP-like pronunciation; calm, articulate, reassuring, and professionally neutral.'
  }
};

/**
 * Resolves any examiner identifier ('arthur' | 'clara' | 'speaker_04' | 'speaker_05' | 'male' | 'female')
 * to its strongly typed ExaminerVoiceRegistryEntry.
 */
export function resolveExaminerVoiceProfile(
  identifier?: string | null,
  fallbackGender: 'male' | 'female' = 'male'
): ExaminerVoiceRegistryEntry {
  const norm = (identifier || '').trim().toLowerCase();
  if (
    norm === 'clara' ||
    norm === 'speaker_05' ||
    norm === 'speaker_02' ||
    norm === 'female' ||
    norm.includes('clara') ||
    norm.includes('sonia') ||
    norm.includes('charlotte')
  ) {
    return EXAMINER_VOICE_REGISTRY.clara;
  }
  if (
    norm === 'arthur' ||
    norm === 'speaker_04' ||
    norm === 'speaker_01' ||
    norm === 'speaker_03' ||
    norm === 'male' ||
    norm.includes('arthur') ||
    norm.includes('ryan') ||
    norm.includes('alistair')
  ) {
    return EXAMINER_VOICE_REGISTRY.arthur;
  }
  return fallbackGender === 'female' ? EXAMINER_VOICE_REGISTRY.clara : EXAMINER_VOICE_REGISTRY.arthur;
}

export interface CompanionVoiceProfile {
  companionId: 'barnaby';
  speakerId: 'speaker_barnaby';
  personaName: string;
  displayName: string;
  shortLabel: string;
  gender: 'female' | 'male';
  locale: 'en-GB';
  accent: 'British';
  preferredCloudVoiceId:
    | 'en-GB-ThomasNeural'
    | 'gemini-2.5-pro-preview-tts:Aoede'
    | 'gemini-2.5-flash-preview-tts:Aoede'
    | 'gemini-2.5-pro-preview-tts:Puck'
    | 'gemini-2.5-flash-preview-tts:Puck';
  geminiVoiceName: 'Aoede' | 'Puck';
  edgeNeuralVoiceId: string;
  preferredBrowserVoiceNames: string[];
  acousticSignatureId: string;
  speakingRatePreference: number;
  browserRatePreference: number;
  pitchPreference: number;
  deliveryProfile: 'barnaby_companion';
  cacheVersionPrefix: string;
  styleInstruction: string;
  personaDescription: string;
}

export const BARNABY_VOICE_PROFILE: CompanionVoiceProfile = {
  companionId: 'barnaby',
  speakerId: 'speaker_barnaby',
  personaName: 'Barnaby',
  displayName: 'Barnaby · Your Learning Companion',
  shortLabel: 'Barnaby · Companion',
  gender: 'male',
  locale: 'en-GB',
  accent: 'British',
  preferredCloudVoiceId: 'gemini-2.5-flash-preview-tts:Puck',
  geminiVoiceName: 'Puck',
  edgeNeuralVoiceId: 'en-GB-RyanNeural',
  preferredBrowserVoiceNames: [
    'Microsoft Ryan Online (Natural) - English (United Kingdom)',
    'Microsoft Thomas Online (Natural) - English (United Kingdom)',
    'Google UK English Male',
    'Arthur',
    'Daniel'
  ],
  acousticSignatureId: 'companion-barnaby-foxcat-v6',
  speakingRatePreference: 1.0,
  browserRatePreference: 1.0,
  pitchPreference: 1.0,
  deliveryProfile: 'barnaby_companion',
  cacheVersionPrefix: 'v9_barnaby_foxcat',
  styleInstruction:
    'Barnaby, a clever purple fox/cat IELTS learning companion. Warm masculine young-adult voice, medium slightly bright pitch, clear international English with a gentle British colour. Sound curious, playful and encouraging with a smile in the voice; expressive but controlled, natural pace, never robotic, never an old professor, never theatrical. Coach like a trusted friend: honest, patient, motivating.',
  personaDescription:
    'Warm masculine young-adult purple fox/cat companion — bright, playful, curious, encouraging, clear.'
};

export const BARNABY_VOICE_SAMPLES = [
  "Hi Imran, I'm Barnaby. Ready to become better than yesterday?",
  'Good try. Now say it once more, slowly and clearly. You have got this.',
  'Small steps every day. That is how a Band 7.5 is built.',
] as const;

export function isBarnabyCompanionVoice(identifier?: string | null): boolean {
  const norm = (identifier || '').trim().toLowerCase();
  return norm === 'barnaby' || norm === 'speaker_barnaby' || norm === 'lexical_barnaby' || norm.includes('barnaby');
}

/**
 * Builds a deterministic, collision-proof synthesis cache key incorporating provider,
 * speakerId, voiceId, gender, locale, deliveryProfile, rate, pitch, and normalized text.
 * Uses a separate cache namespace for Barnaby ('v2_barnaby_mentor') so changing Barnaby
 * never invalidates or collides with Arthur or Clara ('v25_distinct_persona_studio').
 */
export function buildVoiceSynthesisCacheKey(params: {
  provider: string;
  speakerId: string;
  voiceId: string;
  gender: 'male' | 'female';
  locale: string;
  deliveryProfile?: string;
  rate?: number | string;
  pitch?: number | string;
  text: string;
}): string {
  const cleanText = params.text.trim().replace(/\s+/g, ' ');
  const isBarnaby = isBarnabyCompanionVoice(params.speakerId) || params.deliveryProfile === 'barnaby_companion';
  const namespace = isBarnaby ? BARNABY_VOICE_PROFILE.cacheVersionPrefix : 'v25_distinct_persona_studio';
  return [
    namespace,
    params.provider.trim().toLowerCase(),
    params.speakerId.trim().toLowerCase(),
    params.voiceId.trim().toLowerCase(),
    params.gender,
    params.locale.trim().toLowerCase(),
    (params.deliveryProfile || 'default').trim().toLowerCase(),
    String(params.rate ?? 1.0),
    String(params.pitch ?? 1.0),
    cleanText
  ].join('|');
}

export interface MasterMaleVoiceProfile {
  id: string; // 'speaker_04' by default
  name: string; // 'Arthur'
  displayName: string;
  geminiVoiceName: string; // 'Charon'
  role: string;
  rate: number;
  pitch: number;
  lang: string;
}

export const DEFAULT_MASTER_MALE_VOICE: MasterMaleVoiceProfile = {
  id: 'speaker_04',
  name: 'Arthur',
  displayName: 'Prof. Arthur Pendelton · Senior British Examiner (RP)',
  geminiVoiceName: 'Charon',
  role: 'Mature, confident, measured British Received Pronunciation IELTS examiner',
  rate: 1.0,
  pitch: 1.0,
  lang: 'en-GB'
};

export interface MasterFemaleVoiceProfile {
  id: string; // 'speaker_05'
  name: string; // 'Clara'
  displayName: string;
  geminiVoiceName: string; // 'Aoede'
  role: string;
  rate: number;
  pitch: number;
  lang: string;
}

export const DEFAULT_MASTER_FEMALE_VOICE: MasterFemaleVoiceProfile = {
  id: 'speaker_05',
  name: 'Clara',
  displayName: 'Dr. Clara Sterling · Senior British Examiner (RP)',
  geminiVoiceName: 'Aoede',
  role: 'Formal, composed, articulate British Received Pronunciation IELTS examiner',
  rate: 1.0,
  pitch: 1.0,
  lang: 'en-GB'
};

const STORAGE_KEY_VOICE_CONFIG = 'ielts_sprint_master_voice_v2';
const STORAGE_KEY_GENDER_PREF = 'ielts_sprint_preferred_voice_gender_v2';
const STORAGE_KEY_EXAMINER_GENDER = 'ielts_selected_examiner_gender_v1';
const STORAGE_KEY_BANGLA_GENDER_V2 = 'bandsprint_bangla_voice_gender_v2';
const STORAGE_KEY_BANGLA_GENDER_LEGACY = 'bandsprint_bangla_voice_gender';
const STORAGE_KEY_LISTENING_ACCENT_LEGACY = 'bandsprint_listening_accent_v1';

/**
 * VOICE WAVE3 — single source of truth for voice preference.
 *
 * One canonical record (`bandsprint_voice_preference_v1`) holds gender,
 * accent, studio speaker and British regional accent. Every surface
 * (Daily Sprint, vocab/idioms, AI tools, CD Speaking, hardware check,
 * Bangla cues) reads through the getters below, so there is exactly one
 * preferred gender everywhere. Legacy keys are migrated on first read
 * (examiner gender wins over the generic gender key, which wins over the
 * Bangla keys) and are still mirrored on write for older builds/tests,
 * but nothing reads them once the canonical record exists.
 */
export const VOICE_PREFERENCE_STORAGE_KEY = 'bandsprint_voice_preference_v1';

export interface VoicePreference {
  version: 1;
  gender: 'male' | 'female';
  accent: OfficialIELTSAccent;
  studioSpeakerId: string;
  regionalAccent: BritishRegionalAccent;
  /** User voice pace (0.75-1.5). One setting, applied by every
   * playback surface via audioService/multiSpeakerAudio. Exam
   * mocks force 1.0 transiently without overwriting this. */
  speakingRate: number;
  updatedAt: number;
}
export const SPEAKING_RATE_MIN = 0.75;
export const SPEAKING_RATE_MAX = 1.5;
export function clampSpeakingRate(rate: unknown): number {
  const n = typeof rate === 'number' ? rate : Number(rate);
  return Number.isFinite(n) && n > 0 ? Math.max(SPEAKING_RATE_MIN, Math.min(SPEAKING_RATE_MAX, n)) : 1.0;
}
export function getPreferredSpeakingRate(): number {
  return clampSpeakingRate(getVoicePreference().speakingRate);
}
export function setPreferredSpeakingRate(rate: number): number {
  const clean = clampSpeakingRate(rate);
  updateVoicePreference({ speakingRate: clean });
  return clean;
}

const VOICE_PREFERENCE_ACCENTS: OfficialIELTSAccent[] = [
  'British', 'Australian', 'American', 'Canadian', 'New Zealand', 'Irish'
];
const VOICE_PREFERENCE_REGIONS: BritishRegionalAccent[] = [
  'london_rp', 'northern', 'scottish', 'welsh_west'
];

function isVoiceGender(v: unknown): v is 'male' | 'female' {
  return v === 'male' || v === 'female';
}

function listeningAccentLegacyToAccent(raw: string | null): OfficialIELTSAccent | null {
  if (raw === 'uk') return 'British';
  if (raw === 'au') return 'Australian';
  if (raw === 'us') return 'American';
  return null;
}

function accentToListeningAccentLegacy(accent: OfficialIELTSAccent): string {
  if (accent === 'British') return 'uk';
  if (accent === 'Australian') return 'au';
  if (accent === 'American') return 'us';
  return 'mixed';
}

function mirrorVoicePreferenceToLegacyKeys(pref: VoicePreference): void {
  try {
    localStorage.setItem(STORAGE_KEY_GENDER_PREF, pref.gender);
    localStorage.setItem(STORAGE_KEY_EXAMINER_GENDER, pref.gender);
    localStorage.setItem(STORAGE_KEY_BANGLA_GENDER_V2, pref.gender);
    localStorage.setItem(STORAGE_KEY_BANGLA_GENDER_LEGACY, pref.gender);
    localStorage.setItem('ielts_sprint_preferred_accent_v2', pref.accent);
    localStorage.setItem('ielts_sprint_preferred_studio_speaker_v1', pref.studioSpeakerId);
    localStorage.setItem('ielts_speaking_british_regional_accent_v1', pref.regionalAccent);
    localStorage.setItem(
      STORAGE_KEY_LISTENING_ACCENT_LEGACY,
      accentToListeningAccentLegacy(pref.accent)
    );
  } catch {}
}

function persistVoicePreference(pref: VoicePreference): VoicePreference {
  try {
    localStorage.setItem(VOICE_PREFERENCE_STORAGE_KEY, JSON.stringify(pref));
  } catch {}
  mirrorVoicePreferenceToLegacyKeys(pref);
  return pref;
}

/**
 * Reads the canonical voice preference, migrating legacy keys on first
 * read. Safe in Node/tests where `window` may be a shim: storage access
 * is guarded and defaults are returned when unavailable.
 */
export function getVoicePreference(): VoicePreference {
  const fallback: VoicePreference = {
    version: 1,
    gender: 'male',
    accent: 'British',
    studioSpeakerId: 'voice_v2_gb_m',
    regionalAccent: 'london_rp',
    speakingRate: 1.0,
    updatedAt: 0
  };
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return fallback;
  }
  try {
    const rawCanonical = localStorage.getItem(VOICE_PREFERENCE_STORAGE_KEY);
    if (rawCanonical) {
      const parsed = JSON.parse(rawCanonical) as Partial<VoicePreference>;
      const gender = isVoiceGender(parsed.gender) ? parsed.gender : fallback.gender;
      const accent =
        parsed.accent && VOICE_PREFERENCE_ACCENTS.includes(parsed.accent)
          ? parsed.accent
          : fallback.accent;
      const regionalAccent =
        parsed.regionalAccent && VOICE_PREFERENCE_REGIONS.includes(parsed.regionalAccent)
          ? parsed.regionalAccent
          : fallback.regionalAccent;
      const persona =
        typeof parsed.studioSpeakerId === 'string'
          ? PROFESSIONAL_STUDIO_VOICES.find((v) => v.speakerId === parsed.studioSpeakerId)
          : undefined;
      const studioSpeakerId =
        persona && persona.gender === gender && persona.accent === accent
          ? persona.speakerId
          : resolveSpeakerForAccentAndGender(accent, gender);
      return {
        version: 1,
        gender,
        accent,
        studioSpeakerId,
        regionalAccent,
        speakingRate: clampSpeakingRate(parsed.speakingRate),
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0
      };
    }

    // Legacy migration. Priority: examiner gender > generic gender >
    // Bangla v2 > Bangla legacy; accent key > studio persona accent >
    // listening-accent legacy key.
    const legacyGender =
      [STORAGE_KEY_EXAMINER_GENDER, STORAGE_KEY_GENDER_PREF, STORAGE_KEY_BANGLA_GENDER_V2, STORAGE_KEY_BANGLA_GENDER_LEGACY]
        .map((k) => localStorage.getItem(k))
        .find(isVoiceGender) || null;
    const legacyAccentRaw = localStorage.getItem('ielts_sprint_preferred_accent_v2');
    const legacySpeakerId = localStorage.getItem('ielts_sprint_preferred_studio_speaker_v1');
    const legacyPersona = legacySpeakerId
      ? PROFESSIONAL_STUDIO_VOICES.find((v) => v.speakerId === legacySpeakerId)
      : undefined;
    const legacyRegional = localStorage.getItem('ielts_speaking_british_regional_accent_v1');
    const legacyListeningAccent = listeningAccentLegacyToAccent(
      localStorage.getItem(STORAGE_KEY_LISTENING_ACCENT_LEGACY)
    );
    const hasLegacy =
      legacyGender !== null ||
      legacyAccentRaw !== null ||
      legacySpeakerId !== null ||
      legacyRegional !== null ||
      legacyListeningAccent !== null;
    if (!hasLegacy) return fallback;

    const gender = legacyGender || fallback.gender;
    const accent =
      legacyAccentRaw && VOICE_PREFERENCE_ACCENTS.includes(legacyAccentRaw as OfficialIELTSAccent)
        ? (legacyAccentRaw as OfficialIELTSAccent)
        : (legacyPersona && legacyPersona.gender === gender ? legacyPersona.accent : undefined) ||
          legacyListeningAccent ||
          fallback.accent;
    const studioSpeakerId =
      legacyPersona && legacyPersona.gender === gender && legacyPersona.accent === accent
        ? legacyPersona.speakerId
        : resolveSpeakerForAccentAndGender(accent, gender);
    const regionalAccent =
      legacyRegional && VOICE_PREFERENCE_REGIONS.includes(legacyRegional as BritishRegionalAccent)
        ? (legacyRegional as BritishRegionalAccent)
        : fallback.regionalAccent;
    return persistVoicePreference({
      version: 1,
      gender,
      accent,
      studioSpeakerId,
      regionalAccent,
      speakingRate: 1.0,
      updatedAt: Date.now()
    });
  } catch {
    return fallback;
  }
}

/** Merges a partial update into the canonical preference and mirrors legacy keys. */
export function updateVoicePreference(partial: Partial<Omit<VoicePreference, 'version'>>): VoicePreference {
  const current = getVoicePreference();
  const next: VoicePreference = {
    ...current,
    ...partial,
    version: 1,
    updatedAt: Date.now()
  };
  next.speakingRate = clampSpeakingRate(next.speakingRate);
  const persona = PROFESSIONAL_STUDIO_VOICES.find((v) => v.speakerId === next.studioSpeakerId);
  if (!persona || persona.gender !== next.gender || persona.accent !== next.accent) {
    next.studioSpeakerId = resolveSpeakerForAccentAndGender(next.accent, next.gender);
  }
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    persistVoicePreference(next);
  }
  return next;
}

/** Locale for the preferred accent, for device-voice selection. */
export function getPreferredAccentLocale(): string {
  const accent = getVoicePreference().accent;
  const persona = PROFESSIONAL_STUDIO_VOICES.find(
    (v) => v.speakerId === getVoicePreference().studioSpeakerId
  );
  if (persona) return persona.locale;
  switch (accent) {
    case 'Australian': return 'en-AU';
    case 'American': return 'en-US';
    case 'Canadian': return 'en-CA';
    case 'New Zealand': return 'en-NZ';
    case 'Irish': return 'en-IE';
    default: return 'en-GB';
  }
}

// Locked voice instance cache so the browser NEVER switches voices mid-test
let lockedMaleVoiceInstance: SpeechSynthesisVoice | null = null;
let lockedMaleVoiceCount: number = 0;
let lockedFemaleVoiceInstance: SpeechSynthesisVoice | null = null;
let lockedFemaleVoiceCount: number = 0;
let lockedMaleVoiceLocale: string = 'en-gb';
let lockedFemaleVoiceLocale: string = 'en-gb';

// Strict blacklist of female voice names and identifiers across browsers, mobile OS, and TTS providers
export const FORBIDDEN_FEMALE_PATTERNS: RegExp[] = [
  /\bfemale\b/i,
  /\bwoman\b/i,
  /\bgirl\b/i,
  /\blady\b/i,
  /libby/i,
  /sonia/i,
  /serena/i,
  /hazel/i,
  /\bkate\b/i,
  /katherine/i,
  /catherine/i,
  /victoria/i,
  /emily/i,
  /samantha/i,
  /zira/i,
  /stephanie/i,
  /fiona/i,
  /karen/i,
  /moira/i,
  /tessa/i,
  /veena/i,
  /yuri/i,
  /\bellen\b/i,
  /\bsusan\b/i,
  /\bava\b/i,
  /allison/i,
  /joana/i,
  /\balice\b/i,
  /cathy/i,
  /\bclara\b/i,
  /\bamy\b/i,
  /\bjenny\b/i,
  /monica/i,
  /\bsara\b/i,
  /sarah/i,
  /nicky/i,
  /shelley/i,
  /sangeeta/i,
  /\bflo\b/i,
  /siri/i,
  /\baria\b/i,
  /natasha/i,
  /\bmia\b/i,
  /chloe/i,
  /\bzoe\b/i,
  /\blucy\b/i,
  /\banna\b/i,
  /olivia/i,
  /charlotte/i,
  /amelia/i,
  /sophia/i,
  /isabella/i,
  /\bgrace\b/i,
  /hannah/i,
  /\bleah\b/i,
  /\blily\b/i,
  /\bkore\b/i,
  /\baoede\b/i,
  /\bzephyr\b/i,
  /\bmaisie\b/i,
  /\bfreya\b/i,
  /\beleanor\b/i,
  /-gba-/i,
  /-gbc-/i,
  /-gbf-/i,
  /-fis-/i,
  /en-gb-x-gba/i,
  /en-gb-x-gbc/i,
  /en-gb-x-gbf/i,
  /en-gb-x-fis/i,
  /en-us-x-sfg/i,
  /google us english/i,
  /google uk english female/i,
  /google.*female/i,
  /microsoft.*female/i,
  /wavenet-a/i,
  /wavenet-c/i,
  /wavenet-e/i,
  /wavenet-f/i,
  /journey-f/i,
  /journey-d/i,
  /neural2-a/i,
  /neural2-c/i,
  /neural2-e/i,
  /neural2-f/i,
  /standard-a/i,
  /standard-c/i,
  /standard-e/i,
  /standard-f/i
];

// Priority list for known verified high-quality English male voices
export const MALE_VOICE_PRIORITY_PATTERNS: RegExp[] = [
  /microsoft ryan/i,
  /microsoft george/i,
  /microsoft oliver/i,
  /\barthur\b/i,
  /\bdaniel\b/i,
  /\boliver\b/i,
  /\bgeorge\b/i,
  /\bryan\b/i,
  /google uk english male/i,
  /en-gb-x-rjs/i,
  /en-gb-x-gbb/i,
  /en-gb-x-gbd/i,
  /-rjs-/i,
  /-gbb-/i,
  /-gbd-/i,
  /en-gb.*male/i,
  /\bdavid\b/i,
  /\bbrian\b/i,
  /\balex\b/i,
  /\bmalcolm\b/i,
  /\bjamie\b/i,
  /\bgordon\b/i,
  /\baaron\b/i,
  /\bjames\b/i,
  /\bmark\b/i,
  /\bwilliam\b/i,
  /\bthomas\b/i,
  /\bcharles\b/i,
  /\bhenry\b/i,
  /\bedward\b/i,
  /\bmale\b/i,
  /\bguy\b/i
];

// Voices whose names signal a modern neural / studio-quality engine. These sound
// professional; old local system voices (David, Zira, Pico, Alex) do not, even
// though they are installed on the device. Premium is preferred only within
// the gender-verified adult pool (see pickPremiumVoice): quality never
// outranks gender/age truth.
export const PREMIUM_VOICE_SIGNALS: RegExp =
  /natural|online|neural|enhanced|wavenet|studio|premium/i;

/**
 * Naturalness ranking inside a gender-verified pool (2026-12-29
 * robotic verdict): neural/online voices first, then Google /
 * Microsoft / Siri named voices, then network (non-local) voices —
 * old local system voices (David, Zira, Pico, eSpeak) rank last.
 * Quality never outranks gender/age truth; callers rank only
 * within pools that already passed those checks.
 */
export function deviceVoiceQualityScore(voice: SpeechSynthesisVoice): number {
  const name = voice.name || '';
  let score = 0;
  if (PREMIUM_VOICE_SIGNALS.test(name)) score += 50;
  if (/google/i.test(name)) score += 35;
  if (/microsoft/i.test(name)) score += 20;
  if (/siri/i.test(name)) score += 20;
  // Network voices (Google TTS on Android) are the natural ones;
  // the local system default is usually the robotic one.
  if (voice.localService === false) score += 15;
  // Android names cloud voices "... -network"; that suffix is the
  // natural Google voice even when localService is unreported.
  if (/-network\b|\bnetwork\b/i.test(name)) score += 25;
  if (/espeak|pico|festival|flite/i.test(name)) score -= 80;
  // The system-default flag is a warning, not a bonus: on OPPO-class
  // Android it marks the single locale voice every persona collapsed
  // into. Only penalise it when it is also a local voice.
  if (voice.default && voice.localService !== false) score -= 10;
  return score;
}

export interface DeviceVoiceListSource {
  getVoices: () => SpeechSynthesisVoice[];
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

/** True when the list has no Google/network/neural English voice yet
 *  — Android often reports one local default first, then the full
 *  list via voiceschanged. Choosing from the first list is how every
 *  persona landed on the same robotic voice. Pure. */
export function deviceVoiceListNeedsWait(
  voices: readonly SpeechSynthesisVoice[]
): boolean {
  return !voices.some(
    (v) => v.lang?.toLowerCase().startsWith('en')
      && deviceVoiceQualityScore(v) >= 25
  );
}

let deviceVoicesSettledOnce = false;

/**
 * Wait (bounded) for the full Android voice list before choosing a
 * device voice. Returns immediately when a good voice is already
 * listed, or after the first settled wait in this page session.
 */
export async function waitForDeviceVoices(
  timeoutMs = 1_200,
  synth?: DeviceVoiceListSource | null
): Promise<SpeechSynthesisVoice[]> {
  const source = synth ?? (
    typeof window !== 'undefined' && 'speechSynthesis' in window
      ? window.speechSynthesis
      : null
  );
  if (!source) return [];
  const initial = source.getVoices() || [];
  if (!deviceVoiceListNeedsWait(initial)) return initial;
  if (!synth && deviceVoicesSettledOnce) return initial;
  const voices = await new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(poll);
      try { source.removeEventListener?.('voiceschanged', check); } catch {}
      resolve(source.getVoices() || []);
    };
    const check = () => {
      const list = source.getVoices() || [];
      if (!deviceVoiceListNeedsWait(list) || list.length > initial.length + 2) finish();
    };
    const timer = setTimeout(finish, Math.max(0, timeoutMs));
    // Some Android WebViews never fire voiceschanged: poll too.
    const poll = setInterval(check, 100);
    try { source.addEventListener?.('voiceschanged', check); } catch {}
    check();
  });
  if (!synth) deviceVoicesSettledOnce = true;
  return voices;
}

export function sortDeviceVoicesByQuality(
  voices: SpeechSynthesisVoice[]
): SpeechSynthesisVoice[] {
  return [...voices].sort(
    (a, b) => deviceVoiceQualityScore(b) - deviceVoiceQualityScore(a)
  );
}

/**
 * Premium (neural/online) voices sound professional, but premium quality must
 * never outrank gender or age truth: a premium child voice (e.g. Microsoft
 * Maisie) or a premium opposite-gender voice must not be locked for an adult
 * examiner persona. Callers pass a gender predicate; child voices are always
 * excluded here as a second line of defence.
 */
export function pickPremiumVoice(
  candidates: SpeechSynthesisVoice[],
  predicate?: (voice: SpeechSynthesisVoice) => boolean
): SpeechSynthesisVoice | null {
  const eligible = candidates.filter(
    (v) => !isChildVoiceName(v.name) && (!predicate || predicate(v))
  );
  const premium = eligible.filter((v) => PREMIUM_VOICE_SIGNALS.test(v.name));
  if (premium.length > 0) return sortDeviceVoicesByQuality(premium)[0];
  // No neural/online voice: still prefer a Google/Microsoft/network
  // voice over an old local system voice in the same pool.
  const natural = eligible.filter((v) => deviceVoiceQualityScore(v) >= 20);
  return natural.length > 0 ? sortDeviceVoicesByQuality(natural)[0] : null;
}

/**
 * Checks whether a given speech synthesis voice is strictly a male voice.
 * Child voices are never adult male voices, whatever else the name contains.
 */
export function isStrictlyMaleVoice(voice: SpeechSynthesisVoice): boolean {
  if (isChildVoiceName(voice.name)) return false;
  const name = voice.name.toLowerCase();
  for (const pattern of FORBIDDEN_FEMALE_PATTERNS) {
    if (pattern.test(name)) return false;
  }
  for (const pattern of MALE_VOICE_PRIORITY_PATTERNS) {
    if (pattern.test(name)) return true;
  }
  return false;
}

/** Known-female check with word-boundary gender words (female != male). */
export function isKnownFemaleVoice(voice: SpeechSynthesisVoice): boolean {
  if (isChildVoiceName(voice.name)) return false;
  const name = voice.name.toLowerCase();
  if (/\bfemale\b/.test(name)) return true;
  return FORBIDDEN_FEMALE_PATTERNS.some((pattern) => pattern.test(name));
}

export interface DeviceVoiceSelection {
  voice: SpeechSynthesisVoice | null;
  pitchMultiplier: number;
  /** True only when the voice name itself verifies the requested gender. */
  genderVerified: boolean;
  /** Honest label for telemetry/UI; never claims more than the name proves. */
  disclosure: string;
}

function deviceSelection(
  voice: SpeechSynthesisVoice | null,
  gender: 'male' | 'female',
  genderVerified: boolean
): DeviceVoiceSelection {
  return {
    voice,
    pitchMultiplier: 1.0,
    genderVerified,
    disclosure: !voice
      ? 'No device voice available; browser default would be used.'
      : genderVerified
        ? `Device voice "${voice.name}" (${voice.lang}); name verifies ${gender} adult voice.`
        : `Device voice "${voice.name}" (${voice.lang}); gender not verified from its name - closest available ${gender} fallback, not a confirmed ${gender} voice.`
  };
}

/**
 * Resets locked voice instances (used when resetting audio system)
 */
export function resetLockedVoices(): void {
  lockedMaleVoiceInstance = null;
  lockedMaleVoiceCount = 0;
  lockedFemaleVoiceInstance = null;
  lockedFemaleVoiceCount = 0;
  lockedMaleVoiceLocale = 'en-gb';
  lockedFemaleVoiceLocale = 'en-gb';
}

function currentVoiceList(
  voices?: SpeechSynthesisVoice[]
): SpeechSynthesisVoice[] {
  if (voices && voices.length > 0) return voices;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    return window.speechSynthesis.getVoices() || [];
  }
  return voices || [];
}

const isUkVoice = (v: SpeechSynthesisVoice) =>
  v.lang.toLowerCase().startsWith('en-gb') ||
  v.lang.toLowerCase() === 'en_gb' ||
  /british|united kingdom|great britain|\buk\b/i.test(v.name);

/** Locale matcher for the preferred accent (en-GB default keeps UK name hints). */
function localeVoiceMatcher(locale?: string): (v: SpeechSynthesisVoice) => boolean {
  const wanted = (locale || 'en-GB').toLowerCase().replace('_', '-');
  if (wanted === 'en-gb') return isUkVoice;
  return (v: SpeechSynthesisVoice) =>
    v.lang.toLowerCase().replace('_', '-') === wanted ||
    v.lang.toLowerCase().replace('_', '-').startsWith(`${wanted}-`);
}
const isEnglishVoice = (v: SpeechSynthesisVoice) =>
  v.lang.toLowerCase().startsWith('en');

/**
 * Finds and LOCKS the best available adult male device voice. Premium voices
 * are preferred only inside the gender-verified adult pool; a known female or
 * child voice is never locked, and an unknown-gender fallback is labelled
 * unverified instead of being presented as a confirmed male voice.
 */
export function selectBestDeviceMaleVoice(
  voices?: SpeechSynthesisVoice[],
  locale?: string
): DeviceVoiceSelection {
  const isLocaleVoice = localeVoiceMatcher(locale);
  const voiceList = currentVoiceList(voices);
  if (voiceList.length === 0) {
    return deviceSelection(lockedMaleVoiceInstance, 'male', !!lockedMaleVoiceInstance && isStrictlyMaleVoice(lockedMaleVoiceInstance));
  }
  if (lockedMaleVoiceInstance && lockedMaleVoiceCount === voiceList.length && lockedMaleVoiceLocale === (locale || 'en-GB').toLowerCase()) {
    const stillExists = voiceList.find(
      (v) => v.voiceURI === lockedMaleVoiceInstance?.voiceURI && v.name === lockedMaleVoiceInstance?.name
    );
    if (stillExists && !isChildVoiceName(stillExists.name) && !isKnownFemaleVoice(stillExists)) {
      return deviceSelection(stillExists, 'male', isStrictlyMaleVoice(stillExists));
    }
    resetLockedVoices();
  }

  const adult = voiceList.filter((v) => !isChildVoiceName(v.name));
  const verifiedMale = adult.filter((v) => isStrictlyMaleVoice(v));
  const unknownGender = adult.filter(
    (v) => !isStrictlyMaleVoice(v) && !isKnownFemaleVoice(v)
  );

  let chosen: SpeechSynthesisVoice | null =
    pickPremiumVoice(verifiedMale.filter(isLocaleVoice)) ||
    pickPremiumVoice(verifiedMale.filter(isEnglishVoice));

  if (!chosen) {
    for (const pattern of MALE_VOICE_PRIORITY_PATTERNS) {
      chosen =
        sortDeviceVoicesByQuality(
          verifiedMale.filter((v) => pattern.test(v.name) && isLocaleVoice(v)))[0] ||
        sortDeviceVoicesByQuality(
          verifiedMale.filter((v) => pattern.test(v.name) && isEnglishVoice(v)))[0] ||
        null;
      if (chosen) break;
    }
  }
  if (!chosen) chosen = verifiedMale.find(isEnglishVoice) || verifiedMale[0] || null;

  let genderVerified = !!chosen;
  if (!chosen) {
    // Unknown-gender adult voice only: known female/child voices are excluded
    // above, and the result is disclosed as unverified.
    const pool = unknownGender.filter(isLocaleVoice).length > 0
      ? unknownGender.filter(isLocaleVoice)
      : unknownGender.filter(isEnglishVoice);
    chosen = pickPremiumVoice(pool) || sortDeviceVoicesByQuality(pool)[0] || null;
    genderVerified = false;
  }

  if (chosen) {
    lockedMaleVoiceInstance = chosen;
    lockedMaleVoiceCount = voiceList.length;
    lockedMaleVoiceLocale = (locale || 'en-GB').toLowerCase();
  }
  return deviceSelection(chosen, 'male', genderVerified);
}

// Priority list for known verified natural British female voices
export const FEMALE_BRITISH_VOICE_PATTERNS: RegExp[] = [
  /microsoft sonia/i,
  /microsoft libby/i,
  /serena.*natural/i,
  /serena/i,
  /\bkate\b/i,
  /hazel/i,
  /martha/i,
  /charlotte/i,
  /\bclara\b/i,
  /\beleanor\b/i,
  /\bfreya\b/i,
  /google uk english female/i,
  /\balice\b/i,
  /victoria/i,
  /samantha/i,
  /fiona/i,
  /moira/i,
  /karen/i,
  /\bfemale\b/i
];

/**
 * Finds and LOCKS the best available adult female device voice. Premium
 * voices are preferred only inside the gender-verified adult pool, so a
 * premium child voice (Maisie) or male voice can never be locked for
 * Dr. Clara; unknown-gender fallbacks are labelled unverified.
 */
export function selectBestDeviceFemaleVoice(
  voices?: SpeechSynthesisVoice[],
  locale?: string
): DeviceVoiceSelection {
  const isLocaleVoice = localeVoiceMatcher(locale);
  const voiceList = currentVoiceList(voices);
  if (voiceList.length === 0) {
    return deviceSelection(lockedFemaleVoiceInstance, 'female', !!lockedFemaleVoiceInstance && isKnownFemaleVoice(lockedFemaleVoiceInstance));
  }
  if (lockedFemaleVoiceInstance && lockedFemaleVoiceCount === voiceList.length && lockedFemaleVoiceLocale === (locale || 'en-GB').toLowerCase()) {
    const stillExists = voiceList.find(
      (v) => v.voiceURI === lockedFemaleVoiceInstance?.voiceURI && v.name === lockedFemaleVoiceInstance?.name
    );
    if (stillExists && !isChildVoiceName(stillExists.name) && !isStrictlyMaleVoice(stillExists)) {
      return deviceSelection(stillExists, 'female', isKnownFemaleVoice(stillExists));
    }
    lockedFemaleVoiceInstance = null;
    lockedFemaleVoiceCount = 0;
    lockedFemaleVoiceLocale = 'en-gb';
  }

  const adult = voiceList.filter(
    (v) =>
      !isChildVoiceName(v.name) &&
      !(
        lockedMaleVoiceInstance &&
        v.voiceURI === lockedMaleVoiceInstance.voiceURI &&
        v.name === lockedMaleVoiceInstance.name
      )
  );
  const verifiedFemale = adult.filter((v) => isKnownFemaleVoice(v) && !isStrictlyMaleVoice(v));
  const unknownGender = adult.filter(
    (v) => !isKnownFemaleVoice(v) && !isStrictlyMaleVoice(v)
  );

  let chosen: SpeechSynthesisVoice | null =
    pickPremiumVoice(verifiedFemale.filter(isLocaleVoice)) ||
    pickPremiumVoice(verifiedFemale.filter(isEnglishVoice));

  if (!chosen) {
    for (const pattern of FEMALE_BRITISH_VOICE_PATTERNS) {
      chosen =
        verifiedFemale.find((v) => pattern.test(v.name) && isLocaleVoice(v)) ||
        verifiedFemale.find((v) => pattern.test(v.name) && isEnglishVoice(v)) ||
        null;
      if (chosen) break;
    }
  }
  if (!chosen) chosen = verifiedFemale.find(isEnglishVoice) || verifiedFemale[0] || null;

  let genderVerified = !!chosen;
  if (!chosen) {
    const pool = unknownGender.filter(isLocaleVoice).length > 0
      ? unknownGender.filter(isLocaleVoice)
      : unknownGender.filter(isEnglishVoice);
    chosen = pickPremiumVoice(pool) || sortDeviceVoicesByQuality(pool)[0] || null;
    genderVerified = false;
  }

  if (chosen) {
    lockedFemaleVoiceInstance = chosen;
    lockedFemaleVoiceCount = voiceList.length;
    lockedFemaleVoiceLocale = (locale || 'en-GB').toLowerCase();
  }
  return deviceSelection(chosen, 'female', genderVerified);
}

/**
 * Universal British voice selector supporting both certified Male (Prof. Arthur) and Female (Dr. Clara)
 */
export function selectBestDeviceBritishVoice(
  voices: SpeechSynthesisVoice[],
  preferredGender: 'male' | 'female' = 'male'
): DeviceVoiceSelection {
  if (preferredGender === 'female') {
    return selectBestDeviceFemaleVoice(voices);
  }
  return selectBestDeviceMaleVoice(voices);
}

/**
 * Device voice for a gender + accent locale. Gender truth (adult,
 * name-verified where possible) still outranks accent: a locale voice of
 * the wrong/unknown gender never beats a verified-gender voice.
 */
export function selectBestDeviceVoice(
  gender: 'male' | 'female',
  locale?: string,
  voices?: SpeechSynthesisVoice[]
): DeviceVoiceSelection {
  return gender === 'female'
    ? selectBestDeviceFemaleVoice(voices, locale)
    : selectBestDeviceMaleVoice(voices, locale);
}

/**
 * Device-fallback identity per persona. When studio providers are down
 * (Gemini quota + Edge rate-limit), every sample fell to ONE device
 * voice per gender with a ±0.14 hash pitch step — by ear, all the
 * same (2026-12-28 Voice Lab verdict). Each persona now gets a
 * deterministic pitch+rate pair (unique within its gender, inside
 * the natural pitch/rate band) and, when
 * the device offers several voices for the locale, a rotated voice.
 * Labelled device fallback — never claimed as studio.
 */
export function devicePersonaProsody(
  speakerId: string | undefined,
  gender: 'male' | 'female'
): { pitch: number; rate: number; variantIndex: number } {
  const roster = PROFESSIONAL_STUDIO_VOICES.filter((v) => v.gender === gender);
  let index = roster.findIndex((v) => v.speakerId === speakerId);
  if (index < 0) {
    let h = 0;
    const id = speakerId || gender;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
    index = h % 8;
  }
  // Natural band (mobile-voice verdict): pitch stays within
  // 0.92-0.98 (male) / 1.00-1.06 (female), rate within 0.96-1.02 —
  // gender bands never overlap, pairs stay unique within gender.
  // Distinctness comes mainly from voice choice + rate, not pitch.
  const basePitch = gender === 'male' ? 0.92 : 1.0;
  const pitch = Math.round((basePitch + (index % 4) * 0.02) * 1000) / 1000;
  const rates = [0.97, 1.0, 0.99, 1.02, 0.96, 1.01, 0.98, 1.0, 0.97, 1.02, 0.96, 0.99, 1.01];
  return { pitch, rate: rates[index % rates.length], variantIndex: index };
}

export function selectDeviceVoiceForPersona(
  speakerId: string | undefined,
  gender: 'male' | 'female',
  locale?: string,
  voices?: SpeechSynthesisVoice[]
): DeviceVoiceSelection {
  const base = selectBestDeviceVoice(gender, locale, voices);
  const voiceList = currentVoiceList(voices);
  if (!speakerId || voiceList.length < 2) return base;
  const isLocaleVoice = localeVoiceMatcher(locale);
  const pool = voiceList.filter(
    (v) =>
      !isChildVoiceName(v.name) &&
      isLocaleVoice(v) &&
      (gender === 'male'
        ? isStrictlyMaleVoice(v)
        : isKnownFemaleVoice(v) && !isStrictlyMaleVoice(v))
  );
  if (pool.length < 2) return base;
  const { variantIndex } = devicePersonaProsody(speakerId, gender);
  // Rotate only across the most natural voices in the pool: persona
  // distinctness must not land anyone on a robotic local voice when
  // the device offers better ones for the same locale+gender.
  const ranked = sortDeviceVoicesByQuality(pool).slice(0, 4);
  const chosen = ranked[variantIndex % ranked.length];
  return deviceSelection(chosen, gender, true);
}

/**
 * Returns the one preferred voice gender from the canonical preference.
 * Every generic surface (examiner, Daily Sprint, vocab/idioms, AI tools,
 * hardware check, Bangla cues) uses this; named dialogue characters and
 * the Barnaby persona keep their own locked gender.
 */
export function getPreferredVoiceGender(): 'male' | 'female' {
  return getVoicePreference().gender;
}

/**
 * Sets the one preferred voice gender in the canonical preference
 * (legacy keys are mirrored) and notifies every listening module.
 */
export function setPreferredVoiceGender(gender: 'male' | 'female'): void {
  if (typeof window === 'undefined') return;
  try {
    const before = getVoicePreference();
    const pref = updateVoicePreference({ gender });
    resetLockedVoices();
    window.dispatchEvent(
      new CustomEvent('ielts_voice_gender_changed', {
        detail: { gender, speakerId: pref.studioSpeakerId }
      })
    );
    window.dispatchEvent(new CustomEvent('bandsprint_bangla_voice_changed', { detail: { gender } }));
    if (before.studioSpeakerId !== pref.studioSpeakerId) {
      window.dispatchEvent(
        new CustomEvent('ielts_accent_changed', {
          detail: { accent: pref.accent, speakerId: pref.studioSpeakerId }
        })
      );
    }
  } catch {}
}

/**
 * Returns current global master voice configuration
 */
export function getGlobalPreferredMaleVoice(): MasterMaleVoiceProfile {
  if (typeof window === 'undefined') {
    return DEFAULT_MASTER_MALE_VOICE;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_VOICE_CONFIG);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.id) {
        return {
          ...DEFAULT_MASTER_MALE_VOICE,
          ...parsed,
          rate: 1.0,
          pitch: 1.0
        };
      }
    }
  } catch {}
  return DEFAULT_MASTER_MALE_VOICE;
}

/**
 * Updates global master voice configuration and synchronizes across all modules
 */
export function setGlobalPreferredMaleVoice(profile: Partial<MasterMaleVoiceProfile>): void {
  if (typeof window === 'undefined') return;
  try {
    const current = getGlobalPreferredMaleVoice();
    const updated: MasterMaleVoiceProfile = {
      ...current,
      ...profile,
      rate: 1.0,
      pitch: 1.0
    };
    localStorage.setItem(STORAGE_KEY_VOICE_CONFIG, JSON.stringify(updated));
    const persona = PROFESSIONAL_STUDIO_VOICES.find((v) => v.speakerId === updated.id);
    if (persona && persona.gender === 'male') {
      updateVoicePreference({ gender: 'male', studioSpeakerId: persona.speakerId, accent: persona.accent });
    }
    resetLockedVoices();

    window.dispatchEvent(
      new CustomEvent('ielts_master_voice_changed', {
        detail: updated
      })
    );
  } catch (err) {
  }
}

// Pre-warm and refresh browser voices when asynchronous voiceschanged fires (critical on Android Chrome & desktop Chrome)
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  const refreshDeviceVoices = () => {
    try {
      const v = window.speechSynthesis.getVoices();
      if (v && v.length > 0) {
        resetLockedVoices();
        const male = selectBestDeviceMaleVoice(v);
        const female = selectBestDeviceFemaleVoice(v);
        window.dispatchEvent(
          new CustomEvent('ielts_browser_voices_ready', {
            detail: {
              totalVoices: v.length,
              maleVoiceName: male.voice?.name || null,
              femaleVoiceName: female.voice?.name || null
            }
          })
        );
      }
    } catch {}
  };

  try {
    refreshDeviceVoices();
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', refreshDeviceVoices);
    } else if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = refreshDeviceVoices;
    }
  } catch {}
}

export type OfficialIELTSAccent = 'British' | 'Australian' | 'American' | 'Canadian' | 'New Zealand' | 'Irish';

export const IELTS_ACCENTS: OfficialIELTSAccent[] = [
  'British',
  'Australian',
  'American',
  'Canadian',
  'New Zealand',
  'Irish'
];

export const ACCENT_METADATA: Record<OfficialIELTSAccent, { flag: string; label: string; maleSpeaker: string; femaleSpeaker: string; description: string }> = {
  British: {
    flag: '🇬🇧',
    label: 'British (RP)',
    maleSpeaker: 'Adrian (London RP)',
    femaleSpeaker: 'Harriet (Southern British)',
    description: 'New 2026 roster: Oliver/Hollie Edge voices, distinct Gemini voices'
  },
  Australian: {
    flag: '🇦🇺',
    label: 'Australian',
    maleSpeaker: 'Jack (Sydney)',
    femaleSpeaker: 'Ruby (Melbourne)',
    description: 'New 2026 roster: en-AU Edge voices with distinct natural prosody'
  },
  American: {
    flag: '🇺🇸',
    label: 'North American',
    maleSpeaker: 'Nathan (General American)',
    femaleSpeaker: 'Maya (Studio American)',
    description: 'New 2026 roster: Brian/Emma Edge voices, distinct Gemini voices'
  },
  Canadian: {
    flag: '🇨🇦',
    label: 'Canadian',
    maleSpeaker: 'Ethan (Toronto)',
    femaleSpeaker: 'Sophie (Registrar)',
    description: 'New 2026 roster: en-CA Edge voices, distinct Gemini voices'
  },
  'New Zealand': {
    flag: '🇳🇿',
    label: 'New Zealand',
    maleSpeaker: 'Liam (Kiwi Guide)',
    femaleSpeaker: 'Aroha (Student Officer)',
    description: 'New 2026 roster: en-NZ Edge voices, distinct Gemini voices'
  },
  Irish: {
    flag: '🇮🇪',
    label: 'Irish',
    maleSpeaker: 'Declan (Dublin)',
    femaleSpeaker: 'Niamh (Linguistics)',
    description: 'New 2026 roster: en-IE Edge voices, distinct Gemini voices'
  }
};

export const STORAGE_KEY_ACCENT_PREF = 'ielts_sprint_preferred_accent_v2';

export function getPreferredAccent(): OfficialIELTSAccent {
  return getVoicePreference().accent;
}

export function setPreferredAccent(accent: OfficialIELTSAccent): void {
  if (typeof window === 'undefined') return;
  try {
    const matchingSpeaker = resolveSpeakerForAccentAndGender(accent, getPreferredVoiceGender());
    updateVoicePreference({ accent, studioSpeakerId: matchingSpeaker });
    resetLockedVoices();
    window.dispatchEvent(new CustomEvent('ielts_accent_changed', { detail: { accent, speakerId: matchingSpeaker } }));
  } catch {
  }
}

export interface StudioVoicePersona {
  speakerId: string;
  name: string;
  role: string;
  accent: OfficialIELTSAccent;
  gender: 'male' | 'female';
  locale: string;
  styleTag: string;
  voiceCategory?: 'examiner' | 'lecturer' | 'elder';
  sampleLine: string;
  /** Edge base voice. May be shared where the locale catalogue has one
   *  voice for the gender/accent - see disclosure, never counted distinct. */
  edgeVoice: string;
  /** Gemini primary base voice: distinct for every studio persona. */
  geminiVoice: string;
  /** Edge prosody actually applied (mirror of server EDGE_PERSONA_PROSODY
   *  pitch + total rate offset incl. defaultRateOffset). Distinct per
   *  persona, so shared base voices never collapse into one config. */
  edgeProsody: { pitchHz: number; rateOffset: number };
  /** Elder personas: Edge pitch shift (Hz, = edgeProsody.pitchHz). */
  pitchShiftHz?: number;
}

export const PROFESSIONAL_STUDIO_VOICES: StudioVoicePersona[] = [
  { speakerId: 'voice_v2_gb_m', name: 'Dr. Adrian Cole', role: 'British Examiner', accent: 'British', gender: 'male', locale: 'en-GB', styleTag: 'Calm London RP baritone', voiceCategory: 'examiner', sampleLine: 'Good afternoon, I am Adrian Cole. Let us begin with a few questions about your hometown.', edgeVoice: 'en-GB-OliverNeural', geminiVoice: 'Umbriel', edgeProsody: { pitchHz: -8, rateOffset: -3 } },
  { speakerId: 'voice_v2_gb_f', name: 'Ms. Harriet Lane', role: 'British Examiner', accent: 'British', gender: 'female', locale: 'en-GB', styleTag: 'Bright Southern British clarity', voiceCategory: 'examiner', sampleLine: 'Welcome, I am Harriet Lane. In Part One, I will ask about your daily routine.', edgeVoice: 'en-GB-HollieNeural', geminiVoice: 'Erinome', edgeProsody: { pitchHz: 5, rateOffset: -1 } },
  { speakerId: 'voice_v2_au_m', name: 'Jack Morrison', role: 'Australian Tutor', accent: 'Australian', gender: 'male', locale: 'en-AU', styleTag: 'Relaxed Sydney cadence', voiceCategory: 'examiner', sampleLine: 'G\'day, I am Jack Morrison. Today we will practise listening for signpost words.', edgeVoice: 'en-AU-WilliamMultilingualNeural', geminiVoice: 'Alnilam', edgeProsody: { pitchHz: -3, rateOffset: 3 } },
  { speakerId: 'voice_v2_au_f', name: 'Ruby Hartley', role: 'Australian Lecturer', accent: 'Australian', gender: 'female', locale: 'en-AU', styleTag: 'Warm Melbourne cadence', voiceCategory: 'examiner', sampleLine: 'Hello, I am Ruby Hartley. Listen carefully for the speaker\'s main argument.', edgeVoice: 'en-AU-NatashaNeural', geminiVoice: 'Leda', edgeProsody: { pitchHz: 7, rateOffset: 3 } },
  { speakerId: 'voice_v2_us_m', name: 'Prof. Nathan Reed', role: 'American Professor', accent: 'American', gender: 'male', locale: 'en-US', styleTag: 'Measured General American', voiceCategory: 'examiner', sampleLine: 'Good morning, I am Nathan Reed. Notice how the lecturer signals a contrast.', edgeVoice: 'en-US-BrianNeural', geminiVoice: 'Fenrir', edgeProsody: { pitchHz: -6, rateOffset: -2 } },
  { speakerId: 'voice_v2_us_f', name: 'Dr. Maya Brooks', role: 'American Moderator', accent: 'American', gender: 'female', locale: 'en-US', styleTag: 'Clear studio American', voiceCategory: 'examiner', sampleLine: 'Hi, I am Maya Brooks. In Part Three, we will discuss wider social questions.', edgeVoice: 'en-US-EmmaNeural', geminiVoice: 'Autonoe', edgeProsody: { pitchHz: 4, rateOffset: 0 } },
  { speakerId: 'voice_v2_ca_m', name: 'Ethan Laurent', role: 'Canadian Field Director', accent: 'Canadian', gender: 'male', locale: 'en-CA', styleTag: 'Crisp Toronto diction', voiceCategory: 'examiner', sampleLine: 'Hello from Toronto, I am Ethan Laurent. Check the map before the recording starts.', edgeVoice: 'en-CA-LiamNeural', geminiVoice: 'Achird', edgeProsody: { pitchHz: -2, rateOffset: -1 } },
  { speakerId: 'voice_v2_ca_f', name: 'Sophie Marchand', role: 'Canadian Registrar', accent: 'Canadian', gender: 'female', locale: 'en-CA', styleTag: 'Polished Canadian clarity', voiceCategory: 'examiner', sampleLine: 'Welcome, I am Sophie Marchand. Please confirm your registration details.', edgeVoice: 'en-CA-ClaraNeural', geminiVoice: 'Despina', edgeProsody: { pitchHz: 3, rateOffset: 0 } },
  { speakerId: 'voice_v2_nz_m', name: 'Liam Kaur', role: 'New Zealand Ecology Guide', accent: 'New Zealand', gender: 'male', locale: 'en-NZ', styleTag: 'Natural Kiwi intonation', voiceCategory: 'examiner', sampleLine: 'Kia ora, I am Liam Kaur. We will hear a briefing about island wildlife.', edgeVoice: 'en-NZ-MitchellNeural', geminiVoice: 'Algieba', edgeProsody: { pitchHz: 1, rateOffset: 1 } },
  { speakerId: 'voice_v2_nz_f', name: 'Aroha Ngata', role: 'New Zealand Student Officer', accent: 'New Zealand', gender: 'female', locale: 'en-NZ', styleTag: 'Friendly Kiwi warmth', voiceCategory: 'examiner', sampleLine: 'Kia ora, I am Aroha Ngata. The workshop begins in the main lecture theatre.', edgeVoice: 'en-NZ-MollyNeural', geminiVoice: 'Pulcherrima', edgeProsody: { pitchHz: 8, rateOffset: 2 } },
  { speakerId: 'voice_v2_ie_m', name: 'Declan Murphy', role: 'Irish Heritage Lecturer', accent: 'Irish', gender: 'male', locale: 'en-IE', styleTag: 'Melodious Dublin academic', voiceCategory: 'examiner', sampleLine: 'Welcome, I am Declan Murphy. Today we trace a century of maritime trade.', edgeVoice: 'en-IE-ConnorNeural', geminiVoice: 'Schedar', edgeProsody: { pitchHz: -5, rateOffset: 4 } },
  { speakerId: 'voice_v2_ie_f', name: 'Niamh O\'Connell', role: 'Irish Linguistics Scholar', accent: 'Irish', gender: 'female', locale: 'en-IE', styleTag: 'Expressive Irish clarity', voiceCategory: 'examiner', sampleLine: 'Hello, I am Niamh O\'Connell. Listen for connected speech and weak forms.', edgeVoice: 'en-IE-EmilyNeural', geminiVoice: 'Vindemiatrix', edgeProsody: { pitchHz: 6, rateOffset: -3 } },
];

/**
 * Personas outside the studio grid that still share base voices with grid
 * personas (e.g. elder Graham's Gemini Orus is also Thomas speaker_01).
 * Disclosure must be computed against the FULL roster, or sharing is
 * under-reported. Mirror of server IELTS_CHARACTERS / IELTS_SPEAKERS.
 */
const NON_STUDIO_PERSONA_FACTS: PersonaVoiceFacts[] = [
  { speakerId: 'speaker_01', personaName: 'Thomas', gender: 'male', claimedAccent: 'British', edgeVoice: 'en-GB-ThomasNeural', geminiVoice: 'Orus' },
  { speakerId: 'speaker_02', personaName: 'Libby', gender: 'female', claimedAccent: 'British', edgeVoice: 'en-GB-LibbyNeural', geminiVoice: 'Kore' },
  { speakerId: 'speaker_03', personaName: 'Dr. Alistair Sterling', gender: 'male', claimedAccent: 'British', edgeVoice: 'en-GB-ThomasNeural', geminiVoice: 'Schedar' },
  { speakerId: 'speaker_08', personaName: 'Callum', gender: 'male', claimedAccent: 'Commonwealth', edgeVoice: 'en-ZA-LukeNeural', geminiVoice: 'Iapetus' },
  { speakerId: 'speaker_10', personaName: 'Jenny', gender: 'female', claimedAccent: 'American', edgeVoice: 'en-US-JennyNeural', geminiVoice: 'Zephyr' },
  { speakerId: 'speaker_barnaby', personaName: 'Barnaby', gender: 'male', claimedAccent: 'British', edgeVoice: 'en-GB-RyanNeural', geminiVoice: 'Puck' },
  { speakerId: 'speaker_uk_northern_m', personaName: 'Prof. Arthur Pendelton (Northern UK)', gender: 'male', claimedAccent: 'Northern', edgeVoice: 'en-GB-ThomasNeural', geminiVoice: 'Rasalgethi' },
  { speakerId: 'speaker_uk_northern_f', personaName: 'Dr. Clara Sterling (Northern UK)', gender: 'female', claimedAccent: 'Northern', edgeVoice: 'en-GB-LibbyNeural', geminiVoice: 'Despina' },
  { speakerId: 'speaker_uk_scottish_m', personaName: 'Prof. Arthur Pendelton (Scottish)', gender: 'male', claimedAccent: 'Scottish', edgeVoice: 'en-IE-ConnorNeural', geminiVoice: 'Algenib' },
  { speakerId: 'speaker_uk_scottish_f', personaName: 'Dr. Clara Sterling (Scottish)', gender: 'female', claimedAccent: 'Scottish', edgeVoice: 'en-IE-EmilyNeural', geminiVoice: 'Laomedeia' },
  { speakerId: 'speaker_bn_f', personaName: 'Nabanita', gender: 'female', claimedAccent: 'Bengali', edgeVoice: 'bn-BD-NabanitaNeural', geminiVoice: 'Sulafat' },
  { speakerId: 'speaker_bn_m', personaName: 'Pradeep', gender: 'male', claimedAccent: 'Bengali', edgeVoice: 'bn-BD-PradeepNeural', geminiVoice: 'Sadaltager' }
];

/**
 * The one disclosure for a studio persona (full-roster sharing).
 * Summary text only names personas in the studio grid the student is
 * looking at; sharing with non-grid personas (Alistair, Northern
 * variants, …) is disclosed generically instead of as ghost names.
 */
export function getStudioVoiceDisclosure(persona: StudioVoicePersona): VoiceDisclosure {
  const toFacts = (v: StudioVoicePersona): PersonaVoiceFacts => ({
    speakerId: v.speakerId,
    personaName: v.name,
    gender: v.gender,
    claimedAccent: v.accent,
    edgeVoice: v.edgeVoice,
    geminiVoice: v.geminiVoice,
    pitchShiftHz: v.edgeProsody.pitchHz,
    edgeRateOffset: v.edgeProsody.rateOffset,
    isElderPersona: v.voiceCategory === 'elder' || isElderSpeakerId(v.speakerId)
  });
  return buildVoiceDisclosure(
    toFacts(persona),
    [...PROFESSIONAL_STUDIO_VOICES.map(toFacts), ...NON_STUDIO_PERSONA_FACTS],
    { displayPersonaNames: new Set(PROFESSIONAL_STUDIO_VOICES.map((v) => v.name)) }
  );
}

/**
 * Derived distinct-voice counts (audit 6.4): UI copy must use these,
 * never the persona count as a voice count. Shared base voices
 * (Freya/Natasha, Seamus/Connor on Edge) count once.
 */
export const STUDIO_VOICE_COUNTS = distinctVoiceCounts(
  PROFESSIONAL_STUDIO_VOICES.map(
    (v): PersonaVoiceConfig => ({
      speakerId: v.speakerId,
      gender: v.gender,
      claimedAccent: v.accent,
      geminiVoice: v.geminiVoice,
      edgeVoice: v.edgeVoice,
      edgePitchHz: v.edgeProsody.pitchHz,
      edgeRateOffset: v.edgeProsody.rateOffset
    })
  )
);

export const STORAGE_KEY_STUDIO_SPEAKER = 'ielts_sprint_preferred_studio_speaker_v1';

export function resolveSpeakerForAccentAndGender(
  accent: OfficialIELTSAccent,
  gender: 'male' | 'female' = getPreferredVoiceGender()
): string {
  const exact = PROFESSIONAL_STUDIO_VOICES.find((v) => v.accent === accent && v.gender === gender);
  if (exact) return exact.speakerId;
  const byAccent = PROFESSIONAL_STUDIO_VOICES.find((v) => v.accent === accent);
  if (byAccent) return byAccent.speakerId;
  return gender === 'female' ? 'voice_v2_gb_f' : 'voice_v2_gb_m';
}

export function getPreferredStudioSpeakerId(): string {
  return getVoicePreference().studioSpeakerId;
}

export function setPreferredStudioSpeakerId(speakerId: string): StudioVoicePersona | null {
  const found = PROFESSIONAL_STUDIO_VOICES.find((v) => v.speakerId === speakerId);
  if (!found) return null;
  if (typeof window !== 'undefined') {
    try {
      updateVoicePreference({
        studioSpeakerId: found.speakerId,
        accent: found.accent,
        gender: found.gender
      });
      resetLockedVoices();
      window.dispatchEvent(
        new CustomEvent('ielts_voice_gender_changed', {
          detail: { gender: found.gender, speakerId: found.speakerId }
        })
      );
      window.dispatchEvent(new CustomEvent('bandsprint_bangla_voice_changed', { detail: { gender: found.gender } }));
      window.dispatchEvent(
        new CustomEvent('ielts_accent_changed', {
          detail: { accent: found.accent, speakerId: found.speakerId, persona: found }
        })
      );
    } catch {}
  }
  return found;
}

export type BritishRegionalAccent = 'london_rp' | 'northern' | 'scottish' | 'welsh_west';

export interface BritishRegionalAccentConfig {
  id: BritishRegionalAccent;
  label: string;
  shortLabel: string;
  regionName: string;
  phoneticNote: string;
  maleSpeakerId: string;
  femaleSpeakerId: string;
  defaultRate: number;
  sampleGreeting: string;
  isRegionalVoiceAvailable: boolean;
  fallbackDisclosure?: string;
}

export const BRITISH_REGIONAL_ACCENT_METADATA: Record<BritishRegionalAccent, BritishRegionalAccentConfig> = {
  london_rp: {
    id: 'london_rp',
    label: 'Standard British (RP)',
    shortLabel: 'London RP',
    regionName: 'Southern British / Received Pronunciation',
    phoneticNote: 'Standard non-rhotic Southern British cadence with measured phrasing and clear consonants',
    maleSpeakerId: 'speaker_04',
    femaleSpeakerId: 'speaker_05',
    defaultRate: 1.0,
    sampleGreeting:
      'Good afternoon. We are using standard Southern British pronunciation for your IELTS Speaking practice today.',
    isRegionalVoiceAvailable: true
  },
  northern: {
    id: 'northern',
    label: 'Northern UK (Gemini accent-directed; Edge fallback standard en-GB)',
    shortLabel: 'Northern',
    regionName: 'Presented as Manchester & Yorkshire; Gemini primary is accent-directed, Edge fallback is a standard en-GB voice shared with other British personas',
    phoneticNote: 'Gemini primary accent-directed toward Northern English; Edge fallback approximation: standard en-GB Thomas/Libby voices',
    maleSpeakerId: 'speaker_uk_northern_m',
    femaleSpeakerId: 'speaker_uk_northern_f',
    defaultRate: 1.0,
    sampleGreeting:
      'Good afternoon. This Northern profile uses an accent-directed studio voice; if the fallback voice plays, it is our standard British voice, not a dedicated Northern voice.',
    isRegionalVoiceAvailable: true,
    fallbackDisclosure: 'Edge fallback accent approximation: standard en-GB voice (Thomas/Libby), shared with other British personas; not a Northern voice. Gemini primary is accent-directed toward Northern English.'
  },
  scottish: {
    id: 'scottish',
    label: 'Scottish (Gemini accent-directed; Edge fallback Irish en-IE)',
    shortLabel: 'Scottish',
    regionName: 'Presented as Edinburgh & Glasgow; Gemini primary is accent-directed, Edge fallback uses the Irish en-IE voices, the same base voices as the Irish personas',
    phoneticNote: 'Gemini primary accent-directed toward Scottish; Edge fallback approximation: Irish en-IE Connor/Emily voices',
    maleSpeakerId: 'speaker_uk_scottish_m',
    femaleSpeakerId: 'speaker_uk_scottish_f',
    defaultRate: 1.0,
    sampleGreeting:
      'Good afternoon. This Scottish profile uses an accent-directed studio voice; if the fallback voice plays, it is our Irish voice, not a dedicated Scottish voice.',
    isRegionalVoiceAvailable: true,
    fallbackDisclosure: 'Edge fallback accent approximation: Irish en-IE voice (Connor/Emily), same base voice as the Irish personas; not a Scottish voice. Gemini primary is accent-directed toward Scottish.'
  },
  welsh_west: {
    id: 'welsh_west',
    label: 'Welsh & Celtic (approximation - Irish personas on both providers)',
    shortLabel: 'Welsh (approx.)',
    regionName: 'Presented as Cardiff & Celtic Isles; spoken by the Irish personas (Gemini Algieba/Erinome, Edge en-IE Connor/Emily), not dedicated Welsh voices',
    phoneticNote: 'Accent approximation on both providers: Irish persona voices are used; no dedicated Welsh voice',
    maleSpeakerId: 'speaker_15',
    femaleSpeakerId: 'speaker_16',
    defaultRate: 1.0,
    sampleGreeting:
      'Welcome to the speaking studio. This Welsh profile is an approximation spoken by our Irish voice, not a dedicated Welsh voice.',
    isRegionalVoiceAvailable: false,
    fallbackDisclosure: 'Accent approximation: Irish personas on both providers (Gemini Algieba/Erinome; Edge en-IE Connor/Emily), same base voices as the Irish personas; not a Welsh voice'
  }
};

export const BRITISH_REGIONAL_ACCENT_LIST: BritishRegionalAccentConfig[] = [
  BRITISH_REGIONAL_ACCENT_METADATA.london_rp,
  BRITISH_REGIONAL_ACCENT_METADATA.northern,
  BRITISH_REGIONAL_ACCENT_METADATA.scottish,
  BRITISH_REGIONAL_ACCENT_METADATA.welsh_west
];

export const STORAGE_KEY_BRITISH_REGIONAL_ACCENT = 'ielts_speaking_british_regional_accent_v1';

export function getPreferredBritishRegionalAccent(): BritishRegionalAccent {
  return getVoicePreference().regionalAccent;
}

export function setPreferredBritishRegionalAccent(accent: BritishRegionalAccent): void {
  if (typeof window === 'undefined') return;
  try {
    updateVoicePreference({ regionalAccent: accent });
    resetLockedVoices();
    window.dispatchEvent(
      new CustomEvent('ielts_british_regional_accent_changed', {
        detail: {
          accent,
          config: BRITISH_REGIONAL_ACCENT_METADATA[accent]
        }
      })
    );
  } catch (err) {
  }
}

export function resolveRegionalExaminerSpeaker(
  gender: 'male' | 'female',
  regionalAccent?: BritishRegionalAccent
): {
  speakerId: string;
  accentLabel: string;
  rate: number;
  regionalId: BritishRegionalAccent;
  isRegionalVoiceAvailable: boolean;
  fallbackDisclosure?: string;
} {
  const activeRegion = regionalAccent || getPreferredBritishRegionalAccent();
  const cfg = BRITISH_REGIONAL_ACCENT_METADATA[activeRegion] || BRITISH_REGIONAL_ACCENT_METADATA.london_rp;
  return {
    speakerId: gender === 'female' ? cfg.femaleSpeakerId : cfg.maleSpeakerId,
    accentLabel: `${cfg.label} (${gender === 'female' ? 'Female' : 'Male'})`,
    rate: cfg.defaultRate,
    regionalId: cfg.id,
    isRegionalVoiceAvailable: cfg.isRegionalVoiceAvailable,
    fallbackDisclosure: cfg.fallbackDisclosure
  };
}

