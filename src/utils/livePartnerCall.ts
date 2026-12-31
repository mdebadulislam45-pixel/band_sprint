/**
 * Real-time speaking partner call — pure helpers (unit-tested).
 * Transcript deltas accumulate into turns; a correction is produced after
 * each completed user turn, never mid-sentence.
 */
import {
  classifyPartnerUserTurn,
  isIncompleteUserTurn,
  isTranscriptRewrite,
} from './partnerTurnIntent';
import {
  ensureServerSessionOnce,
  getProviderTokensForAudio,
  ENSURE_SERVER_SESSION_TIMEOUT_MS,
  type EnsureServerSessionResult,
} from '../services/authService';
export interface LiveTurn { id: number; role: 'you' | 'partner'; text: string; }

/**
 * Merge one transcript chunk into the text so far.
 * Gemini Live transcription chunks are usually incremental deltas,
 * but the same utterance can also arrive as a cumulative resend
 * ("Lovely" then "Lovely, that flowed well.") or a repeated tail —
 * blindly appending those duplicated the greeting ("LovelyLovely…"
 * / two identical bubbles), which persisted after the turn-merge fix.
 * Returns the merged text and the genuinely new suffix (for the
 * pending-user correction buffer).
 */
export function mergeTranscriptChunk(
  current: string,
  delta: string
): { text: string; appended: string } {
  if (!current) return { text: delta, appended: delta };
  if (!delta) return { text: current, appended: '' };
  // Cumulative resend: chunk already contains everything so far.
  if (delta.startsWith(current)) {
    return { text: delta, appended: delta.slice(current.length) };
  }
  // Exact resend of the whole turn or of its last chunk.
  if (current === delta || (delta.trim().length >= 12 && current.endsWith(delta))) {
    return { text: current, appended: '' };
  }
  // Partial overlap: chunk restarts mid-utterance ("that flowed"
  // resent before " well.") — append only the new suffix. Require a
  // substantial overlap so legitimate repeats ("ha ha") survive.
  const maxOverlap = Math.min(current.length, delta.length - 1);
  for (let k = maxOverlap; k >= 8; k--) {
    if (current.endsWith(delta.slice(0, k))) {
      const appended = delta.slice(k);
      return { text: current + appended, appended };
    }
  }
  return { text: current + delta, appended: delta };
}

