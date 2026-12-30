import type { Transition, Variants } from 'framer-motion';

/**
 * Shared sidebar motion constants. Kept out of DesktopSidebar so the
 * mobile drawer can use them without statically importing (and thus
 * downloading) the whole desktop sidebar chunk.
 */
export const SIDEBAR_LAYOUT_SPRING: Transition = {
  layout: { type: 'spring', stiffness: 420, damping: 34, mass: 0.8 },
  opacity: { duration: 0.18, ease: [0.22, 1, 0.36, 1] },
  scale: { type: 'spring', stiffness: 440, damping: 28 }
};

export const ACTIVE_PILL_VARIANTS: Variants = {
  initial: { opacity: 0, scale: 0.92 },
  animate: {
    opacity: 1,
    scale: 1,
    transition: SIDEBAR_LAYOUT_SPRING
  },
  exit: {
    opacity: 0,
    scale: 0.94,
    transition: { duration: 0.15, ease: 'easeOut' }
  }
};

export const ACTIVE_ACCENT_BAR_VARIANTS: Variants = {
  initial: { opacity: 0, scaleY: 0.25 },
  animate: {
    opacity: 1,
    scaleY: 1,
    transition: { type: 'spring', stiffness: 460, damping: 28 }
  },
  exit: {
    opacity: 0,
    scaleY: 0.25,
    transition: { duration: 0.14 }
  }
};
