import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MOCK_EXAM_SETS } from '../../data/mockExams';
import {
  buildTestPaperCards,
  filterCardsByTrack,
  libraryPracticePath,
  paperIdentityLabel,
} from '../../lib/testPaperLibrary';
import {
  isListeningPath,
  postAuthDestination,
  resolvePath,
  setIdFromSearch,
} from '../../router/useAppRouter';
import { captionSpeakerDisplay } from '../../utils/listeningCaptions';
import { resolveTrackDefaultSetId } from '../../utils/trackDefaultSet';

const read = (p: string) => readFileSync(p, 'utf8');

test('library labels are the actual paper identity, never list ordinal', () => {
  const cards = buildTestPaperCards(MOCK_EXAM_SETS, []);
  const byId = new Map(cards.map((c) => [c.setId, c]));
  // The reported bug: first Academic card read "Set 1" but opened Set 16.
  const firstAcademic = filterCardsByTrack(cards, 'Academic')[0];
  assert.equal(firstAcademic.setId, 'practice-16');
  assert.equal(firstAcademic.label, 'Academic Set 16');
  assert.equal(byId.get('practice-17')?.label, 'Academic Set 17');
  assert.equal(byId.get('practice-18')?.label, 'Academic Set 18');
  assert.equal(byId.get('gt-test-1')?.label, 'General Training Mock 1');
  assert.equal(byId.get('bc-practice-3')?.label, 'Advanced Academic Exam 3');
  for (const c of cards) {
    assert.ok(!/Set 1 · Test 1/.test(c.label), c.label);
    // Label number must agree with the number in the paper title.
    const titleNum = c.title.match(/\b(?:Set|Mock|Test|Exam)\s+(\d+)\b/i)?.[1];
    if (titleNum) assert.ok(c.label.endsWith(` ${titleNum}`), `${c.label} vs ${c.title}`);
  }
  // Filtering/reordering can never renumber a paper.
  const reversed = buildTestPaperCards([...MOCK_EXAM_SETS].reverse(), []);
  for (const c of reversed) assert.equal(c.label, byId.get(c.setId)?.label);
  assert.equal(
    paperIdentityLabel({ id: 'x', title: 'Harbour Lights · Complete', format: 'Academic' }),
    'Harbour Lights'
  );
});

test('practice navigation carries ?set= and the router preserves only it', () => {
  assert.equal(
    libraryPracticePath('listening', 'practice-17'),
    '/practice/listening/practice?set=practice-17'
  );
  assert.equal(
    libraryPracticePath('reading', 'gt-test-1'),
    '/practice/reading/practice?set=gt-test-1'
  );
  assert.equal(resolvePath('/practice/listening/practice?set=practice-17'),
    '/practice/listening/practice?set=practice-17');
  // Other params (tokens/tracking) are never propagated.
  assert.equal(resolvePath('/practice/listening/practice?set=practice-17&sessionToken=abc'),
    '/practice/listening/practice?set=practice-17');
  assert.equal(resolvePath('/practice/listening/practice?sessionToken=abc'),
    '/practice/listening/practice');
  assert.equal(resolvePath('/practice/listening/practice'), '/practice/listening/practice');
  assert.equal(setIdFromSearch('?set=practice-18'), 'practice-18');
  assert.equal(setIdFromSearch(''), undefined);
  assert.equal(setIdFromSearch('?set=../../etc'), undefined);
  assert.equal(
    postAuthDestination('/practice/listening/practice?set=practice-17'),
    '/practice/listening/practice?set=practice-17'
  );
});

test('explicit ?set= wins over the saved/default listening set', () => {
  const sets = MOCK_EXAM_SETS.map((s) => ({ id: s.id, format: s.format }));
  // Saved was practice-16 (the old "opens 16" behaviour); chosen 17 wins.
  assert.equal(
    resolveTrackDefaultSetId(sets, {
      initialSetId: setIdFromSearch('?set=practice-17'),
      savedSetId: 'practice-16',
      track: 'Academic',
    }),
    'practice-17'
  );
});

test('MockTestPage/App wire ?set= into Listening (and Reading) practice', () => {
  const page = read('src/components/pages/MockTestPage.tsx');
  assert.match(page, /onNavigate\(libraryPracticePath\(skill, setId\)\)/);
  const app = read('src/App.tsx');
  assert.match(app, /const practiceSetId = setIdFromSearch\(currentSearch\)/);
  assert.match(app, /<ListeningPracticeMode[\s\S]*?initialSetId=\{practiceSetId\}/);
  assert.match(app, /<ReadingPracticeMode[\s\S]*?initialSetId=\{practiceSetId\}/);
  const router = read('src/router/useAppRouter.ts');
  assert.match(router, /currentSearch/);
  assert.match(router, /setCurrentSearch\(window\.location\.search/);
});

test('floating Barnaby is hidden on listening routes and the library listening runner', () => {
  assert.equal(isListeningPath('/practice/listening'), true);
  assert.equal(isListeningPath('/practice/listening/practice'), true);
  assert.equal(isListeningPath('/practice/listening/exam'), true);
  assert.equal(isListeningPath('/practice/reading/practice'), false);
  assert.equal(isListeningPath('/practice/mock-tests'), false);
  assert.equal(isListeningPath('/'), false);
  const app = read('src/App.tsx');
  assert.match(app, /hideFloatingBarnaby =\s*\n?\s*hideExamChrome \|\| isListeningPath\(currentPath\)/);
  assert.match(app, /\{!hideFloatingBarnaby && barnabyReady && \(/);
  const floating = read('src/components/FloatingBarnaby.tsx');
  assert.match(floating, /const isListeningRoute = isListeningPath\(normalizedPath\)/);
  assert.match(floating, /isListeningRoute \|\|/);
  const page = read('src/components/pages/MockTestPage.tsx');
  assert.match(page, /listeningLibraryOpen/);
  assert.match(page, /barnaby-float-hide/);
});

test('caption speaker is always visible (active, next, or Narrator)', () => {
  assert.equal(captionSpeakerDisplay({ speaker: 'Amelia', text: 'hi' }), 'Amelia');
  assert.equal(captionSpeakerDisplay(null, { speakerName: 'Tom', text: 'hi' }), 'Tom');
  assert.equal(captionSpeakerDisplay('', '  ', null, undefined), 'Narrator');
  assert.equal(captionSpeakerDisplay({ speaker: 'Speaker', text: 'hi' }), 'Narrator');
  assert.equal(captionSpeakerDisplay(undefined, 'Narrator'), 'Narrator');

  const listening = read('src/components/listening/ListeningPracticeMode.tsx');
  assert.match(listening, /data-testid="practice-caption-speaker"/);
  assert.match(listening, /captionSpeakerLabel\(displayCaptionLine/);
  assert.ok(!/activeCaptionLine && playbackKind !== 'official'/.test(listening));

  const runner = read('src/components/practice/PracticePapers10to21Runner.tsx');
  assert.match(runner, /data-testid="listening-caption-speaker"/);
  assert.match(runner, /\{showCaptions && \(/);
  assert.ok(!/showCaptions && isSpeaking && activeCaption/.test(runner));
});
