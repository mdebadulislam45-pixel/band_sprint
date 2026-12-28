/**
 * Studio-audio fast path policy (2026-12-28 slow-start fix).
 *
 * Diagnosis of the 20-35s Set 16/17 device fallback + ~10s preview:
 * every synthesis stage was serialized end to end — the listening
 * library generated one section at a time behind a global queue
 * (prewarm sections blocked on-demand Play), segments inside a
 * section synthesized one-by-one, Edge streams ran through a single
 * global queue with a 600ms pacing gap, and each Edge segment then
 * paid a full ffmpeg loudnorm stitch before the section stitch
 * mastered it again. With Gemini quota exhausted, a section of
 * 20-32 segments therefore took tens of seconds before the first
 * byte, and a one-line preview queued behind all of it.
 *
 * This module holds the pure decisions so they are unit-provable:
 * when Gemini is known-unavailable (every model in backoff, or no
 * key) Edge becomes the primary immediately instead of being tried
 * only after Gemini, segment synthesis runs with bounded
 * parallelism, and preflight status tells the client which provider
 * is actually serving before it presses play.
 */

export interface GeminiBackoffState {
  /** Every candidate model is inside its backoff window. */
  allBackedOff: boolean;
  /** Ms until the earliest model leaves backoff (0 when available). */
  retryAfterMs: number;
  /** Epoch ms when the earliest model leaves backoff, or null. */
  backoffUntil: number | null;
  backedOffModels: string[];
}

export function geminiBackoffState(
  models: readonly string[],
  backoffUntilByModel: Record<string, number>,
  now: number = Date.now(),
): GeminiBackoffState {
  const backedOffModels = models.filter((m) => (backoffUntilByModel[m] || 0) > now);
  const allBackedOff = models.length > 0 && backedOffModels.length === models.length;
  const earliest = allBackedOff
    ? Math.min(...models.map((m) => backoffUntilByModel[m] || 0))
    : null;
  return {
    allBackedOff,
    retryAfterMs: earliest ? Math.max(0, earliest - now) : 0,
    backoffUntil: earliest,
    backedOffModels,
  };
}

export type StudioServingProvider = 'gemini' | 'edge' | 'unavailable';

export interface StudioProviderDecision {
  /** Try Edge first and skip Gemini entirely for this request. */
  edgePrimary: boolean;
  serving: StudioServingProvider;
  reason:
    | 'gemini-available'
    | 'gemini-backoff'
    | 'gemini-no-key'
    | 'edge-circuit-open'
    | 'all-unavailable';
  geminiRetryAfterMs: number;
}

/**
 * Provider order for one synthesis. Edge-primary only when Gemini is
 * KNOWN unavailable (all models backed off / no key) and Edge is not
 * circuit-broken: a single backed-off model still leaves the sibling
 * Gemini model worth trying first, and a forced provider (callers
 * unifying a dialogue) is never reordered by this decision.
 */
export function decideStudioProviderOrder(opts: {
  models: readonly string[];
  backoffUntilByModel: Record<string, number>;
  geminiKeyConfigured: boolean;
  edgeCircuitOpen: boolean;
  forceProvider?: string;
  now?: number;
}): StudioProviderDecision {
  const now = opts.now ?? Date.now();
  const backoff = geminiBackoffState(opts.models, opts.backoffUntilByModel, now);
  const geminiKnownUnavailable = !opts.geminiKeyConfigured || backoff.allBackedOff;
  if (opts.forceProvider) {
    return {
      edgePrimary: opts.forceProvider === 'edge-neural',
      serving: opts.forceProvider === 'edge-neural' ? 'edge' : 'gemini',
      reason: 'gemini-available',
      geminiRetryAfterMs: backoff.retryAfterMs,
    };
  }
  if (!geminiKnownUnavailable) {
    return {
      edgePrimary: false,
      serving: 'gemini',
      reason: 'gemini-available',
      geminiRetryAfterMs: backoff.retryAfterMs,
    };
  }
  if (opts.edgeCircuitOpen) {
    return {
      edgePrimary: false,
      serving: 'unavailable',
      reason: 'all-unavailable',
      geminiRetryAfterMs: backoff.retryAfterMs,
    };
  }
  return {
    edgePrimary: true,
    serving: 'edge',
    reason: opts.geminiKeyConfigured ? 'gemini-backoff' : 'gemini-no-key',
    geminiRetryAfterMs: backoff.retryAfterMs,
  };
}

