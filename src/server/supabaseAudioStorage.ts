/**
 * Supabase Storage audio cache (docs/LISTENING-AUDIO-CACHE.md Option B,
 * implemented): generated-once MP3s persist in a PRIVATE bucket so a
 * Render ephemeral-disk restart costs a download, not re-synthesis
 * against Gemini quota / Edge rate limits.
 *
 * Covers every repeatable spoken surface, not only Listening:
 * listening sections (listening/ prefix, owned by
 * listeningAudioLibrary.ts) and short clips (clips/<category>/)
 * for vocabulary, idioms, phrases, collocations, spelling, grammar
 * examples, model answers, partner preview/Hear, Barnaby lines and
 * question-bank prompts — all of which funnel through
 * getOrGenerateAudio in server.ts with a deterministic hash identity
 * (text + voice + mastering + profile + version). Cache-on-first-play:
 * nothing here prewarms thousands of lexical clips eagerly.
 *
 * Rules that must not weaken:
 * - Server-only secret/service-role key from env; never the
 *   publishable/anon key, never from the browser, never logged.
 * - Private bucket; learners keep using the existing authenticated
 *   API routes, the server proxies bytes (range/headers unchanged).
 * - Degraded (formant/Translate fallback) audio is NEVER uploaded as
 *   clean — callers upload only clean providers, and remote hits
 *   re-validate the stored provider label before serving.
 * - Absent env / unreachable storage = local-disk behaviour exactly
 *   as before; a storage failure never breaks Play.
 */
import { SUPABASE_PUBLIC_URL } from '../config/supabasePublic.ts';

export interface RemoteAudioObjectStore {
  readonly bucket: string;
  /** Object bytes, or null on miss/failure (never throws). */
  get(key: string): Promise<Buffer | null>;
  /** True only when the upload was accepted. Never throws. */
  put(key: string, buffer: Buffer, contentType: string): Promise<boolean>;
  /** Object names under a prefix, or null when listing failed. */
  list(prefix: string): Promise<string[] | null>;
  /** Create the private bucket if missing (idempotent). */
  ensureBucket(): Promise<boolean>;
  snapshot(): RemoteAudioStorageSnapshot;
}

export interface RemoteAudioStorageSnapshot {
  configured: boolean;
  bucket: string;
  /** Last storage operation outcome; 'unknown' until first use. */
  reachable: boolean | 'unknown';
  lastError: string | null;
  hits: number;
  misses: number;
  uploads: number;
  uploadFailures: number;
}

export const DEFAULT_AUDIO_BUCKET = 'bandsprint-audio';

/** Repeatable-content categories stored under clips/<category>/. */
export const AUDIO_CACHE_CATEGORIES = [
  'vocab', 'synonym', 'sentence_structure', 'idiom', 'phrase', 'collocation', 'spelling', 'grammar',
  'model', 'partner', 'barnaby', 'question', 'preview', 'lexical',
  'feedback', 'general',
] as const;
export type AudioCacheCategory = (typeof AUDIO_CACHE_CATEGORIES)[number];

const PROFILE_CATEGORY: Record<string, AudioCacheCategory> = {
  vocabulary_example: 'vocab',
  // Word/idiom/phrase/collocation/spelling pronunciation taps share
  // this profile; 'lexical' is the honest umbrella when the client
  // did not name the exact surface.
  pronunciation_model: 'lexical',
  partner_conversation: 'partner',
  friendly_conversation: 'partner',
  barnaby_companion: 'barnaby',
  examiner_question: 'question',
  examiner_instruction: 'question',
  natural_conversation: 'preview',
  feedback_explanation: 'feedback',
};

/**
 * Category for one clip. An explicit client/API category wins when it
 * is on the allowlist (so idiom/phrase surfaces can label precisely);
 * otherwise the delivery profile decides. Pure.
 */
export function audioCacheCategory(
  deliveryProfile: string | undefined,
  explicitCategory?: string,
): AudioCacheCategory {
  const explicit = (explicitCategory || '').trim().toLowerCase();
  if ((AUDIO_CACHE_CATEGORIES as readonly string[]).includes(explicit)) {
    return explicit as AudioCacheCategory;
  }
  return PROFILE_CATEGORY[(deliveryProfile || '').trim()] || 'general';
}

