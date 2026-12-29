/**
 * Lazy chunk loading with a bounded attempt (audit 6.6: Vocabulary
 * first load sat on the page loader until its slow-load Retry, and a
 * manual reload was the only recovery). A hung dynamic import now
 * times out and is retried automatically; only after every attempt
 * fails does the error reach the ErrorBoundary's manual Retry.
 */

/** One chunk attempt may take this long before it counts as hung. */
export const CHUNK_LOAD_ATTEMPT_TIMEOUT_MS = 12_000;

export class ChunkLoadTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Chunk load timed out after ${timeoutMs}ms`);
    this.name = 'ChunkLoadTimeoutError';
  }
}

export async function loadChunkWithRetry<T>(
  factory: () => Promise<T>,
  options?: {
    retries?: number;
    attemptTimeoutMs?: number;
    /** Test hook: shrink the backoff between attempts. */
    backoffMs?: (attempt: number) => number;
  }
): Promise<T> {
  const retries = options?.retries ?? 3;
  const attemptTimeoutMs = options?.attemptTimeoutMs ?? CHUNK_LOAD_ATTEMPT_TIMEOUT_MS;
  const backoffMs = options?.backoffMs ?? ((attempt: number) => 400 * (attempt + 1));
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await new Promise<T>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new ChunkLoadTimeoutError(attemptTimeoutMs)),
          attemptTimeoutMs
        );
        factory().then(
          (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          (err) => {
            clearTimeout(timer);
            reject(err);
          }
        );
      });
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, backoffMs(attempt)));
      }
    }
  }
  throw lastError;
}
