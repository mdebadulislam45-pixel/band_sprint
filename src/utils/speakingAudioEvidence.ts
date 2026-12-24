/**
 * Recorded-audio evidence contract for Speaking evaluation (Prompt 10,
 * hardened in VOICE WAVE1).
 *
 * A Speaking band may only be awarded from recorded audio of the student
 * speaking. The client sends the actual recording bytes (base64); the
 * server validates them here instead of trusting any client-supplied
 * flag or claim:
 *  - container magic bytes and claimed-mime vs detected-format match
 *  - size bounds (tiny / oversize payloads rejected)
 *  - WAV/PCM: full decode check — duration, RMS level, peak and
 *    silence ratio; near-silent recordings are rejected
 *  - compressed formats (WebM/Ogg/MP4/MP3): header structure, payload
 *    entropy (padded/repeated-byte fakes rejected) and duration
 *    metadata where the container carries it (MP4 mvhd, Ogg granule,
 *    WebM Duration element, MP3 frame bitrate estimate)
 *
 * Known limitation, labelled rather than hidden: these checks prove
 * that plausible, non-silent audio bytes were supplied. They cannot
 * prove the voice is the candidate's own — TTS playback or another
 * person speaking into the microphone cannot be distinguished here.
 * Transcript binding (ASR heard-transcript match) is enforced by the
 * evaluation endpoints when a transcript is supplied.
 */

import { tokenizeMixedText } from './micCapture';

export interface SpeakingAudioEvidence {
  audioBase64: string;
  mimeType: string;
}

export type DetectedAudioFormat = 'webm' | 'ogg' | 'wav' | 'mp4' | 'mp3' | 'pcm';

export interface AudioAcousticMetrics {
  /** Decoded (WAV/PCM) or container-metadata (compressed) duration, when known. */
  durationSec: number | null;
  /** RMS level 0..1 for decoded WAV/PCM; null for compressed formats. */
  rms: number | null;
  peak: number | null;
  /** Fraction of decoded samples below the silence threshold; null if compressed. */
  silenceRatio: number | null;
  sampleRate: number | null;
  channels: number | null;
}

export interface ValidatedAudioEvidence {
  valid: boolean;
  reason: string;
  byteLength: number;
  mimeType: string;
  detectedFormat: DetectedAudioFormat | null;
  /** Clean base64 payload (data-URL prefix stripped), empty when invalid. */
  cleanBase64: string;
  acoustic: AudioAcousticMetrics;
  /** Honest scope label: what this validation can and cannot prove. */
  evidenceLimitation: string;
}

export const MIN_RECORDED_AUDIO_BYTES = 2048;
export const MAX_RECORDED_AUDIO_BYTES = 6 * 1024 * 1024;
/** Below this decoded/metadata duration there is no assessable speech. */
export const MIN_RECORDED_AUDIO_DURATION_SEC = 0.8;
/** Decoded RMS below this is treated as silence / near-silence. */
export const MIN_SPEECH_RMS = 0.003;
export const MIN_SPEECH_PEAK = 0.02;

export const SPEAKING_EVIDENCE_LIMITATION =
  'Audio checks verify non-silent recorded-audio bytes and transcript match; they cannot prove the voice is the candidate\u2019s own (TTS or another speaker cannot be detected).';

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/x-m4a',
  'audio/mpeg',
  'audio/mp3',
  'audio/pcm',
  'audio/l16',
]);

/** Claimed mime -> container family it must match. */
const MIME_FAMILY: Record<string, DetectedAudioFormat> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mp4': 'mp4',
  'audio/x-m4a': 'mp4',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/pcm': 'pcm',
  'audio/l16': 'pcm',
};

const FORMAT_MIME: Record<DetectedAudioFormat, string> = {
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  mp4: 'audio/mp4',
  mp3: 'audio/mpeg',
  pcm: 'audio/pcm',
};

function emptyAcoustic(): AudioAcousticMetrics {
  return {
    durationSec: null,
    rms: null,
    peak: null,
    silenceRatio: null,
    sampleRate: null,
    channels: null,
  };
}

