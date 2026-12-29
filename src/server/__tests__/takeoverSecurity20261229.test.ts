import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';
import type { Server } from 'node:http';
import { createSupabaseSync } from '../supabaseSync.ts';
import { resolveSessionSecret, sessionSecretSource } from '../sessionToken.ts';
import { resolveExamSessionSecret } from '../routes/examSessionRoutes.ts';
import { createStaticCompressionMiddleware } from '../compression.ts';
import {
  createQuestionRouter,
  isPublicExamListable,
  resolveExamPublication
} from '../routes/questionRoutes.ts';
import { createAuthRouter } from '../routes/authRoutes.ts';
import { serverDb, type ServerUser } from '../db.ts';

const read = (p: string) =>
  fs.readFileSync(path.join(process.cwd(), p), 'utf8');

const tick = () => new Promise<void>((r) => setImmediate(r));
async function waitFor(cond: () => boolean, label: string) {
  for (let i = 0; i < 200; i++) {
    if (cond()) return;
    await tick();
  }
  assert.fail(`timed out waiting for ${label}`);
}

// ---------------------------------------------------------------- (1)
describe('takeover 2026-12-29 (1) supabase hydrate fail-closed + sync versions', () => {
  const base = { url: 'https://example.supabase.co', key: 'sb_secret_testkey' };

  it('hydrate distinguishes found / not-found / failed', async () => {
    const found = createSupabaseSync({
      ...base,
      fetchImpl: async () =>
        new Response(JSON.stringify([{ payload: { users: { a: 1 } } }]), { status: 200 })
    });
    assert.deepEqual(await found.hydrate(), {
      status: 'found',
      payload: { users: { a: 1 } }
    });

    const notFound = createSupabaseSync({
      ...base,
      fetchImpl: async () => new Response('[]', { status: 200 })
    });
    assert.deepEqual(await notFound.hydrate(), { status: 'not-found' });

    // Every failure flavour is 'failed', never confused with not-found:
    // non-OK, network throw, malformed body, corrupt/missing payload.
    const failures: Array<() => Promise<Response>> = [
      async () => new Response('nope', { status: 503 }),
      async () => { throw new Error('network down'); },
      async () => new Response('{"not":"an array"}', { status: 200 }),
      async () => new Response('not json', { status: 200 }),
      async () => new Response(JSON.stringify([{ payload: null }]), { status: 200 }),
      async () => new Response(JSON.stringify([{}]), { status: 200 })
    ];
    for (const fetchImpl of failures) {
      const sync = createSupabaseSync({ ...base, fetchImpl: fetchImpl as any });
      const result = await sync.hydrate();
      assert.equal(result.status, 'failed');
    }

    const unconfigured = createSupabaseSync({ url: '', key: '' });
    assert.equal((await unconfigured.hydrate()).status, 'failed');
  });

  it('on hydrate failure sync stays held and nothing is sent/overwritten', async () => {
    const posts: string[] = [];
    const sync = createSupabaseSync({
      ...base,
      fetchImpl: async (_url: any, init: any) => {
        if (init?.method === 'POST') posts.push(String(init.body));
        return new Response('boom', { status: 500 });
      }
    });
    sync.holdForHydrate();
    const result = await sync.hydrate();
    assert.equal(result.status, 'failed');
    // db.ts fail-closed branch: return without release/persist. Writes
    // keep queueing locally but must never reach the remote store.
    sync.sync({ users: {} });
    sync.sync({ users: { fresh: true } });
    await tick();
    assert.equal(sync.isSyncHeld(), true);
    assert.equal(sync.hasUnsyncedChanges(), true);
    assert.deepEqual(posts, []);
  });

  it('held syncs send only the newest snapshot on release', async () => {
    const posts: any[] = [];
    const sync = createSupabaseSync({
      ...base,
      fetchImpl: async (_url: any, init: any) => {
        posts.push(JSON.parse(String(init.body)));
        return new Response(null, { status: 201 });
      }
    });
    sync.holdForHydrate();
    const store: any = { users: { a: 1 } };
    sync.sync(store);
    store.users.b = 2;
    sync.sync(store);
    await tick();
    assert.equal(posts.length, 0);
    sync.releaseAfterHydrate();
    await waitFor(() => posts.length === 1, 'release send');
    assert.deepEqual(posts[0].payload, { users: { a: 1, b: 2 } });
    await waitFor(() => !sync.hasUnsyncedChanges(), 'clean after send');
  });

  it('writes during an in-flight sync resend (same mutated object)', async () => {
    const posts: any[] = [];
    const resolvers: Array<() => void> = [];
    const sync = createSupabaseSync({
      ...base,
      fetchImpl: (_url: any, init: any) => {
        posts.push(JSON.parse(String(init.body)));
        return new Promise<Response>((resolve) => {
          resolvers.push(() => resolve(new Response(null, { status: 201 })));
        });
      }
    });
    const store: any = { users: { a: 1 }, marker: 'v1' };
    sync.sync(store); // in flight with v1 snapshot
    store.marker = 'v2';
    store.users.b = 2;
    sync.sync(store); // same reference, newer dirty version
    assert.equal(posts.length, 1);
    assert.equal(posts[0].payload.marker, 'v1'); // snapshot not mutated
    resolvers[0]();
    await waitFor(() => posts.length === 2, 'resend after in-flight');
    assert.equal(posts[1].payload.marker, 'v2');
    assert.deepEqual(posts[1].payload.users, { a: 1, b: 2 });
    resolvers[1]();
    await waitFor(() => !sync.hasUnsyncedChanges(), 'clean after resend');
  });

  it('a failed send stays dirty and the next write retries with newest', async () => {
    const posts: any[] = [];
    let failNext = true;
    const sync = createSupabaseSync({
      ...base,
      fetchImpl: async (_url: any, init: any) => {
        posts.push(JSON.parse(String(init.body)));
        if (failNext) { failNext = false; return new Response('x', { status: 500 }); }
        return new Response(null, { status: 201 });
      }
    });
    sync.sync({ marker: 'v1' });
    await waitFor(() => posts.length === 1, 'first send');
    await tick();
    assert.equal(sync.hasUnsyncedChanges(), true); // not silently dropped
    assert.equal(posts.length, 1); // no hot-loop retry
    sync.sync({ marker: 'v2' });
    await waitFor(() => posts.length === 2, 'retry send');
    assert.equal(posts[1].payload.marker, 'v2');
    await waitFor(() => !sync.hasUnsyncedChanges(), 'clean after retry');
  });

  it('db.ts holds before init and never releases/persists on hydrate failure', () => {
    const db = read('src/server/db.ts');
    const ctor = db.slice(db.indexOf('constructor() {'));
    assert.ok(
      ctor.indexOf('holdSupabaseSyncForHydrate()') < ctor.indexOf('this.init()'),
      'sync hold must be set before init() can persist'
    );
    assert.match(db, /result\.status === 'failed'/);
    assert.ok(!db.includes('.catch(() => { releaseSupabaseSyncAfterHydrate(); })'));
    const failedBranch = db.slice(
      db.indexOf("result.status === 'failed'"),
      db.indexOf("result.status === 'found'")
    );
    assert.ok(!failedBranch.includes('releaseSupabaseSyncAfterHydrate()'));
    assert.ok(!failedBranch.includes('this.persistSync()'));
  });
});

