import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveLexicalTopicMeta } from '../../components/vocab/LexicalTopicPackGrid';
import { deriveVaultCounts } from '../../utils/studentNumbers';

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');

test('PageLoader hooks unconditional (reload #310 loop)', () => {
  const s = read('src/components/common/LoadingStates.tsx');
  // No early return at all now: hooks run unconditionally at the top
  // of PageLoader, before any conditional render.
  assert.equal(s.indexOf('if (!visible) return'), -1);
  const slowEffect = s.indexOf('setIsTakingLong(true)');
  const render = s.indexOf('return (', s.indexOf('export const PageLoader'));
  assert.ok(slowEffect > 0 && slowEffect < render, 'slow-timer effect must precede render');
});

test('Progress hero cannot squeeze to 90px at md', () => {
  const s = read('src/components/pages/ProgressPage.tsx');
  assert.match(s, /xl:flex-row/);
  assert.doesNotMatch(s, /md:flex-row md:items-center justify-between/);
  assert.match(s, /flex-1 min-w-0/);
});

test('Test Voice auditions preview persona', () => {
  const s = read('src/components/profile/AccentAndVoiceStudioPanel.tsx');
  assert.match(s, /previewPersona/);
  assert.match(s, /handleAuditionVoice\(previewPersona\)/);
  assert.match(s, /resolveSpeakerForAccentAndGender\(selectedAccent, voiceGender\)/);
});

test('pack descriptions distinct, no substring traps', () => {
  const media = resolveLexicalTopicMeta('Media, Arts & Entertainment');
  const tech = resolveLexicalTopicMeta('Technology & AI');
  const food = resolveLexicalTopicMeta('Food & Nutrition');
  const health = resolveLexicalTopicMeta('Health & Medicine');
  const everyday = resolveLexicalTopicMeta('Everyday English');
  const lifestyle = resolveLexicalTopicMeta('Lifestyle & Well-being');
  assert.notEqual(media.description, tech.description);
  assert.notEqual(food.description, health.description);
  assert.notEqual(everyday.description, lifestyle.description);
  assert.match(resolveLexicalTopicMeta('C2 Band-9 Mastery').description, /C2/);
});

test('vault counters exclude samples everywhere', () => {
  const counts = deriveVaultCounts([
    { id: 's1', mastered: false, sample: true } as any,
    { id: 'r1', mastered: false } as any
  ]);
  assert.equal(counts.unmastered, 1);
  for (const f of ['src/App.tsx', 'src/components/home/HomeExtendedBlocks.tsx']) {
    assert.match(read(f), /deriveVaultCounts\(getMistakes\(\)\)\.unmastered/);
  }
});

test('mastered union header + rollover preservation', () => {
  assert.match(read('src/components/VocabDeck.tsx'), /masteredCount=\{vocabMasteredUnion\.total\}/);
  assert.match(read('src/utils/dailySprintProgressStore.ts'), /Mastered vocab is permanent/);
});
