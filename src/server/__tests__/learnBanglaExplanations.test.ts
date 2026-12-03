import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import ReactDOMServer from 'react-dom/server';

import {
  LEARN_SKILL_META,
  LearnSkillModule,
  QUESTION_TYPE_BANGLA_EXPLANATIONS
} from '../../data/questionTypeBanglaData';
import {
  LEARN_BANGLA_STORAGE_KEY,
  loadLearnBanglaEnabled,
  saveLearnBanglaEnabled
} from '../../utils/learnBanglaPreferenceStore';
import { QuestionTypeBanglaGuide } from '../../components/learn/QuestionTypeBanglaGuide';
import { LearnPage } from '../../components/pages/LearnPage';
import { BandDescriptorsPage } from '../../components/pages/BandDescriptorsPage';
import { Task1Visualizer } from '../../components/Task1Visualizer';
import { ArgumentMatrix } from '../../components/ArgumentMatrix';
import { ModelAnswersPage } from '../../components/pages/ModelAnswersPage';

function installWindowStorageShim(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  const listeners = new Map<string, Set<EventListener>>();

  const localStorageShim = {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    }
  };

  const windowShim = {
    localStorage: localStorageShim,
    addEventListener(type: string, fn: EventListener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: EventListener) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(evt: Event) {
      listeners.get(evt.type)?.forEach((fn) => fn(evt));
      return true;
    }
  };

  (globalThis as any).localStorage = localStorageShim;
  (globalThis as any).window = windowShim;
  return { store };
}

function uninstallWindowStorageShim() {
  delete (globalThis as any).window;
  delete (globalThis as any).localStorage;
}

const BANGLA_SCRIPT_RE = /[\u0980-\u09FF]/;

