/**
 * Listening status/session preflight bound.
 *
 * The session-cookie preflight before listening-library playback is an
 * optimisation (mint the cookie so the <audio> element request is
 * authenticated), never a gate: Play must start within a short bound
 * even if the preflight import or ensure hangs, fails, or reports
 * not-ok. The element request and the caller's labelled fallback stay
 * the honest arbiters after that.
 */
export const LISTENING_PREFLIGHT_BOUND_MS = 4000;

/** Bound for one Play press; a shorter load watchdog shrinks it. */
export function listeningPreflightBoundMs(loadTimeoutMs?: number): number {
  if (!Number.isFinite(loadTimeoutMs) || (loadTimeoutMs as number) <= 0) {
    return LISTENING_PREFLIGHT_BOUND_MS;
  }
  return Math.min(loadTimeoutMs as number, LISTENING_PREFLIGHT_BOUND_MS);
}

export type PreflightOutcome<T> =
  | { completed: true; value: T }
  | { completed: false; timedOut: boolean; error?: unknown };

/**
 * Race a preflight job against its bound. Never rejects: timeout and
 * failure both resolve as not-completed so callers proceed to Play.
 */
export async function withListeningPreflightBound<T>(
  job: () => Promise<T>,
  boundMs: number = LISTENING_PREFLIGHT_BOUND_MS
): Promise<PreflightOutcome<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race([
      Promise.resolve().then(job),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('listening-preflight-bound')),
          Math.max(1, boundMs)
        );
        (timer as any)?.unref?.();
      })
    ]);
    return { completed: true, value };
  } catch (error: any) {
    return {
      completed: false,
      timedOut: error?.message === 'listening-preflight-bound',
      error
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
