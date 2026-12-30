import {
  formatAudioVoiceLabel,
  type AudioVoiceTelemetry,
} from '../services/audioService';
import {
  clampSpeakingRate,
  getPreferredSpeakingRate,
  selectBestDeviceFemaleVoice,
  selectBestDeviceMaleVoice,
  setPreferredSpeakingRate,
} from '../config/voiceConfig';
import { inferGenderFromLabel } from '../config/voiceTruth';
import {
  acquirePlayback,
  type PlaybackLease
} from '../services/playbackArbiter';
import {
  buildTtsCacheKey,
  fetchTtsAudio,
  isTtsAuthRequiredError,
  isLocallySignedInForStudio,
  isTtsCacheEntryFresh,
  promptSignInForTts,
  type TtsSynthesisRequest
} from '../services/ttsClient';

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
  speaker_uk_northern_m: 'Arthur · Northern persona (standard en-GB voice approximation)',
  speaker_uk_northern_f: 'Clara · Northern persona (standard en-GB voice approximation)',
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
  speaker_08: 'Callum · Commonwealth Male',
  speaker_20: 'Aria · American Female',
  speaker_22: 'Andrew · American Male',
  speaker_25: 'Graham · Australian Elder Male',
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
 * The pitch offsets are a disclosed device-fallback tweak on a same-gender
 * voice, not a claim of a distinct recorded speaker.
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
  // Word-boundary gender matching: substring hints made "female" match the
  // male pattern ("male") and "woman" match "man", so female speakers were
  // treated as ambiguous and alternated into male voices.
  const inferred =
    inferGenderFromLabel(speaker) ||
    (/\b(receptionist|librarian|coordinator|student\s*a|caller\s*b|applicant\s*b)\b/i.test(lower)
      ? 'female'
      : /\b(lecturer|tutor|host|leader|professor|director|guide|manager)\b/i.test(lower)
        ? 'male'
        : null);

  // Offset within the speaker's own gender group, so two women (or two
  // men) in one dialogue never land on the same pool voice, and device
  // fallback pitch steps apart per same-gender speaker.
  const genderOf = (name: string, position: number): 'female' | 'male' => {
    const l = name.toLowerCase();
    return (
      inferGenderFromLabel(name) ||
      (/\b(receptionist|librarian|coordinator|student\s*a|caller\s*b|applicant\s*b)\b/i.test(l)
        ? 'female'
        : /\b(lecturer|tutor|host|leader|professor|director|guide|manager)\b/i.test(l)
          ? 'male'
          : position % 2 === 0
            ? 'female'
            : 'male')
    );
  };
  const gender: 'female' | 'male' = inferred || genderOf(speaker, idx);
  const voiceOffset = nonNarratorSpeakers
    .slice(0, idx)
    .filter((name, position) => genderOf(name, position) === gender).length;
  return {
    // Natural band (2026-12-29 robotic verdict): was female up to
    // 1.16 / male down to 0.80, which pitch-warps the device voice.
    pitch:
      gender === 'female'
        ? Math.min(1.08, 1.02 + voiceOffset * 0.02)
        : Math.max(0.89, 0.95 - voiceOffset * 0.02),
    rateDelta: gender === 'male' ? 0.01 : 0,
    voiceOffset,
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
    const pool =
      gender === 'female'
        ? ['speaker_07', 'speaker_21', 'speaker_18', 'speaker_05']
        : ['speaker_06', 'speaker_25', 'speaker_08', 'speaker_01'];
    return pool[voiceOffset % pool.length];
  }
  if (accent === 'en-CA') {
    const pool =
      gender === 'female'
        ? ['speaker_12', 'speaker_20', 'speaker_10', 'speaker_02']
        : ['speaker_11', 'speaker_22', 'speaker_09', 'speaker_08'];
    return pool[voiceOffset % pool.length];
  }
  // British RP + Regional UK roster for authentic multi-speaker contrast
  if (gender === 'female') {
    const pool = ['speaker_05', 'speaker_02', 'speaker_18', 'speaker_uk_northern_f'];
    return pool[voiceOffset % pool.length];
  }
  const pool = ['speaker_04', 'speaker_01', 'speaker_uk_northern_m', 'speaker_03'];
  return pool[voiceOffset % pool.length];
}

