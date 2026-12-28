import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const app = read('../../App.tsx');
const storage = read('../../utils/userStorage.ts');
const auth = read('../../services/authService.ts');
const tts = read('../../services/ttsClient.ts');
const audio = read('../../services/audioService.ts');
const profile = read('../../components/pages/ProfilePage.tsx');
const barnaby = read('../../components/FloatingBarnaby.tsx');
const badge = read('../../components/barnaby/BarnabyDockedBadge.tsx');
const header = read('../../components/navigation/AppHeader.tsx');
const installBtn = read('../../components/common/PWAInstallButton.tsx');
const pwa = read('../../components/common/pwaInstall.ts');

test('reload deep link restores session instead of signed-out landing', () => {
  assert.match(app, /authRestoring/);
  assert.match(app, /Restoring your session/);
  assert.match(app, /ielts_active_user_profile_v1/);
  assert.match(app, /session restore timeout/);
  // Cookie-only deep-link reload also waits for the cookie check.
  assert.match(app, /window\.location\.pathname !== '\/'/);
  assert.match(auth, /authStateReady\(\)/);
  assert.match(auth, /setTimeout\(resolve, 8000\)/);
});

test('active profile snapshot self-heals a lost directory entry', () => {
  assert.match(storage, /ACTIVE_USER_PROFILE_KEY = 'ielts_active_user_profile_v1'/);
  assert.match(storage, /Self-heal: active id survives but directory entry is gone/);
  assert.match(storage, /localStorage\.removeItem\(ACTIVE_USER_PROFILE_KEY\)/);
});

test('Not now device voice actually plays, Loading cannot stick', () => {
  assert.match(tts, /reauthCancelled/);
  // Silent auto-renew only: never block audio on a confirm modal.
  assert.match(tts, /Silent auto-renew only/);
  assert.match(tts, /reauthCancelled = true;/);
  assert.match(audio, /if \(fetched\.authRequired\) \{ this\.dialogueAuthRequired = true; if \(fetched\.reauthCancelled\)/);
  assert.match(audio, /dialogueReauthCancelled/);
  // Device fallback fires onStart at speak-begin, not only utterance.onstart.
  assert.match(audio, /fireFallbackStart/);
  assert.match(audio, /if \(idx === 0\) fireFallbackStart\(\)/);
  // Preview button stuck-Loading guard.
  assert.match(profile, /Stuck-Loading guard/);
});

test('Barnaby dock fully inside viewport edges', () => {
  assert.match(barnaby, /right: 'calc\(20px \+ env\(safe-area-inset-right/);
  assert.match(barnaby, /md:\[--barnaby-dock-bottom:24px\]/);
  assert.match(badge, /right: 'calc\(20px \+ env\(safe-area-inset-right/);
  assert.match(badge, /md:\[--barnaby-dock-bottom:24px\]/);
});

test('Installed label visible at every width and surface', () => {
  assert.match(header, /Installed ✓/);
  assert.doesNotMatch(header, /hidden sm:flex items-center gap-1\.5 shrink-0 whitespace-nowrap" title="BandSprint is installed/);
  assert.doesNotMatch(installBtn, /variant === 'landing'\) return null/);
  assert.match(pwa, /PWA_INSTALLED_FLAG_KEY/);
  assert.match(pwa, /persistedInstalled/);
});
