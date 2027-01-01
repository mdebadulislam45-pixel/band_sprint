/**
 * Server listening-audio library: pre-generates one loudness-mastered
 * multi-speaker MP3 per listening section, caches by plan hash on disk,
 * and serves the identical file to every device (exam once-only and
 * practice replay are client rules over the same recording).
 * Synthesis is injected from server.ts (Gemini primary, Edge fallback,
 * truthful provider labels) — this module never fabricates audio: a
 * section is 'ready' only when every segment synthesized and stitched.
 * First-Play resilience (audit 6.7, Set 16/17 Play died at 33s): a
 * single segment failure no longer discards the section — the segment
 * is retried, then re-voiced with a substitute same-gender speaker,
 * then forced onto Edge; finished segments are disk-cached per plan so
 * a timed-out/failed generation resumes from cached segments instead
 * of re-synthesizing all 20-32.
 *
 * Audit 6.6 root cause (first Play synthesis-failed 3/3 Sets 16-18,
 * studio 0/3, Edge success134/fail22): Edge segments WERE succeeding,
 * but a cold 20-32 segment section at Edge concurrency 3 with 250ms
 * start pacing + rate-limit retries legitimately needs 20-60s, while
 * the Play GET gave up at 7.5s and the client fell back at 7s — both
 * deadlines fired long before the file could exist. Boot prewarm was
 * sequential, stopped forever after 2 consecutive failures, and never
 * re-ran, so on ephemeral disk nothing was ever ready. Fix: Play
 * waits/polls for the pre-generated file (client Preparing progress,
 * generous bound), background prewarm runs continuously with
 * retry/backoff until every section is ready, and the direct GET
 * wait covers real generation time.
 *
 * Cache persistence (docs/LISTENING-AUDIO-CACHE.md): the cache dir is
 * resolved from LISTENING_AUDIO_CACHE_DIR (then $DATA_DIR/listening-library,
 * then the constructor fallback). On an ephemeral disk (Render free plan,
 * Cloud Run without a volume) the cache vanishes on every deploy/restart
 * and sections regenerate on demand; point the env var at a persistent
 * disk mount to keep it. Prewarm synthesis is capped per UTC day by
 * LISTENING_AUDIO_PREWARM_BUDGET segments so a cold cache cannot burn the
 * whole Gemini TTS quota in one boot; on-demand generation for a learner
 * pressing play is never budget-capped.
 */
import { spawnSync } from 'child_process';
import crypto from 'crypto';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import {
  buildListeningAudioManifest, buildListeningAudioPlans,
  type ListeningAudioManifest, type ListeningSectionPlan,
} from '../listeningAudio/pipeline.ts';
import { MOCK_EXAM_SETS } from '../data/mockExams.ts';
import {
  mapWithConcurrency,
  withWaitBound,
} from './studioAudioFastPath.ts';
import { recordAudioOutcome } from './reliabilityCounters.ts';
import {
  remoteListeningKey, remoteListeningMetaKey, supabaseAudioStorageFromEnv,
  UNCONFIGURED_AUDIO_STORAGE_SNAPSHOT,
  type RemoteAudioObjectStore,
} from './supabaseAudioStorage.ts';
import {
  LISTENING_DEGRADED_RESCUE_DELAY_MS,
  LISTENING_SECTION_DEFAULT_CONCURRENCY,
  LISTENING_SEGMENT_DEFAULT_CONCURRENCY,
  effectivePrewarmBudget,
  isDegradedProvider,
  shouldRunDegradedRescue,
} from './edgeVoicePolicy.ts';

/** One segment synthesis bound: a hung provider call must not hold
 *  the whole section (and every Play joined to it) indefinitely. */
export const SEGMENT_SYNTH_TIMEOUT_MS = 20_000;
/** How long a Play GET waits for on-demand generation before the
 *  honest 503 that triggers labelled client fallback. Generation
 *  itself continues in the background and caches for the next Play. */
export const SECTION_GENERATION_WAIT_MS = 60_000;
/** Backoff between segment recovery attempts: immediate retries
 *  hammer a rate-limited Edge (22 rate_limited failures live) and
 *  burn the attempt budget before the limit window clears. */
export const SEGMENT_RETRY_BACKOFF_MS = [300, 700, 1_200] as const;
// Clean-retry spacing only: the degraded rescue itself is gated to
// a later pass after the 45s cooldown (shouldRunDegradedRescue),
// so these backoffs never publish degraded inside a 429 window.

export interface SegmentSynthResult { buffer: Buffer; providerUsed: string; actualVoiceId: string }
export type SegmentSynthesizer = (
  text: string, speakerId: string, gender: 'male' | 'female', deliveryProfile: string,
  opts?: {
    forceProvider?: 'edge-neural';
    priority?: 'ondemand' | 'prewarm';
    /** False on every clean attempt; true only for the delayed
     *  degraded rescue on a later generation pass. */
    allowDegraded?: boolean;
  },
) => Promise<SegmentSynthResult | null>;

/** Same-gender substitute speakers, best first, when a segment's own
 *  voice keeps failing (e.g. en-GB-LibbyNeural unsupported_voice live):
 *  the section keeps a distinct studio voice for that speaker instead
 *  of failing whole. Candidates already speaking in the section are
 *  skipped so two speakers never collapse into one persona. Pure. */
export const LISTENING_SUBSTITUTE_SPEAKERS: Record<'male' | 'female', string[]> = {
  female: ['speaker_05', 'speaker_16', 'speaker_10', 'speaker_07', 'speaker_12', 'speaker_14'],
  male: ['speaker_04', 'speaker_01', 'speaker_09', 'speaker_06', 'speaker_11', 'speaker_13'],
};
export function chooseSubstituteSpeaker(
  speakerId: string, gender: 'male' | 'female', speakersInSection: Iterable<string>,
): string | null {
  const used = new Set(speakersInSection);
  return LISTENING_SUBSTITUTE_SPEAKERS[gender]
    .find((id) => id !== speakerId && !used.has(id)) || null;
}
export type DialogueStitcher = (
  turns: Array<{ buffer: Buffer; pauseAfterMs?: number }>,
  priority?: 'ondemand' | 'prewarm',
) => Promise<Buffer>;

export interface SectionAudioMeta {
  planHash: string; audioSha256: string; bytes: number; providers: string[];
  voices: string[]; generatedAt: string; segmentCount: number;
}

/** Default prewarm cap when LISTENING_AUDIO_PREWARM_BUDGET is unset/invalid. */
export const DEFAULT_PREWARM_BUDGET_SEGMENTS_PER_DAY = 100;

export type CacheDirSource =
  | 'LISTENING_AUDIO_CACHE_DIR' | 'AUDIO_CACHE_DIR' | 'DATA_DIR'
  | 'RENDER_DISK_PATH' | 'fallback';

/**
 * Resolve the listening-audio cache directory. Pure: env is injected.
 * Precedence: LISTENING_AUDIO_CACHE_DIR > sibling of AUDIO_CACHE_DIR
 * (same persistent mount as the general audio cache) >
 * $DATA_DIR/listening-library > $RENDER_DISK_PATH/listening-library >
 * the caller's fallback (server.ts passes .audio_cache/listening-library).
 * Every persistent-root env the rest of the server honours (db.ts,
 * resolveAudioCacheDir) must work here too: setting only
 * RENDER_DISK_PATH=/var/data previously left the listening library on
 * ephemeral disk while preview clips persisted — the exact split that
 * made sections re-synthesize after every deploy. Blank values unset.
 */
export function resolveListeningCacheDir(
  env: Record<string, string | undefined>, fallbackDir: string,
): { dir: string; source: CacheDirSource } {
  const explicit = env.LISTENING_AUDIO_CACHE_DIR?.trim();
  if (explicit) return { dir: path.resolve(explicit), source: 'LISTENING_AUDIO_CACHE_DIR' };
  const audioCache = env.AUDIO_CACHE_DIR?.trim();
  if (audioCache) {
    return {
      dir: path.join(path.dirname(path.resolve(audioCache)), 'listening-library'),
      source: 'AUDIO_CACHE_DIR',
    };
  }
  const dataDir = env.DATA_DIR?.trim();
  if (dataDir) return { dir: path.join(path.resolve(dataDir), 'listening-library'), source: 'DATA_DIR' };
  const renderDisk = env.RENDER_DISK_PATH?.trim();
  if (renderDisk) {
    return { dir: path.join(path.resolve(renderDisk), 'listening-library'), source: 'RENDER_DISK_PATH' };
  }
  return { dir: fallbackDir, source: 'fallback' };
}

/**
 * Create `dir` and prove it is writable with a probe file. mkdir on an
 * existing read-only mount succeeds, so existence alone used to pass
 * startup and every later cache write failed (or threw) at Play time.
 * Returns true only when a file can really be written there.
 */