function decodeBase64(cleanBase64: string): Uint8Array | null {
  try {
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(cleanBase64, 'base64'));
    }
    const binary = atob(cleanBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function detectFormat(head: Uint8Array): DetectedAudioFormat | null {
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    return 'webm'; // EBML (WebM/Matroska)
  }
  if (head.length >= 4 && head[0] === 0x4f && head[1] === 0x67 && head[2] === 0x67 && head[3] === 0x53) {
    return 'ogg'; // OggS
  }
  if (
    head.length >= 12 &&
    head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 && // RIFF
    head[8] === 0x57 && head[9] === 0x41 && head[10] === 0x56 && head[11] === 0x45 // WAVE
  ) {
    return 'wav';
  }
  if (
    head.length >= 8 &&
    head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70 // ftyp
  ) {
    return 'mp4';
  }
  if (
    head.length >= 3 &&
    ((head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) || // ID3
      (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) // MPEG frame sync
  ) {
    return 'mp3';
  }
  return null;
}

function readU16LE(b: Uint8Array, off: number): number {
  return b[off] | (b[off + 1] << 8);
}
function readU32LE(b: Uint8Array, off: number): number {
  return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
}
function readU32BE(b: Uint8Array, off: number): number {
  return ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0;
}

/** Decode WAV (PCM integer / IEEE float) and measure level + silence. */
function analyzeWav(bytes: Uint8Array): { metrics: AudioAcousticMetrics; error?: string } {
  const metrics = emptyAcoustic();
  let audioFormat = 1;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataStart = -1;
  let dataLength = 0;

  let off = 12;
  while (off + 8 <= bytes.length) {
    const id = String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
    const size = readU32LE(bytes, off + 4);
    const body = off + 8;
    if (id === 'fmt ' && size >= 16 && body + 16 <= bytes.length) {
      audioFormat = readU16LE(bytes, body);
      channels = readU16LE(bytes, body + 2);
      sampleRate = readU32LE(bytes, body + 4);
      bitsPerSample = readU16LE(bytes, body + 14);
    } else if (id === 'data') {
      dataStart = body;
      dataLength = Math.min(size, bytes.length - body);
      break;
    }
    if (size > bytes.length) break;
    off = body + size + (size % 2);
  }

  if (dataStart < 0 || channels <= 0 || sampleRate <= 0 || bitsPerSample <= 0) {
    return { metrics, error: 'WAV recording is missing a decodable fmt/data chunk.' };
  }
  const bytesPerSample = Math.ceil(bitsPerSample / 8);
  const frameBytes = bytesPerSample * channels;
  const frames = Math.floor(dataLength / frameBytes);
  if (frames <= 0) return { metrics, error: 'WAV recording contains no audio samples.' };

  metrics.sampleRate = sampleRate;
  metrics.channels = channels;
  metrics.durationSec = frames / sampleRate;

  // Sample at most ~2M frames for level statistics (bounded work).
  const stride = Math.max(1, Math.floor(frames / 2_000_000));
  let sumSquares = 0;
  let peak = 0;
  let silent = 0;
  let counted = 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let f = 0; f < frames; f += stride) {
    let framePeak = 0;
    for (let ch = 0; ch < channels; ch++) {
      const pos = dataStart + f * frameBytes + ch * bytesPerSample;
      let v = 0;
      if (audioFormat === 3 && bitsPerSample === 32) {
        v = view.getFloat32(pos, true);
      } else if (bitsPerSample === 8) {
        v = (bytes[pos] - 128) / 128;
      } else if (bitsPerSample === 16) {
        v = view.getInt16(pos, true) / 32768;
      } else if (bitsPerSample === 24) {
        const raw = bytes[pos] | (bytes[pos + 1] << 8) | (bytes[pos + 2] << 16);
        v = (raw & 0x800000 ? raw - 0x1000000 : raw) / 8388608;
      } else if (bitsPerSample === 32) {
        v = view.getInt32(pos, true) / 2147483648;
      } else {
        return { metrics, error: `Unsupported WAV sample format (${bitsPerSample}-bit).` };
      }
      if (!Number.isFinite(v)) v = 0;
      framePeak = Math.max(framePeak, Math.abs(v));
      sumSquares += v * v;
      counted++;
    }
    peak = Math.max(peak, framePeak);
    if (framePeak < 0.01) silent++;
  }
  metrics.rms = counted > 0 ? Math.sqrt(sumSquares / counted) : 0;
  metrics.peak = peak;
  metrics.silenceRatio = frames > 0 ? silent / Math.ceil(frames / stride) : 1;
  return { metrics };
}

