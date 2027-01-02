import React, { useEffect, useRef } from 'react';
import {
  X,
  Home,
  Target,
  BookOpen,
  BarChart3,
  Briefcase,
  GraduationCap,
  LogOut,
  UserCircle2,
} from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import { UserProfile } from '../../types';
import { audioShell as audioManager } from '../../services/audioShell';
import { BandSprintLogo } from '../common/BandSprintLogo';
import { EASE_EDITORIAL } from '../common/MotionPrimitives';
import { StreakCounterBadge } from '../common/StreakCounterBadge';
import { sanitizeCandidateName } from '../../utils/nameSanitizer';
import { getStreakState } from '../../services/streakService';
import { deriveActivitySummary, resolveTargetBand } from '../../utils/studentNumbers';
import { loadDiagnosticResult } from '../../services/diagnosticResultStore';
import { loadOnboardingSurvey } from '../../services/onboardingSurveyStore';
import { prefetchRoute } from '../../router/useAppRouter';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { FEATURE_GROUPS, featuresInGroup } from '../../navigation/featureCatalog';
import {
  ACTIVE_ACCENT_BAR_VARIANTS,
  ACTIVE_PILL_VARIANTS,
  SIDEBAR_LAYOUT_SPRING
} from './sidebarMotion';

interface MobileSidebarDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  currentPage: string;
  onNavigate: (page: string) => void;
  onOpenBandModal: () => void;
  user: UserProfile | null;
  examMode?: 'Academic' | 'General Training';
  onExamModeChange?: (mode: 'Academic' | 'General Training') => void;
  onSignOut?: () => void;
}

