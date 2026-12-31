import React from 'react';

/**
 * Bangla run inside an English-primary page. lang="bn" lets screen
 * readers switch pronunciation/voice for the Bangla text instead of
 * reading it as English; the CSS [lang="bn"] rule applies the Hind
 * Siliguri face. Use for every rendered Bangla string that is not
 * already inside a lang="bn" ancestor.
 */
export const BanglaText: React.FC<{
  children: React.ReactNode;
  className?: string;
  as?: 'span' | 'div' | 'p';
}> = ({ children, className, as = 'span' }) => {
  const Tag = as;
  return (
    <Tag lang="bn" className={className}>
      {children}
    </Tag>
  );
};
