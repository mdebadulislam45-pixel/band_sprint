import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');

test('every login provider fetch is bounded', () => {
  const sb = read('src/lib/supabaseAuth.ts');
  assert.match(sb, /fetchWithAuthTimeout/);
  const auth = read('src/services/authService.ts');
  for (const ep of ['/api/auth/login', '/api/auth/register', '/api/auth/supabase-session', '/api/auth/google/verify']) {
    assert.match(auth, new RegExp(`fetchWithAuthTimeout\\('${ep.replace(/\//g, '\\/')}'`), ep);
  }
  assert.match(auth, /One retry: Render cold start/);
  assert.match(auth, /requestPasswordResetInner/);
  assert.match(auth, /withAuthTimeout\(requestPasswordResetInner\(email\), 18000/);
});

test('google popup success never waits on profile sync/bridge', () => {
  const fb = read('src/services/firebaseSyncService.ts');
  assert.match(fb, /void withAuthTimeout\(this\.syncUserProfile\(result\.user, true\)/);
  assert.match(fb, /withAuthTimeout\(getDoc\(userDocRef\)/);
  assert.match(fb, /withAuthTimeout\(fbUser\.getIdToken\(\)/);
});

test('modal spinner watchdog + null google user clears loading', () => {
  const modal = read('src/components/auth/ProductionAuthModal.tsx');
  assert.match(modal, /Spinner watchdog/);
  assert.match(modal, /Google sign-in did not finish/);
});

test('reset modal watchdog, cancel/google never disabled by busy', () => {
  const m = read('src/components/auth/SessionReauthModal.tsx');
  assert.match(m, /Busy watchdog/);
  assert.doesNotMatch(m, /onClick=\{cancel\} disabled=\{busy\}/);
  assert.doesNotMatch(m, /onClick=\{google\} disabled=\{busy\}/);
});

test('persistent session months + sliding refresh, no blocking confirm modal', () => {
  assert.match(read('src/server/sessionToken.ts'), /180 \* 24/);
  assert.match(read('src/server/routes/authRoutes.ts'), /maxAge: 180 \* 24/);
  assert.match(read('src/server/routes/authRoutes.ts'), /Sliding refresh/);
  const app = read('src/App.tsx');
  assert.match(app, /Logged-in UI: silent/);
  assert.match(app, /restoreCapTimer/);
  assert.doesNotMatch(app, /guest_local|Continue as guest/);
});

test('reset delivers via Firebase first, never Supabase anti-enumeration short-circuit', () => {
  const auth = read('src/services/authService.ts');
  const inner = auth.slice(auth.indexOf('requestPasswordResetInner'));
  assert.ok(inner.indexOf('sendResetPasswordEmail') < inner.indexOf('supabaseRequestPasswordReset'));
  assert.match(read('src/components/auth/ProductionAuthModal.tsx'), /requestPasswordReset\(cleanEmail\)/);
  assert.match(read('src/components/AuthModal.tsx'), /requestPasswordReset\(trimmed\)/);
});

test('logged-in audio never prompts confirm/login', () => {
  const tts = read('src/services/ttsClient.ts');
  assert.match(tts, /UI logged in = never prompt/);
  assert.doesNotMatch(tts, /Confirm it is you once/);
  const app = read('src/App.tsx');
  assert.match(app, /Silent session renewal/);
  assert.doesNotMatch(read('src/components/auth/SessionReauthModal.tsx'), /Confirm it is you/);
});
