import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasOpenAppModal } from '../../components/barnaby/barnabyGuard.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

const badge = read('src/components/barnaby/BarnabyDockedBadge.tsx');
const floating = read('src/components/FloatingBarnaby.tsx');
const css = read('src/index.css');
const indexHtml = read('index.html');

function fakeDoc(nodes: Array<Record<string, unknown>>): Document {
  return {
    querySelectorAll: () => nodes,
  } as unknown as Document;
}
function fakeModal(opts: { drawer?: boolean; hidden?: boolean; zero?: boolean } = {}) {
  return {
    closest: (sel: string) =>
      opts.drawer && sel.includes('barnaby-tutor-drawer') ? {} : null,
    getAttribute: (name: string) =>
      name === 'aria-hidden' && opts.hidden ? 'true' : null,
    getBoundingClientRect: () =>
      opts.zero ? { width: 0, height: 0 } : { width: 320, height: 240 },
  };
}

describe('Barnaby living dock', () => {
  it('dock renders the rig character (ears/tail/blink/mouth), crest is fallback only', () => {
    assert.match(badge, /React\.lazy/);
    assert.match(badge, /import\('\.\.\/BarnabyRig'\)/);
    assert.doesNotMatch(badge, /import \{ BarnabyRig \} from/);
    assert.match(badge, /testId="floating-barnaby-docked-rig"/);
    assert.match(badge, /<Suspense/);
    assert.match(badge, /floating-barnaby-docked-crest/);
  });

  it('dock forwards speaking/listening/thinking/sleep/celebration state', () => {
    for (const prop of [
      'isSpeaking={isSpeaking && !sleeping}',
      'isUserTyping={isListening && !sleeping}',
      'isSleeping={sleeping}',
      'isCelebratingSpin={isCelebrating && !sleeping}',
      'paused={reducedMotion}',
    ]) {
      assert.ok(badge.includes(prop), prop);
    }
    assert.match(badge, /animate-barnaby-celebratory/);
    assert.match(badge, /animate-barnaby-hop/); // click feedback
    assert.match(badge, /barnaby-rig-ponder/); // thinking
    assert.match(badge, /hover:-translate-y-0\.5/); // hover lift
    assert.match(badge, /motion-reduce:transition-none/);
    // Floating forwards live state and no longer gates celebration,
    // emote, affirmation or speech-sync off while docked.
    assert.match(floating, /isListening=\{isListeningMic \|\| isUserTyping\}/);
    assert.match(floating, /isCelebrating=\{isExplicitCelebrationActive\}/);
    assert.match(floating, /Docked included: celebrations\/emotes animate the living dock/);
    assert.doesNotMatch(
      floating,
      /isFocusModeActive \|\| isMinimized\) return;\n    const onCelebrate/
    );
  });

  it('dock footprint is fully on-screen: safe-area anchor, hide X inside, inward growth', () => {
    assert.match(badge, /right: 'calc\(20px \+ env\(safe-area-inset-right, 0px\)\)'/);
    assert.match(badge, /env\(safe-area-inset-bottom, 0px\)/);
    assert.match(badge, /\[--barnaby-dock-bottom:96px\] md:\[--barnaby-dock-bottom:24px\]/);
    assert.match(badge, /absolute right-0 top-0/); // hide X inside footprint
    assert.doesNotMatch(badge, /-top-1 -right-1/);
    assert.match(badge, /origin-bottom-right/); // hover/enter scale grows inward
    assert.match(badge, /h-\[52px\] w-\[52px\]/); // audit 6.1: smaller dock, blocks less
    assert.match(badge, /md:h-16 md:w-16/);
    // Real safe-area insets require viewport-fit=cover.
    assert.match(indexHtml, /viewport-fit=cover/);
    // Enter animation lives on the fixed element itself; a transformed
    // wrapper would become the containing block and detach the dock.
    assert.match(badge, /barnaby-dock-in/);
    assert.match(css, /@keyframes barnaby-dock-in/);
    assert.doesNotMatch(floating, /<motion\.div\s*\n\s*key="floating-barnaby-docked"/);
  });

  it('reduced motion: dock pauses, blink stops, enter animation disabled', () => {
    assert.match(badge, /barnaby-anim-paused/);
    assert.match(badge, /prefers-reduced-motion: reduce/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n  \.barnaby-dock-in,/);
  });

  it('single instance + exam hide + modal avoidance', () => {
    // One AnimatePresence branch at a time (dock xor expanded xor modal-hidden).
    assert.match(floating, /<AnimatePresence mode="wait">/);
    assert.match(floating, /isAppModalOpen \? null : showCollapsedCrest \? \(/);
    assert.match(floating, /hasOpenAppModal\(\)/);
    assert.match(floating, /new MutationObserver/);
    // Exam rooms still unmount Barnaby entirely.
    assert.match(floating, /globalExamActive \|\|\n    isCdExamRoute/);
  });

  it('hasOpenAppModal: app modal yes, Barnaby drawer/hidden/zero-size no', () => {
    assert.equal(hasOpenAppModal(fakeDoc([])), false);
    assert.equal(hasOpenAppModal(fakeDoc([fakeModal()])), true);
    assert.equal(hasOpenAppModal(fakeDoc([fakeModal({ drawer: true })])), false);
    assert.equal(hasOpenAppModal(fakeDoc([fakeModal({ hidden: true })])), false);
    assert.equal(hasOpenAppModal(fakeDoc([fakeModal({ zero: true })])), false);
    assert.equal(
      hasOpenAppModal(fakeDoc([fakeModal({ drawer: true }), fakeModal()])),
      true
    );
  });
});
