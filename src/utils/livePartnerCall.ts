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

export type CallStatus = 'idle' | 'connecting' | 'live' | 'ended' | 'fallback';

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
