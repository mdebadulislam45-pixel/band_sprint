import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isCdExamPath } from '../../router/useAppRouter';
import { isCdExamPath as guardIsCdExamPath } from '../../components/barnaby/barnabyGuard';
import {
  isBarnabyResting,
  shouldWakeOnInteraction,
  wakeBarnabySleep,
} from '../../components/barnaby/barnabyFloatingConfig';
import {
  formatResumeTimer,
  resumeDeadlineFromSession,
  resumeRemainingSec,
} from '../../lib/testPaperLibrary';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('Barnaby wake on interaction — never stuck sleeping', () => {
  it('resting covers bored, sleeping phase, deep sleep and session bored', () => {
    assert.equal(isBarnabyResting({ autonomousPhase: 'settling', isDeepSleeping: false, isSessionBored: false }), false);
    assert.equal(isBarnabyResting({ autonomousPhase: 'bored', isDeepSleeping: false, isSessionBored: false }), true);
    assert.equal(isBarnabyResting({ autonomousPhase: 'sleeping', isDeepSleeping: false, isSessionBored: false }), true);
    assert.equal(isBarnabyResting({ autonomousPhase: 'settling', isDeepSleeping: true, isSessionBored: false }), true);
    assert.equal(isBarnabyResting({ autonomousPhase: 'settling', isDeepSleeping: false, isSessionBored: true }), true);
  });

  it('interaction wakes every resting state; Focus Mode is the only exception', () => {
    const sleeping = { autonomousPhase: 'sleeping' as const, isDeepSleeping: true, isSessionBored: true };
    assert.equal(shouldWakeOnInteraction(sleeping, false), true);
    assert.equal(shouldWakeOnInteraction(sleeping, true), false);
    assert.deepEqual(wakeBarnabySleep(sleeping), {
      autonomousPhase: 'settling',
      isDeepSleeping: false,
      isSessionBored: false,
    });
    // Non-resting phases are preserved by a wake.
    assert.equal(
      wakeBarnabySleep({ autonomousPhase: 'paw_licking', isDeepSleeping: false, isSessionBored: false }).autonomousPhase,
      'paw_licking'
    );
  });

  it('hover, petting, pointer-down and page activity all wake (source wiring)', () => {
    const floating = read('src/components/FloatingBarnaby.tsx');
    // Hover was bored-only; petting returned while sleeping.
    assert.match(floating, /const handleHoverWake[\s\S]{0,400}shouldWakeOnInteraction/);
    assert.match(floating, /handlePettingPointerMove[\s\S]{0,600}shouldWakeOnInteraction/);
    assert.doesNotMatch(floating, /if \(autonomousPhase === 'bored'\) \{\s+registerActivity\(\);\s+\}\s+\}, \[autonomousPhase, registerActivity\]\)/);
    // Pointer-down wakes immediately, not only on tap release.
    assert.match(floating, /handleRootPointerDown[\s\S]{0,200}registerActivity\(\)/);
    // Page activity clears the autonomous sleeping phase, not just deep sleep.
    assert.match(
      floating,
      /const onWindowActivity[\s\S]{0,900}prev === 'bored' \|\| prev === 'sleeping' \? 'settling' : prev/
    );
    // Wake listeners run while docked; wheel + tab-return count as interaction.
    assert.doesNotMatch(floating, /isFocusModeActive \|\| isMinimized\) return;\s+\n\s+const onWindowActivity/);
    assert.match(floating, /addEventListener\('wheel', onWindowActivity/);
    assert.match(floating, /visibilitychange', onVisibilityReturn/);
    // Docking clears sleep flags; sleeping phase timer survives guards.
    assert.match(floating, /const toggleMinimized[\s\S]{0,700}setIsDeepSleeping\(false\)/);
    assert.match(floating, /if \(autonomousPhase === 'sleeping'\) \{[\s\S]{0,700}SLEEP_PHASE_DURATION_MS/);
    // Docked badge hover/focus wakes.
    assert.match(floating, /onHoverWake=\{handleHoverWake\}/);
    const badge = read('src/components/barnaby/BarnabyDockedBadge.tsx');
    assert.match(badge, /onPointerEnter=\{onHoverWake\}/);
    assert.match(badge, /onFocus=\{onHoverWake\}/);
  });
});

