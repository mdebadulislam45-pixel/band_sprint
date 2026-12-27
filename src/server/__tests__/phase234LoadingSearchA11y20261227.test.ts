import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SEARCHABLE_ROUTES } from '../../router/useAppRouter.ts';
import { PARTNER_SEARCH_INDEX } from '../../utils/partnerSearchIndex.ts';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

// Same token rule as GlobalSearchModal: every query token must appear in
// title/sub/category/keywords/path.
const routeHits = (query: string) => {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  return SEARCHABLE_ROUTES.filter((r) => {
    const haystack = `${r.title} ${r.hub} ${r.keywords || ''} ${r.path}`.toLowerCase();
    return tokens.every((t) => haystack.includes(t));
  }).map((r) => r.path);
};

test('global search: "exam room" finds the CD exam rooms and full mocks', () => {
  const hits = routeHits('exam room');
  for (const p of [
    '/practice/listening/exam',
    '/practice/reading/exam',
    '/practice/writing/exam',
    '/practice/speaking/exam',
    '/practice/mock-tests'
  ]) {
    assert.ok(hits.includes(p), `exam room should find ${p}, got ${hits.join(',')}`);
  }
  const modal = read('src/components/modals/GlobalSearchModal.tsx');
  assert.match(modal, /id: 'cmd_exam_rooms'/);
});

test('global search: install / settings / barnaby / voice are indexed', () => {
  assert.ok(routeHits('install').includes('/profile/settings'));
  assert.ok(routeHits('settings').includes('/profile/settings'));
  assert.ok(routeHits('barnaby').includes('/profile/settings'));
  assert.ok(routeHits('barnaby').includes('/practice/ai-tools'));
  assert.ok(routeHits('voice').includes('/profile/settings'));
  assert.ok(routeHits('home').includes('/home'), 'Home route must be searchable');
  const modal = read('src/components/modals/GlobalSearchModal.tsx');
  for (const id of ['cmd_install', 'cmd_settings', 'cmd_barnaby']) {
    assert.match(modal, new RegExp(`id: '${id}'`), id);
  }
  // Install lands where the real PWAInstallButton lives (Profile settings
  // renders AccentAndVoiceStudioPanel, which contains the install button).
  assert.match(read('src/components/pages/ProfilePage.tsx'), /AccentAndVoiceStudioPanel/);
  assert.match(
    read('src/components/profile/AccentAndVoiceStudioPanel.tsx'),
    /<PWAInstallButton/
  );
  // Home is no longer excluded from route results.
  assert.doesNotMatch(modal, /'\/learn\/study-plan', '\/home'/);
});

test('global search: every partner is findable by first and last name', () => {
  for (const p of PARTNER_SEARCH_INDEX) {
    const parts = p.name.replace(/^(Dr\.|Prof\.|Grandpa)\s+/, '').split(/\s+/);
    for (const part of parts) {
      assert.ok(
        `${p.name} ${p.title} ${p.accent}`.toLowerCase().includes(part.toLowerCase()),
        `${part} -> ${p.name}`
      );
    }
  }
});

test('global search keyboard: trap, Escape anywhere, options not tab stops', () => {
  const modal = read('src/components/modals/GlobalSearchModal.tsx');
  assert.match(modal, /useExamDialogFocusTrap\(isOpen\)/);
  assert.match(modal, /data-focus-trap-dialog="true"/);
  assert.match(modal, /window\.addEventListener\('keydown', onKey\)/);
  assert.match(modal, /scrollIntoView\(\{ block: 'nearest' \}\)/);
  assert.equal((modal.match(/tabIndex=\{-1\}/g) || []).length >= 2, true);
  assert.match(modal, /aria-activedescendant/);
  assert.match(modal, /role="status" aria-live="polite" className="sr-only"/);
  const hook = read('src/hooks/useExamDialogFocusTrap.ts');
  assert.match(hook, /\[data-exam-dialog\], \[data-focus-trap-dialog\]/);
});

test('mobile drawer traps Tab inside the aria-modal dialog', () => {
  const drawer = read('src/components/navigation/MobileSidebarDrawer.tsx');
  assert.match(drawer, /drawerRef/);
  assert.match(drawer, /e\.key !== 'Tab' \|\| !drawerRef\.current/);
  assert.match(drawer, /aria-modal="true"/);
});

test('contrast: dark slate-500/600 text is lifted to AA on dark surfaces', () => {
  const css = read('src/index.css');
  assert.match(css, /\.dark \.dark\\:text-slate-500,\s*\n\.dark \.dark\\:text-slate-600 \{\s*\n\s*color: #7E9E98;/);
  // #7E9E98 on #11201E is ~5.7:1; the old #566664 was ~2.8:1.
  const lum = (hex: string) => {
    const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
  const ratio = (a: string, b: string) => {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
  };
  assert.ok(ratio('#7E9E98', '#11201E') >= 4.5, String(ratio('#7E9E98', '#11201E')));
  assert.ok(ratio('#566664', '#11201E') < 4.5);
});

test('route loading skeleton names the route; error label reads correctly', () => {
  const app = read('src/App.tsx');
  assert.match(app, /<PageLoader label=\{routeInfo \? `Loading \$\{routeInfo\.title\}…` : 'Loading…'\} \/>/);
  assert.match(app, /label=\{routeInfo \? `\$\{routeInfo\.title\} page` : 'page'\}/);
  assert.doesNotMatch(app, /label="this page"/);
  const loader = read('src/components/common/LoadingStates.tsx');
  assert.match(loader, /data-testid="page-loader-skeleton"/);
  assert.match(loader, /aria-busy="true"/);
  assert.match(loader, /PAGE_LOADER_SLOW_MS = 13_000/);
});
