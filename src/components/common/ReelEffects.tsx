import React from 'react';

/**
 * Reel-style micro-effects (search morph, liquid fill, origin menu,
 * theme slide, toast check, success stagger, annotation sweep live
 * in index.css). This file holds the one piece CSS cannot draw
 * alone: the animated toast check — circle then tick stroke-draw,
 * stilled to a plain check under reduced motion / exam-quiet.
 */
export const AnimatedToastCheck: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    aria-hidden="true"
    data-testid="animated-toast-check"
    className={`bs-toast-check ${className}`}
    viewBox="0 0 24 24"
    fill="none"
  >
    <circle className="bs-toast-check-ring" cx="12" cy="12" r="10" />
    <path className="bs-toast-check-tick" d="M8 12.5l2.6 2.6L16 9.5" />
  </svg>
);

/** Success stagger wrapper: children rise in sequence (CSS delays). */
export const SuccessStagger: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div className={`bs-success-stagger ${className}`}>{children}</div>
);
