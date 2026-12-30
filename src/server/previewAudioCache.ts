/**
 * Preview-clip audio cache: studio previews, partner Hear/greetings
 * and Barnaby clips as cached FILES (disk + memory), served from
 * cache instead of re-synthesizing against background prewarm.
 *
 * Audit 6.4: 21 studio previews 0 and partners 0/9 while listening
 * prewarm ran and Gemini was in quota backoff, so every preview was
 * an Edge synthesis competing with prewarm. Non-primary (Edge) audio
 * was memory-only with a 10-minute TTL in a shared cache that
 * prewarm segment synthesis flooded and evicted — so repeat previews
 * almost never hit cache and every tap re-entered the provider queue
 * inside a 6.5s deadline.
 *
 * This cache is deliberately NOT the canonical disk cache: only
 * Gemini-primary audio enters that one, so the primary can always
 * recover. Preview clips live in their own directory/namespace
 * (the cache key already carries the forced-Edge provider tag),
 * carry their true provider/voice/fallback labels in metadata, and
 * expire on a TTL. A cached Edge preview is served labelled as the
 * Edge fallback it is — never as primary studio audio.
 */
import fs from 'fs';
import path from 'path';

/** Preview clips are fixed persona lines; a week of reuse is safe
 *  because the key carries persona/voice/profile/text/mastering. */
export const PREVIEW_CLIP_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Formant-degraded preview clips (Edge rate-limited, Gemini quota
 *  exhausted) ARE cached as labelled files — otherwise every Play
 *  Sample / partner Hear re-synthesizes against the rate limit and
 *  lands on the identical device voice — but only 30min max
 *  (stale-revalidated after 15min), so a recovered Edge/Gemini
 *  replaces them quickly. One-liners now refuse degraded outright,
 *  so new degraded preview clips should not be produced at all. */
export const PREVIEW_DEGRADED_CLIP_CACHE_TTL_MS = 30 * 60 * 1000;
export function previewClipTtlMs(providerUsed: string, ttlMs: number): number {
  return providerUsed === 'translate-tts-fallback'
    ? Math.min(ttlMs, PREVIEW_DEGRADED_CLIP_CACHE_TTL_MS)
    : ttlMs;
}
export function isCacheablePreviewProvider(providerUsed: string): boolean {
  return providerUsed === 'edge-neural' || providerUsed === 'translate-tts-fallback';
}
export const PREVIEW_CLIP_MAX_TEXT_CHARS = 1_200;

export interface PreviewClipEntry {
  buffer: Buffer;
  providerUsed: string;
  actualVoiceId: string;
  fallbackStatus: string;
  failureCategory: string;
  stylePromptStatus?: string;
  pitchShiftDisclosure?: string;
  storedAt: number;
}

/**
 * Which requests are preview clips. Pure. The fast-path hint
 * (studio preview / partner Hear) and Barnaby clips qualify;
 * listening-dialogue segments never do (the section file + segment
 * cache own those), and long utterances stay on the normal path.
 */
export function isPreviewClipRequest(options: {
  previewClipHint?: boolean;
  isBarnaby?: boolean;
  deliveryProfile?: string;
  textLength: number;
}): boolean {
  if (options.deliveryProfile === 'listening_dialogue') return false;
  if (options.textLength <= 0 || options.textLength > PREVIEW_CLIP_MAX_TEXT_CHARS) {
    return false;
  }
  return Boolean(options.previewClipHint || options.isBarnaby
    || options.deliveryProfile === 'partner_conversation'
    || options.deliveryProfile === 'barnaby_companion');
}

interface PreviewClipMeta {
  previewClip: true;
  providerUsed: string;
  actualVoiceId: string;
  fallbackStatus: string;
  failureCategory: string;
  stylePromptStatus?: string;
  pitchShiftDisclosure?: string;
  vocalCalibrationVersion: string;
  createdAt: number;
}

