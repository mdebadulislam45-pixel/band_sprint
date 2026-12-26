import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');

// Mobile slice B (360-412px): tabs/chips/cards/tables on Home, Practice,
// Learn, Progress, Profile, Vocabulary and Daily must not force horizontal
// page overflow. Tab/chip rows scroll inside themselves (snap, no visible
// scrollbar); cards shrink their padding on phones and restore it at sm:.

test('practice library tablists scroll instead of overflowing at 360px', () => {
  const lib = read('src/components/practice/TestPaperLibrary.tsx');
  // "CD Exam Mock Test" + "Practice (with help)" and the
  // Academic / General Training / All track tabs are wider than 360px.
  assert.match(lib, /aria-label="Library mode" className="flex max-w-full overflow-x-auto snap-x/);
  assert.match(lib, /flex gap-2 max-w-full overflow-x-auto snap-x[^"]*" role="tablist" aria-label="Track"/);
  assert.match(lib, /shrink-0 snap-start whitespace-nowrap min-h-\[44px\] px-3 sm:px-4/);
});

test('daily studio tabs and KPI cards fit a 360px viewport', () => {
  const daily = read('src/components/pages/DailySprintPage.tsx');
  assert.match(daily, /flex flex-nowrap sm:flex-wrap[^"]*overflow-x-auto sm:overflow-visible snap-x/);
  assert.match(daily, /shrink-0 snap-start sm:flex-1 min-w-\[132px\]/);
  // 3 KPI cards: tighter mobile padding, cells may shrink and wrap
  // (the "SR Queue (missed exam items)" label used to squeeze the row).
  assert.match(daily, /grid grid-cols-3 gap-2 sm:gap-2\.5 min-w-0 \[\&>\*\]:min-w-0/);
  assert.match(daily, /px-2\.5 sm:px-3\.5 py-3 rounded-xl bg-\[#0B3833\] break-words/);
});

test('learn and progress tab rows scroll with snap on mobile', () => {
  const guide = read('src/components/learn/QuestionTypeBanglaGuide.tsx');
  assert.match(guide, /flex flex-nowrap sm:flex-wrap[^"]*overflow-x-auto sm:overflow-visible snap-x/);
  const tips = read('src/components/learn/BilingualTipsAndTricksPanel.tsx');
  assert.match(tips, /max-w-full min-w-0 overflow-x-auto snap-x[^"]*\[scrollbar-width:none\]/);
  const progress = read('src/components/pages/ProgressPage.tsx');
  assert.match(progress, /inline-flex max-w-full overflow-x-auto snap-x \[scrollbar-width:none\]/);
  const roadmap = read('src/components/progress/GuidedStudyRoadmapPanel.tsx');
  assert.match(roadmap, /flex flex-nowrap sm:flex-wrap[^"]*overflow-x-auto sm:overflow-visible snap-x/);
});

test('profile long name/email wrap and achievements tabs scroll', () => {
  const profile = read('src/components/pages/ProfilePage.tsx');
  assert.match(profile, /text-2xl sm:text-3xl font-bold text-white tracking-tight break-words/);
  assert.match(profile, /break-all">\{safeEmail\}/);
  assert.match(profile, /p-4 sm:p-8 shadow-xs/); // subpage card padding shrinks on phones
  const panel = read('src/components/profile/BandSprintAchievementsPanel.tsx');
  assert.match(panel, /inline-flex flex-nowrap sm:flex-wrap max-w-full overflow-x-auto sm:overflow-visible snap-x/);
  assert.match(panel, /w-full min-w-0 sm:w-40/); // level progress bar no longer fixed w-40 in a gap-6 row
});

test('vocabulary chip rows scroll, flip classes and phrase modal stay intact', () => {
  const deck = read('src/components/VocabDeck.tsx');
  assert.match(deck, /flex-nowrap sm:flex-wrap gap-0\.5 max-w-full overflow-x-auto sm:overflow-visible snap-x/);
  assert.equal((deck.match(/max-w-full overflow-x-auto snap-x/g) || []).length >= 3, true);
  // Locked behaviour from earlier waves must survive this slice.
  assert.match(deck, /vocab-flip-face vocab-flip-face--front/);
  assert.match(deck, /vocab-flip-face vocab-flip-face--back/);
  const phrases = read('src/components/vocab/PhrasesView.tsx');
  assert.match(phrases, /max-h-\[calc\(100dvh-1\.5rem\)\] sm:max-h-\[calc\(100dvh-2rem\)\]/);
  const review = read('src/components/vocab/ReviewSessionView.tsx');
  // Mastery labels ("NOT MASTERED" etc.) get 2 columns on phones, not 4.
  assert.match(review, /grid grid-cols-2 sm:grid-cols-4/);
});

test('home cards shrink padding and dense grids may shrink on mobile', () => {
  const home = read('src/components/HomeDashboard.tsx');
  assert.match(home, /border-\[#1F8A70\]\/40 p-4 sm:p-7/);
  const heatmap = read('src/components/home/PracticeHeatmap.tsx');
  // The 480px heatmap stays, but only inside its own scroller.
  assert.match(heatmap, /max-w-full overflow-x-auto snap-x \[scrollbar-width:none\][^"]*">\s*\{viewMode === 'github'/);
  assert.match(heatmap, /min-w-\[480px\]/);
  const donut = read('src/components/home/ProgressDonutCard.tsx');
  assert.match(donut, /grid grid-cols-4 gap-1 sm:gap-1\.5 pt-1 min-w-0/);
  const coach = read('src/components/home/AISmartCoachCard.tsx');
  assert.match(coach, /flex flex-nowrap sm:flex-wrap[^"]*overflow-x-auto sm:overflow-visible snap-x/);
});

test('no undefined scrollbar-none utility remains in the mobile slice', () => {
  // scrollbar-none is not defined in index.css or Tailwind core, so rows
  // using it showed a visible scrollbar; the arbitrary-property form works.
  const dirs = ['home', 'practice', 'learn', 'progress', 'profile', 'daily', 'vocab'];
  for (const dir of dirs) {
    const base = path.join(process.cwd(), 'src/components', dir);
    for (const name of fs.readdirSync(base)) {
      if (!name.endsWith('.tsx')) continue;
      const src = fs.readFileSync(path.join(base, name), 'utf-8');
      assert.ok(!src.includes('scrollbar-none'), `${dir}/${name} still uses scrollbar-none`);
    }
  }
});

test('daily reminder controls wrap inside the card at 360px', () => {
  const daily = read('src/components/pages/DailySprintPage.tsx');
  assert.match(daily, /flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:shrink-0/);
});
