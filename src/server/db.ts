import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { isSupabasePersistenceEnabled, hydrateStoreFromSupabase, syncStoreToSupabase, holdSupabaseSyncForHydrate, releaseSupabaseSyncAfterHydrate, isSupabaseSyncHeld, hasUnsyncedSupabaseChanges } from './supabaseSync.ts';

export interface ServerUser {
  id: string;
  email: string;
  name: string;
  passwordHash?: string;
  passwordSalt?: string;
  /** PBKDF2 iteration count used for passwordHash; absent = legacy 10,000. */
  passwordIterations?: number;
  avatarUrl?: string;
  googleId?: string;
  firebaseUid?: string;
  supabaseUid?: string;
  emailVerified?: boolean;
  phone?: string;
  isPhoneVerified?: boolean;
  phoneVerifiedAt?: number;
  phoneConsentAt?: number;
  targetBand?: number;
  intendedFormat?: 'Academic' | 'General Training';
  targetCountry?: string;
  /** Bumped by deleteSessionsForUser to revoke stateless signed tokens. */
  sessionEpoch?: number;
  createdAt: number;
  updatedAt: number;
}

export interface PhoneOtpChallenge {
  userId: string;
  phone: string;
  otpHash: string;
  otpSalt: string;
  createdAt: number;
  expiresAt: number;
  resendAvailableAt: number;
  attempts: number;
  maxAttempts: number;
  consumedAt?: number;
}

export interface ServerSession {
  token: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
  userAgent?: string;
  ip?: string;
}

export interface ServerSubscription {
  userId: string;
  planId: 'free' | 'pro' | 'master';
  status: 'active' | 'trialing' | 'canceled' | 'past_due' | 'expired';
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  paymentMethod?: 'stripe' | 'bkash' | 'promo' | 'manual';
  promoCode?: string;
  trialStart?: number;
  trialEnd?: number;
  trialUsed?: boolean;
  currentPeriodStart: number;
  currentPeriodEnd: number;
  cancelAtPeriodEnd: boolean;
  updatedAt: number;
}

export interface DailyUsageRecord {
  speakingEvaluations: number;
  writingEvaluations: number;
  mockExamsGenerated?: number;
}

export interface PromoCode {
  code: string;
  description: string;
  planId: 'pro' | 'master';
  durationDays: number;
  maxRedemptions: number;
  currentRedemptions: number;
  expiresAt: number | null; // null if no expiration
  isActive: boolean;
}

export interface PromoRedemptionRecord {
  code: string;
  userId: string;
  redeemedAt: number;
  expiresAt: number;
  planId: 'pro' | 'master';
  durationDays: number;
}

export type PaymentOrderStatus = 'pending' | 'initiated' | 'completed' | 'failed' | 'cancelled' | 'expired';
export type PaymentProvider = 'bkash' | 'stripe' | 'manual';

export interface PaymentOrder {
  orderId: string;
  userId: string;
  planId: 'pro' | 'master';
  billingInterval: 'monthly' | 'yearly';
  amount: number; // Server-authoritative amount (৳150 / ৳1500)
  currency: 'BDT';
  provider: PaymentProvider;
  status: PaymentOrderStatus;
  providerPaymentId?: string; // e.g. bKash paymentID
  providerTrxId?: string; // e.g. bKash trxID
  providerRef?: string;
  errorMessage?: string;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
  metadata?: Record<string, any>;
}

export interface QuestionProblemReport {
  id: string;
  questionId: string | number;
  moduleId: 'reading' | 'listening' | 'writing' | 'speaking';
  examId?: string;
  examTitle?: string;
  issueType: 'wrong_key' | 'ambiguous_wording' | 'audio_mismatch' | 'typo' | 'other';
  comment?: string;
  studentUserId?: string;
  studentEmail?: string;
  reportedAt: number;
  status: 'open' | 'investigating' | 'resolved' | 'dismissed';
}

export interface AIDraftExam {
  id: string;
  createdAt: number;
  updatedAt: number;
  userId: string;
  model: string;
  examType: 'academic_reading' | 'general_reading' | 'listening' | 'writing' | 'speaking';
  status: 'REQUESTED' | 'GENERATING' | 'VALIDATING' | 'REPAIRING' | 'PENDING_REVIEW' | 'APPROVED' | 'VALIDATION_FAILED' | 'FAILED' | 'REJECTED';
  pipelineStatus?: 'draft' | 'checked' | 'reviewed' | 'published';
  isLive?: boolean;
  origin?: {
    model: string;
    solverModel?: string;
    date: string;
    promptVersion: string;
    topicId?: string;
    topicTitle?: string;
    tokenUsage?: {
      promptTokens?: number;
      completionTokens?: number;
      totalTokens?: number;
    };
    passageCallCount?: number;
  };
  validationStatus: 'PASSED' | 'FAILED' | 'REPAIRED';
  repairAttempts: number;
  validationFindings: {
    passed: boolean;
    structuralOk: boolean;
    answersOk: boolean;
    evidenceOk: boolean;
    qualityOk: boolean;
    errors: string[];
    warnings: string[];
  };
  solverResult?: {
    solverModel: string;
    testedAt: number;
    passed: boolean;
    matchCount: number;
    mismatchCount: number;
    needsReview: boolean;
    summary: string;
    details: any[];
  };
  duplicateCheck?: {
    isDuplicate: boolean;
    maxSimilarity: number;
    matchedId?: string;
    matchedTitle?: string;
    reason?: string;
  };
  isBeta?: boolean;
  codeChecksResult?: any;
  tokenUsage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
    thoughtsTokens?: number;
  };
  reviewedBy?: string;
  reviewedAt?: number;
  rejectionReason?: string;
  content?: any;
}

export const SERVER_PLAN_PRICES: Record<'pro' | 'master', { monthly: number; yearly: number }> = {
  pro: { monthly: 150, yearly: 1500 },
  master: { monthly: 300, yearly: 3000 }
};

export const MAX_RETAINED_FAILED_DRAFTS_PER_USER = 20;

export const MAX_PUBLIC_EXAMS_TOTAL = 500;
export const MAX_PUBLIC_EXAMS_PER_USER = 25;

/**
 * Decide which stored public exams (if any) must be evicted to save
 * `incoming`. Only the incoming publisher's own oldest exams may be
 * evicted (per-user cap). Returns null when saving a brand-new exam would
 * exceed the global cap — the save must be refused rather than evicting
 * another user's exam. Replacing an existing id never needs eviction for
 * the global cap.
 */
export function selectPublicExamEvictions(
  existingExams: any[],
  incoming: { id: string; createdBy?: string },
  caps: { maxTotal?: number; maxPerUser?: number } = {}
): string[] | null {
  const maxTotal = caps.maxTotal ?? MAX_PUBLIC_EXAMS_TOTAL;
  const maxPerUser = caps.maxPerUser ?? MAX_PUBLIC_EXAMS_PER_USER;
  const others = existingExams.filter((e: any) => e?.id && e.id !== incoming.id);
  const isReplacement = others.length !== existingExams.length;

  const ownOldestFirst = others
    .filter((e: any) => e.createdBy && e.createdBy === incoming.createdBy)
    .sort((a: any, b: any) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));

  const evictions: string[] = [];
  // Per-user cap: incoming counts as one of the publisher's exams.
  while (ownOldestFirst.length - evictions.length + 1 > maxPerUser && ownOldestFirst.length > evictions.length) {
    evictions.push(ownOldestFirst[evictions.length].id);
  }
  // Global cap: only own evictions above may make room.
  const projectedTotal = others.length - evictions.length + 1;
  if (!isReplacement && projectedTotal > maxTotal) {
    return null;
  }
  return evictions;
}

