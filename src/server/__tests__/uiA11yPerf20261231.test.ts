import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { nextTrapFocusIndex } from '../../components/common/useModalDialog';
import { isBarnabyOccludingPath } from '../../components/barnaby/barnabyFloatingConfig';
import {
  getLoadedBarnabyPoseSrc,
  loadBarnabyPoseImage,
} from '../../components/barnabyPoseImages';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('modal focus trap: cycles at edges and recaptures outside focus', () => {
  assert.equal(nextTrapFocusIndex(3, 2, false), 0);
  assert.equal(nextTrapFocusIndex(3, 0, true), 2);
  assert.equal(nextTrapFocusIndex(3, 1, false), null);
  assert.equal(nextTrapFocusIndex(3, 1, true), null);
  // Focus outside the dialog must be pulled back in, either direction.
  assert.equal(nextTrapFocusIndex(3, -1, false), 0);
  assert.equal(nextTrapFocusIndex(3, -1, true), 2);
  assert.equal(nextTrapFocusIndex(0, -1, false), null);
  assert.equal(nextTrapFocusIndex(1, 0, false), 0);
});

test('main modals carry dialog semantics and the shared trap hook', () => {
  for (const rel of [
    'src/components/AuthModal.tsx',
    'src/components/commercial/TermsAndPrivacyModal.tsx',
    'src/components/commercial/ContactSupportModal.tsx',
    'src/components/common/PWAInstallModal.tsx',
    'src/components/auth/ProductionAuthModal.tsx',
    'src/components/cdielts/SprintTRFModal.tsx',
    'src/components/daily/VaultFlashQuizModal.tsx',
    'src/components/modals/LegalModal.tsx',
    'src/components/speaking/InstantSpeakingFeedbackModal.tsx',
    'src/components/analytics/OfficialDiagnosticReportModal.tsx',
  ]) {
    const src = read(rel);
    assert.match(src, /role="dialog"/, rel);
    assert.match(src, /aria-modal="true"/, rel);
    assert.match(src, /useModalDialog/, rel);
  }
  // ResponsiveModal trap also recaptures focus that lands outside.
  assert.match(read('src/components/common/ResponsiveModal.tsx'), /activeInside/);
});

test('single Back: header owns it with a destination label, pages do not duplicate', () => {
  const header = read('src/components/navigation/AppHeader.tsx');
  assert.match(header, /Back to \$\{backDestination\}/);
  for (const rel of [
    'src/components/pages/BandDescriptorsPage.tsx',
    'src/components/pages/GrammarLabPage.tsx',
    'src/components/pages/QuestionHistoryPage.tsx',
    'src/components/pages/SpeedReadingPage.tsx',
    'src/components/pages/ModelAnswersPage.tsx',
    'src/components/pages/StudyPlanPage.tsx',
    'src/components/diagnostic/DiagnosticTest.tsx',
    'src/components/listening/ListeningModeSelector.tsx',
    'src/components/reading/ReadingModeSelector.tsx',
    'src/components/speaking/SpeakingModeSelector.tsx',
    'src/components/common/Breadcrumbs.tsx',
  ]) {
    assert.doesNotMatch(read(rel), /onClick=\{onBack\}/, rel);
  }
});

test('320-359px header: Install target hidden below 360px so nothing clips', () => {
  const header = read('src/components/navigation/AppHeader.tsx');
  assert.equal(header.match(/hidden min-\[360px\]:flex/g)?.length, 2);
});

test('Barnaby occluding routes suppress the bubble; hubs do not', () => {
  for (const p of [
    '/practice/writing',
    '/practice/writing/practice',
    '/practice/speaking/practice',
    '/practice/reading/practice',
    '/practice/mock-tests',
    '/learn/daily-sprint',
  ]) {
    assert.equal(isBarnabyOccludingPath(p), true, p);
  }
  for (const p of ['/', '/home', '/practice', '/learn', '/progress', '/profile']) {
    assert.equal(isBarnabyOccludingPath(p), false, p);
  }
  const floating = read('src/components/FloatingBarnaby.tsx');
  assert.match(floating, /isBrowserFullscreen && !isDrawerOpen/);
  assert.match(floating, /!isOccludingRoute/);
});

test('Bangla text is tagged lang="bn" with the Bengali face', () => {
  assert.match(read('src/components/BanglaIELTSGuide.tsx'), /lang="bn"/);
  assert.match(read('src/components/learn/QuestionTypeBanglaGuide.tsx'), /lang="bn"/);
  assert.match(read('src/components/vocab/VocabCardView.tsx'), /lang="bn"/);
  assert.match(read('src/components/common/BanglaText.tsx'), /lang="bn"/);
  assert.match(read('src/index.css'), /\[lang="bn"\]/);
});

test('dead Official-claim modal copy is neutralized', () => {
  const src = read('src/components/analytics/OfficialDiagnosticReportModal.tsx');
  assert.doesNotMatch(src, /Official Examiner|TRF-|CEFR Equivalence|authenticated performance/);
  assert.match(src, /unofficial/i);
});

test('manifest has a single source: vite config, no public copy', () => {
  assert.equal(fs.existsSync(path.join(repoRoot, 'public/manifest.webmanifest')), false);
  assert.match(read('vite.config.ts'), /manifestFilename: 'manifest\.webmanifest'/);
  assert.doesNotMatch(read('index.html'), /rel="manifest"/);
});

test('Barnaby poses load per-pose, not as one inlined payload', async () => {
  const loader = read('src/components/barnabyPoseImages.ts');
  assert.doesNotMatch(loader, /data:image/);
  assert.ok(loader.length < 6000, `loader is ${loader.length} bytes`);
  for (const pose of ['stand', 'idle', 'think', 'proud', 'encourage', 'hover', 'walk', 'sleep']) {
    assert.ok(fs.existsSync(path.join(repoRoot, `src/components/barnabyPoses/${pose}.ts`)), pose);
  }
  assert.equal(getLoadedBarnabyPoseSrc('sleep'), undefined);
  const src = await loadBarnabyPoseImage('sleep');
  assert.match(src, /^data:image\/webp;base64,/);
  assert.equal(getLoadedBarnabyPoseSrc('sleep'), src);
  // Cached: second load returns the same string.
  assert.equal(await loadBarnabyPoseImage('sleep'), src);
});
