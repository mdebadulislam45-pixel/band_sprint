import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Server } from 'node:http';
import { app, extractAuthUser } from '../../../server.ts';
import { serverDb } from '../db.ts';
import { issueSignedSessionToken } from '../sessionToken.ts';
import {
  recordAudioOutcome,
  audioReliabilitySnapshot,
  resetAudioReliabilityCountersForTest
} from '../reliabilityCounters.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (p: string) => fs.readFileSync(path.join(repoRoot, p), 'utf8');

describe('Phase 4 — security headers, export/delete, reliability counters', () => {
  let server: Server;
  let base = '';
  const userId = `usr_phase4_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  let sessionToken = '';
  let signedToken = '';

  before(async () => {
    serverDb.saveUser({
      id: userId,
      email: 'phase4@example.test',
      name: 'Phase Four',
      passwordHash: 'SECRET_HASH_MUST_NOT_EXPORT',
      passwordSalt: 'SECRET_SALT_MUST_NOT_EXPORT',
      createdAt: Date.now(),
      updatedAt: Date.now()
    } as any);
    sessionToken = serverDb.createSession(userId).token;
    signedToken = issueSignedSessionToken(serverDb.findUserById(userId)!).token;
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });

  after(async () => {
    // Idempotent cleanup if an assertion failed before deletion.
    serverDb.deleteUserAccount(userId);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('health exposes aggregate audio counters with no per-request data', async () => {
    resetAudioReliabilityCountersForTest();
    recordAudioOutcome('tts', true, 'gemini-neural-tts');
    recordAudioOutcome('tts', false);
    recordAudioOutcome('listeningAudio', true, 'not-a-real-provider');
    const snap = audioReliabilitySnapshot();
    assert.equal(snap.tts.success, 1);
    assert.equal(snap.tts.error, 1);
    assert.equal(snap.tts.successRate, 0.5);
    assert.deepEqual(snap.listeningAudio.byProvider, { other: 1 });

    const res = await fetch(`${base}/api/health`);
    assert.equal(res.status, 200);
    // Security headers on API responses too.
    assert.match(res.headers.get('content-security-policy') || '', /frame-ancestors 'self'/);
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const body = await res.json();
    assert.equal(body.voice.reliability.tts.success, 1);
    assert.ok(!JSON.stringify(body.voice.reliability).includes(userId));
  });

  it('export requires auth, is no-store, and never leaks credential material', async () => {
    const anon = await fetch(`${base}/api/account/export`);
    assert.equal(anon.status, 401);
    assert.equal(anon.headers.get('cache-control'), 'no-store');

    const res = await fetch(`${base}/api/account/export`, {
      headers: { authorization: `Bearer ${sessionToken}` }
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.match(res.headers.get('content-disposition') || '', /attachment/);
    const text = await res.text();
    assert.ok(!text.includes('SECRET_HASH_MUST_NOT_EXPORT'));
    assert.ok(!text.includes('SECRET_SALT_MUST_NOT_EXPORT'));
    assert.ok(!text.includes(sessionToken));
    const body = JSON.parse(text);
    assert.equal(body.account.id, userId);
    assert.match(body.scope, /never exported/);
    assert.equal(body.sessions.activeCount, 1);
  });

  it('export is rate limited per user', async () => {
    let last = 0;
    for (let i = 0; i < 11; i++) {
      const res = await fetch(`${base}/api/account/export`, {
        headers: { authorization: `Bearer ${sessionToken}` }
      });
      last = res.status;
      await res.text();
    }
    assert.equal(last, 429);
  });

  it('delete requires typed confirmation, erases account, tombstone blocks resurrection', async () => {
    const noConfirm = await fetch(`${base}/api/account`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${sessionToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ confirmation: 'yes' })
    });
    assert.equal(noConfirm.status, 400);
    assert.ok(serverDb.findUserById(userId), 'account must survive unconfirmed delete');

    const res = await fetch(`${base}/api/account`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${sessionToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ confirmation: 'DELETE' })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.removed.account, 1);
    assert.match(body.note, /does not delete your Google\/Firebase\/Supabase sign-in identity/);
    assert.equal(serverDb.findUserById(userId), null);
    assert.equal(serverDb.isAccountDeleted(userId), true);

    // Neither the opaque session nor the pre-deletion signed token
    // (which would normally rehydrate the user) authenticates now.
    const after1 = await fetch(`${base}/api/account/export`, {
      headers: { authorization: `Bearer ${sessionToken}` }
    });
    assert.equal(after1.status, 401);
    assert.equal(
      extractAuthUser({ headers: { authorization: `Bearer ${signedToken}` } } as any),
      null,
      'signed token must not resurrect a deleted account'
    );

    // Fresh re-registration with the same id works, but the old signed
    // token stays revoked via the epoch bump.
    serverDb.saveUser({
      id: userId, email: 'phase4@example.test', name: 'Phase Four Again',
      createdAt: Date.now(), updatedAt: Date.now()
    } as any);
    assert.equal(serverDb.isAccountDeleted(userId), false);
    assert.equal(
      extractAuthUser({ headers: { authorization: `Bearer ${signedToken}` } } as any),
      null,
      'pre-deletion token must stay revoked after re-registration'
    );
    serverDb.deleteUserAccount(userId);
  });

  it('rate-limit gaps closed: listening synthesis + OAuth initiation/callback', () => {
    const server = read('server.ts');
    assert.match(server, /listening_prewarm_/);
    assert.match(server, /listening_mp3_/);
    const auth = read('src/server/routes/authRoutes.ts');
    assert.match(auth, /google_url_ip_/);
    assert.match(auth, /google_callback_ip_/);
  });

  it('static hosts carry security headers; HSTS is https/production only on server', () => {
    assert.match(read('netlify.toml'), /X-Frame-Options = "SAMEORIGIN"/);
    assert.match(read('vercel.json'), /Strict-Transport-Security/);
    const server = read('server.ts');
    assert.match(server, /isHttpsRequest \|\| process\.env\.NODE_ENV === 'production'/);
    assert.match(server, /upgrade-insecure-requests/);
  });

  it('UI offers full export + confirmed delete with honest provider limits', () => {
    const card = read('src/components/profile/DataBackupAndSyncCard.tsx');
    assert.match(card, /export-server-account-btn/);
    assert.match(card, /delete-account-confirm-input/);
    assert.match(card, /deleteCloudUserData/);
    assert.match(card, /does not delete your/);
  });
});
