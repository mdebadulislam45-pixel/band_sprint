import { useSyncExternalStore } from 'react';

/**
 * Shared PWA install state (Phase D).
 *
 * Previously every component mounted its own `usePWAInstall` hook instance,
 * so each one registered separate beforeinstallprompt listeners and held a
 * separate copy of the deferred prompt: an event that fired before a
 * component mounted was missed by that component, and a dismissed prompt
 * stayed in state and could be re-prompted (the browser only allows
 * prompt() once per event). This module captures the event once, at import
 * time, and shares one state snapshot with every subscriber.
 */

export interface BeforeInstallPromptEventLike {
  preventDefault: () => void;
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface PWAInstallState {
  /** A deferred beforeinstallprompt is available to prompt with. */
  isInstallable: boolean;
  /** Running as the installed app (standalone display mode / appinstalled). */
  isInstalled: boolean;
  /** iOS/iPadOS Safari-family browser: no beforeinstallprompt, manual steps. */
  isIOS: boolean;
}

export type InstallAction = 'installed' | 'prompt' | 'ios-instructions' | 'generic-instructions';
export type InstallPromptOutcome = 'accepted' | 'dismissed' | 'unavailable';

/** Pure decision: what should an Install control do right now? */
export function decideInstallAction(state: PWAInstallState): InstallAction {
  if (state.isInstalled) return 'installed';
  if (state.isInstallable) return 'prompt';
  if (state.isIOS) return 'ios-instructions';
  return 'generic-instructions';
}

/**
 * iPhone/iPod/iPad user agents, plus iPadOS Safari which reports a desktop
 * Macintosh UA but exposes multi-touch. A real Mac reports maxTouchPoints 0.
 */
export function isIOSUserAgent(userAgent: string, maxTouchPoints = 0): boolean {
  if (/iPad|iPhone|iPod/.test(userAgent)) return true;
  return /Macintosh/.test(userAgent) && maxTouchPoints > 1;
}

/** Installed-app detection: display-mode media query or iOS navigator flag. */
export function isStandaloneDisplayMode(input: {
  displayModeStandalone: boolean;
  navigatorStandalone?: boolean;
}): boolean {
  return input.displayModeStandalone || input.navigatorStandalone === true;
}

export interface PWAInstallStore {
  getSnapshot: () => PWAInstallState;
  subscribe: (listener: () => void) => () => void;
  handleBeforeInstallPrompt: (event: BeforeInstallPromptEventLike) => void;
  handleAppInstalled: () => void;
  setInstalled: (installed: boolean) => void;
  promptInstall: () => Promise<InstallPromptOutcome>;
}

export function createPWAInstallStore(
  initial: Partial<PWAInstallState> = {}
): PWAInstallStore {
  let deferredPrompt: BeforeInstallPromptEventLike | null = null;
  let state: PWAInstallState = {
    isInstallable: false,
    isInstalled: false,
    isIOS: false,
    ...initial
  };
  const listeners = new Set<() => void>();

  const emit = (patch: Partial<PWAInstallState>) => {
    const next = { ...state, ...patch };
    if (
      next.isInstallable === state.isInstallable &&
      next.isInstalled === state.isInstalled &&
      next.isIOS === state.isIOS
    ) {
      return;
    }
    state = next;
    listeners.forEach((listener) => listener());
  };

  return {
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    handleBeforeInstallPrompt: (event) => {
      // Suppress Chrome's mini-infobar; we prompt from our own button.
      event.preventDefault();
      deferredPrompt = event;
      emit({ isInstallable: true });
    },
    handleAppInstalled: () => {
      deferredPrompt = null;
      emit({ isInstalled: true, isInstallable: false });
    },
    setInstalled: (installed) => {
      if (installed) deferredPrompt = null;
      emit(
        installed
          ? { isInstalled: true, isInstallable: false }
          : { isInstalled: false }
      );
    },
    promptInstall: async () => {
      const promptEvent = deferredPrompt;
      if (!promptEvent) return 'unavailable';
      // prompt() may only be called once per event, whatever the outcome:
      // consume it up front so a dismissed prompt is never re-prompted.
      deferredPrompt = null;
      emit({ isInstallable: false });
      try {
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        if (outcome === 'accepted') {
          emit({ isInstalled: true });
          return 'accepted';
        }
        return 'dismissed';
      } catch {
        return 'unavailable';
      }
    }
  };
}

export const PWA_INSTALLED_FLAG_KEY = 'bandsprint_pwa_installed_v1';

function detectInitialState(): Partial<PWAInstallState> {
  if (typeof window === 'undefined') return {};
  const nav = window.navigator as Navigator & { standalone?: boolean };
  let persistedInstalled = false;
  try { persistedInstalled = window.localStorage?.getItem(PWA_INSTALLED_FLAG_KEY) === '1'; } catch {}
  return {
    isIOS: isIOSUserAgent(nav.userAgent || '', nav.maxTouchPoints || 0),
    isInstalled: persistedInstalled || isStandaloneDisplayMode({
      displayModeStandalone:
        typeof window.matchMedia === 'function' &&
        ['standalone','fullscreen','minimal-ui','window-controls-overlay'].some((m) => window.matchMedia(`(display-mode: ${m})`).matches),
      navigatorStandalone: nav.standalone
    })
  };
}

const store = createPWAInstallStore(detectInitialState());

// Capture install events as soon as any install UI module loads, so a
// beforeinstallprompt that fires before the button mounts is not lost.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    store.handleBeforeInstallPrompt(event as unknown as BeforeInstallPromptEventLike);
  });
  window.addEventListener('appinstalled', () => {
    try { window.localStorage?.setItem(PWA_INSTALLED_FLAG_KEY, '1'); } catch {}
    store.handleAppInstalled();
  });
  if (store.getSnapshot().isInstalled) {
    try { window.localStorage?.setItem(PWA_INSTALLED_FLAG_KEY, '1'); } catch {}
  }
  if (typeof window.matchMedia === 'function') {
    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    const onStandaloneChange = (event: MediaQueryListEvent) => {
      if (event.matches) store.setInstalled(true);
    };
    if (typeof standaloneQuery.addEventListener === 'function') {
      standaloneQuery.addEventListener('change', onStandaloneChange);
    }
  }

  // Already installed but browsing in a tab: Chrome won't fire
  // beforeinstallprompt again, so ask getInstalledRelatedApps (needs
  // related_applications webapp entry in the manifest). Hide Install then.
  const navAny = window.navigator as Navigator & {
    getInstalledRelatedApps?: () => Promise<Array<{ platform?: string }>>;
  };
  if (typeof navAny.getInstalledRelatedApps === 'function') {
    navAny.getInstalledRelatedApps()
      .then((apps) => {
        if (apps?.length) {
          try { window.localStorage?.setItem(PWA_INSTALLED_FLAG_KEY, '1'); } catch {}
          store.setInstalled(true);
        } else if (!isStandaloneDisplayMode({
          displayModeStandalone: typeof window.matchMedia === 'function' &&
            ['standalone','fullscreen','minimal-ui','window-controls-overlay'].some((m) => window.matchMedia(`(display-mode: ${m})`).matches),
          navigatorStandalone: (window.navigator as Navigator & { standalone?: boolean }).standalone
        })) {
          // Authoritative empty + not standalone: app was uninstalled,
          // clear the persisted flag so Install returns.
          try { window.localStorage?.removeItem(PWA_INSTALLED_FLAG_KEY); } catch {}
          store.setInstalled(false);
        }
      })
      .catch(() => {});
  }
}

const SERVER_SNAPSHOT: PWAInstallState = {
  isInstallable: false,
  isInstalled: false,
  isIOS: false
};

/** Shared install state for every Install control on the page. */
export function usePWAInstallState(): PWAInstallState & {
  promptInstall: () => Promise<InstallPromptOutcome>;
} {
  const state = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    () => SERVER_SNAPSHOT
  );
  return { ...state, promptInstall: store.promptInstall };
}
