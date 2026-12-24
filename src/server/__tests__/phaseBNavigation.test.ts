import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('Phase B1 — five destinations, no nav duplication', () => {
  it('desktop sidebar pins the five destinations; sub-items scroll below', () => {
    const sidebar = read('src/components/navigation/DesktopSidebar.tsx');
    for (const label of ['Home', 'Practice', 'Learn', 'Progress', 'Profile']) {
      assert.match(sidebar, new RegExp(`label: '${label}'`));
    }
    // Destinations are a pinned (shrink-0) block; sub-items live in their own
    // scroll region so expanding a hub never pushes a destination out of view.
    assert.match(sidebar, /aria-label="Main Destinations"/);
    assert.match(sidebar, /className="shrink-0 px-5 pt-4 space-y-1\.5"/);
    assert.match(sidebar, /flex-1 overflow-y-auto overscroll-contain sidebar-scroll/);
    assert.match(sidebar, /data-testid=\{`desktop-subnav-\$\{activeDestination\.id\}`\}/);
  });

  it('desktop sidebar has no Quick Access duplication block', () => {
    const sidebar = read('src/components/navigation/DesktopSidebar.tsx');
    assert.doesNotMatch(sidebar, /Quick Access/);
    assert.doesNotMatch(sidebar, /sidebar-quick-/);
    assert.doesNotMatch(sidebar, /Pomodoro/);
    // Mistake Vault appears once: inside Progress sub-items.
    assert.equal(sidebar.match(/Mistake Vault/g)?.length, 1);
    assert.match(sidebar, /\{ label: 'Mistake Vault', path: '\/progress\/saved' \}/);
  });

  it('top bar has no Daily Sprint or Mistake Vault duplicates', () => {
    const header = read('src/components/navigation/AppHeader.tsx');
    assert.doesNotMatch(header, /header-daily-sprint-btn/);
    assert.doesNotMatch(header, /header-mistake-vault-btn/);
    assert.doesNotMatch(header, /Open Mistake Vault/);
  });

  it('mobile drawer lists exactly the five destinations', () => {
    const drawer = read('src/components/navigation/MobileSidebarDrawer.tsx');
    const routes = [...drawer.matchAll(/route: '([^']+)'/g)].map((m) => m[1]);
    assert.deepEqual(routes.slice(0, 5), ['/', '/practice', '/learn', '/progress', '/profile']);
    assert.ok(routes.includes('/learn/coaches'), 'coaches shortcut keeps nav context');
    assert.doesNotMatch(drawer, /Pomodoro Daily Sprint/);
    assert.doesNotMatch(drawer, /Mistake Vault/);
  });

  it('practice hub no longer duplicates Pomodoro or AI tools', () => {
    const practice = read('src/components/pages/PracticePage.tsx');
    assert.doesNotMatch(practice, /Daily Sprint Hub/);
    assert.doesNotMatch(practice, /AI Evaluation Studio/);
    // Phase F: one Full Mock CTA in the header, no duplicate card.
    assert.match(practice, /Start a Full Mock Test/);
    assert.doesNotMatch(practice, /title: 'Full Mock Tests'/);
    assert.match(practice, /title: 'Question Bank'/);
  });

  it('AI tools have one entry point: the AI Coach card on Home', () => {
    const coach = read('src/components/home/AISmartCoachCard.tsx');
    assert.match(coach, /data-testid="coach-open-ai-tools"/);
    assert.match(coach, /onNavigate\('\/practice\/ai-tools'\)/);
  });

  it('every existing route still resolves (deep links do not break)', () => {
    const router = read('src/router/useAppRouter.ts');
    for (const route of [
      '/learn/daily-sprint',
      '/practice/sprint',
      '/practice/ai-tools',
      '/progress/saved',
      '/practice/mock-tests',
      '/practice/question-bank',
      '/practice/speed-reading'
    ]) {
      assert.ok(router.includes(`'${route}':`), `route ${route} missing`);
    }
  });
});
