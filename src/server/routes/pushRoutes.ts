import express from 'express';
import { serverDb, type ServerUser, type ServerSession } from '../db.ts';
import {
  getVapidConfig,
  isValidPushSubscription,
  sendWebPush
} from '../pushService.ts';

export interface PushRouterDeps {
  extractAuthUser: (req: express.Request) => { user: ServerUser; session: ServerSession } | null;
}

export function createPushRouter(deps: PushRouterDeps): express.Router {
  const router = express.Router();
  const { extractAuthUser } = deps;

  /** Honest capability check: configured only when real VAPID keys exist. */
  router.get('/config', (_req, res) => {
    const cfg = getVapidConfig();
    res.json({ configured: Boolean(cfg), vapidPublicKey: cfg?.publicKey ?? null });
  });

  router.post('/subscribe', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) return res.status(401).json({ error: 'Sign in before enabling push notifications.' });
    if (!getVapidConfig()) {
      return res.status(503).json({ error: 'Server push is not configured (VAPID keys missing). Local reminders remain available.', code: 'PUSH_NOT_CONFIGURED' });
    }
    const sub = req.body?.subscription;
    if (!isValidPushSubscription(sub)) {
      return res.status(400).json({ error: 'Invalid push subscription.' });
    }
    const now = Date.now();
    serverDb.savePushSubscription({
      userId: auth.user.id,
      endpoint: sub.endpoint,
      keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
      createdAt: now,
      updatedAt: now
    });
    res.json({ success: true, devices: serverDb.listPushSubscriptionsForUser(auth.user.id).length });
  });

  router.post('/unsubscribe', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) return res.status(401).json({ error: 'Sign in first.' });
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
    const removed = endpoint ? serverDb.deletePushSubscription(endpoint, auth.user.id) : false;
    res.json({ success: true, removed });
  });

  /** Sends a real test push to the signed-in user's own devices only. */
  router.post('/test', async (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) return res.status(401).json({ error: 'Sign in first.' });
    if (!getVapidConfig()) {
      return res.status(503).json({ error: 'Server push is not configured (VAPID keys missing).', code: 'PUSH_NOT_CONFIGURED' });
    }
    const subs = serverDb.listPushSubscriptionsForUser(auth.user.id);
    if (subs.length === 0) {
      return res.status(404).json({ error: 'No push subscription stored for this account yet.' });
    }
    let delivered = 0;
    for (const sub of subs) {
      const result = await sendWebPush(sub, {
        title: 'Barnaby test reminder',
        body: 'Push is working. Barnaby will nudge you about streaks, sprints and due cards.',
        url: '/learn/daily-sprint',
        tag: 'bandsprint-push-test'
      });
      if (result.ok) delivered++;
      if (result.gone) serverDb.deletePushSubscription(sub.endpoint, auth.user.id);
    }
    res.json({ success: delivered > 0, delivered, devices: subs.length });
  });

  return router;
}