export interface StudioPreflightStatus {
  serving: StudioServingProvider;
  /** True when the fast Edge-primary path will serve synthesis. */
  edgePrimary: boolean;
  gemini: {
    state: 'available' | 'backoff' | 'no-key';
    retryAfterMs: number;
    backoffUntil: string | null;
  };
  edge: {
    state: 'available' | 'circuit-open';
    circuitOpenUntil: string | null;
  };
}

/** Preflight payload: which provider will actually serve, and when
 *  Gemini is expected back. Slugs/times only — never keys or text. */
export function buildStudioPreflightStatus(opts: {
  models: readonly string[];
  backoffUntilByModel: Record<string, number>;
  geminiKeyConfigured: boolean;
  edgeCircuitBrokenUntil: number;
  now?: number;
}): StudioPreflightStatus {
  const now = opts.now ?? Date.now();
  const edgeCircuitOpen = opts.edgeCircuitBrokenUntil > now;
  const decision = decideStudioProviderOrder({
    models: opts.models,
    backoffUntilByModel: opts.backoffUntilByModel,
    geminiKeyConfigured: opts.geminiKeyConfigured,
    edgeCircuitOpen,
    now,
  });
  const backoff = geminiBackoffState(opts.models, opts.backoffUntilByModel, now);
  return {
    serving: decision.serving,
    edgePrimary: decision.edgePrimary,
    gemini: {
      state: !opts.geminiKeyConfigured
        ? 'no-key'
        : backoff.allBackedOff
          ? 'backoff'
          : 'available',
      retryAfterMs: backoff.retryAfterMs,
      backoffUntil: backoff.backoffUntil ? new Date(backoff.backoffUntil).toISOString() : null,
    },
    edge: {
      state: edgeCircuitOpen ? 'circuit-open' : 'available',
      circuitOpenUntil: edgeCircuitOpen
        ? new Date(opts.edgeCircuitBrokenUntil).toISOString()
        : null,
    },
  };
}

/**
 * Whole-section Edge retry decision (reaudit 6.6): a section whose
 * Gemini-first synthesis FAILED outright (quota died on every
 * segment) must retry on Edge exactly like a mixed-provider result.
 * Retrying only `mixed` discarded the section to a 503 after the
 * full generation wait, dropping Play into fallback. Pure.
 */
export function shouldRetrySectionOnEdge(
  attemptKind: 'ok' | 'mixed' | 'failed',
  forceEdgeFirst: boolean,
): boolean {
  return !forceEdgeFirst && (attemptKind === 'mixed' || attemptKind === 'failed');
}

/**
 * Race a promise against a wait bound without cancelling the
 * underlying work (section generation keeps running and caches; the
 * waiter falls back instead of hanging past the client's bound).
 */
export async function withWaitBound<T>(
  promise: Promise<T>,
  waitMs: number,
): Promise<{ completed: true; value: T } | { completed: false }> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise.then((value) => ({ completed: true as const, value })),
      new Promise<{ completed: false }>((resolve) => {
        timer = setTimeout(() => resolve({ completed: false }), waitMs);
        if (typeof (timer as any)?.unref === 'function') (timer as any).unref();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Clamp an env-tunable concurrency knob to a safe range. Pure. */
export function clampConcurrency(raw: string | undefined, fallback: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(1, Math.min(max, Math.floor(n)));
}

/**
 * Order-preserving bounded-parallel map. Stops starting new work
 * after the first failure (a partial section/dialogue is never
 * served, so synthesizing the rest only burns provider quota), but
 * lets in-flight items settle so callers never leak promises.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  const width = Math.max(1, Math.min(limit, items.length || 1));
  let next = 0;
  let failed = false;
  let firstError: unknown = null;
  const workers = Array.from({ length: width }, async () => {
    while (!failed && next < items.length) {
      const index = next++;
      try {
        results[index] = await fn(items[index], index);
      } catch (err) {
        if (!failed) firstError = err;
        failed = true;
      }
    }
  });
  await Promise.all(workers);
  if (failed) throw firstError;
  return results;
}