export function ensureWritableDir(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.write-probe-${process.pid}`);
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return true;
  } catch { return false; }
}

export type AudioCacheDirSource =
  | 'AUDIO_CACHE_DIR' | 'LISTENING_AUDIO_CACHE_DIR' | 'DATA_DIR'
  | 'RENDER_DISK_PATH' | 'fallback';

/**
 * Resolve the GENERAL audio cache dir (canonical TTS cache, preview /
 * voice-sample clips, stitch temp). Pure: env + cwd injected.
 * Previously this was hardcoded to cwd/.audio_cache, so even with a
 * persistent LISTENING_AUDIO_CACHE_DIR mounted, every preview/sample
 * clip and canonical TTS file still vanished on deploy and first
 * Play Sample re-synthesized. Precedence: AUDIO_CACHE_DIR >
 * sibling of LISTENING_AUDIO_CACHE_DIR (same persistent mount) >
 * $DATA_DIR/audio-cache > $RENDER_DISK_PATH/audio-cache > fallback.
 */
export function resolveAudioCacheDir(
  env: Record<string, string | undefined>, cwd: string,
): { dir: string; source: AudioCacheDirSource } {
  const explicit = env.AUDIO_CACHE_DIR?.trim();
  if (explicit) return { dir: path.resolve(explicit), source: 'AUDIO_CACHE_DIR' };
  const listening = env.LISTENING_AUDIO_CACHE_DIR?.trim();
  if (listening) {
    return {
      dir: path.join(path.dirname(path.resolve(listening)), 'audio-cache'),
      source: 'LISTENING_AUDIO_CACHE_DIR',
    };
  }
  const dataDir = env.DATA_DIR?.trim();
  if (dataDir) return { dir: path.join(path.resolve(dataDir), 'audio-cache'), source: 'DATA_DIR' };
  const renderDisk = env.RENDER_DISK_PATH?.trim();
  if (renderDisk) {
    return { dir: path.join(path.resolve(renderDisk), 'audio-cache'), source: 'RENDER_DISK_PATH' };
  }
  return { dir: path.join(cwd, '.audio_cache'), source: 'fallback' };
}

/** A section served (partly) by the formant-degraded fallback: ready
 *  for Play, but never the final quality — prewarm upgrades it. */
export function isDegradedSectionMeta(meta: { providers: string[] } | null | undefined): boolean {
  return Boolean(meta?.providers?.includes('translate-tts-fallback'));
}
/** How long a degraded section may serve before prewarm re-generates
 *  it hoping Edge/Gemini recovered. Play keeps serving the degraded
 *  file meanwhile; a failed upgrade never deletes it. */
export const DEGRADED_SECTION_UPGRADE_AFTER_MS = 30 * 60 * 1000;
export function sectionNeedsUpgrade(
  meta: SectionAudioMeta | null | undefined, nowMs: number,
  afterMs: number = DEGRADED_SECTION_UPGRADE_AFTER_MS,
): boolean {
  if (!isDegradedSectionMeta(meta)) return false;
  const generated = Date.parse(meta!.generatedAt);
  return !Number.isFinite(generated) || nowMs - generated >= afterMs;
}

/**
 * Parse LISTENING_AUDIO_PREWARM_BUDGET (segments per UTC day). Pure.
 * Unset/invalid/negative -> default cap; "0" disables prewarm synthesis;
 * "unlimited"/"none"/"inf" -> Infinity (owner opt-out, e.g. paid quota).
 */
export function parsePrewarmBudget(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_PREWARM_BUDGET_SEGMENTS_PER_DAY;
  const v = raw.trim().toLowerCase();
  if (!v) return DEFAULT_PREWARM_BUDGET_SEGMENTS_PER_DAY;
  if (v === 'unlimited' || v === 'none' || v === 'inf' || v === 'infinity') return Infinity;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_PREWARM_BUDGET_SEGMENTS_PER_DAY;
  return Math.floor(n);
}

/** UTC day key for the daily prewarm budget. Pure. */
export function budgetDayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Decide whether one section fits today's remaining prewarm budget. Pure.
 * Admission is whole-section on the MISSING segment count (cached
 * segments are free) or skipped whole — never partially admitted for
 * prewarm; charging afterwards is progress-based (planPrewarmCharge).
 * One exception guarantees progress:
 * a section larger than the whole daily budget (largest is 32 segments)
 * may exceed the budget on a fresh day (nothing charged yet), otherwise
 * a small budget would skip it forever.
 */
export function planPrewarmBudget(
  usedToday: number, budget: number, segmentCount: number,
): { allowed: boolean; remainingBefore: number; remainingAfter: number } {
  const remainingBefore = budget === Infinity ? Infinity : Math.max(0, budget - usedToday);
  const allowed = segmentCount <= remainingBefore
    || (budget > 0 && usedToday === 0 && segmentCount > budget);
  return {
    allowed, remainingBefore,
    remainingAfter: allowed && remainingBefore !== Infinity
      ? Math.max(0, remainingBefore - segmentCount) : remainingBefore,
  };
}

/**
 * What one prewarm generation actually charges the daily budget.
 * Pure. Audit 6.9 live state was budget 97/100 with 1/24 sections
 * ready: the old rule charged a section's FULL segment count up
 * front, so every failed pass (Edge 429 window), every resume from
 * cached segments, and every degraded publish + later upgrade
 * re-charged segments that were never (re)synthesized on a scarce
 * provider, exhausting the day before clean sections could land.
 * Now the budget — whose job is protecting scarce Gemini/Edge
 * synthesis — charges only:
 * - newly synthesized CLEAN segments (degraded Translate rescue is
 *   not scarce-provider work, so a degraded publish leaves budget
 *   for its own clean upgrade; degraded != readyClean anywhere), and
 * - a 1-segment toll when a generation fails, so a zero-progress
 *   section cannot retry for free all day (the background loop's
 *   escalating backoff is the other bound).
 * Reused cached segments are free. Admission still uses
 * planPrewarmBudget on the MISSING segment count, so a pass never
 * starts a section it could not afford to finish clean.
 */
export function planPrewarmCharge(input: {
  newlySynthesizedCleanSegments: number;
  failedSegments: number;
  missingSegments: number;
}): number {
  const clean = Math.max(0, Math.floor(input.newlySynthesizedCleanSegments) || 0);
  const toll = input.failedSegments > 0 ? 1 : 0;
  return Math.min(Math.max(0, input.missingSegments), clean + toll);
}

/**
 * Cold-cache prewarm priority. Pure. Plans arrive set-by-set, so a
 * budget-capped boot prewarm used to warm Set 1 Sections 1-4 and leave
 * every other set completely cold. Learners start at Section 1, so
 * warm breadth-first: every set's Section 1, then Section 2, ...;
 * smaller sections first within a tier so a tight budget readies the
 * most sections. Stable for equal keys.
 */
export function prewarmTier(plan: { section: number; setId: string }): number {
  const setNumber = Number(/(\d+)\s*$/.exec(plan.setId)?.[1] || 0);
  // Sets 16-18 are the current papers learners open first (audit 6.6
  // first-Play failures were exactly there): their Section 1 warms
  // before every other section, then all Section 1s, then 2/3/4.
  if (plan.section === 1 && setNumber >= 16) return 0;
  return plan.section;
}
export function orderPrewarmPlans<T extends { section: number; segments: unknown[]; setId: string }>(
  plans: readonly T[]
): T[] {
  return plans
    .map((plan, index) => ({ plan, index }))
    .sort((a, b) =>
      prewarmTier(a.plan) - prewarmTier(b.plan) ||
      a.plan.segments.length - b.plan.segments.length ||
      a.index - b.index
    )
    .map(({ plan }) => plan);
}

/** Stop a prewarm run after this many consecutive section failures:
 *  the provider is down, and charging the daily budget section after
 *  section only burns quota that a later (recovered) prewarm needs. */
export const PREWARM_MAX_CONSECUTIVE_FAILURES = 2;

/**
 * Detect the ffmpeg the stitcher will actually use, in the same
 * resolution order as server.ts resolveFfmpegBinary: FFMPEG_PATH env,
 * then the bundled ffmpeg-static binary (Render's native Node runtime
 * has no system ffmpeg), then PATH 'ffmpeg' (Docker/local). The old
 * PATH-only probe logged ffmpeg=MISSING on Render even when the
 * bundled binary was stitching fine — a false alarm in the exact log
 * line the owner is told to trust. Without any ffmpeg the stitch
 * falls back to unmastered segment concat. Returns the version line
 * or null. Runner + candidates are injectable for tests.
 */
export function ffmpegCandidates(
  env: Record<string, string | undefined> = process.env,
): string[] {
  const candidates: string[] = [];
  const fromEnv = env.FFMPEG_PATH?.trim();
  if (fromEnv) candidates.push(fromEnv);
  try {
    const bundled = createRequire(import.meta.url)('ffmpeg-static') as unknown;
    if (typeof bundled === 'string' && bundled && fs.existsSync(bundled)) {
      candidates.push(bundled);
    }
  } catch { /* optional at runtime; PATH candidate still applies */ }
  candidates.push('ffmpeg');
  return [...new Set(candidates)];
}
export function detectFfmpegVersion(
  run: (cmd: string, args: string[]) => { status: number | null; stdout?: string; stderr?: string } =
    (cmd, args) => {
      const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 3000 });
      return { status: r.status, stdout: r.stdout, stderr: r.stderr };
    },
  candidates: string[] = ffmpegCandidates(),
): string | null {
  for (const candidate of candidates) {
    try {
      const r = run(candidate, ['-version']);
      if (r.status !== 0) continue;
      const first = `${r.stdout || ''}\n${r.stderr || ''}`.split('\n').find((l) => l.trim());
      return first ? first.trim() : 'ffmpeg (version unknown)';
    } catch { /* try the next candidate */ }
  }
  return null;
}

/**
 * Parse a single-range `Range: bytes=...` header for media seeking.
 * Without 206 responses Android Chrome cannot seek beyond the buffered
 * region of the section MP3 (it re-requests with Range and a plain 200
 * full-body reply makes the seek snap back / restart). Returns null
 * for no/invalid/multi range (serve full body), 'unsatisfiable' for a
 * well-formed range outside the file (416). Pure.
 */
export function parseByteRangeHeader(
  header: string | undefined | null, totalBytes: number,
): { start: number; end: number } | 'unsatisfiable' | null {
  if (!header || totalBytes <= 0) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    const suffix = Number(m[2]);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    return { start: Math.max(0, totalBytes - suffix), end: totalBytes - 1 };
  }
  const start = Number(m[1]);
  if (!Number.isFinite(start) || start >= totalBytes) return 'unsatisfiable';
  const end = m[2] === '' ? totalBytes - 1 : Math.min(totalBytes - 1, Number(m[2]));
  if (!Number.isFinite(end) || end < start) return 'unsatisfiable';
  return { start, end };
}

export interface ListeningAudioLibraryOptions {
  env?: Record<string, string | undefined>;
  /** Startup/prewarm log sink; defaults to console. */
  log?: (message: string) => void;
  /** Override ffmpeg detection (tests); undefined = detect for real. */
  ffmpegVersion?: string | null;
  /** Clock override for the budget day (tests). */
  now?: () => Date;
  /** Segments synthesized in parallel inside one section (default/max 2). */
  segmentConcurrency?: number;
  /** Sections generating at once; on-demand Play jumps queued prewarm. */
  sectionConcurrency?: number;
  /**
   * Provider hint evaluated once per section: when Gemini is known
   * unavailable (quota backoff) the whole section is synthesized on
   * Edge from the first segment, so it can never come out
   * mixed-provider (which used to discard the finished section).
   */
  providerHint?: () => 'edge-neural' | undefined;
  /** Test overrides for the segment / generation-wait bounds. */
  segmentTimeoutMs?: number;
  generationWaitMs?: number;
  /** Sleep override (tests): segment retry + background prewarm pacing. */
  sleep?: (ms: number) => Promise<void>;
  /** Remote object store (Supabase Storage). Undefined = build from
   *  env; null = local-disk only (tests / owner opt-out). */
  remoteStore?: RemoteAudioObjectStore | null;
}

interface BudgetState { date: string; segmentsUsed: number }

export interface PrewarmResult {
  /** Playable sections (clean + degraded). Never read alone: pair
   *  with readyClean/degraded so degraded is not counted as studio. */
  ready: number; failed: number; skipped: number; total: number;
  /** Playable at studio/Edge quality (ready - degraded). */
  readyClean: number;
  /** Ready-but-formant-degraded sections awaiting a quality upgrade. */
  degraded: number;
  budgetUsedToday: number; budgetRemainingToday: number;
  stoppedEarly: boolean;
}

/** Truthful section counts: `ready`/`playable` include degraded
 *  (Play starts from file), `readyClean` excludes it. Health/UI must
 *  show readyClean and degraded separately, never ready alone. */
export interface ListeningReadinessCounts {
  ready: number; playable: number; readyClean: number;
  degraded: number; total: number; pending: number;
}
export function readinessFromCounts(
  playable: number, degraded: number, total: number,
): ListeningReadinessCounts {
  return {
    ready: playable, playable, readyClean: Math.max(0, playable - degraded),
    degraded, total, pending: Math.max(0, total - playable),
  };
}

export class ListeningAudioLibrary {
  private plans: ListeningSectionPlan[];
  private inflight = new Map<string, Promise<SectionAudioMeta | null>>();
  // Bounded section parallelism with reserved on-demand capacity
  // (audit 6.4): background prewarm may hold at most sectionConcurrency
  // sections, and a learner pressing Play is always admitted into one
  // reserved overflow slot instead of queueing behind whole prewarm
  // sections. Provider-stream admission (audioScheduling.ts) still
  // bounds real synthesis concurrency and pauses prewarm admission
  // while interactive work is active, so the overflow section cannot
  // starve previews/partners. Waiters are bounded by construction:
  // generate() dedupes by plan, so at most one waiter per section.
  private activeSectionsByPriority = { ondemand: 0, prewarm: 0 };
  private sectionWaiters: Array<{ key: string; priority: 'ondemand' | 'prewarm'; resolve: (p: 'ondemand' | 'prewarm') => void }> = [];
  private readonly segmentConcurrency: number;
  private readonly sectionConcurrency: number;
  private readonly providerHint?: () => 'edge-neural' | undefined;
  private readonly segmentTimeoutMs: number;
  private readonly generationWaitMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private prewarmPass: Promise<PrewarmResult> | null = null;
  private backgroundPrewarm: {
    running: boolean; passes: number; lastResult: PrewarmResult | null;
    nextRetryMs: number | null; nextRetryAt: string | null; lastPassAt: string | null;
  } = { running: false, passes: 0, lastResult: null, nextRetryMs: null, nextRetryAt: null, lastPassAt: null };
  private readinessCache: { at: number; value: ListeningReadinessCounts } | null = null;
  // Per-section clean-failure history gating the degraded rescue:
  // a section may only publish degraded on a LATER pass, at least
  // LISTENING_DEGRADED_RESCUE_DELAY_MS after its first clean failure.
  private generationHistory = new Map<string, { passes: number; firstFailureAtMs: number | null }>();
  // Scarce-provider work done by the most recent generation per plan,
  // so prewarm charges progress (planPrewarmCharge), not section size.
  private lastGenerationStats = new Map<string, {
    newlySynthesizedCleanSegments: number; failedSegments: number;
  }>();
  private lastRecoveryUpgradeAtMs = 0;
  private recoveryUpgradePass: Promise<void> | null = null;
  // Whole-section buffers in RAM (LRU, byte-capped): a cached section
  // must start in <2s, and range requests must not re-read the whole
  // MP3 from disk per chunk.
  private audioMemoryCache = new Map<string, { buffer: Buffer; meta: SectionAudioMeta }>();
  private audioMemoryBytes = 0;
  private readonly remoteStore: RemoteAudioObjectStore | null;
  private remoteMetaCache = new Map<string, { at: number; meta: SectionAudioMeta | null }>();
  readonly cacheDir: string;
  readonly cacheDirSource: CacheDirSource;
  readonly prewarmBudget: number;
  private log: (message: string) => void;
  private now: () => Date;

  constructor(
    fallbackCacheDir: string,
    private synthesize: SegmentSynthesizer,
    private stitch: DialogueStitcher,
    plans = buildListeningAudioPlans(MOCK_EXAM_SETS as any),
    options: ListeningAudioLibraryOptions = {},
  ) {
    this.plans = plans;
    // Hard caps (mobile-voice verdict): parallel segment/section
    // fan-out was rate-limiting the shared Edge egress. Env/options
    // may lower these, never raise them past the safe ceiling.
    this.segmentConcurrency = Math.max(1, Math.min(
      LISTENING_SEGMENT_DEFAULT_CONCURRENCY,
      options.segmentConcurrency || LISTENING_SEGMENT_DEFAULT_CONCURRENCY));
    this.sectionConcurrency = Math.max(1, Math.min(
      LISTENING_SECTION_DEFAULT_CONCURRENCY,
      options.sectionConcurrency || LISTENING_SECTION_DEFAULT_CONCURRENCY));
    this.providerHint = options.providerHint;
    this.segmentTimeoutMs = options.segmentTimeoutMs || SEGMENT_SYNTH_TIMEOUT_MS;
    this.generationWaitMs = options.generationWaitMs || SECTION_GENERATION_WAIT_MS;
    this.sleep = options.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.log = options.log || ((m) => console.info(m));
    this.now = options.now || (() => new Date());
    const env = options.env || process.env;
    this.prewarmBudget = parsePrewarmBudget(env.LISTENING_AUDIO_PREWARM_BUDGET);
    const resolved = resolveListeningCacheDir(env, fallbackCacheDir);
    let dir = resolved.dir; let source = resolved.source;
    if (!ensureWritableDir(dir)) {
      // A misconfigured persistent mount must not crash the server: fall
      // back to the ephemeral dir and say so loudly in the startup log.
      // Probe-write, not just mkdir: an existing read-only mount passes
      // mkdir and then fails every cache write at Play time.
      this.log(`[ListeningAudio] WARNING cache dir ${dir} (from ${source}) is not writable; ` +
        `falling back to ${fallbackCacheDir} (ephemeral)`);
      dir = fallbackCacheDir; source = 'fallback';
      ensureWritableDir(dir);
    }
    this.cacheDir = dir;
    this.cacheDirSource = source;
    this.remoteStore = options.remoteStore !== undefined
      ? options.remoteStore
      : supabaseAudioStorageFromEnv(env);
    const ffmpeg = options.ffmpegVersion !== undefined
      ? options.ffmpegVersion : detectFfmpegVersion();
    this.log(`[ListeningAudio] cacheDir=${this.cacheDir} source=${source} ` +
      `sections=${this.plans.length} segments=${this.plans.reduce((n, p) => n + p.segments.length, 0)} ` +
      `prewarmBudget=${this.prewarmBudget === Infinity ? 'unlimited' : `${this.prewarmBudget} segments/day`} ` +
      `remoteAudio=${this.remoteStore ? `supabase:${this.remoteStore.bucket}` : 'off (local disk only)'} ` +
      (ffmpeg
        ? `ffmpeg=available (${ffmpeg})`
        : 'ffmpeg=MISSING — no FFMPEG_PATH, bundled ffmpeg-static, or PATH ffmpeg worked; ' +
          'dialogue stitch will fall back to UNMASTERED segment concat ' +
          '(see docs/LISTENING-AUDIO-CACHE.md)'));
  }

  private fileFor(plan: ListeningSectionPlan) {
    return path.join(this.cacheDir, `listening_${plan.setId}_s${plan.section}_${plan.planHash}.mp3`);
  }
  private metaFor(plan: ListeningSectionPlan) { return `${this.fileFor(plan)}.meta.json`; }
  private budgetFile() { return path.join(this.cacheDir, '.prewarm-budget.json'); }
  // Per-segment disk cache: finished segments survive a section
  // failure / Play deadline / restart, so the next generation resumes
  // instead of re-synthesizing (and re-failing on) every segment.
  // Deleted once the mastered section publishes (the section file is
  // then the canonical copy on the same disk).
  private segmentDir(plan: ListeningSectionPlan) {
    return path.join(this.cacheDir, 'segments', plan.planHash);
  }
  private segmentKey(seg: ListeningSectionPlan['segments'][number]) {
    return crypto.createHash('sha256')
      .update(`${seg.speakerId}|${seg.gender}|${seg.deliveryProfile}|${seg.text}`)
      .digest('hex').slice(0, 16);
  }
  private async readCachedSegment(
    plan: ListeningSectionPlan, seg: ListeningSectionPlan['segments'][number],
  ): Promise<SegmentSynthResult | null> {
    try {
      const base = path.join(this.segmentDir(plan), `${seg.index}-${this.segmentKey(seg)}`);
      const [buffer, metaRaw] = await Promise.all([
        fs.promises.readFile(`${base}.mp3`), fs.promises.readFile(`${base}.json`, 'utf8'),
      ]);
      const meta = JSON.parse(metaRaw) as SegmentSynthResult & { buffer?: unknown };
      if (buffer.length < 256 || !meta.providerUsed || !meta.actualVoiceId) return null;
      return { buffer, providerUsed: meta.providerUsed, actualVoiceId: meta.actualVoiceId };
    } catch { return null; }
  }
  private async writeCachedSegment(
    plan: ListeningSectionPlan, seg: ListeningSectionPlan['segments'][number],
    result: SegmentSynthResult,
  ): Promise<void> {
    try {
      const dir = this.segmentDir(plan);
      await fs.promises.mkdir(dir, { recursive: true });
      const base = path.join(dir, `${seg.index}-${this.segmentKey(seg)}`);
      const tmp = `${base}.tmp-${process.pid}`;
      await fs.promises.writeFile(tmp, result.buffer);
      await fs.promises.rename(tmp, `${base}.mp3`);
      await fs.promises.writeFile(`${base}.json`, JSON.stringify({
        providerUsed: result.providerUsed, actualVoiceId: result.actualVoiceId,
      }));
    } catch { /* cache is best-effort; synthesis result still counts */ }
  }
  async cachedSegmentCount(plan: ListeningSectionPlan): Promise<number> {
    try {
      const names = await fs.promises.readdir(this.segmentDir(plan));
      return names.filter((n) => n.endsWith('.mp3')).length;
    } catch { return 0; }
  }
  /**
   * Cached segments the next generation would actually REUSE (same
   * rules as synthesizeSegmentWithRecovery: provider-family match,
   * degraded never reused on a clean/upgrade pass). Prewarm admission
   * and charging are based on the missing remainder, so resuming a
   * nearly-finished section is cheap instead of re-charging the
   * whole section against the daily budget.
   */
  async reusableCachedSegmentCount(
    plan: ListeningSectionPlan,
    opts: { forceEdge?: boolean } = {},
  ): Promise<number> {
    const forceEdge = opts.forceEdge ?? this.providerHint?.() === 'edge-neural';
    let reusable = 0;
    await mapWithConcurrency(plan.segments, 8, async (seg) => {
      const cached = await this.readCachedSegment(plan, seg);
      if (cached && (!forceEdge || cached.providerUsed === 'edge-neural')
        && !isDegradedProvider(cached.providerUsed)) reusable += 1;
    });
    return reusable;
  }
  /** Charge the daily prewarm budget for one finished generation:
   *  newly synthesized clean segments + failure toll, never the
   *  full section size (planPrewarmCharge). Returns segments charged. */
  private chargeForGeneration(plan: ListeningSectionPlan, missingSegments: number): number {
    if (!Number.isFinite(this.prewarmBudget)) return 0;
    const stats = this.lastGenerationStats.get(plan.planHash);
    const charge = planPrewarmCharge({
      newlySynthesizedCleanSegments: stats?.newlySynthesizedCleanSegments ?? 0,
      failedSegments: stats?.failedSegments ?? 0,
      missingSegments,
    });
    if (charge > 0) this.chargeBudget(charge);
    return charge;
  }
  private async clearSegmentCache(plan: ListeningSectionPlan): Promise<void> {
    try {
      await fs.promises.rm(this.segmentDir(plan), { recursive: true, force: true });
    } catch { /* best effort */ }
  }

  /** Today's charged prewarm segments; persisted beside the cache so a
   *  restart on a persistent disk does not reset (and re-spend) the cap.
   *  On ephemeral disk the counter resets together with the cache. */
  private readBudgetState(): BudgetState {
    const today = budgetDayKey(this.now());
    try {
      const parsed = JSON.parse(fs.readFileSync(this.budgetFile(), 'utf8')) as BudgetState;
      if (parsed.date === today && Number.isFinite(parsed.segmentsUsed) && parsed.segmentsUsed >= 0) {
        return parsed;
      }
    } catch { /* missing/corrupt/stale -> fresh day */ }
    return { date: today, segmentsUsed: 0 };
  }
  private chargeBudget(segments: number): BudgetState {
    const state = this.readBudgetState();
    state.segmentsUsed += segments;
    try { fs.writeFileSync(this.budgetFile(), JSON.stringify(state)); } catch { /* best effort */ }
    return state;
  }
  prewarmBudgetStatus(): { date: string; budget: number; usedToday: number; remainingToday: number } {
    const state = this.readBudgetState();
    return {
      date: state.date, budget: this.prewarmBudget, usedToday: state.segmentsUsed,
      remainingToday: this.prewarmBudget === Infinity
        ? Infinity : Math.max(0, this.prewarmBudget - state.segmentsUsed),
    };
  }

  find(setId: string, section: number) {
    return this.plans.find((p) => p.setId === setId && p.section === section) || null;
  }
  async readyMeta(plan: ListeningSectionPlan): Promise<SectionAudioMeta | null> {
    try {
      const [metaRaw, stat] = await Promise.all([
        fs.promises.readFile(this.metaFor(plan), 'utf8'), fs.promises.stat(this.fileFor(plan)),
      ]);
      const meta = JSON.parse(metaRaw) as SectionAudioMeta;
      return meta.planHash === plan.planHash && stat.size > 4096 ? meta : null;
    } catch { return null; }
  }
  /**
   * Remote (Supabase Storage) meta for one section, TTL-cached so
   * health/manifest probes do not GET 24 metas per call. Only clean
   * sections are ever uploaded, and a degraded remote meta (planted
   * or legacy) is refused here so it can never count as readyClean.
   */
  async remoteMeta(plan: ListeningSectionPlan): Promise<SectionAudioMeta | null> {
    if (!this.remoteStore) return null;
    const cached = this.remoteMetaCache.get(plan.planHash);
    const nowMs = this.now().getTime();
    if (cached && nowMs - cached.at < (cached.meta ? 60_000 : 30_000)) return cached.meta;
    let meta: SectionAudioMeta | null = null;
    const raw = await this.remoteStore.get(
      remoteListeningMetaKey(plan.setId, plan.section, plan.planHash));
    if (raw) {
      try {
        const parsed = JSON.parse(raw.toString('utf8')) as SectionAudioMeta;
        if (parsed.planHash === plan.planHash && parsed.bytes > 4096
          && !isDegradedSectionMeta(parsed)) meta = parsed;
      } catch { meta = null; }
    }
    this.remoteMetaCache.set(plan.planHash, { at: nowMs, meta });
    return meta;
  }
  /** Local meta, else remote meta: a section persisted in Supabase
   *  Storage is ready even when this instance's disk is cold. */
  async metaForPlan(plan: ListeningSectionPlan): Promise<SectionAudioMeta | null> {
    return (await this.readyMeta(plan)) || (await this.remoteMeta(plan));
  }
  /** Download a remote section into the local cache (read-through).
   *  Returns the meta only when the bytes really landed locally. */
  private async hydrateRemote(plan: ListeningSectionPlan): Promise<SectionAudioMeta | null> {
    if (!this.remoteStore) return null;
    const meta = await this.remoteMeta(plan);
    if (!meta) return null;
    const buffer = await this.remoteStore.get(
      remoteListeningKey(plan.setId, plan.section, plan.planHash));
    if (!buffer || buffer.length <= 4096) return null;
    try {
      const tmp = `${this.fileFor(plan)}.tmp-${process.pid}`;
      await fs.promises.writeFile(tmp, buffer);
      await fs.promises.rename(tmp, this.fileFor(plan));
      await fs.promises.writeFile(this.metaFor(plan), JSON.stringify(meta, null, 2));
    } catch { return null; }
    this.readinessCache = null;
    this.rememberAudio(plan, buffer, meta);
    this.log(`[ListeningAudio] ${plan.setId} section ${plan.section}: ` +
      'served from Supabase Storage cache (no synthesis)');
    return meta;
  }
  /** Persist a freshly mastered CLEAN section remotely. Degraded
   *  sections never upload: storage must not become a degraded
   *  archive that outlives the upgrade path. Best-effort. */
  private async uploadRemote(plan: ListeningSectionPlan, buffer: Buffer, meta: SectionAudioMeta): Promise<void> {
    if (!this.remoteStore || isDegradedSectionMeta(meta)) return;
    const [mp3Ok, metaOk] = await Promise.all([
      this.remoteStore.put(
        remoteListeningKey(plan.setId, plan.section, plan.planHash), buffer, 'audio/mpeg'),
      this.remoteStore.put(
        remoteListeningMetaKey(plan.setId, plan.section, plan.planHash),
        Buffer.from(JSON.stringify(meta)), 'application/json'),
    ]);
    if (mp3Ok && metaOk) {
      this.remoteMetaCache.set(plan.planHash, { at: this.now().getTime(), meta });
      this.log(`[ListeningAudio] ${plan.setId} section ${plan.section}: ` +
        'persisted to Supabase Storage (survives redeploys)');
    }
  }
  /** Storage diagnostics + remote readyClean count for health.
   *  Counts only; no keys, no object names. */
  async audioStorageSnapshot() {
    if (!this.remoteStore) {
      return { ...UNCONFIGURED_AUDIO_STORAGE_SNAPSHOT, remoteReadyClean: 0, remoteTotal: this.plans.length };
    }
    let remoteReadyClean = 0;
    await mapWithConcurrency(this.plans, 8, async (plan) => {
      if (await this.remoteMeta(plan)) remoteReadyClean += 1;
    });
    return {
      ...this.remoteStore.snapshot(),
      remoteReadyClean,
      remoteTotal: this.plans.length,
    };
  }
  async manifest(): Promise<ListeningAudioManifest & {
    ready: number; playable: number; readyClean: number; pending: number;
    prewarmBudget: ReturnType<ListeningAudioLibrary['prewarmBudgetStatus']>;
    degraded: number;
  }> {
    const ready = new Set<string>();
    const degradedHashes = new Set<string>();
    await mapWithConcurrency(this.plans, 8, async (plan) => {
      const meta = await this.metaForPlan(plan);
      if (meta) {
        ready.add(plan.planHash);
        if (isDegradedSectionMeta(meta)) degradedHashes.add(plan.planHash);
      }
    });
    const counts = readinessFromCounts(ready.size, degradedHashes.size, this.plans.length);
    return {
      ...buildListeningAudioManifest(this.plans, ready, degradedHashes),
      ready: counts.ready,
      playable: counts.playable,
      readyClean: counts.readyClean,
      degraded: counts.degraded,
      pending: counts.pending,
      prewarmBudget: this.prewarmBudgetStatus(),
    };
  }
  /** True while this section is being generated (preflight status). */
  isGenerating(plan: ListeningSectionPlan): boolean {
    return this.inflight.has(plan.planHash);
  }
  /** Preflight for one section: ready (cached, starts immediately),
   *  generating, or pending — without triggering synthesis. */
  async sectionStatus(plan: ListeningSectionPlan): Promise<{
    ready: boolean; readyClean: boolean; degraded: boolean;
    quality: 'studio' | 'degraded-fallback' | 'pending';
    upgradeDue: boolean;
    generating: boolean; providers: string[]; segmentCount: number;
    cachedSegments: number; generationWaitMs: number;
  }> {
    const meta = this.audioMemoryCache.get(plan.planHash)?.meta || (await this.metaForPlan(plan));
    const degraded = isDegradedSectionMeta(meta);
    const upgradeDue = sectionNeedsUpgrade(meta, this.now().getTime());
    // Auto-upgrade on access, not only in the background prewarm loop
    // (which an operator can disable): a stale degraded section that a
    // learner actually opens re-generates at prewarm priority while
    // Play keeps serving the degraded file. Deduped by generate().
    if (upgradeDue && !this.isGenerating(plan)) {
      void this.generate(plan, 'prewarm', { forceUpgrade: true }).catch((): null => null);
    }
    return {
      ready: Boolean(meta),
      readyClean: Boolean(meta) && !degraded,
      degraded,
      quality: !meta ? 'pending' : degraded ? 'degraded-fallback' : 'studio',
      upgradeDue,
      generating: this.isGenerating(plan),
      providers: meta?.providers || [],
      segmentCount: plan.segments.length,
      // Partial progress is real and resumable: segments already
      // synthesized (and disk-cached) for this plan, ready or not.
      cachedSegments: meta ? plan.segments.length : await this.cachedSegmentCount(plan),
      generationWaitMs: this.generationWaitMs,
    };
  }
  private rememberAudio(plan: ListeningSectionPlan, buffer: Buffer, meta: SectionAudioMeta) {
    const prev = this.audioMemoryCache.get(plan.planHash);
    if (prev) this.audioMemoryBytes -= prev.buffer.length;
    this.audioMemoryCache.delete(plan.planHash);
    this.audioMemoryCache.set(plan.planHash, { buffer, meta });
    this.audioMemoryBytes += buffer.length;
    // LRU eviction: ~6 sections / 96MB, whichever bites first.
    while (this.audioMemoryCache.size > 6 || this.audioMemoryBytes > 96 * 1024 * 1024) {
      const oldest = this.audioMemoryCache.keys().next().value as string;
      if (oldest === plan.planHash) break;
      this.audioMemoryBytes -= this.audioMemoryCache.get(oldest)!.buffer.length;
      this.audioMemoryCache.delete(oldest);
    }
  }
  private sectionSlotLimit(priority: 'ondemand' | 'prewarm'): number {
    // Prewarm: the configured parallelism. On-demand Play: that plus
    // one reserved overflow slot prewarm can never take.
    return priority === 'ondemand'
      ? this.sectionConcurrency + 1
      : this.sectionConcurrency;
  }
  private totalActiveSections(): number {
    return this.activeSectionsByPriority.ondemand
      + this.activeSectionsByPriority.prewarm;
  }
  private pumpSectionWaiters(): void {
    for (;;) {
      // On-demand Play always jumps queued prewarm work, and a queued
      // prewarm section is only promoted while total sections stay
      // within the prewarm limit (never into the reserved slot).
      const idx = this.sectionWaiters.findIndex((w) =>
        this.totalActiveSections() < this.sectionSlotLimit(w.priority)
        && (w.priority === 'ondemand'
          || this.totalActiveSections() < this.sectionConcurrency));
      const ondemandIdx = this.sectionWaiters.findIndex((w) => w.priority === 'ondemand');
      const chosen = ondemandIdx >= 0
        && this.totalActiveSections() < this.sectionSlotLimit('ondemand')
        ? ondemandIdx : idx;
      if (chosen < 0) return;
      const [next] = this.sectionWaiters.splice(chosen, 1);
      this.activeSectionsByPriority[next.priority] += 1;
      next.resolve(next.priority);
    }
  }
  private acquireSectionSlot(
    priority: 'ondemand' | 'prewarm', key: string,
  ): Promise<'ondemand' | 'prewarm'> {
    return new Promise<'ondemand' | 'prewarm'>((resolve) => {
      this.sectionWaiters.push({ key, priority, resolve });
      this.pumpSectionWaiters();
    });
  }
  private releaseSectionSlot(priority: 'ondemand' | 'prewarm') {
    this.activeSectionsByPriority[priority] = Math.max(
      0, this.activeSectionsByPriority[priority] - 1);
    this.pumpSectionWaiters();
  }
  /** Section-slot occupancy for health/tests. */
  sectionSlotSnapshot() {
    return {
      sectionConcurrency: this.sectionConcurrency,
      active: { ...this.activeSectionsByPriority },
      queued: {
        ondemand: this.sectionWaiters.filter((w) => w.priority === 'ondemand').length,
        prewarm: this.sectionWaiters.filter((w) => w.priority === 'prewarm').length,
      },
    };
  }
  /** Generate (or return cached) mastered MP3 for one section. Deduped.
   *  On-demand generation is deliberately NOT prewarm-budget-capped. */
  generate(
    plan: ListeningSectionPlan,
    priority: 'ondemand' | 'prewarm' = 'ondemand',
    opts: { forceUpgrade?: boolean } = {},
  ): Promise<SectionAudioMeta | null> {
    const key = plan.planHash;
    if (this.inflight.has(key) && priority === 'ondemand') {
      // A learner pressed Play on a section still QUEUED as prewarm:
      // promote its waiter instead of leaving Play behind boot work
      // just because prewarm asked first (dedupe returned its promise).
      const queued = this.sectionWaiters.find((w) => w.key === key);
      if (queued && queued.priority !== 'ondemand') {
        queued.priority = 'ondemand';
        this.pumpSectionWaiters();
      }
    }
    if (!this.inflight.has(key)) {
      const run = (async (): Promise<SectionAudioMeta | null> => {
        // Admission priority may have been promoted to on-demand
        // while queued (learner pressed Play on a prewarm section).
        const admittedPriority = await this.acquireSectionSlot(priority, key);
        try {
          return await this.generateNow(plan, admittedPriority, opts.forceUpgrade);
        } finally {
          this.releaseSectionSlot(admittedPriority);
        }
      })();
      this.inflight.set(key, run.finally(() => this.inflight.delete(key)));
    }
    return this.inflight.get(key)!;
  }
  /** One segment, with recovery: cached segment first, then the
   *  segment's own voice, a plain retry (transient provider error),
   *  a substitute same-gender speaker (voice-specific failure, e.g.
   *  en-GB-LibbyNeural unsupported_voice), and finally the own voice
   *  forced onto Edge. A partial section is still never served as
   *  complete — but one bad segment/voice no longer fails the whole
   *  section, and every finished segment is disk-cached for resume. */
  private async synthesizeSegmentWithRecovery(
    plan: ListeningSectionPlan,
    seg: ListeningSectionPlan['segments'][number],
    forceEdge: boolean,
    priority: 'ondemand' | 'prewarm',
    rejectDegradedCache = false,
    rescueAllowed = false,
  ): Promise<{ result: SegmentSynthResult; fromCache: boolean } | null> {
    const cached = await this.readCachedSegment(plan, seg);
    // A cached segment from the wrong provider family would re-mix a
    // section that must come out Edge-only; re-synthesize those. On a
    // degraded-section quality upgrade, a cached formant-degraded
    // segment must never be reused either: when Gemini is back (no
    // Edge hint) it otherwise short-circuits synthesis and the
    // "upgraded" section comes out degraded forever.
    if (cached && (!forceEdge || cached.providerUsed === 'edge-neural')
      && !(rejectDegradedCache && cached.providerUsed === 'translate-tts-fallback')
      // A legacy/rescue degraded segment never short-circuits a
      // first (clean) pass into publishing degraded.
      && !(isDegradedProvider(cached.providerUsed) && !rescueAllowed)) {
      return { result: cached, fromCache: true };
    }
    const substitute = chooseSubstituteSpeaker(
      seg.speakerId, seg.gender, plan.segments.map((x) => x.speakerId));
    const attempts: Array<{ speakerId: string; forceEdge: boolean; degradedRescue?: boolean }> = [
      { speakerId: seg.speakerId, forceEdge },
      // Plain same-voice retry only when a learner is waiting. In
      // prewarm the first failure is usually a 429/cooldown window
      // (45s) that a 300ms retry cannot clear — it just re-probes
      // the chain and feeds the storm; the substitute speaker and
      // the background loop's backoff are the prewarm recovery.
      ...(priority === 'ondemand' ? [{ speakerId: seg.speakerId, forceEdge }] : []),
      ...(substitute ? [{ speakerId: substitute, forceEdge }] : []),
      ...(forceEdge ? [] : [{ speakerId: seg.speakerId, forceEdge: true }]),
      ...(!forceEdge && substitute ? [{ speakerId: substitute, forceEdge: true }] : []),
      // LAST RESORT, DELAYED (see rescueAllowed): when Gemini quota is exhausted
      // the hint forces every segment onto Edge, and forced-Edge
      // synthesis returns null instead of downgrading — so an Edge
      // rate-limit kept every section unready forever even though
      // the formant-distinct degraded fallback was enabled. One
      // unforced attempt runs the full chain (Edge first while
      // Gemini is backed off, then labelled formant-degraded), so
      // the section completes as a cached file with truthful
      // provider labels and per-persona formant voices instead of
      // a 503 into the single device voice. Prewarm upgrades the
      // degraded section later (sectionNeedsUpgrade).
      // Delayed rescue only (later pass + cooldown-scale delay,
      // shouldRunDegradedRescue): first-pass 429s leave the section
      // pending with clean segments cached, never degraded-published.
      ...(rescueAllowed
        ? [{ speakerId: seg.speakerId, forceEdge: false, degradedRescue: true }]
        : []),
    ];
    for (const [attemptIndex, attempt] of attempts.entries()) {
      if (attemptIndex > 0) {
        await this.sleep(SEGMENT_RETRY_BACKOFF_MS[Math.min(attemptIndex - 1, SEGMENT_RETRY_BACKOFF_MS.length - 1)]);
      }
      let result: SegmentSynthResult | null = null;
      try {
        const bounded = await withWaitBound(
          this.synthesize(seg.text, attempt.speakerId, seg.gender, seg.deliveryProfile, {
            ...(attempt.forceEdge ? { forceProvider: 'edge-neural' as const } : {}),
            priority,
            allowDegraded: Boolean(attempt.degradedRescue),
          }),
          this.segmentTimeoutMs,
        );
        result = bounded.completed ? bounded.value : null;
      } catch { result = null; }
      if (result && result.buffer.length >= 256
        && isDegradedProvider(result.providerUsed) && !attempt.degradedRescue) {
        // Clean attempts refuse degraded even if a synthesizer
        // returns it: never cache/publish it from a clean pass.
        result = null;
      }
      if (result && result.buffer.length >= 256) {
        if (attempt.degradedRescue) {
          this.log(`[ListeningAudio] ${plan.setId} section ${plan.section} segment ${seg.index}: ` +
            `forced Edge failed; unforced chain served ${result.providerUsed} ${result.actualVoiceId} ` +
            '(labelled degraded rescue; section will be upgraded by prewarm)');
        }
        if (attempt.speakerId !== seg.speakerId) {
          this.log(`[ListeningAudio] ${plan.setId} section ${plan.section} segment ${seg.index}: ` +
            `${seg.speakerId} failed; substitute speaker ${attempt.speakerId} served ` +
            `(${result.providerUsed} ${result.actualVoiceId})`);
        }
        await this.writeCachedSegment(plan, seg, result);
        return { result, fromCache: false };
      }
    }
    this.log(`[ListeningAudio] ${plan.setId} section ${plan.section} segment ${seg.index}: ` +
      `all recovery attempts failed for ${seg.speakerId}; finished segments stay cached for resume`);
    return null;
  }

  private async synthesizeSection(
    plan: ListeningSectionPlan,
    forceEdge: boolean,
    priority: 'ondemand' | 'prewarm',
    rejectDegradedCache = false,
    rescueAllowed = false,
  ): Promise<
    | { kind: 'ok'; turns: Array<{ buffer: Buffer; pauseAfterMs?: number }>; providers: Set<string>; voices: Set<string>; newlySynthesizedCleanSegments: number }
    | { kind: 'mixed'; results: SegmentSynthResult[]; newlySynthesizedCleanSegments: number }
    | { kind: 'failed'; failedSegments: number; newlySynthesizedCleanSegments: number }
  > {
    // Bounded-parallel, order preserved, and a failed segment does
    // NOT stop the rest: every finished segment is cached, so even a
    // failed section leaves resumable partial progress behind.
    const outcomes = await mapWithConcurrency(
      plan.segments, this.segmentConcurrency,
      (seg) => this.synthesizeSegmentWithRecovery(
        plan, seg, forceEdge, priority, rejectDegradedCache, rescueAllowed),
    );
    // Scarce-provider progress for the prewarm budget: segments
    // synthesized in THIS pass on a clean provider. Cache reuse and
    // degraded rescue segments do not charge (planPrewarmCharge).
    const newlySynthesizedCleanSegments = outcomes.filter(
      (o) => o && !o.fromCache && !isDegradedProvider(o.result.providerUsed)).length;
    const failedSegments = outcomes.filter((r) => !r).length;
    if (failedSegments > 0) {
      return { kind: 'failed', failedSegments, newlySynthesizedCleanSegments };
    }
    const ok = outcomes.map((o) => o!.result);
    const providers = new Set(ok.map((r) => r.providerUsed));
    const families = new Set([...providers].map((p) => (p.startsWith('gemini') ? 'gemini' : p)));
    if (families.size > 1) return { kind: 'mixed', results: ok, newlySynthesizedCleanSegments };
    return {
      kind: 'ok',
      turns: ok.map((r, i) => ({ buffer: r.buffer, pauseAfterMs: plan.segments[i].pauseAfterMs })),
      providers,
      voices: new Set(ok.map((r) => r.actualVoiceId)),
      newlySynthesizedCleanSegments,
    };
  }

  /** Mixed-provider section (Gemini died mid-section): convert only
   *  the non-Edge segments onto Edge, keeping finished Edge segments
   *  (and their cache) instead of discarding and redoing the whole
   *  section. If a conversion still fails, keep that segment's
   *  original audio and label both providers truthfully — complete
   *  labelled audio beats a 503 into device voice. */
  private async convertSectionToEdge(
    plan: ListeningSectionPlan,
    results: SegmentSynthResult[],
    priority: 'ondemand' | 'prewarm',
  ): Promise<{ turns: Array<{ buffer: Buffer; pauseAfterMs?: number }>; providers: Set<string>; voices: Set<string>; newlySynthesizedCleanSegments: number }> {
    let newlySynthesizedCleanSegments = 0;
    const converted = await mapWithConcurrency(
      plan.segments, this.segmentConcurrency, async (seg, i) => {
        if (results[i].providerUsed === 'edge-neural') return results[i];
        // Formant-degraded segments are already the last resort:
        // re-probing the rate-limited Edge for them only delays the
        // section. Keep them, labelled, beside the Edge segments.
        if (results[i].providerUsed === 'translate-tts-fallback') return results[i];
        // Bypass the segment cache (it holds the non-Edge copy).
        const substitute = chooseSubstituteSpeaker(
          seg.speakerId, seg.gender, plan.segments.map((x) => x.speakerId));
        for (const speakerId of [seg.speakerId, substitute].filter(Boolean) as string[]) {
          try {
            const bounded = await withWaitBound(
              this.synthesize(seg.text, speakerId, seg.gender, seg.deliveryProfile,
                { forceProvider: 'edge-neural', priority, allowDegraded: false }),
              this.segmentTimeoutMs,
            );
            const result = bounded.completed ? bounded.value : null;
            if (result && result.buffer.length >= 256) {
              newlySynthesizedCleanSegments += 1;
              await this.writeCachedSegment(plan, seg, result);
              return result;
            }
          } catch { /* keep original below */ }
        }
        return results[i];
      },
    );
    return {
      turns: converted.map((r, i) => ({ buffer: r.buffer, pauseAfterMs: plan.segments[i].pauseAfterMs })),
      providers: new Set(converted.map((r) => r.providerUsed)),
      voices: new Set(converted.map((r) => r.actualVoiceId)),
      newlySynthesizedCleanSegments,
    };
  }

  private async generateNow(
    plan: ListeningSectionPlan,
    priority: 'ondemand' | 'prewarm' = 'ondemand',
    forceUpgrade = false,
  ): Promise<SectionAudioMeta | null> {
    const cached = this.audioMemoryCache.get(plan.planHash);
    if (cached && !forceUpgrade) {
      this.lastGenerationStats.delete(plan.planHash);
      return cached.meta;
    }
    const existing = await this.readyMeta(plan);
    if (existing && !forceUpgrade) {
      this.lastGenerationStats.delete(plan.planHash);
      return existing;
    }
    if (!existing || forceUpgrade) {
      // Supabase Storage read-through (also the degraded-upgrade
      // shortcut: a clean remote copy beats re-synthesis): a section generated once on
      // any instance serves here with zero synthesis. A failed
      // download falls through to synthesis (self-healing) instead
      // of serving a meta with no bytes behind it.
      const hydrated = await this.hydrateRemote(plan);
      if (hydrated) {
        this.lastGenerationStats.delete(plan.planHash);
        return hydrated;
      }
    }
    // forceUpgrade (degraded-section quality upgrade): fall through
    // and re-synthesize; the old file stays publishable until the
    // new mastered file atomically replaces it below, so a failed
    // upgrade never takes a ready section offline.
    // Decide the provider family ONCE per section. When Gemini quota
    // is in backoff the hint forces Edge for every segment up front.
    // Segment-level recovery (retry / substitute / forced Edge) runs
    // inside synthesizeSection either way, so a forced-Edge section
    // with one bad voice recovers in place instead of failing whole
    // (the Set 16/17 audit failure: Edge healthy, section 0/2).
    const forceEdgeFirst = this.providerHint?.() === 'edge-neural';
    const history = this.generationHistory.get(plan.planHash)
      || { passes: 0, firstFailureAtMs: null };
    // Degraded rescue: later pass + cooldown-scale delay only, and
    // never on a quality upgrade (a failed upgrade keeps the old
    // degraded file; it must not publish a fresh degraded one).
    const rescueAllowed = !forceUpgrade && !existing && shouldRunDegradedRescue({
      priorPasses: history.passes,
      firstFailureAtMs: history.firstFailureAtMs,
      nowMs: this.now().getTime(),
      delayMs: LISTENING_DEGRADED_RESCUE_DELAY_MS,
    });
    history.passes += 1;
    this.generationHistory.set(plan.planHash, history);
    const attempt = await this.synthesizeSection(
      plan, forceEdgeFirst, priority, forceUpgrade, rescueAllowed);
    let ready: { turns: Array<{ buffer: Buffer; pauseAfterMs?: number }>; providers: Set<string>; voices: Set<string> } | null = null;
    let newlySynthesizedCleanSegments = attempt.newlySynthesizedCleanSegments;
    if (attempt.kind === 'ok') {
      ready = attempt;
    } else if (attempt.kind === 'mixed') {
      this.log(`[ListeningAudio] ${plan.setId} section ${plan.section}: mixed providers ` +
        '(Gemini quota died mid-section); converting non-Edge segments only');
      const converted = await this.convertSectionToEdge(plan, attempt.results, priority);
      ready = converted;
      newlySynthesizedCleanSegments += converted.newlySynthesizedCleanSegments;
    } else {
      this.log(`[ListeningAudio] ${plan.setId} section ${plan.section}: ` +
        `${attempt.failedSegments}/${plan.segments.length} segments failed after recovery; ` +
        `${await this.cachedSegmentCount(plan)} cached segments kept for resume`);
    }
    this.lastGenerationStats.set(plan.planHash, {
      newlySynthesizedCleanSegments,
      failedSegments: attempt.kind === 'failed' ? attempt.failedSegments : 0,
    });
    if (!ready) {
      if (history.firstFailureAtMs === null) {
        history.firstFailureAtMs = this.now().getTime();
      }
      this.log(`[ListeningAudio] ${plan.setId} section ${plan.section}: pending ` +
        `(pass ${history.passes}); degraded rescue ${rescueAllowed ? 'was allowed' : 'not yet allowed'} ` +
        '— clean segments stay cached for the delayed retry');
      recordAudioOutcome('listeningGeneration', false);
      return null;
    }
    this.generationHistory.delete(plan.planHash);
    const mastered = await this.stitch(ready.turns, priority); // ffmpeg loudnorm I=-16 TP=-1.5 in server stitcher
    if (!mastered || mastered.length < 4096) {
      recordAudioOutcome('listeningGeneration', false);
      return null;
    }
    recordAudioOutcome('listeningGeneration', true, [...ready.providers][0] || null);
    const stillDegraded = ready.providers.has('translate-tts-fallback');
    const meta: SectionAudioMeta = {
      planHash: plan.planHash,
      audioSha256: crypto.createHash('sha256').update(mastered).digest('hex'),
      bytes: mastered.length, providers: [...ready.providers], voices: [...ready.voices],
      // A quality upgrade that lands degraded again keeps the ORIGINAL
      // generatedAt: refreshing it would restart the 30min upgrade clock
      // and lock degraded audio in for another cycle after every
      // failed upgrade. Stale timestamp = next prewarm/access retries.
      generatedAt: forceUpgrade && stillDegraded && existing
        ? existing.generatedAt : this.now().toISOString(),
      segmentCount: plan.segments.length,
    };
    const tmp = `${this.fileFor(plan)}.tmp-${process.pid}`;
    await fs.promises.writeFile(tmp, mastered);
    await fs.promises.rename(tmp, this.fileFor(plan)); // atomic publish
    await fs.promises.writeFile(this.metaFor(plan), JSON.stringify(meta, null, 2));
    this.readinessCache = null;
    this.rememberAudio(plan, mastered, meta);
    await this.clearSegmentCache(plan);
    await this.uploadRemote(plan, mastered, meta);
    return meta;
  }
  /**
   * Sequential prewarm of the library (deploy/boot), capped by the daily
   * segment budget: cached sections/segments are free, admission needs
   * the missing-segment count to fit, charging afterwards counts only
   * newly synthesized clean segments + a failure toll
   * (planPrewarmCharge), and sections that no longer fit today's
   * budget are skipped (smaller later sections may still fit) and
   * reported, never silently dropped.
   */
  /** Deduped: concurrent callers (boot loop + POST /prewarm) share
   *  one pass instead of double-charging budget / double-generating. */
  prewarm(limit = Infinity): Promise<PrewarmResult> {
    if (!this.prewarmPass) {
      this.prewarmPass = this.prewarmPassNow(limit)
        .finally(() => { this.prewarmPass = null; });
    }
    return this.prewarmPass;
  }

  private async prewarmPassNow(limit = Infinity): Promise<PrewarmResult> {
    let ready = 0, failed = 0, skipped = 0, degraded = 0, consecutiveFailures = 0;
    let stoppedEarly = false;
    // Breadth-first (Sets 16-18 Section 1, then every Section 1, ...)
    // so a budget-capped cold cache readies what learners open first.
    // Sections generate in parallel up to sectionConcurrency — the
    // old strictly-sequential loop left the second slot idle and a
    // 20-section library took the sum of every section's latency.
    const slice = orderPrewarmPlans(this.plans).slice(0, limit);
    let cursor = 0;
    let activeGenerations = 0;
    const worker = async (): Promise<void> => {
      for (;;) {
        const plan = slice[cursor++];
        if (!plan) return;
        if (stoppedEarly) { skipped++; continue; }
        const existingMeta = await this.metaForPlan(plan);
        const upgradeDue = sectionNeedsUpgrade(existingMeta, this.now().getTime());
        if (existingMeta && !upgradeDue) {
          ready++;
          if (isDegradedSectionMeta(existingMeta)) degraded++;
          continue;
        }
        if (existingMeta && upgradeDue) {
          this.log(`[ListeningAudio] prewarm UPGRADE ${plan.setId} section ${plan.section}: ` +
            'formant-degraded section is due a quality re-generation');
        }
        // The daily budget caps prewarm segments whichever provider
        // serves: Edge is rate-limited on the shared egress, so the
        // old Infinity bypass when Edge served let prewarm hammer
        // Edge into 429s that starved interactive previews. An
        // explicit owner budget of 0 still disables prewarm synthesis
        // (a fully segment-cached section needs no synthesis and may
        // still stitch), and an explicit "unlimited" budget still
        // passes through. Admission is on MISSING segments only:
        // resuming from cached segments must not re-charge work
        // already done (audit 6.9: 97/100 used, 1/24 ready).
        const edgeServing = this.providerHint?.() === 'edge-neural';
        const budgetCap = effectivePrewarmBudget(this.prewarmBudget, edgeServing);
        const reusable = await this.reusableCachedSegmentCount(plan, { forceEdge: edgeServing });
        const missingSegments = Math.max(0, plan.segments.length - reusable);
        const decision = planPrewarmBudget(
          this.readBudgetState().segmentsUsed, budgetCap, missingSegments);
        if (!decision.allowed) {
          skipped++;
          this.log(`[ListeningAudio] prewarm SKIP ${plan.setId} section ${plan.section} ` +
            `(${missingSegments} missing of ${plan.segments.length} segments): daily prewarm budget exhausted ` +
            `(remaining ${decision.remainingBefore}/${budgetCap} segments today); ` +
            'section stays pending-generation and will generate on demand or on a later prewarm');
          continue;
        }
        // After a failure, do not start new sections until in-flight
        // ones settle: otherwise a worker races ahead into section
        // C before failure #2 lands and the stop-after-2 guard (and
        // its budget protection) is bypassed. A success resets the
        // consecutive count and work resumes. Real timer, not the
        // injectable sleep, so test sleeps cannot starve generation.
        while (consecutiveFailures > 0 && activeGenerations > 0 && !stoppedEarly) {
          await new Promise((r) => setTimeout(r, 50));
        }
        if (stoppedEarly) { skipped++; continue; }
        activeGenerations += 1;
        const generated = await this.generate(plan, 'prewarm', { forceUpgrade: upgradeDue })
          .finally(() => { activeGenerations -= 1; });
        // Charge progress, not section size: newly synthesized clean
        // segments + 1 failure toll (planPrewarmCharge). A failed
        // pass in a 429 window no longer burns the whole day.
        this.chargeForGeneration(plan, missingSegments);
        if (generated) {
          ready++;
          if (isDegradedSectionMeta(generated)) degraded++;
          consecutiveFailures = 0;
        } else if (existingMeta) {
          // Failed upgrade: the degraded file still serves Play.
          ready++; degraded++;
          consecutiveFailures = 0;
        } else {
          failed++;
          consecutiveFailures++;
          if (consecutiveFailures >= PREWARM_MAX_CONSECUTIVE_FAILURES && !stoppedEarly) {
            stoppedEarly = true;
            this.log(`[ListeningAudio] prewarm STOP pass after ${consecutiveFailures} consecutive ` +
              'section failures (provider likely down); background loop retries with ' +
              'backoff, resuming from cached segments');
          }
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(this.sectionConcurrency, slice.length || 1) }, worker));
    const status = this.prewarmBudgetStatus();
    this.log(`[ListeningAudio] prewarm pass done: readyClean=${ready - degraded} ` +
      `degraded=${degraded} playable=${ready} failed=${failed} ` +
      `skipped=${skipped} of ${slice.length}; ` +
      `budget used today ${status.usedToday}/${this.prewarmBudget} segments`);
    return {
      ready, readyClean: ready - degraded, failed, skipped, degraded, total: slice.length,
      budgetUsedToday: status.usedToday, budgetRemainingToday: status.remainingToday,
      stoppedEarly,
    };
  }

  /**
   * Edge just served a clean clip: if degraded sections are waiting,
   * upgrade them now instead of waiting out the 30min clock.
   * Throttled + deduped; upgrades run at prewarm priority and a
   * failed upgrade keeps the degraded file serving.
   */
  triggerDegradedUpgradeOnRecovery(): void {
    const nowMs = this.now().getTime();
    if (this.recoveryUpgradePass) return;
    if (nowMs - this.lastRecoveryUpgradeAtMs < 10 * 60_000) return;
    this.lastRecoveryUpgradeAtMs = nowMs;
    this.recoveryUpgradePass = (async () => {
      for (const plan of this.plans) {
        const meta = await this.metaForPlan(plan);
        if (isDegradedSectionMeta(meta) && !this.isGenerating(plan)) {
          // Recovery upgrades are background synthesis: they obey the
          // same daily budget as prewarm (previously unbudgeted, so
          // one clean clip could trigger a whole-library re-synthesis
          // burst into the Edge window that just recovered).
          const reusable = await this.reusableCachedSegmentCount(plan);
          const missingSegments = Math.max(0, plan.segments.length - reusable);
          const decision = planPrewarmBudget(
            this.readBudgetState().segmentsUsed,
            effectivePrewarmBudget(this.prewarmBudget, this.providerHint?.() === 'edge-neural'),
            missingSegments);
          if (!decision.allowed) {
            this.log(`[ListeningAudio] Edge recovered but prewarm budget exhausted ` +
              `(remaining ${decision.remainingBefore}); degraded upgrade of ` +
              `${plan.setId} section ${plan.section} waits for budget/background prewarm`);
            continue;
          }
          this.log(`[ListeningAudio] Edge recovered: upgrading degraded ` +
            `${plan.setId} section ${plan.section} ahead of the 30min clock`);
          await this.generate(plan, 'prewarm', { forceUpgrade: true })
            .catch((): null => null);
          this.chargeForGeneration(plan, missingSegments);
        }
      }
    })().finally(() => { this.recoveryUpgradePass = null; });
    void this.recoveryUpgradePass;
  }

  backgroundPrewarmStatus() {
    return { ...this.backgroundPrewarm };
  }

  /**
   * Continuous background pre-generation (boot): pass after pass with
   * retry/backoff until EVERY section is a ready cached file, so Play
   * is file playback, not live synthesis. A failed pass (provider
   * down / rate-limited) retries after 60s doubling to 10min,
   * resuming from per-segment cache; a budget-skipped pass rechecks
   * every 30min (nothing can change sooner except the UTC-day budget
   * reset, and rescanning/logging every section every 5min was pure
   * contention); a degraded-only remainder rechecks every 5min so
   * the 30min upgrade clock is picked up promptly. Stops only
   * when the whole library is ready or stopBackgroundPrewarm() runs.
   * Returns a stop function.
   */
  startBackgroundPrewarm(initialDelayMs = 1_000): () => void {
    if (this.backgroundPrewarm.running) return () => this.stopBackgroundPrewarm();
    this.backgroundPrewarm.running = true;
    void (async () => {
      await this.sleep(initialDelayMs);
      let failureBackoffMs = 60_000;
      while (this.backgroundPrewarm.running) {
        const result = await this.prewarm();
        this.backgroundPrewarm.passes += 1;
        this.backgroundPrewarm.lastResult = result;
        this.backgroundPrewarm.lastPassAt = this.now().toISOString();
        if (result.ready >= result.total && result.degraded === 0) {
          this.backgroundPrewarm.nextRetryMs = null;
          this.backgroundPrewarm.nextRetryAt = null;
          this.log(`[ListeningAudio] background prewarm complete: all ${result.total} sections readyClean`);
          break;
        }
        // All ready but some formant-degraded: keep a slow recheck
        // alive so sections upgrade when Edge/Gemini recovers,
        // instead of locking degraded audio in forever.
        const retryMs = result.failed > 0
          ? failureBackoffMs
          : result.skipped > 0 ? 30 * 60_000 : 5 * 60_000;
        failureBackoffMs = result.failed > 0
          ? Math.min(failureBackoffMs * 2, 10 * 60_000) : 60_000;
        this.backgroundPrewarm.nextRetryMs = retryMs;
        this.backgroundPrewarm.nextRetryAt = new Date(this.now().getTime() + retryMs).toISOString();
        this.log(`[ListeningAudio] background prewarm: ${result.readyClean}/${result.total} readyClean ` +
          `(+${result.degraded} degraded playable), ` +
          `retrying in ${Math.round(retryMs / 1000)}s (resume from segment cache)`);
        await this.sleep(retryMs);
      }
      this.backgroundPrewarm.running = false;
    })();
    return () => this.stopBackgroundPrewarm();
  }
  stopBackgroundPrewarm(): void {
    this.backgroundPrewarm.running = false;
    this.backgroundPrewarm.nextRetryMs = null;
    this.backgroundPrewarm.nextRetryAt = null;
  }

  /**
   * Truthful readiness counts for health, 5s-cached so a frequent
   * health probe never stats the library per request. `ready` and
   * `playable` include degraded (Play starts from file); health/UI
   * must headline `readyClean` with `degraded` beside it, never
   * `ready` alone (that counted formant fallback as studio-ready).
   */
  async readinessCounts(): Promise<ListeningReadinessCounts> {
    const nowMs = this.now().getTime();
    if (this.readinessCache && nowMs - this.readinessCache.at < 5_000) {
      return this.readinessCache.value;
    }
    let ready = 0, degraded = 0;
    await mapWithConcurrency(this.plans, 8, async (plan) => {
      const meta = this.audioMemoryCache.get(plan.planHash)?.meta || (await this.metaForPlan(plan));
      if (meta) { ready++; if (isDegradedSectionMeta(meta)) degraded++; }
    });
    const value = readinessFromCounts(ready, degraded, this.plans.length);
    this.readinessCache = { at: nowMs, value };
    return value;
  }

  async readAudio(plan: ListeningSectionPlan): Promise<{ buffer: Buffer; meta: SectionAudioMeta } | null> {
    const hit = this.audioMemoryCache.get(plan.planHash);
    if (hit) {
      // Refresh LRU order; cached start must not touch disk at all.
      this.audioMemoryCache.delete(plan.planHash);
      this.audioMemoryCache.set(plan.planHash, hit);
      return hit;
    }
    let meta = await this.metaForPlan(plan);
    if (!meta) {
      // Generous bounded wait covering real cold-section generation
      // (audit 6.6: 7.5s fired before any cold file could exist).
      // Past it, honest 503 -> client poll/fallback, while generation
      // continues and segment-caches for the next attempt.
      const bounded = await withWaitBound(this.generate(plan), this.generationWaitMs);
      meta = bounded.completed ? bounded.value : null;
      if (!bounded.completed) {
        this.log(`[ListeningAudio] ${plan.setId} section ${plan.section}: generation ` +
          `still running after ${this.generationWaitMs}ms; serving 503 for client fallback`);
      }
    }
    if (!meta) return null;
    if (sectionNeedsUpgrade(meta, this.now().getTime()) && !this.isGenerating(plan)) {
      // Serve the degraded file now; upgrade in the background for the
      // next Play (also covers prewarm disabled by env).
      void this.generate(plan, 'prewarm', { forceUpgrade: true }).catch((): null => null);
    }
    let buffer: Buffer;
    try {
      buffer = await fs.promises.readFile(this.fileFor(plan));
    } catch {
      // Meta came from Supabase Storage and this disk is cold:
      // download once, then serve from local/memory like any hit.
      const hydrated = await this.hydrateRemote(plan);
      if (!hydrated) return null;
      meta = hydrated;
      buffer = await fs.promises.readFile(this.fileFor(plan));
    }
    this.rememberAudio(plan, buffer, meta);
    return { buffer, meta };
  }
}
