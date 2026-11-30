/**
 * Studio-grade bilingual speech helper for English (en-GB) and Bangla (bn-BD).
 * Primary: Server-side cached Neural TTS (/api/tts/stream with bn-BD-NabanitaNeural / bn-BD-PradeepNeural & en-GB-SoniaNeural).
 * Fallback: Client-side Web Speech API with voice-ready waiting and Bengali danda chunking when offline or unavailable.
 */

import { getPreferredVoiceGender } from '../config/voiceConfig';

export type SpeechPlaybackMode = 'english' | 'bangla' | 'fallback' | 'unsupported';
export type BanglaVoiceGender = 'female' | 'male';

export interface BanglaSpeakOptions {
  speaker?: BanglaVoiceGender;
  speed?: number;
  englishFallback?: string;
  onStart?: () => void;
  onEnd?: () => void;
}

const BANGLA_VOICE_STORAGE_KEY = 'bandsprint_bangla_voice_gender_v2';
const LEGACY_BANGLA_VOICE_STORAGE_KEY = 'bandsprint_bangla_voice_gender';
const clientAudioCache = new Map<string, string>();
let activeHtmlAudio: HTMLAudioElement | null = null;
let browserSpeechToken = 0;

export function getPreferredBanglaVoiceGender(): BanglaVoiceGender {
  if (typeof window === 'undefined') return 'male';
  try {
    const stored = window.localStorage.getItem(BANGLA_VOICE_STORAGE_KEY);
    if (stored === 'male' || stored === 'female') return stored;
    return getPreferredVoiceGender();
  } catch {
    return 'male';
  }
}

export function setPreferredBanglaVoiceGender(gender: BanglaVoiceGender): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BANGLA_VOICE_STORAGE_KEY, gender);
    window.localStorage.setItem(LEGACY_BANGLA_VOICE_STORAGE_KEY, gender);
    window.dispatchEvent(new CustomEvent('bandsprint_bangla_voice_changed', { detail: { gender } }));
  } catch {}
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

function stopHtmlAudioOnly(): void {
  if (activeHtmlAudio) {
    try {
      activeHtmlAudio.pause();
      activeHtmlAudio.currentTime = 0;
    } catch {}
    activeHtmlAudio = null;
  }
}

export function stopAllSpeech(): void {
  browserSpeechToken += 1;
  stopHtmlAudioOnly();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }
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

function speakWithBrowserEnglish(text: string, rate = 0.94): SpeechPlaybackMode {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
    return 'unsupported';
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text.trim());
    const voices = window.speechSynthesis.getVoices();
    const gbVoice = pickVoice(voices, ['en-GB', 'en-AU', 'en-US']);
    if (gbVoice) utter.voice = gbVoice;
    utter.lang = gbVoice?.lang || 'en-GB';
    utter.rate = rate;
    window.speechSynthesis.speak(utter);
    return 'english';
  } catch {
    return 'unsupported';
  }
}

