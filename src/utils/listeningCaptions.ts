/**
 * Listening practice captions + speed labelling (pure, unit-tested).
 *
 * Pre-rendered section MP3s carry no per-line timing, so live captions for
 * file playback are synced by progress: each dialogue line owns a slice of
 * the total duration weighted by its spoken length (words + pause). That
 * keeps the caption — and its speaker label — moving with the audio
 * instead of freezing on line 1 for the whole part. Live dialogue TTS
 * playback does not need this: it reports each line start exactly.
 */

export interface CaptionLine {
  speaker?: string;
  speakerName?: string;
  text: string;
  pauseAfterMs?: number;
  /** Exact slice length (s) for baked-in silence; overrides text weight. */
  weightSec?: number;
}

/** Structural shape of a mastered-file segment (listeningAudio pipeline). */
export interface FileCaptionSegment {
  speaker: string;
  text: string;
  pauseAfterMs: number;
}

/**
 * Caption lines for the pre-rendered section MP3, built from the SAME
 * segment plan the file was stitched from. The file bakes in a narrator
 * intro, a 20s reading pause and a 15s question-group pause;
 * captioning it with dialogue-only lines spread every caption over
 * that silence, so captions ran ahead of the voices for the whole
 * part. Long baked pauses become their own honest caption slice
 * instead of stretching the previous speaker's line.
 *
 * The plan's trailing answer-check pause (30s, or 120s in Part 4)
 * is NOT in the file: the server stitcher
 * (stitchDialogueMp3Segments) writes no pad after the final segment
 * and caps every other pad at 30s. Caption slices and the duration
 * estimate must model the stitched file, not the plan's intent, or
 * the displayed total jumps when the real duration loads (Part 4
 * was over-estimated by ~120s of silence that never plays).
 */
export function buildFileCaptionLines(segments: FileCaptionSegment[]): CaptionLine[] {
  const lines: CaptionLine[] = [];
  segments.forEach((seg, i) => {
    const isLast = i === segments.length - 1;
    // Stitched pad after this segment (see estimateStitchedPauseSeconds).
    const pauseSec = isLast
      ? 0
      : Math.min(30, Math.max(0, seg.pauseAfterMs || 0) / 1000);
    if (pauseSec >= 5) {
      lines.push({ speaker: seg.speaker, text: seg.text, pauseAfterMs: 0 });
      lines.push({
        speaker: 'Narrator',
        text: i === 0
          ? 'Reading time — look at the questions.'
          : 'Look at the next questions.',
        pauseAfterMs: 0,
        weightSec: pauseSec,
      });
    } else {
      lines.push({
        speaker: seg.speaker,
        text: seg.text,
        pauseAfterMs: isLast ? 0 : seg.pauseAfterMs,
      });
    }
  });
  return lines;
}

/**
 * Calibrated studio-TTS delivery pace. Every duration estimate —
 * section-file plan, caption slices, live dialogue total,
 * single-line estimate — must use this one estimator. They
 * previously disagreed (14.5 chars/s for files, 2.05 then
 * 2.2 words/s dialogue), so the displayed total jumped on load
 * (05:42 estimate -> 06:59 real file, +77s, reaudit).
 *
 * Calibration anchor: that 06:59 (419s) Part 2 file. Its plan is
 * 725 spoken words / 4,937 chars plus 36.7s of stitched pauses
 * (20s reading + 15s group + turn pads; trailing check pause is
 * dropped by the stitcher). Speech therefore took ~382s:
 * 1.90 words/s and 12.9 chars/s. A words-only model overestimates
 * short-word Part 1 dialogue and underestimates long-word Part 4
 * lectures, so the estimator averages the word and char models —
 * both hit the anchor, and they bracket the other parts.
 */
export const ESTIMATED_SPEECH_WORDS_PER_SEC = 1.9;
export const ESTIMATED_SPEECH_CHARS_PER_SEC = 12.9;

export function estimateSpeechSeconds(text: string): number {
  const clean = String(text || '').trim();
  if (!clean) return 0;
  const words = clean.split(/\s+/).filter(Boolean).length;
  const byWords = words / ESTIMATED_SPEECH_WORDS_PER_SEC;
  const byChars = clean.length / ESTIMATED_SPEECH_CHARS_PER_SEC;
  return (byWords + byChars) / 2;
}

/**
 * Silence actually stitched into a section file: the server
 * stitcher pads every segment except the last by
 * clamp(pauseAfterMs, 120ms, 30s) and writes no trailing pad, so
 * the plan's 30s/120s answer-check outro pause never plays.
 * If the stitcher is ever fixed to keep the trailing pause, this
 * function is the one place the estimate must flip with it.
 */
export function estimateStitchedPauseSeconds(
  segments: Array<{ pauseAfterMs?: number }>
): number {
  return segments
    .slice(0, -1)
    .reduce(
      (sum, seg) =>
        sum + Math.max(120, Math.min(30000, Math.round(seg.pauseAfterMs ?? 360))) / 1000,
      0
    );
}

/**
 * THE section-file duration estimate: calibrated speech for every
 * segment plus the silence the stitcher actually bakes in. This is
 * what practice/exam surfaces display before load, so it must land
 * within a few seconds of the real file duration.
 */
export function estimateSectionFileSeconds(
  segments: Array<{ text: string; pauseAfterMs?: number }>
): number {
  const speech = segments.reduce((sum, seg) => sum + estimateSpeechSeconds(seg.text), 0);
  return Math.round(speech + estimateStitchedPauseSeconds(segments));
}

