/**
 * VOICE WAVE4 — shared microphone / speech-recognition capture rules.
 *
 * One place for the invariants every Speaking surface must hold:
 *  - AEC + noise suppression + auto-gain on every mic stream (examiner
 *    TTS / beeps must not bleed into the candidate recording).
 *  - Transcript accumulation that survives Chrome recognition restarts:
 *    a restarted session reports a fresh `event.results` list, so finals
 *    from the previous session are committed, never wiped.
 *  - Bounded restart with exponential backoff — no immediate-restart
 *    loops when recognition keeps ending (no-speech / network).
 *  - STT language preference: en-GB (IELTS English) or bn-BD
 *    (Bangla / Banglish practice). Strict exam rooms stay en-GB.
 *  - Mixed Bangla+English text is never stripped by tokenizers.
 *  - Honest acoustic proxy scores: no floored percentages.
 */

/** Mic constraints for every getUserMedia call that records speech. */
export interface MicAudioConstraints {
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
}

export const MIC_AUDIO_CONSTRAINTS: MicAudioConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

export function micStreamConstraints(): { audio: MicAudioConstraints } {
  return { audio: { ...MIC_AUDIO_CONSTRAINTS } };
}

/** Hard cap for a single candidate recording (Part 2 long turn is 2 min). */
export const MAX_RECORDING_MS = 10 * 60_000;

// ---------------------------------------------------------------------------
// Transcript accumulation across recognition restarts
// ---------------------------------------------------------------------------

export interface RecognitionResultLike {
  isFinal: boolean;
  transcript: string;
}

/**
 * Accumulates final transcript segments across recognition sessions.
 * Chrome ends recognition on pauses; the restarted session's result list
 * starts empty, so rebuilding the transcript from `event.results` alone
 * wipes everything said before the restart. This accumulator commits
 * each session's finals and only replaces the live interim tail.
 */
export class TranscriptAccumulator {
  private committed = '';
  private sessionFinals = new Map<number, string>();
  private interim = '';

  reset(): void {
    this.committed = '';
    this.sessionFinals.clear();
    this.interim = '';
  }

  /** Seed with already-committed text (e.g. earlier turns in one capture). */
  seed(text: string): void {
    this.reset();
    this.committed = (text || '').trim();
  }

  /**
   * Ingest one onresult event. `results` is the session's full result
   * list; finals are keyed by index so re-delivered finals never double.
   */
  ingest(results: ArrayLike<RecognitionResultLike>): { finalText: string; fullText: string } {
    let interim = '';
    for (let i = 0; i < results.length; i++) {
      const item = results[i];
      const text = (item?.transcript || '').trim();
      if (!text) continue;
      if (item.isFinal) {
        this.sessionFinals.set(i, text);
      } else {
        interim = interim ? `${interim} ${text}` : text;
      }
    }
    this.interim = interim;
    return { finalText: this.finalText(), fullText: this.fullText() };
  }

  /** Call when a recognition session ends and a new one will start. */
  commitSession(): void {
    this.committed = this.finalText();
    this.sessionFinals.clear();
    this.interim = '';
  }

  finalText(): string {
    const session = [...this.sessionFinals.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, text]) => text)
      .join(' ');
    return [this.committed, session].filter(Boolean).join(' ').trim();
  }

  fullText(): string {
    return [this.finalText(), this.interim].filter(Boolean).join(' ').trim();
  }
}

