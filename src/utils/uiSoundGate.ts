/**
 * UI sound gate (Part D). Pure predicate so the rule is testable
 * without a browser: subtle WebAudio UI sounds may play only when the
 * learner opted in (off by default) AND nothing exam- or audio-critical
 * is happening. Never during a CD exam, never on a listening route,
 * never over playing listening/TTS audio, never on a partner call.
 */

export interface UiSoundContext {
  /** Learner opt-in. Default false — see parseUiSoundPreference. */
  enabled: boolean;
  pathname: string | null | undefined;
  /** Active exam overlay flag (__BANDSPRINT_ACTIVE_EXAM__). */
  examActive: boolean;
  /** Listening/TTS audio currently playing or loading. */
  audioPlaying: boolean;
}

export type UiSoundBlockReason =
  | 'disabled'
  | 'exam-active'
  | 'exam-route'
  | 'listening-route'
  | 'partner-call'
  | 'audio-playing';

export interface UiSoundDecision {
  play: boolean;
  reason: UiSoundBlockReason | null;
}

/** Off by default: only an explicit stored 'true' opts in. */
export function parseUiSoundPreference(raw: string | null | undefined): boolean {
  return raw === 'true';
}

function normalize(pathname: string | null | undefined): string {
  const p = (pathname || '/').split('?')[0].split('#')[0].toLowerCase();
  return p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p;
}

export function isExamRoute(pathname: string | null | undefined): boolean {
  const p = normalize(pathname);
  return p.endsWith('/exam') || p.includes('/exam/') || p.includes('cd-exam');
}

export function isListeningRoute(pathname: string | null | undefined): boolean {
  const p = normalize(pathname);
  return p === '/practice/listening' || p.startsWith('/practice/listening/');
}

export function shouldPlayUiSound(ctx: UiSoundContext): UiSoundDecision {
  if (!ctx.enabled) return { play: false, reason: 'disabled' };
  if (ctx.examActive) return { play: false, reason: 'exam-active' };
  if (isExamRoute(ctx.pathname)) return { play: false, reason: 'exam-route' };
  if (isListeningRoute(ctx.pathname)) return { play: false, reason: 'listening-route' };
  if (normalize(ctx.pathname) === '/learn/coaches/partners/call') {
    return { play: false, reason: 'partner-call' };
  }
  if (ctx.audioPlaying) return { play: false, reason: 'audio-playing' };
  return { play: true, reason: null };
}
