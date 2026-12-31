import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Server } from 'node:http';
import {
  aiQuotaUnitsForPath,
  isAllowedPushEndpoint,
  parseTrustProxyHops,
  ProviderMintRateLimiter,
  resolveTrustedClientIp,
} from '../securityGuards.ts';
import { isValidPushSubscription, sendWebPush, b64url } from '../pushService.ts';
import { createPushRouter } from '../routes/pushRoutes.ts';
import {
  createExamSessionRouter,
  createMemoryExamDeadlineStore,
  EXAM_STAGE_MAX_DURATION_SEC,
  issueExamSessionToken,
  verifyExamSessionToken,
} from '../routes/examSessionRoutes.ts';
import {
  recordInteractionOwnerForTests,
  resolveVerifiedPreviousInteractionId,
} from '../ai/geminiSmartServices.ts';
import { enforceQuota, resetQuotaCountersForTests } from '../quota.ts';
import { serverDb } from '../db.ts';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

function receiverKeys() {
  const ua = crypto.createECDH('prime256v1');
  ua.generateKeys();
  return { p256dh: b64url(ua.getPublicKey()), auth: b64url(crypto.randomBytes(16)) };
}

function vapidEnv() {
  const ua = crypto.createECDH('prime256v1');
  ua.generateKeys();
  process.env.VAPID_PUBLIC_KEY = b64url(ua.getPublicKey());
  process.env.VAPID_PRIVATE_KEY = b64url(ua.getPrivateKey());
}

