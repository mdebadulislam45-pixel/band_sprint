import {
  doc,
  setDoc,
  getDoc,
  getDocFromServer,
  getDocs,
  collection,
  query,
  where,
  onSnapshot,
  deleteDoc,
  deleteField,
  runTransaction
} from 'firebase/firestore';
import {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  signOut as fbSignOut,
  onAuthStateChanged,
  User as FirebaseUser
} from 'firebase/auth';
import {
  auth,
  db,
  googleAuthProvider,
  handleFirestoreError,
  OperationType
} from '../lib/firebase';
import { ExamHistoryRecord, MistakeItem, UserProfile } from '../types';
import { withAuthTimeout, AUTH_TIMEOUTS } from '../lib/authTimeout';
import {
  getMistakes,
  saveMistakes,
  mergeMistakeItems,
  mistakeRecordTimestamp,
  getVaultTombstones,
  recordVaultTombstones,
  VaultTombstone
} from '../utils/vaultStorage';
import {
  getCurrentUser,
  saveUser,
  createDefaultProgress,
  ACTIVE_USER_KEY,
  checkAndUpdateStreak,
  getAllUsers,
  clearOwnerlessStudentContext,
  restoreOwnerScopedStudentData
} from '../utils/userStorage';
import {
  bridgeFirebaseSessionWithServer,
  logoutCandidate
} from './authService';
import {
  DiagnosticResult,
  loadDiagnosticResult,
  saveDiagnosticResult
} from './diagnosticResultStore';
import {
  ExamSetup,
  loadExamSetup,
  saveExamSetup
} from './examSetupService';
import {
  SpellingProgressState,
  loadSpellingProgress,
  saveSpellingProgress,
  sanitizeSpellingProgress,
  mergeSpellingProgress
} from '../utils/spellingProgressStore';
import {
  StudyStateKind,
  mergeStudyStatePayload,
  payloadsEqual
} from '../utils/studyStateMerge';
import {
  DailySprintProgressState,
  DAILY_SPRINT_SAVED_EVENT,
  loadDailySprintProgress,
  saveDailySprintProgress,
  sanitizeDailySprintProgress,
  mergeDailySprintProgress
} from '../utils/dailySprintProgressStore';
import {
  AdaptivePreferencesState,
  ActiveLabDraftsState,
  ADAPTIVE_PREFERENCES_SAVED_EVENT,
  ACTIVE_LAB_DRAFTS_SAVED_EVENT,
  ADAPTIVE_DIFFICULTY_UPDATED_EVENT,
  loadAdaptivePreferences,
  saveAdaptivePreferences,
  sanitizeAdaptivePreferences,
  loadActiveLabDrafts,
  saveActiveLabDrafts,
  sanitizeActiveLabDrafts,
  mergeActiveLabDrafts
} from './adaptivePreferencesStore';
import {
  AchievementsPersistenceState,
  ACHIEVEMENTS_SAVED_EVENT,
  loadAchievementsState,
  saveAchievementsState,
  sanitizeAchievementsState,
  mergeAchievementsState
} from './achievementService';
import {
  VocabProgressState,
  VOCAB_PROGRESS_SAVED_EVENT,
  loadVocabProgress,
  saveVocabProgress,
  sanitizeVocabProgress,
  mergeVocabProgress
} from '../utils/vocabProgressStore';
import {
  MistakeRescueState,
  MISTAKE_RESCUE_SAVED_EVENT,
  loadMistakeRescueState,
  saveMistakeRescueState,
  sanitizeMistakeRescueState,
  mergeMistakeRescueState
} from '../utils/mistakeRescueQueue';
import {
  SmartPracticeSyncState,
  SMART_PRACTICE_SAVED_EVENT,
  loadSmartPracticeState,
  saveSmartPracticeState,
  sanitizeSmartPracticeState,
  mergeSmartPracticeState
} from '../utils/smartPracticeSyncStore';
import {
  applyBattleBestRecord,
  loadBattleBestRecord
} from '../utils/creativeIntegration';
import {
  StreakState,
  applyMergedStreakState,
  getStreakState,
  mergeBattleBestRecords,
  mergeStreakStates,
  sanitizeStreakState
} from './streakService';
import {
  PRACTICE_10_21_ATTEMPTS_EVENT,
  PRACTICE_PAPER_DRAFTS_EVENT
} from '../utils/smartTestProgress';
import { BYOB_ATTEMPTS_EVENT } from '../utils/cambridgeScoreBands';
import { TYPE_WISE_STATS_EVENT } from '../utils/typeWiseStatsStore';
import { SM2_UPDATED_EVENT } from '../utils/sm2Scheduler';

export type SubmissionModule = 'listening' | 'reading' | 'writing' | 'speaking' | 'full_mock';

export interface SubmissionPersistenceMetadata {
  assessmentStatus?: string;
  isPartialAssessment?: boolean;
  pronunciationObservable?: boolean;
}

const VALID_SUBMISSION_MODULES: ReadonlySet<SubmissionModule> = new Set([
  'listening',
  'reading',
  'writing',
  'speaking',
  'full_mock'
]);

const NON_PERSISTABLE_ASSESSMENT_STATUSES: ReadonlySet<string> = new Set([
  'unavailable',
  'insufficient_evidence',
  'partial_transcript_only'
]);

function isHalfBandIncrement(value: number): boolean {
  return Math.abs(value * 2 - Math.round(value * 2)) < 1e-6;
}

/**
 * Validates whether a numeric IELTS band score is legitimate for persistence/hydration.
 * - Rejects null, undefined, NaN, Infinity, non-numbers, non-half-band increments, and out-of-range values.
 * - Speaking, Writing, and Full Mock require a valid band in [1.0, 9.0].
 * - Listening and Reading accept [0.0, 9.0], allowing 0.0 only when questions were genuinely attempted (totalQuestions > 0).
 */
export function isValidPersistedIeltsBand(
  module: SubmissionModule,
  bandScore: unknown,
  totalQuestions?: number
): bandScore is number {
  if (typeof bandScore !== 'number' || !Number.isFinite(bandScore)) {
    return false;
  }
  if (!isHalfBandIncrement(bandScore)) {
    return false;
  }
  if (bandScore > 9.0 || bandScore < 0.0) {
    return false;
  }
  if (module === 'listening' || module === 'reading') {
    if (bandScore === 0) {
      return typeof totalQuestions === 'number' && Number.isFinite(totalQuestions) && totalQuestions > 0;
    }
    return bandScore >= 0.5 && bandScore <= 9.0;
  }
  // Speaking, Writing, and Full Mock never emit Band 0.0 for valid evaluated attempts
  return bandScore >= 1.0 && bandScore <= 9.0;
}

/**
 * Validates a submission payload before writing to Firestore /users/{uid}/submissions.
 * Blocks unavailable, insufficient, partial transcript-only, null, NaN, and out-of-range scores.
 */
export function validateSubmissionForPersistence(params: {
  module: SubmissionModule;
  bandScore: number | null | undefined;
  totalQuestions?: number;
  metadata?: SubmissionPersistenceMetadata;
}): { valid: true; normalizedBandScore: number } | { valid: false; reason: string } {
  const { module, bandScore, totalQuestions, metadata } = params;

  if (!VALID_SUBMISSION_MODULES.has(module)) {
    return { valid: false, reason: 'invalid_module' };
  }
  if (
    typeof metadata?.assessmentStatus === 'string' &&
    NON_PERSISTABLE_ASSESSMENT_STATUSES.has(metadata.assessmentStatus)
  ) {
    return { valid: false, reason: `non_persistable_status:${metadata.assessmentStatus}` };
  }
  if (metadata?.isPartialAssessment === true) {
    return { valid: false, reason: 'partial_assessment_excluded' };
  }
  if (module === 'speaking' && metadata?.pronunciationObservable === false) {
    return { valid: false, reason: 'speaking_pronunciation_unassessed' };
  }
  if (!isValidPersistedIeltsBand(module, bandScore, totalQuestions)) {
    return { valid: false, reason: 'invalid_band_score' };
  }

  return {
    valid: true,
    normalizedBandScore: Math.round(bandScore * 2) / 2
  };
}

/**
 * Safely hydrates a single Firestore submission document into an ExamHistoryRecord.
 * Returns null for malformed, partial, unavailable, null, NaN, or out-of-range records
 * instead of fabricating Band 6.0 or Band 0.0.
 */
