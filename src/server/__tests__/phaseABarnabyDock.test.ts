import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('Phase A6 — Barnaby dock, dismiss, single instance', () => {
  it('docked Barnaby is present on Progress too (only exam/hidden/dismissed unmount)', () => {
    const floating = read('src/components/FloatingBarnaby.tsx');
    assert.doesNotMatch(floating, /isProgressRoute/);
    assert.match(floating, /present on every other route, including\s*\n\s*\/\/ Progress\./);
    const progress = read('src/components/pages/ProgressPage.tsx');
    assert.match(progress, /<AITutorWidget/);
  });

  it('has a clear always-visible dismiss that stays dismissed for the session', () => {
    const floating = read('src/components/FloatingBarnaby.tsx');
    assert.match(floating, /data-testid="floating-barnaby-dismiss"/);
    assert.match(floating, /Hide Barnaby for this session/);
    assert.match(floating, /dismissForSession/);
    const config = read('src/components/barnaby/barnabyFloatingConfig.ts');
    assert.match(config, /SESSION_DISMISSED_STORAGE_KEY/);
    assert.match(config, /sessionStorage\.setItem\(SESSION_DISMISSED_STORAGE_KEY, 'true'\)/);
  });

  it('message bubble waits instead of covering interactive or protected content', () => {
    const bubble = read('src/components/barnaby/BarnabyMicroBubble.tsx');
    assert.match(bubble, /isObstructing/);
    assert.match(read('src/components/barnaby/barnabyGuard.ts'), /data-barnaby-protect/);
    assert.match(bubble, /BUBBLE_OBSTRUCTION_SELECTOR/);
    assert.match(bubble, /visible && text && !isObstructing/);
    assert.match(bubble, /max-w-\[min\(248px,calc\(100vw-24px\)\)\]/);
  });
});
