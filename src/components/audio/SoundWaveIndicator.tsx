import React from 'react';

interface SoundWaveIndicatorProps {
  active?: boolean;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'pine' | 'gold' | 'light';
  className?: string;
  label?: string;
}

/**
 * Lightweight compositor-only (transform: scaleY) animated sound wave indicator
 * that appears smoothly while Web Speech / studio audio is actively playing.
 */
export const SoundWaveIndicator: React.FC<SoundWaveIndicatorProps> = ({
  active = true,
  size = 'sm',
  tone = 'pine',
  className = '',
  label = 'Pronunciation playing'
}) => {
  const heightClass =
    size === 'lg' ? 'h-5 gap-[3px]' : size === 'md' ? 'h-4 gap-[2.5px]' : 'h-3.5 gap-[2px]';
  const widthClass = size === 'lg' ? 'w-[3px]' : 'w-[2.5px]';

  const colorClass =
    tone === 'gold'
      ? 'bg-[#F4A62A]'
      : tone === 'light'
      ? 'bg-white'
      : 'bg-[#0F4C45] dark:bg-[#F4A62A]';

  return (
    <span
      role="status"
      aria-label={active ? label : undefined}
      aria-hidden={!active}
      className={`inline-flex items-center ${heightClass} transition-opacity duration-200 ease-out shrink-0 ${
        active ? 'opacity-100' : 'opacity-0 pointer-events-none'
      } ${className}`}
    >
      {[0, 1, 2, 3, 4].map((idx) => (
        <span
          key={idx}
          className={`${widthClass} h-full rounded-full ${colorClass} origin-bottom ${
            active ? `bs-soundwave-bar bs-soundwave-bar-${idx + 1}` : 'scale-y-[0.28]'
          }`}
        />
      ))}
    </span>
  );
};
