import {
  formatAudioVoiceLabel,
  type AudioVoiceTelemetry,
} from '../services/audioService';

export interface DialogueTurn {
  index: number;
  speaker: string;
  text: string;
  isNarrator?: boolean;
  speakerIdOverride?: string;
}

const VOICE_PERSONA_LABELS: Record<string, string> = {
  speaker_04: 'Arthur · British RP Male',
  speaker_05: 'Clara · British RP Female',
  speaker_01: 'Thomas · British Male',
  speaker_02: 'Libby · British Female',
  speaker_03: 'Alistair · Senior British Male',
  speaker_17: 'Oliver · UK Broadcast Narrator',
  speaker_18: 'Eleanor · British Academic Female',
  speaker_uk_northern_m: 'Liam · Northern UK Male',
  speaker_uk_northern_f: 'Hannah · Northern UK Female',
  speaker_06: 'William · Australian Male',
  speaker_07: 'Natasha · Australian Female',
  speaker_21: 'Freya · Australian Lecturer',
  speaker_11: 'Liam · Canadian Male',
  speaker_12: 'Clara · Canadian Female',
  speaker_13: 'Mitchell · New Zealand Male',
  speaker_14: 'Molly · New Zealand Female',
  speaker_15: 'Connor · Irish Male',
  speaker_16: 'Emily · Irish Female',
  speaker_09: 'Christopher · American Male',
  speaker_10: 'Jenny · American Female',
};

/**
 * Splits a multi-turn listening script ("Receptionist: ...\nStudent: ...") into discrete speaker turns.
 * Falls back gracefully to sentence chunks for monologues without explicit speaker labels.
 */
