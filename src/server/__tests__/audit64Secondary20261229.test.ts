import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildSitemapXml,
  canonicalRedirectForPath,
  isKnownSpaPath,
  seoForPath,
  spaShellStatusForPath,
} from '../seoShell.ts';
import {
  isKnownRoute,
  normalizeRoutePath,
  postAuthDestination,
  resolvePath,
  routeDocumentTitle,
} from '../../router/useAppRouter.ts';
import { shouldDismissToastOnRouteChange } from '../../utils/examToastGate.ts';
import { loadChunkWithRetry, ChunkLoadTimeoutError } from '../../utils/lazyChunk.ts';
import {
  LISTENING_LIBRARY_COUNTS,
  LISTENING_SET_CATALOG,
  LISTENING_UNIQUE_QUESTION_COUNTS,
} from '../../data/listeningSetCatalog.ts';
import { MOCK_EXAM_SETS } from '../../data/mockExams.ts';
import {
  PRACTICE_LIBRARY_COUNTS,
  PRACTICE_UNIQUE_QUESTION_COUNTS,
} from '../../data/practicePapers10to21.ts';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

/**
 * Audit 6.4 secondary fixes:
 * 1. Dead /practice/mock-exam (404); live route is /practice/mock-tests.
 * 2. Listening list first load timed out (>30s, ~90s).
 * 3. Dashboard cards washed pale.
 * 4. Fallback toast leaked onto Profile, low contrast.
 */

