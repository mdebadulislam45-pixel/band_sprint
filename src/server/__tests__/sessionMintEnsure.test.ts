import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Server } from 'node:http';
import {
  ensureServerSessionOnce,
  getProviderTokensForAudio,
  ENSURE_SERVER_SESSION_TIMEOUT_MS,
  __resetEnsureServerSessionForTesting,
} from '../../services/authService.ts';
import { ensureLiveCallSession, LIVE_CALL_PREFLIGHT_TIMEOUT_MS } from '../../utils/livePartnerCall.ts';
import { fetchTtsAudio, TtsAuthRequiredError } from '../../services/ttsClient.ts';
import { app, sessionMintDiagnostics, classifySessionMintReason } from '../../../server.ts';

const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const sessionRes = (authenticated: boolean, mint?: string) => ({
  ok: true,
  status: 200,
  headers: { get: (n: string) => (n === 'x-session-mint' ? mint ?? null : null) },
  json: async () => authenticated
    ? { authenticated: true, user: { id: 'u1' } }
    : { authenticated: false, user: null },
});
const noBridge = async () => ({ success: false, serverAuthenticated: false } as any);

test.beforeEach(() => __resetEnsureServerSessionForTesting());

test('ensure: budget is the unified 20s; Call preflight shares it (not 6s)', () => {
  assert.equal(ENSURE_SERVER_SESSION_TIMEOUT_MS, 20_000);
  assert.equal(LIVE_CALL_PREFLIGHT_TIMEOUT_MS, 20_000);
});

test('ensure: cookie/Bearer session proves fast, proven token offered for WS', async () => {
  const seen: any[] = [];
  const r = await ensureServerSessionOnce({
    fetchFn: async (_u: string, init: any) => { seen.push(init); return sessionRes(true, 'already-authenticated'); },
    memoryToken: 'tok-live',
    getProviderTokens: async () => { throw new Error('must not load providers'); },
    validateSession: noBridge,
  });
  assert.equal(r.ok, true);
  assert.equal(r.via, 'session');
  assert.equal(r.wsAuthToken, 'tok-live');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].headers.Authorization, 'Bearer tok-live');
  assert.equal(seen[0].credentials, 'same-origin');
});

test('ensure: concurrent callers dedupe to one mint (TTS lines + Call together)', async () => {
  let fetches = 0;
  const fetchFn = async (_u: string, init: any) => {
    fetches += 1;
    await new Promise((r) => setTimeout(r, 20));
    return init?.headers?.['x-supabase-access-token']
      ? sessionRes(true, 'minted:supabase')
      : sessionRes(false, 'no-provider-token');
  };
  const deps = {
    fetchFn,
    memoryToken: null,
    getProviderTokens: async () => ({ supabaseAccessToken: 'sb', firebaseIdToken: 'fb' }),
    validateSession: noBridge,
  };
  const [a, b, c] = await Promise.all([
    ensureServerSessionOnce(deps),
    ensureServerSessionOnce(deps),
    ensureServerSessionOnce(deps),
  ]);
  assert.equal(a.ok, true);
  assert.equal(a.via, 'provider-mint');
  assert.equal(a.wsAuthToken, undefined, 'minted cookie carries WS; no stale token offered');
  assert.deepEqual(b, a);
  assert.deepEqual(c, a);
  assert.equal(fetches, 3, 'one session check + one mint check + one cookie round-trip for all callers');
});

test('ensure: provider mint sends both provider headers, never the stale Bearer', async () => {
  const seen: any[] = [];
  const r = await ensureServerSessionOnce({
    fetchFn: async (_u: string, init: any) => {
      seen.push(init?.headers || {});
      return init?.headers?.['x-firebase-id-token']
        ? sessionRes(true, 'minted:firebase')
        : sessionRes(false, 'no-provider-token');
    },
    memoryToken: 'tok-stale',
    getProviderTokens: async () => ({ firebaseIdToken: 'fb', supabaseAccessToken: 'sb' }),
    validateSession: noBridge,
  });
  assert.equal(r.ok, true);
  assert.equal(r.via, 'provider-mint');
  assert.equal(seen[0].Authorization, 'Bearer tok-stale');
  assert.equal(seen[1].Authorization, undefined);
  assert.equal(seen[1]['x-firebase-id-token'], 'fb');
  assert.equal(seen[1]['x-supabase-access-token'], 'sb');
});

