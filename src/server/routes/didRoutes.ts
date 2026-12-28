import express from 'express';
import type { ServerUser, ServerSession } from '../db.ts';
import {
  isDIDConfigured,
  createDIDStream,
  submitDIDAnswer,
  submitDIDIceCandidate,
  sendDIDTalk,
  destroyDIDStream
} from '../did.ts';
import { recordAudioOutcome } from '../reliabilityCounters.ts';

export interface DidRouterDeps {
  extractAuthUser: (req: express.Request) => { user: ServerUser; session: ServerSession } | null;
  checkRateLimit: (key: string, map: Map<string, number[]>, maxRequests: number, windowMs: number) => boolean;
  evaluationRateLimitMap: Map<string, number[]>;
}

const VALID_DID_STREAM_ID = /^[a-zA-Z0-9_\-]{3,128}$/;

export function createDidRouter(deps: DidRouterDeps): express.Router {
  const router = express.Router();
  const { extractAuthUser, checkRateLimit, evaluationRateLimitMap } = deps;

  const streamOwners = new Map<string, string>();

  function verifyStreamOwner(streamId: string, userId: string, res: express.Response): boolean {
    const owner = streamOwners.get(streamId);
    if (!owner || owner !== userId) {
      res.status(403).json({ error: 'Access denied: you do not own this avatar stream.' });
      return false;
    }
    return true;
  }

  router.get('/config', (_req, res) => {
    res.json({
      configured: isDIDConfigured(),
      provider: 'd-id'
    });
  });

  router.post('/streams', async (req, res) => {
    try {
      const auth = extractAuthUser(req);
      if (!auth) {
        return res.status(401).json({ error: 'Authentication required to initialize avatar stream.' });
      }
      if (!checkRateLimit(`did_stream_${auth.user.id}`, evaluationRateLimitMap, 10, 60_000)) {
        return res.status(429).json({ error: 'Rate limit reached for avatar stream initialization. Please wait a moment.' });
      }

      const { sourceUrl, gender } = req.body || {};
      const defaultFemale = 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=800&q=80';
      const defaultMale = 'https://images.unsplash.com/photo-1560250097-0b93528c311a?auto=format&fit=crop&w=800&q=80';
      const allowedUrls = [
        defaultFemale,
        defaultMale,
        'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2',
        'https://images.unsplash.com/photo-1560250097-0b93528c311a'
      ];
      const url = sourceUrl || (gender === 'male' ? defaultMale : defaultFemale);
      if (sourceUrl && !allowedUrls.includes(sourceUrl)) {
        return res.status(400).json({ error: 'Invalid sourceUrl. Must be from the app avatar allowlist.' });
      }
      const stream = await createDIDStream(url);
      if (stream?.id) {
        streamOwners.set(stream.id, auth.user.id);
      }
      res.json(stream);
    } catch (err: any) {
      console.error('[D-ID] Stream creation error:', err?.message || err);
      res.status(502).json({ error: 'Failed to initialize D-ID WebRTC stream.' });
    }
  });

  router.post('/streams/:streamId/sdp', async (req, res) => {
    try {
      const auth = extractAuthUser(req);
      if (!auth) {
        return res.status(401).json({ error: 'Authentication required.' });
      }
      if (!VALID_DID_STREAM_ID.test(req.params.streamId || '')) {
        return res.status(400).json({ error: 'Invalid streamId format.' });
      }
      if (!verifyStreamOwner(req.params.streamId, auth.user.id, res)) return;
      const { answer, sessionId } = req.body || {};
      if (!answer || typeof answer !== 'object' || typeof sessionId !== 'string' || sessionId.length > 256) {
        return res.status(400).json({ error: 'Valid SDP answer and sessionId are required.' });
      }
      const result = await submitDIDAnswer(req.params.streamId, sessionId, answer);
      res.json(result);
    } catch (err: any) {
      console.error('[D-ID] SDP exchange error:', err?.message || err);
      res.status(502).json({ error: 'Failed to exchange SDP answer.' });
    }
  });

  router.post('/streams/:streamId/ice', async (req, res) => {
    try {
      const auth = extractAuthUser(req);
      if (!auth) {
        return res.status(401).json({ error: 'Authentication required.' });
      }
      if (!VALID_DID_STREAM_ID.test(req.params.streamId || '')) {
        return res.status(400).json({ error: 'Invalid streamId format.' });
      }
      if (!verifyStreamOwner(req.params.streamId, auth.user.id, res)) return;
      const { candidate, sessionId } = req.body || {};
      if (!candidate || typeof candidate !== 'object' || typeof sessionId !== 'string' || sessionId.length > 256) {
        return res.status(400).json({ error: 'Valid ICE candidate and sessionId are required.' });
      }
      const result = await submitDIDIceCandidate(req.params.streamId, sessionId, candidate);
      res.json(result);
    } catch (err: any) {
      console.error('[D-ID] ICE exchange error:', err?.message || err);
      res.status(502).json({ error: 'Failed to exchange ICE candidate.' });
    }
  });

  router.post('/streams/:streamId/talk', async (req, res) => {
    try {
      const auth = extractAuthUser(req);
      if (!auth) {
        return res.status(401).json({ error: 'Authentication required.' });
      }
      if (!VALID_DID_STREAM_ID.test(req.params.streamId || '')) {
        return res.status(400).json({ error: 'Invalid streamId format.' });
      }
      if (!verifyStreamOwner(req.params.streamId, auth.user.id, res)) return;
      if (!checkRateLimit(`did_talk_${auth.user.id}`, evaluationRateLimitMap, 30, 60_000)) {
        return res.status(429).json({ error: 'Too many avatar speech requests. Please wait briefly.' });
      }
      const { text, voiceId, sessionId } = req.body || {};
      if (typeof text !== 'string' || !text.trim() || text.length > 1000 || typeof sessionId !== 'string' || sessionId.length > 256) {
        return res.status(400).json({ error: 'Valid text (1–1000 chars) and sessionId are required.' });
      }
      const safeVoiceId = typeof voiceId === 'string' && voiceId.length <= 120 ? voiceId : undefined;
      const result = await sendDIDTalk(req.params.streamId, sessionId, text.trim(), safeVoiceId);
      recordAudioOutcome('avatarTalk', true, 'd-id');
      res.json(result);
    } catch (err: any) {
      recordAudioOutcome('avatarTalk', false);
      console.error('[D-ID] Talk command error:', err?.message || err);
      res.status(502).json({ error: 'Failed to dispatch D-ID speech.' });
    }
  });

  router.delete('/streams/:streamId', async (req, res) => {
    try {
      const auth = extractAuthUser(req);
      if (!auth) {
        return res.status(401).json({ error: 'Authentication required.' });
      }
      if (!VALID_DID_STREAM_ID.test(req.params.streamId || '')) {
        return res.status(400).json({ error: 'Invalid streamId format.' });
      }
      if (!verifyStreamOwner(req.params.streamId, auth.user.id, res)) return;
      const { sessionId } = req.body || {};
      const result = await destroyDIDStream(req.params.streamId, sessionId);
      streamOwners.delete(req.params.streamId);
      res.json(result);
    } catch (err: any) {
      console.warn('[D-ID] Teardown error:', err?.message || err);
      res.status(502).json({ error: 'Failed to close avatar stream cleanly.' });
    }
  });

  return router;
}