const CONFIGURED_DATA_DIR = (process.env.DATA_DIR || process.env.RENDER_DISK_PATH || '').trim();
const DATA_DIR = CONFIGURED_DATA_DIR
  ? path.resolve(CONFIGURED_DATA_DIR)
  : process.env.STORE_PATH && path.isAbsolute(process.env.STORE_PATH)
    ? path.dirname(process.env.STORE_PATH)
    : path.join(process.cwd(), '.data');
const DB_FILE_NAME = process.env.STORE_PATH
  ? path.basename(process.env.STORE_PATH)
  : 'sprint_store.json';
const DB_FILE = path.join(DATA_DIR, DB_FILE_NAME);
const IS_EPHEMERAL_STORAGE = !CONFIGURED_DATA_DIR && !process.env.STORE_PATH;

if (process.env.NODE_ENV === 'production' && IS_EPHEMERAL_STORAGE) {
  console.warn(
    '[DB WARNING] Running with local .data/sprint_store.json on ephemeral container disk. Set DATA_DIR (e.g. /var/data on a Render Persistent Disk) or migrate to Postgres/Firestore so user data survives restarts.'
  );
}

const DEFAULT_PROMO_CODES: Record<string, PromoCode> = {
  SPRINT7: {
    code: 'SPRINT7',
    description: '7-Day Sprint Premium Complimentary Access Pass',
    planId: 'pro',
    durationDays: 7,
    maxRedemptions: 500,
    currentRedemptions: 0,
    expiresAt: null,
    isActive: true
  },
  BAND8PLUS: {
    code: 'BAND8PLUS',
    description: '14-Day IELTS Band 8.0+ Advanced Intensive Pass',
    planId: 'pro',
    durationDays: 14,
    maxRedemptions: 250,
    currentRedemptions: 0,
    expiresAt: null,
    isActive: true
  },
  IELTS2026: {
    code: 'IELTS2026',
    description: '30-Day BandSprint 2026 Launch Special Voucher',
    planId: 'pro',
    durationDays: 30,
    maxRedemptions: 100,
    currentRedemptions: 0,
    expiresAt: null,
    isActive: true
  },
  CAMBRIDGE: {
    code: 'CAMBRIDGE',
    description: '7-Day Sprint Master Exam Simulation & VIP Diagnostic Pass',
    planId: 'master',
    durationDays: 7,
    maxRedemptions: 100,
    currentRedemptions: 0,
    expiresAt: null,
    isActive: true
  },
  FREEPASS: {
    code: 'FREEPASS',
    description: '3-Day Extended Sprint Premium Access',
    planId: 'pro',
    durationDays: 3,
    maxRedemptions: 1000,
    currentRedemptions: 0,
    expiresAt: null,
    isActive: true
  }
};


// --- Store durability helpers (Wave 10-3) -----------------------------------
// Backup rotation + corrupt-file quarantine. A corrupt store is NEVER
// overwritten in place: it is renamed aside (preserved for recovery), the
// newest valid rotating backup is restored when one exists, and only then
// does the store start fresh. Exports are pure path-based helpers so tests
// can exercise them against a temp directory.

export const STORE_BACKUP_COUNT = 3;
export const STORE_BACKUP_MIN_INTERVAL_MS = 10 * 60 * 1000;

export function isPlainStoreObject(v: unknown): v is Record<string, any> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function parseStoreJson(raw: string): Record<string, any> {
  const parsed = JSON.parse(raw);
  if (!isPlainStoreObject(parsed)) {
    throw new Error('Corrupted sprint_store.json root payload (expected plain object).');
  }
  return parsed;
}

/** Rotate dbFile -> .bak.1 -> .bak.2 -> .bak.3 (copy, newest first). */
export function rotateStoreBackups(dbFile: string): void {
  if (!fs.existsSync(dbFile)) return;
  for (let i = STORE_BACKUP_COUNT - 1; i >= 1; i--) {
    const from = `${dbFile}.bak.${i}`;
    const to = `${dbFile}.bak.${i + 1}`;
    if (fs.existsSync(from)) fs.copyFileSync(from, to);
  }
  fs.copyFileSync(dbFile, `${dbFile}.bak.1`);
}

/** Move a corrupt store aside; returns the quarantine path. Never deletes. */
export function quarantineCorruptStore(dbFile: string, now: number = Date.now()): string {
  const quarantinePath = `${dbFile}.corrupt-${now}`;
  fs.renameSync(dbFile, quarantinePath);
  return quarantinePath;
}

export interface StoreLoadResult {
  data: Record<string, any> | null;
  source: 'primary' | 'backup' | 'empty';
  quarantinedPath?: string;
  restoredFromBackup?: string;
}

/**
 * Load the store with recovery: primary -> (corrupt? quarantine + newest
 * valid backup) -> empty. The corrupt bytes are preserved, never clobbered.
 */