async function speakWithBrowserBangla(
  banglaText: string,
  englishPhoneticFallback?: string,
  options?: BanglaSpeakOptions
): Promise<SpeechPlaybackMode> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    options?.onEnd?.();
    return 'unsupported';
  }
  const token = ++browserSpeechToken;
  try {
    window.speechSynthesis.cancel();
    const voices = await waitForVoices();
    if (token !== browserSpeechToken) return 'bangla';

    const preferredGender = options?.speaker || getPreferredBanglaVoiceGender();
    const { voice: bnVoice, isExplicitMaleMatch } = pickBestBanglaVoice(voices, preferredGender);

    if (bnVoice || !englishPhoneticFallback) {
      const normalized = normalizeBanglaForSpeech(banglaText);
      const chunks = splitBanglaChunks(normalized, 190);
      options?.onStart?.();

      const speakChunkAt = (index: number) => {
        if (token !== browserSpeechToken || index >= chunks.length) {
          options?.onEnd?.();
          return;
        }
        const utter = new SpeechSynthesisUtterance(chunks[index]);
        if (bnVoice) utter.voice = bnVoice;
        utter.lang = bnVoice?.lang || 'bn-BD';
        utter.rate = options?.speed ?? 0.94;
        utter.pitch = preferredGender === 'male' ? (isExplicitMaleMatch ? 0.94 : 0.78) : 1.03;
        utter.onend = () => {
          if (index + 1 < chunks.length) {
            speakChunkAt(index + 1);
          } else {
            options?.onEnd?.();
          }
        };
        utter.onerror = () => {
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
    utter.onend = () => options?.onEnd?.();
    utter.onerror = () => options?.onEnd?.();
    window.speechSynthesis.speak(utter);
    return 'fallback';
  } catch {
    options?.onEnd?.();
    return 'unsupported';
  }
}

export const OFFLINE_AUDIO_CACHE_NAME = 'bandsprint-audio-pack-v2';

export function buildTtsStreamUrl(
  text: string,
  speakerId: string,
  accent: string,
  speed: number,
  gender?: BanglaVoiceGender
): string {
  const params = new URLSearchParams({
    text: text.trim(),
    speakerId,
    accent,
    speed: String(speed),
    profile: accent === 'bn-BD' ? 'friendly_conversation' : 'pronunciation_model',
    v: 'bn_v4'
  });
  if (gender) {
    params.set('gender', gender);
  }
  return `/api/tts/stream?${params.toString()}`;
}

async function getBlobUrlFromPersistentCache(url: string): Promise<string | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    const cache = await caches.open(OFFLINE_AUDIO_CACHE_NAME);
    const matched = await cache.match(url);
    if (!matched) return null;
    const blob = await matched.blob();
    if (!blob || blob.size < 256) return null;
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

async function storeResponseInPersistentCache(url: string, res: Response): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cache = await caches.open(OFFLINE_AUDIO_CACHE_NAME);
    await cache.put(url, res);
  } catch {}
}

async function playCachedNeuralStream(
  text: string,
  speakerId: string,
  accent: string,
  speed: number,
  onFallback: () => void,
  callbacks?: { onStart?: () => void; onEnd?: () => void; gender?: BanglaVoiceGender }
): Promise<void> {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') {
    onFallback();
    return;
  }
  const trimmed = text.trim();
  if (!trimmed) return;

  const cacheKey = `${speakerId}::${callbacks?.gender || 'auto'}::${accent}::${speed.toFixed(2)}::${trimmed}`;
  const streamUrl = buildTtsStreamUrl(trimmed, speakerId, accent, speed, callbacks?.gender);

  try {
    let playUrl = clientAudioCache.get(cacheKey);
    if (!playUrl) {
      const persistedUrl = await getBlobUrlFromPersistentCache(streamUrl);
      if (persistedUrl) {
        playUrl = persistedUrl;
      } else {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          onFallback();
          return;
        }
        const res = await fetch(streamUrl);
        if (!res.ok) {
          throw new Error(`TTS HTTP ${res.status}`);
        }
        const resForCache = res.clone();
        const blob = await res.blob();
        if (!blob || blob.size < 256) {
          throw new Error('Empty neural audio blob');
        }
        void storeResponseInPersistentCache(streamUrl, resForCache);
        playUrl = URL.createObjectURL(blob);
      }

      if (clientAudioCache.size > 80) {
        const firstKey = clientAudioCache.keys().next().value;
        if (firstKey) {
          const oldUrl = clientAudioCache.get(firstKey);
          if (oldUrl) URL.revokeObjectURL(oldUrl);
          clientAudioCache.delete(firstKey);
        }
      }
      clientAudioCache.set(cacheKey, playUrl);
    }

    stopAllSpeech();
    const audio = new Audio(playUrl);
    activeHtmlAudio = audio;
    audio.onplay = () => {
      callbacks?.onStart?.();
    };
    audio.onended = () => {
      if (activeHtmlAudio === audio) activeHtmlAudio = null;
      callbacks?.onEnd?.();
    };
    audio.onerror = () => {
      if (activeHtmlAudio === audio) activeHtmlAudio = null;
      onFallback();
    };
    await audio.play();
  } catch {
    onFallback();
  }
}

