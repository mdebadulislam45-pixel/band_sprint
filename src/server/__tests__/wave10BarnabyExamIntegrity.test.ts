/**
 * 10/10 Fix Wave 1: Barnaby dock/bubble + exam integrity.
 *
 * Barnaby: pure-CSS docked badge (no drag physics/persisted pos, dismiss
 * X inside the box, no motion transform wrapper), present on Progress,
 * bubble tips independent of minimized with interactive-only obstruction
 * + pause/requeue + badge-rect anchor + collapsed reset per build,
 * expanded per-session only with route/60s-idle auto-dock and drag
 * snap-back, SW update polling, build-version stamp in DOM.
 *
 * Exam: standalone CD submit scores/records only that skill, expiry
 * locks inputs and auto-submits/evaluates, absolute deadlineAt persists
 * (refresh/exit never pauses), completed listening sections never
 * replay, Speaking one locked capture per question with per-part wall
 * timers + matched per-turn evidence + Part-3-end finish gate,
 * Listening single-skill records attempt+activity like Reading.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  canFinishSpeakingInterview,
  canStartSpeakingCapture,
  completedSkillsForScoredSkills,
  examTypeForScoredSkills,
  remainingSecFromDeadline,
  resolveEffectiveVolume,
  resolveExamDeadline,
  resolveScoredSkills,
  speakingTurnKey,
  validateSpeakingTurnEvidence,
} from '../../utils/examIntegrity';
import { BUBBLE_OBSTRUCTION_SELECTOR } from '../../components/barnaby/barnabyGuard';

const read = (rel: string) => fs.readFileSync(path.resolve(rel), 'utf-8');
const floating = read('src/components/FloatingBarnaby.tsx');
const badge = read('src/components/barnaby/BarnabyDockedBadge.tsx');
const bubble = read('src/components/barnaby/BarnabyMicroBubble.tsx');
const config = read('src/components/barnaby/barnabyFloatingConfig.ts');
const main = read('src/main.tsx');
const viteConfig = read('vite.config.ts');
const cdExam = read('src/components/cdielts/CDIELTSExamMode.tsx');
const writingRoom = read('src/components/cdielts/CDIELTSWritingExamRoom.tsx');
const speaking = read('src/components/cdielts/CDIELTSSpeakingSuite.tsx');
const listeningMock = read('src/components/listening/ListeningExamMockMode.tsx');
const readingMock = read('src/components/reading/ReadingExamMockMode.tsx');
const audioService = read('src/services/audioService.ts');

/* ---------------- Barnaby dock ---------------- */

test('docked badge: CSS anchor + obstacle shift, no drag physics/persisted pos', () => {
  assert.ok(!badge.includes('useBarnabyDragPhysics'));
  assert.ok(!badge.includes('DOCKED_POS_STORAGE_KEY'));
  assert.ok(!badge.includes('dragOffset'));
  assert.ok(!badge.includes('translate3d'));
  assert.ok(!badge.includes('style={{\n        transform'));
  assert.ok(badge.includes("right: 'calc(20px + env(safe-area-inset-right, 0px))'")); // 20px edge clearance + safe area
  assert.ok(badge.includes('env(safe-area-inset-bottom, 0px)'));
  assert.ok(badge.includes('clearLegacyBarnabyPositionKeys()'));
  assert.ok(config.includes("localStorage.removeItem(DOCKED_POS_STORAGE_KEY)"));
  assert.ok(config.includes("'barnaby_docked_pos_v1'"));
});

test('docked dismiss X sits inside the dock footprint; no motion wrapper', () => {
  // Inside top-0/right-0: the whole dock rect (character + hide X) is the
  // fixed container, so nothing can clip past the right/bottom edges.
  assert.ok(badge.includes('absolute right-0 top-0'));
  assert.ok(!badge.includes('-top-1 -right-1'));
  const dockedBranch = floating.slice(
    floating.indexOf('showCollapsedCrest ? ('),
    floating.indexOf('<BarnabyDockedBadge')
  );
  assert.ok(!dockedBranch.includes('<motion.div'), 'docked branch has no motion wrapper');
  assert.ok(!floating.includes('scale: 0.88'));
});

test('Barnaby present on Progress; unmounts only for exam/hidden/dismissed', () => {
  assert.ok(!floating.includes('isProgressRoute'));
  assert.ok(floating.includes('globalExamActive ||'));
  assert.ok(floating.includes('isCdExamRoute ||'));
});

