/**
 * Server audio scheduling: interactive work preempts background prewarm.
 *
 * Audit 6.4 (2026-12-29): 21 studio previews 0, partners 0/9, listening
 * first Play 0/3 while background listening prewarm was running, Gemini
 * in quota backoff (everServed=false) and Edge at success132/failure47
 * (13 rate_limited, 32 circuit_open, Libby unsupported). The old Edge
 * queue only checked its "reserve one stream for on-demand" limit when
 * a task ARRIVED: slot transfer on completion promoted queued prewarm
 * into the reserved slot, so steady-state prewarm occupied every Edge
 * stream and a one-line preview queued behind long prewarm segments
 * (whose 429 retry also slept inside the slot). Queues were unbounded,
 * so recovery retries piled up behind the pause they were causing.
 *
 * This module is the single admission policy for provider synthesis:
 * - Reserved capacity: prewarm may never hold the reserved slot(s),
 *   at arrival OR on promotion.
 * - Pause: prewarm is not admitted while interactive work is active
 *   or queued (in-flight prewarm streams cannot be cancelled, but no
 *   new prewarm work starts until interactive work drains).
 * - Bounded queues: excess work fails fast (honest 503 / section
 *   retry later) instead of queueing past every client deadline.
 * - 429 yield: a rate limit pauses prewarm admission with escalating
 *   backoff and rejects queued prewarm immediately, so background
 *   sections fail fast, keep their cached segments, and retry on the
 *   background loop instead of hammering a rate-limited provider.
 *   Interactive work is never paused by the prewarm backoff.
 * - Keyed dedupe + promotion: identical synthesis (same key) shares
 *   one task; an interactive joiner promotes the queued prewarm task
 *   instead of waiting behind it at prewarm priority.
 * - Start pacing is granted in priority order, so a queued prewarm
 *   start can never reserve pacing slots ahead of a preview.
 */
import fs from 'fs';
import path from 'path';

export type AudioPriority = 'ondemand' | 'prewarm';

export class AudioQueueFullError extends Error {
  readonly code = 'AUDIO_QUEUE_FULL';
  constructor(readonly priority: AudioPriority) {
    super(`Audio synthesis queue full for ${priority} work; retry shortly.`);
    this.name = 'AudioQueueFullError';
  }
}

export class AudioPrewarmYieldError extends Error {
  readonly code = 'AUDIO_PREWARM_YIELD';
  constructor(readonly retryAfterMs: number) {
    super(`Background audio prewarm is yielding after a provider rate limit; retry in ${retryAfterMs}ms.`);
    this.name = 'AudioPrewarmYieldError';
  }
}

export function isAudioSchedulingRejection(err: unknown): boolean {
  return err instanceof AudioQueueFullError || err instanceof AudioPrewarmYieldError;
}

export interface PriorityAudioSchedulerOptions {
  concurrency: number;
  /** Slots prewarm may never occupy (default 1 when concurrency > 1). */
  reservedForOndemand?: number;
  maxQueuedOndemand?: number;
  maxQueuedPrewarm?: number;
  /** Minimum gap between task starts (provider 429 pacing). */
  minStartIntervalMs?: number;
  /** Per-priority start pacing: prewarm starts are spaced wider
   *  than interactive starts so background work never bursts the
   *  provider. Falls back to minStartIntervalMs per priority. */
  minStartIntervalMsByPriority?: Partial<Record<AudioPriority, number>>;
  /** Do not admit prewarm while interactive work is active/queued. */
  pausePrewarmWhileOndemand?: boolean;
  /** Escalating prewarm pause after each provider 429. */
  prewarmRateLimitBackoffMs?: readonly number[];
  now?: () => number;
}

interface Waiter {
  priority: AudioPriority;
  admitted: boolean;
  key?: string;
  resolve: () => void;
  reject: (err: Error) => void;
}

interface KeyedEntry {
  priority: AudioPriority;
  waiter: Waiter | null;
  promise: Promise<unknown>;
}

export const DEFAULT_PREWARM_RATE_LIMIT_BACKOFF_MS = [
  60_000, 120_000, 240_000, 480_000, 600_000,
] as const;

