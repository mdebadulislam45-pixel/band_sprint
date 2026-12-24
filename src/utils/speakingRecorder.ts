/**
 * Shared microphone recorder for Speaking surfaces (Phase C5, hardened Phase D).
 *
 * Mirrors the capture pattern of the already-wired flows
 * (SpeakingPracticeMode / SpeakingExamMockMode): getUserMedia +
 * MediaRecorder with 250 ms timeslices alongside speech recognition,
 * stop awaited via onstop with a 600 ms timeout fallback, tracks always
 * stopped. The recorded Blob is what audioBlobToEvidence turns into the
 * recorded-audio evidence the server gate (Prompt 10) requires — typed
 * text can never produce one.
 *
 * One instance per surface, held in a ref. start() is re-entry safe
 * (a second start while recording/starting shares the first), stop() is
 * idempotent and returns the same promise/Blob to every caller,
 * discard() stops and drops the capture (retake / skip / unmount) and
 * also cancels a start() still waiting on the permission prompt, so a
 * stream granted after exit is stopped immediately instead of leaking.
 *
 * Failures are never silent at this layer: start() resolves false and
 * `lastError` carries the mapped, user-readable reason (permission
 * denied vs no device vs device busy vs unsupported/insecure).
 */
import { MIN_RECORDED_AUDIO_BYTES } from './speakingAudioEvidence';
import { MAX_RECORDING_MS, micStreamConstraints } from './micCapture';

/**
 * Mime candidates in preference order. Only containers the Prompt 10
 * evidence validator recognises are listed: WebM/Opus (Chrome/Edge),
 * MP4/AAC (Safari/iOS, which has no WebM recorder), Ogg/Opus (Firefox).
 * When none is supported the browser default is used.
 */
export const SPEAKING_RECORDER_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
] as const;

/**
 * Pure mime selection: first candidate the browser claims to support,
 * or undefined for "use the browser default". `isTypeSupported` is
 * injectable for tests; by default MediaRecorder.isTypeSupported is
 * consulted (guarded — some browsers throw on unknown types).
 */
export function pickSpeakingRecorderMimeType(
  isTypeSupported?: (mimeType: string) => boolean
): string | undefined {
  const check =
    isTypeSupported ||
    ((mimeType: string) => {
      try {
        return (
          typeof MediaRecorder !== 'undefined' &&
          typeof MediaRecorder.isTypeSupported === 'function' &&
          MediaRecorder.isTypeSupported(mimeType)
        );
      } catch {
        return false;
      }
    });
  for (const candidate of SPEAKING_RECORDER_MIME_CANDIDATES) {
    try {
      if (check(candidate)) return candidate;
    } catch {
      // A throwing isTypeSupported must not break recording; keep looking.
    }
  }
  return undefined;
}

/**
 * Create a MediaRecorder with the mime fallback chain. If constructing
 * with the picked mime throws (isTypeSupported lied), fall back to the
 * browser default rather than failing the whole capture.
 */
export function createSpeakingMediaRecorder(stream: MediaStream): MediaRecorder {
  const mimeType = pickSpeakingRecorderMimeType();
  if (mimeType) {
    try {
      return new MediaRecorder(stream, { mimeType });
    } catch {
      // fall through to browser default
    }
  }
  return new MediaRecorder(stream);
}

export type SpeakingMicErrorKind =
  | 'unsupported'
  | 'insecure-context'
  | 'permission-denied'
  | 'no-device'
  | 'device-busy'
  | 'recorder-error'
  | 'cancelled'
  | 'unknown';

export interface SpeakingMicError {
  kind: SpeakingMicErrorKind;
  /** User-readable message; never leaks raw DOMException names. */
  message: string;
}

const MIC_ERROR_MESSAGES: Record<SpeakingMicErrorKind, string> = {
  unsupported:
    'Microphone recording is not supported in this browser. Try Chrome, Edge or Safari to answer aloud — typed text is not scored as Speaking.',
  'insecure-context':
    'Microphone access needs a secure (HTTPS) page. Open BandSprint over HTTPS to record spoken answers.',
  'permission-denied':
    'Microphone permission was denied. Allow microphone access in your browser settings, then try recording again.',
  'no-device':
    'No microphone was detected. Connect a microphone, check it is selected as the input device, then try again.',
  'device-busy':
    'Your microphone is busy or could not be opened — another app may be using it. Close other recording apps and try again.',
  'recorder-error':
    'Audio recording was interrupted. Check your microphone and try recording again.',
  cancelled: 'Microphone recording was cancelled before it started.',
  unknown:
    'Microphone recording could not be started. Check your microphone and browser permissions, then try again.',
};

export function speakingMicError(kind: SpeakingMicErrorKind): SpeakingMicError {
  return { kind, message: MIC_ERROR_MESSAGES[kind] };
}

/**
 * Pure mapping from a getUserMedia / MediaRecorder failure to a clear
 * user message. Denied, no-device and busy are distinct states with
 * distinct remedies; they must never collapse into one vague message.
 */
