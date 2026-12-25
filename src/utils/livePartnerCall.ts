/**
 * Real-time speaking partner call — pure helpers (unit-tested).
 * Transcript deltas accumulate into turns; a correction is produced after
 * each completed user turn, never mid-sentence.
 */
export interface LiveTurn { id: number; role: 'you' | 'partner'; text: string; }

export class LiveTranscript {
  turns: LiveTurn[] = [];
  private nextId = 1;
  private pendingUser = '';
  /** Append a streaming delta; merges into the open turn of same role. */
  append(role: 'you' | 'partner', delta: string): LiveTurn[] {
    if (!delta) return this.turns;
    const last = this.turns[this.turns.length - 1];
    if (last && last.role === role) last.text += delta;
    else this.turns.push({ id: this.nextId++, role, text: delta });
    if (role === 'you') this.pendingUser += delta;
    return [...this.turns];
  }
  /** User text awaiting correction; cleared once taken. */
  takePendingUserText(): string {
    const t = this.pendingUser.trim();
    this.pendingUser = '';
    return t;
  }
  get hasPendingUser(): boolean { return this.pendingUser.trim().length > 0; }
}

export type CallStatus = 'idle' | 'connecting' | 'greeting' | 'live' | 'ended' | 'fallback';

export function liveCallUrl(loc: { protocol: string; host: string }, opts: {
  partnerId: string; mode: string; difficulty: string; lang?: string;
}): string {
  const proto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  const qs = new URLSearchParams({ partner: opts.partnerId, mode: opts.mode, difficulty: opts.difficulty, lang: opts.lang || 'auto' });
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

/** Bounded waits: an auth failure must surface in seconds, never a 20s hang. */
export const LIVE_CALL_PREFLIGHT_TIMEOUT_MS = 6_000;
export const LIVE_CALL_READY_TIMEOUT_MS = 16_000;
export const KICKOFF_RETRY_AFTER_MS = 6_000;
export const KICKOFF_MAX_RETRIES = 1;

export interface LiveSessionPreflight {
  ok: boolean;
  /** How the session was proven: existing cookie/token, or silent provider mint. */
  via?: 'session' | 'provider-mint';
  /**
   * Session token proven by this preflight, safe to send as the WS auth
   * frame if the handshake cookie is blocked. Only set when the in-memory
   * token itself was verified — after a provider mint a stale memory
   * token must never be sent (the server would reject the socket on it
   * if the cookie handshake had not already authenticated).
   */
  wsAuthToken?: string;
  /** Exact, user-readable failure reason when ok is false. */
  reason?: string;
}

type FetchLike = (url: string, init?: any) => Promise<{
  ok: boolean; status: number; json: () => Promise<any>;
}>;

/**
 * Prove a server session BEFORE opening the call WebSocket.
 * After a reload the in-memory token is null, so the old flow opened the
 * socket with no auth frame and waited for the server to reject it.
 * Here: (1) cookie/memory-token session check, (2) silent mint from the
 * signed-in provider token (Firebase/Supabase) via /api/auth/session,
 * which sets the session cookie the WS handshake then carries.
 * Fails fast with the exact reason instead of hanging.
 */
export async function ensureLiveCallSession(deps: {
  fetchFn: FetchLike;
  memoryToken?: string | null;
  getProviderTokens?: () => Promise<{ firebaseIdToken?: string; supabaseAccessToken?: string }>;
  timeoutMs?: number;
}): Promise<LiveSessionPreflight> {
  const timeoutMs = deps.timeoutMs ?? LIVE_CALL_PREFLIGHT_TIMEOUT_MS;
  const check = async (headers: Record<string, string>): Promise<'yes' | 'no' | 'network'> => {
    try {
      const res = await deps.fetchFn('/api/auth/session', {
        credentials: 'same-origin',
        headers,
        signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
          ? (AbortSignal as any).timeout(timeoutMs) : undefined,
      });
      if (!res.ok) return 'no';
      const data = await res.json().catch((): any => null);
      return data?.authenticated && data?.user ? 'yes' : 'no';
    } catch {
      return 'network';
    }
  };

  const first = await check(deps.memoryToken ? { Authorization: `Bearer ${deps.memoryToken}` } : {});
  if (first === 'yes') {
    return deps.memoryToken
      ? { ok: true, via: 'session', wsAuthToken: deps.memoryToken }
      : { ok: true, via: 'session' };
  }

  // Silent mint: a locally signed-in user must not be told to sign in again.
  // Bounded: provider-token retrieval (SDK hydrate + refresh) can hang far
  // longer than the fetch timeout, and the call must fail fast, not spin.
  let tokens: { firebaseIdToken?: string; supabaseAccessToken?: string } = {};
  let providerTimedOut = false;
  try {
    tokens = (await Promise.race([
      deps.getProviderTokens?.() ?? Promise.resolve({}),
      new Promise<never>((_, rej) => {
        const t = setTimeout(() => rej(new Error('provider-token-timeout')), timeoutMs);
        (t as any)?.unref?.();
      }),
    ])) || {};
  } catch (err: any) {
    providerTimedOut = err?.message === 'provider-token-timeout';
    tokens = {};
  }
  if (tokens.firebaseIdToken || tokens.supabaseAccessToken) {
    const minted = await check({
      ...(tokens.firebaseIdToken ? { 'x-firebase-id-token': tokens.firebaseIdToken } : {}),
      ...(tokens.supabaseAccessToken ? { 'x-supabase-access-token': tokens.supabaseAccessToken } : {}),
    });
    if (minted === 'yes') return { ok: true, via: 'provider-mint' };
    if (minted === 'network' || first === 'network') {
      return { ok: false, reason: 'Could not reach the server to verify your sign-in (network error). Check your connection and tap Call again.' };
    }
    return { ok: false, reason: 'Your sign-in could not be verified for a live call (session mint rejected). Sign out and back in once, then tap Call.' };
  }
  if (first === 'network' || providerTimedOut) {
    return { ok: false, reason: 'Could not verify your sign-in in time (network error or sign-in check timed out). Check your connection and tap Call again.' };
  }
  return { ok: false, reason: 'You are not signed in on this device, so the live call cannot start. Sign in once, then tap Call.' };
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