/** Raw 16-bit little-endian PCM (live-voice capture): level + silence. */
function analyzePcm16(bytes: Uint8Array, sampleRate: number): AudioAcousticMetrics {
  const metrics = emptyAcoustic();
  const frames = Math.floor(bytes.length / 2);
  metrics.sampleRate = sampleRate;
  metrics.channels = 1;
  metrics.durationSec = sampleRate > 0 ? frames / sampleRate : null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const stride = Math.max(1, Math.floor(frames / 2_000_000));
  let sumSquares = 0;
  let peak = 0;
  let silent = 0;
  let counted = 0;
  for (let f = 0; f < frames; f += stride) {
    const v = view.getInt16(f * 2, true) / 32768;
    sumSquares += v * v;
    peak = Math.max(peak, Math.abs(v));
    if (Math.abs(v) < 0.01) silent++;
    counted++;
  }
  metrics.rms = counted > 0 ? Math.sqrt(sumSquares / counted) : 0;
  metrics.peak = peak;
  metrics.silenceRatio = counted > 0 ? silent / counted : 1;
  return metrics;
}

/** MP4/M4A duration from the mvhd box, when present. */
function mp4DurationSec(bytes: Uint8Array): number | null {
  for (let i = 0; i + 8 < bytes.length; i++) {
    if (
      bytes[i + 4] === 0x6d && bytes[i + 5] === 0x76 && bytes[i + 6] === 0x68 && bytes[i + 7] === 0x64 // mvhd
    ) {
      const body = i + 8;
      if (body + 4 > bytes.length) return null;
      const version = bytes[body];
      if (version === 1 && body + 32 <= bytes.length) {
        const timescale = readU32BE(bytes, body + 20);
        const durHi = readU32BE(bytes, body + 24);
        const durLo = readU32BE(bytes, body + 28);
        const duration = durHi * 2 ** 32 + durLo;
        return timescale > 0 ? duration / timescale : null;
      }
      if (version === 0 && body + 20 <= bytes.length) {
        const timescale = readU32BE(bytes, body + 12);
        const duration = readU32BE(bytes, body + 16);
        return timescale > 0 ? duration / timescale : null;
      }
      return null;
    }
  }
  return null;
}

/** Ogg duration from last page granule position + codec sample rate. */
function oggDurationSec(bytes: Uint8Array): number | null {
  // Sample rate: OpusHead (input rate at +12) or Vorbis id header (+12).
  let sampleRate: number | null = null;
  const headText = String.fromCharCode(...bytes.subarray(0, Math.min(bytes.length, 128)));
  const opusIdx = headText.indexOf('OpusHead');
  const vorbisIdx = headText.indexOf('\x01vorbis');
  if (opusIdx >= 0 && opusIdx + 16 <= bytes.length) {
    sampleRate = readU32LE(bytes, opusIdx + 12) || 48000;
  } else if (vorbisIdx >= 0 && vorbisIdx + 16 <= bytes.length) {
    sampleRate = readU32LE(bytes, vorbisIdx + 12);
  }
  if (!sampleRate) return null;
  // Last OggS page: granule position is 8 bytes LE at page offset +6.
  for (let i = bytes.length - 27; i >= 0; i--) {
    if (bytes[i] === 0x4f && bytes[i + 1] === 0x67 && bytes[i + 2] === 0x67 && bytes[i + 3] === 0x53) {
      const lo = readU32LE(bytes, i + 6);
      const hi = readU32LE(bytes, i + 10);
      if (hi === 0xffffffff && lo === 0xffffffff) return null;
      const granule = hi * 2 ** 32 + lo;
      // Opus granule is always at 48 kHz regardless of input rate.
      const rate = opusIdx >= 0 ? 48000 : sampleRate;
      return granule > 0 ? granule / rate : null;
    }
  }
  return null;
}

