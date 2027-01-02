import { audioService, IELTS_SPEAKERS, SpeakerDefinition, DialogueLine, assignDialogueSpeakerId } from '../services/audioService';
import { speakBanglaCue } from './banglaSpeech';
import { audioManager } from '../services/AudioManager';
import {
  selectBestDeviceVoice,
  getPreferredVoiceGender,
  getPreferredAccent,
  getPreferredAccentLocale,
  getPreferredStudioSpeakerId,
  resolveSpeakerForAccentAndGender,
  OfficialIELTSAccent,
  BritishRegionalAccent,
  resolveRegionalExaminerSpeaker
} from '../config/voiceConfig';
import { SpeechDeliveryProfileId, inferSpeechDeliveryProfile } from '../config/speechDirection';
import {
  acquirePlayback,
  getActivePlaybackOwner,
  stopPlaybackOwner,
  type PlaybackOwner
} from '../services/playbackArbiter';
import { inferGenderFromLabel } from '../config/voiceTruth';

export { IELTS_SPEAKERS, audioService };
export type { SpeakerDefinition, DialogueLine, BritishRegionalAccent };

/**
 * Returns the globally cached natural British voice
 */
export function getBestBritishVoice(): SpeechSynthesisVoice | null {
  return selectBestDeviceVoice(getPreferredVoiceGender(), getPreferredAccentLocale()).voice;
}

export interface SpeakOptions {
  owner?: PlaybackOwner;
  rate?: number;
  pitch?: number;
  gender?: 'male' | 'female';
  speakerId?: string;
  accent?: string;
  regionalAccent?: BritishRegionalAccent;
  deliveryProfile?: SpeechDeliveryProfileId;
  audioCategory?: string;
  /** Short bound before labelled device fallback (preview fast path). */
  synthesisDeadlineMs?: number;
  providerHint?: 'edge-primary';
  /** Prime device speechSynthesis on the tap (see audioService). */
  primeDeviceVoice?: boolean;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (err?: any) => void;
  onBoundary?: (charIndex: number, elapsedTime?: number) => void;
}

/**
 * Checks whether the browser supports the native Web Speech API (speechSynthesis).
 */
export function isWebSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

/**
 * Owner-scoped stop. With no owner it stops examiner/practice/Bangla/
 * device/Barnaby playback but never exam-locked audio — a vocab stop
 * button cannot kill a listening exam. Exam teardown passes 'exam'.
 */
export function stopSpeech(owner?: PlaybackOwner): void {
  if (owner) {
    if (!audioService.stopOwner(owner)) {
      stopPlaybackOwner(owner);
    }
    return;
  }
  const active = getActivePlaybackOwner();
  if (active === 'exam') return;
  if (active) {
    if (!audioService.stopOwner(active)) {
      stopPlaybackOwner(active);
    }
    return;
  }
  // No arbiter owner: only this service's own idle state to reset.
  if (audioService.getActiveOwner() !== 'exam') {
    audioService.stop();
  }
  audioManager.stopAll();
}

const ACCENT_LOCALES: Record<string, string> = {
  British: 'en-GB',
  Australian: 'en-AU',
  American: 'en-US',
  Canadian: 'en-CA',
  'New Zealand': 'en-NZ',
  Irish: 'en-IE',
  'en-GB': 'en-GB',
  'en-AU': 'en-AU',
  'en-US': 'en-US',
  'en-CA': 'en-CA',
  'en-NZ': 'en-NZ',
  'en-IE': 'en-IE'
};

/**
 * Speaks a word or short phrase directly using the browser's Web Speech
 * API, applying the one preferred gender and preferred accent locale
 * (vocab/idioms/Daily Sprint pronunciation). Labelled as device voice;
 * arbitrated so it never overlaps or kills exam audio.
 */

