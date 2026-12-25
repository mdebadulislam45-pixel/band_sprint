import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ensureServerSessionOnce,
  __resetEnsureServerSessionForTesting,
} from '../../services/authService.ts';
import { ensureLiveCallSession } from '../../utils/livePartnerCall.ts';
import { fetchTtsAudio } from '../../services/ttsClient.ts';
import { parseWsAuthFrame, parseWsAuthMessage } from '../ai/geminiSmartServices.ts';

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

test('mobile partner card: stacked layout, text never squeezed to one-word column', () => {
  const ui = read('../../components/coaches/LivePartnerCall.tsx');
  assert.match(ui, /flex flex-col gap-4 sm:flex-row/);
  assert.match(ui, /flex items-center gap-3 min-w-0 sm:flex-1/);
  assert.match(ui, /w-full sm:w-auto/);
  assert.match(ui, /flex-1 sm:flex-none justify-center min-h-\[48px\][^"]*bg-\[#0F4C45\]/);
  assert.doesNotMatch(ui, /flex flex-wrap items-center gap-4">\s*<PartnerAvatar/);
});

test('ws auth frame: provider JWTs parse (old 512/4096 caps dropped them)', () => {
  const fb = 'f'.repeat(1200);
  const sb = 's'.repeat(1100);
  const frame = parseWsAuthFrame(JSON.stringify({
    type: 'auth', token: 'bs1.x.y', firebaseIdToken: fb, supabaseAccessToken: sb,
  }));
  assert.equal(frame?.firebaseIdToken, fb);
  assert.equal(frame?.supabaseAccessToken, sb);
  assert.equal(frame?.token, 'bs1.x.y');
  assert.equal(parseWsAuthMessage(JSON.stringify({ type: 'auth', token: 'tok' })), 'tok');
  assert.equal(parseWsAuthFrame(JSON.stringify({ type: 'auth' })), null);
  assert.equal(parseWsAuthFrame('not json'), null);
});

test('ensure: mint ok but cookie never returns -> exact diagnostic + provider tokens carried', async () => {
  const r = await ensureServerSessionOnce({
    fetchFn: async (_u: string, init: any) => init?.headers?.['x-firebase-id-token']
      ? sessionRes(true, 'minted:firebase')
      : sessionRes(false, 'no-provider-token'),
    memoryToken: null,
    getProviderTokens: async () => ({ firebaseIdToken: 'fb' }),
    validateSession: noBridge,
  });
  assert.equal(r.ok, true);
  assert.equal(r.via, 'provider-mint');
  assert.equal(r.cookieRoundTrip, false);
  assert.equal(r.mintDiagnostic, 'minted:firebase+cookie-not-returned');
  assert.deepEqual(r.providerTokens, { firebaseIdToken: 'fb' });
});

test('ensure: cookie round-trip ok -> no cookie-not-returned suffix', async () => {
  let minted = false;
  const r = await ensureServerSessionOnce({
    fetchFn: async (_u: string, init: any) => {
      if (init?.headers?.['x-firebase-id-token']) { minted = true; return sessionRes(true, 'minted:firebase'); }
      return sessionRes(minted, minted ? 'already-authenticated' : 'no-provider-token');
    },
    memoryToken: null,
    getProviderTokens: async () => ({ firebaseIdToken: 'fb' }),
    validateSession: noBridge,
  });
  assert.equal(r.ok, true);
  assert.equal(r.cookieRoundTrip, true);
  assert.equal(r.mintDiagnostic, 'minted:firebase');
});

test('call preflight: provider tokens attached for WS auth frame even on session-ok', async () => {
  const r = await ensureLiveCallSession({
    ensureSession: async () => ({ ok: true, via: 'session' as const }),
    getProviderTokens: async () => ({ firebaseIdToken: 'fb-live' }),
  });
  assert.equal(r.ok, true);
  assert.deepEqual(r.providerTokens, { firebaseIdToken: 'fb-live' });
  const ui = read('../../components/coaches/LivePartnerCall.tsx');
  assert.match(ui, /frame\.firebaseIdToken = preflight\.providerTokens\.firebaseIdToken/);
  assert.match(ui, /frame\.supabaseAccessToken = preflight\.providerTokens\.supabaseAccessToken/);
});

test('tts retry after recovery carries provider headers (no cookie dependence)', async () => {
  const seen: any[] = [];
  let calls = 0;
  const fetchImpl = async (_url: string, init: any) => {
    calls += 1;
    seen.push(init?.headers || {});
    if (init?.headers?.['x-firebase-id-token']) {
      return new Response(new Uint8Array(1024), {
        status: 200,
        headers: { 'content-type': 'audio/mpeg', 'x-session-mint': 'minted:firebase' },
      });
    }
    return new Response(JSON.stringify({ error: 'Authentication required' }), {
      status: 401,
      headers: { 'content-type': 'application/json', 'x-session-mint': 'no-provider-token' },
    });
  };
  const res = await fetchTtsAudio(
    { text: 'Hello Clara', speakerId: 'speaker_01' },
    {
      fetchImpl: fetchImpl as any,
      getBearerToken: async () => null,
      recoverSession: async () => ({
        ok: true,
        mintDiagnostic: 'minted:firebase+cookie-not-returned',
        providerTokens: { firebaseIdToken: 'fb-tts' },
      }),
    } as any,
  );
  assert.ok(res.blob.size >= 256);
  assert.equal(calls, 2);
  assert.equal(seen[1]['x-firebase-id-token'], 'fb-tts');
  assert.equal(seen[1].Authorization, undefined);
});

test('server ws gate: provider auth + exact reason slugs wired', () => {
  const gate = read('../ai/geminiSmartServices.ts');
  assert.match(gate, /authenticateProviderToken/);
  assert.match(gate, /no-auth-frame/);
  assert.match(gate, /session-token-invalid/);
  assert.match(gate, /handshake credential:/);
  assert.match(gate, /liveWsAuthDiagnostics/);
  const server = read('../../../server.ts');
  assert.match(server, /authenticateProviderToken: async/);
  assert.match(server, /wsAuth: \{ \.\.\.liveWsAuthDiagnostics \}/);
});
