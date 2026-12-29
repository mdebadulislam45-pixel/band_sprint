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
export const LISTENING_AUDIO_CACHE = 'bandsprint-listening-audio-v5';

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

export interface ListeningManifestSection {
  setId: string; section: number; planHash: string; status: string; audioUrl: string; estimatedSeconds: number;
}
export async function fetchListeningManifest(): Promise<ListeningManifestSection[]> {
  await ensureListeningSession();
  const res = await fetch('/api/listening-audio/manifest', { credentials: 'include' });
  if (!res.ok) throw new Error(`Listening manifest ${res.status}`);
  return (await res.json()).sections || [];
}

/** Download sections into Cache Storage for offline use. Returns honest counts. */
export async function downloadListeningOfflinePack(
  sections: Array<{ setId: string; section: number }>,
  onProgress?: (done: number, total: number) => void,
): Promise<{ downloaded: number; failed: number; total: number }> {
  if (typeof caches === 'undefined') return { downloaded: 0, failed: sections.length, total: sections.length };
  await ensureListeningSession();
  const cache = await caches.open(LISTENING_AUDIO_CACHE);
  let downloaded = 0, failed = 0;
  for (const [i, s] of sections.entries()) {
    try {
      const url = listeningAudioUrl(s.setId, s.section);
      if (!(await cache.match(url))) {
        const res = await fetch(url, { credentials: 'include' });
        // Only a full 200 body may enter the offline cache; a 206
        // partial would poison offline playback with a truncated file.
        if (res.status !== 200) throw new Error(String(res.status));
        await cache.put(url, res.clone());
      }
      downloaded++;
    } catch { failed++; }
    onProgress?.(i + 1, sections.length);
  }
  return { downloaded, failed, total: sections.length };
}

export async function cachedListeningBlob(setId: string, section: number): Promise<Blob | null> {
  if (typeof caches === 'undefined') return null;
  const hit = await (await caches.open(LISTENING_AUDIO_CACHE)).match(listeningAudioUrl(setId, section));
  return hit ? hit.blob() : null;
}

export interface PlaySectionOptions {
  mode: 'exam' | 'practice';
  onStart?: () => void; onComplete?: () => void; onError?: (e: Error) => void;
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
    const blob = await cachedListeningBlob(setId, section);
    if (!blob) await ensureListeningSession();
    const src = blob ? URL.createObjectURL(blob) : listeningAudioUrl(setId, section);
    const audio = new Audio(src);
    audio.preload = 'auto';
    // Exam once-only is enforced by examPlayed above and by never
    // exposing this element (no seek UI); a 'seeking' handler that
    // rewrote currentTime to itself locked nothing.
    current?.pause(); current = audio;
    try {
      await new Promise<void>((resolve, reject) => {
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
    } finally {
      if (blob) { try { URL.revokeObjectURL(src); } catch {} }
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
      { credentials: 'include' },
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
        { method: 'POST', credentials: 'include' },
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
    if (status?.ready) return 'ready';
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
