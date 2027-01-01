import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPWAInstallStore,
  decideInstallAction,
  isIOSUserAgent,
  isStandaloneDisplayMode,
  type BeforeInstallPromptEventLike
} from '../../components/common/pwaInstall';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

function fakePromptEvent(outcome: 'accepted' | 'dismissed') {
  const calls = { preventDefault: 0, prompt: 0 };
  const event: BeforeInstallPromptEventLike = {
    preventDefault: () => {
      calls.preventDefault += 1;
    },
    prompt: async () => {
      calls.prompt += 1;
    },
    userChoice: Promise.resolve({ outcome })
  };
  return { event, calls };
}

describe('Phase D — install-state decision (pure)', () => {
  it('installed wins over everything (button hides)', () => {
    assert.equal(
      decideInstallAction({ isInstalled: true, isInstallable: true, isIOS: true }),
      'installed'
    );
  });

  it('deferred prompt is used when available', () => {
    assert.equal(
      decideInstallAction({ isInstalled: false, isInstallable: true, isIOS: false }),
      'prompt'
    );
  });

  it('iOS without a prompt gets Add to Home Screen steps', () => {
    assert.equal(
      decideInstallAction({ isInstalled: false, isInstallable: false, isIOS: true }),
      'ios-instructions'
    );
  });

  it('other browsers without a prompt get generic steps', () => {
    assert.equal(
      decideInstallAction({ isInstalled: false, isInstallable: false, isIOS: false }),
      'generic-instructions'
    );
  });

  it('detects iPhone and iPadOS desktop-UA, not a real Mac', () => {
    assert.equal(
      isIOSUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'),
      true
    );
    assert.equal(
      isIOSUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5),
      true
    );
    assert.equal(
      isIOSUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0),
      false
    );
    assert.equal(isIOSUserAgent('Mozilla/5.0 (Linux; Android 14)'), false);
  });

  it('standalone via display-mode or iOS navigator flag', () => {
    assert.equal(
      isStandaloneDisplayMode({ displayModeStandalone: true }),
      true
    );
    assert.equal(
      isStandaloneDisplayMode({
        displayModeStandalone: false,
        navigatorStandalone: true
      }),
      true
    );
    assert.equal(
      isStandaloneDisplayMode({ displayModeStandalone: false }),
      false
    );
  });
});

describe('Phase D — shared install prompt store', () => {
  it('captures beforeinstallprompt and suppresses the mini-infobar', () => {
    const store = createPWAInstallStore();
    const { event, calls } = fakePromptEvent('accepted');
    store.handleBeforeInstallPrompt(event);
    assert.equal(calls.preventDefault, 1);
    assert.equal(store.getSnapshot().isInstallable, true);
  });

  it('accepted prompt marks installed and cannot be prompted again', async () => {
    const store = createPWAInstallStore();
    const { event, calls } = fakePromptEvent('accepted');
    store.handleBeforeInstallPrompt(event);
    assert.equal(await store.promptInstall(), 'accepted');
    assert.equal(store.getSnapshot().isInstalled, true);
    assert.equal(store.getSnapshot().isInstallable, false);
    assert.equal(await store.promptInstall(), 'unavailable');
    assert.equal(calls.prompt, 1);
  });

  it('dismissed prompt is consumed, never re-prompted', async () => {
    const store = createPWAInstallStore();
    const { event, calls } = fakePromptEvent('dismissed');
    store.handleBeforeInstallPrompt(event);
    assert.equal(await store.promptInstall(), 'dismissed');
    assert.equal(store.getSnapshot().isInstalled, false);
    assert.equal(store.getSnapshot().isInstallable, false);
    assert.equal(await store.promptInstall(), 'unavailable');
    assert.equal(calls.prompt, 1);
  });

  it('appinstalled hides install UI; subscribers are notified once per change', () => {
    const store = createPWAInstallStore();
    let notifications = 0;
    const unsubscribe = store.subscribe(() => {
      notifications += 1;
    });
    const { event } = fakePromptEvent('accepted');
    store.handleBeforeInstallPrompt(event);
    store.handleAppInstalled();
    store.handleAppInstalled();
    assert.equal(store.getSnapshot().isInstalled, true);
    assert.equal(notifications, 2);
    unsubscribe();
  });

  it('prompting with no captured event is unavailable, not a crash', async () => {
    const store = createPWAInstallStore();
    assert.equal(await store.promptInstall(), 'unavailable');
  });
});

