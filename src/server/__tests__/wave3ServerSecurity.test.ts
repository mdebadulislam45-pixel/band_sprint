import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import WebSocket from 'ws';
import {
  attachGeminiLiveWebSockets,
  extractWsHandshakeToken,
  isAllowedWsOrigin,
  LiveWsGate,
  parseWsAuthMessage,
  WS_MAX_PAYLOAD_BYTES,
  WS_UNAUTHENTICATED_CLOSE_CODE,
} from '../ai/geminiSmartServices';
import {
  canPublishPublicExam,
  isAdminEmail,
  resolvePublishedVerification,
} from '../routes/questionRoutes';
import { selectPublicExamEvictions } from '../db';

// --- WS Origin allowlist ----------------------------------------------------

test('WS origin: same-origin, allowlist and APP_URL pass; foreign/missing fail', () => {
  const base = { host: 'bandsprint.example.com', forwardedProto: 'https', isProduction: true };
  assert.equal(isAllowedWsOrigin({ ...base, origin: 'https://bandsprint.example.com' }), true);
  assert.equal(isAllowedWsOrigin({ ...base, origin: 'https://evil.example.com' }), false);
  assert.equal(isAllowedWsOrigin({ ...base, origin: undefined }), false);
  assert.equal(isAllowedWsOrigin({ ...base, origin: '' }), false);
  assert.equal(
    isAllowedWsOrigin({ ...base, origin: 'https://app.example.com', allowedOrigins: ['https://app.example.com'] }),
    true
  );
  assert.equal(
    isAllowedWsOrigin({ ...base, origin: 'https://app.example.com', appUrl: 'https://app.example.com/' }),
    true
  );
  // Dev origins only outside production.
  assert.equal(
    isAllowedWsOrigin({ host: 'localhost:3000', origin: 'http://localhost:5173', isProduction: false }),
    true
  );
  assert.equal(
    isAllowedWsOrigin({ host: 'localhost:3000', origin: 'http://localhost:5173', isProduction: true }),
    false
  );
});

// --- WS handshake token extraction ------------------------------------------

test('WS handshake token comes from Bearer or session cookie, never elsewhere', () => {
  assert.equal(extractWsHandshakeToken({ authorization: 'Bearer abc123' }), 'abc123');
  assert.equal(extractWsHandshakeToken({ cookie: 'other=1; bandsprint_session=tok%20en; x=2' }), 'tok en');
  assert.equal(extractWsHandshakeToken({ cookie: 'other=1' }), null);
  assert.equal(extractWsHandshakeToken({}), null);
  assert.equal(extractWsHandshakeToken({ authorization: 'Basic abc123' }), null);
});

test('first-message auth frame parsing rejects non-auth and oversized frames', () => {
  assert.equal(parseWsAuthMessage(JSON.stringify({ type: 'auth', token: 'abc' })), 'abc');
  assert.equal(parseWsAuthMessage(JSON.stringify({ type: 'audio', data: 'abc' })), null);
  assert.equal(parseWsAuthMessage(JSON.stringify({ type: 'auth', token: '' })), null);
  assert.equal(parseWsAuthMessage('not json'), null);
  // Provider JWTs are ~1KB: a 600-char token is legitimate now (the
  // old 512 cap silently dropped them); truly oversized frames reject.
  assert.equal(parseWsAuthMessage(JSON.stringify({ type: 'auth', token: 'x'.repeat(600) })), 'x'.repeat(600));
  assert.equal(parseWsAuthMessage(JSON.stringify({ type: 'auth', token: 'x'.repeat(5000) })), null);
  assert.equal(parseWsAuthMessage(JSON.stringify({ type: 'auth', token: 'x'.repeat(20000) })), null);
});

// --- WS rate / concurrency gate ----------------------------------------------

