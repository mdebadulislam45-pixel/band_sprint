import { useState, useEffect, useCallback } from 'react';
import { plannerStateFromSearch, plannerStateToSearch } from './plannerState';

export type MainDestination = 'home' | 'practice' | 'learn' | 'progress' | 'profile';

export interface RouteInfo {
  path: string;
  hub: MainDestination;
  subpage?: string;
  title: string;
  isHub: boolean;
  /** Extra global-search terms (synonyms the title/path do not carry). */
  keywords?: string;
}

const ROUTE_MAP: Record<string, RouteInfo> = {
  '/': { path: '/', hub: 'home', title: 'Home', isHub: true },
  '/home': { path: '/home', hub: 'home', title: 'Home', isHub: true },

  // Practice & Subpages
  '/practice': { path: '/practice', hub: 'practice', title: 'Practice', isHub: true },
  '/practice/listening': { path: '/practice/listening', hub: 'practice', subpage: 'listening', title: 'Listening', isHub: false },
  '/practice/listening/exam': { path: '/practice/listening/exam', hub: 'practice', subpage: 'listening-exam', title: 'Listening · CD Exam Mock Test', isHub: false, keywords: 'exam room cd exam computer delivered timed mock test listening exam' },
  '/practice/listening/practice': { path: '/practice/listening/practice', hub: 'practice', subpage: 'listening-practice', title: 'Listening · Practice', isHub: false },
  '/practice/reading': { path: '/practice/reading', hub: 'practice', subpage: 'reading', title: 'Reading', isHub: false },
  '/practice/reading/exam': { path: '/practice/reading/exam', hub: 'practice', subpage: 'reading-exam', title: 'Reading · CD Exam Mock Test', isHub: false, keywords: 'exam room cd exam computer delivered timed mock test reading exam' },
  '/practice/reading/practice': { path: '/practice/reading/practice', hub: 'practice', subpage: 'reading-practice', title: 'Reading · Practice', isHub: false },
  '/practice/writing': { path: '/practice/writing', hub: 'practice', subpage: 'writing', title: 'Writing', isHub: false },
  '/practice/writing/exam': { path: '/practice/writing/exam', hub: 'practice', subpage: 'writing-exam', title: 'Writing · CD Exam Mock Test', isHub: false, keywords: 'exam room cd exam computer delivered timed mock test writing exam' },
  '/practice/writing/practice': { path: '/practice/writing/practice', hub: 'practice', subpage: 'writing-practice', title: 'Writing · Practice', isHub: false },
  '/practice/speaking': { path: '/practice/speaking', hub: 'practice', subpage: 'speaking', title: 'Speaking', isHub: false },
  '/practice/speaking/exam': { path: '/practice/speaking/exam', hub: 'practice', subpage: 'speaking-exam', title: 'Speaking · CD Exam Mock Test', isHub: false, keywords: 'exam room cd exam computer delivered timed mock test speaking exam' },
  '/practice/speaking/practice': { path: '/practice/speaking/practice', hub: 'practice', subpage: 'speaking-practice', title: 'Speaking · Practice', isHub: false },
  '/practice/mock-tests': { path: '/practice/mock-tests', hub: 'practice', subpage: 'mock-tests', title: 'Full Mock Tests', isHub: false, keywords: 'exam room cd exam computer delivered full mock test timed simulator' },
  '/practice/question-bank': { path: '/practice/question-bank', hub: 'practice', subpage: 'question-bank', title: 'Question Bank', isHub: false },
  '/practice/sprint': { path: '/practice/sprint', hub: 'practice', subpage: 'sprint', title: 'Daily Sprint', isHub: false },
  '/practice/speed-reading': { path: '/practice/speed-reading', hub: 'practice', subpage: 'speed-reading', title: 'Speed Reading', isHub: false },
  '/practice/ai-tools': { path: '/practice/ai-tools', hub: 'practice', subpage: 'ai-tools', title: 'AI Coach', isHub: false, keywords: 'barnaby tutor ask mentor ai coach help' },

  // Learn & Subpages
  '/learn': { path: '/learn', hub: 'learn', title: 'Learn', isHub: true },
  '/learn/daily-sprint': { path: '/learn/daily-sprint', hub: 'learn', subpage: 'daily-sprint', title: 'Daily Sprint', isHub: false },
  '/learn/vocabulary': { path: '/learn/vocabulary', hub: 'learn', subpage: 'vocabulary', title: 'Vocabulary', isHub: false },
  '/learn/phrases': { path: '/learn/phrases', hub: 'learn', subpage: 'phrases', title: 'Useful phrase packs', isHub: false },
  '/learn/idioms': { path: '/learn/idioms', hub: 'learn', subpage: 'idioms', title: 'Idioms', isHub: false },
  '/learn/synonyms': { path: '/learn/synonyms', hub: 'learn', subpage: 'synonyms', title: 'Synonyms & Paraphrase', isHub: false, keywords: 'synonym paraphrase thesaurus cambridge-style word alternatives' },
  '/learn/sentence-structures': { path: '/learn/sentence-structures', hub: 'learn', subpage: 'sentence-structures', title: 'Sentence Structures', isHub: false, keywords: 'sentence structure grammar complex conditional passive cleft inversion punctuation capital full stop typing' },
  '/learn/collocations': { path: '/learn/collocations', hub: 'learn', subpage: 'collocations', title: 'Academic Collocations', isHub: false },
  '/learn/grammar': { path: '/learn/grammar', hub: 'learn', subpage: 'grammar', title: 'Grammar', isHub: false },
  '/learn/spelling': { path: '/learn/spelling', hub: 'learn', subpage: 'spelling', title: 'Spelling', isHub: false },
  '/learn/shadowing': { path: '/learn/shadowing', hub: 'learn', subpage: 'shadowing', title: 'Shadowing & Pronunciation', isHub: false, keywords: 'voice studio accent pronunciation speak aloud' },
  '/learn/model-answers': { path: '/learn/model-answers', hub: 'learn', subpage: 'model-answers', title: 'Band 9 Model Answers', isHub: false },
  '/learn/band-descriptors': { path: '/learn/band-descriptors', hub: 'learn', subpage: 'band-descriptors', title: 'Band Descriptors', isHub: false },
  '/learn/diagnostic': { path: '/learn/diagnostic', hub: 'learn', subpage: 'diagnostic', title: 'Diagnostic (~10 min est.)', isHub: false },
  '/learn/study-plan': { path: '/learn/study-plan', hub: 'learn', subpage: 'study-plan', title: '30-Day Study Plan', isHub: false },
  '/learn/coaches': { path: '/learn/coaches', hub: 'learn', subpage: 'coaches', title: 'Coaches & Trainers', isHub: false, keywords: 'partner voice speaking partner accent trainer' },
  '/learn/coaches/partners': { path: '/learn/coaches/partners', hub: 'learn', subpage: 'speaking-partners', title: 'Choose Your Speaking Partner', isHub: false, keywords: 'partner voice accent speaking partner call conversation' },
  '/learn/coaches/partners/call': { path: '/learn/coaches/partners/call', hub: 'learn', subpage: 'partner-call', title: 'Speaking Partner Call', isHub: false },
  '/learn/bangla-guide': { path: '/learn/bangla-guide', hub: 'learn', subpage: 'bangla-guide', title: 'Bangla IELTS Guide', isHub: false },
  '/learn/beginner-101': { path: '/learn/beginner-101', hub: 'learn', subpage: 'beginner-101', title: 'Beginner 101', isHub: false },
  '/learn/slide-guide': { path: '/learn/slide-guide', hub: 'learn', subpage: 'slide-guide', title: 'Visual Slide Guide', isHub: false },
  '/learn/task1-visualizer': { path: '/learn/task1-visualizer', hub: 'learn', subpage: 'task1-visualizer', title: 'Task 1 Visualizer', isHub: false },
  '/learn/argument-matrix': { path: '/learn/argument-matrix', hub: 'learn', subpage: 'argument-matrix', title: 'Task 2 Argument Matrix', isHub: false },

  // Progress & Subpages
  '/progress': { path: '/progress', hub: 'progress', title: 'Progress', isHub: true },
  '/progress/analytics': { path: '/progress/analytics', hub: 'progress', subpage: 'analytics', title: 'Candidate Analytics', isHub: false },
  '/progress/history': { path: '/progress/history', hub: 'progress', subpage: 'history', title: 'Practice History', isHub: false },
  '/progress/saved': { path: '/progress/saved', hub: 'progress', subpage: 'saved', title: 'Mistake Vault', isHub: false },
  '/progress/mistakes': { path: '/progress/mistakes', hub: 'progress', subpage: 'saved', title: 'Mistake Vault', isHub: false },
  '/progress/calendar': { path: '/progress/calendar', hub: 'progress', subpage: 'calendar', title: 'Sprint Calendar', isHub: false },
  '/progress/badges': { path: '/progress/badges', hub: 'progress', subpage: 'badges', title: 'Badges & Rewards', isHub: false, keywords: 'barnaby badges rewards achievements' },
  '/progress/community': { path: '/progress/community', hub: 'progress', subpage: 'community', title: 'Report, Friends & Sharing', isHub: false },
  '/progress/admin-analytics': { path: '/progress/admin-analytics', hub: 'progress', subpage: 'admin-analytics', title: 'Operational Analytics', isHub: false },

  // Profile & Subpages
  '/profile': { path: '/profile', hub: 'profile', title: 'Profile', isHub: true, keywords: 'voice studio accent settings account profile install app barnaby' },
  '/profile/details': { path: '/profile/details', hub: 'profile', subpage: 'details', title: 'Candidate Profile', isHub: false },
  '/profile/settings': { path: '/profile/settings', hub: 'profile', subpage: 'settings', title: 'App Settings', isHub: false, keywords: 'voice studio accent settings examiner voice barnaby voice barnaby reminders notifications partner voice install app pwa offline download home screen dark mode theme preferences' },
  '/profile/subscription': { path: '/profile/subscription', hub: 'profile', subpage: 'subscription', title: 'Free Access', isHub: false },
  // Help & Support has ONE canonical route: /support (public, below).
  // /profile/help is an alias that resolves to it — two help pages
  // with different content confused students and privacy routes.

  // Public legal pages (rendered pre-auth in main.tsx; no login)
  '/privacy': { path: '/privacy', hub: 'home', subpage: 'privacy', title: 'Privacy Policy', isHub: false },
  '/terms': { path: '/terms', hub: 'home', subpage: 'terms', title: 'Terms of Service', isHub: false },
  // Public support page (rendered signed-out in App; no login)
  '/support': { path: '/support', hub: 'home', subpage: 'support', title: 'Help & Support', isHub: false, keywords: 'support help contact' }
};

