import { useEffect } from 'react';

export const FULLSCREEN_ACTIVE_CLASS = 'bandsprint-fullscreen-active';
export const FULLSCREEN_SECTION_CLASS = 'bandsprint-fullscreen-section';
export const FULLSCREEN_WORKSPACE_CLASS = 'bandsprint-fullscreen-workspace';
export const FULLSCREEN_SCROLL_CLASS = 'bandsprint-fullscreen-scroll';
export const FULLSCREEN_OVERLAY_CLASS = 'bandsprint-fullscreen-overlay';

let activeFullScreenLockCount = 0;

function applyDocumentFullScreenLock(lock: boolean): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  const body = document.body;

  if (lock) {
    html.classList.add(FULLSCREEN_ACTIVE_CLASS);
    body.classList.add(FULLSCREEN_ACTIVE_CLASS);
    html.setAttribute('data-fullscreen-active', 'true');
  } else {
    html.classList.remove(FULLSCREEN_ACTIVE_CLASS);
    body.classList.remove(FULLSCREEN_ACTIVE_CLASS);
    html.removeAttribute('data-fullscreen-active');
  }
}

export interface UseFullScreenSectionOptions {
  lockBodyScroll?: boolean;
}

export interface FullScreenSectionState {
  isFullScreen: boolean;
  sectionClassName: string;
  workspaceClassName: string;
  scrollClassName: string;
  overlayClassName: string;
}

/**
 * Unified hook for full-screen BandSprint workspaces, daily sprints, labs, and exam overlays.
 * Uses reference-counted document locking so nested overlays never prematurely unlock background scroll.
 */
export function useFullScreenSection(
  enabled: boolean = true,
  options?: UseFullScreenSectionOptions
): FullScreenSectionState {
  const lockBodyScroll = options?.lockBodyScroll !== false;

  useEffect(() => {
    if (!enabled || !lockBodyScroll || typeof document === 'undefined') {
      return;
    }

    activeFullScreenLockCount += 1;
    if (activeFullScreenLockCount === 1) {
      applyDocumentFullScreenLock(true);
    }

    return () => {
      activeFullScreenLockCount = Math.max(0, activeFullScreenLockCount - 1);
      if (activeFullScreenLockCount === 0) {
        applyDocumentFullScreenLock(false);
      }
    };
  }, [enabled, lockBodyScroll]);

  return {
    isFullScreen: enabled,
    sectionClassName: enabled ? FULLSCREEN_SECTION_CLASS : '',
    workspaceClassName: enabled ? FULLSCREEN_WORKSPACE_CLASS : '',
    scrollClassName: enabled ? FULLSCREEN_SCROLL_CLASS : '',
    overlayClassName: FULLSCREEN_OVERLAY_CLASS,
  };
}
