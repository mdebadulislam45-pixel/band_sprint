import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import {
  buildLeaderboard,
  decodeShareSummary,
  encodeShareSummary,
  referralCodeFor,
  sanitizeAccessibilityPrefs,
  sanitizeShareSummary,
  ShareSummary,
  UI_STRINGS
} from '../../utils/community';

const repoRoot = path.resolve(process.cwd());
const self: ShareSummary = {
  v: 1, name: 'Imran', streakDays: 6, totalXp: 420,
  latestOverallBand: 6.5, bestOverallBand: 7, completedFullMocks: 3,
  targetBand: 7.5, daysUntilExam: 21, generatedAt: 1700000000000
};

describe('Wave C share summaries', () => {
  it('round-trips through encode/decode, including Bangla names and full URLs', () => {
    const bn = { ...self, name: 'ইমরান হোসেন' };
    const code = encodeShareSummary(bn);
    assert.deepEqual(decodeShareSummary(code), bn);
    assert.deepEqual(
      decodeShareSummary(`https://band-sprint.onrender.com/progress/community?share=${code}`),
      bn
    );
  });

  it('rejects garbage and sanitizes hostile values', () => {
    assert.equal(decodeShareSummary('not a code!!'), null);
    assert.equal(decodeShareSummary(''), null);
    const clean = sanitizeShareSummary({ name: 'X'.repeat(100), streakDays: -5, totalXp: 1e12, latestOverallBand: 42, bestOverallBand: 6.3 });
    assert.ok(clean);
    assert.equal(clean!.name.length, 40);
    assert.equal(clean!.streakDays, 0);
    assert.equal(clean!.latestOverallBand, null);
    assert.equal(clean!.bestOverallBand, 6.5);
    assert.equal(sanitizeShareSummary({ name: '' }), null);
  });

  it('leaderboard is self + imported friends only, sorted by XP', () => {
    const friend = { ...self, name: 'Rahim', totalXp: 900 };
    const board = buildLeaderboard(self, [friend]);
    assert.equal(board.length, 2);
    assert.equal(board[0].name, 'Rahim');
    assert.equal(board[1].isSelf, true);
    assert.equal(buildLeaderboard(self, []).length, 1);
  });

  it('referral codes are stable and non-identifying', () => {
    assert.equal(referralCodeFor('usr_123', 'Imran'), referralCodeFor('usr_123', 'Imran'));
    assert.match(referralCodeFor('usr_123', 'Imran'), /^BS-[A-Z0-9]{6}$/);
    assert.notEqual(referralCodeFor('usr_123'), referralCodeFor('usr_999'));
  });
});

describe('Wave C accessibility + language', () => {
  it('sanitizes prefs and ships Bangla strings', () => {
    const clean = sanitizeAccessibilityPrefs({ fontScale: 3, uiLanguage: 'fr', reduceMotion: true });
    assert.equal(clean.fontScale, 1);
    assert.equal(clean.uiLanguage, 'en');
    assert.equal(clean.reduceMotion, true);
    assert.match(UI_STRINGS.bn.community, /রিপোর্ট/);
    const css = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');
    assert.match(css, /bandsprint-reduce-motion/);
    assert.match(css, /bandsprint-high-contrast/);
    const main = fs.readFileSync(path.join(repoRoot, 'src/main.tsx'), 'utf8');
    assert.match(main, /applyAccessibilityPrefs\(loadAccessibilityPrefs\(\)\)/);
  });

  it('community page is honest: no fake users, no fabricated report', () => {
    const page = fs.readFileSync(path.join(repoRoot, 'src/components/pages/CommunityPage.tsx'), 'utf8');
    assert.match(page, /No invented users or ranks/);
    assert.match(page, /we will not fabricate one/);
    assert.match(page, /exportScorecardPdf/);
    assert.match(page, /exportAnalyticsReportPdf/);
    const app = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
    assert.match(app, /case '\/progress\/community'/);
    const search = fs.readFileSync(path.join(repoRoot, 'src/components/modals/GlobalSearchModal.tsx'), 'utf8');
    assert.match(search, /searchFeatures\(query, 30\)/); // coaches/community via catalog
    const sitemap = fs.readFileSync(path.join(repoRoot, 'public/sitemap.xml'), 'utf8');
    assert.match(sitemap, /learn\/coaches/);
    // /progress/* is a personal, robots-disallowed surface: the served
    // (generated) sitemap excludes it, so the static copy must too.
    assert.doesNotMatch(sitemap, /progress\/community/);
  });
});