export class LiveTranscript {
  turns: LiveTurn[] = [];
  private nextId = 1;
  private pendingUser = '';
  private openRole: 'you' | 'partner' | null = null;
  /** Partner just said "take your time / finish your thought": the
   *  learner's next words complete the SAME turn, they are not a
   *  new answer — and a polished rewrite of the unfinished turn in
   *  that slot is a guessed transcript, never the learner's words. */
  private waitingForCompletion = false;
  /** Append a streaming chunk; merges into the open turn of same role.
   *  After closeTurn() the next chunk starts a NEW turn even for the
   *  same role — merging across a completed turn made a second reply
   *  read as a duplicate of the first ("Lovely…" greeting + reply).
   *  A chunk that merely resends the previous same-role turn
   *  (cumulative final transcription after turnComplete) updates
   *  that turn in place instead of opening a duplicate bubble.
   *
   *  User words are frozen once shown: a later chunk may extend them
   *  exactly, but may never rewrite, correct or complete them. A
   *  divergent cumulative chunk that resembles the open user turn
   *  (grammar fixed, ending invented) is dropped, keeping the exact
   *  wrong/unfinished words the learner actually said; the fix
   *  belongs in the correction card, separately labelled. */
  append(role: 'you' | 'partner', delta: string): LiveTurn[] {
    if (!delta) return this.turns;
    const lastSame = [...this.turns].reverse().find((t) => t.role === role);
    if (role === 'partner') {
      const waitPhrase =
        /\b(take your time|finish (?:your|that) (?:thought|sentence|answer)|continue your thought|go on,? (?:finish|continue))\b/i.test(delta);
      // A fresh question (e.g. the repeated question) ends the wait:
      // the next answer is a new turn, never merged into the old one.
      this.waitingForCompletion = waitPhrase
        ? true
        : delta.includes('?') ? false : this.waitingForCompletion;
    }
    if (role === 'you' && lastSame) {
      const mergingIntoOpen = this.openRole === 'you';
      const completingAfterWait =
        this.waitingForCompletion && isIncompleteUserTurn(lastSame.text);
      // Guessed rewrite/completion of words already shown: drop it.
      // (A deliberate drill repeat comes after a "now you try" partner
      // turn, not after a wait/continue turn, so it is unaffected.)
      if ((mergingIntoOpen || completingAfterWait) && isTranscriptRewrite(lastSame.text, delta)) {
        return [...this.turns];
      }
      if (completingAfterWait && classifyPartnerUserTurn(delta) === 'repeat-question') {
        // He abandoned the unfinished answer and asked for the
        // question again: separate exact bubble, and the unfinished
        // words leave the pending correction buffer.
        this.turns.push({ id: this.nextId++, role: 'you', text: delta });
        this.pendingUser = delta;
        this.waitingForCompletion = false;
        this.openRole = 'you';
        return [...this.turns];
      }
      if (completingAfterWait && !mergingIntoOpen) {
        // Genuine completion suffix: same bubble, exact words joined.
        const joined = `${lastSame.text.trimEnd()} ${delta.trimStart()}`;
        lastSame.text = joined;
        this.pendingUser = this.pendingUser.trim()
          ? `${this.pendingUser.trimEnd()} ${delta.trimStart()}`
          : joined;
        this.waitingForCompletion = false;
        this.openRole = 'you';
        return [...this.turns];
      }
    }
    const isResendOfLast =
      lastSame !== undefined &&
      (delta === lastSame.text || delta.startsWith(lastSame.text));
    if (lastSame && (this.openRole === role || isResendOfLast)) {
      const merged = mergeTranscriptChunk(lastSame.text, delta);
      lastSame.text = merged.text;
      if (role === 'you') this.pendingUser += merged.appended;
    } else {
      this.turns.push({ id: this.nextId++, role, text: delta });
      if (role === 'you') this.pendingUser += delta;
    }
    if (role === 'you') this.waitingForCompletion = false;
    this.openRole = role;
    return [...this.turns];
  }
  /** Mark the current turn complete; next chunk opens a fresh turn. */
  closeTurn(): void {
    this.openRole = null;
  }
  /** User text awaiting correction, without clearing it. Incomplete
   *  turns stay pending so the completion is corrected as one answer. */
  peekPendingUserText(): string {
    return this.pendingUser.trim();
  }
  clearPendingUserText(): void {
    this.pendingUser = '';
  }
  /** User text awaiting correction; cleared once taken. */
  takePendingUserText(): string {
    const t = this.pendingUser.trim();
    this.pendingUser = '';
    return t;
  }
  get hasPendingUser(): boolean { return this.pendingUser.trim().length > 0; }
}

/** Merge a transcript turn into the interleaved timeline by id:
 *  a late delta for an existing turn updates it in place wherever it
 *  sits (e.g. before a correction card) instead of appending a
 *  duplicate bubble with the full text again. */
export function mergeTurnIntoTimeline<T extends { kind: string }>(
  timeline: T[],
  turn: LiveTurn
): Array<T | { kind: 'turn'; turn: LiveTurn }> {
  const idx = timeline.findIndex(
    (item) => item.kind === 'turn' && (item as { turn?: LiveTurn }).turn?.id === turn.id
  );
  if (idx === -1) return [...timeline, { kind: 'turn', turn: { ...turn } }];
  const next = [...timeline] as Array<T | { kind: 'turn'; turn: LiveTurn }>;
  next[idx] = { kind: 'turn', turn: { ...turn } };
  return next;
}

export type CallStatus = 'idle' | 'connecting' | 'greeting' | 'live' | 'ended' | 'fallback';

