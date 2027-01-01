import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { app } from '../../../server.ts';
import { serverDb, loadStoreWithRecovery, rotateStoreBackups } from '../db.ts';
import { ROUTE_SEO, renderSeoShell, buildSitemapXml, seoForPath } from '../seoShell.ts';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');

let server: Server;
let baseUrl = '';
let storeBackup: string | null = null;
let storePath = '';
const TEST_USER_ID = 'wave103_test_user';
let testToken = '';

before(async () => {
  storePath = (serverDb as any).getStorageStatus().dbFile;
  storeBackup = fs.existsSync(storePath) ? fs.readFileSync(storePath, 'utf-8') : null;
  (serverDb as any).data.users[TEST_USER_ID] = {
    id: TEST_USER_ID,
    email: 'wave103@example.com',
    name: 'Wave103 Tester',
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  testToken = serverDb.createSession(TEST_USER_ID, 'wave103-test', '127.0.0.1').token;
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as any;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  const dbAny = serverDb as any;
  if (dbAny.saveTimeout) {
    clearTimeout(dbAny.saveTimeout);
    dbAny.saveTimeout = null;
  }
  if (storeBackup !== null) {
    serverDb.data = JSON.parse(storeBackup);
    fs.writeFileSync(storePath, storeBackup, 'utf-8');
  }
});

const postJson = (urlPath: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${baseUrl}${urlPath}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body)
  });

// --- P0: anonymous AI proxy is closed ---------------------------------------

test('anonymous callers are rejected with honest sign-in errors on every paid-AI endpoint', async () => {
  const cases: Array<[string, unknown]> = [
    ['/api/tutor/chat', { message: 'hi' }],
    ['/api/ai/chat', { message: 'hi' }],
    ['/api/ai/interactions-chat', { message: 'hi' }],
    ['/api/ai/decisions/evaluate', { input: 'some text' }],
    ['/api/ai/smart-coach', {}],
    ['/api/writing/sentence-upgrade', { text: 'x'.repeat(40) }],
    ['/api/evaluate-pronunciation', { audioBase64: 'x'.repeat(300) }],
    ['/api/tts', { text: 'hello' }],
    ['/api/tts/dialogue', { dialogue: [{ text: 'hello' }] }]
  ];
  for (const [urlPath, body] of cases) {
    const res = await postJson(urlPath, body);
    assert.equal(res.status, 401, `${urlPath} must require auth`);
    const data: any = await res.json();
    assert.equal(data.authRequired, true, `${urlPath} flags authRequired`);
    assert.match(String(data.error), /sign in/i, `${urlPath} error is honest`);
    assert.match(String(data.error), /free/i, `${urlPath} says free for signed-in`);
  }
  const stream = await fetch(`${baseUrl}/api/tts/stream?text=hello`);
  assert.equal(stream.status, 401, 'TTS stream requires auth');
});

test('rate-limited AI endpoint returns 429 with Retry-After', async () => {
  let last: Response | null = null;
  for (let i = 0; i < 14; i++) {
    last = await postJson(
      '/api/evaluate-pronunciation',
      { audioBase64: 'short' },
      { Authorization: `Bearer ${testToken}` }
    );
    if (last.status === 429) break;
  }
  assert.equal(last?.status, 429);
  assert.equal(last?.headers.get('retry-after'), '60');
  const data: any = await last!.json();
  assert.equal(data.retryAfter, 60);
});

// --- CSRF -------------------------------------------------------------------

test('cookie-authenticated mutation from a foreign Origin is blocked; same-site/no-origin passes', async () => {
  const foreign = await postJson('/api/auth/logout', {}, {
    Cookie: `bandsprint_session=${testToken}`,
    Origin: 'https://evil.example.com'
  });
  assert.equal(foreign.status, 403);
  const foreignBody: any = await foreign.json();
  assert.equal(foreignBody.code, 'CSRF_ORIGIN');

  const crossSiteFetch = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: `bandsprint_session=${testToken}`,
      'Sec-Fetch-Site': 'cross-site'
    },
    body: '{}'
  });
  assert.equal(crossSiteFetch.status, 403);

  // Bearer-authenticated requests are not ambient authority: not CSRF-blocked
  // even with a foreign Origin (CORS still governs browser reads).
  const bearer = await postJson('/api/tutor/chat', { message: '' }, {
    Authorization: `Bearer ${testToken}`,
    Origin: 'https://evil.example.com'
  });
  assert.notEqual(bearer.status, 403);
});

// --- JSON 404 + global error handler ----------------------------------------

test('unknown /api routes and malformed JSON return JSON errors', async () => {
  const notFound = await fetch(`${baseUrl}/api/definitely-not-a-route`);
  assert.equal(notFound.status, 404);
  assert.match(notFound.headers.get('content-type') || '', /application\/json/);
  const nfBody: any = await notFound.json();
  assert.equal(nfBody.code, 'NOT_FOUND');

  const malformed = await fetch(`${baseUrl}/api/tutor/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${testToken}` },
    body: '{not json'
  });
  assert.equal(malformed.status, 400);
  assert.match(malformed.headers.get('content-type') || '', /application\/json/);
  const malformedBody: any = await malformed.json();
  assert.equal(malformedBody.code, 'INVALID_JSON');
});

