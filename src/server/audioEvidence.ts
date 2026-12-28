/**
 * Server-side recorded-audio evidence verification for Speaking evaluations.
 *
 * Ensures that Speaking bands are NEVER awarded from typed text, transcripts,
 * or client-claimed audio flags. Only genuine, non-empty, container-verified
 * recorded audio bytes pass this gate.
 */

export const MIN_RECORDED_AUDIO_BYTES = 1024;
export const MAX_RECORDED_AUDIO_BYTES = 8 * 1024 * 1024; // ~8 MB decoded raw audio

type AudioContainerFamily = 'webm' | 'ogg' | 'wav' | 'mp4' | 'mpeg' | 'flac' | 'aac';

const MIME_TO_FAMILY: Record<string, { family: AudioContainerFamily; canonicalMime: string }> = {
  'audio/webm': { family: 'webm', canonicalMime: 'audio/webm' },
  'audio/ogg': { family: 'ogg', canonicalMime: 'audio/ogg' },
  'audio/wav': { family: 'wav', canonicalMime: 'audio/wav' },
  'audio/x-wav': { family: 'wav', canonicalMime: 'audio/wav' },
  'audio/wave': { family: 'wav', canonicalMime: 'audio/wav' },
  'audio/mp4': { family: 'mp4', canonicalMime: 'audio/mp4' },
  'audio/x-m4a': { family: 'mp4', canonicalMime: 'audio/mp4' },
  'audio/m4a': { family: 'mp4', canonicalMime: 'audio/mp4' },
  'audio/mpeg': { family: 'mpeg', canonicalMime: 'audio/mpeg' },
  'audio/mp3': { family: 'mpeg', canonicalMime: 'audio/mpeg' },
  'audio/flac': { family: 'flac', canonicalMime: 'audio/flac' },
  'audio/x-flac': { family: 'flac', canonicalMime: 'audio/flac' },
  'audio/aac': { family: 'aac', canonicalMime: 'audio/aac' }
};

const FAMILY_CANONICAL_MIME: Record<AudioContainerFamily, string> = {
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  mp4: 'audio/mp4',
  mpeg: 'audio/mpeg',
  flac: 'audio/flac',
  aac: 'audio/aac'
};

export interface VerifiedAudioEvidenceResult {
  valid: true;
  mimeType: string;
  base64: string;
  byteLength: number;
  containerFamily: AudioContainerFamily;
}

export interface RejectedAudioEvidenceResult {
  valid: false;
  reason: string;
}

export type AudioEvidenceCheckResult = VerifiedAudioEvidenceResult | RejectedAudioEvidenceResult;

function normalizeMime(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.split(';')[0].trim().toLowerCase();
}

function detectAudioContainer(buf: Buffer): AudioContainerFamily | null {
  if (buf.length < 12) return null;

  // WebM / Matroska (EBML header: 1A 45 DF A3)
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return 'webm';
  }

  // Ogg container ("OggS")
  if (buf.toString('ascii', 0, 4) === 'OggS') {
    return 'ogg';
  }

  // WAV / RIFF ("RIFF" .... "WAVE")
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') {
    return 'wav';
  }

  // FLAC ("fLaC")
  if (buf.toString('ascii', 0, 4) === 'fLaC') {
    return 'flac';
  }

  // MP4 / M4A ("ftyp" at offset 4..7)
  if (buf.toString('ascii', 4, 8) === 'ftyp') {
    return 'mp4';
  }

  // MP3 with ID3v2 header
  if (buf.toString('ascii', 0, 3) === 'ID3') {
    return 'mpeg';
  }

  // ADTS AAC frame sync (0xFFF0 or 0xFFF8; layer bits == 00)
  if (buf[0] === 0xff && (buf[1] & 0xf6) === 0xf0) {
    return 'aac';
  }

  // Raw MPEG audio frame sync (11 sync bits set, layer != 00)
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0 && (buf[1] & 0x06) !== 0) {
    return 'mpeg';
  }

  return null;
}

function findWavDataPayloadStart(buf: Buffer): number {
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === 'data') {
      return offset + 8;
    }
    const nextOffset = offset + 8 + chunkSize + (chunkSize % 2);
    if (nextOffset <= offset) break;
    offset = nextOffset;
  }
  return Math.min(44, buf.length);
}

function hasPayloadDiversity(buf: Buffer, family: AudioContainerFamily): boolean {
  const start =
    family === 'wav'
      ? findWavDataPayloadStart(buf)
      : Math.min(64, buf.length);
  if (start >= buf.length) return false;
  const end = Math.min(buf.length, start + 4096);
  const seen = new Set<number>();
  for (let i = start; i < end; i++) {
    seen.add(buf[i]);
    if (seen.size >= 4) return true;
  }
  return false;
}

/**
 * Strictly validates that an incoming request carries real recorded audio bytes.
 * Never trusts client-supplied flags such as `hasAudioEvidence`, `audioBytes`, or `audioUrl`.
 */
