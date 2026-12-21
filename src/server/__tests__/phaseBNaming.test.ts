import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

const DRIFT_LABELS = [
  'Listening Lab',
  'Reading Lab',
  'Writing Lab',
  'Speaking Lab',
  'Speed Reading Lab',
  'Idiom Lab',
  'Spelling Lab',
  'Grammar Lab',
  'Mock Exam Room',
  'AI Evaluation Studio',
  'Daily Sprint Hub',
  'Practice Hub',
  'Learn Hub',
  'Progress Hub',
  'Profile Hub',
  'Learning Library',
  'Command Center'
];

describe('Phase B2 — one name per thing', () => {
  it('navigation and titles use the canonical names', () => {
    const sidebar = read('src/components/navigation/DesktopSidebar.tsx');
    for (const label of [
      'Listening',
      'Reading',
      'Speed Reading',
      'Writing',
      'Speaking',
      'Full Mock Tests',
      'Question Bank',
      'Vocabulary',
      'Idioms',
      'Spelling',
      'Grammar'
    ]) {
      assert.match(sidebar, new RegExp(`label: '${label}'`));
    }
    const header = read('src/components/navigation/AppHeader.tsx');
    assert.match(header, /return 'Full Mock Tests'/);
    assert.match(header, /return 'AI Coach'/);
    assert.match(header, /return 'Daily Sprint'/);
    assert.match(header, /return 'Home'/);
    const router = read('src/router/useAppRouter.ts');
    assert.match(router, /title: 'Full Mock Tests'/);
    assert.match(router, /title: 'AI Coach'/);
    assert.match(router, /title: 'Mistake Vault'/);
  });

  it('no Lab/Studio/Hub/Exam Room drift labels remain in nav, header, router, practice hub', () => {
    for (const rel of [
      'src/components/navigation/DesktopSidebar.tsx',
      'src/components/navigation/AppHeader.tsx',
      'src/components/navigation/MobileSidebarDrawer.tsx',
      'src/components/navigation/BottomNav.tsx',
      'src/router/useAppRouter.ts',
      'src/components/pages/PracticePage.tsx'
    ]) {
      const src = read(rel);
      for (const label of DRIFT_LABELS) {
        assert.ok(!src.includes(label), `${rel} still contains "${label}"`);
      }
      assert.ok(!src.includes('Exam Room'), `${rel} still contains "Exam Room"`);
    }
  });

  it('modes are labelled exactly CD Exam Mock Test and Practice', () => {
    const practice = read('src/components/pages/PracticePage.tsx');
    assert.equal(practice.match(/<span>CD Exam Mock Test<\/span>/g)?.length, 4);
    assert.equal(practice.match(/<span>Practice<\/span>/g)?.length, 4);
    const writing = read('src/components/pages/WritingLabPage.tsx');
    assert.doesNotMatch(writing, /CD Exam Room/);
    assert.match(writing, /CD Exam Mock Test/);
  });
});