// --- SEO shell ---------------------------------------------------------------

test('SEO shell templates all 32 routes and noindexes private surfaces', () => {
  assert.equal(ROUTE_SEO.length, 32);
  const shell = read('index.html');
  assert.ok(!shell.includes('SearchAction'), 'dead SearchAction dropped');
  for (const route of ROUTE_SEO) {
    const html = renderSeoShell(shell, route.path);
    const escTitle = route.title.replace(/&/g, '&amp;');
    assert.ok(html.includes(`<title>${escTitle}</title>`), `${route.path} title`);
    const canonical = `https://band-sprint.onrender.com${route.path === '/' ? '/' : route.path}`;
    assert.ok(html.includes(`rel="canonical" href="${canonical}"`), `${route.path} canonical`);
    assert.ok(html.includes(`property="og:url" content="${canonical}"`), `${route.path} og:url`);
    assert.ok(html.includes(`property="og:title" content="${escTitle}"`), `${route.path} og:title`);
  }
  assert.equal(seoForPath('/profile').indexable, false);
  assert.equal(seoForPath('/practice/listening/exam').indexable, false);
  assert.match(renderSeoShell(shell, '/profile'), /name="robots" content="noindex, follow"/);
  assert.match(renderSeoShell(shell, '/practice'), /name="robots" content="index, follow"/);
  const sitemap = buildSitemapXml(undefined, '2026-12-23');
  assert.ok(!sitemap.includes('/profile'), 'sitemap excludes profile');
  assert.ok(!sitemap.includes('/progress'), 'sitemap excludes progress');
  assert.equal((sitemap.match(/<url>/g) || []).length, 27);
});

// --- DB durability -----------------------------------------------------------

test('corrupt store is quarantined (never overwritten) and backup restored', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bandsprint-db-'));
  try {
    const dbFile = path.join(dir, 'sprint_store.json');
    fs.writeFileSync(dbFile, JSON.stringify({ users: { a: { id: 'a' } }, sessions: {} }));
    rotateStoreBackups(dbFile);
    assert.ok(fs.existsSync(`${dbFile}.bak.1`), 'backup rotated');
    fs.writeFileSync(dbFile, '{corrupt!!!');
    const loaded = loadStoreWithRecovery(dbFile);
    assert.equal(loaded.source, 'backup');
    assert.equal(loaded.data?.users?.a?.id, 'a');
    assert.ok(loaded.quarantinedPath && fs.existsSync(loaded.quarantinedPath));
    assert.equal(fs.readFileSync(loaded.quarantinedPath!, 'utf-8'), '{corrupt!!!');
    assert.ok(!fs.existsSync(dbFile), 'corrupt primary moved aside, not overwritten');

    // No valid backup: empty start, corrupt bytes still preserved.
    fs.writeFileSync(dbFile, 'not json at all');
    fs.rmSync(`${dbFile}.bak.1`);
    const empty = loadStoreWithRecovery(dbFile);
    assert.equal(empty.source, 'empty');
    assert.equal(empty.data, null);
    assert.ok(empty.quarantinedPath && fs.existsSync(empty.quarantinedPath));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const dbSrc = read('src/server/db.ts');
  assert.ok(!dbSrc.includes('JSON.stringify(this.data, null, 2)'), 'no pretty-print persist');
});

// --- Session / CSRF / CSP source contracts -----------------------------------

