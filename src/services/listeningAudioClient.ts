/**
 * Client for the pre-generated listening audio library.
 * One mastered MP3 per section: exam mode plays it once (no seek/replay),
 * practice mode may replay/seek. Downloaded sections live in Cache
 * Storage so the offline pack works without live TTS.
 */
import { withListeningPreflightBound } from '../utils/listeningPreflight';

// v5 (2026-12-29 robotic verdict): v4 offline entries hold
// sections mastered under the old extreme prosody/formant chain
// under the same unversioned URL; a new namespace abandons them
// instead of replaying robotic audio forever.
export const LISTENING_AUDIO_CACHE = 'bandsprint-listening-audio-v6';

export function listeningAudioUrl(setId: string, section: number): string {
  return `/api/listening-audio/${encodeURIComponent(setId)}/${section}.mp3`;
}

/** Prove/mint the session cookie via the unified deduped ensure
 *  before cookie-authenticated listening-library requests. Failure is
 *  not fatal here: the request still runs and its status surfaces. */
async function ensureListeningSession(): Promise<void> {
  if (typeof window === 'undefined') return;
  // Status preflight is bounded and never a gate: manifest, offline
  // download and section Play proceed on timeout/failure and surface
  // the real request status instead of hanging on the ensure.
  const preflight = await withListeningPreflightBound(async () => {
    const auth = await import('./authService');
    return auth.ensureServerSessionOnce();
  });
  if (!preflight.completed) {
    console.warn('[listeningAudioClient] Session preflight did not complete; continuing');
  } else if (!preflight.value.ok) {
    console.warn('[listeningAudioClient] Session ensure failed:', preflight.value.reason);
  }
}

/** Bearer fallback for mobile PWAs where the session cookie is
 *  dropped/blocked: server extractAuthUser accepts either transport,
 *  but cookie-only listening requests 401'd into robotic device
 *  speech on OPPO-class installs. */
