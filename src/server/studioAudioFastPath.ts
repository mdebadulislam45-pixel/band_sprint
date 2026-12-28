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
 *
 * Gemini quota backoff persistence (audit-6.9): the per-model backoff
 * map lives in server.ts memory, so every restart/deploy forgot a
 * daily-quota backoff (up to 6h) and the first learners after boot
 * re-probed the dead Gemini models — burning sibling quota and
 * delaying Edge — before backoff was re-learned. The decision and
 * preflight entry points below therefore sync the map with a small
 * JSON file beside the existing persisted quota counters
 * ($DATA_DIR/gemini-tts-backoff.json, same store pattern as
 * quota.ts): first call in a process hydrates still-future backoffs
 * into the caller's map, later calls persist new entries atomically
 * (write only on change). Active in production, or with
 * GEMINI_TTS_BACKOFF_PERSIST=1; GEMINI_TTS_BACKOFF_PERSIST=0 opts out.
 * On ephemeral disk it degrades to today's in-memory behaviour.
 * Single-instance assumption, same as the quota counters.
 */
import fs from 'fs';
import path from 'path';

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

/** Longest backoff worth persisting (matches the 6h retry-delay cap). */
export const GEMINI_BACKOFF_PERSIST_MAX_MS = 6 * 60 * 60 * 1000;
const BACKOFF_MODEL_SLUG = /^[a-z0-9][a-z0-9._-]{2,80}$/i;

export function resolveGeminiBackoffFile(
  env: Record<string, string | undefined> = process.env
): string {
  const explicit = env.GEMINI_TTS_BACKOFF_FILE?.trim();
  if (explicit) return path.resolve(explicit);
  const dataDir = (env.DATA_DIR || env.RENDER_DISK_PATH || '').trim();
  return path.join(
    dataDir ? path.resolve(dataDir) : path.join(process.cwd(), 'data'),
    'gemini-tts-backoff.json'
  );
}

export function geminiBackoffPersistenceEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  if (env.GEMINI_TTS_BACKOFF_PERSIST === '0') return false;
  if (env.GEMINI_TTS_BACKOFF_PERSIST === '1') return true;
  return env.NODE_ENV === 'production';
}

/**
 * Parse a persisted backoff file. Pure. Expired entries, absurd
 * horizons (>6h), non-slug model names and junk shapes are dropped —
 * a corrupt/hostile file can never wedge Gemini off indefinitely.
 */
export function parsePersistedGeminiBackoff(
  raw: string,
  now: number = Date.now()
): Record<string, number> {
  try {
    const parsed = JSON.parse(raw) as { backoffUntilByModel?: unknown };
    const map = parsed?.backoffUntilByModel;
    if (!map || typeof map !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [model, until] of Object.entries(map as Record<string, unknown>)) {
      if (Object.keys(out).length >= 16) break;
      if (!BACKOFF_MODEL_SLUG.test(model)) continue;
      if (typeof until !== 'number' || !Number.isFinite(until)) continue;
      if (until > now && until <= now + GEMINI_BACKOFF_PERSIST_MAX_MS) out[model] = until;
    }
    return out;
  } catch {
    return {};
  }
}

/** Merge persisted backoffs into the live map (later expiry wins). Pure-ish: mutates target. */
export function mergeGeminiBackoff(
  target: Record<string, number>,
  persisted: Record<string, number>
): boolean {
  let changed = false;
  for (const [model, until] of Object.entries(persisted)) {
    if ((target[model] || 0) < until) {
      target[model] = until;
      changed = true;
    }
  }
  return changed;
}

const backoffSyncState = new Map<string, { loaded: boolean; lastWritten: string }>();

/**
 * Hydrate `backoffUntilByModel` from disk (once per file per process)
 * and persist any still-future entries when they change. Best-effort:
 * IO failure leaves in-memory behaviour untouched. Returns what happened
 * for tests/diagnostics; never throws.
 */
export function syncGeminiBackoffPersistence(
  backoffUntilByModel: Record<string, number>,
  opts: { file?: string; now?: number } = {}
): { hydrated: number; persisted: boolean } {
  const now = opts.now ?? Date.now();
  const file = opts.file || resolveGeminiBackoffFile();
  let state = backoffSyncState.get(file);
  if (!state) {
    state = { loaded: false, lastWritten: '' };
    backoffSyncState.set(file, state);
  }
  let hydrated = 0;
  if (!state.loaded) {
    state.loaded = true;
    try {
      const persisted = parsePersistedGeminiBackoff(fs.readFileSync(file, 'utf8'), now);
      hydrated = Object.keys(persisted).length;
      mergeGeminiBackoff(backoffUntilByModel, persisted);
    } catch { /* first boot / unreadable: start clean */ }
  }
  const future = Object.fromEntries(
    Object.entries(backoffUntilByModel).filter(
      ([model, until]) =>
        BACKOFF_MODEL_SLUG.test(model) &&
        until > now &&
        until <= now + GEMINI_BACKOFF_PERSIST_MAX_MS
    )
  );
  const serialized = JSON.stringify({ version: 1, backoffUntilByModel: future });
  if (serialized === state.lastWritten) return { hydrated, persisted: false };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, serialized, 'utf8');
    fs.renameSync(tmp, file);
    state.lastWritten = serialized;
    return { hydrated, persisted: true };
  } catch {
    return { hydrated, persisted: false };
  }
}

/** Test hook: forget per-file sync state (simulates a process restart). */
export function resetGeminiBackoffPersistenceForTest(): void {
  backoffSyncState.clear();
}

function maybeSyncBackoff(
  backoffUntilByModel: Record<string, number>,
  now: number,
  override?: boolean | { file: string }
): void {
  if (override === false) return;
  if (override && typeof override === 'object') {
    syncGeminiBackoffPersistence(backoffUntilByModel, { file: override.file, now });
  } else if (override === true || geminiBackoffPersistenceEnabled()) {
    syncGeminiBackoffPersistence(backoffUntilByModel, { now });
  }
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
  /** Backoff persistence override (tests); default: prod/env-gated. */
  persistBackoff?: boolean | { file: string };
}): StudioProviderDecision {
  const now = opts.now ?? Date.now();
  // Hydrate before deciding (restart must not re-probe dead models)
  // and persist entries server.ts recorded since the last decision.
  maybeSyncBackoff(opts.backoffUntilByModel, now, opts.persistBackoff);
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
  persistBackoff?: boolean | { file: string };
}): StudioPreflightStatus {
  const now = opts.now ?? Date.now();
  maybeSyncBackoff(opts.backoffUntilByModel, now, opts.persistBackoff);
  const edgeCircuitOpen = opts.edgeCircuitBrokenUntil > now;
  const decision = decideStudioProviderOrder({
    models: opts.models,
    backoffUntilByModel: opts.backoffUntilByModel,
    geminiKeyConfigured: opts.geminiKeyConfigured,
    edgeCircuitOpen,
    now,
    persistBackoff: opts.persistBackoff,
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

/**
 * Per-stream Edge timeout scaled by chunk length. The old flat 8s
 * bound killed long monologue chunks (Section 2/4 segments run to
 * ~5,000 chars, split into ~500-600 char chunks whose synthesis can
 * legitimately exceed 8s), and the sibling-voice redo then burned a
 * second full timeout before the segment — and with it the whole
 * section — failed. Short chunks still fail fast. Pure.
 */
export function edgeStreamTimeoutMs(chunkChars: number): number {
  const chars = Number.isFinite(chunkChars) ? Math.max(0, chunkChars) : 0;
  return Math.max(8_000, Math.min(20_000, 5_000 + chars * 10));
}