// Legacy page key map for backwards compatibility with onNavigate('listening') style calls
const LEGACY_PAGE_KEY_MAP: Record<string, string> = {
  'home': '/',
  'practice': '/practice',
  'listening': '/practice/listening',
  'listening-exam': '/practice/listening/exam',
  'listening-practice': '/practice/listening/practice',
  'reading': '/practice/reading',
  'reading-exam': '/practice/reading/exam',
  'reading-practice': '/practice/reading/practice',
  'speedreading': '/practice/speed-reading',
  'speed-reading': '/practice/speed-reading',
  'writing': '/practice/writing',
  'writing-exam': '/practice/writing/exam',
  'writing-practice': '/practice/writing/practice',
  'scratchpad': '/practice/writing',
  'speaking': '/practice/speaking',
  'speaking-exam': '/practice/speaking/exam',
  'speaking-practice': '/practice/speaking/practice',
  'examiner': '/practice/speaking',
  'mock-tests': '/practice/mock-tests',
  'mock-exam': '/practice/mock-tests',
  'mocktest': '/practice/mock-tests',
  'livemock': '/practice/mock-tests',
  'cdielts': '/practice/mock-tests',
  'question-bank': '/practice/question-bank',
  'sprint': '/practice/sprint',
  'aitools': '/practice/ai-tools',
  'learn': '/learn',
  'daily-sprint': '/learn/daily-sprint',
  'pomodoro': '/learn/daily-sprint',
  'mastery-exam': '/learn/daily-sprint',
  'vocab': '/learn/vocabulary',
  'vocabulary': '/learn/vocabulary',
  'vocabflashcards': '/learn/vocabulary',
  'phrases': '/learn/phrases',
  'idioms': '/learn/idioms',
  'synonyms': '/learn/synonyms',
  'synonym': '/learn/synonyms',
  'paraphrase': '/learn/synonyms',
  'sentence-structures': '/learn/sentence-structures',
  'sentence-structure': '/learn/sentence-structures',
  'sentences': '/learn/sentence-structures',
  'c1idioms': '/learn/idioms',
  'collocations': '/learn/collocations',
  'grammar': '/learn/grammar',
  'spelling': '/learn/spelling',
  'shadowing': '/learn/shadowing',
  'speakingvault': '/learn/shadowing',
  'model-answers': '/learn/model-answers',
  'modelanswers': '/learn/model-answers',
  'band-descriptors': '/learn/band-descriptors',
  'banddescriptors': '/learn/band-descriptors',
  'bandcalculator': '/progress',
  'diagnostic': '/learn/diagnostic',
  'study-plan': '/learn/study-plan',
  'coaches': '/learn/coaches',
  'trainers': '/learn/coaches',
  'partners': '/learn/coaches/partners',
  'speaking-partners': '/learn/coaches/partners',
  'partner-call': '/learn/coaches/partners/call',
  'studyplan': '/learn/study-plan',
  'bangla-guide': '/learn/bangla-guide',
  'beginner-101': '/learn/beginner-101',
  'slide-guide': '/learn/slide-guide',
  'slides': '/learn/slide-guide',
  'task1-visualizer': '/learn/task1-visualizer',
  'task1': '/learn/task1-visualizer',
  'argument-matrix': '/learn/argument-matrix',
  'arguments': '/learn/argument-matrix',
  'progress': '/progress',
  'analytics': '/progress/analytics',
  'history': '/progress/history',
  'saved': '/progress/saved',
  'mistakes': '/progress/mistakes',
  'vault': '/progress/mistakes',
  'calendar': '/progress/calendar',
  'badges': '/progress/badges',
  'community': '/progress/community',
  'leaderboard': '/progress/community',
  'friends': '/progress/community',
  'admin-analytics': '/progress/admin-analytics',
  'profile': '/profile',
  'details': '/profile/details',
  'settings': '/profile/settings',
  'subscription': '/profile/subscription',
  'help': '/support',
  'privacy': '/privacy',
  'terms': '/terms',
  'support': '/support'
};

