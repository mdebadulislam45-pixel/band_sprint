/**
 * BandSprint - Studio-Mastered British MP3 & Synchronous Mobile Audio Engine (v7)
 *
 * Engineered specifically to guarantee 100% reliable, consistent British RP audio across:
 * - Android Chrome & WebView (including cross-origin preview iframes)
 * - iOS Safari & iPadOS
 * - Desktop Chrome, Edge, Firefox, Safari
 *
 * Key Architectural Guarantees:
 * 1. POST synthesis (VOICE WAVE3): utterance text is sent in a POST body
 *    via ttsClient, never in a GET URL. The returned blob plays on a
 *    persistent singleton HTMLAudioElement (`sharedAudio`); ownership is
 *    arbitrated by playbackArbiter so Barnaby can never stop exam audio
 *    and voices never overlap.
 * 2. Voice truth: the server synthesizes with Gemini AI Studio voices first
 *    (distinct per persona, accent-directed; elders share), Edge locale
 *    voices as labelled fallback, degraded Translate TTS last. One
 *    disclosure per persona/provider; headers carry the actual provider.
 * 3. Lookahead Pre-warming for Multi-Line Dialogues:
 *    While line N plays on the unlocked `sharedAudio` element, lines N+1 and N+2 are
 *    pre-generated on the server so transitions are instant and seamless.
 * 4. Complete API Compatibility:
 *    Supports `speak`, `speakText`, `playDialogue`, `playDialogueSequentially`,
 *    `stop`, `stopAllAudio`, `pause`, `resume`, `seek`, `seekRelative`, `setPlaybackRate`, `setVolume`.
 */

import {
  getPreferredAccent,
  getPreferredSpeakingRate,
  setPreferredSpeakingRate,
  clampSpeakingRate,
  getPreferredAccentLocale,
  getPreferredStudioSpeakerId,
  getPreferredVoiceGender,
  selectBestDeviceVoice,
  selectDeviceVoiceForPersona,
  devicePersonaProsody,
  IELTS_ACCENTS,
  OfficialIELTSAccent,
  resolveSpeakerForAccentAndGender,
  setPreferredVoiceGender as setConfigVoiceGender,
  selectBestDeviceMaleVoice,
  selectBestDeviceFemaleVoice,
  resolveExaminerVoiceProfile,
  BARNABY_VOICE_PROFILE,
  isBarnabyCompanionVoice
} from '../config/voiceConfig';
import { SpeechDeliveryProfileId } from '../config/speechDirection';
import {
  authorizedWatchdogMs,
  stabilizeDisplayedDurationSec,
  stableDurationSec
} from '../utils/audioStartPolicy';
import { ESTIMATED_SPEECH_WORDS_PER_SEC } from '../utils/listeningCaptions';
import {
  buildVoiceDisclosure,
  hasGenderWord,
  inferGenderFromLabel,
  isElderSpeakerId,
  normalizeVoiceFallbackStatus,
  type PersonaVoiceFacts,
  type VoiceDisclosure
} from '../config/voiceTruth';
import {
  acquirePlayback,
  getActivePlaybackOwner,
  stopPlaybackOwner,
  type PlaybackLease,
  type PlaybackOwner
} from './playbackArbiter';
import {
  buildTtsCacheKey,
  buildTtsPersistentCacheUrl,
  fetchTtsAudio,
  isDegradedTtsTelemetry,
  isReadableCachedAudioClip,
  isTtsAuthRequiredError,
  isTtsCacheEntryFresh,
  OFFLINE_AUDIO_CACHE_NAME,
  promptSignInForTts,
  notifyVoiceFallbackOnce,
  isLocallySignedInForStudio,
  type TtsSynthesisRequest
} from './ttsClient';
import {
  decodeAudioRmsEnvelope,
  emitBarnabyAudioRms,
  sampleAudioEnvelopeAtTime,
  type DecodedAudioRmsEnvelope,
} from '../utils/barnabyAudioEvents';
import { shouldDecodeEnvelope } from '../utils/waveformLevel';
import {
  listeningPreflightBoundMs,
  withListeningPreflightBound
} from '../utils/listeningPreflight';

export interface SpeechDeliveryMetrics {
  wordCount: number;
  durationSec: number;
  estimatedWpm: number;
  withinTargetRange: boolean;
}

/**
 * Measures spoken word count and actual delivery rate (WPM) from sample duration.
 * Target examiner prompt cadence is ~125-135 WPM (with 115-145 WPM natural variance).
 */
export function estimateSpeechDeliveryMetrics(
  text: string,
  durationSec: number
): SpeechDeliveryMetrics {
  const clean = cleanSpeechText(text);
  const words = clean ? clean.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const validDuration = durationSec > 0 && isFinite(durationSec) ? durationSec : 0;
  const estimatedWpm =
    wordCount > 0 && validDuration > 0 ? Math.round((wordCount / validDuration) * 60) : 0;
  return {
    wordCount,
    durationSec: Number(validDuration.toFixed(2)),
    estimatedWpm,
    withinTargetRange: estimatedWpm >= 115 && estimatedWpm <= 145
  };
}

export interface SpeakerDefinition {
  id: string;
  name: string;
  role: string;
  accent: string;
  gender: 'male' | 'female';
  /** Edge fallback base voice; may be shared - see disclosure. */
  edgeVoiceName: string;
  /** Gemini primary base voice (distinct per persona; elders share). */
  geminiVoiceName: string;
  defaultRate: number;
  defaultPitch: number;
  voiceDisclosure?: VoiceDisclosure;
}

export const IELTS_SPEAKERS: Record<string, SpeakerDefinition> = {
  speaker_bn_f: {
    id: 'speaker_bn_f', name: 'Nabanita (Bangla explanation)', role: 'Bangladeshi Bengali female coach',
    accent: 'Bengali (bn-BD)', gender: 'female', edgeVoiceName: 'bn-BD-NabanitaNeural',
    geminiVoiceName: 'Sulafat', defaultRate: 0.98, defaultPitch: 1.0
  },
  speaker_bn_m: {
    id: 'speaker_bn_m', name: 'Pradeep (Bangla explanation)', role: 'Bangladeshi Bengali male coach',
    accent: 'Bengali (bn-BD)', gender: 'male', edgeVoiceName: 'bn-BD-PradeepNeural',
    geminiVoiceName: 'Sadaltager', defaultRate: 0.98, defaultPitch: 1.0
  },
  // British English (RP)
  speaker_04: {
    id: 'speaker_04',
    name: 'Prof. Arthur Pendelton (Chief IELTS Examiner)',
    role: 'Senior British Male Examiner (RP)',
    accent: 'British Received Pronunciation (en-GB)',
    gender: 'male',
    edgeVoiceName: 'en-GB-RyanNeural',
    geminiVoiceName: 'Charon',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },
  speaker_05: {
    id: 'speaker_05',
    name: 'Dr. Clara Sterling (Senior IELTS Examiner)',
    role: 'Senior British Female Examiner (RP)',
    accent: 'British Received Pronunciation (en-GB)',
    gender: 'female',
    edgeVoiceName: 'en-GB-SoniaNeural',
    geminiVoiceName: 'Aoede',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },
  speaker_01: {
    id: 'speaker_01',
    name: 'Thomas (Academic Presenter)',
    role: 'British Male Academic Presenter & Campus Officer (RP)',
    accent: 'British Received Pronunciation (en-GB)',
    gender: 'male',
    edgeVoiceName: 'en-GB-ThomasNeural',
    geminiVoiceName: 'Orus',
    defaultRate: 1.0,
    defaultPitch: 1.0
  },
  speaker_02: {
    id: 'speaker_02',
    name: 'Libby (Academic Coordinator)',
    role: 'British Female Academic Officer (RP)',
    accent: 'British Received Pronunciation (en-GB)',
    gender: 'female',
    edgeVoiceName: 'en-GB-LibbyNeural',
    geminiVoiceName: 'Kore',
    defaultRate: 1.0,
    defaultPitch: 1.0
  },
  speaker_03: {
    id: 'speaker_03',
    name: 'Dr. Alistair Sterling (Senior Professor)',
    role: 'Senior Sprint Academic Examiner & Chair (RP)',
    accent: 'British Received Pronunciation (en-GB)',
    gender: 'male',
    edgeVoiceName: 'en-GB-ThomasNeural',
    geminiVoiceName: 'Schedar',
    defaultRate: 1.0,
    defaultPitch: 1.0
  },

  // Australian English (AU)
  speaker_06: {
    id: 'speaker_06',
    name: 'William (Australian Environmental Tutor)',
    role: 'Australian Male · Academic & Environmental Sciences Lecturer',
    accent: 'Australian English (en-AU)',
    gender: 'male',
    edgeVoiceName: 'en-AU-WilliamMultilingualNeural',
    geminiVoiceName: 'Fenrir',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },
  speaker_07: {
    id: 'speaker_07',
    name: 'Natasha (Australian Community Coordinator)',
    role: 'Australian Female · Community Projects & Public Tour Guide',
    accent: 'Australian English (en-AU)',
    gender: 'female',
    edgeVoiceName: 'en-AU-NatashaNeural',
    geminiVoiceName: 'Callirrhoe',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },
  speaker_08: {
    id: 'speaker_08',
    name: 'Callum (Commonwealth Graduate Researcher)',
    role: 'Postgraduate Candidate & Field Assistant',
    accent: 'Commonwealth English (en-ZA)',
    gender: 'male',
    edgeVoiceName: 'en-ZA-LukeNeural',
    geminiVoiceName: 'Iapetus',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },

  // North American / American English (US)
  speaker_09: {
    id: 'speaker_09',
    name: 'Christopher (American Visiting Scholar)',
    role: 'American Male · Economics & Social Policy Visiting Fellow',
    accent: 'American English (en-US)',
    gender: 'male',
    edgeVoiceName: 'en-US-ChristopherNeural',
    geminiVoiceName: 'Alnilam',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },
  speaker_10: {
    id: 'speaker_10',
    name: 'Jenny (American Exchange Student)',
    role: 'American Female · University Exchange Student & Study Group Lead',
    accent: 'American English (en-US)',
    gender: 'female',
    edgeVoiceName: 'en-US-JennyNeural',
    geminiVoiceName: 'Zephyr',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },

  // Canadian English (CA)
  speaker_11: {
    id: 'speaker_11',
    name: 'Liam (Canadian Environmental Scientist)',
    role: 'Canadian Male · Ecology Researcher & Fieldwork Director',
    accent: 'Canadian English (en-CA)',
    gender: 'male',
    edgeVoiceName: 'en-CA-LiamNeural',
    geminiVoiceName: 'Umbriel',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },
  speaker_12: {
    id: 'speaker_12',
    name: 'Clara (Canadian University Registrar)',
    role: 'Canadian Female · Admissions Officer & Academic Registrar',
    accent: 'Canadian English (en-CA)',
    gender: 'female',
    edgeVoiceName: 'en-CA-ClaraNeural',
    geminiVoiceName: 'Autonoe',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },

  // New Zealand English (NZ)
  speaker_13: {
    id: 'speaker_13',
    name: 'Mitchell (New Zealand Ecology Specialist)',
    role: 'New Zealand Male · Island Wildlife Conservationist',
    accent: 'New Zealand English (en-NZ)',
    gender: 'male',
    edgeVoiceName: 'en-NZ-MitchellNeural',
    geminiVoiceName: 'Achird',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },
  speaker_14: {
    id: 'speaker_14',
    name: 'Molly (New Zealand Student Representative)',
    role: 'New Zealand Female · Student Union Representative',
    accent: 'New Zealand English (en-NZ)',
    gender: 'female',
    edgeVoiceName: 'en-NZ-MollyNeural',
    geminiVoiceName: 'Leda',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },

  // Irish English (IE)
  speaker_15: {
    id: 'speaker_15',
    name: 'Connor (Irish Cultural Heritage Curator)',
    role: 'Irish Male · Museum Archivist & Cultural Historian',
    accent: 'Irish English (en-IE)',
    gender: 'male',
    edgeVoiceName: 'en-IE-ConnorNeural',
    geminiVoiceName: 'Algieba',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },
  speaker_16: {
    id: 'speaker_16',
    name: 'Emily (Irish Linguistics Scholar)',
    role: 'Irish Female · Applied Linguistics Researcher',
    accent: 'Irish English (en-IE)',
    gender: 'female',
    edgeVoiceName: 'en-IE-EmilyNeural',
    geminiVoiceName: 'Erinome',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },
  speaker_barnaby: {
    id: 'speaker_barnaby',
    name: 'Barnaby (Learning Companion)',
    role: 'Clever purple fox/cat — warm young-adult, bright, playful, encouraging companion',
    accent: 'Clear international English, gentle British colour',
    gender: 'male',
    edgeVoiceName: 'en-GB-RyanNeural',
    geminiVoiceName: 'Puck',
    defaultRate: 1.02,
    defaultPitch: 1.03
  },

  // British Regional Speaking Examiners (Northern UK & Scottish Standard)
  speaker_uk_northern_m: {
    id: 'speaker_uk_northern_m',
    name: 'Prof. Arthur Pendelton (Northern UK)',
    role: 'Sprint Speaking Assessor · Northern persona (standard en-GB voice approximation)',
    accent: 'Northern British persona (approximation - standard en-GB voice)',
    gender: 'male',
    edgeVoiceName: 'en-GB-ThomasNeural',
    geminiVoiceName: 'Rasalgethi',
    defaultRate: 0.97,
    defaultPitch: 1.0
  },
  speaker_uk_northern_f: {
    id: 'speaker_uk_northern_f',
    name: 'Dr. Clara Sterling (Northern UK)',
    role: 'Sprint Speaking Assessor · Northern persona (standard en-GB voice approximation)',
    accent: 'Northern British persona (approximation - standard en-GB voice)',
    gender: 'female',
    edgeVoiceName: 'en-GB-LibbyNeural',
    geminiVoiceName: 'Despina',
    defaultRate: 0.97,
    defaultPitch: 1.0
  },
  speaker_uk_scottish_m: {
    id: 'speaker_uk_scottish_m',
    name: 'Prof. Arthur Pendelton (Scottish)',
    role: 'Sprint Speaking Assessor · Scottish persona (Irish en-IE voice approximation)',
    accent: 'Scottish persona (approximation - Irish en-IE voice)',
    gender: 'male',
    edgeVoiceName: 'en-IE-ConnorNeural',
    geminiVoiceName: 'Algenib',
    defaultRate: 0.96,
    defaultPitch: 1.0
  },
  speaker_uk_scottish_f: {
    id: 'speaker_uk_scottish_f',
    name: 'Dr. Clara Sterling (Scottish)',
    role: 'Sprint Speaking Assessor · Scottish persona (Irish en-IE voice approximation)',
    accent: 'Scottish persona (approximation - Irish en-IE voice)',
    gender: 'female',
    edgeVoiceName: 'en-IE-EmilyNeural',
    geminiVoiceName: 'Laomedeia',
    defaultRate: 0.96,
    defaultPitch: 1.0
  },
  speaker_17: {
    id: 'speaker_17',
    name: 'Oliver Vance (UK Broadcast Academic)',
    role: 'BBC-Style British Broadcast Academic & Part 4 Narrator',
    accent: 'British Received Pronunciation (en-GB)',
    gender: 'male',
    edgeVoiceName: 'en-GB-ThomasNeural',
    geminiVoiceName: 'Enceladus',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },
  speaker_18: {
    id: 'speaker_18',
    name: 'Dr. Eleanor Vance (UK Oxbridge Fellow)',
    role: 'Oxbridge Tutorial Fellow & Seminar Moderator',
    accent: 'British Received Pronunciation (en-GB)',
    gender: 'female',
    edgeVoiceName: 'en-GB-HollieNeural',
    geminiVoiceName: 'Gacrux',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },
  speaker_19: {
    id: 'speaker_19',
    name: 'Prof. Guy Holloway (US Ivy League)',
    role: 'American Senior Professor & Part 4 Lecturer',
    accent: 'American English (en-US)',
    gender: 'male',
    edgeVoiceName: 'en-US-GuyNeural',
    geminiVoiceName: 'Zubenelgenubi',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },
  speaker_20: {
    id: 'speaker_20',
    name: 'Aria Bennett (US Academic Moderator)',
    role: 'North American Studio Interviewer & Assessor',
    accent: 'American English (en-US)',
    gender: 'female',
    edgeVoiceName: 'en-US-AriaNeural',
    geminiVoiceName: 'Pulcherrima',
    defaultRate: 0.99,
    defaultPitch: 1.0
  },
  speaker_21: {
    id: 'speaker_21',
    name: 'Dr. Freya Callaghan (AU Melbourne)',
    role: 'Australian University Lecturer & Environmental Coordinator',
    accent: 'Australian English (en-AU)',
    gender: 'female',
    edgeVoiceName: 'en-AU-NatashaNeural',
    geminiVoiceName: 'Vindemiatrix',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },
  speaker_22: {
    id: 'speaker_22',
    name: 'Andrew Mercer (US Studio Narrator)',
    role: 'North American Broadcast & Listening Section Narrator',
    accent: 'American English (en-US)',
    gender: 'male',
    edgeVoiceName: 'en-US-SteffanNeural',
    geminiVoiceName: 'Sadachbia',
    defaultRate: 0.98,
    defaultPitch: 1.0
  },
  speaker_23: {
    id: 'speaker_23',
    name: 'Grandpa Reginald Whitmore (UK Deep Elder)',
    role: 'British elder persona (own Edge Oliver voice, elder prosody) & Emeritus IELTS Chair',
    accent: 'British Received Pronunciation (en-GB)',
    gender: 'male',
    edgeVoiceName: 'en-GB-OliverNeural',
    geminiVoiceName: 'Schedar',
    defaultRate: 0.92,
    defaultPitch: 0.85
  },
  speaker_24: {
    id: 'speaker_24',
    name: 'Grandpa Roger Holloway (US Deep Elder)',
    role: 'American elder persona (own Gemini Iapetus; pitch-shifted Roger voice) & Retired University Dean',
    accent: 'American English (en-US)',
    gender: 'male',
    edgeVoiceName: 'en-US-RogerNeural',
    geminiVoiceName: 'Iapetus',
    defaultRate: 0.92,
    defaultPitch: 0.86
  },
  speaker_25: {
    id: 'speaker_25',
    name: 'Uncle Graham Reid (AU Deep Elder)',
    role: 'Australian elder persona (pitch-shifted shared William voice) & Historian',
    accent: 'Australian English (en-AU)',
    gender: 'male',
    edgeVoiceName: 'en-AU-WilliamNeural',
    geminiVoiceName: 'Orus',
    defaultRate: 0.93,
    defaultPitch: 0.86
  },
  speaker_26: {
    id: 'speaker_26',
    name: 'Grandpa Seamus Doyle (Irish Deep Elder)',
    role: 'Irish elder persona (pitch-shifted shared Connor voice) & Storyteller',
    accent: 'Irish English (en-IE)',
    gender: 'male',
    edgeVoiceName: 'en-IE-ConnorNeural',
    geminiVoiceName: 'Algenib',
    defaultRate: 0.93,
    defaultPitch: 0.86
  }
};

// VOICE WAVE2: attach shared-base-voice / approximation disclosure to every
// client persona, mirroring the server roster.
{
  // Actual Edge prosody applied server-side (EDGE_PERSONA_PROSODY).
  const pitchHz: Record<string, number> = {
    speaker_23: -28, speaker_24: -26, speaker_25: -25, speaker_26: -27
  };
  const claimed = (sp: SpeakerDefinition): string =>
    sp.id.includes('scottish') ? 'Scottish'
    : sp.id.includes('northern') ? 'Northern'
    : sp.accent.split(' English')[0].split(' Received')[0];
  const facts: PersonaVoiceFacts[] = Object.values(IELTS_SPEAKERS).map((sp) => ({
    speakerId: sp.id,
    personaName: sp.name,
    gender: sp.gender,
    claimedAccent: claimed(sp),
    edgeVoice: sp.edgeVoiceName,
    geminiVoice: sp.geminiVoiceName,
    pitchShiftHz: pitchHz[sp.id] || 0,
    isElderPersona: isElderSpeakerId(sp.id)
  }));
  for (const sp of Object.values(IELTS_SPEAKERS)) {
    sp.voiceDisclosure = buildVoiceDisclosure(facts.find((f) => f.speakerId === sp.id)!, facts);
  }
}

/**
 * Safely identifies harmless browser audio aborts/interruptions when switching tracks or pausing.
 * Prevents "The play() request was interrupted by a new load request" from logging as an error.
 */
export function isInterruptedPlaybackError(err: any): boolean {
  if (!err) return false;
  if (err.name === 'AbortError') return true;
  const msg =
    typeof err === 'string'
      ? err
      : (err?.message || err?.description || err?.error || (typeof err?.toString === 'function' ? err.toString() : ''));
  if (typeof msg === 'string') {
    const lower = msg.toLowerCase();
    return (
      lower.includes('interrupted') ||
      lower.includes('new load request') ||
      lower.includes('call to pause') ||
      lower.includes('pause()') ||
      lower.includes('operation was aborted') ||
      lower.includes('the play() request was interrupted')
    );
  }
  return false;
}

if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    if (isInterruptedPlaybackError(event.reason)) {
      event.preventDefault();
    }
  });
}


/** Distinct persona pool per gender: dialogue speakers never collapse to one voice. */
export const DIALOGUE_SPEAKER_POOL: Record<'male' | 'female', string[]> = {
  male: ['speaker_04', 'speaker_01', 'speaker_03', 'speaker_06', 'speaker_09', 'speaker_11'],
  female: ['speaker_05', 'speaker_02', 'speaker_07', 'speaker_10', 'speaker_12'],
};
export function assignDialogueSpeakerId(label: string, gender: 'male' | 'female', used: Set<string>): string {
  const pool = DIALOGUE_SPEAKER_POOL[gender];
  const free = pool.find((id) => !used.has(id));
  const chosen = free || pool[used.size % pool.length];
  used.add(chosen);
  return chosen;
}

