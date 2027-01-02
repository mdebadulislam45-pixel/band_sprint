import React, { Suspense, lazy, useEffect, useState, useRef } from 'react';
import {
  Menu,
  ArrowLeft,
  Search,
  ChevronRight,
  ChevronDown,
  Sun,
  Moon,
  Download,
  LogOut,
  User as UserIcon,
  Target,
  Maximize2,
  Minimize2
} from 'lucide-react';
import { UserProfile } from '../../types';
import { audioShell as audioManager } from '../../services/audioShell';
import { BandSprintMark } from '../common/BandSprintMark';
import { sanitizeCandidateName } from '../../utils/nameSanitizer';
import { useTheme } from '../../context/ThemeContext';
import { usePWAInstallState } from '../common/pwaInstall';
// Install modal loads on first open, not with the shell.
const PWAInstallModal = lazy(() => import('../common/PWAInstallModal').then(m => ({ default: m.PWAInstallModal })));
import { UiSoundToggle } from '../common/UiSoundToggle';
import { Magnetic } from '../common/PremiumEffects';
import { BUILD_VERSION, formatBuildVersion } from '../../config/buildVersion';
import { FEATURE_GROUPS, featureByPath } from '../../navigation/featureCatalog';

export interface AppHeaderProps {
  currentPage: string;
  onNavigate: (page: string) => void;
  onBack: () => void;
  canGoBack: boolean;
  isFullScreenSection?: boolean;
  backLabel?: string;
  onOpenSearch: () => void;
  onOpenProfile: () => void;
  onSignOut?: () => void;
  onOpenMobileMenu?: () => void;
  user: UserProfile | null;
  streakDays?: number;
  examMode?: 'Academic' | 'General Training';
  onExamModeChange?: (mode: 'Academic' | 'General Training') => void;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  currentPage,
  onNavigate,
  onBack,
  canGoBack,
  isFullScreenSection = false,
  backLabel,
  onOpenSearch,
  onOpenProfile,
  onSignOut,
  onOpenMobileMenu,
  user,
  examMode: propExamMode,
  onExamModeChange
}) => {
  const { resolvedTheme, toggleTheme } = useTheme();
  const { isInstallable, isInstalled, isIOS, promptInstall } = usePWAInstallState();
  const [showPwaModal, setShowPwaModal] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const accountButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncFullscreen = () => {
      setIsBrowserFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  const toggleBrowserFullscreen = async () => {
    if (typeof document === 'undefined') return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {}
  };

  const [examMode, setExamMode] = useState<'Academic' | 'General Training'>(() => {
    if (propExamMode) return propExamMode;
    // Signed-in profile track is canonical; a stale stored selection
    // must not outrank it (explicit changes write through to profile).
    if (user?.progress?.intendedFormat) return user.progress.intendedFormat;
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('ielts_exam_mode');
      if (stored === 'Academic' || stored === 'General Training') return stored;
    }
    return 'Academic';
  });

  useEffect(() => {
    if (propExamMode) {
      setExamMode(propExamMode);
    }
  }, [propExamMode]);

  useEffect(() => {
    const handleStorageChange = (e: any) => {
      if (e.detail && (e.detail === 'Academic' || e.detail === 'General Training')) {
        setExamMode(e.detail);
      }
    };
    window.addEventListener('ielts_exam_mode_changed', handleStorageChange);
    return () => window.removeEventListener('ielts_exam_mode_changed', handleStorageChange);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowAccountMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowAccountMenu(false);
        accountButtonRef.current?.focus();
      }
    };

    if (showAccountMenu) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showAccountMenu]);

  // A route change (bottom nav, back, deep link) must not leave the
  // account menu floating over the new page.
  useEffect(() => {
    setShowAccountMenu(false);
  }, [currentPage]);

  const sanitizedName = user ? sanitizeCandidateName(user.name, user.email) : 'Candidate';
  const isDark = resolvedTheme === 'dark';

  const getPageTitle = (page: string): string => {
    const clean = page.split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
    if (clean === '/' || clean === '/home') return 'Home';
    if (clean === '/practice') return 'Practice';
    if (clean === '/practice/listening') return 'Listening';
    if (clean === '/practice/listening/exam') return 'CD Exam Mock Test';
    if (clean === '/practice/listening/practice') return 'Listening Practice';
    if (clean === '/practice/reading') return 'Reading';
    if (clean === '/practice/reading/exam') return 'Reading · CD Exam Mock Test';
    if (clean === '/practice/reading/practice') return 'Reading Practice';
    if (clean === '/practice/writing') return 'Writing';
    if (clean === '/practice/speaking') return 'Speaking';
    if (clean === '/practice/speaking/exam') return 'Speaking · CD Exam Mock Test';
    if (clean === '/practice/speaking/practice') return 'Speaking Practice';
    if (clean === '/practice/mock-tests') return 'Full Mock Tests';
    if (clean === '/practice/question-bank') return 'Question Bank';
    if (clean === '/practice/sprint') return 'Daily Sprint';
    if (clean === '/practice/speed-reading') return 'Speed Reading';
    if (clean === '/practice/ai-tools') return 'AI Coach';
    if (clean === '/learn') return 'Learn';
    if (clean === '/learn/daily-sprint') return 'Daily Sprint';
    if (clean === '/learn/diagnostic') return 'Diagnostic (~10 min est.)';
    if (clean === '/learn/study-plan') return '30-Day Study Plan';
    if (clean === '/learn/spelling') return 'Spelling';
    if (clean === '/learn/vocabulary') return 'Vocabulary';
    if (clean === '/learn/phrases') return 'Useful phrase packs';
    if (clean === '/learn/idioms') return 'Idioms';
    if (clean === '/learn/synonyms') return 'Synonyms (Same-Meaning Words)';
    if (clean === '/learn/sentence-structures') return 'Sentence Structures';
    if (clean === '/learn/collocations') return 'Academic Collocations';
    if (clean === '/learn/grammar') return 'Grammar';
    if (clean === '/learn/shadowing') return 'Shadowing & Pronunciation';
    if (clean === '/learn/model-answers') return 'Model Answers (Band 9 target)';
    if (clean === '/learn/band-descriptors') return 'Band Descriptors';
    if (clean === '/learn/bangla-guide') return 'Bangla IELTS Guide';
    if (clean === '/learn/beginner-101') return 'Beginner 101';
    if (clean === '/learn/slide-guide') return 'Visual Slide Guide';
    if (clean === '/learn/task1-visualizer') return 'Task 1 Visualizer';
    if (clean === '/learn/argument-matrix') return 'Task 2 Argument Matrix';
    if (clean === '/learn/coaches') return 'Coaches & Trainers';
    if (clean === '/learn/coaches/partners') return 'Speaking Partners';
    if (clean === '/learn/coaches/partners/call') return 'Speaking Partner Call';
    if (clean === '/progress') return 'Progress';
    if (clean === '/progress/analytics') return 'Candidate Analytics';
    if (clean === '/progress/history') return 'Practice History';
    if (clean === '/progress/saved' || clean === '/progress/mistakes') return 'Mistake Vault';
    if (clean === '/progress/calendar') return 'Sprint Calendar';
    if (clean === '/progress/badges') return 'Badges & Rewards';
    if (clean === '/progress/community') return 'Report, Friends & Sharing';
    if (clean === '/progress/admin-analytics') return 'Operational Analytics';
    if (clean === '/profile') return 'Profile';
    if (clean === '/profile/details') return 'Candidate Details';
    if (clean === '/profile/settings') return 'App Settings';
    if (clean === '/profile/subscription') return 'Free Access';
    if (clean === '/support') return 'Help & Support';
    return 'BandSprint';
  };

  // Breadcrumb trail (ancestors only; current title appended at render).
  // Partner pages are three levels deep — a single "Learn" parent hid
  // where the partners actually live and how to get back to the list.
  const getBreadcrumbTrail = (page: string): Array<{ label: string; path: string }> => {
    const clean = page.split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
    if (clean === '/learn/coaches/partners/call') {
      return [
        { label: 'Learn', path: '/learn' },
        { label: 'Coaches & Trainers', path: '/learn/coaches' },
        { label: 'Speaking Partners', path: '/learn/coaches/partners' }
      ];
    }
    if (clean === '/learn/coaches/partners') {
      return [
        { label: 'Learn', path: '/learn' },
        { label: 'Coaches & Trainers', path: '/learn/coaches' }
      ];
    }
    const entry = featureByPath(clean);
    if (entry && !entry.hub) {
      const group = FEATURE_GROUPS.find((item) => item.id === entry.group);
      const hubPath =
        entry.group === 'exam' || entry.group === 'practice' ? '/practice'
        : entry.group === 'learn' || entry.group === 'daily' || entry.group === 'start' ? '/learn'
        : entry.group === 'progress' ? '/progress'
        : '/profile';
      return [{ label: group?.label || 'Home', path: hubPath }];
    }
    if (clean.startsWith('/practice/')) return [{ label: 'Practice', path: '/practice' }];
    if (clean.startsWith('/learn/')) return [{ label: 'Learn', path: '/learn' }];
    if (clean.startsWith('/progress/')) return [{ label: 'Progress', path: '/progress' }];
    if (clean.startsWith('/profile/')) return [{ label: 'Profile', path: '/profile' }];
    return [];
  };

  const breadcrumbTrail = getBreadcrumbTrail(currentPage);
  const currentTitle = getPageTitle(currentPage);
  // Single Back affordance: AppHeader owns it (in-page duplicates were
  // removed); name the destination hub so it keeps the context the old
  // in-page "Learn"/"Practice" buttons carried.
  const backDestination = breadcrumbTrail[breadcrumbTrail.length - 1]?.label;
  const backAriaLabel = backLabel || (backDestination ? `Back to ${backDestination}` : 'Go back');

  return (
    <header data-build-version={BUILD_VERSION} className="sticky top-0 z-40 w-full min-h-14 sm:min-h-16 bg-[#EEF3F1]/98 dark:bg-[#11201E]/98 border-b border-[#D3DDDA] dark:border-[#1F8A70]/35 px-2 min-[413px]:px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-1 sm:gap-2 overflow-x-clip transition-colors select-none pt-[env(safe-area-inset-top)]">
      {/* ================= LEFT: BRANDING / HAMBURGER / BACK / BREADCRUMB ================= */}
      <div className="flex items-center gap-0.5 min-[413px]:gap-1 sm:gap-3 min-w-0 flex-1">
        <button
          type="button"
          onClick={() => {
            audioManager.playUiClick('soft');
            if (onOpenMobileMenu) {
              onOpenMobileMenu();
            }
          }}
          className={`min-w-[44px] min-h-[44px] rounded-xl bg-white dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0E1F1E] dark:text-[#EEF3F1] items-center justify-center transition cursor-pointer shrink-0 ${
            isFullScreenSection ? 'flex' : 'flex md:hidden'
          }`}
          aria-label="Open navigation menu"
          title="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        {canGoBack && (
          <button
            type="button"
            onClick={() => {
              audioManager.playUiClick('soft');
              onBack();
            }}
            className="min-w-[44px] min-h-[44px] px-2 sm:px-3 rounded-xl bg-white dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-semibold transition flex items-center justify-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
            title={backAriaLabel}
            aria-label={backAriaLabel}
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline font-semibold">{backLabel || backDestination || 'Back'}</span>
          </button>
        )}

        {/* Brand Identity — hidden on desktop hub pages where the
            sidebar already shows the same logo/name (duplicate chrome);
            kept on mobile and full-screen sections (no sidebar). */}
        <button
          type="button"
          onClick={() => {
            audioManager.playUiClick('soft');
            onNavigate('/');
          }}
          className={`items-center justify-center sm:justify-start gap-1.5 sm:gap-2 cursor-pointer group py-1 min-w-[44px] text-left focus-visible:outline-none min-h-[44px] ${
            isFullScreenSection ? 'flex' : 'flex md:hidden'
          }`}
          title="BandSprint Home"
        >
          <BandSprintMark size={32} />
          <span
            className={`min-w-0 flex-col items-start leading-none ${
              canGoBack ? 'hidden min-[430px]:flex' : 'hidden min-[413px]:flex'
            }`}
          >
            <span className="font-display font-bold text-[#0E1F1E] dark:text-[#EEF3F1] tracking-tight text-sm sm:text-base lg:text-lg truncate">
              BandSprint
            </span>
            {/* Visible build stamp: a stale PWA shell must be
                identifiable by eye, not only via a hidden attribute. */}
            <span
              data-testid="app-header-build-version"
              title={`Build ${BUILD_VERSION}`}
              className="mt-0.5 font-mono text-[9px] font-medium tracking-normal text-[#566664] dark:text-slate-400 whitespace-nowrap"
            >
              {formatBuildVersion()}
            </span>
          </span>
        </button>

        {/* Desktop Breadcrumb */}
        {breadcrumbTrail.length > 0 && (
          <nav
            aria-label="Breadcrumb"
            data-testid="app-header-breadcrumb"
            className="hidden lg:flex items-center gap-1.5 text-xs text-[#566664] dark:text-slate-400 pl-3 border-l border-[#D3DDDA] dark:border-[#1F8A70]/35 whitespace-nowrap"
          >
            {breadcrumbTrail.map((crumb) => (
              <span key={crumb.path} className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onNavigate(crumb.path)}
                  className="hover:text-[#0E1F1E] dark:hover:text-white font-medium transition-colors cursor-pointer"
                >
                  {crumb.label}
                </button>
                <ChevronRight className="w-3.5 h-3.5 opacity-60" aria-hidden />
              </span>
            ))}
            <span aria-current="page" className="text-[#0E1F1E] dark:text-[#EEF3F1] font-semibold truncate max-w-[160px]">
              {currentTitle}
            </span>
          </nav>
        )}
      </div>

      {/* ================= RIGHT: THEME TOGGLE, SEARCH & CONTROLS ================= */}
      <div className="flex items-center gap-0.5 min-[413px]:gap-1 sm:gap-2 shrink-0 relative" ref={menuRef}>
        <button
          type="button"
          onClick={() => {
            audioManager.playUiClick('soft');
            onOpenSearch();
          }}
          className="bs-search-expand bs-hover-lift min-w-[44px] min-h-[44px] sm:w-auto sm:px-2.5 rounded-xl bg-white dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#566664] dark:text-slate-300 flex items-center justify-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
          title="Find a feature (⌘K)"
          aria-label="Find a feature"
        >
          <span className="bs-shared-search-icon" aria-hidden="true"><Search className="w-4 h-4" /></span>
          <span className="bs-search-expand-label hidden xl:inline text-[11px] font-semibold">Find a feature</span>
          <span className="hidden xl:inline text-[11px] font-mono text-[#566664]">⌘K</span>
        </button>

        {/* Header UI-sound mute (opt-in sounds; gate silences exams/listening).
            Hidden when it would clip the account button: below 360px, or
            below 430px while the Back button is also in the bar
            (8x44px targets + gaps + padding = ~380px worst case). */}
        <span className={`hidden shrink-0 ${canGoBack ? 'min-[430px]:inline-flex' : 'min-[360px]:inline-flex'}`}>
          <UiSoundToggle variant="header" />
        </span>

        <button
          type="button"
          onClick={() => {
            toggleTheme();
            audioManager.playUiClick('toggle');
          }}
          className="bs-hover-lift min-w-[44px] min-h-[44px] sm:w-auto sm:px-2.5 rounded-xl bg-white dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0E1F1E] dark:text-[#EEF3F1] flex items-center justify-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
          title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          <span className={`bs-theme-slide ${isDark ? 'is-dark' : 'is-light'}`} aria-hidden="true">
            <span className="bs-theme-slide-knob">
              {isDark ? <Sun className="w-3.5 h-3.5 text-amber-500" /> : <Moon className="w-3.5 h-3.5 text-[#0E1F1E]" />}
            </span>
          </span>
          <span className="hidden sm:inline text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
            {isDark ? 'Light' : 'Dark'}
          </span>
        </button>

        {typeof document !== 'undefined' && document.fullscreenEnabled && (
          <button
            type="button"
            onClick={() => {
              audioManager.playUiClick('toggle');
              void toggleBrowserFullscreen();
            }}
            className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-white dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0E1F1E] dark:text-[#EEF3F1] hover:border-[#0F4C45] transition hidden sm:flex items-center justify-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
            title={isBrowserFullscreen ? 'Exit Browser Full Screen' : 'Enter Browser Full Screen'}
            aria-label={isBrowserFullscreen ? 'Exit browser full screen' : 'Enter browser full screen'}
          >
            {isBrowserFullscreen ? (
              <Minimize2 className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
            ) : (
              <Maximize2 className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
            )}
          </button>
        )}

        {isInstalled ? (
          <span role="status" className="min-w-[44px] min-h-[44px] px-0 sm:px-2.5 rounded-xl bg-[#0F4C45]/10 text-[#0F4C45] dark:text-[#EEF3F1] font-semibold text-xs hidden min-[360px]:flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap" title="BandSprint is installed on this device" aria-label="BandSprint app installed">
            <Download className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Installed ✓</span>
          </span>
        ) : (
          <Magnetic>
          <button
            type="button"
            onClick={async () => {
              audioManager.playUiClick('soft');
              // Real install first: native prompt when Chrome offered it;
              // modal only for iOS/manual steps or a dismissed prompt.
              if (isInstallable) {
                const outcome = await promptInstall();
                if (outcome !== 'accepted') setShowPwaModal(true);
              } else setShowPwaModal(true);
            }}
            className="bs-liquid-btn bs-hover-lift min-w-[44px] min-h-[44px] px-0 sm:px-2.5 rounded-xl bg-[#0F4C45] text-white font-semibold text-xs hidden min-[360px]:flex items-center justify-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
            title="Install BandSprint for Offline Study"
            aria-label="Install BandSprint app"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Install</span>
          </button>
          </Magnetic>
        )}

        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => {
              audioManager.playUiClick('tab');
              if (user) {
                setShowAccountMenu((v) => !v);
              } else {
                onOpenProfile();
              }
            }}
            ref={accountButtonRef}
            aria-expanded={showAccountMenu}
            aria-haspopup="menu"
            aria-controls="account-menu"
            className={`relative min-w-[44px] min-h-[44px] px-1.5 sm:px-2.5 rounded-xl border flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0 whitespace-nowrap ${
              user
                ? 'bg-white dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/35 hover:border-[#0F4C45] text-[#0E1F1E] dark:text-[#EEF3F1]'
                : 'bg-[#0F4C45] text-white border-[#0F4C45]'
            }`}
            title={user ? `Account menu (${sanitizedName})` : 'Sign In or Create Account'}
          >
            {user ? (
              <>
                <div className="w-6 h-6 rounded-lg bg-[#0F4C45] text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                  {sanitizedName.slice(0, 1).toUpperCase()}
                </div>
                <span className="hidden xl:inline text-xs font-semibold max-w-[95px] truncate">
                  {sanitizedName}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[#566664] dark:text-slate-400 hidden sm:inline" />
              </>
            ) : (
              <span className="text-[11px] min-[413px]:text-xs font-semibold whitespace-nowrap px-0">
                Sign In
              </span>
            )}
          </button>

          {showAccountMenu && user && (
            <div
              id="account-menu"
              role="menu"
              className="bs-origin-menu bs-success-stagger absolute right-0 mt-2 w-60 max-w-[calc(100vw-16px)] rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/40 shadow-lg py-2 z-50"
            >
              <div className="px-4 py-2.5 border-b border-[#EEF3F1] dark:border-[#1F8A70]/20">
                <div className="text-xs font-bold text-[#0E1F1E] dark:text-white truncate">
                  {sanitizedName}
                </div>
                <div className="text-[11px] text-[#566664] dark:text-slate-400 truncate">
                  {user.email}
                </div>
                <div className="text-[10px] font-mono font-semibold text-[#0F4C45] dark:text-[#F4A62A] mt-1 tabular-nums">
                  {user.progress?.targetBand ? `Target Band ${user.progress.targetBand.toFixed(1)}` : 'Target band not set'} · {examMode}
                </div>
              </div>

              <div className="py-1">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowAccountMenu(false);
                    onOpenProfile();
                  }}
                  className="w-full min-h-[44px] px-4 py-2.5 text-left text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1] hover:bg-[#EEF3F1] dark:hover:bg-[#0B1514] flex items-center gap-2.5 transition cursor-pointer"
                >
                  <UserIcon className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
                  <span>Profile &amp; Settings</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowAccountMenu(false);
                    onNavigate('/learn/diagnostic');
                  }}
                  className="w-full min-h-[44px] px-4 py-2.5 text-left text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1] hover:bg-[#EEF3F1] dark:hover:bg-[#0B1514] flex items-center gap-2.5 transition cursor-pointer"
                >
                  <Target className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A]" />
                  <span>Diagnostic (~10 min est.)</span>
                </button>
              </div>

              <div className="px-4 py-2 border-t border-[#EEF3F1] dark:border-[#1F8A70]/20 font-mono text-[10px] text-[#566664] dark:text-slate-400 break-all">
                Build {BUILD_VERSION}
              </div>
              {onSignOut && (
                <div className="pt-1 border-t border-[#EEF3F1] dark:border-[#1F8A70]/20">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowAccountMenu(false);
                      onSignOut();
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 text-left text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-2.5 transition cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {showPwaModal && (
      <Suspense fallback={null}>
      <PWAInstallModal
        isOpen={showPwaModal}
        onClose={() => setShowPwaModal(false)}
        onInstall={promptInstall}
        isInstallable={isInstallable}
        isInstalled={isInstalled}
        isIOS={isIOS}
      />
      </Suspense>
      )}
    </header>
  );
};