describe('CD exam routes — Barnaby and duplicate chrome hidden', () => {
  it('isCdExamPath covers every skill exam route incl. Writing, not lobby/practice', () => {
    for (const p of [
      '/practice/listening/exam',
      '/practice/reading/exam',
      '/practice/writing/exam',
      '/practice/speaking/exam',
      '/practice/writing/exam/',
      '/practice/reading/exam/section-2',
    ]) {
      assert.equal(isCdExamPath(p), true, p);
      assert.equal(guardIsCdExamPath(p), true, p);
    }
    for (const p of [
      '/',
      '/practice',
      '/practice/mock-tests',
      '/practice/listening',
      '/practice/listening/practice',
      '/practice/writing/practice',
      '/learn/vocabulary',
    ]) {
      assert.equal(isCdExamPath(p), false, p);
    }
  });

  it('App hides header chrome and Barnaby in exam routes and active overlays', () => {
    const app = read('src/App.tsx');
    assert.match(app, /const hideExamChrome = isCdExamPath\(currentPath\) \|\| globalExamActive/);
    assert.match(app, /\{!hideExamChrome && \(\s+<AppHeader/);
    // Barnaby gate is exam chrome OR any listening route (he covered
    // the listening player/captions/answers in practice too).
    assert.match(app, /hideFloatingBarnaby =\s*\n?\s*hideExamChrome \|\| isListeningPath\(currentPath\)/);
    assert.match(app, /\{!hideFloatingBarnaby && barnabyReady && \(\s+<Suspense fallback=\{null\}>\s+<FloatingBarnaby/);
    assert.doesNotMatch(app, /!currentPath\.endsWith\('\/exam'\)/);
    // FloatingBarnaby internal gate uses the same single source of truth.
    const floating = read('src/components/FloatingBarnaby.tsx');
    assert.match(floating, /const isCdExamRoute = isCdExamPath\(normalizedPath\)/);
    // Full-mock overlay signals hide at session start, not chunk mount.
    const mock = read('src/components/pages/MockTestPage.tsx');
    assert.match(mock, /if \(!activeExamSession\) return;[\s\S]{0,300}barnaby-float-hide/);
  });

  it('desktop hub header does not duplicate the sidebar brand', () => {
    const header = read('src/components/navigation/AppHeader.tsx');
    assert.match(header, /isFullScreenSection \? 'flex' : 'flex md:hidden'/);
    const sidebar = read('src/components/navigation/DesktopSidebar.tsx');
    assert.match(sidebar, /<BandSprintMark size=\{36\} \/>/);
  });
});

describe('Resume banner — real remaining timer from persisted deadline', () => {
  const now = 1_800_000_000_000;
  const session = (over: Record<string, unknown> = {}) =>
    JSON.stringify({
      mode: 'cd_exam',
      stage: 'reading',
      setId: 'practice-16',
      standaloneSkill: false,
      sectionOrder: ['listening', 'reading', 'writing', 'speaking'],
      completedSections: ['listening'],
      unassessedSkills: [],
      deadlines: { listening: now - 60_000, reading: now + 42 * 60_000 + 17_000 },
      ...over,
    });

  it('deadline comes from the first open stage, remaining is deadline - now', () => {
    const d = resumeDeadlineFromSession(session());
    assert.deepEqual(d, { stage: 'reading', deadlineAt: now + 42 * 60_000 + 17_000 });
    assert.equal(resumeRemainingSec(d!.deadlineAt, now), 42 * 60 + 17);
    assert.equal(formatResumeTimer(42 * 60 + 17), '42:17');
    // Time away counts: 10 minutes later the banner shows 10 minutes less.
    assert.equal(resumeRemainingSec(d!.deadlineAt, now + 10 * 60_000), 32 * 60 + 17);
  });

  it('expired deadline shows zero, legacy/garbage sessions invent no timer', () => {
    const expired = resumeDeadlineFromSession(
      session({ deadlines: { reading: now - 5_000 } })
    );
    assert.equal(resumeRemainingSec(expired!.deadlineAt, now), 0);
    assert.equal(formatResumeTimer(0), '00:00');
    assert.equal(resumeDeadlineFromSession(session({ deadlines: {} })), null);
    assert.equal(resumeDeadlineFromSession(session({ deadlines: { reading: 'soon' } })), null);
    assert.equal(resumeDeadlineFromSession('not json'), null);
    assert.equal(resumeDeadlineFromSession(null), null);
    assert.equal(
      resumeDeadlineFromSession(
        session({ completedSections: ['listening', 'reading', 'writing', 'speaking'] })
      ),
      null
    );
  });

  it('formatResumeTimer uses h:mm:ss at/over an hour', () => {
    assert.equal(formatResumeTimer(3600), '1:00:00');
    assert.equal(formatResumeTimer(3661), '1:01:01');
    assert.equal(formatResumeTimer(599), '09:59');
  });

  it('banner ticks from the deadline and MockTestPage passes it through', () => {
    const library = read('src/components/practice/TestPaperLibrary.tsx');
    assert.match(library, /data-testid="library-resume-timer"/);
    assert.match(library, /resumeRemainingSec\(resumeDeadlineAt, resumeNow\)/);
    assert.match(library, /setInterval\(\(\) => setResumeNow\(Date\.now\(\)\), 1000\)/);
    assert.match(library, /stage time expired/);
    const mock = read('src/components/pages/MockTestPage.tsx');
    assert.match(mock, /resumeDeadlineFromSession\(raw\)/);
    assert.match(mock, /deadlineAt: deadline\?\.deadlineAt \?\? null/);
  });
});
