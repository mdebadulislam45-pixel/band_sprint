/**
 * Studio-grade bilingual speech helper for English and Bangla (bn-BD).
 *
 * VOICE WAVE3:
 * - One preferred gender from the canonical voice preference (Bangla
 *   toggle and profile settings are the same switch).
 * - Synthesis is POST (text in body, never a GET URL) with timeout/abort.
 * - Playback is arbitrated: Bangla/practice speech never overlaps or
 *   stops exam audio, and examiner speech preempts it.
 * - 401 surfaces the sign-in prompt once and uses the labelled device
 *   voice; the same request is never retried.
 * - Non-primary fallback audio is excluded from persistent cache and
 *   expires quickly in memory; persistent entries carry a TTL stamp.
 */

import {
  getPreferredAccent,
  getPreferredStudioSpeakerId,
  getPreferredVoiceGender,
  setPreferredVoiceGender
} from '../config/voiceConfig';
import {
  acquirePlayback,
  getActivePlaybackOwner,
  stopPlaybackOwner,
  type PlaybackLease,
  type PlaybackOwner
} from '../services/playbackArbiter';
import {
  LEGACY_OFFLINE_AUDIO_CACHE_NAMES,
  OFFLINE_AUDIO_CACHE_NAME,
  buildTtsCacheKey,
  buildTtsPersistentCacheUrl,
  fetchTtsAudio,
  isReadableCachedAudioClip,
  isNonPrimaryTtsHeaders,
  OFFLINE_AUDIO_PROVIDER_HEADER,
  isTtsAuthRequiredError,
  isTtsCacheEntryFresh,
  promptSignInForTts,
  type TtsSynthesisRequest
} from '../services/ttsClient';
import { audioService } from '../services/audioService';

export type SpeechPlaybackMode = 'english' | 'bangla' | 'fallback' | 'unsupported';
export type BanglaVoiceGender = 'female' | 'male';

export interface BanglaSpeakOptions {
  speaker?: BanglaVoiceGender;
  speed?: number;
  englishFallback?: string;
  onStart?: () => void;
  onEnd?: () => void;
}

interface ClientCacheEntry {
  url: string;
  storedAt: number;
  /** Short-TTL flag: degraded or any non-primary provider. */
  shortTtl: boolean;
}

const clientAudioCache = new Map<string, ClientCacheEntry>();
let activeHtmlAudio: HTMLAudioElement | null = null;
let browserSpeechToken = 0;
let activeLease: PlaybackLease | null = null;
let activeAbort: AbortController | null = null;

export function getPreferredBanglaVoiceGender(): BanglaVoiceGender {
  return getPreferredVoiceGender();
}

/** Same switch as profile voice gender — one gender everywhere. */
export function setPreferredBanglaVoiceGender(gender: BanglaVoiceGender): void {
  setPreferredVoiceGender(gender);
}

function stopLocalPlayback(): void {
  browserSpeechToken += 1;
  if (activeAbort) {
    try { activeAbort.abort(); } catch {}
    activeAbort = null;
  }
  if (activeHtmlAudio) {
    try {
      activeHtmlAudio.onplay = null;
      activeHtmlAudio.onended = null;
      activeHtmlAudio.onerror = null;
      activeHtmlAudio.pause();
      activeHtmlAudio.currentTime = 0;
    } catch {}
    activeHtmlAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }
}

/**
 * Owner-scoped stop: stops Bangla/practice speech only when it owns
 * playback. Never kills exam audio.
 */
export function stopAllSpeech(owner: PlaybackOwner = 'bangla'): void {
  const active = getActivePlaybackOwner();
  if (active && active !== owner && active !== 'practice' && active !== 'device') {
    return;
  }
  if (activeLease && (activeLease.owner === owner || activeLease.owner === 'practice')) {
    const lease = activeLease;
    activeLease = null;
    stopLocalPlayback();
    lease.release();
    return;
  }
  if (active) {
    stopPlaybackOwner(active);
  }
}