export class PriorityAudioScheduler {
  private readonly concurrency: number;
  private readonly prewarmLimit: number;
  private readonly maxQueued: Record<AudioPriority, number>;
  private readonly minStartIntervalMs: number;
  private readonly minStartIntervalMsByPriority: Partial<Record<AudioPriority, number>>;
  private readonly pausePrewarmWhileOndemand: boolean;
  private readonly backoffSteps: readonly number[];
  private readonly now: () => number;
  private active: Record<AudioPriority, number> = { ondemand: 0, prewarm: 0 };
  private queue: Waiter[] = [];
  private keyed = new Map<string, KeyedEntry>();
  private lastStartAt = 0;
  private prewarmPausedUntil = 0;
  private backoffIndex = 0;
  private wakeTimer: ReturnType<typeof setTimeout> | null = null;
  private wakeAt = Infinity;

  constructor(options: PriorityAudioSchedulerOptions) {
    this.concurrency = Math.max(1, Math.floor(options.concurrency) || 1);
    const reserved = options.reservedForOndemand
      ?? (this.concurrency > 1 ? 1 : 0);
    this.prewarmLimit = Math.max(1, this.concurrency - Math.max(0, reserved));
    this.maxQueued = {
      ondemand: options.maxQueuedOndemand ?? 48,
      prewarm: options.maxQueuedPrewarm ?? 24,
    };
    this.minStartIntervalMs = Math.max(0, options.minStartIntervalMs ?? 0);
    this.minStartIntervalMsByPriority = options.minStartIntervalMsByPriority ?? {};
    this.pausePrewarmWhileOndemand = options.pausePrewarmWhileOndemand ?? true;
    this.backoffSteps = options.prewarmRateLimitBackoffMs?.length
      ? options.prewarmRateLimitBackoffMs
      : DEFAULT_PREWARM_RATE_LIMIT_BACKOFF_MS;
    this.now = options.now ?? Date.now;
  }

  private totalActive(): number {
    return this.active.ondemand + this.active.prewarm;
  }

  private queuedCount(priority: AudioPriority): number {
    return this.queue.filter((w) => w.priority === priority).length;
  }

  private startIntervalMs(priority: AudioPriority): number {
    return Math.max(0, this.minStartIntervalMsByPriority[priority] ?? this.minStartIntervalMs);
  }

  private canAdmit(waiter: Waiter): boolean {
    if (this.totalActive() >= this.concurrency) return false;
    if (this.lastStartAt > 0
      && this.now() < this.lastStartAt + this.startIntervalMs(waiter.priority)) return false;
    if (waiter.priority === 'ondemand') {
      // FIFO among interactive work: an earlier queued preview is
      // never jumped by a later one.
      return this.queue.find((w) => w.priority === 'ondemand') === waiter;
    }
    if (this.active.prewarm >= this.prewarmLimit) return false;
    if (this.now() < this.prewarmPausedUntil) return false;
    if (this.pausePrewarmWhileOndemand
      && (this.active.ondemand > 0 || this.queuedCount('ondemand') > 0)) {
      return false;
    }
    return this.queue.find((w) => w.priority === 'prewarm') === waiter;
  }

  private scheduleWake(at: number): void {
    if (at >= this.wakeAt) return;
    if (this.wakeTimer) clearTimeout(this.wakeTimer);
    this.wakeAt = at;
    const delay = Math.max(0, at - this.now());
    this.wakeTimer = setTimeout(() => {
      this.wakeTimer = null;
      this.wakeAt = Infinity;
      this.pump();
    }, delay);
    if (typeof (this.wakeTimer as any)?.unref === 'function') {
      (this.wakeTimer as any).unref();
    }
  }