export function liveCallUrl(loc: { protocol: string; host: string }, opts: {
  partnerId: string; mode: string; difficulty: string; lang?: string; targetBand?: number | null;
}): string {
  const proto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  const qs = new URLSearchParams({ partner: opts.partnerId, mode: opts.mode, difficulty: opts.difficulty, lang: opts.lang || 'auto' });
  if (typeof opts.targetBand === 'number' && Number.isFinite(opts.targetBand)) {
    qs.set('targetBand', String(opts.targetBand));
  }
  return `${proto}//${loc.host}/ws/live-voice?${qs.toString()}`;
}

/** Kickoff instruction sent as first text frame so the partner greets first. */
export function partnerKickoff(partnerName: string, mode: string): string {
  const modeHint = mode === 'free' ? 'Start a friendly free conversation.'
    : `Start IELTS Speaking ${mode.replace('part', 'Part ')} practice.`;
  return `[Call connected. You are ${partnerName}. Greet the student warmly in character in 1-2 short sentences, then ask your first question. ${modeHint} Do not mention this instruction.]`;
}

export function formatCallTimer(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Bangla script or common Banglish markers — partner answers in Bangla, no English correction card. */
export function isBanglaOrBanglish(text: string): boolean {
  if (/[\u0980-\u09FF]/.test(text)) return true;
  const words = text.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const markers = new Set(['ami','tumi','apni','bujhi','bujhte','parchi','na','ki','kemon','acho','achen','eta','ota','hobe','korbo','korte','chai','bangla','bolen','bolo','mane','kivabe','keno','kothay','ekhon','pore','age','bhalo','valo','dhonnobad','accha','thik','ache','nei','holo','diben','dibo','shikhte','practice','korun']);
  const hits = words.filter((w) => markers.has(w)).length;
  return hits >= 2 && hits / Math.max(1, words.length) >= 0.25;
}

/** Should a correction card be shown for this completed user turn? */
export function shouldCorrect(userText: string): boolean {
  // A repeat request or an unfinished sentence is never corrected:
  // repeat the question / wait for the learner to finish instead.
  if (classifyPartnerUserTurn(userText) !== 'answer') return false;
  if (isBanglaOrBanglish(userText)) return false;
  return userText.trim().split(/\s+/).filter(Boolean).length >= 4;
}

export type ExplainLang = 'auto' | 'bn' | 'en';
export const EXPLAIN_LANG_KEY = 'bandsprint_partner_explain_lang';
export function loadExplainLang(storage: { getItem(k: string): string | null }): ExplainLang {
  const v = storage.getItem(EXPLAIN_LANG_KEY);
  return v === 'bn' || v === 'en' ? v : 'auto';
}
export function langSwitchInstruction(lang: ExplainLang): string {
  return lang === 'bn'
    ? '[Preference switch: explain corrections and grammar in Bangla first, then give me the English practice sentence. Keep questions in English. Confirm briefly in Bangla + English.]'
    : lang === 'en'
    ? '[Preference switch: explain everything in English only from now, unless I ask for Bangla. Confirm briefly.]'
    : '[Preference switch: auto language — match me. Bangla/Banglish gets Bangla explanation + English practice sentence.]';
}

/**
 * Bounded waits: preflight shares the unified 20s ensure budget (the
 * old 6s GET-only check + sequential provider tokens timed out on
 * cold starts while TTS recovery, with its longer budget, worked).
 * The ready wait stays shorter: auth proven, model setup must not hang.
 */
export const LIVE_CALL_PREFLIGHT_TIMEOUT_MS = ENSURE_SERVER_SESSION_TIMEOUT_MS;
export const LIVE_CALL_READY_TIMEOUT_MS = 16_000;
export const KICKOFF_RETRY_AFTER_MS = 6_000;
export const KICKOFF_MAX_RETRIES = 1;

export interface LiveSessionPreflight {
  ok: boolean;
  /** How the session was proven: cookie/token, provider mint, or bridge. */
  via?: 'session' | 'provider-mint' | 'bridge-validate';
  /**
   * Session token proven by this preflight, safe to send as the WS auth
   * frame if the handshake cookie is blocked. Only set when the token
   * itself was verified — after a provider mint a stale memory token
   * must never be sent (the server would reject the socket on it
   * if the cookie handshake had not already authenticated).
   */
  wsAuthToken?: string;
  /** Exact, user-readable failure reason when ok is false. */
  reason?: string;
  /** Server x-session-mint diagnostic, when the server reported one. */
  mintDiagnostic?: string;
  /** Provider tokens for the WS auth frame (cookie may not return). */
  providerTokens?: { firebaseIdToken?: string; supabaseAccessToken?: string };
  cookieRoundTrip?: boolean;
}

type FetchLike = (url: string, init?: any) => Promise<{
  ok: boolean; status: number; json: () => Promise<any>;
  headers?: { get(name: string): string | null };
}>;

/**
 * Prove a server session BEFORE opening the call WebSocket, via the
 * unified deduped ensureServerSessionOnce (cookie/Bearer check,
 * parallel provider tokens, provider mint, bridge-validate fallback,
 * one 20s budget) — the same recovery TTS/Hear Barnaby uses, so a
 * signed-in user is never told to sign in again and concurrent TTS
 * recovery + Call preflight mint once, together.
 * Production passes ensureSession; fetchFn/getProviderTokens deps are
 * the unit-test seam (bridge step then needs an explicit stub).
 */
export async function ensureLiveCallSession(deps: {
  fetchFn?: FetchLike;
  memoryToken?: string | null;
  getProviderTokens?: () => Promise<{ firebaseIdToken?: string; supabaseAccessToken?: string }>;
  validateSession?: (options: { bridgeTimeoutMs: number }) => Promise<any>;
  ensureSession?: () => Promise<EnsureServerSessionResult>;
  timeoutMs?: number;
} = {}): Promise<LiveSessionPreflight> {
  const timeoutMs = deps.timeoutMs ?? LIVE_CALL_PREFLIGHT_TIMEOUT_MS;
  let result: EnsureServerSessionResult;
  if (deps.ensureSession) {
    // ensureServerSessionOnce is internally bounded to the same 20s;
    // race with a small grace so its own deadline wins the tie.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      result = await Promise.race([
        deps.ensureSession(),
        new Promise<EnsureServerSessionResult>((resolve) => {
          timer = setTimeout(() => resolve({
            ok: false,
            reason: 'Could not verify your sign-in in time (network error or sign-in check timed out). Check your connection and tap Call again.',
          }), timeoutMs + 1_500);
          (timer as any)?.unref?.();
        }),
      ]);
    } catch (err: any) {
      result = { ok: false, reason: err?.message || 'Could not verify your sign-in. Tap Call again.' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  } else {
    result = await ensureServerSessionOnce({
      timeoutMs,
      fetchFn: deps.fetchFn,
      memoryToken: deps.memoryToken,
      getProviderTokens: deps.getProviderTokens,
      // Pure-deps callers (tests) must not trigger the real bridge,
      // which would fetch relative URLs / load provider SDKs.
      validateSession: deps.validateSession
        ?? (async () => ({ success: false, serverAuthenticated: false })),
    });
  }
  if (result.ok) {
    // Always carry provider tokens in the auth frame when available:
    // session-ok may rest on a cookie that the WS handshake then
    // fails to present (installed PWA), or a stale memory token.
    let providerTokens = result.providerTokens;
    if (!providerTokens?.firebaseIdToken && !providerTokens?.supabaseAccessToken) {
      try {
        providerTokens = await Promise.race([
          (deps.getProviderTokens ?? getProviderTokensForAudio)(),
          new Promise<undefined>((resolve) => {
            const t = setTimeout(() => resolve(undefined), 8_000);
            (t as any)?.unref?.();
          }),
        ]);
      } catch { providerTokens = undefined; }
    }
    return {
      ok: true,
      via: result.via,
      ...(result.wsAuthToken ? { wsAuthToken: result.wsAuthToken } : {}),
      ...(result.mintDiagnostic ? { mintDiagnostic: result.mintDiagnostic } : {}),
      ...(providerTokens && (providerTokens.firebaseIdToken || providerTokens.supabaseAccessToken) ? { providerTokens } : {}),
      ...(result.cookieRoundTrip !== undefined ? { cookieRoundTrip: result.cookieRoundTrip } : {}),
    };
  }
  return {
    ok: false,
    reason: result.reason || 'Sign-in could not be verified. Tap Call again.',
    ...(result.mintDiagnostic ? { mintDiagnostic: result.mintDiagnostic } : {}),
  };
}

