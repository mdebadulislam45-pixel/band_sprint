import React from 'react';

interface BandSprintMarkProps {
  className?: string;
  size?: number;
  variant?: 'light' | 'dark' | 'default';
}

/**
 * BandSprint mark: a B whose two bowls are forward arrows.
 * Band = the score you are chasing. Arrows = the sprint to reach it.
 * Flat colour only, same geometry as public/favicon.svg and
 * scripts/generateIcons.mjs (see docs/LOGO.md). Do not add gradients,
 * glow or sparkle — that is exactly what this redesign removed.
 */
export const BandSprintMark: React.FC<BandSprintMarkProps> = ({
  className = '',
  size = 32,
  variant = 'default'
}) => {
  const upperFill = variant === 'dark' ? '#F7F9F8' : '#0F4C45';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Upper stem + bowl: forward arrow */}
      <path d="M48 44h40v80H48Z" fill={upperFill} />
      <path
        fillRule="evenodd"
        d="M88 44h62l48 40-48 40H88Z M106 72h32l22 12-22 12h-32Z"
        fill={upperFill}
      />
      {/* Lower stem + bowl: forward arrow, amber, slightly larger */}
      <path d="M48 132h40v80H48Z" fill="#F4A62A" />
      <path
        fillRule="evenodd"
        d="M88 132h70l50 40-50 40H88Z M106 160h40l24 12-24 12h-40Z"
        fill="#F4A62A"
      />
    </svg>
  );
};
