/**
 * Audio start policy (reaudit 6.8): a slow studio-audio serve is not a
 * failure. On a cache miss the listening-library GET synthesizes the
 * whole section server-side (every segment + mastering) before the
 * first byte, which legitimately takes far longer than the old
 * 4s-preflight + 6s-start bound — that bound falsely timed out at
 * ~10s and dropped learners to fallback voices while the studio
 * recording was still being prepared. Timeout is now only a true
 * failure: an element/HTTP error, a mid-play stall, or no start at
 * all within a bound that covers on-demand generation.
 */

/** Covers on-demand whole-section synthesis + mastering on cache miss. */
export const STUDIO_LIBRARY_START_TIMEOUT_MS = 120_000;
/** Attached/official files are already bytes; a dead start fails fast. */
export const AUTHORIZED_FILE_START_TIMEOUT_MS = 6_000;
/** Mid-play: clock stopped advancing = true stall, fail for retry. */
export const MID_PLAY_STALL_TIMEOUT_MS = 15_000;
/** At this point show "Preparing studio audio…", never an error. */
export const PREPARING_NOTICE_AFTER_MS = 2_500;
/**
 * Listening first Play (audit 6.6, supersedes the 6.7 early-fallback
 * bound): a cold section legitimately needs 20-60s of Edge synthesis,
 * so falling back at 7s guaranteed studio 0/3 on Sets 16-18 while
 * Edge segments were succeeding. Play now polls the section status
 * with honest "Preparing studio audio…" progress (segments ready /
 * total) and auto-starts the pre-generated file the moment it is
 * ready; the labelled fallback starts only after this generous
 * bound. A cached file still starts almost immediately — the poll's
 * first check returns ready and playback begins at once.
 */
export const STUDIO_PREPARE_TIMEOUT_MS = 90_000;
export const STUDIO_PREPARE_POLL_MS = 2_000;
export const PRACTICE_STUDIO_FALLBACK_AFTER_MS = STUDIO_PREPARE_TIMEOUT_MS + 5_000;
/** After the practice fallback starts, audible sound or error+Retry. */
export const PRACTICE_FALLBACK_AUDIBLE_BOUND_MS = 18_000;
/**
 * Per-line studio-synthesis deadline inside the practice fallback
 * dialogue: 15s so the clean Edge sibling chain / auth recovery can
 * finish before the labelled device voice starts (the old 6s bound
 * guaranteed device voice on mobile). Preparing state shows meanwhile.
 */
export const PRACTICE_FALLBACK_LINE_DEADLINE_MS = 15_000;
/** Default loadTimeoutMs in audioService; smaller values are test hooks. */
export const DEFAULT_LOAD_TIMEOUT_MS = 25_000;

export function isStudioLibraryUrl(url: string | null | undefined): boolean {
  return Boolean(url && url.includes('/api/listening-audio/'));
}

export function authorizedWatchdogMs(opts: {
  url: string;
  loadTimeoutMs: number;
  hasProgressed: boolean;
}): number {
  const { url, loadTimeoutMs, hasProgressed } = opts;
  if (hasProgressed) return Math.min(loadTimeoutMs, MID_PLAY_STALL_TIMEOUT_MS);
  if (isStudioLibraryUrl(url)) {
    // Test hook (setLoadTimeoutForTesting) shrinks every bound so
    // stall behaviour stays testable without waiting two minutes.
    return loadTimeoutMs < DEFAULT_LOAD_TIMEOUT_MS
      ? loadTimeoutMs
      : STUDIO_LIBRARY_START_TIMEOUT_MS;
  }
  return Math.min(loadTimeoutMs, AUTHORIZED_FILE_START_TIMEOUT_MS);
}

/**
 * Duration display stability: streamed MP3s refine duration as more
 * buffers arrive; publishing every refinement makes the scrubber,
 * total-time label and caption sync jump. Keep the displayed value
 * while refinements stay within a second (the old 2% band was ~8s
 * on a part — a visible jump by itself), adopt genuinely different
 * durations immediately. The pre-load estimate itself comes from
 * the one calibrated estimator in listeningCaptions, so adopting
 * the real duration on load moves the label by only a few seconds.
 */
export function stableDurationSec(displayed: number, incoming: number): number {
  if (!Number.isFinite(incoming) || incoming <= 0) return displayed;
  if (!Number.isFinite(displayed) || displayed <= 0) return incoming;
  return Math.abs(incoming - displayed) <= 1 ? displayed : incoming;
}

/**
 * In-player total-duration display (audit 6.6: the estimate kept
 * shifting while playing). Once a total is known/displayed it is
 * frozen: streamed-file refinements and per-line dialogue
 * measurements must not move the label/scrubber under the student.
 * The only adoptions after that are (a) the clock reaching the
 * displayed end while the real total is longer (never let current
 * time pass the total), and (b) a genuinely different duration
 * (>30s away — a different track/part, not a refinement).
 */
export function stabilizeDisplayedDurationSec(
  displayed: number,
  incoming: number,
  currentTimeSec = 0
): number {
  if (!Number.isFinite(incoming) || incoming <= 0) return displayed;
  if (!Number.isFinite(displayed) || displayed <= 0) return incoming;
  if (incoming > displayed && currentTimeSec >= displayed - 0.5) return incoming;
  return Math.abs(incoming - displayed) > 30 ? incoming : displayed;
}
