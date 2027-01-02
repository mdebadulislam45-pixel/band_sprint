import { useCallback, useEffect, useRef, useState } from 'react';
import { speakBritish, stopSpeech, type SpeakOptions } from '../../utils/britishVoice';
import { subscribePlaybackOwner } from '../../services/playbackArbiter';
import { audioService, cleanSpeechText } from '../../services/audioService';
import {
  isDeviceSpeechAvailable,
  primeDeviceSpeech,
  speakDeviceFallback,
  type DeviceFallbackHandle,
} from '../../services/deviceVoiceFallback';
import { classifyVoiceLabel } from '../../utils/listeningCaptions';
import { getPreferredVoiceGender } from '../../config/voiceConfig';

/**
 * One truthful voice state for lexical surfaces (phrases, idioms,
 * collocations, studio-voice audition).
 *
 * The bug this replaces, repeated on every surface: `setPlayingId(id)`
 * ran BEFORE studio synthesis started, so the button showed a pulsing
 * "playing" icon (and a fake waveform labelled "British Audio") while
 * the clip was still loading — or while the labelled device fallback
 * was what actually spoke. Callbacks were unguarded, so a stale
 * onEnd from a preempted clip could clear the next clip's state, and
 * several surfaces had no stop toggle / no unmount cleanup at all, so
 * audio and its spinner lingered after leaving the page or closing
 * the modal.
 *
 * Here: phase is 'loading' until the audio engine's real onStart,
 * then 'playing'; every callback is generation-guarded; tapping the
 * active item stops it (including while loading); unmount stops
 * practice-owned audio; and if another owner (partner/examiner/exam)
 * preempts practice playback, the state clears instead of lingering.
 * Practice ownership also means a phrase tap can never kill exam
 * audio — the old inferred 'examiner' owner could preempt it.
 */
export interface LexicalVoiceTurn {
  id: string;
  phase: 'loading' | 'playing';
  /** True when what is actually audible is the labelled device voice. */
  deviceFallback?: boolean;
}

export interface LexicalPlayOptions {
  rate?: number;
  speakerId?: string;
  accent?: string;
  gender?: 'male' | 'female';
  deliveryProfile?: SpeakOptions['deliveryProfile'];
  audioCategory?: string;
  synthesisDeadlineMs?: number;
  providerHint?: 'edge-primary';
  /**
   * Studio preview surfaces: if the studio stream and the engine's own
   * device attempt both fail, immediately speak on the labelled device
   * voice (persona pitch/rate/locale) instead of dead-ending on an
   * error. Retry still tries the studio voice first.
   */
  deviceFallbackOnError?: boolean;
  onStart?: () => void;
  onDeviceFallbackStart?: (label: string) => void;
  onError?: (err?: unknown) => void;
}

