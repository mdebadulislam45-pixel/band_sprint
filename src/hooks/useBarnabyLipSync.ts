import { useCallback, useEffect, useRef, useState } from 'react';
import { audioService } from '../services/audioService';
import { BARNABY_VOICE_PROFILE } from '../config/voiceConfig';
import {
  acquirePlayback,
  getActivePlaybackOwner,
  stopPlaybackOwner,
  type PlaybackLease
} from '../services/playbackArbiter';
import {
  buildTtsCacheKey,
  FAST_VOICE_SYNTHESIS_DEADLINE_MS,
  isLocallySignedInForStudio,
} from '../services/ttsClient';
import {
  isDeviceSpeechAvailable,
  primeDeviceSpeech,
  speakDeviceFallback,
  type DeviceFallbackHandle,
} from '../services/deviceVoiceFallback';

/**
 * Safety stop for a Barnaby reply, scaled to the reply itself: a long
 * reply is never cut at a fixed 22s. Uses real audio duration when
 * known, otherwise a conservative words-per-second estimate.
 */
export function barnabySafetyTimeoutMs(text: string, durationSec?: number): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const estimatedMs = (words / 2.0) * 1000 + 10_000;
  const durationMs =
    durationSec && isFinite(durationSec) && durationSec > 0
      ? durationSec * 1000 + 8_000
      : 0;
  return Math.min(10 * 60_000, Math.max(15_000, estimatedMs, durationMs));
}
import {
  BARNABY_AUDIO_RMS_EVENT,
  BARNABY_VOICE_LABEL_EVENT,
  classifySpectrumToViseme,
  decodeAudioRmsEnvelope,
  emitBarnabyAudioRms,
  emitBarnabyVoiceLabel,
  sampleAudioEnvelopeAtTime,
  type BarnabyAudioRmsDetail,
  type BarnabyFiveViseme,
  type DecodedAudioRmsEnvelope,
} from '../utils/barnabyAudioEvents';

export type { BarnabyAudioRmsDetail, BarnabyFiveViseme };
export {
  BARNABY_AUDIO_RMS_EVENT,
  BARNABY_VOICE_LABEL_EVENT,
  emitBarnabyAudioRms,
  emitBarnabyVoiceLabel,
};

/** Granular 8-step mouth shape index driven by amplitude bands + Web Speech onboundary phonemes */
export type BarnabyMouthShapeIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface BarnabyMouthShapeSpec {
  index: BarnabyMouthShapeIndex;
  viseme: BarnabyFiveViseme;
  label: string;
  minAmplitude: number;
  maxAmplitude: number;
  jawOpen: number;
  lipWidth: number;
  lipRound: number;
  cheekPuff: number;
  smileLift: number;
}

export const MOUTH_AMPLITUDE_TO_VISEME_TABLE: readonly BarnabyMouthShapeSpec[] = [
  {
    index: 0,
    viseme: 'rest',
    label: 'rest-closed',
    minAmplitude: 0,
    maxAmplitude: 0.06,
    jawOpen: 0,
    lipWidth: 1.0,
    lipRound: 0,
    cheekPuff: 0,
    smileLift: 0.12,
  },
  {
    index: 1,
    viseme: 'soft-consonant',
    label: 'soft-bilabial-press',
    minAmplitude: 0.06,
    maxAmplitude: 0.18,
    jawOpen: 0.11,
    lipWidth: 0.94,
    lipRound: 0.12,
    cheekPuff: 0.12,
    smileLift: 0.16,
  },
  {
    index: 2,
    viseme: 'soft-consonant',
    label: 'soft-alveolar-part',
    minAmplitude: 0.18,
    maxAmplitude: 0.3,
    jawOpen: 0.24,
    lipWidth: 0.99,
    lipRound: 0.16,
    cheekPuff: 0.2,
    smileLift: 0.22,
  },
  {
    index: 3,
    viseme: 'wide-ee',
    label: 'wide-ee-spread',
    minAmplitude: 0.3,
    maxAmplitude: 0.52,
    jawOpen: 0.38,
    lipWidth: 1.26,
    lipRound: 0.06,
    cheekPuff: 0.32,
    smileLift: 0.72,
  },
  {
    index: 4,
    viseme: 'open-ah',
    label: 'open-ah-mid',
    minAmplitude: 0.44,
    maxAmplitude: 0.66,
    jawOpen: 0.64,
    lipWidth: 1.04,
    lipRound: 0.22,
    cheekPuff: 0.24,
    smileLift: 0.28,
  },
  {
    index: 5,
    viseme: 'open-ah',
    label: 'open-ah-peak',
    minAmplitude: 0.66,
    maxAmplitude: 1.0,
    jawOpen: 0.92,
    lipWidth: 1.1,
    lipRound: 0.2,
    cheekPuff: 0.34,
    smileLift: 0.32,
  },
  {
    index: 6,
    viseme: 'round-oh',
    label: 'round-oh-mid',
    minAmplitude: 0.32,
    maxAmplitude: 0.62,
    jawOpen: 0.52,
    lipWidth: 0.74,
    lipRound: 0.88,
    cheekPuff: 0.74,
    smileLift: 0.14,
  },
  {
    index: 7,
    viseme: 'round-oh',
    label: 'round-oo-puff',
    minAmplitude: 0.62,
    maxAmplitude: 1.0,
    jawOpen: 0.66,
    lipWidth: 0.64,
    lipRound: 0.98,
    cheekPuff: 0.96,
    smileLift: 0.1,
  },
] as const;