export function parseDialogueTurns(script: string): DialogueTurn[] {
  const raw = String(script ?? '').trim();
  if (!raw) return [];

  const lines = raw
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const turns: DialogueTurn[] = [];
  for (const line of lines) {
    const match = line.match(/^([A-Za-z][A-Za-z0-9\s.'()-]{0,28}):\s+(.+)$/);
    if (match) {
      const sp = match[1].trim();
      const lower = sp.toLowerCase();
      turns.push({
        index: turns.length,
        speaker: sp,
        text: match[2].trim(),
        isNarrator: lower === 'narrator' || lower === 'announcer',
      });
    } else if (turns.length > 0 && lines.length > 1) {
      turns[turns.length - 1].text = `${turns[turns.length - 1].text} ${line}`;
    } else {
      turns.push({
        index: turns.length,
        speaker: 'Narrator',
        text: line,
        isNarrator: true,
      });
    }
  }

  return turns;
}

/**
 * Wraps dialogue turns with original exam-style narrator announcements (no copyrighted phrasing).
 */
export function buildOfficialStyleTurns(
  turns: DialogueTurn[],
  sectionNumber: number,
  sectionTitle: string,
  includeIntroOutro = true
): DialogueTurn[] {
  if (!includeIntroOutro || turns.length === 0) return turns;
  const cleanTitle = String(sectionTitle || `Part ${sectionNumber}`).trim();
  const speakerCount = new Set(turns.filter((t) => !t.isNarrator).map((t) => t.speaker)).size;
  const formatDesc =
    speakerCount > 1
      ? `a conversation about ${cleanTitle}`
      : `a talk about ${cleanTitle}`;

  const intro: DialogueTurn = {
    index: 0,
    speaker: 'Narrator',
    text: `Part ${sectionNumber}. You will hear ${formatDesc}. First, take a moment to read the questions. Now listen carefully and answer the questions.`,
    isNarrator: true,
    speakerIdOverride: 'speaker_17',
  };

  const outro: DialogueTurn = {
    index: turns.length + 1,
    speaker: 'Narrator',
    text: `That is the end of Part ${sectionNumber}. You now have half a minute to check your answers.`,
    isNarrator: true,
    speakerIdOverride: 'speaker_17',
  };

  return [
    intro,
    ...turns.map((t, i) => ({ ...t, index: i + 1 })),
    outro,
  ];
}

/**
 * Assigns contrasting pitch/rate/voice/gender profiles to each unique speaker so dialogues feel distinct.
 */
export function getSpeakerProfile(
  speaker: string,
  allSpeakers: string[]
): { pitch: number; rateDelta: number; voiceOffset: number; gender: 'female' | 'male' } {
  const nonNarratorSpeakers = allSpeakers.filter((s) => {
    const l = s.toLowerCase();
    return l !== 'narrator' && l !== 'announcer';
  });
  const lower = speaker.toLowerCase();
  if (lower === 'narrator' || lower === 'announcer') {
    return { pitch: 0.96, rateDelta: -0.02, voiceOffset: 0, gender: 'male' };
  }

  const idx = Math.max(0, nonNarratorSpeakers.indexOf(speaker));
  const femaleRoleHints =
    /(woman|female|girl|mrs|ms|miss|she|receptionist|librarian|coordinator|sarah|clara|anna|emily|libby|molly|natasha|freya|hannah|student\s*a|caller\s*b|applicant\s*b)/i;
  const maleRoleHints =
    /(man|male|boy|mr\b|he\b|lecturer|tutor|host|leader|professor|director|guide|manager|dr\.?\s+arthur|thomas|liam|william|connor|mitchell|oliver|christopher)/i;

  if (femaleRoleHints.test(lower) && !maleRoleHints.test(lower)) {
    return { pitch: 1.04, rateDelta: 0, voiceOffset: idx, gender: 'female' };
  }
  if (maleRoleHints.test(lower) && !femaleRoleHints.test(lower)) {
    return { pitch: 0.92, rateDelta: 0.01, voiceOffset: idx, gender: 'male' };
  }

  // Alternate genders cleanly when roles are neutral (e.g. Speaker 1 / Speaker 2 / Student / Officer)
  const gender: 'female' | 'male' = idx % 2 === 0 ? 'female' : 'male';
  return {
    pitch: gender === 'female' ? 1.05 : 0.9,
    rateDelta: idx % 2 === 0 ? 0 : 0.02,
    voiceOffset: idx,
    gender,
  };
}

function mapAccentToServerCode(accent: 'en-GB' | 'en-AU' | 'en-CA'): string {
  if (accent === 'en-AU') return 'australian';
  if (accent === 'en-CA') return 'canadian';
  return 'british';
}

function pickSpeakerIdForTurn(
  gender: 'female' | 'male',
  accent: 'en-GB' | 'en-AU' | 'en-CA',
  voiceOffset: number,
  isNarrator = false
): string {
  if (isNarrator) {
    return 'speaker_17'; // Oliver — authoritative BBC-style British Studio Narrator
  }
  if (accent === 'en-AU') {
    if (gender === 'female') {
      const pool = ['speaker_07', 'speaker_21'];
      return pool[voiceOffset % pool.length];
    }
    return 'speaker_06';
  }
  if (accent === 'en-CA') {
    return gender === 'female' ? 'speaker_12' : 'speaker_11';
  }
  // British RP + Regional UK roster for authentic multi-speaker contrast
  if (gender === 'female') {
    const pool = ['speaker_05', 'speaker_02', 'speaker_18', 'speaker_uk_northern_f'];
    return pool[voiceOffset % pool.length];
  }
  const pool = ['speaker_04', 'speaker_01', 'speaker_uk_northern_m', 'speaker_03'];
  return pool[voiceOffset % pool.length];
}

export function resolveTurnVoiceLabel(
  turn: DialogueTurn,
  speakers: string[],
  accent: 'en-GB' | 'en-AU' | 'en-CA' = 'en-GB'
): string {
  const prof = getSpeakerProfile(turn.speaker, speakers);
  const speakerId =
    turn.speakerIdOverride ||
    pickSpeakerIdForTurn(prof.gender, accent, prof.voiceOffset, Boolean(turn.isNarrator));
  return VOICE_PERSONA_LABELS[speakerId] || (prof.gender === 'female' ? 'British RP Female' : 'British RP Male');
}

function buildTurnStreamUrl(
  turn: DialogueTurn,
  speakers: string[],
  accent: 'en-GB' | 'en-AU' | 'en-CA',
  examId: string
): string {
  const prof = getSpeakerProfile(turn.speaker, speakers);
  const speakerId =
    turn.speakerIdOverride ||
    pickSpeakerIdForTurn(prof.gender, accent, prof.voiceOffset, Boolean(turn.isNarrator));
  const effectiveAccent = turn.isNarrator ? 'british' : mapAccentToServerCode(accent);
  const params = new URLSearchParams({
    text: turn.text,
    speakerId,
    gender: prof.gender,
    accent: effectiveAccent,
    speed: '1',
    profile: turn.isNarrator ? 'examiner_instruction' : 'listening_dialogue',
    examId: examId.slice(0, 60),
    v: 'v25',
  });
  return `/api/tts/stream?${params.toString()}`;
}

/**
 * Plays a gentle two-tone exam-room chime using Web Audio API (non-blocking, safe if unsupported).
 */
export function playExamSectionChime(type: 'start' | 'end' = 'start'): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = type === 'start' ? [523.25, 659.25] : [659.25, 523.25];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
      gain.gain.linearRampToValueAtTime(0.06, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.36);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.38);
    });
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 900);
  } catch {
    // Ignore audio context restrictions
  }
}

