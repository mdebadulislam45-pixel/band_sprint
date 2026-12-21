/**
 * Shared microphone recorder for Speaking surfaces (Phase C5).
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
 * (a second start while recording is ignored), stop() is idempotent and
 * returns the same promise/Blob to every caller, discard() stops and
 * drops the capture (retake / skip / unmount).
 */
export class SpeakingRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private stopPromise: Promise<Blob | null> | null = null;
  private lastBlob: Blob | null = null;
  private starting = false;

  get isRecording(): boolean {
    return Boolean(this.recorder && this.recorder.state !== 'inactive');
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
   * and recording has started; false when unsupported or permission is
   * denied (caller labels the answer unscored / typed in that case).
   * Clears any previous capture, so retakes never reuse stale audio.
   */
  async start(): Promise<boolean> {
    if (this.isRecording || this.starting) return this.isRecording;
    this.lastBlob = null;
    this.stopPromise = null;
    this.chunks = [];
    if (!SpeakingRecorder.isSupported()) return false;
    this.starting = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.stream = stream;
      const recorder = new MediaRecorder(stream);
      this.recorder = recorder;
      recorder.ondataavailable = (e: BlobEvent) => {
        if (e.data && e.data.size > 0) this.chunks.push(e.data);
      };
      recorder.start(250);
      return true;
    } catch {
      this.stopTracks();
      this.recorder = null;
      return false;
    } finally {
      this.starting = false;
    }
  }

  /**
   * Stop capturing and resolve the recorded Blob (null when nothing was
   * recorded). Idempotent: concurrent/repeat callers share one promise,
   * and callers after completion get the same Blob until the next start()
   * or discard(). Capture the returned promise by value when the surface
   * immediately starts the next turn — a later start() clears state.
   */
  stop(): Promise<Blob | null> {
    if (this.stopPromise) return this.stopPromise;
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
    this.stopPromise = new Promise<Blob | null>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        const blob = new Blob(chunks, {
          type: recorder.mimeType || 'audio/webm',
        });
        const result = blob.size > 0 ? blob : null;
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
    const recorder = this.recorder;
    this.recorder = null;
    this.chunks = [];
    this.lastBlob = null;
    this.stopPromise = null;
    if (recorder && recorder.state !== 'inactive') {
      recorder.ondataavailable = null;
      recorder.onstop = null;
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
