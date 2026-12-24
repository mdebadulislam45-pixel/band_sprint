/**
 * UI-side timeout for long AI calls behind a button.
 *
 * The Speaking evaluation fetch has no client timeout of its own, so a
 * cold/slow server left the button disabled ("Reviewing..." /
 * "Computing...") for a minute or more with no way out. Racing the call
 * against this bound lets the handler reset its busy state and show a
 * retryable error instead. The underlying request is not cancelled (the
 * service owns it), but its late result is ignored: the race has already
 * settled, so a stale success can never overwrite the error state or a
 * newer attempt.
 */
export const SPEAKING_EVAL_UI_TIMEOUT_MS = 30_000;

export class UiTimeoutError extends Error {
  readonly timeoutMs: number;
  constructor(label: string, timeoutMs: number) {
    super(`${label} timed out after ${Math.round(timeoutMs / 1000)}s`);
    this.name = 'UiTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

export function isUiTimeoutError(err: unknown): err is UiTimeoutError {
  return err instanceof UiTimeoutError;
}

export async function withUiTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number = SPEAKING_EVAL_UI_TIMEOUT_MS,
  label = 'Request'
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new UiTimeoutError(label, timeoutMs)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Honest, retryable copy for a timed-out Speaking evaluation. */
export const SPEAKING_EVAL_TIMEOUT_MESSAGE =
  'Speaking feedback timed out — the server took too long to respond. Your recording is kept; tap retry. No score was generated.';