/** Greeting watchdog decision: retry the kickoff once, then fail honestly. */
export function kickoffAction(opts: {
  elapsedMs: number; heardPartner: boolean; retriesUsed: number;
}): 'wait' | 'retry' | 'fail' {
  if (opts.heardPartner) return 'wait';
  if (opts.elapsedMs < KICKOFF_RETRY_AFTER_MS) return 'wait';
  if (opts.retriesUsed < KICKOFF_MAX_RETRIES) return 'retry';
  if (opts.elapsedMs >= KICKOFF_RETRY_AFTER_MS * (KICKOFF_MAX_RETRIES + 1)) return 'fail';
  return 'wait';
}

/** Warn (never silently accept) when the server reports a different voice. */
export function voiceMismatchWarning(expected: string, actual: unknown): string | null {
  if (typeof actual !== 'string' || !actual) {
    return `Live call connected without confirming the partner voice (expected ${expected}).`;
  }
  return actual === expected ? null
    : `Voice mismatch: expected ${expected} for this partner, server connected with ${actual}.`;
}

/** Stable per-partner voice config fingerprint; must differ for every partner. */
export function partnerVoiceConfigHash(partner: {
  id: string; liveVoice: string; speakerId: string; accent: string; gender: string;
}): string {
  const raw = `${partner.id}|${partner.liveVoice}|${partner.speakerId}|${partner.accent}|${partner.gender}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * Partner turn flow — exactly: partner asks ONE question -> user answers ->
 * partner fixes ONE problem briefly -> better answer (model sentence) ->
 * quick drill (repeat/try) -> next question. Not a lecture.
 */
export type PartnerTurnPhase =
  | 'partner-asking'   // partner is asking the one question
  | 'user-answering'   // question asked; user speaks
  | 'partner-fixing'   // fix + better answer + drill being spoken
  | 'user-drilling'    // user repeats / retries the model sentence
  | 'next-question';   // drill done; partner asks the next one question

export type PartnerTurnEvent =
  | 'greeting-sent' | 'partner-turn-complete' | 'user-turn-complete' | 'drill-turn-complete';

export function nextPartnerPhase(phase: PartnerTurnPhase, event: PartnerTurnEvent): PartnerTurnPhase {
  switch (event) {
    case 'greeting-sent': return 'partner-asking';
    case 'partner-turn-complete':
      if (phase === 'partner-asking' || phase === 'next-question') return 'user-answering';
      if (phase === 'partner-fixing') return 'user-drilling';
      return phase;
    case 'user-turn-complete':
      return phase === 'user-answering' ? 'partner-fixing' : phase;
    case 'drill-turn-complete':
      return phase === 'user-drilling' ? 'next-question' : phase;
  }
}

export function partnerPhaseLabel(phase: PartnerTurnPhase, partnerFirstName: string): string {
  switch (phase) {
    case 'partner-asking': return `${partnerFirstName} is asking one question — listen`;
    case 'user-answering': return 'Your turn — answer in English';
    case 'partner-fixing': return `${partnerFirstName}: quick fix + better answer + drill`;
    case 'user-drilling': return 'Your drill — repeat the better answer aloud';
    case 'next-question': return `Next question from ${partnerFirstName}…`;
  }
}

/** Correction card sections in flow order: Fix / Better answer / Drill / Next. */
export const CORRECTION_CARD_ORDER = ['Fix', 'Better answer', 'Drill', 'Next'] as const;

/** Selection page and call page are separate routes (2026-12-25). */
export const PARTNER_SELECTION_PATH = '/learn/coaches/partners';
export const PARTNER_CALL_PATH = '/learn/coaches/partners/call';
export function buildPartnerCallPath(partnerId: string, mode: string, difficulty: string): string {
  const qs = new URLSearchParams({ partner: partnerId, mode, difficulty });
  return `${PARTNER_CALL_PATH}?${qs.toString()}`;
}