export class PreviewClipCache {
  private memory = new Map<string, PreviewClipEntry>();
  private memoryBytes = 0;
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly maxDiskFiles: number;
  private readonly now: () => number;
  private lastDiskPruneAt = 0;
  /** Hashes known (this process) to hold degraded clips, memory or
   *  disk. Snapshot used to count memory only, so after a restart
   *  health reported 0 degraded while degraded files served from
   *  disk. Unknown-until-accessed after restart is stated in the
   *  snapshot field name consumers read. */
  private knownDegraded = new Set<string>();

  constructor(
    private readonly dir: string,
    private readonly masteringVersion: string,
    options: {
      ttlMs?: number;
      maxEntries?: number;
      maxBytes?: number;
      maxDiskFiles?: number;
      now?: () => number;
    } = {},
  ) {
    this.ttlMs = options.ttlMs ?? PREVIEW_CLIP_CACHE_TTL_MS;
    this.maxEntries = options.maxEntries ?? 64;
    this.maxBytes = options.maxBytes ?? 16 * 1024 * 1024;
    this.maxDiskFiles = options.maxDiskFiles ?? 512;
    this.now = options.now ?? Date.now;
  }

  private fileFor(hash: string): string {
    return path.join(this.dir, `${hash}.mp3`);
  }
  private metaFor(hash: string): string {
    return path.join(this.dir, `${hash}.meta.json`);
  }
  private fresh(storedAt: number, providerUsed = 'edge-neural'): boolean {
    return Number.isFinite(storedAt)
      && this.now() - storedAt < previewClipTtlMs(providerUsed, this.ttlMs);
  }

  private remember(hash: string, entry: PreviewClipEntry): void {
    const prev = this.memory.get(hash);
    if (prev) this.memoryBytes -= prev.buffer.length;
    this.memory.delete(hash);
    if (entry.buffer.length > this.maxBytes) return;
    this.memory.set(hash, entry);
    this.memoryBytes += entry.buffer.length;
    while (this.memory.size > this.maxEntries || this.memoryBytes > this.maxBytes) {
      const oldest = this.memory.keys().next().value as string | undefined;
      if (oldest === undefined || oldest === hash) break;
      this.memoryBytes -= this.memory.get(oldest)!.buffer.length;
      this.memory.delete(oldest);
    }
  }

  /** Memory first, then the cached file; either way no provider call. */
  async get(
    hash: string,
  ): Promise<{ entry: PreviewClipEntry; source: 'memory' | 'disk' } | null> {
    const hit = this.memory.get(hash);
    if (hit) {
      if (this.fresh(hit.storedAt, hit.providerUsed)) {
        this.remember(hash, hit); // refresh LRU order
        return { entry: hit, source: 'memory' };
      }
      this.memoryBytes -= hit.buffer.length;
      this.memory.delete(hash);
    }
    try {
      const [buffer, metaRaw] = await Promise.all([
        fs.promises.readFile(this.fileFor(hash)),
        fs.promises.readFile(this.metaFor(hash), 'utf8'),
      ]);
      const meta = JSON.parse(metaRaw) as PreviewClipMeta;
      const valid = buffer.length > 256
        && meta?.previewClip === true
        && meta.vocalCalibrationVersion === this.masteringVersion
        // Only labelled fallbacks are preview-cached (Edge, or
        // formant-degraded Translate on its short TTL); primary
        // audio belongs to the canonical cache. Labels travel with
        // the file, so degraded audio is never replayed AS a
        // persona/studio voice.
        && isCacheablePreviewProvider(meta.providerUsed)
        && typeof meta.actualVoiceId === 'string' && meta.actualVoiceId.length > 0
        && this.fresh(meta.createdAt, meta.providerUsed);
      if (!valid) {
        this.knownDegraded.delete(hash);
        await Promise.all([
          fs.promises.unlink(this.fileFor(hash)).catch(() => {}),
          fs.promises.unlink(this.metaFor(hash)).catch(() => {}),
        ]);
        return null;
      }
      const entry: PreviewClipEntry = {
        buffer,
        providerUsed: meta.providerUsed,
        actualVoiceId: meta.actualVoiceId,
        fallbackStatus: meta.fallbackStatus
          || (meta.providerUsed === 'translate-tts-fallback'
            ? 'degraded-translate-fallback' : 'edge-fallback'),
        failureCategory: meta.failureCategory || 'provider_unavailable',
        stylePromptStatus: meta.stylePromptStatus,
        pitchShiftDisclosure: meta.pitchShiftDisclosure,
        storedAt: meta.createdAt,
      };
      if (entry.providerUsed === 'translate-tts-fallback') this.knownDegraded.add(hash);
      this.remember(hash, entry);
      return { entry, source: 'disk' };
    } catch {
      return null;
    }
  }

