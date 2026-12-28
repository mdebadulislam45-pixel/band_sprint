import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');

// Mobile slice C (360-412px): speaking partner selection/call, coaches and
// exam/practice rooms. Headers wrap instead of clipping Finish/timer,
// dropdowns are full-width shrinkable, palettes scroll inside their strip
// with 44px tiles, and bottom action bars clear the safe area / bottom nav.

test('partner mode/difficulty dropdowns stack full-width on phones', () => {
  const panel = read('src/components/coaches/SpeakingPartnersPanel.tsx');
  // "Part 2 cue card" + "Difficulty Challenge" inline labels overflowed 360px.
  assert.match(panel, /flex w-full min-w-0 flex-col gap-2 min-\[480px\]:flex-row/);
  assert.equal(
    (panel.match(/min-h-\[44px\] w-full min-w-0 max-w-full rounded-xl border border-slate-300/g) || []).length,
    2,
    'both partner selects are w-full/min-w-0'
  );
  assert.match(panel, /text-base sm:text-sm/, '16px select text stops iOS focus zoom');
  // Selection and call stay separate pages; preview voice wiring untouched.
  assert.match(panel, /export const PartnerSelectionPage/);
  assert.match(panel, /export const PartnerCallPage/);
  assert.match(panel, /deliveryProfile: 'partner_conversation'/);
  assert.match(panel, /rate: getPreferredSpeakingRate\(\)/); // saved pace, default 1.0
});

