import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_EXAM_SETUP,
  resolveTargetBand,
  validTargetBand
} from '../../services/examSetupService';
import {
  ALL_ROUTES,
  isKnownRoute,
  postAuthDestination,
  routeDocumentTitle
} from '../../router/useAppRouter';
import { plural } from '../../utils/studentNumbers';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('Track A pages — target band single source', () => {
  it('one precedence: profile -> diagnostic -> saved setup -> survey -> 7.5', () => {
    assert.deepEqual(
      resolveTargetBand({ diagnosticTargetBand: 8, profileTargetBand: 7, savedTargetBand: 6.5, surveyTargetBand: 6 }),
      { targetBand: 7, source: 'profile' }
    );
    assert.deepEqual(
      resolveTargetBand({ profileTargetBand: 7, savedTargetBand: 6.5, surveyTargetBand: 6 }),
      { targetBand: 7, source: 'profile' }
    );
    assert.deepEqual(resolveTargetBand({ surveyTargetBand: 6.5 }), { targetBand: 6.5, source: 'survey' });
    assert.deepEqual(resolveTargetBand({}), { targetBand: 7.5, source: 'default' });
    assert.equal(DEFAULT_EXAM_SETUP.targetBand, 7.5);
    assert.equal(validTargetBand(7.3), 7.5);
    assert.equal(validTargetBand(0), null);
    assert.equal(validTargetBand('8'), null);
  });

  it('exam setup loads through the resolver and writes through to profile', () => {
    const svc = read('src/services/examSetupService.ts');
    assert.match(svc, /resolveTargetBand\(\{/);
    assert.match(svc, /user\.progress\.targetBand = clean\.targetBand/);
    const diag = read('src/components/diagnostic/DiagnosticTest.tsx');
    assert.match(diag, /saveExamSetup\(\{ \.\.\.loadExamSetup\(\), targetBand/);
  });

  it('Home and Progress derive the same target and label its source', () => {
    const progress = read('src/components/pages/ProgressPage.tsx');
    assert.match(progress, /surveyTargetBand: survey\?\.targetBand/);
    assert.match(progress, /from your signup survey/);
    const home = read('src/components/HomeDashboard.tsx');
    assert.match(home, /Survey goal/);
    assert.match(home, /targetSourceLabel/);
  });
});

describe('Track A pages — Barnaby rig lazy, not on exam routes', () => {
  it('rig loads lazily (expanded + living dock); never a static import', () => {
    const floating = read('src/components/FloatingBarnaby.tsx');
    assert.match(floating, /const BarnabyRig = React\.lazy/);
    assert.doesNotMatch(floating, /import \{ BarnabyRig \} from '\.\/BarnabyRig'/);
    const badge = read('src/components/barnaby/BarnabyDockedBadge.tsx');
    // Living dock reuses the rig, but only via the shared lazy chunk;
    // the crest remains solely as the loading fallback.
    assert.doesNotMatch(badge, /import \{ BarnabyRig \} from '\.\.\/BarnabyRig'/);
    assert.match(badge, /React\.lazy/);
    assert.match(badge, /import\('\.\.\/BarnabyRig'\)/);
    assert.match(badge, /BarnabyCrest/);
  });

  it('App does not mount FloatingBarnaby on exam routes', () => {
    const app = read('src/App.tsx');
    // Exam chrome OR any listening route: Barnaby is not mounted at all.
    assert.match(app, /hideFloatingBarnaby =\s*\n?\s*hideExamChrome \|\| isListeningPath\(currentPath\)/);
    assert.match(app, /\{!hideFloatingBarnaby && barnabyReady && \(\s+<Suspense fallback=\{null\}>\s+<FloatingBarnaby/);
  });
});

describe('Track A pages — deep links, 404, titles, toast', () => {
  it('signed-out deep link is preserved; unknown/auth paths go home', () => {
    assert.equal(postAuthDestination('/learn/vocabulary'), '/learn/vocabulary');
    assert.equal(postAuthDestination('/practice/reading/exam'), '/practice/reading/exam');
    assert.equal(postAuthDestination('/no-such-page'), '/');
    assert.equal(postAuthDestination('/login'), '/');
    assert.equal(postAuthDestination(null), '/');
    assert.equal(isKnownRoute('/progress/community'), true);
    assert.equal(isKnownRoute('/definitely-not-a-route'), false);
  });

  it('signed-out unknown URL renders the real 404, not the landing page', () => {
    const app = read('src/App.tsx');
    assert.match(app, /isNotFound && !isDirectLoginRoute && !isDirectSignupRoute/);
    // Pathname + search so a ?set= deep link survives sign-in.
    assert.match(app, /postAuthDestination\(window\.location\.pathname \+ window\.location\.search\)/);
  });

  it('route titles name the page; 404 says so', () => {
    assert.equal(routeDocumentTitle('/learn/vocabulary'), 'Vocabulary · BandSprint');
    assert.equal(routeDocumentTitle('/nope'), 'Page not found (404) · BandSprint');
    assert.equal(routeDocumentTitle('/login'), 'Sign in · BandSprint');
    assert.match(read('src/App.tsx'), /document\.title = routeDocumentTitle\(currentPath, currentSearch\)/);
  });

  it('toasts are announced via aria-live', () => {
    const app = read('src/App.tsx');
    assert.ok((app.match(/aria-live="polite"/g) || []).length >= 2);
    assert.match(app, /role="status"/);
  });
});

describe('Track A pages — streak, vocab honesty, rank gate', () => {
  it('community streak uses the shared derivation, live, with plurals', () => {
    const community = read('src/components/pages/CommunityPage.tsx');
    assert.match(community, /deriveActivitySummary\(\{/);
    assert.match(community, /bandsprint_streak_updated/);
    assert.equal(plural(1, 'day'), '1 day');
    assert.equal(plural(2, 'day'), '2 days');
    assert.equal(
      plural(1, 'full mock completed', 'full mocks completed'),
      '1 full mock completed'
    );
  });

  it('vocab review number is the session size, not the whole catalogue', () => {
    const deck = read('src/components/VocabDeck.tsx');
    assert.match(deck, /reviewSessionCount = Math\.min\(15, notMasteredCount\)/);
    assert.doesNotMatch(deck, /reviewDueCount/);
    const header = read('src/components/vocab/VocabSprintHeader.tsx');
    assert.match(header, /no due dates, review any time/);
    assert.doesNotMatch(header, /Review Queue/);
    const review = read('src/components/vocab/ReviewSessionView.tsx');
    assert.doesNotMatch(review, /mastered \* 0\.4/);
  });

  it('learner board rank is gated on a second learner with a mastered card', () => {
    const board = read('src/components/vocab/VocabLearnerBoard.tsx');
    assert.match(board, /const showRank = learners\.length >= 2/);
    assert.match(board, /showRank \? `#\$\{rank\}` : '—'/);
    assert.doesNotMatch(board, /You are #1 on the Local Learner Board with \{activeLearner\.masteredCount\} mastered vocabulary cards!/);
  });
});

describe('Track A pages — search coverage, a11y, honest labels', () => {
  it('global search covers every route from the router map', () => {
    assert.ok(ALL_ROUTES.length >= 40);
    const paths = new Set(ALL_ROUTES.map((r) => r.path));
    for (const p of ['/learn/collocations', '/learn/grammar', '/progress/calendar', '/support', '/practice/question-bank']) {
      assert.ok(paths.has(p), p);
    }
    const search = read('src/components/modals/GlobalSearchModal.tsx');
    assert.match(search, /searchFeatures\(query, 30\)/);
    assert.match(search, /aria-label="Search pages, tools and vocabulary"/);
    assert.match(search, /role="dialog"/);
    assert.match(search, /aria-label="Close search"/);
  });

  it('pages have an h1 and labelled search inputs', () => {
    for (const f of [
      'src/components/pages/QuestionHistoryPage.tsx',
      'src/components/SlideGuide.tsx',
      'src/components/BanglaIELTSGuide.tsx',
      'src/components/ArgumentMatrix.tsx',
      'src/components/Task1Visualizer.tsx'
    ]) {
      assert.match(read(f), /<h1/, f);
    }
    assert.match(read('src/components/pages/IdiomLabPage.tsx'), /aria-label="Search idiom/);
    assert.match(read('src/components/pages/CollocationLabPage.tsx'), /aria-label="Search collocation/);
  });

  it('tap targets: slide dots and auth links are 44px', () => {
    const slide = read('src/components/SlideGuide.tsx');
    assert.match(slide, /min-h-\[44px\] min-w-\[44px\] inline-flex items-center justify-center/);
    assert.match(slide, /aria-current=\{idx === currentSlide/);
    const auth = read('src/components/auth/ProductionAuthModal.tsx');
    assert.match(auth, /min-h-\[44px\] inline-flex items-center px-2 -mr-2 text-xs font-semibold/);
    assert.match(auth, /min-h-\[44px\] inline-flex items-center px-2 font-bold/);
  });

  it('no fabricated candidate/certificate ID or verify URL', () => {
    const modal = read('src/components/modals/DiagnosticScorecardModal.tsx');
    assert.doesNotMatch(modal, /candidateId/);
    assert.doesNotMatch(modal, /\/verify\//);
    assert.doesNotMatch(modal, /CERTIFICATE ID/);
    assert.match(modal, /not an official IELTS result/);
  });

  it('idiom overlap is noted and collocations show their real count', () => {
    assert.match(read('src/components/pages/IdiomLabPage.tsx'), /counts overlap, so don't add them together/);
    const learn = read('src/components/pages/LearnPage.tsx');
    assert.match(learn, /ACADEMIC_COLLOCATION_COUNT/);
    assert.match(learn, /pairings/);
    const lab = read('src/components/pages/CollocationLabPage.tsx');
    assert.match(lab, /Academic Collocations \(\{ACADEMIC_COLLOCATIONS\.length\}\)/);
    assert.doesNotMatch(lab, /Starter Set/);
  });
});
