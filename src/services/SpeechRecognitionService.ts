/**
 * IELTS SPRINT — SPEECH RECOGNITION (STT) & WEB AUDIO ACOUSTIC TELEMETRY SERVICE
 * Robust browser speech recognition with graceful silence handling,
 * auto-restart resilience, error recovery, transcript collation, and
 * real-time Web Audio API (AnalyserNode) pitch & volume envelope telemetry.
 */

import { AcousticTelemetry } from '../types/speakingTypes';
import {
  audioBlobToEvidence,
  type SpeakingAudioEvidence
} from '../utils/speakingAudioEvidence';
import {
  createSpeakingMediaRecorder,
  mapSpeakingMicError,
  mapSpeechRecognitionError
} from '../utils/speakingRecorder';
import {
  MAX_RECORDING_MS,
  RecognitionRestartGuard,
  TranscriptAccumulator,
  expressivenessProxyScore,
  loadSttLanguage,
  micLevelFromRms,
  micStreamConstraints,
  recognitionResultsFromEvent,
  resumeAudioContext,
  type SttLanguage
} from '../utils/micCapture';

export interface SpeechRecognitionCallbacks {
  onInterimResult?: (transcript: string) => void;
  onFinalResult?: (transcript: string) => void;
  onSilenceTimeout?: () => void;
  onError?: (error: string) => void;
  /**
   * Recorded-audio capture failed while recognition may still run.
   * Surfaces that keep listening on recognition alone should handle
   * this separately so their mic state does not desync from the
   * still-running recorder; defaults to onError when unhandled.
   */
  onRecordingError?: (error: string) => void;
  onStatusChange?: (status: 'listening' | 'paused' | 'stopped' | 'error') => void;
  onAcousticMetrics?: (metrics: AcousticTelemetry) => void;
}

export class SpeechRecognitionService {
  private recognition: any = null;
  private isListening: boolean = false;
  private isManuallyStopped: boolean = false;
  private currentTranscript: string = '';
  private interimTranscript: string = '';
  private callbacks: SpeechRecognitionCallbacks = {};
  private silenceTimer: NodeJS.Timeout | null = null;
  private silenceThresholdMs: number = 3200; // 3.2s natural thinking pause allowed
  private speechStartTime: number = 0;
  private isSupported: boolean = false;

  // Web Audio API Acoustic Telemetry State
  private audioContext: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private analyserNode: AnalyserNode | null = null;
  private acousticInterval: number | null = null;
  private pitchSamples: number[] = [];
  private volumeSamples: number[] = [];
  private energyDropOffCount: number = 0;
  private wasSpeakingLoudly: boolean = false;
  private hasMeasuredAcousticSample: boolean = false;
  private lastAcousticTelemetry: AcousticTelemetry | null = null;
  // Prompt 10: capture the actual recording alongside recognition so a
  // Speaking band can be evidenced by recorded audio, never typed text.
  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private recordedBlob: Blob | null = null;
  private recordedBlobPromise: Promise<Blob | null> | null = null;
  private recordedMimeType: string = '';
  private captureFailed: boolean = false;
  // Generation guard: a getUserMedia grant landing after stop/restart
  // must be released, never overwrite the newer session's stream.
  private sessionGeneration: number = 0;
  private fatalRecognitionError: boolean = false;
  private readonly restartGuard = new RecognitionRestartGuard();
  private readonly accumulator = new TranscriptAccumulator();
  private durationCapTimer: ReturnType<typeof setTimeout> | null = null;
  private sttLanguage: SttLanguage = 'en-GB';

  constructor() {
    this.checkSupport();
  }

  public checkSupport(): boolean {
    if (typeof window === 'undefined') return false;
    const SpeechRecognition =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition ||
      (window as any).mozSpeechRecognition ||
      (window as any).msSpeechRecognition;
    this.isSupported = !!SpeechRecognition;
    return this.isSupported;
  }

  public setSilenceThreshold(ms: number): void {
    this.silenceThresholdMs = ms;
  }

  private notifyRecordingError(message: string): void {
    (this.callbacks.onRecordingError ?? this.callbacks.onError)?.(message);
  }

  private resetSilenceTimer(): void {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }

