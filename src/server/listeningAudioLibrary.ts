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

export interface SegmentSynthResult { buffer: Buffer; providerUsed: string; actualVoiceId: string }
export type SegmentSynthesizer = (
  text: string, speakerId: string, gender: 'male' | 'female', deliveryProfile: string,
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
}

interface BudgetState { date: string; segmentsUsed: number }

export class ListeningAudioLibrary {
  private plans: ListeningSectionPlan[];
  private inflight = new Map<string, Promise<SectionAudioMeta | null>>();
  private queue: Promise<unknown> = Promise.resolve();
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
    for (const plan of this.plans) if (await this.readyMeta(plan)) ready.add(plan.planHash);
    return {
      ...buildListeningAudioManifest(this.plans, ready),
      ready: ready.size,
      pending: this.plans.length - ready.size,
      prewarmBudget: this.prewarmBudgetStatus(),
    };
  }
  /** Generate (or return cached) mastered MP3 for one section. Deduped.
   *  On-demand generation is deliberately NOT prewarm-budget-capped. */
  generate(plan: ListeningSectionPlan): Promise<SectionAudioMeta | null> {
    const key = plan.planHash;
    if (!this.inflight.has(key)) {
      const run = this.queue.then(() => this.generateNow(plan));
      this.queue = run.catch((): null => null);
      this.inflight.set(key, run.finally(() => this.inflight.delete(key)));
    }
    return this.inflight.get(key)!;
  }
  private async generateNow(plan: ListeningSectionPlan): Promise<SectionAudioMeta | null> {
    const existing = await this.readyMeta(plan);
    if (existing) return existing;
    const turns: Array<{ buffer: Buffer; pauseAfterMs?: number }> = [];
    const providers = new Set<string>(); const voices = new Set<string>();
    for (const seg of plan.segments) {
      const result = await this.synthesize(seg.text, seg.speakerId, seg.gender, seg.deliveryProfile);
      if (!result || result.buffer.length < 256) return null; // partial = failure, never served
      providers.add(result.providerUsed); voices.add(result.actualVoiceId);
      turns.push({ buffer: result.buffer, pauseAfterMs: seg.pauseAfterMs });
    }
    const families = new Set([...providers].map((p) => p.startsWith('gemini') ? 'gemini' : p));
    if (families.size > 1) return null; // never bake mixed-provider audio as canonical
    const mastered = await this.stitch(turns); // ffmpeg loudnorm I=-16 TP=-1.5 in server stitcher
    if (!mastered || mastered.length < 4096) return null;
    const meta: SectionAudioMeta = {
      planHash: plan.planHash,
      audioSha256: crypto.createHash('sha256').update(mastered).digest('hex'),
      bytes: mastered.length, providers: [...providers], voices: [...voices],
      generatedAt: new Date().toISOString(), segmentCount: plan.segments.length,
    };
    const tmp = `${this.fileFor(plan)}.tmp-${process.pid}`;
    await fs.promises.writeFile(tmp, mastered);
    await fs.promises.rename(tmp, this.fileFor(plan)); // atomic publish
    await fs.promises.writeFile(this.metaFor(plan), JSON.stringify(meta, null, 2));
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
  }> {
    let ready = 0, failed = 0, skipped = 0;
    const slice = this.plans.slice(0, limit);
    for (const plan of slice) {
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
      (await this.generate(plan)) ? ready++ : failed++;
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
    };
  }
  async readAudio(plan: ListeningSectionPlan): Promise<{ buffer: Buffer; meta: SectionAudioMeta } | null> {
    const meta = (await this.readyMeta(plan)) || (await this.generate(plan));
    if (!meta) return null;
    return { buffer: await fs.promises.readFile(this.fileFor(plan)), meta };
  }
}
