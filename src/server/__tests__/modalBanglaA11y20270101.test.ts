import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Reaudit 2027-01-01 P1-6/P1-7: the remaining ~11 dialogs that had
// neither the shared focus-trap hook, Escape, nor focus management,
// and the Bangla lang="bn" sweep. Static/coverage tests: they pin the
// wiring in source. Screen-reader behaviour itself is NOT TESTED here.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

function walkTsx(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsx(full));
    else if (entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

const WIRED_DIALOGS = [
  'src/components/audio/AccentAuditionModal.tsx',
  'src/components/auth/GoogleAuthModal.tsx',
  'src/components/auth/GoogleSignInModal.tsx',
  'src/components/auth/SessionReauthModal.tsx',
  'src/components/cdielts/ExamSetup.tsx',
  'src/components/commercial/CommercialShowcaseModal.tsx',
  'src/components/commercial/LaunchSeoGuideModal.tsx',
  'src/components/common/QuestionProblemReportModal.tsx',
  'src/components/daily/DailyMasteryExamModal.tsx',
  'src/components/pages/UsefulPhrasesPage.tsx',
  'src/components/vocab/PhrasesView.tsx',
];

test('remaining 11 dialogs use the shared trap hook with full dialog semantics', () => {
  for (const rel of WIRED_DIALOGS) {
    const src = read(rel);
    assert.match(src, /import \{ useModalDialog \}/, rel);
    assert.match(src, /useModalDialog\(\{/, rel);
    assert.match(src, /role="dialog"/, rel);
    assert.match(src, /aria-modal="true"/, rel);
    // The hook's ref + tabIndex={-1} land on the dialog element so
    // initial focus, the Tab trap and return-focus can work.
    assert.match(src, /ref=\{(?:dialogRef|phraseDialogRef)\}/, rel);
    assert.match(src, /tabIndex=\{-1\}/, rel);
    // Hook must run before any closed-state early return (rules of hooks).
    const hookAt = src.indexOf('useModalDialog({');
    const earlyReturnAt = src.indexOf('if (!isOpen) return null;');
    if (earlyReturnAt !== -1) assert.ok(hookAt < earlyReturnAt, `${rel}: hook before early return`);
  }
});

test('Escape matches each dialog\'s existing close guards', () => {
  // Sign-in/report dialogs ignore Escape while work is in flight,
  // exactly like their backdrop-click guards.
  assert.match(read('src/components/auth/GoogleAuthModal.tsx'), /onClose: \(\) => \{ if \(!isLoading\) onClose\(\); \}/);
  assert.match(read('src/components/auth/GoogleSignInModal.tsx'), /onClose: \(\) => \{ if \(!isLoading\) onClose\(\); \}/);
  assert.match(read('src/components/common/QuestionProblemReportModal.tsx'), /onClose: \(\) => \{ if \(!isSubmitting\) onClose\(\); \}/);
  // Reauth Escape takes the cancel path (cancelled event), not a bare close.
  assert.match(read('src/components/auth/SessionReauthModal.tsx'), /useModalDialog\(\{ isOpen: true, onClose: cancel \}\)/);
  // Accent audition Escape stops the voice, like backdrop/close.
  assert.match(read('src/components/audio/AccentAuditionModal.tsx'), /onClose: \(\) => \{ voice\.stop\(\); onClose\(\); \}/);
  // Phrase dialogs Escape through the same close path as their buttons
  // (which also stops phrase audio).
  assert.match(read('src/components/pages/UsefulPhrasesPage.tsx'), /isOpen: selectedPhrase !== null,\s+onClose: closeSelectedPhrase/);
  assert.match(read('src/components/vocab/PhrasesView.tsx'), /isOpen: modalPhrase !== null,\s+onClose: closeModal/);
});

test('every role="dialog" element in the app also carries aria-modal', () => {
  const offenders: string[] = [];
  for (const file of walkTsx(path.join(repoRoot, 'src'))) {
    const rel = path.relative(repoRoot, file);
    if (rel.includes('__tests__')) continue;
    const src = fs.readFileSync(file, 'utf8');
    const dialogs = (src.match(/role="dialog"/g) || []).length;
    const modals = (src.match(/aria-modal="true"/g) || []).length;
    if (dialogs > modals) offenders.push(`${rel}: ${dialogs} dialog(s), ${modals} aria-modal`);
  }
  assert.deepEqual(offenders, []);
});

test('shared hook still provides Escape, trap and return-focus', () => {
  const hook = read('src/components/common/useModalDialog.ts');
  assert.match(hook, /e\.key === 'Escape'/);
  assert.match(hook, /nextTrapFocusIndex/);
  assert.match(hook, /previouslyFocused/);
  assert.match(hook, /document\.body\.style\.overflow = 'hidden'/);
});

// Files whose Bangla script is not rendered JSX text in that file:
// data fields rendered elsewhere through bangla-named properties
// (tagged at the render site), prompt/placeholder/aria-label strings,
// or files owned by concurrent exam/seed work during the sweep.
// Remove an entry when its file gains rendered, tagged Bangla.
const BANGLA_ALLOWLIST = new Set([
  'src/components/AIMockSuite.tsx', // trapExplanationBn data fields
  'src/components/LiveMockTest.tsx', // feedbackBn data field
  'src/components/ai/GeminiChatbotPanel.tsx', // prompt/placeholder strings
  'src/components/coaches/LivePartnerCall.tsx', // label data array
  'src/components/diagnostic/DiagnosticTest.tsx', // mixed data strings
  'src/components/speaking/SpeakingTranscriptHighlighter.tsx', // trapExplanationBn data
  'src/components/cdielts/CDIELTSWritingExamRoom.tsx', // exam room: excluded from sweep
  'src/components/pages/QuestionBankPage.tsx', // concurrent seed work during sweep
  'src/components/questions/VerifiedDrillPlayer.tsx', // concurrent seed work during sweep
]);

test('Bangla sweep: files rendering Bangla script tag it lang="bn"', () => {
  const banglaScript = /[\u0980-\u09FF]/;
  const untagged: string[] = [];
  let taggedFiles = 0;
  let taggedRuns = 0;
  for (const file of walkTsx(path.join(repoRoot, 'src'))) {
    const rel = path.relative(repoRoot, file);
    if (rel.includes('__tests__')) continue;
    const src = fs.readFileSync(file, 'utf8');
    if (!banglaScript.test(src)) continue;
    const runs = (src.match(/lang="bn"/g) || []).length;
    if (runs > 0) {
      taggedFiles++;
      taggedRuns += runs;
    } else if (!BANGLA_ALLOWLIST.has(rel)) {
      untagged.push(rel);
    }
  }
  assert.deepEqual(untagged, []);
  // Sweep scale guard (2027-01-01: 71 files, 344 lang="bn" runs;
  // before the sweep: 6 runs). Margins allow ordinary copy edits.
  assert.ok(taggedFiles >= 65, `tagged files ${taggedFiles}`);
  assert.ok(taggedRuns >= 300, `tagged runs ${taggedRuns}`);
});

test('Bangla sweep does not tag English or option elements', () => {
  // Mixed label: English stays outside the lang="bn" run.
  assert.match(read('src/components/AuthModal.tsx'), /<span>Sign In \(<span lang="bn">লগইন<\/span>\)<\/span>/);
  for (const file of walkTsx(path.join(repoRoot, 'src'))) {
    const rel = path.relative(repoRoot, file);
    if (rel.includes('__tests__')) continue;
    const src = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(src, /<option[^>]*lang="bn"/, rel);
  }
});
