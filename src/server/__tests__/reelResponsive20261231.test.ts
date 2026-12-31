import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const css = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');
const tail = css.slice(css.indexOf('Reel responsive layer'));
test('tables scroll, cards shrink, print restores tables', () => {
  for (const m of ['main .overflow-x-auto > table','min-width:min(34rem,160vw)','overflow-wrap:anywhere','@media print','overscroll-behavior-x:contain','main .bs-card,main .bs-panel{ min-width:0','main :is(.grid,.flex) > *{ min-width:0'])
    assert.ok(tail.includes(m), `missing ${m}`);
});
test('numbers tabular + clamp fluid, headings balance', () => {
  for (const m of ['font-variant-numeric:tabular-nums','clamp(1.625rem','clamp(2.125rem','text-wrap:balance','padding:clamp(.75rem,4vw,1.25rem)'])
    assert.ok(tail.includes(m), `missing ${m}`);
});
test('inputs 16px, touch 44px, safe-area every page', () => {
  for (const m of ['font-size:16px','(pointer:coarse)','min-height:44px; min-width:44px','env(safe-area-inset-bottom,0px)','env(safe-area-inset-left,0px)','100dvh','max-width:359px','touch-action:manipulation'])
    assert.ok(tail.includes(m), `missing ${m}`);
  assert.ok(!tail.includes('.home-page'));
});
