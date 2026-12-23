import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// In-memory localStorage/window shims (must exist before userStorage use).
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  }
};
(globalThis as any).window = { dispatchEvent: () => true };
if (typeof (globalThis as any).CustomEvent === 'undefined') {
  (globalThis as any).CustomEvent = class {
    type: string;
    detail: any;
    constructor(type: string, opts?: { detail?: any }) {
      this.type = type;
      this.detail = opts?.detail;
    }
  };
}

import {
  registerUser,
  loginUser,
  logoutUser,
  getAllUsers,
  saveUser,
  exportAllUserData,
  importUserData,
  updateCurrentUserProfile,
  hasLocalCredential,
  verifyLocalPassword,
  createDefaultProgress,
  USERS_DIR_KEY,
  ACTIVE_USER_KEY,
  BACKUP_SCOPE_LABEL
} from '../../utils/userStorage';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const allStored = () => Array.from(store.values()).join('\n');

beforeEach(() => store.clear());

describe('Wave 3A — no plaintext passwords stored or exported', () => {
  it('register stores only a salted verifier; login requires the password', () => {
    const res = registerUser('Ayesha Rahman', 'ayesha@example.com', 7.5, 'Academic', 'UK', undefined, 'correct-horse-9');
    assert.equal(res.success, true);
    assert.ok(!allStored().includes('correct-horse-9'), 'plaintext must not be in storage');
    assert.equal(hasLocalCredential(res.user), true);
    assert.equal(verifyLocalPassword(res.user, 'correct-horse-9'), true);
    assert.equal(verifyLocalPassword(res.user, 'wrong-password'), false);

    logoutUser();
    assert.equal(loginUser('ayesha@example.com').success, false, 'no password must not sign in');
    assert.equal(loginUser('ayesha@example.com', 'wrong-password').success, false);
    assert.equal(loginUser('ayesha@example.com', 'correct-horse-9').success, true);
  });

  it('legacy plaintext is migrate-cleared on read, progress and password preserved', () => {
    const legacy = {
      id: 'usr_legacy_1',
      name: 'Legacy Student',
      email: 'legacy@example.com',
      password: 'legacy-pass-7',
      createdAt: 1,
      progress: { ...createDefaultProgress(8.0), wordsWrittenTotal: 210, streakDays: 4 }
    };
    store.set(USERS_DIR_KEY, JSON.stringify([legacy]));

    const users = getAllUsers();
    assert.ok(!allStored().includes('legacy-pass-7'), 'plaintext cleared from storage');
    assert.equal((users[0] as any).password, undefined);
    assert.equal(users[0].progress.wordsWrittenTotal, 210);
    assert.equal(loginUser('legacy@example.com').success, false);
    assert.equal(loginUser('legacy@example.com', 'legacy-pass-7').success, true);
  });

  it('saveUser and profile password change never persist plaintext', () => {
    const res = registerUser('Karim Uddin', 'karim@example.com', 7.0, 'Academic', 'UK', undefined, 'first-pass-1');
    assert.equal(res.success, true);
    saveUser({ ...res.user!, password: 'sneaky-pass-2' } as any);
    assert.ok(!allStored().includes('sneaky-pass-2'));
    // Existing verifier survives a rebuilt profile without the marker.
    const rebuilt = { ...res.user! } as any;
    delete rebuilt.localCredential;
    saveUser(rebuilt);
    assert.equal(hasLocalCredential(getAllUsers()[0]), true);

    updateCurrentUserProfile({ password: 'second-pass-3' });
    assert.ok(!allStored().includes('second-pass-3'));
    logoutUser();
    assert.equal(loginUser('karim@example.com', 'first-pass-1').success, false);
    assert.equal(loginUser('karim@example.com', 'second-pass-3').success, true);
  });

  it('passwordless local profile keeps its existing flow (no marker)', () => {
    const res = registerUser('Guest Local', 'guestlocal@example.com', 6.5, 'Academic', 'UK');
    assert.equal(res.success, true);
    assert.equal(hasLocalCredential(res.user), false);
    logoutUser();
    assert.equal(loginUser('guestlocal@example.com').success, true);
  });
});

