/**
 * Notification centre preferences + Barnaby reminder logic (Wave A).
 *
 * Honesty contract:
 * - Real Web Push only happens when the server reports a VAPID public key
 *   (GET /api/push/config) AND the browser grants permission AND a push
 *   subscription is stored server-side. Otherwise reminders are local:
 *   the in-app banner + service-worker showNotification while the app or
 *   its service worker is alive. We never claim a push was sent otherwise.
 * - Quiet hours and the daily frequency cap gate every non-test reminder.
 */

export type ReminderCategory = 'streak' | 'dailySprint' | 'vocabDue' | 'examCountdown';

export interface NotificationPrefs {
  categories: Record<ReminderCategory, boolean>;
  quietHoursEnabled: boolean;
  quietStart: string; // HH:MM local
  quietEnd: string; // HH:MM local (may wrap past midnight)
  maxPerDay: number; // 1..6
  /** local YYYY-MM-DD -> count of reminders actually shown that day */
  sentLog: Record<string, number>;
  pushOptedIn: boolean;
}

export const NOTIFICATION_PREFS_KEY = 'bandsprint_notification_prefs_v1';
export const NOTIFICATION_PREFS_EVENT = 'bandsprint_notification_prefs_updated';

export const CATEGORY_LABELS: Record<ReminderCategory, { en: string; bn: string; hint: string }> = {
  streak: { en: 'Streak protection', bn: 'স্ট্রিক রক্ষা', hint: 'Barnaby nudges you before a streak day is lost.' },
  dailySprint: { en: 'Daily Sprint', bn: 'ডেইলি স্প্রিন্ট', hint: 'Remaining Daily Sprint tasks for today.' },
  vocabDue: { en: 'Vocabulary due', bn: 'শব্দভাণ্ডার বাকি', hint: 'Spaced-repetition cards waiting for review.' },
  examCountdown: { en: 'Exam countdown', bn: 'পরীক্ষার কাউন্টডাউন', hint: 'Days left until your saved exam date.' }
};

export function defaultNotificationPrefs(): NotificationPrefs {
  return {
    categories: { streak: true, dailySprint: true, vocabDue: true, examCountdown: true },
    quietHoursEnabled: true,
    quietStart: '23:00',
    quietEnd: '07:00',
    maxPerDay: 2,
    sentLog: {},
    pushOptedIn: false
  };
}

function cleanTime(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const m = /^(\d{2}):(\d{2})$/.exec(raw.trim());
  if (!m) return fallback;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh > 23 || mm > 59) return fallback;
  return `${m[1]}:${m[2]}`;
}

export function sanitizeNotificationPrefs(raw: unknown): NotificationPrefs {
  const d = defaultNotificationPrefs();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<NotificationPrefs>;
  const cats = (r.categories ?? {}) as Partial<Record<ReminderCategory, boolean>>;
  const sentLog: Record<string, number> = {};
  if (r.sentLog && typeof r.sentLog === 'object') {
    for (const [k, v] of Object.entries(r.sentLog)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'number' && v > 0) {
        sentLog[k] = Math.min(50, Math.floor(v));
      }
    }
  }
  return {
    categories: {
      streak: cats.streak !== false,
      dailySprint: cats.dailySprint !== false,
      vocabDue: cats.vocabDue !== false,
      examCountdown: cats.examCountdown !== false
    },
    quietHoursEnabled: r.quietHoursEnabled !== false,
    quietStart: cleanTime(r.quietStart, d.quietStart),
    quietEnd: cleanTime(r.quietEnd, d.quietEnd),
    maxPerDay: Math.max(1, Math.min(6, Math.floor(Number(r.maxPerDay) || d.maxPerDay))),
    sentLog,
    pushOptedIn: Boolean(r.pushOptedIn)
  };
}

export function loadNotificationPrefs(): NotificationPrefs {
  if (typeof localStorage === 'undefined') return defaultNotificationPrefs();
  try {
    return sanitizeNotificationPrefs(JSON.parse(localStorage.getItem(NOTIFICATION_PREFS_KEY) || 'null'));
  } catch {
    return defaultNotificationPrefs();
  }
}

export function saveNotificationPrefs(prefs: NotificationPrefs): NotificationPrefs {
  const clean = sanitizeNotificationPrefs(prefs);
  // Keep only the last 14 days of the sent log.
  const keys = Object.keys(clean.sentLog).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 14))) delete clean.sentLog[k];
  if (typeof localStorage !== 'undefined') {
    try { localStorage.setItem(NOTIFICATION_PREFS_KEY, JSON.stringify(clean)); } catch { /* quota */ }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(NOTIFICATION_PREFS_EVENT, { detail: clean }));
  }
  return clean;
}

export function localDateKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function minutesOf(hhmm: string): number {
  const [h, m] = cleanTime(hhmm, '00:00').split(':').map(Number);
  return h * 60 + m;
}

/** True when `now` falls inside quiet hours (supports wrap past midnight). */
export function isQuietHour(prefs: NotificationPrefs, now: Date = new Date()): boolean {
  if (!prefs.quietHoursEnabled) return false;
  const start = minutesOf(prefs.quietStart);
  const end = minutesOf(prefs.quietEnd);
  if (start === end) return false;
  const cur = now.getHours() * 60 + now.getMinutes();
  return start < end ? cur >= start && cur < end : cur >= start || cur < end;
}

export type ReminderBlockReason = 'category-off' | 'quiet-hours' | 'daily-cap' | null;

export function reminderBlockReason(
  prefs: NotificationPrefs,
  category: ReminderCategory,
  now: Date = new Date()
): ReminderBlockReason {
  if (!prefs.categories[category]) return 'category-off';
  if (isQuietHour(prefs, now)) return 'quiet-hours';
  if ((prefs.sentLog[localDateKey(now)] ?? 0) >= prefs.maxPerDay) return 'daily-cap';
  return null;
}

