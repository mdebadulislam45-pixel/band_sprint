import express from 'express';
import { serverDb, type ServerUser, type ServerSession } from '../db.ts';
import {
  getVapidConfig,
  isReminderDue,
  isValidPushSubscription,
  localDateKeyAndParts,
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
    const saved = serverDb.savePushSubscription({
      userId: auth.user.id,
      endpoint: sub.endpoint,
      keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
      createdAt: now,
      updatedAt: now
    });
    if (!saved) {
      // Endpoint already bound to another account (hijack attempt) or
      // the per-account device cap is reached. Never rebind silently.
      return res.status(409).json({
        error: 'This push subscription cannot be registered to your account. Disable notifications on the other account first, or remove an old device.',
        code: 'PUSH_SUBSCRIPTION_CONFLICT'
      });
    }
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

  /** Store the user's daily reminder time so the server can push when due. */
  router.post('/reminder-schedule', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) return res.status(401).json({ error: 'Sign in first.' });
    const time = typeof req.body?.time === 'string' ? req.body.time : '';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return res.status(400).json({ error: 'time must be HH:MM.' });
    const timezone = typeof req.body?.timezone === 'string' && req.body.timezone.length < 64 ? req.body.timezone : 'UTC';
    const daysOfWeek = Array.isArray(req.body?.daysOfWeek)
      ? req.body.daysOfWeek.filter((d: any) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
    const existing = serverDb.getReminderSchedule(auth.user.id);
    serverDb.saveReminderSchedule({
      userId: auth.user.id,
      enabled: req.body?.enabled !== false,
      time, daysOfWeek, timezone,
      lastSentDateKey: existing?.lastSentDateKey,
      updatedAt: Date.now()
    });
    res.json({ success: true, serverPushConfigured: Boolean(getVapidConfig()),
      note: getVapidConfig() ? 'Server will push at your reminder time.' : 'Saved. Server push is not configured yet, so browser alerts remain the delivery path.' });
  });

  return router;
}

/** Minute tick: send due daily reminders to subscribed devices. */
export async function runDueReminderPushes(now: Date = new Date()): Promise<number> {
  if (!getVapidConfig()) return 0;
  let sent = 0;
  for (const schedule of serverDb.listReminderSchedules()) {
    if (!isReminderDue(schedule, now)) continue;
    const subs = serverDb.listPushSubscriptionsForUser(schedule.userId);
    if (subs.length === 0) continue;
    let delivered = 0;
    for (const sub of subs) {
      const result = await sendWebPush(sub, {
        title: 'Time for today’s BandSprint sprint',
        body: 'Barnaby: a short focused session keeps your streak alive.',
        url: '/learn/daily-sprint', tag: 'bandsprint-daily-reminder'
      });
      if (result.ok) delivered++;
      if (result.gone) serverDb.deletePushSubscription(sub.endpoint, schedule.userId);
    }
    if (delivered > 0) {
      sent++;
      serverDb.saveReminderSchedule({ ...schedule,
        lastSentDateKey: localDateKeyAndParts(now, schedule.timezone || 'UTC').dateKey,
        updatedAt: Date.now() });
    }
  }
  return sent;
}

let reminderTimer: NodeJS.Timeout | null = null;
export function startReminderScheduler(): void {
  if (reminderTimer) return;
  reminderTimer = setInterval(() => { void runDueReminderPushes().catch((): void => undefined); }, 60_000);
  reminderTimer.unref?.();
}
