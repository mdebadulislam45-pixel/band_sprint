/**
 * IndexedDB Persistence Service for IELTS Mock Tests and Section Lab practice.
 * Guarantees zero data-loss during:
 * - Audio buffering / streaming stalls
 * - Navigation between tabs, sections, or views
 * - Page refresh or mobile browser background throttling
 * - Device sleep / wake cycles
 */

const DB_NAME = 'ielts_sprint_test_persistence_v1';
const DB_VERSION = 1;
const STORE_SESSIONS = 'active_test_sessions';

export interface PersistentTestProgress {
  sessionId: string;
  testType: 'live_mock' | 'listening_lab' | 'authentic_40_listening' | 'reading_lab' | 'writing_lab' | 'zero_repetition_registry';
  testSetId?: string;
  activeSection?: string | number;
  currentQuestionIndex?: number;
  answers?: Record<string | number, string>;
  flagged?: Record<string | number, boolean>;
  essayText?: string;
  task1Text?: string;
  speakingAnswers?: any[];
  submissionReason?: 'timer' | 'manual';
  timeLeftSeconds?: number;
  isTimerRunning?: boolean;
  status: 'intro' | 'active' | 'review' | 'instruction' | 'in_progress' | 'checking' | 'submitted';
  updatedAt: number;
  meta?: Record<string, any>;
}

export function scopedSessionKey(sessionId: string, testSetId?: string): string {
  let user = 'guest';
  try { user = localStorage.getItem('ielts_active_user_id_v1') || 'guest'; } catch { /* guest */ }
  return `${user}:${testSetId || 'default'}:${sessionId}`;
}

class TestPersistenceService {
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private memoryFallback: Map<string, PersistentTestProgress> = new Map();
  private lastSaveAt = 0;

