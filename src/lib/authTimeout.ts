/** Bounded auth waits: a login spinner must always end in success,
 *  a clear error, or a retry — never spin forever (Render cold start,
 *  wedged Firestore/IndexedDB, dead bridge). */
export const AUTH_TIMEOUTS = {
  supabaseMs: 12_000,
  serverMs: 25_000, // Render free cold start can take ~20s
  bridgeMs: 15_000,
  firebaseMs: 20_000,
  googlePopupMs: 120_000, // user choosing an account takes time
  profileSyncMs: 8_000,
  loginWatchdogMs: 60_000,
  googleWatchdogMs: 150_000,
  restoreCapMs: 12_000
} as const;

export class AuthTimeoutError extends Error {
  code = 'auth/timeout';
  constructor(label: string) {
    super(`${label} timed out. The server may be waking up — tap try again.`);
    this.name = 'AuthTimeoutError';
  }
}

export function withAuthTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.finally(() => { if (timer) clearTimeout(timer); }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new AuthTimeoutError(label)), ms);
    })
  ]);
}

/** fetch with a hard deadline; timeout surfaces as AuthTimeoutError. */
export async function fetchWithAuthTimeout(
  input: string,
  init: RequestInit = {},
  ms: number = AUTH_TIMEOUTS.serverMs,
  label = 'Sign-in request'
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') throw new AuthTimeoutError(label);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function isAuthTimeout(err: any): boolean {
  return err?.code === 'auth/timeout' || err?.name === 'AuthTimeoutError' || err?.name === 'AbortError';
}

export const AUTH_TIMEOUT_MESSAGE =
  'Sign-in timed out — the server may be waking up. Tap try again; your progress is safe.';