  private pump(): void {
    for (;;) {
      // Interactive waiters are considered first, always.
      const waiter = this.queue.find((w) => w.priority === 'ondemand' && this.canAdmit(w))
        ?? this.queue.find((w) => w.priority === 'prewarm' && this.canAdmit(w));
      if (!waiter) break;
      this.queue.splice(this.queue.indexOf(waiter), 1);
      waiter.admitted = true;
      this.active[waiter.priority] += 1;
      this.lastStartAt = this.now();
      waiter.resolve();
    }
    // If work is queued only because of pacing / prewarm pause, wake
    // when the gate opens instead of waiting for the next arrival.
    if (this.queue.length > 0) {
      const gates: number[] = [];
      if (this.lastStartAt > 0) {
        for (const priority of ['ondemand', 'prewarm'] as const) {
          if (this.queuedCount(priority) > 0) {
            const gate = this.lastStartAt + this.startIntervalMs(priority);
            if (this.now() < gate) gates.push(gate);
          }
        }
      }
      if (this.queuedCount('prewarm') > 0 && this.now() < this.prewarmPausedUntil) {
        gates.push(this.prewarmPausedUntil);
      }
      if (gates.length > 0) this.scheduleWake(Math.min(...gates));
    }
  }

  /**
   * Run one synthesis task under the admission policy. With a key,
   * identical concurrent synthesis shares one task and an interactive
   * joiner promotes a queued prewarm task to interactive priority.
   */
  run<T>(
    task: () => Promise<T>,
    options: { priority?: AudioPriority; key?: string } = {},
  ): Promise<T> {
    const priority = options.priority ?? 'ondemand';
    const key = options.key;
    if (key) {
      const existing = this.keyed.get(key);
      if (existing) {
        if (priority === 'ondemand' && existing.priority === 'prewarm') {
          existing.priority = 'ondemand';
          if (existing.waiter && !existing.waiter.admitted) {
            existing.waiter.priority = 'ondemand';
          }
          this.pump();
        }
        return existing.promise as Promise<T>;
      }
    }
    if (priority === 'prewarm' && this.now() < this.prewarmPausedUntil) {
      // Fail fast: the section keeps cached segments and the
      // background loop retries after backoff. Queueing here would
      // only pile recovery attempts behind the rate limit.
      return Promise.reject(
        new AudioPrewarmYieldError(Math.max(0, this.prewarmPausedUntil - this.now())),
      );
    }
    let waiterRef: Waiter | null = null;
    const promise = (async (): Promise<T> => {
      await new Promise<void>((resolve, reject) => {
        const waiter: Waiter = { priority, admitted: false, key, resolve, reject };
        waiterRef = waiter;
        this.queue.push(waiter);
        this.pump();
        // Bounded queue: if this waiter is still queued beyond the
        // cap for its priority, reject it instead of letting it sit
        // past every client deadline (and starve later work).
        if (this.queue.includes(waiter)
          && this.queuedCount(priority) > this.maxQueued[priority]) {
          this.queue.splice(this.queue.indexOf(waiter), 1);
          reject(new AudioQueueFullError(priority));
        }
      });
      try {
        return await task();
      } finally {
        // Admission counted the waiter's (possibly promoted) priority.
        this.active[waiterRef?.priority ?? priority] -= 1;
        this.pump();
      }
    })();
    if (key) {
      const entry: KeyedEntry = { priority, waiter: waiterRef, promise };
      this.keyed.set(key, entry);
      const cleanup = () => {
        if (this.keyed.get(key) === entry) this.keyed.delete(key);
      };
      promise.then(cleanup, cleanup);
    }
    return promise;
  }

  /** Promote queued prewarm work (exact key or key prefix) to
   *  interactive priority, e.g. a learner pressed Play on audio that
   *  background prewarm had already queued. Returns promotions. */
  promote(keyOrPrefix: string): number {
    let promoted = 0;
    for (const [key, entry] of this.keyed) {
      if (key === keyOrPrefix || key.startsWith(`${keyOrPrefix}:`)) {
        if (entry.priority === 'prewarm' && entry.waiter && !entry.waiter.admitted) {
          entry.priority = 'ondemand';
          entry.waiter.priority = 'ondemand';
          promoted += 1;
        }
      }
    }
    if (promoted > 0) this.pump();
    return promoted;
  }

  /**
   * A provider rate limit (429) anywhere pauses BACKGROUND prewarm
   * with escalating backoff and rejects its queued work fast.
   * Interactive work keeps the reserved capacity and other voices.
   * Returns the pause length applied.
   */
  noteRateLimited(): number {
    const step = this.backoffSteps[Math.min(this.backoffIndex, this.backoffSteps.length - 1)];
    this.backoffIndex += 1;
    this.prewarmPausedUntil = Math.max(this.prewarmPausedUntil, this.now() + step);
    const queuedPrewarm = this.queue.filter((w) => w.priority === 'prewarm');
    this.queue = this.queue.filter((w) => w.priority !== 'prewarm');
    for (const waiter of queuedPrewarm) {
      waiter.reject(new AudioPrewarmYieldError(
        Math.max(0, this.prewarmPausedUntil - this.now()),
      ));
    }
    return step;
  }

