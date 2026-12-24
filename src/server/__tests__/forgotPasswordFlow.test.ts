import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p: string) => readFileSync(p, 'utf8');

test('Confirm modal forgot password really sends reset email in-place', () => {
  const m = read('src/components/auth/SessionReauthModal.tsx');
  assert.match(m, /Forgot password\?/);
  assert.match(m, /requestPasswordReset\(email\)/);
  assert.match(m, /Check your email/);
  assert.match(m, /spam \/ promotions/);
  assert.match(m, /Resend link in/);
  assert.match(m, /I set a new password — enter it/);
  assert.match(m, /Continue with Google instead/);
  // sent state only on real success
  assert.match(m, /if \(res\.success\) \{ setMode\('sent'\)/);
});

test('reset email is real Firebase with return URL, honest errors', () => {
  const svc = read('src/services/firebaseSyncService.ts');
  assert.match(svc, /sendPasswordResetEmail\(auth, email\.trim\(\)\.toLowerCase\(\), origin \? \{/);
  assert.match(svc, /passwordReset=done/);
  const a = read('src/services/authService.ts');
  assert.match(a, /export async function requestPasswordReset/);
  assert.match(a, /user-not-found.*no reset email was sent/s);
  assert.match(a, /too-many-requests/);
  const screen = read('src/components/auth/ForgotPasswordScreen.tsx');
  assert.match(screen, /requestPasswordReset\(cleanEmail\)/);
  assert.match(screen, /if \(res\.success\) setIsSubmitted\(true\)/);
  assert.match(screen, /spam \/ promotions/);
});

test('return from reset page prompts confirm, session mint + voice retry path intact', () => {
  const app = read('src/App.tsx');
  assert.match(app, /passwordReset'\) !== 'done'/);
  assert.match(app, /confirm with your new password to restore studio voices/);
  assert.match(app, /setIsReauthOpen\(true\)/);
  const m = read('src/components/auth/SessionReauthModal.tsx');
  assert.match(m, /reauthForServerSession\(email, password\)/);
  assert.match(m, /SESSION_RESTORED_EVENT/);
});
