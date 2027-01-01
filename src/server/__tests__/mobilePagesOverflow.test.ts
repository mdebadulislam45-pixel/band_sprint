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
  assert.match(daily, /flex flex-nowrap items-stretch[^"]*overflow-x-auto overscroll-x-contain sm:overflow-visible sm:flex-wrap snap-x/);
  assert.match(daily, /shrink-0 snap-start sm:flex-1 min-w-\[104px\]/);
  // KPI cards: 2-col on phones with the SR tile spanning the full row
  // (3 squeezed columns wrapped "SR Queue (missed exam items)" per word);
  // short label + plain subtext, 3-col restored at sm:.
  assert.match(daily, /grid w-full grid-cols-2 gap-2 min-w-0 \[&>\*\]:min-w-0 sm:grid-cols-3/);
  assert.match(daily, /col-span-2 flex items-center justify-between gap-3 rounded-xl border border-white\/10 bg-\[#0B3833\]/);
  assert.match(daily, /missed exam items · \{queuedQuestions\.length\} queued/);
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
  assert.match(home, /border-\[#A9C2BB\] dark:border-\[#1F8A70\]\/60 p-4 sm:p-5/);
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
  // Clean 2-col grid on phones: Pace full row, then time|toggle and
  // Schedule|Test pairs — no orphan "Test" button; flex row returns at lg:.
  assert.match(daily, /grid w-full min-w-0 grid-cols-2 gap-2 \[&>\*\]:min-w-0 lg:flex lg:w-auto/);
  assert.match(daily, /col-span-2 inline-flex min-h-\[44px\] items-center justify-center/);
  assert.match(daily, /min-h-\[44px\] w-full px-2\.5 py-2 rounded-lg bg-\[#0B3833\]/); // time input tap target
});

test('vocab sprint header stats are clean 2-col cards, tabs snap-scroll', () => {
  const header = read('src/components/vocab/VocabSprintHeader.tsx');
  // Short value + plain subtext per cell; the long honesty copy must not
  // sit in a squeezed monospace column again.
  assert.match(header, /grid grid-cols-2 gap-2 border-t border-indigo-800\/60 pt-3 sm:pt-4 text-left sm:grid-cols-4/);
  assert.match(header, /text-\[11px\] leading-snug text-indigo-200">no due dates, review any time</);
  assert.match(header, /vocabulary only, separate from your main study streak/);
  assert.ok(!header.includes('cards · no due dates'), 'long mono stat line must stay split');
  assert.ok(!header.includes("days'} · vocabulary only"), 'streak value/subtext must stay split');
  // Tabs scroll-snap inside their container; flex-1 squeeze only at sm:+.
  assert.match(header, /snap-x items-center gap-1 overflow-x-auto overscroll-x-contain/);
  assert.match(header, /min-h-\[44px\] shrink-0 snap-start px-3\.5 py-2[^`]*sm:flex-1 sm:shrink/);
  // Action buttons full width on phones.
  assert.match(header, /flex w-full flex-col gap-2\.5 sm:flex-row md:w-auto/);
});

test('pomodoro hub controls stack without orphans at 360px', () => {
  const hub = read('src/components/daily/PomodoroDailySprintHub.tsx');
  // Header actions 2-col grid, quota segmented control full row.
  assert.match(hub, /grid w-full grid-cols-2 gap-2 lg:flex lg:w-auto/);
  assert.match(hub, /order-4 col-span-2 grid w-full grid-cols-2 gap-1/);
  // Timer controls: Start full, Reset|Complete, Full Screen full.
  assert.match(hub, /grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap/);
  assert.equal((hub.match(/col-span-2 flex min-h-\[4[48]px\] w-full items-center justify-center/g) || []).length, 2);
  // Presets own 3-col row, phase/SFX buttons are 44px targets.
  assert.match(hub, /grid w-full grid-cols-3 gap-1\.5 sm:flex sm:w-auto/);
  assert.ok(!hub.includes('px-2.5 py-0.5 rounded-md text-[11px]'), 'phase buttons must stay 44px');
  assert.ok(!hub.includes('px-2 py-0.5 rounded-md'), 'SFX button must stay 44px');
  // Post-Sprint count on its own line under the title.
  assert.match(hub, /block text-xs leading-snug text-\[#566664\][^"]*tabular-nums/);
  // 5-target tabs: last spans the phone row, labels wrap instead of truncate.
  assert.match(hub, /tabIndex === tabs\.length - 1 \? 'col-span-2 sm:col-span-1' : ''/);
  assert.ok(!hub.includes('<span className="truncate">{tab.label}</span>'));
  // Control bar stacks; view toggle is an equal 2-col segmented control.
  assert.match(hub, /flex flex-col gap-2\.5 pt-1 sm:flex-row sm:flex-wrap/);
  assert.match(hub, /grid w-full grid-cols-2 gap-0\.5 p-0\.5 rounded-xl/);
  // Spelling lab tabs snap-scroll, flex-1 only at sm:+.
  assert.match(hub, /shrink-0 snap-start min-h-\[44px\] px-3\.5 py-2[^`]*sm:flex-1 sm:shrink/);
});

test('daily studio tabs use short labels with stacked meta on phones', () => {
  const daily = read('src/components/pages/DailySprintPage.tsx');
  assert.match(daily, /shortLabel: 'Focus'/);
  assert.match(daily, /<span className="sm:hidden">\{tab\.shortLabel\}<\/span>/);
  assert.match(daily, /flex flex-col items-center gap-0\.5 whitespace-nowrap sm:flex-row/);
  const mission = read('src/components/home/DailySprintMissionHub.tsx');
  assert.match(mission, /flex w-full items-center justify-between gap-3 sm:w-auto/);
  assert.match(mission, /min-h-\[44px\] w-full whitespace-nowrap px-3\.5 py-2/);
});