export function hydrateSubmissionDocToExamHistory(
  docId: string,
  rawData: Record<string, unknown> | null | undefined
): ExamHistoryRecord | null {
  if (!docId || !rawData || typeof rawData !== 'object') {
    return null;
  }

  const rawMod = typeof rawData.module === 'string' ? rawData.module : '';
  if (!VALID_SUBMISSION_MODULES.has(rawMod as SubmissionModule)) {
    return null;
  }
  const module = rawMod as SubmissionModule;

  const status = typeof rawData.assessmentStatus === 'string' ? rawData.assessmentStatus : undefined;
  const isPartial = rawData.isPartialAssessment === true;
  const pronunciationObservable =
    typeof rawData.pronunciationObservable === 'boolean' ? rawData.pronunciationObservable : undefined;
  const totalQuestions =
    typeof rawData.totalQuestions === 'number' && Number.isFinite(rawData.totalQuestions) && rawData.totalQuestions >= 0
      ? Math.floor(rawData.totalQuestions)
      : 0;
  const correctCount =
    typeof rawData.correctCount === 'number' && Number.isFinite(rawData.correctCount) && rawData.correctCount >= 0
      ? Math.floor(rawData.correctCount)
      : 0;

  const validation = validateSubmissionForPersistence({
    module,
    bandScore: rawData.bandScore as number | null | undefined,
    totalQuestions,
    metadata: {
      assessmentStatus: status,
      isPartialAssessment: isPartial,
      pronunciationObservable
    }
  });

  if (!validation.valid) {
    return null;
  }

  const score = validation.normalizedBandScore;
  const parsedTs =
    typeof rawData.createdAt === 'string' || typeof rawData.createdAt === 'number'
      ? new Date(rawData.createdAt).getTime()
      : Date.now();
  const timestamp = Number.isFinite(parsedTs) ? parsedTs : Date.now();

  const examType: ExamHistoryRecord['examType'] =
    module === 'listening'
      ? 'listening_only'
      : module === 'reading'
      ? 'reading_only'
      : module === 'writing'
      ? 'writing_only'
      : module === 'speaking'
      ? 'speaking_only'
      : 'full_mock';

  return {
    id: docId,
    timestamp,
    examType,
    // Single-skill submissions do NOT constitute a 4-skill Overall IELTS Band
    overallBand: module === 'full_mock' ? score : null,
    listeningBand: module === 'listening' ? score : undefined,
    readingBand: module === 'reading' ? score : undefined,
    writingBand: module === 'writing' ? score : undefined,
    speakingBand: module === 'speaking' ? score : undefined,
    wordCount: 0,
    submissionType: 'manual',
    correctCount,
    totalQuestions,
    completedSkills: {
      listening: module === 'listening' || module === 'full_mock',
      reading: module === 'reading' || module === 'full_mock',
      writing: module === 'writing' || module === 'full_mock',
      speaking: module === 'speaking' || module === 'full_mock'
    }
  };
}

class FirebaseSyncService {
  private currentUser: FirebaseUser | null = null;
  private unsubscribeMistakes: (() => void) | null = null;
  private unsubscribeStudyState: (() => void) | null = null;
  private listeners: Set<(user: FirebaseUser | null) => void> = new Set();
  private inFlightSyncs: Map<string, Promise<void>> = new Map();
  private lastSyncedProfileAt: Map<string, number> = new Map();
  private isHydratingSmartPractice = false;
  private smartPracticeDebounceTimer: number | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      // Handle OAuth redirect result if returning from explicit full-page redirect fallback
      withAuthTimeout(getRedirectResult(auth), 10000, 'Google sign-in')
        .then(async (result) => {
          if (result && result.user) {
            this.currentUser = result.user;
            await withAuthTimeout(this.syncUserProfile(result.user), AUTH_TIMEOUTS.profileSyncMs + AUTH_TIMEOUTS.bridgeMs, 'Profile sync').catch(() => {});
          }
        })
        .catch(() => {});

      // Listen for local store updates and push them to Firestore when signed in
      window.addEventListener('bandsprint_diagnostic_saved', (e: Event) => {
        const detail = (e as CustomEvent<DiagnosticResult>).detail;
        if (this.currentUser && detail) {
          this.saveStudyStateToFirestore(this.currentUser.uid, 'diagnostic', detail).catch(() => {});
        }
      });

      window.addEventListener('bandsprint_exam_setup_saved', (e: Event) => {
        const detail = (e as CustomEvent<ExamSetup>).detail;
        if (this.currentUser && detail) {
          this.saveStudyStateToFirestore(this.currentUser.uid, 'examSetup', detail).catch(() => {});
        }
      });

      window.addEventListener('bandsprint_spelling_progress_saved', (e: Event) => {
        const detail = (e as CustomEvent<SpellingProgressState>).detail;
        if (this.currentUser && detail) {
          this.saveStudyStateToFirestore(this.currentUser.uid, 'spellingProgress', detail).catch(() => {});
        }
      });

      window.addEventListener(DAILY_SPRINT_SAVED_EVENT, (e: Event) => {
        const detail = (e as CustomEvent<DailySprintProgressState>).detail;
        if (this.currentUser && detail) {
          this.saveStudyStateToFirestore(this.currentUser.uid, 'dailySprintProgress', detail).catch(() => {});
        }
      });

      // Streak state (XP/streak/freezes incl. milestone marker) syncs as
      // its own study-state kind. Debounced: vocab XP can save many
      // times a minute. Cloud-hydration writes carry fromCloud and are
      // never echoed back.
      let streakPushTimer: number | null = null;
      window.addEventListener('bandsprint_streak_updated', (e: Event) => {
        const detail = (e as CustomEvent<{ fromCloud?: boolean }>).detail;
        if (!this.currentUser || detail?.fromCloud) return;
        if (streakPushTimer !== null) window.clearTimeout(streakPushTimer);
        streakPushTimer = window.setTimeout(() => {
          streakPushTimer = null;
          if (this.currentUser) {
            this.saveStudyStateToFirestore(
              this.currentUser.uid,
              'streakState',
              getStreakState()
            ).catch(() => {});
          }
        }, 1000);
      });

      window.addEventListener(ADAPTIVE_PREFERENCES_SAVED_EVENT, (e: Event) => {
        const detail = (e as CustomEvent<AdaptivePreferencesState>).detail;
        if (this.currentUser && detail) {
          this.saveStudyStateToFirestore(this.currentUser.uid, 'adaptivePreferences', detail).catch(() => {});
        }
      });

      window.addEventListener(ADAPTIVE_DIFFICULTY_UPDATED_EVENT, () => {
        if (this.currentUser) {
          const prefs = loadAdaptivePreferences();
          this.saveStudyStateToFirestore(this.currentUser.uid, 'adaptivePreferences', prefs).catch(() => {});
        }
      });

      window.addEventListener(ACTIVE_LAB_DRAFTS_SAVED_EVENT, (e: Event) => {
        const detail = (e as CustomEvent<ActiveLabDraftsState>).detail;
        if (this.currentUser && detail) {
          this.saveStudyStateToFirestore(this.currentUser.uid, 'activeLabDrafts', detail).catch(() => {});
        }
      });

      window.addEventListener(ACHIEVEMENTS_SAVED_EVENT, (e: Event) => {
        const detail = (e as CustomEvent<AchievementsPersistenceState>).detail;
        if (this.currentUser && detail) {
          this.saveStudyStateToFirestore(this.currentUser.uid, 'achievements', detail).catch(() => {});
        }
      });

      window.addEventListener(VOCAB_PROGRESS_SAVED_EVENT, (e: Event) => {
        const detail = (e as CustomEvent<VocabProgressState>).detail;
        if (this.currentUser && detail) {
          this.saveStudyStateToFirestore(this.currentUser.uid, 'vocabProgress', detail).catch(() => {});
        }
      });

      window.addEventListener(MISTAKE_RESCUE_SAVED_EVENT, (e: Event) => {
        const detail = (e as CustomEvent<MistakeRescueState>).detail;
        if (this.currentUser && detail) {
          this.saveStudyStateToFirestore(this.currentUser.uid, 'mistakeRescue', detail).catch(() => {});
        }
      });

      const scheduleSmartPracticePush = () => {
        if (this.isHydratingSmartPractice || !this.currentUser) return;
        const uid = this.currentUser.uid;
        if (this.smartPracticeDebounceTimer !== null) {
          window.clearTimeout(this.smartPracticeDebounceTimer);
        }
        this.smartPracticeDebounceTimer = window.setTimeout(() => {
          this.smartPracticeDebounceTimer = null;
          if (!this.currentUser || this.currentUser.uid !== uid) return;
          const snapshot = loadSmartPracticeState();
          this.saveStudyStateToFirestore(uid, 'smartPracticeProgress', snapshot).catch(() => {});
        }, 1200);
      };

      window.addEventListener(SMART_PRACTICE_SAVED_EVENT, scheduleSmartPracticePush);
      window.addEventListener(PRACTICE_10_21_ATTEMPTS_EVENT, scheduleSmartPracticePush);
      window.addEventListener(PRACTICE_PAPER_DRAFTS_EVENT, scheduleSmartPracticePush);
      window.addEventListener(BYOB_ATTEMPTS_EVENT, scheduleSmartPracticePush);
      window.addEventListener(TYPE_WISE_STATS_EVENT, scheduleSmartPracticePush);
      window.addEventListener(SM2_UPDATED_EVENT, scheduleSmartPracticePush);

