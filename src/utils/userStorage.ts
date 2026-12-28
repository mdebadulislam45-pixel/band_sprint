import { UserProfile, UserProgress, ExamHistoryRecord } from '../types';
import { trackLogin } from '../services/analyticsService';
import { recordLabScoreAndCheckPersonalBest } from './barnabyPerformanceFlair';
import { recordCompletionActivity, XP_MOCK, XP_PRACTICE } from '../services/streakService';

export const ACTIVE_USER_KEY = 'ielts_active_user_id_v1';
export const USERS_DIR_KEY = 'ielts_users_directory_v1';
/** Snapshot of the active profile: reload must restore the signed-in
 * shell even if the users-directory write was lost (quota / partial
 * write left ACTIVE_USER_KEY pointing at a missing directory entry,
 * which used to delete the active id and land signed-out). */
export const ACTIVE_USER_PROFILE_KEY = 'ielts_active_user_profile_v1';

/**
 * D-1 shared-device containment: ownerless/global student-data keys.
 *
 * These keys hold one student's data with no user id in the key name, so
 * on a shared device the next account would otherwise inherit (and cloud
 * sync would upload) the previous student's drafts, history, badges,
 * streak and vocab. On logout / account switch / session expiry the
 * values are moved to an owner-scoped stash (`<key>__owner_<userId>`)
 * and restored when that same account signs back in — containment
 * without destroying a returning student's work. Context keys are
 * stashed the same way. If the owner is unknown the values are
 * quarantined under `__owner_unknown` rather than left live.
 *
 * Deliberately NOT touched: per-user scoped keys (`<base>_<userId>`, see
 * getUserScopedKey — mistake vault, spelling, sprint, CD session), the
 * users directory, guest keys (claim/discard flow owns those), device
 * preferences (theme/voice/Barnaby position) and content caches.
 */
const OWNERLESS_CONTEXT_KEYS = [
  'bandsprint_onboarding_survey_v1',
  'bandsprint_onboarding_draft_v1',
  'bandsprint_exam_setup_v1',
  'bandsprint_diagnostic_result_v1',
  'ielts_voice_examiner_session_v1',
  'bandsprint_top_weakness_v1'
] as const;

export const OWNERLESS_STUDENT_PROGRESS_KEYS = [
  // Streak / activity
  'bandsprint_streak_v1',
  'ielts_sprint_calendar_days',
  'ielts_daily_studied_mins',
  'ielts_daily_sprint_round_v1',
  'ielts_practice_heatmap_v2',
  // Badges / achievements / personal bests
  'ielts_sprint_unlocked_badges_v2',
  'bandsprint_pinned_badges_v1',
  'bandsprint_achievements_updated_at_v1',
  'bandsprint_barnaby_milestones_v1',
  'bandsprint_lab_personal_bests_v1',
  'bandsprint_barnaby_performance_flair_v1',
  'bandsprint_barnaby_flair_v1',
  'bandsprint_barnaby_badge_anim_v1',
  // Vocab
  'bandsprint_vocab_progress_v1',
  'ielts_saved_vocab_ids',
  'ielts_vocab_cards_v4',
  'ielts_vocab_cards_v5',
  'ielts_vocab_srs_state_v1',
  'c1_idioms_mastered_ids_v1',
  'bandsprint_auto_captured_vocab_v1',
  'ielts_vocab_learner_board_v1',
  'ielts_vocab_active_learner_id_v1',
  // Drafts / in-progress sessions
  'bandsprint_active_lab_drafts_v1',
  'cdielts_writing_draft',
  'cdielts_session_data',
  'bandsprint_practice_10_21_drafts_v1',
  'bandsprint_listening_practice_drafts_v1',
  'bandsprint_reading_practice_drafts_v1',
  'bandsprint_speaking_practice_drafts_v1',
  'ielts_reading_sticky_notes_v1',
  'bandsprint_shadow_custom_sentence',
  'ielts_cd_listening_exam_v2',
  'cdielts_listening_audio_state_v1',
  'ielts_sprint_live_mock_active_session',
  'ielts_speaking_unfinished_session_v1',
  'ielts_speaking_exam_session_v4',
  'bandsprint_pending_cd_launch',
  'bandsprint_daily_mastery_exam_v1',
  'ielts_reading_lab_timers_v1',
  // History / attempts / scheduling state
  'ielts_speaking_session_history_v1',
  'ielts_qb_submissions_v1',
  'bandsprint_practice_10_21_attempts_v1',
  'bandsprint_byob_attempts_v1',
  'bandsprint_type_wise_stats_v1',
  'ielts_sprint_question_attempts_v2',
  'ielts_seen_question_ids_v1',
  'ielts_question_history_timestamps_v1',
  'ielts_speaking_recent_seen_ids_v2',
  'ielts_sprint_zero_rep_registry_v2',
  'bandsprint_sm2_scheduler_v1',
  'bandsprint_mistake_rescue_v1',
  'bandsprint_smart_last_selection_v1',
  'ielts_sprint_feedback_queue',
  // Plans / progress / custom tests
  'bandsprint_learning_path_completed_v1',
  'bandsprint_guided_roadmap_v1',
  'ielts_sprint_custom_ai_study_plan_v2',
  'ielts_sprint_study_plan_config_v2',
  'bandsprint_adaptive_preferences_v1',
  'bandsprint_adaptive_difficulty_v1',
  'ielts_sprint_practice_custom_tests_v1'
] as const;

/**
 * Every ownerless student-data key cleared/stashed on logout or switch
 * (context + progress). Kept under the original export name.
 */
export const OWNERLESS_STUDENT_CONTEXT_KEYS = [
  ...OWNERLESS_CONTEXT_KEYS,
  ...OWNERLESS_STUDENT_PROGRESS_KEYS
] as const;

/** Ownerless key prefixes whose suffix is a module/mode, not a user id. */
export const OWNERLESS_STUDENT_KEY_PREFIXES = [
  'bandsprint_last_lab_set_v1_',
  'ielts_candidate_active_ai_draft_v1_',
  'ielts_test_backup_'
] as const;

const OWNER_STASH_SUFFIX = '__owner_';

type ContainmentStorage = Pick<Storage, 'removeItem'> &
  Partial<Pick<Storage, 'getItem' | 'setItem' | 'key' | 'length'>>;

function containmentTarget(
  storage?: ContainmentStorage | null
): ContainmentStorage | null {
  return storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
}

function ownerlessLiveKeys(target: ContainmentStorage): string[] {
  const keys: string[] = [...OWNERLESS_STUDENT_CONTEXT_KEYS];
  try {
    if (typeof target.key === 'function' && typeof target.length === 'number') {
      for (let i = 0; i < target.length; i++) {
        const k = target.key(i);
        if (
          k &&
          !k.includes(OWNER_STASH_SUFFIX) &&
          OWNERLESS_STUDENT_KEY_PREFIXES.some((p) => k.startsWith(p))
        ) {
          keys.push(k);
        }
      }
    }
  } catch {}
  return keys;
}

/**
 * Move every ownerless student-data key into the outgoing owner's stash
 * and remove the live keys, so the next account on this device starts
 * clean and cannot sync the previous student's data. The owner defaults
 * to the still-active user id. Accepts an injectable storage so the
 * behaviour is unit-testable without a browser. Returns the live keys
 * that were cleared.
 */