test('session cookie is SameSite=Lax, set on email login, token never planted from URL', () => {
  const authRoutes = read('src/server/routes/authRoutes.ts');
  assert.match(authRoutes, /sameSite: 'lax'/);
  assert.ok(!authRoutes.includes("sameSite: 'none'"));
  assert.ok(!authRoutes.includes('partitioned'));
  assert.ok((authRoutes.match(/issueSession\(req, res, (?:user|newUser)\)/g) || []).length >= 4, 'signed session issued on every sign-in path');

  const authService = read('src/services/authService.ts');
  assert.ok(!authService.includes('localStorage.setItem(SESSION_TOKEN_KEY'), 'token not in localStorage');
  assert.ok(!authService.includes('db.put(STORE_NAME'), 'token not in IndexedDB');
  assert.match(authService, /purgeLegacyPersistedSessionToken/);
  assert.match(authService, /fetch\('\/api\/auth\/session'/);

  for (const rel of ['src/App.tsx', 'src/components/auth/AuthGate.tsx']) {
    const src = read(rel);
    assert.ok(!src.includes('storeSessionToken(urlSessionToken)'), `${rel} no URL planting`);
    assert.ok(!src.includes('storeSessionToken(sessionToken)'), `${rel} no URL planting`);
  }

  const server = read('server.ts');
  assert.ok(!server.includes("'unsafe-eval'"), 'CSP drops unsafe-eval');
  assert.ok(!/connect-src[^"]*\bwss:\s/.test(server), 'CSP wss scoped');
  assert.match(server, /CSRF_ORIGIN/);
});

// --- PWA / bundle contracts --------------------------------------------------

test('PWA auto-updates (prompt stranded stale clients), caches mp3, TTS NetworkOnly, manifest is honest', () => {
  const vite = read('vite.config.ts');
  assert.match(vite, /registerType: 'autoUpdate'/);
  assert.match(vite, /skipWaiting: true/);
  assert.match(vite, /clientsClaim: true/);
  assert.match(vite, /listening-audio-mp3/);
  assert.doesNotMatch(vite, /tts-audio-stream/);
  assert.match(vite, /NetworkOnly/);
  assert.match(vite, /rangeRequests: true/);
  assert.match(vite, /chunkSizeWarningLimit: 500/);
  assert.ok(!vite.includes('authentic British MP3'));
  assert.ok(!vite.includes('combo multiplier'));
  assert.ok(!vite.includes('offline study packs'));
  const main = read('src/main.tsx');
  assert.match(main, /onNeedReload/);
  assert.match(main, /EXAM_ROUTE/);
  // Manifest generated from vite.config.ts (asserted above: no
  // 'offline study packs' anywhere in it); public duplicate is gone.
  assert.equal(fs.existsSync(path.join(process.cwd(), 'public/manifest.webmanifest')), false);
});

test('Progress charts lazy-load recharts; dead commercial modals neutered', () => {
  const progress = read('src/components/pages/ProgressPage.tsx');
  assert.match(progress, /React\.lazy\(\(\) =>\s*\n?\s*import\('\.\.\/progress\/DailyBandTrendChart'\)/);
  assert.ok(!progress.includes("from '../progress/DailyBandTrendChart'"));
  assert.ok(!progress.includes("from '../progress/ExamReadinessCurveCard'"));
  for (const rel of ['src/App.tsx', 'src/components/pages/ProfilePage.tsx']) {
    const src = read(rel);
    assert.ok(!src.includes('CommercialShowcaseModal'), `${rel} dead showcase removed`);
    assert.ok(!src.includes('LaunchSeoGuideModal'), `${rel} dead seo guide removed`);
  }
});

// --- History funnel / Writing / dialog / practice labels ---------------------

test('history funnel syncs all skills; single-task writing labelled and per-task idempotent', () => {
  const storage = read('src/utils/userStorage.ts');
  assert.match(storage, /History sync funnel/);
  for (const mod of ['listening', 'reading', 'writing', 'speaking', 'full_mock']) {
    assert.ok(storage.includes(`push('${mod}'`), `funnel pushes ${mod}`);
  }
  assert.match(storage, /idempotencyId: `sub_\$\{funnelRecord\.id\}_\$\{module\}`/);
  assert.match(storage, /Single-Task Diagnostic/);
  assert.match(storage, /not a full Writing band/);

  const writingRoom = read('src/components/cdielts/CDIELTSWritingExamRoom.tsx');
  assert.match(writingRoom, /writing_\$\{writingDeadlineRef\.current\}_task\$\{taskNum\}/);
  assert.match(writingRoom, /writingTasksCompleted: 1/);
  assert.match(writingRoom, /diagnostic band/);

  const sync = read('src/services/firebaseSyncService.ts');
  assert.match(sync, /idempotencyId/);
});

test('exam dialogs carry semantics + shared focus trap; practice helps labelled', () => {
  const hook = read('src/hooks/useExamDialogFocusTrap.ts');
  assert.match(hook, /data-exam-dialog/);
  let dialogCount = 0;
  for (const rel of [
    'src/components/cdielts/CDIELTSExamMode.tsx',
    'src/components/cdielts/CDIELTSWritingExamRoom.tsx',
    'src/components/cdielts/CDIELTSSpeakingSuite.tsx',
    'src/components/listening/ListeningExamMockMode.tsx',
    'src/components/reading/ReadingExamMockMode.tsx',
    'src/components/LiveMockTest.tsx'
  ]) {
    const src = read(rel);
    assert.match(src, /useExamDialogFocusTrap\(Boolean\(/, `${rel} trap wired`);
    dialogCount += (src.match(/data-exam-dialog role="dialog" aria-modal="true"/g) || []).length;
  }
  assert.ok(dialogCount >= 19, `expected >=19 labelled exam dialogs, got ${dialogCount}`);

  assert.match(read('src/components/questions/VerifiedDrillPlayer.tsx'), /Practice help/);
  assert.match(read('src/components/practice/PracticePapers10to21Runner.tsx'), /Practice help/);
  const css = read('src/index.css');
  assert.match(css, /:focus-visible/);
  assert.match(css, /:root:not\(\.dark\) \.text-slate-400/);
});
