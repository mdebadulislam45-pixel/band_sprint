import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('Phase A4 — coach timeout, non-blocking loaders, headset test', () => {
  it('Smart Coach has a hard 15s cap with a plain fallback message', () => {
    const card = read('src/components/home/AISmartCoachCard.tsx');
    assert.match(card, /15_000/);
    assert.match(card, /Coach is taking longer than usual/);
    const service = read('src/services/smartCoachService.ts');
    // Local fallback is cached so repeat visits do not re-wait on Analysing.
    assert.match(service, /writeCachedSmartCoachBrief\(payload\.focusMode, fallback, payload\.streakDays\)/);
  });

  it('no blank full-screen blocking Suspense fallbacks remain in App', () => {
    const app = read('src/App.tsx');
    assert.doesNotMatch(app, /fixed inset-0 z-50 bg-\[#F7F9F8\]/);
    // Wave 1 speed superseded the Phase A idle-preload of all five hubs:
    // it competed with the open page. Hover/focus prefetch (with the
    // saveData/2G guard in prefetchRoute) is the warming mechanism now.
    // Barnaby's idle deferral is allowed; idle hub preloading is not.
    assert.doesNotMatch(app, /requestIdleCallback\(\(\) =>[^)]*prefetch/);
    const router = read('src/router/useAppRouter.ts');
    assert.match(router, /export function prefetchRoute/);
    assert.match(router, /saveData/);
    const bottomNav = read('src/components/navigation/BottomNav.tsx');
    assert.match(bottomNav, /onMouseEnter=\{\(\) => prefetchRoute/);
    assert.match(bottomNav, /onFocus=\{\(\) => prefetchRoute/);
  });

  it('PageLoader never sits on a silent skeleton forever', () => {
    const loader = read('src/components/common/LoadingStates.tsx');
    assert.match(loader, /PAGE_LOADER_SLOW_MS = 13_000/);
    assert.match(loader, /taking longer than usual/);
    assert.match(loader, /Check your connection/);
    assert.match(loader, /window\.location\.reload\(\)/);
    assert.match(loader, />\s*Retry\s*</);
  });

  it('headset test plays a local tone with visible confirmation and hint', () => {
    const mock = read('src/components/listening/ListeningExamMockMode.tsx');
    assert.match(mock, /playHeadsetTestTone/);
    assert.match(mock, /Playing test sound…/);
    assert.match(mock, /No sound\? Check your headset/);
  });
});