const ROUTE_PATH_ALIASES: Record<string, string> = {
  // Dead sitemap/shared URL (audit 6.4): the live route is
  // /practice/mock-tests; /practice/mock-exam must resolve there,
  // never 404. Canonical stays mock-tests (sitemap/SEO unchanged).
  '/practice/mock-exam': '/practice/mock-tests',
  '/practice/mock-exams': '/practice/mock-tests',
  '/learn/speed-reading': '/practice/speed-reading',
  '/learn/voice-studio': '/learn/shadowing',
  '/learn/vocab': '/learn/vocabulary',
  '/learn/vault': '/progress/mistakes',
  '/daily-sprint': '/learn/daily-sprint',
  // Short public aliases people actually type/share.
  '/help': '/support',
  '/profile/help': '/support',
  '/vocabulary': '/learn/vocabulary',
  '/vocab': '/learn/vocabulary'
};

/** Every real route, for global search coverage and route titles. */
export const ALL_ROUTES: RouteInfo[] = Object.values(ROUTE_MAP).filter(
  (r, i, all) => all.findIndex((x) => x.path === r.path) === i
);

/**
 * Routes global search may offer a student. Excluded, because each is
 * a dead end from search even though the route itself is real:
 * - '/' duplicates '/home'; '/progress/saved' duplicates
 *   '/progress/mistakes'; '/practice/sprint' duplicates
 *   '/learn/daily-sprint' (same page, two identical results).
 * - '/learn/coaches/partners/call' needs a chosen partner; offered
 *   bare it silently defaults to the first partner instead of the
 *   selection page the student was looking for.
 * - '/progress/admin-analytics' is administrator-only; every student
 *   who tapped it landed on an "Access denied" wall.
 */