export function verifyRecordedAudioEvidence(
  audioBase64Input: unknown,
  declaredMimeType?: unknown
): AudioEvidenceCheckResult {
  if (typeof audioBase64Input !== 'string') {
    return {
      valid: false,
      reason: 'Recorded audio is required for Speaking evaluation. Typed text or transcript-only submissions cannot earn a Speaking band.'
    };
  }

  let raw = audioBase64Input.trim();
  if (!raw) {
    return {
      valid: false,
      reason: 'Recorded audio is required for Speaking evaluation. Typed text or transcript-only submissions cannot earn a Speaking band.'
    };
  }

  let prefixMime = '';
  const dataUrlMatch = /^data:([^;,]+)(?:;[^,]*)?;base64,([\s\S]*)$/i.exec(raw);
  if (dataUrlMatch) {
    prefixMime = normalizeMime(dataUrlMatch[1]);
    raw = dataUrlMatch[2].trim();
  } else if (/^data:/i.test(raw)) {
    return {
      valid: false,
      reason: 'Invalid audio data URL format. Please record your spoken response using the microphone.'
    };
  }

  const compact = raw.replace(/\s+/g, '');
  if (!compact || compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) {
    return {
      valid: false,
      reason: 'Invalid recorded audio encoding. Please re-record your spoken answer using the microphone.'
    };
  }

  const maxBase64Length = Math.ceil((MAX_RECORDED_AUDIO_BYTES * 4) / 3) + 16;
  if (compact.length > maxBase64Length) {
    return {
      valid: false,
      reason: 'Recorded audio exceeds the maximum allowed size (8 MB). Please keep responses concise and try again.'
    };
  }

  const decoded = Buffer.from(compact, 'base64');
  if (decoded.length < MIN_RECORDED_AUDIO_BYTES) {
    return {
      valid: false,
      reason: 'Recorded audio sample is too short or empty to verify spoken English. Please record a clear spoken response.'
    };
  }
  if (decoded.length > MAX_RECORDED_AUDIO_BYTES) {
    return {
      valid: false,
      reason: 'Recorded audio exceeds the maximum allowed size (8 MB). Please keep responses concise and try again.'
    };
  }

  const cleanDeclared = normalizeMime(declaredMimeType);
  const effectiveDeclared = prefixMime || cleanDeclared;

  if (effectiveDeclared && !MIME_TO_FAMILY[effectiveDeclared]) {
    return {
      valid: false,
      reason: `Unsupported audio MIME type "${effectiveDeclared}". Only genuine recorded audio formats are accepted.`
    };
  }

  const detectedFamily = detectAudioContainer(decoded);
  if (!detectedFamily) {
    return {
      valid: false,
      reason: 'Submitted payload is not a valid recorded audio file. Typed text and non-audio data cannot earn a Speaking band.'
    };
  }

  if (effectiveDeclared) {
    const expectedFamily = MIME_TO_FAMILY[effectiveDeclared].family;
    const isCompatible =
      detectedFamily === expectedFamily ||
      (expectedFamily === 'aac' && detectedFamily === 'mp4') ||
      (expectedFamily === 'mp4' && detectedFamily === 'aac');
    if (!isCompatible) {
      return {
        valid: false,
        reason: 'Audio content does not match the declared audio format. Please record directly with the microphone.'
      };
    }
  }

  if (!hasPayloadDiversity(decoded, detectedFamily)) {
    return {
      valid: false,
      reason: 'Recorded audio appears blank or silent (no meaningful audio signal detected). Please check your microphone and re-record.'
    };
  }

  const canonicalMime = effectiveDeclared
    ? MIME_TO_FAMILY[effectiveDeclared].canonicalMime
    : FAMILY_CANONICAL_MIME[detectedFamily];

  return {
    valid: true,
    mimeType: canonicalMime,
    base64: compact,
    byteLength: decoded.length,
    containerFamily: detectedFamily
  };
}

/**
 * Standard fail-closed Unassessed response returned whenever a Speaking
 * evaluation request lacks valid recorded-audio evidence.
 */
export function buildUnassessedSpeakingPayload(reason: string) {
  return {
    isValidAttempt: false,
    assessmentStatus: 'unassessed' as const,
    evidenceMode: 'unavailable' as const,
    pronunciationObservable: false,
    isPartialAssessment: false,
    audioEvidenceRejected: true,
    unassessedCriteria: [
      'Fluency & Coherence',
      'Lexical Resource',
      'Grammatical Range & Accuracy',
      'Pronunciation'
    ],
    wordCount: 0,
    overallBand: null as number | null,
    partialThreeCriterionIndex: null as number | null,
    criteria: {
      fc: null as number | null,
      lr: null as number | null,
      gra: null as number | null,
      pr: null as number | null
    },
    estimatedBands: {
      fluency: null as number | null,
      lexical: null as number | null,
      grammar: null as number | null,
      pronunciation: null as number | null,
      overall: null as number | null
    },
    grammaticalErrors: [] as unknown[],
    pronunciation: {
      clarityBand: null as number | null,
      cadenceWpm: 0,
      trickyWords: [] as unknown[],
      connectedSpeechTips: [] as string[],
      intonationPattern: 'Unassessed — valid recorded audio required.',
      rhythmVerdict: 'Unassessed — typed text or transcript-only submissions cannot be scored.'
    },
    actionableTips: [] as string[],
    feedbackTitle: 'Unassessed — Recorded Audio Required',
    feedbackEn: reason,
    feedbackBn: 'স্পিকিং ব্যান্ড শুধুমাত্র আপনার রেকর্ড করা অডিও থেকে দেওয়া যাবে। টাইপ করা টেক্সট বা অডিও ছাড়া ট্রান্সক্রিপ্ট মূল্যায়ন করা হয় না।',
    error: reason,
    canRetry: false,
    isEstimated: true
  };
}
