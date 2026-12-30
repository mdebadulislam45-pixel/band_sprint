import {
  devicePersonaProsody,
  selectDeviceVoiceForPersona,
  waitForDeviceVoices,
} from '../config/voiceConfig';

/**
 * Audible device-voice fallback for voice preview / partner Hear+reply /
 * Barnaby Listen (audit 6.4: 21 studio previews and 9 partner previews
 * produced no sound and no device fallback; Barnaby ended in
 * synthesis-failed).
 *
 * The studio path (audioService.speakText) already attempts an internal
 * device fallback, but when that utterance is refused/swallowed
 * (pinned voice or locale the engine cannot serve, cancel→speak race,
 * wedged queue) the surfaces dead-ended on an error. This module is the
 * surface-level second chance: primed synchronously on the tap, then —
 * on studio failure/timeout — it speaks immediately with a labelled
 * device voice, retrying down a ladder (persona voice+locale →
 * default voice+locale → default voice, no locale) until one attempt
 * provably starts (onstart/onboundary). It never claims to be the
 * studio voice; callers label it "Playing (device fallback)" and their
 * Retry always re-attempts the studio voice first.
 *
 * Distinctness: pitch/rate come from devicePersonaProsody (unique
 * pitch+rate pair per persona within gender) and the locale from the
 * persona's accent, so previews/partners do not collapse to one voice.
 */

export interface DeviceFallbackPersona {
  speakerId?: string;
  gender: 'male' | 'female';
  /** Persona accent label ('British', 'Australian', …) or a locale. */
  accent?: string;
  /** Explicit locale; wins over accent. */
  locale?: string;
  /** Explicit pitch (Barnaby's locked device pitch); wins over prosody. */
  pitch?: number;
  /** Base rate multiplier (saved pace); persona rate multiplies it. */
  rate?: number;
}

export interface DeviceFallbackCallbacks {
  /** First audible proof. Label is the truthful device-fallback label. */
  onStart?: (label: string) => void;
  onEnd?: () => void;
  /** Every ladder attempt failed to start, or speech is unavailable. */
  onError?: (err: Error) => void;
  /** Word boundary with charIndex relative to the full text. */
  onBoundary?: (charIndex: number, charLength?: number) => void;
}

export interface DeviceFallbackHandle {
  stop: () => void;
}

export const DEVICE_FALLBACK_PLAYING_LABEL = 'Playing (device fallback)';

const ACCENT_LOCALES: Record<string, string> = {
  british: 'en-GB',
  australian: 'en-AU',
  american: 'en-US',
  canadian: 'en-CA',
  irish: 'en-IE',
  'new zealand': 'en-NZ',
  northern: 'en-GB',
  scottish: 'en-GB',
  commonwealth: 'en-ZA',
  bengali: 'bn-BD',
};

/** Accent label (or locale passthrough) → device speech locale. */
export function accentToDeviceLocale(accent?: string): string {
  if (!accent) return 'en-GB';
  if (/^[a-z]{2,3}[-_][A-Za-z]{2,}$/.test(accent.trim())) {
    return accent.trim().replace('_', '-');
  }
  return ACCENT_LOCALES[accent.trim().toLowerCase()] || 'en-GB';
}

/** Distinct pitch/rate/locale a persona gets on the device fallback. */
export function deviceFallbackProsody(persona: DeviceFallbackPersona): {
  pitch: number;
  rate: number;
  locale: string;
} {
  const prosody = devicePersonaProsody(persona.speakerId, persona.gender);
  const baseRate =
    typeof persona.rate === 'number' && isFinite(persona.rate) && persona.rate > 0
      ? persona.rate
      : 1;
  return {
    // Natural band (2026-12-29 robotic verdict): even an explicit
    // persona pitch is clamped near 1.0 — extreme device pitch is
    // the single biggest robotic tell. Persona rate identity is
    // 0.95-1.03; the learner's own pace still multiplies through.
    pitch:
      typeof persona.pitch === 'number' && isFinite(persona.pitch)
        ? persona.gender === 'male'
          ? Math.max(0.92, Math.min(0.98, persona.pitch))
          : Math.max(1.0, Math.min(1.06, persona.pitch))
        : prosody.pitch,
    rate: Math.max(0.8, Math.min(1.3, baseRate * prosody.rate)),
    locale: persona.locale || accentToDeviceLocale(persona.accent),
  };
}

export function isDeviceSpeechAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

let lastPrimeAt = 0;
let lastCancelAt = 0;

/**
 * Prime device speech synchronously inside the tap handler: load the
 * voice list, resume a paused engine, queue one silent utterance so
 * the browser registers user activation. Without this, a fallback
 * queued after the studio wait can be refused. No-op while real
 * speech is already speaking/pending.
 */
