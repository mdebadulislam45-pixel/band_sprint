/**
 * VOICE WAVE3 — playback arbiter: the single owner of audible speech.
 *
 * Every speech path (exam dialogue, examiner prompts, Barnaby, practice
 * pronunciation, Bangla cues, device-voice fallback) acquires ownership
 * here before making sound. Rules:
 *
 * - One owner at a time: acquiring preempts the previous owner by calling
 *   its registered stop callback, so two voices never overlap.
 * - Exam audio is locked: a lower-priority owner (Barnaby, practice,
 *   Bangla, device) cannot preempt or stop exam playback. Only exam /
 *   examiner transitions may take over from exam audio.
 * - Stop is owner-scoped: `stopOwner('barnaby')` is a no-op while exam
 *   audio owns playback, so Barnaby's stop can never kill an exam.
 * - Examiner acquisition stops Barnaby (preemption), as required.
 *
 * The arbiter is transport-agnostic: owners register how to stop
 * themselves (pause element, cancel synthesis, abort fetch).
 */

export type PlaybackOwner =
  | 'exam'
  | 'examiner'
  | 'practice'
  | 'bangla'
  | 'device'
  | 'barnaby';

export const PLAYBACK_OWNER_PRIORITY: Record<PlaybackOwner, number> = {
  exam: 100,
  examiner: 80,
  practice: 50,
  bangla: 50,
  device: 50,
  barnaby: 40
};

export interface PlaybackLease {
  owner: PlaybackOwner;
  /** Monotonic token; stale leases cannot release a newer owner. */
  token: number;
  release: () => void;
  isCurrent: () => boolean;
}

interface ActivePlayback {
  owner: PlaybackOwner;
  token: number;
  stop: () => void;
}

let active: ActivePlayback | null = null;
let nextToken = 1;
const listeners = new Set<(owner: PlaybackOwner | null) => void>();

function notify(): void {
  const owner = active?.owner ?? null;
  listeners.forEach((fn) => {
    try {
      fn(owner);
    } catch {}
  });
}

export function getActivePlaybackOwner(): PlaybackOwner | null {
  return active?.owner ?? null;
}

export function subscribePlaybackOwner(
  fn: (owner: PlaybackOwner | null) => void
): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * True when `requester` may take over from `current`. Exam playback is
 * locked against everything except exam/examiner transitions; all other
 * owners yield to the latest explicit user action.
 */
export function canPreemptPlayback(
  requester: PlaybackOwner,
  current: PlaybackOwner | null
): boolean {
  if (!current) return true;
  if (current === 'exam' && requester !== 'exam' && requester !== 'examiner') {
    return false;
  }
  return true;
}

/**
 * Acquire audible-speech ownership. Returns a lease, or null when exam
 * audio is locked and the requester may not interrupt it — the caller
 * must then stay silent (and say so) instead of overlapping.
 * `stop` is invoked if a later owner preempts this lease.
 */
export function acquirePlayback(
  owner: PlaybackOwner,
  stop: () => void
): PlaybackLease | null {
  if (active && !canPreemptPlayback(owner, active.owner)) {
    return null;
  }
  const previous = active;
  const token = nextToken++;
  active = { owner, token, stop };
  notify();
  if (previous && previous.token !== token) {
    try {
      previous.stop();
    } catch {}
  }
  const lease: PlaybackLease = {
    owner,
    token,
    release: () => {
      if (active && active.token === token) {
        active = null;
        notify();
      }
    },
    isCurrent: () => Boolean(active && active.token === token)
  };
  return lease;
}

/**
 * Stop playback only if `owner` currently owns it. Returns true when
 * something was stopped. This is what makes Barnaby's stop harmless
 * during exam audio.
 */
export function stopPlaybackOwner(owner: PlaybackOwner): boolean {
  if (!active || active.owner !== owner) return false;
  const current = active;
  active = null;
  notify();
  try {
    current.stop();
  } catch {}
  return true;
}

/**
 * Stop whoever owns playback, unless exam audio is locked and `force`
 * is not set. Generic UI stop buttons use the non-force form; exam
 * teardown / route changes pass force.
 */
export function stopActivePlayback(options?: { force?: boolean }): boolean {
  if (!active) return false;
  if (active.owner === 'exam' && !options?.force) return false;
  const current = active;
  active = null;
  notify();
  try {
    current.stop();
  } catch {}
  return true;
}

/** Test hook: forget ownership without invoking stop callbacks. */
export function resetPlaybackArbiterForTesting(): void {
  active = null;
  notify();
}
