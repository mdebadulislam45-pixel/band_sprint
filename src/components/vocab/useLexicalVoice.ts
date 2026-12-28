import { useCallback, useEffect, useRef, useState } from 'react';
import { speakBritish, stopSpeech, type SpeakOptions } from '../../utils/britishVoice';
import { subscribePlaybackOwner } from '../../services/playbackArbiter';
import { audioService, cleanSpeechText } from '../../services/audioService';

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
}

export interface LexicalPlayOptions {
  rate?: number;
  speakerId?: string;
  accent?: string;
  gender?: 'male' | 'female';
  deliveryProfile?: SpeakOptions['deliveryProfile'];
  synthesisDeadlineMs?: number;
  providerHint?: 'edge-primary';
  onStart?: () => void;
  onError?: (err?: unknown) => void;
}

export function useLexicalVoice() {
  const [voiceTurn, setVoiceTurn] = useState<LexicalVoiceTurn | null>(null);
  const [batchStopKey, setBatchStopKey] = useState(0);
  const genRef = useRef(0);
  const turnRef = useRef<LexicalVoiceTurn | null>(null);
  turnRef.current = voiceTurn;
  const singleTextRef = useRef<string | null>(null);

  const clearTurn = useCallback(() => {
    genRef.current += 1;
    setVoiceTurn(null);
  }, []);

  const stop = useCallback(() => {
    clearTurn();
    // A single-item stop must also stop a batch queue, otherwise the
    // toolbar keeps advancing and re-acquires practice ownership.
    setBatchStopKey((k) => k + 1);
    stopSpeech('practice');
  }, [clearTurn]);

  // Preemption: another owner took audible speech (partner preview,
  // examiner, exam). Our clip will never call onEnd, so clear now
  // rather than leaving a loading/playing state up forever.
  useEffect(
    () =>
      subscribePlaybackOwner((owner) => {
        if (owner && owner !== 'practice' && turnRef.current) {
          genRef.current += 1;
          setVoiceTurn(null);
        }
      }),
    []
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
          setVoiceTurn(null);
        }
      }),
    []
  );

  // Leaving the surface stops its audio — no voice trailing onto the
  // next page, no state set on an unmounted component.
  useEffect(
    () => () => {
      genRef.current += 1;
      stopSpeech('practice');
    },
    []
  );

  const play = useCallback(
    (id: string, text: string, options: LexicalPlayOptions = {}) => {
      if (turnRef.current?.id === id) {
        stop();
        return;
      }
      const gen = ++genRef.current;
      singleTextRef.current = cleanSpeechText(text);
      setBatchStopKey((k) => k + 1);
      stopSpeech('practice');
      setVoiceTurn({ id, phase: 'loading' });
      speakBritish(text, {
        owner: 'practice',
        rate: options.rate,
        speakerId: options.speakerId,
        accent: options.accent,
        gender: options.gender,
        synthesisDeadlineMs: options.synthesisDeadlineMs,
        providerHint: options.providerHint,
        deliveryProfile:
          options.deliveryProfile ||
          (text.trim().split(/\s+/).length <= 6
            ? 'pronunciation_model'
            : 'partner_conversation'),
        onStart: () => {
          if (gen !== genRef.current) return;
          setVoiceTurn({ id, phase: 'playing' });
          options.onStart?.();
        },
        onEnd: () => {
          if (gen !== genRef.current) return;
          setVoiceTurn(null);
        },
        onError: (err) => {
          if (gen !== genRef.current) return;
          setVoiceTurn(null);
          options.onError?.(err);
        }
      });
    },
    [stop]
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

  return {
    voiceTurn,
    activeId: voiceTurn?.id ?? null,
    play,
    stop,
    batchStopKey,
    onBatchActiveChange,
    onBatchStart
  };
}
