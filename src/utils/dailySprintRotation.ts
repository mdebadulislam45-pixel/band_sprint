/**
 * Daily Sprint rotation — pure, deterministic, no-repeat-until-exhausted.
 *
 * Why this exists: the previous rotation used `dayNumber % 7` as the slice
 * offset, so the exact same set returned every 7 days and consecutive days
 * overlapped by ~50% (the slice advanced by half its size). The 5-question
 * challenge was not date-seeded at all (a localStorage round counter), so it
 * repeated verbatim every day until finished.
 *
 * Model: for a pool of N items and a daily quota of K, one cycle lasts
 * ceil(N / K) days. Each cycle is a seeded Fisher–Yates permutation of the
 * whole pool; the day index within the cycle picks a contiguous slice, so
 * every item appears exactly once per cycle and no item repeats until the
 * pool is exhausted. The next cycle reshuffles with a different seed.
 *
 * The seed is `poolId | userId | cycle`, so the set is deterministic for a
 * given (Asia/Dhaka date, user) pair, differs between users, and is stable
 * across reloads/devices without any stored state.
 *
 * Cycle-boundary guarantee: the first slice of a cycle is repaired so it is
 * disjoint from the last slice of the previous cycle (overlapping items are
 * swapped with items from the middle of the permutation, which leaves the
 * last slice untouched, so the previous cycle's last slice can be derived
 * from its raw permutation in one step). Consecutive days are therefore
 * disjoint even across a cycle change, provided the pool is larger than
 * roughly twice the daily quota (true for every Daily Sprint pool; for a
 * pool of exactly 2× quota, disjoint consecutive sets mathematically force
 * the same partition to alternate, and the repair degrades to that).
 */

export const DHAKA_TIME_ZONE = 'Asia/Dhaka';

/**
 * Asia/Dhaka calendar date (YYYY-MM-DD) for an instant, regardless of the
 * device timezone. The sprint day rolls over at Dhaka midnight.
 */
export function getDhakaDateKey(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: DHAKA_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const y = get('year');
    const m = get('month');
    const d = get('day');
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fall through to fixed-offset arithmetic (Dhaka is UTC+6, no DST).
  }
  const shifted = new Date(date.getTime() + 6 * 60 * 60 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Whole days since the Unix epoch for a YYYY-MM-DD key (UTC-anchored). */
export function dayNumberFromDateKey(dateKey: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) return 0;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Math.floor(ms / 86400000);
}

