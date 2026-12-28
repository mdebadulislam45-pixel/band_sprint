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
 * of re-synthesizing all 20-32; and a Play GET waits at most
 * SECTION_GENERATION_WAIT_MS before the honest 503 that triggers the
 * labelled client fallback, while generation continues in background.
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
  withWaitBound,
} from './studioAudioFastPath.ts';
import { recordAudioOutcome } from './reliabilityCounters.ts';

/** One segment synthesis bound: a hung provider call must not hold
 *  the whole section (and every Play joined to it) indefinitely. */
export const SEGMENT_SYNTH_TIMEOUT_MS = 20_000;
/** How long a Play GET waits for on-demand generation before the
 *  honest 503 that triggers labelled client fallback. Generation
 *  itself continues in the background and caches for the next Play. */
export const SECTION_GENERATION_WAIT_MS = 7_500;

export interface SegmentSynthResult { buffer: Buffer; providerUsed: string; actualVoiceId: string }
export type SegmentSynthesizer = (
  text: string, speakerId: string, gender: 'male' | 'female', deliveryProfile: string,
  opts?: { forceProvider?: 'edge-neural'; priority?: 'ondemand' | 'prewarm' },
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
    cachedSegments: number; generationWaitMs: number;
  }> {
    const meta = this.audioMemoryCache.get(plan.planHash)?.meta || (await this.readyMeta(plan));
    return {
      ready: Boolean(meta),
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
          return await this.generateNow(plan, priority);
        } finally {
          this.releaseSectionSlot();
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
  ): Promise<SegmentSynthResult | null> {
    const cached = await this.readCachedSegment(plan, seg);
    // A cached segment from the wrong provider family would re-mix a
    // section that must come out Edge-only; re-synthesize those.
    if (cached && (!forceEdge || cached.providerUsed === 'edge-neural')) return cached;
    const substitute = chooseSubstituteSpeaker(
      seg.speakerId, seg.gender, plan.segments.map((x) => x.speakerId));
    const attempts: Array<{ speakerId: string; forceEdge: boolean }> = [
      { speakerId: seg.speakerId, forceEdge },
      { speakerId: seg.speakerId, forceEdge },
      ...(substitute ? [{ speakerId: substitute, forceEdge }] : []),
      ...(forceEdge ? [] : [{ speakerId: seg.speakerId, forceEdge: true }]),
      ...(!forceEdge && substitute ? [{ speakerId: substitute, forceEdge: true }] : []),
    ];
    for (const attempt of attempts) {
      let result: SegmentSynthResult | null = null;
      try {
        const bounded = await withWaitBound(
          this.synthesize(seg.text, attempt.speakerId, seg.gender, seg.deliveryProfile, {
            ...(attempt.forceEdge ? { forceProvider: 'edge-neural' as const } : {}),
            priority,
          }),
          this.segmentTimeoutMs,
        );
        result = bounded.completed ? bounded.value : null;
      } catch { result = null; }
      if (result && result.buffer.length >= 256) {
        if (attempt.speakerId !== seg.speakerId) {
          this.log(`[ListeningAudio] ${plan.setId} section ${plan.section} segment ${seg.index}: ` +
            `${seg.speakerId} failed; substitute speaker ${attempt.speakerId} served ` +
            `(${result.providerUsed} ${result.actualVoiceId})`);
        }
        await this.writeCachedSegment(plan, seg, result);
        return result;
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
  ): Promise<
    | { kind: 'ok'; turns: Array<{ buffer: Buffer; pauseAfterMs?: number }>; providers: Set<string>; voices: Set<string> }
    | { kind: 'mixed'; results: SegmentSynthResult[] }
    | { kind: 'failed'; failedSegments: number }
  > {
    // Bounded-parallel, order preserved, and a failed segment does
    // NOT stop the rest: every finished segment is cached, so even a
    // failed section leaves resumable partial progress behind.
    const results = await mapWithConcurrency(
      plan.segments, this.segmentConcurrency,
      (seg) => this.synthesizeSegmentWithRecovery(plan, seg, forceEdge, priority),
    );
    const failedSegments = results.filter((r) => !r).length;
    if (failedSegments > 0) return { kind: 'failed', failedSegments };
    const ok = results as SegmentSynthResult[];
    const providers = new Set(ok.map((r) => r.providerUsed));
    const families = new Set([...providers].map((p) => (p.startsWith('gemini') ? 'gemini' : p)));
    if (families.size > 1) return { kind: 'mixed', results: ok };
    return {
      kind: 'ok',
      turns: ok.map((r, i) => ({ buffer: r.buffer, pauseAfterMs: plan.segments[i].pauseAfterMs })),
      providers,
      voices: new Set(ok.map((r) => r.actualVoiceId)),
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
  ): Promise<{ turns: Array<{ buffer: Buffer; pauseAfterMs?: number }>; providers: Set<string>; voices: Set<string> }> {
    const converted = await mapWithConcurrency(
      plan.segments, this.segmentConcurrency, async (seg, i) => {
        if (results[i].providerUsed === 'edge-neural') return results[i];
        // Bypass the segment cache (it holds the non-Edge copy).
        const substitute = chooseSubstituteSpeaker(
          seg.speakerId, seg.gender, plan.segments.map((x) => x.speakerId));
        for (const speakerId of [seg.speakerId, substitute].filter(Boolean) as string[]) {
          try {
            const bounded = await withWaitBound(
              this.synthesize(seg.text, speakerId, seg.gender, seg.deliveryProfile,
                { forceProvider: 'edge-neural', priority }),
              this.segmentTimeoutMs,
            );
            const result = bounded.completed ? bounded.value : null;
            if (result && result.buffer.length >= 256) {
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
    };
  }

  private async generateNow(
    plan: ListeningSectionPlan,
    priority: 'ondemand' | 'prewarm' = 'ondemand',
  ): Promise<SectionAudioMeta | null> {
    const cached = this.audioMemoryCache.get(plan.planHash);
    if (cached) return cached.meta;
    const existing = await this.readyMeta(plan);
    if (existing) return existing;
    // Decide the provider family ONCE per section. When Gemini quota
    // is in backoff the hint forces Edge for every segment up front.
    // Segment-level recovery (retry / substitute / forced Edge) runs
    // inside synthesizeSection either way, so a forced-Edge section
    // with one bad voice recovers in place instead of failing whole
    // (the Set 16/17 audit failure: Edge healthy, section 0/2).
    const forceEdgeFirst = this.providerHint?.() === 'edge-neural';
    const attempt = await this.synthesizeSection(plan, forceEdgeFirst, priority);
    let ready: { turns: Array<{ buffer: Buffer; pauseAfterMs?: number }>; providers: Set<string>; voices: Set<string> } | null = null;
    if (attempt.kind === 'ok') {
      ready = attempt;
    } else if (attempt.kind === 'mixed') {
      this.log(`[ListeningAudio] ${plan.setId} section ${plan.section}: mixed providers ` +
        '(Gemini quota died mid-section); converting non-Edge segments only');
      ready = await this.convertSectionToEdge(plan, attempt.results, priority);
    } else {
      this.log(`[ListeningAudio] ${plan.setId} section ${plan.section}: ` +
        `${attempt.failedSegments}/${plan.segments.length} segments failed after recovery; ` +
        `${await this.cachedSegmentCount(plan)} cached segments kept for resume`);
    }
    if (!ready) {
      recordAudioOutcome('listeningGeneration', false);
      return null;
    }
    const mastered = await this.stitch(ready.turns); // ffmpeg loudnorm I=-16 TP=-1.5 in server stitcher
    if (!mastered || mastered.length < 4096) {
      recordAudioOutcome('listeningGeneration', false);
      return null;
    }
    recordAudioOutcome('listeningGeneration', true, [...ready.providers][0] || null);
    const meta: SectionAudioMeta = {
      planHash: plan.planHash,
      audioSha256: crypto.createHash('sha256').update(mastered).digest('hex'),
      bytes: mastered.length, providers: [...ready.providers], voices: [...ready.voices],
      generatedAt: new Date().toISOString(), segmentCount: plan.segments.length,
    };
    const tmp = `${this.fileFor(plan)}.tmp-${process.pid}`;
    await fs.promises.writeFile(tmp, mastered);
    await fs.promises.rename(tmp, this.fileFor(plan)); // atomic publish
    await fs.promises.writeFile(this.metaFor(plan), JSON.stringify(meta, null, 2));
    this.rememberAudio(plan, mastered, meta);
    await this.clearSegmentCache(plan);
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
      // The daily budget exists to protect Gemini TTS quota. When
      // Gemini is in quota backoff and Edge will serve the whole
      // section (provider hint), prewarm burns no Gemini quota, so
      // the cap must not leave every section cold for first Play —
      // that is exactly the cold-cache failure behind audit 6.7.
      // An explicit budget of 0 still disables prewarm entirely.
      const edgeServing = this.providerHint?.() === 'edge-neural';
      const effectiveBudget = edgeServing && this.prewarmBudget > 0
        ? Infinity : this.prewarmBudget;
      const decision = planPrewarmBudget(
        this.readBudgetState().segmentsUsed, effectiveBudget, plan.segments.length);
      if (!decision.allowed) {
        skipped++;
        this.log(`[ListeningAudio] prewarm SKIP ${plan.setId} section ${plan.section} ` +
          `(${plan.segments.length} segments): daily prewarm budget exhausted ` +
          `(remaining ${decision.remainingBefore}/${effectiveBudget} segments today); ` +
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
