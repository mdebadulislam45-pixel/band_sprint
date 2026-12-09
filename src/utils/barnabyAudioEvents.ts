export type BarnabyFiveViseme =
  | 'rest'
  | 'open-ah'
  | 'round-oh'
  | 'wide-ee'
  | 'soft-consonant';

export interface BarnabyAudioRmsDetail {
  rms: number;
  active: boolean;
  viseme?: BarnabyFiveViseme;
}

/** Custom event so any external audio player in BandSprint can feed RMS amplitude to Barnaby */
export const BARNABY_AUDIO_RMS_EVENT = 'bandsprint_barnaby_audio_rms';

export function emitBarnabyAudioRms(
  rms: number,
  active: boolean,
  viseme?: BarnabyFiveViseme
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<BarnabyAudioRmsDetail>(BARNABY_AUDIO_RMS_EVENT, {
      detail: { rms, active, viseme },
    })
  );
}

/** Custom event carrying Barnaby's verified voice telemetry label */
export const BARNABY_VOICE_LABEL_EVENT = 'bandsprint_barnaby_voice_label';

export function emitBarnabyVoiceLabel(voiceLabel: string | null, active: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(BARNABY_VOICE_LABEL_EVENT, { detail: { voiceLabel, active } })
  );
}

/**
 * Classifies live AnalyserNode time-domain RMS + spectral bands into 5 visemes.
 */
export function classifySpectrumToViseme(
  rms: number,
  freqBins: Uint8Array
): BarnabyFiveViseme {
  if (rms < 0.055) return 'rest';
  if (rms < 0.17) return 'soft-consonant';

  // Low formant energy (F1 ~ bins 1..5), mid formant (bins 6..12), bright F2/F3 (bins 13..24)
  let low = 0;
  let mid = 0;
  let high = 0;
  const maxBin = Math.min(freqBins.length, 26);
  for (let i = 1; i < maxBin; i++) {
    const val = freqBins[i];
    if (i <= 5) low += val;
    else if (i <= 12) mid += val;
    else high += val;
  }

  const lowAvg = low / 5;
  const midAvg = mid / 7;
  const highAvg = high / Math.max(1, maxBin - 13);

  // High F2/F3 spread relative to low F1 => 'wide-ee'
  if (highAvg > lowAvg * 0.72 && highAvg > 38) {
    return 'wide-ee';
  }
  // Strong rounded low F1 without wide upper spread => 'round-oh'
  if (lowAvg > midAvg * 1.18 && lowAvg > 65) {
    return 'round-oh';
  }
  // Strong mid/open F1 => 'open-ah'
  if (rms >= 0.24) {
    return 'open-ah';
  }
  return 'soft-consonant';
}

export interface DecodedAudioRmsEnvelope {
  stepSec: number;
  rms: Float32Array;
  visemes: BarnabyFiveViseme[];
}

const decodedEnvelopeCache = new Map<string, DecodedAudioRmsEnvelope>();
const envelopeInflight = new Map<string, Promise<DecodedAudioRmsEnvelope | null>>();

function classifyFrameVisemeFromZcr(normRms: number, zcrPerSec: number): BarnabyFiveViseme {
  if (normRms < 0.055) return 'rest';
  if (normRms < 0.17) return 'soft-consonant';
  if (zcrPerSec > 2600) return 'wide-ee';
  if (zcrPerSec < 1050 && normRms >= 0.34) return 'round-oh';
  if (normRms >= 0.24) return 'open-ah';
  return 'soft-consonant';
}

