import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (p: string) => fs.readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');

test('supabase client: env-gated, confirm-aware, recovery capture', () => {
  const s = read('src/lib/supabaseAuth.ts');
  assert.match(s, /VITE_SUPABASE_URL/);
  assert.match(s, /needsEmailConfirm/);
  assert.match(s, /captureSupabaseRecoveryTokens/);
  assert.match(s, /\/recover/);
  assert.doesNotMatch(s, /service_role|SERVICE_ROLE/);
});

test('server bridge verifies token and links by email, never trusts client', () => {
  const s = read('src/server/supabaseAuth.ts');
  assert.match(s, /\/auth\/v1\/user/);
  assert.match(s, /findUserBySupabaseUid/);
  assert.match(s, /findUserByEmail/);
  const r = read('src/server/routes/authRoutes.ts');
  assert.match(r, /\/supabase-session/);
  assert.match(r, /issueSession\(req, res, user\)/);
});

test('dual-run: supabase first, firebase fallback, reset both', () => {
  const s = read('src/services/authService.ts');
  assert.match(s, /trySupabaseSignIn/);
  assert.match(s, /supabaseRequestPasswordReset/);
  assert.match(s, /sendResetPasswordEmail/);
  assert.match(s, /bandsprint_supabase_recovery/);
});

test('schema: profiles/progress RLS own-row, anon revoked', () => {
  const s = read('supabase/schema.sql');
  assert.match(s, /CREATE TABLE IF NOT EXISTS public\.profiles/);
  assert.match(s, /CREATE TABLE IF NOT EXISTS public\.progress_sync/);
  assert.match(s, /auth\.uid\(\) = id/);
  assert.match(s, /REVOKE ALL ON public\.profiles FROM anon/);
  assert.match(s, /supabase_uid UUID UNIQUE/);
});

test('render env documented without secret values', () => {
  const y = read('render.yaml');
  for (const k of ['VITE_SUPABASE_URL','VITE_SUPABASE_PUBLISHABLE_KEY','VITE_SUPABASE_ANON_KEY','SUPABASE_PUBLISHABLE_KEY','SUPABASE_ANON_KEY','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY']) assert.match(y, new RegExp(k));
  assert.doesNotMatch(y, /eyJ[A-Za-z0-9_-]{20,}/);
});

test('new publishable/secret keys + legacy both supported, apikey header only', async () => {
  const client = read('src/lib/supabaseAuth.ts');
  assert.match(client, /VITE_SUPABASE_PUBLISHABLE_KEY/);
  assert.match(client, /sb_secret_/); // browser refuses a pasted secret key
  assert.doesNotMatch(client, /Authorization: `Bearer \$\{SUPABASE/);
  const server = read('src/server/supabaseAuth.ts');
  assert.match(server, /SUPABASE_PUBLISHABLE_KEY/);
  assert.match(server, /SUPABASE_SECRET_KEY/);
  const { supabaseRestHeaders } = await import('../supabaseSync.ts');
  // New secret key: apikey only, never Bearer (not a JWT).
  assert.deepEqual(supabaseRestHeaders('sb_secret_example'), { apikey: 'sb_secret_example' });
  // Legacy service_role JWT: Bearer retained for PostgREST role.
  assert.deepEqual(supabaseRestHeaders('eyJlegacy'), { apikey: 'eyJlegacy', Authorization: 'Bearer eyJlegacy' });
  const { supabasePublishableKey, supabaseSecretKey } = await import('../supabaseAuth.ts');
  assert.equal(supabasePublishableKey({ SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x', SUPABASE_ANON_KEY: 'legacy' } as any), 'sb_publishable_x');
  assert.equal(supabasePublishableKey({ SUPABASE_ANON_KEY: 'legacy' } as any), 'legacy');
  assert.equal(supabaseSecretKey({ SUPABASE_SECRET_KEY: 'sb_secret_x', SUPABASE_SERVICE_ROLE_KEY: 'legacy' } as any), 'sb_secret_x');
  assert.equal(supabaseSecretKey({ SUPABASE_SERVICE_ROLE_KEY: 'legacy' } as any), 'legacy');
});