const SEARCH_EXCLUDED_PATHS = new Set([
  '/',
  '/practice/sprint',
  '/progress/saved',
  '/learn/coaches/partners/call',
  '/progress/admin-analytics'
]);
export const SEARCHABLE_ROUTES: RouteInfo[] = ALL_ROUTES.filter(
  (r) => !SEARCH_EXCLUDED_PATHS.has(r.path)
);

export function isKnownRoute(raw: string): boolean {
  return Boolean(ROUTE_MAP[normalizeRoutePath(raw)]);
}

/** Document title for a path: page title first, brand last; real 404s say so. */
export function routeDocumentTitle(raw: string, search?: string | null): string {
  const path = normalizeRoutePath(raw);
  if (path === '/login' || path === '/signin' || path === '/signup' || path === '/register') {
    // After mount the tab names where sign-in will restore the student
    // to, not just "Sign in" — the ?next= destination is validated, so
    // a tampered value can never put arbitrary text in the title.
    const next = nextDestinationFromSearch(search ?? (raw.includes('?') ? raw.slice(raw.indexOf('?')) : null));
    const verb = path === '/signup' || path === '/register' ? 'Create your free account' : 'Sign in';
    return next ? `${verb} to continue to ${destinationTitle(next)} · BandSprint` : `${verb} · BandSprint`;
  }
  const info = ROUTE_MAP[path];
  if (!info) return 'Page not found (404) · BandSprint';
  return info.path === '/' || info.path === '/home'
    ? 'BandSprint — AI IELTS Preparation'
    : `${info.title} · BandSprint`;
}

/**
 * Where a signed-out deep link should land after sign-in: the requested
 * known route itself, never silently Home; unknown/auth paths go Home.
 */