export function useLexicalVoice() {
  const [voiceTurn, setVoiceTurn] = useState<LexicalVoiceTurn | null>(null);
  // Persistent error + explicit Retry (studio preview "could not
  // stream" was a transient toast with no inline way back).
  const [voiceError, setVoiceError] = useState<{ id: string; message: string } | null>(null);
  const lastPlayRef = useRef<{ id: string; text: string; options: LexicalPlayOptions } | null>(null);
  const [batchStopKey, setBatchStopKey] = useState(0);
  const genRef = useRef(0);
  const turnRef = useRef<LexicalVoiceTurn | null>(null);
  turnRef.current = voiceTurn;
  const singleTextRef = useRef<string | null>(null);
  const deviceFallbackRef = useRef<DeviceFallbackHandle | null>(null);

  const stopDeviceFallback = useCallback(() => {
    deviceFallbackRef.current?.stop();
    deviceFallbackRef.current = null;
  }, []);

  const clearTurn = useCallback(() => {
    genRef.current += 1;
    setVoiceTurn(null);
  }, []);

  const stop = useCallback(() => {
    setVoiceError(null);
    stopDeviceFallback();
    clearTurn();
    // A single-item stop must also stop a batch queue, otherwise the
    // toolbar keeps advancing and re-acquires practice ownership.
    setBatchStopKey((k) => k + 1);
    stopSpeech('practice');
  }, [clearTurn, stopDeviceFallback]);

  // Preemption: another owner took audible speech (partner preview,
  // examiner, exam). Our clip will never call onEnd, so clear now
  // rather than leaving a loading/playing state up forever.
  useEffect(
    () =>
      subscribePlaybackOwner((owner) => {
        if (owner && owner !== 'practice' && turnRef.current) {
          genRef.current += 1;
          stopDeviceFallback();
          setVoiceTurn(null);
        }
      }),
    [stopDeviceFallback]
  );

  // Same-owner preemption: two practice surfaces can be mounted at
  // once (profile studio panel + audition modal). If the other one
  // starts a different clip, ours was preempted and its onEnd may
  // never fire — clear instead of showing loading/playing forever.
  useEffect(
    () =>
      audioService.subscribe((state) => {
        if (
          turnRef.current &&
          singleTextRef.current &&
          state.activeText &&
          state.activeText !== singleTextRef.current &&
          (state.isLoading || state.isPlaying)
        ) {
          genRef.current += 1;
          singleTextRef.current = null;
          stopDeviceFallback();
          setVoiceTurn(null);
        }
      }),
    [stopDeviceFallback]
  );

  // Leaving the surface stops its audio — no voice trailing onto the
  // next page, no state set on an unmounted component.
  useEffect(
    () => () => {
      genRef.current += 1;
      stopDeviceFallback();
      stopSpeech('practice');
    },
    [stopDeviceFallback]
  );

  const play = useCallback(
    (id: string, text: string, options: LexicalPlayOptions = {}) => {
      if (turnRef.current?.id === id) {
        stop();
        return;
      }
      const gen = ++genRef.current;
      lastPlayRef.current = { id, text, options };
      setVoiceError(null);
      singleTextRef.current = cleanSpeechText(text);
      setBatchStopKey((k) => k + 1);
      stopDeviceFallback();
      stopSpeech('practice');
      // Prime device speech inside the tap, after stopping the old
      // clip and before any async wait, so the labelled fallback can
      // speak after the studio deadline instead of instant-failing.
      primeDeviceSpeech();
      audioService.primeSpeechSynthesis();
      setVoiceTurn({ id, phase: 'loading' });
      speakBritish(text, {
        owner: 'practice',
        rate: options.rate,
        speakerId: options.speakerId,
        accent: options.accent,
        gender: options.gender,
        synthesisDeadlineMs: options.synthesisDeadlineMs,
        providerHint: options.providerHint,
        audioCategory: options.audioCategory,
        primeDeviceVoice: true,
        deliveryProfile:
          options.deliveryProfile ||
          (text.trim().split(/\s+/).length <= 6
            ? 'pronunciation_model'
            : 'vocabulary_example'),
        onStart: () => {
          if (gen !== genRef.current) return;
          const kind = classifyVoiceLabel(audioService.getActiveVoiceLabel());
          setVoiceTurn({
            id,
            phase: 'playing',
            deviceFallback: kind === 'device' || kind === 'browser',
          });
          options.onStart?.();
        },
        onEnd: () => {
          if (gen !== genRef.current) return;
          setVoiceTurn(null);
        },
        onError: (err) => {
          if (gen !== genRef.current) return;
          // Studio stream failed/timed out and the engine's own device
          // attempt did not start: speak now on the labelled device
          // voice instead of dead-ending (audit 6.4 previews 0/21).
          // Loading stays up until the fallback provably starts, then
          // Playing (device fallback); tap stops it. Retry replays
          // this same play(), so it tries the studio voice again.
          if (options.deviceFallbackOnError && isDeviceSpeechAvailable()) {
            const handle = speakDeviceFallback(
              text,
              {
                speakerId: options.speakerId,
                gender: options.gender || getPreferredVoiceGender(),
                accent: options.accent,
                rate: options.rate,
              },
              {
                onStart: (label) => {
                  if (gen !== genRef.current) return;
                  setVoiceTurn({ id, phase: 'playing', deviceFallback: true });
                  options.onDeviceFallbackStart?.(label);
                },
                onEnd: () => {
                  if (gen !== genRef.current) return;
                  deviceFallbackRef.current = null;
                  setVoiceTurn(null);
                },
                onError: (fallbackErr) => {
                  if (gen !== genRef.current) return;
                  deviceFallbackRef.current = null;
                  setVoiceTurn(null);
                  setVoiceError({
                    id,
                    message:
                      'Voice did not start — tap Retry voice to try the studio voice again.'
                  });
                  options.onError?.(fallbackErr);
                },
              }
            );
            if (handle) {
              deviceFallbackRef.current = handle;
              return;
            }
          }
          setVoiceTurn(null);
          setVoiceError({
            id,
            message:
              options.deviceFallbackOnError && !isDeviceSpeechAvailable()
                ? 'Studio voice unavailable and this browser has no device voice — tap Retry voice to try the studio voice again.'
                : 'Voice did not start — tap Retry voice (fast voice first, labelled device voice if unavailable).'
          });
          options.onError?.(err);
        }
      });
    },
    [stop, stopDeviceFallback]
  );

  /** LexicalAudioToolbar batch queue: item chosen (still loading). */
  const onBatchActiveChange = useCallback((id: string | null) => {
    genRef.current += 1;
    singleTextRef.current = null;
    setVoiceTurn(id ? { id, phase: 'loading' } : null);
  }, []);

  /** Batch item actually started speaking. */
  const onBatchStart = useCallback((id: string) => {
    setVoiceTurn((prev) => (prev?.id === id ? { id, phase: 'playing' } : prev));
  }, []);

  /** Replay the exact clip that failed (fresh tap = fresh prime). */
  const retry = useCallback(() => {
    const last = lastPlayRef.current;
    if (!last) return;
    setVoiceError(null);
    play(last.id, last.text, last.options);
  }, [play]);

  return {
    voiceTurn,
    voiceError,
    retry,
    activeId: voiceTurn?.id ?? null,
    play,
    stop,
    batchStopKey,
    onBatchActiveChange,
    onBatchStart
  };
}
