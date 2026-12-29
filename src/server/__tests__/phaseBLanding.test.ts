import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('Phase B4 — landing one primary CTA, honest diagnostic claim', () => {
  it('hero has one primary CTA wired to the real diagnostic, one secondary demo', () => {
    const landing = read('src/components/landing/PreLoginLanding.tsx');
    assert.match(landing, /data-testid="landing-primary-cta"/);
    assert.match(landing, /handleStartFreeClick\('\/learn\/diagnostic'\)/);
    assert.match(landing, /<span>Start free diagnostic<\/span>/);
    assert.match(landing, /<span>Try the feedback demo<\/span>/);
  });

  it('competing CTAs are gone', () => {
    const landing = read('src/components/landing/PreLoginLanding.tsx');
    for (const label of [
      'Create my free account',
      'Build my study plan',
      'Build my personal study plan',
      'Open the free library',
      'Lock in this plan',
      'Start the diagnostic free',
      'Take the free 10-minute diagnostic'
    ]) {
      assert.ok(!landing.includes(label), `landing still contains "${label}"`);
    }
    const footer = read('src/components/landing/LandingFooter.tsx');
    assert.doesNotMatch(footer, /Create my free account/);
    assert.match(footer, /Start free diagnostic/);
    const header = read('src/components/landing/LandingHeader.tsx');
    assert.match(header, /Start free diagnostic/);
    assert.doesNotMatch(header, /<span>Start free<\/span>/);
  });

  it('diagnostic copy is honest (free diagnostic, ~10-minute estimate)', () => {
    const landing = read('src/components/landing/PreLoginLanding.tsx');
    // Loose concept assertions (hero wording is design-owned and may
    // be rephrased): a free diagnostic is offered, and any ~10-minute
    // duration claim is labelled an estimate, never a hard promise.
    assert.match(landing, /Start free diagnostic/);
    assert.match(
      landing,
      /(?:Create a free account[^\n]{0,80}diagnostic|free diagnostic)/i
    );
    assert.match(landing, /~?\s?10[ -]min(?:ute)?s?\b[^\n]{0,60}estimate/i);
    // Phase F: everything free for now — no tier sales on the landing.
    assert.match(landing, /Everything is free right now/);
    assert.doesNotMatch(landing, /Sprint Premium/);
    assert.doesNotMatch(landing, /Sprint Master/);
    assert.doesNotMatch(landing, /৳150|৳300/);
    assert.match(landing, /not affiliated with Cambridge, British Council, or IDP/);
    assert.match(landing, /Free — no card needed/);
  });
});