export function loadStoreWithRecovery(dbFile: string): StoreLoadResult {
  if (!fs.existsSync(dbFile)) {
    // Primary missing (deleted / half-moved): backups are still recovery.
    for (let i = 1; i <= STORE_BACKUP_COUNT; i++) {
      const backupPath = `${dbFile}.bak.${i}`;
      if (!fs.existsSync(backupPath)) continue;
      try {
        const data = parseStoreJson(fs.readFileSync(backupPath, 'utf-8'));
        console.error(`[DB] Primary store missing; restored from backup ${backupPath}`);
        return { data, source: 'backup', restoredFromBackup: backupPath };
      } catch { /* try next backup */ }
    }
    return { data: null, source: 'empty' };
  }
  try {
    return { data: parseStoreJson(fs.readFileSync(dbFile, 'utf-8')), source: 'primary' };
  } catch (err) {
    console.error('[DB] Store file is corrupt — quarantining, not overwriting:', err);
    const quarantinedPath = quarantineCorruptStore(dbFile);
    for (let i = 1; i <= STORE_BACKUP_COUNT; i++) {
      const backupPath = `${dbFile}.bak.${i}`;
      if (!fs.existsSync(backupPath)) continue;
      try {
        const data = parseStoreJson(fs.readFileSync(backupPath, 'utf-8'));
        console.error(`[DB] Restored store from backup ${backupPath}`);
        return { data, source: 'backup', quarantinedPath, restoredFromBackup: backupPath };
      } catch {
        // Try the next-oldest backup.
      }
    }
    return { data: null, source: 'empty', quarantinedPath };
  }
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

class DatabaseStore {
  private saveTimeout: NodeJS.Timeout | null = null;
  public maxRetainedFailedDraftsPerUser: number = MAX_RETAINED_FAILED_DRAFTS_PER_USER;
  public data: {
    users: Record<string, ServerUser>;
    sessions: Record<string, ServerSession>;
    subscriptions: Record<string, ServerSubscription>;
    processedWebhookEvents: Record<string, number>;
    dailyUsage?: Record<string, Record<string, DailyUsageRecord>>;
    promoCodes?: Record<string, PromoCode>;
    promoRedemptions?: Record<string, PromoRedemptionRecord[]>;
    paymentOrders?: Record<string, PaymentOrder>;
    otpChallenges?: Record<string, PhoneOtpChallenge>;
    aiDraftExams?: Record<string, AIDraftExam>;
    analyticsEvents?: Record<string, any>;
    analyticsIdempotencyIndex?: Record<string, string>;
    questionProblemReports?: Record<string, QuestionProblemReport>;
    adminDailyGenerations?: Record<string, Record<string, number>>;
    publicPdfExams?: Record<string, any>;
    pushSubscriptions?: Record<string, import('./pushService.ts').PushSubscriptionRecord>;
    /** Server-issued exam deadline tokens by issuance key (anti-extension). */
    examDeadlineIssuances?: Record<string, {
      key: string; sub: string | null; sid: string; stage: string;
      token: string; iat: number; deadlineAt: number;
      setId?: string | null; durationSec?: number;
    }>;
    reminderSchedules?: Record<string, import('./pushService.ts').ReminderScheduleRecord>;
    /** Denylist for logged-out signed-session jtis: jti -> token exp. */
    revokedSessionJtis?: Record<string, number>;
    /**
     * Tombstones for self-deleted accounts: userId -> {deletedAt,
     * sessionEpoch}. Without this, a still-valid signed session token
     * would rehydrate (resurrect) the deleted user in extractAuthUser.
     * A fresh provider sign-in may re-register the same id; saveUser then
     * bumps sessionEpoch past the tombstone so pre-deletion tokens stay
     * revoked. Contains no personal data beyond the opaque user id.
     */
    deletedAccounts?: Record<string, { deletedAt: number; sessionEpoch: number }>;
  } = {
    users: {},
    sessions: {},
    subscriptions: {},
    processedWebhookEvents: {},
    dailyUsage: {},
    promoCodes: {},
    promoRedemptions: {},
    paymentOrders: {},
    otpChallenges: {},
    aiDraftExams: {},
    analyticsEvents: {},
    analyticsIdempotencyIndex: {},
    questionProblemReports: {},
    adminDailyGenerations: {},
    publicPdfExams: {},
    pushSubscriptions: {},
    examDeadlineIssuances: {},
    reminderSchedules: {},
    revokedSessionJtis: {},
    deletedAccounts: {}
  };

  constructor() {
    // Hold remote sync BEFORE init(): init() may persistSync() (empty
    // store seed / backup restore), and that write must queue behind
    // the hydrate instead of overwriting the remote store unread.
    if (isSupabasePersistenceEnabled()) {
      holdSupabaseSyncForHydrate();
    }
    this.init();
    this.pruneExpiredSessions();
    const flushOnExit = () => {
      if (this.saveTimeout) {
        clearTimeout(this.saveTimeout);
        this.saveTimeout = null;
        this.persistSync();
      }
    };
    process.once('SIGTERM', flushOnExit);
    process.once('SIGINT', flushOnExit);
    if (isSupabasePersistenceEnabled()) {
      void hydrateStoreFromSupabase().then((result) => {
        if (result.status === 'failed') {
          // Fail-closed: remote state is unknown, so NEVER persist or
          // overwrite it. Sync stays held for this process lifetime;
          // the local file store keeps working and a later boot with a
          // healthy read reconciles. Releasing here previously let a
          // fresh local store clobber the real remote store.
          console.error(
            `[DB] Supabase hydrate failed (${result.reason}); remote sync held, remote store left untouched.`
          );
          return;
        }
        if (result.status === 'found') {
          const remote = result.payload;
          // Remote is the base; anything written locally before hydrate
          // settled wins per-record instead of being discarded.
          const merged: Record<string, any> = { ...remote };
          for (const [key, localVal] of Object.entries(this.data as Record<string, any>)) {
            const remoteVal = (remote as Record<string, any>)[key];
            merged[key] = (localVal && remoteVal && typeof localVal === 'object' && typeof remoteVal === 'object' && !Array.isArray(localVal))
              ? { ...remoteVal, ...localVal } : localVal;
          }
          this.data = merged as typeof this.data;
        }
        // 'found' (merged) or 'not-found' (local is source of truth):
        // persist while still held so the queued snapshot is the
        // merged/newest one, then release to send exactly that.
        this.persistSync();
        releaseSupabaseSyncAfterHydrate();
      }).catch((err) => {
        // hydrate() already converts failures to {status:'failed'};
        // anything escaping here is still fail-closed: keep held.
        console.error('[DB] Supabase hydrate threw; remote sync held:', err);
      });
    }
  }

  public getStorageStatus() {
    return {
      mode: isSupabasePersistenceEnabled() ? 'supabase_postgres_sync' : IS_EPHEMERAL_STORAGE ? 'ephemeral_json' : 'persistent_disk_json',
      dataDir: DATA_DIR,
      dbFile: DB_FILE,
      supabaseSyncHeld: isSupabaseSyncHeld(),
      supabaseUnsyncedChanges: hasUnsyncedSupabaseChanges()
    };
  }

  private init() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const loaded = loadStoreWithRecovery(DB_FILE);
      if (loaded.data) {
        this.data = loaded.data as typeof this.data;
        if (!isPlainStoreObject(this.data.users)) this.data.users = {};
        if (!isPlainStoreObject(this.data.sessions)) this.data.sessions = {};
        if (!this.data.subscriptions) this.data.subscriptions = {};
        if (!this.data.processedWebhookEvents) this.data.processedWebhookEvents = {};
        if (!this.data.dailyUsage) this.data.dailyUsage = {};
        const shouldSeedPromos = process.env.NODE_ENV !== 'production' || process.env.SEED_DEMO_PROMOS === 'true';
        if ((!this.data.promoCodes || Object.keys(this.data.promoCodes).length === 0) && shouldSeedPromos) {
          this.data.promoCodes = { ...DEFAULT_PROMO_CODES };
        } else if (!this.data.promoCodes) {
          this.data.promoCodes = {};
        }
        if (!this.data.promoRedemptions) this.data.promoRedemptions = {};
        if (!this.data.paymentOrders) this.data.paymentOrders = {};
        if (!this.data.otpChallenges) this.data.otpChallenges = {};
        if (!this.data.aiDraftExams) this.data.aiDraftExams = {};
        if (!this.data.analyticsEvents) this.data.analyticsEvents = {};
        if (!this.data.analyticsIdempotencyIndex) this.data.analyticsIdempotencyIndex = {};
        if (!this.data.pushSubscriptions) this.data.pushSubscriptions = {};
        if (!isPlainStoreObject(this.data.examDeadlineIssuances)) this.data.examDeadlineIssuances = {};
        if (!isPlainStoreObject(this.data.revokedSessionJtis)) this.data.revokedSessionJtis = {};
        if (!isPlainStoreObject(this.data.deletedAccounts)) this.data.deletedAccounts = {};
        if (loaded.source === 'backup') {
          // Persist the restored backup as the new primary right away.
          this.persistSync();
        }
      } else {
        const shouldSeedPromos = process.env.NODE_ENV !== 'production' || process.env.SEED_DEMO_PROMOS === 'true';
        this.data.promoCodes = shouldSeedPromos ? { ...DEFAULT_PROMO_CODES } : {};
        this.persistSync();
      }
    } catch (err) {
      console.error('[DB] Failed to load sprint_store.json — initializing empty store:', err);
      const shouldSeedPromos = process.env.NODE_ENV !== 'production' || process.env.SEED_DEMO_PROMOS === 'true';
      this.data.promoCodes = shouldSeedPromos ? { ...DEFAULT_PROMO_CODES } : {};
    }
  }

  private lastBackupAt = 0;

  public persistSync() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      // Rotating backups of the last known-good file, throttled so the
      // 150ms-debounced saves do not copy the whole store every time.
      const now = Date.now();
      if (fs.existsSync(DB_FILE) && now - this.lastBackupAt >= STORE_BACKUP_MIN_INTERVAL_MS) {
        try {
          rotateStoreBackups(DB_FILE);
          this.lastBackupAt = now;
        } catch (backupErr) {
          console.error('[DB] Backup rotation failed (continuing):', backupErr);
        }
      }
      const tmpFile = `${DB_FILE}.${Date.now()}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
      // Compact JSON: pretty-printing inflated every write/read of the store.
      const fd = fs.openSync(tmpFile, 'w');
      try {
        fs.writeFileSync(fd, JSON.stringify(this.data), 'utf-8');
        fs.fsyncSync(fd);
      } finally { fs.closeSync(fd); }
      fs.renameSync(tmpFile, DB_FILE);
      try {
        const dirFd = fs.openSync(DATA_DIR, 'r');
        try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
      } catch { /* directory fsync unsupported on some platforms */ }
      syncStoreToSupabase(this.data);
    } catch (err) {
      console.error('[DB] Persist error:', err);
    }
  }

  private scheduleSave() {
    if (this.saveTimeout) return;
    this.saveTimeout = setTimeout(() => {
      this.saveTimeout = null;
      this.persistSync();
    }, 150);
  }

  public findUserById(id: string): ServerUser | null {
    return this.data.users[id] || null;
  }

  public findUserByFirebaseUid(firebaseUid: string): ServerUser | null {
    if (!firebaseUid) return null;
    if (this.data.users[firebaseUid]) return this.data.users[firebaseUid];
    return Object.values(this.data.users).find((u) => u.firebaseUid === firebaseUid) || null;
  }

  public findUserBySupabaseUid(supabaseUid: string): ServerUser | null {
    if (!supabaseUid) return null;
    return Object.values(this.data.users).find((u) => u.supabaseUid === supabaseUid) || null;
  }

  public findUserByEmail(email: string): ServerUser | null {
    const clean = email.trim().toLowerCase();
    return Object.values(this.data.users).find((u) => u.email.toLowerCase() === clean) || null;
  }

  public findUserByGoogleId(googleId: string): ServerUser | null {
    return Object.values(this.data.users).find((u) => u.googleId === googleId) || null;
  }

  public saveOtpChallenge(challenge: PhoneOtpChallenge): PhoneOtpChallenge {
    if (!this.data.otpChallenges) this.data.otpChallenges = {};
    this.data.otpChallenges[challenge.userId] = challenge;
    this.scheduleSave();
    return challenge;
  }

  public getOtpChallenge(userId: string): PhoneOtpChallenge | null {
    if (!this.data.otpChallenges) return null;
    return this.data.otpChallenges[userId] || null;
  }

  public deleteOtpChallenge(userId: string): void {
    if (this.data.otpChallenges && this.data.otpChallenges[userId]) {
      delete this.data.otpChallenges[userId];
      this.scheduleSave();
    }
  }

  /**
   * Bind a push subscription to its authenticated owner. Returns false
   * (and writes nothing) when the endpoint already belongs to a
   * DIFFERENT user — re-registering someone else's endpoint must not
   * hijack their device row / redirect their reminders — or when the
   * user already holds the per-account device cap.
   */
  public savePushSubscription(rec: import('./pushService.ts').PushSubscriptionRecord): boolean {
    if (!this.data.pushSubscriptions) this.data.pushSubscriptions = {};
    const existing = this.data.pushSubscriptions[rec.endpoint];
    if (existing && existing.userId !== rec.userId) return false;
    if (!existing) {
      const owned = Object.values(this.data.pushSubscriptions)
        .filter((r) => r.userId === rec.userId).length;
      if (owned >= 20) return false;
    }
    this.data.pushSubscriptions[rec.endpoint] = existing
      ? { ...rec, createdAt: existing.createdAt }
      : rec;
    this.scheduleSave();
    return true;
  }

  public getExamDeadlineIssuance(key: string) {
    return this.data.examDeadlineIssuances?.[key] ?? null;
  }

  public saveExamDeadlineIssuance(rec: {
    key: string; sub: string | null; sid: string; stage: string;
    token: string; iat: number; deadlineAt: number;
    setId?: string | null; durationSec?: number;
  }): void {
    if (!isPlainStoreObject(this.data.examDeadlineIssuances)) this.data.examDeadlineIssuances = {};
    this.data.examDeadlineIssuances[rec.key] = rec;
    this.scheduleSave();
  }

  /** Count unexpired issuances for one user (issuance-flood bound). */
  public countActiveExamDeadlineIssuances(sub: string, now: number): number {
    return Object.values(this.data.examDeadlineIssuances || {})
      .filter((r) => r.sub === sub && r.deadlineAt > now).length;
  }

  /** Drop issuances past deadline + retention; returns rows removed. */
  public pruneExamDeadlineIssuances(now: number, retentionMs: number): number {
    if (!this.data.examDeadlineIssuances) return 0;
    let removed = 0;
    for (const [key, rec] of Object.entries(this.data.examDeadlineIssuances)) {
      if (now > rec.deadlineAt + retentionMs) {
        delete this.data.examDeadlineIssuances[key];
        removed += 1;
      }
    }
    if (removed > 0) this.scheduleSave();
    return removed;
  }

  public deletePushSubscription(endpoint: string, userId?: string): boolean {
    const existing = this.data.pushSubscriptions?.[endpoint];
    if (!existing) return false;
    if (userId && existing.userId !== userId) return false;
    delete this.data.pushSubscriptions![endpoint];
    this.scheduleSave();
    return true;
  }

  public listPushSubscriptionsForUser(userId: string): import('./pushService.ts').PushSubscriptionRecord[] {
    return Object.values(this.data.pushSubscriptions || {}).filter((r) => r.userId === userId);
  }
  public saveReminderSchedule(rec: import('./pushService.ts').ReminderScheduleRecord): void {
    if (!this.data.reminderSchedules) this.data.reminderSchedules = {};
    this.data.reminderSchedules[rec.userId] = rec;
    this.scheduleSave();
  }
  public getReminderSchedule(userId: string) { return this.data.reminderSchedules?.[userId] ?? null; }
  public listReminderSchedules() { return Object.values(this.data.reminderSchedules || {}); }

  public saveUser(user: ServerUser): ServerUser {
    // Re-registration after self-deletion: clear the tombstone but keep
    // every pre-deletion signed token revoked via a higher epoch.
    const tombstone = this.data.deletedAccounts?.[user.id];
    if (tombstone && !this.data.users[user.id]) {
      user.sessionEpoch = Math.max(
        typeof user.sessionEpoch === 'number' ? user.sessionEpoch : 0,
        (tombstone.sessionEpoch || 0) + 1
      );
      delete this.data.deletedAccounts![user.id];
    }
    user.updatedAt = Date.now();
    this.data.users[user.id] = user;

    if (!this.data.subscriptions[user.id]) {
      this.data.subscriptions[user.id] = {
        userId: user.id,
        planId: 'free',
        status: 'active',
        paymentMethod: 'stripe',
        trialUsed: false,
        currentPeriodStart: Date.now(),
        currentPeriodEnd: Date.now() + 365 * 24 * 3600 * 1000,
        cancelAtPeriodEnd: false,
        updatedAt: Date.now()
      };
    }
    this.scheduleSave();
    return user;
  }

  /** Remove every expired session; returns how many were pruned. */
  public pruneExpiredSessions(now: number = Date.now()): number {
    let pruned = 0;
    for (const [token, session] of Object.entries(this.data.sessions)) {
      if (!session || typeof session.expiresAt !== 'number' || now > session.expiresAt) {
        delete this.data.sessions[token];
        pruned += 1;
      }
    }
    if (this.data.revokedSessionJtis) {
      for (const [jti, exp] of Object.entries(this.data.revokedSessionJtis)) {
        if (typeof exp !== 'number' || now > exp) { delete this.data.revokedSessionJtis[jti]; pruned += 1; }
      }
    }
    if (pruned > 0) this.scheduleSave();
    return pruned;
  }

  /** Record an externally-issued (signed) session token, hashed at rest. */
  public recordSessionToken(token: string, userId: string, expiresAt: number, userAgent?: string, ip?: string): ServerSession {
    const key = hashSessionToken(token);
    const existing = this.data.sessions[key];
    if (existing && existing.userId === userId && Date.now() <= existing.expiresAt) return existing;
    this.pruneExpiredSessions();
    const MAX_SESSIONS_PER_USER = 20;
    const own = Object.values(this.data.sessions).filter((x) => x.userId === userId).sort((a, b) => a.createdAt - b.createdAt);
    while (own.length >= MAX_SESSIONS_PER_USER) {
      const oldest = own.shift(); if (!oldest) break;
      delete this.data.sessions[oldest.token]; delete this.data.sessions[hashSessionToken(oldest.token)];
    }
    const stored: ServerSession = { token: key, userId, createdAt: Date.now(), expiresAt, userAgent, ip };
    this.data.sessions[key] = stored;
    this.scheduleSave();
    return stored;
  }

  public revokeSessionJti(jti: string, expiresAt: number): void {
    if (!jti) return;
    if (!this.data.revokedSessionJtis) this.data.revokedSessionJtis = {};
    this.data.revokedSessionJtis[jti] = expiresAt;
    this.scheduleSave();
  }

  public isSessionJtiRevoked(jti: string): boolean {
    const exp = this.data.revokedSessionJtis?.[jti];
    return typeof exp === 'number' && Date.now() <= exp;
  }

  /** Revoke all sessions for a user (provider linking, credential reset). */
  public deleteSessionsForUser(userId: string, exceptToken?: string): number {
    let deleted = 0;
    const exceptKey = exceptToken ? hashSessionToken(exceptToken) : null;
    for (const [token, session] of Object.entries(this.data.sessions)) {
      if (session?.userId === userId && token !== exceptToken && token !== exceptKey) {
        delete this.data.sessions[token];
        deleted += 1;
      }
    }
    if (!exceptToken) {
      // Also revoke stateless signed tokens issued before now.
      const user = this.data.users[userId];
      if (user) user.sessionEpoch = (typeof user.sessionEpoch === 'number' ? user.sessionEpoch : 0) + 1;
    }
    if (deleted > 0 || !exceptToken) this.scheduleSave();
    return deleted;
  }

  public createSession(userId: string, userAgent?: string, ip?: string): ServerSession {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    // Session hygiene: expired sessions never accumulate, and one account
    // cannot hold an unbounded pile of live sessions (oldest evicted).
    this.pruneExpiredSessions(now);
    const MAX_SESSIONS_PER_USER = 20;
    const ownSessions = Object.values(this.data.sessions)
      .filter((s) => s.userId === userId)
      .sort((a, b) => a.createdAt - b.createdAt);
    while (ownSessions.length >= MAX_SESSIONS_PER_USER) {
      const oldest = ownSessions.shift();
      if (!oldest) break;
      delete this.data.sessions[oldest.token]; delete this.data.sessions[hashSessionToken(oldest.token)];
    }
    const session: ServerSession = {
      token,
      userId,
      createdAt: now,
      expiresAt: now + 30 * 24 * 3600 * 1000,
      userAgent,
      ip
    };
    // Store only the SHA-256 hash: a leaked store file yields no live tokens.
    const stored: ServerSession = { ...session, token: hashSessionToken(token) };
    this.data.sessions[stored.token] = stored;
    this.scheduleSave();
    return session;
  }

  public getSession(token: string): ServerSession | null {
    const key = hashSessionToken(token);
    let session = this.data.sessions[key];
    if (!session && this.data.sessions[token]) {
      // Legacy plaintext-keyed session: migrate to hashed storage on use.
      session = this.data.sessions[token];
      delete this.data.sessions[token];
      session = { ...session, token: key };
      this.data.sessions[key] = session;
      this.scheduleSave();
    }
    if (!session) return null;
    if (Date.now() > session.expiresAt) {
      delete this.data.sessions[key];
      this.scheduleSave();
      return null;
    }
    return session;
  }

  public deleteSession(token: string): boolean {
    const key = hashSessionToken(token);
    let removed = false;
    if (this.data.sessions[key]) { delete this.data.sessions[key]; removed = true; }
    if (this.data.sessions[token]) { delete this.data.sessions[token]; removed = true; }
    if (removed) this.scheduleSave();
    return removed;
  }

  public getSubscription(userId: string): ServerSubscription {
    let sub = this.data.subscriptions[userId];
    const now = Date.now();
    if (!sub) {
      sub = {
        userId,
        planId: 'free',
        status: 'active',
        paymentMethod: 'stripe',
        trialUsed: false,
        currentPeriodStart: now,
        currentPeriodEnd: now + 365 * 24 * 3600 * 1000,
        cancelAtPeriodEnd: false,
        updatedAt: now
      };
      this.data.subscriptions[userId] = sub;
      this.scheduleSave();
    } else {
      // Expiration check for paid active subscriptions
      if (sub.status === 'active' && sub.planId !== 'free' && now > sub.currentPeriodEnd) {
        sub.status = 'expired';
        sub.planId = 'free';
        sub.updatedAt = now;
        this.scheduleSave();
      }
      // Trial expiration check (revert safely to free, preserving user data)
      if (sub.status === 'trialing' && sub.trialEnd && now > sub.trialEnd) {
        sub.status = 'expired';
        sub.planId = 'free';
        sub.updatedAt = now;
        this.scheduleSave();
      }
    }
    return sub;
  }

  public findSubscriptionByCustomerId(customerId: string): ServerSubscription | null {
    return Object.values(this.data.subscriptions).find((s) => s.stripeCustomerId === customerId) || null;
  }

  public saveSubscription(sub: ServerSubscription): ServerSubscription {
    sub.updatedAt = Date.now();
    this.data.subscriptions[sub.userId] = sub;
    this.scheduleSave();
    return sub;
  }

  /**
   * Starts a server-controlled 3-day (72 hours) Free Trial for an eligible user
   */
  public startUserTrial(userId: string): { success: boolean; subscription?: ServerSubscription; error?: string } {
    const sub = this.getSubscription(userId);
    const now = Date.now();

    // 1. Prevent concurrent or duplicate trial if currently active
    if (sub.status === 'trialing' && sub.trialEnd && now < sub.trialEnd) {
      return {
        success: false,
        error: 'A 3-day free trial is already active on this account.'
      };
    }

    // 2. Prevent trial if user already has an active paid subscription
    if (sub.status === 'active' && sub.planId !== 'free' && now < sub.currentPeriodEnd) {
      return {
        success: false,
        error: 'You already have an active paid subscription with full premium access.'
      };
    }

    // 3. Enforce exactly one trial per user account
    if (sub.trialUsed) {
      return {
        success: false,
        error: 'This account has already utilized its one-time 3-day free trial.'
      };
    }

    // 4. Activate exactly 72 hours trial
    const trialDurationMs = 72 * 60 * 60 * 1000; // 72 hours
    sub.status = 'trialing';
    sub.planId = 'pro';
    sub.trialStart = now;
    sub.trialEnd = now + trialDurationMs;
    sub.trialUsed = true;
    sub.currentPeriodStart = now;
    sub.currentPeriodEnd = sub.trialEnd;
    sub.paymentMethod = 'manual';
    sub.cancelAtPeriodEnd = false;
    sub.updatedAt = now;

    this.saveSubscription(sub);
    return {
      success: true,
      subscription: sub
    };
  }

  /**
   * Find a promo code (case-insensitive & trimmed)
   */
  public findPromoCode(rawCode: string): PromoCode | null {
    if (!rawCode || typeof rawCode !== 'string') return null;
    const clean = rawCode.trim().toUpperCase();
    if (!this.data.promoCodes) return null;
    return this.data.promoCodes[clean] || null;
  }

  /**
   * Redeems a promotional code for an authenticated user
   */
  public redeemPromoCode(
    userId: string,
    rawCode: string
  ): {
    success: boolean;
    subscription?: ServerSubscription;
    message?: string;
    error?: string;
    promo?: PromoCode;
  } {
    if (!rawCode || typeof rawCode !== 'string' || !rawCode.trim()) {
      return { success: false, error: 'Please enter a valid promotional code.' };
    }

    const clean = rawCode.trim().toUpperCase();
    const promo = this.findPromoCode(clean);

    if (!promo) {
      return { success: false, error: `Invalid promotional code "${clean}". Please verify and try again.` };
    }

    if (!promo.isActive) {
      return { success: false, error: `Promotional code "${clean}" has been deactivated.` };
    }

    const now = Date.now();
    if (promo.expiresAt !== null && now > promo.expiresAt) {
      return { success: false, error: `Promotional code "${clean}" expired on ${new Date(promo.expiresAt).toLocaleDateString()}.` };
    }

    if (promo.maxRedemptions > 0 && promo.currentRedemptions >= promo.maxRedemptions) {
      return { success: false, error: `Promotional code "${clean}" has reached its maximum global redemptions.` };
    }

    // Check user's redemption history
    if (!this.data.promoRedemptions) this.data.promoRedemptions = {};
    const userHistory = this.data.promoRedemptions[userId] || [];
    const alreadyRedeemed = userHistory.some((r) => r.code === promo.code);

    if (alreadyRedeemed) {
      return { success: false, error: `You have already redeemed promotional code "${clean}" on this account.` };
    }

    // Apply promo period
    const durationMs = promo.durationDays * 24 * 60 * 60 * 1000;
    const sub = this.getSubscription(userId);

    // Calculate period end: if user already has an active period, stack/extend; otherwise start from now
    // Stack only on an existing PAID period. A fresh free subscription
    // carries a 365-day period end; stacking on it would grant ~a year
    // of paid plan for a 7-day promo.
    const baseStart = sub.planId !== 'free' && (sub.status === 'active' || sub.status === 'trialing') && sub.currentPeriodEnd > now
      ? sub.currentPeriodEnd
      : now;
    const newPeriodEnd = baseStart + durationMs;

    sub.planId = promo.planId;
    sub.status = 'active';
    sub.paymentMethod = 'promo';
    sub.promoCode = promo.code;
    sub.currentPeriodStart = now;
    sub.currentPeriodEnd = newPeriodEnd;
    sub.cancelAtPeriodEnd = false;
    sub.updatedAt = now;

    // Increment promo usage counter
    promo.currentRedemptions += 1;

    // Record redemption
    if (!this.data.promoRedemptions[userId]) {
      this.data.promoRedemptions[userId] = [];
    }
    this.data.promoRedemptions[userId].push({
      code: promo.code,
      userId,
      redeemedAt: now,
      expiresAt: newPeriodEnd,
      planId: promo.planId,
      durationDays: promo.durationDays
    });

    this.saveSubscription(sub);

    const planName = promo.planId === 'master' ? 'Sprint Master' : 'Sprint Premium';
    return {
      success: true,
      subscription: sub,
      message: `Promotional code "${promo.code}" applied! You have been granted ${promo.durationDays} days of ${planName} access.`,
      promo
    };
  }

  public getUserPromoRedemptions(userId: string): PromoRedemptionRecord[] {
    if (!this.data.promoRedemptions) return [];
    return this.data.promoRedemptions[userId] || [];
  }

  public addOrUpdatePromoCode(promo: PromoCode): void {
    if (!this.data.promoCodes) this.data.promoCodes = {};
    const clean = promo.code.trim().toUpperCase();
    this.data.promoCodes[clean] = {
      ...promo,
      code: clean
    };
    this.scheduleSave();
  }

  public isWebhookEventProcessed(eventId: string): boolean {
    return !!this.data.processedWebhookEvents[eventId];
  }

  public recordWebhookEvent(eventId: string) {
    this.data.processedWebhookEvents[eventId] = Date.now();
    this.scheduleSave();
  }

  public getDailyUsage(userId: string, dateStr?: string): DailyUsageRecord {
    const dStr = dateStr || new Date().toISOString().split('T')[0];
    if (!this.data.dailyUsage) this.data.dailyUsage = {};
    if (!this.data.dailyUsage[userId]) this.data.dailyUsage[userId] = {};
    if (!this.data.dailyUsage[userId][dStr]) {
      this.data.dailyUsage[userId][dStr] = {
        speakingEvaluations: 0,
        writingEvaluations: 0
      };
    }
    return this.data.dailyUsage[userId][dStr];
  }

  public incrementDailyUsage(
    userId: string,
    feature: 'speakingEvaluations' | 'writingEvaluations' | 'mockExamsGenerated',
    dateStr?: string
  ): DailyUsageRecord {
    const usage = this.getDailyUsage(userId, dateStr);
    usage[feature] = (usage[feature] || 0) + 1;
    this.scheduleSave();
    return usage;
  }

  public getMonthlyUsage(
    userId: string,
    dateOrMonthStr?: string
  ): { mockExamsPerMonth: number; monthKey: string } {
    const rawStr = dateOrMonthStr && typeof dateOrMonthStr === 'string' && dateOrMonthStr.trim()
      ? dateOrMonthStr.trim()
      : new Date().toISOString().split('T')[0];
    const monthKey = rawStr.slice(0, 7);
    if (!this.data.dailyUsage || !this.data.dailyUsage[userId]) {
      return { mockExamsPerMonth: 0, monthKey };
    }
    let totalMockExams = 0;
    for (const [dKey, rec] of Object.entries(this.data.dailyUsage[userId])) {
      if (dKey.startsWith(monthKey) && rec && typeof rec.mockExamsGenerated === 'number') {
        totalMockExams += rec.mockExamsGenerated;
      }
    }
    return { mockExamsPerMonth: totalMockExams, monthKey };
  }

  /**
   * Creates a pending payment order with strict server-controlled price and unique order ID
   */
  public createPaymentOrder(params: {
    userId: string;
    planId: 'pro' | 'master';
    billingInterval?: 'monthly' | 'yearly';
    provider?: PaymentProvider;
    metadata?: Record<string, any>;
  }): PaymentOrder {
    const interval = params.billingInterval || 'monthly';
    const planPricing = SERVER_PLAN_PRICES[params.planId] || SERVER_PLAN_PRICES.pro;
    const amount = interval === 'yearly' ? planPricing.yearly : planPricing.monthly;
    const provider = params.provider || 'bkash';
    const randomSuffix = crypto.randomBytes(4).toString('hex').toUpperCase();
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const orderId = `ORD_${provider.toUpperCase()}_${dateStr}_${randomSuffix}`;
    const now = Date.now();

    const order: PaymentOrder = {
      orderId,
      userId: params.userId,
      planId: params.planId,
      billingInterval: interval,
      amount,
      currency: 'BDT',
      provider,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      metadata: params.metadata || {}
    };

    if (!this.data.paymentOrders) this.data.paymentOrders = {};
    this.data.paymentOrders[orderId] = order;
    this.scheduleSave();
    return order;
  }

  public findPaymentOrder(orderId: string): PaymentOrder | null {
    if (!this.data.paymentOrders) return null;
    return this.data.paymentOrders[orderId] || null;
  }

  /**
   * Strict user ownership check: only returns orders owned by the authenticated userId
   */
  public getUserPaymentOrders(userId: string): PaymentOrder[] {
    if (!this.data.paymentOrders) return [];
    return Object.values(this.data.paymentOrders)
      .filter((o) => o.userId === userId)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  /**
   * Idempotent state machine transition for payment orders
   */
  public updatePaymentOrderStatus(
    orderId: string,
    newStatus: PaymentOrderStatus,
    updates?: Partial<PaymentOrder>
  ): { success: boolean; order?: PaymentOrder; error?: string } {
    const order = this.findPaymentOrder(orderId);
    if (!order) {
      return { success: false, error: `Order ${orderId} not found.` };
    }

    // Idempotency: if already completed and target is completed, return successfully without re-charging
    if (order.status === 'completed' && newStatus === 'completed') {
      return { success: true, order };
    }

    // State machine rule: cannot revert or alter terminal completed state
    if (order.status === 'completed' && newStatus !== 'completed') {
      return {
        success: false,
        error: `Order ${orderId} has already been completed and cannot transition to ${newStatus}.`
      };
    }

    const now = Date.now();
    order.status = newStatus;
    order.updatedAt = now;

    if (updates) {
      if (updates.providerPaymentId) order.providerPaymentId = updates.providerPaymentId;
      if (updates.providerTrxId) order.providerTrxId = updates.providerTrxId;
      if (updates.providerRef) order.providerRef = updates.providerRef;
      if (updates.errorMessage) order.errorMessage = updates.errorMessage;
      if (updates.metadata) order.metadata = { ...order.metadata, ...updates.metadata };
    }

    // When verified complete, activate candidate's subscription automatically & idempotently
    if (newStatus === 'completed') {
      order.completedAt = now;
      const durationDays = order.billingInterval === 'yearly' ? 365 : 30;
      const sub = this.getSubscription(order.userId);
      const baseStart =
        sub.planId !== 'free' && (sub.status === 'active' || sub.status === 'trialing') && sub.currentPeriodEnd > now
          ? sub.currentPeriodEnd
          : now;

      sub.planId = order.planId;
      sub.status = 'active';
      sub.paymentMethod = order.provider;
      sub.currentPeriodStart = now;
      sub.currentPeriodEnd = baseStart + durationDays * 24 * 3600 * 1000;
      sub.cancelAtPeriodEnd = false;
      sub.updatedAt = now;
      this.saveSubscription(sub);
    }

    this.scheduleSave();
    return { success: true, order };
  }

  /**
   * User-scoped bounded retention cleanup for AI drafts (Phase 5.5H.12F.2 — MED-02 & Phase 5.5H.12F.3).
   * Preserves all PENDING_REVIEW, APPROVED, REJECTED, and active in-progress (REQUESTED, GENERATING,
   * VALIDATING, REPAIRING) drafts, as well as the activeDraftId currently being saved.
   * Only prunes excess terminal failed drafts (VALIDATION_FAILED, FAILED)
   * belonging to the same userId beyond maxFailedDrafts (newest retained, oldest pruned).
   */
  public pruneUserAiDraftExams(
    userId: string,
    activeDraftId?: string,
    maxFailedDrafts: number = this.maxRetainedFailedDraftsPerUser
  ): number {
    if (!userId || !this.data.aiDraftExams) return 0;
    const safeLimit = Math.max(1, Math.floor(maxFailedDrafts));
    const prunableStatuses = new Set(['VALIDATION_FAILED', 'FAILED']);

    const prunableUserDrafts = Object.values(this.data.aiDraftExams)
      .filter((d) => d && d.userId === userId && prunableStatuses.has(d.status))
      .sort((a, b) => {
        if (a.id === activeDraftId) return -1;
        if (b.id === activeDraftId) return 1;
        if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });

    if (prunableUserDrafts.length <= safeLimit) {
      return 0;
    }

    const toDelete = prunableUserDrafts.slice(safeLimit).filter((d) => d.id !== activeDraftId);
    for (const draft of toDelete) {
      delete this.data.aiDraftExams[draft.id];
    }
    return toDelete.length;
  }

  public saveAiDraftExam(draft: AIDraftExam): AIDraftExam {
    if (!this.data.aiDraftExams) this.data.aiDraftExams = {};
    const now = Date.now();
    draft.updatedAt = now;
    const storedDraft: AIDraftExam = {
      ...draft,
      updatedAt: now,
      validationFindings: draft.validationFindings
        ? {
            ...draft.validationFindings,
            errors: Array.isArray(draft.validationFindings.errors) ? [...draft.validationFindings.errors] : [],
            warnings: Array.isArray(draft.validationFindings.warnings) ? [...draft.validationFindings.warnings] : []
          }
        : draft.validationFindings
    };
    this.data.aiDraftExams[storedDraft.id] = storedDraft;
    this.pruneUserAiDraftExams(storedDraft.userId, storedDraft.id);
    this.scheduleSave();
    return storedDraft;
  }

  public getAiDraftExam(id: string): AIDraftExam | null {
    if (!this.data.aiDraftExams) return null;
    return this.data.aiDraftExams[id] || null;
  }

  public getUserAiDraftExams(userId: string): AIDraftExam[] {
    if (!this.data.aiDraftExams) return [];
    return Object.values(this.data.aiDraftExams)
      .filter((d) => d.userId === userId)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  public listAiDraftExams(): AIDraftExam[] {
    if (!this.data.aiDraftExams) return [];
    return Object.values(this.data.aiDraftExams).sort((a, b) => b.createdAt - a.createdAt);
  }

  public saveAnalyticsEvent(record: any): any {
    if (!this.data.analyticsEvents) this.data.analyticsEvents = {};
    if (!this.data.analyticsIdempotencyIndex) this.data.analyticsIdempotencyIndex = {};

    this.data.analyticsEvents[record.id] = record;
    if (record.userId && record.idempotencyKey) {
      this.data.analyticsIdempotencyIndex[`${record.userId}:${record.idempotencyKey}`] = record.id;
    }

    // Bounded Retention: enforce maximum 5,000 events to prevent unbounded storage growth
    const MAX_ANALYTICS_EVENTS = 5000;
    const eventKeys = Object.keys(this.data.analyticsEvents);
    if (eventKeys.length > MAX_ANALYTICS_EVENTS) {
      // Sort oldest first by serverTimestamp
      const sortedEvents = Object.values(this.data.analyticsEvents)
        .sort((a: any, b: any) => (a.serverTimestamp || 0) - (b.serverTimestamp || 0));

      const excessCount = sortedEvents.length - MAX_ANALYTICS_EVENTS;
      for (let i = 0; i < excessCount; i++) {
        const oldest = sortedEvents[i];
        if (oldest) {
          delete this.data.analyticsEvents[oldest.id];
          // Clean corresponding idempotency index reference
          if (oldest.userId && oldest.idempotencyKey) {
            delete this.data.analyticsIdempotencyIndex[`${oldest.userId}:${oldest.idempotencyKey}`];
          }
        }
      }
    }

    this.scheduleSave();
    return record;
  }

  public getAnalyticsEventById(id: string): any | null {
    if (!this.data.analyticsEvents) return null;
    return this.data.analyticsEvents[id] || null;
  }

  public getAnalyticsEventByIdempotencyKey(userId: string, idempotencyKey: string): any | null {
    if (!this.data.analyticsIdempotencyIndex || !this.data.analyticsEvents) return null;
    const eventId = this.data.analyticsIdempotencyIndex[`${userId}:${idempotencyKey}`];
    if (!eventId) return null;
    return this.data.analyticsEvents[eventId] || null;
  }

  public getUserAnalyticsEvents(userId: string, limit = 100): any[] {
    if (!this.data.analyticsEvents) return [];
    return Object.values(this.data.analyticsEvents)
      .filter((e: any) => e.userId === userId && e.category === 'candidate')
      .sort((a: any, b: any) => b.serverTimestamp - a.serverTimestamp)
      .slice(0, limit);
  }

  public getFactoryOperationalEvents(limit = 200): any[] {
    if (!this.data.analyticsEvents) return [];
    return Object.values(this.data.analyticsEvents)
      .filter((e: any) => e.category === 'factory_operational')
      .sort((a: any, b: any) => b.serverTimestamp - a.serverTimestamp)
      .slice(0, limit);
  }

  public saveQuestionProblemReport(report: QuestionProblemReport): QuestionProblemReport {
    if (!this.data.questionProblemReports) {
      this.data.questionProblemReports = {};
    }
    this.data.questionProblemReports[report.id] = report;
    this.scheduleSave();
    return report;
  }

  public listQuestionProblemReports(): QuestionProblemReport[] {
    if (!this.data.questionProblemReports) return [];
    return Object.values(this.data.questionProblemReports).sort((a, b) => b.reportedAt - a.reportedAt);
  }

  public getQuestionProblemReport(id: string): QuestionProblemReport | null {
    if (!this.data.questionProblemReports) return null;
    return this.data.questionProblemReports[id] || null;
  }

  public getAdminDailyGenerations(adminId: string, dateStr: string): number {
    if (!this.data.adminDailyGenerations) return 0;
    return this.data.adminDailyGenerations[dateStr]?.[adminId] || 0;
  }

  public incrementAdminDailyGenerations(adminId: string, dateStr: string): number {
    if (!this.data.adminDailyGenerations) {
      this.data.adminDailyGenerations = {};
    }
    if (!this.data.adminDailyGenerations[dateStr]) {
      this.data.adminDailyGenerations[dateStr] = {};
    }
    const current = this.data.adminDailyGenerations[dateStr][adminId] || 0;
    const next = current + 1;
    this.data.adminDailyGenerations[dateStr][adminId] = next;
    this.scheduleSave();
    return next;
  }

  public getPublicPdfExam(id: string): any | null {
    return this.data.publicPdfExams?.[id] || null;
  }

  /**
   * Save a public exam without ever evicting another user's exam to make
   * room. Per-user cap evicts only the publisher's own oldest exams; when
   * the global cap is reached and the incoming exam is new, returns null
   * (caller surfaces a retryable error) instead of deleting someone else's.
   */
  public savePublicPdfExam(exam: any): any | null {
    if (!this.data.publicPdfExams) {
      this.data.publicPdfExams = {};
    }
    const evictions = selectPublicExamEvictions(Object.values(this.data.publicPdfExams), exam);
    if (evictions === null) {
      return null;
    }
    for (const evictId of evictions) {
      delete this.data.publicPdfExams[evictId];
    }
    this.data.publicPdfExams[exam.id] = exam;
    this.scheduleSave();
    return exam;
  }

  public listPublicPdfExams(): any[] {
    if (!this.data.publicPdfExams) return [];
    return Object.values(this.data.publicPdfExams).sort((a: any, b: any) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );
  }
  public isAccountDeleted(userId: string): boolean {
    return Boolean(userId && this.data.deletedAccounts?.[userId]);
  }

  /**
   * Everything the server store holds about one user, for the
   * authenticated data-export endpoint. Credential material (password
   * hash/salt, OTP hashes, session tokens, push endpoints/keys) is
   * never exported; sessions are reduced to count + timestamps.
   */
  public exportUserData(userId: string): Record<string, any> | null {
    const user = this.data.users[userId];
    if (!user) return null;
    const { passwordHash: _ph, passwordSalt: _ps, passwordIterations: _pi, ...safeUser } = user;
    const sessions = Object.values(this.data.sessions).filter((x) => x?.userId === userId);
    return {
      account: safeUser,
      subscription: this.data.subscriptions[userId] || null,
      sessions: {
        activeCount: sessions.length,
        createdAt: sessions.map((x) => x.createdAt),
        expiresAt: sessions.map((x) => x.expiresAt)
      },
      dailyUsage: this.data.dailyUsage?.[userId] || {},
      promoRedemptions: this.data.promoRedemptions?.[userId] || [],
      paymentOrders: this.getUserPaymentOrders(userId),
      aiDraftExams: this.getUserAiDraftExams(userId),
      analyticsEvents: Object.values(this.data.analyticsEvents || {})
        .filter((e: any) => e?.userId === userId),
      questionProblemReports: Object.values(this.data.questionProblemReports || {})
        .filter((r) => r?.studentUserId === userId),
      publicPdfExams: Object.values(this.data.publicPdfExams || {})
        .filter((e: any) => e?.createdBy === userId),
      pushSubscriptions: this.listPushSubscriptionsForUser(userId)
        .map((r: any) => ({ createdAt: r.createdAt ?? null, updatedAt: r.updatedAt ?? null })),
      reminderSchedule: this.getReminderSchedule(userId),
      phoneOtpChallenge: this.data.otpChallenges?.[userId]
        ? { phone: this.data.otpChallenges[userId].phone, createdAt: this.data.otpChallenges[userId].createdAt }
        : null
    };
  }

  /**
   * Erase one account and every server-store record keyed to it, then
   * persist synchronously (which also syncs the erased store to the
   * Supabase KV mirror when configured). Rotating local backups still
   * hold pre-deletion copies until they rotate out — the route/UI say
   * so plainly. Returns per-collection removal counts, or null when
   * the user does not exist.
   */
  public deleteUserAccount(userId: string): Record<string, number> | null {
    const user = this.data.users[userId];
    if (!user) return null;
    const counts: Record<string, number> = {};
    const drop = (name: string, n: number) => { counts[name] = n; };

    drop('sessions', this.deleteSessionsForUser(userId));
    delete this.data.users[userId]; drop('account', 1);
    if (this.data.subscriptions[userId]) { delete this.data.subscriptions[userId]; drop('subscription', 1); } else drop('subscription', 0);
    if (this.data.dailyUsage?.[userId]) { delete this.data.dailyUsage[userId]; drop('dailyUsage', 1); } else drop('dailyUsage', 0);
    drop('promoRedemptions', this.data.promoRedemptions?.[userId]?.length || 0);
    if (this.data.promoRedemptions) delete this.data.promoRedemptions[userId];
    let n = 0;
    for (const [id, o] of Object.entries(this.data.paymentOrders || {})) {
      if (o?.userId === userId) { delete this.data.paymentOrders![id]; n += 1; }
    }
    drop('paymentOrders', n);
    n = 0;
    for (const [id, d] of Object.entries(this.data.aiDraftExams || {})) {
      if (d?.userId === userId) { delete this.data.aiDraftExams![id]; n += 1; }
    }
    drop('aiDraftExams', n);
    n = 0;
    for (const [id, e] of Object.entries(this.data.analyticsEvents || {})) {
      if ((e as any)?.userId === userId) { delete this.data.analyticsEvents![id]; n += 1; }
    }
    drop('analyticsEvents', n);
    if (this.data.analyticsIdempotencyIndex) {
      for (const key of Object.keys(this.data.analyticsIdempotencyIndex)) {
        if (key.startsWith(`${userId}:`)) delete this.data.analyticsIdempotencyIndex[key];
      }
    }
    n = 0;
    for (const [id, r] of Object.entries(this.data.questionProblemReports || {})) {
      if (r?.studentUserId === userId) { delete this.data.questionProblemReports![id]; n += 1; }
    }
    drop('questionProblemReports', n);
    n = 0;
    for (const [id, e] of Object.entries(this.data.publicPdfExams || {})) {
      if ((e as any)?.createdBy === userId) { delete this.data.publicPdfExams![id]; n += 1; }
    }
    drop('publicPdfExams', n);
    n = 0;
    for (const [endpoint, r] of Object.entries(this.data.pushSubscriptions || {})) {
      if ((r as any)?.userId === userId) { delete this.data.pushSubscriptions![endpoint]; n += 1; }
    }
    drop('pushSubscriptions', n);
    n = 0;
    for (const [key, r] of Object.entries(this.data.examDeadlineIssuances || {})) {
      if (r?.sub === userId) { delete this.data.examDeadlineIssuances![key]; n += 1; }
    }
    drop('examDeadlineIssuances', n);
    if (this.data.reminderSchedules?.[userId]) { delete this.data.reminderSchedules[userId]; drop('reminderSchedule', 1); } else drop('reminderSchedule', 0);
    if (this.data.otpChallenges?.[userId]) { delete this.data.otpChallenges[userId]; drop('phoneOtpChallenge', 1); } else drop('phoneOtpChallenge', 0);
    if (this.data.adminDailyGenerations) {
      for (const day of Object.values(this.data.adminDailyGenerations)) delete day[userId];
    }
    if (!this.data.deletedAccounts) this.data.deletedAccounts = {};
    this.data.deletedAccounts[userId] = {
      deletedAt: Date.now(),
      sessionEpoch: typeof user.sessionEpoch === 'number' ? user.sessionEpoch : 0
    };
    if (this.saveTimeout) { clearTimeout(this.saveTimeout); this.saveTimeout = null; }
    this.persistSync();
    return counts;
  }
}

export const serverDb = new DatabaseStore();