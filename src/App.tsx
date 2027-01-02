import React, { useState, useEffect, useCallback, Suspense, lazy } from 'react';
import { MotionConfig, motion, AnimatePresence } from 'framer-motion';
import { UserProfile } from './types';
import { getCurrentUser, saveUser, hasGuestData, claimGuestData, discardGuestData } from './utils/userStorage';
import { getMistakes } from './utils/vaultStorage';
import { deriveExamTrack, deriveVaultCounts, type ExamTrack } from './utils/studentNumbers';
import { loadOnboardingSurvey } from './services/onboardingSurveyStore';
import { loadDiagnosticResult } from './services/diagnosticResultStore';
import { loadExamSetup, saveExamSetup } from './services/examSetupService';
import {
  validateCurrentServerSession,
  logoutCandidate
} from './services/authService';

// Router & Common UI
import { useAppRouter, postAuthDestination, persistPendingPostAuthRoute, consumePendingPostAuthRoute, clearPendingPostAuthRoute, routeDocumentTitle, isCdExamPath, isListeningPath, isPartnerCallPath, setIdFromSearch, isProtectedRoute, loginRedirectPath, nextDestinationFromSearch, destinationTitle } from './router/useAppRouter';
import { hydratePlannerState, plannerStateToSearch, type PlannerState } from './router/plannerState';
import { useFullScreenSection } from './hooks/useFullScreenSection';
import { NotFoundPage } from './components/common/NotFoundPage';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { PageLoader, ModalLoadingFallback } from './components/common/LoadingStates';
import { routeTransitionClass } from './components/common/premiumEffectsLogic';
import { AnimatedToastCheck } from './components/common/ReelEffects';
import { AppEffects } from './components/common/AppEffects';
import { OfflineStatusIndicator } from './components/common/OfflineStatusIndicator';
import { DeferredToastQueue, toastGateDecision, shouldDismissToastOnRouteChange } from './utils/examToastGate';
// Lightweight Listening practice list: static (catalog-only, no heavy
// chunk) so the list paints on first load; the practice room chunk
// loads only after a set is chosen (audit 6.4).
import { ListeningPracticeList } from './components/listening/ListeningPracticeList';
import { loadChunkWithRetry } from './utils/lazyChunk';

// Top-Level Navigation & Layout
import { AppHeader } from './components/navigation/AppHeader';
import { BottomNav } from './components/navigation/BottomNav';
// DesktopSidebar / MobileSidebarDrawer are lazy below (performance):
// the desktop sidebar is CSS-hidden on phones and the mobile drawer
// starts closed, so neither belongs in the entry chunk.

// Theme Provider
import { ThemeProvider } from './context/ThemeContext';
// Shell audio facade: statically importing AudioManager dragged the
// whole voice engine (audioService + voiceConfig) into the entry
// chunk for one route-change kill call. audioShell loads it only
// when sound can actually happen (see services/audioShell.ts).
import { audioShell } from './services/audioShell';
// Same event name ttsClient dispatches (services/ttsClient.ts
// TTS_AUTH_REQUIRED_EVENT); importing the constant statically pulled
// the TTS client into the entry chunk.
const TTS_AUTH_REQUIRED_EVENT = 'bandsprint_tts_auth_required';

function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  // Bounded (audit 6.4): 2 retries x 12s slices max before the
  // stale-shell recovery, not 3 — stacked timeouts + reload made a
  // slow first load take ~90s.
  retries = 2
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown;
    try {
      // Bounded attempts: a hung chunk fetch (Vocabulary first load)
      // retries automatically instead of sitting on the page loader
      // until the student presses its manual Retry/reload.
      return await loadChunkWithRetry(factory, { retries });
    } catch (err) {
      lastError = err;
    }
    const msg = lastError instanceof Error ? lastError.message : String(lastError || '');
    const isDynamicImportError =
      msg.includes('Failed to fetch dynamically imported module') ||
      msg.includes('error loading dynamically imported module') ||
      msg.includes('Importing a module script failed') ||
      msg.includes('Failed to load module script') ||
      (lastError instanceof Error &&
        (lastError.name === 'ChunkLoadError' ||
          // Hung chunk fetch after bounded retries: same stale-shell
          // recovery (guarded purge + reload), never a manual Retry.
          lastError.name === 'ChunkLoadTimeoutError'));
    const inTimedExam = typeof window !== 'undefined' &&
      /(\/exam\/?$|\/exam\/|cd-exam|mock-test|exam-mode|exam-room)/.test(window.location.pathname);
    if (
      isDynamicImportError &&
      !inTimedExam &&
      typeof window !== 'undefined' &&
      (typeof navigator === 'undefined' || navigator.onLine !== false)
    ) {
      try {
        const key = 'bandsprint_chunk_reload_at';
        const lastReload = Number(sessionStorage.getItem(key) || '0');
        if (!Number.isFinite(lastReload) || Date.now() - lastReload > 30000) {
          sessionStorage.setItem(key, String(Date.now()));
          // REGRESSION FIX (2026-12-24): a plain reload can serve the same
          // stale precached shell that referenced the deleted chunk.
          // Purge SW caches and unregister before reloading so the fresh
          // shell and chunk hashes are fetched from the network.
          try {
            if ('caches' in window) {
              const names = await caches.keys();
              await Promise.all(names.map((n) => caches.delete(n)));
            }
            if ('serviceWorker' in navigator) {
              const regs = await navigator.serviceWorker.getRegistrations();
              await Promise.all(regs.map((r) => r.unregister()));
            }
          } catch {}
          window.location.reload();
          return new Promise<{ default: T }>(() => {});
        }
      } catch (err) {
        console.warn('[App] Chunk reload guard storage error:', err);
      }
    }
    throw lastError;
  });
}

// Lazy-Loaded Primary Dashboard, Companion & Pre-Login Landing (Excluded from Main Initial Chunk)
const HomeDashboard = lazyWithRetry(() => import('./components/HomeDashboard').then(m => ({ default: m.HomeDashboard })));
const FloatingBarnaby = lazyWithRetry(() => import('./components/FloatingBarnaby').then(m => ({ default: m.FloatingBarnaby })));
const DailyReminderManager = lazyWithRetry(() => import('./components/reminders/DailyReminderManager').then(m => ({ default: m.DailyReminderManager })));
const PreLoginLanding = lazyWithRetry(() => import('./components/landing/PreLoginLanding').then(m => ({ default: m.PreLoginLanding })));
const ProductionAuthModal = lazyWithRetry(() => import('./components/auth/ProductionAuthModal').then(m => ({ default: m.ProductionAuthModal })));
const GlobalSearchModal = lazyWithRetry(() => import('./components/modals/GlobalSearchModal').then(m => ({ default: m.GlobalSearchModal })));
const MistakeVault = lazyWithRetry(() => import('./components/MistakeVault').then(m => ({ default: m.MistakeVault })));
const BandCalculatorModal = lazyWithRetry(() => import('./components/BandCalculatorModal').then(m => ({ default: m.BandCalculatorModal })));
const AuthModal = lazyWithRetry(() => import('./components/AuthModal').then(m => ({ default: m.AuthModal })));
const TermsAndPrivacyModal = lazyWithRetry(() => import('./components/commercial/TermsAndPrivacyModal').then(m => ({ default: m.TermsAndPrivacyModal })));
const ContactSupportModal = lazyWithRetry(() => import('./components/commercial/ContactSupportModal').then(m => ({ default: m.ContactSupportModal })));
const PreExamHardwareCheck = lazyWithRetry(() => import('./components/cdielts/PreExamHardwareCheck').then(m => ({ default: m.PreExamHardwareCheck })));
const OnboardingDiagnosticFunnel = lazyWithRetry(() => import('./components/onboarding/OnboardingDiagnosticFunnel').then(m => ({ default: m.OnboardingDiagnosticFunnel })));
const PreAuthOnboardingFunnel = lazyWithRetry(() => import('./components/onboarding/PreAuthOnboardingFunnel').then(m => ({ default: m.PreAuthOnboardingFunnel })));
// Public pages also reachable by SPA navigation/popstate (not only the
// pre-auth main.tsx render): legal + support must never fall to the 404.
const SessionReauthModal = lazyWithRetry(() => import('./components/auth/SessionReauthModal').then(m => ({ default: m.SessionReauthModal })));
const DesktopSidebar = lazyWithRetry(() => import('./components/navigation/DesktopSidebar').then(m => ({ default: m.DesktopSidebar })));
const MobileSidebarDrawer = lazyWithRetry(() => import('./components/navigation/MobileSidebarDrawer').then(m => ({ default: m.MobileSidebarDrawer })));
const LegalPage = lazyWithRetry(() => import('./components/pages/LegalPage').then(m => ({ default: m.LegalPage })));
const SupportPage = lazyWithRetry(() => import('./components/pages/SupportPage').then(m => ({ default: m.SupportPage })));

// Lazy-Loaded Main Hubs & Pages for Maximum Mobile Performance
const PracticePage = lazyWithRetry(() => import('./components/pages/PracticePage').then(m => ({ default: m.PracticePage })));
const LearnPage = lazyWithRetry(() => import('./components/pages/LearnPage').then(m => ({ default: m.LearnPage })));
const ProgressPage = lazyWithRetry(() => import('./components/pages/ProgressPage').then(m => ({ default: m.ProgressPage })));
const ProfilePage = lazyWithRetry(() => import('./components/pages/ProfilePage').then(m => ({ default: m.ProfilePage })));