// ---------------------------------------------------------------- (3)
describe('takeover 2026-12-29 (3) session secret derivation', () => {
  const firebaseOnly = {
    FIREBASE_API_KEY: 'AIzaSy-public-client-key-1234567890'
  } as NodeJS.ProcessEnv;

  it('FIREBASE_API_KEY (public client key) never anchors session signing', () => {
    const derivedFromFirebase = crypto
      .createHmac('sha256', firebaseOnly.FIREBASE_API_KEY!)
      .update('bandsprint-session-signing-v1')
      .digest('hex');
    assert.notEqual(resolveSessionSecret(firebaseOnly), derivedFromFirebase);
    assert.equal(sessionSecretSource(firebaseOnly), 'ephemeral-dev');
    // Changing the public key must not change the secret (not derived).
    assert.equal(
      resolveSessionSecret(firebaseOnly),
      resolveSessionSecret({ FIREBASE_API_KEY: 'AIzaSy-completely-different-key' } as NodeJS.ProcessEnv)
    );
    for (const file of ['src/server/sessionToken.ts', 'src/server/routes/examSessionRoutes.ts']) {
      assert.ok(!/'FIREBASE_API_KEY',/.test(read(file)), `${file} derivation list`);
    }
  });

  it('FIREBASE_API_KEY never anchors exam-session signing either', () => {
    const derived = crypto
      .createHmac('sha256', firebaseOnly.FIREBASE_API_KEY!)
      .update('bandsprint-exam-session-v1')
      .digest('hex');
    assert.notEqual(resolveExamSessionSecret(firebaseOnly), derived);
    assert.equal(
      resolveExamSessionSecret(firebaseOnly),
      resolveExamSessionSecret({ FIREBASE_API_KEY: 'AIzaSy-other-public-key' } as NodeJS.ProcessEnv)
    );
  });

  it('REQUIRE_PERSISTENT_SESSION_SECRET fails closed without explicit secret', () => {
    const flag = { REQUIRE_PERSISTENT_SESSION_SECRET: 'true' };
    // Derivation from another server secret must not satisfy the flag.
    assert.throws(
      () => resolveSessionSecret({ ...flag, GEMINI_API_KEY: 'g'.repeat(40) } as NodeJS.ProcessEnv),
      /SESSION_SECRET must be set/
    );
    assert.throws(
      () => resolveSessionSecret({ ...flag, SESSION_SECRET: 'too-short' } as NodeJS.ProcessEnv),
      /SESSION_SECRET must be set/
    );
    assert.throws(
      () => resolveSessionSecret({ ...flag, NODE_ENV: 'production' } as NodeJS.ProcessEnv),
      /SESSION_SECRET must be set/
    );
    assert.equal(
      resolveSessionSecret({ ...flag, SESSION_SECRET: 's'.repeat(40) } as NodeJS.ProcessEnv),
      's'.repeat(40)
    );
    // Exam-session secret mirrors the same fail-closed flag.
    assert.throws(
      () => resolveExamSessionSecret({ ...flag, GEMINI_API_KEY: 'g'.repeat(40) } as NodeJS.ProcessEnv),
      /EXAM_SESSION_SECRET or SESSION_SECRET/
    );
    assert.ok(
      resolveExamSessionSecret({ ...flag, SESSION_SECRET: 's'.repeat(40) } as NodeJS.ProcessEnv).length >= 32
    );
    // Without the flag, existing derivation behaviour is unchanged.
    assert.equal(
      sessionSecretSource({ GEMINI_API_KEY: 'g'.repeat(40) } as NodeJS.ProcessEnv),
      'derived:GEMINI_API_KEY'
    );
  });
});

