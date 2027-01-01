import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { ServerUser, ServerSession } from '../db.ts';
import {
  describeVoiceProvider,
  disclosureForProvider,
  headerSafeDisclosure,
  isElderSpeakerId,
  isNonPrimaryCacheEntryFresh,
  isPrimaryVoiceProvider,
  isTranslateTtsFallbackEnabled,
  NON_PRIMARY_AUDIO_CACHE_TTL_MS,
  normalizeVoiceFallbackStatus,
  VOICE_PROVIDER_ORDER,
  VOICE_PROVIDER_ORDER_LABEL,
  type VoiceDisclosure,
  type VoiceFallbackStatus
} from '../../config/voiceTruth.ts';
import { enforceQuota, maybePruneTtsDiskCache, refundQuota } from '../quota.ts';
import { audioOutcomeMiddleware } from '../reliabilityCounters.ts';
import { BARNABY_CACHE_NAMESPACE, STUDIO_CACHE_NAMESPACE } from '../studioVoiceIdentity.ts';
import { mapWithConcurrency, withWaitBound } from '../studioAudioFastPath.ts';
import { parseByteRangeHeader } from '../listeningAudioLibrary.ts';
import {
  FAST_VOICE_SERVER_WAIT_MS,
  planDialogueProviders,
} from '../edgeVoicePolicy.ts';

/** Single-utterance synthesis bound: past it, honest 503 + Retry so
 *  the client reaches its labelled device voice within its own
 *  deadline instead of stacking provider queues (partner Hear). */
export const TTS_SINGLE_SYNTH_WAIT_MS = 25_000;

/** Fast-path (partner Hear/reply, studio preview, Barnaby) synthesis
 *  bound: 15s so a cooldown wait + full sibling chain can land a
 *  CLEAN clip — the old 6.5s bound fired first and degraded/device
 *  voice won. Client deadline sits just above this. Degraded is
 *  refused on this path; failure is honest 503 + Retry/device. */
export const TTS_FAST_SYNTH_WAIT_MS = FAST_VOICE_SERVER_WAIT_MS;

/** Only this exact client hint may reorder providers (Edge first).
 *  It can only choose the cheaper/faster provider, never bypass
 *  auth/quota guards, and the result stays labelled non-primary. */
export function parseProviderHint(raw: unknown): 'edge-primary' | undefined {
  return raw === 'edge-primary' ? 'edge-primary' : undefined;
}

export type TtsProviderId =
  | 'gemini-neural-tts'
  | 'edge-neural'
  | 'neural-vocal-tract-studio'
  | 'translate-tts-fallback';

/** Single status vocabulary from voiceTruth (Gemini primary, elders shared). */
export type TtsFallbackStatus = VoiceFallbackStatus;

export interface TtsCharacterSummary {
  id: string;
  name: string;
  gender: 'male' | 'female';
  accent: string;
  edgeVoice: string;
  voiceName?: string;
  voiceDisclosure?: VoiceDisclosure;
}

export interface TtsAudioArtifact {
  buffer: Buffer;
  mimeType: string;
  cacheHash: string;
  character: TtsCharacterSummary;
  providerUsed: TtsProviderId;
  actualVoiceId: string;
  fallbackStatus: TtsFallbackStatus;
  failureCategory: string;
  deliveryProfile: string;
  cacheStatus: string;
  audioSha256: string;
  estimatedDurationMs: number;
  providerOrder?: string;
  voiceDisclosure?: VoiceDisclosure;
  stylePromptStatus?: string;
  pitchShiftDisclosure?: string;
}

export interface TtsAudioCacheEntry {
  buffer: Buffer;
  mimeType: string;
  providerUsed?: TtsProviderId | 'mixed';
  /** Dialogue only: every provider that served a turn (mixed label). */
  providers?: string[];
  actualVoiceId?: string;
  fallbackStatus?: TtsFallbackStatus;
  failureCategory?: 'none' | 'network_error' | 'provider_unavailable' | 'unsupported_voice' | 'timeout';
  vocalCalibrationVersion?: string;
  /** When this entry was stored; bounds short-TTL non-primary reuse. */
  storedAt?: number;
}

/** Non-primary dialogue audio: memory-only short TTL, never disk-canonical. */
export const NON_PRIMARY_DIALOGUE_CACHE_TTL_MS = NON_PRIMARY_AUDIO_CACHE_TTL_MS;
/** @deprecated alias: the short TTL now covers every non-primary provider. */
export const DEGRADED_DIALOGUE_CACHE_TTL_MS = NON_PRIMARY_DIALOGUE_CACHE_TTL_MS;

