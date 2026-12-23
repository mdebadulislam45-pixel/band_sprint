import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  computeSpellingCharDiff,
  formatSpellOutLetters,
  summarizeSpellingDiff,
} from '../../utils/spellingDiff';
import {
  isStreakSoundEnabled,
  setStreakSoundEnabled,
  STREAK_SOUND_ENABLED_KEY,
} from '../../utils/audioEffects';
import {
  captureWordToVocabDeck,
  loadCapturedVocabCards,
  extractWeakVocabFromText,
} from '../../utils/vocabAutoCapture';
import {
  buildAndCacheOfflineDrillPack,
  loadCachedOfflineDrillPack,
} from '../../utils/offlineDrillCache';
import { buildProgressCsvReport, DataBackupAndSyncCard } from '../../components/profile/DataBackupAndSyncCard';
import { LiveRubricOverlayPanel } from '../../components/writing/LiveRubricOverlayPanel';
import { AutoCapturedVocabPanel } from '../../components/vocab/AutoCapturedVocabPanel';
import { ListeningAccentTrainer } from '../../components/audio/ListeningAccentTrainer';
import { FullExamSpeakingSimPanel } from '../../components/speaking/FullExamSpeakingSimPanel';
import { StreakCounterBadge } from '../../components/common/StreakCounterBadge';

// Minimal localStorage shim for Node test runner
function installMockLocalStorage() {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
  return store;
}

test('computeSpellingCharDiff highlights missing, extra, and wrong characters accurately', () => {
  const exact = computeSpellingCharDiff('accommodation', 'accommodation');
  assert.deepEqual(summarizeSpellingDiff(exact), {
    matches: 13,
    missing: 0,
    extra: 0,
    wrong: 0,
  });

  const missingM = computeSpellingCharDiff('accomodation', 'accommodation');
  const sumMissing = summarizeSpellingDiff(missingM);
  assert.equal(sumMissing.missing, 1);
  assert.equal(sumMissing.matches, 12);

  const extraLetter = computeSpellingCharDiff('environmentt', 'environment');
  assert.equal(summarizeSpellingDiff(extraLetter).extra, 1);

  const wrongLetter = computeSpellingCharDiff('seperate', 'separate');
  assert.equal(summarizeSpellingDiff(wrongLetter).wrong, 1);

  assert.equal(formatSpellOutLetters('cat'), 'C, A, T');
});

test('streak celebration sound toggle persists in localStorage', () => {
  const store = installMockLocalStorage();
  assert.equal(isStreakSoundEnabled(), true);

  setStreakSoundEnabled(false);
  assert.equal(store.get(STREAK_SOUND_ENABLED_KEY), 'false');
  assert.equal(isStreakSoundEnabled(), false);

  setStreakSoundEnabled(true);
  assert.equal(store.get(STREAK_SOUND_ENABLED_KEY), 'true');
  assert.equal(isStreakSoundEnabled(), true);
});

test('vocabAutoCapture deduplicates words and attaches Bangla glossary meanings', () => {
  installMockLocalStorage();

  const first = captureWordToVocabDeck({
    word: 'accommodation',
    source: 'spelling',
  });
  assert.equal(first.added, true);
  assert.ok(first.card.meaningBn.length > 0);

  const dup = captureWordToVocabDeck({
    word: 'Accommodation',
    source: 'writing',
  });
  assert.equal(dup.added, false);
  assert.equal(loadCapturedVocabCards().length, 1);

  const extracted = extractWeakVocabFromText(
    'Governments should implement stringent policies to mitigate ecological degradation.',
    'writing',
    4
  );
  assert.ok(extracted.includes('stringent'));
  assert.ok(extracted.includes('mitigate'));
});

test('offlineDrillCache caches daily flashcards, bilingual tips, and prompts', () => {
  installMockLocalStorage();
  const pack = buildAndCacheOfflineDrillPack();
  assert.ok(pack.tips.length >= 4);
  assert.ok(pack.flashcards.length >= 4);
  assert.ok(pack.prompts.length >= 2);

  const reloaded = loadCachedOfflineDrillPack();
  assert.ok(reloaded);
  assert.equal(reloaded!.tips.length, pack.tips.length);
});

test('buildProgressCsvReport produces formula-safe CSV headers and summary row', () => {
  installMockLocalStorage();
  const csv = buildProgressCsvReport();
  assert.ok(csv.includes('"Section","Date","Module / Item","Score / Status","Details"'));
  assert.ok(csv.includes('"Summary"'));
});

test('SSR smoke render succeeds for all new interactive panels', () => {
  installMockLocalStorage();
  const noop = () => {};
  const backupHtml = renderToStaticMarkup(React.createElement(DataBackupAndSyncCard, { onShowToast: noop }));
  assert.ok(backupHtml.includes('Export Account JSON Backup'));
  assert.ok(backupHtml.includes('Export CSV Summary'));

  const rubricHtml = renderToStaticMarkup(React.createElement(LiveRubricOverlayPanel, { onShowToast: noop }));
  assert.ok(rubricHtml.includes('Check Rubric Gates'));

  const vocabHtml = renderToStaticMarkup(React.createElement(AutoCapturedVocabPanel, { onShowToast: noop }));
  assert.ok(vocabHtml.includes('Scan Mistake Vault'));

  const accentHtml = renderToStaticMarkup(React.createElement(ListeningAccentTrainer, { onShowToast: noop }));
  assert.ok(accentHtml.includes('British'));
  assert.ok(accentHtml.includes('Australian'));
  assert.ok(accentHtml.includes('Canadian'));
  assert.ok(accentHtml.includes('Scottish'));

  const simHtml = renderToStaticMarkup(React.createElement(FullExamSpeakingSimPanel, { onShowToast: noop }));
  assert.ok(simHtml.includes('Full Exam-Day Speaking Simulation'));

  const streakHtml = renderToStaticMarkup(
    React.createElement(StreakCounterBadge, { streakDays: 7, variant: 'inline', unit: 'streak' })
  );
  assert.ok(streakHtml.includes('streak'));
});