export const BANGLA_SCRIPT_RE = /[\u0980-\u09FF]/;
/** Split mixed text into Bangla / non-Bangla runs for correct routing. */
export function splitBanglaSegments(text: string): Array<{ bangla: boolean; text: string }> {
  const parts = text.split(/([\u0980-\u09FF][\u0980-\u09FF\s।,;:!?'"()\-0-9]*)/g).filter((s) => s.trim());
  return parts.map((s) => ({ bangla: BANGLA_SCRIPT_RE.test(s), text: s.trim() }));
}
function speakMixedBangla(text: string, options: SpeakOptions, english: (t: string, o: SpeakOptions) => void): boolean {
  if (!BANGLA_SCRIPT_RE.test(text)) return false;
  const segments = splitBanglaSegments(text);
  let i = 0;
  const next = () => {
    if (i >= segments.length) { options.onEnd?.(); return; }
    const seg = segments[i++];
    if (seg.bangla) {
      // Bangla is routed to the Bangla voice, never silently stripped.
      speakBanglaCue(seg.text, { speaker: options.gender, speed: options.rate, onStart: i === 1 ? options.onStart : undefined, onEnd: next });
    } else {
      english(seg.text, { ...options, onEnd: next });
    }
  };
  next();
  return true;
}

export function speakWithWebSpeech(text: string, options: SpeakOptions = {}): boolean {
  // Partner-level audio everywhere: this legacy name used to mean raw
  // device speechSynthesis for vocab/idioms/phrases (32 surfaces) — the
  // same flat voice Imran reported. Now studio Gemini natural delivery
  // via speakBritish; device voice only as audioService's labelled
  // fallback when studio is unavailable.
  if (!text.trim()) { options.onEnd?.(); return false; }
  const words = text.trim().split(/\s+/).length;
  speakBritish(text, {
    ...options,
    deliveryProfile: options.deliveryProfile || (words <= 6 ? 'pronunciation_model' : 'partner_conversation'),
    rate: options.rate ?? 1.0
  });
  return true;
}

/**
 * Speaks a single text passage using the studio-mastered multi-accent neural MP3 stream.
 * Respects explicit `options.speakerId`, `options.accent`, `options.regionalAccent`, and `options.gender`,
 * falling back seamlessly to the candidate's Profile Accent & Professional Studio Voice preference.
 */
export function speakBritish(text: string, options: SpeakOptions = {}): void {
  if (speakMixedBangla(text, options, (seg, o) => speakBritish(seg, o))) return;
  const cleanText = text.trim();
  if (!cleanText) {
    options.onEnd?.();
    return;
  }

  const preferredAccent = getPreferredAccent();
  const preferredStudioSpeaker = getPreferredStudioSpeakerId();

  let targetSpeakerId = options.speakerId;
  if (!targetSpeakerId) {
    if (options.accent && ['British', 'Australian', 'American', 'Canadian', 'New Zealand', 'Irish'].includes(options.accent)) {
      targetSpeakerId = resolveSpeakerForAccentAndGender(
        options.accent as OfficialIELTSAccent,
        options.gender || getPreferredVoiceGender()
      );
    } else if (options.gender) {
      targetSpeakerId = resolveSpeakerForAccentAndGender(preferredAccent, options.gender);
    } else {
      targetSpeakerId = preferredStudioSpeaker;
    }
  }

  const speakerDef = targetSpeakerId ? IELTS_SPEAKERS[targetSpeakerId] : undefined;
  const resolvedGender: 'male' | 'female' =
    options.gender || speakerDef?.gender || getPreferredVoiceGender();

  if (options.regionalAccent) {
    const regional = resolveRegionalExaminerSpeaker(resolvedGender, options.regionalAccent);
    targetSpeakerId = regional.speakerId;
  }

  const inferredProfile: SpeechDeliveryProfileId =
    options.deliveryProfile ||
    (targetSpeakerId === 'speaker_barnaby'
      ? 'barnaby_companion'
      : cleanText.split(/\s+/).length <= 3
      ? 'pronunciation_model'
      : /meaning:|definition:|example:|idiom:|phrase:/i.test(cleanText)
      ? 'vocabulary_example'
      : cleanText.endsWith('?')
      ? 'examiner_question'
      : 'natural_conversation');

  audioService
    .speakText(cleanText, targetSpeakerId, {
      owner: options.owner,
      rate: options.rate,
      // Pitch reaches the device-voice fallback; studio audio keeps the
      // persona's own pitch (disclosed on the persona card).
      pitch: options.pitch,
      gender: resolvedGender,
      accent: options.accent || options.regionalAccent || speakerDef?.accent || preferredAccent,
      deliveryProfile: inferredProfile,
      audioCategory: options.audioCategory,
      synthesisDeadlineMs: options.synthesisDeadlineMs,
      providerHint: options.providerHint,
      primeDeviceVoice: options.primeDeviceVoice,
      onStart: options.onStart,
      onEnd: options.onEnd,
      onError: options.onError
    })
    .catch((err) => {
      options.onError?.(err);
    });
}

/**
 * Speaks a multi-speaker dialogue sequentially while preserving each turn's
 * distinct male/female speaker identity (`speaker_04` Arthur vs `speaker_05` Clara, etc.).
 */
export function speakDialogue(
  lines: Array<{
    speaker: string;
    speakerId?: string;
    gender?: 'male' | 'female';
    text: string;
    pauseAfterMs?: number;
    deliveryProfile?: SpeechDeliveryProfileId;
  }>,
  options: {
    owner?: PlaybackOwner;
    onLineChange?: (index: number, speaker: string) => void;
    onEnd?: () => void;
    onError?: () => void;
  } = {}
): void {
  const speakerIdByLabel = new Map<string, string>();
  const usedSpeakerIds = new Set<string>();
  const mappedLines: DialogueLine[] = lines.map((line, index) => {
    const inferredGender: 'male' | 'female' =
      line.gender ||
      (line.speakerId && IELTS_SPEAKERS[line.speakerId]?.gender) ||
      inferGenderFromLabel(line.speaker) ||
      (index % 2 === 0 ? 'male' : 'female');

    if (line.speakerId) { speakerIdByLabel.set(line.speaker, line.speakerId); usedSpeakerIds.add(line.speakerId); }
    const resolvedSpeakerId =
      line.speakerId ||
      speakerIdByLabel.get(line.speaker) ||
      (() => { const id = assignDialogueSpeakerId(line.speaker, inferredGender, usedSpeakerIds); speakerIdByLabel.set(line.speaker, id); return id; })();

    return {
      speakerId: resolvedSpeakerId,
      speakerName: line.speaker,
      gender: inferredGender,
      text: line.text,
      pauseAfterMs: line.pauseAfterMs || 450,
      deliveryProfile:
        line.deliveryProfile ||
        inferSpeechDeliveryProfile({
          text: line.text,
          speaker: line.speaker,
          speakerId: resolvedSpeakerId
        })
    };
  });

  audioService
    .playDialogueSequentially(mappedLines, {
      owner: options.owner,
      onLineStart: (idx, line) => {
        options.onLineChange?.(idx, line.speakerName || 'Examiner');
      },
      onComplete: () => {
        options.onEnd?.();
      },
      onError: () => {
        options.onError?.();
      }
    })
    .catch(() => {
      options.onError?.();
    });
}
