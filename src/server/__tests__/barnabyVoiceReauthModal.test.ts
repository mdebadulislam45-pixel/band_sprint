import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');
const barnaby = readFileSync(new URL('../../components/FloatingBarnaby.tsx', import.meta.url), 'utf8');
const header = readFileSync(new URL('../../components/navigation/AppHeader.tsx', import.meta.url), 'utf8');
const installBtn = readFileSync(new URL('../../components/common/PWAInstallButton.tsx', import.meta.url), 'utf8');

test('reauth modal mounted in signed-in shell too (screenshot root cause)', () => {
  // Was only in pre-login branch: signed-in toast, modal state true, unmounted.
  assert.equal((app.match(/<SessionReauthModal/g) || []).length, 2);
  // Lazy since the entry-payload pass, but never a null chunk: both
  // mounts sit behind a labelled ModalLoadingFallback and the loader
  // is the bounded-retry lazyWithRetry (stale-shell recovery).
  assert.match(app, /const SessionReauthModal = lazyWithRetry\(\(\) => import\('\.\/components\/auth\/SessionReauthModal'\)/);
  assert.ok((app.match(/ModalLoadingFallback label="Loading sign-in…"/g) || []).length >= 2);
});

test('toast clickable CTA opens reauth; signed-in voice attempt stays silent', () => {
  assert.equal((app.match(/Confirm now/g) || []).length, 2);
  assert.match(app, /toastAction === 'reauth' \? 15000/);
  // Login-once rule: a locally signed-in student gets no modal/toast
  // on a TTS 401 — session auto-renews, device voice is the fallback.
  assert.match(app, /if \(locallySignedIn\) return;/);
});

test('Barnaby obstacle avoidance moves or docks off controls', () => {
  assert.match(barnaby, /collectExtraObstacles/);
  assert.match(barnaby, /isInteractiveObstructed\(cur, size, obstacles\)/);
  assert.match(barnaby, /pickSafeParkSpot/);
  assert.match(barnaby, /else if \(!spot\) \{\s+toggleMinimized\(true\)/);
});

test('installed state shown, install button does not vanish silently', () => {
  assert.match(header, /Installed ✓/);
  assert.match(installBtn, /App installed ✓/);
});
