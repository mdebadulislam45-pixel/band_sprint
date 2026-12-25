/**
 * Writing mid-exam separation: in strict CD mode AI evaluation, coaching,
 * rubric feedback and model answers are unreachable until submit/expiry,
 * submitting locks both tasks, and the deadline clock is unaffected.
 * Practice mode keeps mid-draft evaluation and apply-fixes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  canAccessWritingCoaching,
  isWritingEditorLocked
} from '../../components/cdielts/CDIELTSWritingExamRoom';

test('strict CD: coaching locked mid-exam, unlocked on submit or expiry', () => {
  assert.equal(
    canAccessWritingCoaching({ mode: 'cd_exam', submitted: false, timeExpired: false }),
    false
  );
  assert.equal(
    canAccessWritingCoaching({ mode: 'cd_exam', submitted: true, timeExpired: false }),
    true
  );
  assert.equal(
    canAccessWritingCoaching({ mode: 'cd_exam', submitted: false, timeExpired: true }),
    true
  );
});

test('practice: coaching always available mid-draft', () => {
  assert.equal(
    canAccessWritingCoaching({ mode: 'practice', submitted: false, timeExpired: false }),
    true
  );
});

test('editor locks on strict submit and on expiry, not in practice', () => {
  assert.equal(isWritingEditorLocked({ mode: 'cd_exam', submitted: false, timeExpired: false }), false);
  assert.equal(isWritingEditorLocked({ mode: 'cd_exam', submitted: true, timeExpired: false }), true);
  assert.equal(isWritingEditorLocked({ mode: 'cd_exam', submitted: false, timeExpired: true }), true);
  assert.equal(isWritingEditorLocked({ mode: 'practice', submitted: true, timeExpired: false }), false);
  assert.equal(isWritingEditorLocked({ mode: 'practice', submitted: false, timeExpired: true }), true);
});

test('room defaults to strict CD and gates every coaching path', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/cdielts/CDIELTSWritingExamRoom.tsx'),
    'utf-8'
  );
  assert.ok(src.includes("mode = 'cd_exam'"), 'default mode is strict CD');
  // Diagnostic/coaching/model-answer modal cannot render mid-exam.
  assert.ok(src.includes('{diagnosticResult && coachingUnlocked && ('));
  // Evaluation entry points guard on submit/expiry in strict mode.
  assert.ok(src.includes('AI evaluation and coaching unlock only after you submit the exam.'));
  assert.ok(src.includes('executeEvaluation(evaluatingTask, { viaSubmit: true })'));
  assert.ok(src.includes('Submit Exam & Evaluate Task'));
  // Apply-fixes and Continue Editing are Practice-only.
  assert.ok(src.includes('apply-fixes is a Practice feature'));
  assert.ok(src.includes('{isPracticeMode && diagnosticResult.annotations.some'));
  // Editor bound to the lock, both tasks (single editor surface).
  assert.ok(src.includes('disabled={editorLocked}'));
  // Timer is not paused/frozen by an open diagnostic modal.
  assert.ok(!src.includes('if (diagnosticResult) return;'), 'timer tick must not bail on diagnostic');
  assert.ok(src.includes('executeEvaluationRef.current(activeTask)'), 'expiry still auto-evaluates');
});