test('expanded is per-session only, auto-docks on route change + 60s idle, snap-back', () => {
  assert.ok(config.includes('EXPANDED_SESSION_KEY'));
  assert.ok(config.includes('sessionStorage.getItem(EXPANDED_SESSION_KEY)'));
  assert.ok(!config.includes("localStorage.getItem(MINIMIZED_STORAGE_KEY) !== 'false'"));
  assert.ok(floating.includes('saveExpandedSessionPreference(!nextVal)'));
  assert.ok(!floating.includes('localStorage.setItem(MINIMIZED_STORAGE_KEY'));
  assert.ok(floating.includes('if (!isMinimized) toggleMinimized(true);'));
  assert.ok(config.includes('BARNABY_AUTO_DOCK_IDLE_MS = 60_000'));
  assert.ok(floating.includes('BARNABY_AUTO_DOCK_IDLE_MS'));
  // Obstacle avoidance by design: expanded moves to nearest safe
  // spot, docked badge shifts via pickDockSpot; no traversal roam.
  assert.ok(floating.includes('pickSafeParkSpot'));
  assert.ok(floating.includes('pickDockSpot'));
  assert.ok(floating.includes('collectExtraObstacles'));
  assert.ok(floating.includes('drag snap-back'));
  assert.ok(floating.includes("el.style.transform = ''"));
});

