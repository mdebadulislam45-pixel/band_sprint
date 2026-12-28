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
 * intro, a 20s reading pause, a 15s question-group pause and a
 * 30s/120s answer-check outro; captioning it with dialogue-only lines
 * spread every caption over that silence, so captions ran ahead of the
 * voices for the whole part. Long baked pauses become their own honest
 * caption slice instead of stretching the previous speaker's line.
 */
export function buildFileCaptionLines(segments: FileCaptionSegment[]): CaptionLine[] {
  const lines: CaptionLine[] = [];
  segments.forEach((seg, i) => {
    const pauseSec = Math.max(0, seg.pauseAfterMs || 0) / 1000;
    const isLast = i === segments.length - 1;
    if (pauseSec >= 5) {
      lines.push({ speaker: seg.speaker, text: seg.text, pauseAfterMs: 0 });
      lines.push({
        speaker: 'Narrator',
        text: isLast
          ? 'Check your answers.'
          : i === 0
            ? 'Reading time — look at the questions.'
            : 'Look at the next questions.',
        pauseAfterMs: 0,
        weightSec: pauseSec,
      });
    } else {
      lines.push({ speaker: seg.speaker, text: seg.text, pauseAfterMs: seg.pauseAfterMs });
    }
  });
  return lines;
}

/**
 * Calibrated studio-TTS delivery rate (~132 wpm exam pace). Every
 * duration estimate — section-file plan, caption slices, live
 * dialogue total, single-line estimate — must use this one rate.
 * They previously disagreed (14.5 chars/s ≈ 150+ wpm for files,
 * 2.05 words/s dialogue, 2.5 words/s single line), so the displayed
 * total jumped by over a minute (+72s observed) when the real audio
 * duration replaced the estimate on load.
 */
export const ESTIMATED_SPEECH_WORDS_PER_SEC = 2.2;

export function estimateSpeechSeconds(text: string): number {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  return words / ESTIMATED_SPEECH_WORDS_PER_SEC;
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