export function mapSpeakingMicError(
  err: unknown,
  opts?: { secureContext?: boolean }
): SpeakingMicError {
  if (opts?.secureContext === false) return speakingMicError('insecure-context');
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name || '')
      : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return speakingMicError('permission-denied');
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return speakingMicError('no-device');
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return speakingMicError('device-busy');
    case 'NotSupportedError':
    case 'TypeError':
      return speakingMicError('unsupported');
    case 'InvalidStateError':
      return speakingMicError('recorder-error');
    default:
      return speakingMicError('unknown');
  }
}

export interface SpeechRecognitionErrorInfo {
  /** User-readable message, or null for benign events (pause/abort). */
  message: string | null;
  /** Fatal errors must not auto-restart recognition (restart loop). */
  fatal: boolean;
}

/** Pure mapping for Web Speech API recognition error codes. */
export function mapSpeechRecognitionError(
  code: string | undefined | null,
  opts?: { manuallyStopped?: boolean }
): SpeechRecognitionErrorInfo {
  switch (code) {
    case 'no-speech':
      return { message: null, fatal: false };
    case 'aborted':
      return { message: null, fatal: !opts?.manuallyStopped };
    case 'not-allowed':
    case 'service-not-allowed':
      return {
        message:
          'Microphone access was denied for speech recognition. Allow microphone permission in your browser, then try again.',
        fatal: true,
      };
    case 'audio-capture':
      return {
        message:
          'No working microphone was found for speech recognition. Connect a microphone and check no other app is using it.',
        fatal: true,
      };
    case 'network':
      return {
        message:
          'Speech recognition lost its network connection. Check your internet connection and try speaking again.',
        fatal: false,
      };
    case 'language-not-supported':
      return {
        message: 'Speech recognition does not support the selected language in this browser.',
        fatal: true,
      };
    default:
      return {
        message: 'Speech recognition stopped unexpectedly. Please try speaking again.',
        fatal: false,
      };
  }
}

export interface RecordedAudioAssessment {
  /** True when the blob can serve as recorded-audio evidence. */
  usable: boolean;
  reason: 'ok' | 'empty' | 'too-short';
  message: string;
}

/**
 * Pure empty/too-short rejection, mirroring the evidence minimum so
 * surfaces can tell the student immediately instead of discovering at
 * evaluation time that the answer is unscored.
 */
export function assessRecordedAudioBlob(
  blob: Blob | null | undefined
): RecordedAudioAssessment {
  if (!blob || blob.size === 0) {
    return {
      usable: false,
      reason: 'empty',
      message:
        'No audio was captured. Check your microphone input and record your answer again.',
    };
  }
  if (blob.size < MIN_RECORDED_AUDIO_BYTES) {
    return {
      usable: false,
      reason: 'too-short',
      message:
        'That recording was too short to assess. Record a full spoken answer, then submit again.',
    };
  }
  return { usable: true, reason: 'ok', message: '' };
}

interface ActiveCapture {
  failed: boolean;
  mimeType: string;
}