describe('Phase D — visible Install button on signed-out landing', () => {
  it('hero renders the landing install variant as a secondary action', () => {
    const landing = read('src/components/landing/PreLoginLanding.tsx');
    assert.match(landing, /<PWAInstallButton variant="landing" \/>/);
    // One-primary-CTA contract (Phase B) is untouched.
    assert.match(landing, /data-testid="landing-primary-cta"/);
    assert.equal(landing.match(/data-testid="landing-primary-cta"/g)?.length, 1);
  });

  it('button is accessible, 44px, shows Installed label, falls back to steps', () => {
    const button = read('src/components/common/PWAInstallButton.tsx');
    assert.match(button, /data-testid=\{variant === 'landing' \? 'landing-install-button'/);
    assert.match(button, /aria-label=\{ariaLabel\}/);
    assert.match(button, /min-h-\[44px\]/);
    assert.match(button, /focus-visible:ring-2/);
    assert.match(button, /App installed ✓/);
    assert.match(button, /decideInstallAction/);
    assert.match(button, /outcome !== 'accepted'/);
    assert.doesNotMatch(button, /min-h-\[(3\d|4[0-3])px\]/);
  });

  it('shared store captures the event once at module load', () => {
    const util = read('src/components/common/pwaInstall.ts');
    assert.match(util, /addEventListener\('beforeinstallprompt'/);
    assert.match(util, /addEventListener\('appinstalled'/);
    assert.match(util, /\(display-mode: standalone\)/);
    assert.match(util, /useSyncExternalStore/);
  });

  it('modal: Escape, backdrop, focus restore, scrollable, iOS steps', () => {
    const modal = read('src/components/common/PWAInstallModal.tsx');
    // Escape/focus-trap/return-focus now live in the shared hook.
    assert.match(modal, /useModalDialog\(\{ isOpen, onClose \}\)/);
    const hook = read('src/components/common/useModalDialog.ts');
    assert.match(hook, /e\.key === 'Escape'/);
    assert.match(hook, /previouslyFocused\.focus/);
    assert.match(modal, /e\.target === e\.currentTarget/);
    assert.match(modal, /createPortal\(/);
    assert.match(modal, /max-h-\[calc\(100dvh-2rem\)\] overflow-y-auto/);
    assert.match(modal, /Add to Home Screen/);
    assert.match(modal, /min-w-\[44px\] min-h-\[44px\]/);
    // No unverified auto-sync claim.
    assert.doesNotMatch(modal, /Auto Cloud Sync/);
  });
});

describe('Phase D — mobile / navigation code fixes', () => {
  it('no sub-44px min-height tap targets in landing or navigation', () => {
    const files = [
      'src/components/landing/PreLoginLanding.tsx',
      'src/components/landing/LandingHeader.tsx',
      'src/components/landing/LandingFooter.tsx',
      'src/components/landing/LandingInteractiveSandbox.tsx',
      'src/components/navigation/AppHeader.tsx',
      'src/components/navigation/BottomNav.tsx',
      'src/components/navigation/DesktopSidebar.tsx',
      'src/components/navigation/MobileSidebarDrawer.tsx'
    ];
    for (const file of files) {
      assert.doesNotMatch(
        read(file),
        /min-h-\[(3\d|4[0-3])px\]/,
        `${file} still has a sub-44px tap target`
      );
    }
  });

  it('landing header switches to the menu below lg (no tablet overflow)', () => {
    const header = read('src/components/landing/LandingHeader.tsx');
    assert.match(header, /hidden lg:flex items-center gap-8/);
    assert.match(header, /flex lg:hidden items-center gap-1\.5 sm:gap-2/);
    assert.doesNotMatch(header, /hidden md:flex/);
  });

  it('app header does not clip the account dropdown', () => {
    const header = read('src/components/navigation/AppHeader.tsx');
    assert.match(header, /overflow-x-clip/);
    assert.doesNotMatch(header, /overflow-hidden transition-colors select-none/);
    assert.match(header, /aria-controls="account-menu"/);
    // Menu closes on route change.
    assert.match(header, /setShowAccountMenu\(false\);\n  \}, \[currentPage\]\);/);
  });

  it('drawer: dialog semantics, focus, scroll-lock restore, route close', () => {
    const drawer = read('src/components/navigation/MobileSidebarDrawer.tsx');
    assert.match(drawer, /role="dialog"/);
    assert.match(drawer, /aria-modal="true"/);
    assert.match(drawer, /closeButtonRef\.current\?\.focus\(\)/);
    assert.match(drawer, /document\.body\.style\.overflow = previousOverflow/);
    assert.match(drawer, /currentPage !== openedAtPageRef\.current/);
    // Sub-routes highlight their destination.
    assert.match(drawer, /currentPage\.startsWith\(`\$\{item\.route\}\/`\)/);
    // Five-destination structure unchanged (Phase B).
    const routes = [...drawer.matchAll(/route: '([^']+)'/g)].map((m) => m[1]);
    assert.deepEqual(routes.slice(0, 5), ['/', '/practice', '/learn', '/progress', '/profile']);
    assert.ok(routes.includes('/learn/coaches'), 'coaches shortcut keeps nav context');
  });

  it('global CSS does not force 100vw horizontal overflow', () => {
    const css = read('src/index.css');
    assert.match(css, /html, body \{\n  max-width: 100%;\n  overflow-x: clip;/);
  });
});
