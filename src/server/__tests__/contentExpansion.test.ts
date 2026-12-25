import test from 'node:test';
import assert from 'node:assert/strict';
import {
  READING_EXPANSION_SET,
  LISTENING_EXPANSION_SECTION,
  WRITING_TASK1_EXPANSION_PROMPTS,
  CONTENT_EXPANSION_COUNTS,
  expansionReadingToQuestionItems,
  expansionListeningToQuestionItems,
  expansionListeningSectionDetail,
} from '../../data/contentExpansion2026';
import { MOCK_EXAM_SETS } from '../../data/mockExams';
import {
  buildPracticePaper,
  PRACTICE_10_21_NOTICE,
} from '../../data/practicePapers10to21';
import { getVolumeCompanionPrompts } from '../../data/volumePrompts10to21';

const allQuestions = [
  ...READING_EXPANSION_SET.questions,
  ...LISTENING_EXPANSION_SECTION.questions,
];

test('expansion ids are unique across reading, listening and writing', () => {
  const ids = [
    READING_EXPANSION_SET.id,
    LISTENING_EXPANSION_SECTION.id,
    ...allQuestions.map((q) => q.id),
    ...WRITING_TASK1_EXPANSION_PROMPTS.map((p) => p.id),
  ];
  assert.equal(new Set(ids).size, ids.length);
});

test('reading set: YNNG + matching-information + 4-option MCQ present, keys valid', () => {
  const byType = CONTENT_EXPANSION_COUNTS.readingByType;
  assert.equal(byType.yes_no_not_given, 4);
  assert.equal(byType.matching_information, 4);
  assert.equal(byType.multiple_choice_4, 3);
  assert.equal(byType.sentence_completion, 2);
  assert.equal(CONTENT_EXPANSION_COUNTS.readingQuestions, 13);

  const labels = READING_EXPANSION_SET.paragraphs.map((p) => p.label);
  assert.deepEqual(labels, ['A', 'B', 'C', 'D', 'E']);
  for (const p of READING_EXPANSION_SET.paragraphs) {
    assert.ok(p.text.split(/\s+/).length >= 80, `paragraph ${p.label} too thin`);
  }

  for (const q of READING_EXPANSION_SET.questions) {
    assert.ok(q.answer.trim(), `${q.id} missing answer key`);
    assert.ok(q.explanation.trim(), `${q.id} missing explanation`);
    assert.ok(q.evidenceParagraph && labels.includes(q.evidenceParagraph), q.id);
    if (q.type === 'yes_no_not_given') {
      assert.deepEqual(q.options, ['YES', 'NO', 'NOT GIVEN'], q.id);
      assert.ok(['YES', 'NO', 'NOT GIVEN'].includes(q.answer), q.id);
    }
    if (q.type === 'matching_information') {
      assert.deepEqual(q.options, labels, q.id);
      assert.ok(labels.includes(q.answer), q.id);
      assert.equal(q.answer, q.evidenceParagraph, `${q.id} key must point at evidence paragraph`);
    }
    if (q.type === 'multiple_choice_4') {
      assert.equal(q.options?.length, 4, `${q.id} must have exactly 4 options`);
      assert.ok(q.options!.includes(q.answer), `${q.id} answer not among options`);
      assert.equal(new Set(q.options).size, 4, `${q.id} duplicate options`);
    }
    if (q.type === 'sentence_completion') {
      assert.ok(q.answer.split(/\s+/).length <= 2, `${q.id} exceeds word limit`);
      const passage = READING_EXPANSION_SET.paragraphs.map((p) => p.text).join(' ').toLowerCase();
      assert.ok(passage.includes(q.answer.toLowerCase()), `${q.id} answer not in passage`);
    }
  }
  // YNNG must actually exercise all three values, incl. a genuine NOT GIVEN.
  const ynngAnswers = new Set(
    READING_EXPANSION_SET.questions.filter((q) => q.type === 'yes_no_not_given').map((q) => q.answer),
  );
  assert.deepEqual([...ynngAnswers].sort(), ['NO', 'NOT GIVEN', 'YES']);
});