/**
 * Assigns a distinct studio speakerId to every distinct dialogue speaker
 * (narrator always the broadcast voice). Deterministic in first-appearance
 * order; pools hold 4 voices per gender/accent, so up to 8 dialogue
 * speakers stay distinct before any reuse, and device-fallback pitch
 * still steps apart beyond that.
 */
export function assignDialogueVoices(
  speakers: string[],
  accent: 'en-GB' | 'en-AU' | 'en-CA' = 'en-GB'
): Record<string, string> {
  const assignment: Record<string, string> = {};
  for (const speaker of speakers) {
    if (assignment[speaker]) continue;
    const lower = speaker.toLowerCase();
    if (lower === 'narrator' || lower === 'announcer') {
      assignment[speaker] = 'speaker_17';
      continue;
    }
    const prof = getSpeakerProfile(speaker, speakers);
    assignment[speaker] = pickSpeakerIdForTurn(prof.gender, accent, prof.voiceOffset, false);
  }
  return assignment;
}

export function resolveTurnSpeakerId(
  turn: DialogueTurn,
  speakers: string[],
  accent: 'en-GB' | 'en-AU' | 'en-CA' = 'en-GB'
): string {
  if (turn.speakerIdOverride) return turn.speakerIdOverride;
  return assignDialogueVoices(speakers, accent)[turn.speaker] || 'speaker_04';
}

export function resolveTurnVoiceLabel(
  turn: DialogueTurn,
  speakers: string[],
  accent: 'en-GB' | 'en-AU' | 'en-CA' = 'en-GB'
): string {
  const prof = getSpeakerProfile(turn.speaker, speakers);
  const speakerId = resolveTurnSpeakerId(turn, speakers, accent);
  return VOICE_PERSONA_LABELS[speakerId] || (prof.gender === 'female' ? 'British RP Female' : 'British RP Male');
}

