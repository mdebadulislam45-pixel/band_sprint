import React, { useId, useRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { nextTabIndex } from './uxCraftLogic';

export interface SharedTabItem {
  id: string;
  label: React.ReactNode;
  disabled?: boolean;
}

interface SharedTabPillProps {
  items: SharedTabItem[];
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  className?: string;
  /** Distinct layout group when several tablists share a page. */
  layoutGroup?: string;
}

/**
 * Shared tab pill: one indicator that slides between tabs
 * (framer-motion layoutId) instead of each tab painting its own
 * background. Roving tabindex + Arrow/Home/End per WAI-ARIA tabs.
 * Reduced motion: indicator jumps, no slide (MotionConfig in App
 * also honours the OS setting; this covers the layout animation).
 */
export const SharedTabPill: React.FC<SharedTabPillProps> = ({
  items,
  activeId,
  onChange,
  ariaLabel,
  className = '',
  layoutGroup
}) => {
  const reduceMotion = useReducedMotion();
  const autoId = useId().replace(/[:]/g, '');
  const group = layoutGroup || `bs-tab-pill-${autoId}`;
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const focusAndSelect = (index: number) => {
    const item = items[index];
    if (!item || item.disabled) return;
    onChange(item.id);
    tabRefs.current[index]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    const next = nextTabIndex(e.key, index, items.length);
    if (next === null) return;
    e.preventDefault();
    // Skip disabled tabs in the direction of travel.
    let target = next;
    for (let hops = 0; hops < items.length && items[target]?.disabled; hops += 1) {
      target = (target + (next >= index ? 1 : -1) + items.length) % items.length;
    }
    focusAndSelect(target);
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`bs-tablist inline-flex items-center gap-1 p-1 ${className}`}
    >
      {items.map((item, index) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={item.disabled}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className="bs-tab"
            data-active={active || undefined}
          >
            {active && (
              <motion.span
                layoutId={group}
                aria-hidden="true"
                className="bs-tab-indicator bs-shared-element"
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { type: 'spring', stiffness: 420, damping: 34, mass: 0.7 }
                }
              />
            )}
            <span className="relative z-[1]">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
};