  /** A prewarm success proves the provider recovered: reset the
   *  escalating backoff (a pause already in force still expires
   *  naturally so interactive work keeps the headroom). */
  notePrewarmSuccess(): void {
    this.backoffIndex = 0;
  }

  snapshot() {
    return {
      concurrency: this.concurrency,
      prewarmLimit: this.prewarmLimit,
      active: { ...this.active },
      queued: {
        ondemand: this.queuedCount('ondemand'),
        prewarm: this.queuedCount('prewarm'),
      },
      maxQueued: { ...this.maxQueued },
      minStartIntervalMs: {
        ondemand: this.startIntervalMs('ondemand'),
        prewarm: this.startIntervalMs('prewarm'),
      },
      prewarmPausedUntil: this.prewarmPausedUntil > this.now()
        ? new Date(this.prewarmPausedUntil).toISOString()
        : null,
    };
  }
}

// ============================================================================
// Per-voice Edge circuit registry
// ============================================================================

/**
 * Voices proven unsupported by live provider evidence. en-GB-LibbyNeural
 * returned unsupported_voice live (audit 6.6/6.7 and again 6.4): it is
 * never probed again — synthesis goes straight to the labelled sibling
 * chain instead of paying the failure on every segment/preview.
 * Persona data/labels are untouched; this is scheduling state only.
 */
export const KNOWN_UNSUPPORTED_EDGE_VOICES = ['en-GB-LibbyNeural'] as const;

const EDGE_VOICE_SLUG = /^[a-z]{2}-[A-Z]{2}-[A-Za-z][A-Za-z0-9]*Neural$/;

export function resolveEdgeUnsupportedVoicesFile(
  env: Record<string, string | undefined> = process.env,
): string {
  const explicit = env.EDGE_UNSUPPORTED_VOICES_FILE?.trim();
  if (explicit) return path.resolve(explicit);
  const dataDir = (env.DATA_DIR || env.RENDER_DISK_PATH || '').trim();
  return path.join(
    dataDir ? path.resolve(dataDir) : path.join(process.cwd(), 'data'),
    'edge-unsupported-voices.json',
  );
}

export function edgeUnsupportedPersistenceEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.EDGE_UNSUPPORTED_VOICES_PERSIST === '0') return false;
  if (env.EDGE_UNSUPPORTED_VOICES_PERSIST === '1') return true;
  return env.NODE_ENV === 'production';
}

export interface EdgeVoiceCircuitRegistryOptions {
  knownUnsupported?: readonly string[];
  /** Persist newly-proven unsupported voices across restarts. */
  persistFile?: string;
  now?: () => number;
}

/**
 * Per-voice circuit/cooldown state. One voice's failure never breaks
 * the others: rate limits and timeouts cool down only that voice,
 * repeated voice-specific failures mark it unsupported permanently
 * (persisted), and only a network-wide egress failure opens the
 * global circuit. Skipped calls are not provider attempts and must
 * not be recorded as provider failures (the 32 circuit_open live
 * failures were mostly skips inflating the failure count).
 */
export class EdgeVoiceCircuitRegistry {
  private unsupported = new Set<string>();
  private strikes = new Map<string, number>();
  private cooldownUntil = new Map<string, number>();
  private globalUntil = 0;
  private readonly persistFile?: string;
  private readonly now: () => number;