test('mock-exam: alias resolves to live mock-tests everywhere, sitemap stays canonical', () => {
  assert.equal(normalizeRoutePath('/practice/mock-exam'), '/practice/mock-tests');
  assert.equal(normalizeRoutePath('/practice/mock-exams/'), '/practice/mock-tests');
  assert.equal(resolvePath('/practice/mock-exam?set=practice-16'), '/practice/mock-tests?set=practice-16');
  assert.equal(resolvePath('mock-exam'), '/practice/mock-tests');
  assert.equal(isKnownRoute('/practice/mock-exam'), true);
  assert.equal(postAuthDestination('/practice/mock-exam'), '/practice/mock-tests');
  assert.match(routeDocumentTitle('/practice/mock-exam'), /Full Mock Tests/);

  assert.equal(canonicalRedirectForPath('/practice/mock-exam'), '/practice/mock-tests');
  assert.equal(canonicalRedirectForPath('/PRACTICE/MOCK-EXAM/'), '/practice/mock-tests');
  assert.equal(canonicalRedirectForPath('/practice/mock-tests'), null);
  assert.equal(canonicalRedirectForPath('/nope'), null);
  assert.equal(isKnownSpaPath('/practice/mock-exam'), true);
  assert.equal(spaShellStatusForPath('/practice/mock-exam'), 200);
  assert.equal(seoForPath('/practice/mock-exam').path, '/practice/mock-tests');
  assert.equal(seoForPath('/practice/mock-exam').indexable, true);

  const sitemap = buildSitemapXml(undefined, '2026-12-29');
  assert.match(sitemap, /<loc>https:\/\/band-sprint\.onrender\.com\/practice\/mock-tests<\/loc>/);
  assert.doesNotMatch(sitemap, /mock-exam/);
  assert.doesNotMatch(read('public/sitemap.xml'), /mock-exam/);
  assert.match(read('public/sitemap.xml'), /\/practice\/mock-tests</);

  // Server 301 + static-host redirects, before SPA fallback.
  assert.match(read('server.ts'), /app\.get\(\['\/practice\/mock-exam', '\/practice\/mock-exams'\]/);
  assert.match(read('server.ts'), /res\.redirect\(301/);
  assert.match(read('public/_redirects'), /^\/practice\/mock-exam\s+\/practice\/mock-tests\s+301/m);
  assert.match(read('netlify.toml'), /from = "\/practice\/mock-exam"[\s\S]*?status = 301/);
  const vercel = JSON.parse(read('vercel.json'));
  assert.ok(
    vercel.redirects?.some(
      (r: any) => r.source === '/practice/mock-exam' && r.destination === '/practice/mock-tests'
    ),
    'vercel redirects mock-exam'
  );
});

test('listening catalog: lightweight metadata matches the full banks exactly', () => {
  assert.deepEqual(
    LISTENING_SET_CATALOG,
    MOCK_EXAM_SETS.map((s) => ({
      id: s.id,
      title: s.title,
      badge: s.badge,
      format: s.format,
      level: s.level,
      listeningTitle: s.listeningTitle,
      questionCount: s.questions.filter((q) => q.section === 'listening').length,
    }))
  );
  assert.equal(LISTENING_LIBRARY_COUNTS.combinationsPerSkill, PRACTICE_LIBRARY_COUNTS.combinationsPerSkill);
  assert.equal(LISTENING_UNIQUE_QUESTION_COUNTS.listening, PRACTICE_UNIQUE_QUESTION_COUNTS.listening);
  assert.equal(LISTENING_UNIQUE_QUESTION_COUNTS.scenarioSets, PRACTICE_UNIQUE_QUESTION_COUNTS.scenarioSets);
  // No heavy imports in the catalog or the list surface.
  assert.doesNotMatch(read('src/data/listeningSetCatalog.ts'), /^import /m);
  const list = read('src/components/listening/ListeningPracticeList.tsx');
  assert.doesNotMatch(list, /from '.*(mockExams|listeningModeContent|audioService|smartTestProgress)'/);
  assert.doesNotMatch(list, /import \{[^}]*\} from '\.\.\/practice\/(SmartTestLibrarySelector|PracticePapers10to21Runner)'/);
  assert.match(list, /lazy\(\(\) =>\s*loadChunkWithRetry/);
  assert.match(list, /retries: 1/);
  assert.match(list, /PageLoader label="Loading practice paper/);
  assert.match(list, /data-testid="listening-practice-initial-picker"/);
  assert.match(list, /testIdPrefix="listening-practice-set-card"/);
});

test('listening list first load: selector/list paint without room chunks, bounded retry', () => {
  const lab = read('src/components/ListeningLab.tsx');
  assert.doesNotMatch(lab, /import \{ Listening(ExamMockMode|PracticeMode) \} from/);
  assert.match(lab, /lazy\(\(\) =>\s*loadChunkWithRetry/);
  assert.match(lab, /Suspense fallback=\{<PageLoader/);

  const app = read('src/App.tsx');
  // List is static/lightweight; room only after ?set= is chosen.
  assert.match(app, /import \{ ListeningPracticeList \} from '\.\/components\/listening\/ListeningPracticeList';/);
  assert.match(app, /if \(!practiceSetId\) \{\s*return \(\s*<ListeningPracticeList/);
  assert.match(app, /navigate\(`\/practice\/listening\/practice\?set=\$\{setId\}`\)/);
  // Bounded chunk retry: 2 retries, not 3 (stacked timeouts + reload ~90s).
  assert.match(app, /retries = 2/);
  assert.doesNotMatch(app, /retries = 3/);
});

test('chunk retry is bounded: hung import fails after the retry budget', async () => {
  let attempts = 0;
  await assert.rejects(
    loadChunkWithRetry(
      () => {
        attempts += 1;
        return new Promise<string>(() => {});
      },
      { retries: 1, attemptTimeoutMs: 15, backoffMs: () => 1 }
    ),
    (err: unknown) => err instanceof ChunkLoadTimeoutError
  );
  assert.equal(attempts, 2, 'one initial attempt + one bounded retry');
});

test('dashboard cards: no invisible/washed start, stronger card contrast', () => {
  const motion = read('src/components/common/MotionPrimitives.tsx');
  assert.doesNotMatch(motion, /opacity: 0[,}]/);
  assert.match(motion, /opacity: reduceMotion \? 1 : 0\.85/);
  assert.match(motion, /hidden: reduceMotion[\s\S]*?opacity: 0\.85/);

  const css = read('src/index.css');
  assert.match(css, /\.bs-card \{[^}]*border: 1px solid #A9C2BB;/s);
  // Reel layer softens the card shadow (was 0 2px 8px .12 pre-reel).
  assert.match(css, /main \.bs-card,main \.bs-panel\{\s*box-shadow:0 10px 28px -18px rgba\(11,37,34,\.35\)/);
  assert.match(css, /--bs-hairline: #A9C2BB;/);
  assert.match(css, /\.bs-stat-tile \{[^}]*background-color: #FFFFFF;/s);

  const dash = read('src/components/HomeDashboard.tsx');
  assert.match(dash, /border-\[#A9C2BB\] dark:border-\[#1F8A70\]\/60/); // strong hairline kept (shadow now from .bs-card layer)
});

test('toast: route-scoped dismiss on navigate, reauth survives, solid contrast', () => {
  assert.equal(shouldDismissToastOnRouteChange('/practice/listening/practice', '/profile', null), true);
  assert.equal(shouldDismissToastOnRouteChange('/profile', '/profile', null), false);
  assert.equal(shouldDismissToastOnRouteChange('/practice/listening/exam', '/', 'reauth'), false);
  assert.equal(shouldDismissToastOnRouteChange(null, '/profile', null), false);

  const app = read('src/App.tsx');
  assert.match(app, /shouldDismissToastOnRouteChange\(toastOriginPathRef\.current, currentPath, toastAction\)/);
  assert.match(app, /toastOriginPathRef\.current = currentPathRef\.current;/);
  // Solid dark surface + white bold text in both themes; no pale dark-mode toast.
  assert.match(app, /data-testid="app-toast"[^>]*bg-\[#0B3833\] text-white border-2 border-\[#F4A62A\]/);
  assert.doesNotMatch(app, /dark:bg-\[#EEF3F1\] text-white dark:text-\[#0E1F1E\]/);
  assert.doesNotMatch(app, /initial=\{\{ opacity: 0, y: 16/);
});