export async function listeningAuthHeaders(): Promise<Record<string, string>> {
  try {
    const auth = await import('./authService');
    const token = auth.getStoredSessionToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch { return {}; }
}

export interface ListeningManifestSection {
  setId: string; section: number; planHash: string; status: string; audioUrl: string; estimatedSeconds: number;
  /** Ready file is formant-degraded fallback: playable, not studio. */
  degraded?: boolean;
  quality?: 'studio' | 'degraded-fallback' | 'pending';
}

/** How long a cached degraded section may serve before the client
 *  revalidates against the server (which auto-upgrades its copy).
 *  Mirrors the server DEGRADED_SECTION_UPGRADE_AFTER_MS. */
export const DEGRADED_SECTION_CLIENT_TTL_MS = 30 * 60 * 1000;
const OFFLINE_META_KEY = 'bandsprint-listening-offline-meta-v1';
interface OfflineSectionMeta { degraded: boolean; storedAt: number }
function readOfflineMeta(): Record<string, OfflineSectionMeta> {
  try { return JSON.parse(localStorage.getItem(OFFLINE_META_KEY) || '{}'); } catch { return {}; }
}
function writeOfflineMeta(url: string, meta: OfflineSectionMeta): void {
  try {
    const all = readOfflineMeta(); all[url] = meta;
    localStorage.setItem(OFFLINE_META_KEY, JSON.stringify(all));
  } catch { /* metadata is best-effort; audio itself is in Cache Storage */ }
}
export function offlineSectionMeta(
  setId: string, section: number,
): OfflineSectionMeta | null {
  if (typeof localStorage === 'undefined') return null;
  return readOfflineMeta()[listeningAudioUrl(setId, section)] || null;
}
/** Pure: a cached entry needs re-download when it is degraded (or of
 *  unknown legacy quality) and the server now serves clean audio, or
 *  when a degraded entry is past its TTL. Clean entries never churn. */
export function offlineEntryNeedsUpgrade(
  cached: OfflineSectionMeta | null, serverDegraded: boolean | null, nowMs: number,
): boolean {
  if (cached && !cached.degraded) return false;
  if (serverDegraded === false) return true;
  return Boolean(cached?.degraded
    && nowMs - cached.storedAt >= DEGRADED_SECTION_CLIENT_TTL_MS);
}
export async function fetchListeningManifest(): Promise<ListeningManifestSection[]> {
  await ensureListeningSession();
  const res = await fetch('/api/listening-audio/manifest', { credentials: 'include', headers: await listeningAuthHeaders() });
  if (!res.ok) throw new Error(`Listening manifest ${res.status}`);
  return (await res.json()).sections || [];
}

/** Download sections into Cache Storage for offline use. Returns
 *  honest counts: `downloaded` is playable, `degraded` the labelled
 *  formant-fallback subset, `downloadedClean` the studio subset.
 *  A degraded (or legacy unlabelled) cached entry is re-downloaded
 *  once the server copy has auto-upgraded, instead of the offline
 *  pack replaying degraded audio forever. */
export async function downloadListeningOfflinePack(
  sections: Array<{ setId: string; section: number; degraded?: boolean }>,
  onProgress?: (done: number, total: number) => void,
): Promise<{
  downloaded: number; downloadedClean: number; degraded: number;
  failed: number; total: number; persistent: boolean;
}> {
  const empty = { downloaded: 0, downloadedClean: 0, degraded: 0, failed: sections.length, total: sections.length, persistent: false };
  if (typeof caches === 'undefined') return empty;
  await ensureListeningSession();
  // Ask the browser not to evict the pack under storage pressure;
  // without this the "persistent" offline cache is best-effort only.
  let persistent = false;
  try { persistent = await navigator.storage?.persist?.() ?? false; } catch { /* best effort */ }
  const cache = await caches.open(LISTENING_AUDIO_CACHE);
  let downloaded = 0, degraded = 0, failed = 0;
  for (const [i, s] of sections.entries()) {
    try {
      const url = listeningAudioUrl(s.setId, s.section);
      const existing = await cache.match(url);
      const meta = offlineSectionMeta(s.setId, s.section);
      const serverDegraded = typeof s.degraded === 'boolean' ? s.degraded : null;
      if (!existing || offlineEntryNeedsUpgrade(meta, serverDegraded, Date.now())) {
        const res = await fetch(url, { credentials: 'include', headers: await listeningAuthHeaders() });
        // Only a full 200 body may enter the offline cache; a 206
        // partial would poison offline playback with a truncated file.
        if (res.status !== 200) throw new Error(String(res.status));
        const isDegraded = Boolean(res.headers.get('x-listening-degraded'))
          || (res.headers.get('x-listening-providers') || '').includes('translate-tts-fallback');
        await cache.put(url, res.clone());
        writeOfflineMeta(url, { degraded: isDegraded, storedAt: Date.now() });
        if (isDegraded) degraded++;
      } else if (meta?.degraded) {
        degraded++;
      } else if (!meta && serverDegraded) {
        // Legacy unlabelled entry, server says degraded: label it now
        // so the next pack update can upgrade it.
        writeOfflineMeta(url, { degraded: true, storedAt: Date.now() });
        degraded++;
      }
      downloaded++;
    } catch { failed++; }
    onProgress?.(i + 1, sections.length);
  }
  return {
    downloaded, downloadedClean: downloaded - degraded, degraded,
    failed, total: sections.length, persistent,
  };
}

export async function cachedListeningBlob(setId: string, section: number): Promise<Blob | null> {
  if (typeof caches === 'undefined') return null;
  const hit = await (await caches.open(LISTENING_AUDIO_CACHE)).match(listeningAudioUrl(setId, section));
  return hit ? hit.blob() : null;
}

/** Cached section + its quality label. A stale degraded entry is
 *  still returned (offline it beats the device voice); callers with
 *  network should prefer the server copy, which auto-upgrades. */
export async function cachedListeningSection(
  setId: string, section: number,
): Promise<{ blob: Blob; degraded: boolean; staleDegraded: boolean } | null> {
  const blob = await cachedListeningBlob(setId, section);
  if (!blob) return null;
  const meta = offlineSectionMeta(setId, section);
  const degraded = Boolean(meta?.degraded);
  return {
    blob, degraded,
    staleDegraded: degraded
      && Date.now() - (meta?.storedAt || 0) >= DEGRADED_SECTION_CLIENT_TTL_MS,
  };
}

export interface PlaySectionOptions {
  mode: 'exam' | 'practice';
  onStart?: () => void; onComplete?: () => void; onError?: (e: Error) => void;
  /** Fired when the section about to play is labelled degraded
   *  fallback audio, so UI never presents it as studio-ready. */
  onDegraded?: () => void;
}
const examPlayed = new Set<string>();
let current: HTMLAudioElement | null = null;

/**
 * Play a pre-generated section. Exam: once per attempt key, no seek.
 * Returns false when unavailable (caller falls back to live dialogue TTS).
 */
export async function playListeningSection(
  setId: string, section: number, attemptKey: string, opts: PlaySectionOptions,
): Promise<boolean> {
  const key = `${attemptKey}:${setId}:${section}`;
  if (opts.mode === 'exam' && examPlayed.has(key)) { opts.onError?.(new Error('Exam audio plays once only.')); return true; }
  try {
    const cached = await cachedListeningSection(setId, section);
    // Stale degraded cache + network: play the server copy (it may
    // have auto-upgraded; if not, it serves the same labelled file).
    // Offline, the degraded file still beats the device voice.
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    const blob = cached && !(cached.staleDegraded && online) ? cached.blob : null;
    if (blob && cached?.degraded) opts.onDegraded?.();
    if (!blob) await ensureListeningSession();
    let src = blob ? URL.createObjectURL(blob) : listeningAudioUrl(setId, section);
    let objectUrl = blob ? src : null;
    const audio = new Audio(src);
    audio.preload = 'auto';
    (audio as any).playsInline = true;
    audio.setAttribute('playsinline', 'true');
    audio.setAttribute('webkit-playsinline', 'true');
    // Exam once-only is enforced by examPlayed above and by never
    // exposing this element (no seek UI); a 'seeking' handler that
    // rewrote currentTime to itself locked nothing.
    current?.pause(); current = audio;
    let playbackStarted = false;
    const attemptPlay = () => new Promise<void>((resolve, reject) => {
        let settled = false;
        let started = false;
        // Bounded start: a generation-wait GET that never produces
        // sound must fail into the caller's labelled fallback within
        // a bound, never hang or silently reset to Ready.
        const startTimer = setTimeout(() => {
          if (settled || started) return;
          settled = true;
          try { audio.pause(); } catch {}
          reject(new Error('Pre-generated listening audio did not start in time'));
        }, 45000);
        const settle = (fn: () => void) => {
          if (settled) return;
          settled = true;
          clearTimeout(startTimer);
          fn();
        };
        audio.onplaying = () => {
          started = true;
          playbackStarted = true;
          clearTimeout(startTimer);
          if (opts.mode === 'exam') examPlayed.add(key);
          opts.onStart?.();
        };
        audio.onended = () => settle(() => { opts.onComplete?.(); resolve(); });
        audio.onerror = () =>
          settle(() => reject(new Error('Pre-generated listening audio unavailable')));
        audio.onabort = () =>
          settle(() => reject(new Error('Pre-generated listening audio load interrupted')));
        audio.play().catch((err) => settle(() => reject(err)));
      });
    try {
      try {
        await attemptPlay();
      } catch (firstErr) {
        // Direct <audio src> cannot send Authorization: on a mobile
        // PWA with a dropped cookie it 401s. Retry once via an
        // authenticated fetch -> Blob URL before giving up to the
        // labelled device-voice fallback. Exam once-only is safe:
        // examPlayed is only stamped on 'playing', which never fired.
        if (blob || playbackStarted) throw firstErr;
        const res = await fetch(listeningAudioUrl(setId, section), {
          credentials: 'include', headers: await listeningAuthHeaders(),
        });
        if (!res.ok) throw firstErr;
        if (res.headers.get('x-listening-degraded')
          || (res.headers.get('x-listening-providers') || '').includes('translate-tts-fallback')) {
          opts.onDegraded?.();
        }
        const retryBlob = await res.blob();
        if (!retryBlob.size) throw firstErr;
        src = URL.createObjectURL(retryBlob);
        objectUrl = src;
        audio.src = src;
        await attemptPlay();
      }
    } finally {
      if (objectUrl) { try { URL.revokeObjectURL(objectUrl); } catch {} }
      if (current === audio) current = null;
    }
    return true;
  } catch (e) {
    if (opts.mode === 'exam') examPlayed.delete(key);
    opts.onError?.(e as Error);
    return false;
  }
}
export function stopListeningSection() { current?.pause(); current = null; }

export interface StudioAudioPreflight {
  ready?: boolean;
  readyClean?: boolean;
  degraded?: boolean;
  quality?: 'studio' | 'degraded-fallback' | 'pending';
  upgradeDue?: boolean;
  generating?: boolean;
  cachedSegments?: number;
  segmentCount?: number;
  providers?: string[];
  studio?: {
    serving: 'gemini' | 'edge' | 'unavailable';
    edgePrimary: boolean;
    gemini: { state: string; retryAfterMs: number; backoffUntil: string | null };
    edge: { state: string; circuitOpenUntil: string | null };
  };
}

/**
 * Preflight status for one section + which provider is serving
 * (Gemini vs Edge-primary during quota backoff). Never throws and
 * never gates playback: null means "unknown, just press play".
 */
export async function fetchListeningSectionStatus(
  setId: string, section: number,
): Promise<StudioAudioPreflight | null> {
  try {
    await ensureListeningSession();
    const res = await fetch(
      `/api/listening-audio/${encodeURIComponent(setId)}/${section}/status`,
      { credentials: 'include', headers: await listeningAuthHeaders() },
    );
    if (!res.ok) return null;
    return (await res.json()) as StudioAudioPreflight;
  } catch {
    return null;
  }
}

const prewarmInFlight = new Set<string>();
/**
 * Warm one section ahead of Play (fired when the part is shown).
 * Server generation is deduped; by tap time the file is cached
 * (starts <2s) or already generating at on-demand priority.
 * Fire-and-forget: failure never blocks or errors the player.
 */
export function prewarmListeningSection(setId: string, section: number, force = false): void {
  const key = `${setId}:${section}`;
  if (prewarmInFlight.has(key) && !force) return;
  prewarmInFlight.add(key);
  void (async () => {
    try {
      await ensureListeningSession();
      await fetch(
        `/api/listening-audio/${encodeURIComponent(setId)}/${section}/prewarm`,
        { method: 'POST', credentials: 'include', headers: await listeningAuthHeaders() },
      );
    } catch { /* warming is best-effort */ } finally {
      // Allow a later re-warm (e.g. after a failed generation) but
      // not a request storm from re-renders.
      setTimeout(() => prewarmInFlight.delete(key), 30_000);
    }
  })();
}

export type StudioPrepareOutcome = 'ready' | 'timeout' | 'unavailable' | 'cancelled';
export interface StudioPrepareProgress {
  cachedSegments: number;
  segmentCount: number;
  generating: boolean;
  waitedMs: number;
  degraded: boolean;
}
export interface WaitForSectionDeps {
  fetchStatus?: (setId: string, section: number) => Promise<StudioAudioPreflight | null>;
  triggerPrewarm?: (setId: string, section: number) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/**
 * Play = wait for the pre-generated file, not live synthesis
 * (audit 6.6). Polls section status (the status route also kicks /
 * resumes generation server-side), reports honest segment progress,
 * and resolves 'ready' the moment the mastered file exists so the
 * caller auto-starts it on the element primed at tap time. Only the
 * generous timeout — or repeated status failures (auth/network,
 * where the file GET would fail too) — sends the caller to its
 * labelled fallback. Deps are injectable for tests.
 */
export async function waitForListeningSectionReady(
  setId: string,
  section: number,
  opts: {
    timeoutMs?: number;
    pollMs?: number;
    onProgress?: (p: StudioPrepareProgress) => void;
    /** Quality of the ready file, reported separately from readiness:
     *  true = labelled degraded fallback, not studio audio. */
    onReadyQuality?: (degraded: boolean) => void;
    isCancelled?: () => boolean;
  } = {},
  deps: WaitForSectionDeps = {},
): Promise<StudioPrepareOutcome> {
  const timeoutMs = opts.timeoutMs ?? 90_000;
  const pollMs = opts.pollMs ?? 2_000;
  const fetchStatus = deps.fetchStatus ?? fetchListeningSectionStatus;
  const triggerPrewarm = deps.triggerPrewarm
    ?? ((id: string, sec: number) => prewarmListeningSection(id, sec, true));
  const sleep: (ms: number) => Promise<void> = deps.sleep
    ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }));
  const now = deps.now ?? (() => Date.now());
  const startedAt = now();
  let statusFailures = 0;
  let lastTriggerAt = -Infinity;
  for (;;) {
    if (opts.isCancelled?.()) return 'cancelled';
    const waitedMs = now() - startedAt;
    const status = await fetchStatus(setId, section).catch((): null => null);
    if (opts.isCancelled?.()) return 'cancelled';
    if (status?.ready) {
      opts.onReadyQuality?.(Boolean(status.degraded
        || status.providers?.includes('translate-tts-fallback')));
      return 'ready';
    }
    if (!status) {
      statusFailures += 1;
      // ~4 failed polls: status and file share auth/transport, so
      // waiting the full bound would only delay the labelled fallback.
      if (statusFailures >= 4) return 'unavailable';
    } else {
      statusFailures = 0;
      opts.onProgress?.({
        cachedSegments: status.cachedSegments ?? 0,
        segmentCount: status.segmentCount ?? 0,
        generating: Boolean(status.generating),
        waitedMs,
        degraded: Boolean(status.degraded),
      });
      // Not ready and not generating = generation failed or never
      // started: re-trigger (resumes from segment cache), throttled.
      if (!status.generating && waitedMs - lastTriggerAt >= 10_000) {
        lastTriggerAt = waitedMs;
        triggerPrewarm(setId, section);
      }
    }
    if (now() - startedAt >= timeoutMs) return 'timeout';
    await sleep(Math.min(pollMs, Math.max(0, timeoutMs - (now() - startedAt))));
  }
}