export function mapAmplitudeToVisemeShape(
  amplitude: number,
  hintViseme?: BarnabyFiveViseme
): BarnabyMouthShapeSpec {
  const amp = Math.max(0, Math.min(1, amplitude));
  if (amp < 0.055 || hintViseme === 'rest') {
    return MOUTH_AMPLITUDE_TO_VISEME_TABLE[0];
  }

  if (hintViseme === 'round-oh') {
    if (amp >= 0.62) return MOUTH_AMPLITUDE_TO_VISEME_TABLE[7];
    if (amp >= 0.22) return MOUTH_AMPLITUDE_TO_VISEME_TABLE[6];
    return MOUTH_AMPLITUDE_TO_VISEME_TABLE[2];
  }

  if (hintViseme === 'wide-ee') {
    if (amp >= 0.68) return MOUTH_AMPLITUDE_TO_VISEME_TABLE[5];
    if (amp >= 0.22) return MOUTH_AMPLITUDE_TO_VISEME_TABLE[3];
    return MOUTH_AMPLITUDE_TO_VISEME_TABLE[2];
  }

  if (hintViseme === 'open-ah') {
    if (amp >= 0.66) return MOUTH_AMPLITUDE_TO_VISEME_TABLE[5];
    if (amp >= 0.34) return MOUTH_AMPLITUDE_TO_VISEME_TABLE[4];
    return MOUTH_AMPLITUDE_TO_VISEME_TABLE[2];
  }

  if (hintViseme === 'soft-consonant') {
    if (amp >= 0.58) return MOUTH_AMPLITUDE_TO_VISEME_TABLE[4];
    if (amp >= 0.18) return MOUTH_AMPLITUDE_TO_VISEME_TABLE[2];
    return MOUTH_AMPLITUDE_TO_VISEME_TABLE[1];
  }

  // Amplitude-only fallback curve across indices 1..5
  if (amp < 0.18) return MOUTH_AMPLITUDE_TO_VISEME_TABLE[1];
  if (amp < 0.32) return MOUTH_AMPLITUDE_TO_VISEME_TABLE[2];
  if (amp < 0.48) return MOUTH_AMPLITUDE_TO_VISEME_TABLE[3];
  if (amp < 0.68) return MOUTH_AMPLITUDE_TO_VISEME_TABLE[4];
  return MOUTH_AMPLITUDE_TO_VISEME_TABLE[5];
}

export interface BarnabyLipSyncState {
  isSpeaking: boolean;
  viseme: BarnabyFiveViseme;
  /** Granular mouth-shape index [0..7] triggered by amplitude & onboundary events */
  mouthShapeIndex: BarnabyMouthShapeIndex;
  /** Normalized smoothed RMS volume [0..1] */
  rms: number;
  /** Mouth aperture opening weight [0..1] */
  jawOpen: number;
  /** Horizontal mouth stretch factor [0.64..1.28] */
  lipWidth: number;
  /** Lip rounding factor for 'round-oh' [0..1] */
  lipRound: number;
  /** Soft 2.5D cheek puff / smile lift [0..1] (peaks on 'round-oh') */
  cheekPuff: number;
  /** Stressed-syllable impulse [0..1] driving 3-5 deg head nod, ear perk & eye-squint smile */
  syllableStress: number;
}

export type BarnabyVoiceState = 'idle' | 'loading' | 'playing' | 'error';

export interface UseBarnabyLipSyncOptions {
  onSpeakingChange?: (isSpeaking: boolean) => void;
  onLipSyncChange?: (state: BarnabyLipSyncState) => void;
  onVoiceStateChange?: (state: BarnabyVoiceState, label: string | null) => void;
}

export interface UseBarnabyLipSyncResult {
  lipSync: BarnabyLipSyncState;
  speak: (text: string) => void;
  stop: () => void;
  voiceLabel: string | null;
  voiceState: BarnabyVoiceState;
  /** True while the labelled device fallback is what is audible. */
  voiceDeviceFallback: boolean;
}

