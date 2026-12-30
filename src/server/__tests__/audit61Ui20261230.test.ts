import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { formatBuildVersion } from '../../config/buildVersion';
import { getBarnabyCharacterSize, getBarnabyFootprint } from '../../utils/barnabyPosition';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(tsx|ts)$/.test(entry.name)) out.push(full);
  }
  return out;
}

// Functional gradients that are not the AI-look surface treatment:
// camera scrims (text legibility over video), Barnaby's own character
// shading/lens shimmer, and the Icon3D gloss highlight.
const GRADIENT_ALLOWLIST = new Set([
  'src/components/BarnabyRig.tsx',
  'src/components/BarnabyPawDustEmitter.tsx',
  'src/components/speaking/CandidateCameraBooth.tsx',
  'src/components/speaking/CuteChubbyExaminerAvatar.tsx',
  'src/components/common/Icon3D.tsx',
]);

test('audit 6.1: no blue/indigo/purple gradient surfaces remain in the app', () => {
  const offenders: string[] = [];
  for (const file of walk(path.join(repoRoot, 'src'))) {
    const rel = path.relative(repoRoot, file);
    if (rel.startsWith('src/server/__tests__')) continue;
    const source = fs.readFileSync(file, 'utf8');
    if (/(?:bg-gradient|bg-linear)-to-|bg-clip-text/.test(source) && !GRADIENT_ALLOWLIST.has(rel)) {
      offenders.push(rel);
    }
    // Gradient stop data (cover colours, avatar chips, tier glows)
    // must be flat bg classes now, never from-*/to-* pairs.
    if (/'from-(?:blue|indigo|purple|violet|fuchsia|sky|cyan)-\d+[^']*\bto-/.test(source)) {
      offenders.push(`${rel} (gradient stop data)`);
    }
  }
  assert.deepEqual(offenders, []);
});

test('audit 6.1: flattened surfaces use the flat emerald/amber/ivory palette', () => {
  for (const rel of [
    'src/components/auth/LoginScreen.tsx',
    'src/components/billing/SubscriptionPlansModal.tsx',
    'src/components/vocab/VocabSprintHeader.tsx',
    'src/components/pages/BandDescriptorsPage.tsx',
  ]) {
    assert.match(read(rel), /bg-\[#0F4C45\]/, rel);
  }
  // Gradient text became solid amber on the dark report panel.
  const report = read('src/components/cdielts/PostTestDiagnosticReport.tsx');
  assert.doesNotMatch(report, /text-transparent bg-clip-text/);
  assert.match(report, /text-\[#F4A62A\]/);
  // Aurora orbs: flat colour shapes, no blur glow; smaller on phones.
  const css = read('src/index.css');
  assert.match(css, /Audit 6\.1 UI pass/);
  assert.match(css, /\.bs-aurora-orb \{ filter: none; opacity: \.13; \}/);
});

test('audit 6.1: Gen-Z effects kept, exam-quiet and reduced-motion stops intact', () => {
  const css = read('src/index.css');
  for (const marker of ['--bs-spring:', 'bs-genz-route', '.bs-scroll-progress', '.bs-ripple', 'bs-nav-pop']) {
    assert.ok(css.includes(marker), marker);
  }
  assert.match(css, /\.bs-exam-quiet \.bs-aurora[^{]*\{ display: none !important; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /\.bandsprint-reduce-motion \.bs-aurora-orb/);
  assert.doesNotMatch(css, /bs-cursor-follower/);
});

test('audit 6.1: mobile heroes are compact, desktop unchanged', () => {
  const home = read('src/components/HomeDashboard.tsx');
  assert.match(home, /data-testid="daily-command-center-hero"[\s\S]{0,200}p-3 sm:p-8/);
  assert.match(home, /font-display text-xl sm:text-3xl/);
  const landing = read('src/components/landing/PreLoginLanding.tsx');
  assert.match(landing, /pt-6 sm:pt-16 pb-10 sm:pb-24/);
  assert.match(landing, /clamp\(1\.75rem, 4\.4vw, 3\.65rem\)/);
  assert.match(landing, /space-y-4 sm:space-y-6/);
});

test('audit 6.1: Barnaby footprint matches rendered size and cannot block more', () => {
  assert.equal(getBarnabyCharacterSize(390), 52);
  assert.equal(getBarnabyCharacterSize(500), 60);
  assert.equal(getBarnabyCharacterSize(700), 72);
  assert.equal(getBarnabyCharacterSize(1024), 84);
  assert.deepEqual(getBarnabyFootprint(390), { width: 52, height: 100 });

  const floating = read('src/components/FloatingBarnaby.tsx');
  // JSX sizes in lockstep with getBarnabyCharacterSize breakpoints.
  assert.match(floating, /w-\[52px\] h-\[52px\] min-\[413px\]:w-\[60px\]/);
  assert.doesNotMatch(floating, /after:-inset-2/);
  // Wrapper never intercepts touches; only the character/dismiss do.
  assert.match(floating, /fixed bg-transparent z-30 pointer-events-none/);

  const docked = read('src/components/barnaby/BarnabyDockedBadge.tsx');
  assert.match(docked, /h-\[52px\] w-\[52px\][^"]*md:h-16 md:w-16/);
  assert.match(docked, /pointer-events-none fixed z-30/);

  const bubble = read('src/components/barnaby/BarnabyMicroBubble.tsx');
  assert.match(bubble, /preferredMaxWidth: viewport\.width < 640 \? 184 : 248/);
});

test('audit 6.1: header shows the build version visibly', () => {
  const header = read('src/components/navigation/AppHeader.tsx');
  assert.match(header, /data-build-version=\{BUILD_VERSION\}/);
  assert.match(header, /data-testid="app-header-build-version"/);
  assert.match(header, /\{formatBuildVersion\(\)\}/);
  const landing = read('src/components/landing/LandingHeader.tsx');
  assert.match(landing, /data-testid="landing-header-build-version"/);
  // One shared source: Barnaby's stamp and the header cannot drift.
  assert.match(read('src/components/barnaby/barnabyFloatingConfig.ts'), /BARNABY_BUILD_VERSION: string = BUILD_VERSION/);
});

test('audit 6.1: formatBuildVersion renders dates, SHAs and dev honestly', () => {
  assert.equal(formatBuildVersion('dev'), 'dev');
  assert.equal(formatBuildVersion(''), 'dev');
  assert.equal(formatBuildVersion('ea35a24'), 'ea35a24');
  const formatted = formatBuildVersion('2026-12-30T09:28:45.000Z');
  assert.match(formatted, /30 Dec 2026 · \d{2}:\d{2}/);
});
