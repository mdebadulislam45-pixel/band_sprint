/**
 * Audit 6.6 PLAYER fixes:
 * - Resume after pause+seek reset to 00:00 silently 'Ready', losing
 *   the chosen position;
 * - switching sets left ?set=practice-16 in the URL while the
 *   content changed;
 * - Vocabulary first load timed out to a manual Retry;
 * - saved Reading draft timer kept running after exit while every
 *   surface showed the stale saved remaining time;
 * - in-player duration estimates kept shifting while playing.
 * CD strict vs Practice separation is preserved: the CD clock still
 * never pauses — it is now labelled and shown live instead.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stabilizeDisplayedDurationSec } from '../../utils/audioStartPolicy.ts';
import { draftRemainingSec } from '../../utils/examIntegrity.ts';
import { urlWithSetId } from '../../router/useAppRouter.ts';
import { loadChunkWithRetry, ChunkLoadTimeoutError } from '../../utils/lazyChunk.ts';
import { normalizeVocabTerm } from '../../utils/vocabTerm.ts';
import { collectSavedPracticeSessions } from '../../utils/savedPracticeSessions.ts';

const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Browser-ish globals BEFORE importing audioService.
const g: any = globalThis;
g.window = g;
g.addEventListener = () => {};
g.removeEventListener = () => {};
g.dispatchEvent = () => true;
const lsStore = new Map<string, string>();
g.localStorage = {
  getItem: (k: string) => lsStore.get(k) ?? null,
  setItem: (k: string, v: string) => { lsStore.set(k, String(v)); },
  removeItem: (k: string) => { lsStore.delete(k); },
};
g.sessionStorage = g.localStorage;
Object.defineProperty(g, 'location', {
  value: { origin: 'http://localhost', href: 'http://localhost/', pathname: '/', search: '' },
  configurable: true,
});
g.document = {
  createElement: () => ({ style: {}, setAttribute() {} }),
  addEventListener() {},
  visibilityState: 'visible',
};
class FakeUtterance {
  text: string;
  voice: any = null;
  lang = '';
  rate = 1;
  pitch = 1;
  volume = 1;
  onstart: any = null;
  onend: any = null;
  onerror: any = null;
  onboundary: any = null;
  constructor(text: string) { this.text = text; }
}
g.SpeechSynthesisUtterance = FakeUtterance;
g.speechSynthesis = {
  speaking: false,
  pending: false,
  paused: false,
  getVoices: () => [{ name: 'Test Voice', lang: 'en-GB', default: true }],
  cancel() { this.speaking = false; this.pending = false; },
  resume() { this.paused = false; },
  pause() { this.paused = true; },
  speak(utt: FakeUtterance) {
    setTimeout(() => utt.onstart?.(), 5);
    setTimeout(() => utt.onend?.(), 30);
  },
};

const { audioService } = await import('../../services/audioService.ts');
const { setPreferredSpeakingRate } = await import('../../config/voiceConfig.ts');

function fakeAudio() {
  const el: any = {
    paused: true, ended: false, muted: false, volume: 1, playbackRate: 1,
    defaultPlaybackRate: 1, currentTime: 0, duration: NaN, src: '',
    play() { el.paused = false; el.ended = false; return Promise.resolve(); },
    pause() { el.paused = true; },
    setAttribute() {},
    removeAttribute() { el.src = ''; },
  };
  return el;
}

const studioOk = async () =>
  new Response(new Uint8Array(1024).fill(7), {
    status: 200,
    headers: {
      'Content-Type': 'audio/mpeg',
      'x-actual-voice': 'en-GB-RyanNeural',
      'x-audio-provider': 'edge-neural',
      'x-fallback-status': 'edge-fallback',
    },
  });

function reset(el: any) {
  audioService.stop();
  audioService.clearAudioCache();
  audioService.setAudioElementForTesting(el);
  audioService.setLoadTimeoutForTesting(25000);
  audioService.setFetchForTesting(studioOk);
  setPreferredSpeakingRate(1.0);
  audioService.setPlaybackRate(1.0, false);
}

function playFileAt(el: any, atSec: number) {
  const playing = audioService.playAuthorizedAudioUrl('https://example.com/part1.mp3');
  el.duration = 300;
  el.onloadedmetadata?.();
  el.onplay?.();
  el.currentTime = atSec;
  el.ontimeupdate?.();
  return playing;
}

test('resume after pause+seek: element clock reset to 00:00 is re-seeked, position kept', async () => {
  const el = fakeAudio();
  reset(el);
  const playing = playFileAt(el, 42);
  void playing.catch(() => {});

  audioService.pause();
  audioService.seek(120);
  let state = audioService.getState();
  assert.equal(state.currentTime, 120, 'paused at seek target');
  assert.equal(state.isPaused, true, 'seek while paused stays Paused, never Ready');
  assert.equal(state.isPlaying, false);

  // Browser dropped the element clock while paused (abort/reload).
  el.currentTime = 0;
  audioService.resume();
  assert.equal(el.currentTime, 120, 'resume re-applies the paused-seek target');
  state = audioService.getState();
  assert.equal(state.currentTime, 120);
  assert.equal(state.isPlaying, true);
  assert.equal(state.isPaused, false);

  // A stray timeupdate from 00:00 must not publish the reset either.
  el.currentTime = 0;
  el.ontimeupdate?.();
  assert.equal(el.currentTime, 120, 'guard re-seeks on advancing-from-zero');
  assert.equal(audioService.getState().currentTime, 120);

  el.currentTime = 121;
  el.ontimeupdate?.();
  assert.equal(audioService.getState().currentTime, 121, 'clock advances from target');
  audioService.stop();
});

test('resume after pause+seek: lost element source restarts the file at the position', async () => {
  const el = fakeAudio();
  reset(el);
  const playing = playFileAt(el, 42);
  void playing.catch(() => {});

  audioService.pause();
  audioService.seek(150);
  el.src = '';
  el.currentTime = 0;
  el.paused = true;

  audioService.resume();
  assert.equal(el.src, 'https://example.com/part1.mp3', 'same file restarted');
  const state = audioService.getState();
  assert.equal(state.currentTime, 150, 'no reset to 00:00');
  assert.equal(state.isPlaying, true);
  el.duration = 300;
  el.onloadedmetadata?.();
  assert.equal(el.currentTime, 150, 'pending seek lands at the chosen position');
  audioService.stop();
});

test('resume after pause+seek: rejected play surfaces paused+error at the position, never silent Ready', async () => {
  const el = fakeAudio();
  reset(el);
  const playing = playFileAt(el, 42);
  void playing.catch(() => {});

  audioService.pause();
  audioService.seek(90);
  el.play = () => Promise.reject(new Error('NotAllowedError'));
  audioService.resume();
  await sleep(10);
  const state = audioService.getState();
  assert.equal(state.isPlaying, false);
  assert.equal(state.isPaused, true, 'still resumable, not Ready');
  assert.equal(state.currentTime, 90, 'position preserved for Retry');
  assert.match(state.error || '', /could not resume/i);
  audioService.stop();
});

test('seek before metadata/start is remembered and lands when playback starts', async () => {
  const el = fakeAudio();
  reset(el);
  const playing = audioService.playAuthorizedAudioUrl('https://example.com/part1.mp3');
  void playing.catch(() => {});
  // Metadata not in yet (duration NaN): scrub to 120 before it lands.
  audioService.seek(120);
  el.duration = 300;
  el.onloadedmetadata?.();
  assert.equal(el.currentTime, 120, 'pending seek applied on metadata');
  assert.equal(audioService.getState().currentTime, 120);
  audioService.stop();
});

test('dialogue pause+seek+resume plays from the seek target', async () => {
  const el = fakeAudio();
  reset(el);
  const lines = Array.from({ length: 6 }, (_, i) => ({
    speakerId: i % 2 ? 'speaker_05' : 'speaker_04',
    gender: (i % 2 ? 'female' : 'male') as 'male' | 'female',
    text: `Dialogue line number ${i} with enough words to estimate duration here.`,
  }));
  const dialogue = audioService.playDialogueSequentially(lines as any, {
    examId: 'set-x',
    recordingId: 'set-x-part-1-practice',
    requireAllLinesComplete: false,
  });
  void dialogue.catch(() => {});
  await sleep(20);
  el.duration = 6;
  el.onloadedmetadata?.();
  el.onplay?.();
  el.currentTime = 1;
  el.ontimeupdate?.();
  assert.equal(audioService.getState().isPlaying, true);

  audioService.pause();
  audioService.seek(10);
  let state = audioService.getState();
  assert.equal(state.currentTime, 10, 'paused at dialogue seek target');
  assert.equal(state.isPaused, true);

  audioService.resume();
  await sleep(30);
  state = audioService.getState();
  assert.equal(state.isPaused, false, 'resume releases the paused dialogue');
  assert.ok(state.currentTime >= 10, `clock at/after target, got ${state.currentTime}`);
  audioService.stop();
  await dialogue.catch(() => {});
});

test('duration: displayed total freezes once known, adopts only genuine changes', () => {
  assert.equal(stabilizeDisplayedDurationSec(0, 419), 419, 'first known total adopted');
  assert.equal(stabilizeDisplayedDurationSec(419, 421), 419, 'refinement frozen');
  assert.equal(stabilizeDisplayedDurationSec(419, 410), 419, 'estimate correction frozen');
  assert.equal(stabilizeDisplayedDurationSec(419, 425, 100), 419, 'still frozen mid-play');
  assert.equal(stabilizeDisplayedDurationSec(419, 460), 460, 'genuinely different total adopted');
  assert.equal(
    stabilizeDisplayedDurationSec(419, 425, 419),
    425,
    'clock reaching displayed end adopts the longer real total'
  );
  assert.equal(stabilizeDisplayedDurationSec(419, Number.NaN), 419);
  assert.equal(stabilizeDisplayedDurationSec(419, 0), 419);
});

test('duration: file refinements do not move the in-player total', async () => {
  const el = fakeAudio();
  reset(el);
  const playing = playFileAt(el, 42);
  void playing.catch(() => {});
  assert.equal(audioService.getState().duration, 300);
  el.duration = 306;
  el.ondurationchange?.();
  el.currentTime = 43;
  el.ontimeupdate?.();
  assert.equal(audioService.getState().duration, 300, 'total frozen once known');
  audioService.stop();
});

test('set switching: ?set= moves with the content, whitelisted params kept', () => {
  assert.equal(
    urlWithSetId('/practice/listening/practice', '?set=practice-16', 'practice-17'),
    '/practice/listening/practice?set=practice-17'
  );
  assert.equal(
    urlWithSetId('/practice/reading/practice', '?set=practice-16&tab=review&sessionToken=abc', 'gt-test-1'),
    '/practice/reading/practice?set=gt-test-1&tab=review',
    'non-whitelisted params never survive'
  );
  assert.equal(
    urlWithSetId('/practice/listening/practice', '', 'practice-18'),
    '/practice/listening/practice?set=practice-18'
  );
  const listening = read('../../components/listening/ListeningPracticeMode.tsx');
  const reading = read('../../components/reading/ReadingPracticeMode.tsx');
  assert.match(listening, /replaceSetIdInUrl\(newSetId\)/);
  assert.match(reading, /replaceSetIdInUrl\(newSetId\)/);
});

test('vocab first load: hung chunk attempt times out and retries automatically', async () => {
  let attempts = 0;
  const value = await loadChunkWithRetry(
    () => {
      attempts += 1;
      return attempts === 1
        ? new Promise<string>(() => {}) // hung import
        : Promise.resolve('vocab');
    },
    { retries: 2, attemptTimeoutMs: 20, backoffMs: () => 1 }
  );
  assert.equal(value, 'vocab');
  assert.equal(attempts, 2, 'recovered without a manual Retry/reload');

  await assert.rejects(
    loadChunkWithRetry(() => new Promise<string>(() => {}), {
      retries: 1,
      attemptTimeoutMs: 15,
      backoffMs: () => 1,
    }),
    (err: unknown) => err instanceof ChunkLoadTimeoutError
  );

  const app = read('../../App.tsx');
  assert.match(app, /loadChunkWithRetry\(factory/);
  const learn = read('../../components/pages/LearnPage.tsx');
  assert.match(learn, /prefetchRoute\('\/learn\/vocabulary'\)/, 'Learn hub warms the vocab chunk');
  assert.match(learn, /onTouchStart=\{\(\) => prefetchRoute\(item\.path\)\}/, 'mobile tap prefetches too');
});

test('vocab term helper no longer pulls the whole deck into Idiom/Phrases chunks', () => {
  assert.equal(normalizeVocabTerm('To strike a balance'), 'strike a balance');
  assert.equal(normalizeVocabTerm('Meet someone halfway'), 'meet halfway');
  for (const rel of ['../../components/pages/IdiomLabPage.tsx', '../../components/pages/UsefulPhrasesPage.tsx']) {
    const src = read(rel);
    assert.match(src, /from '..\/..\/utils\/vocabTerm'/);
    assert.doesNotMatch(src, /from '..\/VocabDeck'/);
  }
});

test('reading draft: remaining derives live from the deadline; expired is expired', () => {
  const now = 1_800_000_000_000;
  const draft = {
    deadlineAt: now + 10 * 60_000,
    timeRemainingSec: 1800, // stale saved value must not win
    updatedAt: now - 20 * 60_000,
  };
  assert.deepEqual(draftRemainingSec(draft, 3600, now), {
    remainingSec: 600,
    expired: false,
  });
  assert.deepEqual(
    draftRemainingSec({ ...draft, deadlineAt: now - 1000 }, 3600, now),
    { remainingSec: 0, expired: true }
  );
  assert.deepEqual(draftRemainingSec({}, 3600, now), {
    remainingSec: 0,
    expired: true,
  }, 'no evidence never mints a fresh clock for a saved draft');

  const exam = read('../../components/reading/ReadingExamMockMode.tsx');
  assert.match(exam, /draftRemainingSec\(/);
  assert.match(exam, /the clock keeps running after you exit/);
  assert.match(exam, /time expired while you were away/);
  // CD strictness itself is unchanged: absolute deadline on resume.
  assert.match(exam, /Absolute deadline: time away counts/);
});

test('saved sessions: expired CD reading draft is not resumable; live one shows clock running', () => {
  const mkStorage = (draft: Record<string, unknown>) => {
    const map = new Map<string, string>([
      ['bandsprint_cd_reading_exam_draft_v1_user-1', JSON.stringify(draft)],
    ]);
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v); },
    };
  };
  const base = {
    setId: 'practice-16',
    userAnswers: { 1: 'TRUE', 2: 'FALSE' },
    timeRemainingSec: 1800,
    updatedAt: Date.now() - 20 * 60_000,
  };
  const expired = collectSavedPracticeSessions(
    mkStorage({ ...base, deadlineAt: Date.now() - 60_000 }),
    'user-1'
  );
  assert.equal(
    expired.filter((s) => s.skillLabel.includes('CD Exam')).length,
    0,
    'expired draft not offered as resumable with stale time'
  );
  const live = collectSavedPracticeSessions(
    mkStorage({ ...base, deadlineAt: Date.now() + 10 * 60_000 }),
    'user-1'
  );
  const session = live.find((s) => s.skillLabel.includes('CD Exam'));
  assert.ok(session, 'live draft still resumable');
  assert.match(session!.progressLabel, /10 min left \(clock running\)/);
});

test('practice study clocks only run while the paper is open', () => {
  for (const rel of [
    '../../components/listening/ListeningPracticeMode.tsx',
    '../../components/reading/ReadingPracticeMode.tsx',
  ]) {
    const src = read(rel);
    assert.match(src, /if \(!hasPickedPaper \|\| showPapers10to21\) return;/);
  }
});

test('practice resume watchdog is armed at any position and retry keeps position', () => {
  const practice = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(practice, /armStartWatchdog\(playbackTokenRef\.current, 0, audioState\.currentTime \|\| 0\)/);
  assert.match(practice, /Audio did not resume/);
  assert.match(practice, /latchedDurationRef/, 'displayed total latched per set:part');
});

test('cleanup: leave no element/fetch hooks behind', () => {
  audioService.stop();
  audioService.setAudioElementForTesting(null);
  audioService.setFetchForTesting(null);
  setPreferredSpeakingRate(1.0);
});