test('listening section: map-labelling + form-completion wired to script and plan', () => {
  const byType = CONTENT_EXPANSION_COUNTS.listeningByType;
  assert.equal(byType.map_labelling, 5);
  assert.equal(byType.form_completion, 5);
  assert.equal(CONTENT_EXPANSION_COUNTS.listeningQuestions, 10);

  const mapLabels = LISTENING_EXPANSION_SECTION.mapPoints.map((m) => m.label);
  assert.deepEqual(mapLabels, ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
  const usedMapAnswers = new Set<string>();

  for (const q of LISTENING_EXPANSION_SECTION.questions) {
    assert.ok(q.answer.trim(), `${q.id} missing answer key`);
    assert.ok(q.explanation.trim(), `${q.id} missing explanation`);
    if (q.type === 'map_labelling') {
      assert.deepEqual(q.options, mapLabels, q.id);
      assert.ok(mapLabels.includes(q.answer), q.id);
      assert.ok(!usedMapAnswers.has(q.answer), `${q.id} reuses map point ${q.answer}`);
      usedMapAnswers.add(q.answer);
      // The place named in the prompt must be located in the script.
      const place = q.prompt.toLowerCase().replace(/'s plot$/, "'s plot");
      assert.ok(
        LISTENING_EXPANSION_SECTION.script.toLowerCase().includes(place),
        `${q.id}: "${place}" not located in script`,
      );
    }
    if (q.type === 'form_completion') {
      assert.ok(q.prompt.includes('________'), `${q.id} form gap missing`);
      assert.ok(q.answer.split(/\s+/).length <= 2, `${q.id} exceeds word limit`);
    }
  }
  // Form answers must be audible in the script (spelled name, numbers, day).
  const script = LISTENING_EXPANSION_SECTION.script;
  for (const needle of ['half past ten', 'four pounds', 'N-A-I-R', 'two-one-four', 'Thursday']) {
    assert.ok(script.includes(needle), `script missing form evidence: ${needle}`);
  }
});

test('writing Task 1 expansion: process, map and mixed-chart with data tables', () => {
  assert.equal(CONTENT_EXPANSION_COUNTS.writingTask1Prompts, 3);
  assert.deepEqual(
    [...CONTENT_EXPANSION_COUNTS.writingVisualTypes].sort(),
    ['map', 'mixed_chart', 'process'],
  );
  for (const p of WRITING_TASK1_EXPANSION_PROMPTS) {
    assert.ok(p.prompt.includes('150 words'), p.id);
    assert.equal(p.minimumWords, 150, p.id);
    assert.ok(p.visualDescription.length > 40, p.id);
    assert.ok(p.dataTable.columns.length >= 2, p.id);
    assert.ok(p.dataTable.rows.length >= 4, `${p.id} data table too thin`);
    for (const row of p.dataTable.rows) {
      assert.equal(row.length, p.dataTable.columns.length, `${p.id} ragged data row`);
      assert.ok(row.every((cell) => cell.trim().length > 0), `${p.id} empty data cell`);
    }
    assert.ok(p.keyFeaturesToCover.length >= 3, p.id);
    assert.match(p.dataNote, /Original BandSprint prompt/, p.id);
  }
});

test('derived counts match the data, and adapters produce existing shapes', () => {
  assert.equal(CONTENT_EXPANSION_COUNTS.readingQuestions, READING_EXPANSION_SET.questions.length);
  assert.equal(
    CONTENT_EXPANSION_COUNTS.listeningQuestions,
    LISTENING_EXPANSION_SECTION.questions.length,
  );
  const readingItems = expansionReadingToQuestionItems(100);
  assert.equal(readingItems.length, 13);
  assert.equal(new Set(readingItems.map((q) => q.id)).size, 13);
  assert.ok(readingItems.every((q) => q.section === 'reading' && q.correctAnswer));
  const listeningItems = expansionListeningToQuestionItems(200);
  assert.equal(listeningItems.length, 10);
  assert.ok(listeningItems.every((q) => q.section === 'listening' && q.correctAnswer));
  const detail = expansionListeningSectionDetail();
  assert.equal(detail.sectionNumber, 2);
  assert.equal(detail.isAvailable, true);
  assert.ok(detail.script && detail.script.length > 500);
  // Registry honesty: expansion is not smuggled into the full-paper list.
  assert.ok(!MOCK_EXAM_SETS.some((s) => s.id === READING_EXPANSION_SET.id));
  assert.ok(!MOCK_EXAM_SETS.some((s) => s.id === LISTENING_EXPANSION_SECTION.id));
});

test('Franken-paper: full-length sets are labelled mixed drills, quick sets coherent', () => {
  for (const edition of ['Academic', 'General Training'] as const) {
    for (const skill of ['listening', 'reading'] as const) {
      const full = buildPracticePaper(21, edition, 1, skill, { fullLength: true });
      // GT Reading bank holds fewer distinct questions, so its full-length
      // set honestly caps below 40 rather than repeating questions.
      if (edition === 'General Training' && skill === 'reading') {
        assert.ok(full.totalQuestions < 40, `${edition} ${skill} caps at bank size`);
      } else {
        assert.equal(full.totalQuestions, 40, `${edition} ${skill}`);
      }
      assert.equal(full.composition, 'mixed_drills', `${edition} ${skill} must be labelled mixed`);
      assert.match(full.title, /Mixed drills, not a single coherent paper/);
      assert.match(full.compositionNotice, /not as one coherent exam paper/);
      for (const sec of full.sections) {
        assert.equal(sec.isMixedDrill, sec.sourceTitles.length > 1, sec.title);
        if (sec.isMixedDrill) {
          assert.match(sec.title, /Mixed drills — \d+ unrelated/);
          assert.match(sec.subtitle, /Mixed drills stitched from:/);
          for (const src of sec.sourceTitles) assert.ok(sec.subtitle.includes(src), src);
        }
      }
      assert.ok(full.sections.some((s) => s.isMixedDrill), `${edition} ${skill} stitches sources`);

      const quick = buildPracticePaper(21, edition, 1, skill);
      assert.equal(quick.composition, 'coherent', `${edition} ${skill} quick set`);
      assert.ok(quick.sections.every((s) => !s.isMixedDrill && s.sourceTitles.length === 1));
      assert.doesNotMatch(quick.title, /Mixed drills/);
    }
  }
  assert.match(PRACTICE_10_21_NOTICE, /mixed drills/);
  assert.match(PRACTICE_10_21_NOTICE, /not one coherent paper/);
});

test('volume companion prompts are labelled standalone drills, not a paper', () => {
  for (let vol = 10; vol <= 21; vol++) {
    const p = getVolumeCompanionPrompts(vol);
    assert.equal(p.composition, 'standalone_drills');
    assert.match(p.compositionNotice, /not one coherent exam paper/);
  }
});