async function withServer(
  app: express.Express,
  run: (base: string) => Promise<void>
): Promise<void> {
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as { port: number };
  try {
    await run(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const postJson = (base: string, urlPath: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${base}${urlPath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

// ---------------------------------------------------------------- push SSRF
describe('priority security 2026-12-31: push endpoint SSRF allowlist', () => {
  it('allows only real push-service hosts over https', () => {
    for (const ok of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://db5p.notify.windows.com/?token=abc',
      'https://web.push.apple.com/Qabc',
      'https://fcm.googleapis.com:443/fcm/send/abc',
    ]) assert.equal(isAllowedPushEndpoint(ok), true, ok);
    for (const bad of [
      'https://push.example.com/1',
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://169.254.169.254/latest/meta-data/',
      'https://127.0.0.1/admin',
      'https://[::1]/admin',
      'https://fcm.googleapis.com.evil.com/fcm/send/abc',
      'https://evil-fcm.googleapis.com.attacker.io/x',
      'https://user:pass@fcm.googleapis.com/fcm/send/abc',
      'https://fcm.googleapis.com:8443/fcm/send/abc',
      'https://push.services.mozilla.com/wpush/v2/abc', // bare suffix, no subdomain
      'not a url',
      '',
      undefined,
    ]) assert.equal(isAllowedPushEndpoint(bad), false, String(bad));
  });

  it('operator extra hosts come from server env only', () => {
    const env = { PUSH_ENDPOINT_ALLOWED_HOSTS: 'push.corp.example, .push.vendor.example' } as NodeJS.ProcessEnv;
    assert.equal(isAllowedPushEndpoint('https://push.corp.example/x', env), true);
    assert.equal(isAllowedPushEndpoint('https://a.push.vendor.example/x', env), true);
    assert.equal(isAllowedPushEndpoint('https://push.vendor.example/x', env), false);
  });

  it('isValidPushSubscription rejects arbitrary https endpoints', () => {
    const keys = receiverKeys();
    assert.equal(isValidPushSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys }), true);
    assert.equal(isValidPushSubscription({ endpoint: 'https://internal.example/admin', keys }), false);
  });

  it('sendWebPush never fetches a non-allowlisted stored endpoint, and forbids redirects', async () => {
    vapidEnv();
    try {
      let calls = 0;
      let seenInit: any = null;
      const fetchImpl = (async (_url: any, init: any) => {
        calls += 1;
        seenInit = init;
        return new Response(null, { status: 201 });
      }) as typeof fetch;
      const evil = await sendWebPush(
        { userId: 'u1', endpoint: 'https://169.254.169.254/latest/', keys: receiverKeys(), createdAt: 0, updatedAt: 0 },
        { title: 't', body: 'b' },
        fetchImpl
      );
      assert.equal(evil.ok, false);
      assert.equal(evil.error, 'PUSH_ENDPOINT_NOT_ALLOWED');
      assert.equal(calls, 0, 'no outbound request to SSRF target');

      const good = await sendWebPush(
        { userId: 'u1', endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys: receiverKeys(), createdAt: 0, updatedAt: 0 },
        { title: 't', body: 'b' },
        fetchImpl
      );
      assert.equal(good.ok, true);
      assert.equal(calls, 1);
      assert.equal(seenInit.redirect, 'error');
    } finally {
      delete process.env.VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;
    }
  });
});

// ------------------------------------------------------- push hijacking
describe('priority security 2026-12-31: push subscription ownership', () => {
  let snapshot: string;
  let originalPersist: any;

  before(() => {
    snapshot = JSON.stringify(serverDb.data.pushSubscriptions || {});
    originalPersist = (serverDb as any).persistSync;
    (serverDb as any).persistSync = () => {};
    if ((serverDb as any).saveTimeout) {
      clearTimeout((serverDb as any).saveTimeout);
      (serverDb as any).saveTimeout = null;
    }
    serverDb.data.pushSubscriptions = {};
  });
  after(() => {
    serverDb.data.pushSubscriptions = JSON.parse(snapshot);
    (serverDb as any).persistSync = originalPersist;
  });

  it('db: another user cannot rebind or delete an endpoint', () => {
    const endpoint = 'https://fcm.googleapis.com/fcm/send/device1';
    const keys = receiverKeys();
    assert.equal(serverDb.savePushSubscription({ userId: 'owner', endpoint, keys, createdAt: 1, updatedAt: 1 }), true);
    assert.equal(
      serverDb.savePushSubscription({ userId: 'attacker', endpoint, keys: receiverKeys(), createdAt: 2, updatedAt: 2 }),
      false
    );
    const rows = serverDb.listPushSubscriptionsForUser('owner');
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].keys, keys, 'owner keys unchanged after hijack attempt');
    assert.equal(serverDb.listPushSubscriptionsForUser('attacker').length, 0);
    assert.equal(serverDb.deletePushSubscription(endpoint, 'attacker'), false);
    assert.equal(serverDb.deletePushSubscription(endpoint, 'owner'), true);
  });

  it('routes: subscribe binds to auth user, conflict 409, unsubscribe is owner-only', async () => {
    vapidEnv();
    try {
      const app = express();
      app.use(express.json());
      app.use('/api/push', createPushRouter({
        extractAuthUser: (req: any) => {
          const id = req.get('x-test-user');
          return id ? { user: { id }, session: {} } as any : null;
        },
      }));
      const endpoint = 'https://fcm.googleapis.com/fcm/send/route-device';
      await withServer(app, async (base) => {
        // Anonymous cannot subscribe.
        let res = await postJson(base, '/api/push/subscribe', { subscription: { endpoint, keys: receiverKeys() } });
        assert.equal(res.status, 401);
        // SSRF endpoint rejected even when authenticated.
        res = await postJson(base, '/api/push/subscribe',
          { subscription: { endpoint: 'https://169.254.169.254/', keys: receiverKeys() } },
          { 'x-test-user': 'alice' });
        assert.equal(res.status, 400);
        // Owner subscribes.
        res = await postJson(base, '/api/push/subscribe',
          { subscription: { endpoint, keys: receiverKeys() } }, { 'x-test-user': 'alice' });
        assert.equal(res.status, 200);
        // Attacker cannot hijack the same endpoint.
        res = await postJson(base, '/api/push/subscribe',
          { subscription: { endpoint, keys: receiverKeys() } }, { 'x-test-user': 'mallory' });
        assert.equal(res.status, 409);
        // Attacker unsubscribe removes nothing.
        res = await postJson(base, '/api/push/unsubscribe', { endpoint }, { 'x-test-user': 'mallory' });
        assert.equal((await res.json()).removed, false);
        assert.equal(serverDb.listPushSubscriptionsForUser('alice').length, 1);
      });
    } finally {
      delete process.env.VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;
    }
  });
});