/**
 * Only whitelisted query params survive navigation: the chosen-paper
 * deep link (?set=practice-17), a shared summary (?share=…), a referral
 * code (?ref=BS-XXXXXX) and a page tab (?tab=review). Everything else
 * (auth tokens, tracking, …) is dropped, so preserving these can never
 * plant a session or leak state. Values must be slugs (share codes are
 * the base64url summary encoding, hence the longer cap); anything else
 * is ignored, not propagated.
 */
export function setIdFromSearch(search: string | null | undefined): string | undefined {
  if (!search) return undefined;
  try {
    const query = search.includes('?')
      ? search.split('?').slice(1).join('?')
      : search;
    const raw = new URLSearchParams(query).get('set');
    const setId = String(raw || '').trim();
    return /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(setId) ? setId : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Partner-call deep link (?partner=william&mode=free&difficulty=standard):
 * same whitelist discipline as ?set= — short slugs / known enum values
 * only, everything else dropped. Selection page and call page are
 * separate routes; the chosen partner travels in the query so reload,
 * back/forward and post-sign-in all land on the same partner.
 */
/**
 * The same route carrying a different chosen paper: switching sets
 * inside a practice room must move ?set= with the content (audit 6.6:
 * content changed while the URL still said ?set=practice-16, so a
 * reload/share reopened the wrong paper). Only whitelisted params
 * survive, exactly as in navigation.
 */
export function urlWithSetId(
  pathname: string,
  search: string | null | undefined,
  setId: string
): string {
  const kept = new URLSearchParams();
  if (/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(setId)) kept.set('set', setId);
  for (const [name, value] of Object.entries(whitelistedParamsFromSearch(search))) {
    kept.set(name, value);
  }
  const qs = kept.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

/**
 * Sync ?set= to the set now on screen WITHOUT a router navigation:
 * replaceState only, so the room does not remount (answers/audio/
 * elapsed stay put) while reload, share and back/forward all reopen
 * the paper the student is actually looking at.
 */
export function replaceSetIdInUrl(setId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const next = urlWithSetId(window.location.pathname, window.location.search, setId);
    const current = window.location.pathname + window.location.search;
    if (next !== current) window.history.replaceState(window.history.state, '', next);
  } catch { /* URL sync is best-effort; the room itself already switched */ }
}

export function partnerCallParamsFromSearch(
  search: string | null | undefined
): { partner?: string; mode?: string; difficulty?: string } {
  if (!search) return {};
  try {
    const query = search.includes('?') ? search.split('?').slice(1).join('?') : search;
    const params = new URLSearchParams(query);
    const slug = (v: string | null) => {
      const s = String(v || '').trim();
      return /^[a-z][a-z0-9_-]{0,31}$/.test(s) ? s : undefined;
    };
    const mode = slug(params.get('mode'));
    const difficulty = slug(params.get('difficulty'));
    return {
      partner: slug(params.get('partner')),
      mode: mode && ['free', 'part1', 'part2', 'part3'].includes(mode) ? mode : undefined,
      difficulty: difficulty && ['gentle', 'standard', 'challenge'].includes(difficulty) ? difficulty : undefined,
    };
  } catch {
    return {};
  }
}

const WHITELISTED_SLUG_PARAMS: Record<string, RegExp> = {
  share: /^[A-Za-z0-9][A-Za-z0-9_-]{0,3999}$/,
  ref: /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/,
  tab: /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
};

export function whitelistedParamsFromSearch(
  search: string | null | undefined
): Record<string, string> {
  if (!search) return {};
  try {
    const query = search.includes('?') ? search.split('?').slice(1).join('?') : search;
    const params = new URLSearchParams(query);
    const kept: Record<string, string> = {};
    for (const [name, pattern] of Object.entries(WHITELISTED_SLUG_PARAMS)) {
      const value = String(params.get(name) || '').trim();
      if (pattern.test(value)) kept[name] = value;
    }
    return kept;
  } catch {
    return {};
  }
}

function withSetParam(path: string, rawTarget: string): string {
  const kept = new URLSearchParams();
  const setId = setIdFromSearch(rawTarget);
  if (setId) kept.set('set', setId);
  for (const [name, value] of Object.entries(whitelistedParamsFromSearch(rawTarget))) {
    kept.set(name, value);
  }
  if (path === '/learn/coaches/partners/call') {
    const { partner, mode, difficulty } = partnerCallParamsFromSearch(rawTarget);
    if (partner) kept.set('partner', partner);
    if (mode) kept.set('mode', mode);
    if (difficulty) kept.set('difficulty', difficulty);
  }
  const qs = kept.toString();
  return qs ? `${path}?${qs}` : path;
}

export function postAuthDestination(raw: string | null | undefined): string {
  if (!raw) return '/';
  const path = normalizeRoutePath(raw);
  if (['/login', '/signin', '/signup', '/register'].includes(path)) return '/';
  // Keep whitelisted params (?set=/?share=/?ref=/?tab=) so a signed-out
  // deep link still opens THAT paper/share/tab after sign-in.
  return ROUTE_MAP[path] ? withSetParam(path, raw) : '/';
}

/**
 * RequireAuth routing (Week 1 trust): signed-out students who open a
 * protected route are redirected to /login?next=<destination> with a
 * notice naming that destination, instead of seeing the landing page
 * silently rendered at the protected URL. Public routes (landing,
 * legal, support) and auth routes never redirect; unknown routes keep
 * their honest 404. The destination is always postAuthDestination
 * output, so ?next= can never become an open redirect.
 */
export const AUTH_ROUTE_PATHS = ['/login', '/signin', '/signup', '/register'] as const;
export const PUBLIC_ROUTE_PATHS = ['/', '/privacy', '/terms', '/support'] as const;

export function isPublicRoute(raw: string): boolean {
  const path = normalizeRoutePath(raw);
  return (PUBLIC_ROUTE_PATHS as readonly string[]).includes(path) ||
    (AUTH_ROUTE_PATHS as readonly string[]).includes(path);
}

export function isProtectedRoute(raw: string): boolean {
  const path = normalizeRoutePath(raw);
  return Boolean(ROUTE_MAP[path]) && !isPublicRoute(path);
}

/** Human title of a validated destination, for the sign-in notice. */
export function destinationTitle(raw: string | null | undefined): string {
  const destination = postAuthDestination(raw);
  const info = ROUTE_MAP[normalizeRoutePath(destination)];
  return info ? info.title : 'Home';
}

/** /login URL carrying the validated restore destination, if any. */
export function loginRedirectPath(rawDestination: string | null | undefined): string {
  const destination = postAuthDestination(rawDestination);
  return destination === '/'
    ? '/login'
    : `/login?next=${encodeURIComponent(destination)}`;
}

/** Validated ?next= destination from a search string, or null. */
export function nextDestinationFromSearch(search: string | null | undefined): string | null {
  if (!search) return null;
  try {
    const query = search.includes('?') ? search.split('?').slice(1).join('?') : search;
    const next = new URLSearchParams(query).get('next');
    if (!next) return null;
    const destination = postAuthDestination(next);
    return destination === '/' ? null : destination;
  } catch {
    return null;
  }
}

/**
 * Pending post-auth route persistence. Google OAuth (full-page redirect)
 * leaves the app entirely, so the in-memory pending route would be lost
 * and the student would land on Home instead of their deep link. The
 * validated destination is kept in sessionStorage before the redirect
 * and consumed once on boot; only postAuthDestination output is stored,
 * so a tampered value can never become an open redirect.
 */
export const PENDING_POST_AUTH_ROUTE_KEY = 'bandsprint_pending_post_auth_route';

export function persistPendingPostAuthRoute(raw: string | null | undefined): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const destination = raw ? postAuthDestination(raw) : '/';
    if (destination === '/') {
      sessionStorage.removeItem(PENDING_POST_AUTH_ROUTE_KEY);
    } else {
      sessionStorage.setItem(PENDING_POST_AUTH_ROUTE_KEY, destination);
    }
  } catch { /* storage unavailable: in-memory pending route still works */ }
}

