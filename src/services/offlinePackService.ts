/**
 * BandSprint — Offline-First Mobile PWA Study & Audio Pack Service
 * Uses IndexedDB (`idb`) for Daily Sprint decks + Cache Storage
 * (shared OFFLINE_AUDIO_CACHE_NAME, hash-keyed, TTL-stamped,
 * non-primary-excluded) for pre-cached neural MP3 warm-up clips.
 * Synthesis is POST-only: utterance text never enters a URL.
 */

import { openDB, IDBPDatabase } from 'idb';
import {
  getPreferredAccent,
  getPreferredStudioSpeakerId,
  OfficialIELTSAccent,
  PROFESSIONAL_STUDIO_VOICES
} from '../config/voiceConfig';
import {
  LEGACY_OFFLINE_AUDIO_CACHE_NAMES,
  OFFLINE_AUDIO_CACHE_NAME,
  OFFLINE_AUDIO_CACHED_AT_HEADER,
  buildTtsPersistentCacheUrl,
  fetchTtsAudio,
  isNonPrimaryTtsHeaders,
  OFFLINE_AUDIO_PROVIDER_HEADER,
  isReadableCachedAudioClip,
  isTtsAuthRequiredError,
  promptSignInForTts
} from './ttsClient';

const OFFLINE_DB_NAME = 'bandsprint_offline_packs_v1';
const OFFLINE_DB_VERSION = 1;
const STORE_PACKS = 'study_packs';
const AUDIO_CACHE_NAME = OFFLINE_AUDIO_CACHE_NAME;
const LEGACY_AUDIO_CACHE_NAMES = LEGACY_OFFLINE_AUDIO_CACHE_NAMES;
const CACHED_AT_HEADER = OFFLINE_AUDIO_CACHED_AT_HEADER;
export const OFFLINE_PACK_TOTAL_CLIPS = 6;

export interface OfflineStudyPackMeta {
  id: string;
  accent: OfficialIELTSAccent;
  speakerId: string;
  cachedDecksCount: number;
  cachedAudioClipsCount: number;
  updatedAt: number;
  items: Array<{ id: string; title: string; term: string; example: string }>;
}

export interface OfflinePackStatus {
  isReady: boolean;
  accent: OfficialIELTSAccent | null;
  cachedDecksCount: number;
  cachedAudioClipsCount: number;
  updatedAt: number | null;
  /** True when synthesis returned 401: sign in before downloading. */
  authRequired?: boolean;
  /** Clips a complete pack must hold; ready means all of them readable. */
  totalAudioClipsCount: number;
}

const HIGH_YIELD_OFFLINE_ITEMS = [
  {
    id: 'off_1',
    title: 'Paraphrase Pivot',
    term: 'mitigate adverse impacts',
    example: 'Urban green corridors help mitigate the adverse impacts of rising summer temperatures.'
  },
  {
    id: 'off_2',
    title: 'Academic Contrast',
    term: 'notwithstanding this trend',
    example: 'Notwithstanding this trend, rural rail investment remains critical for regional equity.'
  },
  {
    id: 'off_3',
    title: 'Listening Self-Correction',
    term: 'actually, let me correct that',
    example: 'The conference begins on Tuesday the fourteenth; actually, let me correct that, it was moved to Thursday the sixteenth.'
  },
  {
    id: 'off_4',
    title: 'Task 2 Precision',
    term: 'a compelling body of evidence',
    example: 'A compelling body of evidence indicates that early bilingual education strengthens executive attention.'
  },
  {
    id: 'off_5',
    title: 'Speaking Part 3 Hedging',
    term: 'it is plausible to argue',
    example: 'It is plausible to argue that automation reshapes entry-level careers rather than eliminating human judgment.'
  },
  {
    id: 'off_6',
    title: 'Data Description (Task 1)',
    term: 'experienced a pronounced surge',
    example: 'Renewable solar capacity experienced a pronounced surge between twenty eighteen and twenty twenty-four.'
  }
];

let dbPromise: Promise<IDBPDatabase> | null = null;

function getOfflineDb(): Promise<IDBPDatabase> | null {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return null;
  if (!dbPromise) {
    dbPromise = openDB(OFFLINE_DB_NAME, OFFLINE_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_PACKS)) {
          db.createObjectStore(STORE_PACKS, { keyPath: 'id' });
        }
      }
    });
  }
  return dbPromise;
}

