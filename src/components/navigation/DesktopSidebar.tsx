import React from 'react';
import {
  Home,
  Target,
  BookOpen,
  BarChart3,
  User,
  Sun,
  Moon,
  LogOut,
  ChevronRight,
  LucideIcon
} from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion, Transition, Variants } from 'framer-motion';
import { audioManager } from '../../services/AudioManager';
import { BandSprintMark } from '../common/BandSprintMark';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { useTheme } from '../../context/ThemeContext';
import { MainDestination, prefetchRoute } from '../../router/useAppRouter';

interface DesktopSidebarProps {
  activeHub: MainDestination;
  currentPath?: string;
  onNavigate: (path: string) => void;
  onSignOut?: () => void;
}

interface SubNavItem {
  label: string;
  path: string;
  badge?: string;
}

interface NavDestination {
  id: MainDestination;
  label: string;
  icon: LucideIcon;
  path: string;
  subItems?: SubNavItem[];
}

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

export const DesktopSidebar: React.FC<DesktopSidebarProps> = ({
  activeHub,
  currentPath = '/',
  onNavigate,
  onSignOut
}) => {
  const { resolvedTheme, toggleTheme } = useTheme();

  const navItems: NavDestination[] = [
    {
      id: 'home',
      label: 'Home',
      icon: Home,
      path: '/'
    },
    {
      id: 'practice',
      label: 'Practice',
      icon: Target,
      path: '/practice',
      subItems: [
        { label: 'Listening', path: '/practice/listening' },
        { label: 'Reading', path: '/practice/reading' },
        { label: 'Speed Reading', path: '/practice/speed-reading' },
        { label: 'Writing', path: '/practice/writing' },
        { label: 'Speaking', path: '/practice/speaking' },
        { label: 'Full Mock Tests', path: '/practice/mock-tests' },
        { label: 'Question Bank', path: '/practice/question-bank' }
      ]
    },
    {
      id: 'learn',
      label: 'Learn',
      icon: BookOpen,
      path: '/learn',
      subItems: [
        { label: 'Vocabulary', path: '/learn/vocabulary' },
        { label: 'Idioms', path: '/learn/idioms' },
        { label: 'Phrases & Collocations', path: '/learn/phrases' },
        { label: 'Spelling', path: '/learn/spelling' },
        { label: 'Grammar', path: '/learn/grammar' },
        { label: '10-Minute Diagnostic', path: '/learn/diagnostic' }
      ]
    },
    {
      id: 'progress',
      label: 'Progress',
      icon: BarChart3,
      path: '/progress',
      subItems: [
        { label: 'Candidate Analytics', path: '/progress/analytics' },
        { label: 'Practice History', path: '/progress/history' },
        { label: 'Sprint Calendar', path: '/progress/calendar' },
        { label: 'Badges & Rewards', path: '/progress/badges' },
        { label: 'Mistake Vault', path: '/progress/saved' }
      ]
    },
    {
      id: 'profile',
      label: 'Profile',
      icon: User,
      path: '/profile',
      subItems: [
        { label: 'Candidate Details', path: '/profile/details' },
        { label: 'App Settings', path: '/profile/settings' },
        { label: 'Help & Support', path: '/profile/help' }
      ]
    }
  ];

  const activeDestination = navItems.find((item) => item.id === activeHub);

  return (
    <aside
      role="navigation"
      aria-label="Sidebar Navigation"
      data-testid="desktop-sidebar"
      className="hidden md:flex flex-col w-64 lg:w-72 fixed inset-y-0 left-0 h-dvh bg-[#EEF3F1] dark:bg-[#11201E] border-r border-[#D3DDDA] dark:border-[#1F8A70]/35 z-30 transition-colors select-none overflow-hidden"
    >
      {/* 1. Pinned Top Brand Header (never scrolls away) */}
      <div className="px-5 pt-5 pb-3 shrink-0 border-b border-[#D3DDDA]/60 dark:border-[#1F8A70]/25">
        <button
          type="button"
          aria-label="BandSprint home"
          onClick={() => {
            audioManager.playUiClick('soft');
            onNavigate('/');
          }}
          className="flex w-full min-h-[44px] items-center gap-3 cursor-pointer group rounded-xl p-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45]"
        >
          <BandSprintMark size={36} />
          <div className="flex flex-col text-left leading-none">
            <span className="font-display font-bold text-lg text-[#0E1F1E] dark:text-[#EEF3F1]">
              BandSprint
            </span>
            <span className="text-[10px] font-medium text-[#566664] dark:text-slate-400 mt-1">
              Reach your band.
            </span>
          </div>
        </button>
      </div>

      {/* 2. Five destinations pinned always-visible; sub-items scroll below.
          Expanding a hub can never push a destination out of view (Phase B1). */}
      <div className="flex-1 flex flex-col min-h-0">
        <LayoutGroup id="desktop-sidebar-nav">
          <motion.nav
            layout
            transition={SIDEBAR_LAYOUT_SPRING}
            className="shrink-0 px-5 pt-4 space-y-1.5"
            aria-label="Main Destinations"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeHub === item.id;

              return (
                <motion.div
                  key={item.id}
                  layout="position"
                  transition={SIDEBAR_LAYOUT_SPRING}
                  className="space-y-1"
                >
                  <motion.button
                    layout="position"
                    transition={SIDEBAR_LAYOUT_SPRING}
                    whileTap={{ scale: 0.985 }}
                    type="button"
                    data-testid={`desktop-nav-${item.id}`}
                    aria-current={isActive ? 'page' : undefined}
                    aria-label={item.label}
                    onClick={() => {
                      audioManager.playUiClick('tab');
                      onNavigate(item.path);
                    }}
                    onMouseEnter={() => prefetchRoute(item.path)}
                    onFocus={() => prefetchRoute(item.path)}
                    className={`relative w-full px-3 py-2.5 rounded-xl text-left transition-colors flex items-center gap-3 group min-h-[44px] cursor-pointer whitespace-nowrap overflow-hidden ${
                      isActive
                        ? 'text-white font-semibold'
                        : 'text-[#566664] dark:text-slate-300 hover:bg-[#D3DDDA]/40 dark:hover:bg-[#1F8A70]/20 hover:text-[#0E1F1E] dark:hover:text-white font-medium'
                    }`}
                  >
                    <AnimatePresence initial={false}>
                      {isActive && (
                        <motion.span
                          key="desktop-active-pill"
                          layoutId="desktop-sidebar-active-pill"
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
                          key="desktop-active-bar"
                          layoutId="desktop-sidebar-active-bar"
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
                      animate={{ scale: isActive ? 1.04 : 1 }}
                      transition={{ type: 'spring', stiffness: 420, damping: 26 }}
                      className={`relative z-10 w-7 h-7 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-white dark:bg-[#11201E] text-[#566664] dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </motion.div>

                    <div className="relative z-10 flex-1 flex items-center justify-between min-w-0">
                      <span className="text-xs font-semibold truncate">{item.label}</span>
                      {item.subItems && (
                        <motion.span
                          animate={{ rotate: isActive ? 90 : 0 }}
                          transition={{ type: 'spring', stiffness: 380, damping: 28 }}
                          className="inline-flex"
                        >
                          <ChevronRight
                            className={`w-3.5 h-3.5 ${
                              isActive
                                ? 'text-white/85'
                                : 'text-[#566664]/60 dark:text-slate-500'
                            }`}
                          />
                        </motion.span>
                      )}
                    </div>
                  </motion.button>

                </motion.div>
              );
            })}
          </motion.nav>

          {/* Active hub sub-items: own scroll region below the pinned
              destinations, so they never hide a top-level destination. */}
          <div className="flex-1 overflow-y-auto overscroll-contain sidebar-scroll px-5 py-4 space-y-4 min-h-0">
            <AnimatePresence initial={false} mode="wait">
              {activeDestination?.subItems && activeDestination.subItems.length > 0 && (
                <motion.div
                  key={`subnav-${activeDestination.id}`}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                  data-testid={`desktop-subnav-${activeDestination.id}`}
                  className="space-y-0.5"
                >
                  <div className="px-1 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#566664] dark:text-slate-400">
                    {activeDestination.label}
                  </div>
                  <div className="pl-3 pr-1 py-1 space-y-0.5 border-l-2 border-[#0F4C45]/25 dark:border-[#1F8A70]/35 ml-3">
                    {activeDestination.subItems.map((sub) => {
                      const isSubActive =
                        currentPath === sub.path && currentPath !== activeDestination.path;
                      return (
                        <motion.button
                          key={sub.path}
                          layout="position"
                          transition={SIDEBAR_LAYOUT_SPRING}
                          whileTap={{ scale: 0.98 }}
                          type="button"
                          onClick={() => {
                            audioManager.playUiClick('tab');
                            onNavigate(sub.path);
                          }}
                          onMouseEnter={() => prefetchRoute(sub.path)}
                          onFocus={() => prefetchRoute(sub.path)}
                          className={`relative w-full min-h-[44px] px-2.5 py-1.5 rounded-lg text-left text-[11px] flex items-center justify-between gap-2 transition cursor-pointer overflow-hidden ${
                            isSubActive
                              ? 'text-[#0F4C45] dark:text-[#FDE68A] font-bold'
                              : 'text-[#566664] dark:text-slate-400 hover:text-[#0E1F1E] dark:hover:text-white hover:bg-[#D3DDDA]/35 dark:hover:bg-white/5 font-medium'
                          }`}
                        >
                          <AnimatePresence initial={false}>
                            {isSubActive && (
                              <motion.span
                                key="subnav-active-pill"
                                layoutId="desktop-subnav-active-pill"
                                variants={ACTIVE_PILL_VARIANTS}
                                initial="initial"
                                animate="animate"
                                exit="exit"
                                transition={SIDEBAR_LAYOUT_SPRING}
                                className="absolute inset-0 rounded-lg bg-[#0F4C45]/12 dark:bg-[#1F8A70]/25"
                                aria-hidden="true"
                              />
                            )}
                          </AnimatePresence>
                          <span className="relative z-10 truncate">{sub.label}</span>
                          {sub.badge && (
                            <span className="relative z-10 px-1.5 py-0.5 rounded bg-[#F4A62A]/20 text-[#9A5B00] dark:text-[#F4A62A] text-[9px] font-bold uppercase tracking-wider shrink-0">
                              {sub.badge}
                            </span>
                          )}
                        </motion.button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

          {/* Editorial Note inside scrollable body */}
          <div className="hidden [@media(min-height:900px)]:block rounded-xl bg-white dark:bg-[#0B1514] p-3 border border-[#134E41]/15 dark:border-[#1F8A70]/30">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-[#0F4C45]/10 dark:bg-[#1F8A70]/20 flex items-center justify-center shrink-0">
                <BookOpen className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#F4A62A]" />
              </div>
              <div className="text-[11px] font-semibold text-[#134E41] dark:text-[#EEF3F1] tracking-wide">
                Study Tip
              </div>
            </div>
            <p className="font-display text-[11px] font-medium text-[#0E1F1E] dark:text-[#EEF3F1] leading-relaxed italic mt-1.5">
              “Precision in vocabulary and clarity of thought outscore memorized complexity every time.”
            </p>
          </div>
          </div>
        </LayoutGroup>
      </div>

      {/* 3. Pinned Bottom Appearance & Account Controls (never scrolls away) */}
      <div className="px-5 py-3.5 shrink-0 border-t border-[#D3DDDA] dark:border-[#1F8A70]/35 bg-[#EEF3F1] dark:bg-[#11201E] space-y-2">
        {/* Install Offline PWA Button (auto-hides in standalone mode) */}
        <PWAInstallButton variant="sidebar" />

        {/* Quick Theme Switcher */}
        <button
          type="button"
          onClick={() => {
            toggleTheme();
            audioManager.playUiClick('toggle');
          }}
          className="w-full p-2 rounded-xl text-[#566664] dark:text-slate-400 hover:text-[#0E1F1E] dark:hover:text-white hover:bg-white dark:hover:bg-[#0B1514] text-left text-xs font-medium flex items-center justify-between transition cursor-pointer min-h-[44px]"
        >
          <div className="flex items-center gap-2">
            {resolvedTheme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-[#566664]" />
            )}
            <span>{resolvedTheme === 'dark' ? 'Light Appearance' : 'Dark Appearance'}</span>
          </div>
          <span className="text-[10px] font-mono text-[#566664] capitalize">
            {resolvedTheme}
          </span>
        </button>

        {/* 1-Click Sign Out */}
        {onSignOut && (
          <button
            type="button"
            onClick={() => {
              audioManager.playUiClick('soft');
              onSignOut();
            }}
            className="w-full p-2 rounded-xl text-[#566664] dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-left text-xs font-semibold flex items-center gap-2 transition cursor-pointer min-h-[44px]"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        )}

        {/* Legal Links */}
        <div className="pt-1.5 border-t border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-between text-[10px] text-[#566664] dark:text-slate-400 font-semibold px-1">
          <button
            type="button"
            onClick={() => {
              audioManager.playUiClick('soft');
              onNavigate('/profile/help');
            }}
            className="hover:text-[#0F4C45] dark:hover:text-[#1F8A70] transition cursor-pointer min-h-[44px] px-1 flex items-center"
          >
            Support
          </button>
          <span>•</span>
          <button
            type="button"
            onMouseEnter={() => { void import('../commercial/TermsAndPrivacyModal'); }}
            onFocus={() => { void import('../commercial/TermsAndPrivacyModal'); }}
            onClick={() => {
              audioManager.playUiClick('soft');
              window.dispatchEvent(new CustomEvent('open_legal_modal', { detail: { tab: 'terms' } }));
            }}
            className="hover:text-[#0F4C45] dark:hover:text-[#1F8A70] transition cursor-pointer min-h-[44px] px-1 flex items-center"
          >
            Terms
          </button>
          <span>•</span>
          <button
            type="button"
            onMouseEnter={() => { void import('../commercial/TermsAndPrivacyModal'); }}
            onFocus={() => { void import('../commercial/TermsAndPrivacyModal'); }}
            onClick={() => {
              audioManager.playUiClick('soft');
              window.dispatchEvent(new CustomEvent('open_legal_modal', { detail: { tab: 'privacy' } }));
            }}
            className="hover:text-[#0F4C45] dark:hover:text-[#1F8A70] transition cursor-pointer min-h-[44px] px-1 flex items-center"
          >
            Privacy
          </button>
        </div>
      </div>
    </aside>
  );
};