/** FNV-1a hash with an avalanche finalizer → uint32 seed. */
export function hashSeed(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** mulberry32 PRNG — small, fast, deterministic. */
export function seededRandom(seed: string): () => number {
  let state = hashSeed(seed) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seeded Fisher–Yates permutation of [0, length). */
export function seededPermutation(length: number, seed: string): number[] {
  const indices = Array.from({ length }, (_, i) => i);
  const random = seededRandom(seed);
  for (let i = length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;
  }
  return indices;
}

export interface DailyRotationOptions {
  /** Asia/Dhaka date key (YYYY-MM-DD). Defaults to today in Dhaka. */
  dateKey?: string;
  /** Seed component so different learners get different sets. */
  userId?: string | null;
  /** Stable pool identifier, e.g. 'vocabulary' — keeps pools independent. */
  poolId: string;
  /**
   * Extra days to advance (e.g. the "Fresh Set" / retry bonus): the slice
   * for `dateKey + dayOffset`, still disjoint from the base day's slice.
   */
  dayOffset?: number;
}

export interface DailyRotationMeta {
  cycle: number;
  dayInCycle: number;
  cycleDays: number;
}

/** Days needed to exhaust a pool at the given daily quota. */
export function rotationCycleDays(poolSize: number, count: number): number {
  if (poolSize <= 0 || count <= 0) return 1;
  return Math.max(1, Math.ceil(poolSize / count));
}

function cycleSeed(poolId: string, userId: string, cycle: number): string {
  return `daily-sprint|${poolId}|${userId}|cycle:${cycle}`;
}

/**
 * Permutation for one cycle, repaired at the head so its first slice is
 * disjoint from the previous cycle's last slice. Swaps only involve the
 * middle of the permutation, so the last slice always equals the raw
 * permutation's last slice (which is what the next cycle repairs against).
 */
function cyclePermutation(
  poolSize: number,
  count: number,
  poolId: string,
  userId: string,
  cycle: number
): number[] {
  const perm = seededPermutation(poolSize, cycleSeed(poolId, userId, cycle));
  const cycleDays = rotationCycleDays(poolSize, count);
  if (cycleDays <= 1 || poolSize <= count) return perm;

  const firstSliceSize = Math.min(count, poolSize);
  const lastSliceStart = (cycleDays - 1) * count;
  const lastSliceSize = poolSize - lastSliceStart;

  const prevRaw = seededPermutation(poolSize, cycleSeed(poolId, userId, cycle - 1));
  const prevLast = new Set(prevRaw.slice(lastSliceStart, lastSliceStart + lastSliceSize));

  // Candidate swap partners: middle positions whose item is not in prevLast.
  // If the middle is too small (tiny pool), fall back to any non-first
  // position — disjointness then still holds against the raw previous cycle.
  const middle: number[] = [];
  for (let pos = firstSliceSize; pos < lastSliceStart; pos++) {
    if (!prevLast.has(perm[pos])) middle.push(pos);
  }
  const fallback: number[] = [];
  for (let pos = firstSliceSize; pos < poolSize; pos++) {
    if (!prevLast.has(perm[pos])) fallback.push(pos);
  }
  const partners = middle.length > 0 ? middle : fallback;
  let partnerIdx = 0;

  for (let pos = 0; pos < firstSliceSize; pos++) {
    if (!prevLast.has(perm[pos])) continue;
    while (partnerIdx < partners.length && prevLast.has(perm[partners[partnerIdx]])) {
      partnerIdx++;
    }
    if (partnerIdx >= partners.length) break;
    const partnerPos = partners[partnerIdx++];
    const tmp = perm[pos];
    perm[pos] = perm[partnerPos];
    perm[partnerPos] = tmp;
  }
  return perm;
}

/**
 * The daily slice of `pool`: `count` items (fewer on the last day of a
 * cycle, when the pool runs out), deterministic per Dhaka date + user,
 * disjoint from the previous and next day, with no repeat until the whole
 * pool has been shown.
 */
export function getDailyRotationSlice<T>(
  pool: readonly T[],
  count: number,
  options: DailyRotationOptions
): T[] {
  if (pool.length === 0 || count <= 0) return [];
  const userId = (options.userId ?? '').trim() || 'guest';
  const dateKey = options.dateKey ?? getDhakaDateKey();
  const dayNumber = dayNumberFromDateKey(dateKey) + Math.trunc(options.dayOffset ?? 0);
  const cycleDays = rotationCycleDays(pool.length, count);
  const cycle = Math.floor(dayNumber / cycleDays);
  const dayInCycle = dayNumber - cycle * cycleDays;

  const perm = cyclePermutation(pool.length, count, options.poolId, userId, cycle);
  const start = dayInCycle * count;
  return perm.slice(start, start + count).map((index) => pool[index]);
}

/** Cycle position metadata for a pool/quota/date (for labels and tests). */
export function getDailyRotationMeta(
  poolSize: number,
  count: number,
  options: DailyRotationOptions
): DailyRotationMeta {
  const dateKey = options.dateKey ?? getDhakaDateKey();
  const dayNumber = dayNumberFromDateKey(dateKey) + Math.trunc(options.dayOffset ?? 0);
  const cycleDays = rotationCycleDays(poolSize, count);
  const cycle = Math.floor(dayNumber / cycleDays);
  return { cycle, dayInCycle: dayNumber - cycle * cycleDays, cycleDays };
}