export function cleanSpeechText(raw: string): string {
  if (!raw) return '';
  // Bangla script is preserved: the server routes Bangla utterances to
  // the bn-BD studio voice. Stripping it here silently deleted every
  // Bangla explanation before synthesis.
  return raw
    .replace(/[*_#`~]+/g, ' ')
    .replace(/\[(?:\d+|_+|\.{2,}|\s+)\]/g, ' ')
    .replace(/_{2,}/g, ' ')
    // Spelled-out surnames/words like H-A-W-T-H-O-R-N-E -> H, A, W, T, H, O, R, N, E
    .replace(/\b([A-Za-z])(?:-([A-Za-z])){2,}\b/g, (match) =>
      match
        .split('-')
        .map((letter) => letter.toUpperCase())
        .join(', ')
    )
    // UK Postcodes like OX14 3JP or MK42 9RT -> O X 14, 3 J P
    .replace(/\b([A-Z]{1,2})(\d{1,2}[A-Z]?)\s*(\d)([A-Z]{2})\b/g, (_match, area, district, sector, unit) => {
      const areaLetters = String(area).split('').join(' ');
      const unitLetters = String(unit).split('').join(' ');
      return `${areaLetters} ${district}, ${sector} ${unitLetters}`;
    })
    // UK phone numbers like 07700 900331 -> 0 7 7 0 0, 9 0 0, 3 3 1
    .replace(/\b(0\d{3,4})\s+(\d{3})(\d{3,4})\b/g, (_match, p1, p2, p3) => {
      const g1 = String(p1).split('').join(' ');
      const g2 = String(p2).split('').join(' ');
      const g3 = String(p3).split('').join(' ');
      return `${g1}, ${g2}, ${g3}`;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export function chunkTextIntoSafeClauses(text: string, maxLen: number = 120): string[] {
  const clean = cleanSpeechText(text);
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const rawSentences = clean.match(/[^.!?;\n]+[.!?;\n]+|[^.!?;\n]+$/g) || [clean];
  const chunks: string[] = [];
  let current = '';

  for (const s of rawSentences) {
    const trimmed = s.trim();
    if (!trimmed) continue;
    if ((current + ' ' + trimmed).trim().length <= maxLen) {
      current = current ? `${current} ${trimmed}` : trimmed;
    } else {
      if (current) chunks.push(current);
      if (trimmed.length > maxLen) {
        const words = trimmed.split(/\s+/);
        let sub = '';
        for (const w of words) {
          if ((sub + ' ' + w).trim().length <= maxLen) {
            sub = sub ? `${sub} ${w}` : w;
          } else {
            if (sub) chunks.push(sub);
            sub = w;
          }
        }
        if (sub) chunks.push(sub);
        current = '';
      } else {
        current = trimmed;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function getPreferredExamVoiceGender(): 'male' | 'female' {
  return getPreferredVoiceGender();
}

export function setPreferredExamVoiceGender(gender: 'male' | 'female'): void {
  setConfigVoiceGender(gender);
}

export interface DialogueLine {
  speakerId?: string;
  speakerName?: string;
  speaker?: string;
  gender?: 'male' | 'female';
  accent?: string;
  text: string;
  pauseAfterMs?: number;
  deliveryProfile?: SpeechDeliveryProfileId;
}

export interface AudioVoiceTelemetry {
  actualVoice?: string;
  provider?: string;
  fallbackStatus?: string;
  characterName?: string;
  characterAccent?: string;
  isConfirmed: boolean;
  requestedVoice?: string;
  isCached?: boolean;
  /** VOICE WAVE2 truth fields from response headers / device selection. */
  providerOrder?: string;
  voiceDisclosure?: string;
  accentApproximation?: string;
  stylePromptStatus?: string;
  pitchShiftDisclosure?: string;
  genderVerified?: boolean;
}

export interface CachedAudioEntry {
  audioSrc: string;
  telemetry: AudioVoiceTelemetry;
  voiceLabel: string;
  timestamp: number;
  /** Non-primary/degraded audio: short in-memory TTL, never canonical. */
  degraded?: boolean;
  nonPrimary?: boolean;
}

export type { PlaybackOwner };

export function formatVoiceIdentifier(rawVoice: string): string {
  if (!rawVoice) return 'Unknown';
  if (rawVoice.includes(',')) {
    return rawVoice
      .split(',')
      .map((v) => formatVoiceIdentifier(v.trim()))
      .filter(Boolean)
      .join(', ');
  }
  // Gemini Neural TTS: e.g. "gemini-3.8-flash-lite-tts:Charon:arthur_rp_baritone" or "gemini-neural-tts:Charon"
  if (rawVoice.includes('gemini')) {
    const parts = rawVoice.split(':');
    const voiceName = parts[1] || parts[0];
    return `Gemini ${voiceName}`;
  }
  // Polly: e.g. "polly:Brian"
  if (rawVoice.startsWith('polly:')) {
    return `Polly ${rawVoice.split(':')[1] || ''}`;
  }
  // UK Neural / TikTok: e.g. "uk-neural:en_uk_003:..."
  if (rawVoice.startsWith('uk-neural:')) {
    const parts = rawVoice.split(':');
    return `UK Neural (${parts[1] || 'en_uk'})`;
  }
  // Translate TTS: e.g. "translate-tts:en-GB:..."
  if (rawVoice.startsWith('translate-tts')) {
    return 'Fallback Standard TTS';
  }
  // Edge neural: e.g. "en-GB-RyanNeural"
  return rawVoice;
}

export function formatAudioVoiceLabel(
  telemetry?: AudioVoiceTelemetry | null,
  requestedAccent: string = 'British English'
): string {
  // Plain-language disclosure only (Phase A5): never show raw voice IDs,
  // provider names or model names to students.
  void requestedAccent;
  const base = 'Practice audio uses computer voices, not real exam recordings.';
  if (!telemetry || !telemetry.isConfirmed || !telemetry.actualVoice) {
    return base;
  }
  const { actualVoice, provider } = telemetry;
  const fallbackStatus = normalizeVoiceFallbackStatus(provider, telemetry.fallbackStatus);
  if (
    fallbackStatus === 'degraded-translate-fallback' ||
    provider === 'translate-tts-fallback' ||
    actualVoice.startsWith('translate-tts')
  ) {
    return telemetry.pitchShiftDisclosure
      ? 'Practice audio uses a degraded fallback computer voice (pitch-shifted), not real exam recordings.'
      : 'Practice audio uses a degraded fallback computer voice, not real exam recordings.';
  }
  if (provider === 'gemini-neural-tts') {
    // Primary studio voice. Only elder personas share a Gemini base voice.
    // Say "studio" explicitly: the generic base label is also the
    // unconfirmed label, and classifiers must not read it as studio.
    return fallbackStatus === 'gemini-shared-elder-voice'
      ? 'Practice audio uses a computer elder persona sharing a studio voice, not real exam recordings.'
      : 'Practice audio uses studio computer voices, not real exam recordings.';
  }
  if (fallbackStatus === 'sibling-neural-fallback') {
    return 'Practice audio uses a shared fallback computer voice (accent may be approximate), not real exam recordings.';
  }
  if (fallbackStatus === 'vocal-tract-studio-fallback' || provider === 'neural-vocal-tract-studio') {
    return 'Practice audio uses a fallback computer voice, not real exam recordings.';
  }
  if (
    provider === 'edge-neural' ||
    String(provider || '').startsWith('edge') ||
    fallbackStatus === 'edge-fallback'
  ) {
    return telemetry.accentApproximation
      ? 'Practice audio uses a fallback computer voice (accent approximation), not real exam recordings.'
      : 'Practice audio uses a fallback computer voice, not real exam recordings.';
  }
  if (provider === 'browser-speech-synthesis' || actualVoice.startsWith('browser-')) {
    return 'Practice audio uses computer voices (browser voice), not real exam recordings.';
  }
  return base;
}

export interface AudioPlaybackState {
  isPlaying: boolean;
  isPaused: boolean;
  isLoading: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  volume: number;
  currentSpeakerId: string;
  currentSpeakerName?: string;
  currentAccent?: string;
  activeSynthesisProvider?: 'cloud-neural' | 'browser-speech-synthesis';
  activeVoiceId?: string;
  activeVoiceLabel?: string;
  voiceTelemetry?: AudioVoiceTelemetry;
  error: string | null;
  activeText: string;
  isAmbienceEnabled: boolean;
  isInterLinePause?: boolean;
  pauseRemainingSec?: number;
}

export interface SpeakOptions {
  /** Arbiter owner; inferred (barnaby/examiner/practice) when omitted. */
  owner?: PlaybackOwner;
  speakerId?: string;
  speakerName?: string;
  speaker?: string;
  accent?: string;
  rate?: number;
  pitch?: number;
  gender?: 'male' | 'female';
  examId?: string;
  recordingId?: string;
  contentVersion?: string;
  deliveryProfile?: SpeechDeliveryProfileId;
  /** Honest label for file playback (official/library recording). */
  voiceLabel?: string;
  /** Play Line inside a section player: keep the section's
   *  duration/currentTime on display during and after the line, so
   *  the scrubber never jumps to the line's length and back. */
  preserveDisplayState?: boolean;
  /** Bound the studio-synthesis wait before the labelled device
   *  fallback starts (partner Hear passes a short bound). */
  synthesisDeadlineMs?: number;
  /** Edge-primary fast path (partner Hear/reply, voice preview). */
  providerHint?: 'edge-primary';
  /**
   * Prime device speechSynthesis synchronously on the tap that
   * started this playback (partner Hear/reply, studio preview,
   * Play Line, Listen to Prompt). Chrome/Android can refuse or
   * swallow a first utterance queued seconds later, after the
   * studio-synthesis wait has outlived the user gesture — the
   * labelled device fallback then "instant-fails" on every retry.
   * Never set for CD exam playback.
   */
  primeDeviceVoice?: boolean;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (err: any) => void;
}

export interface DialoguePlaybackOptions {
  /** Arbiter owner; dialogue defaults to exam-locked playback. */
  owner?: PlaybackOwner;
  testId?: string;
  examId?: string;
  recordingId?: string;
  contentVersion?: string;
  rate?: number;
  accent?: string;
  deliveryProfile?: SpeechDeliveryProfileId;
  onStart?: () => void;
  onLineStart?: (index: number, line: DialogueLine) => void;
  onLineSkipped?: (index: number, line: DialogueLine, error: any) => void;
  onLineRetry?: (index: number, line: DialogueLine, attempt: number, error: any) => void;
  onComplete?: () => void;
  onEnd?: () => void;
  onError?: (err: any) => void;
  requireAllLinesComplete?: boolean;
  startIndex?: number;
  initialElapsed?: number;
  /** Seconds into the start line (seek landing inside a line). */
  startOffsetSec?: number;
  /** Seek while paused: load at the target, stay paused. */
  startPaused?: boolean;
  /** Seek restart while playing: keep the Playing state (never flip
   *  to Loading/Ready) while the target line is prepared. */
  seekRestart?: boolean;
  /** Bound each line's studio-synthesis wait before the labelled
   *  device voice starts (practice fallback passes a short bound). */
  synthesisDeadlineMs?: number;
  /** Play Line long-line path: keep the section duration/clock on
   *  display instead of the line playlist's own timeline. */
  preserveDisplayState?: boolean;
  /** Prime device speechSynthesis on the starting tap (practice
   *  surfaces only; never CD exam playback). */
  primeDeviceVoice?: boolean;
}

type StateListener = (state: AudioPlaybackState) => void;

class AudioService {
  private audioCtx: AudioContext | null = null;
  private sharedAudio: HTMLAudioElement | null = null;
  private ambienceGain: GainNode | null = null;
  private ambienceSource: AudioBufferSourceNode | null = null;
  private activePlayPromise: Promise<void> | null = null;
  private activePlaybackResolver: (() => void) | null = null;
  private dialoguePauseTimer: ReturnType<typeof setTimeout> | null = null;
  private dialoguePauseResolver: (() => void) | null = null;
  private loadTimeoutMs = 25000;
  private audioUnlocked = false;
  /** Last speechSynthesis.cancel() time: Chrome swallows an utterance
   *  queued in the same tick right after a cancel, so the device
   *  fallback waits out a short guard window before speaking. */
  private lastSpeechCancelAt = 0;
  /** Last successful primeSpeechSynthesis() (silent utterance on tap). */
  private speechPrimedAt = 0;
  /** Arbiter lease for the current generation; null when silent. */
  private playbackLease: PlaybackLease | null = null;
  private currentOwner: PlaybackOwner | null = null;
  /** Aborts in-flight synthesis when playback is stopped/preempted. */
  private synthesisAbort: AbortController | null = null;
  /** Pause pressed while synthesis/loading: do not start until resume. */
  private pausedDuringLoad = false;
  private fetchImplForTesting: typeof fetch | null = null;
  /** Set on dialogue 401: remaining lines use device voice, no re-POST. */
  private dialogueAuthRequired = false;
  /** Cancels a pending listening-session preflight when playback stops/changes. */
  private authorizedStartToken = 0;
  /** File play requested while paused during session preflight; resume() starts it. */
  private pendingAuthorizedPlay: { url: string; options?: SpeakOptions } | null = null;
  private dialogueReauthCancelled = false;
  private dialogueActiveGeneration = -1;
  /** What the shared element is playing: a file (pace via element
   *  playbackRate) or server-calibrated synthesis (pace baked into
   *  the request at `synthesisBaseRate`). A live speed change applies
   *  on the element either way: directly for a file, and relative
   *  (new/base) for synthesis so it neither reloads nor
   *  double-compounds. */
  private elementRateMode: 'file' | 'synthesis' = 'synthesis';
  /** Rate baked into the synthesis audio currently on the element. */
  private synthesisBaseRate = 1.0;
  /**
   * Seek-while-playing hold: browsers can fire pause/metadata events
   * and report a paused element while a seek buffers, which flipped
   * the player to Ready/Paused while the clock kept advancing. While
   * the hold is active (and the user has not paused) transport state
   * stays Playing until the clock advances past the target.
   */
  private seekHold: { targetSec: number; untilMs: number } | null = null;
  /**
   * Position chosen by a seek while paused (audit 6.6: Resume after
   * pause+seek reset to 00:00 'Ready' and lost the position). The
   * element can drop/reset its clock while paused (abort, range
   * reload, metadata arriving late); resume and the first advancing
   * timeupdate re-apply this target instead of publishing 00:00.
   * Cleared once the clock reaches it, on stop, or on a fresh play.
   */
  private pausedSeekTarget: { targetSec: number; untilMs: number } | null = null;
  /** Authorized file currently owning the element (for Play Line resume). */
  private currentAuthorizedFile: { url: string; options?: SpeakOptions } | null = null;
  /**
   * Section playback displaced by a Play Line replay: resume()
   * restarts it at the captured position instead of playing the
   * finished line blob (or doing nothing).
   */
  private pendingSectionResume:
    | { kind: 'file'; url: string; options?: SpeakOptions; positionSec: number }
    | {
        kind: 'dialogue';
        lines: DialogueLine[];
        options: DialoguePlaybackOptions | null;
        index: number;
        elapsedSec: number;
      }
    | null = null;

  private state: AudioPlaybackState = {
    isPlaying: false,
    isPaused: false,
    isLoading: false,
    currentTime: 0,
    duration: 0,
    playbackRate: getPreferredSpeakingRate(),
    volume: 1.0,
    currentSpeakerId: 'speaker_04',
    error: null,
    activeText: '',
    isAmbienceEnabled: false,
    isInterLinePause: false,
    pauseRemainingSec: 0
  };

  private listeners: Set<StateListener> = new Set();
  private timeUpdateInterval: any = null;
  private isDialogueCancelled = false;
  private playbackGeneration = 0;
  private lastDispatchedExaminerSpeaking = false;

  // Barnaby live lip-sync acoustic RMS monitor (detached from sharedAudio output graph)
  private barnabyRmsRaf = 0;
  private barnabyRmsActive = false;
  private barnabyEnvelope: DecodedAudioRmsEnvelope | null = null;
  private barnabySynthesisBoundaryTs = 0;
  private barnabySynthesisWindowMs = 0;
  private barnabySynthesisBoost = 0;

  // Playlist tracking for seekable multi-line Listening tests
  private currentPlaylist: DialogueLine[] = [];
  private currentPlaylistOptions: DialoguePlaybackOptions | null = null;
  private playlistDurations: number[] = [];
  /** Real per-line durations measured from metadata, kept across
   *  seek-restarts of the same lines array (re-estimating on every
   *  seek made the total duration jump and the seek target drift). */
  private measuredLineDurations = new WeakMap<DialogueLine[], number[]>();
  /** Seek requested before metadata/duration was known; applied as
   *  soon as the element reports a finite duration. */
  private pendingSeekSec: number | null = null;
  private playlistIndex = 0;
  private lineStartElapsed = 0;
  private skippedDialogueTurns: Array<{
    lineIndex: number;
    speaker: string;
    speakerId: string;
    text: string;
    error: any;
  }> = [];

  public getSkippedDialogueTurns(): Array<{
    lineIndex: number;
    speaker: string;
    speakerId: string;
    text: string;
    error: any;
  }> {
    return [...this.skippedDialogueTurns];
  }

  private audioResponseCache = new Map<string, CachedAudioEntry>();
  private inflightSynthesis = new Map<
    string,
    Promise<{ audioSrc: string; telemetry: AudioVoiceTelemetry; voiceLabel: string; authRequired?: boolean; error?: unknown }>
  >();

  /** Test hook: inject a fetch implementation for POST /api/tts. */
  public setFetchForTesting(fetchImpl: typeof fetch | null): void {
    this.fetchImplForTesting = fetchImpl;
  }

  public getCachedAudio(cacheKey: string): CachedAudioEntry | undefined {
    const entry = this.audioResponseCache.get(cacheKey);
    if (!entry) return undefined;
    if (!isTtsCacheEntryFresh(entry.timestamp, Boolean(entry.degraded || entry.nonPrimary))) {
      this.evictCachedAudio(cacheKey);
      return undefined;
    }
    return entry;
  }

  private evictCachedAudio(cacheKey: string): void {
    const entry = this.audioResponseCache.get(cacheKey);
    if (entry?.audioSrc.startsWith('blob:') && typeof URL !== 'undefined' && URL.revokeObjectURL) {
      try { URL.revokeObjectURL(entry.audioSrc); } catch {}
    }
    this.audioResponseCache.delete(cacheKey);
  }

  public clearAudioCache(): void {
    for (const key of Array.from(this.audioResponseCache.keys())) {
      this.evictCachedAudio(key);
    }
    this.audioResponseCache.clear();
  }

  public getActiveVoiceLabel(): string {
    return (
      this.state.activeVoiceLabel ||
      formatAudioVoiceLabel(this.state.voiceTelemetry, this.state.currentAccent || 'British English')
    );
  }

  public getActiveOwner(): PlaybackOwner | null {
    return this.currentOwner;
  }

  /**
   * Label/state for device-voice playback owned outside this service
   * (vocab/idiom pronunciation), so UI never claims a studio/British
   * voice for browser speech synthesis.
   */
  public noteDeviceVoicePlayback(label: string, activeText: string, isPlaying: boolean): void {
    this.updateState({
      activeVoiceLabel: label,
      activeSynthesisProvider: 'browser-speech-synthesis',
      activeText,
      isPlaying,
      isLoading: false,
      isPaused: false
    });
  }

  /**
   * Synthesizes via POST (text in body, never a GET URL), extracts voice
   * telemetry from the exact response, and caches the blob in memory
   * with a TTL (non-primary audio expires in 10 minutes). On 401 the
   * sign-in prompt is surfaced once and `authRequired` is returned so
   * the caller uses the labelled device fallback — the same request is
   * never retried. Other failures return an empty audioSrc; callers
   * must not fall back to a stream URL.
   */
  public async fetchAudioWithTelemetry(
    request: TtsSynthesisRequest,
    requestedAccent: string = 'British English',
    options?: { signal?: AbortSignal; owner?: PlaybackOwner; deadlineMs?: number }
  ): Promise<{
    audioSrc: string;
    telemetry: AudioVoiceTelemetry;
    voiceLabel: string;
    authRequired?: boolean;
    reauthCancelled?: boolean;
    error?: unknown;
  }> {
    const cacheKey = buildTtsCacheKey(request);
    const cached = this.getCachedAudio(cacheKey);
    if (cached) {
      return {
        audioSrc: cached.audioSrc,
        telemetry: { ...cached.telemetry, isCached: true },
        voiceLabel: cached.voiceLabel
      };
    }
    // Cached studio audio path: a primary clip already in the offline
    // Cache Storage (offline pack) plays instantly instead of a fresh
    // synthesis round-trip. Read-only here — non-primary audio is
    // never persisted, and isReadableCachedAudioClip enforces the
    // primary stamp + TTL + readable bytes.
    const persisted = await this.readPersistedStudioClip(request, requestedAccent);
    if (persisted) {
      this.audioResponseCache.set(cacheKey, {
        audioSrc: persisted.audioSrc,
        telemetry: persisted.telemetry,
        voiceLabel: persisted.voiceLabel,
        timestamp: Date.now(),
        degraded: false,
        nonPrimary: false
      });
      return persisted;
    }
    const inflight = this.inflightSynthesis.get(cacheKey);
    if (inflight) {
      // Joining a lookahead/prewarm job must not inherit its unbounded
      // wait: the same deadline race applies to the shared promise.
      const joined = await this.raceSynthesisDeadline(inflight, requestedAccent, options?.deadlineMs);
      // A joined job poisoned by an earlier caller's abort (Stop /
      // preemption killed its fetch) must not instant-fail this tap:
      // start one fresh job instead of returning the stale abort.
      if (
        !joined.audioSrc &&
        !options?.signal?.aborted &&
        (joined.error as any)?.name === 'AbortError'
      ) {
        if (this.inflightSynthesis.get(cacheKey) === inflight) {
          this.inflightSynthesis.delete(cacheKey);
        }
        return this.fetchAudioWithTelemetry(request, requestedAccent, options);
      }
      return joined;
    }

    const job = (async () => {
      try {
        const origin =
          typeof window !== 'undefined' && window.location?.origin
            ? window.location.origin
            : typeof process !== 'undefined' && process.env?.TEST_SERVER_URL
              ? process.env.TEST_SERVER_URL
              : undefined;
        if (!origin && !this.fetchImplForTesting) {
          return {
            audioSrc: '',
            telemetry: { isConfirmed: false, requestedVoice: requestedAccent },
            voiceLabel: formatAudioVoiceLabel(null, requestedAccent),
            error: new Error('Audio synthesis origin unavailable')
          };
        }
        const result = await fetchTtsAudio(request, {
          // Deadline callers (partner Hear/reply, preview, Play Line,
          // prompt) detach from the caller's abort signal: Stop /
          // preemption must not kill the background job, or the clip
          // never caches and Retry starts cold against the same slow
          // synthesis (audit 6.6 retry instant-fail). The caller still
          // abandons via its deadline race + generation checks; the
          // job is bounded by deadline+4s and deduped by cache key.
          signal: options?.deadlineMs ? undefined : options?.signal,
          fetchImpl: this.fetchImplForTesting || undefined,
          origin,
          // A caller deadline also caps the underlying fetch + its one
          // transient retry, so the background job cannot stack
          // 12-60s timeouts behind the labelled device fallback. +4s
          // lets the retry join the server's in-flight synthesis and
          // cache for the next tap.
          timeoutMs: options?.deadlineMs ? options.deadlineMs + 4000 : undefined
        });
        const h = result.headers;
        const telemetry: AudioVoiceTelemetry = {
          actualVoice: result.actualVoice,
          provider: result.provider,
          fallbackStatus: result.fallbackStatus,
          characterName: h.get('x-character-name') || undefined,
          characterAccent: h.get('x-character-accent') || requestedAccent,
          isConfirmed: Boolean(result.actualVoice),
          requestedVoice: requestedAccent,
          isCached: false,
          providerOrder: h.get('x-voice-provider-order') || undefined,
          voiceDisclosure: h.get('x-voice-disclosure') || undefined,
          accentApproximation: h.get('x-accent-approximation') || undefined,
          stylePromptStatus: h.get('x-style-prompt-status') || undefined,
          pitchShiftDisclosure: h.get('x-pitch-shift-disclosure') || undefined
        };
        const voiceLabel = formatAudioVoiceLabel(telemetry, requestedAccent);
        // Non-primary audio is labelled AND surfaced (deduped toast
        // event): fallback must never pass as the studio persona.
        if (result.nonPrimary) notifyVoiceFallbackOnce(result.provider, voiceLabel);
        const audioSrc =
          typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
            ? URL.createObjectURL(result.blob)
            : '';
        if (!audioSrc) {
          return { audioSrc: '', telemetry, voiceLabel, error: new Error('Blob URLs unavailable') };
        }
        if (this.audioResponseCache.size > 200) {
          const oldestKey = this.audioResponseCache.keys().next().value;
          if (oldestKey) this.evictCachedAudio(oldestKey);
        }
        this.audioResponseCache.set(cacheKey, {
          audioSrc,
          telemetry,
          voiceLabel,
          timestamp: Date.now(),
          degraded: result.degraded || isDegradedTtsTelemetry(telemetry),
          nonPrimary: result.nonPrimary
        });
        return { audioSrc, telemetry, voiceLabel };
      } catch (err) {
        if (isTtsAuthRequiredError(err)) {
          promptSignInForTts(options?.owner || this.currentOwner || 'practice');
          return {
            audioSrc: '',
            telemetry: {
              isConfirmed: false,
              requestedVoice: requestedAccent,
              fallbackStatus: 'auth-required'
            },
            voiceLabel:
              isLocallySignedInForStudio() ? 'Studio voice reconnecting — using your device voice for now.' : 'Studio voices need a signed-in session — using your device voice for now.',
            authRequired: true,
            reauthCancelled: Boolean((err as any)?.reauthCancelled),
            error: err
          };
        }
        return {
          audioSrc: '',
          telemetry: { isConfirmed: false, requestedVoice: requestedAccent },
          voiceLabel: formatAudioVoiceLabel(null, requestedAccent),
          error: err
        };
      }
    })();

    this.inflightSynthesis.set(cacheKey, job);
    // The inflight entry lives until the JOB settles, not until one
    // caller's deadline race loses: deleting it at the deadline made
    // Retry start a second cold synthesis (or join an aborted one)
    // instead of reusing the clip the first tap was already fetching.
    void job.finally(() => {
      if (this.inflightSynthesis.get(cacheKey) === job) {
        this.inflightSynthesis.delete(cacheKey);
      }
    });
    return this.raceSynthesisDeadline(job, requestedAccent, options?.deadlineMs);
  }

  /**
   * Bounded studio wait (reaudit 6.6 silent-Ready): the TTS client
   * timeout (12-60s) plus its transient retry stacked to ~40s+
   * before any fallback could start. Race the job against the
   * caller's deadline and hand over to the labelled device voice;
   * the underlying job keeps running and caches its blob, so a
   * retry/next line can still land on studio audio.
   */
  private async raceSynthesisDeadline(
    job: Promise<{
      audioSrc: string;
      telemetry: AudioVoiceTelemetry;
      voiceLabel: string;
      authRequired?: boolean;
      reauthCancelled?: boolean;
      error?: unknown;
    }>,
    requestedAccent: string,
    deadlineMs?: number
  ): Promise<{
    audioSrc: string;
    telemetry: AudioVoiceTelemetry;
    voiceLabel: string;
    authRequired?: boolean;
    reauthCancelled?: boolean;
    error?: unknown;
  }> {
    if (!deadlineMs || deadlineMs <= 0) return job;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const raced = await Promise.race([
      job,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), deadlineMs);
      })
    ]);
    if (timer) clearTimeout(timer);
    if (raced !== null) return raced;
    return {
      audioSrc: '',
      telemetry: { isConfirmed: false, requestedVoice: requestedAccent },
      voiceLabel: formatAudioVoiceLabel(null, requestedAccent),
      error: new Error(
        `Studio voice did not respond within ${Math.round(deadlineMs / 1000)}s.`
      )
    };
  }

  /** Primary studio clip from offline Cache Storage, or null. */
  private async readPersistedStudioClip(
    request: TtsSynthesisRequest,
    requestedAccent: string
  ): Promise<{
    audioSrc: string;
    telemetry: AudioVoiceTelemetry;
    voiceLabel: string;
  } | null> {
    try {
      if (typeof caches === 'undefined' || typeof URL === 'undefined' ||
          typeof URL.createObjectURL !== 'function') return null;
      // Bounded: a wedged Cache Storage must never delay synthesis.
      const hit = await Promise.race([
        (async () => {
          const cache = await caches.open(OFFLINE_AUDIO_CACHE_NAME);
          return cache.match(buildTtsPersistentCacheUrl(request));
        })(),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 300))
      ]);
      if (!(await isReadableCachedAudioClip(hit))) return null;
      const blob = await hit!.clone().blob();
      const telemetry: AudioVoiceTelemetry = {
        actualVoice: hit!.headers.get('x-actual-voice') || undefined,
        provider: hit!.headers.get('x-audio-provider') || undefined,
        characterAccent: requestedAccent,
        isConfirmed: Boolean(hit!.headers.get('x-actual-voice')),
        requestedVoice: requestedAccent,
        isCached: true
      };
      return {
        audioSrc: URL.createObjectURL(blob),
        telemetry,
        voiceLabel: formatAudioVoiceLabel(telemetry, requestedAccent)
      };
    } catch {
      return null;
    }
  }

  constructor() {
    if (typeof window !== 'undefined') {
      this.ensureSharedAudioElement();

      if ('speechSynthesis' in window) {
        try {
          window.speechSynthesis.getVoices();
        } catch {}
      }

      const unlockHandler = () => {
        this.unlockAudio();
      };
      window.addEventListener('pointerdown', unlockHandler, { once: true, passive: true });
      window.addEventListener('touchstart', unlockHandler, { once: true, passive: true });
      window.addEventListener('keydown', unlockHandler, { once: true, passive: true });
    }
  }

  /**
   * Test hook for injecting a mock or instrumented HTMLAudioElement in automated tests
   */
  public setAudioElementForTesting(el: HTMLAudioElement | null): void {
    this.sharedAudio = el;
    this.audioUnlocked = Boolean(el);
  }

  /**
   * Test hook for configuring startup load watchdog timeout in automated tests
   */
  public setLoadTimeoutForTesting(timeoutMs: number): void {
    this.loadTimeoutMs = Math.max(20, timeoutMs);
  }

  private detachAudioHandlers(audio: HTMLAudioElement | null): void {
    if (!audio) return;
    try {
      audio.onended = null;
      audio.onerror = null;
      audio.ontimeupdate = null;
      audio.onloadedmetadata = null;
      audio.ondurationchange = null;
      audio.onplay = null;
      audio.onpause = null;
      audio.onabort = null;
    } catch {}
  }

  private clearActivePlaybackResolver(): void {
    if (this.activePlaybackResolver) {
      const resolve = this.activePlaybackResolver;
      this.activePlaybackResolver = null;
      resolve();
    }
  }

  private clearDialoguePauseTimer(): void {
    if (this.dialoguePauseTimer) {
      clearTimeout(this.dialoguePauseTimer);
      this.dialoguePauseTimer = null;
    }
    if (this.state.isInterLinePause) {
      this.updateState({ isInterLinePause: false, pauseRemainingSec: 0 });
    }
    if (this.dialoguePauseResolver) {
      const resolve = this.dialoguePauseResolver;
      this.dialoguePauseResolver = null;
      resolve();
    }
  }

  private waitForInterLinePause(
    pauseMs: number,
    myGen: number,
    onPauseTick?: (elapsedPauseSec: number) => void
  ): Promise<void> {
    if (pauseMs <= 0 || this.isDialogueCancelled || this.playbackGeneration !== myGen) {
      return Promise.resolve();
    }
    this.clearDialoguePauseTimer();
    const isSignificantPause = pauseMs >= 1000;
    if (isSignificantPause) {
      this.updateState({
        isInterLinePause: true,
        pauseRemainingSec: Math.ceil(pauseMs / 1000)
      });
    }

    return new Promise<void>((resolve) => {
      this.dialoguePauseResolver = () => {
        if (isSignificantPause) {
          this.updateState({ isInterLinePause: false, pauseRemainingSec: 0 });
        }
        resolve();
      };
      let accumulatedMs = 0;
      const stepMs = Math.max(10, Math.min(100, pauseMs));

      const tick = () => {
        if (this.isDialogueCancelled || this.playbackGeneration !== myGen) {
          this.dialoguePauseTimer = null;
          this.dialoguePauseResolver = null;
          if (isSignificantPause) {
            this.updateState({ isInterLinePause: false, pauseRemainingSec: 0 });
          }
          resolve();
          return;
        }
        if (!this.state.isPaused) {
          accumulatedMs += stepMs;
          const remainingSec = Math.max(0, Math.ceil((pauseMs - accumulatedMs) / 1000));
          if (isSignificantPause) {
            this.updateState({
              isInterLinePause: true,
              pauseRemainingSec: remainingSec
            });
          }
          onPauseTick?.(Math.min(pauseMs, accumulatedMs) / 1000);
        }
        if (accumulatedMs >= pauseMs) {
          this.dialoguePauseTimer = null;
          this.dialoguePauseResolver = null;
          if (isSignificantPause) {
            this.updateState({ isInterLinePause: false, pauseRemainingSec: 0 });
          }
          resolve();
          return;
        }
        this.dialoguePauseTimer = setTimeout(tick, stepMs);
      };

      this.dialoguePauseTimer = setTimeout(tick, stepMs);
    });
  }

  private ensureSharedAudioElement(): HTMLAudioElement | null {
    if (this.sharedAudio) {
      if (this.sharedAudio.muted) {
        this.sharedAudio.muted = false;
      }
      // Respect mute exactly: volume 0 is a choice, not "unset".
      this.sharedAudio.volume = Math.max(0, Math.min(1, this.state.volume));
      return this.sharedAudio;
    }
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    const el = new Audio();
    el.preload = 'auto';
    el.muted = false;
    el.defaultPlaybackRate = 1.0;
    el.playbackRate = 1.0;
    el.volume = Math.max(0, Math.min(1, this.state.volume));
    (el as any).playsInline = true;
    el.setAttribute('playsinline', 'true');
    el.setAttribute('webkit-playsinline', 'true');
    this.sharedAudio = el;
    return this.sharedAudio;
  }

  /**
   * Synchronously unlocks Web Audio API and primes HTML5 Audio on user gesture
   */
  public unlockAudio(): void {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        if (!this.audioCtx) {
          this.audioCtx = new AudioContextClass();
        }
        if (this.audioCtx.state === 'suspended') {
          this.audioCtx.resume().catch(() => {});
        }
      }
      const el = this.ensureSharedAudioElement();
      if (
        el &&
        !this.audioUnlocked &&
        !this.state.isPlaying &&
        el.paused &&
        !el.src &&
        typeof el.play === 'function'
      ) {
        this.audioUnlocked = true;
        const silentWav =
          'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
        el.src = silentWav;
        const p = el.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            if (el.src === silentWav) {
              try {
                el.pause();
                el.currentTime = 0;
                if (typeof el.removeAttribute === 'function') {
                  el.removeAttribute('src');
                } else {
                  el.src = '';
                }
              } catch {}
            }
          }).catch(() => {});
        }
      }
    } catch {}
  }

  /** Cancel device speech, stamping the time for the cancel→speak guard. */
  private cancelSpeechSynthesis(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    this.lastSpeechCancelAt = Date.now();
    try { window.speechSynthesis.cancel(); } catch {}
  }

  /**
   * Prime speechSynthesis inside the tap handler: load the voice
   * list, resume a paused engine, and speak one silent utterance so
   * the browser registers user activation for device speech. Without
   * this, a fallback utterance queued after an 8s studio wait can be
   * refused ('not-allowed') or swallowed — every Retry then fails
   * instantly the same way (audit 6.6 Clara Hear/reply, studio
   * preview "could not stream", Play Line silent error). No-op while
   * real speech is already speaking/pending, so priming can never
   * talk over a line. Returns true when a prime was queued.
   */
  public primeSpeechSynthesis(): boolean {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    try {
      const synth = window.speechSynthesis;
      try { synth.getVoices(); } catch {}
      if (synth.paused) { try { synth.resume(); } catch {} }
      if (synth.speaking || synth.pending) return false;
      if (typeof SpeechSynthesisUtterance === 'undefined') return false;
      const prime = new SpeechSynthesisUtterance(' ');
      prime.volume = 0;
      prime.rate = 1;
      synth.speak(prime);
      this.speechPrimedAt = Date.now();
      return true;
    } catch {
      return false;
    }
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener({ ...this.state });
    return () => {
      this.listeners.delete(listener);
    };
  }

  private updateState(partial: Partial<AudioPlaybackState>) {
    this.state = { ...this.state, ...partial };
    const snapshot = { ...this.state };
    const isActivelySpeaking = Boolean(
      snapshot.isPlaying && !snapshot.isPaused && !snapshot.isLoading
    );
    if (
      typeof window !== 'undefined' &&
      isActivelySpeaking !== this.lastDispatchedExaminerSpeaking
    ) {
      this.lastDispatchedExaminerSpeaking = isActivelySpeaking;
      window.dispatchEvent(
        new CustomEvent('bandsprint_examiner_speaking', {
          detail: {
            speaking: isActivelySpeaking,
            source: 'audio_service',
            speakerId: snapshot.currentSpeakerId,
            text: snapshot.activeText,
          },
        })
      );
    }
    this.listeners.forEach((l) => {
      try {
        l(snapshot);
      } catch {}
    });
  }

  public getState(): AudioPlaybackState {
    return { ...this.state };
  }

  /** Re-apply a paused-seek target the element lost; true if it had. */
  private reapplyPausedSeekTarget(audio: HTMLAudioElement): boolean {
    const hold = this.pausedSeekTarget;
    if (!hold) return false;
    if (Date.now() > hold.untilMs || hold.targetSec <= 0.25) {
      this.pausedSeekTarget = null;
      return false;
    }
    const nowSec = audio.currentTime || 0;
    if (nowSec >= hold.targetSec - 0.5) {
      this.pausedSeekTarget = null;
      return false;
    }
    if (nowSec < hold.targetSec - 2) {
      try { audio.currentTime = hold.targetSec; } catch {}
      return true;
    }
    return false;
  }

  /** True while a seek-while-playing must keep the Playing state. */
  private seekHoldActive(): boolean {
    if (!this.seekHold) return false;
    if (Date.now() > this.seekHold.untilMs) {
      this.seekHold = null;
      return false;
    }
    return !this.state.isPaused && !this.pausedDuringLoad;
  }

  /**
   * Element playbackRate for a requested pace: direct for file
   * playback; relative to the rate already baked into synthesis
   * audio, so a mid-line speed change is audible immediately
   * without re-synthesizing or double-compounding.
   */
  private liveElementRate(requestedRate: number): number {
    const clamped = clampSpeakingRate(requestedRate);
    if (this.elementRateMode === 'file') return clamped;
    const base = this.synthesisBaseRate > 0 ? this.synthesisBaseRate : 1.0;
    return Math.max(0.5, Math.min(2.0, clamped / base));
  }

  public toggleAmbience(enable?: boolean): boolean {
    const next = enable !== undefined ? enable : !this.state.isAmbienceEnabled;
    this.updateState({ isAmbienceEnabled: next });
    if (next && this.state.isPlaying) {
      this.startRoomTone();
    } else {
      this.stopRoomTone();
    }
    return next;
  }

  private startRoomTone() {
    if (!this.state.isAmbienceEnabled) return;
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!this.audioCtx && AudioContextClass) {
        this.audioCtx = new AudioContextClass();
      }
      if (!this.audioCtx) return;
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      this.stopRoomTone();

      const ctx = this.audioCtx;
      const bufferSize = ctx.sampleRate * 3;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      let lastOut = 0.0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        output[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = output[i];
        output[i] *= 0.012;
      }

      const whiteNoise = ctx.createBufferSource();
      whiteNoise.buffer = noiseBuffer;
      whiteNoise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 380;
      filter.Q.value = 0.7;

      const gain = ctx.createGain();
      gain.gain.value = 0.06 * this.state.volume;

      whiteNoise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      whiteNoise.start(0);

      this.ambienceSource = whiteNoise;
      this.ambienceGain = gain;
    } catch {}
  }

  private stopRoomTone() {
    if (this.ambienceSource) {
      try {
        this.ambienceSource.stop();
        this.ambienceSource.disconnect();
      } catch {}
      this.ambienceSource = null;
    }
    if (this.ambienceGain) {
      try {
        this.ambienceGain.disconnect();
      } catch {}
      this.ambienceGain = null;
    }
  }

  public playExamBell(): void {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!this.audioCtx && AudioContextClass) {
        this.audioCtx = new AudioContextClass();
      }
      if (!this.audioCtx) return;
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }

      const ctx = this.audioCtx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.14);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.08 * this.state.volume, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.46);
    } catch {}
  }

  /**
   * Builds the POST synthesis request for an utterance. Text travels in
   * the request body via ttsClient — never in a GET URL. Recording
   * identity, exam ID, content version and voice configuration keep
   * cache isolation strict.
   */
  public buildTtsRequest(
    text: string,
    speakerId: string = 'speaker_04',
    genderOverride?: 'male' | 'female',
    speed: number = 1.0,
    meta?: {
      examId?: string;
      recordingId?: string;
      contentVersion?: string;
      accent?: string;
      deliveryProfile?: SpeechDeliveryProfileId;
      providerHint?: 'edge-primary';
    }
  ): TtsSynthesisRequest {
    const clean = cleanSpeechText(text);
    const spDef = IELTS_SPEAKERS[speakerId];
    // Barnaby's persona gender is locked male on every path, including
    // the signed-out device fallback; a stray gender override must not
    // flip him. Other speakers follow the explicit/preferred gender.
    const isBarnaby = isBarnabyCompanionVoice(speakerId) || meta?.deliveryProfile === 'barnaby_companion';
    const resolvedGender = isBarnaby
      ? BARNABY_VOICE_PROFILE.gender
      : genderOverride || spDef?.gender || getPreferredVoiceGender();
    const defaultVersion = isBarnaby ? 'barnaby_v2_mentor' : 'v24';
    let accent = meta?.accent;
    if (!accent && spDef?.accent) {
      const lower = spDef.accent.toLowerCase();
      if (lower.includes('australian')) accent = 'australian';
      else if (lower.includes('canadian')) accent = 'canadian';
      else if (lower.includes('american')) accent = 'american';
      else if (lower.includes('new zealand')) accent = 'new zealand';
      else if (lower.includes('irish')) accent = 'irish';
      else if (lower.includes('commonwealth')) accent = 'commonwealth';
      else if (lower.includes('bengali') || lower.includes('bangla')) accent = 'bengali';
      else accent = 'british';
    }
    return {
      text: clean,
      speakerId,
      gender: resolvedGender,
      speed: speed || this.state.playbackRate || 1.0,
      accent: accent || 'british',
      examId: meta?.examId,
      recId: meta?.recordingId,
      contentVersion: meta?.contentVersion || defaultVersion,
      deliveryProfile: meta?.deliveryProfile || (isBarnaby ? 'barnaby_companion' : undefined),
      providerHint: meta?.providerHint
    };
  }

  /** Cache key for a request (hash only; safe to store/log). */
  public buildTtsCacheKeyFor(
    text: string,
    speakerId: string = 'speaker_04',
    genderOverride?: 'male' | 'female',
    speed: number = 1.0,
    meta?: Parameters<AudioService['buildTtsRequest']>[4]
  ): string {
    return buildTtsCacheKey(this.buildTtsRequest(text, speakerId, genderOverride, speed, meta));
  }

  /**
   * Plays an authorized/licensed external official audio recording URL directly on `sharedAudio`
   * preserving full duration, seekability, and complete playback.
   */
  public playAuthorizedAudioUrl(url: string, options?: SpeakOptions): Promise<void> {
    // A fresh section play supersedes any Play Line resume snapshot
    // and any paused-seek position from the previous track. (Resume
    // restarts go through startAuthorizedAudioUrl directly, which
    // preserves the position instead.)
    this.pendingSectionResume = null;
    this.pausedSeekTarget = null;
    this.pendingSeekSec = null;
    const owner: PlaybackOwner = options?.owner || 'exam';
    if (!this.acquireForPlayback(owner)) {
      options?.onError?.(this.playbackLockedError(owner));
      return Promise.resolve();
    }
    this.unlockAudio();
    // Listening-library MP3s are cookie-authenticated; an <audio> element
    // cannot send provider headers, so prove/mint the cookie first via
    // the unified deduped ensure (same recovery as TTS/Call — the old
    // one-shot manifest mint silently fell back to device voice when
    // the provider-token fetch or mint failed). Play is still attempted
    // when ensure fails: the cookie may work, and the element error
    // path stays the honest fallback.
    if (url.includes('/api/listening-audio/') && typeof window !== 'undefined') {
      const startToken = ++this.authorizedStartToken;
      // Loading must be visible from the click: the session ensure can
      // take seconds, and with no state change the player sat at
      // Play / 00:00 looking dead (and re-clicks raced the preflight).
      this.updateState({
        isLoading: true,
        isPlaying: true,
        isPaused: false,
        currentTime: 0,
        duration: 0,
        error: null,
        activeVoiceLabel:
          options?.voiceLabel ||
          'Practice audio uses computer voices, not real exam recordings.'
      });
      return (async () => {
        // Bounded wait over the WHOLE preflight (dynamic import +
        // ensure): a wedged chunk load or ensure must never dead-end
        // Play at 00:00. On timeout/failure playback is attempted
        // anyway — the cookie may already work, and the element error
        // path / caller's labelled fallback stay the honest arbiters.
        const preflight = await withListeningPreflightBound(async () => {
          const auth = await import('./authService');
          return auth.ensureServerSessionOnce();
        }, listeningPreflightBoundMs(this.loadTimeoutMs));
        if (preflight.completed === false) {
          console.warn(
            '[audioService] Listening preflight',
            preflight.timedOut ? 'timed out; playing anyway' : 'failed; playing anyway'
          );
        } else if (!preflight.value.ok) {
          console.warn('[audioService] Listening session ensure failed:', preflight.value.reason);
        }
        // Stopped / superseded while ensuring: never resurrect playback.
        if (this.authorizedStartToken !== startToken) {
          return;
        }
        // Paused during preflight: hold the request; resume() starts it
        // instead of the audio bursting in after the user paused.
        if (this.pausedDuringLoad || this.state.isPaused) {
          this.pendingAuthorizedPlay = { url, options };
          this.updateState({ isLoading: false, isPlaying: false, isPaused: true });
          return;
        }
        // Fast readiness check: if the server reports HTTP 202 (still generating
        // on a cold cache), fail fast so the caller starts live studio dialogue
        // instead of stalling 6s into the 10s watchdog. Only an explicit 202
        // short-circuits; warm 200 or probe failure proceeds to audio.src directly.
        if (typeof fetch === 'function') {
          try {
            const statusUrl = url.includes('?') ? `${url}&status=1` : `${url}?status=1`;
            const statusCtrl = new AbortController();
            const statusTimer = setTimeout(() => statusCtrl.abort(), 1500);
            (statusTimer as any)?.unref?.();
            const statusRes = await fetch(statusUrl, {
              credentials: 'include',
              signal: statusCtrl.signal
            }).finally(() => clearTimeout(statusTimer));
            if (this.authorizedStartToken !== startToken) {
              return;
            }
            if (statusRes.status === 202) {
              this.releasePlaybackLease();
              this.updateState({ isLoading: false, isPlaying: false, isPaused: false });
              options?.onError?.(new Error('Studio section audio is preparing; switching to live studio dialogue.'));
              return;
            }
          } catch {
            // Probe unavailable or timed out — fall through to element load directly.
          }
        }
        if (this.authorizedStartToken !== startToken) {
          return;
        }
        // Start directly, NOT via playAuthorizedAudioUrl: recursing
        // re-acquired the arbiter lease, which preempted our own
        // lease and ran stopActiveSync() mid-start (state reset to
        // idle, authorized token bumped) before the element was set.
        return this.startAuthorizedAudioUrl(url, options);
      })();
    }
    return this.startAuthorizedAudioUrl(url, options);
  }

  /** Element playback for an authorized URL; lease already acquired. */
  private startAuthorizedAudioUrl(url: string, options?: SpeakOptions): Promise<void> {
    // A seek chosen while paused / before metadata (or during the
    // session preflight) must survive this start: stopActiveSync
    // clears pendingSeekSec, which reset Resume to 00:00.
    const preservedSeekSec =
      this.pendingSeekSec !== null && this.pendingSeekSec > 0
        ? this.pendingSeekSec
        : this.pausedSeekTarget && this.pausedSeekTarget.targetSec > 0
          ? this.pausedSeekTarget.targetSec
          : null;
    const myGen = this.stopActiveSync();
    this.pendingSeekSec = preservedSeekSec;
    if (preservedSeekSec !== null) {
      this.pausedSeekTarget = {
        targetSec: preservedSeekSec,
        untilMs: Date.now() + 60_000,
      };
      this.seekHold = { targetSec: preservedSeekSec, untilMs: Date.now() + 15_000 };
    }
    this.elementRateMode = 'file';
    this.currentAuthorizedFile = { url, options };
    this.isDialogueCancelled = false;
    // Clear any prior TTS playlist so seek()/resume() operate directly on the official audio file
    this.currentPlaylist = [];
    this.currentPlaylistOptions = null;
    this.playlistDurations = [];
    this.playlistIndex = 0;

    const audio = this.ensureSharedAudioElement();
    if (!audio || !url) {
      this.releasePlaybackLease();
      options?.onError?.(new Error('Audio element or URL unavailable'));
      return Promise.resolve();
    }

    this.updateState({
      isLoading: true,
      isPlaying: true,
      isPaused: false,
      currentSpeakerId: options?.speakerId || 'speaker_04',
      activeText: 'Authorized Official Audio Recording',
      // Landing at a seek/resume position: show it, never flash 00:00.
      currentTime: preservedSeekSec ?? 0,
      // Never carry the previous track's duration/label into this one:
      // the player showed the old part's length (and a stale
      // fallback/studio label) until metadata arrived — and forever
      // when the element reported Infinity duration.
      duration: 0,
      activeVoiceLabel:
        options?.voiceLabel ||
        (url.includes('/api/listening-audio/')
          ? 'Practice audio uses computer voices, not real exam recordings.'
          : undefined),
      voiceTelemetry: undefined,
      activeVoiceId: undefined,
      error: null
    });

    return new Promise<void>((resolve) => {
      let settled = false;
      let hasFiredStart = false;
      let envelopeStarted = false;
      let loadTimer: ReturnType<typeof setTimeout> | null = null;

      const clearLoadTimer = () => {
        if (loadTimer) {
          clearTimeout(loadTimer);
          loadTimer = null;
        }
      };

      const settlePromise = () => {
        if (this.activePlaybackResolver === cancelPlayback) {
          this.activePlaybackResolver = null;
        }
        resolve();
      };

      const cancelPlayback = () => {
        if (settled) return;
        settled = true;
        clearLoadTimer();
        if (envelopeStarted) this.stopBarnabyRmsMonitor();
        settlePromise();
      };

      this.activePlaybackResolver = cancelPlayback;

      const done = () => {
        if (settled) return;
        settled = true;
        clearLoadTimer();
        if (this.playbackGeneration === myGen) {
          this.detachAudioHandlers(audio);
          this.stopTimeUpdater();
          this.stopRoomTone();
          if (envelopeStarted) this.stopBarnabyRmsMonitor();
          this.releasePlaybackLease();
          if (this.currentAuthorizedFile?.url === url) this.currentAuthorizedFile = null;
          this.seekHold = null;
          this.updateState({
            isPlaying: false,
            isPaused: false,
            isLoading: false,
            currentTime:
              this.state.duration > 0 ? this.state.duration : audio.currentTime || 0
          });
          options?.onEnd?.();
        }
        settlePromise();
      };

      const failPlayback = (err: any) => {
        if (settled) return;
        settled = true;
        clearLoadTimer();
        if (this.playbackGeneration === myGen) {
          this.detachAudioHandlers(audio);
          // Silence the element: a late buffering completion must not
          // start zombie playback after we already reported failure.
          try { audio.pause(); } catch {}
          this.stopTimeUpdater();
          this.stopRoomTone();
          if (envelopeStarted) this.stopBarnabyRmsMonitor();
          this.releasePlaybackLease();
          if (this.currentAuthorizedFile?.url === url) this.currentAuthorizedFile = null;
          this.seekHold = null;
          this.updateState({
            isPlaying: false,
            isPaused: false,
            isLoading: false,
            error: 'Licensed audio playback error'
          });
          options?.onError?.(err);
        }
        settlePromise();
      };

      // Start/stall watchdog (audioStartPolicy): studio-library URLs
      // get a generation-covering start bound — a cache-miss serve
      // synthesizes the whole section before the first byte, and the
      // old ~10s bound falsely timed that out into fallback voices.
      // Metadata or a bare `play` event is NOT
      // proof of playback — the element can sit at 00:00 buffering
      // forever after both. Only an advancing clock clears/re-arms
      // this; otherwise it fails loudly so callers can fall back /
      // offer retry instead of leaving a dead Play button at 00:00.
      let lastProgressSec = 0;
      const armAuthorizedLoadTimer = () => {
        clearLoadTimer();
        loadTimer = setTimeout(() => {
          if (settled || this.playbackGeneration !== myGen) return;
          if (this.state.isPaused || this.pausedDuringLoad || audio.paused) {
            // User-paused (or pause-during-load) is not a stall. But a
            // paused element nobody paused is exactly the stuck case:
            // only re-arm when the pause is the user's.
            if (this.state.isPaused || this.pausedDuringLoad) {
              armAuthorizedLoadTimer();
              return;
            }
          }
          const nowSec = audio.currentTime || 0;
          if (nowSec > lastProgressSec + 0.05) {
            lastProgressSec = nowSec;
            armAuthorizedLoadTimer();
            return;
          }
          failPlayback(
            new Error(
              hasFiredStart || nowSec > 0
                ? 'Audio stalled — playback stopped advancing. Please retry.'
                : 'Audio did not start in time. Please check your connection and retry.'
            )
          );
        }, authorizedWatchdogMs({
          url,
          loadTimeoutMs: this.loadTimeoutMs,
          hasProgressed: lastProgressSec > 0.25,
        }));
      };
      armAuthorizedLoadTimer();

      const applyFileMetadata = () => {
        if (this.playbackGeneration !== myGen || settled) return;
        // Metadata alone must not clear the start watchdog (see above).
        try {
          audio.muted = false;
          audio.playbackRate = Math.max(0.75, Math.min(1.5, this.state.playbackRate || 1.0));
        } catch {}
        // Streamed/blob MP3s can report Infinity/NaN duration until
        // enough is buffered; durationchange then delivers the real
        // value. Never invent one (the old fixed 180s made the
        // scrubber, captions and seek clamp all wrong).
        const dur =
          audio.duration && isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : 0;
        if (dur > 0 && this.pendingSeekSec !== null) {
          const target = Math.min(dur, this.pendingSeekSec);
          this.pendingSeekSec = null;
          try { audio.currentTime = target; } catch {}
        }
        // Real-amplitude meter: decode an RMS envelope only for short
        // files (attached clips). Long studio section MP3s are never
        // re-downloaded/decoded for a cosmetic meter — bars rest.
        if (!envelopeStarted && shouldDecodeEnvelope(dur)) {
          envelopeStarted = true;
          this.startBarnabyRmsAudioLoop(audio, url, myGen);
        }
        const userPaused = this.state.isPaused || this.pausedDuringLoad;
        const seekHold = this.seekHoldActive();
        this.updateState({
          // Still loading until the clock actually advances — but a
          // seek while playing keeps Playing, never Loading/Ready.
          isLoading: !userPaused && !seekHold && (audio.currentTime || 0) <= 0,
          isPlaying: seekHold ? true : !audio.paused,
          ...(seekHold ? { isPaused: false } : {}),
          ...(dur > 0
            ? {
                duration: stabilizeDisplayedDurationSec(
                  this.state.duration,
                  dur,
                  this.state.currentTime
                ),
              }
            : {})
        });
      };
      audio.onloadedmetadata = applyFileMetadata;
      audio.ondurationchange = applyFileMetadata;

      audio.onplay = () => {
        if (this.playbackGeneration !== myGen || settled) return;
        // `play` can fire while buffering at 00:00 — watchdog stays
        // armed until ontimeupdate shows the clock advancing.
        this.updateState({
          isLoading: (audio.currentTime || 0) <= 0,
          isPlaying: true,
          isPaused: false
        });
        if (!hasFiredStart) {
          hasFiredStart = true;
          options?.onStart?.();
        }
      };

      audio.ontimeupdate = () => {
        if (this.playbackGeneration !== myGen || settled) return;
        const nowSec = audio.currentTime || 0;
        if (nowSec > lastProgressSec + 0.05) {
          lastProgressSec = nowSec;
          armAuthorizedLoadTimer();
        }
        const dur =
          audio.duration && isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : 0;
        // An advancing clock is Playing, full stop: a transient
        // paused flag during seek buffering must not flip the
        // player to Ready/Paused while time moves.
        const advancing = nowSec > 0 && !this.state.isPaused && !this.pausedDuringLoad;
        if (advancing && this.seekHold && nowSec >= this.seekHold.targetSec - 0.25) {
          this.seekHold = null;
        }
        // Element lost the paused-seek position (reset to ~00:00
        // while paused): re-seek and keep publishing the chosen
        // position instead of silently restarting from the top.
        if (!this.state.isPaused && this.reapplyPausedSeekTarget(audio)) {
          this.updateState({
            isLoading: false,
            isPlaying: true,
            isPaused: false,
            currentTime: this.pausedSeekTarget?.targetSec ?? nowSec,
          });
          return;
        }
        const stabilizedDur =
          dur > 0
            ? stabilizeDisplayedDurationSec(this.state.duration, dur, nowSec)
            : this.state.duration;
        this.updateState({
          isLoading: nowSec <= 0 && !audio.paused && !this.seekHoldActive(),
          isPlaying: advancing ? true : !audio.paused,
          ...(advancing ? { isPaused: false } : {}),
          currentTime: nowSec,
          ...(stabilizedDur !== this.state.duration ? { duration: stabilizedDur } : {})
        });
      };

      audio.onpause = () => {
        if (this.playbackGeneration !== myGen || settled || audio.ended) return;
        // Seek buffering can fire pause on some browsers; the user
        // did not pause, so keep Playing (pause() clears the hold).
        if (this.seekHoldActive()) return;
        this.updateState({ isPlaying: false, isPaused: true, isLoading: false });
      };

      audio.onabort = () => {
        if (settled || this.playbackGeneration !== myGen) return;
        // User pause during load can abort the pending load: stay
        // alive and resumable (handlers + watchdog intact) instead
        // of settling, which left resume() playing into dead
        // handlers whose later error was swallowed forever.
        if (this.state.isPaused || this.pausedDuringLoad) {
          this.updateState({ isPlaying: false, isPaused: true, isLoading: false });
          return;
        }
        // Any other abort (interrupted load, SW/range hiccup, src
        // superseded outside our generation guard) is a failure the
        // caller must hear about: silently resetting to idle left
        // Play at 00:00 'Ready' with no error, no Retry and no
        // dialogue fallback — the live dead-Play bug.
        failPlayback(new Error('Audio load was interrupted. Please retry.'));
      };

      audio.onended = () => done();
      audio.onerror = (err) => failPlayback(err);

      try {
        if (!audio.paused) {
          try { audio.pause(); } catch {}
        }
        audio.muted = false;
        audio.volume = Math.max(0, Math.min(1, this.state.volume));
        audio.playbackRate = Math.max(0.75, Math.min(1.5, this.state.playbackRate || 1.0));
        audio.src = url;
        let interruptedRetries = 0;
        const attemptPlay = () => {
          const p = audio.play();
          if (p === undefined) return;
          this.activePlayPromise = p;
          p.catch((err) => {
            if (!isInterruptedPlaybackError(err)) {
              failPlayback(err);
              return;
            }
            if (this.playbackGeneration !== myGen) {
              // Superseded/stopped by a newer playback: settle quietly.
              cancelPlayback();
              return;
            }
            if (this.state.isPaused || this.pausedDuringLoad) {
              // Our own pause interrupted play(): remain resumable.
              // Settling here (the old behaviour) cleared the
              // watchdog and made every later element event a no-op,
              // so Resume showed 'playing' at 00:00 forever.
              this.updateState({ isPlaying: false, isPaused: true, isLoading: false });
              return;
            }
            // Interrupted by something else (new load request, unlock
            // prime, SW): retry once, then fail loudly so the caller
            // falls back instead of sitting dead at 00:00.
            if (interruptedRetries < 1 && !settled) {
              interruptedRetries += 1;
              attemptPlay();
              return;
            }
            failPlayback(err);
          }).finally(() => {
            if (this.activePlayPromise === p) {
              this.activePlayPromise = null;
            }
          });
        };
        attemptPlay();
      } catch (err) {
        if (
          isInterruptedPlaybackError(err) &&
          this.playbackGeneration !== myGen
        ) {
          cancelPlayback();
        } else {
          failPlayback(err);
        }
      }
    });
  }

  /**
   * Pre-warms server MP3 cache in background without blocking
   */
  public async getSpeechAudioUrl(
    text: string,
    speakerId: string = 'speaker_04',
    genderOverride?: 'male' | 'female'
  ): Promise<string | null> {
    const clean = cleanSpeechText(text);
    if (!clean) return null;
    const request = this.buildTtsRequest(clean, speakerId, genderOverride, getPreferredSpeakingRate());
    // Fetch once through the telemetry path: the blob + voice label are
    // cached, so playback reuses this exact response instead of firing a
    // second TTS request. Returns the cache key, never a text URL.
    void this.fetchAudioWithTelemetry(request).catch(() => {});
    return buildTtsCacheKey(request);
  }

  public async preloadTexts(
    items: Array<{ text: string; speakerId?: string; gender?: 'male' | 'female' }>
  ): Promise<void> {
    for (const item of items.slice(0, 4)) {
      if (item.text) {
        const request = this.buildTtsRequest(item.text, item.speakerId || 'speaker_04', item.gender, getPreferredSpeakingRate());
        void this.fetchAudioWithTelemetry(request).catch(() => {});
      }
    }
  }

  private stopBarnabyRmsMonitor(): void {
    if (this.barnabyRmsRaf && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.barnabyRmsRaf);
      this.barnabyRmsRaf = 0;
    }
    this.barnabyEnvelope = null;
    this.barnabySynthesisBoundaryTs = 0;
    this.barnabySynthesisWindowMs = 0;
    this.barnabySynthesisBoost = 0;
    if (this.barnabyRmsActive) {
      this.barnabyRmsActive = false;
      emitBarnabyAudioRms(0, false, 'rest');
    }
  }

  private startBarnabyRmsAudioLoop(
    audio: HTMLAudioElement,
    audioSrc: string,
    myGen: number
  ): void {
    if (typeof window === 'undefined') return;
    if (this.barnabyRmsRaf) {
      window.cancelAnimationFrame(this.barnabyRmsRaf);
      this.barnabyRmsRaf = 0;
    }
    this.barnabyRmsActive = true;
    void decodeAudioRmsEnvelope(audioSrc, this.audioCtx).then((env) => {
      if (this.playbackGeneration === myGen && this.barnabyRmsActive && env) {
        this.barnabyEnvelope = env;
      }
    });

    const tick = () => {
      if (!this.barnabyRmsActive || this.playbackGeneration !== myGen) {
        this.barnabyRmsRaf = 0;
        return;
      }
      if (audio.paused || audio.ended) {
        emitBarnabyAudioRms(0, true, 'rest');
      } else if (this.barnabyEnvelope) {
        const sampled = sampleAudioEnvelopeAtTime(
          this.barnabyEnvelope,
          audio.currentTime || 0
        );
        emitBarnabyAudioRms(sampled.rms, true, sampled.viseme);
      } else {
        emitBarnabyAudioRms(0, true, 'rest');
      }
      this.barnabyRmsRaf = window.requestAnimationFrame(tick);
    };

    this.barnabyRmsRaf = window.requestAnimationFrame(tick);
  }

  private triggerBarnabySpeechBoundary(wordCharLen: number): void {
    if (typeof performance === 'undefined') return;
    this.barnabySynthesisBoundaryTs = performance.now();
    this.barnabySynthesisWindowMs = Math.max(120, Math.min(280, wordCharLen * 36));
    this.barnabySynthesisBoost = 0.72;
  }

  private startBarnabyRmsSpeechLoop(myGen: number): void {
    if (typeof window === 'undefined') return;
    if (this.barnabyRmsRaf) {
      window.cancelAnimationFrame(this.barnabyRmsRaf);
      this.barnabyRmsRaf = 0;
    }
    this.barnabyRmsActive = true;
    let lastTs = performance.now();

    const tick = (now: number) => {
      if (!this.barnabyRmsActive || this.playbackGeneration !== myGen) {
        this.barnabyRmsRaf = 0;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;
      this.barnabySynthesisBoost *= Math.pow(0.06, dt);
      const elapsed = now - this.barnabySynthesisBoundaryTs;
      const inWord =
        this.barnabySynthesisBoundaryTs > 0 && elapsed <= this.barnabySynthesisWindowMs;
      const rms = inWord ? Math.min(1, Math.max(0, this.barnabySynthesisBoost)) : 0;
      const viseme = rms < 0.055 ? 'rest' : rms >= 0.34 ? 'open-ah' : 'soft-consonant';
      emitBarnabyAudioRms(rms, true, viseme);
      this.barnabyRmsRaf = window.requestAnimationFrame(tick);
    };

    this.barnabyRmsRaf = window.requestAnimationFrame(tick);
  }

  /**
   * Acquire arbiter ownership for a new playback generation. Returns
   * false when exam audio is locked against this owner — caller stays
   * silent instead of overlapping or killing the exam.
   */
  private acquireForPlayback(owner: PlaybackOwner): boolean {
    let leaseToken = -1;
    const lease = acquirePlayback(owner, () => {
      // Preempted by a later owner: stop our element/synthesis without
      // touching the new owner's lease.
      if (this.playbackLease && this.playbackLease.token === leaseToken) {
        this.playbackLease = null;
        this.currentOwner = null;
        this.stopActiveSync({ cancelSynthesis: true });
        this.updateState({ isPlaying: false, isPaused: false, isLoading: false });
      }
    });
    if (!lease) return false;
    leaseToken = lease.token;
    this.playbackLease = lease;
    this.currentOwner = owner;
    return true;
  }

  private releasePlaybackLease(): void {
    if (this.playbackLease) {
      this.playbackLease.release();
      this.playbackLease = null;
    }
    this.currentOwner = null;
  }

  private inferOwner(speakerId: string, options?: SpeakOptions): PlaybackOwner {
    if (options?.owner) return options.owner;
    if (
      isBarnabyCompanionVoice(speakerId) ||
      options?.deliveryProfile === 'barnaby_companion'
    ) {
      return 'barnaby';
    }
    if (options?.examId || options?.recordingId) return 'exam';
    return 'examiner';
  }

  /**
   * Voice pace applied everywhere (reaudit 7.1): an explicit rate
   * wins; exam-owned playback keeps the transient state rate (exam
   * mocks force true 1.0 without overwriting the saved pace); every
   * other surface reads the saved pace fresh, so an exam's transient
   * 1.0 can never leak into partner/examiner/Barnaby playback.
   */
  private effectiveSpeakRate(owner: PlaybackOwner, explicit?: number): number {
    if (explicit && explicit > 0) return clampSpeakingRate(explicit);
    if (owner === 'exam') return this.state.playbackRate || 1.0;
    return getPreferredSpeakingRate();
  }

  private playbackLockedError(owner: PlaybackOwner): Error {
    const err = new Error(
      owner === 'barnaby'
        ? 'Exam audio is playing, so Barnaby will stay quiet until it finishes.'
        : 'Exam audio is playing and cannot be interrupted right now.'
    );
    err.name = 'PlaybackLockedError';
    return err;
  }

  /**
   * Synchronously stops this service's active playback. Speech
   * synthesis is cancelled only when this service owns playback (or
   * nobody does) — never while another owner (exam) is speaking.
   */
  private stopActiveSync(options?: { cancelSynthesis?: boolean }): number {
    this.authorizedStartToken += 1;
    this.pendingAuthorizedPlay = null;
    this.pendingSeekSec = null;
    this.seekHold = null;
    this.playbackGeneration += 1;
    const gen = this.playbackGeneration;
    this.isDialogueCancelled = true;
    this.pausedDuringLoad = false;
    if (this.synthesisAbort) {
      try { this.synthesisAbort.abort(); } catch {}
      this.synthesisAbort = null;
    }
    this.stopBarnabyRmsMonitor();
    this.clearDialoguePauseTimer();
    this.clearActivePlaybackResolver();
    this.stopTimeUpdater();
    this.stopRoomTone();

    if (this.sharedAudio) {
      try {
        this.detachAudioHandlers(this.sharedAudio);
        this.activePlayPromise = null;
        if (!this.sharedAudio.paused) {
          this.sharedAudio.pause();
        }
      } catch {}
    }

    const arbiterOwner = getActivePlaybackOwner();
    if (
      (options?.cancelSynthesis || !arbiterOwner || arbiterOwner === this.currentOwner) &&
      typeof window !== 'undefined' &&
      'speechSynthesis' in window
    ) {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        this.cancelSpeechSynthesis();
      }
    }

    return gen;
  }

  /**
   * Stops this service's playback and releases arbiter ownership.
   * Callers that must not kill exam audio use stopOwner() instead.
   */
  public stop(): void {
    this.pendingSectionResume = null;
    this.pausedSeekTarget = null;
    this.currentAuthorizedFile = null;
    this.stopActiveSync();
    this.releasePlaybackLease();
    this.updateState({
      isPlaying: false,
      isPaused: false,
      isLoading: false,
      currentTime: 0,
      error: null
    });
  }

  /**
   * Owner-scoped stop: stops only when this service currently plays
   * for `owner`. Barnaby's stop therefore cannot kill exam audio, and
   * an examiner stop cannot kill Barnaby unless it preempts by playing.
   */
  public stopOwner(owner: PlaybackOwner): boolean {
    if (this.currentOwner !== owner) {
      // Another component may own playback for this owner (e.g. the
      // Barnaby hook's own element); let the arbiter stop that.
      return stopPlaybackOwner(owner);
    }
    this.stop();
    return true;
  }

  public async stopAllAudio(): Promise<void> {
    this.stop();
  }

  /**
   * Unified `speak(text, options)` method used by AudioManager, ShadowingPractice, etc.
   */
  public speak(text: string, options?: SpeakOptions): Promise<void> {
    const preferredSpeaker = getPreferredStudioSpeakerId();
    const speakerId =
      options?.speakerId ||
      (options?.gender
        ? resolveSpeakerForAccentAndGender(getPreferredAccent(), options.gender)
        : preferredSpeaker);
    return this.speakText(text, speakerId, options);
  }

  /**
   * Helper to parse multi-line transcripts or long scripts into structured DialogueLine turns
   * so speaker labels are not read aloud and long scripts never cut off mid-passage.
   * Preserves locked single-speaker identity when speaking coaching notes or single-examiner prompts.
   */
  private parseLongOrMultiSpeakerScript(
    rawText: string,
    defaultSpeakerId: string,
    defaultGender: 'male' | 'female'
  ): DialogueLine[] | null {
    let rawLines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    // Inline dialogue on one line ("Tutor: ... Student: ...") is still a
    // dialogue: split at speaker tags so speakText cannot collapse it
    // into a single voice reading the labels aloud.
    if (rawLines.length === 1) {
      const inline = rawLines[0].split(/(?=\b[A-Z][A-Za-z]+(?: [A-Z][A-Za-z]+){0,2}:\s)/).map((s) => s.trim()).filter(Boolean);
      if (inline.length >= 2 && inline.every((s) => /^[A-Za-z][A-Za-z ]{1,30}:\s/.test(s))) rawLines = inline;
    }

    const NON_SPEAKER_LABEL_REGEX =
      /\b(tip|note|part|section|task|step|question|example|band|rule|time|warning|hint|score|target|answer|summary|topic|cue|card|instruction|module|test|phase|grammar|lexical|fluency|pronunciation)\b/i;

    const isGenuineSpeakerTagLine = (line: string): RegExpMatchArray | null => {
      const m = line.match(/^([A-Za-z0-9\s().-]{2,32}):\s*(.+)$/);
      if (!m) return null;
      const label = m[1].trim();
      if (NON_SPEAKER_LABEL_REGEX.test(label)) return null;
      return m;
    };

    // Only parse speaker tags when the input is a multi-line script with at least 2 lines
    const hasMultiLineSpeakerTags =
      rawLines.length >= 2 && rawLines.some((l) => isGenuineSpeakerTagLine(l) !== null);

    // Preserve natural cross-sentence intonation and connected speech for single-speaker examiner prompts:
    // Synthesize single-speaker prompts up to 850 characters in a single contextual pass rather than splitting
    // every framing phrase or sentence into separate fragments.
    if (!hasMultiLineSpeakerTags && rawText.length <= 850) {
      return null;
    }

    // If this is a single-speaker very long passage (>850 chars), split at sentence boundaries up to 600 chars
    // while strictly preserving the caller's defaultSpeakerId and defaultGender!
    if (!hasMultiLineSpeakerTags) {
      const clauses = chunkTextIntoSafeClauses(rawText, 600);
      if (clauses.length <= 1) return null;
      return clauses.map((cl, idx) => ({
        speakerId: defaultSpeakerId,
        gender: defaultGender,
        text: cl,
        pauseAfterMs: idx === clauses.length - 1 ? 0 : 260
      }));
    }

    const speakerMap = new Map<string, { speakerId: string; gender: 'male' | 'female' }>();
    let alternateCount = 0;

    const inferGender = (label: string): 'male' | 'female' => {
      // Word-boundary matching: "female" contains "male", "woman" contains
      // "man" - substring checks misclassify female speakers.
      const inferred =
        inferGenderFromLabel(label) ||
        (/\b(receptionist|librarian|nurse)\b/i.test(label)
          ? 'female'
          : /\b(officer|professor|director)\b/i.test(label)
            ? 'male'
            : null);
      if (inferred) return inferred;
      alternateCount++;
      return alternateCount % 2 === 0 ? 'female' : 'male';
    };

    const parsed: DialogueLine[] = [];

    for (const line of rawLines) {
      const match = isGenuineSpeakerTagLine(line);
      if (match) {
        const speakerLabel = match[1].trim();
        const content = match[2].replace(/^["“”']+|["“”']+$/g, '').trim();
        if (!content) continue;

        if (!speakerMap.has(speakerLabel)) {
          const g = inferGender(speakerLabel);
          const used = new Set([...speakerMap.values()].map((v) => v.speakerId));
          speakerMap.set(speakerLabel, {
            speakerId: assignDialogueSpeakerId(speakerLabel, g, used),
            gender: g
          });
        }
        const assigned = speakerMap.get(speakerLabel)!;
        const clauses = chunkTextIntoSafeClauses(content, 550);
        clauses.forEach((cl, idx) => {
          parsed.push({
            speakerId: assigned.speakerId,
            speakerName: speakerLabel,
            gender: assigned.gender,
            text: cl,
            pauseAfterMs: idx === clauses.length - 1 ? 240 : 120
          });
        });
      } else {
        const content = line.replace(/^["“”']+|["“”']+$/g, '').trim();
        if (!content) continue;
        const clauses = chunkTextIntoSafeClauses(content, 550);
        clauses.forEach((cl, idx) => {
          parsed.push({
            speakerId: defaultSpeakerId,
            gender: defaultGender,
            text: cl,
            pauseAfterMs: idx === clauses.length - 1 ? 240 : 120
          });
        });
      }
    }

    if (parsed.length > 0) {
      parsed[parsed.length - 1].pauseAfterMs = 0;
    }

    return parsed.length > 1 ? parsed : null;
  }

  /**
   * Plays a single text passage via POST synthesis + blob playback,
   * automatically segmenting multi-speaker or very long passages so
   * playback never truncates or cuts off. Ownership is arbitrated:
   * Barnaby/practice cannot interrupt exam audio; examiner preempts
   * Barnaby. Pause during synthesis holds playback until resume.
   */
  public async speakText(
    text: string,
    speakerId?: string,
    options?: SpeakOptions
  ): Promise<void> {
    // Play Line preservation: snapshot the section display before any
    // state writes; restore on end/error so duration/currentTime
    // never jump to the line and back (layout + scrubber shift).
    const displaySnapshot = options?.preserveDisplayState
      ? {
          duration: this.state.duration,
          currentTime: this.state.currentTime,
          activeVoiceLabel: this.state.activeVoiceLabel,
        }
      : null;
    // Keep the section display even when duration is still 0
    // (section not started yet): the old duration>0 gate let the
    // scrubber jump to the line's length and never restore.
    const keepDisplay = Boolean(displaySnapshot);
    if (displaySnapshot) {
      // Capture the displaced section so Resume after the line
      // restarts it at this position. The line replaces the element
      // src / clears the playlist, so without this Resume played the
      // finished line blob or did nothing.
      if (this.elementRateMode === 'file' && this.currentAuthorizedFile) {
        this.pendingSectionResume = {
          kind: 'file',
          url: this.currentAuthorizedFile.url,
          options: this.currentAuthorizedFile.options,
          positionSec: displaySnapshot.currentTime,
        };
      } else if (this.currentPlaylist.length > 0) {
        this.pendingSectionResume = {
          kind: 'dialogue',
          lines: this.currentPlaylist,
          options: this.currentPlaylistOptions,
          index: Math.min(this.playlistIndex, this.currentPlaylist.length - 1),
          elapsedSec: displaySnapshot.currentTime,
        };
      }
      const origOnEnd = options?.onEnd;
      const origOnError = options?.onError;
      const restoreDisplay = () => {
        // A seek during the line moved the section position; the
        // resume snapshot (updated by seek) wins over the snapshot.
        const resumePos =
          this.pendingSectionResume?.kind === 'file'
            ? this.pendingSectionResume.positionSec
            : this.pendingSectionResume?.kind === 'dialogue'
              ? this.pendingSectionResume.elapsedSec
              : displaySnapshot.currentTime;
        this.updateState({
          duration: displaySnapshot.duration,
          currentTime: resumePos,
          isPlaying: false,
          isLoading: false,
          isPaused: resumePos > 0,
          activeVoiceLabel: displaySnapshot.activeVoiceLabel,
        });
      };
      options = {
        ...options,
        onEnd: () => { restoreDisplay(); origOnEnd?.(); },
        onError: (err: any) => {
          // Locked out: the section was never displaced, so neither
          // the resume snapshot nor the display restore may touch it.
          if (err?.name === 'PlaybackLockedError') {
            this.pendingSectionResume = null;
            origOnError?.(err);
            return;
          }
          restoreDisplay();
          origOnError?.(err);
        },
      };
    }
    const preferredGender = options?.gender || getPreferredVoiceGender();
    const preferredAccent = getPreferredAccent();
    const optionAccent =
      options?.accent && (IELTS_ACCENTS as readonly string[]).includes(options.accent)
        ? (options.accent as OfficialIELTSAccent)
        : undefined;

    let resolvedSpeakerId = speakerId;
    if (!resolvedSpeakerId) {
      resolvedSpeakerId = optionAccent
        ? resolveSpeakerForAccentAndGender(optionAccent, preferredGender)
        : options?.gender
        ? resolveSpeakerForAccentAndGender(preferredAccent, options.gender)
        : getPreferredStudioSpeakerId();
    } else if (options?.gender && !isBarnabyCompanionVoice(resolvedSpeakerId)) {
      const explicitMeta = IELTS_SPEAKERS[resolvedSpeakerId];
      if (explicitMeta && explicitMeta.gender !== options.gender) {
        const targetAccent =
          optionAccent ||
          ((IELTS_ACCENTS as readonly string[]).includes(explicitMeta.accent)
            ? (explicitMeta.accent as OfficialIELTSAccent)
            : preferredAccent);
        resolvedSpeakerId = resolveSpeakerForAccentAndGender(targetAccent, options.gender);
      }
    }

    const speakerMeta = IELTS_SPEAKERS[resolvedSpeakerId];
    const isBarnabySpeaker =
      isBarnabyCompanionVoice(resolvedSpeakerId) ||
      options?.deliveryProfile === 'barnaby_companion';
    const resolvedGender: 'male' | 'female' = isBarnabySpeaker
      ? BARNABY_VOICE_PROFILE.gender
      : options?.gender || speakerMeta?.gender || preferredGender;
    const activeAccent = options?.accent || speakerMeta?.accent || preferredAccent;

    // Automatically segment multi-speaker transcripts or very long scripts (>850 chars) into sequential turns
    // while preserving rate, accent, deliveryProfile, and exact start/end callbacks
    const multiTurns = this.parseLongOrMultiSpeakerScript(text, resolvedSpeakerId, resolvedGender);
    if (multiTurns && multiTurns.length > 1) {
      return this.playDialogueSequentially(multiTurns, {
        owner: options?.owner || (isBarnabySpeaker ? 'barnaby' : undefined),
        examId: options?.examId,
        recordingId: options?.recordingId,
        contentVersion: options?.contentVersion,
        rate: options?.rate,
        accent: options?.accent,
        deliveryProfile: options?.deliveryProfile,
        preserveDisplayState: options?.preserveDisplayState,
        synthesisDeadlineMs: options?.synthesisDeadlineMs,
        primeDeviceVoice: options?.primeDeviceVoice,
        onStart: options?.onStart,
        onComplete: () => options?.onEnd?.(),
        onError: options?.onError
      });
    }

    const clean = cleanSpeechText(text);
    if (!clean) {
      options?.onEnd?.();
      return Promise.resolve();
    }
    const owner = this.inferOwner(resolvedSpeakerId, options);
    if (!this.acquireForPlayback(owner)) {
      options?.onError?.(this.playbackLockedError(owner));
      return Promise.resolve();
    }
    this.unlockAudio();
    const myGen = this.stopActiveSync();
    // Still inside the tap's synchronous call stack: prime device
    // speech now so the labelled fallback can actually speak after
    // the studio wait, instead of instant-failing on retry.
    if (options?.primeDeviceVoice) this.primeSpeechSynthesis();
    this.isDialogueCancelled = false;
    this.currentPlaylist = [];
    this.currentPlaylistOptions = null;
    this.playlistIndex = 0;

    this.elementRateMode = 'synthesis';
    const wordCount = clean.split(/\s+/).length;
    const estRate = this.effectiveSpeakRate(owner, options?.rate);
    this.synthesisBaseRate = estRate;
    const stateRateAtRequest = this.state.playbackRate;
    // Carry the effective pace into device fallback too.
    options = { ...options, rate: estRate };
    const estimatedDuration = Math.max(2, Math.ceil(wordCount / ESTIMATED_SPEECH_WORDS_PER_SEC / estRate));

    this.updateState({
      isLoading: true,
      isPlaying: true,
      isPaused: false,
      currentSpeakerId: resolvedSpeakerId,
      currentSpeakerName: speakerMeta?.name,
      currentAccent: activeAccent,
      activeText: clean,
      duration: keepDisplay ? displaySnapshot!.duration : estimatedDuration,
      currentTime: keepDisplay ? displaySnapshot!.currentTime : 0,
      error: null
    });

    const audio = this.ensureSharedAudioElement();
    if (!audio) {
      return this.speakWithBrowserFallback(clean, resolvedGender, myGen, options);
    }

    const request = this.buildTtsRequest(
      clean,
      resolvedSpeakerId,
      resolvedGender,
      estRate,
      {
        examId: options?.examId,
        recordingId: options?.recordingId,
        contentVersion: options?.contentVersion,
        accent: activeAccent,
        deliveryProfile: options?.deliveryProfile,
        providerHint: options?.providerHint
      }
    );

    this.synthesisAbort = new AbortController();
    const fetched = await this.fetchAudioWithTelemetry(request, activeAccent, {
      signal: this.synthesisAbort.signal,
      owner,
      // Bounded: partner Hear / Play Line must reach studio audio or
      // the labelled device voice fast, never stack client retries.
      deadlineMs:
        options?.synthesisDeadlineMs ??
        Math.min(20000, Math.max(12000, 10000 + clean.length * 20))
    });
    if (this.isDialogueCancelled || this.playbackGeneration !== myGen) {
      return;
    }
    const audioSrc = fetched.audioSrc;
    const confirmedLabel = fetched.voiceLabel;
    const confirmedTelemetry = fetched.telemetry;
    if (!audioSrc) {
      // Explicit "Not now — use device voice": fall through to the
      // labelled device fallback below (onStart/onEnd wired), instead
      // of erroring with the preview button stuck on Loading.
      return this.speakWithBrowserFallback(
        clean,
        resolvedGender,
        myGen,
        options,
        fetched.error instanceof Error ? fetched.error : undefined,
        fetched.authRequired ? fetched.voiceLabel : undefined
      );
    }

    const isBarnabyVoice =
      isBarnabyCompanionVoice(resolvedSpeakerId) ||
      options?.deliveryProfile === 'barnaby_companion';
    if (isBarnabyVoice && audioSrc) {
      void decodeAudioRmsEnvelope(audioSrc, this.audioCtx);
    }

    this.updateState({
      activeVoiceLabel: confirmedLabel,
      voiceTelemetry: confirmedTelemetry
    });

    return new Promise<void>((resolve) => {
      let settled = false;
      let hasFiredStart = false;
      let loadTimer: ReturnType<typeof setTimeout> | null = null;

      const clearLoadTimer = () => {
        if (loadTimer) {
          clearTimeout(loadTimer);
          loadTimer = null;
        }
      };

      const settlePromise = () => {
        if (this.activePlaybackResolver === cancelPlayback) {
          this.activePlaybackResolver = null;
        }
        resolve();
      };

      const cancelPlayback = () => {
        if (settled) return;
        settled = true;
        clearLoadTimer();
        settlePromise();
      };

      this.activePlaybackResolver = cancelPlayback;

      const finish = () => {
        if (settled) return;
        settled = true;
        clearLoadTimer();
        if (this.playbackGeneration === myGen) {
          this.stopBarnabyRmsMonitor();
          this.detachAudioHandlers(audio);
          this.stopTimeUpdater();
          this.stopRoomTone();
          this.releasePlaybackLease();
          this.updateState({
            isPlaying: false,
            isPaused: false,
            isLoading: false,
            currentTime: keepDisplay ? displaySnapshot!.currentTime : this.state.duration
          });
          options?.onEnd?.();
        }
        settlePromise();
      };

      const fallbackToSynthesis = (mediaError?: any) => {
        if (settled || this.playbackGeneration !== myGen) {
          clearLoadTimer();
          settlePromise();
          return;
        }
        settled = true;
        clearLoadTimer();
        this.stopBarnabyRmsMonitor();
        this.detachAudioHandlers(audio);
        this.speakWithBrowserFallback(
          clean,
          resolvedGender,
          myGen,
          options,
          mediaError || new Error('Audio stream playback failed')
        ).then(settlePromise);
      };

      // Startup/stall watchdog (hung-loading recovery): metadata or a
      // bare `play` event is NOT proof of sound — the element can sit
      // at 00:00 buffering forever after both (silent-Ready / stuck
      // Playing). Only an advancing clock re-arms this; otherwise the
      // labelled device voice takes over. Paused re-arms.
      let lastProgressSec = 0;
      let maxCurrentTimeSec = 0;
      const armLoadTimer = () => {
        clearLoadTimer();
        loadTimer = setTimeout(() => {
          if (settled || this.playbackGeneration !== myGen) return;
          if (this.state.isPaused || this.pausedDuringLoad) {
            armLoadTimer();
            return;
          }
          const nowSec = audio.currentTime || 0;
          if (nowSec > lastProgressSec + 0.05) {
            lastProgressSec = nowSec;
            armLoadTimer();
            return;
          }
          fallbackToSynthesis(
            new Error(
              maxCurrentTimeSec > 0.05
                ? 'Audio stalled — playback stopped advancing.'
                : 'Audio load timeout'
            )
          );
        }, maxCurrentTimeSec > 0.05 ? this.loadTimeoutMs : Math.min(this.loadTimeoutMs, 8000));
      };
      armLoadTimer();

      const applyUtteranceMetadata = () => {
        if (this.playbackGeneration !== myGen || settled) return;
        const realDur = keepDisplay
          ? displaySnapshot!.duration
          : audio.duration && isFinite(audio.duration) && audio.duration > 0
            ? stableDurationSec(this.state.duration, audio.duration)
            : estimatedDuration;
        this.updateState({
          isLoading: (audio.currentTime || 0) <= 0,
          isPlaying: true,
          duration: realDur
        });
      };
      audio.onloadedmetadata = applyUtteranceMetadata;
      audio.ondurationchange = applyUtteranceMetadata;

      audio.onplay = () => {
        if (this.playbackGeneration !== myGen || settled) return;
        // Watchdog stays armed until the clock advances (see above).
        this.updateState({
          isLoading: (audio.currentTime || 0) <= 0,
          isPlaying: true,
          isPaused: false,
          // From the telemetry of the response actually playing; when the
          // voice is unconfirmed, do not present the requested voice as fact.
          activeSynthesisProvider:
            confirmedTelemetry.provider === 'browser-speech-synthesis'
              ? 'browser-speech-synthesis'
              : 'cloud-neural',
          activeVoiceId: confirmedTelemetry.isConfirmed
            ? confirmedTelemetry.actualVoice
            : undefined
        });
        if (this.state.isAmbienceEnabled) {
          this.startRoomTone();
        }
        if (isBarnabyVoice) {
          this.startBarnabyRmsAudioLoop(audio, audioSrc, myGen);
        }
        if (!hasFiredStart) {
          hasFiredStart = true;
          options?.onStart?.();
        }
      };

      audio.ontimeupdate = () => {
        if (this.playbackGeneration !== myGen || settled) return;
        const nowSec = audio.currentTime || 0;
        if (nowSec > maxCurrentTimeSec) maxCurrentTimeSec = nowSec;
        if (nowSec > lastProgressSec + 0.05) {
          lastProgressSec = nowSec;
          armLoadTimer();
        }
        this.updateState({
          isLoading: nowSec <= 0 && !audio.paused,
          isPlaying: !audio.paused,
          currentTime: keepDisplay ? displaySnapshot!.currentTime : nowSec
        });
      };

      audio.onpause = () => {
        if (this.playbackGeneration !== myGen || settled || audio.ended) return;
        if (isBarnabyVoice) {
          this.stopBarnabyRmsMonitor();
        }
        this.updateState({ isPlaying: false, isPaused: true, isLoading: false });
      };

      audio.onabort = () => {
        if (settled || this.playbackGeneration !== myGen) return;
        if (this.state.isPaused || this.pausedDuringLoad) {
          this.updateState({ isPlaying: false, isPaused: true, isLoading: false });
          return;
        }
        fallbackToSynthesis(new Error('Audio load was interrupted.'));
      };

      audio.onended = () => {
        // Instant `ended` at 00:00 on a real-length clip is a failed
        // start masquerading as completion (silent Ready): device
        // voice takes over instead of reporting success.
        const dur =
          audio.duration && isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : 0;
        if (maxCurrentTimeSec <= 0.05 && dur > 1 && (audio.currentTime || 0) < dur - 0.25) {
          fallbackToSynthesis(new Error('Audio ended before it started.'));
          return;
        }
        finish();
      };

      audio.onerror = (err) => {
        fallbackToSynthesis(err || new Error('HTMLAudioElement error event'));
      };

      try {
        if (!audio.paused) {
          try { audio.pause(); } catch {}
        }
        // Synthesis speed is calibrated server-side at estRate; the
        // element stays 1.0 unless the user changed speed while it
        // synthesized, in which case the relative rate applies live.
        audio.muted = false;
        audio.defaultPlaybackRate = 1.0;
        audio.volume = Math.max(0, Math.min(1, this.state.volume));
        audio.src = audioSrc;
        audio.playbackRate =
          this.state.playbackRate !== stateRateAtRequest
            ? this.liveElementRate(this.state.playbackRate)
            : 1.0;
        if (this.state.isPaused || this.pausedDuringLoad) {
          // Pause was pressed while synthesis was loading: hold here.
          // resume() plays the loaded element; the watchdog re-arms
          // while paused so this cannot hang or start late by itself.
          this.updateState({ isLoading: false, isPlaying: false, isPaused: true });
          return;
        }
        const playPromise = audio.play();
        if (playPromise !== undefined) {
          this.activePlayPromise = playPromise;
          playPromise.catch((err) => {
            if (isInterruptedPlaybackError(err) && (this.isDialogueCancelled || this.playbackGeneration !== myGen)) {
              cancelPlayback();
              return;
            }
            fallbackToSynthesis(err);
          }).finally(() => {
            if (this.activePlayPromise === playPromise) {
              this.activePlayPromise = null;
            }
          });
        }
      } catch (err) {
        if (isInterruptedPlaybackError(err) && (this.isDialogueCancelled || this.playbackGeneration !== myGen)) {
          cancelPlayback();
        } else {
          fallbackToSynthesis(err);
        }
      }
    });
  }

  /**
   * Plays a single line on `sharedAudio` inside a multi-line dialogue sequence
   */
  private async playSingleLineOnSharedAudio(
    text: string,
    speakerId: string,
    gender: 'male' | 'female',
    myGen: number,
    onTick?: (elapsedInLine: number) => void,
    meta?: {
      examId?: string;
      recordingId?: string;
      contentVersion?: string;
      accent?: string;
      deliveryProfile?: SpeechDeliveryProfileId;
      rate?: number;
      owner?: PlaybackOwner;
      synthesisDeadlineMs?: number;
      onFirstPlay?: () => void;
      onMetadataLoaded?: (durationSec: number) => void;
      startOffsetSec?: number;
      onLineCompleted?: (playedSec: number) => void;
      onError?: (err: any) => void;
    }
  ): Promise<void> {
    const clean = cleanSpeechText(text);
    if (!clean || this.isDialogueCancelled || this.playbackGeneration !== myGen) {
      return Promise.resolve();
    }

    const audio = this.ensureSharedAudioElement();
    if (!audio) {
      return this.speakWithBrowserFallback(clean, gender, myGen, {
        rate: meta?.rate,
        owner: meta?.owner,
        onStart: meta?.onFirstPlay,
        onEnd: () => meta?.onLineCompleted?.(0),
        onError: meta?.onError
      });
    }

    const effectiveRate = meta?.rate || this.state.playbackRate || 1.0;
    this.synthesisBaseRate = effectiveRate;
    const stateRateAtRequest = this.state.playbackRate;
    const requestedAccent = meta?.accent || 'British English';

    if (this.dialogueAuthRequired) {
      // Signed out: prompt already surfaced; labelled device voice for
      // the rest of the dialogue without another synthesis request.
      return this.speakWithBrowserFallback(
        clean,
        gender,
        myGen,
        {
          speakerId,
          deliveryProfile: meta?.deliveryProfile,
          rate: meta?.rate,
          owner: meta?.owner,
          onStart: meta?.onFirstPlay,
          onEnd: () => meta?.onLineCompleted?.(0),
          onError: meta?.onError
        },
        undefined,
        isLocallySignedInForStudio() ? 'Studio voice reconnecting — using your device voice for now.' : 'Studio voices need a signed-in session — using your device voice for now.'
      );
    }

    const request = this.buildTtsRequest(clean, speakerId, gender, effectiveRate, meta);
    this.synthesisAbort = new AbortController();
    const fetched = await this.fetchAudioWithTelemetry(request, requestedAccent, {
      signal: this.synthesisAbort.signal,
      owner: meta?.owner || this.currentOwner || 'exam',
      // One dialogue line gets a bounded studio wait; past it the
      // labelled device voice starts instead of silence stacking
      // client timeout + retry (~40s silent-Ready regression).
      // Practice fallback passes a shorter bound for early sound.
      deadlineMs: meta?.synthesisDeadlineMs ?? 15000
    });
    if (this.isDialogueCancelled || this.playbackGeneration !== myGen) {
      return Promise.resolve();
    }
    if (!fetched.audioSrc) {
      if (fetched.authRequired) { this.dialogueAuthRequired = true; if (fetched.reauthCancelled) this.dialogueReauthCancelled = true; }
      return this.speakWithBrowserFallback(
        clean,
        gender,
        myGen,
        {
          speakerId,
          deliveryProfile: meta?.deliveryProfile,
          rate: meta?.rate,
          owner: meta?.owner,
          onStart: meta?.onFirstPlay,
          onEnd: () => meta?.onLineCompleted?.(0),
          onError: meta?.onError
        },
        fetched.error instanceof Error ? fetched.error : undefined,
        fetched.authRequired ? fetched.voiceLabel : undefined
      );
    }
    const audioSrc = fetched.audioSrc;
    const confirmedLabel = fetched.voiceLabel;
    const confirmedTelemetry = fetched.telemetry;

    // Pause pressed while this line was synthesizing: hold until resume.
    while (
      (this.state.isPaused || this.pausedDuringLoad) &&
      !this.isDialogueCancelled &&
      this.playbackGeneration === myGen
    ) {
      await new Promise((r) => setTimeout(r, 80));
    }
    if (this.isDialogueCancelled || this.playbackGeneration !== myGen) {
      return Promise.resolve();
    }

    const isBarnabyLine =
      isBarnabyCompanionVoice(speakerId) ||
      meta?.deliveryProfile === 'barnaby_companion';
    if (isBarnabyLine && audioSrc) {
      void decodeAudioRmsEnvelope(audioSrc, this.audioCtx);
    }

    this.updateState({
      activeVoiceLabel: confirmedLabel,
      voiceTelemetry: confirmedTelemetry
    });

    return new Promise<void>((resolve) => {
      let done = false;
      let hasNotifiedPlay = false;
      let hasProgressedAudio = false;
      let validDurationSec = 0;
      let maxCurrentTimeSec = 0;
      let loadTimer: ReturnType<typeof setTimeout> | null = null;

      const clearLoadTimer = () => {
        if (loadTimer) {
          clearTimeout(loadTimer);
          loadTimer = null;
        }
      };

      const completeLine = (playedSecOverride?: number) => {
        if (done) return;
        done = true;
        clearLoadTimer();
        if (isBarnabyLine) {
          this.stopBarnabyRmsMonitor();
        }
        if (this.activePlaybackResolver === completeLine) {
          this.activePlaybackResolver = null;
        }
        if (this.playbackGeneration === myGen) {
          this.detachAudioHandlers(audio);
          const actualPlayed =
            playedSecOverride !== undefined
              ? playedSecOverride
              : Math.max(validDurationSec, maxCurrentTimeSec);
          meta?.onLineCompleted?.(actualPlayed);
        }
        resolve();
      };

      this.activePlaybackResolver = completeLine;

      const handleLineFailure = (err: any) => {
        if (done || this.playbackGeneration !== myGen || this.isDialogueCancelled) {
          completeLine(0);
          return;
        }
        done = true;
        clearLoadTimer();
        if (isBarnabyLine) {
          this.stopBarnabyRmsMonitor();
        }
        if (this.activePlaybackResolver === completeLine) {
          this.activePlaybackResolver = null;
        }
        this.detachAudioHandlers(audio);

        const errName = String(err?.name || '');
        const errMsg = String(err?.message || '');
        const isAutoplayBlocked =
          errName === 'NotAllowedError' ||
          /notallowed|user didn't interact|gesture|permission/i.test(errMsg);

        if (isAutoplayBlocked) {
          meta?.onError?.(
            err instanceof Error
              ? err
              : new Error('Browser blocked audio playback. Please click Play / Resume Audio.')
          );
          resolve();
          return;
        }

        this.speakWithBrowserFallback(
          clean,
          gender,
          myGen,
          {
            speakerId,
            deliveryProfile: meta?.deliveryProfile,
            rate: meta?.rate,
            owner: meta?.owner,
            onStart: !hasNotifiedPlay ? meta?.onFirstPlay : undefined,
            onEnd: () => meta?.onLineCompleted?.(0),
            onError: meta?.onError
          },
          err || new Error('Dialogue line audio failed')
        ).then(resolve);
      };

      // Startup/stall watchdog: metadata/`play` is not proof of sound
      // (element can buffer at 00:00 forever after both — the silent
      // dialogue regression). Only an advancing clock re-arms; a line
      // that never advances falls back to labelled device voice.
      let lastLineProgressSec = 0;
      const armLineLoadTimer = () => {
        clearLoadTimer();
        loadTimer = setTimeout(() => {
          if (done || this.playbackGeneration !== myGen || this.isDialogueCancelled) return;
          if (this.state.isPaused || this.pausedDuringLoad) {
            armLineLoadTimer();
            return;
          }
          const nowSec = audio.currentTime || 0;
          if (nowSec > lastLineProgressSec + 0.05) {
            lastLineProgressSec = nowSec;
            armLineLoadTimer();
            return;
          }
          handleLineFailure(
            new Error(
              maxCurrentTimeSec > 0.05
                ? 'Dialogue line stalled — playback stopped advancing'
                : 'Dialogue line load timeout'
            )
          );
        }, maxCurrentTimeSec > 0.05 ? this.loadTimeoutMs : Math.min(this.loadTimeoutMs, 8000));
      };
      armLineLoadTimer();

      const applyLineMetadata = () => {
        if (this.playbackGeneration !== myGen || done) return;
        const dur =
          audio.duration && isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
        if (dur > 0) {
          validDurationSec = dur;
          meta?.onMetadataLoaded?.(dur);
          // Seek landing inside this line: jump to the offset instead
          // of replaying the line from its start.
          const offset = meta?.startOffsetSec || 0;
          if (offset > 0.25 && offset < dur - 0.25 && Math.abs((audio.currentTime || 0) - offset) > 0.25) {
            try { audio.currentTime = offset; } catch {}
          }
        }
        this.updateState({
          isLoading: (audio.currentTime || 0) <= 0 && !this.seekHoldActive(),
          isPlaying: true,
          ...(this.seekHoldActive() ? { isPaused: false } : {}),
        });
      };
      audio.onloadedmetadata = applyLineMetadata;
      audio.ondurationchange = applyLineMetadata;

      audio.onplay = () => {
        if (this.playbackGeneration !== myGen || done) return;
        // Not audible proof yet: onFirstPlay (dialogue onStart) fires
        // on first clock progress below, so watchdogs keyed on
        // "audible" cannot be disarmed by a buffering element.
        this.updateState({
          isLoading: (audio.currentTime || 0) <= 0 && !this.seekHoldActive(),
          isPlaying: true,
          isPaused: false,
          activeVoiceLabel: confirmedLabel,
          voiceTelemetry: confirmedTelemetry
        });
        if (isBarnabyLine) {
          this.startBarnabyRmsAudioLoop(audio, audioSrc, myGen);
        }
      };

      audio.ontimeupdate = () => {
        if (this.playbackGeneration !== myGen || done) return;
        const cur = audio.currentTime || 0;
        if (cur > 0.05) {
          hasProgressedAudio = true;
          if (cur > maxCurrentTimeSec) {
            maxCurrentTimeSec = cur;
          }
          if (cur > lastLineProgressSec + 0.05) {
            lastLineProgressSec = cur;
            armLineLoadTimer();
          }
          // Advancing line clock = Playing, even if a seek left a
          // transient paused flag on the element.
          const userPaused = this.state.isPaused || this.pausedDuringLoad;
          this.updateState({
            isLoading: false,
            isPlaying: userPaused ? !audio.paused : true,
            ...(userPaused ? {} : { isPaused: false }),
          });
          if (!hasNotifiedPlay) {
            hasNotifiedPlay = true;
            meta?.onFirstPlay?.();
          }
        }
        const dur =
          audio.duration && isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
        if (dur > 0 && validDurationSec === 0) {
          validDurationSec = dur;
          meta?.onMetadataLoaded?.(dur);
        }
        onTick?.(cur);
      };

      audio.onpause = () => {
        if (this.playbackGeneration !== myGen || done || audio.ended) return;
        if (this.seekHoldActive()) return;
        if (isBarnabyLine) {
          this.stopBarnabyRmsMonitor();
        }
        this.updateState({ isPlaying: false, isPaused: true, isLoading: false });
      };

      let lineSrcAssigned = false;
      audio.onabort = () => {
        // Replacing the previous line's src fires abort for the OLD
        // resource; handlers are installed before assignment, so an
        // abort before our own src lands must not kill this line.
        if (!lineSrcAssigned) return;
        if (done || this.playbackGeneration !== myGen || this.isDialogueCancelled) return;
        if (this.state.isPaused || this.pausedDuringLoad) {
          this.updateState({ isPlaying: false, isPaused: true, isLoading: false });
          return;
        }
        handleLineFailure(new Error('Dialogue line load was interrupted'));
      };

      audio.onended = () => {
        if (this.playbackGeneration !== myGen || done) return;
        const dur =
          validDurationSec ||
          (audio.duration && isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0);
        // Instant ended at 00:00 never sounded: fail into device
        // voice instead of counting a silent line played. Ended at
        // the end position (currentTime ≈ duration, short clips may
        // fire no timeupdate) is a real completion.
        const endedAtEnd = dur > 0 && (audio.currentTime || 0) >= dur - 0.25;
        if ((!hasProgressedAudio || maxCurrentTimeSec <= 0.05) && !endedAtEnd) {
          handleLineFailure(new Error('Audio element ended before it started'));
          return;
        }
        if (!hasNotifiedPlay) {
          hasNotifiedPlay = true;
          meta?.onFirstPlay?.();
        }
        // Small 120ms buffer drain guard to allow mobile hardware/Bluetooth PCM buffers to flush before resolving line completion
        setTimeout(() => {
          if (this.playbackGeneration === myGen && !done) {
            completeLine(Math.max(dur, maxCurrentTimeSec));
          }
        }, 120);
      };

      audio.onerror = (err) => {
        handleLineFailure(err || new Error('Dialogue line HTMLAudioElement error'));
      };

      try {
        if (!audio.paused) {
          try { audio.pause(); } catch {}
        }
        // Synthesis already includes `speed` calibrated server-side
        // at effectiveRate; element stays 1.0 unless speed changed
        // during synthesis, then the relative rate applies live.
        audio.muted = false;
        audio.defaultPlaybackRate = 1.0;
        audio.volume = Math.max(0, Math.min(1, this.state.volume));
        audio.src = audioSrc;
        lineSrcAssigned = true;
        audio.playbackRate =
          this.state.playbackRate !== stateRateAtRequest
            ? this.liveElementRate(this.state.playbackRate)
            : 1.0;
        const p = audio.play();
        if (p !== undefined) {
          this.activePlayPromise = p;
          p.catch((err) => {
            if (
              isInterruptedPlaybackError(err) &&
              (this.isDialogueCancelled || this.playbackGeneration !== myGen)
            ) {
              completeLine(0);
              return;
            }
            handleLineFailure(err);
          }).finally(() => {
            if (this.activePlayPromise === p) {
              this.activePlayPromise = null;
            }
          });
        }
      } catch (err) {
        if (
          isInterruptedPlaybackError(err) &&
          (this.isDialogueCancelled || this.playbackGeneration !== myGen)
        ) {
          completeLine(0);
        } else {
          handleLineFailure(err);
        }
      }
    });
  }

  /**
   * Alias for `playDialogueSequentially` used across ListeningLab, AudioManager, and RealisticIELTSListeningTest
   */
  public playDialogue(
    lines: DialogueLine[],
    options?: DialoguePlaybackOptions
  ): Promise<void> {
    return this.playDialogueSequentially(lines, options);
  }

  /**
   * Plays a full multi-line IELTS Listening dialogue sequentially on the unlocked `sharedAudio`
   * element with background lookahead pre-generation on the server.
   */
  public async playDialogueSequentially(
    lines: DialogueLine[],
    options?: DialoguePlaybackOptions
  ): Promise<void> {
    if (!lines || lines.length === 0) {
      options?.onComplete?.();
      options?.onEnd?.();
      return;
    }
    const owner: PlaybackOwner = options?.owner || 'exam';
    // Play Line long-line path keeps the section display + resume
    // snapshot; any fresh dialogue supersedes the snapshot.
    const preserveSnapshot = options?.preserveDisplayState
      ? { duration: this.state.duration, currentTime: this.state.currentTime }
      : null;
    if (!preserveSnapshot && owner === 'exam') this.pendingSectionResume = null;
    if (!this.acquireForPlayback(owner)) {
      options?.onError?.(this.playbackLockedError(owner));
      return;
    }
    this.unlockAudio();
    const myGen = this.stopActiveSync();
    if (options?.primeDeviceVoice) this.primeSpeechSynthesis();
    this.isDialogueCancelled = false;
    this.dialogueActiveGeneration = myGen;
    this.dialogueAuthRequired = false;
    this.dialogueReauthCancelled = false;
    this.skippedDialogueTurns = [];

    const startIndex = options?.startIndex || 0;
    const defaultGender = getPreferredVoiceGender();

    // Generic labels (Speaker A/B, Man/Woman, Tutor/Student, names with
    // no speakerId) must never collapse to one voice: assign each
    // distinct label a distinct studio speaker up front, avoiding ids
    // already used explicitly in this dialogue.
    const genericAssignment = new Map<string, string>();
    {
      const used = new Set(lines.map((l) => l.speakerId).filter(Boolean) as string[]);
      const femalePool = ['speaker_05', 'speaker_02', 'speaker_18', 'speaker_07', 'speaker_16', 'speaker_12'];
      const malePool = ['speaker_04', 'speaker_01', 'speaker_03', 'speaker_06', 'speaker_15', 'speaker_11'];
      let fi = 0, mi = 0, alt = 0;
      for (const l of lines) {
        if (l.speakerId && IELTS_SPEAKERS[l.speakerId]) continue;
        const label = (l.speakerName || l.speaker || '').trim();
        if (!label || genericAssignment.has(label.toLowerCase())) continue;
        const lower = label.toLowerCase();
        const female = l.gender === 'female' || /\b(woman|female|girl|lady|mrs|miss|ms|receptionist|librarian|clara|libby|sarah|emma|hannah|speaker a|student a|caller a)\b/.test(lower);
        const male = l.gender === 'male' || /\b(man|male|boy|mr|arthur|thomas|tutor|lecturer|professor|speaker b|student b|caller b)\b/.test(lower);
        const useFemale = female ? true : male ? false : (alt++ % 2 === 0);
        const pool = useFemale ? femalePool : malePool;
        let idx = useFemale ? fi : mi;
        while (idx < pool.length && used.has(pool[idx])) idx++;
        const chosen = pool[idx % pool.length];
        if (useFemale) fi = idx + 1; else mi = idx + 1;
        used.add(chosen);
        genericAssignment.set(label.toLowerCase(), chosen);
      }
    }

    const resolveLineVoice = (
      line: DialogueLine
    ): { speakerId: string; speakerName: string; accent: string; gender: 'male' | 'female' } => {
      const displayLabel = line.speakerName || line.speaker;
      if (!line.speakerId || !IELTS_SPEAKERS[line.speakerId]) {
        const assignedId = genericAssignment.get((displayLabel || '').trim().toLowerCase());
        if (assignedId && IELTS_SPEAKERS[assignedId]) {
          const sp = IELTS_SPEAKERS[assignedId];
          return { speakerId: sp.id, speakerName: displayLabel || sp.name, accent: line.accent || options?.accent || sp.accent, gender: sp.gender };
        }
      }

      // 1. Exact speakerId match
      if (line.speakerId && IELTS_SPEAKERS[line.speakerId]) {
        const sp = IELTS_SPEAKERS[line.speakerId];
        return {
          speakerId: sp.id,
          speakerName: displayLabel || sp.name,
          accent: line.accent || options?.accent || sp.accent,
          gender: line.gender || sp.gender
        };
      }

      const spText = (line.speaker || line.speakerName || '').toLowerCase();
      const acText = (line.accent || options?.accent || '').toLowerCase();

      // Australian
      if (
        spText.includes('australian') ||
        spText.includes('william') ||
        spText.includes('natasha') ||
        spText.includes('callum') ||
        /\b(au|en-au)\b/.test(acText) ||
        acText.includes('australian')
      ) {
        if (line.gender === 'female' || spText.includes('natasha') || hasGenderWord(spText, 'female')) {
          const sp = IELTS_SPEAKERS['speaker_07'];
          return { speakerId: sp.id, speakerName: displayLabel || sp.name, accent: sp.accent, gender: 'female' };
        }
        const sp = IELTS_SPEAKERS['speaker_06'];
        return { speakerId: sp.id, speakerName: displayLabel || sp.name, accent: sp.accent, gender: 'male' };
      }

      // Canadian (only when Canadian/CA accent is explicitly specified, so British Dr. Clara Sterling or American speakers are never misrouted!)
      if (
        spText.includes('canadian') ||
        spText.includes('liam') ||
        /\b(ca|en-ca)\b/.test(acText) ||
        acText.includes('canadian')
      ) {
        if (line.gender === 'female' || spText.includes('clara') || hasGenderWord(spText, 'female')) {
          const sp = IELTS_SPEAKERS['speaker_12'];
          return { speakerId: sp.id, speakerName: displayLabel || sp.name, accent: sp.accent, gender: 'female' };
        }
        const sp = IELTS_SPEAKERS['speaker_11'];
        return { speakerId: sp.id, speakerName: displayLabel || sp.name, accent: sp.accent, gender: 'male' };
      }

      // American
      if (
        spText.includes('american') ||
        spText.includes('jenny') ||
        spText.includes('christopher') ||
        /\b(us|en-us)\b/.test(acText) ||
        acText.includes('american')
      ) {
        if (line.gender === 'female' || spText.includes('jenny') || hasGenderWord(spText, 'female')) {
          const sp = IELTS_SPEAKERS['speaker_10'];
          return { speakerId: sp.id, speakerName: displayLabel || sp.name, accent: sp.accent, gender: 'female' };
        }
        const sp = IELTS_SPEAKERS['speaker_09'];
        return { speakerId: sp.id, speakerName: displayLabel || sp.name, accent: sp.accent, gender: 'male' };
      }

      // New Zealand
      if (
        spText.includes('zealand') ||
        spText.includes('kiwi') ||
        spText.includes('mitchell') ||
        spText.includes('molly') ||
        /\b(nz|en-nz)\b/.test(acText)
      ) {
        if (line.gender === 'female' || spText.includes('molly') || hasGenderWord(spText, 'female')) {
          const sp = IELTS_SPEAKERS['speaker_14'];
          return { speakerId: sp.id, speakerName: displayLabel || sp.name, accent: sp.accent, gender: 'female' };
        }
        const sp = IELTS_SPEAKERS['speaker_13'];
        return { speakerId: sp.id, speakerName: displayLabel || sp.name, accent: sp.accent, gender: 'male' };
      }

      // Irish
      if (
        spText.includes('irish') ||
        spText.includes('connor') ||
        spText.includes('emily') ||
        /\b(ie|en-ie)\b/.test(acText)
      ) {
        if (line.gender === 'female' || spText.includes('emily') || hasGenderWord(spText, 'female')) {
          const sp = IELTS_SPEAKERS['speaker_16'];
          return { speakerId: sp.id, speakerName: displayLabel || sp.name, accent: sp.accent, gender: 'female' };
        }
        const sp = IELTS_SPEAKERS['speaker_15'];
        return { speakerId: sp.id, speakerName: displayLabel || sp.name, accent: sp.accent, gender: 'male' };
      }

      // Female speakers
      if (
        line.gender === 'female' ||
        spText.includes('clara') ||
        spText.includes('charlotte') ||
        spText.includes('sonia') ||
        spText.includes('receptionist') ||
        spText.includes('librarian') ||
        spText.includes('libby') ||
        spText.includes('emily') ||
        spText.includes('natasha') ||
        spText.includes('sarah') ||
        spText.includes('student') ||
        spText.includes('applicant')
      ) {
        let spKey = 'speaker_05'; // Dr. Clara (Sonia)
        if (spText.includes('libby') || spText.includes('librarian') || spText.includes('receptionist') || spText.includes('student') || spText.includes('applicant') || spText.includes('support')) {
          spKey = 'speaker_02'; // Libby (Conversational British Female)
        } else if (spText.includes('emily') || spText.includes('irish')) {
          spKey = 'speaker_16'; // Emily (Irish Female)
        } else if (spText.includes('natasha') || spText.includes('australian')) {
          spKey = 'speaker_07'; // Natasha (Australian Female)
        } else if (spText && spText !== 'examiner' && spText !== 'speaker') {
          // Dynamic hash distribution for named female characters
          const femalePool = ['speaker_05', 'speaker_02', 'speaker_16', 'speaker_07'];
          let charCodeSum = 0;
          for (let i = 0; i < spText.length; i++) charCodeSum += spText.charCodeAt(i);
          spKey = femalePool[charCodeSum % femalePool.length];
        }
        const sp = IELTS_SPEAKERS[spKey] || IELTS_SPEAKERS['speaker_05'];
        return { speakerId: sp.id, speakerName: displayLabel || sp.name, accent: sp.accent, gender: 'female' };
      }

      // Male speakers
      if (
        spText.includes('thomas') ||
        spText.includes('student') ||
        spText.includes('applicant') ||
        spText.includes('candidate') ||
        spText.includes('customer') ||
        spText.includes('caller') ||
        spText.includes('alistair') ||
        spText.includes('professor') ||
        spText.includes('lecturer')
      ) {
        let spKey = 'speaker_01'; // Thomas (Conversational British Male)
        if (spText.includes('alistair') || spText.includes('professor') || spText.includes('lecturer') || spText.includes('tutor')) {
          spKey = 'speaker_03'; // Alistair (Senior Academic Male)
        }
        const sp = IELTS_SPEAKERS[spKey] || IELTS_SPEAKERS['speaker_01'];
        return { speakerId: sp.id, speakerName: displayLabel || sp.name, accent: sp.accent, gender: 'male' };
      }

      // Default fallback speaker matching active voice gender profile
      const fallbackGender = line.gender || defaultGender;
      const fallbackSpeakerId = resolveSpeakerForAccentAndGender(getPreferredAccent(), fallbackGender);
      const sp = IELTS_SPEAKERS[fallbackSpeakerId] || IELTS_SPEAKERS[fallbackGender === 'female' ? 'speaker_05' : 'speaker_04'];
      return { speakerId: sp.id, speakerName: displayLabel || sp.name, accent: sp.accent, gender: fallbackGender };
    };

    this.elementRateMode = 'synthesis';
    // Pace re-read per line: a speed change mid-dialogue applies
    // from the next line, not only on the next Play.
    const currentRate = () => this.effectiveSpeakRate(owner, options?.rate);
    const effectiveRate = currentRate();
    this.currentPlaylist = lines;
    this.currentPlaylistOptions = options || null;
    const measured = this.measuredLineDurations.get(lines);
    this.playlistDurations = lines.map((line, idx) => {
      if (measured && measured[idx] > 0) return measured[idx];
      const words = cleanSpeechText(line.text).split(/\s+/).filter(Boolean).length;
      const isLastLine = idx === lines.length - 1;
      const pauseSec = isLastLine ? 0 : (line.pauseAfterMs ?? 220) / 1000;
      // Synthesis speed is applied server-side, so a 0.75x line really
      // is ~33% longer; unscaled estimates made the total duration,
      // progress clamp and seek mapping wrong at any non-1.0x rate.
      return Math.max(2, Math.ceil(words / ESTIMATED_SPEECH_WORDS_PER_SEC / effectiveRate)) + pauseSec;
    });

    let totalDuration = this.playlistDurations.reduce((acc, d) => acc + d, 0);
    const initialElapsed =
      options?.initialElapsed !== undefined
        ? options.initialElapsed
        : this.playlistDurations.slice(0, startIndex).reduce((a, b) => a + b, 0);

    let actualCumulativeElapsed = initialElapsed;
    this.lineStartElapsed = actualCumulativeElapsed;
    const firstVoice = resolveLineVoice(lines[startIndex] || lines[0]);

    if (options?.startPaused) this.pausedDuringLoad = true;
    if (!options?.startPaused && !options?.seekRestart && !preserveSnapshot) {
      // Fresh dialogue (not a seek restart of the same lines): any
      // paused-seek position from a previous track is superseded.
      this.pausedSeekTarget = null;
    }
    this.updateState({
      // Seek restart while playing keeps Playing (not Loading/Ready)
      // while the target line is prepared.
      isLoading: !options?.startPaused && !options?.seekRestart,
      isPlaying: !options?.startPaused,
      isPaused: Boolean(options?.startPaused),
      // Seek restart of the same dialogue keeps the displayed total
      // frozen; a fresh dialogue publishes its own estimate once.
      duration: preserveSnapshot
        ? preserveSnapshot.duration
        : options?.startPaused || options?.seekRestart
          ? stabilizeDisplayedDurationSec(
              this.state.duration,
              totalDuration,
              actualCumulativeElapsed
            )
          : totalDuration,
      currentTime: preserveSnapshot ? preserveSnapshot.currentTime : actualCumulativeElapsed,
      currentSpeakerId: firstVoice.speakerId,
      currentSpeakerName: firstVoice.speakerName,
      currentAccent: firstVoice.accent,
      activeText: lines[startIndex]?.text || '',
      error: null
    });

    if (this.state.isAmbienceEnabled) {
      this.startRoomTone();
    }

    let hasFiredDialogueStart = false;
    let fatalLineError: any = null;
    let completedLinesCount = 0;
    // Lines that actually sounded (element clock progress or device
    // utterance start). Completion without any audible line is a
    // failure, never a silent "Finished".
    const audibleLineIndices = new Set<number>();
    const audibleLinesCount = () => audibleLineIndices.size;
    let consecutiveFailures = 0;
    const expectedLinesCount = lines.length - startIndex;

    for (let i = startIndex; i < lines.length; i++) {
      if (this.isDialogueCancelled || this.playbackGeneration !== myGen) return;

      // Wait while paused
      while (this.state.isPaused && !this.isDialogueCancelled && this.playbackGeneration === myGen) {
        await new Promise((r) => setTimeout(r, 80));
      }
      if (this.isDialogueCancelled || this.playbackGeneration !== myGen) return;

      this.playlistIndex = i;
      const line = lines[i];
      const lv = resolveLineVoice(line);
      const isLastLine = i === lines.length - 1;
      const nextLine = !isLastLine ? lines[i + 1] : null;
      const nextLv = nextLine ? resolveLineVoice(nextLine) : null;
      const defaultTurnPauseMs = nextLv && nextLv.speakerId === lv.speakerId ? 140 : 220;
      const pauseMs = isLastLine ? 0 : (line.pauseAfterMs ?? defaultTurnPauseMs);
      const pauseSec = pauseMs / 1000;

      const startOffsetSec =
        i === startIndex ? Math.max(0, options?.startOffsetSec || 0) : 0;
      const lineBaseElapsed = actualCumulativeElapsed - startOffsetSec;
      this.lineStartElapsed = lineBaseElapsed;

      options?.onLineStart?.(i, line);
      this.updateState({
        currentSpeakerId: lv.speakerId,
        currentSpeakerName: lv.speakerName,
        currentAccent: lv.accent,
        activeText: line.text,
        currentTime: preserveSnapshot ? preserveSnapshot.currentTime : lineBaseElapsed
      });

      let lineErrorOccurred: any = null;
      let linePlayedDurationSec = 0;
      const lineWallStartMs = Date.now();

      await this.playSingleLineOnSharedAudio(
        line.text,
        lv.speakerId,
        lv.gender,
        myGen,
        (elapsedInLine) => {
          if (this.playbackGeneration === myGen && !this.state.isPaused) {
            this.updateState({
              isPlaying: true,
              isPaused: false,
              isLoading: false,
              currentTime: preserveSnapshot
                ? preserveSnapshot.currentTime
                : Math.min(totalDuration, lineBaseElapsed + elapsedInLine)
            });
          }
        },
        {
          examId: options?.examId || options?.testId,
          recordingId: options?.recordingId,
          contentVersion: options?.contentVersion,
          accent: lv.accent,
          deliveryProfile: line.deliveryProfile || options?.deliveryProfile,
          rate: currentRate(),
          owner,
          synthesisDeadlineMs: options?.synthesisDeadlineMs,
          startOffsetSec,
          onMetadataLoaded: (realDurSec) => {
            if (this.playbackGeneration === myGen && realDurSec > 0) {
              this.playlistDurations[i] = realDurSec + pauseSec;
              const m = this.measuredLineDurations.get(lines) || [];
              m[i] = realDurSec + pauseSec;
              this.measuredLineDurations.set(lines, m);
              totalDuration = Math.max(
                lineBaseElapsed + realDurSec + pauseSec,
                this.playlistDurations.reduce((acc, d) => acc + d, 0)
              );
              if (!preserveSnapshot) {
                // Internal total keeps refining for seek/clamp, but
                // the displayed total is frozen once known (audit
                // 6.6 shifting estimate): per-line measurements must
                // not move the player's total under the student.
                const displayed = stabilizeDisplayedDurationSec(
                  this.state.duration,
                  totalDuration,
                  this.state.currentTime
                );
                if (displayed !== this.state.duration) {
                  this.updateState({ duration: displayed });
                }
              }
            }
          },
          onFirstPlay: () => {
            if (this.playbackGeneration === myGen) audibleLineIndices.add(i);
            if (!hasFiredDialogueStart && this.playbackGeneration === myGen) {
              hasFiredDialogueStart = true;
              options?.onStart?.();
            }
            // Stagger lookahead pre-warming by 1200ms to allow active line's audio stream to buffer without socket contention
            if (i + 1 < lines.length && typeof fetch === 'function') {
              setTimeout(() => {
                if (this.playbackGeneration === myGen && !this.isDialogueCancelled) {
                  const lookaheadLv = resolveLineVoice(lines[i + 1]);
                  const lookaheadRequest = this.buildTtsRequest(
                    lines[i + 1].text,
                    lookaheadLv.speakerId,
                    lookaheadLv.gender,
                    currentRate(),
                    {
                      examId: options?.examId || options?.testId,
                      recordingId: options?.recordingId,
                      contentVersion: options?.contentVersion,
                      accent: lookaheadLv.accent,
                      deliveryProfile: lines[i + 1].deliveryProfile || options?.deliveryProfile
                    }
                  );
                  void this.fetchAudioWithTelemetry(lookaheadRequest, lookaheadLv.accent, {
                    owner
                  }).then((r) => {
                    if (r.authRequired) this.dialogueAuthRequired = true;
                  }).catch(() => {});
                }
              }, 1200);
            }
          },
          onLineCompleted: (playedSec) => {
            linePlayedDurationSec = playedSec;
            if (playedSec > 0.05) audibleLineIndices.add(i);
          },
          onError: (err) => {
            lineErrorOccurred = err;
          }
        }
      );

      if (this.isDialogueCancelled || this.playbackGeneration !== myGen) return;

      let turnSucceeded = false;
      let turnPlayedDurationSec = 0;

      if (!lineErrorOccurred) {
        turnSucceeded = true;
        turnPlayedDurationSec = linePlayedDurationSec;
        consecutiveFailures = 0;
      } else {
        const errName = String(lineErrorOccurred?.name || '');
        const errMsg = String(lineErrorOccurred?.message || lineErrorOccurred || '');
        const isAutoplayBlocked =
          errName === 'NotAllowedError' ||
          /notallowed|user didn't interact|gesture|permission/i.test(errMsg);

        if (isAutoplayBlocked) {
          // Browser audio output is blocked by policy; continuing would silently drop all sound
          fatalLineError = lineErrorOccurred;
          break;
        }
        if (errName === 'TtsAuthRequiredError' || errName === 'PlaybackLockedError') {
          // Never retry a 401/locked line: that would re-POST the same
          // utterance (double quota) after the prompt already surfaced.
          fatalLineError = lineErrorOccurred;
          break;
        }

        // Bounded retry: attempt at most one retry for transient line failures
        if (!this.isDialogueCancelled && this.playbackGeneration === myGen) {
          options?.onLineRetry?.(i, line, 2, lineErrorOccurred);

          // Cancellable 200ms cooldown to allow transient buffer or network drop to settle
          await new Promise((r) => setTimeout(r, 200));
          if (this.isDialogueCancelled || this.playbackGeneration !== myGen) return;

          let retryErrorOccurred: any = null;
          let retryPlayedSec = 0;

          await this.playSingleLineOnSharedAudio(
            line.text,
            lv.speakerId,
            lv.gender,
            myGen,
            (elapsedInLine) => {
              if (this.playbackGeneration === myGen && !this.state.isPaused) {
                this.updateState({
                  isPlaying: true,
                  isPaused: false,
                  isLoading: false,
                  currentTime: preserveSnapshot
                    ? preserveSnapshot.currentTime
                    : Math.min(totalDuration, lineBaseElapsed + elapsedInLine)
                });
              }
            },
            {
              examId: options?.examId || options?.testId,
              recordingId: options?.recordingId,
              contentVersion: options?.contentVersion,
              accent: lv.accent,
              deliveryProfile: line.deliveryProfile || options?.deliveryProfile,
              rate: currentRate(),
              owner,
              synthesisDeadlineMs: options?.synthesisDeadlineMs,
              startOffsetSec,
              onMetadataLoaded: (realDurSec) => {
                if (this.playbackGeneration === myGen && realDurSec > 0) {
                  this.playlistDurations[i] = realDurSec + pauseSec;
                  const m = this.measuredLineDurations.get(lines) || [];
                  m[i] = realDurSec + pauseSec;
                  this.measuredLineDurations.set(lines, m);
                  totalDuration = Math.max(
                    lineBaseElapsed + realDurSec + pauseSec,
                    this.playlistDurations.reduce((acc, d) => acc + d, 0)
                  );
                  if (!preserveSnapshot) {
                  // Internal total keeps refining for seek/clamp, but
                  // the displayed total is frozen once known (audit
                  // 6.6 shifting estimate): per-line measurements must
                  // not move the player's total under the student.
                  const displayed = stabilizeDisplayedDurationSec(
                    this.state.duration,
                    totalDuration,
                    this.state.currentTime
                  );
                  if (displayed !== this.state.duration) {
                    this.updateState({ duration: displayed });
                  }
                }
                }
              },
              onFirstPlay: () => {
                if (this.playbackGeneration !== myGen) return;
                audibleLineIndices.add(i);
                if (!hasFiredDialogueStart) {
                  hasFiredDialogueStart = true;
                  options?.onStart?.();
                }
              },
              onLineCompleted: (playedSec) => {
                retryPlayedSec = playedSec;
                if (playedSec > 0.05) audibleLineIndices.add(i);
              },
              onError: (err) => {
                retryErrorOccurred = err;
              }
            }
          );

          if (this.isDialogueCancelled || this.playbackGeneration !== myGen) return;

          if (!retryErrorOccurred) {
            turnSucceeded = true;
            turnPlayedDurationSec = retryPlayedSec;
            consecutiveFailures = 0;
          } else {
            consecutiveFailures += 1;
            const finalLineError = retryErrorOccurred || lineErrorOccurred;

            // 3 consecutive fully-failed turns = broken playback:
            // halt with a visible error instead of racing silently
            // through the whole script advancing the clock by
            // estimates. (Two failures can still recover on turn 3.)
            if (consecutiveFailures >= 3) {
              fatalLineError = finalLineError;
              console.error(
                `[AudioService] ${consecutiveFailures} consecutive dialogue turns failed after retries (audible=${audibleLinesCount()}). Halting with visible error.`
              );
              // Record this turn as skipped too, for honest counts.
              this.skippedDialogueTurns.push({
                lineIndex: i,
                speaker: lv.speakerName || line.speaker || 'Speaker',
                speakerId: lv.speakerId,
                text: line.text,
                error: finalLineError
              });
              options?.onLineSkipped?.(i, line, finalLineError);
              break;
            }

            // Record skipped turn clearly in diagnostics without terminating the exam
            const skippedTurnRecord = {
              lineIndex: i,
              speaker: lv.speakerName || line.speaker || 'Speaker',
              speakerId: lv.speakerId,
              text: line.text,
              error: finalLineError
            };
            this.skippedDialogueTurns.push(skippedTurnRecord);
            options?.onLineSkipped?.(i, line, finalLineError);
          }
        }
      }

      if (turnSucceeded) {
        completedLinesCount += 1;
        // Timeline must never race ahead of real elapsed time: device
        // fallback reports 0 and estimates would jump the progress bar
        // to the end in seconds while speech is still playing.
        const wallElapsedSec = Math.max(0, (Date.now() - lineWallStartMs) / 1000);
        // A measured real duration (element metadata) is ground truth
        // for the timeline even when playback is faster than wall
        // clock (seek/speed/mock); only unmeasured estimates are
        // capped so the clock cannot race ahead of speech.
        const hasMeasuredDuration = (this.measuredLineDurations.get(lines)?.[i] ?? 0) > 0;
        const spokenAdvanceSec = hasMeasuredDuration && turnPlayedDurationSec > 0
          ? turnPlayedDurationSec
          : Math.min(
              Math.max(turnPlayedDurationSec, 0),
              wallElapsedSec + 1
            ) || Math.min(Math.max(0.5, this.playlistDurations[i] - pauseSec), wallElapsedSec + 1);
        actualCumulativeElapsed = Math.max(actualCumulativeElapsed, Math.min(totalDuration, lineBaseElapsed + spokenAdvanceSec));
      } else {
        // Advance timeline using estimated duration so cues and questions stay in sync
        const estimatedAdvanceSec = Math.max(1.0, this.playlistDurations[i] - pauseSec);
        actualCumulativeElapsed = Math.max(actualCumulativeElapsed, Math.min(totalDuration, lineBaseElapsed + estimatedAdvanceSec));
      }
      const postSpeechElapsed = actualCumulativeElapsed;

      // Only pause between consecutive lines; never add an artificial delay after the final line finishes
      if (!isLastLine && pauseMs > 0) {
        await this.waitForInterLinePause(pauseMs, myGen, (elapsedPauseSec) => {
          if (!this.isDialogueCancelled && this.playbackGeneration === myGen) {
            const currentWithPause = Math.min(totalDuration, postSpeechElapsed + elapsedPauseSec);
            actualCumulativeElapsed = currentWithPause;
            if (!preserveSnapshot) this.updateState({ currentTime: currentWithPause });
          }
        });
        actualCumulativeElapsed = Math.min(totalDuration, postSpeechElapsed + pauseSec);
      }
    }

    if (!this.isDialogueCancelled && this.playbackGeneration === myGen) {
      this.stopTimeUpdater();
      this.stopRoomTone();
      this.dialogueActiveGeneration = -1;
      this.releasePlaybackLease();
      const allowSkippedLines = options?.requireAllLinesComplete === false;
      const hasFatalFailure =
        fatalLineError !== null ||
        (!allowSkippedLines && this.skippedDialogueTurns.length > 0) ||
        (completedLinesCount === 0 && this.skippedDialogueTurns.length > 0) ||
        // Nothing ever sounded: never report completion / silent Ready.
        audibleLinesCount() === 0;

      if (hasFatalFailure) {
        const errObj =
          fatalLineError ||
          this.skippedDialogueTurns[0]?.error ||
          new Error('Audio playback interrupted before completion.');
        this.updateState({
          isPlaying: false,
          isPaused: false,
          isLoading: false,
          error:
            typeof errObj?.message === 'string'
              ? errObj.message
              : 'Audio playback error. Please click Resume / Retry Audio.'
        });
        options?.onError?.(errObj);
      } else {
        this.playlistIndex = this.currentPlaylist.length;
        this.lineStartElapsed = totalDuration;
        this.updateState({
          isPlaying: false,
          isPaused: false,
          isLoading: false,
          currentTime: preserveSnapshot ? preserveSnapshot.currentTime : totalDuration
        });
        options?.onComplete?.();
        options?.onEnd?.();
      }
    }
  }

  /**
   * Offline fallback using Web Speech API if server stream is unreachable
   */
  private speakWithBrowserFallback(
    text: string,
    gender: 'male' | 'female',
    myGen: number,
    options?: SpeakOptions,
    fromMediaError?: any,
    fallbackLabel?: string
  ): Promise<void> {
    return new Promise((resolve) => {
      let settled = false;
      let stopKeepAliveRef: (() => void) | null = null;
      const settleOnce = (cb?: () => void) => {
        if (settled) return;
        settled = true;
        stopKeepAliveRef?.();
        this.stopBarnabyRmsMonitor();
        if (this.playbackGeneration === myGen && this.dialogueActiveGeneration !== myGen) {
          this.releasePlaybackLease();
        }
        if (this.activePlaybackResolver === cancelFallback) {
          this.activePlaybackResolver = null;
        }
        cb?.();
        resolve();
      };

      const cancelFallback = () => {
        settleOnce();
      };

      this.activePlaybackResolver = cancelFallback;

      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        settleOnce(() => {
          if (this.playbackGeneration === myGen) {
            if (fromMediaError) {
              const errMsg =
                typeof fromMediaError?.message === 'string'
                  ? fromMediaError.message
                  : 'Audio playback failed';
              this.updateState({
                isPlaying: false,
                isPaused: false,
                isLoading: false,
                error: errMsg
              });
              options?.onError?.(fromMediaError);
            } else {
              this.updateState({ isPlaying: false, isPaused: false, isLoading: false });
              options?.onEnd?.();
            }
          }
        });
        return;
      }

      // Sentence-group clauses up to 240 chars: longer single
      // utterances flatten device prosody into a robotic monotone.
      const clauses = chunkTextIntoSafeClauses(text, 240);
      if (clauses.length === 0) {
        settleOnce(() => {
          if (this.playbackGeneration === myGen) {
            this.updateState({ isPlaying: false, isPaused: false, isLoading: false });
            options?.onEnd?.();
          }
        });
        return;
      }

      const isBarnaby =
        isBarnabyCompanionVoice(options?.speakerId) ||
        isBarnabyCompanionVoice(this.state.currentSpeakerId) ||
        options?.deliveryProfile === 'barnaby_companion';
      // Barnaby stays male on the device fallback too (signed-out flip fix);
      // other speakers use the preferred gender + accent locale.
      const effectiveGender = isBarnaby ? BARNABY_VOICE_PROFILE.gender : gender;
      const persona = resolveExaminerVoiceProfile(effectiveGender);
      const speakerAccentLocale = (() => {
        // Bangla text on the device fallback needs a bn-BD voice/locale,
        // whatever accent the English persona carries.
        if (/[\u0980-\u09FF]/.test(text)) return 'bn-BD';
        const meta = IELTS_SPEAKERS[options?.speakerId || this.state.currentSpeakerId || ''];
        const map: Record<string, string> = {
          British: 'en-GB', Australian: 'en-AU', American: 'en-US',
          Canadian: 'en-CA', Irish: 'en-IE', 'New Zealand': 'en-NZ',
          Bengali: 'bn-BD', Northern: 'en-GB', Scottish: 'en-GB',
          Commonwealth: 'en-ZA',
        };
        return (meta && map[meta.accent]) || getPreferredAccentLocale();
      })();
      const selection = isBarnaby
        ? selectBestDeviceVoice(effectiveGender, BARNABY_VOICE_PROFILE.locale)
        : selectDeviceVoiceForPersona(
            options?.speakerId || this.state.currentSpeakerId,
            effectiveGender,
            speakerAccentLocale
          );
      const chosenVoice = selection.voice;

      // Clearly distinguish browser speech synthesis fallback from cloud neural TTS
      const fallbackVoiceName = chosenVoice?.name || `browser-${isBarnaby ? BARNABY_VOICE_PROFILE.locale : persona.locale}`;
      this.updateState({
        activeSynthesisProvider: 'browser-speech-synthesis',
        activeVoiceId: fallbackVoiceName,
        activeVoiceLabel:
          fallbackLabel ||
          formatAudioVoiceLabel({
            isConfirmed: true,
            actualVoice: 'browser-speech-synthesis',
            provider: 'browser-speech-synthesis'
          }),
        voiceTelemetry: {
          actualVoice: fallbackVoiceName,
          provider: 'browser-speech-synthesis',
          fallbackStatus: 'browser-fallback',
          isConfirmed: true,
          requestedVoice: options?.accent || 'British English',
          voiceDisclosure: selection.disclosure,
          genderVerified: selection.genderVerified
        }
      });

      const targetBrowserRatePref = isBarnaby
        ? BARNABY_VOICE_PROFILE.browserRatePreference
        : persona.browserRatePreference;
      const targetBrowserPitchPref = isBarnaby
        ? BARNABY_VOICE_PROFILE.pitchPreference
        : persona.pitchPreference || 1.0;

      // The requested rate is applied as-is (clamped only to the safe
      // speechSynthesis range); it is no longer silently capped at the
      // persona preference, which made speed controls lie.
      // Exam-owned device fallback (listening practice) re-reads the
      // live practice speed per clause, so a speed change applies
      // from the next clause without restarting. Other owners keep
      // their explicit/saved pace captured at request time.
      const liveRequestedRate = () =>
        options?.owner === 'exam'
          ? this.state.playbackRate
          : options?.rate || this.state.playbackRate;
      const safeBrowserRateFor = (requestedRate: number) =>
        requestedRate && isFinite(requestedRate) && requestedRate > 0
          ? Math.max(0.5, Math.min(2.0, requestedRate))
          : targetBrowserRatePref;
      const safeBrowserRate = safeBrowserRateFor(liveRequestedRate());
      // Requested pitch is actually applied on the device voice.
      // Per-speaker pitch step: device fallback has one voice per
      // gender, so without this every same-gender dialogue speaker
      // sounds like one person (live one-speaker report).
      // Wide per-persona pitch+rate: one device voice per gender made
      // every Voice Lab sample sound identical when studio providers
      // were down. Explicit pitch still wins.
      const personaProsody = isBarnaby
        ? null
        : devicePersonaProsody(options?.speakerId || this.state.currentSpeakerId, effectiveGender);
      // Natural band: extreme device pitch is the biggest robotic
      // tell (2026-12-29 verdict), so even explicit pitch requests
      // clamp near 1.0 on the device voice.
      const safeBrowserPitch =
        typeof options?.pitch === 'number' && isFinite(options.pitch)
          ? Math.max(0.85, Math.min(1.12, options.pitch))
          : personaProsody
            ? personaProsody.pitch
            : Math.max(0.85, Math.min(1.12, targetBrowserPitchPref));
      const effectiveBrowserRateFor = (rate: number) =>
        personaProsody
          ? Math.max(0.5, Math.min(2.0, rate * personaProsody.rate))
          : rate;

      let idx = 0;
      let fallbackStartFired = false;
      const fireFallbackStart = () => {
        if (fallbackStartFired || settled || this.playbackGeneration !== myGen) return;
        fallbackStartFired = true;
        this.updateState({ isLoading: false, isPlaying: true });
        options?.onStart?.();
      };
      // Android Chrome speechSynthesis can wedge after a cancel(): the
      // utterance is accepted but never starts, which used to end as
      // "Could not stream …". Retry with the default device voice
      // (no pinned voice object) after a cancel/resume reset — twice,
      // with growing settle delays: the first retry itself used to
      // be swallowed by the cancel it followed, so Retry on the
      // surface instant-failed exactly like the first tap.
      let fallbackRetries = 0;
      // Chrome desktop silently pauses long remote-voice utterances
      // after ~15s; a periodic resume() nudge keeps a started line
      // audible instead of stalling mid-sentence. Cleared on settle.
      const keepAlive = setInterval(() => {
        if (settled || this.playbackGeneration !== myGen) {
          clearInterval(keepAlive);
          return;
        }
        try {
          if (window.speechSynthesis.speaking && !window.speechSynthesis.paused &&
              !this.state.isPaused && !this.pausedDuringLoad) {
            window.speechSynthesis.resume();
          }
        } catch {}
      }, 8000);
      (keepAlive as any)?.unref?.();
      const stopKeepAlive = () => clearInterval(keepAlive);
      stopKeepAliveRef = stopKeepAlive;
      const speakNext = (retryWithDefaultVoice = false) => {
        if (settled || this.playbackGeneration !== myGen || this.isDialogueCancelled) {
          settleOnce();
          return;
        }

        if (idx >= clauses.length) {
          settleOnce(() => {
            if (this.playbackGeneration === myGen && !this.isDialogueCancelled) {
              this.updateState({ isPlaying: false, isPaused: false, isLoading: false });
              options?.onEnd?.();
            }
          });
          return;
        }

        const chunk = clauses[idx];
        // onStart fires only when the utterance actually starts
        // (utt.onstart below). Firing it pre-speak disarmed every
        // caller watchdog and let a wedged Android speechSynthesis
        // read as "Playing" while silent, then reset to Ready with
        // no error (reaudit 6.6).
        const utt = new SpeechSynthesisUtterance(chunk);
        if (chosenVoice && !retryWithDefaultVoice) {
          utt.voice = chosenVoice;
          utt.lang = chosenVoice.lang || persona.locale || 'en-GB';
        } else {
          utt.lang = persona.locale || 'en-GB';
        }
        utt.rate = effectiveBrowserRateFor(safeBrowserRateFor(liveRequestedRate()));
        utt.pitch = safeBrowserPitch;
        utt.volume = Math.max(0, Math.min(1, this.state.volume));

        let done = false;
        let hasUtteranceStarted = false;
        let utteranceStartedAtMs = 0;
        const speakRequestedAtMs = Date.now();
        // Never-started device speech is a failure the caller must
        // hear about — always, not only when a media error preceded
        // it. Advancing silently counted unheard lines as played and
        // whole dialogues "completed" in silence.
        const failNeverStarted = (cause?: any) => {
          if (done || settled) return;
          done = true;
          clearTimeout(timer);
          clearTimeout(startTimer);
          this.cancelSpeechSynthesis();
          if (this.playbackGeneration !== myGen) {
            settleOnce();
            return;
          }
          const err =
            cause instanceof Error && cause.message
              ? cause
              : fromMediaError instanceof Error
                ? fromMediaError
                : new Error('Device voice did not start. Please press Retry.');
          settleOnce(() => {
            this.updateState({
              isPlaying: false,
              isPaused: false,
              isLoading: false,
              error: err.message
            });
            options?.onError?.(err);
          });
        };
        const retryWithDefaultVoiceOnce = (): boolean => {
          if (fallbackRetries >= 2 || hasUtteranceStarted || settled ||
              this.playbackGeneration !== myGen || this.isDialogueCancelled) return false;
          fallbackRetries += 1;
          done = true;
          clearTimeout(timer);
          clearTimeout(startTimer);
          this.cancelSpeechSynthesis();
          try { window.speechSynthesis.resume(); } catch {}
          // Settle delay grows per retry: speaking in the same tick
          // as cancel() is the Chrome swallow this retry exists for.
          setTimeout(() => speakNext(true), fallbackRetries === 1 ? 150 : 350);
          return true;
        };
        const startTimer = setTimeout(() => {
          if (done || hasUtteranceStarted) return;
          // Bounded: pinned voice wedged -> default-voice retries;
          // still silent -> visible failure, never silent Ready.
          if (!retryWithDefaultVoiceOnce()) failNeverStarted();
        }, 1800);
        const safetyMs = Math.max(
          4500,
          (chunk.split(/\s+/).length * 600) / Math.max(0.5, safeBrowserRate) + 4000
        );
        const timer = setTimeout(() => {
          if (!done) {
            if (!hasUtteranceStarted) {
              if (!retryWithDefaultVoiceOnce()) failNeverStarted();
              return;
            }
            // Started (audible) but onend never arrived: advance so
            // one wedged end event cannot hang the whole dialogue.
            done = true;
            clearTimeout(startTimer);
            idx++;
            speakNext(retryWithDefaultVoice);
          }
        }, safetyMs);

        utt.onstart = () => {
          hasUtteranceStarted = true;
          utteranceStartedAtMs = Date.now();
          clearTimeout(startTimer);
          if (isBarnaby && this.playbackGeneration === myGen && !settled) {
            if (!this.barnabyRmsActive) {
              this.startBarnabyRmsSpeechLoop(myGen);
            }
            const firstLen = chunk.trim().split(/\s+/)[0]?.length || 5;
            this.triggerBarnabySpeechBoundary(firstLen);
          }
          if (idx === 0) fireFallbackStart();
        };

        utt.onboundary = (event) => {
          // Some Android builds skip onstart but fire boundary: that
          // is audible proof, not a wedge.
          if (!hasUtteranceStarted && !done && !settled &&
              this.playbackGeneration === myGen) {
            hasUtteranceStarted = true;
            utteranceStartedAtMs = Date.now();
            clearTimeout(startTimer);
            if (idx === 0) fireFallbackStart();
          }
          if (!isBarnaby || this.playbackGeneration !== myGen || settled) return;
          const charIdx = typeof event.charIndex === 'number' ? event.charIndex : 0;
          const restSlice = chunk.slice(charIdx);
          const nextSpace = restSlice.search(/\s/);
          const wordLen =
            typeof event.charLength === 'number' && event.charLength > 0
              ? event.charLength
              : nextSpace > 0
              ? nextSpace
              : Math.min(8, restSlice.length || 5);
          this.triggerBarnabySpeechBoundary(wordLen);
        };

        utt.onend = () => {
          if (done || settled) return;
          // Instant end (cancel race) on a multi-word chunk never
          // sounded. A late end without onstart (some browsers skip
          // it) after real elapsed time is accepted as spoken.
          const wordCount = chunk.split(/\s+/).filter(Boolean).length;
          const soundedMs = hasUtteranceStarted
            ? Date.now() - utteranceStartedAtMs
            : Date.now() - speakRequestedAtMs;
          if (wordCount > 2 && soundedMs < 300) {
            hasUtteranceStarted = false;
            if (!retryWithDefaultVoiceOnce()) failNeverStarted();
            return;
          }
          if (!hasUtteranceStarted) {
            hasUtteranceStarted = true;
            if (idx === 0) fireFallbackStart();
          }
          done = true;
          clearTimeout(timer);
          clearTimeout(startTimer);
          idx++;
          if (idx < clauses.length && !settled && this.playbackGeneration === myGen && !this.isDialogueCancelled) {
            setTimeout(() => speakNext(retryWithDefaultVoice), 240);
          } else {
            speakNext(retryWithDefaultVoice);
          }
        };

        utt.onerror = (err) => {
          if (done || settled) return;
          if (!hasUtteranceStarted) {
            if (!retryWithDefaultVoiceOnce()) {
              failNeverStarted(
                err && typeof err === 'object' && 'error' in err
                  ? new Error(`Device voice failed (${String((err as any).error)}). Please press Retry.`)
                  : undefined
              );
            }
            return;
          }
          // Error after audible start: the learner heard this chunk;
          // advance instead of dead-ending (partner "unavailable").
          done = true;
          clearTimeout(timer);
          clearTimeout(startTimer);
          idx++;
          speakNext(retryWithDefaultVoice);
        };

        try {
          const synth = window.speechSynthesis;
          const primePending =
            Date.now() - this.speechPrimedAt < 10000 && synth.pending && !synth.speaking;
          if (idx === 0 && !retryWithDefaultVoice && !primePending &&
              (synth.speaking || synth.pending)) {
            // Clear a wedged queue left by the stop that preceded this
            // audition; speaking into it can swallow the utterance.
            // A just-primed silent utterance is NOT wedged: queue
            // behind it so the tap's activation is preserved.
            this.cancelSpeechSynthesis();
          }
          if (synth.paused) {
            synth.resume();
          }
          // Cancel→speak guard: Chrome drops an utterance queued in
          // the same tick after cancel(). Wait out the remainder of
          // the guard window instead of feeding the swallow.
          const sinceCancelMs = Date.now() - this.lastSpeechCancelAt;
          if (sinceCancelMs < 120) {
            setTimeout(() => {
              if (done || settled || this.playbackGeneration !== myGen ||
                  this.isDialogueCancelled) return;
              try { synth.speak(utt); } catch { failNeverStarted(); }
            }, 120 - sinceCancelMs + 20);
          } else {
            synth.speak(utt);
          }
        } catch (err) {
          clearTimeout(timer);
          settleOnce(() => {
            if (this.playbackGeneration === myGen) {
              this.updateState({
                isPlaying: false,
                isPaused: false,
                isLoading: false,
                error: 'Audio playback failed'
              });
              options?.onError?.(err || fromMediaError);
            }
          });
        }
      };

      speakNext();
    });
  }

  public pause(): void {
    // Owner-scoped: pausing must not touch another owner's exam audio.
    const arbiterOwner = getActivePlaybackOwner();
    if (arbiterOwner && arbiterOwner !== this.currentOwner) return;
    this.seekHold = null;
    if (this.state.isLoading) {
      // Pause during synthesis/load: hold playback until resume.
      this.pausedDuringLoad = true;
    }
    this.stopBarnabyRmsMonitor();
    if (this.sharedAudio && !this.sharedAudio.paused) {
      try {
        this.sharedAudio.pause();
      } catch {}
    }
    if (
      this.currentOwner &&
      typeof window !== 'undefined' &&
      'speechSynthesis' in window
    ) {
      try {
        window.speechSynthesis.pause();
      } catch {}
    }
    this.stopRoomTone();
    // Paused must never read as stuck "Loading…" in the UI.
    this.updateState({ isPlaying: false, isPaused: true, isLoading: false });
  }

  public getCurrentPlaylistIndex(): number {
    return this.playlistIndex;
  }

  /** Resume a suspended AudioContext (autoplay policy) before playback. */
  public async resumeAudioContext(): Promise<void> {
    try {
      const AudioContextClass =
        typeof window !== 'undefined'
          ? window.AudioContext || (window as any).webkitAudioContext
          : undefined;
      if (!this.audioCtx && AudioContextClass) {
        this.audioCtx = new AudioContextClass();
      }
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }
    } catch {}
  }

  public resume(): void {
    const arbiterOwner = getActivePlaybackOwner();
    if (arbiterOwner && arbiterOwner !== this.currentOwner) return;
    void this.resumeAudioContext();
    // Pause-during-load: synthesis/line loop is holding; just release it.
    if (this.pausedDuringLoad) {
      this.pausedDuringLoad = false;
      // Seek-while-paused restarted the dialogue loop in startPaused
      // mode; if that loop is no longer alive (error/completion
      // while paused), releasing the flag alone left Resume dead at
      // the seek position. Restart the dialogue AT the position.
      if (
        this.currentPlaylist.length > 0 &&
        this.playlistIndex < this.currentPlaylist.length &&
        (this.isDialogueCancelled ||
          this.dialogueActiveGeneration !== this.playbackGeneration)
      ) {
        const resumeAtSec = Math.max(
          this.state.currentTime || 0,
          this.pausedSeekTarget?.targetSec ?? 0
        );
        void this.playDialogueSequentially(this.currentPlaylist, {
          ...this.currentPlaylistOptions,
          startIndex: this.playlistIndex,
          initialElapsed: resumeAtSec,
          startOffsetSec: Math.max(0, resumeAtSec - this.lineStartElapsed),
          startPaused: false,
          seekRestart: true,
        });
        return;
      }
      if (this.pendingAuthorizedPlay) {
        const pending = this.pendingAuthorizedPlay;
        this.pendingAuthorizedPlay = null;
        // Lease and session preflight already completed for this
        // request; re-entering playAuthorizedAudioUrl would re-run
        // the preflight and self-preempt the lease. Start directly.
        void this.startAuthorizedAudioUrl(pending.url, pending.options);
        return;
      }
      this.updateState({ isPlaying: true, isPaused: false, isLoading: true, error: null });
      if (
        this.currentPlaylist.length === 0 &&
        this.sharedAudio &&
        this.sharedAudio.paused &&
        !this.sharedAudio.ended &&
        this.sharedAudio.src
      ) {
        // A rejected resume must not read as 'playing' at 00:00:
        // surface paused+error so the player offers Retry. Element
        // handlers from the original start are still attached (they
        // no longer settle on pause-interruption), so a later error
        // also reaches the caller's fallback.
        this.reapplyPausedSeekTarget(this.sharedAudio);
        this.sharedAudio.play().catch((err) => {
          if (isInterruptedPlaybackError(err) && (this.state.isPaused || this.pausedDuringLoad)) return;
          this.updateState({
            isPlaying: false,
            isPaused: true,
            isLoading: false,
            // Position preserved: Retry resumes here, not at 00:00.
            currentTime:
              this.pausedSeekTarget?.targetSec ?? this.state.currentTime,
            error: 'Audio could not resume. Please press Retry.'
          });
        });
      }
      return;
    }
    // Play Line displaced the section and has finished (no owner):
    // Resume restarts the section at the captured position instead
    // of playing the finished line blob or doing nothing.
    if (this.pendingSectionResume && !this.currentOwner) {
      const pending = this.pendingSectionResume;
      this.pendingSectionResume = null;
      if (pending.kind === 'dialogue') {
        void this.playDialogueSequentially(pending.lines, {
          ...pending.options,
          startIndex: pending.index,
          initialElapsed: pending.elapsedSec,
          startPaused: false,
          seekRestart: true,
        });
        return;
      }
      if (!this.acquireForPlayback(pending.options?.owner || 'exam')) {
        this.updateState({
          isPlaying: false,
          isPaused: true,
          isLoading: false,
          error: 'Audio could not resume. Please press Retry.',
        });
        return;
      }
      void this.startAuthorizedAudioUrl(pending.url, pending.options);
      // Land at the captured position once metadata arrives; keep
      // the counter + Playing state there meanwhile (no reset to 0).
      this.pendingSeekSec = pending.positionSec > 0 ? pending.positionSec : null;
      if (pending.positionSec > 0) {
        this.seekHold = { targetSec: pending.positionSec, untilMs: Date.now() + 15000 };
      }
      this.updateState({
        currentTime: pending.positionSec,
        isPlaying: true,
        isPaused: false,
        isLoading: false,
        error: null,
      });
      return;
    }
    // If a playlist has already completed all lines, never replay or restart it on resume().
    if (this.currentPlaylist.length > 0 && this.playlistIndex >= this.currentPlaylist.length) {
      return;
    }

    // If a multi-line playlist was interrupted by an error or lost its media element source,
    // resume playDialogueSequentially from the active playlistIndex rather than restarting from 0.
    if (
      this.currentPlaylist.length > 0 &&
      this.playlistIndex < this.currentPlaylist.length &&
      (!this.sharedAudio ||
        !this.sharedAudio.src ||
        this.sharedAudio.ended ||
        Boolean(this.state.error)) &&
      !this.dialoguePauseTimer
    ) {
      const resumeAtSec = Math.max(
        this.state.currentTime || 0,
        this.pausedSeekTarget?.targetSec ?? 0,
        this.lineStartElapsed
      );
      void this.playDialogueSequentially(this.currentPlaylist, {
        ...this.currentPlaylistOptions,
        startIndex: this.playlistIndex,
        initialElapsed: resumeAtSec,
        startOffsetSec: Math.max(0, resumeAtSec - this.lineStartElapsed),
        seekRestart: true
      });
      return;
    }

    const resumePositionSec = Math.max(
      this.state.currentTime || 0,
      this.pausedSeekTarget?.targetSec ?? 0
    );
    const elementUsable =
      this.sharedAudio &&
      this.sharedAudio.src &&
      (!this.sharedAudio.ended ||
        (this.state.duration > 0 && resumePositionSec < this.state.duration - 0.5));
    if (
      !elementUsable &&
      this.currentPlaylist.length === 0 &&
      this.currentAuthorizedFile &&
      !(this.state.duration > 0 && resumePositionSec >= this.state.duration - 0.5)
    ) {
      // The element lost its source / ended while paused after a
      // seek: restart the same file at the chosen position instead
      // of silently resetting to 00:00 'Ready'.
      const file = this.currentAuthorizedFile;
      if (resumePositionSec > 0) {
        this.pendingSeekSec = resumePositionSec;
        this.pausedSeekTarget = {
          targetSec: resumePositionSec,
          untilMs: Date.now() + 60_000,
        };
      }
      if (!this.currentOwner) {
        if (!this.acquireForPlayback(file.options?.owner || 'exam')) {
          this.updateState({
            isPlaying: false,
            isPaused: true,
            isLoading: false,
            currentTime: resumePositionSec,
            error: 'Audio could not resume. Please press Retry.',
          });
          return;
        }
      }
      void this.startAuthorizedAudioUrl(file.url, file.options);
      this.updateState({
        currentTime: resumePositionSec,
        isPlaying: true,
        isPaused: false,
        isLoading: resumePositionSec <= 0,
        error: null,
      });
      return;
    }
    if (this.sharedAudio && this.sharedAudio.paused && this.sharedAudio.src) {
      // Re-apply a paused-seek target the element dropped, then play.
      // A rejected play() must surface paused+error at the preserved
      // position — swallowing it left silent 'Ready' at 00:00.
      this.reapplyPausedSeekTarget(this.sharedAudio);
      const el = this.sharedAudio;
      try {
        el.play().catch((err) => {
          if (isInterruptedPlaybackError(err) && (this.state.isPaused || this.pausedDuringLoad)) return;
          this.updateState({
            isPlaying: false,
            isPaused: true,
            isLoading: false,
            currentTime: resumePositionSec,
            error: 'Audio could not resume. Please press Retry.'
          });
        });
      } catch {
        this.updateState({
          isPlaying: false,
          isPaused: true,
          isLoading: false,
          currentTime: resumePositionSec,
          error: 'Audio could not resume. Please press Retry.'
        });
        return;
      }
    } else if (
      this.state.isPaused &&
      this.currentPlaylist.length === 0 &&
      !this.currentAuthorizedFile &&
      !(typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.paused)
    ) {
      // Nothing resumable exists: say so at the preserved position
      // instead of flipping to a silent Playing/Ready state.
      this.updateState({
        isPlaying: false,
        isPaused: true,
        isLoading: false,
        currentTime: resumePositionSec,
        error: 'Audio could not resume. Please press Retry.'
      });
      return;
    }
    if (
      this.currentOwner &&
      typeof window !== 'undefined' &&
      'speechSynthesis' in window
    ) {
      try {
        window.speechSynthesis.resume();
      } catch {}
    }
    if (this.state.isAmbienceEnabled) {
      this.startRoomTone();
    }
    this.updateState({ isPlaying: true, isPaused: false, error: null });
  }

  public seek(seconds: number): void {
    if (!Number.isFinite(seconds)) return;
    const knownDuration =
      this.state.duration > 0 && isFinite(this.state.duration) ? this.state.duration : 0;
    // No fake 100s ceiling: with unknown duration the target stands
    // and is applied when metadata lands (pendingSeekSec).
    const target = Math.max(0, knownDuration > 0 ? Math.min(knownDuration, seconds) : seconds);
    const wasPlaying = this.state.isPlaying && !this.state.isPaused && !this.pausedDuringLoad;
    const wasPaused = this.state.isPaused || this.pausedDuringLoad;
    if (wasPaused && target > 0) {
      // Remember the chosen position: Resume must land here even if
      // the element drops its clock while paused (audit 6.6).
      this.pausedSeekTarget = { targetSec: target, untilMs: Date.now() + 60_000 };
    } else if (target <= 0) {
      this.pausedSeekTarget = null;
    }
    // Section displaced by Play Line: scrubbing moves the section
    // resume position, never the line blob on the element.
    if (
      this.pendingSectionResume &&
      this.currentPlaylist.length === 0 &&
      this.elementRateMode !== 'file'
    ) {
      if (this.pendingSectionResume.kind === 'file') {
        this.pendingSectionResume.positionSec = target;
      } else {
        this.pendingSectionResume.elapsedSec = target;
      }
      this.updateState({ currentTime: target });
      return;
    }
    if (this.currentPlaylist.length > 0 && this.playlistDurations.length > 0) {
      let accumulated = 0;
      let targetIdx = this.currentPlaylist.length - 1;
      for (let i = 0; i < this.playlistDurations.length; i++) {
        if (accumulated + this.playlistDurations[i] > target) {
          targetIdx = i;
          break;
        }
        accumulated += this.playlistDurations[i];
        targetIdx = i;
      }
      if (wasPlaying) {
        this.seekHold = { targetSec: target, untilMs: Date.now() + 15000 };
      }
      const offsetInLine = Math.max(0, target - accumulated);
      // Caption/speaker must move to the seek target immediately, even
      // while paused (the dialogue loop only fires onLineStart after
      // the pause wait, i.e. on resume).
      this.currentPlaylistOptions?.onLineStart?.(
        targetIdx,
        this.currentPlaylist[targetIdx]
      );
      void this.playDialogueSequentially(this.currentPlaylist, {
        ...this.currentPlaylistOptions,
        startIndex: targetIdx,
        initialElapsed: target,
        startOffsetSec: offsetInLine,
        startPaused: wasPaused,
        seekRestart: wasPlaying
      });
      // Counter + Playing state land on the target immediately; the
      // dialogue restart must not flip the player to Ready/Loading.
      if (wasPlaying) {
        this.updateState({
          currentTime: target,
          isPlaying: true,
          isPaused: false,
          isLoading: false,
        });
      }
      return;
    }

    const audio = this.sharedAudio;
    const elementDuration =
      audio && audio.duration && isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : 0;
    if (audio && audio.src && elementDuration > 0) {
      try {
        audio.currentTime = Math.min(elementDuration, target);
      } catch {}
      this.pendingSeekSec = null;
    } else if (audio && audio.src) {
      // Metadata not in yet (or duration still Infinity): remember the
      // target and apply it on loadedmetadata/durationchange instead
      // of only moving the UI clock, which snapped back on the next
      // timeupdate. Also try the element directly — browsers accept a
      // finite seek target even while duration is Infinity.
      this.pendingSeekSec = target;
      try { audio.currentTime = target; } catch {}
    } else {
      // No element source yet (session preflight, pause-before-start,
      // seek-before-play): the target must still be remembered and
      // applied when playback actually starts, not dropped so the
      // part restarts at 00:00.
      this.pendingSeekSec = target;
    }
    if (wasPlaying) {
      // Hold Playing through seek buffering events (see seekHold).
      this.seekHold = { targetSec: target, untilMs: Date.now() + 15000 };
      this.updateState({
        currentTime: target,
        isPlaying: true,
        isPaused: false,
        isLoading: false,
      });
    } else {
      this.updateState({
        currentTime: target,
        ...(wasPaused ? { isPlaying: false, isPaused: true, isLoading: false } : {}),
      });
    }
  }

  public seekRelative(deltaSeconds: number): void {
    if (!Number.isFinite(deltaSeconds)) return;
    // Base on the element clock when file playback is sounding: the
    // state clock only updates on timeupdate (~4Hz), so rapid +/-10s
    // taps used to collapse into one jump.
    const base =
      this.currentPlaylist.length === 0 &&
      !this.pendingSectionResume &&
      this.sharedAudio &&
      this.sharedAudio.src &&
      Number.isFinite(this.sharedAudio.currentTime)
        ? this.sharedAudio.currentTime
        : this.state.currentTime || 0;
    this.seek(base + deltaSeconds);
  }

  /**
   * Live speed change: applies on the element immediately via
   * playbackRate — never reloads, re-synthesizes, resets the clock
   * or touches transport state. File playback takes the rate
   * directly; synthesis audio (pace baked in at synthesisBaseRate)
   * takes the relative rate, and the next line synthesizes at the
   * new pace. persist=false (listening practice speed, exam mocks
   * forcing 1.0x) never writes the student's saved Voice pace.
   */
  public setPlaybackRate(rate: number, persist: boolean = true): void {
    const clamped = clampSpeakingRate(rate);
    if (persist) { try { setPreferredSpeakingRate(clamped); } catch {} }
    if (this.sharedAudio && this.sharedAudio.src) {
      try {
        this.sharedAudio.playbackRate = this.liveElementRate(clamped);
      } catch {}
    }
    this.updateState({ playbackRate: clamped });
  }

  public setVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, volume));
    if (this.sharedAudio) {
      try {
        this.sharedAudio.volume = clamped;
      } catch {}
    }
    if (this.ambienceGain) {
      try {
        this.ambienceGain.gain.value = 0.06 * clamped;
      } catch {}
    }
    this.updateState({ volume: clamped });
  }

  private stopTimeUpdater() {
    if (this.timeUpdateInterval) {
      clearInterval(this.timeUpdateInterval);
      this.timeUpdateInterval = null;
    }
  }
}

export const audioService = new AudioService();