/** Remote key for one short clip; hash already carries text+voice+
 *  mastering+profile+version identity (buildStudioTtsCacheKey). */
export function remoteClipKey(category: AudioCacheCategory, hash: string): string {
  return `clips/${category}/${hash}.mp3`;
}
export function remoteClipMetaKey(category: AudioCacheCategory, hash: string): string {
  return `clips/${category}/${hash}.meta.json`;
}
/** Remote key for one mastered listening section (planHash carries
 *  script+speakers+pauses+audio version). */
export function remoteListeningKey(setId: string, section: number, planHash: string): string {
  return `listening/listening_${setId}_s${section}_${planHash}.mp3`;
}
export function remoteListeningMetaKey(setId: string, section: number, planHash: string): string {
  return `${remoteListeningKey(setId, section, planHash)}.meta.json`;
}

/**
 * Which getOrGenerateAudio results may persist remotely. Pure.
 * Listening segments are excluded (the mastered section file is the
 * canonical remote object; 345 segment objects would only duplicate
 * it), degraded providers are excluded (never persisted as clean),
 * and very long one-off text is excluded (repeatable content only).
 */
export function isRemoteCacheableClip(input: {
  deliveryProfile?: string;
  contentVersion?: string;
  textLength: number;
  providerUsed?: string;
}): boolean {
  if (input.providerUsed === 'translate-tts-fallback') return false;
  const profile = (input.deliveryProfile || '').trim();
  if (profile === 'listening_dialogue' || profile === 'formal_lecture') return false;
  if ((input.contentVersion || '').startsWith('listening-audio')) return false;
  if (input.textLength <= 0 || input.textLength > 2_400) return false;
  return true;
}

export interface RemoteClipMeta {
  providerUsed: string;
  actualVoiceId: string;
  fallbackStatus: string;
  failureCategory: string;
  stylePromptStatus?: string;
  pitchShiftDisclosure?: string;
  vocalCalibrationVersion: string;
  category: string;
  createdAt: number;
}

/**
 * Validate a remote clip meta before serving its bytes. Pure.
 * A degraded or legacy-mastering object must never replay as clean
 * studio audio just because it survived in storage.
 */
export function isServableRemoteClipMeta(
  meta: Partial<RemoteClipMeta> | null | undefined,
  masteringVersion: string,
): meta is RemoteClipMeta {
  return Boolean(meta)
    && typeof meta!.providerUsed === 'string'
    && meta!.providerUsed !== 'translate-tts-fallback'
    && (meta!.providerUsed === 'edge-neural' || meta!.providerUsed === 'gemini-neural-tts')
    && typeof meta!.actualVoiceId === 'string' && meta!.actualVoiceId.length > 0
    && meta!.vocalCalibrationVersion === masteringVersion;
}

interface SupabaseAudioStorageDeps {
  url: string;
  key: string;
  bucket: string;
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
}