test('partner call: transcript dvh, collapsed corrections, in-flow/sticky ask/send bars', () => {
  const panel = read('src/components/coaches/SpeakingPartnersPanel.tsx');
  const call = read('src/components/coaches/LivePartnerCall.tsx');
  assert.match(panel, /max-h-\[60dvh\] overflow-y-auto/);
  assert.match(call, /max-h-\[50dvh\] overflow-y-auto/);
  assert.ok(!panel.includes('max-h-[70vh]') && !call.includes('max-h-[55vh]'));
  // Correction cards stay collapsed <details> (no open attr) and full-width.
  assert.match(panel, /<details className="ml-0 min-w-0 max-w-full break-words/);
  assert.match(call, /<details key=\{`c\$\{item\.id\}`\} className="ml-0 min-w-0 break-words/);
  assert.ok(!/<details[^>]*\sopen[\s>]/.test(panel + call), 'corrections never render expanded');
  // Bubbles wrap long words instead of forcing horizontal scroll.
  assert.match(call, /min-w-0 max-w-\[85%\] break-words \[overflow-wrap:anywhere\]/);
  // Bottom actions stick above the mobile bottom nav + safe area on
  // tall viewports; short ones (901x500) keep them in flow so they
  // cannot float up over the call controls.
  // Live-call bar sticks on tall viewports only; the partners-panel
  // composer is in-flow (Gemini 7.3) so it can never clip a turn.
  assert.match(call, /\[@media\(min-height:700px\)\]:sticky \[@media\(min-height:700px\)\]:bottom-\[calc\(env\(safe-area-inset-bottom\)\+4\.25rem\)\]/);
  assert.match(panel, /Composer stays in flow after the chat scroll area/);
  assert.doesNotMatch(panel, /\[@media\(min-height:700px\)\]:sticky/);
  // Call controls share the row and may shrink; explain chips are 44px.
  assert.match(call, /flex flex-wrap gap-2 w-full sm:w-auto/);
  assert.match(call, /min-h-\[44px\] min-w-0 flex-1 justify-center/);
  assert.match(call, /min-w-0 flex-1 min-h-\[44px\] rounded-xl border/);
});

test('CD exam header wraps, palette legend yields, footer clears safe area', () => {
  const exam = read('src/components/cdielts/CDIELTSExamMode.tsx');
  // Exit + candidate + timer + volume + options + Finish Test clipped at 360px.
  assert.match(exam, /flex min-h-12 w-full flex-wrap items-center justify-between/);
  assert.ok(!exam.includes('w-full h-12 px-3 sm:px-5 flex items-center justify-between gap-3'));
  assert.match(exam, /hidden min-w-0 truncate text-xs font-semibold min-\[560px\]:block/);
  assert.match(exam, /min-h-11 w-12 min-\[420px\]:w-16 md:w-20/, 'volume slider shrinks on phones');
  // Module tabs scroll in their own strip; Saved/Next stay reachable.
  assert.match(exam, /flex min-w-0 flex-1 items-center gap-1\.5 overflow-x-auto/);
  // ~340px palette legend no longer squeezes the question strip on mobile.
  assert.match(exam, /hidden items-center gap-3 text-\[11px\] shrink-0 lg:flex" aria-label="Question palette legend"/);
  assert.match(exam, /pt-2 pb-\[max\(0\.5rem,env\(safe-area-inset-bottom\)\)\] shrink-0 select-none z-10/);
  // Strict CD exam invariants untouched: practice aids stay gated.
  assert.match(exam, /practiceHelpAllowed && \(/);
  assert.match(exam, /data-testid="exam-paper-locked"/);
});

test('listening/reading/writing/speaking exam rooms fit 360-412px', () => {
  const listening = read('src/components/listening/ListeningExamMockMode.tsx');
  assert.match(listening, /flex min-h-12 w-full flex-wrap items-center justify-between/);
  assert.match(listening, /hidden px-2 py-0\.5 text-\[11px\] font-bold uppercase tracking-wider bg-\[#0F172A\][^"]*min-\[520px\]:inline/);
  assert.match(listening, /w-64 max-w-\[calc\(100vw-1\.25rem\)\] max-h-\[80dvh\]/);
  assert.match(listening, /min-h-11 min-w-11 w-11 h-11 flex items-center justify-center text-xs font-bold tabular-nums/);
  assert.match(listening, /pb-\[max\(0\.5rem,env\(safe-area-inset-bottom\)\)\]/);

  const reading = read('src/components/reading/ReadingExamMockMode.tsx');
  // 1fr/auto/1fr grid clipped Hide/Help/Settings/Submit; flex-wrap on phones.
  assert.match(reading, /flex min-h-12 w-full flex-wrap items-center[^"]*sm:grid sm:grid-cols-\[1fr_auto_1fr\]/);
  assert.match(reading, /w-72 max-w-\[calc\(100vw-1\.25rem\)\] max-h-\[80dvh\]/);
  assert.match(reading, /min-h-11 min-w-11 w-11 h-11 flex items-center justify-center text-\[11px\]/);
  assert.match(reading, /aria-label="Review: flag current question"/);

  const writing = read('src/components/cdielts/CDIELTSWritingExamRoom.tsx');
  assert.match(writing, /flex min-h-12 w-full flex-wrap items-center justify-between/);
  assert.match(writing, /min-h-\[280px\] w-full max-w-\[760px\] flex-1 flex-col space-y-2\.5 sm:min-h-\[360px\]/);
  assert.match(writing, /pb-\[max\(0\.5rem,env\(safe-area-inset-bottom\)\)\]/);

  const speaking = read('src/components/cdielts/CDIELTSSpeakingSuite.tsx');
  assert.match(speaking, /flex min-h-12 w-full flex-wrap items-center justify-between/);
  assert.equal(
    (speaking.match(/min-w-0 max-w-full/g) || []).length >= 3,
    true,
    'speaking contrast/topic selects are shrinkable'
  );
  assert.match(speaking, /\[&>button\]:flex-1 sm:\[&>button\]:flex-none/, 'footer progression button full-width row');
});

test('practice rooms: paper pickers shrink, palettes 44px, headers wrap', () => {
  const lp = read('src/components/listening/ListeningPracticeMode.tsx');
  assert.match(lp, /min-h-\[44px\] min-w-0 flex-1 px-3 py-1\.5[^"]*sm:max-w-\[240px\]/);
  assert.match(lp, /min-h-\[44px\] min-w-0 rounded-lg border text-xs font-mono/);

  const rp = read('src/components/reading/ReadingPracticeMode.tsx');
  assert.match(rp, /min-h-\[44px\] min-w-0 flex-1 px-2\.5 py-1\.5[^"]*sm:max-w-\[230px\]/);
  assert.match(rp, /max-h-\[55dvh\]/);
  assert.match(rp, /min-h-11 min-w-11 w-11 h-11 flex items-center justify-center text-\[11px\]/);
  assert.match(rp, /pb-\[max\(0\.5rem,env\(safe-area-inset-bottom\)\)\]/);

  const sp = read('src/components/speaking/SpeakingPracticeMode.tsx');
  assert.match(sp, /flex min-h-14 w-full flex-wrap items-center justify-between/);
  assert.match(sp, /pb-\[max\(4rem,calc\(env\(safe-area-inset-bottom\)\+4\.25rem\)\)\]/);

  const se = read('src/components/speaking/SpeakingExamMockMode.tsx');
  assert.match(se, /flex min-h-14 w-full flex-wrap items-center justify-between/);
  assert.match(se, /grid grid-cols-2 gap-2 text-xs min-\[480px\]:grid-cols-4/);
});

test('questions, LiveMock and VoiceExaminer bottom bars are reachable', () => {
  const drill = read('src/components/questions/VerifiedDrillPlayer.tsx');
  assert.ok(!drill.includes('min-w-[340px]'), 'chart svg no longer forces sideways scroll');
  assert.match(drill, /h-auto w-full min-w-0 max-w-full select-none/);
  assert.match(drill, /min-h-\[44px\] w-full min-w-0 max-w-full px-3 py-2/);

  const pdf = read('src/components/questions/PrivatePdfExamRoom.tsx');
  assert.ok(!pdf.includes('min-h-[40px]'), 'all tap targets at least 44px');
  assert.match(pdf, /w-full min-w-0 max-w-full min-h-\[44px\]/);
  assert.match(pdf, /min-h-\[46px\] w-full justify-center/);

  const live = read('src/components/LiveMockTest.tsx');
  assert.match(live, /sticky top-16 z-30 flex flex-wrap items-center justify-between/);
  assert.match(live, /flex min-w-0 flex-1 gap-1 overflow-x-auto/);
  assert.match(live, /min-h-\[44px\] shrink-0 whitespace-nowrap px-2\.5 py-1 rounded-xl/);

  const voice = read('src/components/VoiceExaminer.tsx');
  assert.match(voice, /pb-\[max\(0\.75rem,calc\(env\(safe-area-inset-bottom\)\+4\.25rem\)\)\] sm:pb-3/);
});

test('remaining dropdowns in slice are shrinkable and 44px', () => {
  for (const rel of [
    'src/components/cdielts/CDIELTSThemeContainer.tsx',
    'src/components/cdielts/PreExamHardwareCheck.tsx',
    'src/components/writing/SentenceUpgradeClinic.tsx',
    'src/components/speaking/ShadowingPractice.tsx',
  ]) {
    const src = read(rel);
    assert.match(src, /<select[\s\S]{0,400}?min-w-0 max-w-full/, `${rel} select may shrink`);
    assert.match(src, /<select[\s\S]{0,400}?min-h-11|min-h-\[44px\]/, `${rel} select is 44px`);
  }
  // Contrast select was hidden entirely on phones in the hardware check.
  const pre = read('src/components/cdielts/PreExamHardwareCheck.tsx');
  assert.ok(!pre.includes('hidden sm:block'));
  assert.match(pre, /max-h-\[92dvh\]/);
});
