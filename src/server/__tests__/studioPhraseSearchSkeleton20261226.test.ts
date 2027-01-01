import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ALL_ROUTES, SEARCHABLE_ROUTES, isKnownRoute } from '../../router/useAppRouter';
import {
  globalSearchDestination,
  stashGlobalSearchTerm,
  consumeGlobalSearchTerm
} from '../../utils/globalSearchHandoff';

const read = (p: string) => fs.readFileSync(p, 'utf8');

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k)
  };
}

describe('global search routes/actions are not dead ends', () => {
  it('searchable routes exclude admin-only, partner-call-without-partner and duplicates', () => {
    const paths = SEARCHABLE_ROUTES.map((r) => r.path);
    for (const dead of ['/', '/progress/saved', '/learn/coaches/partners/call', '/progress/admin-analytics']) {
      assert.ok(!paths.includes(dead), `${dead} must not be offered by search`);
      // The routes themselves stay real for direct navigation.
      assert.ok(isKnownRoute(dead), `${dead} route still exists`);
    }
    // No duplicate titles pointing at the same page twice.
    assert.equal(paths.filter((p) => p === '/home').length, 1);
    assert.equal(paths.filter((p) => p === '/progress/mistakes').length, 1);
    // Selection page (the real entry to a partner call) is searchable.
    assert.ok(paths.includes('/learn/coaches/partners'));
    assert.ok(SEARCHABLE_ROUTES.length >= ALL_ROUTES.length - 4);
    for (const r of SEARCHABLE_ROUTES) assert.ok(isKnownRoute(r.path), r.path);
  });

  it('modal uses searchable routes and never claims "no matches" while vocab loads/fails', () => {
    const modal = read('src/components/modals/GlobalSearchModal.tsx');
    assert.match(modal, /SEARCHABLE_ROUTES/);
    assert.doesNotMatch(modal, /ALL_ROUTES\.filter/);
    assert.match(modal, /vocabState === 'loading'/);
    assert.match(modal, /Searching vocabulary/);
    assert.match(modal, /vocabState === 'error'/);
    assert.match(modal, /Retry vocabulary search/);
    assert.match(modal, /vocabState === 'ready' && matchedVocab\.length === 0/);
    assert.doesNotMatch(modal, /\.catch\(\(\) => \{\}\)/);
  });

  it('lexical result opens the tapped item via a one-shot handoff', () => {
    assert.deepEqual(globalSearchDestination('phrase'), { target: 'phrases', path: '/learn/phrases' });
    assert.deepEqual(globalSearchDestination('idiom'), { target: 'idioms', path: '/learn/idioms' });
    assert.deepEqual(globalSearchDestination('word'), { target: 'vocabulary', path: '/learn/vocabulary' });

    const storage = fakeStorage();
    stashGlobalSearchTerm('phrases', 'In my opinion', storage);
    // Wrong page does not consume it; right page consumes exactly once.
    assert.equal(consumeGlobalSearchTerm('idioms', storage), '');
    assert.equal(consumeGlobalSearchTerm('phrases', storage), 'In my opinion');
    assert.equal(consumeGlobalSearchTerm('phrases', storage), '');

    const stale = fakeStorage();
    stashGlobalSearchTerm('vocabulary', 'ubiquitous', stale);
    assert.equal(consumeGlobalSearchTerm('vocabulary', stale, Date.now() + 10 * 60_000), '');

    // Destinations actually consume it as their initial search.
    assert.match(read('src/components/pages/UsefulPhrasesPage.tsx'), /consumeGlobalSearchTerm\('phrases'\)/);
    assert.match(read('src/components/pages/IdiomLabPage.tsx'), /consumeGlobalSearchTerm\('idioms'\)/);
    assert.match(read('src/components/VocabDeck.tsx'), /consumeGlobalSearchTerm\('vocabulary'\)/);
    assert.match(read('src/components/modals/GlobalSearchModal.tsx'), /stashGlobalSearchTerm\(dest\.target, item\.item\)/);
  });
});