// Audio RMS and voice-label event constants/emitters are imported & re-exported above.

const INITIAL_LIP_SYNC_STATE: BarnabyLipSyncState = {
  isSpeaking: false,
  viseme: 'rest',
  mouthShapeIndex: 0,
  rms: 0,
  jawOpen: 0,
  lipWidth: 1,
  lipRound: 0,
  cheekPuff: 0,
  syllableStress: 0,
};

function cleanTextForSpeech(text: string): string {
  return text
    .replace(/\*[^*]+\*/g, '')
    .replace(
      /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}✦☕✨💖🌟✍️🎯🏆☀️⚡🌙]/gu,
      ''
    )
    .replace(/~+/g, '')
    .replace(/\.{2,}/g, '. ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Classifies a word/syllable character slice into one of the 5 feline visemes
 * based on English vowel/consonant articulatory features.
 */
function classifyTextSliceToViseme(slice: string): BarnabyFiveViseme {
  const lower = slice.toLowerCase();
  if (/oo|ou|ow|au|oa|[ouqw]/.test(lower) && !/^(e|i|a)/.test(lower)) {
    return 'round-oh';
  }
  if (/ee|ea|ey|ay|ie|[ei]/.test(lower)) {
    return 'wide-ee';
  }
  if (/[a]/.test(lower)) {
    return 'open-ah';
  }
  if (/[ou]/.test(lower)) {
    return 'round-oh';
  }
  if (/[a-z]/.test(lower)) {
    return 'soft-consonant';
  }
  return 'rest';
}

interface BoundaryPhonemeCue {
  atMs: number;
  viseme: BarnabyFiveViseme;
  ampBias: number;
}

/**
 * Expands a single Web Speech onboundary word into 1-4 timed sub-syllable phoneme cues
 * so Barnaby cycles naturally through consonant press -> vowel aperture -> trailing sound.
 */
function buildWordVisemeTimeline(wordSlice: string): BoundaryPhonemeCue[] {
  const clean = wordSlice.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) {
    return [{ atMs: 0, viseme: 'rest', ampBias: 0.1 }];
  }

  const tokens = clean.match(/(?:oo|ou|ow|au|oa|ee|ea|ey|ay|[aeiouy]|[^aeiouy]+)/g) || [clean];
  const cues: BoundaryPhonemeCue[] = [];
  const stepMs = Math.max(58, Math.min(96, Math.round(280 / Math.max(1, tokens.length))));

  for (let i = 0; i < Math.min(4, tokens.length); i++) {
    const tok = tokens[i];
    const viseme = classifyTextSliceToViseme(tok);
    const ampBias =
      viseme === 'round-oh'
        ? tok.length >= 2
          ? 0.74
          : 0.56
        : viseme === 'open-ah'
        ? 0.72
        : viseme === 'wide-ee'
        ? 0.46
        : 0.22;
    cues.push({
      atMs: i * stepMs,
      viseme,
      ampBias,
    });
  }

  return cues;
}

// classifySpectrumToViseme imported from ../utils/barnabyAudioEvents

function shapeSpecToTargets(spec: BarnabyMouthShapeSpec, rms: number) {
  const amp = Math.max(0, Math.min(1, rms));
  const puffBonus = spec.viseme === 'round-oh' ? 0.14 * amp : 0;
  return {
    jawOpen: Math.min(1, spec.jawOpen * (0.65 + amp * 0.42)),
    lipWidth: spec.lipWidth,
    lipRound: spec.lipRound,
    cheekPuff: Math.min(1, spec.cheekPuff * (0.72 + amp * 0.34) + puffBonus),
  };
}

// Global single-voice lock so FloatingBarnaby, BarnabyTutorDrawer, or rapid clicks never overlap audio
let activeBarnabyGlobalStop: (() => void) | null = null;

export function stopAllBarnabyVoices(): void {
  // Owner-scoped: Barnaby's stop can never kill exam audio.
  const active = getActivePlaybackOwner();
  if (active === 'barnaby') {
    stopPlaybackOwner('barnaby');
    return;
  }
  if (!active && activeBarnabyGlobalStop) {
    try {
      activeBarnabyGlobalStop();
    } catch {}
    activeBarnabyGlobalStop = null;
  }
}