  constructor(options: EdgeVoiceCircuitRegistryOptions = {}) {
    this.persistFile = options.persistFile;
    this.now = options.now ?? Date.now;
    for (const voice of options.knownUnsupported ?? KNOWN_UNSUPPORTED_EDGE_VOICES) {
      if (EDGE_VOICE_SLUG.test(voice)) this.unsupported.add(voice);
    }
    if (this.persistFile) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.persistFile, 'utf8')) as {
          unsupportedVoices?: unknown;
        };
        if (Array.isArray(parsed?.unsupportedVoices)) {
          for (const voice of parsed.unsupportedVoices.slice(0, 64)) {
            if (typeof voice === 'string' && EDGE_VOICE_SLUG.test(voice)) {
              this.unsupported.add(voice);
            }
          }
        }
      } catch { /* first boot / unreadable: seed list still applies */ }
    }
  }

  isUnsupported(voice: string): boolean {
    return this.unsupported.has(voice);
  }

  globalCircuitOpen(): boolean {
    return this.now() < this.globalUntil;
  }

  globalCircuitOpenUntilMs(): number {
    return this.globalCircuitOpen() ? this.globalUntil : 0;
  }

  /** True when this voice must be skipped without a provider call. */
  circuitOpen(voice: string): boolean {
    return this.unsupported.has(voice)
      || this.globalCircuitOpen()
      || this.now() < (this.cooldownUntil.get(voice) || 0);
  }

  markUnsupported(voice: string): void {
    if (!EDGE_VOICE_SLUG.test(voice) || this.unsupported.has(voice)) return;
    this.unsupported.add(voice);
    this.cooldownUntil.delete(voice);
    if (this.persistFile) {
      try {
        fs.mkdirSync(path.dirname(this.persistFile), { recursive: true });
        const tmp = `${this.persistFile}.tmp-${process.pid}`;
        fs.writeFileSync(tmp, JSON.stringify({
          version: 1,
          unsupportedVoices: [...this.unsupported].sort(),
        }), 'utf8');
        fs.renameSync(tmp, this.persistFile);
      } catch { /* best effort: process-lifetime ban still applies */ }
    }
  }

  /**
   * A voice-specific failure (unsupported_voice / empty audio).
   * First strikes cool the voice down; reaching the strike limit
   * proves it unsupported and it is never probed again. A single
   * transient glitch therefore cannot permanently ban a voice.
   */
  recordVoiceSpecificFailure(
    voice: string,
    options: { cooldownMs: number; strikeLimit?: number },
  ): { unsupported: boolean; strikes: number } {
    const strikes = (this.strikes.get(voice) || 0) + 1;
    this.strikes.set(voice, strikes);
    if (strikes >= (options.strikeLimit ?? 2)) {
      this.markUnsupported(voice);
      return { unsupported: true, strikes };
    }
    this.cooldownUntil.set(voice, this.now() + options.cooldownMs);
    return { unsupported: false, strikes };
  }

  /** Per-voice 429 cooldown; sibling voices keep serving. */
  markRateLimited(voice: string, cooldownMs = 45_000): void {
    this.cooldownUntil.set(voice, this.now() + cooldownMs);
  }

  /** Per-voice timeout cooldown; no strike (a wedged socket is not
   *  proof the voice is unsupported). */
  markTimeout(voice: string, cooldownMs = 90_000): void {
    this.cooldownUntil.set(voice, this.now() + cooldownMs);
  }

  /** Network-wide egress failure: brief global circuit so every
   *  persona fails fast to its labelled fallback instead of paying
   *  the same dead endpoint per voice. */
  markNetworkWide(cooldownMs = 30_000): void {
    this.globalUntil = Math.max(this.globalUntil, this.now() + cooldownMs);
  }

  /** Epoch ms this voice leaves cooldown (0 = not cooling down;
   *  unsupported voices report Infinity: never wait for them). */
  cooldownUntilMs(voice: string): number {
    if (this.unsupported.has(voice)) return Infinity;
    const until = Math.max(this.cooldownUntil.get(voice) || 0, this.globalUntil);
    return until > this.now() ? until : 0;
  }

  markSuccess(voice: string): void {
    this.strikes.delete(voice);
    this.cooldownUntil.delete(voice);
  }

  snapshot() {
    const now = this.now();
    return {
      unsupportedVoices: [...this.unsupported].sort(),
      coolingDown: [...this.cooldownUntil.entries()]
        .filter(([, until]) => until > now)
        .map(([voice, until]) => ({ voice, until: new Date(until).toISOString() })),
      globalCircuitOpenUntil: this.globalUntil > now
        ? new Date(this.globalUntil).toISOString()
        : null,
    };
  }
}