describe('studio voice phrase/partner surfaces report real phases', () => {
  it('shared lexical voice: loading until onStart, generation-guarded, practice owner, stop on unmount/preempt', () => {
    const hook = read('src/components/vocab/useLexicalVoice.ts');
    assert.match(hook, /phase: 'loading'/);
    assert.match(hook, /onStart: \(\) => \{[\s\S]*?phase: 'playing'/);
    assert.match(hook, /gen !== genRef\.current/);
    assert.match(hook, /owner: 'practice'/);
    assert.match(hook, /stopSpeech\('practice'\)/);
    assert.match(hook, /subscribePlaybackOwner/);
    // Tap active item stops it, including while loading.
    assert.match(hook, /turnRef\.current\?\.id === id/);
  });

  it('phrase/idiom/collocation surfaces use the hook, no fake playing state', () => {
    for (const file of [
      'src/components/vocab/PhrasesView.tsx',
      'src/components/pages/UsefulPhrasesPage.tsx',
      'src/components/pages/IdiomLabPage.tsx',
      'src/components/pages/CollocationLabPage.tsx'
    ]) {
      const src = read(file);
      assert.match(src, /useLexicalVoice/, file);
      assert.doesNotMatch(src, /setPlayingId\(item\.id\)/, file);
      assert.doesNotMatch(src, /isLoading=\{false\}/, file);
      assert.match(src, /phase === 'loading'/, file);
      assert.match(src, /onActiveStart=\{voice\.onBatchStart\}/, file);
      assert.match(src, /stopKey=\{voice\.batchStopKey\}/, file);
    }
    // Modal close stops phrase audio instead of leaving it talking.
    assert.match(read('src/components/vocab/PhrasesView.tsx'), /const closeModal = \(\) => \{\s*voice\.stop\(\)/);
    assert.match(read('src/components/pages/UsefulPhrasesPage.tsx'), /const closeSelectedPhrase = \(\) => \{\s*voice\.stop\(\)/);
    assert.match(read('src/components/pages/IdiomLabPage.tsx'), /const closeSelectedIdiom = \(\) => \{\s*voice\.stop\(\)/);
  });

  it('batch toolbar stops on single-item play, preemption, and only stops its own audio on unmount', () => {
    const toolbar = read('src/components/vocab/LexicalAudioToolbar.tsx');
    assert.match(toolbar, /stopKey/);
    assert.match(toolbar, /subscribePlaybackOwner/);
    assert.match(toolbar, /if \(isBatchPlayingRef\.current\) stopSpeech\('practice'\)/);
    assert.match(toolbar, /onActiveStart\?\.\(entry\.id\)/);
    assert.doesNotMatch(toolbar, /^\s*stopSpeech\(\);/m);
  });

  it('studio audition loading is cancellable and accent/gender/close stop it', () => {
    for (const file of [
      'src/components/profile/AccentAndVoiceStudioPanel.tsx',
      'src/components/audio/AccentAuditionModal.tsx'
    ]) {
      const src = read(file);
      assert.match(src, /useLexicalVoice/, file);
      assert.doesNotMatch(src, /disabled=\{isLoading\}/, file);
      assert.doesNotMatch(src, /disabled=\{loadingSpeakerId/, file);
      assert.match(src, /Loading… tap to stop|Loading… stop/, file);
    }
    const modal = read('src/components/audio/AccentAuditionModal.tsx');
    // Stays mounted with isOpen toggled: close must stop explicitly.
    assert.match(modal, /if \(!isOpen\) voice\.stop\(\)/);
    assert.match(modal, /const handleSaveAccent[\s\S]*?voice\.stop\(\)/);
    const panel = read('src/components/profile/AccentAndVoiceStudioPanel.tsx');
    assert.match(panel, /const handleSelectAccent[\s\S]*?voice\.stop\(\)/);
    assert.match(panel, /const handleSelectVoiceGender[\s\S]*?voice\.stop\(\)/);
  });

  it('partner voice is owner-scoped and call page resyncs on URL partner change', () => {
    const panel = read('src/components/coaches/SpeakingPartnersPanel.tsx');
    assert.match(panel, /owner: 'examiner'/);
    assert.doesNotMatch(panel, /speechSynthesis\?\.cancel/);
    assert.match(panel, /subscribePlaybackOwner/);
    assert.match(panel, /lastUrlKeyRef/);
    assert.match(panel, /setSession\(startSession\(partner\.id, nextMode, nextDifficulty, targetBand\)\)/);
  });
});

describe('loading skeletons do not linger or fake content', () => {
  it('PageLoader shows an immediate labelled skeleton and the dead PageSkeleton is gone', () => {
    const loader = read('src/components/common/LoadingStates.tsx');
    // Skeleton renders on the first frame (no invisible delay = no blank
    // white route), is aria-hidden shape-only, and carries a real label.
    assert.match(loader, /data-testid="page-loader-skeleton"/);
    // Part C: shared bs-skeleton shimmer token (reduced-motion safe in
    // index.css) replaced the ad-hoc animate-pulse bars.
    assert.match(loader, /bs-skeleton/);
    assert.doesNotMatch(loader, /PAGE_LOADER_DELAY_MS|if \(!visible\)/);
    assert.match(loader, /PAGE_LOADER_SLOW_MS = 13_000/);
    assert.match(loader, /Retry/);
    assert.equal(fs.existsSync('src/components/common/PageSkeleton.tsx'), false);
  });

  it('analytics and public-exams fetches are time-bounded so skeletons end', () => {
    const admin = read('src/components/pages/AdminAnalyticsPage.tsx');
    assert.match(admin, /fetchWithTimeout\([\s\S]*?15_000/);
    assert.match(admin, /isLoading && events\.length === 0/);
    assert.match(admin, /role="status" aria-label="Loading operational analytics"/);
    const candidate = read('src/components/pages/CandidateAnalyticsPage.tsx');
    assert.match(candidate, /fetchWithTimeout\(input, init, 12_000\)/);
    const bank = read('src/services/verifiedQuestionBankService.ts');
    assert.match(bank, /fetchWithTimeout\('\/api\/questions\/public-exams\?limit=50', \{\}, 8_000\)/);
  });
});
