import fs from 'fs';
import path from 'path';

/**
 * SECURITY WAVE — abuse quotas for paid / shared resources.
 *
 * Existing per-user-per-minute rate limits bound bursts from one account,
 * but nothing bounded (a) many accounts from one IP, (b) total daily burn
 * of the shared Gemini/TTS quota, or (c) analytics ingest volume. This
 * module adds global + per-IP + per-user-daily caps on top.
 *
 * Single-instance in-memory counters (same deployment assumption as the
 * existing rate-limit maps). Limits are env-tunable; set a cap to 0 to
 * disable that one cap. Defaults are deliberately generous for legit
 * students — they exist to stop quota exhaustion / disk fill, not to
 * ration normal study.
 */

export type QuotaBucket = 'ai' | 'tts' | 'analytics';
export type QuotaScope = 'global' | 'ip' | 'user';

export interface QuotaLimits {
  globalPerMinute: number;
  globalPerDay: number;
  ipPerMinute: number;
  ipPerDay: number;
  userPerDay: number;
}

const DEFAULT_LIMITS: Record<QuotaBucket, QuotaLimits> = {
  ai: {
    globalPerMinute: 600,
    globalPerDay: 10_000,
    ipPerMinute: 120,
    ipPerDay: 1_000,
    userPerDay: 500
  },
  tts: {
    globalPerMinute: 900,
    globalPerDay: 60_000,
    ipPerMinute: 300,
    ipPerDay: 6_000,
    userPerDay: 3_000
  },
  analytics: {
    globalPerMinute: 3_000,
    globalPerDay: 500_000,
    ipPerMinute: 120,
    ipPerDay: 10_000,
    userPerDay: 5_000
  }
};

function envCap(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.floor(parsed);
}

export function quotaLimits(bucket: QuotaBucket): QuotaLimits {
  const prefix = bucket.toUpperCase();
  const d = DEFAULT_LIMITS[bucket];
  return {
    globalPerMinute: envCap(`${prefix}_GLOBAL_PER_MINUTE_CAP`, d.globalPerMinute),
    globalPerDay: envCap(`${prefix}_GLOBAL_DAILY_CAP`, d.globalPerDay),
    ipPerMinute: envCap(`${prefix}_IP_PER_MINUTE_CAP`, d.ipPerMinute),
    ipPerDay: envCap(`${prefix}_IP_DAILY_CAP`, d.ipPerDay),
    userPerDay: envCap(`${prefix}_USER_DAILY_CAP`, d.userPerDay)
  };
}

interface WindowCounter {
  windowStart: number;
  count: number;
}

// key -> counter, for minute and day windows separately.
const minuteCounters = new Map<string, WindowCounter>();
const dayCounters = new Map<string, WindowCounter>();
// Persist DAY counters so a restart cannot reset daily caps (Render
// restarts would otherwise hand out a fresh daily quota each deploy).
const QUOTA_PERSIST_FILE = process.env.QUOTA_COUNTERS_FILE
  || path.join(process.env.DATA_DIR || path.join(process.cwd(), 'data'), 'quota-counters.json');
