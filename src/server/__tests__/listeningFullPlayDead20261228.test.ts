import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  formatListeningClock,
  getListeningModeSets,
  getListeningTimingForSetId,
  listeningTimingForSet,
} from '../../utils/listeningModeContent.ts';
import {
  captionIndexAtProgress,
  captionSpeakerLabel,
} from '../../utils/listeningCaptions.ts';

const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Browser-ish globals BEFORE importing audioService: the listening
// MP3 preflight only runs when `window` exists, which is exactly
// the live-only path previous tests (window undefined) never hit.
const g: any = globalThis;
g.window = g;
g.addEventListener = () => {};
g.removeEventListener = () => {};
g.dispatchEvent = () => true;
g.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
g.sessionStorage = g.localStorage;
Object.defineProperty(g, 'location', {
  value: { origin: 'http://localhost', href: 'http://localhost/' },
  configurable: true,
});
g.document = {
  createElement: () => ({ style: {}, setAttribute() {} }),
  addEventListener() {},
  visibilityState: 'visible',
};
const { audioService } = await import('../../services/audioService.ts');

function fakeAudio() {
  const el: any = {
    paused: true, ended: false, muted: false, volume: 1, playbackRate: 1,
    currentTime: 0, duration: NaN, src: '',
    play() { el.paused = false; return Promise.resolve(); },
    pause() { el.paused = true; },
    setAttribute() {},
    removeAttribute() { el.src = ''; },
  };
  return el;
}

function reset(el: any) {
  audioService.setAudioElementForTesting(el);
  audioService.setLoadTimeoutForTesting(200);
  audioService.stop();
}

// ---- Root cause: silent-dead full-section Play ----

test('player: element abort surfaces onError (dialogue fallback), not silent Ready', async () => {
  const el = fakeAudio();
  reset(el);
  let error: any = null;
  const playing = audioService.playAuthorizedAudioUrl('https://example.com/part1.mp3', {
    onError: (err: any) => { error = err; },
  });
  await sleep(20);
  el.onabort?.();
  await playing;
  assert.ok(error, 'abort must reach onError so caller can fall back / show Retry');
  assert.match(String(error.message), /interrupted/i);
  assert.equal(audioService.getState().isLoading, false);
  assert.equal(audioService.getState().isPlaying, false);
  audioService.stop();
});

test('player: play() AbortError without user pause retries once then fails loudly', async () => {
  const el = fakeAudio();
  let attempts = 0;
  el.play = () => {
    attempts += 1;
    const err: any = new Error('The play() request was interrupted by a new load request');
    err.name = 'AbortError';
    return Promise.reject(err);
  };
  reset(el);
  let error: any = null;
  await audioService.playAuthorizedAudioUrl('https://example.com/part1.mp3', {
    onError: (err: any) => { error = err; },
  });
  assert.equal(attempts, 2, 'one bounded retry');
  assert.ok(error, 'must not sit loading/playing at 00:00 forever');
  assert.equal(audioService.getState().isLoading, false);
  audioService.stop();
});

test('player: pause during buffering then resume keeps handlers; later error reaches onError', async () => {
  const el = fakeAudio();
  let rejectPlay: any = null;
  el.play = () => new Promise((_res, rej) => { rejectPlay = rej; });
  reset(el);
  let error: any = null;
  const playing = audioService.playAuthorizedAudioUrl('https://example.com/part1.mp3', {
    onError: (err: any) => { error = err; },
  });
  await sleep(20);
  audioService.pause();
  const abortErr: any = new Error('interrupted by a call to pause()');
  abortErr.name = 'AbortError';
  rejectPlay?.(abortErr);
  await sleep(20);
  assert.equal(audioService.getState().isPaused, true);
  assert.equal(error, null, 'user pause is not a failure');

  el.play = () => { el.paused = false; return Promise.resolve(); };
  audioService.resume();
  await sleep(20);
  el.onerror?.(new Error('404'));
  await playing;
  assert.ok(error, 'post-resume element error must not be swallowed by settled handlers');
  audioService.stop();
});

test('player: listening MP3 preflight starts element without self-preempting', async () => {
  const el = fakeAudio();
  reset(el);
  let error: any = null;
  const playing = audioService.playAuthorizedAudioUrl('/api/listening-audio/practice-16/1.mp3', {
    onError: (err: any) => { error = err; },
  });
  // Immediate loading state from the click.
  assert.equal(audioService.getState().isLoading, true);
  // Preflight (session ensure, bounded) then element src is set and
  // the start watchdog fails it (element never advances).
  await playing;
  assert.equal(el.src, '/api/listening-audio/practice-16/1.mp3');
  assert.ok(error, 'stalled start must error for dialogue fallback');
  assert.match(String(error.message), /did not start|stalled/i);
  audioService.stop();
  audioService.setAudioElementForTesting(null);
  audioService.setLoadTimeoutForTesting(25000);
});