    if (this.isListening && !this.isManuallyStopped && this.currentTranscript.trim().length > 0) {
      this.silenceTimer = setTimeout(() => {
        if (this.isListening && !this.isManuallyStopped) {
          this.callbacks.onSilenceTimeout?.();
        }
      }, this.silenceThresholdMs);
    }
  }

  /**
   * Starts non-blocking Web Audio API microphone analysis for real-time RMS volume
   * and fundamental pitch variance (intonation expressiveness vs. monotone detection).
   */
  private async startAcousticTelemetry(generation: number): Promise<void> {
    this.stopAcousticTelemetry();
    // Clear the previous session's recording up front: if this session's
    // microphone is denied, stale audio must never be offered as
    // evidence for the new turn.
    this.recordedChunks = [];
    this.recordedBlob = null;
    this.recordedBlobPromise = null;
    this.recordedMimeType = '';
    this.captureFailed = false;
    this.pitchSamples = [];
    this.volumeSamples = [];
    this.energyDropOffCount = 0;
    this.wasSpeakingLoudly = false;
    this.hasMeasuredAcousticSample = false;
    this.lastAcousticTelemetry = null;

    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.notifyRecordingError(
        'Microphone recording is unavailable in this browser, so this answer cannot be scored as Speaking. Try Chrome, Edge or Safari.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia(micStreamConstraints());

      if (this.isManuallyStopped || generation !== this.sessionGeneration) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      this.mediaStream = stream;
      try {
        if (typeof MediaRecorder !== 'undefined') {
          const recorder = createSpeakingMediaRecorder(stream);
          this.mediaRecorder = recorder;
          this.recordedMimeType = recorder.mimeType || '';
          recorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) this.recordedChunks.push(e.data);
          };
          recorder.onerror = () => {
            this.captureFailed = true;
            this.notifyRecordingError(
              'Audio recording was interrupted. Check your microphone and record the answer again.'
            );
          };
          recorder.start(250);
          if (this.durationCapTimer) clearTimeout(this.durationCapTimer);
          this.durationCapTimer = setTimeout(() => {
            this.durationCapTimer = null;
            if (generation === this.sessionGeneration && !this.isManuallyStopped) {
              this.stopListening(true);
            }
          }, MAX_RECORDING_MS);
        } else {
          this.captureFailed = true;
          this.notifyRecordingError(
            'Microphone recording is not supported in this browser, so this answer cannot be scored as Speaking.'
          );
        }
      } catch (err) {
        this.mediaRecorder = null;
        this.captureFailed = true;
        this.notifyRecordingError(mapSpeakingMicError(err).message);
      }
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const ctx: AudioContext = new AudioCtx();
      this.audioContext = ctx;
      await resumeAudioContext(ctx);

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.75;
      source.connect(analyser);
      this.analyserNode = analyser;

      const timeData = new Float32Array(analyser.fftSize);
      const freqData = new Uint8Array(analyser.frequencyBinCount);

      this.acousticInterval = window.setInterval(() => {
        if (!this.analyserNode || !this.audioContext) return;

        this.analyserNode.getFloatTimeDomainData(timeData);
        this.analyserNode.getByteFrequencyData(freqData);

        // 1. Calculate RMS Volume (0 - 100 normalized)
        let sumSquares = 0;
        for (let i = 0; i < timeData.length; i++) {
          sumSquares += timeData[i] * timeData[i];
        }
        const rms = Math.sqrt(sumSquares / timeData.length);
        const volumeRms = micLevelFromRms(rms);

        // Track sudden energy drop-offs mid-utterance
        if (volumeRms >= 28) {
          this.wasSpeakingLoudly = true;
          this.volumeSamples.push(volumeRms);
        } else if (this.wasSpeakingLoudly && volumeRms < 8) {
          this.energyDropOffCount += 1;
          this.wasSpeakingLoudly = false;
        }

        // 2. Estimate Fundamental Vocal Frequency (85 Hz - 340 Hz human speech band)
        let dominantPitchHz = 0;
        if (volumeRms >= 12) {
          const nyquist = this.audioContext.sampleRate / 2;
          const binHz = nyquist / freqData.length;
          const minBin = Math.max(1, Math.floor(85 / binHz));
          const maxBin = Math.min(freqData.length - 1, Math.ceil(340 / binHz));

          let maxAmp = 0;
          let maxBinIdx = minBin;
          for (let b = minBin; b <= maxBin; b++) {
            if (freqData[b] > maxAmp) {
              maxAmp = freqData[b];
              maxBinIdx = b;
            }
          }

          if (maxAmp > 45) {
            dominantPitchHz = Math.round(maxBinIdx * binHz);
            this.pitchSamples.push(dominantPitchHz);
            if (this.pitchSamples.length > 150) {
              this.pitchSamples.shift();
            }
          }
        }

        // 3. Calculate Pitch Variance (Standard Deviation of active speech frames)
        let pitchVarianceHz: number | null = null;
        if (this.pitchSamples.length >= 4) {
          const mean =
            this.pitchSamples.reduce((acc, v) => acc + v, 0) / this.pitchSamples.length;
          const variance =
            this.pitchSamples.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) /
            this.pitchSamples.length;
          pitchVarianceHz = Math.round(Math.sqrt(variance));
        }

        // Variation proxy only, never floored: monotone delivery scores
        // near zero; null until enough voiced frames exist.
        const expressivenessScore: number | null =
          expressivenessProxyScore(pitchVarianceHz);

        this.hasMeasuredAcousticSample = true;
        this.lastAcousticTelemetry = {
          volumeRms,
          pitchHz: dominantPitchHz,
          pitchVarianceHz,
          expressivenessScore,
          energyDropOffs: this.energyDropOffCount,
          isMeasured: true
        };

        this.callbacks.onAcousticMetrics?.(this.lastAcousticTelemetry);

        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('bandsprint_barnaby_mic_level', {
              detail: {
                level: Math.min(1, Math.max(0, volumeRms / 100)),
                active: true,
              },
            })
          );
        }
      }, 120);
    } catch (err) {
      // Never silent: without the raw stream there is no recorded-audio
      // evidence and the answer cannot earn a Speaking band, even if
      // recognition itself keeps running.
      if (generation === this.sessionGeneration && !this.isManuallyStopped) {
        this.captureFailed = true;
        this.notifyRecordingError(
          `${mapSpeakingMicError(err, {
            secureContext:
              typeof window !== 'undefined' ? window.isSecureContext : undefined
          }).message} Without recorded audio this answer cannot be scored as Speaking.`
        );
      }
    }
  }

  private stopAcousticTelemetry(): void {
    if (this.durationCapTimer) {
      clearTimeout(this.durationCapTimer);
      this.durationCapTimer = null;
    }
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      const recorder = this.mediaRecorder;
      // Capture by value: a restart before onstop must not contaminate
      // this Blob, and tracks stop only once the final chunk flushed
      // (or the timeout fallback fires — onstop is not guaranteed).
      const chunks = this.recordedChunks;
      const stream = this.mediaStream;
      const failedAtStop = this.captureFailed;
      const mimeAtStop = this.recordedMimeType;
      this.recordedBlobPromise = new Promise<Blob | null>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          const type = recorder.mimeType || mimeAtStop || chunks[0]?.type || '';
          const blob = new Blob(chunks, type ? { type } : undefined);
          const result = !failedAtStop && blob.size > 0 ? blob : null;
          // Only publish if no newer session has taken over.
          if (this.recordedChunks === chunks) {
            this.recordedBlob = result;
          }
          if (stream) {
            stream.getTracks().forEach((track) => {
              try {
                track.stop();
              } catch {}
            });
            if (this.mediaStream === stream) this.mediaStream = null;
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
      this.mediaRecorder = null;
    } else if (this.mediaStream) {
      try {
        this.mediaStream.getTracks().forEach((track) => track.stop());
      } catch {}
      this.mediaStream = null;
    }
    if (this.acousticInterval !== null) {
      clearInterval(this.acousticInterval);
      this.acousticInterval = null;
    }
    if (this.audioContext) {
      try {
        this.audioContext.close();
      } catch {}
      this.audioContext = null;
    }
    this.analyserNode = null;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('bandsprint_barnaby_mic_level', {
          detail: { level: 0, active: false },
        })
      );
    }
  }

  /** Recorded-audio evidence for Speaking evaluation (Prompt 10). */
  public async getRecordedAudioEvidence(): Promise<SpeakingAudioEvidence | null> {
    if (this.captureFailed) return null;
    let blob = this.recordedBlob;
    if (!blob && this.recordedBlobPromise) {
      blob = await this.recordedBlobPromise.catch((): null => null);
    }
    if (!blob && !this.mediaRecorder && this.recordedChunks.length > 0) {
      // Recorder already inactive but onstop never published a Blob.
      // Use the real container type — never hardcode WebM (Safari MP4).
      const type = this.recordedMimeType || this.recordedChunks[0]?.type || '';
      blob = new Blob(this.recordedChunks, type ? { type } : undefined);
    }
    return audioBlobToEvidence(blob);
  }

  public getLastAcousticTelemetry(): AcousticTelemetry | undefined {
    if (!this.hasMeasuredAcousticSample || !this.lastAcousticTelemetry) {
      return undefined;
    }
    return { ...this.lastAcousticTelemetry };
  }

  public startListening(
    callbacks: SpeechRecognitionCallbacks,
    opts?: { language?: SttLanguage }
  ): boolean {
    if (!this.checkSupport()) {
      callbacks.onError?.(
        'Speech recognition is not supported in this browser. Try Chrome or Edge to answer aloud — typed text is not scored as Speaking.'
      );
      return false;
    }

    this.stopListening(true);
    this.callbacks = callbacks;
    this.isManuallyStopped = false;
    this.fatalRecognitionError = false;
    this.restartGuard.reset();
    this.accumulator.reset();
    this.sttLanguage = opts?.language ?? loadSttLanguage();
    const generation = ++this.sessionGeneration;
    // No stale evidence may survive into this session (see above).
    this.recordedChunks = [];
    this.recordedBlob = null;
    this.recordedBlobPromise = null;
    this.recordedMimeType = '';
    this.captureFailed = false;
    this.currentTranscript = '';
    this.interimTranscript = '';
    this.hasMeasuredAcousticSample = false;
    this.lastAcousticTelemetry = null;
    this.speechStartTime = Date.now();

    try {
      const SpeechRecognition =
        (window as any).SpeechRecognition ||
        (window as any).webkitSpeechRecognition;

      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = this.sttLanguage; // en-GB IELTS, or bn-BD Bangla/Banglish practice
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        this.isListening = true;
        this.callbacks.onStatusChange?.('listening');
      };

      recognition.onresult = (event: any) => {
        if (generation !== this.sessionGeneration) return;
        // Accumulator commits finals across Chrome restarts — a fresh
        // session's result list must never wipe earlier speech.
        const { finalText, fullText } = this.accumulator.ingest(
          recognitionResultsFromEvent(event)
        );
        this.restartGuard.noteResult();
        if (finalText !== this.currentTranscript) {
          this.currentTranscript = finalText;
          this.callbacks.onFinalResult?.(finalText);
        }
        this.interimTranscript = fullText.slice(finalText.length).trim();
        this.callbacks.onInterimResult?.(fullText);

        // Refresh candidate silence detector
        this.resetSilenceTimer();
      };

      recognition.onerror = (event: any) => {
        const info = mapSpeechRecognitionError(event.error, {
          manuallyStopped: this.isManuallyStopped
        });
        if (info.fatal) {
          // Denied/no-device must not auto-restart into an error loop.
          this.fatalRecognitionError = true;
          this.restartGuard.markFatal();
        }
        if (!info.message) return;
        this.callbacks.onError?.(info.message);
        this.callbacks.onStatusChange?.('error');
      };

      recognition.onend = () => {
        this.isListening = false;
        if (generation !== this.sessionGeneration) return;
        // Commit this session's finals before any restart so the next
        // session's fresh result list cannot wipe them.
        this.accumulator.commitSession();
        this.currentTranscript = this.accumulator.finalText();
        this.interimTranscript = '';
        if (this.isManuallyStopped || this.fatalRecognitionError) {
          this.callbacks.onStatusChange?.('stopped');
          return;
        }
        // Bounded restart with exponential backoff — never an immediate
        // or unbounded loop when recognition keeps ending.
        const scheduled = this.restartGuard.scheduleRestart(
          () => {
            if (
              this.isManuallyStopped ||
              this.fatalRecognitionError ||
              generation !== this.sessionGeneration
            ) {
              return;
            }
            try {
              recognition.start();
              this.isListening = true;
              this.callbacks.onStatusChange?.('listening');
            } catch {
              this.callbacks.onStatusChange?.('stopped');
            }
          },
          () => {
            this.callbacks.onError?.(
              'Speech recognition keeps disconnecting. Check your microphone and connection, then try again.'
            );
            this.callbacks.onStatusChange?.('stopped');
          }
        );
        if (!scheduled && !this.restartGuard.exhausted) {
          this.callbacks.onStatusChange?.('stopped');
        }
      };

      this.recognition = recognition;
      recognition.start();
      void this.startAcousticTelemetry(generation);
      return true;
    } catch (err: any) {
      this.callbacks.onError?.(err?.message || 'Failed to start microphone speech engine.');
      return false;
    }
  }

  public stopListening(preserveTranscript: boolean = false): string {
    this.isManuallyStopped = true;
    this.restartGuard.cancelPending();
    this.sessionGeneration += 1;
    this.stopAcousticTelemetry();
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }

    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {}
      this.recognition = null;
    }

    this.isListening = false;
    this.callbacks.onStatusChange?.('stopped');

    const result = this.accumulator.fullText() ||
      (this.currentTranscript + ' ' + this.interimTranscript).trim();
    if (!preserveTranscript) {
      this.currentTranscript = '';
      this.interimTranscript = '';
      this.accumulator.reset();
    }
    return result;
  }

  public getTranscript(): string {
    return this.accumulator.fullText() ||
      (this.currentTranscript + ' ' + this.interimTranscript).trim();
  }

  public getSttLanguage(): SttLanguage {
    return this.sttLanguage;
  }

  public getElapsedTimeSec(): number {
    if (!this.speechStartTime) return 0;
    return Math.max(0, Math.floor((Date.now() - this.speechStartTime) / 1000));
  }

  public getAnalyserNode(): AnalyserNode | null {
    return this.analyserNode;
  }
}

export const speechRecognitionService = new SpeechRecognitionService();

