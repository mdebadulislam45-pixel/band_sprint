/**
 * Server listening-audio library: pre-generates one loudness-mastered
 * multi-speaker MP3 per listening section, caches by plan hash on disk,
 * and serves the identical file to every device (exam once-only and
 * practice replay are client rules over the same recording).
 * Synthesis is injected from server.ts (Gemini primary, Edge fallback,
 * truthful provider labels) — this module never fabricates audio: a
 * section is 'ready' only when every segment synthesized and stitched.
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
import fs from 'fs';
import path from 'path';
import {
  buildListeningAudioManifest, buildListeningAudioPlans,
  type ListeningAudioManifest, type ListeningSectionPlan,
} from '../listeningAudio/pipeline.ts';
import { MOCK_EXAM_SETS } from '../data/mockExams.ts';
import {
  mapWithConcurrency,
  shouldRetrySectionOnEdge,
  withWaitBound,
} from './studioAudioFastPath.ts';
import { recordAudioOutcome } from './reliabilityCounters.ts';

/** One segment synthesis bound: a hung provider call must not hold
 *  the whole section (and every Play joined to it) indefinitely. */
export const SEGMENT_SYNTH_TIMEOUT_MS = 40_000;
/** How long a Play GET waits for on-demand generation before the
 *  honest 503 that triggers labelled client fallback. Generation
 *  itself continues in the background and caches for the next Play. */
export const SECTION_GENERATION_WAIT_MS = 80_000;

export interface SegmentSynthResult { buffer: Buffer; providerUsed: string; actualVoiceId: string }
export type SegmentSynthesizer = (
  text: string, speakerId: string, gender: 'male' | 'female', deliveryProfile: string,
  opts?: { forceProvider?: 'edge-neural' },
) => Promise<SegmentSynthResult | null>;
export type DialogueStitcher = (
  turns: Array<{ buffer: Buffer; pauseAfterMs?: number }>,
) => Promise<Buffer>;

export interface SectionAudioMeta {
  planHash: string; audioSha256: string; bytes: number; providers: string[];
  voices: string[]; generatedAt: string; segmentCount: number;
}

/** Default prewarm cap when LISTENING_AUDIO_PREWARM_BUDGET is unset/invalid. */
export const DEFAULT_PREWARM_BUDGET_SEGMENTS_PER_DAY = 100;

export type CacheDirSource = 'LISTENING_AUDIO_CACHE_DIR' | 'DATA_DIR' | 'fallback';

/**
 * Resolve the listening-audio cache directory. Pure: env is injected.
 * Precedence: LISTENING_AUDIO_CACHE_DIR > $DATA_DIR/listening-library >
 * the caller's fallback (server.ts passes .audio_cache/listening-library).
 * Blank/whitespace values count as unset.
 */
