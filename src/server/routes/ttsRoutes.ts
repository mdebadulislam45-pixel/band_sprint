import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { ServerUser, ServerSession } from '../db.ts';
import {
  describeVoiceProvider,
  headerSafeDisclosure,
  VOICE_PROVIDER_ORDER,
  VOICE_PROVIDER_ORDER_LABEL,
  type VoiceDisclosure
} from '../../config/voiceTruth.ts';

export type TtsProviderId =
  | 'gemini-neural-tts'
  | 'edge-neural'
  | 'neural-vocal-tract-studio'
  | 'translate-tts-fallback';

export type TtsFallbackStatus =
  | 'primary'
  | 'sibling-neural-fallback'
  | 'gemini-shared-voice-fallback'
  | 'vocal-tract-studio-fallback'
  | 'degraded-translate-fallback';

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
  providerUsed?: TtsProviderId;
  actualVoiceId?: string;
  fallbackStatus?: TtsFallbackStatus;
  failureCategory?: 'none' | 'network_error' | 'provider_unavailable' | 'unsupported_voice' | 'timeout';
  vocalCalibrationVersion?: string;
  /** When this entry was stored; bounds short-TTL degraded-fallback reuse. */
  storedAt?: number;
}

/** Degraded dialogue audio: memory-only reuse window (never disk-canonical). */
export const DEGRADED_DIALOGUE_CACHE_TTL_MS = 10 * 60 * 1000;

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
      forceProvider?: 'edge-neural' | 'translate-tts-fallback';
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
  stitchDialogueMp3Segments: (segments: Array<{ buffer: Buffer; pauseAfterMs?: number }>) => Promise<Buffer>;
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

  // VOICE WAVE2: every audio response names the provider order, the actual
  // provider/voice, shared-base-voice disclosure, style-prompt fate and any
  // pitch shift, so fallback audio can never masquerade as the primary voice.
  const applyVoiceTruthHeaders = (res: express.Response, result: TtsAudioArtifact) => {
    const disclosure = result.voiceDisclosure || result.character.voiceDisclosure;
    res.setHeader('X-Voice-Provider-Order', VOICE_PROVIDER_ORDER.join(' > '));
    res.setHeader('X-Voice-Provider-Label', headerSafeDisclosure(describeVoiceProvider(result.providerUsed)));
    if (disclosure) {
      res.setHeader('X-Voice-Disclosure', headerSafeDisclosure(disclosure.summary));
      res.setHeader(
        'X-Shared-Base-Voice',
        headerSafeDisclosure(
          disclosure.sharedEdgeVoiceWith.length > 0
            ? `${disclosure.edgeVoice} shared with ${disclosure.sharedEdgeVoiceWith.join(', ')}`
            : `${disclosure.edgeVoice} unique to this persona`
        )
      );
      if (disclosure.accentApproximation) {
        res.setHeader('X-Accent-Approximation', headerSafeDisclosure(disclosure.accentApproximation));
      }
    }
    res.setHeader('X-Style-Prompt-Status', result.stylePromptStatus || 'not-applicable');
    const pitchDisclosure = result.pitchShiftDisclosure || disclosure?.pitchShiftDisclosure;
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
      const contentVersion = String(req.query.v || 'v15').trim();
      const genderOverride =
        genderRaw === 'female' ? 'female' : genderRaw === 'male' ? 'male' : undefined;

      if (!text) {
        return res.status(400).send('Text query parameter is required');
      }
      if (!enforceTtsGuard(req, res, text.length)) return;

      const result = await getOrGenerateAudio(text, speakerId, speed, genderOverride, {
        examId,
        recId,
        contentVersion,
        accent,
        deliveryProfile
      });
      if (!result) {
        return res.status(503).send('Audio generation temporarily unavailable');
      }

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
      res.setHeader('X-Audio-Format', 'audio/mpeg; rate=24000; bitrate=128k');
      res.setHeader('X-Studio-Mastered', studioMasteringVersion);
      // Legacy GET stream: client synthesis is POST-only now. Never
      // let a browser/SW cache text-URL audio (degraded or not).
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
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
        contentVersion = 'v15'
      } = req.body;

      if (!text || typeof text !== 'string') {
        return res.status(400).json({ error: 'Text is required for TTS generation.' });
      }

      const cleanText = text.trim();
      if (!cleanText) {
        return res.status(400).json({ error: 'Empty text provided.' });
      }
      if (!enforceTtsGuard(req, res, cleanText.length)) return;

      const genderOverride =
        gender === 'female' ? 'female' : gender === 'male' ? 'male' : undefined;
      const result = await getOrGenerateAudio(cleanText, speakerId, speed, genderOverride, {
        examId,
        recId,
        contentVersion,
        accent,
        deliveryProfile: deliveryProfile || profile
      });

      if (!result) {
        return res.json({
          fallback: true,
          message: 'Using client-side native speech fallback.',
          providerOrder: VOICE_PROVIDER_ORDER_LABEL,
          voiceDisclosure:
            'Server voices unavailable; the device browser voice will be used and may not match the persona accent or gender.'
        });
      }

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
      res.setHeader('X-Audio-Format', 'audio/mpeg; rate=24000; bitrate=128k');
      res.setHeader('X-Studio-Mastered', studioMasteringVersion);
      // POST synthesis is per-account: degraded audio is no-store,
      // normal audio private/no-store so no shared cache replays it.
      res.setHeader(
        'Cache-Control',
        result.fallbackStatus === 'degraded-translate-fallback' ||
          result.providerUsed === 'translate-tts-fallback'
          ? 'no-store, no-cache, must-revalidate'
          : 'private, no-store'
      );
      return res.send(result.buffer);
    } catch (error: any) {
      return res.json({
        fallback: true,
        error: error?.message || 'Failed to generate speech'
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
          `${studioMasteringVersion}_dialogue_edge_primary_v2_${contentVersion}_${examId || testId}_${gender || 'auto'}_` +
            JSON.stringify(dialogue)
        )
        .digest('hex');

      const applyDialogueHeaders = (
        cacheStatus: string,
        buf: Buffer,
        providerUsed: TtsProviderId,
        fallbackStatus: TtsFallbackStatus,
        speakers: string[]
      ) => {
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Content-Length', String(buf.length));
        res.setHeader('X-Cache-Status', cacheStatus);
        res.setHeader('X-Audio-Provenance', 'original-practice-native-multi-accent-studio');
        res.setHeader('X-Audio-Provider', providerUsed);
        res.setHeader('X-Resolved-Provider', providerUsed);
        res.setHeader('X-Fallback-Status', fallbackStatus);
        res.setHeader('X-Provider-Consistent', 'true');
        res.setHeader('X-Studio-Mastered', studioMasteringVersion);
        res.setHeader('X-Dialogue-Turn-Count', String(dialogue.length));
        res.setHeader('X-Dialogue-Speakers', speakers.join(','));
        res.setHeader('X-Voice-Provider-Order', VOICE_PROVIDER_ORDER.join(' > '));
        res.setHeader('X-Voice-Provider-Label', headerSafeDisclosure(describeVoiceProvider(providerUsed)));
        if (providerUsed === 'translate-tts-fallback') {
          res.setHeader('X-Degraded-Fallback', 'translate-tts-female-base-voice');
        }
        if (providerUsed === 'gemini-neural-tts') {
          res.setHeader(
            'X-Voice-Disclosure',
            'Gemini shared base voices: personas share a small set of voices and accents are approximate.'
          );
        }
        res.setHeader('X-Audio-SHA256', sha256);
        res.setHeader('X-Audio-Format', 'audio/mpeg; rate=24000; bitrate=128k');
        res.setHeader(
          'Cache-Control',
          fallbackStatus === 'degraded-translate-fallback' ||
            providerUsed === 'translate-tts-fallback'
            ? 'no-store, no-cache, must-revalidate'
            : 'private, no-store'
        );
      };

      if (audioMemoryCache.has(compositeHash)) {
        const cached = audioMemoryCache.get(compositeHash)!;
        const cachedDegraded =
          cached.providerUsed === 'translate-tts-fallback' ||
          cached.fallbackStatus === 'degraded-translate-fallback';
        const degradedWithinTtl =
          !cachedDegraded ||
          (typeof cached.storedAt === 'number' &&
            Date.now() - cached.storedAt < DEGRADED_DIALOGUE_CACHE_TTL_MS);
        if (cached.vocalCalibrationVersion === studioMasteringVersion && degradedWithinTtl) {
          setAudioMemoryCache(compositeHash, cached);
          applyDialogueHeaders(
            'HIT-MEMORY',
            cached.buffer,
            cached.providerUsed || 'edge-neural',
            cached.fallbackStatus || 'primary',
            (cached.actualVoiceId || '').split(',').filter(Boolean)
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
            if (meta.hasDegradedTurn || meta.vocalCalibrationVersion !== studioMasteringVersion) {
              isLegacyOrDegraded = true;
            } else {
              if (meta.providerUsed) savedProvider = meta.providerUsed;
              if (meta.fallbackStatus) savedFallback = meta.fallbackStatus;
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

      // Synthesize each turn sequentially with its authentic native speaker voice & accent
      const audioResults: Array<{
        line: (typeof dialogue)[number];
        artifact: TtsAudioArtifact;
      }> = [];

      for (const line of dialogue) {
        const lineSpeakerKey = line.speakerId || line.speaker || 'speaker_04';
        const generated = await getOrGenerateAudio(
          line.text,
          lineSpeakerKey,
          1.0,
          line.gender || gender,
          {
            examId: examId || testId,
            contentVersion,
            accent: line.accent,
            deliveryProfile: line.deliveryProfile || 'listening_dialogue'
          }
        );
        if (generated && generated.buffer.length > 128) {
          audioResults.push({ line, artifact: generated });
        }
      }

      if (audioResults.length === 0) {
        return res.json({
          fallback: true,
          message: 'Dialogue using client-side enhanced native speech.',
          providerOrder: VOICE_PROVIDER_ORDER_LABEL,
          voiceDisclosure:
            'Server voices unavailable; device browser voices will be used and may not match persona accents.'
        });
      }

      // Enforce strict single-provider consistency across all turns in one recording (never mix providers)
      const distinctProviders = Array.from(new Set(audioResults.map((r) => r.artifact.providerUsed)));
      if (distinctProviders.length > 1) {
        const targetCoherentProvider: 'edge-neural' | 'translate-tts-fallback' = distinctProviders.includes(
          'translate-tts-fallback'
        )
          ? 'translate-tts-fallback'
          : 'edge-neural';

        for (let i = 0; i < audioResults.length; i++) {
          if (audioResults[i].artifact.providerUsed !== targetCoherentProvider) {
            const line = audioResults[i].line;
            const lineSpeakerKey = line.speakerId || line.speaker || 'speaker_04';
            const resynthesized = await getOrGenerateAudio(
              line.text,
              lineSpeakerKey,
              1.0,
              line.gender || gender,
              {
                examId: examId || testId,
                contentVersion,
                accent: line.accent,
                deliveryProfile: line.deliveryProfile || 'listening_dialogue',
                forceProvider: targetCoherentProvider
              }
            );
            if (resynthesized && resynthesized.buffer.length > 128) {
              audioResults[i] = { line, artifact: resynthesized };
            }
          }
        }
      }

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

      const finalMp3 = await stitchDialogueMp3Segments(turnPayloads);
      const resolvedProvider: TtsProviderId = audioResults[0].artifact.providerUsed;
      const hasDegradedTurn = audioResults.some(
        (r) =>
          r.artifact.fallbackStatus === 'degraded-translate-fallback' ||
          r.artifact.providerUsed === 'translate-tts-fallback'
      );
      const hasSiblingFallback = audioResults.some(
        (r) => r.artifact.fallbackStatus === 'sibling-neural-fallback'
      );
      const hasGeminiTurn = audioResults.some((r) => r.artifact.providerUsed === 'gemini-neural-tts');
      const resolvedFallbackStatus: TtsFallbackStatus = hasDegradedTurn
        ? 'degraded-translate-fallback'
        : hasSiblingFallback
        ? 'sibling-neural-fallback'
        : hasGeminiTurn
        ? 'gemini-shared-voice-fallback'
        : 'primary';
      const speakersUsed = Array.from(new Set(audioResults.map((r) => r.artifact.character.id)));

      if (hasDegradedTurn) {
        // Memory-only, short-TTL reuse so section replays do not regenerate
        // degraded audio; never written to the canonical disk cache.
        setAudioMemoryCache(compositeHash, {
          buffer: finalMp3,
          mimeType: 'audio/mpeg',
          providerUsed: resolvedProvider,
          fallbackStatus: resolvedFallbackStatus,
          actualVoiceId: speakersUsed.join(','),
          vocalCalibrationVersion: studioMasteringVersion,
          storedAt: Date.now()
        });
      }

      if (!hasDegradedTurn) {
        setAudioMemoryCache(compositeHash, {
          buffer: finalMp3,
          mimeType: 'audio/mpeg',
          providerUsed: resolvedProvider,
          fallbackStatus: resolvedFallbackStatus,
          actualVoiceId: speakersUsed.join(','),
          vocalCalibrationVersion: studioMasteringVersion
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
        hasDegradedTurn ? 'MISS-EPHEMERAL' : 'MISS',
        finalMp3,
        resolvedProvider,
        resolvedFallbackStatus,
        speakersUsed
      );
      return res.send(finalMp3);
    } catch (err: any) {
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
        'Personas are computer-voice profiles, not unique recordings. Each character carries voiceDisclosure naming its real Edge base voice, personas sharing it, accent approximations (Scottish via Irish en-IE, Northern via standard en-GB) and pitch-shifted elder personas. Gemini studio voices are primary and unique per persona except pitch-shifted elders, who share and are disclosed.'
    });
  });

  return router;
}