export function primeDeviceSpeech(): boolean {
  if (!isDeviceSpeechAvailable()) return false;
  try {
    const synth = window.speechSynthesis;
    try { synth.getVoices(); } catch {}
    if (synth.paused) { try { synth.resume(); } catch {} }
    if (synth.speaking || synth.pending) return false;
    const prime = new SpeechSynthesisUtterance(' ');
    prime.volume = 0;
    prime.rate = 1;
    synth.speak(prime);
    lastPrimeAt = Date.now();
    return true;
  } catch {
    return false;
  }
}

function cancelDeviceSpeech(): void {
  if (!isDeviceSpeechAvailable()) return;
  lastCancelAt = Date.now();
  try { window.speechSynthesis.cancel(); } catch {}
}

/** Sentence-ish chunks; long single utterances wedge/truncate on Android. */
export function chunkDeviceFallbackText(text: string, maxChars = 200): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];
  const sentences = clean.match(/[^.!?]+[.!?]+["'”’)]*\s*|[^.!?]+$/g) || [clean];
  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    const piece = sentence.trim();
    if (!piece) continue;
    if (piece.length > maxChars) {
      if (current) { chunks.push(current); current = ''; }
      // Split long sentences at clause punctuation first: one long
      // utterance flattens device prosody into a robotic monotone,
      // and a mid-word/space cut lands with no pause at all.
      const clauses = piece.match(/[^,;:—–]+[,;:—–]+\s*|[^,;:—–]+$/g) || [piece];
      let rest = '';
      const pushRest = () => { if (rest.trim()) chunks.push(rest.trim()); rest = ''; };
      for (const clause of clauses) {
        const c = clause.trim();
        if (!c) continue;
        if (c.length > maxChars) {
          pushRest();
          let tail = c;
          while (tail.length > maxChars) {
            const cut = tail.lastIndexOf(' ', maxChars);
            const at = cut > maxChars * 0.4 ? cut : maxChars;
            chunks.push(tail.slice(0, at).trim());
            tail = tail.slice(at).trim();
          }
          rest = tail;
        } else if (rest && rest.length + 1 + c.length > maxChars) {
          pushRest();
          rest = c;
        } else {
          rest = rest ? `${rest} ${c}` : c;
        }
      }
      if (rest.trim()) current = rest.trim();
      continue;
    }
    if (current && current.length + 1 + piece.length > maxChars) {
      chunks.push(current);
      current = piece;
    } else {
      current = current ? `${current} ${piece}` : piece;
    }
  }
  if (current) chunks.push(current);
  return chunks.filter(Boolean);
}

const START_WATCHDOG_MS = 2500;
const CANCEL_GUARD_MS = 140;

/**
 * Speak `text` on the labelled device voice. Returns null when
 * speechSynthesis is unavailable (caller shows the honest error);
 * otherwise a handle whose stop() silences it without callbacks.
 * onStart fires only on audible proof, never optimistically.
 */
