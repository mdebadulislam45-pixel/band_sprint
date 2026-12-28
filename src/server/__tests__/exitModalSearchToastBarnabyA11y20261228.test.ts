/**
 * 2026-12-28 fixes: exit modal clipping, global-search overlap /
 * duplicate ×, toast during CD exam, Barnaby duplicate accessible
 * names. Unit tests for the toast gate + source contracts for the
 * DOM/CSS fixes; visual/ear/device behaviour is NOT TESTED here.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DeferredToastQueue,
  toastGateDecision,
} from '../../utils/examToastGate.ts';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('exit modals cannot clip on short viewports', () => {
  const cases: Array<[string, string]> = [
    ['src/components/cdielts/CDIELTSExamMode.tsx', 'Leave exam confirmation'],
    ['src/components/cdielts/CDIELTSSpeakingSuite.tsx', 'Leave speaking exam confirmation'],
    ['src/components/listening/ListeningExamMockMode.tsx', 'Leave listening exam confirmation'],
    ['src/components/reading/ReadingExamMockMode.tsx', 'Leave reading exam confirmation'],
  ];
  for (const [file, label] of cases) {
    it(`${label}: backdrop scrolls and panel is dvh-capped`, () => {
      const src = read(file);
      const at = src.indexOf(`aria-label="${label}"`);
      assert.ok(at >= 0, `${file} exit dialog present`);
      const slice = src.slice(at, at + 700);
      // Backdrop scrolls instead of centring an over-tall panel
      // off-screen; panel caps at the dynamic viewport height and
      // scrolls internally, so Stay/Exit are always reachable.
      assert.match(slice, /overflow-y-auto overscroll-contain/);
      assert.match(slice, /max-h-\[calc\(100dvh-1\.5rem\)\]/);
      assert.match(slice, /sm:max-h-\[calc\(100dvh-2rem\)\]/);
      assert.match(slice, /\bmy-auto\b/);
    });
  }

  it('CD exit dialog icon-only close button has an accessible name', () => {
    const src = read('src/components/cdielts/CDIELTSExamMode.tsx');
    assert.match(src, /aria-label="Close leave exam confirmation"/);
  });
});

describe('global search: one ×, no overlap', () => {
  const src = read('src/components/modals/GlobalSearchModal.tsx');

  it('no native type="search" clear button beside the close ×', () => {
    assert.doesNotMatch(src, /^\s+type="search"$/m);
    assert.match(src, /type="text"\s*\n\s*inputMode="search"/);
    assert.equal(src.match(/aria-label="Close search"/g)?.length, 1);
    assert.equal(src.match(/<X[\s>]/g)?.length, 1, 'exactly one × icon');
  });

  it('input padding clears the ESC chip + 44px close button', () => {
    // Mobile: close button only (58px) -> pr-16. sm+: ESC chip +
    // gap + button + inset (~98px) -> pr-28. Old pr-12 (48px) let
    // typed text run under both.
    assert.match(src, /pl-11 pr-16 sm:pr-28/);
    assert.match(src, /min-h-\[44px\] min-w-\[44px\][^"]*"[^>]*>\s*\n\s*<X aria-hidden="true"/);
  });
});

describe('toast gate: nothing toasts inside a CD exam', () => {
  it('decision matrix', () => {
    assert.equal(toastGateDecision(false, null), 'show');
    assert.equal(toastGateDecision(false, 'reauth'), 'show');
    assert.equal(toastGateDecision(true, null), 'suppress');
    assert.equal(toastGateDecision(true, undefined), 'suppress');
    assert.equal(toastGateDecision(true, 'reauth'), 'defer');
  });

  it('deferred queue keeps only the latest and hands it out once', () => {
    const q = new DeferredToastQueue();
    assert.equal(q.take(), null);
    q.enqueue({ message: 'first', action: 'reauth' });
    q.enqueue({ message: 'second', action: 'reauth' });
    assert.equal(q.peek()?.message, 'second');
    assert.equal(q.take()?.message, 'second');
    assert.equal(q.take(), null);
  });

  it('App wires the gate into showToast, exam entry/exit and render', () => {
    const app = read('src/App.tsx');
    assert.match(app, /toastGateDecision\(examActiveRef\.current, action \?\? null\)/);
    assert.match(app, /decision === 'suppress'\) return;/);
    assert.match(app, /deferredToastRef\.current\.enqueue/);
    assert.match(app, /deferredToastRef\.current\.take\(\)/);
    // All three toast render sites (signed-in, signed-out, sr-only
    // status) are gated on the same exam-chrome flag as Barnaby.
    assert.equal(app.match(/toastMessage && !hideExamChrome/g)?.length, 3);
    assert.doesNotMatch(app, /\{toastMessage && \(/);
  });
});

describe('Barnaby: one accessible name per character', () => {
  it('rig inner images are decorative; the root carries the name', () => {
    const rig = read('src/components/BarnabyRig.tsx');
    assert.doesNotMatch(rig, /alt="[^"]+"/, 'no non-empty img alt in the rig');
    assert.match(rig, /decorative\?: boolean;/);
    assert.match(rig, /role=\{decorative \? undefined : 'img'\}/);
    assert.match(rig, /aria-hidden=\{decorative \|\| undefined\}/);
    assert.match(
      rig,
      /Barnaby, BandSprint's study mentor companion \(\$\{exprConfig\.statusLabel\}/
    );
  });

  it('labelled ancestors pass decorative (no button+rig+img triple name)', () => {
    for (const file of [
      'src/components/FloatingBarnaby.tsx', // role="button" Ask Barnaby…
      'src/components/barnaby/BarnabyDockedBadge.tsx', // wake button
      'src/components/common/BarnabyAvatar.tsx', // outer role="img"
      'src/components/BarnabyCompanion.tsx', // Open Ask Barnaby button
    ]) {
      assert.match(read(file), /\n\s+decorative\n/, file);
    }
  });

  it('crest is decorative unless explicitly labelled', () => {
    const crest = read('src/components/common/BarnabyCrest.tsx');
    assert.doesNotMatch(crest, /label = 'Barnaby Eclipse-Star Crest'/);
    assert.match(crest, /aria-hidden=\{label \? undefined : true\}/);
    // Docked-badge fallback crest sits inside the labelled wake
    // button, so it must not carry its own label either.
    const badge = read('src/components/barnaby/BarnabyDockedBadge.tsx');
    assert.doesNotMatch(badge, /<BarnabyCrest[^>]*label=/);
  });
});
