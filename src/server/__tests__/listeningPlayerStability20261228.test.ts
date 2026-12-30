/**
 * Audit 6.7 Listening player stability (client only):
 * - speed 1.25x restarted loading / reset the counter / lost
 *   playback and persisted as the global Voice pace;
 * - seek flipped the state to Ready while the clock advanced;
 * - Play Line did nothing (no loading/error, Resume dead after);
 * - first Play waited ~33s before labelled fallback sounded.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  PRACTICE_FALLBACK_LINE_DEADLINE_MS,
  PRACTICE_STUDIO_FALLBACK_AFTER_MS,
  PREPARING_NOTICE_AFTER_MS,
} from '../../utils/audioStartPolicy.ts';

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
  value: { origin: 'http://localhost', href: 'http://localhost/' },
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
const deviceSpeech = {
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
g.speechSynthesis = deviceSpeech;

const { audioService } = await import('../../services/audioService.ts');
const { getPreferredSpeakingRate, setPreferredSpeakingRate } =
  await import('../../config/voiceConfig.ts');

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
const studio500 = async () =>
  new Response(JSON.stringify({ error: 'unavailable' }), {
    status: 500,
    headers: { 'Content-Type': 'application/json' },
  });

function reset(el: any, fetchImpl: any = studioOk) {
  audioService.stop();
  audioService.clearAudioCache();
  audioService.setAudioElementForTesting(el);
  audioService.setLoadTimeoutForTesting(25000);
  audioService.setFetchForTesting(fetchImpl);
  setPreferredSpeakingRate(1.0);
  audioService.setPlaybackRate(1.0, false);
}

// Not async: returning the playback promise from an async fn would
// make callers await the whole file (and its stall watchdog).
function playFileAt(el: any, atSec: number) {
  const playing = audioService.playAuthorizedAudioUrl('https://example.com/part1.mp3');
  el.duration = 300;
  el.onloadedmetadata?.();
  el.onplay?.();
  el.currentTime = atSec;
  el.ontimeupdate?.();
  return playing;
}

test('speed: 1.25x applies live on file element, no reload/reset, no Voice pace persist', async () => {
  const el = fakeAudio();
  reset(el);
  const playing = playFileAt(el, 42);
  const srcBefore = el.src;
  assert.equal(audioService.getState().isPlaying, true);

  audioService.setPlaybackRate(1.25, false);

  assert.equal(el.playbackRate, 1.25, 'element rate changed live');
  assert.equal(el.src, srcBefore, 'no reload');
  assert.equal(el.currentTime, 42, 'counter not reset');
  const state = audioService.getState();
  assert.equal(state.currentTime, 42);
  assert.equal(state.isPlaying, true, 'playback not lost');
  assert.equal(state.isLoading, false, 'no restarted loading');
  assert.equal(state.isPaused, false);
  assert.equal(state.playbackRate, 1.25);
  assert.equal(getPreferredSpeakingRate(), 1.0, 'global Voice pace untouched');

  el.onended?.();
  await playing;
  audioService.stop();
});

test('speed: practice UI is session-only and labelled separate from Voice pace', () => {
  const practice = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(practice, /audioService\.setPlaybackRate\(speed, false\)/);
  assert.match(practice, /Practice speed \(this session only, separate from Voice pace\)/);
  assert.doesNotMatch(practice, /audioService\.setPlaybackRate\(speed\)/);
  const player = read('../../components/audio/IELTSAudioPlayer.tsx');
  assert.match(player, /audioService\.setPlaybackRate\(rate, false\)/);
});

test('speed: mid-line synthesis change applies relative rate live, no restart', async () => {
  const el = fakeAudio();
  reset(el);
  let started = false;
  const speaking = audioService.speakText('A single practice line here.', 'speaker_04', {
    owner: 'exam',
    gender: 'male',
    rate: 1.0,
    onStart: () => { started = true; },
  });
  await sleep(20);
  el.duration = 5;
  el.onloadedmetadata?.();
  el.onplay?.();
  el.currentTime = 2;
  el.ontimeupdate?.();
  assert.equal(started, true);
  const srcBefore = el.src;
  assert.ok(srcBefore, 'synthesis blob on element');

  audioService.setPlaybackRate(1.25, false);
  assert.equal(el.playbackRate, 1.25, 'relative live rate (1.25 / baked 1.0)');
  assert.equal(el.src, srcBefore, 'no re-synthesis/reload');
  assert.equal(el.currentTime, 2, 'counter preserved');
  assert.equal(audioService.getState().isPlaying, true);
  assert.equal(getPreferredSpeakingRate(), 1.0);

  el.currentTime = 5;
  el.onended?.();
  await speaking;
  audioService.stop();
});

test('seek: file seek while playing keeps Playing through pause/metadata events', async () => {
  const el = fakeAudio();
  reset(el);
  const playing = playFileAt(el, 42);

  audioService.seek(120);
  let state = audioService.getState();
  assert.equal(state.currentTime, 120);
  assert.equal(state.isPlaying, true, 'seek keeps Playing');
  assert.equal(state.isPaused, false);
  assert.equal(state.isLoading, false, 'seek is not Loading/Ready');

  // Browser seek buffering: paused flag + pause/metadata events.
  el.paused = true;
  el.onpause?.();
  el.onloadedmetadata?.();
  state = audioService.getState();
  assert.equal(state.isPlaying, true, 'transient seek pause must not flip state');
  assert.equal(state.isPaused, false);

  // Clock advancing past the target is Playing, full stop.
  el.currentTime = 121;
  el.ontimeupdate?.();
  state = audioService.getState();
  assert.equal(state.isPlaying, true);
  assert.equal(state.currentTime, 121);

  // A real user pause still wins.
  audioService.pause();
  state = audioService.getState();
  assert.equal(state.isPlaying, false);
  assert.equal(state.isPaused, true);

  audioService.resume();
  el.onplay?.();
  assert.equal(audioService.getState().isPlaying, true);

  el.onended?.();
  await playing;
  audioService.stop();
});

test('seek: dialogue seek restart keeps Playing at the target counter', async () => {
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
  await sleep(20);
  el.duration = 6;
  el.onloadedmetadata?.();
  el.onplay?.();
  el.currentTime = 1;
  el.ontimeupdate?.();
  assert.equal(audioService.getState().isPlaying, true);

  audioService.seek(10);
  const state = audioService.getState();
  assert.equal(state.currentTime, 10, 'counter lands on seek target');
  assert.equal(state.isPlaying, true, 'seek keeps Playing');
  assert.equal(state.isPaused, false);
  assert.equal(state.isLoading, false, 'not flipped to Loading/Ready');

  audioService.stop();
  await dialogue.catch(() => {});
});

test('Play Line: loading state, section display preserved, Resume restarts section in place', async () => {
  const el = fakeAudio();
  reset(el);
  const playing = playFileAt(el, 42);
  void playing.catch(() => {});

  let lineStarted = false;
  let lineEnded = false;
  const line = audioService.speakText('Play this exact line please.', 'speaker_04', {
    owner: 'exam',
    gender: 'male',
    rate: 1.0,
    preserveDisplayState: true,
    synthesisDeadlineMs: 8000,
    onStart: () => { lineStarted = true; },
    onEnd: () => { lineEnded = true; },
  });
  // Loading is visible immediately; section clock/duration frozen.
  let state = audioService.getState();
  assert.equal(state.isLoading, true, 'Play Line shows loading');
  assert.equal(state.currentTime, 42, 'section counter preserved during line');
  assert.equal(state.duration, 300, 'section duration preserved during line');

  await sleep(20);
  el.duration = 4;
  el.onloadedmetadata?.();
  el.onplay?.();
  el.currentTime = 1;
  el.ontimeupdate?.();
  assert.equal(lineStarted, true, 'line actually started');
  state = audioService.getState();
  assert.equal(state.currentTime, 42, 'line clock never replaces section clock');
  assert.equal(state.duration, 300);

  el.currentTime = 4;
  el.onended?.();
  await line;
  assert.equal(lineEnded, true);
  state = audioService.getState();
  assert.equal(state.isPlaying, false);
  assert.equal(state.isPaused, true, 'section paused at its position after line');
  assert.equal(state.currentTime, 42);
  assert.equal(state.duration, 300);

  // Resume restarts the section file at 42s, not the line blob.
  audioService.resume();
  assert.equal(el.src, 'https://example.com/part1.mp3', 'section file restored');
  state = audioService.getState();
  assert.equal(state.currentTime, 42, 'no counter reset on resume');
  assert.equal(state.isPlaying, true);
  el.duration = 300;
  el.onloadedmetadata?.();
  assert.equal(el.currentTime, 42, 'pending seek lands at captured position');
  el.onplay?.();
  el.currentTime = 43;
  el.ontimeupdate?.();
  assert.equal(audioService.getState().isPlaying, true);

  audioService.stop();
});

test('Play Line: failure surfaces onError and restores section display', async () => {
  const el = fakeAudio();
  reset(el, studio500);
  playFileAt(el, 30);
  const savedSpeech = g.speechSynthesis;
  delete g.speechSynthesis;
  try {
    let error: any = null;
    await audioService.speakText('A line that cannot play.', 'speaker_04', {
      owner: 'exam',
      gender: 'male',
      preserveDisplayState: true,
      synthesisDeadlineMs: 8000,
      onError: (err: any) => { error = err; },
    });
    assert.ok(error, 'error must surface, never silent');
    const state = audioService.getState();
    assert.equal(state.currentTime, 30, 'section position restored');
    assert.equal(state.duration, 300);
    assert.equal(state.isLoading, false);
  } finally {
    g.speechSynthesis = savedSpeech;
    audioService.stop();
  }
});

test('Play Line UI: Loading/Playing/error states with retry affordance', () => {
  const practice = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(practice, /practice-play-line-\$\{i\}/);
  assert.match(practice, /phase: 'loading'/);
  assert.match(practice, /Loading…/);
  assert.match(practice, /Playing…/);
  assert.match(practice, /practice-play-line-error-\$\{i\}/);
  assert.match(practice, /Could not play this line\. Tap Play Line to retry\./);
  assert.match(practice, /preserveDisplayState: true/);
  assert.match(practice, /synthesisDeadlineMs: PRACTICE_FALLBACK_LINE_DEADLINE_MS/);
});

test('first Play: waits/polls for studio file, fallback only after generous bound (audit 6.6)', () => {
  assert.ok(PREPARING_NOTICE_AFTER_MS <= 3000, 'preparing notice is prompt');
  // The old <=8s fallback guaranteed studio 0/3 on cold Sets 16-18.
  assert.ok(
    PRACTICE_STUDIO_FALLBACK_AFTER_MS >= 60_000,
    `fallback bound ${PRACTICE_STUDIO_FALLBACK_AFTER_MS}ms covers cold generation`
  );
  assert.equal(PRACTICE_FALLBACK_LINE_DEADLINE_MS, 15000, 'clean chain can land before device voice');
  const practice = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(practice, /PRACTICE_STUDIO_FALLBACK_AFTER_MS/);
  assert.match(practice, /waitForListeningSectionReady/);
  assert.match(practice, /Preparing studio audio\$\{preparingProgress\}/);
  assert.match(practice, /synthesisDeadlineMs: PRACTICE_FALLBACK_LINE_DEADLINE_MS/);
  assert.match(practice, /fallback practice voices \(not the studio recording\)/);
  // Fallback never restarts dialogue from line 1 on a mid-part seek/resume.
  assert.match(practice, /svc\.currentTime <= 0\.25 && dialogueFallbackRef\.current\?\.\(\)/);
});

test('cleanup: leave no element/fetch hooks behind', () => {
  audioService.stop();
  audioService.setAudioElementForTesting(null);
  audioService.setFetchForTesting(null);
  setPreferredSpeakingRate(1.0);
});
