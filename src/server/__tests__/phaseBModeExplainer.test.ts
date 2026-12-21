import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('Phase B3 — mode explainer on the Practice hub', () => {
  it('hub opens with the two mode explainer cards before the skill cards', () => {
    const practice = read('src/components/pages/PracticePage.tsx');
    assert.match(practice, /data-testid="practice-mode-explainer"/);
    assert.match(practice, /Strict, like test day: timed, audio plays once, no transcript/);
    assert.match(
      practice,
      /Learn with help: replay, transcript, captions, and explanations, untimed\./
    );
    const explainerAt = practice.indexOf('practice-mode-explainer');
    const skillsAt = practice.indexOf('id="practice-skills"');
    assert.ok(explainerAt > -1 && skillsAt > explainerAt);
  });

  it('hub header presents both modes evenly, no mock bias', () => {
    const practice = read('src/components/pages/PracticePage.tsx');
    assert.doesNotMatch(practice, /Timed practice built for test-day pacing/);
    assert.doesNotMatch(practice, /Start Timed Exam/);
    assert.match(practice, /Mock tests when you're ready\. Practice when you're learning\./);
    assert.match(practice, /Start a Full Mock Test/);
    assert.match(practice, /data-testid="practice-header-practice-skill"/);
    assert.match(practice, /Practice a Skill/);
  });

  it('no Timed button inside untimed Reading or Listening Practice', () => {
    for (const rel of [
      'src/components/reading/ReadingPracticeMode.tsx',
      'src/components/listening/ListeningPracticeMode.tsx'
    ]) {
      const src = read(rel);
      assert.doesNotMatch(src, /Practice papers \(Timed\)/);
    }
    // The Practice lobby "Browse practice papers" entry stays: papers are
    // still reachable inside Practice, just not sold as a timed mode.
    assert.match(
      read('src/components/reading/ReadingPracticeMode.tsx'),
      /Browse practice papers/
    );
  });
});