// ------------------------------------------------- Gemini interaction owner
describe('priority security 2026-12-31: Gemini interaction ownership fail-closed', () => {
  it('unknown, foreign and malformed ids are dropped; own id is honoured', () => {
    recordInteractionOwnerForTests('int-owned-1', 'user_alice');
    assert.equal(resolveVerifiedPreviousInteractionId('int-owned-1', 'user_alice'), 'int-owned-1');
    assert.equal(resolveVerifiedPreviousInteractionId('int-owned-1', 'user_mallory'), undefined);
    // The old fail-open case: an id this process never recorded.
    assert.equal(resolveVerifiedPreviousInteractionId('int-never-recorded', 'user_alice'), undefined);
    assert.equal(resolveVerifiedPreviousInteractionId('', 'user_alice'), undefined);
    assert.equal(resolveVerifiedPreviousInteractionId(undefined, 'user_alice'), undefined);
    assert.equal(resolveVerifiedPreviousInteractionId(42, 'user_alice'), undefined);
    assert.equal(resolveVerifiedPreviousInteractionId('x'.repeat(600), 'user_alice'), undefined);
  });

  it('handler uses the fail-closed resolver and history fallback', () => {
    const src = read('src/server/ai/geminiSmartServices.ts');
    assert.match(src, /resolveVerifiedPreviousInteractionId\(\s*previousInteractionId/);
    assert.doesNotMatch(src, /recordedOwner && recordedOwner\.ownerKey !== ownerKey/);
    assert.match(src, /droppedPrevInteractionId && sanitizedHistory\.length > 0/);
  });
});

// ------------------------------------------------------ exam deadline
describe('priority security 2026-12-31: server-controlled exam deadline', () => {
  const NOW = 1_800_000_000_000;

  function examApp(nowRef: { now: number }) {
    const app = express();
    app.use(express.json());
    app.use('/api', createExamSessionRouter({
      extractAuthUser: (req: any) => {
        const id = req.get('x-test-user');
        return id ? { user: { id } } : null;
      },
      now: () => nowRef.now,
      store: createMemoryExamDeadlineStore(),
    }));
    return app;
  }

  it('duration is clamped to the canonical stage cap; omitted = canonical', async () => {
    const nowRef = { now: NOW };
    await withServer(examApp(nowRef), async (base) => {
      let res = await postJson(base, '/api/exam-session',
        { stage: 'listening', sessionId: 's1', durationSec: 3 * 60 * 60 }, { 'x-test-user': 'alice' });
      assert.equal(res.status, 200);
      let body = await res.json();
      assert.equal(body.deadlineAt, NOW + EXAM_STAGE_MAX_DURATION_SEC.listening * 1000);
      assert.equal(body.reused, false);

      res = await postJson(base, '/api/exam-session',
        { stage: 'reading', sessionId: 's2' }, { 'x-test-user': 'alice' });
      body = await res.json();
      assert.equal(body.deadlineAt, NOW + 3600_000);

      // Shorter-than-cap request honoured (backward compatible).
      res = await postJson(base, '/api/exam-session',
        { stage: 'writing', sessionId: 's3', durationSec: 600 }, { 'x-test-user': 'alice' });
      body = await res.json();
      assert.equal(body.deadlineAt, NOW + 600_000);
    });
  });

  it('re-requesting can never extend: same token and deadline returned', async () => {
    const nowRef = { now: NOW };
    await withServer(examApp(nowRef), async (base) => {
      const first = await (await postJson(base, '/api/exam-session',
        { stage: 'reading', sessionId: 'exam-1', durationSec: 3600 }, { 'x-test-user': 'alice' })).json();
      nowRef.now = NOW + 30 * 60_000; // half an hour later, ask again for full time
      const second = await (await postJson(base, '/api/exam-session',
        { stage: 'reading', sessionId: 'exam-1', durationSec: 3600 }, { 'x-test-user': 'alice' })).json();
      assert.equal(second.token, first.token);
      assert.equal(second.deadlineAt, first.deadlineAt);
      assert.equal(second.reused, true);
    });
  });

  it('verify-submission is auth- and owner-bound; late is judged by server clock', async () => {
    const nowRef = { now: NOW };
    await withServer(examApp(nowRef), async (base) => {
      const issued = await (await postJson(base, '/api/exam-session',
        { stage: 'speaking', sessionId: 'exam-2', durationSec: 60 }, { 'x-test-user': 'alice' })).json();

      // Anonymous verify rejected.
      let res = await postJson(base, '/api/exam-session/verify-submission', { token: issued.token });
      assert.equal(res.status, 401);
      // Another user cannot verify Alice's token.
      res = await postJson(base, '/api/exam-session/verify-submission',
        { token: issued.token }, { 'x-test-user': 'mallory' });
      assert.equal(res.status, 403);
      assert.equal((await res.json()).reason, 'owner_mismatch');
      // Session mismatch rejected.
      res = await postJson(base, '/api/exam-session/verify-submission',
        { token: issued.token, sessionId: 'other' }, { 'x-test-user': 'alice' });
      assert.equal(res.status, 403);
      // On time for the owner.
      res = await postJson(base, '/api/exam-session/verify-submission',
        { token: issued.token, sessionId: 'exam-2', stage: 'speaking' }, { 'x-test-user': 'alice' });
      assert.equal(res.status, 200);
      assert.equal((await res.json()).ok, true);
      // Past deadline + grace: server clock says late.
      nowRef.now = NOW + 60_000 + 121_000;
      res = await postJson(base, '/api/exam-session/verify-submission',
        { token: issued.token }, { 'x-test-user': 'alice' });
      assert.equal(res.status, 422);
      assert.equal((await res.json()).reason, 'past_deadline');
    });
  });

  it('token issuance itself clamps over-cap durations', () => {
    const { claims } = issueExamSessionToken({
      secret: 'test-secret-at-least-32-characters-long',
      now: NOW, durationSec: 999_999, stage: 'speaking', sessionId: 'x', subject: 'alice',
    });
    assert.equal(claims.deadlineAt - claims.iat, EXAM_STAGE_MAX_DURATION_SEC.speaking * 1000);
    assert.ok(verifyExamSessionToken(
      issueExamSessionToken({
        secret: 'test-secret-at-least-32-characters-long',
        now: NOW, durationSec: 60, stage: 'speaking', sessionId: 'x', subject: 'alice',
      }).token,
      { secret: 'test-secret-at-least-32-characters-long', now: NOW }
    ));
  });
});

// ------------------------------------------------------ AI daily quota
describe('priority security 2026-12-31: per-user daily AI quota', () => {
  it('classifier covers paid AI POSTs and excludes already-quota/TTS paths', () => {
    for (const p of [
      '/api/evaluate-writing', '/api/evaluate-speaking-turn', '/api/tutor/chat',
      '/api/ai/chat', '/api/mentor/explain', '/api/ai/transcribe', '/api/ai/live-voice',
      '/api/ai/smart-coach', '/api/writing/deep-evaluate', '/api/writing/sentence-upgrade',
      '/api/evaluate-pronunciation', '/api/grammar-feedback/writing',
      '/api/ai/reading/generate', '/api/ai/listening/revalidate/draft1',
      '/api/ai/generate-speaking-pilot', '/api/did/streams', '/api/did/streams/s1/talk',
    ]) assert.ok(aiQuotaUnitsForPath('POST', p) !== null, p);
    for (const p of [
      '/api/ai/interactions-chat', // enforces quota itself
      '/api/ai/decisions/evaluate', // enforces quota itself
      '/api/questions/generate-verified-drill', // enforces quota itself
      '/api/tts', '/api/tts/dialogue', '/api/listening-audio/x/y.mp3',
      '/api/auth/login', '/api/push/subscribe', '/api/exam-session',
    ]) assert.equal(aiQuotaUnitsForPath('POST', p), null, p);
    assert.equal(aiQuotaUnitsForPath('GET', '/api/evaluate-writing'), null);
  });

  it('enforceQuota returns an honest 429 once the daily user cap is hit', () => {
    const prev = process.env.AI_USER_DAILY_CAP;
    process.env.AI_USER_DAILY_CAP = '3';
    resetQuotaCountersForTests();
    try {
      const mk = () => {
        const out: any = { headers: {} };
        const res = {
          setHeader: (k: string, v: string) => { out.headers[k] = v; },
          status: (code: number) => { out.code = code; return { json: (b: any) => { out.body = b; } }; },
        };
        return { out, res };
      };
      for (let i = 0; i < 3; i++) {
        const { res } = mk();
        assert.equal(enforceQuota({ ip: '10.0.0.1' }, res as any, 'ai',
          { userId: 'quota-user', units: 1, scopes: ['ip', 'user'] }), true);
      }
      const { out, res } = mk();
      assert.equal(enforceQuota({ ip: '10.0.0.1' }, res as any, 'ai',
        { userId: 'quota-user', units: 1, scopes: ['ip', 'user'] }), false);
      assert.equal(out.code, 429);
      assert.equal(out.body.code, 'QUOTA_EXCEEDED');
      assert.equal(out.body.quota, 'ai:user-daily');
      assert.ok(Number(out.headers['Retry-After']) > 0);
      // A different user is unaffected.
      const other = mk();
      assert.equal(enforceQuota({ ip: '10.0.0.2' }, other.res as any, 'ai',
        { userId: 'other-user', units: 1, scopes: ['ip', 'user'] }), true);
    } finally {
      if (prev === undefined) delete process.env.AI_USER_DAILY_CAP;
      else process.env.AI_USER_DAILY_CAP = prev;
      resetQuotaCountersForTests();
    }
  });

  it('server.ts wires the quota middleware before AI handlers', () => {
    const src = read('server.ts');
    assert.match(src, /aiQuotaUnitsForPath\(req\.method, req\.path\)/);
    assert.match(src, /enforceQuota\(req, res, 'ai', \{ userId: auth\.user\.id, units, scopes: \['ip', 'user'\] \}\)/);
  });
});

// ------------------------------------------------- provider-token minting
describe('priority security 2026-12-31: provider-token mint rate limit', () => {
  it('failure lockout and attempt ceiling are per-IP', () => {
    const limiter = new ProviderMintRateLimiter({ maxAttempts: 5, maxFailures: 3, windowMs: 60_000 });
    const now = 1_000_000;
    for (let i = 0; i < 3; i++) {
      assert.equal(limiter.tryAttempt('1.2.3.4', now + i), true);
      limiter.recordFailure('1.2.3.4', now + i);
    }
    assert.equal(limiter.tryAttempt('1.2.3.4', now + 10), false, 'locked out after failures');
    assert.equal(limiter.tryAttempt('5.6.7.8', now + 10), true, 'other IP unaffected');
    // Window expiry restores access.
    assert.equal(limiter.tryAttempt('1.2.3.4', now + 61_000), true);

    const attempts = new ProviderMintRateLimiter({ maxAttempts: 2, maxFailures: 100, windowMs: 60_000 });
    assert.equal(attempts.tryAttempt('9.9.9.9', now), true);
    assert.equal(attempts.tryAttempt('9.9.9.9', now), true);
    assert.equal(attempts.tryAttempt('9.9.9.9', now), false);
  });

  it('server mint + phone mint are wired to limiters', () => {
    const server = read('server.ts');
    assert.match(server, /providerMintRateLimiter\.tryAttempt\(mintIp\)/);
    assert.match(server, /providerMintRateLimiter\.recordFailure\(mintIp\)/);
    assert.match(server, /recordSessionMintOutcome\(res, 'rate-limited'/);
    const auth = read('src/server/routes/authRoutes.ts');
    assert.match(auth, /phone_mint_ip_/);
  });
});

// ------------------------------------------------------ WS XFF spoofing
describe('priority security 2026-12-31: WS X-Forwarded-For trust', () => {
  it('hops=0 ignores XFF entirely', () => {
    assert.equal(resolveTrustedClientIp({
      remoteAddress: '203.0.113.9', forwardedFor: '1.1.1.1', trustProxyHops: 0,
    }), '203.0.113.9');
  });

  it('hops=1 believes only the last XFF entry (proxy-appended), not spoofed leftmost', () => {
    assert.equal(resolveTrustedClientIp({
      remoteAddress: '10.0.0.1',
      forwardedFor: '1.1.1.1, 198.51.100.7',
      trustProxyHops: 1,
    }), '198.51.100.7');
    assert.equal(resolveTrustedClientIp({
      remoteAddress: '10.0.0.1', forwardedFor: '198.51.100.7', trustProxyHops: 1,
    }), '198.51.100.7');
  });

  it('hops=2 walks two trusted entries; garbage falls back to remote', () => {
    assert.equal(resolveTrustedClientIp({
      remoteAddress: '10.0.0.2',
      forwardedFor: '1.1.1.1, 198.51.100.7, 10.0.0.1',
      trustProxyHops: 2,
    }), '198.51.100.7');
    assert.equal(resolveTrustedClientIp({
      remoteAddress: '203.0.113.9', forwardedFor: 'not-an-ip, also-bad', trustProxyHops: 1,
    }), '203.0.113.9');
    assert.equal(resolveTrustedClientIp({
      remoteAddress: '::ffff:203.0.113.9', forwardedFor: null, trustProxyHops: 1,
    }), '203.0.113.9');
  });

  it('parseTrustProxyHops defaults to 1 and honours explicit config', () => {
    assert.equal(parseTrustProxyHops({} as NodeJS.ProcessEnv), 1);
    assert.equal(parseTrustProxyHops({ TRUST_PROXY_HOPS: '0' } as NodeJS.ProcessEnv), 0);
    assert.equal(parseTrustProxyHops({ TRUST_PROXY_HOPS: '2' } as NodeJS.ProcessEnv), 2);
    assert.equal(parseTrustProxyHops({ TRUST_PROXY_HOPS: 'junk' } as NodeJS.ProcessEnv), 1);
    assert.equal(parseTrustProxyHops({ TRUST_PROXY_HOPS: '99' } as NodeJS.ProcessEnv), 5);
  });

  it('WS upgrade + Express share the trust-proxy config; leftmost XFF is gone', () => {
    const gemini = read('src/server/ai/geminiSmartServices.ts');
    assert.match(gemini, /resolveTrustedClientIp\(\{/);
    assert.doesNotMatch(gemini, /\['x-forwarded-for'\][^\n]*split\(','\)\[0\]/);
    const server = read('server.ts');
    assert.match(server, /app\.set\('trust proxy', TRUST_PROXY_HOPS === 0 \? false : TRUST_PROXY_HOPS\)/);
  });
});