export function consumePendingPostAuthRoute(): string | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const stored = sessionStorage.getItem(PENDING_POST_AUTH_ROUTE_KEY);
    if (stored) sessionStorage.removeItem(PENDING_POST_AUTH_ROUTE_KEY);
    if (!stored) return null;
    const destination = postAuthDestination(stored);
    return destination === '/' ? null : destination;
  } catch {
    return null;
  }
}

export function clearPendingPostAuthRoute(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(PENDING_POST_AUTH_ROUTE_KEY);
    }
  } catch { /* ignore */ }
}

export function normalizeRoutePath(raw: string): string {
  if (!raw) return '/';
  let withoutQueryOrHash = raw.split('?')[0].split('#')[0].trim();
  // Shared/typed links arrive percent-encoded, upper-cased and with
  // doubled slashes (//learn//vocabulary, /PRIVACY, /learn%2Fgrammar):
  // decode (never throw on a malformed escape), lowercase and collapse
  // slashes so they resolve to the real route instead of a false 404.
  try {
    withoutQueryOrHash = decodeURIComponent(withoutQueryOrHash);
  } catch { /* malformed % escape: keep the raw text, it will 404 honestly */ }
  const collapsed = withoutQueryOrHash.toLowerCase().replace(/\/{2,}/g, '/');
  if (!collapsed || collapsed === '/') return '/';
  const withLeadingSlash = collapsed.startsWith('/') ? collapsed : `/${collapsed}`;
  const cleaned = withLeadingSlash.replace(/\/+$/, '');
  return ROUTE_PATH_ALIASES[cleaned] || cleaned || '/';
}

