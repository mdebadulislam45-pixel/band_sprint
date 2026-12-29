import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MOCK_EXAM_SETS } from '../../data/mockExams';
import { FULL_MOCK_SET_COUNT } from '../../data/contentCounts';
import { LISTENING_SET_CATALOG } from '../../data/listeningSetCatalog';
import { isAnswerCorrect } from '../../utils/listeningAnswerEvaluator';

const wc = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;

describe('BandSprint Original Academic Mock 6 (content depth)', () => {
  const set = MOCK_EXAM_SETS.find((s) => s.id === 'original-academic-6');

  it('is wired into the registry, headline count and listening catalog', () => {
    assert.ok(set, 'original-academic-6 must be in MOCK_EXAM_SETS');
    assert.equal(set.format, 'Academic');
    assert.equal(FULL_MOCK_SET_COUNT, MOCK_EXAM_SETS.length);
    assert.equal(MOCK_EXAM_SETS.filter((s) => s.format === 'Academic').length, 5);
    assert.equal(MOCK_EXAM_SETS.filter((s) => s.format === 'General Training').length, 1);
    const catalogEntry = LISTENING_SET_CATALOG.find((c) => c.id === set.id);
    assert.ok(catalogEntry, 'catalog must list the new set');
    assert.equal(catalogEntry.title, set.title);
    assert.equal(catalogEntry.questionCount, 40);
    // Honest labelling: original BandSprint content, no Cambridge claim.
    assert.match(set.title + set.source, /Original/);
    assert.doesNotMatch(set.title + set.source + set.badge, /cambridge/i);
  });

  it('carries a full paper: 4 listening sections, 40+40 questions, 3 passages', () => {
    assert.ok(set);
    for (let n = 1; n <= 4; n++) {
      const sec = set.listeningSections?.[n as 1 | 2 | 3 | 4];
      assert.ok(sec?.isAvailable && sec.script, `Section ${n} available`);
      assert.ok(wc(sec.script) >= 600, `Section ${n} >= 600 words (got ${wc(sec.script)})`);
      assert.ok(set.listeningScript.includes(sec.script.trim()), `Section ${n} in full script`);
    }
    assert.ok(wc(set.listeningScript) >= 2800);
    const listening = set.questions.filter((q) => q.section === 'listening');
    const reading = set.questions.filter((q) => q.section === 'reading');
    assert.equal(listening.length, 40);
    assert.equal(reading.length, 40);
    assert.deepEqual(listening.map((q) => q.id), Array.from({ length: 40 }, (_, i) => i + 1));
    assert.deepEqual(reading.map((q) => q.id), Array.from({ length: 40 }, (_, i) => i + 41));
    const passages = set.readingPassage
      .split(/(?=(?:READING\s+)?PASSAGE\s+[123]\b)/i)
      .map((p) => p.trim())
      .filter(Boolean);
    assert.equal(passages.length, 3);
    for (const p of passages) assert.ok(wc(p) >= 700, `passage >= 700 words (got ${wc(p)})`);
  });

  it('answer keys are complete, evaluable and not duplicated from other sets', () => {
    assert.ok(set);
    for (const q of set.questions) {
      assert.ok(q.correctAnswer.trim().length > 0, `Q${q.id} answer`);
      assert.ok(q.explanation.trim().length > 0, `Q${q.id} explanation`);
      if (q.options) assert.ok(q.options.includes(q.correctAnswer), `Q${q.id} answer in options`);
      assert.ok(isAnswerCorrect(q as any, q.correctAnswer), `Q${q.id} evaluates correct`);
      for (const alt of q.acceptableAnswers ?? []) {
        assert.ok(isAnswerCorrect(q as any, alt), `Q${q.id} accepts "${alt}"`);
      }
    }
    const norm = (p: string) => p.trim().toLowerCase().replace(/\s+/g, ' ');
    const others = new Set(
      MOCK_EXAM_SETS.filter((s) => s.id !== set.id).flatMap((s) => s.questions.map((q) => norm(q.prompt)))
    );
    for (const q of set.questions) {
      assert.ok(!others.has(norm(q.prompt)), `Q${q.id} prompt duplicates another set`);
    }
    assert.equal(new Set(set.questions.map((q) => norm(q.prompt))).size, 80);
  });

  it('writing tasks ship with full-length original models', () => {
    assert.ok(set);
    assert.ok(set.task1Prompt && set.task1Prompt.length > 15);
    assert.ok(set.task1Type && ['chart', 'table', 'process', 'letter', 'map'].includes(set.task1Type));
    assert.ok(wc(set.task1Model ?? '') >= 150, 'Task 1 model >= 150 words');
    assert.ok(wc(set.modelEssay) >= 250, 'Task 2 model >= 250 words');
  });
});