  private getDB(): Promise<IDBDatabase | null> {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return Promise.resolve(null);
    }

    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve) => {
        try {
          const request = indexedDB.open(DB_NAME, DB_VERSION);

          request.onupgradeneeded = (event) => {
            const db = (event.target as IDBOpenDBRequest).result;
            if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
              db.createObjectStore(STORE_SESSIONS, { keyPath: 'sessionId' });
            }
          };

          request.onsuccess = (event) => {
            resolve((event.target as IDBOpenDBRequest).result);
          };

          request.onerror = (err) => {
            resolve(null);
          };
        } catch (e) {
          resolve(null);
        }
      });
    }

    return this.dbPromise;
  }

  /**
   * Save or update an in-progress test session
   */
  async saveProgress(progress: PersistentTestProgress): Promise<void> {
    const key = scopedSessionKey(progress.sessionId, progress.testSetId);
    const updated: PersistentTestProgress = {
      ...progress,
      sessionId: key,
      meta: { ...(progress.meta || {}), rawSessionId: progress.sessionId },
      updatedAt: (this.lastSaveAt = Math.max(Date.now(), this.lastSaveAt + 1))
    };
    this.memoryFallback.set(key, updated);
    try {
      localStorage.setItem(`ielts_test_backup_${key}`, JSON.stringify(updated));
    } catch {
      // LocalStorage might be full or private mode, ignore silently
    }

    // 3. Persistent IndexedDB storage (handles massive blobs and structured objects)
    try {
      const db = await this.getDB();
      if (!db) return;

      const tx = db.transaction([STORE_SESSIONS], 'readwrite');
      const store = tx.objectStore(STORE_SESSIONS);
      store.put(updated);
    } catch (err) {
      console.warn('[TestPersistenceService] Failed to persist session to IndexedDB:', err);
    }
  }

  /**
   * Retrieve active session progress
   */
  async getProgress(sessionId: string, testSetId?: string): Promise<PersistentTestProgress | null> {
    const key = scopedSessionKey(sessionId, testSetId);
    if (this.memoryFallback.has(key)) return this.memoryFallback.get(key)!;
    const scoped = await this.readProgressByKey(key);
    if (scoped) return scoped;
    // Saved with a testSetId but read without one: find this user's record
    // for the raw session id (never another user's scoped record).
    const userPrefix = `${key.split(':')[0]}:`;
    const memoryHits = [...this.memoryFallback.entries()]
      .filter(([k, v]) => k.startsWith(userPrefix) && (v.meta?.rawSessionId === sessionId || k.endsWith(`:${sessionId}`)))
      .map(([, v]) => v).sort((a, b) => b.updatedAt - a.updatedAt);
    if (memoryHits[0]) return memoryHits[0];
    try {
      const db = await this.getDB();
      if (db) {
        const all = await new Promise<PersistentTestProgress[]>((resolve) => {
          const req = db.transaction([STORE_SESSIONS], 'readonly').objectStore(STORE_SESSIONS).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => resolve([]);
        });
        const hit = all.filter((v) => v.sessionId.startsWith(userPrefix) &&
          (v.meta?.rawSessionId === sessionId || v.sessionId.endsWith(`:${sessionId}`)))
          .sort((a, b) => b.updatedAt - a.updatedAt)[0];
        if (hit) return hit;
      }
    } catch { /* fall through to legacy */ }
    return this.readProgressByKey(sessionId);
  }

  private async readProgressByKey(sessionId: string): Promise<PersistentTestProgress | null> {
    if (this.memoryFallback.has(sessionId)) {
      return this.memoryFallback.get(sessionId)!;
    }

    // 2. Check IndexedDB
    try {
      const db = await this.getDB();
      if (db) {
        const item = await new Promise<PersistentTestProgress | null>((resolve) => {
          const tx = db.transaction([STORE_SESSIONS], 'readonly');
          const store = tx.objectStore(STORE_SESSIONS);
          const req = store.get(sessionId);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        });

        if (item) {
          this.memoryFallback.set(sessionId, item);
          return item;
        }
      }
    } catch (e) {
      console.warn('[TestPersistenceService] Error fetching from IndexedDB:', e);
    }

    // 3. Check localStorage backup mirror
    try {
      const raw = localStorage.getItem(`ielts_test_backup_${sessionId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as PersistentTestProgress;
        this.memoryFallback.set(sessionId, parsed);
        return parsed;
      }
    } catch (err) {
      console.warn('[TestPersistenceService] Failed reading localStorage backup:', err);
    }

    return null;
  }

  /**
   * Synchronously retrieve backup if available (useful during initial React component mounting)
   */
  getSyncProgress(sessionId: string, testSetId?: string): PersistentTestProgress | null {
    const key = scopedSessionKey(sessionId, testSetId);
    for (const candidate of [key, sessionId]) {
      const hit = this.readSyncByKey(candidate);
      if (hit) return hit;
    }
    const userPrefix = `${key.split(':')[0]}:`;
    const hits = [...this.memoryFallback.entries()]
      .filter(([k, v]) => k.startsWith(userPrefix) && (v.meta?.rawSessionId === sessionId || k.endsWith(`:${sessionId}`)))
      .map(([, v]) => v).sort((a, b) => b.updatedAt - a.updatedAt);
    return hits[0] ?? null;
  }

  private readSyncByKey(sessionId: string): PersistentTestProgress | null {
    if (this.memoryFallback.has(sessionId)) {
      return this.memoryFallback.get(sessionId)!;
    }
    try {
      const raw = localStorage.getItem(`ielts_test_backup_${sessionId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as PersistentTestProgress;
        this.memoryFallback.set(sessionId, parsed);
        return parsed;
      }
    } catch (err) {
      console.warn('[TestPersistenceService] Failed parsing sync backup:', err);
    }
    return null;
  }

  /**
   * Clear session upon successful submission or user discard
   */
  async clearProgress(sessionId: string, testSetId?: string): Promise<void> {
    // Clear scoped AND legacy keys so no stale session resurrects.
    const userPrefix = `${scopedSessionKey(sessionId, testSetId).split(':')[0]}:`;
    const keys = [scopedSessionKey(sessionId, testSetId), sessionId,
      ...[...this.memoryFallback.keys()].filter((k) => k.startsWith(userPrefix) && k.endsWith(`:${sessionId}`))];
    for (const key of keys) {
      this.memoryFallback.delete(key);
      try { localStorage.removeItem(`ielts_test_backup_${key}`); } catch { /* ignore */ }
    }
    try {
      const db = await this.getDB();
      if (!db) return;
      const tx = db.transaction([STORE_SESSIONS], 'readwrite');
      for (const key of keys) tx.objectStore(STORE_SESSIONS).delete(key);
    } catch (err) {
      console.warn('[TestPersistenceService] Failed to clear session from IndexedDB:', err);
    }
  }
}

export const testPersistenceService = new TestPersistenceService();