export function clearOwnerlessStudentContext(
  storage?: ContainmentStorage | null,
  ownerId?: string | null
): string[] {
  const target = containmentTarget(storage);
  if (!target) return [];
  let owner = ownerId || null;
  if (!owner && typeof target.getItem === 'function') {
    try {
      owner = target.getItem(ACTIVE_USER_KEY);
    } catch {}
  }
  // Smart-coach answers are cached per focus mode in sessionStorage with
  // no owner; they are a cache, so drop rather than stash them.
  try {
    if (typeof sessionStorage !== 'undefined') {
      const stale: string[] = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith('bandsprint_ai_smart_coach_v2_')) stale.push(k);
      }
      stale.forEach((k) => sessionStorage.removeItem(k));
    }
  } catch {}
  const stashOwner = owner || 'unknown';
  const cleared: string[] = [];
  for (const key of ownerlessLiveKeys(target)) {
    try {
      if (typeof target.getItem === 'function' && typeof target.setItem === 'function') {
        const value = target.getItem(key);
        if (value !== null) {
          target.setItem(`${key}${OWNER_STASH_SUFFIX}${stashOwner}`, value);
        }
      }
      target.removeItem(key);
      cleared.push(key);
    } catch {}
  }
  return cleared;
}

/**
 * Restore a returning account's stashed ownerless student data to the
 * live keys. A live key that already holds data (e.g. guest work done
 * while signed out) is never overwritten; that stash stays quarantined.
 * Accepts alternate ids for the same person (local id migrated to a
 * server/Firebase id). Returns the keys restored.
 */
export function restoreOwnerScopedStudentData(
  userId: string | Array<string | null | undefined>,
  storage?: ContainmentStorage | null
): string[] {
  const target = containmentTarget(storage);
  if (!target || typeof target.getItem !== 'function' || typeof target.setItem !== 'function') {
    return [];
  }
  const owners = (Array.isArray(userId) ? userId : [userId]).filter(
    (id): id is string => Boolean(id)
  );
  if (owners.length === 0) return [];
  const restored: string[] = [];
  const bases: string[] = [...OWNERLESS_STUDENT_CONTEXT_KEYS];
  try {
    if (typeof target.key === 'function' && typeof target.length === 'number') {
      for (let i = 0; i < target.length; i++) {
        const k = target.key(i);
        if (!k) continue;
        for (const owner of owners) {
          const suffix = `${OWNER_STASH_SUFFIX}${owner}`;
          if (k.endsWith(suffix)) {
            const base = k.slice(0, -suffix.length);
            if (!bases.includes(base)) bases.push(base);
          }
        }
      }
    }
  } catch {}
  for (const base of bases) {
    try {
      if (target.getItem(base) !== null) continue;
      for (const owner of owners) {
        const stashKey = `${base}${OWNER_STASH_SUFFIX}${owner}`;
        const value = target.getItem(stashKey);
        if (value !== null) {
          target.setItem(base, value);
          target.removeItem(stashKey);
          restored.push(base);
          break;
        }
      }
    } catch {}
  }
  return restored;
}

/**
 * Local-account credential marker. Plaintext passwords are NEVER stored
 * or exported: a local account that was given a password carries only a
 * salted, iterated SHA-256 verifier so local sign-in can require and
 * check the password. Firebase/Google/server accounts have no marker —
 * their password is verified by that provider, never here.
 */
export interface LocalCredential {
  kind: 'local-password-v1';
  salt: string;
  verifier: string;
  iterations: number;
}

export type StoredUserProfile = UserProfile & {
  localCredential?: LocalCredential;
};

const LOCAL_CREDENTIAL_ITERATIONS = 4096;

// Minimal synchronous SHA-256 (login/register are synchronous APIs, so
// WebCrypto's async digest cannot be used without breaking callers).
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 9 + 63) >> 6) << 6);
  const msg = new Uint8Array(paddedLen);
  msg.set(bytes);
  msg[bytes.length] = 0x80;
  const view = new DataView(msg.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000));
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let block = 0; block < paddedLen; block += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(block + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + s1 + ch + SHA256_K[i] + w[i]) | 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0;
      d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((x) => (x >>> 0).toString(16).padStart(8, '0'))
    .join('');
}