/** Adapt a Web Speech API onresult event to accumulator input. */
export function recognitionResultsFromEvent(event: any): RecognitionResultLike[] {
  const out: RecognitionResultLike[] = [];
  const results = event?.results;
  if (!results) return out;
  for (let i = 0; i < results.length; i++) {
    out.push({
      isFinal: Boolean(results[i]?.isFinal),
      transcript: String(results[i]?.[0]?.transcript || ''),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Bounded recognition restart with backoff
// ---------------------------------------------------------------------------

export const MAX_RECOGNITION_RESTARTS = 8;

export function recognitionRestartDelayMs(attempt: number): number {
  const safe = Math.max(0, Math.floor(attempt));
  return Math.min(4000, 250 * 2 ** safe);
}

/**
 * Restart guard: at most MAX_RECOGNITION_RESTARTS consecutive restarts,
 * each delayed with exponential backoff. A real result resets the count.
 * Fatal errors (denied / no device) block restarting entirely.
 */
export class RecognitionRestartGuard {
  private attempts = 0;
  private fatal = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  get restartAttempts(): number {
    return this.attempts;
  }

  get isFatal(): boolean {
    return this.fatal;
  }

  get exhausted(): boolean {
    return this.attempts >= MAX_RECOGNITION_RESTARTS;
  }

  markFatal(): void {
    this.fatal = true;
    this.cancelPending();
  }

  /** A genuine recognition result proves the session is healthy again. */
  noteResult(): void {
    this.attempts = 0;
  }

  reset(): void {
    this.attempts = 0;
    this.fatal = false;
    this.cancelPending();
  }

  cancelPending(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /**
   * Schedule one restart. Returns false (and calls onExhausted once the
   * cap is hit) instead of restarting immediately or forever.
   */
  scheduleRestart(restart: () => void, onExhausted?: () => void): boolean {
    if (this.fatal) return false;
    if (this.exhausted) {
      onExhausted?.();
      return false;
    }
    const delay = recognitionRestartDelayMs(this.attempts);
    this.attempts += 1;
    this.cancelPending();
    this.timer = setTimeout(() => {
      this.timer = null;
      restart();
    }, delay);
    return true;
  }
}

// ---------------------------------------------------------------------------
// STT language preference (en-GB IELTS vs bn-BD Bangla/Banglish practice)
// ---------------------------------------------------------------------------

export type SttLanguage = 'en-GB' | 'bn-BD';

export const STT_LANGUAGE_STORAGE_KEY = 'bandsprint_stt_language_v1';

export const STT_LANGUAGE_OPTIONS: Array<{
  id: SttLanguage;
  label: string;
  hint: string;
}> = [
  {
    id: 'en-GB',
    label: 'English (en-GB)',
    hint: 'IELTS Speaking recognition. Bangla words may be misheard.',
  },
  {
    id: 'bn-BD',
    label: 'Bangla / Banglish (bn-BD)',
    hint: 'Hears Bangla and Banglish practice speech. English words may come back in Bangla script — exam rooms stay en-GB.',
  },
];

export function normalizeSttLanguage(raw: unknown): SttLanguage {
  return raw === 'bn-BD' ? 'bn-BD' : 'en-GB';
}

export function loadSttLanguage(): SttLanguage {
  try {
    if (typeof localStorage !== 'undefined') {
      return normalizeSttLanguage(localStorage.getItem(STT_LANGUAGE_STORAGE_KEY));
    }
  } catch {}
  return 'en-GB';
}

export function saveSttLanguage(lang: SttLanguage): SttLanguage {
  const clean = normalizeSttLanguage(lang);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STT_LANGUAGE_STORAGE_KEY, clean);
    }
  } catch {}
  return clean;
}

// ---------------------------------------------------------------------------
// Mixed Bangla + English text (never stripped)
// ---------------------------------------------------------------------------

const MIXED_WORD_RE = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;

/** Word tokens keeping Bangla script (and any other script) intact. */
export function tokenizeMixedText(text: string): string[] {
  return (text || '').toLowerCase().match(MIXED_WORD_RE) || [];
}

export function countMixedWords(text: string): number {
  return tokenizeMixedText(text).length;
}

export function containsBanglaScript(text: string): boolean {
  return /[\u0980-\u09FF]/.test(text || '');
}

// ---------------------------------------------------------------------------
// Honest acoustic helpers
// ---------------------------------------------------------------------------

/**
 * Intonation-variation proxy from measured pitch/centroid variance.
 * No floor: near-zero variance scores near zero. This is a spectral
 * proxy, not a pronunciation or intonation judgement — label it so.
 */
export function expressivenessProxyScore(varianceHz: number | null | undefined): number | null {
  if (varianceHz === null || varianceHz === undefined || !Number.isFinite(varianceHz)) {
    return null;
  }
  return Math.max(0, Math.min(98, Math.round(varianceHz * 1.15)));
}

export const ACOUSTIC_PROXY_LABEL =
  'Mic variation proxy (spectral estimate — not a pronunciation score)';

/** Real mic meter level 0-100 from measured RMS; silence reads 0. */
export function micLevelFromRms(rms: number): number {
  if (!Number.isFinite(rms) || rms <= 0) return 0;
  return Math.min(100, Math.round(rms * 360));
}

export interface MicSignalAssessment {
  usable: boolean;
  reason: 'ok' | 'silent' | 'too-quiet';
  message: string;
  peakRms: number;
  activeFrames: number;
}

/**
 * Silent-recording rejection from measured frame RMS values: a capture
 * with no frame above the speech floor is silence, however large the
 * encoded blob is (room tone / muted mic still encodes bytes).
 */
export function assessMicSignal(frameRms: readonly number[]): MicSignalAssessment {
  const SPEECH_FLOOR_RMS = 0.018;
  let peakRms = 0;
  let activeFrames = 0;
  for (const rms of frameRms) {
    if (!Number.isFinite(rms)) continue;
    if (rms > peakRms) peakRms = rms;
    if (rms >= SPEECH_FLOOR_RMS) activeFrames += 1;
  }
  if (activeFrames === 0) {
    return {
      usable: false,
      reason: 'silent',
      message:
        'No speech signal was detected — the recording is silent. Check the microphone input, unmute, and record again.',
      peakRms,
      activeFrames,
    };
  }
  if (activeFrames < 3) {
    return {
      usable: false,
      reason: 'too-quiet',
      message:
        'Only a brief, very quiet signal was detected. Move closer to the microphone and record a full answer.',
      peakRms,
      activeFrames,
    };
  }
  return { usable: true, reason: 'ok', message: '', peakRms, activeFrames };
}

/** Resume a suspended AudioContext (iOS Safari starts them suspended). */
export async function resumeAudioContext(
  ctx: { state: string; resume: () => Promise<void> } | null | undefined
): Promise<void> {
  try {
    if (ctx && ctx.state === 'suspended') await ctx.resume();
  } catch {}
}