test('practice+exam: immediate loading, bounded watchdog, error+Retry surfaces', () => {
  const practice = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(practice, /isStartingAudio/);
  assert.match(practice, /armStartWatchdog/);
  assert.match(practice, /Preparing studio audio/);
  assert.doesNotMatch(practice, /Audio did not start within 10 seconds/);
  assert.match(practice, /practice-audio-retry-btn/);
  // Watchdog re-arms while paused instead of disarming forever.
  assert.match(practice, /if \(svc\.isPaused\) \{\s*armStartWatchdog\(token, stage, baseSec\)/);

  const exam = read('../../components/listening/ListeningExamMockMode.tsx');
  assert.match(exam, /Loading Part \$\{activePart\} Audio/);
  assert.match(exam, /mock-audio-status/);
  assert.match(exam, /Audio did not start\. Check your connection and headset volume, then press Retry Stream\./);
  assert.match(exam, /Preparing Part/);
  assert.doesNotMatch(exam, /\}, 12000\);/);
});

// ---- Captions: actual speaker during dialogue ----

test('captions: Set 16 / GT Mock 1 dialogue captions name the speaker, not Narrator', () => {
  const sets = getListeningModeSets();
  const cases: Array<[string, string[]]> = [
    ['practice-16', ['Emma', 'Callum']],
    ['gt-test-1', ['Officer', 'Gordon']],
  ];
  for (const [id, expected] of cases) {
    const set = sets.find((s) => s.id === id)!;
    const lines = set.sections[1].fileCaptionLines;
    const total = set.sections[1].fileEstimatedDurationSec;
    // Sample through the dialogue span: speakers seen must include
    // the named dialogue speakers, and dialogue lines never read
    // generic Narrator.
    const seen = new Set<string>();
    for (let t = 0; t <= total; t += 5) {
      seen.add(captionSpeakerLabel(lines[captionIndexAtProgress(lines, t, total)]));
    }
    for (const name of expected) assert.ok(seen.has(name), `${id} caption speaker ${name}`);
    for (const line of lines) {
      if (/Good morning|book|enquire/i.test(line.text)) {
        assert.notEqual(captionSpeakerLabel(line), 'Narrator', `${id}: ${line.text.slice(0, 40)}`);
      }
    }
  }
  const practice = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(practice, /derivedFileCaptionLine/);
  assert.match(practice, /Narrator intro, then/);
});

// ---- Durations: one canonical source, audio vs clock distinct ----

test('durations: Set 16 / GT Mock 1 card, exam and mock share one clock', () => {
  const set16 = getListeningTimingForSetId('practice-16')!;
  assert.equal(formatListeningClock(set16.audioSeconds), '26:31');
  assert.equal(formatListeningClock(set16.examClockSeconds), '30:31');
  assert.equal(formatListeningClock(set16.sectionAudioSeconds[1]), '6:26');
  assert.ok(set16.examClockSeconds >= set16.audioSeconds + set16.finalCheckSeconds);

  const gt1 = getListeningTimingForSetId('gt-test-1')!;
  assert.equal(formatListeningClock(gt1.audioSeconds), '26:03');
  assert.equal(formatListeningClock(gt1.examClockSeconds), '29:28');

  for (const set of getListeningModeSets()) {
    const timing = listeningTimingForSet(set);
    assert.ok(timing.examClockSeconds > timing.audioSeconds, set.id);
    assert.equal(
      timing.sectionAudioSeconds[1] + timing.sectionAudioSeconds[2] +
        timing.sectionAudioSeconds[3] + timing.sectionAudioSeconds[4] >= timing.audioSeconds,
      true,
      set.id
    );
  }

  const mockPage = read('../../components/pages/MockTestPage.tsx');
  assert.match(mockPage, /getListeningTimingForSetId/);
  assert.match(mockPage, /exam clock for this paper/);
  assert.match(mockPage, /section audio incl\. reading\/check pauses/);

  const exam = read('../../components/listening/ListeningExamMockMode.tsx');
  assert.match(exam, /listeningTimingForSet\(set\)\.examClockSeconds/);
  assert.match(exam, /same clock shown on the mock card/);
  assert.match(exam, /part audio/);

  const practice = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(practice, /part audio/);
  assert.match(practice, /not the exam clock/);
});