export function useBarnabyLipSync(
  options: UseBarnabyLipSyncOptions = {}
): UseBarnabyLipSyncResult {
  const { onSpeakingChange, onLipSyncChange, onVoiceStateChange } = options;

  const [lipSync, setLipSync] = useState<BarnabyLipSyncState>(INITIAL_LIP_SYNC_STATE);
  const [voiceLabel, setVoiceLabel] = useState<string | null>(null);
  const [voiceState, setVoiceState] = useState<BarnabyVoiceState>('idle');
  const [voiceDeviceFallback, setVoiceDeviceFallback] = useState(false);
  const voiceLabelRef = useRef<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number>(0);
  const safetyTimerRef = useRef<number | null>(null);
  const sessionIdRef = useRef<number>(0);
  const decodedEnvelopeRef = useRef<DecodedAudioRmsEnvelope | null>(null);
  const leaseRef = useRef<PlaybackLease | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const deviceFallbackRef = useRef<DeviceFallbackHandle | null>(null);

  const callbacksRef = useRef({ onSpeakingChange, onLipSyncChange, onVoiceStateChange });
  callbacksRef.current = { onSpeakingChange, onLipSyncChange, onVoiceStateChange };
  const setVoice = useCallback(
    (state: BarnabyVoiceState, label: string | null, deviceFallback = false) => {
      setVoiceState(state);
      setVoiceDeviceFallback(deviceFallback);
      if (label !== null) { voiceLabelRef.current = label; setVoiceLabel(label); }
      callbacksRef.current.onVoiceStateChange?.(state, label);
    },
    []
  );

  // Dynamic articulation state inside animation loop
  const synthStateRef = useRef({
    boundaryBoost: 0,
    stressBoost: 0,
    currentViseme: 'rest' as BarnabyFiveViseme,
    currentMouthShapeIndex: 0 as BarnabyMouthShapeIndex,
    wordCueQueue: [] as BoundaryPhonemeCue[],
    boundaryOriginTs: 0,
    smoothedRms: 0,
    smoothedJaw: 0,
    smoothedWidth: 1,
    smoothedRound: 0,
    smoothedCheek: 0,
    smoothedStress: 0,
    externalRms: 0,
    externalViseme: 'rest' as BarnabyFiveViseme,
    externalActive: false,
    lastSyllableTime: 0,
  });

  const stopLoop = useCallback(() => {
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    decodedEnvelopeRef.current = null;
    const s = synthStateRef.current;
    s.boundaryBoost = 0;
    s.stressBoost = 0;
    s.currentViseme = 'rest';
    s.currentMouthShapeIndex = 0;
    s.wordCueQueue = [];
    s.boundaryOriginTs = 0;
    s.smoothedRms = 0;
    s.smoothedJaw = 0;
    s.smoothedWidth = 1;
    s.smoothedRound = 0;
    s.smoothedCheek = 0;
    s.smoothedStress = 0;
    s.externalRms = 0;
    s.externalViseme = 'rest';

    setLipSync(INITIAL_LIP_SYNC_STATE);
    callbacksRef.current.onLipSyncChange?.(INITIAL_LIP_SYNC_STATE);
  }, []);

  const stopLocalOnly = useCallback(() => {
    // Invalidate any pending async callbacks from earlier utterances.
    // Owner-scoped: only Barnaby's own element/synthesis/lease is
    // touched — exam audio is never cancelled from here.
    sessionIdRef.current += 1;
    stopLoop();
    if (abortRef.current) {
      try { abortRef.current.abort(); } catch {}
      abortRef.current = null;
    }
    if (audioRef.current) {
      try {
        audioRef.current.onplay = null;
        audioRef.current.onpause = null;
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch {}
    }
    deviceFallbackRef.current?.stop();
    deviceFallbackRef.current = null;
    setVoiceDeviceFallback(false);
    try {
      audioService.stopOwner('barnaby');
    } catch {}
    if (leaseRef.current) {
      const lease = leaseRef.current;
      leaseRef.current = null;
      lease.release();
    }
    if (safetyTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    emitBarnabyVoiceLabel(voiceLabelRef.current, false);
    setVoiceState((prev) => (prev === 'error' ? prev : 'idle'));
    callbacksRef.current.onSpeakingChange?.(false);
  }, [stopLoop]);

  const stop = useCallback(() => {
    if (activeBarnabyGlobalStop === stopLocalOnly) {
      activeBarnabyGlobalStop = null;
    }
    stopLocalOnly();
  }, [stopLocalOnly]);

  const startLoop = useCallback((sourceMode: 'audio' | 'speech_synthesis' | 'external') => {
    if (typeof window === 'undefined') return;
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
    }

    const analyser = analyserRef.current;
    const timeBins = analyser ? new Uint8Array(analyser.fftSize) : null;
    const freqBins = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;

    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;
      const s = synthStateRef.current;

      let rawRms = 0;
      let targetViseme: BarnabyFiveViseme = 'rest';

      const audioEl = audioRef.current;
      const isElementSilentOrPaused = Boolean(
        sourceMode === 'audio' && (!audioEl || audioEl.paused || audioEl.ended)
      );

      if (isElementSilentOrPaused) {
        rawRms = 0;
        targetViseme = 'rest';
      } else if (
        sourceMode === 'audio' &&
        analyser &&
        timeBins &&
        freqBins &&
        audioCtxRef.current?.state === 'running'
      ) {
        analyser.getByteTimeDomainData(timeBins);
        let sumSq = 0;
        for (let i = 0; i < timeBins.length; i++) {
          const norm = (timeBins[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rmsVal = Math.sqrt(sumSq / timeBins.length);
        rawRms = Math.min(1, Math.max(0, (rmsVal - 0.012) / 0.16));

        analyser.getByteFrequencyData(freqBins);
        targetViseme = classifySpectrumToViseme(rawRms, freqBins);

        // If hardware/CORS output yields flat zeroes on analyser while decoded PCM envelope has real speech energy,
        // read true acoustic waveform amplitude directly from the decoded audio buffer at currentTime.
        if (
          rmsVal < 0.002 &&
          decodedEnvelopeRef.current &&
          audioEl &&
          isFinite(audioEl.currentTime)
        ) {
          const sampled = sampleAudioEnvelopeAtTime(
            decodedEnvelopeRef.current,
            audioEl.currentTime
          );
          rawRms = sampled.rms;
          targetViseme = sampled.viseme;
        }

        if (rawRms > s.smoothedRms + 0.14 && now - s.lastSyllableTime > 260) {
          s.stressBoost = Math.min(1, 0.65 + rawRms * 0.35);
          s.lastSyllableTime = now;
        }
      } else if (sourceMode === 'audio') {
        if (decodedEnvelopeRef.current && audioEl && isFinite(audioEl.currentTime)) {
          const sampled = sampleAudioEnvelopeAtTime(
            decodedEnvelopeRef.current,
            audioEl.currentTime
          );
          rawRms = sampled.rms;
          targetViseme = sampled.viseme;
          if (rawRms > s.smoothedRms + 0.14 && now - s.lastSyllableTime > 260) {
            s.stressBoost = Math.min(1, 0.65 + rawRms * 0.35);
            s.lastSyllableTime = now;
          }
        } else {
          rawRms = 0;
          targetViseme = 'rest';
        }
      } else if (sourceMode === 'external') {
        rawRms = s.externalActive ? Math.min(1, Math.max(0, s.externalRms)) : 0;
        if (rawRms < 0.055) {
          targetViseme = 'rest';
        } else if (s.externalViseme !== 'rest') {
          targetViseme = s.externalViseme;
        } else {
          targetViseme =
            rawRms < 0.17 ? 'soft-consonant' : rawRms >= 0.24 ? 'open-ah' : 'soft-consonant';
        }
        if (rawRms > s.smoothedRms + 0.14 && now - s.lastSyllableTime > 260) {
          s.stressBoost = Math.min(1, 0.65 + rawRms * 0.35);
          s.lastSyllableTime = now;
        }
      } else {
        // Web Speech API speech_synthesis mode: driven strictly by real word/boundary phoneme cues (no fixed-rate sine wave)
        s.boundaryBoost *= Math.pow(0.05, dt);
        let activeCueAmp = 0;
        let withinWordWindow = false;
        if (s.wordCueQueue.length > 0 && s.boundaryOriginTs > 0) {
          const elapsedInWord = Math.max(0, now - s.boundaryOriginTs);
          const lastCueAtMs = s.wordCueQueue[s.wordCueQueue.length - 1]?.atMs ?? 0;
          if (elapsedInWord <= lastCueAtMs + 165) {
            withinWordWindow = true;
            let chosenCue = s.wordCueQueue[0];
            for (let i = 0; i < s.wordCueQueue.length; i++) {
              if (elapsedInWord >= s.wordCueQueue[i].atMs) {
                chosenCue = s.wordCueQueue[i];
              } else {
                break;
              }
            }
            s.currentViseme = chosenCue.viseme;
            activeCueAmp = chosenCue.ampBias;
          } else {
            s.currentViseme = 'rest';
          }
        }
        rawRms = withinWordWindow ? Math.min(1, Math.max(0, s.boundaryBoost * activeCueAmp)) : 0;
        targetViseme =
          rawRms < 0.055
            ? 'rest'
            : s.currentViseme !== 'rest'
            ? s.currentViseme
            : rawRms > 0.32
            ? 'open-ah'
            : 'soft-consonant';
      }

      s.stressBoost *= Math.pow(0.035, dt);

      const mappedSpec = mapAmplitudeToVisemeShape(rawRms, targetViseme);
      s.currentMouthShapeIndex = mappedSpec.index;

      const targets = shapeSpecToTargets(mappedSpec, rawRms);
      const blendFast = 1 - Math.exp(-22 * dt);
      const blendMed = 1 - Math.exp(-15 * dt);

      s.smoothedRms += (rawRms - s.smoothedRms) * blendFast;
      s.smoothedJaw += (targets.jawOpen - s.smoothedJaw) * blendFast;
      s.smoothedWidth += (targets.lipWidth - s.smoothedWidth) * blendMed;
      s.smoothedRound += (targets.lipRound - s.smoothedRound) * blendMed;
      s.smoothedCheek += (targets.cheekPuff - s.smoothedCheek) * blendMed;
      s.smoothedStress += (s.stressBoost - s.smoothedStress) * blendMed;

      const nextState: BarnabyLipSyncState = {
        isSpeaking: true,
        viseme: mappedSpec.viseme,
        mouthShapeIndex: mappedSpec.index,
        rms: s.smoothedRms,
        jawOpen: s.smoothedJaw,
        lipWidth: s.smoothedWidth,
        lipRound: s.smoothedRound,
        cheekPuff: s.smoothedCheek,
        syllableStress: s.smoothedStress,
      };

      setLipSync(nextState);
      callbacksRef.current.onLipSyncChange?.(nextState);

      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
  }, []);

  // Listen to optional external audio RMS events from other BandSprint audio players
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onExternalRms = (e: Event) => {
      const detail = (e as CustomEvent<BarnabyAudioRmsDetail>).detail;
      if (!detail) return;
      const s = synthStateRef.current;
      s.externalRms = typeof detail.rms === 'number' ? Math.max(0, Math.min(1, detail.rms)) : 0;
      if (detail.viseme) {
        s.externalViseme = detail.viseme;
      } else if (s.externalRms < 0.055) {
        s.externalViseme = 'rest';
      }
      if (detail.active && !s.externalActive) {
        s.externalActive = true;
        callbacksRef.current.onSpeakingChange?.(true);
        startLoop('external');
      } else if (!detail.active && s.externalActive) {
        s.externalActive = false;
        stopLoop();
        callbacksRef.current.onSpeakingChange?.(false);
      }
    };
    window.addEventListener(BARNABY_AUDIO_RMS_EVENT, onExternalRms);
    return () => window.removeEventListener(BARNABY_AUDIO_RMS_EVENT, onExternalRms);
  }, [startLoop, stopLoop]);

  const speak = useCallback(
    (rawText: string) => {
      if (typeof window === 'undefined') return;
      const cleaned = cleanTextForSpeech(rawText);
      if (!cleaned || cleaned.length < 2) return;

      stopLocalOnly();
      // Arbiter: acquiring Barnaby ownership stops any other Barnaby
      // instance / practice speech; exam audio locks Barnaby out.
      const lease = acquirePlayback('barnaby', () => {
        if (leaseRef.current === lease) {
          leaseRef.current = null;
          stopLocalOnly();
        }
      });
      if (!lease) {
        const label = 'Exam audio is playing, so Barnaby will stay quiet until it finishes.';
        voiceLabelRef.current = label;
        setVoiceLabel(label);
        emitBarnabyVoiceLabel(label, false);
        callbacksRef.current.onSpeakingChange?.(false);
        return;
      }
      leaseRef.current = lease;
      activeBarnabyGlobalStop = stopLocalOnly;
      // Prime device speech synchronously on the Listen tap so the
      // labelled fallback can speak after the studio wait instead of
      // being refused once the gesture has expired.
      primeDeviceSpeech();
      audioService.primeSpeechSynthesis();
      setVoice('loading', 'Loading Barnaby studio voice…');

      const mySessionId = sessionIdRef.current;
      let fallbackUsed = false;

      const armSafetyTimer = (durationSec?: number) => {
        if (safetyTimerRef.current !== null) window.clearTimeout(safetyTimerRef.current);
        safetyTimerRef.current = window.setTimeout(() => {
          if (mySessionId === sessionIdRef.current) stop();
        }, barnabySafetyTimeoutMs(cleaned, durationSec));
      };

      const failStudio = (label: string) => {
        if (mySessionId !== sessionIdRef.current) return;
        setVoice('error', label);
        emitBarnabyVoiceLabel(label, false);
        callbacksRef.current.onSpeakingChange?.(false);
        stop();
        // stop() preserves error state; re-assert label for drawer/bubble.
        setVoice('error', label);
      };

      const fallbackToWebSpeech = (labelOverride?: string) => {
        if (mySessionId !== sessionIdRef.current || fallbackUsed) return;
        // Studio failure/timeout must still be audible for signed-in
        // users too (audit 6.4: Barnaby synthesis-failed dead end).
        // The device voice is labelled as not Barnaby's studio voice;
        // tapping Listen again retries the studio voice first.
        if (!isDeviceSpeechAvailable()) {
          failStudio(
            'Studio voice unavailable and this browser has no device voice — tap Listen to retry the studio voice.'
          );
          return;
        }
        fallbackUsed = true;

        // Guarantee HTML5 audio is completely silenced before falling
        // back to device speech.
        if (audioRef.current) {
          try {
            audioRef.current.onplay = null;
            audioRef.current.onpause = null;
            audioRef.current.onended = null;
            audioRef.current.onerror = null;
            audioRef.current.pause();
            audioRef.current.currentTime = 0;
          } catch {}
        }

        const fbLabel =
          labelOverride ||
          "Device fallback used — not Barnaby's studio voice. Tap Listen to retry the studio voice.";
        const handle = speakDeviceFallback(
          cleaned,
          {
            speakerId: 'speaker_barnaby',
            gender: BARNABY_VOICE_PROFILE.gender,
            accent: BARNABY_VOICE_PROFILE.accent,
            locale: BARNABY_VOICE_PROFILE.locale,
            pitch: 0.92, // Barnaby male pitch split on single-voice devices
            rate: 1,
          },
          {
            onStart: () => {
              if (mySessionId !== sessionIdRef.current) return;
              setVoice('playing', fbLabel, true);
              emitBarnabyVoiceLabel(fbLabel, true);
              const s = synthStateRef.current;
              const firstWordMatch = cleaned.slice(0, 18).match(/^\S+/);
              const firstWord = firstWordMatch ? firstWordMatch[0] : cleaned.slice(0, 6);
              const cues = buildWordVisemeTimeline(firstWord);
              s.wordCueQueue = cues;
              s.boundaryOriginTs = performance.now();
              s.boundaryBoost = 0.86;
              s.stressBoost = 0.78;
              s.currentViseme = cues[0]?.viseme ?? classifyTextSliceToViseme(firstWord);
              s.currentMouthShapeIndex = mapAmplitudeToVisemeShape(
                cues[0]?.ampBias ?? 0.6,
                s.currentViseme
              ).index;
              callbacksRef.current.onSpeakingChange?.(true);
              startLoop('speech_synthesis');
              armSafetyTimer();
            },
            onBoundary: (idx, charLength) => {
              if (mySessionId !== sessionIdRef.current) return;
              const s = synthStateRef.current;
              let len = typeof charLength === 'number' && charLength > 0 ? charLength : 0;
              if (len === 0) {
                const tail = cleaned.slice(idx);
                const nextSpace = tail.search(/\s/);
                len = nextSpace > 0 ? nextSpace : Math.min(10, tail.length);
              }
              const wordSlice = cleaned.slice(idx, idx + len);
              const cues = buildWordVisemeTimeline(wordSlice);
              const initialCue = cues[0];
              const initialSpec = mapAmplitudeToVisemeShape(
                initialCue?.ampBias ?? 0.62,
                initialCue?.viseme ?? classifyTextSliceToViseme(wordSlice)
              );
              s.wordCueQueue = cues;
              s.boundaryOriginTs = performance.now();
              s.boundaryBoost = 0.96;
              s.currentViseme = initialSpec.viseme;
              s.currentMouthShapeIndex = initialSpec.index;
              if (wordSlice.trim().length >= 4 || performance.now() - s.lastSyllableTime > 360) {
                s.stressBoost = 0.95;
                s.lastSyllableTime = performance.now();
              }
              // Progress re-arms the safety stop for the remaining text.
              if (safetyTimerRef.current !== null) window.clearTimeout(safetyTimerRef.current);
              safetyTimerRef.current = window.setTimeout(() => {
                if (mySessionId === sessionIdRef.current) stop();
              }, barnabySafetyTimeoutMs(cleaned.slice(idx)));
            },
            onEnd: () => {
              if (mySessionId === sessionIdRef.current) stop();
            },
            onError: () => {
              if (mySessionId === sessionIdRef.current) {
                failStudio('Voice did not start — tap Listen to retry the studio voice.');
              }
            },
          }
        );
        if (!handle) {
          failStudio(
            'Studio voice unavailable and this browser has no device voice — tap Listen to retry the studio voice.'
          );
          return;
        }
        deviceFallbackRef.current = handle;
      };

      const request = audioService.buildTtsRequest(
        cleaned,
        'speaker_barnaby',
        BARNABY_VOICE_PROFILE.gender,
        1.0,
        { deliveryProfile: 'barnaby_companion' }
      );

      let audio = audioRef.current;
      if (!audio) {
        audio = new Audio();
        audio.crossOrigin = 'anonymous';
        (audio as any).playsInline = true;
        audio.setAttribute('webkit-playsinline', 'true');
        audioRef.current = audio;
      }

      try {
        if (!audioCtxRef.current) {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          if (AudioCtx) {
            audioCtxRef.current = new AudioCtx();
          }
        }
        if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => {});
        }
        if (audioCtxRef.current && !mediaSourceRef.current) {
          mediaSourceRef.current = audioCtxRef.current.createMediaElementSource(audio);
          analyserRef.current = audioCtxRef.current.createAnalyser();
          analyserRef.current.fftSize = 256;
          analyserRef.current.smoothingTimeConstant = 0.6;
          mediaSourceRef.current.connect(analyserRef.current);
          analyserRef.current.connect(audioCtxRef.current.destination);
        }
      } catch {
        // Safe fallback if browser blocks Web Audio capture
      }

      const playResolvedAudio = (audioSrc: string, resolvedVoiceLabel: string) => {
        if (mySessionId !== sessionIdRef.current || !audio) return;

        decodedEnvelopeRef.current = null;
        void decodeAudioRmsEnvelope(audioSrc, audioCtxRef.current).then((envelope) => {
          if (mySessionId === sessionIdRef.current && envelope) {
            decodedEnvelopeRef.current = envelope;
          }
        });

        setVoice('loading', resolvedVoiceLabel);
        emitBarnabyVoiceLabel(resolvedVoiceLabel, true);

        audio.src = audioSrc;
        audio.preload = 'auto';

        audio.onplay = () => {
          if (mySessionId !== sessionIdRef.current) {
            try {
              audio?.pause();
            } catch {}
            return;
          }
          if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
            void audioCtxRef.current.resume().catch(() => {});
          }
          setVoice('playing', resolvedVoiceLabel);
          emitBarnabyVoiceLabel(resolvedVoiceLabel, true);

          synthStateRef.current.stressBoost = 0.72;
          callbacksRef.current.onSpeakingChange?.(true);
          startLoop('audio');
          armSafetyTimer(audio?.duration);
        };

        audio.onpause = () => {
          if (mySessionId === sessionIdRef.current && audio?.ended !== true) {
            stopLoop();
            emitBarnabyVoiceLabel(resolvedVoiceLabel, false);
            callbacksRef.current.onSpeakingChange?.(false);
          }
        };

        audio.onloadedmetadata = () => {
          if (mySessionId === sessionIdRef.current) armSafetyTimer(audio.duration);
        };
        audio.onended = () => {
          if (mySessionId === sessionIdRef.current) stop();
        };
        audio.onerror = () => {
          if (mySessionId === sessionIdRef.current) fallbackToWebSpeech();
        };

        void (async () => {
          // Resume AudioContext before play: a suspended context would
          // silence the media-element source routed through it.
          if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
            await audioCtxRef.current.resume().catch(() => {});
          }
          if (
            audioCtxRef.current &&
            audioCtxRef.current.state !== 'running' &&
            mediaSourceRef.current
          ) {
            try {
              mediaSourceRef.current.disconnect();
              mediaSourceRef.current.connect(audioCtxRef.current.destination);
            } catch {}
          }
          if (mySessionId !== sessionIdRef.current) return;
          await audio.play();
        })().catch((err: unknown) => {
          if (mySessionId !== sessionIdRef.current) return;
          const errName = (err as { name?: string } | null)?.name;
          if (errName === 'AbortError') return;
          fallbackToWebSpeech();
        });
      };

      const cached = audioService.getCachedAudio(buildTtsCacheKey(request));
      if (cached) {
        playResolvedAudio(cached.audioSrc, cached.voiceLabel);
        return;
      }

      void (async () => {
        abortRef.current = new AbortController();
        const fetched = await audioService.fetchAudioWithTelemetry(
          request,
          'British English',
          { signal: abortRef.current.signal, owner: 'barnaby', deadlineMs: FAST_VOICE_SYNTHESIS_DEADLINE_MS }
        );
        if (mySessionId !== sessionIdRef.current) return;
        if (!fetched.audioSrc) {
          // Logged-in users must always hear Barnaby: studio failure
          // falls back to labelled device voice, never silent fail.
          fallbackToWebSpeech(fetched.authRequired
            ? (isLocallySignedInForStudio() ? 'Studio voice reconnecting — device fallback used, not Barnaby\'s studio voice. Tap Listen to retry the studio voice.' : fetched.voiceLabel)
            : undefined);
          return;
        }
        playResolvedAudio(fetched.audioSrc, fetched.voiceLabel);
      })();
    },
    [setVoice, startLoop, stop, stopLocalOnly, stopLoop]
  );

  useEffect(() => {
    return () => {
      stop();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [stop]);

  return {
    lipSync,
    speak,
    stop,
    voiceLabel,
    voiceState,
    voiceDeviceFallback,
  };
}