export function speakDeviceFallback(
  text: string,
  persona: DeviceFallbackPersona,
  callbacks: DeviceFallbackCallbacks = {}
): DeviceFallbackHandle | null {
  if (!isDeviceSpeechAvailable()) return null;
  const chunks = chunkDeviceFallbackText(text);
  if (chunks.length === 0) {
    callbacks.onEnd?.();
    return { stop: () => {} };
  }
  const synth = window.speechSynthesis;
  const { pitch, rate, locale } = deviceFallbackProsody(persona);
  const bangla = /[\u0980-\u09FF]/.test(text);
  const effectiveLocale = bangla ? 'bn-BD' : locale;
  let chosenVoice: SpeechSynthesisVoice | null = null;
  let label = DEVICE_FALLBACK_PLAYING_LABEL;
  const chooseVoice = (voices?: SpeechSynthesisVoice[]) => {
    try {
      chosenVoice = selectDeviceVoiceForPersona(
        persona.speakerId,
        persona.gender,
        effectiveLocale,
        voices
      ).voice;
    } catch {
      chosenVoice = null;
    }
    label = chosenVoice?.name
      ? `${DEVICE_FALLBACK_PLAYING_LABEL} — ${chosenVoice.name}`
      : DEVICE_FALLBACK_PLAYING_LABEL;
  };

  let stopped = false;
  let settled = false;
  let started = false;
  let chunkIndex = 0;
  let chunkOffset = 0;
  let timers: ReturnType<typeof setTimeout>[] = [];

  const clearTimers = () => {
    timers.forEach(clearTimeout);
    timers = [];
  };
  const later = (fn: () => void, ms: number) => {
    timers.push(setTimeout(fn, ms));
  };
  const settle = (cb?: () => void) => {
    if (settled) return;
    settled = true;
    clearTimers();
    cb?.();
  };

  const fireStart = () => {
    if (started || stopped || settled) return;
    started = true;
    callbacks.onStart?.(label);
  };

  // Ladder per chunk: 0 persona voice+locale, 1 default voice+locale,
  // 2 default voice with no locale (engines with no voice for the
  // requested locale answer synthesis-failed instead of substituting).
  const speakChunk = (attempt: number) => {
    if (stopped || settled) return;
    if (chunkIndex >= chunks.length) {
      settle(() => callbacks.onEnd?.());
      return;
    }
    const chunk = chunks[chunkIndex];
    const utt = new SpeechSynthesisUtterance(chunk);
    if (attempt === 0 && chosenVoice) {
      utt.voice = chosenVoice;
      utt.lang = chosenVoice.lang || effectiveLocale;
    } else if (attempt <= 1) {
      utt.lang = effectiveLocale;
    } else {
      utt.lang = '';
    }
    utt.pitch = pitch;
    utt.rate = rate;
    utt.volume = 1;

    let chunkDone = false;
    let chunkStarted = false;
    const requestedAt = Date.now();
    let startedAt = 0;

    const failAttempt = () => {
      if (chunkDone || stopped || settled) return;
      chunkDone = true;
      clearTimers();
      if (attempt < 2) {
        // Reset the engine, wait out the cancel→speak guard, next rung.
        cancelDeviceSpeech();
        try { synth.resume(); } catch {}
        later(() => speakChunk(attempt + 1), CANCEL_GUARD_MS + attempt * 120);
        return;
      }
      cancelDeviceSpeech();
      settle(() =>
        callbacks.onError?.(
          new Error(
            'Device voice did not start. Tap Retry to try the studio voice again.'
          )
        )
      );
    };

    const advance = () => {
      if (chunkDone || stopped || settled) return;
      chunkDone = true;
      clearTimers();
      chunkOffset += chunk.length + 1;
      chunkIndex += 1;
      if (chunkIndex >= chunks.length) {
        settle(() => callbacks.onEnd?.());
      } else {
        later(() => speakChunk(0), 120);
      }
    };

    // A chunk that never starts is a failed attempt, not a silent pass.
    later(() => {
      if (!chunkStarted) failAttempt();
    }, START_WATCHDOG_MS);
    // Started but onend never arrived (wedged end event): advance.
    const words = chunk.split(/\s+/).filter(Boolean).length;
    later(
      () => {
        if (chunkStarted) advance();
      },
      Math.max(6000, (words * 650) / Math.max(0.5, rate) + 5000)
    );

    utt.onstart = () => {
      if (stopped || settled) return;
      chunkStarted = true;
      startedAt = Date.now();
      fireStart();
    };
    utt.onboundary = (event) => {
      if (stopped || settled) return;
      if (!chunkStarted) {
        chunkStarted = true;
        startedAt = Date.now();
        fireStart();
      }
      const charIndex =
        chunkOffset + (typeof event.charIndex === 'number' ? event.charIndex : 0);
      callbacks.onBoundary?.(
        charIndex,
        typeof event.charLength === 'number' ? event.charLength : undefined
      );
    };
    utt.onend = () => {
      if (chunkDone || stopped || settled) return;
      const soundedMs = chunkStarted
        ? Date.now() - startedAt
        : Date.now() - requestedAt;
      // Instant end on a multi-word chunk never sounded (cancel race).
      if (words > 2 && soundedMs < 300) {
        failAttempt();
        return;
      }
      if (!chunkStarted) {
        chunkStarted = true;
        fireStart();
      }
      advance();
    };
    utt.onerror = () => {
      if (chunkDone || stopped || settled) return;
      if (!chunkStarted) {
        failAttempt();
        return;
      }
      // Heard part of the chunk; move on rather than dead-ending.
      advance();
    };

    const queueUtterance = () => {
      if (stopped || settled || chunkDone) return;
      try {
        if (synth.paused) synth.resume();
        synth.speak(utt);
      } catch {
        failAttempt();
      }
    };
    // Chrome drops an utterance queued in the same tick after cancel().
    const sinceCancel = Date.now() - lastCancelAt;
    if (sinceCancel < CANCEL_GUARD_MS) {
      later(queueUtterance, CANCEL_GUARD_MS - sinceCancel + 20);
    } else {
      queueUtterance();
    }
  };

  // Clear a wedged queue left by the failed studio attempt — but queue
  // behind a just-primed silent utterance so tap activation survives.
  const primePending =
    Date.now() - lastPrimeAt < 3000 && (synth.pending || synth.speaking);
  if ((synth.speaking || synth.pending) && !primePending) {
    cancelDeviceSpeech();
  }
  // Android loads the voice list async (often one local default
  // first): wait briefly for Google/network voices before choosing,
  // instead of collapsing every persona onto that default.
  void waitForDeviceVoices().then((voices) => {
    if (stopped || settled) return;
    chooseVoice(voices.length ? voices : undefined);
    speakChunk(0);
  });

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      settled = true;
      clearTimers();
      cancelDeviceSpeech();
    },
  };
}
