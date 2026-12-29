/**
 * Toast gate for CD Exam Mock rooms.
 *
 * A toast is app chrome: in a strict timed room it covers exam
 * controls, breaks concentration, and (for the reauth variant) invites
 * a click that leaves the test. So while a CD exam is active
 * (exam route or active exam overlay — App's `hideExamChrome`):
 *
 * - informational toasts are suppressed outright. Deferring them
 *   would surface stale messages ("Sections run in order…", voice
 *   fallback labels) minutes later, after the moment they described.
 * - the actionable reauth toast is deferred, not dropped: session
 *   confirmation still matters once the candidate leaves the room.
 *   Only the latest deferred request is kept.
 *
 * A toast already on screen when the exam starts is hidden by the
 * same gate at render time in App, and its dismiss timer keeps
 * running, so it never reappears mid-exam.
 */
export type ToastAction = 'reauth' | null;

export interface ToastRequest {
  message: string;
  action: ToastAction;
}

export type ToastGateDecision = 'show' | 'suppress' | 'defer';

export function toastGateDecision(
  examActive: boolean,
  action: ToastAction | undefined
): ToastGateDecision {
  if (!examActive) return 'show';
  return action === 'reauth' ? 'defer' : 'suppress';
}

/**
 * One-slot deferred queue: enqueue replaces any earlier deferred
 * request (only the newest actionable toast is worth showing after
 * the exam); take() returns it once and clears the slot.
 */
export class DeferredToastQueue {
  private pending: ToastRequest | null = null;

  enqueue(request: ToastRequest): void {
    this.pending = request;
  }

  take(): ToastRequest | null {
    const request = this.pending;
    this.pending = null;
    return request;
  }

  peek(): ToastRequest | null {
    return this.pending;
  }
}

/**
 * Route scoping (audit 6.4): a toast belongs to the route that raised
 * it. A voice-fallback toast raised in Listening leaked onto Profile
 * after navigation, describing a moment on another page. Informational
 * toasts dismiss on any route change away from their origin; the
 * actionable reauth toast survives navigation (it is deferred across
 * the exam exit by design) and keeps its own longer timer.
 */
export function shouldDismissToastOnRouteChange(
  originPath: string | null | undefined,
  currentPath: string | null | undefined,
  action: ToastAction | undefined
): boolean {
  if (action === 'reauth') return false;
  if (!originPath || !currentPath) return false;
  return originPath !== currentPath;
}