function randomSalt(): string {
  try {
    const buf = new Uint8Array(16);
    globalThis.crypto.getRandomValues(buf);
    return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`;
  }
}

export function createLocalCredential(password: string): LocalCredential {
  const salt = randomSalt();
  let verifier = sha256Hex(`${salt}:${password}`);
  for (let i = 1; i < LOCAL_CREDENTIAL_ITERATIONS; i++) {
    verifier = sha256Hex(`${salt}:${verifier}`);
  }
  return { kind: 'local-password-v1', salt, verifier, iterations: LOCAL_CREDENTIAL_ITERATIONS };
}

export function hasLocalCredential(
  user: UserProfile | null | undefined
): boolean {
  const cred = (user as StoredUserProfile | null | undefined)?.localCredential;
  return Boolean(
    cred &&
      cred.kind === 'local-password-v1' &&
      typeof cred.salt === 'string' &&
      typeof cred.verifier === 'string'
  );
}

export function verifyLocalPassword(
  user: UserProfile | null | undefined,
  password: string | undefined
): boolean {
  if (!hasLocalCredential(user) || !password) return false;
  const cred = (user as StoredUserProfile).localCredential!;
  const iterations = Math.min(
    Math.max(Math.floor(cred.iterations) || 1, 1),
    100000
  );
  let verifier = sha256Hex(`${cred.salt}:${password}`);
  for (let i = 1; i < iterations; i++) {
    verifier = sha256Hex(`${cred.salt}:${verifier}`);
  }
  if (verifier.length !== cred.verifier.length) return false;
  let diff = 0;
  for (let i = 0; i < verifier.length; i++) {
    diff |= verifier.charCodeAt(i) ^ cred.verifier.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Return a copy of a profile safe to persist/export: any plaintext
 * password is converted to a verifier (so the same password keeps
 * working locally) and then removed; server hash/salt fields and, for
 * export, the verifier itself are stripped. Progress is untouched.
 */
export function sanitizeUserForStorage(
  user: UserProfile,
  options?: { stripCredential?: boolean }
): StoredUserProfile {
  const clean = { ...(user as StoredUserProfile) } as StoredUserProfile &
    Record<string, unknown>;
  const plaintext = typeof clean.password === 'string' ? clean.password : '';
  delete clean.password;
  delete clean.passwordHash;
  delete clean.passwordSalt;
  if (options?.stripCredential) {
    delete clean.localCredential;
  } else if (plaintext && !hasLocalCredential(clean)) {
    clean.localCredential = createLocalCredential(plaintext);
  }
  return clean;
}

const getTodayString = () => new Date().toISOString().split('T')[0];

export const createDefaultProgress = (targetBand: number = 7.5, name: string = 'Candidate'): UserProgress => ({
  completedModules: ['beginner'],
  targetBand,
  targetCountry: 'United Kingdom / Canada / Australia',
  intendedFormat: 'Academic',
  examHistory: [],
  streakDays: 0,
  lastActiveDate: getTodayString(),
  wordsWrittenTotal: 0,
});

export function getAllUsers(): UserProfile[] {
  try {
    const raw = localStorage.getItem(USERS_DIR_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Migrate-clear legacy plaintext passwords on read: convert each to a
    // salted verifier (same password keeps working), strip the plaintext,
    // and write the cleaned directory back once. Progress is preserved.
    let migrated = false;
    const users = parsed.map((u: UserProfile) => {
      if (
        u &&
        typeof u === 'object' &&
        ('password' in u || 'passwordHash' in u || 'passwordSalt' in u)
      ) {
        migrated = true;
        return sanitizeUserForStorage(u);
      }
      return u;
    });
    if (migrated) {
      try {
        localStorage.setItem(USERS_DIR_KEY, JSON.stringify(users));
      } catch {}
    }
    return users;
  } catch {
    return [];
  }
}

export function getActiveUser(): UserProfile | null {
  try {
    const activeId = localStorage.getItem(ACTIVE_USER_KEY);
    if (!activeId) return null;
    if (activeId.startsWith('demo_candidate_')) {
      localStorage.removeItem(ACTIVE_USER_KEY);
      return null;
    }

    const users = getAllUsers();
    const found = users.find(u => u.id === activeId);
    if (found && !found.id.startsWith('demo_candidate_')) {
      try { localStorage.setItem(ACTIVE_USER_PROFILE_KEY, JSON.stringify(found)); } catch {}
      return found;
    }
    // Self-heal: active id survives but directory entry is gone.
    try {
      const snapRaw = localStorage.getItem(ACTIVE_USER_PROFILE_KEY);
      const snap = snapRaw ? JSON.parse(snapRaw) : null;
      if (snap && snap.id === activeId && !String(snap.id).startsWith('demo_candidate_')) {
        try { localStorage.setItem(USERS_DIR_KEY, JSON.stringify([...users, snap])); } catch {}
        return snap as UserProfile;
      }
    } catch {}
    localStorage.removeItem(ACTIVE_USER_KEY);
    return null;
  } catch {
    return null;
  }
}

export function getCurrentUser(): UserProfile | null {
  return getActiveUser();
}

export function isUserLoggedIn(): boolean {
  return getActiveUser() !== null;
}

export function checkAndUpdateStreak(_user: UserProfile): void {
  // Login is not study. The profile streakDays field is a legacy login
  // counter kept for stored-data compatibility; study streaks derive only
  // from recorded activity (studentNumbers.deriveActivitySummary), so
  // signing in must never increment it.
}

export function saveUser(user: UserProfile): void {
  try {
    // Never persist a plaintext password, whatever the caller passed in.
    // A caller that rebuilt the profile without the credential marker
    // (server/Firebase sync) keeps the existing marker for that account.
    const incoming = sanitizeUserForStorage(user);
    const users = getAllUsers();
    const idx = users.findIndex(u => u.id === incoming.id);
    if (idx >= 0) {
      const existing = users[idx] as StoredUserProfile;
      if (!incoming.localCredential && existing.localCredential) {
        incoming.localCredential = existing.localCredential;
      }
      users[idx] = incoming;
    } else {
      users.push(incoming);
    }
    user = incoming;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(USERS_DIR_KEY, JSON.stringify(users));
      if (localStorage.getItem(ACTIVE_USER_KEY) === user.id) {
        try { localStorage.setItem(ACTIVE_USER_PROFILE_KEY, JSON.stringify(user)); } catch {}
      }
      if (localStorage.getItem(ACTIVE_USER_KEY) === user.id && typeof window !== 'undefined') {
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('user_progress_updated', { detail: user }));
        }, 0);
      }
    }
  } catch (e) {
    console.error('Failed to save user', e);
  }
}

export function loginUser(
  emailOrName: string,
  password?: string
): { success: boolean; message: string; user?: UserProfile } {
  const users = getAllUsers();
  const query = emailOrName.trim().toLowerCase();
  const found = users.find(
    u => u.email.toLowerCase() === query || u.name.toLowerCase() === query
  );

  if (!found) {
    return {
      success: false,
      message: 'No registered candidate found with this email or name. Please register first!'
    };
  }

  // A local account with a credential marker requires its password —
  // missing or wrong password never signs in. Accounts without a marker
  // (Firebase/Google/server, or passwordless local profiles) keep their
  // existing flow; their password, if any, is verified by the provider.
  if (hasLocalCredential(found)) {
    if (!password) {
      return {
        success: false,
        message: 'Please enter your password to sign in to this local account.'
      };
    }
    if (!verifyLocalPassword(found, password)) {
      return {
        success: false,
        message: 'Incorrect password. Please verify and try again.'
      };
    }
  }

  const previousActiveId = localStorage.getItem(ACTIVE_USER_KEY);
  if (previousActiveId && previousActiveId !== found.id) {
    clearOwnerlessStudentContext();
  }
  localStorage.setItem(ACTIVE_USER_KEY, found.id);
  restoreOwnerScopedStudentData(found.id);
  checkAndUpdateStreak(found);
  setTimeout(() => {
    window.dispatchEvent(new CustomEvent('user_auth_updated', { detail: found }));
  }, 0);
  trackLogin({ id: found.id, name: found.name, email: found.email });
  return { success: true, message: `Welcome back, ${found.name}!`, user: found };
}

export function registerUser(
  name: string,
  email: string,
  targetBand: number,
  intendedFormat: 'Academic' | 'General Training',
  targetCountry: string,
  examDate?: string,
  password?: string
): { success: boolean; message: string; user?: UserProfile } {
  const users = getAllUsers();
  const cleanEmail = email.trim().toLowerCase();

  if (!name.trim()) {
    return { success: false, message: 'Please enter your full name.' };
  }
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { success: false, message: 'Please enter a valid email address.' };
  }
  if (password && password.length < 4) {
    return { success: false, message: 'Password must be at least 4 characters long.' };
  }

  if (users.some(u => u.email.toLowerCase() === cleanEmail)) {
    return {
      success: false,
      message: 'An account with this email address already exists. Please switch to Sign In.'
    };
  }

  const newUser: StoredUserProfile = {
    id: `usr_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
    name: name.trim(),
    email: cleanEmail,
    // Only a salted verifier is stored — never the typed password.
    localCredential: password ? createLocalCredential(password) : undefined,
    createdAt: Date.now(),
    progress: {
      ...createDefaultProgress(targetBand, name),
      targetCountry: targetCountry || 'United Kingdom / Canada / Australia',
      intendedFormat,
      examDate: examDate || undefined,
    }
  };

  const previousActiveId = localStorage.getItem(ACTIVE_USER_KEY);
  if (previousActiveId && previousActiveId !== newUser.id) {
    clearOwnerlessStudentContext();
  }
  saveUser(newUser);
  localStorage.setItem(ACTIVE_USER_KEY, newUser.id);
  setTimeout(() => {
    window.dispatchEvent(new CustomEvent('user_auth_updated', { detail: newUser }));
  }, 0);
  trackLogin({ id: newUser.id, name: newUser.name, email: newUser.email });
  return {
    success: true,
    message: `Account registered successfully! Welcome to BandSprint, ${newUser.name}.`,
    user: newUser
  };
}

