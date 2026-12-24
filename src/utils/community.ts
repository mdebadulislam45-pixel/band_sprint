/**
 * Community / sharing / accessibility logic (Wave C).
 *
 * Honesty contract: there is no public leaderboard backend, so the board
 * contains only (a) you, from your real local streak/XP/history, and
 * (b) friends whose share summary YOU imported from a link/code they sent
 * you. No invented users, ranks or scores. Teacher/parent links encode the
 * same summary in the URL — whoever opens it sees exactly those numbers,
 * nothing is uploaded.
 */

export interface ShareSummary {
  v: 1;
  name: string;
  streakDays: number;
  totalXp: number;
  latestOverallBand: number | null;
  bestOverallBand: number | null;
  completedFullMocks: number;
  targetBand: number | null;
  daysUntilExam: number | null;
  generatedAt: number;
}

function cleanBand(v: unknown): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 1 || n > 9) return null;
  return Math.round(n * 2) / 2;
}

export function sanitizeShareSummary(raw: unknown): ShareSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<ShareSummary>;
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 40) : '';
  if (!name) return null;
  const nonNeg = (v: unknown, max: number) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
  return {
    v: 1,
    name,
    streakDays: nonNeg(r.streakDays, 3650),
    totalXp: nonNeg(r.totalXp, 10_000_000),
    latestOverallBand: cleanBand(r.latestOverallBand),
    bestOverallBand: cleanBand(r.bestOverallBand),
    completedFullMocks: nonNeg(r.completedFullMocks, 10000),
    targetBand: cleanBand(r.targetBand),
    daysUntilExam: r.daysUntilExam === null || r.daysUntilExam === undefined
      ? null
      : Math.max(0, Math.min(3650, Math.floor(Number(r.daysUntilExam) || 0))),
    generatedAt: Number.isFinite(Number(r.generatedAt)) ? Number(r.generatedAt) : Date.now()
  };
}