describe('Wave 3A — backup scope and credentials', () => {
  it('export contains only the active account, no credential material, honest scope', () => {
    registerUser('First Student', 'first@example.com', 7.5, 'Academic', 'UK', undefined, 'first-secret-1');
    logoutUser();
    registerUser('Second Student', 'second@example.com', 7.0, 'Academic', 'UK', undefined, 'second-secret-2');

    const json = exportAllUserData();
    const parsed = JSON.parse(json);
    assert.equal(parsed.scope, BACKUP_SCOPE_LABEL);
    assert.match(parsed.scope, /Excludes passwords/);
    assert.equal(parsed.users.length, 1);
    assert.equal(parsed.users[0].email, 'second@example.com');
    assert.ok(!json.includes('first@example.com'), 'other account must not be exported');
    assert.ok(!json.includes('secret'), 'no password in export');
    assert.ok(!json.includes('localCredential'), 'no verifier in export');
    assert.ok(!json.includes('"verifier"'));
  });

  it('import of a legacy backup converts plaintext to a verifier, drops exported verifiers', () => {
    const legacyBackup = JSON.stringify({
      activeUserId: 'usr_imported_1',
      users: [{
        id: 'usr_imported_1', name: 'Imported', email: 'imported@example.com',
        password: 'imported-pass-5', createdAt: 1,
        progress: createDefaultProgress(7.5)
      }]
    });
    assert.equal(importUserData(legacyBackup), true);
    assert.ok(!allStored().includes('imported-pass-5'));
    logoutUser();
    assert.equal(loginUser('imported@example.com', 'imported-pass-5').success, true);

    const verifierBackup = JSON.stringify({
      activeUserId: 'usr_imported_2',
      users: [{
        id: 'usr_imported_2', name: 'Imported Two', email: 'imported2@example.com',
        localCredential: { kind: 'local-password-v1', salt: 'aa', verifier: 'bb', iterations: 1 },
        createdAt: 1, progress: createDefaultProgress(7.5)
      }]
    });
    assert.equal(importUserData(verifierBackup), true);
    assert.equal(hasLocalCredential(getAllUsers()[0]), false, 'imported verifier must not be trusted');
  });
});

describe('Wave 3A — D-1 ownerless data containment', () => {
  it('logout stashes drafts/history/badges/streak/vocab; next account cannot see them; owner gets them back', () => {
    const a = registerUser('Student A', 'a@example.com', 7.5, 'Academic', 'UK', undefined, 'a-password-1');
    assert.equal(a.success, true);
    const ownerless: Record<string, string> = {
      bandsprint_active_lab_drafts_v1: '{"writingTask2Draft":"A draft"}',
      cdielts_writing_draft: 'A cd draft',
      ielts_speaking_session_history_v1: '["A history"]',
      ielts_sprint_unlocked_badges_v2: '{"badge":1}',
      bandsprint_streak_v1: '{"streakDays":9}',
      bandsprint_vocab_progress_v1: '{"masteredVocabIds":["v1"]}',
      bandsprint_practice_10_21_drafts_v1: '{"paper":"A"}',
      'bandsprint_last_lab_set_v1_reading': 'set-a'
    };
    for (const [k, v] of Object.entries(ownerless)) store.set(k, v);
    store.set(`ielts_sprint_mistake_vault_v1_${a.user!.id}`, 'scoped-keep');
    store.set('ielts_sprint_mistake_vault_v1_guest', 'guest-keep');
    store.set('ielts_sprint_theme', 'dark');

    logoutUser();
    for (const k of Object.keys(ownerless)) {
      assert.equal(store.has(k), false, `${k} must not stay live after logout`);
    }
    assert.equal(store.get(`ielts_sprint_mistake_vault_v1_${a.user!.id}`), 'scoped-keep');
    assert.equal(store.get('ielts_sprint_mistake_vault_v1_guest'), 'guest-keep');
    assert.equal(store.get('ielts_sprint_theme'), 'dark');

    const b = registerUser('Student B', 'b@example.com', 7.0, 'Academic', 'UK', undefined, 'b-password-1');
    assert.equal(b.success, true);
    for (const k of Object.keys(ownerless)) {
      assert.equal(store.has(k), false, `${k} must not leak into account B`);
    }
    logoutUser();

    assert.equal(loginUser('a@example.com', 'a-password-1').success, true);
    for (const [k, v] of Object.entries(ownerless)) {
      assert.equal(store.get(k), v, `${k} restored for returning owner`);
    }
    assert.equal(store.get(ACTIVE_USER_KEY), a.user!.id);
  });
});

describe('Wave 3A — honest sync check and local fallback (source guards)', () => {
  it('Check Sync uses a real cloud check, never the nonexistent push or fake success', () => {
    const card = read('src/components/profile/DataBackupAndSyncCard.tsx');
    assert.doesNotMatch(card, /pushUserProgress/);
    assert.doesNotMatch(card, /Sync check complete/);
    assert.doesNotMatch(card, /full JSON backup/);
    assert.match(card, /checkCloudSync\(\)/);
    assert.match(card, /BACKUP_SCOPE_LABEL/);
    const sync = read('src/services/firebaseSyncService.ts');
    assert.match(sync, /getDocFromServer/);
    assert.match(sync, /status: 'signed-out'/);
  });

  it('ProductionAuthModal local fallback verifies the marker, never compares plaintext', () => {
    const modal = read('src/components/auth/ProductionAuthModal.tsx');
    assert.doesNotMatch(modal, /localMatch\.password/);
    assert.match(modal, /verifyLocalPassword\(localMatch, password\)/);
  });
});