let quotaPersistTimer: NodeJS.Timeout | null = null;
function loadPersistedDayCounters(): void {
  try {
    const raw = fs.readFileSync(QUOTA_PERSIST_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, WindowCounter>;
    const now = Date.now();
    for (const [key, counter] of Object.entries(parsed)) {
      if (counter && now - counter.windowStart < DAY_MS && counter.count > 0) dayCounters.set(key, counter);
    }
  } catch { /* first boot / unreadable: start clean */ }
}
function scheduleQuotaPersist(): void {
  if (quotaPersistTimer) return;
  quotaPersistTimer = setTimeout(() => {
    quotaPersistTimer = null;
    try {
      fs.mkdirSync(path.dirname(QUOTA_PERSIST_FILE), { recursive: true });
      const tmp = `${QUOTA_PERSIST_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(dayCounters)), 'utf8');
      fs.renameSync(tmp, QUOTA_PERSIST_FILE);
    } catch { /* quota persistence is best-effort, caps still apply in-memory */ }
  }, 1000);
  quotaPersistTimer.unref?.();
}
const MAX_COUNTER_KEYS = 20_000;

function pruneCounters(map: Map<string, WindowCounter>, windowMs: number, now: number): void {
  if (map.size <= MAX_COUNTER_KEYS) return;
  for (const [key, counter] of map.entries()) {
    if (now - counter.windowStart >= windowMs) map.delete(key);
  }
  // Still oversized (active flood of distinct keys): drop oldest windows.
  if (map.size > MAX_COUNTER_KEYS) {
    const oldestFirst = [...map.entries()].sort((a, b) => a[1].windowStart - b[1].windowStart);
    for (const [key] of oldestFirst.slice(0, map.size - MAX_COUNTER_KEYS)) {
      map.delete(key);
    }
  }
}

function peekCount(
  map: Map<string, WindowCounter>,
  key: string,
  windowMs: number,
  now: number
): number {
  const counter = map.get(key);
  if (!counter || now - counter.windowStart >= windowMs) return 0;
  return counter.count;
}

function addCount(
  map: Map<string, WindowCounter>,
  key: string,
  windowMs: number,
  now: number,
  units: number
): void {
  const counter = map.get(key);
  if (!counter || now - counter.windowStart >= windowMs) {
    map.set(key, { windowStart: now, count: units });
  } else {
    counter.count += units;
  }
  pruneCounters(map, windowMs, now);
}

export interface QuotaDecision {
  allowed: boolean;
  /** Which cap tripped, e.g. 'ai:global-daily'. */
  reason?: string;
  retryAfterSec: number;
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * 60_000;
loadPersistedDayCounters();

/**
 * Check-and-consume `units` against the bucket caps. All caps are checked
 * before any counter is incremented, so a rejected request consumes
 * nothing. `scopes` lets a caller that is already counted elsewhere skip
 * a scope (e.g. route handlers skip 'global' because the Gemini model
 * layer counts global usage for every AI call, including server.ts ones).
 */
export function consumeQuota(
  bucket: QuotaBucket,
  identity: { ip?: string | null; userId?: string | null },
  options: { units?: number; scopes?: QuotaScope[]; now?: number } = {}
): QuotaDecision {
  const now = options.now ?? Date.now();
  const units = Math.max(1, Math.floor(options.units ?? 1));
  const scopes = options.scopes ?? ['global', 'ip', 'user'];
  const limits = quotaLimits(bucket);

  const checks: Array<{
    reason: string;
    map: Map<string, WindowCounter>;
    key: string;
    windowMs: number;
    cap: number;
  }> = [];

  if (scopes.includes('global')) {
    checks.push(
      { reason: `${bucket}:global-minute`, map: minuteCounters, key: `${bucket}:global`, windowMs: MINUTE_MS, cap: limits.globalPerMinute },
      { reason: `${bucket}:global-daily`, map: dayCounters, key: `${bucket}:global`, windowMs: DAY_MS, cap: limits.globalPerDay }
    );
  }
  if (scopes.includes('ip') && identity.ip) {
    checks.push(
      { reason: `${bucket}:ip-minute`, map: minuteCounters, key: `${bucket}:ip:${identity.ip}`, windowMs: MINUTE_MS, cap: limits.ipPerMinute },
      { reason: `${bucket}:ip-daily`, map: dayCounters, key: `${bucket}:ip:${identity.ip}`, windowMs: DAY_MS, cap: limits.ipPerDay }
    );
  }
  if (scopes.includes('user') && identity.userId) {
    checks.push({
      reason: `${bucket}:user-daily`,
      map: dayCounters,
      key: `${bucket}:user:${identity.userId}`,
      windowMs: DAY_MS,
      cap: limits.userPerDay
    });
  }

  for (const check of checks) {
    if (check.cap <= 0) continue; // 0 disables this cap
    if (peekCount(check.map, check.key, check.windowMs, now) + units > check.cap) {
      const counter = check.map.get(check.key);
      const resetInMs = counter ? check.windowMs - (now - counter.windowStart) : check.windowMs;
      return {
        allowed: false,
        reason: check.reason,
        retryAfterSec: Math.max(1, Math.ceil(resetInMs / 1000))
      };
    }
  }

  for (const check of checks) {
    if (check.cap <= 0) continue;
    addCount(check.map, check.key, check.windowMs, now, units);
  }
  scheduleQuotaPersist();
  return { allowed: true, retryAfterSec: 0 };
}

/**
 * Give back units consumed by consumeQuota/enforceQuota when the work
 * turned out to be free — e.g. a TTS cache hit (memory/disk) that was
 * quota-charged before synthesis revealed no provider call happened.
 * Without this, replaying cached audio burns the shared daily TTS cap
 * and a warm cache still 429s. Decrements only current windows, never
 * below zero; a refund can never mint quota.
 */
export function refundQuota(
  bucket: QuotaBucket,
  identity: { ip?: string | null; userId?: string | null },
  options: { units?: number; scopes?: QuotaScope[]; now?: number } = {}
): void {
  const now = options.now ?? Date.now();
  const units = Math.max(1, Math.floor(options.units ?? 1));
  const scopes = options.scopes ?? ['global', 'ip', 'user'];
  const targets: Array<{ map: Map<string, WindowCounter>; key: string; windowMs: number }> = [];
  if (scopes.includes('global')) {
    targets.push(
      { map: minuteCounters, key: `${bucket}:global`, windowMs: MINUTE_MS },
      { map: dayCounters, key: `${bucket}:global`, windowMs: DAY_MS }
    );
  }
  if (scopes.includes('ip') && identity.ip) {
    targets.push(
      { map: minuteCounters, key: `${bucket}:ip:${identity.ip}`, windowMs: MINUTE_MS },
      { map: dayCounters, key: `${bucket}:ip:${identity.ip}`, windowMs: DAY_MS }
    );
  }
  if (scopes.includes('user') && identity.userId) {
    targets.push({ map: dayCounters, key: `${bucket}:user:${identity.userId}`, windowMs: DAY_MS });
  }
  for (const t of targets) {
    const counter = t.map.get(t.key);
    if (counter && now - counter.windowStart < t.windowMs) {
      counter.count = Math.max(0, counter.count - units);
    }
  }
  scheduleQuotaPersist();
}

interface MinimalRequest {
  ip?: string;
  socket?: { remoteAddress?: string };
}
interface MinimalResponse {
  setHeader(name: string, value: string): unknown;
  status(code: number): { json(body: unknown): unknown };
}

/**
 * Express-shaped guard: returns true when the request may proceed;
 * otherwise writes a 429 JSON response and returns false.
 */
export function enforceQuota(
  req: MinimalRequest,
  res: MinimalResponse,
  bucket: QuotaBucket,
  options: { userId?: string | null; units?: number; scopes?: QuotaScope[]; message?: string } = {}
): boolean {
  const decision = consumeQuota(
    bucket,
    { ip: req.ip || req.socket?.remoteAddress || null, userId: options.userId ?? null },
    { units: options.units, scopes: options.scopes }
  );
  if (decision.allowed) return true;
  res.setHeader('Retry-After', String(decision.retryAfterSec));
  res.status(429).json({
    error:
      options.message ||
      'Daily usage limit reached for this service. Please try again later.',
    code: 'QUOTA_EXCEEDED',
    quota: decision.reason,
    retryAfter: decision.retryAfterSec
  });
  return false;
}

/** Test hook: clear all in-memory quota counters. */
export function resetQuotaCountersForTests(): void {
  minuteCounters.clear();
  dayCounters.clear();
}

// ============================================================================
// TTS disk-cache size cap
// ============================================================================

export const TTS_DISK_CACHE_MAX_BYTES_DEFAULT = 512 * 1024 * 1024; // 512 MB

export function ttsDiskCacheMaxBytes(): number {
  const mb = envCap('TTS_DISK_CACHE_MAX_MB', TTS_DISK_CACHE_MAX_BYTES_DEFAULT / (1024 * 1024));
  return mb * 1024 * 1024;
}

export interface DiskCachePruneResult {
  filesScanned: number;
  filesDeleted: number;
  bytesBefore: number;
  bytesAfter: number;
}

/**
 * Enforce a total-size cap on the TTS audio disk cache: oldest (.mp3 /
 * .meta.json) files are evicted first until the cache fits. Only audio
 * cache files directly inside `cacheDir` are touched — the developer
 * analytics store that shares the directory is never deleted.
 */
export async function pruneDiskCacheToSizeCap(
  cacheDir: string,
  maxBytes: number = ttsDiskCacheMaxBytes()
): Promise<DiskCachePruneResult> {
  const result: DiskCachePruneResult = { filesScanned: 0, filesDeleted: 0, bytesBefore: 0, bytesAfter: 0 };
  if (maxBytes <= 0) return result;
  let entries: string[];
  try {
    entries = await fs.promises.readdir(cacheDir);
  } catch {
    return result;
  }

  const files: Array<{ fullPath: string; size: number; mtimeMs: number }> = [];
  for (const fileName of entries) {
    if (fileName === 'developer_analytics.json') continue;
    if (!fileName.endsWith('.mp3') && !fileName.endsWith('.meta.json')) continue;
    const fullPath = path.join(cacheDir, fileName);
    try {
      const stat = await fs.promises.stat(fullPath);
      if (!stat.isFile()) continue;
      files.push({ fullPath, size: stat.size, mtimeMs: stat.mtimeMs });
      result.bytesBefore += stat.size;
    } catch {
      // Vanished mid-scan; ignore.
    }
  }
  result.filesScanned = files.length;
  result.bytesAfter = result.bytesBefore;
  if (result.bytesBefore <= maxBytes) return result;

  files.sort((a, b) => a.mtimeMs - b.mtimeMs); // oldest first
  for (const file of files) {
    if (result.bytesAfter <= maxBytes) break;
    try {
      await fs.promises.unlink(file.fullPath);
      result.bytesAfter -= file.size;
      result.filesDeleted += 1;
    } catch {
      // Already gone or locked; keep going.
    }
  }
  return result;
}

let lastDiskPruneAt = 0;
const DISK_PRUNE_MIN_INTERVAL_MS = 10 * 60_000;

/** Fire-and-forget, throttled size-cap prune for request paths. */
export function maybePruneTtsDiskCache(cacheDir: string, now: number = Date.now()): void {
  if (now - lastDiskPruneAt < DISK_PRUNE_MIN_INTERVAL_MS) return;
  lastDiskPruneAt = now;
  void pruneDiskCacheToSizeCap(cacheDir).catch(() => {});
}

// ============================================================================
// Bounded subprocess work (ffmpeg): concurrency + timeout
// ============================================================================

export class ConcurrencyLimitError extends Error {
  readonly code = 'CONCURRENCY_LIMIT';
  constructor(message: string) {
    super(message);
    this.name = 'ConcurrencyLimitError';
  }
}

export interface ConcurrencyLimiter {
  run<T>(
    task: () => Promise<T>,
    options?: { timeoutMs?: number; priority?: 'ondemand' | 'prewarm' },
  ): Promise<T>;
  readonly active: number;
  readonly queued: number;
}

/**
 * Semaphore with bounded per-priority queues and per-task timeout.
 * Used to bound ffmpeg stitching (server.ts) so a burst of TTS
 * requests cannot spawn unbounded subprocesses or hang forever on a
 * stuck encode. Interactive (ondemand) encodes jump queued background
 * prewarm encodes, and prewarm may never occupy the last slot when
 * concurrency > 1 (reserved capacity, audit 6.4: a section-mastering
 * prewarm encode must not queue a preview/partner clip behind it).
 * Note the timeout rejects the caller; the underlying task should
 * also pass a matching timeout to execFile/spawn so the child is
 * actually killed.
 */
export function createConcurrencyLimiter(maxConcurrent: number, maxQueued: number): ConcurrencyLimiter {
  const concurrency = Math.max(1, Math.floor(maxConcurrent) || 1);
  const prewarmLimit = concurrency > 1 ? concurrency - 1 : concurrency;
  const activeByPriority = { ondemand: 0, prewarm: 0 };
  const queue: Array<{ priority: 'ondemand' | 'prewarm'; resolve: () => void }> = [];

  const totalActive = () => activeByPriority.ondemand + activeByPriority.prewarm;

  function pump(): void {
    for (;;) {
      const idx = queue.findIndex((w) =>
        totalActive() < concurrency
        && (w.priority === 'ondemand' || activeByPriority.prewarm < prewarmLimit));
      // findIndex scans FIFO, but an admissible ondemand waiter must
      // win over an earlier prewarm waiter: check ondemand first.
      const ondemandIdx = queue.findIndex((w) => w.priority === 'ondemand');
      const chosen = totalActive() < concurrency && ondemandIdx >= 0 ? ondemandIdx : idx;
      if (chosen < 0) return;
      const [next] = queue.splice(chosen, 1);
      activeByPriority[next.priority] += 1;
      next.resolve();
    }
  }

  async function acquire(priority: 'ondemand' | 'prewarm'): Promise<void> {
    const queuedForPriority = queue.filter((w) => w.priority === priority).length;
    const immediatelyAdmissible = totalActive() < concurrency
      && queue.length === 0
      && (priority === 'ondemand' || activeByPriority.prewarm < prewarmLimit);
    if (!immediatelyAdmissible && queuedForPriority >= maxQueued) {
      throw new ConcurrencyLimitError('Too many audio processing jobs in progress. Please retry shortly.');
    }
    await new Promise<void>((resolve) => {
      queue.push({ priority, resolve });
      pump();
    });
  }

  function release(priority: 'ondemand' | 'prewarm'): void {
    activeByPriority[priority] = Math.max(0, activeByPriority[priority] - 1);
    pump();
  }

  return {
    get active() {
      return totalActive();
    },
    get queued() {
      return queue.length;
    },
    async run<T>(
      task: () => Promise<T>,
      options: { timeoutMs?: number; priority?: 'ondemand' | 'prewarm' } = {},
    ): Promise<T> {
      const priority = options.priority ?? 'ondemand';
      await acquire(priority);
      try {
        if (!options.timeoutMs || options.timeoutMs <= 0) {
          return await task();
        }
        let timer: ReturnType<typeof setTimeout> | null = null;
        try {
          return await Promise.race([
            task(),
            new Promise<never>((_resolve, reject) => {
              timer = setTimeout(
                () => reject(new Error(`Audio processing timed out after ${options.timeoutMs}ms`)),
                options.timeoutMs
              );
            })
          ]);
        } finally {
          if (timer) clearTimeout(timer);
        }
      } finally {
        release(priority);
      }
    }
  };
}

/** Shared limiter for ffmpeg stitch/convert work: 2 encodes at a time. */
export const ffmpegLimiter = createConcurrencyLimiter(
  envCap('FFMPEG_MAX_CONCURRENT', 2) || 2,
  envCap('FFMPEG_MAX_QUEUED', 16)
);

export const FFMPEG_TIMEOUT_MS = envCap('FFMPEG_TIMEOUT_MS', 30_000) || 30_000;