test('LiveWsGate caps upgrades per IP and concurrency per IP/user', () => {
  const gate = new LiveWsGate({ maxUpgradesPerIpPerMinute: 3, maxConcurrentPerIp: 2, maxConcurrentPerUser: 1 });
  const now = 1_000_000;
  assert.equal(gate.tryAcquireIp('1.2.3.4', now), true);
  assert.equal(gate.tryAcquireIp('1.2.3.4', now), true);
  // IP concurrency cap (2) hits before the rate cap.
  assert.equal(gate.tryAcquireIp('1.2.3.4', now), false);
  gate.releaseIp('1.2.3.4');
  gate.releaseIp('1.2.3.4');
  assert.equal(gate.tryAcquireIp('1.2.3.4', now), true);
  gate.releaseIp('1.2.3.4');
  // Rate cap: 3 recorded attempts inside the minute.
  assert.equal(gate.tryAcquireIp('1.2.3.4', now), false);
  // Window slides.
  assert.equal(gate.tryAcquireIp('1.2.3.4', now + 61_000), true);
  gate.releaseIp('1.2.3.4');

  assert.equal(gate.tryAcquireUser('user-1'), true);
  assert.equal(gate.tryAcquireUser('user-1'), false);
  assert.equal(gate.tryAcquireUser('user-2'), true);
  gate.releaseUser('user-1');
  assert.equal(gate.tryAcquireUser('user-1'), true);

  assert.ok(WS_MAX_PAYLOAD_BYTES <= 64 * 1024);
});

// --- WS end-to-end gate (no Gemini key: authed sockets stop at 1011) ---------

async function withWsServer(
  deps: Parameters<typeof attachGeminiLiveWebSockets>[1],
  run: (port: number) => Promise<void>
) {
  const savedKey = process.env.GEMINI_API_KEY;
  const savedApiKey = process.env.API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.API_KEY;
  const server = http.createServer((_req, res) => res.end('ok'));
  attachGeminiLiveWebSockets(server, deps);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as any).port as number;
  try {
    await run(port);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (savedKey !== undefined) process.env.GEMINI_API_KEY = savedKey;
    if (savedApiKey !== undefined) process.env.API_KEY = savedApiKey;
  }
}

function connectAndCollect(
  port: number,
  opts: { origin?: string; headers?: Record<string, string>; firstMessage?: string }
): Promise<{ closeCode: number | null; error: string | null; messages: string[] }> {
  return new Promise((resolve) => {
    const messages: string[] = [];
    let error: string | null = null;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/live-voice`, {
      origin: opts.origin ?? `http://127.0.0.1:${port}`,
      headers: opts.headers,
    });
    const timer = setTimeout(() => {
      try { ws.terminate(); } catch { /* already closed */ }
      resolve({ closeCode: null, error, messages });
    }, 4000);
    ws.on('open', () => {
      if (opts.firstMessage) ws.send(opts.firstMessage);
    });
    ws.on('message', (data) => messages.push(data.toString()));
    ws.on('error', (err) => { error = err.message; });
    ws.on('close', (code) => {
      clearTimeout(timer);
      resolve({ closeCode: code, error, messages });
    });
  });
}

test('WS gate: unauthenticated and bad-origin clients never reach Gemini; authed clients pass the gate', async () => {
  const authenticateToken = (token: string) => (token === 'good-token' ? { userId: 'user-1' } : null);
  await withWsServer({ authenticateToken, isProduction: true }, async (port) => {
    // Audio-first (old anonymous behaviour) is rejected as unauthenticated.
    const anon = await connectAndCollect(port, { firstMessage: JSON.stringify({ audio: 'AAAA' }) });
    assert.equal(anon.closeCode, WS_UNAUTHENTICATED_CLOSE_CODE);

    // Bad token first-message auth is rejected.
    const bad = await connectAndCollect(port, {
      firstMessage: JSON.stringify({ type: 'auth', token: 'wrong' }),
    });
    assert.equal(bad.closeCode, WS_UNAUTHENTICATED_CLOSE_CODE);

    // Foreign origin is rejected at upgrade (403), even with a good token.
    const foreign = await connectAndCollect(port, {
      origin: 'https://evil.example.com',
      firstMessage: JSON.stringify({ type: 'auth', token: 'good-token' }),
    });
    assert.match(foreign.error || '', /403/);

    // Valid first-message auth passes the gate; with no Gemini key the
    // session then stops at 1011, proving auth (not anonymity) got through.
    const authed = await connectAndCollect(port, {
      firstMessage: JSON.stringify({ type: 'auth', token: 'good-token' }),
    });
    assert.equal(authed.closeCode, 1011);

    // Valid session cookie at handshake also passes the gate.
    const cookieAuthed = await connectAndCollect(port, {
      headers: { cookie: 'bandsprint_session=good-token' },
    });
    assert.equal(cookieAuthed.closeCode, 1011);
  });

  // Fail closed when no auth verifier is wired.
  await withWsServer({}, async (port) => {
    const res = await connectAndCollect(port, {
      firstMessage: JSON.stringify({ type: 'auth', token: 'good-token' }),
    });
    assert.match(res.error || '', /503/);
  });
});

// --- Public exam publish ownership / status ----------------------------------