export function logoutUser(): void {
  clearOwnerlessStudentContext();
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(ACTIVE_USER_KEY);
    localStorage.removeItem(ACTIVE_USER_PROFILE_KEY);
    localStorage.removeItem('ielts_auth_session');
    localStorage.removeItem('ielts_session_token_v2');
    localStorage.removeItem('ielts_user_subscription_v2');
  }
  if (typeof window !== 'undefined') {
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('user_auth_updated', { detail: null }));
    }, 0);
  }
}

export function switchActiveUser(userId: string): UserProfile | null {
  const previous = getActiveUser();
  const users = getAllUsers();
  const user = users.find(u => u.id === userId);
  if (user) {
    if (previous && previous.id !== user.id) {
      clearOwnerlessStudentContext();
    }
    localStorage.setItem(ACTIVE_USER_KEY, user.id);
    restoreOwnerScopedStudentData(user.id);
    checkAndUpdateStreak(user);
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('user_auth_updated', { detail: user }));
    }, 0);
    return user;
  }
  return null;
}

export function updateCurrentUserProfile(
  updates: {
    name?: string;
    email?: string;
    targetBand?: number;
    intendedFormat?: 'Academic' | 'General Training';
    targetCountry?: string;
    examDate?: string;
    password?: string;
  }
): UserProfile | null {
  const current = getActiveUser();
  if (!current) return null;

  if (updates.name !== undefined) current.name = updates.name.trim();
  if (updates.email !== undefined) current.email = updates.email.trim();
  if (updates.password !== undefined && updates.password.trim()) {
    (current as StoredUserProfile).localCredential = createLocalCredential(updates.password);
    delete current.password;
  }

  if (updates.targetBand !== undefined) current.progress.targetBand = updates.targetBand;
  if (updates.intendedFormat !== undefined) current.progress.intendedFormat = updates.intendedFormat;
  if (updates.targetCountry !== undefined) current.progress.targetCountry = updates.targetCountry;
  if (updates.examDate !== undefined) current.progress.examDate = updates.examDate;

  saveUser(current);
  window.dispatchEvent(new CustomEvent('user_auth_updated', { detail: current }));
  return current;
}

export function deleteUserAccount(userId: string): boolean {
  try {
    let users = getAllUsers();
    users = users.filter(u => u.id !== userId);
    localStorage.setItem(USERS_DIR_KEY, JSON.stringify(users));

    if (localStorage.getItem(ACTIVE_USER_KEY) === userId) {
      logoutUser();
    }
    return true;
  } catch {
    return false;
  }
}

export function toggleModuleCompleted(moduleId: string): boolean {
  const user = getActiveUser();
  if (!user) return false;
  const exists = user.progress.completedModules.includes(moduleId);
  if (exists) {
    user.progress.completedModules = user.progress.completedModules.filter(m => m !== moduleId);
  } else {
    user.progress.completedModules.push(moduleId);
  }
  saveUser(user);
  return !exists;
}

function isValidHistoryHalfBand(value: unknown, min: number): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (value < min || value > 9.0) return false;
  return Math.abs(value * 2 - Math.round(value * 2)) < 1e-6;
}

export function isFullMockExamRecord(rec: ExamHistoryRecord | null | undefined): boolean {
  if (!rec) return false;
  if (
    rec.examType === 'incomplete_mock' ||
    rec.examType === 'partial_lrw' ||
    rec.examType === 'listening_only' ||
    rec.examType === 'reading_only' ||
    rec.examType === 'writing_only' ||
    rec.examType === 'speaking_only'
  ) {
    return false;
  }

  if (Array.isArray(rec.incompleteSkills) && rec.incompleteSkills.length > 0) {
    return false;
  }
  if (
    rec.speakingAssessmentStatus === 'partial_transcript_only' ||
    rec.speakingAssessmentStatus === 'insufficient_evidence' ||
    rec.speakingAssessmentStatus === 'unavailable'
  ) {
    return false;
  }
  if (rec.speakingPronunciationObservable === false) {
    return false;
  }

  if (rec.completedSkills) {
    if (
      rec.completedSkills.listening !== true ||
      rec.completedSkills.reading !== true ||
      rec.completedSkills.writing !== true ||
      rec.completedSkills.speaking !== true
    ) {
      return false;
    }
  }

  const ext = rec as ExamHistoryRecord & Record<string, unknown>;
  if ('writingTasksCompleted' in ext && ext.writingTasksCompleted !== undefined) {
    if (
      typeof ext.writingTasksCompleted !== 'number' ||
      !Number.isFinite(ext.writingTasksCompleted) ||
      ext.writingTasksCompleted < 2
    ) {
      return false;
    }
  } else {
    if (typeof rec.wordCount !== 'number' || !Number.isFinite(rec.wordCount) || rec.wordCount < 400) {
      return false;
    }
  }

  const explicitlyAllFourComplete =
    rec.completedSkills?.listening === true &&
    rec.completedSkills?.reading === true &&
    rec.completedSkills?.writing === true &&
    rec.completedSkills?.speaking === true;

  const hasAttemptedObjectiveQuestions =
    typeof rec.totalQuestions === 'number' &&
    Number.isFinite(rec.totalQuestions) &&
    rec.totalQuestions > 0;

  const objectiveMin = explicitlyAllFourComplete && hasAttemptedObjectiveQuestions ? 0.0 : 0.5;
  const hasValidOverall = isValidHistoryHalfBand(rec.overallBand, 0.5);
  const hasValidListening = isValidHistoryHalfBand(rec.listeningBand, objectiveMin);
  const hasValidReading = isValidHistoryHalfBand(rec.readingBand, objectiveMin);
  const hasValidWriting = isValidHistoryHalfBand(rec.writingBand, 1.0);
  const hasValidSpeaking = isValidHistoryHalfBand(rec.speakingBand, 1.0);

  return (
    hasValidOverall &&
    hasValidListening &&
    hasValidReading &&
    hasValidWriting &&
    hasValidSpeaking
  );
}

export interface ExamHistorySummaryCounts {
  total: number;
  completedCount: number;
  incompleteCount: number;
  completedFullMockCount: number;
  singleSkillCount: number;
  unassessedCount: number;
  headerBadgeText: string;
}

const HISTORY_NON_EVALUATED_STATUSES = new Set<string>([
  'unavailable',
  'insufficient_evidence',
  'partial_transcript_only',
  'structural_precheck',
  'precheck_ready',
  'diagnostic_only',
  'not_assessed'
]);

function isRecordDiagnosticOrNonScoring(rec: ExamHistoryRecord): boolean {
  const ext = rec as ExamHistoryRecord & Record<string, unknown>;
  if (ext.isDiagnosticOnly === true || ext.isNonScoring === true) return true;
  if (
    typeof ext.assessmentStatus === 'string' &&
    (ext.assessmentStatus === 'structural_precheck' ||
      ext.assessmentStatus === 'precheck_ready' ||
      ext.assessmentStatus === 'diagnostic_only')
  ) {
    return true;
  }
  if (typeof rec.examType === 'string' && (rec.examType as string).toLowerCase().includes('diagnostic')) {
    return true;
  }
  return false;
}

