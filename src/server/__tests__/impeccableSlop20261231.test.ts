import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}
test('no decorative glow blobs or bounce icons remain', () => {
  const tsx = walk(path.join(root, 'src')).filter((f) => f.endsWith('.tsx'));
  for (const f of tsx) {
    const s = fs.readFileSync(f, 'utf8');
    assert.ok(!s.includes('animate-bounce'), f);
    // Examiner avatar state halo is functional status colour, not decoration.
    if (!f.endsWith('CuteChubbyExaminerAvatar.tsx')) assert.ok(!s.includes('blur-3xl'), f);
  }
});
test('detector palette, side-tab, token borders, export font fixed', () => {
  assert.ok(!read('src/components/questions/VerifiedDrillPlayer.tsx').includes('border-l-2'));
  assert.ok(!read('src/components/speaking/SpeakingTranscriptHighlighter.tsx').includes('border-b-2'));
  assert.ok(!read('src/utils/exportSingleFileHtml.ts').includes('Plus Jakarta'));
  assert.ok(!read('src/components/home/LondonSunsetHeroBanner.tsx').includes('BandSprint Education'));
});