export interface TtsRouterDeps {
  enforceTtsGuard: (req: express.Request, res: express.Response, charLength: number) => boolean;
  getOrGenerateAudio: (
    text: string,
    speakerId?: string,
    speed?: number,
    genderOverride?: 'male' | 'female',
    cacheContext?: {
      examId?: string;
      recId?: string;
      contentVersion?: string;
      accent?: string;
      deliveryProfile?: string;
      forceProvider?: 'gemini-neural-tts' | 'edge-neural' | 'translate-tts-fallback';
      /** Preview/partner fast chain: Edge first, full sibling chain,
       *  cooldown waits, degraded REFUSED (clean voice or honest
       *  failure — never a robotic clip as the persona). */
      fastVoicePath?: boolean;
      allowDegraded?: boolean;
      /** Interactive request: preempts/pauses background prewarm. */
      synthesisPriority?: 'ondemand' | 'prewarm';
      /** Studio preview / partner Hear clip: file-cached for replay. */
      previewClip?: boolean;
      audioCategory?: string;
    }
  ) => Promise<TtsAudioArtifact | null>;
  getCharacterGeminiVoiceName: (character: any) => string;
  extractAuthUser: (req: express.Request) => { user: ServerUser; session: ServerSession } | null;
  checkRateLimit: (key: string, map: Map<string, number[]>, maxRequests: number, windowMs: number) => boolean;
  ttsRateLimitMap: Map<string, number[]>;
  ttsMaxDialogueTurns: number;
  ttsMaxDialogueChars: number;
  studioMasteringVersion: string;
  audioMemoryCache: Map<string, TtsAudioCacheEntry>;
  setAudioMemoryCache: (key: string, entry: TtsAudioCacheEntry) => void;
  deleteAudioMemoryCache: (key: string) => void;
  cacheDir: string;
  stitchDialogueMp3Segments: (segments: Array<{ buffer: Buffer; pauseAfterMs?: number }>, priority?: 'ondemand' | 'prewarm') => Promise<Buffer>;
  ieltsCharacters: Record<string, unknown>;
}