  /**
   * Store a synthesized preview clip in memory AND as a file.
   * Returns false (stores nothing) for primary/other providers —
   * primary audio belongs to the canonical cache. Labelled Edge
   * and formant-degraded clips cache here (degraded: short TTL).
   */
  async put(hash: string, entry: PreviewClipEntry): Promise<boolean> {
    if (!isCacheablePreviewProvider(entry.providerUsed) || entry.buffer.length <= 256) {
      return false;
    }
    if (entry.providerUsed === 'translate-tts-fallback') this.knownDegraded.add(hash);
    else this.knownDegraded.delete(hash);
    this.remember(hash, entry);
    try {
      await fs.promises.mkdir(this.dir, { recursive: true });
      const tmp = `${this.fileFor(hash)}.tmp-${process.pid}`;
      await fs.promises.writeFile(tmp, entry.buffer);
      await fs.promises.rename(tmp, this.fileFor(hash)); // atomic publish
      const meta: PreviewClipMeta = {
        previewClip: true,
        providerUsed: entry.providerUsed,
        actualVoiceId: entry.actualVoiceId,
        fallbackStatus: entry.fallbackStatus,
        failureCategory: entry.failureCategory,
        stylePromptStatus: entry.stylePromptStatus,
        pitchShiftDisclosure: entry.pitchShiftDisclosure,
        vocalCalibrationVersion: this.masteringVersion,
        createdAt: entry.storedAt,
      };
      await fs.promises.writeFile(this.metaFor(hash), JSON.stringify(meta));
      void this.pruneDisk();
      return true;
    } catch {
      return false; // memory copy still serves this process
    }
  }

  /** Bound the preview directory: oldest files out past the cap. */
  private async pruneDisk(): Promise<void> {
    const now = this.now();
    if (now - this.lastDiskPruneAt < 10 * 60_000) return;
    this.lastDiskPruneAt = now;
    try {
      const names = (await fs.promises.readdir(this.dir))
        .filter((n) => n.endsWith('.mp3'));
      if (names.length <= this.maxDiskFiles) return;
      const stats = await Promise.all(names.map(async (name) => {
        try {
          const stat = await fs.promises.stat(path.join(this.dir, name));
          return { name, mtimeMs: stat.mtimeMs };
        } catch { return { name, mtimeMs: 0 }; }
      }));
      stats.sort((a, b) => a.mtimeMs - b.mtimeMs);
      for (const { name } of stats.slice(0, names.length - this.maxDiskFiles)) {
        await Promise.all([
          fs.promises.unlink(path.join(this.dir, name)).catch(() => {}),
          fs.promises.unlink(path.join(this.dir, name.replace(/\.mp3$/, '.meta.json')))
            .catch(() => {}),
        ]);
      }
    } catch { /* best effort */ }
  }

  snapshot() {
    return {
      memoryEntries: this.memory.size,
      memoryBytes: this.memoryBytes,
      /** Degraded clips known to this process (memory + disk hits/
       *  writes since boot); a cold restart undercounts until first
       *  access, it never overstates clean. */
      degradedEntries: this.knownDegraded.size,
      ttlMs: this.ttlMs,
      degradedTtlMs: previewClipTtlMs('translate-tts-fallback', this.ttlMs),
    };
  }
}