      window.addEventListener('bandsprint_mistake_upserted', (e: Event) => {
        const detail = (e as CustomEvent<MistakeItem>).detail;
        if (this.currentUser && detail?.id) {
          this.saveMistakeToFirestore(this.currentUser.uid, detail).catch(() => {});
        }
      });

      window.addEventListener('bandsprint_mistake_deleted', (e: Event) => {
        const detail = (e as CustomEvent<{ id?: string; deletedAt?: number }>).detail;
        if (this.currentUser && detail?.id) {
          this.deleteMistakeFromFirestore(
            this.currentUser.uid,
            detail.id,
            typeof detail.deletedAt === 'number' ? detail.deletedAt : undefined
          ).catch(() => {});
        }
      });

      window.addEventListener('bandsprint_mistakes_cleared', (e: Event) => {
        const detail = (e as CustomEvent<{ tombstones?: VaultTombstone[] }>).detail;
        if (this.currentUser && Array.isArray(detail?.tombstones)) {
          for (const t of detail.tombstones) {
            this.deleteMistakeFromFirestore(this.currentUser.uid, t.id, t.deletedAt).catch(
              () => {}
            );
          }
        }
      });

      onAuthStateChanged(auth, (user) => {
        const prevUid = this.currentUser?.uid || null;
        this.currentUser = user;
        this.listeners.forEach((cb) => cb(user));

        if (user) {
          if (prevUid && prevUid !== user.uid) {
            this.cleanupListeners();
          }
          void this.syncUserProfile(user).catch(() => {});
          this.listenToMistakeVault(user.uid);
          this.listenToStudyState(user.uid);
          this.hydrateSubmissionsHistory(user.uid).catch(() => {});
        } else {
          this.cleanupListeners();
        }
      });
    }
  }

  private cleanupListeners(): void {
    if (this.unsubscribeMistakes) {
      this.unsubscribeMistakes();
      this.unsubscribeMistakes = null;
    }
    if (this.unsubscribeStudyState) {
      this.unsubscribeStudyState();
      this.unsubscribeStudyState = null;
    }
  }

  public subscribeAuth(callback: (user: FirebaseUser | null) => void): () => void {
    this.listeners.add(callback);
    callback(this.currentUser);
    return () => this.listeners.delete(callback);
  }

  public getCurrentFirebaseUser(): FirebaseUser | null {
    return this.currentUser;
  }

  /**
   * Google Sign-In: prefers signInWithPopup on both desktop and mobile
   * so JS origin allowlisting works reliably (including inside Cloud Run / iframe previews).
   */
  public async signInWithGoogle(): Promise<FirebaseUser | null> {
    const result = await withAuthTimeout(signInWithPopup(auth, googleAuthProvider), AUTH_TIMEOUTS.googlePopupMs, 'Google sign-in');
    this.currentUser = result.user;
    // Popup succeeded = signed in. Firestore profile sync + server
    // session bridge run bounded in the background; a wedged
    // Firestore/bridge must never leave the button spinning after
    // the Google popup closes (observed: 2min spinner, signed out).
    void withAuthTimeout(this.syncUserProfile(result.user, true), AUTH_TIMEOUTS.profileSyncMs + AUTH_TIMEOUTS.bridgeMs, 'Profile sync').catch(() => {});
    return result.user;
  }

  /**
   * Google Sign-In with full-page redirect (explicit fallback when top-level browser blocks popups)
   */
  public async signInWithGoogleRedirect(): Promise<void> {
    await signInWithRedirect(auth, googleAuthProvider);
  }

  /**
   * Email & Password Registration via Firebase Auth
   */
  public async registerWithEmail(
    name: string,
    email: string,
    password: string,
    targetBand: number = 7.5,
    intendedFormat: 'Academic' | 'General Training' = 'Academic',
    targetCountry: string = 'United Kingdom / Canada / Australia',
    examDate?: string
  ): Promise<UserProfile> {
    const cleanEmail = email.trim().toLowerCase();
    const cred = await withAuthTimeout(createUserWithEmailAndPassword(auth, cleanEmail, password), AUTH_TIMEOUTS.firebaseMs, 'Registration');
    if (name.trim()) {
      await withAuthTimeout(updateProfile(cred.user, { displayName: name.trim() }), 8000, 'Profile update').catch(() => {});
    }

    const newProfile: UserProfile = {
      id: cred.user.uid,
      name: name.trim() || cred.user.displayName || 'IELTS Candidate',
      email: cleanEmail,
      createdAt: Date.now(),
      progress: {
        ...createDefaultProgress(targetBand, name.trim()),
        targetBand,
        intendedFormat,
        targetCountry,
        examDate: examDate || undefined
      }
    };

    saveUser(newProfile);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_USER_KEY, newProfile.id);
    }
    await withAuthTimeout(this.syncUserProfile(cred.user), AUTH_TIMEOUTS.profileSyncMs + AUTH_TIMEOUTS.bridgeMs, 'Profile sync').catch(() => {});
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('user_auth_updated', { detail: newProfile }));
    }
    return newProfile;
  }

  /**
   * Email & Password Sign-In via Firebase Auth
   */
  public async loginWithEmail(email: string, password: string): Promise<UserProfile> {
    const cleanEmail = email.trim().toLowerCase();
    const cred = await withAuthTimeout(signInWithEmailAndPassword(auth, cleanEmail, password), AUTH_TIMEOUTS.firebaseMs, 'Sign-in');
    await withAuthTimeout(this.syncUserProfile(cred.user), AUTH_TIMEOUTS.profileSyncMs + AUTH_TIMEOUTS.bridgeMs, 'Profile sync').catch(() => {});
    const synced = getCurrentUser();
    if (synced) {
      return synced;
    }
    const fallbackProfile: UserProfile = {
      id: cred.user.uid,
      name: cred.user.displayName || cleanEmail.split('@')[0],
      email: cleanEmail,
      createdAt: Date.now(),
      progress: createDefaultProgress(7.5, cred.user.displayName || 'Candidate')
    };
    saveUser(fallbackProfile);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_USER_KEY, fallbackProfile.id);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('user_auth_updated', { detail: fallbackProfile }));
    }
    return fallbackProfile;
  }

  /**
   * Password Reset Email via Firebase Auth
   */
  public async sendResetPasswordEmail(email: string): Promise<void> {
    // Real Firebase reset email. Continue URL returns the student to
    // BandSprint after setting the new password on Firebase's hosted
    // page, so App can prompt the one-time confirm that mints the
    // server session and retries the studio voice.
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    await withAuthTimeout(sendPasswordResetEmail(auth, email.trim().toLowerCase(), origin ? {
      url: `${origin}/?passwordReset=done`,
      handleCodeInApp: false
    } : undefined), AUTH_TIMEOUTS.firebaseMs, 'Password reset');
  }

  /**
   * Real cloud-sync check for the backup card: reads this account's
   * profile document from the server (not cache). Reports signed-out /
   * unreachable honestly instead of claiming a sync that never happened.
   */
  public async checkCloudSync(): Promise<{
    status: 'ok' | 'signed-out' | 'unreachable';
    detail: string;
  }> {
    const fbUser = this.currentUser;
    if (!fbUser) {
      return {
        status: 'signed-out',
        detail: 'Not signed in to cloud sync on this device; records are local only.'
      };
    }
    try {
      const snap = await getDocFromServer(doc(db, 'users', fbUser.uid));
      return snap.exists()
        ? { status: 'ok', detail: 'Cloud profile reachable for the signed-in account.' }
        : {
            status: 'unreachable',
            detail: 'Signed in, but no cloud profile was found yet; sync has not completed.'
          };
    } catch {
      return {
        status: 'unreachable',
        detail: 'Cloud sync could not be reached; local records remain on this device.'
      };
    }
  }

  /**
   * Erase this account's Firestore-synced study data (profile doc +
   * mistakes/submissions/chats/studyState subcollections) while still
   * signed in to Firebase — Firestore rules only allow the owner to
   * delete. Called before the server account deletion so a later
   * sign-in cannot rehydrate the old study history. Returns an honest
   * status: 'signed-out' means there was no Firebase identity on this
   * device to purge (e.g. Supabase-only sign-in), not a success claim.
   */
  public async deleteCloudUserData(): Promise<{ status: 'deleted' | 'signed-out' | 'failed'; detail: string }> {
    const fbUser = this.currentUser;
    if (!fbUser) {
      return { status: 'signed-out', detail: 'No Firebase cloud identity on this device; nothing to purge there.' };
    }
    try {
      for (const sub of ['mistakes', 'submissions', 'chats', 'studyState']) {
        const snap = await getDocs(
          query(collection(db, 'users', fbUser.uid, sub), where('userId', '==', fbUser.uid))
        );
        await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
      }
      await deleteDoc(doc(db, 'users', fbUser.uid));
      return { status: 'deleted', detail: 'Cloud-synced study data deleted from Firebase.' };
    } catch {
      return { status: 'failed', detail: 'Cloud-synced study data could not be deleted; it may reappear if you sign in again.' };
    }
  }

  /**
   * Sign out of both Firebase and Express server session
   */
  public async signOut(): Promise<void> {
    this.cleanupListeners();
    try {
      await fbSignOut(auth);
    } catch (error) {
      console.error('Firebase Sign-Out Error:', error);
    } finally {
      await logoutCandidate();
    }
  }

  /**
   * Sync user profile to Firestore, bridge Firebase ID token to Express server session,
   * and merge with local progress while preserving Firebase UID consistency.
   */
  public async syncUserProfile(fbUser: FirebaseUser, force: boolean = false): Promise<void> {
    const existingSync = this.inFlightSyncs.get(fbUser.uid);
    if (existingSync) {
      return existingSync;
    }

    const lastSynced = this.lastSyncedProfileAt.get(fbUser.uid) || 0;
    const localUser = getCurrentUser();
    if (
      !force &&
      localUser &&
      localUser.id === fbUser.uid &&
      localUser.id !== 'default_candidate' &&
      Date.now() - lastSynced < 15000
    ) {
      return;
    }

    const syncTask = this.performSyncUserProfile(fbUser).finally(() => {
      this.inFlightSyncs.delete(fbUser.uid);
      this.lastSyncedProfileAt.set(fbUser.uid, Date.now());
    });
    this.inFlightSyncs.set(fbUser.uid, syncTask);
    return syncTask;
  }

  private async performSyncUserProfile(fbUser: FirebaseUser): Promise<void> {
    const userDocRef = doc(db, 'users', fbUser.uid);
    const path = `users/${fbUser.uid}`;
    const allUsers = getAllUsers();
    const existingById = allUsers.find((u) => u.id === fbUser.uid) || null;
    const existingByEmail =
      !existingById && fbUser.email
        ? allUsers.find((u) => u.email && u.email.toLowerCase() === fbUser.email!.toLowerCase()) || null
        : null;
    const localUser = getCurrentUser();
    const localMatchesUser = Boolean(
      localUser &&
      localUser.id !== 'default_candidate' &&
      (localUser.id === fbUser.uid ||
        (fbUser.email && localUser.email && localUser.email.toLowerCase() === fbUser.email.toLowerCase()))
    );
    const baseUser = existingById || existingByEmail || (localMatchesUser ? localUser : null);
    const isAccountSwitch = Boolean(
      localUser &&
      localUser.id !== 'default_candidate' &&
      localUser.id !== fbUser.uid
    );
    const resolvedId = fbUser.uid;

    let remoteData: Record<string, any> | null = null;
    try {
      const existingDoc = await withAuthTimeout(getDoc(userDocRef), AUTH_TIMEOUTS.profileSyncMs, 'Profile load');
      remoteData = existingDoc.exists() ? existingDoc.data() : null;
    } catch {
      // Non-fatal: continue with local merge
    }

    const resolvedName = (
      fbUser.displayName ||
      remoteData?.displayName ||
      baseUser?.name ||
      (fbUser.email ? fbUser.email.split('@')[0].replace(/[._]/g, ' ') : 'IELTS Candidate')
    ).slice(0, 120);

    const resolvedTargetBand =
      typeof remoteData?.targetBand === 'number'
        ? Math.min(9.0, Math.max(0, remoteData.targetBand))
        : Math.min(9.0, Math.max(0, baseUser?.progress?.targetBand || 7.5));

    const resolvedStreak = Math.min(
      36500,
      Math.max(remoteData?.streakDays || 0, baseUser?.progress?.streakDays || 0)
    );

    const profileData = {
      uid: fbUser.uid,
      email: (fbUser.email || baseUser?.email || '').slice(0, 254),
      displayName: resolvedName,
      photoURL: (fbUser.photoURL || remoteData?.photoURL || '').slice(0, 1024),
      targetBand: resolvedTargetBand,
      testDate: String(baseUser?.progress?.examDate || remoteData?.testDate || '').slice(0, 32),
      streakDays: resolvedStreak,
      updatedAt: new Date().toISOString()
    };

    try {
      if (!remoteData) {
        await withAuthTimeout(setDoc(
          userDocRef,
          {
            ...profileData,
            createdAt: new Date().toISOString()
          },
          { merge: true }
        ), AUTH_TIMEOUTS.profileSyncMs, 'Profile save');
      } else {
        await withAuthTimeout(setDoc(userDocRef, profileData, { merge: true }), AUTH_TIMEOUTS.profileSyncMs, 'Profile save');
      }
    } catch (error) {
      console.warn('[FirebaseSyncService] Firestore profile write warning:', path, error);
    }

    // Bridge verified Firebase ID token to Express server session so /api/auth/me and billing endpoints work seamlessly
    try {
      const idToken = await withAuthTimeout(fbUser.getIdToken(), 8000, 'Session token');
      if (idToken) {
        await bridgeFirebaseSessionWithServer(idToken, {
          name: profileData.displayName,
          targetBand: profileData.targetBand,
          intendedFormat: baseUser?.progress?.intendedFormat || 'Academic',
          targetCountry: baseUser?.progress?.targetCountry || 'United Kingdom / Canada / Australia'
        });
      }
    } catch {
      // Static hosting without Express backend — safely ignored
    }

    if (this.currentUser && this.currentUser.uid !== fbUser.uid) {
      return;
    }

    const baseProgress = baseUser?.progress || createDefaultProgress(resolvedTargetBand, resolvedName);
    const mergedProfile: UserProfile = {
      id: resolvedId,
      name: profileData.displayName,
      email: profileData.email,
      createdAt: baseUser?.createdAt || Date.now(),
      progress: {
        ...baseProgress,
        targetBand: profileData.targetBand,
        streakDays: Math.max(profileData.streakDays || 0, baseProgress.streakDays || 0),
        examDate: profileData.testDate || baseProgress.examDate,
        examHistory: baseProgress.examHistory || []
      }
    };

    if (isAccountSwitch && typeof localStorage !== 'undefined') {
      // D-1: stash the previous student's ownerless drafts/history/
      // badges/streak/vocab under their id so this account neither sees
      // nor cloud-syncs them; restored if that account returns.
      try {
        clearOwnerlessStudentContext(undefined, localUser?.id);
      } catch (err) {
        console.warn('[FirebaseSync] Failed clearing previous candidate storage:', err);
      }
    }

    saveUser(mergedProfile);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_USER_KEY, mergedProfile.id);
      restoreOwnerScopedStudentData([
        mergedProfile.id,
        existingByEmail?.id,
        localMatchesUser ? localUser?.id : null
      ]);
      localStorage.removeItem('ielts_auth_session');
    }
    checkAndUpdateStreak(mergedProfile);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('user_auth_updated', { detail: mergedProfile }));
    }
  }

  /**
   * Real-time cross-device sync for Diagnostic Result, Exam Setup, and Spelling Mastery
   */
  public listenToStudyState(userId: string): void {
    if (this.unsubscribeStudyState) {
      this.unsubscribeStudyState();
    }

    const studyStateCol = collection(db, 'users', userId, 'studyState');
    const q = query(studyStateCol, where('userId', '==', userId));
    const path = `users/${userId}/studyState`;

    this.unsubscribeStudyState = onSnapshot(
      q,
      (snapshot) => {
        if (this.currentUser?.uid !== userId || getCurrentUser()?.id !== userId) {
          return;
        }
        const remoteKinds = new Set<string>();

        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          const kind = data?.kind as StudyStateKind | undefined;
          const payload = data?.payload;
          if (!kind || !payload || typeof payload !== 'object') return;
          remoteKinds.add(kind);

          if (kind === 'diagnostic') {
            const localDiag = loadDiagnosticResult();
            const remoteCreated = typeof payload.createdAt === 'number' ? payload.createdAt : 0;
            if (!localDiag || remoteCreated >= (localDiag.createdAt || 0)) {
              saveDiagnosticResult(payload as DiagnosticResult, { skipCloud: true });
            } else {
              // Local diagnostic is newer — push up
              this.saveStudyStateToFirestore(userId, 'diagnostic', localDiag).catch(() => {});
            }
          } else if (kind === 'examSetup') {
            const localSetup = loadExamSetup();
            const remoteUpdatedAt =
              typeof payload.updatedAt === 'number' ? payload.updatedAt : 0;
            if (remoteUpdatedAt >= (localSetup.updatedAt ?? 0)) {
              saveExamSetup(payload as ExamSetup, { skipCloud: true });
            } else {
              this.saveStudyStateToFirestore(userId, 'examSetup', localSetup).catch(() => {});
            }
          } else if (kind === 'spellingProgress') {
            const mergedSp = mergeSpellingProgress(loadSpellingProgress(), payload);
            saveSpellingProgress(mergedSp, { skipCloud: true });
            this.pushMergedIfCloudStale(userId, 'spellingProgress', mergedSp, payload);
          } else if (kind === 'dailySprintProgress') {
            const localSprint = loadDailySprintProgress();
            const mergedSprint = mergeDailySprintProgress(localSprint, payload);
            saveDailySprintProgress(mergedSprint, { skipCloud: true });
            this.pushMergedIfCloudStale(userId, 'dailySprintProgress', mergedSprint, payload);
          } else if (kind === 'adaptivePreferences') {
            const localPrefs = loadAdaptivePreferences();
            const remotePrefs = sanitizeAdaptivePreferences(payload);
            if (remotePrefs.updatedAt >= localPrefs.updatedAt) {
              saveAdaptivePreferences(remotePrefs, { skipCloud: true });
            } else {
              this.saveStudyStateToFirestore(userId, 'adaptivePreferences', localPrefs).catch(() => {});
            }
          } else if (kind === 'activeLabDrafts') {
            const localDrafts = loadActiveLabDrafts();
            const mergedDrafts = mergeActiveLabDrafts(localDrafts, payload);
            saveActiveLabDrafts(mergedDrafts, { skipCloud: true });
            this.pushMergedIfCloudStale(userId, 'activeLabDrafts', mergedDrafts, payload);
          } else if (kind === 'achievements') {
            const localAch = loadAchievementsState();
            const mergedAch = mergeAchievementsState(localAch, payload);
            saveAchievementsState(mergedAch, { skipCloud: true });
            this.pushMergedIfCloudStale(userId, 'achievements', mergedAch, payload);
          } else if (kind === 'vocabProgress') {
            const localVp = loadVocabProgress();
            const mergedVp = mergeVocabProgress(localVp, payload);
            saveVocabProgress(mergedVp, { skipCloud: true });
            this.pushMergedIfCloudStale(userId, 'vocabProgress', mergedVp, payload);
          } else if (kind === 'mistakeRescue') {
            const localMr = loadMistakeRescueState();
            const mergedMr = mergeMistakeRescueState(localMr, payload);
            saveMistakeRescueState(mergedMr, { skipCloud: true });
            this.pushMergedIfCloudStale(userId, 'mistakeRescue', mergedMr, payload);
          } else if (kind === 'streakState') {
            const mergedStreak = mergeStreakStates(
              { ...getStreakState(), battleBest: loadBattleBestRecord() },
              payload
            );
            applyMergedStreakState(mergedStreak);
            applyBattleBestRecord(mergedStreak.battleBest);
            this.pushMergedIfCloudStale(userId, 'streakState', mergedStreak, payload);
          } else if (kind === 'smartPracticeProgress') {
            const localSmart = loadSmartPracticeState();
            const mergedSmart = mergeSmartPracticeState(localSmart, payload);
            this.isHydratingSmartPractice = true;
            try {
              saveSmartPracticeState(mergedSmart, { skipCloud: true });
            } finally {
              this.isHydratingSmartPractice = false;
            }
            this.pushMergedIfCloudStale(userId, 'smartPracticeProgress', mergedSmart, payload);
          }
        });

        // Push local-only study states to Firestore once server snapshot has arrived
        if (!snapshot.metadata.fromCache) {
          if (!remoteKinds.has('diagnostic')) {
            const localDiag = loadDiagnosticResult();
            if (localDiag) {
              this.saveStudyStateToFirestore(userId, 'diagnostic', localDiag).catch(() => {});
            }
          }
          if (!remoteKinds.has('examSetup')) {
            const localSetup = loadExamSetup();
            this.saveStudyStateToFirestore(userId, 'examSetup', localSetup).catch(() => {});
          }
          if (!remoteKinds.has('spellingProgress')) {
            const localSp = loadSpellingProgress();
            if (localSp.attemptedCount > 0 || localSp.masteredWords.length > 0) {
              this.saveStudyStateToFirestore(userId, 'spellingProgress', localSp).catch(() => {});
            }
          }
          if (!remoteKinds.has('dailySprintProgress')) {
            const localSprint = loadDailySprintProgress();
            const hasLocalSprintActivity =
              localSprint.pomodoroBlocksCompleted > 0 ||
              localSprint.masteredVocabIds.length > 0 ||
              localSprint.masteredIdiomIds.length > 0 ||
              localSprint.masteredPhraseIds.length > 0 ||
              localSprint.masteredSpellingIds.length > 0 ||
              localSprint.masteredGrammarIds.length > 0 ||
              localSprint.reviewQueueIds.length > 0 ||
              localSprint.lastExamSummary !== null;
            if (hasLocalSprintActivity) {
              this.saveStudyStateToFirestore(userId, 'dailySprintProgress', localSprint).catch(() => {});
            }
          }
          if (!remoteKinds.has('adaptivePreferences')) {
            const localPrefs = loadAdaptivePreferences();
            this.saveStudyStateToFirestore(userId, 'adaptivePreferences', localPrefs).catch(() => {});
          }
          if (!remoteKinds.has('activeLabDrafts')) {
            const localDrafts = loadActiveLabDrafts();
            if (
              localDrafts.writingTask1Draft ||
              localDrafts.writingTask2Draft ||
              localDrafts.readingPassageId ||
              (localDrafts.draftUpdatedAt &&
                Object.keys(localDrafts.draftUpdatedAt).length > 0)
            ) {
              this.saveStudyStateToFirestore(userId, 'activeLabDrafts', localDrafts).catch(() => {});
            }
          }
          if (!remoteKinds.has('achievements')) {
            const localAch = loadAchievementsState();
            if (
              Object.keys(localAch.unlockedAtById).length > 0 ||
              localAch.pinnedBadgeIds.length > 0
            ) {
              this.saveStudyStateToFirestore(userId, 'achievements', localAch).catch(() => {});
            }
          }
          if (!remoteKinds.has('vocabProgress')) {
            const localVp = loadVocabProgress();
            if (
              localVp.masteredVocabIds.length > 0 ||
              localVp.c1MasteredIds.length > 0 ||
              localVp.savedVocabIds.length > 0
            ) {
              this.saveStudyStateToFirestore(userId, 'vocabProgress', localVp).catch(() => {});
            }
          }
          if (!remoteKinds.has('mistakeRescue')) {
            const localMr = loadMistakeRescueState();
            if (
              Object.keys(localMr.intervalDaysByKey).length > 0 ||
              localMr.graduatedKeys.length > 0
            ) {
              this.saveStudyStateToFirestore(userId, 'mistakeRescue', localMr).catch(() => {});
            }
          }
          if (!remoteKinds.has('streakState')) {
            const localStreak = getStreakState();
            if (
              localStreak.totalXp > 0 ||
              localStreak.currentStreak > 0 ||
              (localStreak.streakFreezesAvailable || 0) > 0 ||
              (localStreak.lastFreezeMilestoneGranted || 0) > 0 ||
              Object.keys(loadBattleBestRecord()).length > 0
            ) {
              this.saveStudyStateToFirestore(userId, 'streakState', localStreak).catch(() => {});
            }
          }
          if (!remoteKinds.has('smartPracticeProgress')) {
            const localSmart = loadSmartPracticeState();
            if (
              localSmart.practiceAttempts.length > 0 ||
              localSmart.byobAttempts.length > 0 ||
              Object.keys(localSmart.typeWiseStats).length > 0 ||
              Object.keys(localSmart.sm2Records).length > 0 ||
              Object.keys(localSmart.paperDrafts).length > 0 ||
              Object.keys(localSmart.paperDraftTombstones ?? {}).length > 0 ||
              localSmart.lastSelection !== null
            ) {
              this.saveStudyStateToFirestore(userId, 'smartPracticeProgress', localSmart).catch(() => {});
            }
          }
        }

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('bandsprint_cloud_sync_updated'));
        }
      },
      (error) => {
        const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
        if (msg.includes('client is offline') || msg.includes('unavailable') || msg.includes('cancelled')) {
          return;
        }
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
  }

  /**
   * Anti-entropy: after merging a cloud snapshot into local state, if
   * the merge holds records the cloud copy lacks (e.g. another device
   * overwrote it while stale, or this device was offline), push the
   * merged state back. updatedAt-only differences never trigger a push,
   * and the transactional merge makes this converge instead of looping.
   */
  private pushMergedIfCloudStale(
    userId: string,
    kind: StudyStateKind,
    mergedState: Parameters<FirebaseSyncService['saveStudyStateToFirestore']>[2],
    remotePayload: Record<string, unknown>
  ): void {
    try {
      const mergedPayload = this.buildStudyStatePayload(kind, mergedState);
      const strip = (payload: Record<string, unknown>) => {
        const { updatedAt: _ignored, ...rest } = payload;
        return rest;
      };
      if (!payloadsEqual(strip(mergedPayload), strip(remotePayload))) {
        this.saveStudyStateToFirestore(userId, kind, mergedState).catch(() => {});
      }
    } catch {
      // Anti-entropy is best-effort; the next local save re-pushes.
    }
  }

  /** Firestore payload shape for one study-state kind. */
  private buildStudyStatePayload(
    kind: StudyStateKind,
    rawPayload: Parameters<FirebaseSyncService['saveStudyStateToFirestore']>[2]
  ): Record<string, unknown> {
    let payload: Record<string, unknown>;
    if (kind === 'examSetup') {
      const s = rawPayload as ExamSetup;
      payload = {
        targetBand: Math.min(9, Math.max(4, Number(s.targetBand) || 7.0)),
        examDate: s.examDate ? String(s.examDate).slice(0, 32) : null,
        examMode: s.examMode === 'General Training' ? 'General Training' : 'Academic',
        mockSetId: String(s.mockSetId || 'practice-16').slice(0, 64),
        scope: ['full', 'listening', 'reading', 'writing', 'speaking'].includes(s.scope)
          ? s.scope
          : 'full',
        updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : 0
      };
    } else if (kind === 'diagnostic') {
      const d = rawPayload as DiagnosticResult;
      payload = {
        id: String(d.id || `diag_${Date.now()}`).slice(0, 128),
        createdAt: typeof d.createdAt === 'number' ? d.createdAt : Date.now(),
        targetBand: Math.min(9, Math.max(4, Number(d.targetBand) || 7.5)),
        examDate: String(d.examDate || '').slice(0, 32),
        dailyMinutes: Math.min(600, Math.max(5, Number(d.dailyMinutes) || 45)),
        examType: d.examType === 'General Training' ? 'General Training' : 'Academic',
        scores: d.scores,
        correct: d.correct,
        weakest: d.weakest,
        writingWords: Math.min(5000, Math.max(0, Number(d.writingWords) || 0)),
        speakingRecorded: Boolean(d.speakingRecorded),
        // Provenance must survive sync: untouched speaking sliders are
        // not a self-rated baseline on any device.
        speakingSelfRated: d.speakingSelfRated !== false,
        speakingRatingsTouched: Array.isArray(d.speakingRatingsTouched)
          ? d.speakingRatingsTouched.slice(0, 4)
          : [],
        elapsedSeconds: Math.min(86400, Math.max(0, Number(d.elapsedSeconds) || 0)),
        attemptedCount: Math.min(1000, Math.max(0, Number(d.attemptedCount) || 0))
      };
    } else if (kind === 'dailySprintProgress') {
      const ds = sanitizeDailySprintProgress(rawPayload);
      payload = {
        dateKey: ds.dateKey,
        quotaTier: ds.quotaTier,
        pomodoroBlocksCompleted: ds.pomodoroBlocksCompleted,
        pomodoroFocusMinutesLogged: ds.pomodoroFocusMinutesLogged,
        masteredVocabIds: ds.masteredVocabIds,
        masteredTodayIds: ds.masteredTodayIds,
        masteredTodayDateKey: ds.masteredTodayDateKey,
        masteredIdiomIds: ds.masteredIdiomIds,
        masteredPhraseIds: ds.masteredPhraseIds,
        masteredSpellingIds: ds.masteredSpellingIds,
        masteredGrammarIds: ds.masteredGrammarIds,
        masteredSynonymIds: ds.masteredSynonymIds,
        synonymDailyCount: ds.synonymDailyCount,
        synonymDailyCountUpdatedAt: ds.synonymDailyCountUpdatedAt,
        synonymRotationAnchorDateKey: ds.synonymRotationAnchorDateKey,
        synonymRotationAnchorOffset: ds.synonymRotationAnchorOffset,
        synonymRotationAnchorCycle: ds.synonymRotationAnchorCycle,
        synonymRotationLegacyCycle: ds.synonymRotationLegacyCycle,
        masteredSentenceStructureIds: ds.masteredSentenceStructureIds,
        sentenceStructureDailyCount: ds.sentenceStructureDailyCount,
        sentenceStructureDailyCountUpdatedAt: ds.sentenceStructureDailyCountUpdatedAt,
        sentenceStructureRotationAnchorDateKey: ds.sentenceStructureRotationAnchorDateKey,
        sentenceStructureRotationAnchorOffset: ds.sentenceStructureRotationAnchorOffset,
        sentenceStructureRotationAnchorCycle: ds.sentenceStructureRotationAnchorCycle,
        sentenceStructureRotationLegacyCycle: ds.sentenceStructureRotationLegacyCycle,
        reviewQueueIds: ds.reviewQueueIds,
        reviewSchedule: ds.reviewSchedule,
        lastExamSummary: ds.lastExamSummary,
        pomodoroSessions: ds.pomodoroSessions ?? []
      };
    } else if (kind === 'adaptivePreferences') {
      const ap = sanitizeAdaptivePreferences(rawPayload);
      payload = {
        difficultyPreference: ap.difficultyPreference,
        reminderEnabled: ap.reminderEnabled,
        reminderTime: ap.reminderTime,
        listeningAccent: ap.listeningAccent,
        strictExamListening: ap.strictExamListening,
        updatedAt: ap.updatedAt
      };
    } else if (kind === 'activeLabDrafts') {
      const ld = sanitizeActiveLabDrafts(rawPayload);
      payload = {
        activeModule: ld.activeModule,
        writingTask1PromptId: ld.writingTask1PromptId,
        writingTask1Prompt: ld.writingTask1Prompt,
        writingTask1PromptVerified: ld.writingTask1PromptVerified,
        writingTask1Draft: ld.writingTask1Draft,
        writingTask2PromptId: ld.writingTask2PromptId,
        writingTask2Prompt: ld.writingTask2Prompt,
        writingTask2PromptVerified: ld.writingTask2PromptVerified,
        writingTask2Draft: ld.writingTask2Draft,
        readingPassageId: ld.readingPassageId,
        listeningSection: ld.listeningSection,
        ...(ld.draftUpdatedAt ? { draftUpdatedAt: ld.draftUpdatedAt } : {}),
        updatedAt: ld.updatedAt
      };
    } else if (kind === 'achievements') {
      const ach = sanitizeAchievementsState(rawPayload);
      payload = {
        unlockedAtById: ach.unlockedAtById,
        pinnedBadgeIds: ach.pinnedBadgeIds,
        updatedAt: ach.updatedAt
      };
    } else if (kind === 'vocabProgress') {
      const vp = sanitizeVocabProgress(rawPayload);
      payload = {
        masteredVocabIds: vp.masteredVocabIds,
        savedVocabIds: vp.savedVocabIds,
        c1MasteredIds: vp.c1MasteredIds,
        masteredAtById: vp.masteredAtById,
        updatedAt: vp.updatedAt
      };
    } else if (kind === 'mistakeRescue') {
      const mr = sanitizeMistakeRescueState(rawPayload);
      payload = {
        intervalDaysByKey: mr.intervalDaysByKey,
        nextDueAtByKey: mr.nextDueAtByKey,
        graduatedKeys: mr.graduatedKeys,
        rescuedTodayCount: mr.rescuedTodayCount,
        lastSessionDate: mr.lastSessionDate,
        updatedAt: mr.updatedAt
      };
    } else if (kind === 'streakState') {
      const st = sanitizeStreakState(rawPayload);
      payload = {
        totalXp: st.totalXp,
        currentStreak: st.currentStreak,
        longestStreak: st.longestStreak,
        lastActiveDate: st.lastActiveDate,
        xpByDate: st.xpByDate,
        minutesByDate: st.minutesByDate,
        completedMissionsByDate: st.completedMissionsByDate,
        awarded: st.awarded,
        streakFreezesAvailable: st.streakFreezesAvailable ?? 0,
        lastFreezeEarnedWeekKey: st.lastFreezeEarnedWeekKey ?? null,
        lastFreezeMilestoneGranted: st.lastFreezeMilestoneGranted ?? 0,
        brokenStreakToRescue: st.brokenStreakToRescue ?? 0,
        brokenStreakDate: st.brokenStreakDate ?? null,
        updatedAt: st.updatedAt ?? 0,
        // Battle bests live in the battle UI's own key; bridge them
        // onto this payload (max per pool) so they sync cross-device.
        battleBest: mergeBattleBestRecords(st.battleBest, loadBattleBestRecord())
      };
    } else if (kind === 'smartPracticeProgress') {
      const sp = sanitizeSmartPracticeState(rawPayload);
      payload = {
        practiceAttempts: sp.practiceAttempts,
        byobAttempts: sp.byobAttempts,
        typeWiseStats: sp.typeWiseStats,
        sm2Records: sp.sm2Records,
        paperDrafts: sp.paperDrafts,
        ...(sp.paperDraftTombstones
          ? { paperDraftTombstones: sp.paperDraftTombstones }
          : {}),
        lastSelection: sp.lastSelection,
        updatedAt: sp.updatedAt
      };
    } else {
      const sp = sanitizeSpellingProgress(rawPayload);
      payload = {
        correctCount: sp.correctCount,
        attemptedCount: sp.attemptedCount,
        masteredWords: sp.masteredWords,
        wrongWords: sp.wrongWords,
        updatedAt: sp.updatedAt ?? 0
      };
    }

    return payload;
  }

  /**
   * Persist one study-state kind with per-record merge, never whole-store
   * last-writer-wins: a transaction reads the current cloud payload,
   * merges this device's payload into it record-by-record
   * (studyStateMerge), and writes the merged result with a bumped
   * revision. Two devices saving concurrently therefore union their
   * records instead of the later save deleting the earlier one's.
   * Offline, transactions cannot run, so the write falls back to the
   * queued setDoc and snapshot anti-entropy repairs the cloud copy on
   * reconnect (pushMergedIfCloudStale).
   */
  public async saveStudyStateToFirestore(
    userId: string,
    kind: StudyStateKind,
    rawPayload:
      | DiagnosticResult
      | ExamSetup
      | SpellingProgressState
      | DailySprintProgressState
      | AdaptivePreferencesState
      | ActiveLabDraftsState
      | AchievementsPersistenceState
      | VocabProgressState
      | MistakeRescueState
      | SmartPracticeSyncState
      | StreakState
  ): Promise<void> {
    const docRef = doc(db, 'users', userId, 'studyState', kind);
    const path = `users/${userId}/studyState/${kind}`;
    const payload = this.buildStudyStatePayload(kind, rawPayload);

    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(docRef);
        const existing = snap.exists() ? snap.data() : null;
        const existingPayload =
          existing && typeof existing.payload === 'object' && existing.payload !== null
            ? (existing.payload as Record<string, unknown>)
            : null;
        const merged = mergeStudyStatePayload(kind, payload, existingPayload);
        if (existingPayload && payloadsEqual(merged, existingPayload)) {
          return; // Nothing new: no write, no revision churn.
        }
        const revision =
          existing && typeof existing.revision === 'number' && Number.isFinite(existing.revision)
            ? Math.floor(existing.revision) + 1
            : 1;
        tx.set(
          docRef,
          {
            id: kind,
            userId,
            kind,
            payload: merged,
            revision,
            updatedAt: new Date().toISOString()
          },
          { merge: true }
        );
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      if (msg.includes('client is offline') || msg.includes('unavailable') || msg.includes('cancelled')) {
        // Offline fallback: queue the write as before; anti-entropy on
        // the next snapshot merges back anything this overwrote.
        try {
          await setDoc(
            docRef,
            { id: kind, userId, kind, payload, updatedAt: new Date().toISOString() },
            { merge: true }
          );
        } catch {
          // Still offline — local state remains the source of truth.
        }
        return;
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  /**
   * Hydrate historical test submissions into user.progress.examHistory on sign-in
   */
  public async hydrateSubmissionsHistory(userId: string): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }
    const colRef = collection(db, 'users', userId, 'submissions');
    const q = query(colRef, where('userId', '==', userId));
    const path = `users/${userId}/submissions`;

    try {
      const snap = await getDocs(q);
      if (snap.empty) return;
      if (this.currentUser?.uid !== userId) return;

      const user = getCurrentUser();
      if (!user || user.id === 'default_candidate' || user.id !== userId) return;

      const existingHistory = user.progress.examHistory || [];
      const existingIds = new Set(existingHistory.map((h) => h.id));
      const merged: ExamHistoryRecord[] = [...existingHistory];

      snap.forEach((docSnap) => {
        if (existingIds.has(docSnap.id)) return;
        const hydrated = hydrateSubmissionDocToExamHistory(
          docSnap.id,
          docSnap.data() as Record<string, unknown>
        );
        if (!hydrated) {
          // Safely skip invalid, incomplete, or malformed historical docs without mutating history
          return;
        }
        merged.push(hydrated);
      });

      if (merged.length !== existingHistory.length) {
        merged.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        const updatedUser: UserProfile = {
          ...user,
          progress: {
            ...user.progress,
            examHistory: merged
          }
        };
        saveUser(updatedUser);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('user_auth_updated', { detail: updatedUser }));
        }
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      if (msg.includes('client is offline') || msg.includes('unavailable')) {
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }

  /**
   * Real-time sync for Mistake Vault (using secure owner-filtered query)
   */
  public listenToMistakeVault(userId: string): void {
    if (this.unsubscribeMistakes) {
      this.unsubscribeMistakes();
    }

    const mistakesColRef = collection(db, 'users', userId, 'mistakes');
    const q = query(mistakesColRef, where('userId', '==', userId));
    const path = `users/${userId}/mistakes`;

    this.unsubscribeMistakes = onSnapshot(
      q,
      (snapshot) => {
        if (this.currentUser?.uid !== userId || getCurrentUser()?.id !== userId) {
          return;
        }
        const remoteMistakes: MistakeItem[] = [];
        const remoteTombstones: VaultTombstone[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          // Deletion tombstone docs (scrubbed content + deletedAt):
          // they kill stale copies instead of being read as items.
          // A doc edited after its deletedAt is a genuine re-add.
          const deletedAt =
            typeof data.deletedAt === 'number' && Number.isFinite(data.deletedAt)
              ? data.deletedAt
              : 0;
          const docUpdatedMs =
            typeof data.updatedAt === 'string' ? Date.parse(data.updatedAt) : NaN;
          if (deletedAt > 0 && !(Number.isFinite(docUpdatedMs) && docUpdatedMs > deletedAt)) {
            remoteTombstones.push({
              id: docSnap.id,
              deletedAt,
              dedupeKey:
                typeof data.dedupeKey === 'string' && data.dedupeKey
                  ? data.dedupeKey
                  : undefined
            });
            return;
          }
          const createdMs = data.createdAt ? new Date(data.createdAt).getTime() : Date.now();
          remoteMistakes.push({
            id: docSnap.id,
            timestamp: Number.isFinite(createdMs) ? createdMs : Date.now(),
            module: data.module || 'vocab',
            questionType: data.questionType || undefined,
            title: data.item || data.title || 'IELTS Question',
            prompt: typeof data.prompt === 'string' && data.prompt ? data.prompt : undefined,
            userAnswer: data.userAnswer || '—',
            correctAnswer: data.correctAnswer || 'Correct answer required',
            explanation: data.notes || data.explanation || '',
            trapExplanationEn: data.trapExplanationEn || undefined,
            trapExplanationBn: data.trapExplanationBn || undefined,
            sourceContext: data.sourceContext || undefined,
            mastered: Boolean(data.mastered),
            repetition: typeof data.repetition === 'number' ? data.repetition : 0,
            intervalDays: typeof data.intervalDays === 'number' ? data.intervalDays : 0,
            easeFactor: typeof data.easeFactor === 'number' ? data.easeFactor : 2.5,
            nextReviewAt: typeof data.nextReviewAt === 'number' ? data.nextReviewAt : Date.now(),
            lastReviewedAt: typeof data.lastReviewedAt === 'number' ? data.lastReviewedAt : undefined,
            updatedAt: (() => {
              const parsed =
                typeof data.updatedAt === 'string' ? Date.parse(data.updatedAt) : NaN;
              return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
            })()
          });
        });

        // Per-record merge by id + normalized dedupe key, newest wins:
        // a stale cloud snapshot cannot revert a newer local edit
        // (mastered toggle, SM-2 review) or drop unseen local records.
        const allLocal = getMistakes();
        const local = allLocal.filter((m) => !m.isSample);
        const samples = allLocal.filter((m) => m.isSample);
        // Tombstones union across devices and persist locally, so an
        // offline delete here kills the cloud copy on reconnect and
        // a delete elsewhere kills this device's stale copy now.
        const tombstones = recordVaultTombstones(remoteTombstones);
        const merged = mergeMistakeItems(local, remoteMistakes, tombstones);
        const remoteById = new Map(remoteMistakes.map((m) => [m.id, m]));
        for (const item of merged) {
          const remote = remoteById.get(item.id);
          if (!remote || mistakeRecordTimestamp(item) > mistakeRecordTimestamp(remote)) {
            this.saveMistakeToFirestore(userId, item).catch(() => {});
          }
        }
        // Push tombstones the cloud lacks (offline deletes) and scrub
        // live cloud docs a tombstone has already killed (stale
        // re-uploads). Converges: the next snapshot carries the
        // tombstone doc, so nothing re-pushes.
        const remoteTombstoneById = new Map(remoteTombstones.map((t) => [t.id, t]));
        const mergedIds = new Set(merged.map((m) => m.id));
        for (const t of tombstones) {
          const remoteT = remoteTombstoneById.get(t.id);
          const killedLiveDoc = remoteById.has(t.id) && !mergedIds.has(t.id);
          if (!remoteT || remoteT.deletedAt < t.deletedAt || killedLiveDoc) {
            this.deleteMistakeFromFirestore(userId, t.id, t.deletedAt).catch(() => {});
          }
        }
        if (merged.length > 0 || samples.length > 0 || local.length > 0) {
          saveMistakes([...samples, ...merged]);
        }
      },
      (error) => {
        const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
        if (msg.includes('client is offline') || msg.includes('unavailable') || msg.includes('cancelled')) {
          return;
        }
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
  }

  /**
   * Save a single mistake item to Firestore with blueprint-enforced field bounds
   */
  public async saveMistakeToFirestore(userId: string, mistake: MistakeItem): Promise<void> {
    // A tombstoned record must never re-upload as live content; push
    // the tombstone instead. A record edited after the deletion is a
    // genuine re-add and uploads normally (clearing the tombstone
    // fields below).
    const tombstone = getVaultTombstones().find((t) => t.id === mistake.id);
    if (tombstone && mistakeRecordTimestamp(mistake) <= tombstone.deletedAt) {
      await this.deleteMistakeFromFirestore(userId, mistake.id, tombstone.deletedAt);
      return;
    }
    const safeId = mistake.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    const docRef = doc(db, 'users', userId, 'mistakes', safeId);
    const path = `users/${userId}/mistakes/${safeId}`;
    const nowIso = new Date().toISOString();
    const allowedModules = ['listening', 'reading', 'writing', 'speaking', 'vocab'] as const;
    const normalizedModule = allowedModules.includes(mistake.module as any)
      ? mistake.module
      : 'vocab';

    const baseFields = {
      id: safeId,
      userId,
      module: normalizedModule,
      item: (mistake.title || 'IELTS Question').slice(0, 2000),
      category: String(mistake.module || 'vocab').slice(0, 120),
      questionType: (mistake.questionType || '').slice(0, 120),
      userAnswer: (mistake.userAnswer || '—').slice(0, 2000),
      correctAnswer: (mistake.correctAnswer || '').slice(0, 2000),
      notes: (mistake.explanation || '').slice(0, 5000),
      prompt: (mistake.prompt || '').slice(0, 3000),
      trapExplanationEn: (mistake.trapExplanationEn || '').slice(0, 3000),
      trapExplanationBn: (mistake.trapExplanationBn || '').slice(0, 3000),
      sourceContext: (mistake.sourceContext || '').slice(0, 2000),
      mastered: Boolean(mistake.mastered),
      repetition: Math.min(1000, Math.max(0, mistake.repetition ?? 0)),
      intervalDays: Math.min(3650, Math.max(0, mistake.intervalDays ?? 0)),
      easeFactor: Math.min(5.0, Math.max(1.0, mistake.easeFactor ?? 2.5)),
      nextReviewAt: mistake.nextReviewAt ?? Date.now(),
      lastReviewedAt: mistake.lastReviewedAt ?? Date.now(),
      // The record's own mutation stamp, not the push time, so conflict
      // resolution compares edits rather than sync attempts.
      updatedAt: mistake.updatedAt ? new Date(mistake.updatedAt).toISOString() : nowIso,
      // Clear any prior tombstone markers on a genuine re-add.
      deletedAt: deleteField(),
      dedupeKey: deleteField()
    };

    try {
      await setDoc(docRef, baseFields, { merge: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      if (msg.includes('client is offline') || msg.includes('unavailable') || msg.includes('cancelled')) {
        return;
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  /**
   * Delete a mistake item from Firestore by writing a scrubbed
   * tombstone doc (content removed, deletedAt + dedupeKey kept).
   * A hard deleteDoc left no trace, so any stale device re-uploaded
   * the record on its next snapshot merge — deletion resurrection.
   * The tombstone is what other devices merge against; it also
   * satisfies isValidMistake for the create case (deleted before
   * first sync). Requires the updated firestore.rules (deletedAt /
   * dedupeKey in hasOnly + affectedKeys) to be deployed.
   */
  public async deleteMistakeFromFirestore(
    userId: string,
    mistakeId: string,
    deletedAt: number = Date.now()
  ): Promise<void> {
    const safeId = mistakeId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    const docRef = doc(db, 'users', userId, 'mistakes', safeId);
    const path = `users/${userId}/mistakes/${safeId}`;
    const tombstone = getVaultTombstones().find((t) => t.id === mistakeId);
    const effectiveDeletedAt = Math.max(deletedAt, tombstone?.deletedAt ?? 0);
    try {
      await setDoc(
        docRef,
        {
          id: safeId,
          userId,
          module: 'vocab',
          item: 'Deleted',
          category: 'vocab',
          questionType: '',
          userAnswer: '',
          correctAnswer: '',
          notes: '',
          prompt: '',
          trapExplanationEn: '',
          trapExplanationBn: '',
          sourceContext: '',
          mastered: true,
          repetition: 0,
          intervalDays: 0,
          easeFactor: 2.5,
          nextReviewAt: effectiveDeletedAt,
          lastReviewedAt: effectiveDeletedAt,
          deletedAt: effectiveDeletedAt,
          dedupeKey: (tombstone?.dedupeKey ?? '').slice(0, 512),
          updatedAt: new Date(effectiveDeletedAt).toISOString()
        },
        { merge: true }
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      if (msg.includes('client is offline') || msg.includes('unavailable') || msg.includes('cancelled')) {
        return;
      }
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  /**
   * Record a verified, complete test submission in Firestore.
   * Rejects null, NaN, out-of-range, unavailable, insufficient, or partial transcript-only assessments
   * without writing invalid scores or altering existing Firestore rules/schema.
   */
  public async recordTestSubmission(
    module: SubmissionModule,
    testId: string,
    bandScore: number | null | undefined,
    correctCount: number,
    totalQuestions: number,
    timeSpentSec: number,
    metadata?: SubmissionPersistenceMetadata & { idempotencyId?: string }
  ): Promise<boolean> {
    const safeCorrectCount = Math.min(200, Math.max(0, Math.floor(Number(correctCount) || 0)));
    const safeTotalQuestions = Math.min(200, Math.max(0, Math.floor(Number(totalQuestions) || 0)));
    const safeTimeSpentSec = Math.min(86400, Math.max(0, Math.floor(Number(timeSpentSec) || 0)));

    const validation = validateSubmissionForPersistence({
      module,
      bandScore,
      totalQuestions: safeTotalQuestions,
      metadata
    });
    if (!validation.valid) {
      return false;
    }

    if (!this.currentUser) return false;
    // Deterministic id when the caller supplies one (history funnel):
    // retries/re-renders overwrite the same doc instead of duplicating.
    const submissionId = metadata?.idempotencyId
      ? metadata.idempotencyId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128)
      : `sub_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const docRef = doc(db, 'users', this.currentUser.uid, 'submissions', submissionId);
    const path = `users/${this.currentUser.uid}/submissions/${submissionId}`;

    try {
      await setDoc(docRef, {
        id: submissionId,
        userId: this.currentUser.uid,
        module,
        testId: String(testId || 'mock').slice(0, 128),
        bandScore: validation.normalizedBandScore,
        correctCount: safeCorrectCount,
        totalQuestions: safeTotalQuestions,
        timeSpentSec: safeTimeSpentSec,
        createdAt: new Date().toISOString()
      });
      return true;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
      return false;
    }
  }

  /**
   * Persist a multi-turn AI chat or Live Voice turn in Firestore
   */
  public async saveChatTurnToFirestore(params: {
    persona: string;
    model: string;
    userMessage: string;
    aiReply: string;
    module?: string;
  }): Promise<void> {
    if (!this.currentUser) return;
    const chatId = `chat_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const docRef = doc(db, 'users', this.currentUser.uid, 'chats', chatId);
    const path = `users/${this.currentUser.uid}/chats/${chatId}`;

    try {
      await setDoc(docRef, {
        id: chatId,
        userId: this.currentUser.uid,
        persona: (params.persona || 'BandSprint AI').slice(0, 120),
        model: (params.model || 'gemini').slice(0, 120),
        userMessage: (params.userMessage || '').slice(0, 3900),
        aiReply: (params.aiReply || '').slice(0, 7900),
        module: (params.module || 'general').slice(0, 64),
        createdAt: new Date().toISOString()
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

export const firebaseSyncService = new FirebaseSyncService();
