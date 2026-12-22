/**
 * Recorded-audio evidence contract for Speaking evaluation (Prompt 10).
 *
 * A Speaking band may only be awarded from recorded audio of the student
 * speaking. The client sends the actual recording bytes (base64); the
 * server validates them here — container magic bytes, size bounds and
 * mime family — instead of trusting any client-supplied flag or claim.
 * Typed text alone can never satisfy this contract.
 */

export interface SpeakingAudioEvidence {
  audioBase64: string;
  mimeType: string;
}

export interface ValidatedAudioEvidence {
  valid: boolean;
  reason: string;
  byteLength: number;
  mimeType: string;
  detectedFormat: 'webm' | 'ogg' | 'wav' | 'mp4' | 'mp3' | null;
  /** Clean base64 payload (data-URL prefix stripped), empty when invalid. */
  cleanBase64: string;
}

export const MIN_RECORDED_AUDIO_BYTES = 2048;
export const MAX_RECORDED_AUDIO_BYTES = 6 * 1024 * 1024;

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/x-m4a',
  'audio/mpeg',
  'audio/mp3',
]);

function decodeBase64Head(cleanBase64: string): Uint8Array | null {
  try {
    // Decode only the head for magic-byte inspection plus length math.
    const head = cleanBase64.slice(0, 64);
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(head, 'base64'));
    }
    const binary = atob(head);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function detectFormat(head: Uint8Array): ValidatedAudioEvidence['detectedFormat'] {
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

const FORMAT_MIME: Record<NonNullable<ValidatedAudioEvidence['detectedFormat']>, string> = {
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  mp4: 'audio/mp4',
  mp3: 'audio/mpeg',
};

export function validateRecordedAudioEvidence(input: {
  audioBase64?: unknown;
  mimeType?: unknown;
}): ValidatedAudioEvidence {
  const invalid = (reason: string): ValidatedAudioEvidence => ({
    valid: false,
    reason,
    byteLength: 0,
    mimeType: '',
    detectedFormat: null,
    cleanBase64: '',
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
  if (byteLength < MIN_RECORDED_AUDIO_BYTES) {
    return invalid('Recorded audio is too short to contain assessable speech.');
  }
  if (byteLength > MAX_RECORDED_AUDIO_BYTES) {
    return invalid('Recorded audio is too large; keep recordings under about 6 MB.');
  }

  const head = decodeBase64Head(clean);
  if (!head) return invalid('Recorded audio payload could not be decoded.');
  const detectedFormat = detectFormat(head);
  if (!detectedFormat) {
    return invalid('Supplied payload is not a recognised recorded-audio file.');
  }

  const claimedMime =
    typeof input.mimeType === 'string'
      ? input.mimeType.split(';')[0].trim().toLowerCase()
      : '';
  if (claimedMime && !ALLOWED_AUDIO_MIMES.has(claimedMime)) {
    return invalid('Recorded audio mime type is not an accepted audio format.');
  }

  return {
    valid: true,
    reason: 'Recorded audio evidence validated.',
    byteLength,
    mimeType: FORMAT_MIME[detectedFormat],
    detectedFormat,
    cleanBase64: clean,
  };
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