export function createSupabaseAudioStorage(
  deps: SupabaseAudioStorageDeps,
): RemoteAudioObjectStore {
  const base = deps.url.replace(/\/$/, '');
  const fetchImpl = deps.fetchImpl || fetch;
  const log = deps.log || ((m: string) => console.info(m));
  const state = {
    reachable: 'unknown' as boolean | 'unknown',
    lastError: null as string | null,
    hits: 0, misses: 0, uploads: 0, uploadFailures: 0,
    bucketEnsured: false,
  };
  // Storage API requires an Authorization header even for new
  // sb_secret_ keys (verified live 2027-01-01: apikey-only gets
  // 400 "headers must have required property 'authorization'";
  // Bearer <secret> succeeds). PostgREST differs — see
  // supabaseRestHeaders in supabaseSync.ts.
  const headers = (extra: Record<string, string> = {}) => ({
    apikey: deps.key,
    Authorization: `Bearer ${deps.key}`,
    ...extra,
  });
  const noteFailure = (op: string, detail: string) => {
    state.reachable = false;
    state.lastError = `${op}: ${detail}`.slice(0, 160);
  };
  const objectUrl = (key: string) =>
    `${base}/storage/v1/object/${deps.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;

  const ensureBucket = async (): Promise<boolean> => {
    if (state.bucketEnsured) return true;
    try {
      const res = await fetchImpl(`${base}/storage/v1/bucket`, {
        method: 'POST',
        headers: headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ id: deps.bucket, name: deps.bucket, public: false }),
      });
      // 200 created; 400/409 "already exists" is equally fine.
      if (res.ok || res.status === 400 || res.status === 409) {
        state.bucketEnsured = true;
        state.reachable = true;
        return true;
      }
      noteFailure('bucket', `HTTP ${res.status}`);
      return false;
    } catch (err) {
      noteFailure('bucket', err instanceof Error ? err.message : 'network');
      return false;
    }
  };

  return {
    bucket: deps.bucket,
    ensureBucket,
    async get(key) {
      try {
        const res = await fetchImpl(objectUrl(key), { headers: headers() });
        if (res.status === 404 || res.status === 400) {
          state.misses += 1;
          state.reachable = true;
          return null;
        }
        if (!res.ok) {
          noteFailure('get', `HTTP ${res.status}`);
          return null;
        }
        const buffer = Buffer.from(await res.arrayBuffer());
        if (buffer.length === 0) { state.misses += 1; return null; }
        state.hits += 1;
        state.reachable = true;
        return buffer;
      } catch (err) {
        noteFailure('get', err instanceof Error ? err.message : 'network');
        return null;
      }
    },
    async put(key, buffer, contentType) {
      try {
        await ensureBucket();
        const res = await fetchImpl(objectUrl(key), {
          method: 'POST',
          headers: headers({
            'Content-Type': contentType,
            'x-upsert': 'true',
            // Content-hash keys are immutable; let any CDN/edge in
            // front of storage keep them.
            'cache-control': 'public, max-age=31536000, immutable',
          }),
          body: new Uint8Array(buffer),
        });
        if (!res.ok) {
          state.uploadFailures += 1;
          noteFailure('put', `HTTP ${res.status}`);
          log(`[AudioStorage] upload failed key=${key} HTTP ${res.status}; local cache still serves`);
          return false;
        }
        state.uploads += 1;
        state.reachable = true;
        return true;
      } catch (err) {
        state.uploadFailures += 1;
        noteFailure('put', err instanceof Error ? err.message : 'network');
        return false;
      }
    },
    async list(prefix) {
      try {
        const res = await fetchImpl(`${base}/storage/v1/object/list/${deps.bucket}`, {
          method: 'POST',
          headers: headers({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ prefix, limit: 1000, offset: 0 }),
        });
        if (!res.ok) {
          noteFailure('list', `HTTP ${res.status}`);
          return null;
        }
        const rows = await res.json() as Array<{ name?: string }>;
        state.reachable = true;
        return Array.isArray(rows)
          ? rows.map((r) => r?.name || '').filter(Boolean)
          : null;
      } catch (err) {
        noteFailure('list', err instanceof Error ? err.message : 'network');
        return null;
      }
    },
    snapshot() {
      return {
        configured: true,
        bucket: deps.bucket,
        reachable: state.reachable,
        lastError: state.lastError,
        hits: state.hits,
        misses: state.misses,
        uploads: state.uploads,
        uploadFailures: state.uploadFailures,
      };
    },
  };
}

/**
 * Build the store from env, or null when unconfigured/disabled —
 * null means exact pre-existing local-disk behaviour. The secret key
 * is required: storage writes with the publishable key would need
 * public policies, which this design deliberately never creates.
 */
export function supabaseAudioStorageFromEnv(
  env: Record<string, string | undefined> = process.env,
  fetchImpl?: typeof fetch,
): RemoteAudioObjectStore | null {
  const flag = (env.SUPABASE_AUDIO_CACHE || '').trim().toLowerCase();
  if (flag === '0' || flag === 'false' || flag === 'off') return null;
  const key = (env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!key) return null;
  const url = (env.SUPABASE_URL?.trim() || SUPABASE_PUBLIC_URL).replace(/\/$/, '');
  const bucket = (env.SUPABASE_AUDIO_BUCKET || '').trim() || DEFAULT_AUDIO_BUCKET;
  return createSupabaseAudioStorage({ url, key, bucket, fetchImpl });
}

export const UNCONFIGURED_AUDIO_STORAGE_SNAPSHOT: RemoteAudioStorageSnapshot = {
  configured: false,
  bucket: DEFAULT_AUDIO_BUCKET,
  reachable: 'unknown',
  lastError: null,
  hits: 0, misses: 0, uploads: 0, uploadFailures: 0,
};
