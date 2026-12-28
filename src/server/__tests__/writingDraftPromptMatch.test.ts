import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CD_WRITING_DRAFT_STORAGE_KEY,
  clearWritingTaskFromBothStores,
  resolveWritingTaskDraft,
  syncWritingTaskToBothStores
} from '../../utils/writingDraftPromptResolver';
import {
  ACTIVE_LAB_DRAFTS_STORAGE_KEY,
  loadActiveLabDrafts,
  mergeActiveLabDrafts,
  saveActiveLabDrafts
} from '../../services/adaptivePreferencesStore';
import {
  ACADEMIC_WRITING_SETS,
  CDIELTSWritingExamRoom,
  GENERAL_TRAINING_WRITING_SETS
} from '../../components/cdielts/CDIELTSWritingExamRoom';
import { AIMockSuite } from '../../components/AIMockSuite';
import { WritingLabPage } from '../../components/pages/WritingLabPage';

class MemoryStorage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(index: number) {
    return Array.from(this.map.keys())[index] ?? null;
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, val: string) {
    this.map.set(key, String(val));
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

const memStorage = new MemoryStorage();
Object.defineProperty(globalThis, 'localStorage', {
  value: memStorage,
  writable: true,
  configurable: true
});

// Realistic ~210-word learner draft arguing about making physical education compulsory in secondary schools
const PE_DRAFT_210_WORDS = [
  'In many modern societies, governments and school boards debate whether daily physical education should be made compulsory for all secondary school students until graduation.',
  'While some critics argue that mandatory athletic classes consume valuable academic study time and restrict personal freedom, I strongly believe that compulsory physical education is vital for adolescent health and cognitive performance.',
  'First, surging rates of adolescent obesity and sedentary habits caused by excessive screen time pose a serious public health challenge.',
  'When secondary schools require regular physical exercise, students develop lifelong fitness routines that reduce cardiovascular risks and improve sleep quality.',
  'Furthermore, moderate aerobic activity in PE classes sharpens concentration and lowers examination stress, which directly supports academic achievement in subjects such as mathematics and science.',
  'Admittedly, forcing teenagers to participate in competitive sports without choice can cause anxiety for less athletic pupils.',
  'However, schools can respect personal freedom by offering varied physical activities such as swimming, cycling, yoga, and team games rather than rigid military drills.',
  'In conclusion, making physical education compulsory in secondary schools is a necessary investment in student well-being, provided learners are given diverse, enjoyable exercise options that fit their individual abilities and academic schedules.'
].join(' ');

const ALL_EXAM_SETS = [...ACADEMIC_WRITING_SETS, ...GENERAL_TRAINING_WRITING_SETS];

describe('Writing Lab saved-draft prompt matching & cross-mode restoration', () => {
  beforeEach(() => {
    memStorage.clear();
  });

  it('1. Keeps Writing Lab entry on the mode chooser (Practice vs CD Exam Mock Test)', () => {
    const html = renderToStaticMarkup(
      React.createElement(WritingLabPage, {
        onBack: () => {},
        onShowToast: () => {},
        onTransferToMock: () => {}
      })
    );
    assert.ok(html.includes('CD Exam Mock Test'));
    assert.ok(html.includes('Open Practice'));
    assert.ok(html.includes('Two separate Writing modes'));
  });

  it('2. Re-attaches a 210-word compulsory PE draft stamped with Practical Life Skills (Set 4) to its Physical Education prompt in both Exam Room and Practice', () => {
    const practicalLifeSkillsPrompt = ACADEMIC_WRITING_SETS[3].task2Prompt;
    assert.ok(practicalLifeSkillsPrompt.includes('practical life skills'));

    // Simulate legacy bug: CD Exam autosave stamped selectedSetIdx: 3 (practical life skills) onto the PE essay,
    // while Practice had an empty activeLabDrafts entry with a newer timestamp.
    memStorage.setItem(
      CD_WRITING_DRAFT_STORAGE_KEY,
      JSON.stringify({
        examFormat: 'Academic',
        selectedSetIdx: 3,
        activeTask: 2,
        task1Text: '',
        task2Text: PE_DRAFT_210_WORDS,
        task2Prompt: practicalLifeSkillsPrompt,
        updatedAt: Date.now() - 10_000
      })
    );
    memStorage.setItem(
      ACTIVE_LAB_DRAFTS_STORAGE_KEY,
      JSON.stringify({
        activeModule: 'writing',
        writingTask1PromptId: 'renewable_chart',
        writingTask1Draft: '',
        writingTask2Draft: '',
        readingPassageId: '',
        listeningSection: 1,
        updatedAt: Date.now()
      })
    );

    const resolved = resolveWritingTaskDraft({
      taskType: 2,
      examSets: ALL_EXAM_SETS,
      preferExamFormat: 'Academic'
    });

    assert.strictEqual(resolved.draftText, PE_DRAFT_210_WORDS, 'Draft text must remain 100% unchanged');
    assert.strictEqual(resolved.status, 'matched_catalog_prompt');
    assert.strictEqual(resolved.reattachedFromMismatch, true);
    assert.ok(
      resolved.promptText.toLowerCase().includes('physical education'),
      `Expected physical education prompt, got: ${resolved.promptText}`
    );
    assert.ok(
      resolved.promptText.toLowerCase().includes('compulsory'),
      `Expected compulsory PE prompt, got: ${resolved.promptText}`
    );
    assert.ok(resolved.note && resolved.note.length > 10);

    // Practice (AIMockSuite) SSR check: shows PE draft + PE prompt + note (NOT empty under free university!)
    const practiceHtml = renderToStaticMarkup(
      React.createElement(AIMockSuite, {
        onShowToast: () => {}
      })
    );
    assert.ok(practiceHtml.includes('surging rates of adolescent obesity'));
    assert.ok(practiceHtml.includes('daily intensive physical education compulsory'));
    assert.ok(practiceHtml.includes('writing-practice-prompt-note'));
    assert.ok(!practiceHtml.includes('university education should be free'));

    // Provenance gate: this legacy draft has no cd_exam stamp, so the
    // strict CD room must NOT seed from it (mode separation) — it
    // stays recoverable in Practice above, never auto-seeds an exam.
    const examLegacyHtml = renderToStaticMarkup(
      React.createElement(CDIELTSWritingExamRoom, {
        onExit: () => {},
        onShowToast: () => {}
      })
    );
    assert.ok(!examLegacyHtml.includes('surging rates of adolescent obesity'));

    // The same draft stamped as CD exam work (the original autosave
    // bug) re-attaches in the Exam Room too.
    memStorage.setItem(
      CD_WRITING_DRAFT_STORAGE_KEY,
      JSON.stringify({
        examFormat: 'Academic',
        selectedSetIdx: 3,
        activeTask: 2,
        task1Text: '',
        task2Text: PE_DRAFT_210_WORDS,
        task2Prompt: practicalLifeSkillsPrompt,
        provenance: { mode: 'cd_exam', source: 'cd_writing_room' },
        updatedAt: Date.now() - 10_000
      })
    );
    // CD Exam Mock Test SSR check: opens Part 2 with exact draft + PE prompt + note (NOT practical life skills!)
    const examHtml = renderToStaticMarkup(
      React.createElement(CDIELTSWritingExamRoom, {
        onExit: () => {},
        onShowToast: () => {}
      })
    );
    assert.ok(examHtml.includes('surging rates of adolescent obesity'));
    assert.ok(examHtml.includes('daily intensive physical education compulsory'));
    assert.ok(examHtml.includes('writing-exam-prompt-note'));
    assert.ok(!examHtml.includes('replace traditional academic subjects with practical life skills'));
  });

  it('3. Also re-attaches a saved PE draft when no task2Prompt was recorded at all (missing prompt metadata)', () => {
    memStorage.setItem(
      CD_WRITING_DRAFT_STORAGE_KEY,
      JSON.stringify({
        examFormat: 'Academic',
        selectedSetIdx: 0,
        activeTask: 2,
        task1Text: '',
        task2Text: PE_DRAFT_210_WORDS,
        updatedAt: Date.now()
      })
    );

    const resolved = resolveWritingTaskDraft({
      taskType: 2,
      examSets: ALL_EXAM_SETS
    });
    assert.strictEqual(resolved.draftText, PE_DRAFT_210_WORDS);
    assert.ok(resolved.promptText.toLowerCase().includes('physical education'));
    assert.strictEqual(resolved.reattachedFromMismatch, true);
  });

  it('4. Shows draft with its own prompt text and clear note (never silently attaching to a different prompt) when original prompt cannot be determined', () => {
    const uncataloguedEssay = [
      'Aquaculture hatcheries along subarctic fjords face intricate thermodynamic regulations regarding kelp nutrient cycling and acoustic sonar deterrence for wild seals.',
      'Marine engineers argue that offshore kelp scaffolding stabilizes coastal salinity gradients during spring meltwater pulses, whereas artisanal fishermen worry about benthic trawl clearance.',
      'Balancing tidal turbine placement with sea-otter foraging corridors requires adaptive hydrophone telemetry and seasonal marine zoning laws across northern archipelagos.'
    ].join(' ');

    // Case 4a: Draft has its own preserved custom prompt text not in any built-in exam set
    const customPrompt =
      'Offshore fjord aquaculture should prioritize kelp scaffolding over benthic trawling. To what extent do you agree or disagree?';
    memStorage.setItem(
      CD_WRITING_DRAFT_STORAGE_KEY,
      JSON.stringify({
        examFormat: 'Academic',
        selectedSetIdx: 3,
        activeTask: 2,
        task1Text: '',
        task2Text: uncataloguedEssay,
        task2Prompt: customPrompt,
        updatedAt: Date.now()
      })
    );

    const withOwnPrompt = resolveWritingTaskDraft({
      taskType: 2,
      examSets: ALL_EXAM_SETS
    });
    assert.strictEqual(withOwnPrompt.draftText, uncataloguedEssay);
    assert.strictEqual(withOwnPrompt.promptText, customPrompt);
    assert.ok(withOwnPrompt.note && withOwnPrompt.note.length > 10);

    // Case 4b: Draft has NO prompt (or only mismatched practical life skills stamp) and matches NO catalog prompt
    memStorage.setItem(
      CD_WRITING_DRAFT_STORAGE_KEY,
      JSON.stringify({
        examFormat: 'Academic',
        selectedSetIdx: 3,
        activeTask: 2,
        task1Text: '',
        task2Text: uncataloguedEssay,
        task2Prompt: ACADEMIC_WRITING_SETS[3].task2Prompt,
        provenance: { mode: 'cd_exam', source: 'cd_writing_room' },
        updatedAt: Date.now()
      })
    );

    const indeterminable = resolveWritingTaskDraft({
      taskType: 2,
      examSets: ALL_EXAM_SETS
    });
    assert.strictEqual(indeterminable.draftText, uncataloguedEssay);
    assert.strictEqual(indeterminable.status, 'indeterminable');
    assert.strictEqual(indeterminable.promptText, '', 'Must NOT display unrelated practical life skills prompt');
    assert.ok(indeterminable.note && indeterminable.note.toLowerCase().includes('could not be determined'));

    const practiceIndetHtml = renderToStaticMarkup(
      React.createElement(AIMockSuite, { onShowToast: () => {} })
    );
    assert.ok(practiceIndetHtml.includes('Aquaculture hatcheries'));
    assert.ok(practiceIndetHtml.includes('could not be determined'));
    assert.ok(!practiceIndetHtml.includes('university education should be free'));
    assert.ok(!practiceIndetHtml.includes('practical life skills'));

    const examIndetHtml = renderToStaticMarkup(
      React.createElement(CDIELTSWritingExamRoom, { onExit: () => {}, onShowToast: () => {} })
    );
    assert.ok(examIndetHtml.includes('Aquaculture hatcheries'));
    assert.ok(examIndetHtml.includes('could not be determined'));
    assert.ok(!examIndetHtml.includes('replace traditional academic subjects with practical life skills'));
  });

  it('5. Preserves verified exam-set drafts cleanly across Practice and Exam Room and clears both stores cleanly', () => {
    const remoteWorkSet = ACADEMIC_WRITING_SETS[1];
    const remoteWorkDraft =
      'Working from home permanently has transformed urban offices and commuter routines across metropolitan cities. While remote employment cuts commuting time and improves work-life balance, it can also reduce spontaneous teamwork and hurt city-centre cafes.';

    syncWritingTaskToBothStores({
      taskType: 2,
      draftText: remoteWorkDraft,
      promptText: remoteWorkSet.task2Prompt,
      promptId: remoteWorkSet.id,
      promptVerified: true,
      examFormat: 'Academic',
      selectedSetIdx: 1,
      activeTask: 2
    });

    const resolved = resolveWritingTaskDraft({
      taskType: 2,
      examSets: ALL_EXAM_SETS,
      preferExamFormat: 'Academic'
    });
    assert.strictEqual(resolved.status, 'matched_exam_set');
    assert.strictEqual(resolved.matchedSetId, remoteWorkSet.id);
    assert.strictEqual(resolved.promptText, remoteWorkSet.task2Prompt);
    assert.strictEqual(resolved.draftText, remoteWorkDraft);

    // Ensure cloud merge preserves verified prompt metadata when draft matches
    const localLab = loadActiveLabDrafts();
    const merged = mergeActiveLabDrafts(localLab, {
      activeModule: 'writing',
      writingTask1PromptId: 'renewable_chart',
      writingTask1Draft: '',
      writingTask2Draft: remoteWorkDraft,
      readingPassageId: '',
      listeningSection: 1,
      updatedAt: localLab.updatedAt + 1000
    });
    assert.strictEqual(merged.writingTask2Prompt, remoteWorkSet.task2Prompt);
    assert.strictEqual(merged.writingTask2PromptVerified, true);

    // Clearing removes draft from both stores cleanly
    clearWritingTaskFromBothStores(2);
    const afterClear = resolveWritingTaskDraft({
      taskType: 2,
      examSets: ALL_EXAM_SETS
    });
    assert.strictEqual(afterClear.status, 'clean_default');
    assert.strictEqual(afterClear.draftText, '');
  });

  it('6. Re-attaches a compulsory PE essay without the word obesity when stamped with Free University Education or Practical Life Skills', () => {
    const simplePeEssay = [
      'Physical education has long been debated in school systems around the world.',
      'Some educators claim that making physical education compulsory takes away time from core academic subjects such as mathematics and languages.',
      'However, I strongly agree that schools must keep physical education mandatory for every student.',
      'Regular exercise, sports, and athletics build physical fitness, teamwork, and mental resilience during a busy school week.',
      'Therefore, compulsory physical education helps young people stay healthy and focused inside the classroom.'
    ].join(' ');

    for (const wrongPrompt of [ACADEMIC_WRITING_SETS[0].task2Prompt, ACADEMIC_WRITING_SETS[3].task2Prompt]) {
      memStorage.setItem(
        CD_WRITING_DRAFT_STORAGE_KEY,
        JSON.stringify({
          examFormat: 'Academic',
          selectedSetIdx: 0,
          activeTask: 2,
          task1Text: '',
          task2Text: simplePeEssay,
          task2Prompt: wrongPrompt,
          updatedAt: Date.now()
        })
      );

      const resolved = resolveWritingTaskDraft({
        taskType: 2,
        examSets: ALL_EXAM_SETS,
        preferExamFormat: 'Academic'
      });

      assert.strictEqual(resolved.draftText, simplePeEssay);
      assert.strictEqual(resolved.reattachedFromMismatch, true);
      assert.ok(
        resolved.promptText.toLowerCase().includes('physical education'),
        `Expected physical education prompt, got: ${resolved.promptText}`
      );
      assert.ok(!resolved.promptText.toLowerCase().includes('university'));
      assert.ok(!resolved.promptText.toLowerCase().includes('practical life skills'));
    }
  });

  it('7. Recovers a compulsory PE essay even if task2PromptVerified=true was already stamped onto Practical Life Skills and the essay uses skills/life/strong/traditional', () => {
    const peEssayWithSharedFramingWords = [
      'Many people strongly believe that physical education should be compulsory for every school student because modern life involves too little exercise.',
      'Critics argue that making PE compulsory takes time away from traditional academic subjects, leaving pupils with weaker exam grades.',
      'However, sports and regular fitness routines build teamwork skills, discipline, and healthy habits for daily life.',
      'When basic physical activity is lacking in schools, young learners suffer from stress and poor concentration.',
      'Therefore, compulsory physical education is vital alongside traditional subjects.'
    ].join(' ');

    memStorage.setItem(
      CD_WRITING_DRAFT_STORAGE_KEY,
      JSON.stringify({
        examFormat: 'Academic',
        selectedSetIdx: 3,
        activeTask: 2,
        task1Text: '',
        task2Text: peEssayWithSharedFramingWords,
        task2Prompt: ACADEMIC_WRITING_SETS[3].task2Prompt,
        task2PromptId: ACADEMIC_WRITING_SETS[3].id,
        task2PromptVerified: true,
        provenance: { mode: 'cd_exam', source: 'cd_writing_room' },
        updatedAt: Date.now() - 5000
      })
    );

    const resolved = resolveWritingTaskDraft({
      taskType: 2,
      examSets: ALL_EXAM_SETS,
      preferExamFormat: 'Academic'
    });

    assert.strictEqual(resolved.draftText, peEssayWithSharedFramingWords);
    assert.strictEqual(resolved.reattachedFromMismatch, true);
    assert.ok(resolved.promptText.toLowerCase().includes('physical education'));
    assert.ok(!resolved.promptText.toLowerCase().includes('practical life skills'));

    const practiceHtml = renderToStaticMarkup(
      React.createElement(AIMockSuite, { onShowToast: () => {} })
    );
    assert.ok(practiceHtml.includes('physical education should be compulsory'));
    assert.ok(practiceHtml.includes('daily intensive physical education compulsory'));
    assert.ok(!practiceHtml.includes('university education should be free'));

    const examHtml = renderToStaticMarkup(
      React.createElement(CDIELTSWritingExamRoom, { onExit: () => {}, onShowToast: () => {} })
    );
    assert.ok(examHtml.includes('physical education should be compulsory'));
    assert.ok(examHtml.includes('daily intensive physical education compulsory'));
    assert.ok(!examHtml.includes('replace traditional academic subjects with practical life skills'));
  });
});