function isHistorySpeakingBlocked(test: ExamHistoryRecord): boolean {
  const ext = test as ExamHistoryRecord & Record<string, unknown>;
  return (
    test.speakingAssessmentStatus === 'partial_transcript_only' ||
    test.speakingAssessmentStatus === 'insufficient_evidence' ||
    test.speakingAssessmentStatus === 'unavailable' ||
    test.speakingPronunciationObservable === false ||
    ext.speakingEvidenceMode === 'transcript_only' ||
    ext.evidenceMode === 'transcript_only' ||
    ext.isPartialAssessment === true ||
    ext.pronunciationObservable === false ||
    (Array.isArray(ext.unassessedCriteria) && ext.unassessedCriteria.length > 0) ||
    (test.examType === 'speaking_only' &&
      typeof ext.assessmentStatus === 'string' &&
      HISTORY_NON_EVALUATED_STATUSES.has(ext.assessmentStatus)) ||
    (test.examType === 'speaking_only' && ext.isValidAttempt === false)
  );
}

function isHistoryWritingBlocked(test: ExamHistoryRecord): boolean {
  const ext = test as ExamHistoryRecord & Record<string, unknown>;
  return (
    test.sampleTextExcluded === true ||
    // Practice-provenance Writing can inform a practice diagnostic, but
    // must never satisfy a strict full-mock / partial-LRW Writing band.
    (test.provenance?.mode === 'practice' &&
      (test.examType === 'full_mock' || test.examType === 'partial_lrw')) ||
    (typeof ext.writingAssessmentStatus === 'string' &&
      HISTORY_NON_EVALUATED_STATUSES.has(ext.writingAssessmentStatus)) ||
    ext.writingEvaluationSource === 'structural_precheck' ||
    ext.evaluationSource === 'structural_precheck' ||
    (test.examType === 'writing_only' &&
      typeof ext.assessmentStatus === 'string' &&
      HISTORY_NON_EVALUATED_STATUSES.has(ext.assessmentStatus)) ||
    (test.examType === 'writing_only' && ext.isValidAttempt === false)
  );
}

export function summarizeExamHistoryCounts(
  history: ExamHistoryRecord[] | null | undefined
): ExamHistorySummaryCounts {
  const list = Array.isArray(history) ? history : [];
  let incompleteCount = 0;
  let completedFullMockCount = 0;
  let singleSkillCount = 0;
  let unassessedCount = 0;

  for (const rec of list) {
    if (!rec) continue;
    const isFull = isFullMockExamRecord(rec);
    const isInc =
      rec.examType === 'incomplete_mock' ||
      (rec.examType === 'full_mock' && !isFull);

    if (isInc) {
      incompleteCount++;
      continue;
    }
    if (isFull) {
      completedFullMockCount++;
      continue;
    }

    const desc = describeExamHistoryDisplay(rec, 1);
    const hasValidSkill =
      desc.lBand !== null ||
      desc.rBand !== null ||
      desc.wBand !== null ||
      desc.sBand !== null;
    if (isRecordDiagnosticOrNonScoring(rec) || !hasValidSkill) {
      unassessedCount++;
    } else {
      singleSkillCount++;
    }
  }

  const completedCount = list.length - incompleteCount;
  const headerBadgeText =
    incompleteCount > 0
      ? `${completedCount} Completed · ${incompleteCount} Incomplete`
      : `${completedCount} Completed`;

  return {
    total: list.length,
    completedCount,
    incompleteCount,
    completedFullMockCount,
    singleSkillCount,
    unassessedCount,
    headerBadgeText
  };
}

export interface ExamHistoryDisplayDescriptor {
  title: string;
  badgeScore: string;
  isFullMock: boolean;
  isIncompleteMock: boolean;
  lBand: number | null;
  rBand: number | null;
  wBand: number | null;
  sBand: number | null;
  oBand: number | null;
  skillSummaryParts: string[];
  statusNote: string | null;
}