// ---------------------------------------------------------------- (4)
describe('takeover 2026-12-29 (4) compression serves only real files', () => {
  it('extensionless/unknown routes fall through; real index.html compresses', async () => {
    const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bandsprint-takeover-'));
    try {
      const shell = `<html>${'shell '.repeat(400)}</html>`;
      fs.writeFileSync(path.join(distDir, 'index.html'), shell);
      const middleware = createStaticCompressionMiddleware(distDir);
      const run = async (urlPath: string) => {
        const ex: any = { statusCode: 0, body: null, nextCalled: false, headers: new Map() };
        ex.req = {
          method: 'GET',
          path: urlPath,
          headers: { 'accept-encoding': 'gzip', accept: 'text/html' }
        };
        ex.res = {
          setHeader: (n: string, v: string) => ex.headers.set(n.toLowerCase(), v),
          status: (c: number) => { ex.statusCode = c; return ex.res; },
          end: (b?: Buffer) => { ex.body = b ?? null; }
        };
        await middleware(ex.req, ex.res, () => { ex.nextCalled = true; });
        return ex;
      };
      // Unknown route must reach the SPA fallback for its real 404;
      // known routes must reach it for the per-route SEO shell.
      for (const p of ['/definitely-not-a-page', '/practice', '/']) {
        const ex = await run(p);
        assert.equal(ex.nextCalled, true, p);
        assert.equal(ex.body, null, p);
      }
      const real = await run('/index.html');
      assert.equal(real.nextCalled, false);
      assert.equal(zlib.gunzipSync(real.body).toString(), shell);
    } finally {
      fs.rmSync(distDir, { recursive: true, force: true });
    }
  });
});

