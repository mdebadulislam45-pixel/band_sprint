import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALL_ROUTES,
  SEARCHABLE_ROUTES,
  consumePendingPostAuthRoute,
  isKnownRoute,
  normalizeRoutePath,
  persistPendingPostAuthRoute,
  postAuthDestination,
  resolvePath,
  whitelistedParamsFromSearch
} from '../../router/useAppRouter.ts';
import {
  KNOWN_SPA_PATHS,
  isKnownSpaPath,
  seoForPath,
  spaShellStatusForPath
} from '../seoShell.ts';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

test('normalizeRoutePath: lowercase, double-slash, decode, aliases', () => {
  assert.equal(normalizeRoutePath('/PRIVACY'), '/privacy');
  assert.equal(normalizeRoutePath('//learn//vocabulary/'), '/learn/vocabulary');
  assert.equal(normalizeRoutePath('/learn%2Fgrammar'), '/learn/grammar');
  assert.equal(normalizeRoutePath('/%70rivacy'), '/privacy');
  assert.equal(normalizeRoutePath('/support'), '/support');
  assert.equal(normalizeRoutePath('/HELP'), '/support');
  assert.equal(normalizeRoutePath('/vocabulary'), '/learn/vocabulary');
  assert.equal(normalizeRoutePath('/no-such-page'), '/no-such-page');
  assert.equal(isKnownRoute('/Terms'), true);
  assert.equal(isKnownRoute('/support'), true);
  assert.equal(resolvePath('/HELP'), '/support');
});

test('withSetParam whitelist: share/ref/tab slug-validated, rest dropped', () => {
  assert.equal(
    postAuthDestination('/progress/community?share=abcDEF123_-&ref=BS-ABC123&tab=review&sessionToken=evil&x=1'),
    '/progress/community?share=abcDEF123_-&ref=BS-ABC123&tab=review'
  );
  assert.equal(
    postAuthDestination('/learn/daily-sprint?tab=review%22%3E%3Cscript%3E'),
    '/learn/daily-sprint'
  );
  assert.deepEqual(whitelistedParamsFromSearch('?ref=BS-XYZ789&tab=focus&admin=true'), {
    ref: 'BS-XYZ789',
    tab: 'focus'
  });
  // Existing set/partner behaviour is preserved.
  assert.equal(
    postAuthDestination('/practice/listening/practice?set=practice-17'),
    '/practice/listening/practice?set=practice-17'
  );
});

test('pending post-auth route persists in sessionStorage and consumes once', () => {
  const store = new Map<string, string>();
  (globalThis as any).sessionStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k)
  };
  try {
    persistPendingPostAuthRoute('/learn/vocabulary?tab=review&sessionToken=evil');
    assert.equal(consumePendingPostAuthRoute(), '/learn/vocabulary?tab=review');
    assert.equal(consumePendingPostAuthRoute(), null, 'consumed once');
    // Tampered/unknown values never become a destination.
    store.set('bandsprint_pending_post_auth_route', 'https://evil.example/phish');
    assert.equal(consumePendingPostAuthRoute(), null);
    persistPendingPostAuthRoute('/');
    assert.equal(consumePendingPostAuthRoute(), null);
  } finally {
    delete (globalThis as any).sessionStorage;
  }
  const app = read('src/App.tsx');
  assert.match(app, /persistPendingPostAuthRoute\(pendingPostAuthRoute\)/);
  assert.match(app, /consumePendingPostAuthRoute\(\)/);
});

test('blank 404: authRestoring excludes isNotFound; shell status is a real 404', () => {
  const app = read('src/App.tsx');
  assert.match(app, /if \(isNotFound \|\| \['\/support', '\/privacy', '\/terms'\]\.includes\(currentPath\)\) return false;/);
  assert.match(app, /if \(!isLoggedIn && authRestoring && !isNotFound\)/);

  assert.equal(spaShellStatusForPath('/'), 200);
  assert.equal(spaShellStatusForPath('/support'), 200);
  assert.equal(spaShellStatusForPath('/HELP'), 200);
  assert.equal(spaShellStatusForPath('//PRIVACY'), 200);
  assert.equal(spaShellStatusForPath('/login'), 200);
  assert.equal(spaShellStatusForPath('/definitely-not-a-page'), 404);
  assert.equal(spaShellStatusForPath('/learn/nope'), 404);
  assert.equal(seoForPath('/definitely-not-a-page').indexable, false);
  assert.match(seoForPath('/definitely-not-a-page').title, /404/);

  const server = read('server.ts');
  assert.equal((server.match(/spaShellStatusForPath\(req\.path\)/g) || []).length, 3);
});

test('seoShell known-route list stays in parity with the router', () => {
  for (const route of ALL_ROUTES) {
    assert.ok(isKnownSpaPath(route.path), `${route.path} known to server`);
    assert.ok(KNOWN_SPA_PATHS.includes(route.path), route.path);
  }
});

test('public /support page: signed-out render, honest contact, footer link', () => {
  const app = read('src/App.tsx');
  assert.match(app, /currentPath === '\/support'/);
  assert.match(app, /case '\/support':\s*\n\s*return <SupportPage \/>;/);
  assert.match(app, /case '\/privacy':\s*\n\s*return <LegalPage tab="privacy" \/>;/);
  assert.match(app, /case '\/terms':\s*\n\s*return <LegalPage tab="terms" \/>;/);

  const page = read('src/components/pages/SupportPage.tsx');
  assert.match(page, /does not have a support mailbox connected yet/);
  assert.doesNotMatch(page, /mailto:|support@/);
  // Feedback form is real: posts to the server review queue.
  assert.match(page, /<form onSubmit=\{handleSend\}/);
  assert.match(page, /\/api\/feedback\/report-question/);
  assert.match(page, /href="\/profile\/settings"/);
  assert.doesNotMatch(page, /href="\/profile\/help"/, 'one canonical /support route');

  assert.match(read('src/components/landing/LandingFooter.tsx'), /href="\/support"/);
  assert.equal(seoForPath('/support').indexable, true);
  assert.match(read('public/sitemap.xml'), /band-sprint\.onrender\.com\/support/);
});

test("global search: 'voice' finds voice studio/profile via keywords and path", () => {
  const modal = read('src/components/modals/GlobalSearchModal.tsx');
  assert.match(modal, /cmd_voice_studio/);
  assert.match(modal, /keywords: r\.keywords \|\| ''/);
  assert.match(modal, /path: r\.path/);
  assert.match(modal, /searchTokensMatch\(haystack, queryTokens\)/); // token match extracted to globalSearchVocab

  const searchable = SEARCHABLE_ROUTES.map(
    (r) => `${r.title} ${r.path} ${r.keywords || ''}`.toLowerCase()
  );
  assert.ok(
    searchable.some((h) => h.includes('voice') && h.includes('/profile')),
    'voice matches a profile route'
  );
  assert.ok(searchable.some((h) => h.includes('partner')), 'partner keyword present');
  assert.ok(searchable.some((h) => h.includes('accent')), 'accent keyword present');
  assert.ok(searchable.some((h) => h.includes('settings')), 'settings keyword present');
  assert.ok(searchable.some((h) => h.includes('studio')), 'studio keyword present');
});