export async function countOfflineAudioPackClips(): Promise<number> {
  if (typeof window === 'undefined' || !('caches' in window)) return 0;
  try {
    const cache = await caches.open(OFFLINE_AUDIO_CACHE_NAME);
    const keys = await cache.keys();
    return keys.length;
  } catch {
    return 0;
  }
}

export async function precacheDailyAudioPack(
  items: Array<{ english?: string; bangla?: string }>,
  onProgress?: (done: number, total: number) => void
): Promise<{ cached: number; total: number }> {
  if (typeof window === 'undefined' || !('caches' in window)) {
    return { cached: 0, total: 0 };
  }
  const urls: string[] = [];
  const seen = new Set<string>();
  const preferredBanglaGender = getPreferredBanglaVoiceGender();
  const preferredBanglaSpeakerId =
    preferredBanglaGender === 'male' ? 'speaker_bn_m' : 'speaker_bn_f';

  for (const item of items) {
    if (item.english && item.english.trim()) {
      const u = buildTtsStreamUrl(item.english.trim(), 'speaker_05', 'en-GB', 0.94);
      if (!seen.has(u)) {
        seen.add(u);
        urls.push(u);
      }
    }
    if (item.bangla && item.bangla.trim()) {
      const normalizedBn = normalizeBanglaForSpeech(item.bangla);
      const u = buildTtsStreamUrl(
        normalizedBn,
        preferredBanglaSpeakerId,
        'bn-BD',
        0.95,
        preferredBanglaGender
      );
      if (!seen.has(u)) {
        seen.add(u);
        urls.push(u);
      }
    }
    if (urls.length >= 60) break;
  }

  const total = urls.length;
  if (total === 0) return { cached: 0, total: 0 };

  let cache: Cache;
  try {
    cache = await caches.open(OFFLINE_AUDIO_CACHE_NAME);
  } catch {
    return { cached: 0, total };
  }

  let done = 0;
  let cachedCount = 0;
  onProgress?.(0, total);

  for (let i = 0; i < urls.length; i += 4) {
    const batch = urls.slice(i, i + 4);
    await Promise.all(
      batch.map(async (url) => {
        try {
          const existing = await cache.match(url);
          if (existing) {
            cachedCount += 1;
          } else {
            const res = await fetch(url);
            if (res.ok) {
              const contentType = res.headers.get('content-type') || '';
              if (contentType.includes('audio') || contentType.includes('octet-stream') || contentType === '') {
                await cache.put(url, res);
                cachedCount += 1;
              }
            }
          }
        } catch {
          // Ignore individual failures cleanly so offline pack completes cleanly
        } finally {
          done += 1;
          onProgress?.(done, total);
        }
      })
    );
  }

  return { cached: cachedCount, total };
}

export function speakEnglishTerm(text: string, rate = 0.94): SpeechPlaybackMode {
  const trimmed = text.trim();
  if (!trimmed) return 'unsupported';
  stopAllSpeech();

  // Instant neural British RP audio with seamless persistent cache & browser Web Speech fallback
  void playCachedNeuralStream(trimmed, 'speaker_05', 'en-GB', rate, () => {
    speakWithBrowserEnglish(trimmed, rate);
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
  stopAllSpeech();

  const gender = opts.speaker || getPreferredBanglaVoiceGender();
  const speakerId = gender === 'male' ? 'speaker_bn_m' : 'speaker_bn_f';
  const speed = opts.speed ?? 0.95;

  // Studio-quality Bangladeshi Bengali (bn-BD-PradeepNeural / bn-BD-NabanitaNeural) with persistent cache & fallback
  void playCachedNeuralStream(
    normalized,
    speakerId,
    'bn-BD',
    speed,
    () => {
      void speakWithBrowserBangla(normalized, opts.englishFallback, { ...opts, speaker: gender });
    },
    { onStart: opts.onStart, onEnd: opts.onEnd, gender }
  );
  return 'bangla';
}