export function createTtsRouter(deps: TtsRouterDeps) {
  const router = express.Router();
  const {
    enforceTtsGuard,
    getOrGenerateAudio,
    getCharacterGeminiVoiceName,
    extractAuthUser,
    checkRateLimit,
    ttsRateLimitMap,
    ttsMaxDialogueTurns,
    ttsMaxDialogueChars,
    studioMasteringVersion,
    audioMemoryCache,
    setAudioMemoryCache,
    deleteAudioMemoryCache,
    cacheDir,
    stitchDialogueMp3Segments,
    ieltsCharacters
  } = deps;

  // Aggregate reliability counters (counts only, no user/text/IP).
  // Covers every serve this router makes — single, stream, dialogue,
  // memory/disk cache hits, Edge-primary fast path, partner Hear and
  // Barnaby (POST /) — with provider + cache dimensions from the truth
  // headers stamped below. A 200 JSON device-speech fallback
  // (X-Audio-Complete: false) counts as an error, never a success;
  // auth/bad-request rejections are skipped, quota 429s are errors.
  // /speakers is not audio.
  router.use(audioOutcomeMiddleware('tts', { skipPaths: ['/speakers'] }) as any);

  // A cache hit made no provider call: refund the quota unit charged
  // before synthesis so replaying warm audio cannot burn the shared
  // daily TTS cap (and then 429 despite being free to serve).
  const refundIfCacheHit = (req: express.Request, cacheStatus: string, units = 1) => {
    if (units > 0 && cacheStatus.startsWith('HIT')) {
      refundQuota(
        'tts',
        { ip: req.ip || req.socket?.remoteAddress || null, userId: extractAuthUser(req)?.user.id ?? null },
        { units }
      );
    }
  };

  // One disclosure, for the provider that actually served the audio:
  // Gemini primary (elders shared), Edge fallback (Scottish/Northern
  // approximation + elder pitch shift live here, not on Gemini), or
  // degraded Translate. Fallback audio can never masquerade as primary,
  // and primary audio is never labelled a shared fallback.
  const applyVoiceTruthHeaders = (res: express.Response, result: TtsAudioArtifact) => {
    const disclosure = result.voiceDisclosure || result.character.voiceDisclosure;
    res.setHeader('X-Voice-Provider-Order', VOICE_PROVIDER_ORDER.join(' > '));
    res.setHeader('X-Voice-Provider-Label', headerSafeDisclosure(describeVoiceProvider(result.providerUsed)));
    res.setHeader('X-Audio-Complete', 'true');
    if (disclosure) {
      res.setHeader(
        'X-Voice-Disclosure',
        headerSafeDisclosure(disclosureForProvider(disclosure, result.providerUsed))
      );
      const sharedWith =
        result.providerUsed === 'gemini-neural-tts'
          ? disclosure.sharedGeminiVoiceWith
          : disclosure.sharedEdgeVoiceWith;
      const baseVoice =
        result.providerUsed === 'gemini-neural-tts' ? disclosure.geminiVoice : disclosure.edgeVoice;
      res.setHeader(
        'X-Shared-Base-Voice',
        headerSafeDisclosure(
          sharedWith.length > 0
            ? `${baseVoice} shared with ${sharedWith.length} other BandSprint persona${sharedWith.length === 1 ? '' : 's'}`
            : `${baseVoice} unique to this persona`
        )
      );
      if (result.providerUsed !== 'gemini-neural-tts' && disclosure.accentApproximation) {
        res.setHeader('X-Accent-Approximation', headerSafeDisclosure(disclosure.accentApproximation));
      }
    }
    res.setHeader('X-Style-Prompt-Status', result.stylePromptStatus || 'not-applicable');
    // Pitch shift is an Edge/Translate property; never stamp it on Gemini.
    const pitchDisclosure =
      result.providerUsed === 'gemini-neural-tts' ? undefined : result.pitchShiftDisclosure;
    if (pitchDisclosure) {
      res.setHeader('X-Pitch-Shift-Disclosure', headerSafeDisclosure(pitchDisclosure));
    }
    if (result.providerUsed === 'translate-tts-fallback') {
      res.setHeader('X-Degraded-Fallback', 'translate-tts-female-base-voice');
    }
  };

  /**
   * GET /api/tts/stream
   * Synchronous HTML5 <audio src="/api/tts/stream?..."> streaming endpoint.
   * Delivers distinct vocal-tract calibrated audio with truthful telemetry headers.
   */
  router.get('/stream', async (req, res) => {
    try {
      const text = String(req.query.text || '').trim();
      const speakerId = String(req.query.speakerId || 'speaker_04').trim();
      const speed = parseFloat(String(req.query.speed || '1.0')) || 1.0;
      const genderRaw = String(req.query.gender || '').toLowerCase();
      const accent = String(req.query.accent || '').trim();
      const examId = String(req.query.examId || '').trim();
      const recId = String(req.query.recId || '').trim();
      const deliveryProfile = String(req.query.profile || req.query.deliveryProfile || '').trim();
      const audioCategory = String(req.query.category || req.query.audioCategory || '').trim();
      const contentVersion = String(req.query.v || 'v15').trim();
      const genderOverride =
        genderRaw === 'female' ? 'female' : genderRaw === 'male' ? 'male' : undefined;

      if (!text) {
        return res.status(400).send('Text query parameter is required');
      }
      if (!enforceTtsGuard(req, res, text.length)) return;
      if (!enforceQuota(req, res, 'tts', { userId: extractAuthUser(req)?.user.id ?? null })) return;
      maybePruneTtsDiskCache(cacheDir);

      const result = await getOrGenerateAudio(text, speakerId, speed, genderOverride, {
        examId,
        recId,
        contentVersion,
        accent,
        deliveryProfile,
        audioCategory
      });
      if (!result) {
        return res.status(503).send('Audio generation temporarily unavailable');
      }
      refundIfCacheHit(req, result.cacheStatus);

      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Content-Length', String(result.buffer.length));
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('X-Audio-Provenance', 'original-practice-native-multi-accent-studio');
      res.setHeader('X-Requested-Speaker-Id', speakerId);
      res.setHeader('X-Requested-Gender', genderOverride || result.character.gender);
      res.setHeader('X-Resolved-Speaker-Id', result.character.id);
      res.setHeader('X-Character-Name', result.character.name);
      res.setHeader('X-Character-Gender', result.character.gender);
      res.setHeader('X-Character-Accent', result.character.accent);
      res.setHeader(
        'X-Character-Voice',
        result.providerUsed === 'gemini-neural-tts'
          ? getCharacterGeminiVoiceName(result.character)
          : result.character.edgeVoice
      );
      res.setHeader('X-Character-Edge-Voice', result.character.edgeVoice);
      applyVoiceTruthHeaders(res, result);
      res.setHeader('X-Actual-Voice', result.actualVoiceId);
      res.setHeader('X-Audio-Provider', result.providerUsed);
      res.setHeader('X-Resolved-Provider', result.providerUsed);
      res.setHeader('X-Fallback-Status', result.fallbackStatus);
      res.setHeader('X-Failure-Category', result.failureCategory);
      res.setHeader('X-Delivery-Profile', result.deliveryProfile);
      res.setHeader('X-Cache-Status', result.cacheStatus);
      res.setHeader('X-Audio-Cache-Key', result.cacheHash.slice(0, 16));
      res.setHeader('X-Audio-SHA256', result.audioSha256);
      res.setHeader('X-Audio-Duration-Ms', String(result.estimatedDurationMs));
      res.setHeader('X-Audio-Byte-Size', String(result.buffer.length));
      res.setHeader('X-Audio-Format', result.mimeType === 'audio/wav' ? 'audio/wav; rate=24000' : 'audio/mpeg; rate=24000; bitrate=128k');
      res.setHeader('X-Studio-Mastered', studioMasteringVersion);
      // Legacy GET stream: client synthesis is POST-only now. Never
      // let a browser/SW cache text-URL audio (degraded or not).
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      // Accept-Ranges was advertised but ranges were ignored, so a
      // seek re-downloaded/restarted the clip. Serve real 206/416
      // slices (If-Range mismatch -> whole current file).
      const etag = `"${result.audioSha256}"`;
      res.setHeader('ETag', etag);
      const ifRange = req.headers['if-range'];
      const range = ifRange && ifRange !== etag
        ? null
        : parseByteRangeHeader(req.headers.range, result.buffer.length);
      if (range === 'unsatisfiable') {
        res.setHeader('Content-Range', `bytes */${result.buffer.length}`);
        return res.status(416).end();
      }
      if (range) {
        const slice = result.buffer.subarray(range.start, range.end + 1);
        res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${result.buffer.length}`);
        res.setHeader('Content-Length', String(slice.length));
        return res.status(206).send(slice);
      }
      return res.send(result.buffer);
    } catch (err: any) {
      return res.status(500).send(err?.message || 'TTS stream error');
    }
  });

  /**
   * POST /api/tts
   * Receives: { text, speakerId, speed, gender, accent, examId, recId, deliveryProfile, contentVersion }
   * Returns audio/mpeg binary stream of the authentic native speaker with telemetry headers
   */
  router.post('/', async (req, res) => {
    try {
      const {
        text,
        speakerId = 'speaker_04',
        speed = 1.0,
        gender,
        accent,
        examId,
        recId,
        deliveryProfile,
        profile,
        contentVersion = 'v15',
        audioCategory,
        providerHint: providerHintRaw
      } = req.body;
      const providerHint = parseProviderHint(providerHintRaw);

      if (!text || typeof text !== 'string') {
        return res.status(400).json({ error: 'Text is required for TTS generation.' });
      }

      const cleanText = text.trim();
      if (!cleanText) {
        return res.status(400).json({ error: 'Empty text provided.' });
      }
      if (!enforceTtsGuard(req, res, cleanText.length)) return;
      if (!enforceQuota(req, res, 'tts', { userId: extractAuthUser(req)?.user.id ?? null })) return;
      maybePruneTtsDiskCache(cacheDir);

      const genderOverride =
        gender === 'female' ? 'female' : gender === 'male' ? 'male' : undefined;
      const requestProfile = deliveryProfile || profile;
      // Partner/Barnaby one-liners get the fast bound + no-degraded
      // rule even without the Edge-primary hint (Barnaby keeps Gemini
      // primary order; only the bound/refusal applies).
      const oneLineVoice = Boolean(providerHint)
        || requestProfile === 'partner_conversation'
        || requestProfile === 'barnaby_companion';
      const bounded = await withWaitBound(
        getOrGenerateAudio(cleanText, speakerId, speed, genderOverride, {
          examId,
          recId,
          contentVersion,
          accent,
          deliveryProfile: requestProfile,
          audioCategory: typeof audioCategory === 'string' ? audioCategory : undefined,
          // Fast voice chain (preview/partner Hear): Edge first while
          // Gemini is quota-backed-off, full sibling chain with
          // cooldown waits, degraded refused. Clean clip or honest
          // 503 + Retry / labelled device voice — never degraded
          // labelled as the persona. Preview/partner/Barnaby clips
          // are file-cached (previewAudioCache) and interactive:
          // they preempt/pause background prewarm (audioScheduling).
          fastVoicePath: Boolean(providerHint),
          allowDegraded: oneLineVoice ? false : undefined,
          synthesisPriority: 'ondemand',
          previewClip: oneLineVoice
        }),
        oneLineVoice ? TTS_FAST_SYNTH_WAIT_MS : TTS_SINGLE_SYNTH_WAIT_MS
      );
      const result = bounded.completed ? bounded.value : null;

      if (!result) {
        // Honest 503 + Retry (client retries once, then labelled
        // device voice). Degraded is refused for one-liners, so this
        // failure — not a robotic clip — is the worst case.
        res.setHeader('Retry-After', providerHint ? '2' : '5');
        if (providerHint) res.setHeader('X-Fast-Voice-Path', 'edge-primary');
        return res.status(503).json({
          error: 'Studio voices are temporarily unavailable. Please retry in a few seconds.',
          retryAfterSeconds: providerHint ? 2 : 5,
          providerOrder: VOICE_PROVIDER_ORDER_LABEL,
          voiceDisclosure:
            'Server voices unavailable right now; retry, or the device browser voice will be used and may not match the persona accent or gender.'
        });
      }

      refundIfCacheHit(req, result.cacheStatus);
      if (providerHint) res.setHeader('X-Fast-Voice-Path', 'edge-primary');
      res.setHeader('Content-Type', result.mimeType);
      res.setHeader('Content-Length', String(result.buffer.length));
      res.setHeader('X-Audio-Provenance', 'original-practice-native-multi-accent-studio');
      res.setHeader('X-Requested-Speaker-Id', String(speakerId));
      res.setHeader('X-Requested-Gender', genderOverride || result.character.gender);
      res.setHeader('X-Resolved-Speaker-Id', result.character.id);
      res.setHeader('X-Character-Name', result.character.name);
      res.setHeader('X-Character-Gender', result.character.gender);
      res.setHeader('X-Character-Accent', result.character.accent);
      res.setHeader(
        'X-Character-Voice',
        result.providerUsed === 'gemini-neural-tts'
          ? getCharacterGeminiVoiceName(result.character)
          : result.character.edgeVoice
      );
      res.setHeader('X-Character-Edge-Voice', result.character.edgeVoice);
      applyVoiceTruthHeaders(res, result);
      res.setHeader('X-Actual-Voice', result.actualVoiceId);
      res.setHeader('X-Audio-Provider', result.providerUsed);
      res.setHeader('X-Resolved-Provider', result.providerUsed);
      res.setHeader('X-Fallback-Status', result.fallbackStatus);
      res.setHeader('X-Failure-Category', result.failureCategory);
      res.setHeader('X-Delivery-Profile', result.deliveryProfile);
      res.setHeader('X-Cache-Status', result.cacheStatus);
      res.setHeader('X-Audio-Cache-Key', result.cacheHash.slice(0, 16));
      res.setHeader('X-Audio-SHA256', result.audioSha256);
      res.setHeader('X-Audio-Duration-Ms', String(result.estimatedDurationMs));
      res.setHeader('X-Audio-Byte-Size', String(result.buffer.length));
      res.setHeader('X-Audio-Format', result.mimeType === 'audio/wav' ? 'audio/wav; rate=24000' : 'audio/mpeg; rate=24000; bitrate=128k');
      res.setHeader('X-Studio-Mastered', studioMasteringVersion);
      // POST synthesis is per-account: degraded audio is no-store,
      // normal audio private/no-store so no shared cache replays it.
      res.setHeader(
        'Cache-Control',
        !isPrimaryVoiceProvider(result.providerUsed)
          ? 'no-store, no-cache, must-revalidate'
          : 'private, no-store'
      );
      return res.send(result.buffer);
    } catch (error: any) {
      res.setHeader('Retry-After', '5');
      return res.status(503).json({
        error: 'Studio voices are temporarily unavailable. Please retry in a few seconds.',
        retryAfterSeconds: 5
      });
    }
  });

  /**
   * POST /api/tts/dialogue
   * Stitches a multi-character, multi-accent IELTS dialogue into a SINGLE continuous, studio-mastered MP3 recording.
   */
  router.post('/dialogue', async (req, res) => {
    try {
      const {
        dialogue,
        testId = 'listening_test',
        examId = '',
        contentVersion = 'v24',
        gender
      } = req.body as {
        dialogue: Array<{
          speakerId?: string;
          speaker?: string;
          text: string;
          gender?: 'male' | 'female';
          accent?: string;
          pauseAfterMs?: number;
          deliveryProfile?: string;
        }>;
        testId?: string;
        examId?: string;
        contentVersion?: string;
        gender?: 'male' | 'female';
      };

      const dlgAuth = extractAuthUser(req);
      if (!dlgAuth) {
        return res.status(401).json({
          error: 'Please sign in to listen to generated audio. It is free for signed-in accounts.',
          authRequired: true
        });
      }
      if (!checkRateLimit(`tts_dlg_user_${dlgAuth.user.id}`, ttsRateLimitMap, 30, 60_000)) {
        res.setHeader('Retry-After', '60');
        return res.status(429).json({ error: 'Too many dialogue audio requests. Please pause briefly.', retryAfter: 60 });
      }
      // Quota is charged AFTER the dialogue cache checks below: a
      // memory/disk hit makes no provider call and must not burn the
      // shared daily TTS cap (auth + per-user rate limit above still
      // bound abuse of the cached path).
      maybePruneTtsDiskCache(cacheDir);
      if (Array.isArray(dialogue) && dialogue.length > ttsMaxDialogueTurns) {
        return res.status(400).json({ error: `Dialogue exceeds maximum of ${ttsMaxDialogueTurns} turns.` });
      }
      const totalDialogueChars = Array.isArray(dialogue)
        ? dialogue.reduce((acc, turn) => acc + (typeof turn?.text === 'string' ? turn.text.length : 0), 0)
        : 0;
      if (totalDialogueChars > ttsMaxDialogueChars) {
        return res.status(400).json({ error: `Dialogue exceeds maximum length (${ttsMaxDialogueChars} characters).` });
      }

      if (!Array.isArray(dialogue) || dialogue.length === 0) {
        return res.status(400).json({ error: 'Dialogue array is required.' });
      }

      const compositeHash = crypto
        .createHash('sha256')
        .update(
          `${studioMasteringVersion}_${STUDIO_CACHE_NAMESPACE}_${BARNABY_CACHE_NAMESPACE}_dialogue_gender_distinct_v6_clean_first_${contentVersion}_${examId || testId}_${gender || 'auto'}_` +
            JSON.stringify(dialogue)
        )
        .digest('hex');

      const applyDialogueHeaders = (
        cacheStatus: string,
        buf: Buffer,
        providerUsed: TtsProviderId | 'mixed',
        fallbackStatus: TtsFallbackStatus,
        speakers: string[],
        providers: string[] = [providerUsed]
      ) => {
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        res.setHeader('Content-Type', buf.subarray(0, 4).toString('ascii') === 'RIFF' ? 'audio/wav' : 'audio/mpeg');
        res.setHeader('Content-Length', String(buf.length));
        res.setHeader('X-Cache-Status', cacheStatus);
        res.setHeader('X-Audio-Provenance', 'original-practice-native-multi-accent-studio');
        res.setHeader('X-Audio-Provider', providerUsed);
        res.setHeader('X-Resolved-Provider', providerUsed);
        res.setHeader('X-Fallback-Status', fallbackStatus);
        res.setHeader('X-Provider-Consistent', providers.length <= 1 ? 'true' : 'false');
        res.setHeader('X-Dialogue-Providers', providers.join(','));
        res.setHeader('X-Audio-Complete', 'true');
        res.setHeader('X-Studio-Mastered', studioMasteringVersion);
        res.setHeader('X-Dialogue-Turn-Count', String(dialogue.length));
        res.setHeader('X-Dialogue-Speakers', speakers.join(','));
        res.setHeader('X-Voice-Provider-Order', VOICE_PROVIDER_ORDER.join(' > '));
        res.setHeader('X-Voice-Provider-Label', headerSafeDisclosure(
          providerUsed === 'mixed'
            ? `Mixed providers (${providers.join(', ')}); clean turns were not downgraded`
            : describeVoiceProvider(providerUsed)));
        if (providers.includes('translate-tts-fallback')) {
          res.setHeader('X-Degraded-Fallback', 'translate-tts-female-base-voice');
        }
        res.setHeader(
          'X-Voice-Disclosure',
          providerUsed === 'mixed'
            ? `Mixed-provider dialogue (${providers.join(', ')}): clean turns kept their studio/Edge voices and were never downgraded to unify; any degraded turn is labelled degraded.`
            : providerUsed === 'gemini-neural-tts'
              ? fallbackStatus === 'gemini-shared-elder-voice'
                ? 'Gemini studio voices (primary); an elder persona in this dialogue shares its Gemini base voice with a younger persona.'
                : 'Gemini studio voices (primary), distinct per persona and accent-directed.'
              : providerUsed === 'edge-neural'
                ? 'Edge locale voices (fallback); regional personas may be accent approximations and elder personas are pitch-shifted.'
                : 'Degraded Translate TTS fallback: single female base voice per locale; accent and persona identity are approximate.'
        );
        res.setHeader('X-Audio-SHA256', sha256);
        res.setHeader('X-Audio-Format', buf.subarray(0, 4).toString('ascii') === 'RIFF' ? 'audio/wav; rate=24000' : 'audio/mpeg; rate=24000; bitrate=128k');
        res.setHeader(
          'Cache-Control',
          !isPrimaryVoiceProvider(providerUsed)
            ? 'no-store, no-cache, must-revalidate'
            : 'private, no-store'
        );
      };

      if (audioMemoryCache.has(compositeHash)) {
        const cached = audioMemoryCache.get(compositeHash)!;
        // Clean non-primary dialogue: 2h memory TTL. Any degraded
        // turn inside: 30min, so recovery replaces it quickly.
        const cachedHasDegraded = cached.providerUsed === 'translate-tts-fallback'
          || cached.fallbackStatus === 'degraded-translate-fallback'
          || (cached.providers || []).includes('translate-tts-fallback');
        const nonPrimaryWithinTtl = isNonPrimaryCacheEntryFresh(
          cachedHasDegraded ? 'translate-tts-fallback' : cached.providerUsed,
          cached.storedAt
        );
        const translateOptedOut =
          cachedHasDegraded &&
          !isTranslateTtsFallbackEnabled(process.env);
        if (cached.vocalCalibrationVersion === studioMasteringVersion && nonPrimaryWithinTtl && !translateOptedOut) {
          setAudioMemoryCache(compositeHash, cached);
          applyDialogueHeaders(
            'HIT-MEMORY',
            cached.buffer,
            cached.providerUsed || 'edge-neural',
            normalizeVoiceFallbackStatus(
              cached.providerUsed === 'mixed' ? undefined : cached.providerUsed,
              cached.fallbackStatus),
            (cached.actualVoiceId || '').split(',').filter(Boolean),
            cached.providers || [cached.providerUsed || 'edge-neural']
          );
          return res.send(cached.buffer);
        }
        deleteAudioMemoryCache(compositeHash);
      }

      const diskPath = path.join(cacheDir, `dialogue_${compositeHash}.mp3`);
      const diskMetaPath = path.join(cacheDir, `dialogue_${compositeHash}.meta.json`);

      if (fs.existsSync(diskPath)) {
        let isLegacyOrDegraded = false;
        let savedProvider: TtsProviderId = 'edge-neural';
        let savedFallback: TtsFallbackStatus = 'primary';
        let savedSpeakers: string[] = [];

        if (fs.existsSync(diskMetaPath)) {
          try {
            const meta = JSON.parse(fs.readFileSync(diskMetaPath, 'utf-8'));
            if (
              meta.hasDegradedTurn ||
              meta.vocalCalibrationVersion !== studioMasteringVersion ||
              !isPrimaryVoiceProvider(meta.providerUsed)
            ) {
              // Non-primary dialogue audio on disk is never canonical.
              isLegacyOrDegraded = true;
            } else {
              if (meta.providerUsed) savedProvider = meta.providerUsed;
              savedFallback = normalizeVoiceFallbackStatus(savedProvider, meta.fallbackStatus);
              if (Array.isArray(meta.speakers)) savedSpeakers = meta.speakers;
            }
          } catch {
            isLegacyOrDegraded = true;
          }
        } else {
          isLegacyOrDegraded = true;
        }

        if (isLegacyOrDegraded) {
          try {
            if (fs.existsSync(diskPath)) fs.unlinkSync(diskPath);
            if (fs.existsSync(diskMetaPath)) fs.unlinkSync(diskMetaPath);
          } catch {}
        } else {
          const fileBuf = fs.readFileSync(diskPath);
          setAudioMemoryCache(compositeHash, {
            buffer: fileBuf,
            mimeType: 'audio/mpeg',
            providerUsed: savedProvider,
            fallbackStatus: savedFallback,
            actualVoiceId: savedSpeakers.join(','),
            vocalCalibrationVersion: studioMasteringVersion
          });
          applyDialogueHeaders('HIT-DISK', fileBuf, savedProvider, savedFallback, savedSpeakers);
          return res.send(fileBuf);
        }
      }

      if (
        !enforceQuota(req, res, 'tts', {
          userId: dlgAuth.user.id,
          units: Math.min(dialogue.length, ttsMaxDialogueTurns)
        })
      ) {
        return;
      }

      // Synthesize turns with bounded parallelism (order preserved;
      // provider queues downstream still bound real concurrency).
      // A missing turn is a flagged failure, never a silently
      // shortened (partial) dialogue. The old sequential loop made
      // first audio wait for the sum of every turn's latency.
      let failedTurns = 0;

      const synthesizeTurn = async (
        line: (typeof dialogue)[number],
        forceProvider?: 'gemini-neural-tts' | 'edge-neural' | 'translate-tts-fallback'
      ) =>
        getOrGenerateAudio(line.text, line.speakerId || line.speaker || 'speaker_04', 1.0, line.gender || gender, {
          examId: examId || testId,
          contentVersion,
          accent: line.accent,
          deliveryProfile: line.deliveryProfile || 'listening_dialogue',
          forceProvider,
          // Dialogue turns are clean-first: degraded only ever enters
          // via the explicit retry below, never by default.
          allowDegraded: false,
          synthesisPriority: 'ondemand'
        });

      const synthesized = await mapWithConcurrency(dialogue, 2, async (line) => {
        const generated = await synthesizeTurn(line);
        return generated && generated.buffer.length > 128
          ? { line, artifact: generated }
          : null;
      });
      const audioResults = synthesized.filter(
        (r): r is { line: (typeof dialogue)[number]; artifact: TtsAudioArtifact } => Boolean(r),
      );
      failedTurns = dialogue.length - audioResults.length;

      if (failedTurns > 0 || audioResults.length !== dialogue.length) {
        res.setHeader('X-Audio-Complete', 'false');
        return res.json({
          fallback: true,
          partial: true,
          failedTurns,
          totalTurns: dialogue.length,
          message: 'Dialogue audio incomplete; using client-side device speech for the full dialogue.',
          providerOrder: VOICE_PROVIDER_ORDER_LABEL,
          voiceDisclosure:
            'Server dialogue was incomplete and was not served as a partial recording; device browser voices will be used and may not match persona accents.'
        });
      }

      // Upgrade-first, NEVER downgrade: lift fallback turns to the
      // Gemini primary where possible; retry any degraded turn on
      // Edge; whatever remains is served MIXED and honestly labelled.
      // The old code re-synthesized EVERY turn on Translate when one
      // turn was degraded, poisoning clean turns into robotic audio.
      const providersOf = () =>
        Array.from(new Set(audioResults.map((r) => r.artifact.providerUsed)));
      if (providersOf().length > 1) {
        await mapWithConcurrency(audioResults, 2, async (entry, i) => {
          if (entry.artifact.providerUsed !== 'gemini-neural-tts') {
            const upgraded = await synthesizeTurn(entry.line, 'gemini-neural-tts');
            if (upgraded && upgraded.buffer.length > 128 && upgraded.providerUsed === 'gemini-neural-tts') {
              audioResults[i] = { line: entry.line, artifact: upgraded };
            }
          }
        });
      }
      const dialoguePlan = planDialogueProviders(
        audioResults.map((r) => r.artifact.providerUsed));
      if (dialoguePlan.retryDegradedIndexes.length > 0) {
        await mapWithConcurrency(dialoguePlan.retryDegradedIndexes, 2, async (i) => {
          const entry = audioResults[i];
          const retried = await synthesizeTurn(entry.line, 'edge-neural');
          if (retried && retried.buffer.length > 128
            && retried.providerUsed !== 'translate-tts-fallback') {
            audioResults[i] = { line: entry.line, artifact: retried };
          }
          // Still degraded: keep that ONE turn, labelled; clean
          // turns beside it stay clean (mixed serve below).
        });
      }

      // Turns served from the single-utterance cache made no provider
      // call; refund those units (charged whole-dialogue above).
      refundIfCacheHit(
        req,
        'HIT',
        audioResults.filter((r) => r.artifact.cacheStatus.startsWith('HIT')).length
      );

      const turnPayloads = audioResults.map((entry, idx) => {
        const nextEntry = audioResults[idx + 1];
        const speakerChanged =
          nextEntry && nextEntry.artifact.character.id !== entry.artifact.character.id;
        const defaultPause = speakerChanged ? 360 : 220;
        return {
          buffer: entry.artifact.buffer,
          pauseAfterMs: idx === audioResults.length - 1 ? 0 : entry.line.pauseAfterMs ?? defaultPause
        };
      });

      if (audioResults.some((r) => r.artifact.mimeType === 'audio/wav')) {
        res.setHeader('X-Audio-Complete', 'false');
        return res.json({ fallback: true, partial: true, message: 'Dialogue segment was WAV, not MP3; using device speech rather than mislabelling the format.' });
      }
      const finalMp3 = await stitchDialogueMp3Segments(turnPayloads, 'ondemand');
      const distinctProviders = providersOf();
      const resolvedProvider: TtsProviderId | 'mixed' = distinctProviders.length === 1
        ? distinctProviders[0]
        : 'mixed';
      const hasDegradedTurn = audioResults.some(
        (r) =>
          r.artifact.fallbackStatus === 'degraded-translate-fallback' ||
          r.artifact.providerUsed === 'translate-tts-fallback'
      );
      const hasSiblingFallback = audioResults.some(
        (r) => r.artifact.fallbackStatus === 'sibling-neural-fallback'
      );
      const hasElderGeminiTurn = audioResults.some(
        (r) =>
          r.artifact.providerUsed === 'gemini-neural-tts' &&
          (r.artifact.fallbackStatus === 'gemini-shared-elder-voice' ||
            isElderSpeakerId(r.artifact.character.id))
      );
      const resolvedFallbackStatus: TtsFallbackStatus = hasDegradedTurn
        ? 'degraded-translate-fallback'
        : hasSiblingFallback
          ? 'sibling-neural-fallback'
          : resolvedProvider === 'edge-neural'
            ? 'edge-fallback'
            : resolvedProvider === 'neural-vocal-tract-studio'
              ? 'vocal-tract-studio-fallback'
              : hasElderGeminiTurn
                ? 'gemini-shared-elder-voice'
                : 'primary';
      const speakersUsed = Array.from(new Set(audioResults.map((r) => r.artifact.character.id)));
      const isNonPrimaryDialogue = resolvedProvider === 'mixed'
        || !isPrimaryVoiceProvider(resolvedProvider);

      if (isNonPrimaryDialogue) {
        // Memory-only reuse (clean 2h / degraded-containing 30min,
        // enforced on read); never canonical disk, so Gemini recovers.
        setAudioMemoryCache(compositeHash, {
          buffer: finalMp3,
          mimeType: 'audio/mpeg',
          providerUsed: resolvedProvider,
          providers: distinctProviders,
          fallbackStatus: resolvedFallbackStatus,
          actualVoiceId: speakersUsed.join(','),
          vocalCalibrationVersion: studioMasteringVersion,
          storedAt: Date.now()
        });
      } else {
        setAudioMemoryCache(compositeHash, {
          buffer: finalMp3,
          mimeType: 'audio/mpeg',
          providerUsed: resolvedProvider,
          fallbackStatus: resolvedFallbackStatus,
          actualVoiceId: speakersUsed.join(','),
          vocalCalibrationVersion: studioMasteringVersion,
          storedAt: Date.now()
        });
        try {
          fs.writeFileSync(diskPath, finalMp3);
          fs.writeFileSync(
            diskMetaPath,
            JSON.stringify({
              compositeHash,
              hasDegradedTurn: false,
              providerUsed: resolvedProvider,
              fallbackStatus: resolvedFallbackStatus,
              speakers: speakersUsed,
              vocalCalibrationVersion: studioMasteringVersion,
              createdAt: Date.now(),
              turnCount: dialogue.length
            })
          );
        } catch {}
      }

      applyDialogueHeaders(
        isNonPrimaryDialogue ? 'MISS-EPHEMERAL' : 'MISS',
        finalMp3,
        resolvedProvider,
        resolvedFallbackStatus,
        speakersUsed,
        distinctProviders
      );
      return res.send(finalMp3);
    } catch (err: any) {
      res.setHeader('X-Audio-Complete', 'false');
      return res.json({ fallback: true, error: err?.message || 'Dialogue generation fallback' });
    }
  });

  /**
   * GET /api/tts/speakers
   * Returns the complete roster of native characters across British, Australian, American,
   * Canadian, New Zealand, and Irish accents.
   */
  router.get('/speakers', (_req, res) => {
    res.json({
      characters: ieltsCharacters,
      speakers: ieltsCharacters,
      accents: ['British', 'Australian', 'American', 'Canadian', 'New Zealand', 'Irish'],
      providerOrder: [...VOICE_PROVIDER_ORDER],
      providerOrderLabel: VOICE_PROVIDER_ORDER_LABEL,
      voiceTruth:
        'Personas are computer-voice profiles, not unique recordings. Gemini studio voices are primary and distinct per persona except elder personas, who share a younger persona voice and are disclosed. Edge locale voices are the fallback: each character voiceDisclosure names the Edge base voice, personas sharing it, Edge-only accent approximations (Scottish via Irish en-IE, Northern via standard en-GB) and Edge pitch-shifted elder personas.'
    });
  });

  return router;
}