test('publish ownership: new id open to authed, overwrite is owner-or-admin only', () => {
  assert.equal(canPublishPublicExam({ existing: null, publisherId: 'u1', isAdmin: false }), true);
  assert.equal(canPublishPublicExam({ existing: { createdBy: 'u1' }, publisherId: 'u1', isAdmin: false }), true);
  assert.equal(canPublishPublicExam({ existing: { createdBy: 'u1' }, publisherId: 'u2', isAdmin: false }), false);
  assert.equal(canPublishPublicExam({ existing: { createdBy: 'u1' }, publisherId: 'u2', isAdmin: true }), true);
  // Legacy ownerless exam: admin-only overwrite.
  assert.equal(canPublishPublicExam({ existing: {}, publisherId: 'u1', isAdmin: false }), false);
  assert.equal(canPublishPublicExam({ existing: {}, publisherId: 'u1', isAdmin: true }), true);
});

test('publish status is honest: community-unverified/unrated unless admin', () => {
  assert.deepEqual(resolvePublishedVerification(false), {
    verificationStatus: 'community-unverified',
    qualityScoreCap: 0,
  });
  assert.deepEqual(resolvePublishedVerification(true), {
    verificationStatus: 'blind-verified',
    qualityScoreCap: 100,
  });
  assert.equal(isAdminEmail('Admin@Example.com ', 'admin@example.com, other@example.com'), true);
  assert.equal(isAdminEmail('user@example.com', 'admin@example.com'), false);
  assert.equal(isAdminEmail('user@example.com', ''), false);
  assert.equal(isAdminEmail(undefined, 'admin@example.com'), false);
});

// --- Public exam cap eviction -------------------------------------------------

test('cap eviction only ever evicts the publisher\'s own oldest exams', () => {
  const exams = [
    { id: 'mine-old', createdBy: 'u1', createdAt: '2026-01-01' },
    { id: 'mine-new', createdBy: 'u1', createdAt: '2026-02-01' },
    { id: 'theirs', createdBy: 'u2', createdAt: '2025-01-01' },
  ];
  // Per-user cap 2: publishing a third evicts my oldest, never theirs.
  assert.deepEqual(
    selectPublicExamEvictions(exams, { id: 'mine-3', createdBy: 'u1' }, { maxTotal: 100, maxPerUser: 2 }),
    ['mine-old']
  );
  // Global cap reached with only other users' exams to evict: refuse (null).
  assert.equal(
    selectPublicExamEvictions(exams, { id: 'new-user-exam', createdBy: 'u3' }, { maxTotal: 3, maxPerUser: 25 }),
    null
  );
  // Replacement of an existing id fits even at the global cap.
  assert.deepEqual(
    selectPublicExamEvictions(exams, { id: 'mine-old', createdBy: 'u1' }, { maxTotal: 3, maxPerUser: 25 }),
    []
  );
  // Under all caps: no eviction.
  assert.deepEqual(
    selectPublicExamEvictions(exams, { id: 'fresh', createdBy: 'u3' }, { maxTotal: 100, maxPerUser: 25 }),
    []
  );
});

// --- Firestore rules / Supabase schema contracts ------------------------------

test('firestore.rules: non-admin create cannot claim blind-verified', () => {
  const rules = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf-8');
  assert.match(rules, /incoming\(\)\.verificationStatus == 'community-unverified'/);
  assert.match(rules, /incoming\(\)\.qualityScore == 0/);
  assert.match(rules, /data\.verificationStatus in \['blind-verified', 'community-unverified'\]/);
  // Public list stays blind-verified only.
  assert.match(rules, /allow list: if isSignedIn\(\) && resource\.data\.verificationStatus == 'blind-verified'/);
});

test('supabase/schema.sql: RLS deny-by-default on every table incl. users/sessions', () => {
  const schema = fs.readFileSync(path.join(process.cwd(), 'supabase/schema.sql'), 'utf-8');
  for (const table of [
    'users', 'sessions', 'subscriptions', 'daily_usage', 'promo_codes',
    'promo_redemptions', 'payment_orders', 'processed_webhook_events',
    'ai_draft_exams', 'analytics_events', 'question_problem_reports',
    'sprint_kv_store',
  ]) {
    assert.match(schema, new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`), table);
  }
  assert.match(schema, /AS RESTRICTIVE FOR ALL TO anon, authenticated/);
  assert.match(schema, /USING \(false\) WITH CHECK \(false\)/);
  assert.match(schema, /OWNER \/ CONSOLE STEP/);
});