// ------------------------------------------------------- (2) + (3) + (5)
describe('takeover 2026-12-29 (2)(3)(5) route auth, publish state, register race', () => {
  let server: Server;
  let base = '';
  let snapshot: string;
  let originalPersistSync: any;
  let prevAdminEmails: string | undefined;

  const now = Date.now();
  const mkUser = (id: string, email: string, extra: Partial<ServerUser> = {}): ServerUser => ({
    id, email, name: id, createdAt: now, updatedAt: now, ...extra
  });
  const users: Record<string, ServerUser> = {
    owner: mkUser('usr_takeover_owner', 'owner@example.test'),
    other: mkUser('usr_takeover_other', 'other@example.test'),
    admin: mkUser('usr_takeover_admin', 'takeover-admin@example.test', {
      emailVerified: true,
      googleId: 'google-admin-1'
    })
  };

  function checkRateLimit(key: string, map: Map<string, number[]>, max: number, windowMs: number) {
    const t = Date.now();
    const hits = (map.get(key) || []).filter((x) => t - x < windowMs);
    if (hits.length >= max) { map.set(key, hits); return false; }
    hits.push(t);
    map.set(key, hits);
    return true;
  }

  before(async () => {
    prevAdminEmails = process.env.ADMIN_EMAILS;
    process.env.ADMIN_EMAILS = 'takeover-admin@example.test';
    snapshot = JSON.stringify(serverDb.data);
    originalPersistSync = (serverDb as any).persistSync;
    if ((serverDb as any).saveTimeout) {
      clearTimeout((serverDb as any).saveTimeout);
      (serverDb as any).saveTimeout = null;
    }
    (serverDb as any).persistSync = () => {};

    serverDb.data.publicPdfExams = {
      'takeover-published': {
        id: 'takeover-published', createdBy: 'usr_takeover_other', title: 'Published',
        publicationStatus: 'published', visibility: 'public',
        verificationStatus: 'blind-verified', createdAt: '2026-12-29T00:00:00.000Z'
      },
      'takeover-pending-other': {
        id: 'takeover-pending-other', createdBy: 'usr_takeover_other', title: 'Pending other',
        publicationStatus: 'pending-review', visibility: 'private',
        verificationStatus: 'community-unverified', createdAt: '2026-12-29T00:00:01.000Z'
      },
      'takeover-legacy-blind': {
        id: 'takeover-legacy-blind', createdBy: 'usr_takeover_other', title: 'Legacy blind',
        verificationStatus: 'blind-verified', createdAt: '2026-12-29T00:00:02.000Z'
      },
      'takeover-legacy-community': {
        id: 'takeover-legacy-community', createdBy: 'usr_takeover_other', title: 'Legacy community',
        verificationStatus: 'community-unverified', createdAt: '2026-12-29T00:00:03.000Z'
      }
    };

    const extractAuthUser = (req: express.Request) => {
      const who = req.headers['x-test-user'];
      const user = typeof who === 'string' ? users[who] : undefined;
      return user ? { user, session: {} as any } : null;
    };

    const app = express();
    app.use(express.json());
    app.use('/api/questions', createQuestionRouter({
      extractAuthUser,
      checkRateLimit,
      evaluationRateLimitMap: new Map(),
      parseGeminiJsonSafe: (t: string) => JSON.parse(t)
    }));
    app.use('/api/auth', createAuthRouter({
      extractAuthUser,
      checkRateLimit: () => true,
      authRateLimitMap: new Map(),
      allowedOrigins: [],
      devOrigins: []
    }));
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });

  after(async () => {
    if ((serverDb as any).saveTimeout) {
      clearTimeout((serverDb as any).saveTimeout);
      (serverDb as any).saveTimeout = null;
    }
    serverDb.data = JSON.parse(snapshot);
    (serverDb as any).persistSync = originalPersistSync;
    if (prevAdminEmails === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = prevAdminEmails;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const post = (p: string, body: unknown, who?: string) =>
    fetch(`${base}${p}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(who ? { 'x-test-user': who } : {})
      },
      body: JSON.stringify(body)
    });
  const get = (p: string, who?: string) =>
    fetch(`${base}${p}`, { headers: who ? { 'x-test-user': who } : {} });

  it('AI question routes require auth (no guest generation/parsing)', async () => {
    for (const p of [
      '/api/questions/generate-verified-drill',
      '/api/questions/parse-private-pdf',
      '/api/questions/extract-public-pdf-exam'
    ]) {
      const res = await post(p, { extractedText: 'x'.repeat(500) });
      assert.equal(res.status, 401, p);
      const body: any = await res.json();
      assert.match(String(body.error), /sign in/i, p);
    }
  });

  it('GET public-exams requires auth and hides pending/private from others', async () => {
    assert.equal((await get('/api/questions/public-exams')).status, 401);

    const asOwner: any = await (await get('/api/questions/public-exams?limit=50', 'owner')).json();
    const ownerIds = asOwner.exams.map((e: any) => e.id);
    assert.ok(ownerIds.includes('takeover-published'));
    assert.ok(ownerIds.includes('takeover-legacy-blind'));
    assert.ok(!ownerIds.includes('takeover-pending-other'), 'pending must not be publicly listable');
    assert.ok(!ownerIds.includes('takeover-legacy-community'), 'unreviewed legacy must not list');

    const asOther: any = await (await get('/api/questions/public-exams?limit=50', 'other')).json();
    assert.ok(asOther.exams.some((e: any) => e.id === 'takeover-pending-other'), 'owner sees own pending');

    const asAdmin: any = await (await get('/api/questions/public-exams?limit=50', 'admin')).json();
    assert.equal(asAdmin.total, 4, 'admin sees everything for review');
  });

  it('GET public-exams is rate limited per user', async () => {
    // Fresh user id so earlier list calls do not consume the budget:
    // swap the owner identity for this check only.
    const original = users.owner;
    users.owner = mkUser('usr_takeover_ratelimit', 'ratelimit@example.test');
    try {
      let lastStatus = 0;
      for (let i = 0; i < 61; i++) {
        lastStatus = (await get('/api/questions/public-exams', 'owner')).status;
      }
      assert.equal(lastStatus, 429);
    } finally {
      users.owner = original;
    }
  });

  it('non-admin publish is pending/private whatever the client claims; admin publishes', async () => {
    assert.deepEqual(resolveExamPublication(false), {
      publicationStatus: 'pending-review',
      visibility: 'private'
    });
    assert.deepEqual(resolveExamPublication(true), {
      publicationStatus: 'published',
      visibility: 'public'
    });
    assert.equal(
      isPublicExamListable(
        { createdBy: 'a', publicationStatus: 'pending-review', visibility: 'private' },
        { userId: 'b', isAdmin: false }
      ),
      false
    );

    const res = await post('/api/questions/public-exams', {
      exam: {
        id: 'takeover-submitted-1',
        title: 'Submitted set',
        prompt: 'Answer the questions.',
        publicationStatus: 'published',
        visibility: 'public',
        verificationStatus: 'blind-verified',
        qualityScore: 99,
        questions: [{ number: 1, type: 'tfng', prompt: 'Q1', correctAnswer: 'TRUE' }]
      }
    }, 'other');
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.exam.publicationStatus, 'pending-review');
    assert.equal(body.exam.visibility, 'private');
    assert.equal(body.exam.verificationStatus, 'community-unverified');

    const asOwner: any = await (await get('/api/questions/public-exams?limit=50', 'owner')).json();
    assert.ok(!asOwner.exams.some((e: any) => e.id === 'takeover-submitted-1'));

    const adminRes = await post('/api/questions/public-exams', {
      exam: {
        id: 'takeover-submitted-1',
        title: 'Submitted set (reviewed)',
        prompt: 'Answer the questions.',
        questions: [{ number: 1, type: 'tfng', prompt: 'Q1', correctAnswer: 'TRUE' }]
      }
    }, 'admin');
    assert.equal(adminRes.status, 200);
    const adminBody: any = await adminRes.json();
    assert.equal(adminBody.exam.publicationStatus, 'published');
    assert.equal(adminBody.exam.visibility, 'public');
    assert.equal(adminBody.exam.createdBy, 'usr_takeover_other', 'owner preserved on admin approval');

    const afterApproval: any = await (await get('/api/questions/public-exams?limit=50', 'owner')).json();
    assert.ok(afterApproval.exams.some((e: any) => e.id === 'takeover-submitted-1'));
  });

  it('public auth config does not expose sessionSecretSource', async () => {
    const res = await get('/api/auth/config');
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.ok(!('sessionSecretSource' in body));
    assert.ok(!JSON.stringify(body).includes('sessionSecretSource'));
  });

  it('concurrent duplicate registration: exactly one account is created', async () => {
    const email = `takeover-race-${Date.now()}@example.test`;
    const payload = { name: 'Race Tester', email, password: 'correct horse battery' };
    const [a, b] = await Promise.all([
      post('/api/auth/register', payload),
      post('/api/auth/register', payload)
    ]);
    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [200, 409]);
    const bodies: any[] = [await a.json(), await b.json()];
    const conflict = bodies.find((x) => x.code === 'EMAIL_EXISTS');
    assert.ok(conflict, 'loser gets EMAIL_EXISTS from the pre-save recheck');
    const accounts = Object.values(serverDb.data.users).filter(
      (u) => u.email.toLowerCase() === email
    );
    assert.equal(accounts.length, 1, 'no duplicate accounts for one email');

    // Sequential duplicate still conflicts.
    const again = await post('/api/auth/register', payload);
    assert.equal(again.status, 409);
  });
});
