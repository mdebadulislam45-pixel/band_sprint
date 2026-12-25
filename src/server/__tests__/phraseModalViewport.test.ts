import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const files = [
  'src/components/pages/UsefulPhrasesPage.tsx',
  'src/components/vocab/PhrasesView.tsx',
];

for (const file of files) {
  test(`${file} phrase modal fits viewport and scrolls internally`, () => {
    const src = readFileSync(file, 'utf8');
    // Card is capped to the dynamic viewport minus overlay padding, so the
    // footer can never render off-screen on short desktop windows.
    assert.match(src, /max-h-\[calc\(100dvh-1\.5rem\)\]/);
    assert.match(src, /sm:max-h-\[calc\(100dvh-2rem\)\]/);
    assert.match(src, /overflow-y-auto overscroll-contain/);
    // No nested scroll trap and no overflow-hidden clipping the card.
    assert.doesNotMatch(src, /max-h-\[48vh\] overflow-y-auto/);
    // Header (close) and footer stay reachable while scrolling.
    assert.match(src, /sticky top-0 z-10/);
    assert.match(src, /sticky bottom-0 z-10/);
    assert.match(src, /role="dialog"/);
  });
}