test('ensure: bridge-validate fallback rescues a rejected mint, fresh token offered', async () => {
  const r = await ensureServerSessionOnce({
    fetchFn: async (_u: string, init: any) => init?.headers?.['x-supabase-access-token']
      ? sessionRes(false, 'rejected:supabase:expired')
      : sessionRes(false, 'no-provider-token'),
    memoryToken: 'tok-stale',
    getProviderTokens: async () => ({ supabaseAccessToken: 'sb' }),
    validateSession: async () => ({
      success: true, serverAuthenticated: true, sessionToken: 'tok-bridge-fresh',
    } as any),
  });
  assert.equal(r.ok, true);
  assert.equal(r.via, 'bridge-validate');
  assert.equal(r.wsAuthToken, 'tok-bridge-fresh');
  assert.equal(r.mintDiagnostic, 'rejected:supabase:expired');
});

test('ensure: rejected mint reason is exact, diagnostic never swallowed', async () => {
  const r = await ensureServerSessionOnce({
    fetchFn: async (_u: string, init: any) => init?.headers?.['x-firebase-id-token']
      ? sessionRes(false, 'rejected:firebase:expired+supabase:verify-http-401')
      : sessionRes(false, 'no-provider-token'),
    memoryToken: null,
    getProviderTokens: async () => ({ firebaseIdToken: 'fb', supabaseAccessToken: 'sb' }),
    validateSession: noBridge,
  });
  assert.equal(r.ok, false);
  assert.match(r.reason || '', /session mint rejected/);
  assert.match(r.reason || '', /rejected:firebase:expired\+supabase:verify-http-401/);
  assert.equal(r.mintDiagnostic, 'rejected:firebase:expired+supabase:verify-http-401');
});

test('ensure: signed-out fails with not-signed-in, network fails as network', async () => {
  const signedOut = await ensureServerSessionOnce({
    fetchFn: async () => sessionRes(false, 'no-provider-token'),
    memoryToken: null,
    getProviderTokens: async () => ({}),
    validateSession: noBridge,
  });
  assert.equal(signedOut.ok, false);
  assert.match(signedOut.reason || '', /not signed in/);

  __resetEnsureServerSessionForTesting();
  const network = await ensureServerSessionOnce({
    fetchFn: async () => { throw new Error('down'); },
    memoryToken: null,
    getProviderTokens: async () => ({}),
    validateSession: noBridge,
  });
  assert.equal(network.ok, false);
  assert.match(network.reason || '', /network error|timed out/);
  assert.doesNotMatch(network.reason || '', /not signed in/);
});

test('ensure: hanging fetch/provider steps are bounded by the budget', async () => {
  const started = Date.now();
  const r = await ensureServerSessionOnce({
    timeoutMs: 150,
    fetchFn: () => new Promise(() => {}), // ignores AbortSignal
    memoryToken: null,
    getProviderTokens: () => new Promise(() => {}),
    validateSession: noBridge,
  });
  assert.ok(Date.now() - started < 2000, 'ensure must not hang past its budget');
  assert.equal(r.ok, false);
  assert.match(r.reason || '', /timed out|network/i);
});