describe('Learn Section — Toggleable Bangla Explanations Across All 4 Skills', () => {
  afterEach(() => {
    uninstallWindowStorageShim();
  });

  it('1. Covers every Listening, Reading, Writing, and Speaking question type with English + Bangla fields', () => {
    const counts: Record<LearnSkillModule, number> = {
      listening: 0,
      reading: 0,
      writing: 0,
      speaking: 0
    };

    for (const item of QUESTION_TYPE_BANGLA_EXPLANATIONS) {
      counts[item.module] += 1;

      assert.ok(item.title.trim().length > 3, `${item.id}: missing English title`);
      assert.ok(item.whatItAsksEn.trim().length > 20, `${item.id}: missing English explanation`);
      assert.ok(item.exampleEn.trim().length > 15, `${item.id}: missing English example`);
      assert.ok(item.practiceRoute.startsWith('/practice/'), `${item.id}: unexpected route`);

      assert.match(item.bangla.whatItAsks, BANGLA_SCRIPT_RE, `${item.id}: whatItAsks must contain Bangla`);
      assert.match(item.bangla.bdMistake, BANGLA_SCRIPT_RE, `${item.id}: bdMistake must contain Bangla`);
      assert.match(item.bangla.example, BANGLA_SCRIPT_RE, `${item.id}: example must contain Bangla`);
    }

    assert.ok(counts.listening >= 6, 'Expected at least 6 Listening question types');
    assert.ok(counts.reading >= 8, 'Expected at least 8 Reading question types');
    assert.ok(counts.writing >= 7, 'Expected at least 7 Writing question types');
    assert.ok(counts.speaking >= 4, 'Expected at least 4 Speaking question types');
    assert.equal(Object.keys(LEARN_SKILL_META).length, 4);
  });

  it('2. QuestionTypeBanglaGuide keeps English content unchanged and toggles Bangla layer cleanly ON and OFF', () => {
    installWindowStorageShim();

    // Toggled ON
    saveLearnBanglaEnabled(true);
    assert.equal(loadLearnBanglaEnabled(), true);
    const htmlOn = ReactDOMServer.renderToStaticMarkup(
      React.createElement(QuestionTypeBanglaGuide, { onNavigate: () => {} })
    );
    assert.match(htmlOn, /Form, Note, Table &amp; Flow-Chart Completion/);
    assert.match(htmlOn, /Listen to the recording and type the exact missing word/);
    assert.match(htmlOn, /bangla-explanation-layer-listening-form-note-table-completion/);
    assert.match(htmlOn, /প্রশ্নে কী চাওয়া হয়:/);
    assert.match(htmlOn, /বাংলাদেশী শিক্ষার্থীদের সাধারণ ভুল:/);
    assert.match(htmlOn, /উদাহরণ:/);
    assert.match(htmlOn, /aria-checked="true"/);

    // Toggled OFF
    saveLearnBanglaEnabled(false);
    assert.equal(loadLearnBanglaEnabled(), false);
    const htmlOff = ReactDOMServer.renderToStaticMarkup(
      React.createElement(QuestionTypeBanglaGuide, { onNavigate: () => {} })
    );
    // English remains 100% intact
    assert.match(htmlOff, /Form, Note, Table &amp; Flow-Chart Completion/);
    assert.match(htmlOff, /Listen to the recording and type the exact missing word/);
    assert.match(htmlOff, /Example:/);
    // Bangla explanation cards are completely hidden when toggled OFF
    assert.ok(!htmlOff.includes('bangla-explanation-layer-'));
    assert.ok(!htmlOff.includes('প্রশ্নে কী চাওয়া হয়:'));
    assert.ok(!htmlOff.includes('বাংলাদেশী শিক্ষার্থীদের সাধারণ ভুল:'));
    assert.match(htmlOff, /aria-checked="false"/);
  });

  it('3. LearnPage and Learn subpages integrate the toggleable Bangla layer cleanly without removing English', () => {
    installWindowStorageShim({ [LEARN_BANGLA_STORAGE_KEY]: 'true' });

    const learnHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(LearnPage, { onNavigate: () => {} })
    );
    assert.match(learnHtml, /Build the vocabulary, grammar, and habits behind Band 8\+/);
    assert.match(learnHtml, /learn-question-type-guide/);
    assert.match(learnHtml, /learn-qtype-tab-listening/);
    assert.match(learnHtml, /learn-qtype-tab-reading/);
    assert.match(learnHtml, /learn-qtype-tab-writing/);
    assert.match(learnHtml, /learn-qtype-tab-speaking/);

    const descriptorsOn = ReactDOMServer.renderToStaticMarkup(
      React.createElement(BandDescriptorsPage, { onBack: () => {}, onShowToast: () => {} })
    );
    assert.match(descriptorsOn, /IELTS Band Descriptors Decoder/);
    assert.match(descriptorsOn, /descriptor-bangla-TR/);

    const task1On = ReactDOMServer.renderToStaticMarkup(
      React.createElement(Task1Visualizer, { onShowToast: () => {} })
    );
    assert.match(task1On, /The 4-Paragraph Academic Task 1 Architecture/);
    assert.match(task1On, /task1-bangla-layer/);

    const matrixOn = ReactDOMServer.renderToStaticMarkup(
      React.createElement(ArgumentMatrix, { onTransferToMock: () => {}, onShowToast: () => {} })
    );
    assert.match(matrixOn, /Task 2 Essay Argument Generator/);
    assert.match(matrixOn, /argument-matrix-bangla-layer/);

    const modelsOn = ReactDOMServer.renderToStaticMarkup(
      React.createElement(ModelAnswersPage, { onBack: () => {}, onShowToast: () => {} })
    );
    assert.match(modelsOn, /IELTS Band 9\.0 Model Answer Bank/);
    assert.match(modelsOn, /model-answer-bangla-layer/);

    // Now toggle OFF and verify all subpages hide their Bangla layer while retaining full English
    saveLearnBanglaEnabled(false);

    const descriptorsOff = ReactDOMServer.renderToStaticMarkup(
      React.createElement(BandDescriptorsPage, { onBack: () => {}, onShowToast: () => {} })
    );
    assert.match(descriptorsOff, /IELTS Band Descriptors Decoder/);
    assert.ok(!descriptorsOff.includes('descriptor-bangla-'));

    const task1Off = ReactDOMServer.renderToStaticMarkup(
      React.createElement(Task1Visualizer, { onShowToast: () => {} })
    );
    assert.match(task1Off, /The 4-Paragraph Academic Task 1 Architecture/);
    assert.ok(!task1Off.includes('task1-bangla-layer'));

    const matrixOff = ReactDOMServer.renderToStaticMarkup(
      React.createElement(ArgumentMatrix, { onTransferToMock: () => {}, onShowToast: () => {} })
    );
    assert.match(matrixOff, /Task 2 Essay Argument Generator/);
    assert.ok(!matrixOff.includes('argument-matrix-bangla-layer'));

    const modelsOff = ReactDOMServer.renderToStaticMarkup(
      React.createElement(ModelAnswersPage, { onBack: () => {}, onShowToast: () => {} })
    );
    assert.match(modelsOff, /IELTS Band 9\.0 Model Answer Bank/);
    assert.ok(!modelsOff.includes('model-answer-bangla-layer'));
  });
});