export class MultiSpeakerAudioPlayer {
  private cancelled = false;
  private runGen = 0;
  private pauseTimer: number | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private currentRate = 0.95;
  private fetchAborts = new Set<AbortController>();
  private turnBlobCache = new Map<string, string>(); // streamUrl -> blob object URL
  // Voice telemetry read from the exact response that produced each blob, so
  // the displayed label describes the audio that actually plays (Prompt 11).
  private turnTelemetryCache = new Map<string, AudioVoiceTelemetry>();
  private turnInflight = new Map<string, Promise<string | null>>();

  private unlocked = false;

  /**
   * Lazily creates a reusable HTMLAudioElement inside a user click gesture
   * so mobile Safari / Android Chrome / WebViews keep autoplay unlocked across turns.
   */
  private ensureUnlockedAudioElement(): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (!this.audioEl) {
      this.audioEl = new Audio();
      this.audioEl.preload = 'auto';
      this.audioEl.muted = false;
      this.audioEl.volume = 1;
      (this.audioEl as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
      this.audioEl.setAttribute('playsinline', 'true');
      this.audioEl.setAttribute('webkit-playsinline', 'true');
    } else {
      this.audioEl.muted = false;
      this.audioEl.volume = 1;
    }
    this.unlocked = true;
    return this.audioEl;
  }

