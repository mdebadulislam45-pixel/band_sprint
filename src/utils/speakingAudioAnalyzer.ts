import { AcousticTelemetry } from '../types/speakingTypes';
import { expressivenessProxyScore, micLevelFromRms, resumeAudioContext } from './micCapture';

export interface LiveAcousticSnapshot {
  acousticMetrics?: AcousticTelemetry;
  /**
   * Mic level / clarity estimate (0-100) derived from microphone volume
   * stability only. It is NOT intelligibility, NOT pronunciation quality,
   * and must never be converted into or persisted as an IELTS band.
   * Field name kept for stored-record compatibility.
   */
  clarityScore?: number;
  pauseCount: number | null;
  longPauseCount: number | null;
  activeSpeechMs: number;
}

export interface SpeakingAcousticMonitor {
  stop: () => LiveAcousticSnapshot;
}

/**
 * Passive Web Audio acoustic analyzer for live microphone streams.
 * Strictly returns measured acoustic telemetry ONLY when real vocal frames
 * above the speech noise floor are detected. Returns empty telemetry when
 * silent or unsupported (never fabricates hardcoded clarity/expressiveness defaults).
 */
export function startSpeakingAcousticMonitor(
  stream: MediaStream,
  opts?: { onLevel?: (levelRms100: number) => void }
): SpeakingAcousticMonitor {
  let closed = false;
  let audioCtx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let intervalId: number | null = null;

  const activeRmsSamples: number[] = [];
  const activeCentroidSamples: number[] = [];
  let speechHasBegun = false;
  let silenceRunMs = 0;
  let pauseCount = 0;
  let longPauseCount = 0;
  let energyDropOffs = 0;
  let prevFrameActive = false;

  const SAMPLE_INTERVAL_MS = 100;
  const VOICE_RMS_THRESHOLD = 0.018;

  try {
    const Ctx =
      typeof window !== 'undefined'
        ? (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (Ctx && stream.getAudioTracks().length > 0) {
      audioCtx = new Ctx();
      // iOS Safari creates AudioContexts suspended until resumed in a gesture.
      void resumeAudioContext(audioCtx);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.5;
      sourceNode = audioCtx.createMediaStreamSource(stream);
      sourceNode.connect(analyser);

      const timeBuf = new Float32Array(analyser.fftSize);
      const freqBuf = new Uint8Array(analyser.frequencyBinCount);

      intervalId = window.setInterval(() => {
        if (closed || !analyser || !audioCtx) return;
        analyser.getFloatTimeDomainData(timeBuf);
        analyser.getByteFrequencyData(freqBuf);

        let sumSq = 0;
        for (let i = 0; i < timeBuf.length; i++) {
          sumSq += timeBuf[i] * timeBuf[i];
        }
        const rms = Math.sqrt(sumSq / timeBuf.length);
        opts?.onLevel?.(micLevelFromRms(rms));
        const isActive = rms >= VOICE_RMS_THRESHOLD;

        if (isActive) {
          if (speechHasBegun && silenceRunMs >= 700) {
            pauseCount += 1;
            if (silenceRunMs >= 2200) {
              longPauseCount += 1;
            }
          }
          speechHasBegun = true;
          silenceRunMs = 0;
          activeRmsSamples.push(Math.min(100, rms * 260));

          // Compute weighted spectral energy proxy in voice band (85Hz - 3400Hz)
          const binHz = audioCtx.sampleRate / analyser.fftSize;
          const minBin = Math.max(1, Math.floor(85 / binHz));
          const maxBin = Math.min(freqBuf.length - 1, Math.ceil(3400 / binHz));
          let weightedSum = 0;
          let magSum = 0;
          for (let b = minBin; b <= maxBin; b++) {
            const mag = freqBuf[b];
            weightedSum += mag * (b * binHz);
            magSum += mag;
          }
          if (magSum > 0) {
            activeCentroidSamples.push(weightedSum / magSum);
          }
          prevFrameActive = true;
        } else {
          if (prevFrameActive && rms < VOICE_RMS_THRESHOLD * 0.45) {
            energyDropOffs += 1;
          }
          prevFrameActive = false;
          if (speechHasBegun) {
            silenceRunMs += SAMPLE_INTERVAL_MS;
          }
        }
      }, SAMPLE_INTERVAL_MS);
    }
  } catch {
    // Graceful no-op in headless/unsupported contexts
  }

  return {
    stop: (): LiveAcousticSnapshot => {
      if (!closed) {
        closed = true;
        opts?.onLevel?.(0);
        if (intervalId !== null) {
          window.clearInterval(intervalId);
          intervalId = null;
        }
        try {
          sourceNode?.disconnect();
          analyser?.disconnect();
          if (audioCtx && audioCtx.state !== 'closed') {
            void audioCtx.close();
          }
        } catch {}
      }

      const activeSpeechMs = activeRmsSamples.length * SAMPLE_INTERVAL_MS;
      // Require at least 600ms (6 real voice frames) to treat microphone telemetry as measured speech
      if (activeRmsSamples.length < 6) {
        return {
          pauseCount: null,
          longPauseCount: null,
          activeSpeechMs
        };
      }

      const avgVolume =
        activeRmsSamples.reduce((a, b) => a + b, 0) / activeRmsSamples.length;

      let pitchVarianceHz: number | null = null;
      let meanCentroid = 0;
      if (activeCentroidSamples.length >= 6) {
        meanCentroid =
          activeCentroidSamples.reduce((a, b) => a + b, 0) / activeCentroidSamples.length;
        const variance =
          activeCentroidSamples.reduce((acc, v) => acc + Math.pow(v - meanCentroid, 2), 0) /
          activeCentroidSamples.length;
        pitchVarianceHz = Math.round(Math.sqrt(variance));
      }

      // Spectral-centroid variation proxy only — not a pronunciation
      // measure, and never floored: flat delivery scores near zero.
      const expressivenessScore = expressivenessProxyScore(
        pitchVarianceHz !== null ? pitchVarianceHz / 9 : null
      );

      // Mic level / clarity estimate: volume steadiness from live vocal frames only.
      // Louder/steadier mic input raises it; it says nothing about how
      // intelligible or well-pronounced the speech was.
      const volumeStability = Math.max(0, Math.min(96, Math.round(avgVolume * 0.9 - energyDropOffs * 1.4)));

      return {
        clarityScore: volumeStability,
        pauseCount,
        longPauseCount,
        activeSpeechMs,
        acousticMetrics: {
          volumeRms: Math.round(avgVolume),
          // Spectral centroid is NOT fundamental pitch — 0 = not measured.
          pitchHz: 0,
          pitchVarianceHz,
          expressivenessScore,
          energyDropOffs,
          isMeasured: true
        }
      };
    }
  };
}

/**
 * Converts a recorded audio Blob into raw base64 for verified multimodal endpoint upload.
 */
export async function blobToBase64(blob: Blob): Promise<string> {
  if (!blob || blob.size === 0) return '';
  return new Promise((resolve) => {
    try {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : '');
      };
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    } catch {
      resolve('');
    }
  });
}