// Lazy-Loaded Practice Labs & Tools
const ListeningLab = lazyWithRetry(() => import('./components/ListeningLab').then(m => ({ default: m.ListeningLab })));
const ListeningExamMockMode = lazyWithRetry(() => import('./components/listening/ListeningExamMockMode').then(m => ({ default: m.ListeningExamMockMode })));
const ListeningPracticeMode = lazyWithRetry(() => import('./components/listening/ListeningPracticeMode').then(m => ({ default: m.ListeningPracticeMode })));
const ReadingLab = lazyWithRetry(() => import('./components/ReadingLab').then(m => ({ default: m.ReadingLab })));
const ReadingExamMockMode = lazyWithRetry(() => import('./components/reading/ReadingExamMockMode').then(m => ({ default: m.ReadingExamMockMode })));
const ReadingPracticeMode = lazyWithRetry(() => import('./components/reading/ReadingPracticeMode').then(m => ({ default: m.ReadingPracticeMode })));
const SpeakingLabPage = lazyWithRetry(() => import('./components/pages/SpeakingLabPage').then(m => ({ default: m.SpeakingLabPage })));
const SpeakingExamMockMode = lazyWithRetry(() => import('./components/speaking/SpeakingExamMockMode').then(m => ({ default: m.SpeakingExamMockMode })));
const SpeakingPracticeMode = lazyWithRetry(() => import('./components/speaking/SpeakingPracticeMode').then(m => ({ default: m.SpeakingPracticeMode })));
const WritingLabPage = lazyWithRetry(() => import('./components/pages/WritingLabPage').then(m => ({ default: m.WritingLabPage })));
const MockTestPage = lazyWithRetry(() => import('./components/pages/MockTestPage').then(m => ({ default: m.MockTestPage })));
const QuestionBankPage = lazyWithRetry(() => import('./components/pages/QuestionBankPage').then(m => ({ default: m.QuestionBankPage })));
const AIToolsPage = lazyWithRetry(() => import('./components/pages/AIToolsPage').then(m => ({ default: m.AIToolsPage })));
const DailySprintPage = lazyWithRetry(() => import('./components/pages/DailySprintPage').then(m => ({ default: m.DailySprintPage })));
const CoachesPage = lazyWithRetry(() => import('./components/pages/CoachesPage').then(m => ({ default: m.CoachesPage })));
const PartnerSelectionPage = lazyWithRetry(() => import('./components/coaches/SpeakingPartnersPanel').then(m => ({ default: m.PartnerSelectionPage })));
const PartnerCallPage = lazyWithRetry(() => import('./components/coaches/SpeakingPartnersPanel').then(m => ({ default: m.PartnerCallPage })));
const CommunityPage = lazyWithRetry(() => import('./components/pages/CommunityPage').then(m => ({ default: m.CommunityPage })));
const SpeedReadingPage = lazyWithRetry(() => import('./components/pages/SpeedReadingPage').then(m => ({ default: m.SpeedReadingPage })));

// Lazy-Loaded Learning Labs & Decks
const VocabDeck = lazyWithRetry(() => import('./components/VocabDeck').then(m => ({ default: m.VocabDeck })));
const UsefulPhrasesPage = lazyWithRetry(() => import('./components/pages/UsefulPhrasesPage').then(m => ({ default: m.UsefulPhrasesPage })));
const IdiomLabPage = lazyWithRetry(() => import('./components/pages/IdiomLabPage').then(m => ({ default: m.IdiomLabPage })));
const SynonymLabPage = lazyWithRetry(() => import('./components/pages/SynonymLabPage').then(m => ({ default: m.SynonymLabPage })));
const SentenceStructureLabPage = lazyWithRetry(() => import('./components/pages/SentenceStructureLabPage').then(m => ({ default: m.SentenceStructureLabPage })));
const CollocationLabPage = lazyWithRetry(() => import('./components/pages/CollocationLabPage').then(m => ({ default: m.CollocationLabPage })));
const GrammarLabPage = lazyWithRetry(() => import('./components/pages/GrammarLabPage').then(m => ({ default: m.GrammarLabPage })));
const SpellingLabPage = lazyWithRetry(() => import('./components/pages/SpellingLabPage').then(m => ({ default: m.SpellingLabPage })));
const SpeakingVaultPage = lazyWithRetry(() => import('./components/pages/SpeakingVaultPage').then(m => ({ default: m.SpeakingVaultPage })));
const ModelAnswersPage = lazyWithRetry(() => import('./components/pages/ModelAnswersPage').then(m => ({ default: m.ModelAnswersPage })));
const BandDescriptorsPage = lazyWithRetry(() => import('./components/pages/BandDescriptorsPage').then(m => ({ default: m.BandDescriptorsPage })));
const StudyPlanPage = lazyWithRetry(() => import('./components/pages/StudyPlanPage').then(m => ({ default: m.StudyPlanPage })));
const DiagnosticTestPage = lazyWithRetry(() => import('./components/pages/DiagnosticTestPage').then(m => ({ default: m.DiagnosticTestPage })));
const BanglaIELTSGuide = lazyWithRetry(() => import('./components/BanglaIELTSGuide').then(m => ({ default: m.BanglaIELTSGuide })));
const Beginner101 = lazyWithRetry(() => import('./components/Beginner101').then(m => ({ default: m.Beginner101 })));
const SlideGuide = lazyWithRetry(() => import('./components/SlideGuide').then(m => ({ default: m.SlideGuide })));
const Task1Visualizer = lazyWithRetry(() => import('./components/Task1Visualizer').then(m => ({ default: m.Task1Visualizer })));
const ArgumentMatrix = lazyWithRetry(() => import('./components/ArgumentMatrix').then(m => ({ default: m.ArgumentMatrix })));

// Lazy-Loaded Progress Subpages
const CandidateAnalyticsPage = lazyWithRetry(() => import('./components/pages/CandidateAnalyticsPage').then(m => ({ default: m.CandidateAnalyticsPage })));
const QuestionHistoryPage = lazyWithRetry(() => import('./components/pages/QuestionHistoryPage').then(m => ({ default: m.QuestionHistoryPage })));
const SprintCalendarPage = lazyWithRetry(() => import('./components/pages/SprintCalendarPage').then(m => ({ default: m.SprintCalendarPage })));
const AdminAnalyticsPage = lazyWithRetry(() => import('./components/pages/AdminAnalyticsPage').then(m => ({ default: m.AdminAnalyticsPage })));