/** Practice listening starts at true 1.0x; slower/faster is a user choice. */
export const DEFAULT_LISTENING_SPEED = 1.0;
export const LISTENING_PRACTICE_SPEEDS = [0.75, 1.0, 1.25] as const;

/** Honest speed label: 1 -> "1.0×" (never a bare "1×" hiding the rate). */
export function formatSpeedLabel(speed: number): string {
  const safe = Number.isFinite(speed) && speed > 0 ? speed : DEFAULT_LISTENING_SPEED;
  return `${safe.toFixed(2).replace(/0$/, '')}×`;
}

function lineWeight(line: CaptionLine): number {
  if (Number.isFinite(line.weightSec) && (line.weightSec as number) > 0) {
    return line.weightSec as number;
  }
  // Same calibrated speaking rate as the section plan's duration
  // estimate, so caption slices and the file estimate agree. Only
  // ratios matter when the real duration is known; the scripted pause
  // is exact seconds either way.
  return Math.max(0.4, estimateSpeechSeconds(line.text || '')) + Math.max(0, line.pauseAfterMs || 0) / 1000;
}

/**
 * Caption line index at a playback position. Monotonic in currentTime,
 * clamped to [0, lines.length - 1]; -1 when there is nothing to show.
 * Unknown duration (0/NaN) falls back to the weighted estimate so the
 * caption still advances instead of sticking on the first speaker.
 */
export function captionIndexAtProgress(
  lines: CaptionLine[],
  currentTimeSec: number,
  durationSec: number
): number {
  if (!lines.length) return -1;
  const weights = lines.map(lineWeight);
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const duration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : totalWeight;
  const t = Math.min(Math.max(0, Number.isFinite(currentTimeSec) ? currentTimeSec : 0), duration);
  const target = (t / duration) * totalWeight;
  let acc = 0;
  for (let i = 0; i < weights.length; i++) {
    acc += weights[i];
    if (target < acc) return i;
  }
  return lines.length - 1;
}

/**
 * A bare "Speaker" is not a name — it is the old unnamed-line placeholder.
 * Unnamed lines are the narrator's, so they read "Narrator" in transcripts
 * and captions instead of the meaningless "Speaker".
 */
function realSpeakerName(raw: string): string {
  const label = raw.trim();
  return label && label.toLowerCase() !== 'speaker' ? label : '';
}

/** Speaker label for a caption line; unnamed lines are the Narrator. */
export function captionSpeakerLabel(line: CaptionLine | null | undefined): string {
  return realSpeakerName(String(line?.speaker || line?.speakerName || '')) || 'Narrator';
}

/**
 * Speaker label that is ALWAYS visible in the captions box: the active
 * line's speaker while playing/paused, otherwise the next (first) line's
 * speaker, otherwise "Narrator". The label used to vanish before
 * Play, between turns and after finishing, so students could not tell
 * who was about to speak.
 */
export function captionSpeakerDisplay(
  ...candidates: Array<CaptionLine | string | null | undefined>
): string {
  for (const candidate of candidates) {
    const label = realSpeakerName(
      typeof candidate === 'string'
        ? candidate
        : String(candidate?.speaker || candidate?.speakerName || '')
    );
    if (label) return label;
  }
  return 'Narrator';
}

/**
 * Classify a voice label by what actually spoke. Checking only for
 * "device voice" missed the browser-voice label ("... (browser voice)")
 * and every fallback disclosure ("degraded fallback computer voice",
 * "shared fallback...", "fallback computer voice (accent...)"), so UI
 * claimed a studio voice while a fallback was playing.
 */
export type VoiceLabelKind = 'studio' | 'device' | 'browser' | 'fallback' | 'unknown';

export function classifyVoiceLabel(label: string | null | undefined): VoiceLabelKind {
  const l = String(label || '').trim().toLowerCase();
  if (!l) return 'unknown';
  if (l.includes('device voice')) return 'device';
  if (l.includes('browser voice') || l.includes('browser-speech')) return 'browser';
  if (l.includes('fallback')) return 'fallback';
  // Only an explicit studio claim counts as studio. The generic
  // unconfirmed label ("computer voices") used to fall through to
  // 'studio', so previews claimed the studio voice while an
  // unconfirmed/fallback voice was actually playing.
  if (/\bstudio\b/.test(l)) return 'studio';
  return 'unknown';
}

/** True when the label admits a non-studio voice actually spoke. */
export function isFallbackVoiceLabel(label: string | null | undefined): boolean {
  const kind = classifyVoiceLabel(label);
  return kind === 'device' || kind === 'browser' || kind === 'fallback';
}

/**
 * ONLY auth/reconnect labels are transient: they describe one failed
 * attempt, not the part, and must never be persisted as the part's
 * voice label, or a signed-in student keeps seeing a false "need a
 * signed-in session" banner after studio audio has recovered.
 * Fallback/unconfirmed disclosures are NOT transient — they honestly
 * describe the voice that played and must stay visible.
 */
export function isTransientVoiceLabel(label: string | null | undefined): boolean {
  if (!label) return true;
  const l = label.toLowerCase();
  return (
    l.includes('signed-in session') ||
    l.includes('sign in') ||
    l.includes('authentication required') ||
    l.includes('reconnecting')
  );
}
