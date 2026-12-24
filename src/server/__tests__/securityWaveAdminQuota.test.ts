import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { serverDb, type ServerUser } from '../db.ts';
import {
  isVerifiedAdminUser,
  isReservedAdminEmail,
  findOrCreateGoogleUser,
  findOrCreateFirebaseUser,
  hashPassword,
  verifyPassword,
  needsPasswordRehash,
  PASSWORD_PBKDF2_ITERATIONS,
  LEGACY_PASSWORD_PBKDF2_ITERATIONS
} from '../auth.ts';
import { createAuthRouter } from '../routes/authRoutes.ts';
import { createAnalyticsRouter } from '../routes/analyticsRoutes.ts';
import {
  consumeQuota,
  resetQuotaCountersForTests,
  pruneDiskCacheToSizeCap,
  createConcurrencyLimiter
} from '../quota.ts';
import { generateContentWithFallback } from '../ai/geminiModelPolicy.ts';

const ADMIN_EMAIL = 'security-wave-admin@example.com';

function makeUser(overrides: Partial<ServerUser>): ServerUser {
  const now = Date.now();
  return {
    id: `usr_sec_${crypto.randomBytes(4).toString('hex')}`,
    email: `user-${crypto.randomBytes(3).toString('hex')}@example.com`,
    name: 'Security Test',
    createdAt: now,
    updatedAt: now,
    ...overrides
  };
}