/**
 * CD Exam Mock Test routes (strict, timed, no companion/help chrome).
 * Single source of truth: App shell (Barnaby + header chrome), the
 * Barnaby guard and bubble tips all gate on this — hand-rolled lists
 * in each place had already drifted (one omitted the Writing exam).
 * Note: /practice/mock-tests is the lobby/library, not an exam room;
 * the active full-mock overlay there signals via barnaby-float-hide.
 */
export function isCdExamPath(raw: string | null | undefined): boolean {
  const p = normalizeRoutePath(raw || '/');
  return (
    p.endsWith('/exam') ||
    p.includes('/exam/') ||
    p === '/practice/reading/exam' ||
    p === '/practice/listening/exam' ||
    p === '/practice/speaking/exam' ||
    p === '/practice/writing/exam'
  );
}

/**
 * Listening routes (lab, practice, exam): floating Barnaby is not
 * mounted here at all — he roamed over the audio player, captions and
 * answer inputs. The exam route was already chrome-free via
 * isCdExamPath; practice/lab now get the same clearance.
 */
export function isListeningPath(raw: string | null | undefined): boolean {
  const p = normalizeRoutePath(raw || '/');
  return p === '/practice/listening' || p.startsWith('/practice/listening/');
}

/**
 * Partner call route: floating Barnaby is not mounted here — his dock
 * (bottom-right, above the bottom nav) sat over the sticky call/composer
 * bar's right end on mobile, blocking Send/controls mid-conversation.
 * The selection page keeps him; only the live call clears the corner.
 */
export function isPartnerCallPath(raw: string | null | undefined): boolean {
  return normalizeRoutePath(raw || '/') === '/learn/coaches/partners/call';
}

export function resolvePath(target: string): string {
  if (!target) return '/';
  const trimmed = target.trim();
  if (trimmed.startsWith('/')) {
    const normalized = normalizeRoutePath(trimmed);
    if ((AUTH_ROUTE_PATHS as readonly string[]).includes(normalized)) {
      const next = nextDestinationFromSearch(trimmed);
      return next ? `${normalized}?next=${encodeURIComponent(next)}` : normalized;
    }
    if (normalized === '/') {
      // Edit-plan return: the exact planner choices ride the query.
      const planner = plannerStateFromSearch(trimmed);
      if (planner) return `/${plannerStateToSearch(planner)}`;
    }
    if (ROUTE_MAP[normalized]) return withSetParam(normalized, trimmed);
    const strippedKey = normalized.slice(1);
    if (LEGACY_PAGE_KEY_MAP[strippedKey]) {
      return withSetParam(LEGACY_PAGE_KEY_MAP[strippedKey], trimmed);
    }
    return normalized;
  }
  const legacy = LEGACY_PAGE_KEY_MAP[trimmed.split('?')[0].toLowerCase()];
  return legacy ? withSetParam(legacy, trimmed) : '/';
}

// ---------------------------------------------------------------------------
// Route prefetching (performance)
// ---------------------------------------------------------------------------

type RouteLoader = () => Promise<unknown>;