function buildTurnRequest(
  turn: DialogueTurn,
  speakers: string[],
  accent: 'en-GB' | 'en-AU' | 'en-CA',
  examId: string
): TtsSynthesisRequest {
  const prof = getSpeakerProfile(turn.speaker, speakers);
  const speakerId = resolveTurnSpeakerId(turn, speakers, accent);
  return {
    text: turn.text,
    speakerId,
    gender: prof.gender,
    accent: turn.isNarrator ? 'british' : mapAccentToServerCode(accent),
    speed: 1,
    deliveryProfile: turn.isNarrator ? 'examiner_instruction' : 'listening_dialogue',
    examId: examId.slice(0, 60),
    contentVersion: 'v26'
  };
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
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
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
  /** Saved voice pace by default (exam callers pass explicit 1.0). */
  private currentRate = getPreferredSpeakingRate();
  // Pause state: holds the studio element, device voice, between-turn
  // timers and in-flight turn loads until resume() — pause must actually
  // pause every transport, not just stop advancing the UI.
  private paused = false;
  private pauseWaiters: Array<() => void> = [];
  private pendingStep: (() => void) | null = null;
  private turnAudioActive = false;
  private authBlockedPrefetches = 0;
  private fetchAborts = new Set<AbortController>();
  private turnBlobCache = new Map<
    string,
    { url: string; storedAt: number; shortTtl: boolean }
  >(); // cacheKey -> blob object URL (TTL; non-primary expires fast)
  // Voice telemetry read from the exact response that produced each blob, so
  // the displayed label describes the audio that actually plays.
  private turnTelemetryCache = new Map<string, AudioVoiceTelemetry>();
  private turnInflight = new Map<string, Promise<string | null>>();
  private lease: PlaybackLease | null = null;
  private authRequired = false;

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
      (this.audioEl as any).playsInline = true;
      this.audioEl.setAttribute('webkit-playsinline', 'true');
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

  /**
   * Owner-scoped stop: only stops this player's exam playback and
   * releases its arbiter lease. Speech synthesis is cancelled only
   * when this player owned playback.
   */
  public get isPaused(): boolean {
    return this.paused;
  }

  /**
   * Pause whatever is sounding/loading right now: studio element,
   * device voice, the between-turn gap, or a turn still synthesizing
   * (held before it starts). Resume continues the same turn.
   */
  public pause(): void {
    if (this.cancelled || this.paused) return;
    this.paused = true;
    if (this.pauseTimer !== null && typeof window !== 'undefined') {
      // Between turns: keep pendingStep, drop only its timer.
      window.clearTimeout(this.pauseTimer);
      this.pauseTimer = null;
    }
    if (this.audioEl && !this.audioEl.paused) {
      try { this.audioEl.pause(); } catch {}
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.pause(); } catch {}
    }
  }

  public resume(): void {
    if (!this.paused) return;
    this.paused = false;
    const waiters = this.pauseWaiters;
    this.pauseWaiters = [];
    waiters.forEach((w) => w());
    // Always unpause synthesis first: a new utterance queued while the
    // synthesizer is paused would stay silent (pendingStep path).
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.resume(); } catch {}
    }
    if (this.pendingStep) {
      const step = this.pendingStep;
      this.pendingStep = null;
      step();
      return;
    }
    // Only replay the element when the current turn's audio is loaded
    // in it — never resurrect the previous turn after a load-pause.
    if (
      this.turnAudioActive &&
      this.audioEl &&
      this.audioEl.paused &&
      !this.audioEl.ended &&
      this.audioEl.src
    ) {
      try { void this.audioEl.play()?.catch?.(() => {}); } catch {}
    }
  }

  private async waitWhilePaused(myGen: number): Promise<void> {
    while (this.paused && !this.cancelled && this.runGen === myGen) {
      await new Promise<void>((resolve) => this.pauseWaiters.push(resolve));
    }
  }

  public stop(): void {
    const hadLease = Boolean(this.lease);
    this.cancelled = true;
    this.paused = false;
    this.pendingStep = null;
    this.turnAudioActive = false;
    const waiters = this.pauseWaiters;
    this.pauseWaiters = [];
    waiters.forEach((w) => w());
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
    if (hadLease && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    if (this.lease) {
      const lease = this.lease;
      this.lease = null;
      lease.release();
    }
  }

  public setPlaybackRate(rate: number, persist: boolean = true): void {
    const safeRate = clampSpeakingRate(rate);
    this.currentRate = safeRate;
    if (persist) { try { setPreferredSpeakingRate(safeRate); } catch {} }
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
      this.turnBlobCache.forEach((entry) => {
        try {
          URL.revokeObjectURL(entry.url);
        } catch {}
      });
    }
    this.turnBlobCache.clear();
    this.turnTelemetryCache.clear();
    this.turnInflight.clear();
  }

  private getCachedTurnBlob(cacheKey: string): string | null {
    const entry = this.turnBlobCache.get(cacheKey);
    if (!entry) return null;
    if (!isTtsCacheEntryFresh(entry.storedAt, entry.shortTtl)) {
      try { URL.revokeObjectURL(entry.url); } catch {}
      this.turnBlobCache.delete(cacheKey);
      this.turnTelemetryCache.delete(cacheKey);
      return null;
    }
    return entry.url;
  }

  private prefetchTurnBlob(request: TtsSynthesisRequest): Promise<string | null> {
    if (typeof URL === 'undefined') {
      return Promise.resolve(null);
    }
    if (this.authRequired) {
      // Do not latch device voice for the whole part: the session may
      // mint/recover mid-playback, so retry studio every few turns.
      this.authBlockedPrefetches += 1;
      if (this.authBlockedPrefetches <= 6) return Promise.resolve(null);
      this.authRequired = false;
      this.authBlockedPrefetches = 0;
    }
    const cacheKey = buildTtsCacheKey(request);
    const cached = this.getCachedTurnBlob(cacheKey);
    if (cached) return Promise.resolve(cached);

    const inflight = this.turnInflight.get(cacheKey);
    if (inflight) return inflight;

    const controller = new AbortController();
    this.fetchAborts.add(controller);

    const job: Promise<string | null> = fetchTtsAudio(request, {
      signal: controller.signal
    })
      .then((result): string | null => {
        const h = result.headers;
        const telemetry: AudioVoiceTelemetry = {
          actualVoice: result.actualVoice,
          provider: result.provider,
          fallbackStatus: result.fallbackStatus,
          isConfirmed: Boolean(result.actualVoice),
          providerOrder: h.get('x-voice-provider-order') || undefined,
          voiceDisclosure: h.get('x-voice-disclosure') || undefined,
          accentApproximation: h.get('x-accent-approximation') || undefined,
          stylePromptStatus: h.get('x-style-prompt-status') || undefined,
          pitchShiftDisclosure: h.get('x-pitch-shift-disclosure') || undefined,
        };
        const blobUrl = URL.createObjectURL(result.blob);
        this.turnBlobCache.set(cacheKey, {
          url: blobUrl,
          storedAt: Date.now(),
          shortTtl: result.nonPrimary
        });
        this.turnTelemetryCache.set(cacheKey, telemetry);
        return blobUrl;
      })
      .catch((err): null => {
        if (isTtsAuthRequiredError(err)) {
          this.authRequired = true;
          this.authBlockedPrefetches = 0;
          // No false banner: promptSignInForTts itself stays silent for
          // a locally signed-in profile (silent mint owns recovery).
          promptSignInForTts('exam');
        }
        return null;
      })
      .finally(() => {
        this.fetchAborts.delete(controller);
        this.turnInflight.delete(cacheKey);
      });

    this.turnInflight.set(cacheKey, job);
    return job;
  }

  public play(params: {
    turns: DialogueTurn[];
    cacheKey?: string;
    startIndex?: number;
    accent?: 'en-GB' | 'en-AU' | 'en-CA';
    baseRate?: number;
    onTurnStart?: (turnIndex: number, turn: DialogueTurn) => void;
    onProviderChange?: (provider: 'studio' | 'fallback' | 'browser' | 'loading') => void;
    /** Plain-language voice disclosure for the audio actually playing. */
    onVoiceLabel?: (label: string) => void;
    onError?: (message: string) => void;
    onComplete?: () => void;
  }): void {
    const { turns, accent = 'en-GB', baseRate = getPreferredSpeakingRate() } = params;
    const startIdx = Math.max(0, Math.min(params.startIndex ?? 0, turns.length - 1));
    if (turns.length === 0) {
      params.onComplete?.();
      return;
    }
    // Exam-locked ownership: Barnaby/practice cannot interrupt this,
    // and acquiring stops Barnaby/examiner speech (no overlap).
    this.stop();
    const lease = acquirePlayback('exam', () => {
      if (this.lease === lease) {
        this.lease = null;
        this.stop();
      }
    });
    if (!lease) {
      params.onError?.('Exam audio is already playing.');
      return;
    }
    this.lease = lease;
    this.authRequired = false;
    this.authBlockedPrefetches = 0;
    this.paused = false;
    this.unlock();
    this.cancelled = false;
    this.currentRate = clampSpeakingRate(baseRate);
    const myGen = this.runGen;
    const audioEl = this.ensureUnlockedAudioElement();

    if (typeof window !== 'undefined' && audioEl) {
      const speakers = Array.from(new Set(turns.map((t) => t.speaker)));
      const examId = params.cacheKey || `${accent}_paper`;

      params.onProviderChange?.('loading');
      this.playTurnsStreaming({
        audioEl,
        turns,
        speakers,
        accent,
        examId,
        startIdx,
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
    myGen: number;
    onTurnStart?: (turnIndex: number, turn: DialogueTurn) => void;
    onProviderChange?: (provider: 'studio' | 'fallback' | 'browser' | 'loading') => void;
    onVoiceLabel?: (label: string) => void;
    onError?: (message: string) => void;
    onComplete?: () => void;
  }): void {
    const isStale = () => this.cancelled || this.runGen !== opts.myGen;

    const scheduleNext = (nextIdx: number) => {
      if (isStale()) return;
      if (nextIdx >= opts.turns.length) {
        if (this.lease) {
          const lease = this.lease;
          this.lease = null;
          lease.release();
        }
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
      this.pendingStep = () => { void playStep(nextIdx); };
      if (this.paused) return; // resume() runs pendingStep
      this.pauseTimer = window.setTimeout(() => {
        this.pauseTimer = null;
        const step = this.pendingStep;
        this.pendingStep = null;
        if (!isStale()) step?.();
      }, pauseMs);
    };

    const playStep = async (idx: number): Promise<void> => {
      if (isStale()) return;
      if (idx >= opts.turns.length) {
        opts.onComplete?.();
        return;
      }

      const turn = opts.turns[idx];
      const request = buildTurnRequest(turn, opts.speakers, opts.accent, opts.examId);
      const cacheKey = buildTtsCacheKey(request);

      // Caption/speaker switch when this turn actually starts
      // sounding. Firing before synthesis put the caption a whole
      // loading gap (seconds) ahead of the voice.
      let turnStartFired = false;
      const fireTurnStart = () => {
        if (turnStartFired || isStale()) return;
        turnStartFired = true;
        opts.onTurnStart?.(idx, turn);
      };

      // Prefetch upcoming turn while this turn plays for gapless transitions
      if (idx + 1 < opts.turns.length) {
        void this.prefetchTurnBlob(
          buildTurnRequest(opts.turns[idx + 1], opts.speakers, opts.accent, opts.examId)
        );
      }

      opts.onProviderChange?.('loading');
      const resolvedSrc = await this.prefetchTurnBlob(request);
      if (isStale()) return;
      // Paused while this turn synthesized: hold it, do not start sound.
      await this.waitWhilePaused(opts.myGen);
      if (isStale()) return;
      if (!resolvedSrc) {
        // 401 (prompt surfaced, no retry) or synthesis failure:
        // labelled device voice for this turn.
        opts.onVoiceLabel?.(
          this.authRequired
            ? isLocallySignedInForStudio()
              ? 'Studio voice reconnecting — using your device voice for now.'
              : 'Studio voices need a signed-in session — using your device voice for now.'
            : formatAudioVoiceLabel({
                isConfirmed: true,
                actualVoice: 'browser-speech-synthesis',
                provider: 'browser-speech-synthesis',
              })
        );
        opts.onProviderChange?.('browser');
        await new Promise<void>((resolveStep) => {
          this.speakSingleTurnBrowser(
            turn,
            opts.speakers,
            opts.accent,
            this.currentRate,
            opts.myGen,
            () => resolveStep(),
            () => resolveStep(),
            fireTurnStart
          );
        });
        if (!isStale()) scheduleNext(idx + 1);
        return;
      }

      // Honest label/provider from the telemetry of the exact response
      // being played: Edge/Translate element audio is 'fallback', never
      // reported as studio. Applied when playback actually starts.
      const turnTelemetry = this.turnTelemetryCache.get(cacheKey) ?? null;
      const elementKind: 'studio' | 'fallback' =
        turnTelemetry?.provider === 'gemini-neural-tts' ? 'studio' : 'fallback';
      const announceElementStart = () => {
        opts.onVoiceLabel?.(formatAudioVoiceLabel(this.turnTelemetryCache.get(cacheKey) ?? null));
        opts.onProviderChange?.(elementKind);
        fireTurnStart();
      };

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
          this.turnAudioActive = false;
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
          // Pausing the element can reject its play() promise; that is
          // not a playback failure — resume() restarts this same turn.
          if (this.paused) return;
          clearStartupTimer();
          if (isStale()) {
            finish();
            return;
          }
          fellBack = true;
          this.turnAudioActive = false;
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
            },
            fireTurnStart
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
          announceElementStart();
        };

        audio.onplaying = () => {
          if (isStale()) {
            finish();
            return;
          }
          clearStartupTimer();
          applyRate();
          announceElementStart();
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
            if (this.paused && !isStale() && !settled && !fellBack) {
              // Paused during load is not a load failure.
              startupTimer = window.setTimeout(() => {
                startupTimer = null;
                if (!isStale() && !settled && !fellBack && !this.paused) {
                  fallbackToBrowserForTurn();
                }
              }, 15000);
              return;
            }
            if (!isStale() && !settled && !fellBack) {
              fallbackToBrowserForTurn();
            }
          }, 15000);
        }

        try {
          audio.muted = false;
          audio.volume = 1;
          this.turnAudioActive = true;
          audio.src = resolvedSrc;
          audio.playbackRate = this.currentRate;
          const playPromise = audio.play();
          if (playPromise && typeof playPromise.then === 'function') {
            playPromise
              .then(() => {
                if (!isStale() && !fellBack) {
                  clearStartupTimer();
                  applyRate();
                  announceElementStart();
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
            announceElementStart();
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
    onFail: () => void,
    onStart?: () => void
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
    const profile = getSpeakerProfile(turn.speaker, speakers);
    // Gender-verified adult device voice; never an arbitrary list entry that
    // could be a child or opposite-gender voice.
    const selection =
      profile.gender === 'female'
        ? selectBestDeviceFemaleVoice(allVoices)
        : selectBestDeviceMaleVoice(allVoices);

    try {
      const utter = new SpeechSynthesisUtterance(turn.text);
      utter.lang = selection.voice?.lang || accent;
      utter.rate = Math.max(0.5, Math.min(2.0, baseRate + profile.rateDelta));
      utter.pitch = profile.pitch;

      if (selection.voice) {
        utter.voice = selection.voice;
      }

      let started = false;
      const fireStart = () => { if (!started) { started = true; onStart?.(); } };
      utter.onstart = fireStart;
      utter.onend = () => { fireStart(); onDone(); };
      utter.onerror = () => onFail();
      window.speechSynthesis.speak(utter);
      // Some engines never fire onstart; caption must not lag a turn.
      window.setTimeout(fireStart, 2000);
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
    onProviderChange?: (provider: 'studio' | 'fallback' | 'browser' | 'loading') => void,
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
        if (!this.cancelled && this.runGen === myGen) {
          if (this.lease) {
            const lease = this.lease;
            this.lease = null;
            lease.release();
          }
          onComplete?.();
        }
        return;
      }

      const turn = turns[idx];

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
          this.pendingStep = () => speakStep(idx + 1);
          if (this.paused) return; // resume() runs pendingStep
          this.pauseTimer = window.setTimeout(() => {
            this.pauseTimer = null;
            const step = this.pendingStep;
            this.pendingStep = null;
            step?.();
          }, pauseMs);
        },
        () => {
          if (!this.cancelled && this.runGen === myGen) {
            onError?.('Speech synthesis failed to play audio on this device.');
            onComplete?.();
          }
        },
        () => onTurnStart?.(idx, turn)
      );
    };

    speakStep(startIdx);
  }
}