describe('Security wave — admin impersonation, quota, PBKDF2, sessions', () => {
  let prevAdminEmails: string | undefined;
  let snapshot: string;
  let originalPersistSync: any;

  before(() => {
    prevAdminEmails = process.env.ADMIN_EMAILS;
    process.env.ADMIN_EMAILS = ADMIN_EMAIL;
    snapshot = JSON.stringify(serverDb.data);
    originalPersistSync = (serverDb as any).persistSync;
    if ((serverDb as any).saveTimeout) {
      clearTimeout((serverDb as any).saveTimeout);
      (serverDb as any).saveTimeout = null;
    }
    (serverDb as any).persistSync = () => {};
  });

  after(() => {
    if (prevAdminEmails === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = prevAdminEmails;
    serverDb.data = JSON.parse(snapshot);
    (serverDb as any).persistSync = originalPersistSync;
    resetQuotaCountersForTests();
  });

  it('admin requires allowlisted email + verified email + non-password provider', () => {
    assert.equal(isReservedAdminEmail(ADMIN_EMAIL.toUpperCase()), true);
    assert.equal(isReservedAdminEmail('someone@example.com'), false);
    // Password squat: allowlisted email only.
    assert.equal(isVerifiedAdminUser(makeUser({ email: ADMIN_EMAIL })), false);
    // Verified flag but no provider identity.
    assert.equal(
      isVerifiedAdminUser(makeUser({ email: ADMIN_EMAIL, emailVerified: true })),
      false
    );
    // Provider identity but unverified email.
    assert.equal(
      isVerifiedAdminUser(makeUser({ email: ADMIN_EMAIL, googleId: 'g-1' })),
      false
    );
    assert.equal(
      isVerifiedAdminUser(
        makeUser({ email: ADMIN_EMAIL, emailVerified: true, googleId: 'g-1' })
      ),
      true
    );
    assert.equal(
      isVerifiedAdminUser(
        makeUser({ email: ADMIN_EMAIL, emailVerified: true, firebaseUid: 'fb-1' })
      ),
      true
    );
    // Verified provider user who is not allowlisted.
    assert.equal(
      isVerifiedAdminUser(
        makeUser({ email: 'other@example.com', emailVerified: true, googleId: 'g-2' })
      ),
      false
    );
  });

  it('register reserves ADMIN_EMAILS (403); normal register stores PBKDF2 iterations', async () => {
    const app = express();
    app.use(express.json());
    app.use(
      '/api/auth',
      createAuthRouter({
        extractAuthUser: () => null,
        checkRateLimit: () => true,
        authRateLimitMap: new Map(),
        allowedOrigins: [],
        devOrigins: []
      })
    );
    const server = app.listen(0);
    try {
      const port = (server.address() as any).port;
      const post = (route: string, body: unknown) =>
        fetch(`http://127.0.0.1:${port}${route}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });

      const squat = await post('/api/auth/register', {
        name: 'Attacker',
        email: ADMIN_EMAIL,
        password: 'attacker-password-1'
      });
      assert.equal(squat.status, 403);
      assert.equal((await squat.json()).code, 'ADMIN_EMAIL_RESERVED');
      assert.equal(serverDb.findUserByEmail(ADMIN_EMAIL), null);

      const email = `sec-wave-${Date.now()}@example.com`;
      const ok = await post('/api/auth/register', {
        name: 'Student',
        email,
        password: 'student-password-1'
      });
      assert.equal(ok.status, 200);
      const stored = serverDb.findUserByEmail(email);
      assert.equal(stored?.passwordIterations, PASSWORD_PBKDF2_ITERATIONS);

      // Pre-existing squatted admin password account cannot log in.
      const squatHash = hashPassword('squat-password-1');
      serverDb.saveUser(
        makeUser({
          email: ADMIN_EMAIL,
          passwordHash: squatHash.hash,
          passwordSalt: squatHash.salt,
          passwordIterations: squatHash.iterations
        })
      );
      const squatLogin = await post('/api/auth/login', {
        email: ADMIN_EMAIL,
        password: 'squat-password-1'
      });
      assert.equal(squatLogin.status, 403);

      // Legacy-iteration hash verifies and is upgraded on login.
      const legacyEmail = `legacy-${Date.now()}@example.com`;
      const legacySalt = crypto.randomBytes(16).toString('hex');
      const legacyHash = crypto
        .pbkdf2Sync('legacy-password-1', legacySalt, LEGACY_PASSWORD_PBKDF2_ITERATIONS, 64, 'sha512')
        .toString('hex');
      serverDb.saveUser(
        makeUser({ email: legacyEmail, passwordHash: legacyHash, passwordSalt: legacySalt })
      );
      const legacyLogin = await post('/api/auth/login', {
        email: legacyEmail,
        password: 'legacy-password-1'
      });
      assert.equal(legacyLogin.status, 200);
      assert.equal(
        serverDb.findUserByEmail(legacyEmail)?.passwordIterations,
        PASSWORD_PBKDF2_ITERATIONS
      );
    } finally {
      server.close();
    }
  });

  it('Google linking requires email_verified===true and revokes password + sessions', () => {
    const email = `link-google-${Date.now()}@example.com`;
    const pw = hashPassword('old-password-1');
    const existing = serverDb.saveUser(
      makeUser({
        email,
        passwordHash: pw.hash,
        passwordSalt: pw.salt,
        passwordIterations: pw.iterations
      })
    );
    const attackerSession = serverDb.createSession(existing.id);

    assert.throws(
      () =>
        findOrCreateGoogleUser({
          sub: 'google-sub-unverified',
          email,
          name: 'Unverified',
          email_verified: false
        }),
      /verify your email/
    );
    assert.throws(
      () =>
        findOrCreateGoogleUser({
          sub: 'google-sub-absent',
          email,
          name: 'Absent flag'
          // email_verified absent must not link either
        }),
      /verify your email/
    );
    // Failed links changed nothing.
    assert.ok(serverDb.findUserById(existing.id)?.passwordHash);
    assert.ok(serverDb.getSession(attackerSession.token));

    const linked = findOrCreateGoogleUser({
      sub: 'google-sub-verified',
      email,
      name: 'Real Owner',
      email_verified: true
    });
    assert.equal(linked.id, existing.id);
    assert.equal(linked.googleId, 'google-sub-verified');
    assert.equal(linked.emailVerified, true);
    assert.equal(linked.passwordHash, undefined);
    assert.equal(linked.passwordSalt, undefined);
    assert.equal(serverDb.getSession(attackerSession.token), null);

    // Unverified provider cannot claim a reserved admin email as a new account.
    process.env.ADMIN_EMAILS = `${ADMIN_EMAIL},unclaimed-admin@example.com`;
    try {
      assert.throws(
        () =>
          findOrCreateGoogleUser({
            sub: 'google-sub-admin-squat',
            email: 'unclaimed-admin@example.com',
            name: 'Squat',
            email_verified: false
          }),
        /reserved/
      );
      assert.equal(serverDb.findUserByEmail('unclaimed-admin@example.com'), null);
    } finally {
      process.env.ADMIN_EMAILS = ADMIN_EMAIL;
    }
  });

  it('Firebase linking requires verified email and revokes password + sessions', () => {
    const email = `link-firebase-${Date.now()}@example.com`;
    const pw = hashPassword('old-password-2');
    const existing = serverDb.saveUser(
      makeUser({
        email,
        passwordHash: pw.hash,
        passwordSalt: pw.salt,
        passwordIterations: pw.iterations
      })
    );
    const oldSession = serverDb.createSession(existing.id);

    assert.throws(
      () =>
        findOrCreateFirebaseUser({
          uid: 'fb-unverified-uid',
          email,
          emailVerified: false,
          signInProvider: 'password'
        }),
      /verify your email/
    );

    const linked = findOrCreateFirebaseUser({
      uid: 'fb-verified-uid',
      email,
      emailVerified: true,
      signInProvider: 'google.com',
      googleSub: 'google-sub-fb'
    });
    assert.equal(linked.id, existing.id);
    assert.equal(linked.firebaseUid, 'fb-verified-uid');
    assert.equal(linked.passwordHash, undefined);
    assert.equal(serverDb.getSession(oldSession.token), null);
  });

  it('admin router gate rejects password-squat admin, accepts verified provider admin', () => {
    const squat = makeUser({ email: ADMIN_EMAIL, passwordHash: 'x', passwordSalt: 'y' });
    const realAdmin = makeUser({
      email: ADMIN_EMAIL,
      emailVerified: true,
      googleId: 'g-admin'
    });
    let currentUser = squat;
    const bundle = createAnalyticsRouter({
      analyticsState: {
        totalVisits: 0,
        uniqueVisitors: [],
        totalLogins: 0,
        loggedInUsers: {},
        recentVisits: [],
        recentLogins: []
      },
      saveAnalytics: () => {},
      extractAuthUser: () => null,
      // Simulates the server.ts allowlist-only guard passing both users.
      requireAdminAuth: () =>
        ({ user: currentUser, session: { token: 't', userId: currentUser.id, createdAt: 0, expiresAt: 0 } }) as any
    });
    const mockRes = () => {
      const res: any = {
        statusCode: 200,
        body: null,
        status(code: number) {
          this.statusCode = code;
          return this;
        },
        json(body: unknown) {
          this.body = body;
          return this;
        },
        setHeader() {}
      };
      return res;
    };

    const denied = mockRes();
    bundle.handleGetAnalyticsStats({} as any, denied);
    assert.equal(denied.statusCode, 403);
    assert.equal(denied.body.code, 'ADMIN_VERIFIED_PROVIDER_REQUIRED');

    currentUser = realAdmin;
    const allowed = mockRes();
    bundle.handleGetAnalyticsStats({} as any, allowed);
    assert.equal(allowed.statusCode, 200);
  });

  it('PBKDF2: new iterations, legacy verify, malformed hash is false not throw', () => {
    const { hash, salt, iterations } = hashPassword('correct horse battery');
    assert.equal(iterations, PASSWORD_PBKDF2_ITERATIONS);
    assert.ok(iterations >= 200_000);
    assert.equal(verifyPassword('correct horse battery', hash, salt, iterations), true);
    assert.equal(verifyPassword('wrong', hash, salt, iterations), false);
    assert.equal(needsPasswordRehash(iterations), false);
    assert.equal(needsPasswordRehash(undefined), true);
    assert.equal(needsPasswordRehash(LEGACY_PASSWORD_PBKDF2_ITERATIONS), true);

    const legacySalt = crypto.randomBytes(16).toString('hex');
    const legacyHash = crypto
      .pbkdf2Sync('legacy-pw', legacySalt, LEGACY_PASSWORD_PBKDF2_ITERATIONS, 64, 'sha512')
      .toString('hex');
    assert.equal(verifyPassword('legacy-pw', legacyHash, legacySalt), true);
    assert.equal(verifyPassword('legacy-pw', 'abcd', legacySalt), false);
    assert.equal(verifyPassword('legacy-pw', legacyHash, legacySalt, 999_999_999), false);
  });

  it('sessions: expired pruned, per-user cap evicts oldest, deleteSessionsForUser revokes', () => {
    const user = serverDb.saveUser(makeUser({}));
    const now = Date.now();
    serverDb.data.sessions['expired-token'] = {
      token: 'expired-token',
      userId: user.id,
      createdAt: now - 100_000,
      expiresAt: now - 1
    };
    assert.ok(serverDb.pruneExpiredSessions(now) >= 1);
    assert.equal(serverDb.data.sessions['expired-token'], undefined);

    const tokens: string[] = [];
    for (let i = 0; i < 25; i++) {
      tokens.push(serverDb.createSession(user.id).token);
    }
    const live = Object.values(serverDb.data.sessions).filter((s) => s.userId === user.id);
    assert.equal(live.length, 20);
    assert.equal(serverDb.getSession(tokens[0]), null);
    assert.ok(serverDb.getSession(tokens[24]));

    const revoked = serverDb.deleteSessionsForUser(user.id);
    assert.equal(revoked, 20);
    assert.equal(
      Object.values(serverDb.data.sessions).filter((s) => s.userId === user.id).length,
      0
    );
  });

  it('quota: global + per-IP + per-user-daily caps, rejection consumes nothing', () => {
    const envKeys = [
      'AI_GLOBAL_PER_MINUTE_CAP',
      'AI_GLOBAL_DAILY_CAP',
      'AI_IP_PER_MINUTE_CAP',
      'AI_IP_DAILY_CAP',
      'AI_USER_DAILY_CAP'
    ];
    const prev = envKeys.map((k) => process.env[k]);
    try {
      process.env.AI_GLOBAL_PER_MINUTE_CAP = '100';
      process.env.AI_GLOBAL_DAILY_CAP = '3';
      process.env.AI_IP_PER_MINUTE_CAP = '2';
      process.env.AI_IP_DAILY_CAP = '100';
      process.env.AI_USER_DAILY_CAP = '2';
      resetQuotaCountersForTests();
      const now = Date.now();

      assert.equal(consumeQuota('ai', { ip: '1.2.3.4', userId: 'u1' }, { now }).allowed, true);
      assert.equal(consumeQuota('ai', { ip: '1.2.3.4', userId: 'u1' }, { now }).allowed, true);
      // Per-user daily (2) and per-IP minute (2) both full now.
      const denied = consumeQuota('ai', { ip: '1.2.3.4', userId: 'u1' }, { now });
      assert.equal(denied.allowed, false);
      assert.ok(denied.retryAfterSec >= 1);
      // A different user/IP still has room under the global daily cap (3),
      // proving the rejected request consumed no global quota.
      assert.equal(consumeQuota('ai', { ip: '5.6.7.8', userId: 'u2' }, { now }).allowed, true);
      // Global daily now exhausted for everyone.
      const globalDenied = consumeQuota('ai', { ip: '9.9.9.9', userId: 'u3' }, { now });
      assert.equal(globalDenied.allowed, false);
      assert.equal(globalDenied.reason, 'ai:global-daily');
      // Next day window resets.
      assert.equal(
        consumeQuota('ai', { ip: '9.9.9.9', userId: 'u3' }, { now: now + 25 * 3600_000 }).allowed,
        true
      );
    } finally {
      envKeys.forEach((k, i) => {
        if (prev[i] === undefined) delete process.env[k];
        else process.env[k] = prev[i];
      });
      resetQuotaCountersForTests();
    }
  });

  it('AI model layer enforces global quota before calling the provider', async () => {
    const prev = process.env.AI_GLOBAL_DAILY_CAP;
    try {
      process.env.AI_GLOBAL_DAILY_CAP = '1';
      resetQuotaCountersForTests();
      assert.equal(consumeQuota('ai', {}, { scopes: ['global'] }).allowed, true);
      let providerCalled = false;
      const outcome = await generateContentWithFallback({
        apiKey: 'test-key',
        contents: 'hello',
        generateFn: async () => {
          providerCalled = true;
          return { text: 'hi' } as any;
        }
      });
      assert.equal(providerCalled, false);
      assert.equal(outcome.ok, false);
      if (!outcome.ok) {
        assert.equal(outcome.errorCategory, 'quota_exhausted');
        assert.equal(outcome.httpStatus, 429);
      }
    } finally {
      if (prev === undefined) delete process.env.AI_GLOBAL_DAILY_CAP;
      else process.env.AI_GLOBAL_DAILY_CAP = prev;
      resetQuotaCountersForTests();
    }
  });

  it('TTS disk cache size cap evicts oldest audio, preserves analytics store', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bandsprint-cache-'));
    try {
      const write = (name: string, bytes: number, ageMs: number) => {
        const full = path.join(dir, name);
        fs.writeFileSync(full, Buffer.alloc(bytes, 1));
        const when = new Date(Date.now() - ageMs);
        fs.utimesSync(full, when, when);
      };
      write('oldest.mp3', 1000, 3000);
      write('oldest.meta.json', 100, 3000);
      write('newer.mp3', 1000, 1000);
      write('developer_analytics.json', 5000, 9000);
      write('keep.txt', 5000, 9000);

      const result = await pruneDiskCacheToSizeCap(dir, 1500);
      assert.equal(result.bytesBefore, 2100);
      assert.ok(result.bytesAfter <= 1500);
      assert.equal(fs.existsSync(path.join(dir, 'oldest.mp3')), false);
      assert.equal(fs.existsSync(path.join(dir, 'newer.mp3')), true);
      assert.equal(fs.existsSync(path.join(dir, 'developer_analytics.json')), true);
      assert.equal(fs.existsSync(path.join(dir, 'keep.txt')), true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('concurrency limiter bounds parallel work, queue, and task time', async () => {
    const limiter = createConcurrencyLimiter(1, 1);
    let releaseFirst!: () => void;
    const first = limiter.run(
      () => new Promise<string>((resolve) => (releaseFirst = () => resolve('first')))
    );
    const second = limiter.run(async () => 'second');
    await assert.rejects(limiter.run(async () => 'third'), /Too many/);
    releaseFirst();
    assert.equal(await first, 'first');
    assert.equal(await second, 'second');

    await assert.rejects(
      limiter.run(() => new Promise(() => {}), { timeoutMs: 20 }),
      /timed out/
    );
  });
});