const ROUTE_PREFETCH_LOADERS: Record<string, RouteLoader> = {
  // Hubs (cheap shells; their heavy children stay on demand)
  '/practice': () => import('../components/pages/PracticePage'),
  '/learn': () => import('../components/pages/LearnPage'),
  '/progress': () => import('../components/pages/ProgressPage'),
  '/progress/badges': () => import('../components/pages/ProgressPage'),
  '/progress/community': () => import('../components/pages/CommunityPage'),
  '/profile': () => import('../components/pages/ProfilePage'),
  // Heaviest subpages: exam mode, AI tools (3D), labs, diagnostic + plan
  '/practice/mock-tests': () => import('../components/pages/MockTestPage'),
  '/practice/ai-tools': () => import('../components/pages/AIToolsPage'),
  '/practice/listening': () => import('../components/ListeningLab'),
  '/practice/listening/exam': () => import('../components/listening/ListeningExamMockMode'),
  '/practice/listening/practice': () => import('../components/listening/ListeningPracticeMode'),
  '/practice/reading': () => import('../components/ReadingLab'),
  '/practice/reading/exam': () => import('../components/reading/ReadingExamMockMode'),
  '/practice/reading/practice': () => import('../components/reading/ReadingPracticeMode'),
  '/practice/writing': () => import('../components/pages/WritingLabPage'),
  '/practice/writing/exam': () => import('../components/pages/WritingLabPage'),
  '/practice/writing/practice': () => import('../components/pages/WritingLabPage'),
  '/practice/speaking': () => import('../components/pages/SpeakingLabPage'),
  '/practice/speaking/exam': () => import('../components/speaking/SpeakingExamMockMode'),
  '/practice/speaking/practice': () => import('../components/speaking/SpeakingPracticeMode'),
  '/practice/question-bank': () => import('../components/pages/QuestionBankPage'),
  '/practice/sprint': () => import('../components/pages/DailySprintPage'),
  '/practice/speed-reading': () => import('../components/pages/SpeedReadingPage'),
  '/learn/daily-sprint': () => import('../components/pages/DailySprintPage'),
  '/learn/diagnostic': () => import('../components/pages/DiagnosticTestPage'),
  '/learn/study-plan': () => import('../components/pages/StudyPlanPage'),
  '/learn/coaches': () => import('../components/pages/CoachesPage'),
  '/learn/coaches/partners': () => import('../components/coaches/SpeakingPartnersPanel'),
  '/learn/coaches/partners/call': () => import('../components/coaches/SpeakingPartnersPanel'),
  '/learn/vocabulary': () => import('../components/VocabDeck'),
  '/learn/idioms': () => import('../components/pages/IdiomLabPage'),
  '/learn/synonyms': () => import('../components/pages/SynonymLabPage'),
  '/learn/sentence-structures': () => import('../components/pages/SentenceStructureLabPage')
};

const prefetchedRoutes = new Set<string>();

function prefetchAllowed(): boolean {
  if (typeof navigator === 'undefined') return true;
  const conn = (navigator as unknown as {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (!conn) return true;
  if (conn.saveData) return false;
  if (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g') return false;
  return true;
}

export function prefetchRoute(target: string): void {
  const path = normalizeRoutePath(resolvePath(target));
  const loader = ROUTE_PREFETCH_LOADERS[path];
  if (!loader || prefetchedRoutes.has(path)) return;
  if (!prefetchAllowed()) return;
  prefetchedRoutes.add(path);
  loader().catch(() => {
    prefetchedRoutes.delete(path);
  });
}

export function useAppRouter() {
  const [currentPath, setCurrentPath] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return normalizeRoutePath(window.location.pathname || '/');
    }
    return '/';
  });
  // Query string kept separate from currentPath (route matching stays
  // pathname-only) but reactive, so ?set= reaches the practice rooms
  // on navigate, reload and back/forward alike.
  const [currentSearch, setCurrentSearch] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.search || '' : ''
  );

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(normalizeRoutePath(window.location.pathname || '/'));
      setCurrentSearch(window.location.search || '');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback((target: string, replace = false) => {
    const resolved = resolvePath(target);
    const path = normalizeRoutePath(resolved);
    const search = resolved.includes('?') ? `?${resolved.split('?')[1]}` : '';
    // Legal pages live outside App/auth (main.tsx): a real load, not SPA state.
    if ((path === '/privacy' || path === '/terms') && typeof window !== 'undefined') {
      window.location.assign(path);
      return;
    }
    if (typeof window !== 'undefined') {
      if (replace) {
        window.history.replaceState({}, '', resolved);
      } else {
        window.history.pushState({}, '', resolved);
      }
      // Instant top on route change: smooth scroll fights the route
      // entrance and ignores reduced-motion. Focus main for keyboard/SR.
      window.scrollTo({ top: 0, behavior: 'auto' });
      requestAnimationFrame(() => {
        document.getElementById('main-content')?.focus({ preventScroll: true });
      });
    }
    setCurrentPath(path);
    setCurrentSearch(search);
  }, []);

  const goBack = useCallback(() => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back();
    } else {
      navigate('/');
    }
  }, [navigate]);

  const normalizedCurrent = normalizeRoutePath(currentPath);
  const routeInfo = ROUTE_MAP[normalizedCurrent];
  const isNotFound = !routeInfo && !['/', '/home'].includes(normalizedCurrent);
  const hub: MainDestination = routeInfo ? routeInfo.hub : 'home';

  return {
    currentPath: normalizedCurrent,
    currentSearch,
    routeInfo,
    hub,
    isNotFound,
    navigate,
    goBack
  };
}