function AppContent() {
  const { currentPath, currentSearch, routeInfo, hub, isNotFound, navigate, goBack } = useAppRouter();
  // Exact paper chosen in the Test Paper Library (?set=practice-17).
  // Listening/Reading practice share the mock-set id namespace and must
  // open THIS paper, not their saved/default set. Speaking (topic-bank
  // ids) and Writing (writing-set ids) use different namespaces, so the
  // mock set id is deliberately not passed to them.
  const practiceSetId = setIdFromSearch(currentSearch);
  const [user, setUser] = useState<UserProfile | null>(() => getCurrentUser());
  // Reload on a deep link (e.g. /profile/settings) must restore the
  // signed-in shell, not flash/drop to signed-out landing while the
  // server/Firebase session check is still in flight. Any local hint
  // (active id, profile snapshot, session token) holds a restoring
  // loader until validation settles (bounded, never hangs).
  const [authRestoring, setAuthRestoring] = useState<boolean>(() => {
    try {
      if (getCurrentUser()) return false;
      // A real 404 (and the public support/legal pages) render instantly:
      // holding them behind session restore showed a blank loader for a
      // URL that needs no session at all.
      if (isNotFound || ['/support', '/privacy', '/terms'].includes(currentPath)) return false;
      return Boolean(
        // Cookie-only session has no local hint: a deep-link reload
        // still waits for the cookie check instead of landing signed-out.
        (window.location.pathname !== '/' &&
          !['/login', '/signin', '/signup', '/register'].includes(window.location.pathname)) ||
        localStorage.getItem('ielts_active_user_id_v1') ||
        localStorage.getItem('ielts_active_user_profile_v1') ||
        localStorage.getItem('ielts_session_token_v2')
      );
    } catch { return false; }
  });
  const [mistakeCount, setMistakeCount] = useState<number>(() => {
    try {
      return deriveVaultCounts(getMistakes()).unmastered;
    } catch {
      return 0;
    }
  });
  const [examMode, setExamModeState] = useState<ExamTrack>(() => {
    try {
      return deriveExamTrack({
        selected: typeof window !== 'undefined' ? localStorage.getItem('ielts_exam_mode') : null,
        profileFormat: getCurrentUser()?.progress?.intendedFormat,
        diagnosticFormat: loadDiagnosticResult()?.examType,
        surveyTrack: loadOnboardingSurvey()?.examTrack,
        setupMode: loadExamSetup()?.examMode
      });
    } catch { return 'Academic'; }
  });
  // One writer: selection persists to every store other surfaces read
  // (header/drawer key, exam setup -> profile), so content, dashboard
  // and mock setup can never disagree about the track.
  const setExamMode = useCallback((mode: ExamTrack) => {
    setExamModeState(mode);
    try {
      localStorage.setItem('ielts_exam_mode', mode);
      window.dispatchEvent(new CustomEvent('ielts_exam_mode_changed', { detail: mode }));
      saveExamSetup({ ...loadExamSetup(), examMode: mode });
    } catch {}
  }, []);
  // Login/profile load after mount: adopt the account's track.
  useEffect(() => {
    const fmt = user?.progress?.intendedFormat;
    if (fmt === 'Academic' || fmt === 'General Training') {
      setExamModeState((prev) => (prev === fmt ? prev : fmt));
    }
  }, [user?.id, user?.progress?.intendedFormat]);
  const [isDashboardLoading, setIsDashboardLoading] = useState<boolean>(true);

  // Toast Notification State
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastAction, setToastAction] = useState<'reauth' | null>(null);
  // CD exam toast gate (see utils/examToastGate): no toast renders in a
  // strict timed room. Informational toasts raised mid-exam are
  // suppressed; the actionable reauth toast is deferred until the
  // candidate leaves the room. examActiveRef mirrors hideExamChrome
  // (computed below) so showToast can decide synchronously.
  const examActiveRef = React.useRef<boolean>(
    isCdExamPath(currentPath) ||
      (typeof window !== 'undefined' &&
        Boolean((window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__))
  );
  const deferredToastRef = React.useRef(new DeferredToastQueue());
  // Route scoping (audit 6.4): remember which route raised the toast;
  // informational toasts dismiss when the student navigates away, so
  // a Listening fallback label can never leak onto Profile. Origin is
  // captured when the toast actually shows (inside the timeout), so
  // navigate-then-toast flows (sign-out) scope to the landing route.
  const toastOriginPathRef = React.useRef<string | null>(null);
  const currentPathRef = React.useRef(currentPath);
  useEffect(() => {
    currentPathRef.current = currentPath;
  }, [currentPath]);

  const showToast = useCallback((msg: string, action?: 'reauth') => {
    setTimeout(() => {
      const decision = toastGateDecision(examActiveRef.current, action ?? null);
      if (decision === 'suppress') return;
      if (decision === 'defer') {
        deferredToastRef.current.enqueue({ message: msg, action: action ?? null });
        return;
      }
      toastOriginPathRef.current = currentPathRef.current;
      setToastAction(action ?? null);
      setToastMessage(msg);
    }, 0);
  }, []);

  useEffect(() => {
    if (
      toastMessage &&
      shouldDismissToastOnRouteChange(toastOriginPathRef.current, currentPath, toastAction)
    ) {
      setToastMessage(null);
      setToastAction(null);
      toastOriginPathRef.current = null;
    }
  }, [currentPath, toastMessage, toastAction]);

  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => { setToastMessage(null); setToastAction(null); }, toastAction === 'reauth' ? 15000 : 3200);
      return () => clearTimeout(timer);
    }
  }, [toastMessage, toastAction]);

  const [isGoogleAuthOpen, setIsGoogleAuthOpen] = useState(false);
  const [isPreAuthSurveyOpen, setIsPreAuthSurveyOpen] = useState(false);
  const [authModalInitialMode, setAuthModalInitialMode] = useState<'signin' | 'register'>('signin');
  // Signed-out deep link: remember the requested known route so sign-in
  // lands there instead of silently dropping the student on Home.
  const [pendingPostAuthRoute, setPendingPostAuthRoute] = useState<string | null>(() =>
    typeof window !== 'undefined'
      ? // /login?next=<destination> carries the restore target in the
        // query; a bare protected deep link carries it in the path.
        nextDestinationFromSearch(window.location.search) ||
        postAuthDestination(window.location.pathname + window.location.search)
      : null
  );
  // Google OAuth full-page redirect leaves the app: persist the pending
  // destination in sessionStorage so it survives the round-trip, and
  // consume it once on boot (below) instead of landing on Home.
  const bootPendingRouteRef = React.useRef<string | null>(null);
  const bootPendingConsumedRef = React.useRef(false);
  useEffect(() => {
    if (bootPendingConsumedRef.current) return;
    bootPendingConsumedRef.current = true;
    const stored = consumePendingPostAuthRoute();
    if (!stored) return;
    // A fresh deep link in the URL is newer intent than the stored one.
    if (pendingPostAuthRoute && pendingPostAuthRoute !== '/') return;
    bootPendingRouteRef.current = stored;
    setPendingPostAuthRoute(stored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (pendingPostAuthRoute) persistPendingPostAuthRoute(pendingPostAuthRoute);
  }, [pendingPostAuthRoute]);

  // Modal States
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  // Performance: the mobile drawer chunk loads on first open (then
  // stays mounted so close animation/state behave as before), and
  // the desktop sidebar chunk only loads at md+ widths where it is
  // actually visible — phones never download either at first paint.
  const [drawerEverOpened, setDrawerEverOpened] = useState(false);
  useEffect(() => {
    if (isMobileMenuOpen) setDrawerEverOpened(true);
  }, [isMobileMenuOpen]);
  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() => {
    try {
      return window.matchMedia('(min-width: 768px)').matches;
    } catch {
      return true;
    }
  });
  useEffect(() => {
    let mq: MediaQueryList;
    try {
      mq = window.matchMedia('(min-width: 768px)');
    } catch {
      return;
    }
    const sync = () => setIsDesktopViewport(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);
  // The nav drawer must never survive a navigation, whichever surface
  // triggered it (drawer item, bottom nav, back button, deep link,
  // Barnaby/search handoff). Drawer items also call onClose, but the
  // route change itself is the guarantee.
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [currentPath]);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isVaultOpen, setIsVaultOpen] = useState(false);
  const [isBandModalOpen, setIsBandModalOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isReauthOpen, setIsReauthOpen] = useState(false);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  const [isHardwareCheckOpen, setIsHardwareCheckOpen] = useState(false);
  const [preflightModule, setPreflightModule] = useState<'reading' | 'listening' | 'writing' | 'speaking' | 'full_mock'>('full_mock');
  const [preflightSetId, setPreflightSetId] = useState<string | undefined>(undefined);

  // Commercial & Legal Modal States
  const [isLegalOpen, setIsLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<'terms' | 'privacy'>('terms');
  const [isContactOpen, setIsContactOpen] = useState(false);

  // CD exam chrome gate: strict exam routes AND active exam overlays
  // launched inside other routes (full mock in /practice/mock-tests,
  // embedded exam rooms) hide Barnaby and the app header — the exam
  // room has its own header/timer/exit, so app chrome would duplicate
  // it and leak search/account/help into a timed room.
  const [globalExamActive, setGlobalExamActive] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    Boolean((window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__)
  );
  useEffect(() => {
    const onHide = () => setGlobalExamActive(true);
    const onShow = () => setGlobalExamActive(false);
    window.addEventListener('barnaby-float-hide', onHide);
    window.addEventListener('barnaby-float-show', onShow);
    return () => {
      window.removeEventListener('barnaby-float-hide', onHide);
      window.removeEventListener('barnaby-float-show', onShow);
    };
  }, []);
  useEffect(() => {
    // Resync from the flag on navigation so a missed hide/show event
    // can never strand chrome hidden (or visible inside an exam).
    setGlobalExamActive(
      Boolean((window as unknown as Record<string, unknown>).__BANDSPRINT_ACTIVE_EXAM__)
    );
  }, [currentPath]);
  const hideExamChrome = isCdExamPath(currentPath) || globalExamActive;
  // Floating Barnaby also stays out of every listening route (lab +
  // practice, not just the exam): he covered the player, live captions
  // and answer inputs. Header chrome is unaffected.
  const hideFloatingBarnaby =
    hideExamChrome || isListeningPath(currentPath) || isPartnerCallPath(currentPath);

  // Keep the toast gate in sync with the exam chrome gate. A toast
  // already visible when the room opens is taken down immediately
  // (reauth is deferred, informational is dropped); the deferred
  // reauth toast surfaces once the exam ends.
  useEffect(() => {
    examActiveRef.current = hideExamChrome;
    if (hideExamChrome && toastMessage) {
      if (toastAction === 'reauth') {
        deferredToastRef.current.enqueue({ message: toastMessage, action: toastAction });
      }
      setToastMessage(null);
      setToastAction(null);
    }
  }, [hideExamChrome, toastMessage, toastAction]);
  useEffect(() => {
    if (hideExamChrome) return;
    const deferred = deferredToastRef.current.take();
    if (deferred) {
      toastOriginPathRef.current = currentPathRef.current;
      setToastAction(deferred.action);
      setToastMessage(deferred.message);
    }
  }, [hideExamChrome]);

  // Barnaby's rig chunk carries ~380KB of pose art. Mounting it on first
  // paint made every page pay that download before content settled.
  // Defer to browser idle (2.5s cap) — he still appears, just after the
  // page itself is usable.
  const [barnabyReady, setBarnabyReady] = React.useState(false);
  React.useEffect(() => {
    if (barnabyReady) return;
    let idleId: number | undefined;
    const timer = window.setTimeout(() => setBarnabyReady(true), 2500);
    if ('requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(() => setBarnabyReady(true), { timeout: 2500 });
    }
    return () => {
      window.clearTimeout(timer);
      if (idleId !== undefined && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(idleId);
      }
    };
  }, [barnabyReady]);

  const isLoggedIn = Boolean(user && user.id && user.id !== 'default_candidate');
  // Returning from OAuth already signed in at Home/auth URL: go to the
  // consumed destination once. If the redirect returned to the deep
  // link itself, just clear the pending state.
  useEffect(() => {
    const bootRoute = bootPendingRouteRef.current;
    if (!isLoggedIn || !bootRoute) return;
    if (['/', '/home', '/login', '/signin', '/signup', '/register'].includes(currentPath)) {
      bootPendingRouteRef.current = null;
      clearPendingPostAuthRoute();
      setPendingPostAuthRoute(null);
      navigate(postAuthDestination(bootRoute), true);
    } else if (currentPath === bootRoute.split('?')[0]) {
      bootPendingRouteRef.current = null;
      clearPendingPostAuthRoute();
      setPendingPostAuthRoute(null);
    }
  }, [isLoggedIn, currentPath, navigate]);
  const isSigningOutRef = React.useRef(false);

  const handleSignOut = useCallback(async () => {
    if (isSigningOutRef.current) return;
    isSigningOutRef.current = true;
    try {
      try {
        // Wave 1 speed: firebaseSyncService (Firebase SDK + study-data
        // chains) is loaded on demand, not in the signed-out entry chunk.
        const { firebaseSyncService } = await import('./services/firebaseSyncService');
        await firebaseSyncService.signOut();
      } catch (err) {
        console.warn('[Auth] Firebase sign-out warning:', err);
      }
      try {
        await logoutCandidate();
      } catch (err) {
        console.warn('[Auth] Server logout warning:', err);
      }
      try {
        localStorage.removeItem('ielts_auth_session');
        localStorage.removeItem('ielts_active_user_id_v1');
        localStorage.removeItem('ielts_active_user_profile_v1');
        localStorage.removeItem('ielts_session_token_v2');
        localStorage.removeItem('ielts_user_subscription_v2');
        localStorage.removeItem('bandsprint_onboarding_survey_v1');
        localStorage.removeItem('bandsprint_exam_setup_v1');
        localStorage.removeItem('bandsprint_diagnostic_result_v1');
        localStorage.removeItem('ielts_voice_examiner_session_v1');
      } catch (err) {
        console.warn('[Auth] Local storage sign-out cleanup warning:', err);
      }
      setPendingPostAuthRoute(null);
      clearPendingPostAuthRoute();
      bootPendingRouteRef.current = null;
      setIsGoogleAuthOpen(false);
      setIsPreAuthSurveyOpen(false);
      setIsMobileMenuOpen(false);
      setIsSearchOpen(false);
      setIsVaultOpen(false);
      setIsBandModalOpen(false);
      setIsAuthModalOpen(false);
      setIsOnboardingOpen(false);
      setIsHardwareCheckOpen(false);
      setUser(null);
      navigate('/');
      showToast('Signed out successfully.');
    } finally {
      isSigningOutRef.current = false;
    }
  }, [navigate, showToast]);

  useEffect(() => {
    const handleSignOutEvent = () => {
      handleSignOut();
    };
    window.addEventListener('sign_out_candidate', handleSignOutEvent);
    return () => window.removeEventListener('sign_out_candidate', handleSignOutEvent);
  }, [handleSignOut]);

  // Route title: every page (and a real 404) names itself in the tab /
  // screen-reader page announcement instead of one static title.
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = routeDocumentTitle(currentPath, currentSearch);
    }
  }, [currentPath, currentSearch]);

  // Sync session on startup
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlAuthError = params.get('authError');

    // Wave 10-3: a session token in the URL is never accepted or stored
    // (token planting). OAuth returns via the HttpOnly cookie only; any
    // legacy ?sessionToken= parameter is stripped and ignored.
    if (urlAuthError || params.has('sessionToken') || params.has('authSuccess')) {
      if (urlAuthError) showToast(urlAuthError);
      window.history.replaceState({}, document.title, window.location.pathname);
    }

    let active = true;
    const bootSafetyTimer = window.setTimeout(() => {
      if (active) setIsDashboardLoading(false);
    }, 450);
    // Hard cap: restoring loader ends by 12s whatever the providers do.
    const restoreCapTimer = window.setTimeout(() => {
      if (active) setAuthRestoring(false);
    }, 12000);

    Promise.race([
      validateCurrentServerSession(),
      new Promise<never>((_, reject) =>
        window.setTimeout(() => reject(new Error('session restore timeout')), 15000)
      )
    ])
      .then((res) => {
        const cachedUser = getCurrentUser();
        if (res.success && res.user) {
          // Merge with local cached user progress ONLY when it belongs to the same signed-in user
          const isSameCachedUser = Boolean(
            cachedUser &&
            (cachedUser.id === res.user.id ||
              (cachedUser.email &&
                res.user.email &&
                cachedUser.email.toLowerCase() === res.user.email.toLowerCase()))
          );
          const mergedUser =
            isSameCachedUser &&
            cachedUser?.progress?.examHistory &&
            cachedUser.progress.examHistory.length > (res.user.progress?.examHistory?.length || 0)
              ? {
                  ...res.user,
                  progress: {
                    ...res.user.progress,
                    examHistory: cachedUser.progress.examHistory,
                    streakDays: Math.max(res.user.progress?.streakDays || 0, cachedUser.progress.streakDays || 0)
                  }
                }
              : res.user;
          setUser((prev) => {
            if (
              prev &&
              prev.id === mergedUser.id &&
              prev.email === mergedUser.email &&
              prev.name === mergedUser.name &&
              prev.progress?.streakDays === mergedUser.progress?.streakDays &&
              (prev.progress?.examHistory?.length || 0) === (mergedUser.progress?.examHistory?.length || 0)
            ) {
              return prev;
            }
            return mergedUser;
          });
          saveUser(mergedUser);
        } else {
          // If server validation fails (e.g., server restart), preserve local cached user instead of logging out or wiping progress!
          if (cachedUser && cachedUser.id && cachedUser.id !== 'default_candidate') {
            setUser((prev) => (prev && prev.id === cachedUser.id ? prev : cachedUser));
          } else {
            setUser((prev) => (prev === null ? prev : null));
          }
        }
      })
      .catch(() => {
        const cachedUser = getCurrentUser();
        if (cachedUser && cachedUser.id && cachedUser.id !== 'default_candidate') {
          setUser((prev) => (prev && prev.id === cachedUser.id ? prev : cachedUser));
        }
      })
      .finally(() => {
        window.clearTimeout(bootSafetyTimer);
        window.clearTimeout(restoreCapTimer);
        if (active) { setIsDashboardLoading(false); setAuthRestoring(false); }
      });

    return () => {
      active = false;
      window.clearTimeout(bootSafetyTimer);
      window.clearTimeout(restoreCapTimer);
    };
  }, [showToast]);

  // Stop audio and reset scroll position on path or pre-auth overlay change
  useEffect(() => {
    audioShell.killAllAudioOnRouteChange();
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [currentPath]);

  // Silent session renewal: sliding 6-month cookie refreshes on
  // validate; run on focus + every 6 hours so audio never asks login.
  useEffect(() => {
    const renew = () => { if (getCurrentUser()?.id) void validateCurrentServerSession().catch(() => {}); };
    const timer = window.setInterval(renew, 6 * 3600 * 1000);
    window.addEventListener('focus', renew);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', renew); };
  }, []);

  // VOICE WAVE3: a TTS 401 surfaces a sign-in prompt (deduped in
  // ttsClient). In a CD exam room the toast gate suppresses it — no
  // toast or modal interrupts a timed test; device fallback keeps
  // playing.
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ owner?: string; message?: string }>).detail;
      const locallySignedIn = Boolean((detail as any)?.locallySignedIn) || Boolean(getCurrentUser()?.id);
      // Logged-in UI: silent. No confirm modal, no toast, no login
      // prompt — session auto-renews, device voice is the fallback.
      if (locallySignedIn) return;
      showToast(detail?.message || 'Studio voices need a signed-in session — using your device voice for now.');
      return;
    };
    window.addEventListener(TTS_AUTH_REQUIRED_EVENT, handler);
    return () => window.removeEventListener(TTS_AUTH_REQUIRED_EVENT, handler);
  }, [showToast]);

  // Voice fallback honesty: non-primary audio must never pass as the
  // studio persona (2026-12-28 ear verdict). Toast the truthful label.
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      if (detail?.message) showToast(detail.message);
    };
    window.addEventListener('bandsprint_voice_fallback', handler);
    return () => window.removeEventListener('bandsprint_voice_fallback', handler);
  }, [showToast]);

  // Return from Firebase password-reset page (?passwordReset=done):
  // prompt the one-time confirm with the NEW password so the server
  // session mints and studio voices work again.
  useEffect(() => {
    try {
      // Supabase recovery link returns tokens in the hash: stash them so
      // the Confirm modal's new password updates Supabase first.
      import('./lib/supabaseAuth').then((sb) => {
        const rec = sb.captureSupabaseRecoveryTokens();
        if (rec) {
          try { sessionStorage.setItem('bandsprint_supabase_recovery', JSON.stringify(rec)); } catch {}
          showToast('Set your new password to finish resetting.');
          setIsReauthOpen(true);
        }
      }).catch(() => {});
      const params = new URLSearchParams(window.location.search);
      if (params.get('passwordReset') !== 'done') return;
      params.delete('passwordReset');
      const qs = params.toString();
      window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : ''));
      showToast('Password reset done — sign in with your new password, or continue with Google.');
      void validateCurrentServerSession().catch(() => {});
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isPreAuthSurveyOpen || isGoogleAuthOpen) {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [isPreAuthSurveyOpen, isGoogleAuthOpen]);

  // Sync user and mistakes (single consolidated listener for auth/progress/vault events)
  const syncUserData = useCallback(() => {
    const activeUser = getCurrentUser();
    if (activeUser && activeUser.id && activeUser.id !== 'default_candidate') {
      setUser((prev) => {
        if (
          !prev ||
          prev.id !== activeUser.id ||
          prev.email !== activeUser.email ||
          prev.name !== activeUser.name ||
          prev.progress?.targetBand !== activeUser.progress?.targetBand ||
          prev.progress?.intendedFormat !== activeUser.progress?.intendedFormat ||
          prev.progress?.examDate !== activeUser.progress?.examDate ||
          prev.progress?.streakDays !== activeUser.progress?.streakDays ||
          prev.progress?.wordsWrittenTotal !== activeUser.progress?.wordsWrittenTotal ||
          (prev.progress?.completedModules?.length || 0) !== (activeUser.progress?.completedModules?.length || 0) ||
          (prev.progress?.examHistory?.length || 0) !== (activeUser.progress?.examHistory?.length || 0)
        ) {
          return { ...activeUser };
        }
        return prev;
      });
    } else {
      setUser((prev) => (prev === null ? prev : null));
    }
    const nextCount = deriveVaultCounts(getMistakes()).unmastered;
    setMistakeCount((prev) => (prev === nextCount ? prev : nextCount));
  }, []);

  useEffect(() => {
    const handleVault = () => {
      const nextCount = deriveVaultCounts(getMistakes()).unmastered;
      setMistakeCount((prev) => (prev === nextCount ? prev : nextCount));
    };

    window.addEventListener('user_auth_updated', syncUserData);
    window.addEventListener('user_progress_updated', syncUserData);
    window.addEventListener('vault_updated', handleVault);
    window.addEventListener('ielts_mistakes_updated', handleVault);

    const handleOpenVaultModal = () => setIsVaultOpen(true);
    const handleOpenBandModal = () => setIsBandModalOpen(true);
    const handleOpenAiTutor = () => navigate('/practice/ai-tools');
    const handleOpenPremiumModal = () => {
      showToast('Everything is free right now — all features are unlocked, no payment needed.');
    };

    const handleOpenLegal = (e: Event) => {
      const detail = (e as CustomEvent<any>).detail;
      const requestedTab = typeof detail === 'string' ? detail : detail?.tab;
      setLegalTab(requestedTab === 'privacy' ? 'privacy' : 'terms');
      setIsLegalOpen(true);
    };
    const handleOpenContact = () => setIsContactOpen(true);
    const handleOpenOnboarding = () => setIsOnboardingOpen(true);
    const handleOpenCdIeltsPreflight = (e: any) => {
      if (e?.detail?.module) setPreflightModule(e.detail.module);
      setPreflightSetId(typeof e?.detail?.setId === 'string' ? e.detail.setId : undefined);
      setIsHardwareCheckOpen(true);
    };

    window.addEventListener('open_vault_modal', handleOpenVaultModal);
    window.addEventListener('open_band_modal', handleOpenBandModal);
    window.addEventListener('open_ai_tutor', handleOpenAiTutor);
    window.addEventListener('open_premium_modal', handleOpenPremiumModal);
    window.addEventListener('open_subscription_modal', handleOpenPremiumModal);
    window.addEventListener('open_legal_modal', handleOpenLegal);
    window.addEventListener('open_contact_modal', handleOpenContact);
    window.addEventListener('open_onboarding_diagnostic', handleOpenOnboarding);
    window.addEventListener('open_cdielts_preflight', handleOpenCdIeltsPreflight);

    return () => {
      window.removeEventListener('user_auth_updated', syncUserData);
      window.removeEventListener('user_progress_updated', syncUserData);
      window.removeEventListener('vault_updated', handleVault);
      window.removeEventListener('ielts_mistakes_updated', handleVault);
      window.removeEventListener('open_vault_modal', handleOpenVaultModal);
      window.removeEventListener('open_band_modal', handleOpenBandModal);
      window.removeEventListener('open_ai_tutor', handleOpenAiTutor);
      window.removeEventListener('open_premium_modal', handleOpenPremiumModal);
      window.removeEventListener('open_subscription_modal', handleOpenPremiumModal);
      window.removeEventListener('open_legal_modal', handleOpenLegal);
      window.removeEventListener('open_contact_modal', handleOpenContact);
      window.removeEventListener('open_onboarding_diagnostic', handleOpenOnboarding);
      window.removeEventListener('open_cdielts_preflight', handleOpenCdIeltsPreflight);
    };
  }, [syncUserData, navigate, showToast]);

  // Wave 1 speed: hub chunks are NOT idle-preloaded after sign-in.
  // Preloading all five hubs (incl. Progress charts) competed with the
  // page the student actually opened. Hover/focus prefetch on the nav
  // (prefetchRoute in router/useAppRouter, with saveData/2G guard) warms
  // the one hub they are about to open instead.

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const isDirectLoginRoute = currentPath === '/login' || currentPath === '/signin';
  const isDirectSignupRoute = currentPath === '/signup' || currentPath === '/register';

  // RequireAuth: once session restore has settled signed-out, a
  // protected route redirects to /login?next=<destination> (replace,
  // so Back does not bounce) instead of rendering the landing page at
  // the protected URL. The auth card shows a notice naming the
  // destination and sign-in restores it (onSuccess below).
  useEffect(() => {
    if (isLoggedIn || authRestoring) return;
    if (!isProtectedRoute(currentPath)) return;
    const destination = postAuthDestination(currentPath + currentSearch);
    setPendingPostAuthRoute(destination);
    navigate(loginRedirectPath(destination), true);
  }, [isLoggedIn, authRestoring, currentPath, currentSearch, navigate]);

  // Redirect already-authenticated users away from auth URLs instead of
  // showing 404 — to their ?next= destination when one was carried.
  useEffect(() => {
    if (isLoggedIn && (isDirectLoginRoute || isDirectSignupRoute)) {
      navigate(nextDestinationFromSearch(currentSearch) || '/', true);
    }
  }, [isLoggedIn, isDirectLoginRoute, isDirectSignupRoute, currentSearch, navigate]);

  const canGoBack = currentPath !== '/' && currentPath !== '/home';
  const isFullScreenSection = Boolean(isLoggedIn && !isNotFound && routeInfo && !routeInfo.isHub);
  const fullScreenLayout = useFullScreenSection(isFullScreenSection);
  const fullScreenScrollRef = React.useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isFullScreenSection && fullScreenScrollRef.current) {
      fullScreenScrollRef.current.scrollTo({ top: 0 });
    }
  }, [currentPath, isFullScreenSection]);

  if (!isLoggedIn && authRestoring && !isNotFound) {
    return (
      <div className="min-h-dvh bg-[#F7F9F8] text-[#0E1F1E] font-sans" aria-busy="true">
        <PageLoader label="Restoring your session…" />
      </div>
    );
  }

  if (!isLoggedIn) {
    const showAuthPage = isGoogleAuthOpen || isDirectLoginRoute || isDirectSignupRoute;
    const effectiveAuthMode: 'signin' | 'register' = isGoogleAuthOpen
      ? authModalInitialMode
      : isDirectSignupRoute
      ? 'register'
      : 'signin';

    // Real 404 when signed out too: an unknown URL is not the landing
    // page in disguise. Known deep links keep the landing + preserved
    // post-auth destination above.
    if (isNotFound && !isDirectLoginRoute && !isDirectSignupRoute) {
      return (
        <div className="min-h-dvh bg-[#F7F9F8] text-[#0E1F1E] font-sans">
          <NotFoundPage
            onNavigateHome={() => navigate('/')}
            onGoBack={goBack}
            currentPath={currentPath}
          />
          <div aria-live="polite" aria-atomic="true">
            {toastMessage && !hideExamChrome && <div role="status" className="sr-only">{toastMessage}</div>}
          </div>
        </div>
      );
    }

    // Public support/legal pages render signed-out, never the landing
    // page or a 404 (SPA navigation/popstate can reach them here even
    // though a fresh load of /privacy|/terms renders in main.tsx).
    if (currentPath === '/support' || currentPath === '/privacy' || currentPath === '/terms') {
      return (
        <Suspense fallback={<PageLoader label="Loading…" />}>
          {currentPath === '/support' ? (
            <SupportPage />
          ) : (
            <LegalPage tab={currentPath === '/privacy' ? 'privacy' : 'terms'} />
          )}
        </Suspense>
      );
    }

    return (
      <div className="min-h-dvh bg-[#F7F9F8] text-[#0E1F1E] font-sans selection:bg-[#0F4C45] selection:text-white">
        <ErrorBoundary label="landing page">
          <Suspense fallback={<PageLoader label="Loading BandSprint…" />}>
            <PreLoginLanding
              onOpenGoogleAuth={(mode = 'signin', targetRoute?: string) => {
                setAuthModalInitialMode(mode);
                setPendingPostAuthRoute(
                  targetRoute ? postAuthDestination(targetRoute) : pendingPostAuthRoute || postAuthDestination(currentPath)
                );
                setIsPreAuthSurveyOpen(false);
                setIsGoogleAuthOpen(true);
              }}
              onStartOnboardingSurvey={(targetRoute?: string) => {
                setPendingPostAuthRoute(
                  targetRoute ? postAuthDestination(targetRoute) : pendingPostAuthRoute || postAuthDestination(currentPath)
                );
                setIsGoogleAuthOpen(false);
                setIsPreAuthSurveyOpen(true);
              }}
              onPreviewExamRoom={() => {
                setAuthModalInitialMode('register');
                setPendingPostAuthRoute('/practice/mock-tests');
                setIsPreAuthSurveyOpen(false);
                setIsGoogleAuthOpen(true);
                showToast('Sign in or create your free account to open the timed exam simulator.');
              }}
              onShowToast={showToast}
              onOpenLegal={(tab) => {
                setLegalTab(tab);
                setIsLegalOpen(true);
              }}
              onOpenContact={() => setIsContactOpen(true)}
            />
          </Suspense>
        </ErrorBoundary>
        {isPreAuthSurveyOpen && (
          <Suspense fallback={<PageLoader label="Loading…" />}>
            <PreAuthOnboardingFunnel
              isOpen={isPreAuthSurveyOpen}
              onClose={() => setIsPreAuthSurveyOpen(false)}
              onSkipToLogin={() => {
                setIsPreAuthSurveyOpen(false);
                setAuthModalInitialMode('signin');
                setIsGoogleAuthOpen(true);
              }}
              onCompleteToAuth={(mode) => {
                setIsPreAuthSurveyOpen(false);
                setAuthModalInitialMode(mode);
                setIsGoogleAuthOpen(true);
              }}
            />
          </Suspense>
        )}
        {showAuthPage && !isPreAuthSurveyOpen && (
          <Suspense fallback={<PageLoader label="Loading…" />}>
            <ProductionAuthModal
              isOpen={showAuthPage}
              initialMode={effectiveAuthMode}
              destinationTitle={(() => {
                const destination =
                  nextDestinationFromSearch(currentSearch) ||
                  (pendingPostAuthRoute && pendingPostAuthRoute !== '/' ? pendingPostAuthRoute : null);
                return destination ? destinationTitle(destination) : undefined;
              })()}
              plannerState={hydratePlannerState(currentSearch) || undefined}
              onEditPlan={(plan: PlannerState) => {
                setIsGoogleAuthOpen(false);
                navigate(`/${plannerStateToSearch(plan)}`);
                window.setTimeout(() => {
                  document.getElementById('planner')?.scrollIntoView({ block: 'center' });
                }, 60);
              }}
              onOpenOnboardingSurvey={() => {
                setIsGoogleAuthOpen(false);
                setIsPreAuthSurveyOpen(true);
              }}
              onClose={() => {
                setIsGoogleAuthOpen(false);
                if (isDirectLoginRoute || isDirectSignupRoute) {
                  navigate('/');
                }
              }}
              onShowToast={showToast}
              onSuccess={() => {
                const active = getCurrentUser();
                setUser(active);
                const destination = postAuthDestination(nextDestinationFromSearch(currentSearch) || pendingPostAuthRoute || currentPath);
                setPendingPostAuthRoute(null);
                clearPendingPostAuthRoute();
                bootPendingRouteRef.current = null;
                navigate(destination);
              }}
            />
          </Suspense>
        )}
        {isReauthOpen && (
          <Suspense fallback={<ModalLoadingFallback label="Loading sign-in…" />}>
            <SessionReauthModal email={user?.email || getCurrentUser()?.email || ''} name={user?.name || getCurrentUser()?.name} onClose={() => setIsReauthOpen(false)} onShowToast={showToast} />
          </Suspense>
        )}

      {isLegalOpen && (
          <Suspense fallback={<ModalLoadingFallback label="Loading legal information…" />}>
            <TermsAndPrivacyModal
              isOpen={isLegalOpen}
              onClose={() => setIsLegalOpen(false)}
              initialTab={legalTab}
            />
          </Suspense>
        )}
        {isContactOpen && (
          <Suspense fallback={<ModalLoadingFallback label="Loading support…" />}>
            <ContactSupportModal
              isOpen={isContactOpen}
              onClose={() => setIsContactOpen(false)}
              onShowToast={showToast}
            />
          </Suspense>
        )}
        <div aria-live="polite" aria-atomic="true">
          {toastMessage && !hideExamChrome && (
            <div role="status" data-testid="app-toast" className="bs-success-stagger fixed bottom-6 left-4 right-auto z-50 max-w-[calc(100vw-8rem)] bg-[#0B3833] text-white border-2 border-[#F4A62A] px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 text-[13px] leading-snug font-bold">
              <span>{toastMessage}</span>
              {toastAction === 'reauth' && <button type="button" onClick={() => { setToastMessage(null); setToastAction(null); setIsReauthOpen(true); }} className="shrink-0 rounded-lg bg-[#F4A62A] px-3 py-2 font-black text-[#0E1F1E]">Confirm now</button>}
            </div>
          )}
        </div>
      </div>
    );
  }

  const renderActiveRoute = () => {
    if (isNotFound) {
      return (
        <NotFoundPage
          onNavigateHome={() => navigate('/')}
          onGoBack={goBack}
          currentPath={currentPath}
        />
      );
    }

    switch (currentPath) {
      // Home
      case '/':
      case '/home':
        return (
          <HomeDashboard
            user={user}
            onNavigate={navigate}
            onShowToast={showToast}
            onOpenBandModal={() => setIsBandModalOpen(true)}
            examMode={examMode}
          />
        );

      // Practice & Subpages
      case '/practice':
        return <PracticePage onNavigate={navigate} onShowToast={showToast} />;
      case '/practice/listening':
        return <ListeningLab onShowToast={showToast} onBack={goBack} onNavigate={navigate} />;
      case '/practice/listening/exam':
        return <ListeningExamMockMode onShowToast={showToast} onBack={() => navigate('/practice')} />;
      case '/practice/listening/practice':
        // List first (audit 6.4): without ?set= render the lightweight
        // catalog list — no mock-exam bank / player chunk blocks first
        // paint. Choosing a set navigates to ?set=<id>, which loads
        // the practice room exactly as before.
        if (!practiceSetId) {
          return (
            <ListeningPracticeList
              onSelectSet={(setId) => navigate(`/practice/listening/practice?set=${setId}`)}
              onShowToast={showToast}
              onBack={() => navigate('/practice')}
            />
          );
        }
        return (
          <ListeningPracticeMode
            key={practiceSetId}
            initialSetId={practiceSetId}
            onShowToast={showToast}
            onBack={() => navigate('/practice')}
          />
        );
      case '/practice/reading':
        return <ReadingLab onShowToast={showToast} onBack={goBack} onNavigate={navigate} />;
      case '/practice/reading/exam':
        return <ReadingExamMockMode onShowToast={showToast} onBack={() => navigate('/practice')} />;
      case '/practice/reading/practice':
        return (
          <ReadingPracticeMode
            key={practiceSetId || 'default'}
            initialSetId={practiceSetId}
            onShowToast={showToast}
            onBack={() => navigate('/practice')}
          />
        );
      case '/practice/writing':
        return (
          <WritingLabPage
            onBack={goBack}
            onShowToast={showToast}
            onTransferToMock={(_text, title) => {
              showToast(`Loaded "${title || 'Essay Draft'}" into the Writing Exam Room.`);
            }}
          />
        );
      case '/practice/writing/exam':
        return (
          <WritingLabPage
            initialLocalMode="exam"
            onBack={() => navigate('/practice')}
            onShowToast={showToast}
            onTransferToMock={(_text, title) => {
              showToast(`Loaded "${title || 'Essay Draft'}" into the Writing Exam Room.`);
            }}
          />
        );
      case '/practice/writing/practice':
        return (
          <WritingLabPage
            initialLocalMode="practice"
            onBack={() => navigate('/practice')}
            onShowToast={showToast}
            onTransferToMock={(_text, title) => {
              showToast(`Loaded "${title || 'Essay Draft'}" into the Writing Exam Room.`);
            }}
          />
        );
      case '/practice/speaking':
        return (
          <SpeakingLabPage
            onBack={goBack}
            onGradeInMock={() => navigate('/practice/mock-tests')}
            onShowToast={showToast}
            onNavigateToVault={() => setIsVaultOpen(true)}
            onNavigate={navigate}
          />
        );
      case '/practice/speaking/exam':
        return <SpeakingExamMockMode onShowToast={showToast} onBack={() => navigate('/practice')} />;
      case '/practice/speaking/practice':
        return (
          <SpeakingPracticeMode
            key={practiceSetId || 'default'}
            initialSetId={practiceSetId}
            onShowToast={showToast}
            onBack={() => navigate('/practice')}
          />
        );
      case '/practice/mock-tests':
        return <MockTestPage user={user || getCurrentUser()} onNavigate={navigate} onShowToast={showToast} onOpenBandModal={() => setIsBandModalOpen(true)} />;
      case '/practice/question-bank':
        return <QuestionBankPage onBack={goBack} onShowToast={showToast} />;
      case '/practice/sprint':
        return <DailySprintPage user={user} onNavigate={navigate} onShowToast={showToast} />;
      case '/practice/speed-reading':
        return <SpeedReadingPage onBack={goBack} onShowToast={showToast} />;
      case '/practice/ai-tools':
        return <AIToolsPage onNavigate={navigate} onShowToast={showToast} />;

      // Learn & Subpages
      case '/learn':
        return <LearnPage onNavigate={navigate} onShowToast={showToast} />;
      case '/learn/daily-sprint':
        return <DailySprintPage user={user} onNavigate={navigate} onShowToast={showToast} />;
      case '/learn/vocabulary':
        return <VocabDeck onShowToast={showToast} />;
      case '/learn/phrases':
        return <UsefulPhrasesPage onBack={goBack} onShowToast={showToast} />;
      case '/learn/idioms':
        return <IdiomLabPage onBack={goBack} onShowToast={showToast} />;
      case '/learn/synonyms':
        return <SynonymLabPage onBack={goBack} onShowToast={showToast} />;
      case '/learn/sentence-structures':
        return <SentenceStructureLabPage onBack={goBack} onShowToast={showToast} />;
      case '/learn/collocations':
        return <CollocationLabPage onBack={goBack} onShowToast={showToast} />;
      case '/learn/grammar':
        return <GrammarLabPage onBack={goBack} onShowToast={showToast} />;
      case '/learn/spelling':
        return (
          <SpellingLabPage
            onBack={goBack}
            onShowToast={showToast}
            onOpenShadowing={(sentence, topic) => {
              try {
                sessionStorage.setItem(
                  'bandsprint_shadow_custom_sentence',
                  JSON.stringify({
                    text: sentence,
                    topic: topic || 'Spelling Practice Sentence',
                    ts: Date.now()
                  })
                );
              } catch {
                // Ignore storage errors
              }
              navigate('/learn/shadowing');
            }}
          />
        );
      case '/learn/shadowing':
        return <SpeakingVaultPage onBack={goBack} onShowToast={showToast} />;
      case '/learn/model-answers':
        return <ModelAnswersPage onBack={goBack} onShowToast={showToast} />;
      case '/learn/band-descriptors':
        return <BandDescriptorsPage onBack={goBack} onShowToast={showToast} />;
      case '/learn/diagnostic':
        return <DiagnosticTestPage onBack={goBack} onNavigate={navigate} onShowToast={showToast} />;
      case '/learn/study-plan':
        return (
          <StudyPlanPage
            user={user}
            onBack={goBack}
            onNavigateToModule={(m) => {
              if (m === 'bandcalculator') {
                setIsBandModalOpen(true);
                return;
              }
              navigate(m);
            }}
            onShowToast={showToast}
            onOpenDiagnostic={() => navigate('/learn/diagnostic')}
          />
        );
      case '/learn/coaches':
        return <CoachesPage user={user} onNavigate={navigate} onShowToast={showToast} />;
      case '/learn/coaches/partners':
        return <PartnerSelectionPage onNavigate={navigate} onShowToast={showToast} />;
      case '/learn/coaches/partners/call':
        return <PartnerCallPage search={currentSearch} onNavigate={navigate} onShowToast={showToast} />;
      case '/learn/bangla-guide':
        return <BanglaIELTSGuide onNavigateToModule={(m) => navigate(m)} onShowToast={showToast} />;
      case '/learn/beginner-101':
        return <Beginner101 onNavigate={(m) => navigate(m)} />;
      case '/learn/slide-guide':
        return <SlideGuide onNavigate={(m) => navigate(m)} />;
      case '/learn/task1-visualizer':
        return <Task1Visualizer onShowToast={showToast} />;
      case '/learn/argument-matrix':
        return <ArgumentMatrix onTransferToMock={() => navigate('/practice/writing')} onShowToast={showToast} />;

      // Progress & Subpages
      case '/progress':
        return (
          <ProgressPage
            onNavigate={navigate}
            onShowToast={showToast}
            onOpenBandModal={() => setIsBandModalOpen(true)}
            onOpenVault={() => setIsVaultOpen(true)}
            user={user}
            mistakeCount={mistakeCount}
            initialTab="readiness"
          />
        );
      case '/progress/badges':
        return (
          <ProgressPage
            onNavigate={navigate}
            onShowToast={showToast}
            onOpenBandModal={() => setIsBandModalOpen(true)}
            onOpenVault={() => setIsVaultOpen(true)}
            user={user}
            mistakeCount={mistakeCount}
            initialTab="badges"
          />
        );
      case '/progress/analytics':
        return <CandidateAnalyticsPage user={user} onNavigate={navigate} onShowToast={showToast} />;
      case '/progress/history':
        return <QuestionHistoryPage onBack={goBack} onNavigate={navigate} onShowToast={showToast} />;
      case '/progress/saved':
      case '/progress/mistakes':
        return <MistakeVault onShowToast={showToast} />;
      case '/progress/calendar':
        return <SprintCalendarPage onNavigate={navigate} onShowToast={showToast} examHistory={user?.progress?.examHistory} />;
      case '/progress/community':
        return <CommunityPage user={user} onNavigate={navigate} onShowToast={showToast} />;
      case '/progress/admin-analytics':
        return <AdminAnalyticsPage user={user} onNavigate={navigate} onShowToast={showToast} initialSection="telemetry" />;

      // Profile & Subpages
      case '/profile':
        return (
          <ProfilePage
            user={user}
            mistakeCount={mistakeCount}
            onOpenAuthModal={() => setIsAuthModalOpen(true)}
            onOpenBandModal={() => setIsBandModalOpen(true)}
            onOpenVault={() => setIsVaultOpen(true)}
            onNavigate={navigate}
            onShowToast={showToast}
            onLogout={handleSignOut}
          />
        );
      case '/profile/details':
        return (
          <ProfilePage
            subpage="details"
            user={user}
            mistakeCount={mistakeCount}
            onOpenAuthModal={() => setIsAuthModalOpen(true)}
            onOpenBandModal={() => setIsBandModalOpen(true)}
            onOpenVault={() => setIsVaultOpen(true)}
            onNavigate={navigate}
            onShowToast={showToast}
            onLogout={handleSignOut}
          />
        );
      case '/profile/settings':
        return (
          <ProfilePage
            subpage="settings"
            user={user}
            mistakeCount={mistakeCount}
            onOpenAuthModal={() => setIsAuthModalOpen(true)}
            onOpenBandModal={() => setIsBandModalOpen(true)}
            onOpenVault={() => setIsVaultOpen(true)}
            onNavigate={navigate}
            onShowToast={showToast}
            onLogout={handleSignOut}
          />
        );
      case '/profile/subscription':
        return (
          <ProfilePage
            subpage="subscription"
            user={user}
            mistakeCount={mistakeCount}
            onOpenAuthModal={() => setIsAuthModalOpen(true)}
            onOpenBandModal={() => setIsBandModalOpen(true)}
            onOpenVault={() => setIsVaultOpen(true)}
            onNavigate={navigate}
            onShowToast={showToast}
            onLogout={handleSignOut}
          />
        );
      // Public pages via SPA navigation: real pages, not the 404.
      case '/support':
        return <SupportPage />;
      case '/privacy':
        return <LegalPage tab="privacy" />;
      case '/terms':
        return <LegalPage tab="terms" />;

      default:
        return (
          <NotFoundPage
            onNavigateHome={() => navigate('/')}
            onGoBack={goBack}
            currentPath={currentPath}
          />
        );
    }
  };

  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[9999] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#0F4C45] focus:text-white focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>
      <div
        data-fullscreen-section={isFullScreenSection ? 'true' : 'false'}
        className={`${
          isFullScreenSection ? fullScreenLayout.sectionClassName : 'min-h-dvh'
        } bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] flex flex-col md:flex-row font-sans selection:bg-[#0F4C45] selection:text-white transition-colors`}
      >
      {/* 1. Desktop Sidebar (Hub pages only; dedicated sections open full-screen) */}
      {!isFullScreenSection && isDesktopViewport && (
        <Suspense fallback={null}>
          <DesktopSidebar
            activeHub={hub}
            currentPath={currentPath}
            onNavigate={navigate}
            onSignOut={handleSignOut}
          />
        </Suspense>
      )}

      {/* Slide-Over Navigation Drawer (chunk loads on first open) */}
      {drawerEverOpened && (
        <Suspense fallback={null}>
          <MobileSidebarDrawer
            isOpen={isMobileMenuOpen}
            onClose={() => setIsMobileMenuOpen(false)}
            currentPage={currentPath}
            onNavigate={navigate}
            onOpenBandModal={() => setIsBandModalOpen(true)}
            user={user}
            examMode={examMode}
            onExamModeChange={setExamMode}
            onSignOut={handleSignOut}
          />
        </Suspense>
      )}

      {/* Main Viewport Workspace (full-screen edge-to-edge on dedicated sections) */}
      <div
        className={
          isFullScreenSection
            ? fullScreenLayout.workspaceClassName
            : 'flex-1 flex flex-col min-w-0 min-h-dvh md:pl-64 lg:pl-72 pb-[calc(13.75rem+env(safe-area-inset-bottom,0px))] md:pb-[calc(11rem+env(safe-area-inset-bottom,0px))]'
        }
      >
        {/* App Header (hidden in CD exam: room has its own header) */}
        {!hideExamChrome && (
        <AppHeader
          currentPage={currentPath}
          onNavigate={navigate}
          onBack={goBack}
          canGoBack={canGoBack}
          isFullScreenSection={isFullScreenSection}
          onOpenSearch={() => setIsSearchOpen(true)}
          onOpenProfile={() => navigate('/profile')}
          onSignOut={handleSignOut}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          user={user}
          examMode={examMode}
          onExamModeChange={setExamMode}
        />
        )}

        {/* Full-Width Content Container */}
        <main
          id="main-content"
          tabIndex={-1}
          ref={fullScreenScrollRef}
          className={
            isFullScreenSection
              ? `${fullScreenLayout.scrollClassName} px-4 sm:px-6 lg:px-8 py-5 sm:py-6`
              : `flex-1 w-full min-w-0 px-3 min-[413px]:px-4 sm:px-6 lg:pl-8 pt-4 sm:pt-6 ${
                  // Reserve the Barnaby dock gutter on desktop so cards/
                  // CTAs never sit under the floating character; exam and
                  // listening routes hide him and keep full width.
                  hideFloatingBarnaby ? 'lg:pr-8' : 'lg:pr-32'
                }`
          }
        >
          {/* Lazy-Loaded Route Content with crisp editorial transition */}
          <ErrorBoundary key={`${currentPath}:${user?.id || 'guest'}`} label={routeInfo ? `${routeInfo.title} page` : 'page'}>
            <Suspense fallback={<PageLoader label={routeInfo ? `Loading ${routeInfo.title}…` : 'Loading…'} />}>
              {/* Fade-slide route entrance (Part C), CSS-only and keyed
                  by route. It starts at opacity 0.35, never 0: a route
                  must not depend on an animation progressing to become
                  visible (Speaking rendered blank after 404 → Home when
                  the old fade never progressed). prefers-reduced-motion
                  disables it in index.css; strict CD exam routes get no
                  entrance at all plus the bs-exam-quiet scope (premium
                  effects layer) so a timed room has zero distraction;
                  the skeleton loader covers
                  lazy chunks with matching card geometry. */}
              <div
                key={`${currentPath}:${user?.id || 'guest'}`}
                className={routeTransitionClass(hideExamChrome)}
              >
                <AppEffects disabled={hideExamChrome} routeKey={currentPath} />
                {renderActiveRoute()}
              </div>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {/* 2. Mobile Bottom Navigation (Hubs only; dedicated sections open full-screen) */}
      {!isFullScreenSection && (
        <BottomNav
          activeHub={hub}
          onNavigate={navigate}
          mistakeCount={mistakeCount}
        />
      )}

      {/* Conditionally Mounted & Lazy-Loaded Modals */}
      {isSearchOpen && (
        <Suspense fallback={<ModalLoadingFallback label="Loading search…" />}>
          <GlobalSearchModal
            isOpen={isSearchOpen}
            onClose={() => setIsSearchOpen(false)}
            onNavigate={navigate}
          />
        </Suspense>
      )}

      {isVaultOpen && (
        <Suspense fallback={<ModalLoadingFallback label="Loading Mistake Vault…" />}>
          <MistakeVault
            isModal
            isOpen={isVaultOpen}
            onClose={() => setIsVaultOpen(false)}
            onShowToast={showToast}
          />
        </Suspense>
      )}

      {isBandModalOpen && (
        <Suspense fallback={<ModalLoadingFallback label="Loading band calculator…" />}>
          <BandCalculatorModal
            isOpen={isBandModalOpen}
            onClose={() => setIsBandModalOpen(false)}
          />
        </Suspense>
      )}

      {isAuthModalOpen && (
        <Suspense fallback={<ModalLoadingFallback label="Loading sign-in…" />}>
          <AuthModal
            isOpen={isAuthModalOpen}
            onClose={() => setIsAuthModalOpen(false)}
            onShowToast={showToast}
          />
        </Suspense>
      )}


      {isLegalOpen && (
        <Suspense fallback={<ModalLoadingFallback label="Loading legal information…" />}>
          <TermsAndPrivacyModal
            isOpen={isLegalOpen}
            onClose={() => setIsLegalOpen(false)}
            initialTab={legalTab}
          />
        </Suspense>
      )}

      {isContactOpen && (
        <Suspense fallback={<ModalLoadingFallback label="Loading support…" />}>
          <ContactSupportModal
            isOpen={isContactOpen}
            onClose={() => setIsContactOpen(false)}
            onShowToast={showToast}
          />
        </Suspense>
      )}


      {isOnboardingOpen && (
        <Suspense fallback={<ModalLoadingFallback label="Loading onboarding…" />}>
          <OnboardingDiagnosticFunnel
            isOpen={isOnboardingOpen}
            onClose={() => setIsOnboardingOpen(false)}
            onCompleted={(profile) => {
              setUser(profile);
              setIsOnboardingOpen(false);
              showToast('Onboarding complete! Target calibration updated.');
            }}
            onOpenAuthModal={() => setIsAuthModalOpen(true)}
          />
        </Suspense>
      )}

      {isHardwareCheckOpen && (
        <Suspense fallback={<ModalLoadingFallback label="Loading hardware check…" />}>
          <PreExamHardwareCheck
            isOpen={isHardwareCheckOpen}
            onClose={() => setIsHardwareCheckOpen(false)}
            onProceedToExam={() => {
              setIsHardwareCheckOpen(false);
              const launchPayload = {
                module: preflightModule,
                setId: preflightSetId
              };
              try {
                sessionStorage.setItem('bandsprint_pending_cd_launch', JSON.stringify(launchPayload));
              } catch (err) {
                console.warn('[App] Failed saving pending preflight payload:', err);
              }
              if (currentPath !== '/practice/mock-tests') {
                navigate('/practice/mock-tests');
              }
              window.dispatchEvent(new CustomEvent('launch_cdielts_exam_room', { detail: launchPayload }));
            }}
            moduleType={preflightModule}
          />
        </Suspense>
      )}

      {isReauthOpen && (
        <Suspense fallback={<ModalLoadingFallback label="Loading sign-in…" />}>
          <SessionReauthModal email={user?.email || getCurrentUser()?.email || ''} name={user?.name || getCurrentUser()?.name} onClose={() => setIsReauthOpen(false)} onShowToast={showToast} />
        </Suspense>
      )}

      {/* Toast Notification Container */}
      <AnimatePresence>
        {toastMessage && !hideExamChrome && (
          <motion.div
            key={toastMessage}
            initial={{ opacity: 0.9, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.7 }}
            role="status"
            aria-live="polite"
            aria-atomic="true"
            data-testid="app-toast" className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:bottom-6 left-4 md:left-[17rem] lg:left-[19rem] right-auto z-50 w-[min(24rem,calc(100vw-7.5rem))] bg-[#0B3833] text-white border-2 border-[#F4A62A] px-4 py-3 rounded-xl shadow-2xl flex items-center gap-2.5 text-[13px] leading-snug font-bold select-none"
          >
            <AnimatedToastCheck className="w-5 h-5 shrink-0" />
            <span>{toastMessage}</span>
            {toastAction === 'reauth' && (
              <button type="button" onClick={() => { setToastMessage(null); setToastAction(null); setIsReauthOpen(true); }} className="shrink-0 rounded-lg bg-[#F4A62A] px-3 py-2 font-black text-[#0E1F1E] cursor-pointer">
                Confirm now
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Offline / Reconnected Study Pack Indicator */}
      <OfflineStatusIndicator />
      </div>

      {/* Root-Level Recurring Daily BandSprint Browser Notification Scheduler */}
      {isLoggedIn && (
        <Suspense fallback={null}>
          <DailyReminderManager
            currentPath={currentPath}
            user={user}
            onNavigate={navigate}
            onShowToast={showToast}
          />
        </Suspense>
      )}

      {/* Floating Barnaby: not even mounted (no chunk, hooks or listeners)
          on CD exam routes, while an exam overlay is active, or on any
          listening route — a timed room and the listening player/
          captions/answers get no companion covering them. */}
      {!hideFloatingBarnaby && barnabyReady && (
      <Suspense fallback={null}>
        <FloatingBarnaby
          currentPath={currentPath}
          user={user}
          examMode={examMode}
          onNavigate={navigate}
          isLoading={isDashboardLoading}
        />
      </Suspense>
      )}
    </>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <ErrorBoundary label="BandSprint">
          <AppContent />
        </ErrorBoundary>
      </ThemeProvider>
    </MotionConfig>
  );
}
