import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('Phase B5 — Writing Practice one editor, one prompt', () => {
  it('practice tab stacks picker + single editor, no second editor surface', () => {
    const page = read('src/components/pages/WritingLabPage.tsx');
    assert.doesNotMatch(page, /LiveRubricOverlayPanel/);
    assert.equal(page.match(/<AIMockSuite/g)?.length, 1);
    assert.match(page, /One editor, one prompt \(Phase B5\)/);
  });

  it('picker highlight mirrors the editor prompt via onPromptChange', () => {
    const page = read('src/components/pages/WritingLabPage.tsx');
    assert.match(page, /activePromptId=\{editorPromptId \|\| sandboxPromptSelection\?\.promptId\}/);
    assert.match(page, /onPromptChange=\{\(info\) => setEditorPromptId\(info\.promptId\)\}/);
    const suite = read('src/components/AIMockSuite.tsx');
    assert.match(suite, /onPromptChange\?\.\(\{/);
    assert.match(suite, /promptText: prompt/);
  });

  it('a draft with real text keeps its prompt when a new prompt is loaded', () => {
    const suite = read('src/components/AIMockSuite.tsx');
    assert.match(suite, /Phase B5 draft protection/);
    assert.match(
      suite,
      /if \(essayText\.trim\(\) && externalPromptSelection\.prompt !== promptRef\.current\)/
    );
    assert.match(suite, /your draft is untouched/);
  });
});