function buildEnvelopeFromAudioBuffer(buffer: AudioBuffer): DecodedAudioRmsEnvelope {
  const stepSec = 0.02;
  const sampleRate = Math.max(8000, buffer.sampleRate || 24000);
  const frameLen = Math.max(128, Math.round(sampleRate * stepSec));
  const data = buffer.getChannelData(0);
  const frameCount = Math.max(1, Math.ceil(data.length / frameLen));
  const rms = new Float32Array(frameCount);
  const visemes: BarnabyFiveViseme[] = new Array(frameCount);

  for (let f = 0; f < frameCount; f++) {
    const start = f * frameLen;
    const end = Math.min(data.length, start + frameLen);
    const len = Math.max(1, end - start);
    let sumSq = 0;
    let zeroCrossings = 0;
    let prev = data[start] || 0;
    for (let i = start; i < end; i++) {
      const sample = data[i];
      sumSq += sample * sample;
      if ((sample >= 0 && prev < 0) || (sample < 0 && prev >= 0)) {
        zeroCrossings += 1;
      }
      prev = sample;
    }
    const rawRms = Math.sqrt(sumSq / len);
    // Noise gate below 0.012 keeps pauses strictly silent; speech peaks saturate near 1.0
    const normRms = rawRms <= 0.012 ? 0 : Math.min(1, (rawRms - 0.012) / 0.145);
    const frameDurSec = len / sampleRate;
    const zcrPerSec = frameDurSec > 0 ? zeroCrossings / frameDurSec : 0;
    rms[f] = normRms;
    visemes[f] = classifyFrameVisemeFromZcr(normRms, zcrPerSec);
  }

  return { stepSec, rms, visemes };
}

/**
 * Decodes an audio URL/blob into a 50 Hz acoustic RMS + viseme envelope using Web Audio API.
 * Used as a true waveform-locked source (zero synthetic oscillation).
 */
export async function decodeAudioRmsEnvelope(
  audioSrc: string,
  existingAudioCtx?: AudioContext | null
): Promise<DecodedAudioRmsEnvelope | null> {
  if (typeof window === 'undefined' || !audioSrc || typeof fetch !== 'function') {
    return null;
  }

  const cached = decodedEnvelopeCache.get(audioSrc);
  if (cached) return cached;

  const pending = envelopeInflight.get(audioSrc);
  if (pending) return pending;

  const job = (async (): Promise<DecodedAudioRmsEnvelope | null> => {
    let tempCtx: AudioContext | null = null;
    try {
      const res = await fetch(audioSrc);
      if (!res.ok) return null;
      const arrayBuf = await res.arrayBuffer();
      if (!arrayBuf || arrayBuf.byteLength < 64) return null;

      let ctx = existingAudioCtx || null;
      if (!ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        tempCtx = new AudioCtx();
        ctx = tempCtx;
      }

      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      const envelope = buildEnvelopeFromAudioBuffer(decoded);
      if (decodedEnvelopeCache.size >= 24) {
        const oldest = decodedEnvelopeCache.keys().next().value;
        if (oldest) decodedEnvelopeCache.delete(oldest);
      }
      decodedEnvelopeCache.set(audioSrc, envelope);
      return envelope;
    } catch {
      return null;
    } finally {
      if (tempCtx && tempCtx.state !== 'closed') {
        tempCtx.close().catch(() => {});
      }
      envelopeInflight.delete(audioSrc);
    }
  })();

  envelopeInflight.set(audioSrc, job);
  return job;
}

export function sampleAudioEnvelopeAtTime(
  envelope: DecodedAudioRmsEnvelope,
  currentTimeSec: number
): { rms: number; viseme: BarnabyFiveViseme } {
  if (!envelope.rms.length || currentTimeSec < 0) {
    return { rms: 0, viseme: 'rest' };
  }
  const exactIdx = currentTimeSec / envelope.stepSec;
  const idx0 = Math.floor(exactIdx);
  if (idx0 >= envelope.rms.length) {
    return { rms: 0, viseme: 'rest' };
  }
  const idx1 = Math.min(envelope.rms.length - 1, idx0 + 1);
  const frac = exactIdx - idx0;
  const rms = envelope.rms[idx0] * (1 - frac) + envelope.rms[idx1] * frac;
  const viseme = rms < 0.055 ? 'rest' : envelope.visemes[idx0] || 'open-ah';
  return { rms, viseme };
}
