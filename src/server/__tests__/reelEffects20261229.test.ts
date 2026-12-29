import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('reel effects layer', () => {
  const css = read('src/index.css');
  const header = read('src/components/navigation/AppHeader.tsx');
  const search = read('src/components/modals/GlobalSearchModal.tsx');
  const app = read('src/App.tsx');

  it('search expands in header and morphs open from its corner', () => {
    assert.match(header, /bs-search-expand/);
    assert.match(search, /bs-search-morph/);
    assert.match(css, /@keyframes bs-search-morph-in/);
    assert.match(header, /bs-shared-search-icon/);
    assert.match(search, /bs-shared-search-icon/);
  });

  it('skeleton handoff, liquid fill, magnetic press, hover lift', () => {
    assert.match(read('src/components/common/LoadingStates.tsx'), /bs-skeleton-handoff/);
    assert.match(header, /bs-liquid-btn/);
    assert.match(read('src/components/home/SmartNextActionCard.tsx'), /bs-liquid-btn/);
    assert.match(read('src/components/home/SmartNextActionCard.tsx'), /bs-hover-lift/);
    const premium = read('src/components/common/PremiumEffects.tsx');
    assert.match(premium, /bs-magnetic-cta/);
    assert.match(premium, /pressed \? 0\.97 : 1/);
    assert.match(css, /\.bs-liquid-btn::before/);
  });

  it('origin menu and theme toggle slide', () => {
    assert.match(header, /bs-origin-menu/);
    assert.match(header, /bs-theme-slide/);
    assert.match(css, /transform-origin: calc\(100% - 1\.4rem\) 0/);
    assert.match(css, /\.bs-theme-slide\.is-dark \.bs-theme-slide-knob/);
  });

  it('animated toast check, shared element, success stagger', () => {
    assert.match(app, /AnimatedToastCheck/);
    assert.match(app, /bs-success-stagger/);
    assert.match(read('src/components/ui/SharedTabPill.tsx'), /bs-shared-element/);
    assert.match(read('src/components/ui/SharedTabPill.tsx'), /layoutId=\{group\}/);
    assert.match(css, /bs-toast-check-tick/);
    assert.match(css, /\.bs-success-stagger > \*:nth-child\(2\)/);
  });

  it('annotation highlight sweeps in practice and exam reading', () => {
    assert.match(read('src/components/reading/ReadingPracticeMode.tsx'), /bs-annotation-highlight/);
    assert.match(read('src/components/reading/ReadingExamMockMode.tsx'), /bs-annotation-highlight/);
    assert.match(css, /@keyframes bs-annotation-sweep/);
  });

  it('reduced motion, in-app toggle and exam-quiet still the layer', () => {
    assert.match(css, /prefers-reduced-motion: reduce[\s\S]*bs-search-morph/);
    assert.match(css, /bandsprint-reduce-motion \.bs-origin-menu/);
    assert.match(css, /bs-exam-quiet \.bs-annotation-highlight/);
    assert.match(css, /bs-exam-quiet \.bs-liquid-btn::before/);
  });
});