export class SpeakingRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private stopPromise: Promise<Blob | null> | null = null;
  private startPromise: Promise<boolean> | null = null;
  private startGeneration = 0;
  private lastBlob: Blob | null = null;
  private starting = false;
  private generation = 0;
  private activeCapture: ActiveCapture | null = null;
  private _lastError: SpeakingMicError | null = null;
  private durationCapTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly maxDurationMs: number;

  constructor(opts?: { maxDurationMs?: number }) {
    this.maxDurationMs =
      opts?.maxDurationMs && opts.maxDurationMs > 0 ? opts.maxDurationMs : MAX_RECORDING_MS;
  }

  get isRecording(): boolean {
    return Boolean(this.recorder && this.recorder.state !== 'inactive');
  }

  /** Why the last start()/capture failed, for a clear user message. */
  get lastError(): SpeakingMicError | null {
    return this._lastError;
  }

  /** True when this browser can record at all (no permission implied). */
  static isSupported(): boolean {
    return (
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices) &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof MediaRecorder !== 'undefined'
    );
  }

  /**
   * Begin capturing. Resolves true once the microphone stream is granted
   * and recording has started; false when unsupported, permission is
   * denied, no device exists, the device is busy, or the start was
   * cancelled by stop()/discard() — see `lastError` for the reason
   * (caller labels the answer unscored / typed in that case).
   * Clears any previous capture, so retakes never reuse stale audio.
   */
  start(): Promise<boolean> {
    if (this.isRecording) return Promise.resolve(true);
    if (this.startPromise) {
      // Share a live pending start; a cancelled one settles first, then
      // this call starts fresh instead of inheriting the cancellation.
      return this.startGeneration === this.generation
        ? this.startPromise
        : this.startPromise.then(() => this.start());
    }
    const generation = ++this.generation;
    this.startGeneration = generation;
    this.lastBlob = null;
    this.stopPromise = null;
    this.chunks = [];
    this._lastError = null;
    this.activeCapture = null;
    if (!SpeakingRecorder.isSupported()) {
      this._lastError = speakingMicError(
        typeof window !== 'undefined' && window.isSecureContext === false
          ? 'insecure-context'
          : 'unsupported'
      );
      return Promise.resolve(false);
    }
    this.starting = true;
    this.startPromise = (async (): Promise<boolean> => {
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia(micStreamConstraints());
        if (generation !== this.generation) {
          // stop()/discard() landed while the permission prompt was open:
          // release the just-granted microphone instead of leaking it.
          stream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {}
          });
          this._lastError = speakingMicError('cancelled');
          return false;
        }
        this.stream = stream;
        const recorder = createSpeakingMediaRecorder(stream);
        this.recorder = recorder;
        const capture: ActiveCapture = {
          failed: false,
          mimeType: recorder.mimeType || '',
        };
        this.activeCapture = capture;
        recorder.ondataavailable = (e: BlobEvent) => {
          if (e.data && e.data.size > 0) this.chunks.push(e.data);
        };
        recorder.onerror = () => {
          capture.failed = true;
          this._lastError = speakingMicError('recorder-error');
        };
        stream.getTracks().forEach((track) => {
          if (typeof track.addEventListener === 'function') {
            track.addEventListener('ended', () => {
              if (this.recorder === recorder && recorder.state !== 'inactive') {
                capture.failed = true;
                this._lastError = speakingMicError('device-busy');
                try {
                  recorder.stop();
                } catch {}
              }
            });
          }
        });
        recorder.start(250);
        // Duration cap: a forgotten recording must not run (and hold the
        // mic) forever. Auto-stop finalises the capture like stop().
        if (this.durationCapTimer) clearTimeout(this.durationCapTimer);
        this.durationCapTimer = setTimeout(() => {
          this.durationCapTimer = null;
          if (this.recorder === recorder && recorder.state !== 'inactive') {
            void this.stop();
          }
        }, this.maxDurationMs);
        return true;
      } catch (err) {
        this._lastError = mapSpeakingMicError(err, {
          secureContext:
            typeof window !== 'undefined' ? window.isSecureContext : undefined,
        });
        if (stream) {
          stream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {}
          });
        }
        if (this.stream === stream) this.stream = null;
        this.recorder = null;
        this.activeCapture = null;
        return false;
      } finally {
        this.starting = false;
        this.startPromise = null;
      }
    })();
    return this.startPromise;
  }

  /**
   * Stop capturing and resolve the recorded Blob (null when nothing was
   * recorded or the capture errored — partial audio from an interrupted
   * recorder is never presented as evidence). Idempotent:
   * concurrent/repeat callers share one promise, and callers after
   * completion get the same Blob until the next start() or discard().
   * Capture the returned promise by value when the surface immediately
   * starts the next turn — a later start() clears state. Calling stop()
   * while start() still waits on permission cancels that start.
   */
  stop(): Promise<Blob | null> {
    if (this.durationCapTimer) { clearTimeout(this.durationCapTimer); this.durationCapTimer = null; }
    if (this.stopPromise) return this.stopPromise;
    if (this.starting) {
      this.generation += 1;
      return Promise.resolve(null);
    }
    const recorder = this.recorder;
    if (!recorder || recorder.state === 'inactive') {
      this.stopTracks();
      return Promise.resolve(this.lastBlob);
    }
    // Capture chunks/stream by value: the surface may immediately start the
    // next turn while this stop is still finalising, and that must not
    // corrupt this Blob or stop the new turn's microphone tracks.
    const chunks = this.chunks;
    const stream = this.stream;
    const capture = this.activeCapture;
    this.stopPromise = new Promise<Blob | null>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        // Never mislabel the container: use what the recorder actually
        // produced (Safari MP4 must not be called WebM).
        const type =
          recorder.mimeType || capture?.mimeType || chunks[0]?.type || '';
        const blob = new Blob(chunks, type ? { type } : undefined);
        const result = !capture?.failed && blob.size > 0 ? blob : null;
        if (this.recorder === recorder) {
          this.lastBlob = result;
        }
        if (stream) {
          stream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {}
          });
          if (this.stream === stream) this.stream = null;
        }
        resolve(result);
      };
      const timer = setTimeout(finish, 600);
      recorder.onstop = () => {
        clearTimeout(timer);
        finish();
      };
      try {
        recorder.stop();
      } catch {
        clearTimeout(timer);
        finish();
      }
    });
    return this.stopPromise;
  }

  /** Stop and drop any capture (retake, skip, exit, unmount). */
  discard(): void {
    if (this.durationCapTimer) { clearTimeout(this.durationCapTimer); this.durationCapTimer = null; }
    this.generation += 1;
    const recorder = this.recorder;
    this.recorder = null;
    this.chunks = [];
    this.lastBlob = null;
    this.stopPromise = null;
    this.activeCapture = null;
    if (recorder && recorder.state !== 'inactive') {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      try {
        recorder.stop();
      } catch {}
    }
    this.stopTracks();
  }

  private stopTracks(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      this.stream = null;
    }
  }
}
