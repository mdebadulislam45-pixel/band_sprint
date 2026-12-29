import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_SITE_URL,
  canonicalUrl,
  normalizeSiteUrl,
  resolveSiteUrl,
  siteHost,
} from '../../config/siteUrl.ts';
import { buildSitemapXml, renderSeoShell } from '../seoShell.ts';

const read = (p: string) => readFileSync(p, 'utf8');

describe('siteUrl domain readiness (Task C, 2026-12-29)', () => {
  it('defaults to the live onrender host — bandsprint.app is not bought', () => {
    assert.equal(DEFAULT_SITE_URL, 'https://band-sprint.onrender.com');
    assert.equal(resolveSiteUrl(undefined, null, ''), DEFAULT_SITE_URL);
    assert.equal(canonicalUrl('/support'), `${DEFAULT_SITE_URL}/support`);
    assert.equal(canonicalUrl('/'), `${DEFAULT_SITE_URL}/`);
    assert.equal(siteHost(), 'band-sprint.onrender.com');
  });

  it('a valid future domain wins and is normalised to a bare origin', () => {
    assert.equal(
      resolveSiteUrl('https://bandsprint.app/'),
      'https://bandsprint.app'
    );
    assert.equal(
      canonicalUrl('privacy', 'https://bandsprint.app'),
      'https://bandsprint.app/privacy'
    );
    assert.equal(siteHost('https://bandsprint.app'), 'bandsprint.app');
  });

  it('malformed or unsafe values fall back instead of poisoning canonicals', () => {
    for (const bad of [
      'bandsprint.app',
      'http://bandsprint.app',
      'https://user:pass@bandsprint.app',
      'https://bandsprint.app/some/path',
      'https://bandsprint.app/?x=1',
      'javascript:alert(1)',
      'not a url',
    ]) {
      assert.equal(normalizeSiteUrl(bad), null, bad);
      assert.equal(resolveSiteUrl(bad), DEFAULT_SITE_URL, bad);
    }
    // First valid candidate wins (VITE_SITE_URL before APP_URL).
    assert.equal(
      resolveSiteUrl('garbage', 'https://bandsprint.app'),
      'https://bandsprint.app'
    );
    // Localhost http is allowed for dev only.
    assert.equal(
      normalizeSiteUrl('http://localhost:3000/'),
      'http://localhost:3000'
    );
  });

  it('seoShell moves canonical, OG and social images together', () => {
    const shell = read('index.html');
    const future = renderSeoShell(shell, '/support', 'https://bandsprint.app');
    assert.match(
      future,
      /rel="canonical" href="https:\/\/bandsprint\.app\/support"/
    );
    assert.match(
      future,
      /property="og:url" content="https:\/\/bandsprint\.app\/support"/
    );
    assert.match(
      future,
      /property="og:image" content="https:\/\/bandsprint\.app\/og-image\.png"/
    );
    assert.match(
      future,
      /name="twitter:image" content="https:\/\/bandsprint\.app\/og-image\.png"/
    );
    assert.doesNotMatch(future, /band-sprint\.onrender\.com\/(support|og-image)/);

    // Unset/malformed APP_URL keeps today's live host.
    for (const base of [undefined, 'garbage', 'http://evil.example']) {
      const html = renderSeoShell(shell, '/support', base);
      assert.match(
        html,
        /rel="canonical" href="https:\/\/band-sprint\.onrender\.com\/support"/
      );
    }
    const sitemap = buildSitemapXml('https://bandsprint.app/', '2026-12-29');
    assert.match(sitemap, /<loc>https:\/\/bandsprint\.app\/support<\/loc>/);
    assert.doesNotMatch(sitemap, /onrender/);
  });

  it('no support mailbox is invented anywhere in the trust surfaces', () => {
    for (const file of [
      'src/components/pages/SupportPage.tsx',
      'src/components/commercial/ContactSupportModal.tsx',
      'src/components/commercial/legalContent.tsx',
    ]) {
      const src = read(file);
      assert.doesNotMatch(
        src,
        /support@|help@|contact@|privacy@/i,
        `${file} must not invent a mailbox`
      );
      assert.match(src, /no support mailbox|does not have a support/i, file);
    }
  });

  it('support page explains the firebaseapp chooser and slow first load', () => {
    const src = read('src/components/pages/SupportPage.tsx');
    assert.match(src, /firebaseapp\.com/);
    assert.match(src, /first load/i);
    assert.match(src, /no guaranteed reply/i);
    // Client canonical is env-driven, not a hard-coded host.
    assert.match(src, /canonicalUrl\('\/support', import\.meta\.env\.VITE_SITE_URL\)/);
    assert.doesNotMatch(src, /https:\/\/band-sprint\.onrender\.com\/support/);
  });
});
