import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildSitemapXml, seoForPath } from '../seoShell.ts';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

/**
 * 2026-12-27 targeted fixes:
 * 1. /sitemap.xml served as real XML everywhere (SW + static hosts).
 * 2. Support form collected personal data with no mailbox connected.
 * 3. Privacy page missing contact/cookies/providers/retention/etc.
 * 4. Blank white routes while chunks load.
 * 5. Vocab Browse All rendered all 2,787 cards at once.
 */

test('sitemap: service worker never answers real files with the SPA shell', () => {
  const vite = read('vite.config.ts');
  assert.match(vite, /navigateFallbackDenylist: \[/);
  assert.match(vite, /\/\^\\\/sitemap\\\.xml\$\//);
  assert.match(vite, /\/\^\\\/robots\\\.txt\$\//);
  // Extensionless SPA routes only: any dotted final segment is a file.
  assert.match(vite, /\/\\\.\[a-z0-9\]\{2,12\}\$\/i/);
});

test('sitemap: generated and static copies agree, XML content type declared', () => {
  const generated = buildSitemapXml(undefined, '2026-12-27');
  assert.match(generated, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(generated, /<loc>https:\/\/band-sprint\.onrender\.com\/learn\/coaches<\/loc>/);
  assert.match(generated, /<loc>https:\/\/band-sprint\.onrender\.com\/support<\/loc>/);
  assert.doesNotMatch(generated, /\/progress|\/profile/);
  assert.equal(seoForPath('/learn/coaches').indexable, true);

  const staticCopy = read('public/sitemap.xml');
  const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort();
  assert.deepEqual(locs(staticCopy), locs(generated));

  // Server route serves it as XML; static hosts declare the same type
  // and the SPA rewrite cannot swallow it.
  assert.match(read('server.ts'), /app\.get\('\/sitemap\.xml'/);
  assert.match(read('server.ts'), /application\/xml; charset=utf-8/);
  assert.match(read('netlify.toml'), /for = "\/sitemap\.xml"[\s\S]*?application\/xml/);
  const vercel = JSON.parse(read('vercel.json'));
  assert.match(vercel.rewrites[0].source, /sitemap/);
  assert.ok(
    vercel.headers.some((h: any) => h.source === '/sitemap.xml'),
    'vercel declares sitemap headers'
  );
});

test('support: form stores to the review queue, honest about no mailbox', () => {
  const modal = read('src/components/commercial/ContactSupportModal.tsx');
  assert.doesNotMatch(modal, /<form|<input|<textarea|type="submit"|Send Message|Sending/);
  assert.doesNotMatch(modal, /ielts_sprint_feedback_queue|localStorage\.setItem/);
  assert.match(modal, /does not have a support mailbox connected yet/);
  assert.match(modal, /href="\/support"/);

  const legalModal = read('src/components/modals/LegalModal.tsx');
  assert.doesNotMatch(legalModal, /Use the in-app Contact/);
  assert.match(legalModal, /no support mailbox connected yet/);

  const page = read('src/components/pages/SupportPage.tsx');
  // The form is real now: it posts to the server-side review queue
  // and says plainly there is no mailbox / no guaranteed reply.
  assert.match(page, /<form onSubmit=\{handleSend\}/);
  assert.match(page, /\/api\/feedback\/report-question/);
  assert.match(page, /does not have a support mailbox connected yet/);
  assert.doesNotMatch(page, /mailto:|support@/);
});

test('privacy: contact, cookies, AI/speech providers, retention, deletion, children, rights', () => {
  const content = read('src/components/commercial/legalContent.tsx');
  for (const heading of [
    'Who We Are & How to Contact Us',
    'Speech, Voice & AI Providers',
    'Cookies & Local Storage',
    'Retention',
    'Deletion',
    'Your Rights',
    'Children & Young Candidates'
  ]) {
    assert.ok(content.includes(heading), `privacy section: ${heading}`);
  }
  // Honest contact: no invented mailbox.
  assert.match(content, /does not have a support or privacy mailbox connected yet/);
  assert.doesNotMatch(content, /mailto:|support@/);
  // Real providers and the real session cookie.
  assert.match(content, /Google \(Gemini\)/);
  assert.match(content, /Microsoft Edge neural text-to-speech/);
  assert.match(content, /Google Translate text-to-speech/);
  assert.match(content, /Supabase/);
  assert.match(content, /Firebase/);
  assert.match(content, /bandsprint_session/);
  assert.match(content, /180 days/);
  assert.match(content, /no advertising or cross-site tracking cookies/);
  // No stale overclaims.
  assert.doesNotMatch(content, /encrypted browser storage|256-bit/);
  // Self-service export/deletion stated with honest provider limits.
  assert.match(content, /Export Full Account Data/);
  assert.match(content, /Delete my account/);
  assert.match(content, /does not erase your Google\/Firebase\/Supabase sign-in identity/);
  assert.match(content, /not directed at children under 13/);
  assert.match(content, /complain to your local data-protection authority/);
});

test('loading: skeleton on first frame, inline shell skeleton, no blank routes', () => {
  const loader = read('src/components/common/LoadingStates.tsx');
  assert.match(loader, /data-testid="page-loader-skeleton"/);
  assert.match(loader, /aria-busy="true"/);
  assert.doesNotMatch(loader, /PAGE_LOADER_DELAY_MS|if \(!visible\)/);
  // Slow-load escape hatch kept.
  assert.match(loader, /PAGE_LOADER_SLOW_MS = 13_000/);
  assert.match(loader, />\s*Retry\s*</);

  const html = read('index.html');
  assert.match(html, /class="bs-shell" role="status" aria-label="Loading BandSprint"/);
  assert.match(html, /Loading BandSprint…/);
  assert.match(html, /<noscript>/);
  assert.doesNotMatch(html, /<div id="root"><\/div>/);
});

test('vocab Browse All: list view paginates instead of rendering every card', () => {
  const deck = read('src/components/VocabDeck.tsx');
  assert.match(deck, /export const VOCAB_LIST_PAGE_SIZE = 48;/);
  assert.match(deck, /const visibleListCards = filteredCards\.slice\(0, listVisibleCount\);/);
  assert.match(deck, /\{visibleListCards\.map\(\(card\) => \(/);
  assert.doesNotMatch(deck, /\{filteredCards\.map\(\(card/);
  assert.match(deck, /Showing \{visibleListCards\.length\} of \{filteredCards\.length\} cards/);
  assert.match(deck, /setListVisibleCount\(\(prev\) => prev \+ VOCAB_LIST_PAGE_SIZE\)/);
  // Pagination resets when the result set definition changes.
  assert.match(
    deck,
    /setListVisibleCount\(VOCAB_LIST_PAGE_SIZE\);\s*\}, \[selectedCategory, selectedTopic, selectedLevel, searchQuery\]\);/
  );
});
