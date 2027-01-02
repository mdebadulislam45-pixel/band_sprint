import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FEATURE_CATALOG,
  FEATURE_GROUPS,
  FINDER_FEATURES,
  searchFeatures
} from '../../navigation/featureCatalog.ts';
import { SEARCHABLE_ROUTES, isKnownRoute } from '../../router/useAppRouter.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('feature catalog = route inventory', () => {
  it('covers every searchable route exactly once, grouped, no dead links', () => {
    const catalogPaths = FEATURE_CATALOG.map((entry) => entry.path);
    assert.equal(new Set(catalogPaths).size, catalogPaths.length, 'duplicate catalog path');
    assert.deepEqual(
      [...catalogPaths].sort(),
      SEARCHABLE_ROUTES.map((route) => route.path).sort(),
      'catalog must equal searchable routes'
    );
    const groupIds = new Set(FEATURE_GROUPS.map((group) => group.id));
    for (const entry of FEATURE_CATALOG) {
      assert.ok(isKnownRoute(entry.path), entry.path);
      assert.ok(groupIds.has(entry.group), entry.path);
      assert.ok(entry.label.length > 2, entry.path);
      assert.ok(/[\u0980-\u09FF]/.test(entry.bangla), `Bangla subtitle: ${entry.path}`);
      assert.ok(entry.description.length > 10, entry.path);
      assert.ok(entry.keywords.length > 10, entry.path);
    }
    // Finder cards: each non-hub feature once.
    const finderPaths = FINDER_FEATURES.map((entry) => entry.path);
    assert.equal(new Set(finderPaths).size, finderPaths.length);
    assert.ok(FINDER_FEATURES.every((entry) => !entry.hub));
  });

  it('groups are the plain IA students asked for', () => {
    assert.deepEqual(
      FEATURE_GROUPS.map((group) => group.label),
      ['Start Here', 'Daily Sprint', 'Exam', 'Practice', 'Learn', 'Progress', 'Account & Help']
    );
    const groupOf = (p: string) => FEATURE_CATALOG.find((e) => e.path === p)?.group;
    assert.equal(groupOf('/learn/daily-sprint'), 'daily');
    assert.equal(groupOf('/practice/mock-tests'), 'exam');
    assert.equal(groupOf('/practice/listening/practice'), 'practice');
    assert.equal(groupOf('/learn/synonyms'), 'learn');
    assert.equal(groupOf('/learn/coaches/partners'), 'practice');
    assert.equal(groupOf('/progress/mistakes'), 'progress');
    assert.equal(groupOf('/profile/settings'), 'account');
  });
});

describe('feature search keywords', () => {
  const paths = (query: string) => searchFeatures(query).map((entry) => entry.path);

  it('plain-English queries find the right feature first', () => {
    assert.ok(paths('word meaning').slice(0, 3).includes('/learn/vocabulary'));
    assert.ok(paths('word meaning').slice(0, 3).includes('/learn/synonyms'));
    assert.equal(paths('sentence')[0], '/learn/sentence-structures');
    assert.equal(paths('synonym')[0], '/learn/synonyms');
    assert.equal(paths('speaking partner')[0], '/learn/coaches/partners');
    assert.equal(paths('install app')[0], '/profile/settings');
    assert.equal(paths('mock test')[0], '/practice/mock-tests');
    assert.equal(paths('mistakes')[0], '/progress/mistakes');
    assert.equal(paths('barnaby')[0], '/practice/ai-tools');
    assert.ok(paths('exam').includes('/practice/listening/exam'));
  });

  it('Bangla queries find features', () => {
    assert.equal(paths('বানান')[0], '/learn/spelling');
    assert.equal(paths('সমার্থক')[0], '/learn/synonyms');
    assert.equal(paths('বাক্য')[0], '/learn/sentence-structures');
    assert.ok(paths('শব্দের অর্থ').includes('/learn/vocabulary'));
    assert.equal(paths('সাহায্য')[0], '/support');
  });
});

describe('every surface reads the one catalog', () => {
  it('search, sidebar, drawer, finder and header are catalog-driven', () => {
    const modal = read('src/components/modals/GlobalSearchModal.tsx');
    assert.match(modal, /searchFeatures\(query, 30\)/);
    assert.doesNotMatch(modal, /quickCommands/);
    assert.match(read('src/components/navigation/DesktopSidebar.tsx'), /FEATURE_CATALOG\.filter/);
    assert.match(read('src/components/navigation/MobileSidebarDrawer.tsx'), /FEATURE_GROUPS\.map/);
    const finder = read('src/components/home/FeatureFinder.tsx');
    assert.match(finder, /FINDER_FEATURES/);
    assert.match(finder, /data-testid="feature-finder"/);
    assert.match(read('src/components/HomeDashboard.tsx'), /<FeatureFinder/);
    assert.match(read('src/components/navigation/AppHeader.tsx'), /featureByPath/);
  });

  it('start-here tour is dismissible, per user, never blocking', () => {
    const finder = read('src/components/home/FeatureFinder.tsx');
    assert.match(finder, /bandsprint_start_here_dismissed_/);
    assert.match(finder, /Dismiss start here guide/);
    assert.match(finder, /\/learn\/daily-sprint/);
    assert.match(finder, /\/practice\/mock-tests/);
    assert.doesNotMatch(finder, /fixed inset-0/);
  });

  it('learn hub reaches every learn tool with counts and selectors', () => {
    const learn = read('src/components/pages/LearnPage.tsx');
    for (const p of [
      '/learn/vocabulary', '/learn/phrases', '/learn/idioms', '/learn/synonyms',
      '/learn/sentence-structures', '/learn/collocations', '/learn/grammar',
      '/learn/spelling', '/learn/shadowing', '/learn/model-answers',
      '/learn/band-descriptors', '/learn/diagnostic', '/learn/study-plan',
      '/learn/coaches', '/learn/coaches/partners', '/learn/bangla-guide',
      '/learn/beginner-101', '/learn/slide-guide', '/learn/task1-visualizer',
      '/learn/argument-matrix', '/learn/daily-sprint'
    ]) {
      assert.ok(learn.includes(`'${p}'`), `Learn hub missing ${p}`);
    }
    assert.match(learn, /SynonymDailyCountSelector/);
    assert.match(learn, /SentenceStructureDailyCountSelector/);
    assert.match(learn, /SYNONYM_GROUP_COUNT/);
    assert.match(learn, /SENTENCE_STRUCTURE_COUNT/);
  });

  it('finder keeps 44px targets and no cursor follower', () => {
    const finder = read('src/components/home/FeatureFinder.tsx');
    assert.match(finder, /min-h-\[44px\]/);
    assert.doesNotMatch(finder, /CursorFollower|cursor-follower/);
  });
});
