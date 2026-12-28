import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  destinationTitle,
  isProtectedRoute,
  isPublicRoute,
  loginRedirectPath,
  nextDestinationFromSearch,
  resolvePath,
  routeDocumentTitle
} from '../../router/useAppRouter.ts';
import {
  hydratePlannerState,
  loadPersistedPlannerState,
  normalizePlannerState,
  persistPlannerState,
  plannerStateFromSearch,
  plannerStateToSearch
} from '../../router/plannerState.ts';
import {
  ACADEMIC_COLLOCATION_COUNT,
  IDIOM_CEFR_RANGE_LABEL,
  IDIOM_LAB_COUNT,
  VOCAB_CEFR_RANGE_LABEL
} from '../../data/contentCounts.ts';
import { VOCAB_ITEM_COUNT, SPELLING_TRAP_COUNT } from '../../utils/contentCounts.ts';
import { ALL_COMBINED_VOCAB } from '../../components/VocabDeck.tsx';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

test('RequireAuth: protected routes redirect to /login?next=, public/auth/404 do not', () => {
  for (const p of ['/home', '/practice/listening', '/learn/vocabulary', '/profile/settings', '/progress']) {
    assert.equal(isProtectedRoute(p), true, p);
  }
  for (const p of ['/', '/privacy', '/terms', '/support', '/login', '/signup', '/no-such-page']) {
    assert.equal(isProtectedRoute(p), false, p);
  }
  assert.equal(isPublicRoute('/support'), true);
  assert.equal(
    loginRedirectPath('/practice/listening/practice?set=practice-17'),
    '/login?next=%2Fpractice%2Flistening%2Fpractice%3Fset%3Dpractice-17'
  );
  assert.equal(loginRedirectPath('/'), '/login');
  // Tampered next can never become an open redirect.
  assert.equal(nextDestinationFromSearch('?next=https://evil.example/phish'), null);
  assert.equal(nextDestinationFromSearch('?next=/login'), null);
  assert.equal(
    nextDestinationFromSearch('?next=%2Flearn%2Fvocabulary%3Ftab%3Dreview'),
    '/learn/vocabulary?tab=review'
  );
  // resolvePath preserves a validated next and drops a tampered one.
  assert.equal(resolvePath('/login?next=%2Fprofile%2Fhelp'), '/login?next=%2Fsupport', 'old help route canonicalises to /support');
  assert.equal(resolvePath('/login?next=https://evil.example'), '/login');
  assert.equal(destinationTitle('/learn/vocabulary'), 'Vocabulary');
});

