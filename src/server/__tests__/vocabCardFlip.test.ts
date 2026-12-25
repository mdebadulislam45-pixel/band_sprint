import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p: string) => fs.readFileSync(p, 'utf8');

describe('vocabulary flashcard flip is not mirrored', () => {
  it('uses explicit 3D CSS, not nonexistent Tailwind utilities', () => {
    const deck = read('src/components/VocabDeck.tsx');
    // These class names generate no CSS in this Tailwind setup; relying on
    // them collapsed the 3D context and showed the front face mirrored
    // (reversed English + Bangla) after flipping.
    assert.doesNotMatch(deck, /perspective-1000|transform-style-3d/);
    assert.match(deck, /vocab-flip-scene/);
    assert.match(deck, /vocab-flip-inner--flipped/);
    assert.match(deck, /vocab-flip-face--front/);
    assert.match(deck, /vocab-flip-face--back/);
    // Bangla and English are both LTR; never inherit an RTL direction.
    assert.match(deck, /dir="ltr"[\s\S]{0,200}vocab-flip-scene/);
  });

  it('defines perspective, preserve-3d, backface and both face rotations', () => {
    const css = read('src/index.css');
    assert.match(css, /\.vocab-flip-scene\s*\{\s*perspective:\s*1000px/);
    assert.match(css, /\.vocab-flip-inner\s*\{[^}]*transform-style:\s*preserve-3d/);
    assert.match(css, /\.vocab-flip-inner--flipped\s*\{\s*transform:\s*rotateY\(180deg\)/);
    assert.match(css, /\.vocab-flip-face\s*\{[^}]*backface-visibility:\s*hidden/);
    assert.match(css, /\.vocab-flip-face\s*\{[^}]*-webkit-backface-visibility:\s*hidden/);
    assert.match(css, /\.vocab-flip-face--front\s*\{\s*transform:\s*rotateY\(0deg\)/);
    assert.match(css, /\.vocab-flip-face--back\s*\{\s*transform:\s*rotateY\(180deg\)/);
  });

  it('hidden face is aria-hidden and not clickable', () => {
    const deck = read('src/components/VocabDeck.tsx');
    assert.match(deck, /aria-hidden=\{isFlipped\}[\s\S]{0,300}vocab-flip-face--front/);
    assert.match(deck, /aria-hidden=\{!isFlipped\}[\s\S]{0,300}vocab-flip-face--back/);
  });
});
