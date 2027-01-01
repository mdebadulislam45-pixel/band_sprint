import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { seoForPath, buildSitemapXml } from '../seoShell.ts';
import { isKnownRoute, routeDocumentTitle } from '../../router/useAppRouter.ts';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

test('public /privacy and /terms render pre-auth with shared modal content', () => {
  const main = read('src/main.tsx');
  assert.match(main, /legalPath === '\/privacy'/);
  assert.match(main, /legalPath === '\/terms'/);
  assert.match(main, /legalTab \? \([\s\S]*?<Suspense fallback=\{null\}>[\s\S]*?<LegalPage tab=\{legalTab\} \/>[\s\S]*?\) : \([\s\S]*?<App \/>/); // legal chunk lazy, still pre-auth
  const modal = read('src/components/commercial/TermsAndPrivacyModal.tsx');
  const page = read('src/components/pages/LegalPage.tsx');
  assert.match(modal, /<LegalContent tab=\{activeTab\} \/>/);
  assert.match(page, /<LegalContent tab=\{tab\} \/>/);
  const content = read('src/components/commercial/legalContent.tsx');
  assert.match(content, /Who We Are & How to Contact Us/);
  assert.match(content, /Acceptance of Terms/);
  assert.doesNotMatch(page, /auth|login|signIn/i);
});

test('legal routes are known, titled, indexable and in sitemaps', () => {
  for (const p of ['/privacy', '/terms']) {
    assert.equal(isKnownRoute(p), true, p);
    assert.equal(seoForPath(p).indexable, true, p);
    assert.match(buildSitemapXml(undefined, '2026-12-25'), new RegExp(`band-sprint\\.onrender\\.com${p}`));
    assert.match(read('public/sitemap.xml'), new RegExp(`band-sprint\\.onrender\\.com${p}`));
  }
  assert.equal(routeDocumentTitle('/privacy'), 'Privacy Policy · BandSprint');
  assert.equal(routeDocumentTitle('/terms'), 'Terms of Service · BandSprint');
  assert.match(read('src/components/landing/LandingFooter.tsx'), /href="\/privacy"/);
  assert.match(read('src/components/commercial/CommercialFooter.tsx'), /href="\/terms"/);
});