export function describeExamHistoryDisplay(
  test: ExamHistoryRecord,
  attemptNumber: number
): ExamHistoryDisplayDescriptor {
  const diagnosticOnly = isRecordDiagnosticOrNonScoring(test);
  const isFullMock = !diagnosticOnly && isFullMockExamRecord(test);
  const isIncompleteMock =
    !isFullMock &&
    (test.examType === 'incomplete_mock' || test.examType === 'full_mock');
  const hasExplicitSkills = Boolean(test.completedSkills);
  const incompleteSet = new Set(Array.isArray(test.incompleteSkills) ? test.incompleteSkills : []);

  const hasListeningQuestions =
    typeof test.totalQuestions === 'number' &&
    Number.isFinite(test.totalQuestions) &&
    test.totalQuestions > 0 &&
    (test.completedSkills?.listening === true || test.examType === 'listening_only');
  const hasReadingQuestions =
    typeof test.totalQuestions === 'number' &&
    Number.isFinite(test.totalQuestions) &&
    test.totalQuestions > 0 &&
    (test.completedSkills?.reading === true || test.examType === 'reading_only');

  // Display contract (reaudit 6.1): a 0.0 skill band reads as
  // Not assessed in mock/history lists, even with attempted questions
  // on record. The stored record itself is never rewritten.
  void hasListeningQuestions;
  void hasReadingQuestions;
  const lMin = 0.5;
  const rMin = 0.5;

  const lBand =
    !diagnosticOnly &&
    !incompleteSet.has('listening') &&
    (!hasExplicitSkills || test.completedSkills?.listening === true) &&
    isValidHistoryHalfBand(test.listeningBand, lMin)
      ? Math.round(test.listeningBand * 2) / 2
      : null;

  const rBand =
    !diagnosticOnly &&
    !incompleteSet.has('reading') &&
    (!hasExplicitSkills || test.completedSkills?.reading === true) &&
    isValidHistoryHalfBand(test.readingBand, rMin)
      ? Math.round(test.readingBand * 2) / 2
      : null;

  const wBand =
    !diagnosticOnly &&
    !incompleteSet.has('writing') &&
    !isHistoryWritingBlocked(test) &&
    (!hasExplicitSkills || test.completedSkills?.writing === true) &&
    isValidHistoryHalfBand(test.writingBand, 1.0)
      ? Math.round(test.writingBand * 2) / 2
      : null;

  const sBand =
    !diagnosticOnly &&
    !incompleteSet.has('speaking') &&
    !isHistorySpeakingBlocked(test) &&
    (!hasExplicitSkills || test.completedSkills?.speaking === true) &&
    isValidHistoryHalfBand(test.speakingBand, 1.0)
      ? Math.round(test.speakingBand * 2) / 2
      : null;

  const oBand =
    isFullMock &&
    lBand !== null &&
    rBand !== null &&
    wBand !== null &&
    sBand !== null &&
    isValidHistoryHalfBand(test.overallBand, 0.5)
      ? Math.round(test.overallBand * 2) / 2
      : null;

  if (diagnosticOnly) {
    return {
      title: `Diagnostic Pre-Check #${attemptNumber}`,
      badgeScore: 'DIAG',
      isFullMock: false,
      isIncompleteMock: false,
      lBand: null,
      rBand: null,
      wBand: null,
      sBand: null,
      oBand: null,
      skillSummaryParts: ['Non-scoring diagnostic / structural check'],
      statusNote: 'Diagnostic only — not an IELTS band'
    };
  }

  if (isFullMock && oBand !== null) {
    const parts = [
      `L: ${lBand !== null ? lBand.toFixed(1) : '—'}`,
      `R: ${rBand !== null ? rBand.toFixed(1) : '—'}`,
      `W: ${wBand !== null ? wBand.toFixed(1) : '—'}`
    ];
    if (sBand !== null) parts.push(`S: ${sBand.toFixed(1)}`);

    return {
      title: `Full Mock Test #${attemptNumber}`,
      badgeScore: oBand.toFixed(1),
      isFullMock: true,
      isIncompleteMock: false,
      lBand,
      rBand,
      wBand,
      sBand,
      oBand,
      skillSummaryParts: parts,
      statusNote: null
    };
  }

  if (isIncompleteMock) {
    return {
      title: `Incomplete Mock Test #${attemptNumber}`,
      badgeScore: 'INC',
      isFullMock: false,
      isIncompleteMock: true,
      lBand,
      rBand,
      wBand,
      sBand,
      oBand: null,
      skillSummaryParts: [
        `L: ${lBand !== null ? lBand.toFixed(1) : '—'}`,
        `R: ${rBand !== null ? rBand.toFixed(1) : '—'}`,
        `W: ${wBand !== null ? wBand.toFixed(1) : '—'}`,
        `S: ${sBand !== null ? sBand.toFixed(1) : '—'}`
      ],
      statusNote: 'Incomplete — No Overall Band'
    };
  }

  if (test.examType === 'partial_lrw') {
    return {
      title: `3-Skill Mock (L/R/W) #${attemptNumber}`,
      badgeScore: '3-S',
      isFullMock: false,
      isIncompleteMock: false,
      lBand,
      rBand,
      wBand,
      sBand,
      oBand: null,
      skillSummaryParts: [
        `L: ${lBand !== null ? lBand.toFixed(1) : '—'}`,
        `R: ${rBand !== null ? rBand.toFixed(1) : '—'}`,
        `W: ${wBand !== null ? wBand.toFixed(1) : '—'}`
      ],
      statusNote: 'Speaking not administered'
    };
  }

  if (test.examType === 'reading_only') {
    return {
      title: `Reading Practice Test #${attemptNumber}`,
      badgeScore: rBand !== null ? rBand.toFixed(1) : '—',
      isFullMock: false,
      isIncompleteMock: false,
      lBand,
      rBand,
      wBand,
      sBand,
      oBand: null,
      skillSummaryParts: [
        `${rBand !== null ? `Reading Band ${rBand.toFixed(1)}` : 'Band not evaluated'} (${test.correctCount ?? 0}/${test.totalQuestions ?? 0})`
      ],
      statusNote: rBand === null ? 'Not assessed' : null
    };
  }

  if (test.examType === 'writing_only') {
    const singleTask =
      typeof test.writingTasksCompleted === 'number' && test.writingTasksCompleted < 2;
    return {
      title: singleTask
        ? `Writing Single-Task Diagnostic #${attemptNumber}`
        : `Writing Assessment #${attemptNumber}`,
      badgeScore: wBand !== null ? wBand.toFixed(1) : '—',
      isFullMock: false,
      isIncompleteMock: false,
      lBand,
      rBand,
      wBand,
      sBand,
      oBand: null,
      skillSummaryParts: [
        singleTask
          ? `${wBand !== null ? `Single-task diagnostic band ${wBand.toFixed(1)}` : 'Band not evaluated'} (${test.wordCount ?? 0} words, one task only)`
          : `${wBand !== null ? `Writing Band ${wBand.toFixed(1)}` : 'Band not evaluated'} (${test.wordCount ?? 0} words)`
      ],
      statusNote:
        wBand === null
          ? 'Evaluation unavailable'
          : singleTask
            ? 'One task only — not a full Writing band'
            : null
    };
  }

  if (test.examType === 'speaking_only') {
    return {
      title: `Speaking Assessment #${attemptNumber}`,
      badgeScore: sBand !== null ? sBand.toFixed(1) : '—',
      isFullMock: false,
      isIncompleteMock: false,
      lBand,
      rBand,
      wBand,
      sBand,
      oBand: null,
      skillSummaryParts: [
        sBand !== null ? `Speaking Band ${sBand.toFixed(1)}` : 'Band not evaluated'
      ],
      statusNote:
        sBand === null
          ? isHistorySpeakingBlocked(test)
            ? 'Insufficient Speaking evidence'
            : 'Not assessed'
          : null
    };
  }

  if (lBand !== null && rBand === null) {
    return {
      title: `Listening Mock Test #${attemptNumber}`,
      badgeScore: lBand.toFixed(1),
      isFullMock: false,
      isIncompleteMock: false,
      lBand,
      rBand,
      wBand,
      sBand,
      oBand: null,
      skillSummaryParts: [
        `Listening Band ${lBand.toFixed(1)} (${test.correctCount ?? 0}/${test.totalQuestions ?? 0})`
      ],
      statusNote: null
    };
  }

  if (rBand !== null && lBand === null) {
    return {
      title: `Reading Practice Test #${attemptNumber}`,
      badgeScore: rBand.toFixed(1),
      isFullMock: false,
      isIncompleteMock: false,
      lBand,
      rBand,
      wBand,
      sBand,
      oBand: null,
      skillSummaryParts: [
        `Reading Band ${rBand.toFixed(1)} (${test.correctCount ?? 0}/${test.totalQuestions ?? 0})`
      ],
      statusNote: null
    };
  }

  return {
    title: `Practice Test #${attemptNumber}`,
    badgeScore: '—',
    isFullMock: false,
    isIncompleteMock: false,
    lBand,
    rBand,
    wBand,
    sBand,
    oBand: null,
    skillSummaryParts: ['Band not evaluated'],
    statusNote: 'Not assessed'
  };
}

function sanitizeOptionalExamBand(
  value: number | null | undefined,
  allowZero: boolean = false
): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value > 9.0 || value < (allowZero ? 0.0 : 1.0)) return null;
  if (Math.abs(value * 2 - Math.round(value * 2)) > 1e-6) return null;
  return Math.round(value * 2) / 2;
}

