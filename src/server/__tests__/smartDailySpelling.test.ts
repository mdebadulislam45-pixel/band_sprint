import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildMissingLetterSlots,
  buildScrambleTiles,
  buildTrapSpotterChoices,
  maskWordPreview,
} from '../../utils/smartSpellingEngine';
import { SmartDailySpellingTrainer } from '../../components/daily/SmartDailySpellingTrainer';
import type { DailySprintSpellingItem } from '../../data/dailyBanglaSprintData';

const SAMPLE_ITEMS: DailySprintSpellingItem[] = [
  {
    id: 'sp_1',
    word: 'definitely',
    phonetic: '/ˈdef.ɪ.nət.li/',
    banglaMeaning: 'নিশ্চিতভাবেই',
    trapNote: 'ভিতরে "finite" লুকানো আছে, কোনো "a" নেই।',
    sectionContext: 'Listening Sec 3',
  },
  {
    id: 'sp_2',
    word: 'necessary',
    phonetic: '/ˈnes.ə.ser.i/',
    banglaMeaning: 'প্রয়োজনীয়',
    trapNote: '1 collar (C) and 2 sleeves (S).',
    sectionContext: 'Listening Sec 3',
  },
];

test('buildTrapSpotterChoices creates 4 unique options containing the exact word and realistic trap', () => {
  const choices = buildTrapSpotterChoices('definitely');
  assert.equal(choices.length, 4);
  assert.equal(new Set(choices.map((c) => c.toLowerCase())).size, 4);
  assert.ok(choices.includes('definitely'));
  assert.ok(choices.includes('definately'));

  const necChoices = buildTrapSpotterChoices('necessary');
  assert.equal(necChoices.length, 4);
  assert.ok(necChoices.includes('necessary'));
  assert.ok(necChoices.some((c) => c === 'necesary' || c === 'neccessary'));
});

test('buildScrambleTiles shuffles letters while preserving multiset', () => {
  const tiles = buildScrambleTiles('necessary', 0);
  assert.equal(tiles.length, 9);
  assert.notEqual(
    tiles.map((t) => t.char).join('').toLowerCase(),
    'necessary'
  );
  assert.equal(
    tiles.map((t) => t.char).sort().join(''),
    Array.from('necessary').sort().join('')
  );
});

test('buildMissingLetterSlots targets double letters and interior vowels', () => {
  const slots = buildMissingLetterSlots('embarrass');
  const blanks = slots.filter((s) => s.isBlank);
  assert.ok(blanks.length >= 2);
  assert.ok(blanks.length < slots.length);
  // First letter stays visible as anchor
  assert.equal(slots[0].isBlank, false);
});

test('maskWordPreview hides interior letters so spelling is never spoiled', () => {
  const masked = maskWordPreview('definitely');
  assert.ok(!masked.includes('definitely'));
  assert.ok(masked.startsWith('d'));
  assert.ok(masked.endsWith('y'));
  assert.ok(masked.includes('•'));
});

test('SmartDailySpellingTrainer SSR renders 4 smart modes with zero answer spoilers', () => {
  const noop = () => {};
  const html = renderToStaticMarkup(
    React.createElement(SmartDailySpellingTrainer, {
      items: SAMPLE_ITEMS,
      sourceMode: 'daily',
      onSourceModeChange: noop,
      dailyCount: 2,
      listening1200Count: 1200,
      listening1200Category: 'All',
      listening1200Categories: ['All'],
      onListening1200CategoryChange: noop,
      masteredIds: [],
      onToggleMastered: noop,
      onMarkMastered: noop,
      onSpeakEnglish: noop,
      onSpeakBangla: noop,
    })
  );

  // All 4 smart drill modes present
  assert.ok(html.includes('Audio Dictation'));
  assert.ok(html.includes('Scramble Tiles'));
  assert.ok(html.includes('Trap Spotter'));
  assert.ok(html.includes('Missing Letters'));

  // Zero spoilers in placeholder or masked word bank before answering
  assert.ok(!html.includes('Type &quot;definitely&quot;'));
  assert.ok(!html.includes('Type "definitely"'));
  assert.ok(html.includes('Type the exact British spelling...'));
  assert.ok(html.includes('Show Spellings (Study Mode)'));
  assert.ok(html.includes('নিশ্চিতভাবেই'));
});