export function resolveListeningCacheDir(
  env: Record<string, string | undefined>, fallbackDir: string,
): { dir: string; source: CacheDirSource } {
  const explicit = env.LISTENING_AUDIO_CACHE_DIR?.trim();
  if (explicit) return { dir: path.resolve(explicit), source: 'LISTENING_AUDIO_CACHE_DIR' };
  const dataDir = env.DATA_DIR?.trim();
  if (dataDir) return { dir: path.join(path.resolve(dataDir), 'listening-library'), source: 'DATA_DIR' };
  return { dir: fallbackDir, source: 'fallback' };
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
 * A section is charged whole (all its segments) or skipped whole — never
 * partially synthesized for prewarm. One exception guarantees progress:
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
 * Cold-cache prewarm priority. Pure. Plans arrive set-by-set, so a
 * budget-capped boot prewarm used to warm Set 1 Sections 1-4 and leave
 * every other set completely cold. Learners start at Section 1, so
 * warm breadth-first: every set's Section 1, then Section 2, ...;
 * smaller sections first within a tier so a tight budget readies the
 * most sections. Stable for equal keys.
 */
export function orderPrewarmPlans<T extends { section: number; segments: unknown[]; setId: string }>(
  plans: readonly T[]
): T[] {
  return plans
    .map((plan, index) => ({ plan, index }))
    .sort((a, b) =>
      a.plan.section - b.plan.section ||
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
 * Detect ffmpeg on PATH (the stitcher shells out to it; without it the
 * stitch falls back to unmastered segment concat). Returns the version
 * line or null. Runner is injectable for tests.
 */
export function detectFfmpegVersion(
  run: (cmd: string, args: string[]) => { status: number | null; stdout?: string; stderr?: string } =
    (cmd, args) => {
      const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 3000 });
      return { status: r.status, stdout: r.stdout, stderr: r.stderr };
    },
): string | null {
  try {
    const r = run('ffmpeg', ['-version']);
    if (r.status !== 0) return null;
    const first = `${r.stdout || ''}\n${r.stderr || ''}`.split('\n').find((l) => l.trim());
    return first ? first.trim() : 'ffmpeg (version unknown)';
  } catch { return null; }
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
  /** Segments synthesized in parallel inside one section (default 4). */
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
}

interface BudgetState { date: string; segmentsUsed: number }

export class ListeningAudioLibrary {
  private plans: ListeningSectionPlan[];
  private inflight = new Map<string, Promise<SectionAudioMeta | null>>();
  // Bounded section parallelism with on-demand priority: the old
  // single global queue meant a boot-prewarm section (20-32 segments)
  // blocked a learner pressing Play on Set 16/17 behind it.
  private activeSections = 0;
  private sectionWaiters: Array<{ key: string; priority: 'ondemand' | 'prewarm'; resolve: () => void }> = [];
  private readonly segmentConcurrency: number;
  private readonly sectionConcurrency: number;
  private readonly providerHint?: () => 'edge-neural' | undefined;
  private readonly segmentTimeoutMs: number;
  private readonly generationWaitMs: number;
  // Whole-section buffers in RAM (LRU, byte-capped): a cached section
  // must start in <2s, and range requests must not re-read the whole
  // MP3 from disk per chunk.
  private audioMemoryCache = new Map<string, { buffer: Buffer; meta: SectionAudioMeta }>();
  private audioMemoryBytes = 0;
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
    this.segmentConcurrency = Math.max(1, Math.min(8, options.segmentConcurrency || 4));
    this.sectionConcurrency = Math.max(1, Math.min(4, options.sectionConcurrency || 2));
    this.providerHint = options.providerHint;
    this.segmentTimeoutMs = options.segmentTimeoutMs || SEGMENT_SYNTH_TIMEOUT_MS;
    this.generationWaitMs = options.generationWaitMs || SECTION_GENERATION_WAIT_MS;
    this.log = options.log || ((m) => console.info(m));
    this.now = options.now || (() => new Date());
    const env = options.env || process.env;
    this.prewarmBudget = parsePrewarmBudget(env.LISTENING_AUDIO_PREWARM_BUDGET);
    const resolved = resolveListeningCacheDir(env, fallbackCacheDir);
    let dir = resolved.dir; let source = resolved.source;
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (err) {
      // A misconfigured persistent mount must not crash the server: fall
      // back to the ephemeral dir and say so loudly in the startup log.
      this.log(`[ListeningAudio] WARNING cache dir ${dir} (from ${source}) is not writable ` +
        `(${(err as Error)?.message || err}); falling back to ${fallbackCacheDir} (ephemeral)`);
      dir = fallbackCacheDir; source = 'fallback';
      fs.mkdirSync(dir, { recursive: true });
    }
    this.cacheDir = dir;
    this.cacheDirSource = source;
    const ffmpeg = options.ffmpegVersion !== undefined
      ? options.ffmpegVersion : detectFfmpegVersion();
    this.log(`[ListeningAudio] cacheDir=${this.cacheDir} source=${source} ` +
      `sections=${this.plans.length} segments=${this.plans.reduce((n, p) => n + p.segments.length, 0)} ` +
      `prewarmBudget=${this.prewarmBudget === Infinity ? 'unlimited' : `${this.prewarmBudget} segments/day`} ` +
      (ffmpeg
        ? `ffmpeg=available (${ffmpeg})`
        : 'ffmpeg=MISSING — dialogue stitch will fall back to UNMASTERED segment concat; ' +
          'install ffmpeg in the runtime image/host (Dockerfile run stage does; ' +
          'Render native Node runtime does not use the Dockerfile — see docs/LISTENING-AUDIO-CACHE.md)'));
  }

  private fileFor(plan: ListeningSectionPlan) {
    return path.join(this.cacheDir, `listening_${plan.setId}_s${plan.section}_${plan.planHash}.mp3`);
  }
  private metaFor(plan: ListeningSectionPlan) { return `${this.fileFor(plan)}.meta.json`; }
  private budgetFile() { return path.join(this.cacheDir, '.prewarm-budget.json'); }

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
  async manifest(): Promise<ListeningAudioManifest & {
    ready: number; pending: number;
    prewarmBudget: ReturnType<ListeningAudioLibrary['prewarmBudgetStatus']>;
  }> {
    const ready = new Set<string>();
    await mapWithConcurrency(this.plans, 8, async (plan) => {
      if (await this.readyMeta(plan)) ready.add(plan.planHash);
    });
    return {
      ...buildListeningAudioManifest(this.plans, ready),
      ready: ready.size,
      pending: this.plans.length - ready.size,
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
    ready: boolean; generating: boolean; providers: string[]; segmentCount: number;
  }> {
    const meta = this.audioMemoryCache.get(plan.planHash)?.meta || (await this.readyMeta(plan));
    return {
      ready: Boolean(meta),
      generating: this.isGenerating(plan),
      providers: meta?.providers || [],
      segmentCount: plan.segments.length,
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
  private acquireSectionSlot(priority: 'ondemand' | 'prewarm', key: string): Promise<void> {
    if (this.activeSections < this.sectionConcurrency) {
      this.activeSections += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => this.sectionWaiters.push({ key, priority, resolve }));
  }
  private releaseSectionSlot() {
    // On-demand Play always jumps queued prewarm work.
    const idx = this.sectionWaiters.findIndex((w) => w.priority === 'ondemand');
    const next = idx >= 0 ? this.sectionWaiters.splice(idx, 1)[0] : this.sectionWaiters.shift();
    if (next) next.resolve(); // slot transfers, activeSections unchanged
    else this.activeSections = Math.max(0, this.activeSections - 1);
  }
  /** Generate (or return cached) mastered MP3 for one section. Deduped.
   *  On-demand generation is deliberately NOT prewarm-budget-capped. */
  generate(
    plan: ListeningSectionPlan,
    priority: 'ondemand' | 'prewarm' = 'ondemand',
  ): Promise<SectionAudioMeta | null> {
    const key = plan.planHash;
    if (this.inflight.has(key) && priority === 'ondemand') {
      // A learner pressed Play on a section still QUEUED as prewarm:
      // promote its waiter instead of leaving Play behind boot work
      // just because prewarm asked first (dedupe returned its promise).
      const queued = this.sectionWaiters.find((w) => w.key === key);
      if (queued) queued.priority = 'ondemand';
    }
    if (!this.inflight.has(key)) {
      const run = (async (): Promise<SectionAudioMeta | null> => {
        await this.acquireSectionSlot(priority, key);
        try {
          return await this.generateNow(plan);
        } finally {
          this.releaseSectionSlot();
        }
      })();
      this.inflight.set(key, run.finally(() => this.inflight.delete(key)));
    }
    return this.inflight.get(key)!;
  }
  private async synthesizeSection(
    plan: ListeningSectionPlan,
    forceEdge: boolean,
  ): Promise<
    | { kind: 'ok'; turns: Array<{ buffer: Buffer; pauseAfterMs?: number }>; providers: Set<string>; voices: Set<string> }
    | { kind: 'mixed' }
    | { kind: 'failed' }
  > {
    let results: SegmentSynthResult[];
    try {
      // Bounded-parallel segment synthesis (order preserved): the old
      // one-by-one loop made a 20-32 segment section take the sum of
      // every segment's latency before the first byte could serve.
      results = await mapWithConcurrency(plan.segments, this.segmentConcurrency, async (seg) => {
        const synth = this.synthesize(
          seg.text, seg.speakerId, seg.gender, seg.deliveryProfile,
          forceEdge ? { forceProvider: 'edge-neural' as const } : undefined,
        );
        const bounded = await withWaitBound(synth, this.segmentTimeoutMs);
        const result = bounded.completed ? bounded.value : null;
        if (!result || result.buffer.length < 256) {
          throw new Error('segment synthesis failed'); // partial = failure, never served
        }
        return result;
      });
    } catch {
      return { kind: 'failed' };
    }
    const providers = new Set(results.map((r) => r.providerUsed));
    const families = new Set([...providers].map((p) => (p.startsWith('gemini') ? 'gemini' : p)));
    if (families.size > 1) return { kind: 'mixed' }; // never bake mixed-provider audio as canonical
    return {
      kind: 'ok',
      turns: results.map((r, i) => ({ buffer: r.buffer, pauseAfterMs: plan.segments[i].pauseAfterMs })),
      providers,
      voices: new Set(results.map((r) => r.actualVoiceId)),
    };
  }
  private async generateNow(plan: ListeningSectionPlan): Promise<SectionAudioMeta | null> {
    const cached = this.audioMemoryCache.get(plan.planHash);
    if (cached) return cached.meta;
    const existing = await this.readyMeta(plan);
    if (existing) return existing;
    // Decide the provider family ONCE per section. When Gemini quota
    // is in backoff the hint forces Edge for every segment up front;
    // if Gemini dies mid-section anyway (mixed result), retry the
    // whole section on Edge instead of discarding finished work and
    // dropping the learner to device voice after the full wait.
    const forceEdgeFirst = this.providerHint?.() === 'edge-neural';
    let attempt = await this.synthesizeSection(plan, forceEdgeFirst);
    if (shouldRetrySectionOnEdge(attempt.kind, forceEdgeFirst)) {
      this.log(`[ListeningAudio] ${plan.setId} section ${plan.section}: ${attempt.kind} ` +
        '(Gemini quota died mid-section); retrying whole section on Edge');
      attempt = await this.synthesizeSection(plan, true);
    }
    if (attempt.kind !== 'ok') {
      recordAudioOutcome('listeningGeneration', false);
      return null;
    }
    const mastered = await this.stitch(attempt.turns); // ffmpeg loudnorm I=-16 TP=-1.5 in server stitcher
    if (!mastered || mastered.length < 4096) {
      recordAudioOutcome('listeningGeneration', false);
      return null;
    }
    recordAudioOutcome('listeningGeneration', true, [...attempt.providers][0] || null);
    const meta: SectionAudioMeta = {
      planHash: plan.planHash,
      audioSha256: crypto.createHash('sha256').update(mastered).digest('hex'),
      bytes: mastered.length, providers: [...attempt.providers], voices: [...attempt.voices],
      generatedAt: new Date().toISOString(), segmentCount: plan.segments.length,
    };
    const tmp = `${this.fileFor(plan)}.tmp-${process.pid}`;
    await fs.promises.writeFile(tmp, mastered);
    await fs.promises.rename(tmp, this.fileFor(plan)); // atomic publish
    await fs.promises.writeFile(this.metaFor(plan), JSON.stringify(meta, null, 2));
    this.rememberAudio(plan, mastered, meta);
    return meta;
  }
  /**
   * Sequential prewarm of the library (deploy/boot), capped by the daily
   * segment budget: cached sections are free, each uncached section is
   * charged its full segment count before synthesis (conservative — a
   * mid-section failure still spent quota), and sections that no longer
   * fit today's budget are skipped (smaller later sections may still
   * fit) and reported, never silently dropped.
   */
  async prewarm(limit = Infinity): Promise<{
    ready: number; failed: number; skipped: number; total: number;
    budgetUsedToday: number; budgetRemainingToday: number;
    stoppedEarly: boolean;
  }> {
    let ready = 0, failed = 0, skipped = 0, consecutiveFailures = 0;
    let stoppedEarly = false;
    // Breadth-first (Section 1 of every set first) so a budget-capped
    // cold cache readies the sections learners actually start with.
    const slice = orderPrewarmPlans(this.plans).slice(0, limit);
    for (const plan of slice) {
      if (stoppedEarly) { skipped++; continue; }
      if (await this.readyMeta(plan)) { ready++; continue; }
      const decision = planPrewarmBudget(
        this.readBudgetState().segmentsUsed, this.prewarmBudget, plan.segments.length);
      if (!decision.allowed) {
        skipped++;
        this.log(`[ListeningAudio] prewarm SKIP ${plan.setId} section ${plan.section} ` +
          `(${plan.segments.length} segments): daily prewarm budget exhausted ` +
          `(remaining ${decision.remainingBefore}/${this.prewarmBudget} segments today); ` +
          'section stays pending-generation and will generate on demand or on a later prewarm');
        continue;
      }
      this.chargeBudget(plan.segments.length);
      if (await this.generate(plan, 'prewarm')) {
        ready++;
        consecutiveFailures = 0;
      } else {
        failed++;
        consecutiveFailures++;
        if (consecutiveFailures >= PREWARM_MAX_CONSECUTIVE_FAILURES) {
          stoppedEarly = true;
          this.log(`[ListeningAudio] prewarm STOP after ${consecutiveFailures} consecutive ` +
            'section failures (provider likely down); preserving the remaining daily ' +
            'prewarm budget for a later run instead of charging it section by section');
        }
      }
    }
    const status = this.prewarmBudgetStatus();
    if (skipped > 0) {
      this.log(`[ListeningAudio] prewarm done: ready=${ready} failed=${failed} ` +
        `skipped-over-budget=${skipped} of ${slice.length}; ` +
        `budget used today ${status.usedToday}/${this.prewarmBudget} segments`);
    }
    return {
      ready, failed, skipped, total: slice.length,
      budgetUsedToday: status.usedToday, budgetRemainingToday: status.remainingToday,
      stoppedEarly,
    };
  }
  async readAudio(plan: ListeningSectionPlan): Promise<{ buffer: Buffer; meta: SectionAudioMeta } | null> {
    const hit = this.audioMemoryCache.get(plan.planHash);
    if (hit) {
      // Refresh LRU order; cached start must not touch disk at all.
      this.audioMemoryCache.delete(plan.planHash);
      this.audioMemoryCache.set(plan.planHash, hit);
      return hit;
    }
    let meta = await this.readyMeta(plan);
    if (!meta) {
      // Bounded wait: past it, honest 503 -> labelled client fallback
      // now, while generation continues and caches for the next Play.
      // An unbounded await held the element (and Play) hostage to
      // provider queues with no first byte.
      const bounded = await withWaitBound(this.generate(plan), this.generationWaitMs);
      meta = bounded.completed ? bounded.value : null;
      if (!bounded.completed) {
        this.log(`[ListeningAudio] ${plan.setId} section ${plan.section}: generation ` +
          `still running after ${this.generationWaitMs}ms; serving 503 for client fallback`);
      }
    }
    if (!meta) return null;
    const buffer = await fs.promises.readFile(this.fileFor(plan));
    this.rememberAudio(plan, buffer, meta);
    return { buffer, meta };
  }
}