export async function getOfflinePackStatus(): Promise<OfflinePackStatus> {
  const total = HIGH_YIELD_OFFLINE_ITEMS.length;
  try {
    const db = await getOfflineDb();
    // Count only clips for THIS pack's items (by exact cache key for the
    // pack's accent/speaker when known) that are present and readable.
    const pack = db
      ? ((await db.get(STORE_PACKS, 'daily_sprint_core')) as
          | OfflineStudyPackMeta
          | undefined)
      : undefined;
    const accent = pack?.accent ?? getPreferredAccent();
    const speakerId = pack?.speakerId ?? getPreferredStudioSpeakerId();
    const accentVoice = PROFESSIONAL_STUDIO_VOICES.find(
      (v) => v.speakerId === speakerId
    );
    let readableClips = 0;
    if (typeof caches !== 'undefined') {
      for (const legacy of LEGACY_AUDIO_CACHE_NAMES) {
        await caches.delete(legacy).catch(() => false);
      }
      const cache = await caches.open(AUDIO_CACHE_NAME);
      for (const item of HIGH_YIELD_OFFLINE_ITEMS) {
        const key = buildTtsPersistentCacheUrl({
          text: item.example,
          speakerId,
          gender: accentVoice?.gender,
          speed: 1.0,
          accent,
          deliveryProfile: 'vocabulary_example'
        });
        const hit = await cache.match(key);
        if (await isReadableCachedAudioClip(hit)) {
          readableClips += 1;
        } else if (hit) {
          await cache.delete(key).catch(() => false);
        }
      }
    }
    return {
      // Honest ready: every pack clip present and readable. A metadata
      // record or a partial download is NOT ready.
      isReady: readableClips >= total,
      accent: readableClips > 0 ? accent : null,
      cachedDecksCount: pack ? pack.cachedDecksCount : 0,
      cachedAudioClipsCount: readableClips,
      totalAudioClipsCount: total,
      updatedAt: pack?.updatedAt ?? null
    };
  } catch {
    return {
      isReady: false,
      accent: null,
      cachedDecksCount: 0,
      cachedAudioClipsCount: 0,
      totalAudioClipsCount: total,
      updatedAt: null
    };
  }
}

export async function downloadOfflineStudyPack(
  onProgress?: (done: number, total: number) => void
): Promise<OfflinePackStatus> {
  const accent = getPreferredAccent();
  const speakerId = getPreferredStudioSpeakerId();
  const accentVoice = PROFESSIONAL_STUDIO_VOICES.find((v) => v.speakerId === speakerId);
  const total = HIGH_YIELD_OFFLINE_ITEMS.length;
  let cachedClips = 0;

  // 1. Pre-cache neural MP3 clips (POST synthesis, hash cache keys,
  // non-primary clips excluded by header check, TTL+provider stamps stored).
  let authRequired = false;
  if (typeof caches !== 'undefined') {
    for (const legacy of LEGACY_AUDIO_CACHE_NAMES) {
      await caches.delete(legacy).catch(() => false);
    }
    const cache = await caches.open(AUDIO_CACHE_NAME);
    for (let i = 0; i < HIGH_YIELD_OFFLINE_ITEMS.length; i++) {
      const item = HIGH_YIELD_OFFLINE_ITEMS[i];
      const request = {
        text: item.example,
        speakerId,
        gender: accentVoice?.gender,
        speed: 1.0,
        accent,
        deliveryProfile: 'vocabulary_example'
      };
      try {
        const result = await fetchTtsAudio(request);
        if (
          !result.nonPrimary &&
          !isNonPrimaryTtsHeaders(result.headers) &&
          result.blob.size >= 256
        ) {
          await cache.put(
            buildTtsPersistentCacheUrl(request),
            new Response(result.blob, {
              headers: {
                'Content-Type': result.blob.type || 'audio/mpeg',
                [CACHED_AT_HEADER]: String(Date.now()),
                [OFFLINE_AUDIO_PROVIDER_HEADER]: result.provider || ''
              }
            })
          );
          cachedClips += 1;
        }
      } catch (err) {
        if (isTtsAuthRequiredError(err)) {
          // One 401 stops the pack: no repeated quota-burning retries.
          authRequired = true;
          promptSignInForTts('practice');
          onProgress?.(total, total);
          break;
        }
        // Non-fatal: continue caching remaining items
      }
      onProgress?.(i + 1, total);
    }
  } else {
    onProgress?.(total, total);
  }

  // 2. Store structured Daily Sprint offline deck in IndexedDB
  const now = Date.now();
  const packRecord: OfflineStudyPackMeta = {
    id: 'daily_sprint_core',
    accent,
    speakerId,
    cachedDecksCount: HIGH_YIELD_OFFLINE_ITEMS.length,
    cachedAudioClipsCount: cachedClips,
    updatedAt: now,
    items: HIGH_YIELD_OFFLINE_ITEMS
  };

  try {
    const db = await getOfflineDb();
    if (db) {
      await db.put(STORE_PACKS, packRecord);
    }
  } catch {
    // ignore storage errors
  }

  return {
    // Partial packs are labelled partial by the count, never "ready".
    isReady: cachedClips >= total,
    accent,
    cachedDecksCount: packRecord.cachedDecksCount,
    cachedAudioClipsCount: cachedClips,
    totalAudioClipsCount: total,
    updatedAt: now,
    authRequired
  };
}

export async function clearOfflineStudyPack(): Promise<void> {
  try {
    const db = await getOfflineDb();
    if (db) {
      await db.delete(STORE_PACKS, 'daily_sprint_core');
    }
    if (typeof caches !== 'undefined') {
      await caches.delete(AUDIO_CACHE_NAME);
      for (const legacy of LEGACY_AUDIO_CACHE_NAMES) {
        await caches.delete(legacy);
      }
    }
  } catch {
    // ignore
  }
}