/** WebM duration from the EBML Duration element (0x4489), when present. */
function webmDurationSec(bytes: Uint8Array): number | null {
  // TimestampScale (0x2AD7B1) defaults to 1,000,000 ns.
  let scaleNs = 1_000_000;
  const scanLimit = Math.min(bytes.length, 64 * 1024);
  const readVintSize = (pos: number): { size: number; length: number } | null => {
    if (pos >= bytes.length) return null;
    const first = bytes[pos];
    if (first === 0) return null;
    let length = 1;
    let mask = 0x80;
    while (length <= 8 && !(first & mask)) {
      length++;
      mask >>= 1;
    }
    if (length > 8 || pos + length > bytes.length) return null;
    let size = first & (mask - 1);
    for (let k = 1; k < length; k++) size = size * 256 + bytes[pos + k];
    return { size, length };
  };
  for (let i = 0; i + 4 < scanLimit; i++) {
    if (bytes[i] === 0x2a && bytes[i + 1] === 0xd7 && bytes[i + 2] === 0xb1) {
      const vint = readVintSize(i + 3);
      if (vint && vint.size > 0 && vint.size <= 8) {
        let val = 0;
        for (let k = 0; k < vint.size; k++) val = val * 256 + bytes[i + 3 + vint.length + k];
        if (val > 0) scaleNs = val;
      }
    }
    if (bytes[i] === 0x44 && bytes[i + 1] === 0x89) {
      const vint = readVintSize(i + 2);
      if (vint && (vint.size === 4 || vint.size === 8)) {
        const start = i + 2 + vint.length;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const raw =
          vint.size === 4 ? view.getFloat32(start, false) : view.getFloat64(start, false);
        if (Number.isFinite(raw) && raw > 0) return (raw * scaleNs) / 1e9;
      }
    }
  }
  return null;
}

const MP3_BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];

/** MP3 duration estimate from the first frame header bitrate. */
function mp3DurationSec(bytes: Uint8Array): number | null {
  let off = 0;
  if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const tagSize =
      ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
    off = 10 + tagSize;
  }
  for (let i = off; i + 4 <= Math.min(bytes.length, off + 4096); i++) {
    if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) {
      const bitrateIdx = (bytes[i + 2] >> 4) & 0x0f;
      const kbps = MP3_BITRATES_V1_L3[bitrateIdx];
      if (kbps > 0) return ((bytes.length - i) * 8) / (kbps * 1000);
      return null;
    }
  }
  return null;
}

function compressedDurationSec(format: DetectedAudioFormat, bytes: Uint8Array): number | null {
  switch (format) {
    case 'mp4':
      return mp4DurationSec(bytes);
    case 'ogg':
      return oggDurationSec(bytes);
    case 'webm':
      return webmDurationSec(bytes);
    case 'mp3':
      return mp3DurationSec(bytes);
    default:
      return null;
  }
}

/**
 * Payload plausibility for compressed audio: real encoded speech has
 * varied bytes. A header padded with one repeated byte (or zeros) is
 * not a recording, however valid its magic bytes look.
 */
function payloadLooksEncoded(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  const counts = new Uint32Array(256);
  const stride = Math.max(1, Math.floor(bytes.length / 262_144));
  let sampled = 0;
  for (let i = 0; i < bytes.length; i += stride) {
    counts[bytes[i]]++;
    sampled++;
  }
  let maxCount = 0;
  let distinct = 0;
  for (let i = 0; i < 256; i++) {
    if (counts[i] > 0) distinct++;
    if (counts[i] > maxCount) maxCount = counts[i];
  }
  if (distinct < 16) return false;
  if (sampled > 0 && maxCount / sampled > 0.9) return false;
  return true;
}

export interface ValidateAudioOptions {
  minBytes?: number;
  minDurationSec?: number;
  /** Claimed capture duration; container metadata must roughly agree. */
  claimedDurationSec?: number | null;
  /** Sample rate for raw PCM payloads (mime may carry ;rate=NNNN). */
  pcmSampleRate?: number;
}