export function encodeShareSummary(summary: ShareSummary): string {
  const json = JSON.stringify(summary);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeShareSummary(code: string): ShareSummary | null {
  try {
    const trimmed = code.trim();
    // Accept a full URL containing ?share= or #share= as well as a bare code.
    const fromUrl = /[?#&]share=([A-Za-z0-9_-]+)/.exec(trimmed);
    const raw = fromUrl ? fromUrl[1] : trimmed;
    if (!/^[A-Za-z0-9_-]{8,4000}$/.test(raw)) return null;
    const base64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return sanitizeShareSummary(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}

/** Stable, non-identifying referral code derived from the account id. */
export function referralCodeFor(userId: string | null | undefined, name?: string): string {
  const seed = `${userId || 'guest'}:${(name || '').trim().toLowerCase()}`;
  let hash = 5381;
  for (let i = 0; i < seed.length; i++) hash = ((hash << 5) + hash + seed.charCodeAt(i)) >>> 0;
  return `BS-${hash.toString(36).toUpperCase().padStart(6, '0').slice(0, 6)}`;
}

export interface LeaderboardRow extends ShareSummary { isSelf: boolean }

export function buildLeaderboard(self: ShareSummary, friends: ShareSummary[]): LeaderboardRow[] {
  const rows: LeaderboardRow[] = [
    { ...self, isSelf: true },
    ...friends.map((f) => ({ ...f, isSelf: false }))
  ];
  return rows.sort((a, b) =>
    b.totalXp - a.totalXp || b.streakDays - a.streakDays || a.name.localeCompare(b.name)
  );
}

export const FRIENDS_STORAGE_KEY = 'bandsprint_friends_v1';

export function loadFriends(): ShareSummary[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(FRIENDS_STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeShareSummary).filter((f): f is ShareSummary => Boolean(f)).slice(0, 50);
  } catch { return []; }
}

export function saveFriends(friends: ShareSummary[]): ShareSummary[] {
  const clean = friends.map(sanitizeShareSummary).filter((f): f is ShareSummary => Boolean(f)).slice(0, 50);
  if (typeof localStorage !== 'undefined') {
    try { localStorage.setItem(FRIENDS_STORAGE_KEY, JSON.stringify(clean)); } catch { /* quota */ }
  }
  return clean;
}

/** Adds/replaces a friend by name (latest summary wins). */
export function upsertFriend(friends: ShareSummary[], incoming: ShareSummary): ShareSummary[] {
  const rest = friends.filter((f) => f.name.toLowerCase() !== incoming.name.toLowerCase());
  return saveFriends([...rest, incoming]);
}

// ---------------------------------------------------------------------------
// Accessibility + UI language preferences
// ---------------------------------------------------------------------------

export interface AccessibilityPrefs {
  fontScale: 1 | 1.125 | 1.25;
  reduceMotion: boolean;
  highContrast: boolean;
  uiLanguage: 'en' | 'bn';
}

export const A11Y_STORAGE_KEY = 'bandsprint_accessibility_v1';
export const A11Y_EVENT = 'bandsprint_accessibility_updated';

export function defaultAccessibilityPrefs(): AccessibilityPrefs {
  return { fontScale: 1, reduceMotion: false, highContrast: false, uiLanguage: 'en' };
}

export function sanitizeAccessibilityPrefs(raw: unknown): AccessibilityPrefs {
  const d = defaultAccessibilityPrefs();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<AccessibilityPrefs>;
  return {
    fontScale: r.fontScale === 1.125 || r.fontScale === 1.25 ? r.fontScale : 1,
    reduceMotion: Boolean(r.reduceMotion),
    highContrast: Boolean(r.highContrast),
    uiLanguage: r.uiLanguage === 'bn' ? 'bn' : 'en'
  };
}

export function loadAccessibilityPrefs(): AccessibilityPrefs {
  if (typeof localStorage === 'undefined') return defaultAccessibilityPrefs();
  try { return sanitizeAccessibilityPrefs(JSON.parse(localStorage.getItem(A11Y_STORAGE_KEY) || 'null')); }
  catch { return defaultAccessibilityPrefs(); }
}

export function applyAccessibilityPrefs(prefs: AccessibilityPrefs): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.fontSize = prefs.fontScale === 1 ? '' : `${prefs.fontScale * 100}%`;
  root.classList.toggle('bandsprint-reduce-motion', prefs.reduceMotion);
  root.classList.toggle('bandsprint-high-contrast', prefs.highContrast);
  root.lang = prefs.uiLanguage === 'bn' ? 'bn' : 'en';
}

export function saveAccessibilityPrefs(prefs: AccessibilityPrefs): AccessibilityPrefs {
  const clean = sanitizeAccessibilityPrefs(prefs);
  if (typeof localStorage !== 'undefined') {
    try { localStorage.setItem(A11Y_STORAGE_KEY, JSON.stringify(clean)); } catch { /* quota */ }
  }
  applyAccessibilityPrefs(clean);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(A11Y_EVENT, { detail: clean }));
  }
  return clean;
}

/** UI strings for the community hub + shared labels (EN/BN toggle). */
export const UI_STRINGS = {
  en: {
    community: 'Report, Friends & Sharing',
    leaderboard: 'Leaderboard (you + imported friends)',
    report: 'Full CD Mock Report (PDF)',
    share: 'Share with teacher / parent',
    referral: 'Invite a friend',
    appearance: 'Appearance & accessibility',
    offline: 'Offline & app',
    streak: 'day streak',
    mocks: 'full mocks completed',
    target: 'Target band',
    examIn: 'Exam in',
    days: 'days'
  },
  bn: {
    community: 'রিপোর্ট, বন্ধু ও শেয়ারিং',
    leaderboard: 'লিডারবোর্ড (আপনি + আমদানি করা বন্ধুরা)',
    report: 'পূর্ণ CD মক রিপোর্ট (PDF)',
    share: 'শিক্ষক / অভিভাবকের সাথে শেয়ার করুন',
    referral: 'বন্ধুকে আমন্ত্রণ জানান',
    appearance: 'চেহারা ও অ্যাক্সেসিবিলিটি',
    offline: 'অফলাইন ও অ্যাপ',
    streak: 'দিনের স্ট্রিক',
    mocks: 'টি পূর্ণ মক সম্পন্ন',
    target: 'লক্ষ্য ব্যান্ড',
    examIn: 'পরীক্ষা বাকি',
    days: 'দিন'
  }
} as const;
