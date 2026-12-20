export const DEFAULT_CLIENT_FETCH_TIMEOUT_MS = 20_000;

/**
 * Wraps browser fetch with a bounded AbortSignal timeout while preserving
 * any caller-provided AbortSignal.
 */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_CLIENT_FETCH_TIMEOUT_MS
): Promise<Response> {
  if (init.signal) {
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
      const timeoutSig = AbortSignal.timeout(timeoutMs);
      return fetch(input, { ...init, signal: AbortSignal.any([init.signal, timeoutSig]) });
    }
    return fetch(input, init);
  }
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  }
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
  }
}