  /**
   * Optional silent unlock helper to call from any early pointer/touch gesture when no turn is playing.
   */
  public unlock(): void {
    if (this.unlocked) return;
    const el = this.ensureUnlockedAudioElement();
    if (!el || !el.paused || el.src) return;
    try {
      const silentWav =
        'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
      el.src = silentWav;
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (el.src === silentWav) {
            el.pause();
            el.currentTime = 0;
            el.removeAttribute('src');
          }
        }).catch(() => {});
      }
    } catch {}
  }

  public stop(): void {
    this.cancelled = true;
    this.runGen += 1;
    this.fetchAborts.forEach((ctrl) => {
      try {
        ctrl.abort();
      } catch {}
    });
    this.fetchAborts.clear();
    if (this.pauseTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.pauseTimer);
      this.pauseTimer = null;
    }
    if (this.audioEl) {
      try {
        this.audioEl.onended = null;
        this.audioEl.onerror = null;
        this.audioEl.oncanplay = null;
        this.audioEl.onloadedmetadata = null;
        this.audioEl.onplaying = null;
        this.audioEl.pause();
        this.audioEl.currentTime = 0;
      } catch {}
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  }

  public setPlaybackRate(rate: number): void {
    const safeRate = Math.max(0.65, Math.min(1.5, rate));
    this.currentRate = safeRate;
    if (this.audioEl) {
      try {
        this.audioEl.playbackRate = safeRate;
      } catch {}
    }
  }

  public dispose(): void {
    this.stop();
    if (this.audioEl) {
      try {
        this.audioEl.removeAttribute('src');
        this.audioEl.load();
      } catch {}
      this.audioEl = null;
    }
    this.unlocked = false;
    if (typeof URL !== 'undefined') {
      this.turnBlobCache.forEach((blobUrl) => {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {}
      });
    }
    this.turnBlobCache.clear();
    this.turnTelemetryCache.clear();
    this.turnInflight.clear();
  }

  private prefetchTurnBlob(url: string): Promise<string | null> {
    if (typeof fetch !== 'function' || typeof URL === 'undefined') {
      return Promise.resolve(null);
    }
    const cached = this.turnBlobCache.get(url);
    if (cached) return Promise.resolve(cached);

    const inflight = this.turnInflight.get(url);
    if (inflight) return inflight;

    const controller = new AbortController();
    this.fetchAborts.add(controller);

    const job: Promise<string | null> = fetch(url, { signal: controller.signal })
      .then(async (res): Promise<string | null> => {
        if (!res.ok) return null;
        const ctype = (res.headers.get('content-type') || '').toLowerCase();
        if (!ctype.includes('audio') && !ctype.includes('octet-stream')) return null;
        const actualVoice = res.headers.get('x-actual-voice') || undefined;
        const telemetry: AudioVoiceTelemetry = {
          actualVoice,
          provider: res.headers.get('x-audio-provider') || undefined,
          fallbackStatus: res.headers.get('x-fallback-status') || undefined,
          isConfirmed: Boolean(actualVoice),
        };
        const blob = await res.blob();
        if (blob.size < 256) return null;
        const blobUrl = URL.createObjectURL(blob);
        this.turnBlobCache.set(url, blobUrl);
        this.turnTelemetryCache.set(url, telemetry);
        return blobUrl;
      })
      .catch((): null => null)
      .finally(() => {
        this.fetchAborts.delete(controller);
        this.turnInflight.delete(url);
      });

    this.turnInflight.set(url, job);
    return job;
  }

  public play(params: {
    turns: DialogueTurn[];
    cacheKey?: string;
    startIndex?: number;
    accent?: 'en-GB' | 'en-AU' | 'en-CA';
    baseRate?: number;
    onTurnStart?: (turnIndex: number, turn: DialogueTurn) => void;
    onProviderChange?: (provider: 'studio' | 'browser' | 'loading') => void;
    /** Plain-language voice disclosure for the audio actually playing. */
    onVoiceLabel?: (label: string) => void;
    onError?: (message: string) => void;
    onComplete?: () => void;
  }): void {
    this.stop();
    const { turns, accent = 'en-GB', baseRate = 0.95 } = params;
    const startIdx = Math.max(0, Math.min(params.startIndex ?? 0, turns.length - 1));
    if (turns.length === 0) {
      params.onComplete?.();
      return;
    }

    this.cancelled = false;
    this.currentRate = Math.max(0.65, Math.min(1.5, baseRate));
    const myGen = this.runGen;
    const audioEl = this.ensureUnlockedAudioElement();

    if (typeof window !== 'undefined' && audioEl) {
      const speakers = Array.from(new Set(turns.map((t) => t.speaker)));
      const examId = params.cacheKey || `${accent}_paper`;

      // Synchronously start loading Turn 0 inside the click gesture so autoplay stays unlocked
      const firstUrl = buildTurnStreamUrl(turns[startIdx], speakers, accent, examId);
      params.onProviderChange?.('loading');
      params.onTurnStart?.(startIdx, turns[startIdx]);

      // Kick off direct audio.src immediately on the user gesture for instant first-turn playback
      this.playTurnsStreaming({
        audioEl,
        turns,
        speakers,
        accent,
        examId,
        startIdx,
        firstUrl,
        myGen,
        onTurnStart: params.onTurnStart,
        onProviderChange: params.onProviderChange,
        onVoiceLabel: params.onVoiceLabel,
        onError: params.onError,
        onComplete: params.onComplete,
      });
      return;
    }

    this.playBrowserFallback(
      turns,
      startIdx,
      accent,
      this.currentRate,
      myGen,
      params.onTurnStart,
      params.onProviderChange,
      params.onError,
      params.onComplete,
      params.onVoiceLabel
    );
  }

  private playTurnsStreaming(opts: {
    audioEl: HTMLAudioElement;
    turns: DialogueTurn[];
    speakers: string[];
    accent: 'en-GB' | 'en-AU' | 'en-CA';
    examId: string;
    startIdx: number;
    firstUrl: string;
    myGen: number;
    onTurnStart?: (turnIndex: number, turn: DialogueTurn) => void;
    onProviderChange?: (provider: 'studio' | 'browser' | 'loading') => void;
    onVoiceLabel?: (label: string) => void;
    onError?: (message: string) => void;
    onComplete?: () => void;
  }): void {
    const isStale = () => this.cancelled || this.runGen !== opts.myGen;

    const scheduleNext = (nextIdx: number) => {
      if (isStale()) return;
      if (nextIdx >= opts.turns.length) {
        opts.onComplete?.();
        return;
      }
      const prevTurn = opts.turns[nextIdx - 1];
      const nextTurn = opts.turns[nextIdx];
      const pauseMs = prevTurn?.isNarrator
        ? 580
        : nextTurn?.isNarrator
        ? 520
        : prevTurn?.speaker && nextTurn?.speaker && prevTurn.speaker !== nextTurn.speaker
        ? 440
        : 240;
      this.pauseTimer = window.setTimeout(() => {
        this.pauseTimer = null;
        if (!isStale()) {
          void playStep(nextIdx);
        }
      }, pauseMs);
    };

    const playStep = async (idx: number): Promise<void> => {
      if (isStale()) return;
      if (idx >= opts.turns.length) {
        opts.onComplete?.();
        return;
      }

      const turn = opts.turns[idx];
      const streamUrl =
        idx === opts.startIdx
          ? opts.firstUrl
          : buildTurnStreamUrl(turn, opts.speakers, opts.accent, opts.examId);

      opts.onTurnStart?.(idx, turn);

      // Prefetch upcoming turn(s) while this turn plays for gapless transitions
      if (idx + 1 < opts.turns.length) {
        const nextUrl = buildTurnStreamUrl(opts.turns[idx + 1], opts.speakers, opts.accent, opts.examId);
        void this.prefetchTurnBlob(nextUrl);
      }

      // Use cached Blob URL if prefetched; for the very first turn, assign direct stream URL synchronously
      const cachedBlobUrl = this.turnBlobCache.get(streamUrl);
      let resolvedSrc = cachedBlobUrl || streamUrl;

      if (idx !== opts.startIdx && !cachedBlobUrl) {
        opts.onProviderChange?.('loading');
        const prefetched = await this.prefetchTurnBlob(streamUrl);
        if (isStale()) return;
        if (prefetched) resolvedSrc = prefetched;
      }

      // Honest label from the telemetry of the exact response being played.
      // The first turn streams directly (autoplay gesture), so its voice is
      // unconfirmed and gets the plain unconfirmed disclosure — never a
      // requested persona name presented as fact.
      opts.onVoiceLabel?.(
        formatAudioVoiceLabel(this.turnTelemetryCache.get(streamUrl) ?? null)
      );

      const audio = opts.audioEl;
      await new Promise<void>((resolveStep) => {
        let settled = false;
        let fellBack = false;
        let startupTimer: number | null = null;

        const clearStartupTimer = () => {
          if (startupTimer !== null && typeof window !== 'undefined') {
            window.clearTimeout(startupTimer);
            startupTimer = null;
          }
        };

        const finish = () => {
          if (settled) return;
          settled = true;
          clearStartupTimer();
          audio.onended = null;
          audio.onerror = null;
          audio.oncanplay = null;
          audio.onloadedmetadata = null;
          audio.onplaying = null;
          resolveStep();
        };

        const fallbackToBrowserForTurn = () => {
          if (settled || fellBack) return;
          clearStartupTimer();
          if (isStale()) {
            finish();
            return;
          }
          fellBack = true;
          opts.onVoiceLabel?.(
            formatAudioVoiceLabel({
              isConfirmed: true,
              actualVoice: 'browser-speech-synthesis',
              provider: 'browser-speech-synthesis',
            })
          );
          audio.onended = null;
          audio.onerror = null;
          audio.oncanplay = null;
          audio.onloadedmetadata = null;
          audio.onplaying = null;
          try {
            audio.pause();
          } catch {}
          opts.onProviderChange?.('browser');
          this.speakSingleTurnBrowser(
            turn,
            opts.speakers,
            opts.accent,
            this.currentRate,
            opts.myGen,
            () => finish(),
            () => {
              if (!isStale()) {
                opts.onError?.('Could not play audio on this device. Please check volume/audio settings or try again.');
              }
              finish();
            }
          );
        };

        const applyRate = () => {
          try {
            audio.muted = false;
            audio.volume = 1;
            audio.playbackRate = this.currentRate;
          } catch {}
        };

        audio.onloadedmetadata = () => {
          if (isStale()) {
            finish();
            return;
          }
          applyRate();
        };

        audio.oncanplay = () => {
          if (isStale()) {
            finish();
            return;
          }
          clearStartupTimer();
          applyRate();
          opts.onProviderChange?.('studio');
        };

        audio.onplaying = () => {
          if (isStale()) {
            finish();
            return;
          }
          clearStartupTimer();
          applyRate();
          opts.onProviderChange?.('studio');
        };

        audio.onended = () => {
          finish();
        };

        audio.onerror = () => {
          if (isStale()) {
            finish();
            return;
          }
          fallbackToBrowserForTurn();
        };

        if (typeof window !== 'undefined') {
          startupTimer = window.setTimeout(() => {
            startupTimer = null;
            if (!isStale() && !settled && !fellBack) {
              fallbackToBrowserForTurn();
            }
          }, 15000);
        }

        try {
          audio.muted = false;
          audio.volume = 1;
          audio.src = resolvedSrc;
          audio.playbackRate = this.currentRate;
          const playPromise = audio.play();
          if (playPromise && typeof playPromise.then === 'function') {
            playPromise
              .then(() => {
                if (!isStale() && !fellBack) {
                  clearStartupTimer();
                  applyRate();
                  opts.onProviderChange?.('studio');
                }
              })
              .catch((err: unknown) => {
                const name = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
                if (isStale() || name === 'AbortError') {
                  if (isStale()) {
                    finish();
                  } else {
                    fallbackToBrowserForTurn();
                  }
                  return;
                }
                fallbackToBrowserForTurn();
              });
          } else {
            clearStartupTimer();
            opts.onProviderChange?.('studio');
          }
        } catch {
          fallbackToBrowserForTurn();
        }
      });

      if (!isStale()) {
        scheduleNext(idx + 1);
      }
    };

    void playStep(opts.startIdx);
  }

  private speakSingleTurnBrowser(
    turn: DialogueTurn,
    speakers: string[],
    accent: 'en-GB' | 'en-AU' | 'en-CA',
    baseRate: number,
    myGen: number,
    onDone: () => void,
    onFail: () => void
  ): void {
    if (this.cancelled || this.runGen !== myGen) {
      onDone();
      return;
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onFail();
      return;
    }

    const allVoices = window.speechSynthesis.getVoices() || [];
    const exactLangVoices = allVoices.filter(
      (v) => v.lang.toLowerCase() === accent.toLowerCase()
    );
    const englishVoices = allVoices.filter((v) => v.lang.toLowerCase().startsWith('en'));
    const candidateVoices = exactLangVoices.length > 0 ? exactLangVoices : englishVoices;
    const profile = getSpeakerProfile(turn.speaker, speakers);

    try {
      const utter = new SpeechSynthesisUtterance(turn.text);
      utter.lang = accent;
      utter.rate = Math.max(0.65, Math.min(1.4, baseRate + profile.rateDelta));
      utter.pitch = profile.pitch;

      if (candidateVoices.length > 0) {
        utter.voice = candidateVoices[profile.voiceOffset % candidateVoices.length];
      }

      utter.onend = () => onDone();
      utter.onerror = () => onFail();
      window.speechSynthesis.speak(utter);
    } catch {
      onFail();
    }
  }

  private playBrowserFallback(
    turns: DialogueTurn[],
    startIdx: number,
    accent: 'en-GB' | 'en-AU' | 'en-CA',
    baseRate: number,
    myGen: number,
    onTurnStart?: (turnIndex: number, turn: DialogueTurn) => void,
    onProviderChange?: (provider: 'studio' | 'browser' | 'loading') => void,
    onError?: (message: string) => void,
    onComplete?: () => void,
    onVoiceLabel?: (label: string) => void
  ): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onError?.('Audio playback is unavailable in this browser.');
      onComplete?.();
      return;
    }

    onProviderChange?.('browser');
    onVoiceLabel?.(
      formatAudioVoiceLabel({
        isConfirmed: true,
        actualVoice: 'browser-speech-synthesis',
        provider: 'browser-speech-synthesis',
      })
    );
    const speakers = Array.from(new Set(turns.map((t) => t.speaker)));

    const speakStep = (idx: number) => {
      if (this.cancelled || this.runGen !== myGen || idx >= turns.length) {
        if (!this.cancelled && this.runGen === myGen) onComplete?.();
        return;
      }

      const turn = turns[idx];
      onTurnStart?.(idx, turn);

      this.speakSingleTurnBrowser(
        turn,
        speakers,
        accent,
        baseRate,
        myGen,
        () => {
          if (this.cancelled || this.runGen !== myGen) return;
          if (idx + 1 >= turns.length) {
            onComplete?.();
            return;
          }
          const pauseMs = Math.round(360 / Math.max(0.75, baseRate));
          this.pauseTimer = window.setTimeout(() => {
            this.pauseTimer = null;
            speakStep(idx + 1);
          }, pauseMs);
        },
        () => {
          if (!this.cancelled && this.runGen === myGen) {
            onError?.('Speech synthesis failed to play audio on this device.');
            onComplete?.();
          }
        }
      );
    };

    speakStep(startIdx);
  }
}