test('provider tokens: Supabase and Firebase branches run in parallel', async () => {
  const started: string[] = [];
  let releaseSb!: (v: string) => void;
  let releaseFb!: (v: string) => void;
  const job = getProviderTokensForAudio({
    supabaseToken: () => { started.push('sb'); return new Promise<string>((r) => { releaseSb = r; }); },
    firebaseToken: () => { started.push('fb'); return new Promise<string>((r) => { releaseFb = r; }); },
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(started.sort(), ['fb', 'sb'], 'both branches started before either resolved');
  releaseSb('sb-token');
  releaseFb('fb-token');
  assert.deepEqual(await job, { firebaseIdToken: 'fb-token', supabaseAccessToken: 'sb-token' });

  // One branch failing never loses the other branch token.
  const partial = await getProviderTokensForAudio({
    supabaseToken: async () => { throw new Error('refresh wedged'); },
    firebaseToken: async () => 'fb-only',
  });
  assert.deepEqual(partial, { firebaseIdToken: 'fb-only' });
});

test('call preflight: production ensureSession path, bridge via + diagnostic pass through', async () => {
  const r = await ensureLiveCallSession({
    ensureSession: async () => ({ ok: true, via: 'bridge-validate', wsAuthToken: 'tok-bridge' }),
    getProviderTokens: async () => ({}),
  });
  assert.deepEqual(r, { ok: true, via: 'bridge-validate', wsAuthToken: 'tok-bridge' });
  const failed = await ensureLiveCallSession({
    ensureSession: async () => ({
      ok: false,
      reason: 'Your sign-in could not be verified (session mint rejected (session mint: rejected:firebase:expired)).',
      mintDiagnostic: 'rejected:firebase:expired',
    }),
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.mintDiagnostic, 'rejected:firebase:expired');
  assert.match(failed.reason || '', /rejected:firebase:expired/);

  const ui = read('../../components/coaches/LivePartnerCall.tsx');
  assert.match(ui, /ensureSession: \(\) => ensureServerSessionOnce\(\)/);
  assert.ok(ui.indexOf('ensureLiveCallSession') < ui.indexOf('new WebSocket'), 'ensure precedes WS');
});

test('tts recovery: unified ensure, diagnostic carried on the auth error', async () => {
  const tts = read('../../services/ttsClient.ts');
  assert.match(tts, /ensureServerSessionOnce/);
  assert.doesNotMatch(tts, /getProviderTokensForAudio/, 'per-request provider mint removed');
  assert.doesNotMatch(tts, /validateCurrentServerSession/, 'bridge lives inside ensure');

  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return new Response(JSON.stringify({ error: 'Authentication required' }), {
      status: 401,
      headers: { 'content-type': 'application/json', 'x-session-mint': 'no-provider-token' },
    });
  };
  await assert.rejects(
    fetchTtsAudio(
      { text: 'hi Barnaby', speakerId: 'speaker_barnaby' },
      {
        fetchImpl: fetchImpl as any,
        recoverSession: async () => ({ ok: false, mintDiagnostic: 'rejected:firebase:expired' }),
      } as any
    ),
    (err: any) => err instanceof TtsAuthRequiredError
      && err.mintDiagnostic === 'rejected:firebase:expired'
      && /session mint: rejected:firebase:expired/.test(err.message)
  );
  assert.equal(calls, 1, 'failed recovery does not retry synthesis');
});

test('listening + Barnaby cache paths use ensure / cache-first', () => {
  const audio = read('../../services/audioService.ts');
  assert.match(audio, /ensureServerSessionOnce/, 'listening-library preflight uses unified ensure');
  assert.doesNotMatch(audio, /getProviderTokensForAudio/);
  // Hear Barnaby settings path: cached studio clip plays without auth;
  // cache is checked before any synthesis fetch.
  const fetchFn = audio.slice(audio.indexOf('fetchAudioWithTelemetry'));
  assert.ok(
    fetchFn.indexOf('getCachedAudio(cacheKey)') < fetchFn.indexOf('fetchTtsAudio(request'),
    'cache-first before fetchTtsAudio'
  );
  const client = read('../../services/listeningAudioClient.ts');
  assert.match(client, /ensureServerSessionOnce/);
  assert.ok(client.indexOf('await ensureListeningSession()') < client.indexOf("fetch('/api/listening-audio/manifest'"));
});

test('server mint reason classification is exact and slug-safe', () => {
  assert.equal(classifySessionMintReason(new Error('Firebase ID token has expired.')), 'expired');
  assert.equal(classifySessionMintReason(new Error('Malformed Firebase ID token.')), 'malformed');
  assert.equal(classifySessionMintReason(new Error('Supabase token verification failed (401).')), 'verify-http-401');
  assert.equal(classifySessionMintReason(new Error('Supabase auth is not configured on the server.')), 'provider-not-configured');
  assert.equal(classifySessionMintReason(new Error('fetch failed')), 'verify-network');
  assert.equal(classifySessionMintReason(new Error('something else entirely')), 'verify-failed');
});

test('server mint: x-session-mint header + health counters, reason not swallowed', async () => {
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const addr = server.address() as any;
    const base = `http://127.0.0.1:${addr.port}`;
    const before = { ...sessionMintDiagnostics };

    const noToken = await fetch(`${base}/api/auth/session`);
    assert.equal(noToken.status, 200);
    assert.equal((await noToken.json()).authenticated, false);
    assert.equal(noToken.headers.get('x-session-mint'), 'no-provider-token');

    const rejected = await fetch(`${base}/api/auth/session`, {
      headers: { 'x-firebase-id-token': 'not-a-jwt' },
    });
    assert.equal(rejected.status, 200);
    assert.equal((await rejected.json()).authenticated, false);
    assert.equal(rejected.headers.get('x-session-mint'), 'rejected:firebase:malformed');
    assert.equal(rejected.headers.get('set-cookie'), null, 'rejected mint sets no session cookie');

    const health = await (await fetch(`${base}/api/health`)).json();
    const mint = health.auth.sessionMint;
    assert.ok(mint.checks >= before.checks + 2);
    assert.ok(mint.noProviderToken >= before.noProviderToken + 1);
    assert.ok(mint.mintAttempts >= before.mintAttempts + 1);
    assert.ok(mint.rejectedFirebase >= before.rejectedFirebase + 1);
    assert.equal(mint.lastOutcome, 'rejected:firebase:malformed');
    assert.equal(mint.lastReason, 'firebase:malformed');
    assert.ok(typeof mint.lastAt === 'string' && mint.lastAt.length > 0);
    // Counters/diagnostics never carry token material.
    assert.doesNotMatch(JSON.stringify(mint), /not-a-jwt/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
