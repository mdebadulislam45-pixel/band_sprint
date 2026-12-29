import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SUPABASE_PUBLIC_URL, SUPABASE_PUBLIC_PUBLISHABLE_KEY } from '../../config/supabasePublic.ts';
import { isSupabaseAuthServerConfigured, supabaseServerUrl, supabasePublishableKey } from '../supabaseAuth.ts';

test('public Supabase defaults: publishable only, never secret', () => {
  assert.match(SUPABASE_PUBLIC_URL, /^https:\/\/[a-z]+\.supabase\.co$/);
  assert.ok(SUPABASE_PUBLIC_PUBLISHABLE_KEY.startsWith('sb_publishable_'));
  assert.ok(!SUPABASE_PUBLIC_PUBLISHABLE_KEY.startsWith('sb_secret_'));
});

test('server Supabase configured without Render env (env group never landed)', () => {
  const saved = { ...process.env };
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_PUBLISHABLE_KEY;
  delete process.env.SUPABASE_ANON_KEY;
  delete process.env.SUPABASE_SECRET_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    assert.equal(isSupabaseAuthServerConfigured(), true);
    assert.equal(supabaseServerUrl(), SUPABASE_PUBLIC_URL);
    assert.equal(supabasePublishableKey(), SUPABASE_PUBLIC_PUBLISHABLE_KEY);
  } finally {
    process.env = saved;
  }
});

test('client Supabase defaults wired, env still overrides', () => {
  const client = fs.readFileSync(new URL('../../lib/supabaseAuth.ts', import.meta.url), 'utf8');
  assert.match(client, /VITE_SUPABASE_URL \|\| SUPABASE_PUBLIC_URL/);
  assert.match(client, /SUPABASE_PUBLIC_PUBLISHABLE_KEY/);
  assert.match(client, /sb_secret_/); // secret-in-VITE guard kept
});

test('TTS provider-token silent mint: client headers + server verify/mint, no prompt copy', () => {
  const tts = fs.readFileSync(new URL('../../services/ttsClient.ts', import.meta.url), 'utf8');
  // Unified ensure owns provider mint now (deduped, shared with Call).
  assert.match(tts, /ensureServerSessionOnce/);
  const auth = fs.readFileSync(new URL('../../services/authService.ts', import.meta.url), 'utf8');
  assert.match(auth, /x-firebase-id-token/);
  assert.match(auth, /x-supabase-access-token/);
  assert.match(auth, /ensureServerSessionOnce/);
  assert.match(auth, /Promise\.all\(\[/, 'provider tokens fetched in parallel');
  const server = fs.readFileSync(new URL('../../../server.ts', import.meta.url), 'utf8');
  assert.match(server, /providerTokenSessionMint/);
  assert.match(server, /verifyFirebaseIdToken\(fbToken\)/);
  assert.match(server, /verifySupabaseAccessToken\(sbToken\)/);
  assert.match(server, /app\.use\('\/api\/tts', providerTokenSessionMint\)/);
  assert.match(server, /app\.use\('\/api\/listening-audio', providerTokenSessionMint\)/);
  for (const rel of ['../../components/pages/ProfilePage.tsx', '../../hooks/useBarnabyLipSync.ts']) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.ok(!src.includes('tap sign in once'), `${rel} must not prompt signed-in user`);
  }
});

test('auth config does NOT expose the session secret source (takeover security 2026-12-29)', () => {
  const routes = fs.readFileSync(new URL('../routes/authRoutes.ts', import.meta.url), 'utf8');
  // Public endpoint: naming the signing-secret source tells an
  // attacker which secret to target. It must not be in the payload
  // (the word may still appear in the explanatory comment).
  assert.ok(!/sessionSecretSource:/.test(routes));
  assert.ok(!/sessionSecretSource\(\)/.test(routes));
});