export function validateRecordedAudioEvidence(
  input: {
    audioBase64?: unknown;
    mimeType?: unknown;
  },
  options: ValidateAudioOptions = {}
): ValidatedAudioEvidence {
  const invalid = (
    reason: string,
    detectedFormat: DetectedAudioFormat | null = null,
    byteLength = 0,
    acoustic: AudioAcousticMetrics = emptyAcoustic()
  ): ValidatedAudioEvidence => ({
    valid: false,
    reason,
    byteLength,
    mimeType: '',
    detectedFormat,
    cleanBase64: '',
    acoustic,
    evidenceLimitation: SPEAKING_EVIDENCE_LIMITATION,
  });

  if (typeof input?.audioBase64 !== 'string' || !input.audioBase64.trim()) {
    return invalid('No recorded audio was supplied.');
  }
  let clean = input.audioBase64.trim();
  const dataUrlMatch = clean.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (dataUrlMatch) clean = dataUrlMatch[3].trim();
  clean = clean.replace(/\s+/g, '');

  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(clean) || clean.length % 4 === 1) {
    return invalid('Recorded audio payload is not valid base64.');
  }
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const byteLength = Math.floor((clean.length * 3) / 4) - padding;
  const minBytes = options.minBytes ?? MIN_RECORDED_AUDIO_BYTES;
  if (byteLength < minBytes) {
    return invalid('Recorded audio is too short to contain assessable speech.', null, byteLength);
  }
  if (byteLength > MAX_RECORDED_AUDIO_BYTES) {
    return invalid('Recorded audio is too large; keep recordings under about 6 MB.', null, byteLength);
  }

  const bytes = decodeBase64(clean);
  if (!bytes || bytes.length === 0) return invalid('Recorded audio payload could not be decoded.');

  const claimedRaw = typeof input.mimeType === 'string' ? input.mimeType.trim().toLowerCase() : '';
  const claimedMime = claimedRaw.split(';')[0].trim();
  if (claimedMime && !ALLOWED_AUDIO_MIMES.has(claimedMime)) {
    return invalid('Recorded audio mime type is not an accepted audio format.', null, byteLength);
  }

  let detectedFormat = detectFormat(bytes);
  if (!detectedFormat) {
    // Raw PCM has no container magic; only an explicit PCM mime can
    // claim it, and the samples themselves are level-checked below.
    if (claimedMime && MIME_FAMILY[claimedMime] === 'pcm') {
      detectedFormat = 'pcm';
    } else {
      return invalid('Supplied payload is not a recognised recorded-audio file.', null, byteLength);
    }
  }

  // Mime vs detected-format mismatch is a false statement about the
  // evidence (e.g. WAV bytes claimed as WebM) — reject, never relabel.
  if (claimedMime && MIME_FAMILY[claimedMime] !== detectedFormat) {
    return invalid(
      `Recorded audio mime type (${claimedMime}) does not match the detected ${detectedFormat} container.`,
      detectedFormat,
      byteLength
    );
  }

  const minDurationSec = options.minDurationSec ?? MIN_RECORDED_AUDIO_DURATION_SEC;
  let acoustic = emptyAcoustic();

  if (detectedFormat === 'wav') {
    const analyzed = analyzeWav(bytes);
    acoustic = analyzed.metrics;
    if (analyzed.error) return invalid(analyzed.error, detectedFormat, byteLength, acoustic);
  } else if (detectedFormat === 'pcm') {
    const rateMatch = claimedRaw.match(/rate=(\d{4,6})/);
    const sampleRate = options.pcmSampleRate || (rateMatch ? Number(rateMatch[1]) : 16000);
    acoustic = analyzePcm16(bytes, sampleRate);
  } else {
    if (!payloadLooksEncoded(bytes)) {
      return invalid(
        'Recorded audio payload does not contain encoded speech (padded or near-silent data).',
        detectedFormat,
        byteLength
      );
    }
    acoustic.durationSec = compressedDurationSec(detectedFormat, bytes);
  }

  if (acoustic.durationSec !== null && acoustic.durationSec < minDurationSec) {
    return invalid(
      'Recorded audio is too short to contain assessable speech.',
      detectedFormat,
      byteLength,
      acoustic
    );
  }
  if (acoustic.rms !== null && (acoustic.rms < MIN_SPEECH_RMS || (acoustic.peak ?? 0) < MIN_SPEECH_PEAK)) {
    return invalid(
      'Recorded audio is silent or near-silent; no speech was detected.',
      detectedFormat,
      byteLength,
      acoustic
    );
  }
  if (acoustic.silenceRatio !== null && acoustic.silenceRatio > 0.99) {
    return invalid(
      'Recorded audio is silent or near-silent; no speech was detected.',
      detectedFormat,
      byteLength,
      acoustic
    );
  }

  // Claimed capture duration must roughly agree with container
  // metadata when both are known (guards spliced/mismatched evidence).
  const claimed = options.claimedDurationSec;
  if (
    typeof claimed === 'number' &&
    Number.isFinite(claimed) &&
    claimed > 0 &&
    acoustic.durationSec !== null &&
    acoustic.durationSec > 0
  ) {
    const tolerance = Math.max(4, claimed * 0.6);
    if (Math.abs(acoustic.durationSec - claimed) > tolerance) {
      return invalid(
        'Recorded audio duration does not match the claimed capture duration.',
        detectedFormat,
        byteLength,
        acoustic
      );
    }
  }

  return {
    valid: true,
    reason: 'Recorded audio evidence validated.',
    byteLength,
    mimeType: FORMAT_MIME[detectedFormat],
    detectedFormat,
    cleanBase64: clean,
    acoustic,
    evidenceLimitation: SPEAKING_EVIDENCE_LIMITATION,
  };
}

