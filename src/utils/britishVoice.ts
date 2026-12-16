import { audioService, IELTS_SPEAKERS, SpeakerDefinition, DialogueLine } from '../services/audioService';
import { audioManager } from '../services/AudioManager';
import {
  selectBestDeviceMaleVoice,
  selectBestDeviceFemaleVoice,
  getPreferredVoiceGender,
  getPreferredAccent,
  getPreferredStudioSpeakerId,
  resolveSpeakerForAccentAndGender,
  OfficialIELTSAccent,
  BritishRegionalAccent,
  resolveRegionalExaminerSpeaker
} from '../config/voiceConfig';
import { SpeechDeliveryProfileId, inferSpeechDeliveryProfile } from '../config/speechDirection';

export { IELTS_SPEAKERS, audioService };
export type { SpeakerDefinition, DialogueLine, BritishRegionalAccent };

/**
 * Returns the globally cached natural British voice
 */
export function getBestBritishVoice(): SpeechSynthesisVoice | null {
  return selectBestDeviceMaleVoice().voice;
}

export interface SpeakOptions {
  rate?: number;
  pitch?: number;
  gender?: 'male' | 'female';
  speakerId?: string;
  accent?: string;
  regionalAccent?: BritishRegionalAccent;
  deliveryProfile?: SpeechDeliveryProfileId;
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
 * Stops any ongoing speech or audio playback immediately
 */
export function stopSpeech(): void {
  audioManager.stopAll();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser speechSynthesis cancel quirks
    }
  }
}

/**
 * Speaks a word or short phrase directly using the browser's Web Speech API
 * (`window.speechSynthesis` + `SpeechSynthesisUtterance`), preferring British `en-GB`
 * voices and falling back to studio TTS only when Web Speech API is unavailable.
 */
export function speakWithWebSpeech(text: string, options: SpeakOptions = {}): boolean {
  const cleanText = text.replace(/[\u0980-\u09FF]+/g, '').trim();
  if (!cleanText) {
    options.onEnd?.();
    return false;
  }

  if (!isWebSpeechSupported()) {
    speakBritish(cleanText, options);
    return false;
  }

  audioManager.stopAll();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      const synth = window.speechSynthesis;
      if (synth.speaking || synth.pending || synth.paused) {
        if (synth.paused) {
          synth.resume();
        }
        synth.cancel();
      }
    } catch {
      // Ignore browser speechSynthesis cancel quirks
    }
  }

  const gender = options.gender || getPreferredVoiceGender();
  const selection =
    gender === 'female' ? selectBestDeviceFemaleVoice() : selectBestDeviceMaleVoice();
  const chosenVoice = selection.voice;

  const utterance = new SpeechSynthesisUtterance(cleanText);
  if (chosenVoice) {
    utterance.voice = chosenVoice;
    utterance.lang = chosenVoice.lang || 'en-GB';
  } else {
    utterance.lang = 'en-GB';
  }

  const requestedRate = typeof options.rate === 'number' && isFinite(options.rate)
    ? Math.max(0.55, Math.min(1.3, options.rate))
    : 0.94;
  utterance.rate = requestedRate;
  utterance.pitch =
    typeof options.pitch === 'number' && isFinite(options.pitch) ? options.pitch : 1.0;

  let settled = false;
  const wordCount = cleanText.split(/\s+/).length;
  const safetyTimeoutMs = Math.max(4500, wordCount * 900 + 2500);
  const safetyTimer = window.setTimeout(() => {
    if (!settled) {
      settled = true;
      options.onEnd?.();
    }
  }, safetyTimeoutMs);

  const finish = (cb?: () => void) => {
    if (settled) return;
    settled = true;
    window.clearTimeout(safetyTimer);
    cb?.();
  };

  utterance.onstart = () => {
    if (!settled) {
      options.onStart?.();
    }
  };

  if (options.onBoundary) {
    utterance.onboundary = (ev: SpeechSynthesisEvent) => {
      if (!settled && typeof ev.charIndex === 'number') {
        options.onBoundary?.(ev.charIndex, ev.elapsedTime);
      }
    };
  }

  utterance.onend = () => {
    finish(options.onEnd);
  };

  utterance.onerror = (err) => {
    finish(() => {
      if (options.onError) {
        options.onError(err);
      } else {
        options.onEnd?.();
      }
    });
  };

  try {
    const synth = window.speechSynthesis;
    if (synth.paused) {
      synth.resume();
    }
    synth.speak(utterance);
    return true;
  } catch (err) {
    finish(() => options.onError?.(err));
    return false;
  }
}

/**
 * Speaks a single text passage using the studio-mastered multi-accent neural MP3 stream.
 * Respects explicit `options.speakerId`, `options.accent`, `options.regionalAccent`, and `options.gender`,
 * falling back seamlessly to the candidate's Profile Accent & Professional Studio Voice preference.
 */
export function speakBritish(text: string, options: SpeakOptions = {}): void {
  const cleanText = text.replace(/[\u0980-\u09FF]+/g, '').trim();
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
      rate: options.rate,
      gender: resolvedGender,
      accent: options.accent || options.regionalAccent || speakerDef?.accent || preferredAccent,
      deliveryProfile: inferredProfile,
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
    onLineChange?: (index: number, speaker: string) => void;
    onEnd?: () => void;
    onError?: () => void;
  } = {}
): void {
  const mappedLines: DialogueLine[] = lines.map((line, index) => {
    const inferredGender: 'male' | 'female' =
      line.gender ||
      (line.speakerId && IELTS_SPEAKERS[line.speakerId]?.gender) ||
      (/clara|charlotte|sonia|libby|female|woman|sarah|emily|natasha|molly|alice|beatrice/i.test(line.speaker)
        ? 'female'
        : /arthur|thomas|oliver|ryan|william|liam|connor|mitchell|male|man|george|professor|officer/i.test(line.speaker)
        ? 'male'
        : index % 2 === 0
        ? 'male'
        : 'female');

    const preferredAccent = getPreferredAccent();
    const resolvedSpeakerId =
      line.speakerId || resolveSpeakerForAccentAndGender(preferredAccent, inferredGender);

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