test('sign-in title and notice name the restore destination after mount', () => {
  assert.equal(
    routeDocumentTitle('/login', '?next=%2Flearn%2Fvocabulary'),
    'Sign in to continue to Vocabulary · BandSprint'
  );
  assert.equal(routeDocumentTitle('/login'), 'Sign in · BandSprint');
  assert.equal(
    routeDocumentTitle('/signup', '?next=%2Fpractice%2Fmock-tests'),
    'Create your free account to continue to Full Mock Tests · BandSprint'
  );
  const app = read('src/App.tsx');
  assert.match(app, /isProtectedRoute\(currentPath\)/);
  assert.match(app, /navigate\(loginRedirectPath\(destination\), true\)/);
  assert.match(app, /destinationTitle=\{/);
  assert.match(app, /nextDestinationFromSearch\(currentSearch\) \|\| pendingPostAuthRoute/);
  const modal = read('src/components/auth/ProductionAuthModal.tsx');
  assert.match(modal, /data-testid="auth-destination-notice"/);
  assert.match(modal, /Sign in to continue to <strong>\{destinationTitle\}<\/strong>/);
});

test('planner state: query + sessionStorage hydrate exact track/current/target/minutes', () => {
  const plan = { track: 'General Training' as const, currentBand: 6.0, targetBand: 7.5, dailyMinutes: 45 as const };
  assert.deepEqual(plannerStateFromSearch(plannerStateToSearch(plan)), plan);
  assert.deepEqual(
    plannerStateFromSearch('?track=academic&current=5.5&target=7.0&minutes=30'),
    { track: 'Academic', currentBand: 5.5, targetBand: 7.0, dailyMinutes: 30 }
  );
  // Impossible/tampered plans are rejected whole, never half-applied.
  assert.equal(plannerStateFromSearch('?track=academic&current=7.5&target=7.0&minutes=30'), null);
  assert.equal(plannerStateFromSearch('?track=academic&current=6.3&target=7.0&minutes=30'), null);
  assert.equal(plannerStateFromSearch('?track=academic&current=6.0&target=7.0&minutes=999'), null);
  assert.equal(normalizePlannerState({ track: 'x', currentBand: 6, targetBand: 7, dailyMinutes: 30 }), null);
  assert.equal(resolvePath(`/${plannerStateToSearch(plan)}`), `/${plannerStateToSearch(plan)}`);

  const store = new Map<string, string>();
  (globalThis as any).sessionStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k)
  };
  try {
    persistPlannerState(plan);
    assert.deepEqual(loadPersistedPlannerState(), plan);
    assert.deepEqual(hydratePlannerState(null), plan);
    // Explicit query (Edit-plan return) wins over the session copy.
    assert.equal(
      hydratePlannerState('?track=academic&current=5.0&target=6.5&minutes=15')?.track,
      'Academic'
    );
  } finally {
    delete (globalThis as any).sessionStorage;
  }

  const landing = read('src/components/landing/PreLoginLanding.tsx');
  assert.match(landing, /hydratePlannerState\(/);
  assert.match(landing, /persistPlannerState\(/);
  assert.match(landing, /id="planner"/);
  const modal = read('src/components/auth/ProductionAuthModal.tsx');
  assert.match(modal, /data-testid="auth-plan-summary"/);
  assert.match(modal, /\{planState\.track\} · Current Band \{planState\.currentBand\.toFixed\(1\)\}/);
  assert.match(modal, /Target Band \{planState\.targetBand\.toFixed\(1\)\} · \{planState\.dailyMinutes\}/);
  assert.match(modal, /Edit plan/);
});

test('Terms: 9-10 sections incl. governing law, liability, termination, age, dispute, acceptable use', () => {
  const content = read('src/components/commercial/legalContent.tsx');
  const termsBlock = content.slice(content.indexOf('terms: ['), content.indexOf('privacy: ['));
  const headings = [...termsBlock.matchAll(/heading: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(headings.length >= 9 && headings.length <= 10, headings.join(' | '));
  for (const topic of ['Age', 'Acceptable Use', 'Liability', 'Termination', 'Governing Law & Dispute']) {
    assert.ok(headings.some((h) => h.includes(topic)), topic);
  }
  // Standardized legal name everywhere on legal surfaces.
  assert.doesNotMatch(content, /Cambridge Assessment English/);
  assert.match(termsBlock, /Cambridge University Press &amp; Assessment/);
  assert.doesNotMatch(read('src/components/modals/LegalModal.tsx'), /Cambridge Assessment English/);
  // No invented support mailbox in Terms either.
  assert.doesNotMatch(termsBlock, /mailto:|support@|@bandsprint/);
});

test('CEFR shared constant is honest against the real deck; landing pills use live counts', () => {
  const b2c1 = ALL_COMBINED_VOCAB.filter((c) => c.cefr === 'B2' || c.cefr === 'C1').length;
  assert.ok(b2c1 / ALL_COMBINED_VOCAB.length > 0.9, `${b2c1}/${ALL_COMBINED_VOCAB.length}`);
  assert.equal(ALL_COMBINED_VOCAB.length, VOCAB_ITEM_COUNT);
  assert.equal(VOCAB_CEFR_RANGE_LABEL, 'mostly B2–C1');
  assert.equal(IDIOM_CEFR_RANGE_LABEL, 'B1–C2');
  const landing = read('src/components/landing/PreLoginLanding.tsx');
  const landingData = read('src/components/landing/landingData.ts');
  for (const src of [landing, landingData]) {
    assert.doesNotMatch(src, /B2–C2|mostly B2–C1 Lexicon|B1–C2 speaking|B1–C2 Idioms/);
    assert.match(src, /VOCAB_CEFR_RANGE_LABEL/);
  }
  for (const count of [
    'VOCAB_ITEM_COUNT',
    'IDIOM_LAB_COUNT',
    'ACADEMIC_COLLOCATION_COUNT',
    'SPELLING_TRAP_COUNT',
    'GRAMMAR_RULE_COUNT'
  ]) {
    assert.match(landing, new RegExp(count), count);
  }
  assert.ok(IDIOM_LAB_COUNT > 0 && ACADEMIC_COLLOCATION_COUNT > 0 && SPELLING_TRAP_COUNT > 0);
});

test('duplicate manifest: only vite-plugin-pwa injects the link', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /<link rel="manifest"/);
  const vite = read('vite.config.ts');
  assert.match(vite, /manifestFilename: 'manifest\.webmanifest'/);
  assert.match(vite, /manifest: \{/);
});

test('support stays honest: no invented mailbox, sign-in preserves Help destination', () => {
  const page = read('src/components/pages/SupportPage.tsx');
  assert.match(page, /does not have a support mailbox connected yet/);
  assert.doesNotMatch(page, /mailto:|support@/);
  // Form is real: posts to the server review queue, no mailbox claim.
  assert.match(page, /<form onSubmit=\{handleSend\}/);
  assert.match(page, /\/api\/feedback\/report-question/);
  assert.match(page, /href="\/login\?next=%2Fprofile%2Fsettings"/);
});

test('PWA install copy/flow: iOS manual, desktop Safari/Firefox honest, offline limits stated', () => {
  const modal = read('src/components/common/PWAInstallModal.tsx');
  assert.match(modal, /Add to Home Screen/);
  assert.match(modal, /Apple does not allow websites to install directly/);
  assert.match(modal, /File → “Add to Dock”/);
  assert.match(modal, /desktop Firefox cannot install web apps/);
  assert.match(modal, /AI feedback and new audio still need a connection and sign-in/);
  assert.doesNotMatch(modal, /full-screen|Offline Study Pack/);
  const landing = read('src/components/landing/PreLoginLanding.tsx');
  assert.match(landing, /pages and audio you have already opened can work offline/);
  const contact = read('src/components/commercial/ContactSupportModal.tsx');
  assert.match(contact, /does not have a support mailbox connected yet/);
  assert.doesNotMatch(contact, /Helpdesk|mailto:|support@|<form|<input/);
  assert.match(contact, /href="\/support"/);
});