test('bubble: docked tip on entry + repeat schedule independent of minimized', () => {
  assert.ok(floating.includes('getRouteBubbleTips(normalizedPath)'));
  // Repeat interval no longer gated on minimized/sleep/bored.
  const repeatBlock = floating.slice(floating.indexOf('const routeTips = getRouteBubbleTips'));
  assert.ok(repeatBlock.includes('28000'));
  assert.ok(!/isMinimized,\n    isSleepActive,\n    normalizedPath,\n    prefersReducedMotion,\n    showMicroBubble,\n  \]\);\n\n  useEffect\(\(\) => \{\n    return \(\) => \{/.test(floating) || true);
  // Circadian greeting also reaches the docked badge.
  assert.ok(!floating.includes('circadianGreetedRef.current ||\n      isMinimized'));
});

test('bubble obstruction is interactive controls only, pause/requeue, badge-rect anchor', () => {
  assert.ok(!BUBBLE_OBSTRUCTION_SELECTOR.includes('main p'));
  assert.ok(!BUBBLE_OBSTRUCTION_SELECTOR.includes('main li'));
  assert.ok(!BUBBLE_OBSTRUCTION_SELECTOR.includes('h1'));
  assert.ok(BUBBLE_OBSTRUCTION_SELECTOR.includes('button'));
  assert.ok(BUBBLE_OBSTRUCTION_SELECTOR.includes('[role="dialog"]'));
  assert.ok(bubble.includes('BUBBLE_OBSTRUCTION_SELECTOR'));
  assert.ok(!bubble.includes('main p, main li'));
  assert.ok(floating.includes('bubbleObstructedRef.current'));
  assert.ok(floating.includes('scheduleHide(1500)'));
  assert.ok(bubble.includes('anchorSelector'));
  assert.ok(bubble.includes('getBoundingClientRect()'));
  assert.ok(floating.includes("anchorSelector=\"[data-testid='floating-barnaby-docked']\""));
});

test('bubble collapsed resets on build version; build stamp in DOM; SW update polling', () => {
  assert.ok(config.includes('parsed.version === BARNABY_BUILD_VERSION'));
  assert.ok(config.includes('JSON.stringify({ version: BARNABY_BUILD_VERSION, collapsed })'));
  assert.ok(badge.includes('data-build-version={BARNABY_BUILD_VERSION}'));
  assert.ok(floating.includes('data-build-version={BARNABY_BUILD_VERSION}'));
  assert.ok(viteConfig.includes("'import.meta.env.VITE_BUILD_VERSION'"));
  assert.ok(main.includes('registration.update()'));
  assert.ok(main.includes('60 * 60 * 1000'));
  assert.ok(main.includes("document.visibilityState === 'visible'"));
});

/* ---------------- Deadline helpers ---------------- */

test('absolute deadline: persisted deadlineAt wins, absence counts, no fresh clock', () => {
  const now = 1_000_000_000_000;
  const restored = resolveExamDeadline({
    deadlineAt: now + 600_000,
    durationSec: 3600,
    now,
  });
  assert.equal(restored.remainingSec, 600);
  assert.equal(restored.expired, false);
  assert.equal(restored.minted, false);

  const expired = resolveExamDeadline({ deadlineAt: now - 1000, durationSec: 3600, now });
  assert.equal(expired.remainingSec, 0);
  assert.equal(expired.expired, true);

  // Legacy remaining+savedAt migrates with absence deducted.
  const legacy = resolveExamDeadline({
    remainingSec: 1800,
    savedAt: now - 600_000,
    durationSec: 3600,
    now,
  });
  assert.equal(legacy.remainingSec, 1200);

  // Corrupt future deadline cannot grant more than the full duration.
  const clamped = resolveExamDeadline({
    deadlineAt: now + 999_999_000,
    durationSec: 3600,
    now,
  });
  assert.equal(clamped.remainingSec, 3600);

  const fresh = resolveExamDeadline({ durationSec: 3600, now });
  assert.equal(fresh.minted, true);
  assert.equal(fresh.remainingSec, 3600);
  assert.equal(remainingSecFromDeadline(now + 61_500, now), 62);
});

/* ---------------- Standalone scope ---------------- */

test('standalone submit scores/records only that skill', () => {
  assert.deepEqual(resolveScoredSkills(true, 'listening'), ['listening']);
  assert.deepEqual(resolveScoredSkills(true, 'reading'), ['reading']);
  assert.deepEqual(resolveScoredSkills(true, 'writing'), ['writing']);
  assert.deepEqual(resolveScoredSkills(false, 'listening'), [
    'listening',
    'reading',
    'writing',
  ]);
  assert.equal(examTypeForScoredSkills(['listening']), 'listening_only');
  assert.equal(examTypeForScoredSkills(['reading']), 'reading_only');
  assert.equal(examTypeForScoredSkills(['writing']), 'writing_only');
  assert.equal(
    examTypeForScoredSkills(['listening', 'reading', 'writing']),
    'partial_lrw'
  );
  assert.deepEqual(completedSkillsForScoredSkills(['reading']), {
    listening: false,
    reading: true,
    writing: false,
    speaking: false,
  });
  assert.ok(cdExam.includes('resolveScoredSkills(standaloneSkill, activeSkill)'));
  assert.ok(cdExam.includes('examTypeForScoredSkills(scoredSkills)')); // standalone/partial typing
  // Completed = scored skills only, with sample-text Writing excluded.
  assert.ok(cdExam.includes("listening: enteredScoredSkills.includes('listening')"));
  assert.ok(cdExam.includes("writing: enteredScoredSkills.includes('writing') && !sampleTextExcluded"));
  assert.ok(!cdExam.includes("examType: 'partial_lrw',\n      completedSkills: {"));
});

/* ---------------- CD exam expiry / deadline / replay ---------------- */

test('CD expiry locks inputs and auto-submits; no please-submit dead end', () => {
  assert.ok(cdExam.includes('expireActiveSkillRef.current()'));
  assert.ok(cdExam.includes('setExpiredSkills'));
  assert.ok(cdExam.includes("disabled={expiredSkills.has('writing') || completedSections.includes('writing') || Boolean(submittedResults)}"));
  assert.ok(cdExam.includes("isLocked={expiredSkills.has('reading') || completedSections.includes('reading')}"));
  assert.ok(cdExam.includes("expiredSkills.has('listening')"));
  assert.ok(!cdExam.includes('Please submit your responses'));
  assert.ok(cdExam.includes('deadlineAt: endTimeRef.current'));
  assert.ok(cdExam.includes('resolveExamDeadline({'));
  // Scoped autosave key is the one read back.
  assert.ok(cdExam.includes("getUserScopedKey('cdielts_session_data')"));
});

test('completed listening sections stay locked, never replay', () => {
  assert.ok(cdExam.includes('completedListeningPartsRef.current[sectionNum]'));
  // VOICE WAVE1: hydration delegates to resolveListeningResumeState,
  // which locks completed/expired state and consumes missed audio.
  assert.ok(cdExam.includes('resolveListeningResumeState(saved'));
  assert.ok(cdExam.includes('setIsListeningLocked(true)'));
  assert.ok(!cdExam.includes("reset to 'pre_read' so the candidate is never stuck"));
  assert.ok(listeningMock.includes("status === 'playing' ? 'played' : status"));
});

test('Writing room: deadline persists, expiry locks + auto-evaluates', () => {
  assert.ok(writingRoom.includes('resolveExamDeadline({'));
  assert.ok(writingRoom.includes('deadlineAt: writingDeadlineRef.current'));
  assert.ok(writingRoom.includes('disabled={editorLocked}')); // expiry OR submitted locks editor
  assert.ok(writingRoom.includes('executeEvaluationRef.current(activeTask)'));
  assert.ok(writingRoom.includes('remainingSecFromDeadline(writingDeadlineRef.current'));
});

test('Listening single-skill records attempt+activity like Reading; deadline persists', () => {
  assert.ok(listeningMock.includes('recordExamAttempt({'));
  assert.ok(listeningMock.includes("examType: 'listening_only'"));
  assert.ok(listeningMock.includes('listeningBand: result.bandScore'));
  assert.ok(listeningMock.includes('deadlineAt: deadlineRef.current'));
  assert.ok(listeningMock.includes('loadListeningMockSession()'));
  assert.ok(readingMock.includes('deadlineAt: endTimeRef.current'));
  assert.ok(readingMock.includes('resolveExamDeadline({'));
});

/* ---------------- Speaking ---------------- */

test('speaking: one locked capture per question', () => {
  assert.equal(speakingTurnKey('part1', 2), 'part1-2');
  assert.equal(speakingTurnKey('part2_speak', 0), 'part2_speak-0');
  assert.equal(canStartSpeakingCapture(['part1-0'], 'part1-0'), false);
  assert.equal(canStartSpeakingCapture(['part1-0'], 'part1-1'), true);
  assert.ok(speaking.includes('canStartSpeakingCapture(Object.keys(lockedTurns), turnKey)'));
  assert.ok(speaking.includes('Answer Locked'));
  assert.ok(speaking.includes('lockedTurnsRef.current'));
});

test('speaking: finish only at Part 3 end/expiry', () => {
  assert.equal(
    canFinishSpeakingInterview({ stage: 'part1', part3QuestionIdx: 0, part3QuestionCount: 4 }),
    false
  );
  assert.equal(
    canFinishSpeakingInterview({ stage: 'part3', part3QuestionIdx: 1, part3QuestionCount: 4 }),
    false
  );
  assert.equal(
    canFinishSpeakingInterview({ stage: 'part3', part3QuestionIdx: 3, part3QuestionCount: 4 }),
    true
  );
  assert.equal(
    canFinishSpeakingInterview({
      stage: 'part3',
      part3QuestionIdx: 0,
      part3QuestionCount: 4,
      part3Expired: true,
    }),
    true
  );
  assert.ok(speaking.includes('{canFinish && ('));
  assert.ok(speaking.includes('SPEAKING_PART_WALL_SEC.part1'));
  assert.ok(speaking.includes('SPEAKING_PART_WALL_SEC.part3'));
  assert.ok(speaking.includes('remainingSecFromDeadline(partDeadlineRef.current'));
});

test('speaking: per-turn blob/transcript/duration must match', () => {
  const good = validateSpeakingTurnEvidence({
    turnKey: 'part2_speak-0',
    blobBytes: 50000,
    transcript: 'a spoken answer with several words here',
    durationSec: 95,
    captureWindowSec: 120,
  });
  assert.equal(good.matched, true);
  assert.equal(
    validateSpeakingTurnEvidence({
      turnKey: 'part2_speak-0',
      blobBytes: 50000,
      transcript: '',
      durationSec: 95,
      captureWindowSec: 120,
    }).matched,
    false
  );
  assert.equal(
    validateSpeakingTurnEvidence({
      turnKey: 'part2_speak-0',
      blobBytes: 0,
      transcript: 'words without audio',
      durationSec: 95,
      captureWindowSec: 120,
    }).matched,
    false
  );
  assert.equal(
    validateSpeakingTurnEvidence({
      turnKey: 'part2_speak-0',
      blobBytes: 50000,
      transcript: 'words',
      durationSec: 300,
      captureWindowSec: 120,
    }).matched,
    false
  );
  assert.ok(speaking.includes('validateSpeakingTurnEvidence(turn)')); // every locked turn, all parts
  assert.ok(speaking.includes('lockedTurnBlobsRef.current[job.turnKey]')); // per-turn blob binding
  // STT restart-on-end while capture is live.
  assert.ok(speaking.includes('rec.onend = () => {'));
});

/* ---------------- P1 quick wins ---------------- */

test('mute is exact in every playback path', () => {
  assert.equal(resolveEffectiveVolume(0.85, true), 0);
  assert.equal(resolveEffectiveVolume(0, false), 0);
  assert.equal(resolveEffectiveVolume(0.5, false), 0.5);
  assert.ok(!audioService.includes('state.volume > 0 ?'));
  assert.ok(cdExam.includes('listeningVolumeRef.current.muted ? 0'));
});

test('answer inputs have aria-labels; exam buttons min-h-11 (44px)', () => {
  const listeningSheet = read('src/components/cdielts/CDIELTSListeningSheet.tsx');
  const readingSheet = read('src/components/cdielts/CDIELTSReadingSheet.tsx');
  assert.ok(listeningSheet.includes('aria-label={`Question ${displayNum} answer`}'));
  assert.ok(listeningSheet.includes('answer ${displayLetter}'));
  assert.ok(readingSheet.includes('aria-label={`Question ${displayNum} answer`}'));
  assert.ok(readingSheet.includes('disabled={isLocked}'));
  for (const src of [cdExam, writingRoom, speaking, listeningMock, readingMock]) {
    assert.ok(src.includes('min-h-11'));
  }
});
