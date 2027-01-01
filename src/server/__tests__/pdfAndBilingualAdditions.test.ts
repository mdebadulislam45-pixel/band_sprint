import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import ReactDOMServer from 'react-dom/server';

import { IELTS_QUESTION_BANK, QUESTION_BANK_MERGED_INTO } from '../../data/ieltsQuestionBankData';
import { BILINGUAL_QUESTION_BANK_ADDITIONS } from '../../data/bilingualQuestionAdditions';
import { IELTS_BILINGUAL_TIPS, TIPS_MODULE_META, TipsModuleId } from '../../data/ieltsBilingualTipsData';
import { BilingualTipsAndTricksPanel } from '../../components/learn/BilingualTipsAndTricksPanel';
import { BanglaIELTSGuide } from '../../components/BanglaIELTSGuide';
import { exportScorecardPdf, exportAnalyticsReportPdf } from '../../utils/pdfExport';

const BANGLA_SCRIPT_RE = /[\u0980-\u09FF]/;

function installMinimalStorage() {
  const store = new Map<string, string>();
  const listeners = new Map<string, Set<EventListener>>();
  const localStorageShim = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear()
  };
  (globalThis as any).localStorage = localStorageShim;
  (globalThis as any).window = {
    localStorage: localStorageShim,
    addEventListener: (t: string, fn: EventListener) => {
      if (!listeners.has(t)) listeners.set(t, new Set());
      listeners.get(t)!.add(fn);
    },
    removeEventListener: (t: string, fn: EventListener) => listeners.get(t)?.delete(fn),
    dispatchEvent: () => true
  };
}

describe('PDF Export & Bilingual IELTS Question Bank / Tips Expansion', () => {
  afterEach(() => {
    delete (globalThis as any).window;
    delete (globalThis as any).localStorage;
  });

  it('1. Registers 21 bilingual IELTS questions across all 7 modules with unique IDs and Bangla tips', () => {
    assert.equal(BILINGUAL_QUESTION_BANK_ADDITIONS.length, 21);

    const byModule = new Map<string, number>();
    for (const q of BILINGUAL_QUESTION_BANK_ADDITIONS) {
      byModule.set(q.module, (byModule.get(q.module) ?? 0) + 1);
      assert.ok(q.examinerTips.length > 0, `${q.id} missing English examinerTips`);
      assert.ok(q.examinerTipsBn && q.examinerTipsBn.length > 0, `${q.id} missing Bangla examinerTipsBn`);
      assert.match(q.examinerTipsBn![0], BANGLA_SCRIPT_RE, `${q.id} examinerTipsBn must contain Bangla`);
      assert.ok(q.banglaHint, `${q.id} missing banglaHint`);
      assert.match(q.banglaHint!, BANGLA_SCRIPT_RE, `${q.id} banglaHint must contain Bangla`);
      assert.ok(q.keyVocabulary.length > 0, `${q.id} missing keyVocabulary`);
      for (const vocab of q.keyVocabulary) {
        assert.match(vocab.meaning_bn, BANGLA_SCRIPT_RE, `${q.id} vocab meaning_bn must contain Bangla`);
      }
      // Present, or merged into a canonical near-duplicate that
      // carries its Bangla support (dedupe must not lose the tips).
      const survivorId = QUESTION_BANK_MERGED_INTO[q.id] || q.id;
      const survivor = IELTS_QUESTION_BANK.find((item) => item.id === survivorId);
      assert.ok(survivor, `${q.id} not merged into IELTS_QUESTION_BANK`);
      assert.ok(
        survivor!.examinerTipsBn?.length || survivor!.banglaHint,
        `${q.id} merged into ${survivorId} without Bangla support`
      );
    }

    assert.equal(byModule.get('Listening'), 3);
    assert.equal(byModule.get('Reading'), 3);
    assert.equal(byModule.get('Writing Task 1'), 3);
    assert.equal(byModule.get('Writing Task 2'), 3);
    assert.equal(byModule.get('Speaking Part 1'), 3);
    assert.equal(byModule.get('Speaking Part 2'), 3);
    assert.equal(byModule.get('Speaking Part 3'), 3);

    const allIds = IELTS_QUESTION_BANK.map((q) => q.id);
    assert.equal(new Set(allIds).size, allIds.length, 'Question bank IDs must remain strictly unique');
  });

  it('2. Provides 25 structured English + Bangla IELTS Tips & Tricks across all 5 categories', () => {
    assert.equal(IELTS_BILINGUAL_TIPS.length, 25);
    const counts: Record<TipsModuleId, number> = {
      listening: 0,
      reading: 0,
      writing: 0,
      speaking: 0,
      exam_day: 0
    };

    for (const tip of IELTS_BILINGUAL_TIPS) {
      counts[tip.module] += 1;
      assert.ok(tip.titleEn.length > 5 && tip.tipEn.length > 20 && tip.trapEn.length > 10 && tip.exampleEn.length > 10);
      assert.match(tip.titleBn, BANGLA_SCRIPT_RE);
      assert.match(tip.tipBn, BANGLA_SCRIPT_RE);
      assert.match(tip.trapBn, BANGLA_SCRIPT_RE);
      assert.match(tip.exampleBn, BANGLA_SCRIPT_RE);
    }

    for (const mod of Object.keys(TIPS_MODULE_META) as TipsModuleId[]) {
      assert.equal(counts[mod], 5, `Expected 5 tips for ${mod}`);
    }
  });

  it('3. BilingualTipsAndTricksPanel and BanglaIELTSGuide render cleanly in SSR and export helpers are SSR-safe', () => {
    installMinimalStorage();
    assert.equal(typeof exportScorecardPdf, 'function');
    assert.equal(typeof exportAnalyticsReportPdf, 'function');

    const panelHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(BilingualTipsAndTricksPanel, { defaultLangMode: 'both' })
    );
    assert.match(panelHtml, /bilingual-tips-and-tricks-panel/);
    assert.match(panelHtml, /Catch Self-Corrections/);
    assert.match(panelHtml, /Self-Correction/);
    assert.match(panelHtml, /Common Trap · <span lang="bn">সাধারণ ভুল<\/span>/);

    const guideHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(BanglaIELTSGuide, { onShowToast: () => {} })
    );
    assert.match(guideHtml, /৯\. স্পেশাল টিপস ও ট্রিকস/);
  });
});
