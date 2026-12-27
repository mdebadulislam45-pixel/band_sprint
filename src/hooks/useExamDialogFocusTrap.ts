import { useEffect } from 'react';

/**
 * Shared focus trap for exam-room modal overlays (Wave 10-3).
 *
 * Exam overlays are plain fixed-position divs in each exam component.
 * Marking the overlay panel with `data-exam-dialog`, `role="dialog"` and
 * `aria-modal="true"` plus this hook gives them the same behaviour as
 * ResponsiveModal: initial focus moves into the dialog, Tab/Shift+Tab
 * cycle inside it, and focus returns to the invoking control on close.
 * Escape is deliberately NOT handled here — leaving an exam dialog must
 * go through its explicit buttons, never an accidental keypress.
 */
export function useExamDialogFocusTrap(anyDialogOpen: boolean): void {
  useEffect(() => {
    if (!anyDialogOpen || typeof document === 'undefined') return;
    const previouslyFocused = document.activeElement as HTMLElement | null;

    const getDialog = (): HTMLElement | null => {
      // [data-focus-trap-dialog] is the same contract for non-exam
      // dialogs (global search) that reuse this trap.
      const dialogs = document.querySelectorAll<HTMLElement>(
        '[data-exam-dialog], [data-focus-trap-dialog]'
      );
      return dialogs.length > 0 ? dialogs[dialogs.length - 1] : null;
    };
    const getFocusables = (dialog: HTMLElement): HTMLElement[] =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);

    const focusTimer = window.setTimeout(() => {
      const dialog = getDialog();
      if (!dialog) return;
      const focusables = getFocusables(dialog);
      (focusables[0] ?? dialog).focus?.();
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const dialog = getDialog();
      if (!dialog) return;
      const focusables = getFocusables(dialog);
      if (focusables.length === 0) {
        e.preventDefault();
        dialog.focus?.();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!active || !dialog.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown, true);
      previouslyFocused?.focus?.();
    };
  }, [anyDialogOpen]);
}