export function recordExamAttempt(
  record: Omit<ExamHistoryRecord, 'id' | 'timestamp'> & { id?: string }
): void {
  const user = getActiveUser();
  if (!user) return;
  if (!Array.isArray(user.progress.examHistory)) {
    user.progress.examHistory = [];
  }
  const examId = record.id || `exam_${Date.now()}`;
  if (user.progress.examHistory.some((existing) => existing.id === examId)) {
    return;
  }

  const allowZeroObjective = typeof record.totalQuestions === 'number' && record.totalQuestions > 0;
  const sanitizedOverall = sanitizeOptionalExamBand(record.overallBand, false) ?? null;
  const sanitizedListening = sanitizeOptionalExamBand(record.listeningBand, allowZeroObjective);
  const sanitizedReading = sanitizeOptionalExamBand(record.readingBand, allowZeroObjective);
  const sanitizedWriting = sanitizeOptionalExamBand(record.writingBand, false);
  const sanitizedSpeaking = sanitizeOptionalExamBand(record.speakingBand, false);

  const prevHistory = user.progress.examHistory;
  const maxPrev = (getter: (rec: ExamHistoryRecord) => number | null | undefined): number | null => {
    let best: number | null = null;
    for (const item of prevHistory) {
      const v = getter(item);
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        best = best === null ? v : Math.max(best, v);
      }
    }
    return best;
  };
  const prevBestOverall = maxPrev((r) => r.overallBand);
  const prevBestListening = maxPrev((r) => r.listeningBand);
  const prevBestReading = maxPrev((r) => r.readingBand);
  const prevBestWriting = maxPrev((r) => r.writingBand);
  const prevBestSpeaking = maxPrev((r) => r.speakingBand);

  const newRecord: ExamHistoryRecord = {
    ...record,
    id: examId,
    timestamp: Date.now(),
    format:
      record.format === 'Academic' || record.format === 'General Training'
        ? record.format
        : user.progress.intendedFormat === 'General Training'
          ? 'General Training'
          : 'Academic',
    elapsedSeconds:
      typeof record.elapsedSeconds === 'number' &&
      Number.isFinite(record.elapsedSeconds) &&
      record.elapsedSeconds > 0
        ? Math.floor(record.elapsedSeconds)
        : undefined,
    overallBand: sanitizedOverall,
    listeningBand: sanitizedListening,
    readingBand: sanitizedReading,
    writingBand: sanitizedWriting,
    speakingBand: sanitizedSpeaking
  };

  user.progress.examHistory.unshift(newRecord);
  user.progress.wordsWrittenTotal += record.wordCount || 0;

  if (isFullMockExamRecord(newRecord)) {
    if (!user.progress.completedModules.includes('livemock')) {
      user.progress.completedModules.push('livemock');
    }
  } else {
    if (typeof newRecord.listeningBand === 'number' && newRecord.listeningBand > 0) {
      if (!user.progress.completedModules.includes('listening')) {
        user.progress.completedModules.push('listening');
      }
    }
    if (typeof newRecord.readingBand === 'number' && newRecord.readingBand > 0) {
      if (!user.progress.completedModules.includes('reading')) {
        user.progress.completedModules.push('reading');
      }
    }
    if (typeof newRecord.writingBand === 'number' && newRecord.writingBand > 0) {
      if (!user.progress.completedModules.includes('writing')) {
        user.progress.completedModules.push('writing');
      }
    }
    if (typeof newRecord.speakingBand === 'number' && newRecord.speakingBand > 0) {
      if (!user.progress.completedModules.includes('speaking')) {
        user.progress.completedModules.push('speaking');
      }
    }
  }

  saveUser(user);

  // History sync funnel (Wave 10-3): the local record above is always
  // written first. When signed in to Firebase, every skill in the attempt
  // (Listening/Reading/Writing/Speaking, plus the full-mock overall) also
  // syncs to Firestore — previously only Speaking callers synced, so other
  // skills never left the device. Dynamic import keeps Firebase out of the
  // signed-out bundle; deterministic ids make retries idempotent. A
  // single-task Writing result is diagnostic only and is NOT synced as a
  // Writing band.
  try {
    if (typeof window !== 'undefined') {
      const funnelRecord = newRecord;
      void import('../services/firebaseSyncService')
        .then(({ firebaseSyncService }) => {
          const jobs: Array<Promise<boolean>> = [];
          const push = (
            module: 'listening' | 'reading' | 'writing' | 'speaking' | 'full_mock',
            band: number | null | undefined,
            metadata?: Record<string, unknown>
          ) => {
            if (typeof band !== 'number') return;
            jobs.push(
              firebaseSyncService.recordTestSubmission(
                module,
                funnelRecord.id,
                band,
                funnelRecord.correctCount || 0,
                funnelRecord.totalQuestions || 0,
                funnelRecord.elapsedSeconds || 0,
                { ...metadata, idempotencyId: `sub_${funnelRecord.id}_${module}` } as any
              )
            );
          };
          push('listening', funnelRecord.listeningBand);
          push('reading', funnelRecord.readingBand);
          if (
            funnelRecord.writingTasksCompleted === undefined ||
            funnelRecord.writingTasksCompleted >= 2
          ) {
            push('writing', funnelRecord.writingBand);
          }
          push('speaking', funnelRecord.speakingBand, {
            assessmentStatus: funnelRecord.speakingAssessmentStatus,
            pronunciationObservable: funnelRecord.speakingPronunciationObservable
          });
          if (isFullMockExamRecord(funnelRecord)) {
            push('full_mock', funnelRecord.overallBand);
          }
          return Promise.allSettled(jobs);
        })
        .catch(() => {
          // Offline / signed out: local history remains the source of truth.
        });
    }
  } catch {
    // Sync must never block saving the attempt itself.
  }

  // Log the completion into the single activity record (streak/XP/minutes).
  // CD mock and single-skill practice stay labelled separately; minutes only
  // from measured elapsed time, XP only with attempted evidence, and the
  // exam id makes retries/re-renders idempotent.
  try {
    const isMock =
      newRecord.examType === 'full_mock' ||
      newRecord.examType === 'incomplete_mock' ||
      newRecord.examType === 'partial_lrw';
    const attemptedCount =
      (typeof newRecord.totalQuestions === 'number' && newRecord.totalQuestions > 0
        ? newRecord.totalQuestions
        : 0) + ((newRecord.wordCount || 0) > 0 ? 1 : 0);
    recordCompletionActivity({
      source: isMock ? 'mock' : 'practice',
      completionId: examId,
      xp: isFullMockExamRecord(newRecord) ? XP_MOCK : XP_PRACTICE,
      elapsedSeconds: newRecord.elapsedSeconds,
      attemptedCount
    });
  } catch {
    // Activity logging must never block saving the attempt itself.
  }

  if (typeof window !== 'undefined') {
    if (isFullMockExamRecord(newRecord) && typeof newRecord.overallBand === 'number' && newRecord.overallBand > 0) {
      recordLabScoreAndCheckPersonalBest({
        labKey: 'mock_exam_overall',
        labLabel: 'Full Mock Exam',
        bandScore: newRecord.overallBand,
        historicalBestBand: prevBestOverall,
      });
    } else {
      const skillChecks: Array<{
        key: string;
        label: string;
        score: number | null | undefined;
        prev: number | null;
      }> = [
        { key: 'listening_lab', label: 'Listening Lab', score: newRecord.listeningBand, prev: prevBestListening },
        { key: 'reading_lab', label: 'Reading Lab', score: newRecord.readingBand, prev: prevBestReading },
        { key: 'writing_lab', label: 'Writing Lab', score: newRecord.writingBand, prev: prevBestWriting },
        { key: 'speaking_lab', label: 'Speaking Lab', score: newRecord.speakingBand, prev: prevBestSpeaking },
      ];
      for (const check of skillChecks) {
        if (typeof check.score === 'number' && check.score > 0) {
          recordLabScoreAndCheckPersonalBest({
            labKey: check.key,
            labLabel: check.label,
            bandScore: check.score,
            historicalBestBand: check.prev,
          });
        }
      }
    }
  }
}

export const BACKUP_SCOPE_LABEL =
  'Account backup: active account profile and progress only. ' +
  'Excludes passwords and credential verifiers, other accounts on this device, ' +
  'and device-only stores (drafts, vocab, badges, streak, mistake vault).';

export function exportAllUserData(): string {
  const currentUser = getActiveUser();
  // Only the active account is exported — never other accounts that happen
  // to share this device — and never any credential material.
  const users = currentUser
    ? [sanitizeUserForStorage(currentUser, { stripCredential: true })]
    : [];
  return JSON.stringify({
    exportedAt: new Date().toISOString(),
    scope: BACKUP_SCOPE_LABEL,
    activeUserId: currentUser?.id || null,
    users
  }, null, 2);
}