export const MobileSidebarDrawer: React.FC<MobileSidebarDrawerProps> = ({
  isOpen,
  onClose,
  currentPage,
  onNavigate,
  onOpenBandModal,
  user,
  examMode = 'Academic',
  onExamModeChange,
  onSignOut,
}) => {
  
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const openedAtPageRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    openedAtPageRef.current = currentPage;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Restore whatever scroll lock was there before (e.g. an open modal),
    // instead of blindly clearing body overflow.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      // aria-modal drawer: Tab/Shift+Tab cycle inside it instead of
      // wandering into the page behind the backdrop.
      if (e.key !== 'Tab' || !drawerRef.current) return;
      const focusables = Array.from(
        drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!active || !drawerRef.current.contains(active)) {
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
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus();
    };
    // currentPage is captured at open time only; route changes are handled
    // by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Close if the route changes while open (bottom nav, back button, deep
  // link) so the drawer never floats over a page it did not navigate to.
  useEffect(() => {
    if (
      isOpen &&
      openedAtPageRef.current !== null &&
      currentPage !== openedAtPageRef.current
    ) {
      onCloseRef.current();
    }
  }, [isOpen, currentPage]);

  // Five top-level destinations only (Phase B1) — same IA as desktop/bottom nav.
  const navItems: Array<{
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    route: string;
    badge?: string;
  }> = [
    { id: 'home', label: 'Home', icon: Home, route: '/' },
    { id: 'practice', label: 'Practice', icon: Target, route: '/practice' },
    { id: 'learn', label: 'Learn', icon: BookOpen, route: '/learn' },
    { id: 'progress', label: 'Progress', icon: BarChart3, route: '/progress' },
    { id: 'profile', label: 'Profile', icon: UserCircle2, route: '/profile' },
  ];

  const sanitizedName = user ? sanitizeCandidateName(user.name, user.email) : 'Candidate';
  // Same diagnostic -> profile -> survey resolution as Home/Progress;
  // the 7.5 default is not the learner's goal, so it reads "Set target".
  const resolvedTarget = resolveTargetBand({
    diagnostic: loadDiagnosticResult()?.targetBand,
    profile: user?.progress?.targetBand,
    survey: loadOnboardingSurvey()?.targetBand
  });
  const targetBand = resolvedTarget.isDefault ? null : resolvedTarget.band;
  const streakDays = deriveActivitySummary({ streakState: getStreakState(), examHistory: user?.progress?.examHistory }).streakDays;

  const handleModeSwitch = (mode: 'Academic' | 'General Training') => {
    if (mode === examMode) return;
    audioManager.playUiClick('toggle');
    if (onExamModeChange) {
      onExamModeChange(mode);
    }
    try {
      localStorage.setItem('ielts_exam_mode', mode);
      window.dispatchEvent(new CustomEvent('ielts_exam_mode_changed', { detail: mode }));
    } catch {}
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            onClick={() => {
              audioManager.playUiClick('soft');
              onClose();
            }}
            className="fixed inset-0 bg-[#071110]/65 backdrop-blur-xs"
            aria-hidden="true"
          />

          {/* Steady Drawer Container: Pinned Header + Scrollable Nav Body + Pinned Footer */}
          <motion.aside
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ duration: 0.26, ease: EASE_EDITORIAL }}
            ref={drawerRef as React.RefObject<HTMLElement>}
            data-testid="mobile-sidebar-drawer"
            role="dialog"
            aria-modal="true"
            className="relative w-80 max-w-[85vw] h-dvh bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] shadow-2xl flex flex-col justify-between overflow-hidden z-10 border-r border-[#D3DDDA] dark:border-[#1E3330] select-none"
            aria-label="Mobile Navigation Menu"
          >
            {/* 1. Pinned Top Brand, Candidate Summary & Format Switcher */}
            <div className="p-4 pb-3 space-y-3 shrink-0 border-b border-[#D3DDDA] dark:border-[#1E3330]">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('/');
                    onClose();
                  }}
                  className="flex min-h-[44px] items-center gap-2 cursor-pointer text-left min-w-0"
                >
                  <BandSprintLogo variant="symbol" size="sm" />
                  <div className="flex flex-col leading-none">
                    <span className="font-bold text-[#0E1F1E] dark:text-[#EEF3F1] text-base tracking-tight">
                      Band<span className="text-[#0F4C45] dark:text-[#4DB6A4]">Sprint</span>
                    </span>
                    <span className="text-[10px] font-medium text-[#546B68] dark:text-[#96B0AC] mt-0.5">
                      IELTS Preparation
                    </span>
                  </div>
                </button>

                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={() => {
                    audioManager.playUiClick('soft');
                    onClose();
                  }}
                  className="min-w-[44px] min-h-[44px] rounded-lg bg-[#EEF3F1] hover:bg-[#E1ECE9] dark:bg-[#11201E] dark:hover:bg-[#182C29] text-[#546B68] dark:text-[#96B0AC] flex items-center justify-center transition cursor-pointer"
                  aria-label="Close navigation menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Candidate Summary */}
              <div className="p-2.5 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('/profile');
                    onClose();
                  }}
                  className="flex min-h-[44px] items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#0F4C45] text-white font-bold text-xs flex items-center justify-center shrink-0">
                    {sanitizedName.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1] truncate">
                      {sanitizedName}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-[#546B68] dark:text-[#96B0AC] mt-0.5 tabular-nums">
                      <StreakCounterBadge
                        streakDays={streakDays}
                        variant="compact"
                        unit="d"
                        enableConfetti={false}
                        testId="mobile-drawer-streak-counter"
                      />
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    audioManager.playUiClick('soft');
                    onOpenBandModal();
                    onClose();
                  }}
                  className="min-h-[44px] px-2.5 py-1.5 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[11px] font-bold text-[#0F4C45] dark:text-[#4DB6A4] hover:border-[#0F4C45] transition cursor-pointer shrink-0"
                  title="Edit Target Band & Exam Date"
                >
                  {targetBand !== null ? `Band ${targetBand.toFixed(1)}` : 'Set target'}
                </button>
              </div>

              {/* Academic / General Training Switch */}
              <div className="p-1 bg-[#EEF3F1] dark:bg-[#11201E] rounded-lg flex items-center gap-1 border border-[#D3DDDA] dark:border-[#1E3330]">
                <button
                  type="button"
                  onClick={() => handleModeSwitch('Academic')}
                  className={`flex-1 py-1.5 px-2 rounded-md text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer min-h-[44px] ${
                    examMode === 'Academic'
                      ? 'bg-white dark:bg-[#0B1514] text-[#0F4C45] dark:text-[#4DB6A4] shadow-xs'
                      : 'text-[#546B68] dark:text-[#96B0AC]'
                  }`}
                >
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span>Academic</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleModeSwitch('General Training')}
                  className={`flex-1 py-1.5 px-2 rounded-md text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer min-h-[44px] ${
                    examMode === 'General Training'
                      ? 'bg-white dark:bg-[#0B1514] text-[#0F4C45] dark:text-[#4DB6A4] shadow-xs'
                      : 'text-[#546B68] dark:text-[#96B0AC]'
                  }`}
                >
                  <Briefcase className="w-3.5 h-3.5" />
                  <span>General</span>
                </button>
              </div>
            </div>

            {/* 2. Steady Scrollable Navigation Body with Framer Motion LayoutGroup */}
            <div className="flex-1 overflow-y-auto overscroll-contain sidebar-scroll px-4 py-3">
              <LayoutGroup id="mobile-drawer-nav">
                <motion.nav
                  layout
                  transition={SIDEBAR_LAYOUT_SPRING}
                  className="space-y-1"
                  aria-label="Mobile Primary Navigation"
                >
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const isActive =
                      item.route === '/'
                        ? currentPage === '/' || currentPage === '/home'
                        : currentPage === item.route ||
                          currentPage.startsWith(`${item.route}/`);

                    return (
                      <motion.button
                        key={item.id}
                        layout="position"
                        transition={SIDEBAR_LAYOUT_SPRING}
                        whileTap={{ scale: 0.985 }}
                        type="button"
                        data-testid={`mobile-drawer-nav-${item.id}`}
                        aria-current={isActive ? 'page' : undefined}
                        onClick={() => {
                          onNavigate(item.route);
                          audioManager.playUiClick('tab');
                          onClose();
                        }}
                        onMouseEnter={() => prefetchRoute(item.route)}
                        onFocus={() => prefetchRoute(item.route)}
                        className={`relative w-full px-3 py-2.5 rounded-xl text-left transition-colors flex items-center gap-3 min-h-[44px] cursor-pointer overflow-hidden ${
                          isActive
                            ? 'text-white font-semibold'
                            : 'text-[#0E1F1E] dark:text-[#EEF3F1] hover:bg-[#EEF3F1] dark:hover:bg-[#11201E] font-medium'
                        }`}
                      >
                        <AnimatePresence initial={false}>
                          {isActive && (
                            <motion.span
                              key="mobile-drawer-active-pill"
                              layoutId="mobile-drawer-active-pill"
                              variants={ACTIVE_PILL_VARIANTS}
                              initial="initial"
                              animate="animate"
                              exit="exit"
                              transition={SIDEBAR_LAYOUT_SPRING}
                              className="absolute inset-0 rounded-xl bg-[#0F4C45] shadow-xs"
                              aria-hidden="true"
                            />
                          )}
                        </AnimatePresence>

                        <AnimatePresence initial={false}>
                          {isActive && (
                            <motion.span
                              key="mobile-drawer-active-bar"
                              layoutId="mobile-drawer-active-bar"
                              variants={ACTIVE_ACCENT_BAR_VARIANTS}
                              initial="initial"
                              animate="animate"
                              exit="exit"
                              className="absolute left-1 top-2.5 bottom-2.5 w-1 rounded-full bg-[#F4A62A] z-10 origin-center"
                              aria-hidden="true"
                            />
                          )}
                        </AnimatePresence>

                        <motion.div
                          layout="position"
                          animate={{ scale: isActive ? 1.05 : 1 }}
                          transition={{ type: 'spring', stiffness: 420, damping: 26 }}
                          className="relative z-10 shrink-0"
                        >
                          <Icon
                            className={`w-4 h-4 ${
                              isActive ? 'text-white' : 'text-[#546B68] dark:text-[#96B0AC]'
                            }`}
                          />
                        </motion.div>

                        <div className="relative z-10 flex-1 flex items-center justify-between min-w-0">
                          <span className="text-xs truncate">{item.label}</span>
                          {item.badge && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider uppercase ${
                                isActive
                                  ? 'bg-white/20 text-white'
                                  : 'bg-[#0F4C45]/10 dark:bg-[#4DB6A4]/15 text-[#0F4C45] dark:text-[#4DB6A4]'
                              }`}
                            >
                              {item.badge}
                            </span>
                          )}
                        </div>
                      </motion.button>
                    );
                  })}
                </motion.nav>
              </LayoutGroup>
              {/* Every feature, grouped exactly like search and the
                  home finder — the drawer is the mobile feature map. */}
              {FEATURE_GROUPS.map((group) => (
                <div key={group.id} className="mt-4 space-y-1" aria-label={`${group.label} features`}>
                  <div className="px-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#546B68] dark:text-[#96B0AC]">
                    {group.label} <span lang="bn" className="normal-case font-medium">· {group.bangla}</span>
                  </div>
                  {featuresInGroup(group.id).filter((entry) => !entry.hub).map((entry) => (
                    <button
                      key={entry.path}
                      type="button"
                      data-feature-path={entry.path}
                      aria-current={currentPage === entry.path ? 'page' : undefined}
                      onClick={() => { onNavigate(entry.path); onClose(); }}
                      onMouseEnter={() => prefetchRoute(entry.path)}
                      onFocus={() => prefetchRoute(entry.path)}
                      className={`w-full min-h-[44px] px-3 py-2 rounded-lg text-left cursor-pointer ${currentPage === entry.path ? 'bg-[#0F4C45] text-white font-bold' : 'text-[#0E1F1E] dark:text-[#EEF3F1] hover:bg-[#EEF3F1] dark:hover:bg-[#11201E]'}`}
                    >
                      <span className="block text-xs font-semibold break-words">{entry.label}</span>
                      <span lang="bn" className={`block text-[11px] ${currentPage === entry.path ? 'text-white/80' : 'text-[#546B68] dark:text-[#96B0AC]'}`}>{entry.bangla}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>

            {/* 3. Pinned Bottom Footer Controls */}
            <div className="p-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shrink-0 border-t border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1514] space-y-2">
              <PWAInstallButton variant="drawer" />
              {/* 1-Click Sign Out */}
              {onSignOut && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSignOut();
                  }}
                  className="w-full px-3 py-2.5 rounded-lg bg-[#FDF2F2] hover:bg-[#FCE4E4] dark:bg-rose-950/35 dark:hover:bg-rose-950/55 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer min-h-[44px]"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              )}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};