/** Normalised word tokens for transcript-binding comparison. */
export function transcriptTokens(text: string): string[] {
  // Bangla script tokens survive: mixed transcripts bind correctly.
  return tokenizeMixedText(text || '');
}

/**
 * ASR transcript binding: the transcript the model reports hearing in
 * the audio must substantially match the supplied candidate transcript.
 * Returns token-overlap (Dice) similarity 0..1.
 */
export function transcriptSimilarity(a: string, b: string): number {
  const tokensA = transcriptTokens(a);
  const tokensB = transcriptTokens(b);
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const t of tokensA) counts.set(t, (counts.get(t) || 0) + 1);
  let overlap = 0;
  for (const t of tokensB) {
    const c = counts.get(t) || 0;
    if (c > 0) {
      overlap++;
      counts.set(t, c - 1);
    }
  }
  return (2 * overlap) / (tokensA.length + tokensB.length);
}

export const MIN_TRANSCRIPT_MATCH_SIMILARITY = 0.45;

export function checkTranscriptBinding(params: {
  suppliedTranscript: string;
  heardTranscript?: unknown;
  transcriptMatchesAudio?: unknown;
}): { bound: boolean; similarity: number; reason: string } {
  const supplied = (params.suppliedTranscript || '').trim();
  if (!supplied) {
    return { bound: true, similarity: 1, reason: 'No transcript supplied to bind.' };
  }
  const heard = typeof params.heardTranscript === 'string' ? params.heardTranscript.trim() : '';
  if (!heard) {
    return {
      bound: false,
      similarity: 0,
      reason: 'Evaluator did not report a heard transcript, so the supplied transcript cannot be bound to the audio.',
    };
  }
  const similarity = transcriptSimilarity(supplied, heard);
  if (params.transcriptMatchesAudio === false) {
    return { bound: false, similarity, reason: 'Evaluator reported the audio does not match the supplied transcript.' };
  }
  if (similarity < MIN_TRANSCRIPT_MATCH_SIMILARITY) {
    return {
      bound: false,
      similarity,
      reason: 'The speech heard in the audio does not match the supplied transcript.',
    };
  }
  return { bound: true, similarity, reason: 'Supplied transcript matches the speech heard in the audio.' };
}

/** Client helper: turn a recorded Blob into the evidence payload. */
export async function audioBlobToEvidence(
  blob: Blob | null | undefined
): Promise<SpeakingAudioEvidence | null> {
  // Empty/too-short and oversize recordings are rejected here, matching
  // the server bounds, instead of being sent and refused opaquely.
  if (
    !blob ||
    blob.size < MIN_RECORDED_AUDIO_BYTES ||
    blob.size > MAX_RECORDED_AUDIO_BYTES
  ) {
    return null;
  }
  try {
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return {
      audioBase64: btoa(binary),
      // Never invent a container: an unlabelled Safari MP4 blob claimed
      // as WebM is a false statement about the evidence. Empty lets the
      // server's magic-byte detection name the real format.
      mimeType: (blob.type || '').split(';')[0].trim().toLowerCase(),
    };
  } catch {
    return null;
  }
}