export function importUserData(jsonStr: string): boolean {
  try {
    const data = JSON.parse(jsonStr);
    if (data.users && Array.isArray(data.users)) {
      // Imported backups never write credential material to storage: a
      // legacy plaintext password becomes a verifier, an exported
      // verifier is dropped rather than trusted.
      const cleaned = data.users
        .filter((u: UserProfile) => u && typeof u === 'object' && u.id)
        .map((u: UserProfile) => {
          const hadPlaintext = typeof u.password === 'string' && u.password;
          const sanitized = sanitizeUserForStorage(u, {
            stripCredential: !hadPlaintext
          });
          return sanitized;
        });
      if (cleaned.length === 0) return false;
      data.users = cleaned;
      localStorage.setItem(USERS_DIR_KEY, JSON.stringify(cleaned));
      if (data.activeUserId) {
        localStorage.setItem(ACTIVE_USER_KEY, data.activeUserId);
      } else if (data.users[0]) {
        localStorage.setItem(ACTIVE_USER_KEY, data.users[0].id);
      }
      window.dispatchEvent(new CustomEvent('user_auth_updated'));
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export const TOP_WEAKNESS_STORAGE_KEY = 'bandsprint_top_weakness_v1';
export const TOP_WEAKNESS_UPDATED_EVENT = 'bandsprint_weakness_updated';

export interface StoredTopWeakness {
  label: string;
  source: 'writing' | 'speaking' | 'reading' | 'listening' | 'diagnostic';
  updatedAt: number;
  userId?: string | null;
}

export function setTopWeakness(
  label: string,
  source: StoredTopWeakness['source'] = 'writing'
): void {
  const clean = (label || '').trim();
  if (!clean) return;
  try {
    const active = getActiveUser();
    const record: StoredTopWeakness = {
      label: clean,
      source,
      updatedAt: Date.now(),
      userId: active?.id ?? null,
    };
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(TOP_WEAKNESS_STORAGE_KEY, JSON.stringify(record));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(TOP_WEAKNESS_UPDATED_EVENT, { detail: record }));
    }
  } catch {}
}

export function getTopWeakness(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(TOP_WEAKNESS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTopWeakness>;
    const active = getActiveUser();
    if (parsed.userId && parsed.userId !== active?.id) {
      return null;
    }
    return typeof parsed.label === 'string' && parsed.label.trim() ? parsed.label.trim() : null;
  } catch {
    return null;
  }
}

export function detectLowestWritingCriterion(
  scores: {
    ta?: number | null;
    cc?: number | null;
    lr?: number | null;
    gra?: number | null;
  },
  taskType: 1 | 2 = 2
): string | null {
  const candidates: Array<{ label: string; score: number }> = [];
  if (typeof scores.ta === 'number' && Number.isFinite(scores.ta)) {
    candidates.push({
      label: taskType === 1 ? 'Task 1 Task Achievement' : 'Task 2 Task Response',
      score: scores.ta,
    });
  }
  if (typeof scores.cc === 'number' && Number.isFinite(scores.cc)) {
    candidates.push({ label: 'Coherence & Cohesion', score: scores.cc });
  }
  if (typeof scores.lr === 'number' && Number.isFinite(scores.lr)) {
    candidates.push({ label: 'Lexical Resource', score: scores.lr });
  }
  if (typeof scores.gra === 'number' && Number.isFinite(scores.gra)) {
    candidates.push({ label: 'Grammatical Range & Accuracy', score: scores.gra });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.score - b.score);
  return candidates[0].label;
}

export function detectLowestSpeakingCriterion(scores: {
  fc?: number | null;
  lr?: number | null;
  gra?: number | null;
  pr?: number | null;
}): string | null {
  const candidates: Array<{ label: string; score: number }> = [];
  if (typeof scores.fc === 'number' && Number.isFinite(scores.fc)) {
    candidates.push({ label: 'Speaking Fluency & Coherence', score: scores.fc });
  }
  if (typeof scores.lr === 'number' && Number.isFinite(scores.lr)) {
    candidates.push({ label: 'Speaking Lexical Resource', score: scores.lr });
  }
  if (typeof scores.gra === 'number' && Number.isFinite(scores.gra)) {
    candidates.push({ label: 'Speaking Grammatical Range', score: scores.gra });
  }
  if (typeof scores.pr === 'number' && Number.isFinite(scores.pr)) {
    candidates.push({ label: 'Speaking Pronunciation', score: scores.pr });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.score - b.score);
  return candidates[0].label;
}

export function getUserScopedKey(baseKey: string, userId?: string | null): string {
  const uid = userId || getActiveUser()?.id || 'guest';
  return `${baseKey}_${uid}`;
}

export const GUEST_STORAGE_KEYS = [
  'ielts_sprint_mistake_vault_v1_guest',
  'bandsprint_spelling_progress_v1_guest',
  'bandsprint_bangla_pomodoro_sprint_v1_guest',
  'cdielts_session_data_guest',
  'bandsprint_cd_reading_exam_draft_v1_guest',
  'ielts_sprint_mistake_vault_guest_v1',
  'bandsprint_spelling_progress_guest_v1',
  'bandsprint_bangla_pomodoro_sprint_guest_v1'
];

export function hasGuestData(): boolean {
  if (typeof localStorage === 'undefined') return false;
  return GUEST_STORAGE_KEYS.some(k => {
    const raw = localStorage.getItem(k);
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.length > 0;
      if (parsed && typeof parsed === 'object') return Object.keys(parsed).length > 0;
      return Boolean(raw);
    } catch {
      return Boolean(raw);
    }
  });
}

export function claimGuestData(userId: string): void {
  if (typeof localStorage === 'undefined' || !userId) return;
  const mapping: Array<[string, string]> = [
    ['ielts_sprint_mistake_vault_v1_guest', `ielts_sprint_mistake_vault_v1_${userId}`],
    ['bandsprint_spelling_progress_v1_guest', `bandsprint_spelling_progress_v1_${userId}`],
    ['bandsprint_bangla_pomodoro_sprint_v1_guest', `bandsprint_bangla_pomodoro_sprint_v1_${userId}`],
    ['cdielts_session_data_guest', `cdielts_session_data_${userId}`],
    ['bandsprint_cd_reading_exam_draft_v1_guest', `bandsprint_cd_reading_exam_draft_v1_${userId}`],
    ['ielts_sprint_mistake_vault_guest_v1', `ielts_sprint_mistake_vault_v1_${userId}`],
    ['bandsprint_spelling_progress_guest_v1', `bandsprint_spelling_progress_v1_${userId}`],
    ['bandsprint_bangla_pomodoro_sprint_guest_v1', `bandsprint_bangla_pomodoro_sprint_guest_v1_${userId}`]
  ];
  for (const [guestKey, userKey] of mapping) {
    const raw = localStorage.getItem(guestKey);
    if (raw) {
      localStorage.setItem(userKey, raw);
      localStorage.removeItem(guestKey);
    }
  }
}

export function discardGuestData(): void {
  if (typeof localStorage === 'undefined') return;
  GUEST_STORAGE_KEYS.forEach(k => localStorage.removeItem(k));
}
