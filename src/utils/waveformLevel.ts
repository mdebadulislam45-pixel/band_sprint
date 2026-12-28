/**
 * Pure level maths for the 5-bar playback waveform (blueprint Phase 2).
 *
 * Bars are driven only by measured amplitude: the decoded-RMS envelope
 * audioService already emits (detached from the output graph, so the
 * meter can never silence playback). No sine/formant simulation — with
 * no measured signal the bars rest at the floor.
 */

export const WAVEFORM_BAR_COUNT = 5;
/** History sample cadence: fast enough to read as speech, slow enough
 *  that 5 bars span ~0.45s instead of flickering per animation frame. */
export const WAVEFORM_SAMPLE_MS = 90;
/** Resting scaleY floor so idle bars stay visible as a meter, not a gap. */
export const WAVEFORM_FLOOR = 0.12;
/**
 * Envelope decode cap for file playback. Decoding a whole section MP3
 * (~8 min) costs a second download plus >150MB transient PCM on a
 * low-end phone mid-exam; short attached/line clips decode cheaply.
 * Longer files simply get no measured level (bars rest, label speaks).
 */
export const ENVELOPE_MAX_DURATION_SEC = 180;

export function clampLevel(level: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.max(0, Math.min(1, level));
}

/** Append one measured sample, keeping the newest WAVEFORM_BAR_COUNT. */
export function pushLevelSample(history: readonly number[], level: number): number[] {
  const next = [...history, clampLevel(level)];
  return next.slice(-WAVEFORM_BAR_COUNT);
}

/**
 * Map sample history to 5 bar scaleY values (oldest → newest, newest
 * rightmost). Missing history pads with rest, never invented energy.
 * A mild sqrt lift keeps quiet speech readable without claiming peaks
 * that were not measured.
 */
export function fiveBarScales(history: readonly number[]): number[] {
  const samples = history.slice(-WAVEFORM_BAR_COUNT);
  const padded = [
    ...new Array<number>(WAVEFORM_BAR_COUNT - samples.length).fill(0),
    ...samples
  ];
  return padded.map((level) => {
    const lifted = Math.sqrt(clampLevel(level));
    return WAVEFORM_FLOOR + (1 - WAVEFORM_FLOOR) * lifted;
  });
}

/** True when a new history sample is due (throttles the RMS event stream). */
export function sampleDue(lastSampleAtMs: number, nowMs: number): boolean {
  return nowMs - lastSampleAtMs >= WAVEFORM_SAMPLE_MS;
}

/** Whether file playback may decode an RMS envelope for the meter. */
export function shouldDecodeEnvelope(durationSec: number): boolean {
  return (
    Number.isFinite(durationSec) &&
    durationSec > 0 &&
    durationSec <= ENVELOPE_MAX_DURATION_SEC
  );
}
