import { useEffect, useRef } from 'react';

/**
 * Shared modal-dialog behaviour for hand-rolled dialogs that do not use
 * ResponsiveModal: Escape dismissal, a real focus trap (Tab/Shift+Tab
 * cycle inside, and focus that somehow lands outside is pulled back
 * in), initial focus, return focus to the opener, and body scroll lock.
 *
 * Usage: call unconditionally (before any `if (!isOpen) return null`),
 * spread the returned ref onto the dialog element, and give that element
 * role="dialog" aria-modal="true" tabIndex={-1} plus an accessible name.
 */

export const MODAL_FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Pure trap decision, exported for tests: given how many focusable
 * elements the dialog has, the index of the currently focused one
 * (-1 when focus is outside the dialog), and the Tab direction, return
 * the index focus must move to, or null to let the browser move focus
 * normally (still inside the dialog).
 */
export function nextTrapFocusIndex(
  count: number,
  activeIndex: number,
  shiftKey: boolean
): number | null {
  if (count <= 0) return null;
  if (activeIndex < 0) return shiftKey ? count - 1 : 0;
  if (shiftKey && activeIndex === 0) return count - 1;
  if (!shiftKey && activeIndex === count - 1) return 0;
  return null;
}

export interface UseModalDialogOptions {
  isOpen: boolean;
  onClose: () => void;
  /** Set false when the caller already handles Escape (e.g. nested flow). */
  closeOnEscape?: boolean;
  /** Set false when the caller already locks body scroll. */
  lockScroll?: boolean;
}

export function useModalDialog<T extends HTMLElement = HTMLDivElement>({
  isOpen,
  onClose,
  closeOnEscape = true,
  lockScroll = true,
}: UseModalDialogOptions) {
  const dialogRef = useRef<T | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusTimer = window.setTimeout(() => {
      const dialog = dialogRef.current;
      if (!dialog || dialog.contains(document.activeElement)) return;
      const preferred = dialog.querySelector<HTMLElement>('[data-autofocus]');
      const first = dialog.querySelector<HTMLElement>(MODAL_FOCUSABLE_SELECTOR);
      (preferred ?? first ?? dialog).focus?.();
    }, 0);

    const originalOverflow = document.body.style.overflow;
    if (lockScroll) document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closeOnEscape) {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE_SELECTOR)
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusables.length === 0) {
        e.preventDefault();
        dialog.focus?.();
        return;
      }
      const activeIndex = focusables.indexOf(document.activeElement as HTMLElement);
      const next = nextTrapFocusIndex(focusables.length, activeIndex, e.shiftKey);
      if (next !== null) {
        e.preventDefault();
        focusables[next].focus();
      }
    };

    // Capture phase: the trap must win over page-level Tab handlers,
    // and Escape must not fall through to whatever opened the dialog.
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown, true);
      if (lockScroll) document.body.style.overflow = originalOverflow;
      // Return focus only if it is still inside the closing dialog (or
      // lost to body); never yank it from somewhere the user moved to.
      const active = document.activeElement;
      if (
        previouslyFocused &&
        document.contains(previouslyFocused) &&
        (active === document.body || dialogRef.current?.contains(active))
      ) {
        previouslyFocused.focus?.();
      }
    };
  }, [isOpen, closeOnEscape, lockScroll]);

  return dialogRef;
}
