import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const html = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');

function metaContent(attr: string, value: string): string | null {
  const re = new RegExp(`${attr}="${value}"[\\s\\S]*?content="([^"]*)"`);
  const m = html.match(re);
  return m ? m[1] : null;
}

describe('Phase C1 — meta/SEO basics', () => {
  it('meta, og and twitter descriptions exist and agree', () => {
    const meta = metaContent('name', 'description');
    const og = metaContent('property', 'og:description');
    const twitter = metaContent('name', 'twitter:description');
    assert.ok(meta && meta.length >= 80, 'meta description present and substantive');
    assert.equal(og, meta);
    assert.equal(twitter, meta);
  });

  it('description is accurate: computer-delivered practice + Bangla, no band guarantee', () => {
    const meta = metaContent('name', 'description') || '';
    assert.match(meta, /computer-delivered/i);
    assert.match(meta, /Bangla/);
    assert.match(meta, /not the official IELTS test/i);
    assert.doesNotMatch(meta, /guarantee|band 9|premier/i);
  });

  it('og/twitter titles match the document title', () => {
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1];
    assert.ok(title);
    assert.equal(metaContent('property', 'og:title'), title);
    assert.equal(metaContent('name', 'twitter:title'), title);
  });
});