export function recordReminderSent(prefs: NotificationPrefs, now: Date = new Date()): NotificationPrefs {
  const key = localDateKey(now);
  return saveNotificationPrefs({
    ...prefs,
    sentLog: { ...prefs.sentLog, [key]: (prefs.sentLog[key] ?? 0) + 1 }
  });
}

export interface ReminderFacts {
  streakDays: number;
  remainingTasks: number;
  totalTasks: number;
  dueReviewCount: number;
  daysUntilExam: number | null;
  targetBand?: number;
}

export interface BarnabyReminder {
  category: ReminderCategory;
  title: string;
  body: string;
  url: string;
}

/**
 * Picks the single most useful Barnaby reminder from real facts, honouring
 * category toggles. Returns null when there is honestly nothing to say.
 */
export function buildBarnabyReminder(
  prefs: NotificationPrefs,
  facts: ReminderFacts,
  now: Date = new Date()
): BarnabyReminder | null {
  const band = facts.targetBand ? `Band ${facts.targetBand.toFixed(1)}` : 'your target band';
  const candidates: BarnabyReminder[] = [];

  if (facts.daysUntilExam !== null && facts.daysUntilExam >= 0 && facts.daysUntilExam <= 30) {
    candidates.push({
      category: 'examCountdown',
      title: facts.daysUntilExam === 0 ? 'Barnaby: exam day is today' : `Barnaby: ${facts.daysUntilExam} day${facts.daysUntilExam === 1 ? '' : 's'} to your exam`,
      body: facts.daysUntilExam === 0
        ? 'Deep breath. Trust your preparation — one calm review, then rest.'
        : `${facts.remainingTasks > 0 ? `${facts.remainingTasks} Daily Sprint task${facts.remainingTasks === 1 ? '' : 's'} left today. ` : ''}Every sprint now moves you closer to ${band}.`,
      url: '/learn/study-plan'
    });
  }
  if (facts.streakDays > 0 && facts.remainingTasks > 0) {
    candidates.push({
      category: 'streak',
      title: `Barnaby is guarding your ${facts.streakDays}-day streak`,
      body: `One quick session keeps the flame alive — ${facts.remainingTasks} of ${facts.totalTasks} Daily Sprint tasks remain.`,
      url: '/learn/daily-sprint'
    });
  }
  if (facts.dueReviewCount > 0) {
    candidates.push({
      category: 'vocabDue',
      title: `${facts.dueReviewCount} review card${facts.dueReviewCount === 1 ? '' : 's'} due`,
      body: 'Barnaby stacked your spaced-repetition cards. Five focused minutes clears the pile.',
      url: '/learn/vocabulary'
    });
  }
  if (facts.remainingTasks > 0) {
    candidates.push({
      category: 'dailySprint',
      title: 'Time for your Daily Sprint',
      body: `${facts.remainingTasks} task${facts.remainingTasks === 1 ? '' : 's'} left today toward ${band}. Barnaby believes in you — start small.`,
      url: '/learn/daily-sprint'
    });
  }

  for (const c of candidates) {
    if (reminderBlockReason(prefs, c.category, now) === null) return c;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Web Push client (real only when server VAPID is configured)
// ---------------------------------------------------------------------------

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export interface PushConfig { configured: boolean; vapidPublicKey: string | null }

export async function fetchPushConfig(): Promise<PushConfig> {
  try {
    const res = await fetch('/api/push/config');
    if (!res.ok) return { configured: false, vapidPublicKey: null };
    const data = await res.json();
    return {
      configured: Boolean(data?.configured && data?.vapidPublicKey),
      vapidPublicKey: typeof data?.vapidPublicKey === 'string' ? data.vapidPublicKey : null
    };
  } catch {
    return { configured: false, vapidPublicKey: null };
  }
}

export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

// Auth rides the httpOnly session cookie (same-origin fetch sends it).

export async function subscribeToPush(): Promise<{ ok: boolean; reason: string }> {
  if (!pushSupported()) return { ok: false, reason: 'This browser does not support Web Push.' };
  const config = await fetchPushConfig();
  if (!config.configured || !config.vapidPublicKey) {
    return { ok: false, reason: 'Server push is not configured yet (no VAPID keys) — local reminders stay active.' };
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { ok: false, reason: `Notification permission is ${permission}.` };
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(config.vapidPublicKey) as BufferSource
  });
  const res = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }, credentials: 'include',
    body: JSON.stringify({ subscription: sub.toJSON() })
  });
  if (!res.ok) {
    await sub.unsubscribe().catch((): undefined => undefined);
    return { ok: false, reason: 'Server could not store the push subscription. Sign in and try again.' };
  }
  saveNotificationPrefs({ ...loadNotificationPrefs(), pushOptedIn: true });
  return { ok: true, reason: 'Push notifications are on for this device.' };
}

export async function unsubscribeFromPush(): Promise<{ ok: boolean; reason: string }> {
  saveNotificationPrefs({ ...loadNotificationPrefs(), pushOptedIn: false });
  if (!pushSupported()) return { ok: true, reason: 'Push opt-out saved on this device.' };
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ endpoint: sub.endpoint })
      }).catch((): undefined => undefined);
      await sub.unsubscribe();
    }
    return { ok: true, reason: 'Push notifications are off for this device.' };
  } catch {
    return { ok: true, reason: 'Push opt-out saved; browser subscription will expire on its own.' };
  }
}

export async function currentPushSubscription(): Promise<boolean> {
  if (!pushSupported()) return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    return Boolean(await reg.pushManager.getSubscription());
  } catch { return false; }
}