function acquireSpeechLease(owner: PlaybackOwner): PlaybackLease | null {
  const lease = acquirePlayback(owner, () => {
    if (activeLease === lease) {
      activeLease = null;
      stopLocalPlayback();
    }
  });
  if (lease) activeLease = lease;
  return lease;
}

function releaseSpeechLease(lease: PlaybackLease | null): void {
  if (!lease) return;
  if (activeLease === lease) activeLease = null;
  lease.release();
}

export function normalizeBanglaForSpeech(rawText: string): string {
  return rawText
    .replace(/[*_`~#]+/g, ' ')
    .replace(/([\u0980-\u09FF])([A-Za-z0-9])/g, '$1 $2')
    .replace(/([A-Za-z0-9])([\u0980-\u09FF])/g, '$1 $2')
    .replace(/\bWPM\b/gi, 'words per minute')
    .replace(/\bTFNG\b/gi, 'True, False, Not Given')
    .replace(/\bYNNG\b/gi, 'Yes, No, Not Given')
    .replace(/\bOSR\b/gi, 'One Skill Retake')
    .replace(/\bMCQ\b/gi, 'multiple choice question')
    .replace(/\b(Band\s+)(\d)(?:\.(\d))?\+/gi, (_m, b: string, whole: string, dec?: string) =>
      dec ? `${b}${whole}.${dec} প্লাস` : `${b}${whole} প্লাস`
    )
    .replace(/(\d+)\s*[–—-]\s*(\d+)\s*%/g, '$1 থেকে $2 শতাংশ')
    .replace(/(\d+)\s*%/g, '$1 শতাংশ')
    .replace(/(\d+(?:\.\d+)?)\s*[–—]\s*(\d+(?:\.\d+)?)/g, '$1 থেকে $2')
    .replace(/\s*\/\s*/g, ', ')
    .replace(/\s*—\s*/g, ', ')
    .replace(/\s*।\s*/g, '। ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitBanglaChunks(text: string, maxLen = 190): string[] {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return [trimmed];
  const clauses = trimmed.match(/[^.!?;।\n]+[.!?;।\n]+|[^.!?;।\n]+$/g) || [trimmed];
  const chunks: string[] = [];
  let buf = '';
  for (const clause of clauses) {
    const clean = clause.trim();
    if (!clean) continue;
    if ((buf + ' ' + clean).trim().length <= maxLen) {
      buf = buf ? `${buf} ${clean}` : clean;
    } else {
      if (buf) chunks.push(buf);
      buf = clean;
    }
  }
  if (buf) chunks.push(buf);
  return chunks.length > 0 ? chunks : [trimmed];
}

function pickVoice(voices: SpeechSynthesisVoice[], langPrefixes: string[]): SpeechSynthesisVoice | null {
  for (const prefix of langPrefixes) {
    const exact = voices.find((v) => v.lang.toLowerCase() === prefix.toLowerCase());
    if (exact) return exact;
  }
  for (const prefix of langPrefixes) {
    const base = prefix.split('-')[0].toLowerCase();
    const partial = voices.find((v) => v.lang.toLowerCase().startsWith(base));
    if (partial) return partial;
  }
  return null;
}

function pickBestBanglaVoice(
  voices: SpeechSynthesisVoice[],
  preferredGender: BanglaVoiceGender
): { voice: SpeechSynthesisVoice | null; isExplicitMaleMatch: boolean } {
  const banglaCandidates = voices.filter((v) => {
    const lang = v.lang.toLowerCase();
    const name = v.name.toLowerCase();
    return (
      lang.startsWith('bn') ||
      name.includes('bengali') ||
      name.includes('bangla') ||
      name.includes('বাংলা') ||
      name.includes('nabanita') ||
      name.includes('pradeep') ||
      name.includes('tanishaa') ||
      name.includes('bashkar')
    );
  });

  if (banglaCandidates.length === 0) return { voice: null, isExplicitMaleMatch: false };

  const maleKeywords = ['pradeep', 'bashkar', 'male', 'man'];
  const femaleKeywords = ['nabanita', 'tanishaa', 'female', 'woman'];

  const scored = banglaCandidates
    .map((v) => {
      const lang = v.lang.toLowerCase();
      const name = v.name.toLowerCase();
      let score = 0;
      if (lang === 'bn-bd') score += 40;
      else if (lang === 'bn-in') score += 25;
      else if (lang.startsWith('bn')) score += 18;
      if (name.includes('natural') || name.includes('neural')) score += 20;

      const matchesMale = maleKeywords.some((kw) => name.includes(kw));
      const matchesFemale = femaleKeywords.some((kw) => name.includes(kw));

      if (preferredGender === 'male') {
        if (matchesMale) score += 60;
        if (matchesFemale) score -= 50;
      } else {
        if (matchesFemale || name.includes('google')) score += 35;
        if (matchesMale) score -= 50;
      }
      return { voice: v, score, matchesMale };
    })
    .sort((a, b) => b.score - a.score);

  const top = scored[0];
  return {
    voice: top?.voice || null,
    isExplicitMaleMatch: Boolean(top?.matchesMale)
  };
}

async function waitForVoices(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const immediate = window.speechSynthesis.getVoices();
  if (immediate.length > 0) return immediate;

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.removeEventListener('voiceschanged', finish);
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener('voiceschanged', finish);
    window.setTimeout(finish, 260);
  });
}

function speakWithBrowserEnglish(
  text: string,
  rate: number,
  lease: PlaybackLease,
  callbacks?: { onStart?: () => void; onEnd?: () => void },
  label?: string
): SpeechPlaybackMode {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
    releaseSpeechLease(lease);
    callbacks?.onEnd?.();
    return 'unsupported';
  }
  try {
    const gender = getPreferredVoiceGender();
    const utter = new SpeechSynthesisUtterance(text.trim());
    const voices = window.speechSynthesis.getVoices();
    const gbVoice = pickVoice(voices, ['en-GB', 'en-AU', 'en-US']);
    if (gbVoice) utter.voice = gbVoice;
    utter.lang = gbVoice?.lang || 'en-GB';
    utter.rate = rate;
    utter.pitch = gender === 'male' ? 0.96 : 1.02;
    audioService.noteDeviceVoicePlayback(
      label || 'Device voice — sign in for studio voices',
      text.trim(),
      true
    );
    utter.onstart = () => callbacks?.onStart?.();
    utter.onend = () => {
      releaseSpeechLease(lease);
      callbacks?.onEnd?.();
    };
    utter.onerror = () => {
      releaseSpeechLease(lease);
      callbacks?.onEnd?.();
    };
    window.speechSynthesis.speak(utter);
    return 'english';
  } catch {
    releaseSpeechLease(lease);
    callbacks?.onEnd?.();
    return 'unsupported';
  }
}

async function speakWithBrowserBangla(
  banglaText: string,
  englishPhoneticFallback: string | undefined,
  options: BanglaSpeakOptions | undefined,
  lease: PlaybackLease,
  label?: string
): Promise<SpeechPlaybackMode> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    releaseSpeechLease(lease);
    options?.onEnd?.();
    return 'unsupported';
  }
  const token = ++browserSpeechToken;
  try {
    const voices = await waitForVoices();
    if (token !== browserSpeechToken || !lease.isCurrent()) return 'bangla';

    const preferredGender = options?.speaker || getPreferredBanglaVoiceGender();
    const { voice: bnVoice, isExplicitMaleMatch } = pickBestBanglaVoice(voices, preferredGender);

    if (bnVoice || !englishPhoneticFallback) {
      const normalized = normalizeBanglaForSpeech(banglaText);
      const chunks = splitBanglaChunks(normalized, 190);
      audioService.noteDeviceVoicePlayback(
        label || 'Device voice — sign in for studio voices',
        normalized,
        true
      );
      options?.onStart?.();

      const speakChunkAt = (index: number) => {
        if (token !== browserSpeechToken || !lease.isCurrent()) return;
        if (index >= chunks.length) {
          releaseSpeechLease(lease);
          options?.onEnd?.();
          return;
        }
        const utter = new SpeechSynthesisUtterance(chunks[index]);
        if (bnVoice) utter.voice = bnVoice;
        utter.lang = bnVoice?.lang || 'bn-BD';
        utter.rate = options?.speed ?? 0.94;
        utter.pitch = preferredGender === 'male' ? (isExplicitMaleMatch ? 0.94 : 0.78) : 1.03;
        utter.onend = () => speakChunkAt(index + 1);
        utter.onerror = () => {
          releaseSpeechLease(lease);
          options?.onEnd?.();
        };
        window.speechSynthesis.speak(utter);
      };

      speakChunkAt(0);
      return bnVoice ? 'bangla' : 'fallback';
    }

    const utter = new SpeechSynthesisUtterance(englishPhoneticFallback.trim());
    const gbVoice = pickVoice(voices, ['en-GB', 'en-US']);
    if (gbVoice) utter.voice = gbVoice;
    utter.lang = gbVoice?.lang || 'en-GB';
    utter.rate = 0.92;
    utter.onstart = () => options?.onStart?.();
    utter.onend = () => {
      releaseSpeechLease(lease);
      options?.onEnd?.();
    };
    utter.onerror = () => {
      releaseSpeechLease(lease);
      options?.onEnd?.();
    };
    window.speechSynthesis.speak(utter);
    return 'fallback';
  } catch {
    releaseSpeechLease(lease);
    options?.onEnd?.();
    return 'unsupported';
  }
}

export { OFFLINE_AUDIO_CACHE_NAME };
const PERSISTENT_AUDIO_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CACHED_AT_HEADER = 'x-bandsprint-cached-at';

async function openOfflineAudioCache(): Promise<Cache | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    // Legacy caches keyed entries by text-bearing GET URLs and may hold
    // non-primary audio: delete them rather than migrating entries.
    for (const legacy of LEGACY_OFFLINE_AUDIO_CACHE_NAMES) {
      await caches.delete(legacy).catch(() => false);
    }
    return await caches.open(OFFLINE_AUDIO_CACHE_NAME);
  } catch {
    return null;
  }
}

async function getBlobUrlFromPersistentCache(request: TtsSynthesisRequest): Promise<string | null> {
  const cache = await openOfflineAudioCache();
  if (!cache) return null;
  try {
    const key = buildTtsPersistentCacheUrl(request);
    const matched = await cache.match(key);
    if (!matched) return null;
    // Header check + TTL: non-primary or stale entries are evicted, never played.
    if (isNonPrimaryTtsHeaders(matched.headers)) {
      await cache.delete(key).catch(() => false);
      return null;
    }
    const cachedAt = Number(matched.headers.get(CACHED_AT_HEADER) || 0);
    if (!cachedAt || Date.now() - cachedAt > PERSISTENT_AUDIO_TTL_MS) {
      await cache.delete(key).catch(() => false);
      return null;
    }
    const blob = await matched.blob();
    if (!blob || blob.size < 256) return null;
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

async function storeBlobInPersistentCache(
  request: TtsSynthesisRequest,
  blob: Blob,
  nonPrimary: boolean
): Promise<void> {
  if (nonPrimary) return; // non-primary audio never enters persistent cache
  const cache = await openOfflineAudioCache();
  if (!cache) return;
  try {
    const headers = new Headers({
      'Content-Type': blob.type || 'audio/mpeg',
      [CACHED_AT_HEADER]: String(Date.now()),
      [OFFLINE_AUDIO_PROVIDER_HEADER]: 'gemini-neural-tts'
    });
    await cache.put(
      buildTtsPersistentCacheUrl(request),
      new Response(blob, { status: 200, headers })
    );
  } catch {}
}

function getClientCachedUrl(cacheKey: string): string | null {
  const entry = clientAudioCache.get(cacheKey);
  if (!entry) return null;
  if (!isTtsCacheEntryFresh(entry.storedAt, entry.shortTtl)) {
    try { URL.revokeObjectURL(entry.url); } catch {}
    clientAudioCache.delete(cacheKey);
    return null;
  }
  return entry.url;
}

function setClientCachedUrl(cacheKey: string, url: string, shortTtl: boolean): void {
  if (clientAudioCache.size > 80) {
    const firstKey = clientAudioCache.keys().next().value;
    if (firstKey) {
      const old = clientAudioCache.get(firstKey);
      if (old) {
        try { URL.revokeObjectURL(old.url); } catch {}
      }
      clientAudioCache.delete(firstKey);
    }
  }
  clientAudioCache.set(cacheKey, { url, storedAt: Date.now(), shortTtl });
}

async function playSynthesized(
  request: TtsSynthesisRequest,
  lease: PlaybackLease,
  onFallback: (label?: string) => void,
  callbacks?: { onStart?: () => void; onEnd?: () => void }
): Promise<void> {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') {
    onFallback();
    return;
  }
  const cacheKey = buildTtsCacheKey(request);
  try {
    let playUrl = getClientCachedUrl(cacheKey);
    if (!playUrl) {
      playUrl = await getBlobUrlFromPersistentCache(request);
      if (!lease.isCurrent()) return;
      if (playUrl) {
        setClientCachedUrl(cacheKey, playUrl, false);
      } else {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          onFallback('Device voice (offline) — sign in for studio voices when back online');
          return;
        }
        activeAbort = new AbortController();
        const result = await fetchTtsAudio(request, { signal: activeAbort.signal });
        if (!lease.isCurrent()) return;
        playUrl = URL.createObjectURL(result.blob);
        setClientCachedUrl(cacheKey, playUrl, result.nonPrimary);
        void storeBlobInPersistentCache(request, result.blob, result.nonPrimary);
      }
    }
    if (!lease.isCurrent()) return;

    const audio = new Audio(playUrl);
    activeHtmlAudio = audio;
    audio.onplay = () => callbacks?.onStart?.();
    audio.onended = () => {
      if (activeHtmlAudio === audio) activeHtmlAudio = null;
      releaseSpeechLease(lease);
      callbacks?.onEnd?.();
    };
    audio.onerror = () => {
      if (activeHtmlAudio === audio) activeHtmlAudio = null;
      onFallback();
    };
    await audio.play();
  } catch (err) {
    if (!lease.isCurrent()) return;
    if (isTtsAuthRequiredError(err)) {
      promptSignInForTts(lease.owner);
      onFallback('Studio voices need a signed-in session — using your device voice for now.');
      return;
    }
    onFallback();
  }
}

export async function countOfflineAudioPackClips(): Promise<number> {
  const cache = await openOfflineAudioCache();
  if (!cache) return 0;
  try {
    let readable = 0;
    for (const key of await cache.keys()) {
      const hit = await cache.match(key);
      if (await isReadableCachedAudioClip(hit)) {
        readable += 1;
      } else {
        await cache.delete(key).catch(() => false);
      }
    }
    return readable;
  } catch {
    return 0;
  }
}

export async function precacheDailyAudioPack(
  items: Array<{ english?: string; bangla?: string }>,
  onProgress?: (done: number, total: number) => void
): Promise<{ cached: number; total: number; authRequired?: boolean }> {
  const cache = await openOfflineAudioCache();
  if (!cache) return { cached: 0, total: 0 };

  const gender = getPreferredVoiceGender();
  const englishSpeakerId = getPreferredStudioSpeakerId();
  const englishAccent = getPreferredAccent();
  const banglaSpeakerId = gender === 'male' ? 'speaker_bn_m' : 'speaker_bn_f';

  const requests: TtsSynthesisRequest[] = [];
  const seen = new Set<string>();
  const addRequest = (request: TtsSynthesisRequest) => {
    const key = buildTtsCacheKey(request);
    if (seen.has(key)) return;
    seen.add(key);
    requests.push(request);
  };

  for (const item of items) {
    if (item.english?.trim()) {
      addRequest({
        text: item.english.trim(),
        speakerId: englishSpeakerId,
        gender,
        accent: englishAccent,
        speed: 0.94,
        deliveryProfile: 'pronunciation_model',
        contentVersion: 'bn_v4'
      });
    }
    if (item.bangla?.trim()) {
      addRequest({
        text: normalizeBanglaForSpeech(item.bangla),
        speakerId: banglaSpeakerId,
        gender,
        accent: 'bn-BD',
        speed: 0.95,
        deliveryProfile: 'friendly_conversation',
        contentVersion: 'bn_v4'
      });
    }
    if (requests.length >= 60) break;
  }

  const total = requests.length;
  if (total === 0) return { cached: 0, total: 0 };

  let done = 0;
  let cachedCount = 0;
  let authRequired = false;
  onProgress?.(0, total);

  for (let i = 0; i < requests.length && !authRequired; i += 4) {
    const batch = requests.slice(i, i + 4);
    await Promise.all(
      batch.map(async (request) => {
        try {
          const existing = await getBlobUrlFromPersistentCache(request);
          if (existing) {
            try { URL.revokeObjectURL(existing); } catch {}
            cachedCount += 1;
            return;
          }
          const result = await fetchTtsAudio(request);
          if (result.nonPrimary) {
            // Header check: non-primary clips are not stored offline.
            return;
          }
          await storeBlobInPersistentCache(request, result.blob, false);
          cachedCount += 1;
        } catch (err) {
          if (isTtsAuthRequiredError(err)) {
            // Stop the whole pack: no per-item retry / prompt spam.
            authRequired = true;
            promptSignInForTts('practice');
          }
        } finally {
          done += 1;
          onProgress?.(done, total);
        }
      })
    );
  }

  return { cached: cachedCount, total, authRequired };
}

export function speakEnglishTerm(text: string, rate = 0.94): SpeechPlaybackMode {
  const trimmed = text.trim();
  if (!trimmed) return 'unsupported';
  const lease = acquireSpeechLease('practice');
  if (!lease) return 'unsupported';

  // Settings apply: preferred studio speaker/accent/gender, not a fixed voice.
  const request: TtsSynthesisRequest = {
    text: trimmed,
    speakerId: getPreferredStudioSpeakerId(),
    gender: getPreferredVoiceGender(),
    accent: getPreferredAccent(),
    speed: rate,
    deliveryProfile: 'pronunciation_model',
    contentVersion: 'bn_v4'
  };
  void playSynthesized(request, lease, (label) => {
    speakWithBrowserEnglish(trimmed, rate, lease, undefined, label);
  });
  return 'english';
}

export function speakBanglaCue(
  banglaText: string,
  englishPhoneticFallbackOrOptions?: string | BanglaSpeakOptions,
  maybeOptions?: BanglaSpeakOptions
): SpeechPlaybackMode {
  const opts: BanglaSpeakOptions =
    typeof englishPhoneticFallbackOrOptions === 'string'
      ? { englishFallback: englishPhoneticFallbackOrOptions, ...(maybeOptions || {}) }
      : englishPhoneticFallbackOrOptions || maybeOptions || {};

  const normalized = normalizeBanglaForSpeech(banglaText);
  if (!normalized) return 'unsupported';
  const lease = acquireSpeechLease('bangla');
  if (!lease) {
    opts.onEnd?.();
    return 'unsupported';
  }

  const gender = opts.speaker || getPreferredBanglaVoiceGender();
  const request: TtsSynthesisRequest = {
    text: normalized,
    speakerId: gender === 'male' ? 'speaker_bn_m' : 'speaker_bn_f',
    gender,
    accent: 'bn-BD',
    speed: opts.speed ?? 0.95,
    deliveryProfile: 'friendly_conversation',
    contentVersion: 'bn_v4'
  };
  void playSynthesized(
    request,
    lease,
    (label) => {
      void speakWithBrowserBangla(normalized, opts.englishFallback, { ...opts, speaker: gender }, lease, label);
    },
    { onStart: opts.onStart, onEnd: opts.onEnd }
  );
  return 'bangla';
}
