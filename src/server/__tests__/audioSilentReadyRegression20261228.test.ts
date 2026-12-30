/**
 * Reaudit 6.6 silent-Ready regression (2026-12-28):
 * Set16/17 Play -> Preparing -> fallback toast -> ~40s -> Ready/Play
 * 00:00 with no Pause/error/Retry; partner Hear -> "Voice playback
 * unavailable" dead-end.
 *
 * Root causes pinned here:
 * - device-voice fallback fired onStart before the utterance started
 *   and counted never-started/instant-ended utterances as played, so
 *   whole dialogues "completed" in silence;
 * - element metadata/`play` cleared start watchdogs while the clock
 *   never advanced;
 * - studio synthesis waits stacked (client timeout + retry) with no
 *   deadline handing over to labelled device voice;
 * - a section whose Gemini synthesis failed outright (not mixed)
 *   was discarded to 503 instead of retrying on Edge, and the Play
 *   GET waited for generation unbounded.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  shouldRetrySectionOnEdge,
  withWaitBound,
} from '../studioAudioFastPath.ts';
import { ListeningAudioLibrary } from '../listeningAudioLibrary.ts';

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

let deviceMode: 'speak' | 'wedge' | 'instant-end' = 'speak';
let deviceSpeakCount = 0;
let lastUtteranceRate = 0;
g.speechSynthesis = {
  speaking: false,
  pending: false,
  paused: false,
  getVoices: () => [{ name: 'Test Voice', lang: 'en-GB', default: true }],
  cancel() { this.speaking = false; this.pending = false; },
  resume() { this.paused = false; },
  pause() { this.paused = true; },
  speak(utt: FakeUtterance) {
    deviceSpeakCount += 1;
    lastUtteranceRate = utt.rate;
    if (deviceMode === 'wedge') return; // accepted, never starts (Android wedge)
    if (deviceMode === 'instant-end') {
      setTimeout(() => utt.onend?.(), 5);
      return;
    }
    setTimeout(() => utt.onstart?.(), 5);
    setTimeout(() => utt.onend?.(), 400);
  },
};

const { audioService } = await import('../../services/audioService.ts');

function fakeAudio(playImpl?: (el: any) => Promise<void>) {
  const el: any = {
    paused: true, ended: false, muted: false, volume: 1, playbackRate: 1,
    defaultPlaybackRate: 1, currentTime: 0, duration: 5, src: '',
    play() {
      el.paused = false;
      return playImpl ? playImpl(el) : Promise.resolve();
    },
    pause() { el.paused = true; },
    setAttribute() {},
    removeAttribute() { el.src = ''; },
  };
  return el;
}

function reset(el: any, fetchImpl: any) {
  audioService.stop();
  audioService.clearAudioCache();
  audioService.setAudioElementForTesting(el);
  audioService.setLoadTimeoutForTesting(250);
  audioService.setFetchForTesting(fetchImpl);
  deviceSpeakCount = 0;
}

const studio500 = async () =>
  new Response(JSON.stringify({ error: 'unavailable' }), {
    status: 500,
    headers: { 'Content-Type': 'application/json' },
  });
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

// ---- Server: section generation ----

test('section Edge retry covers failed as well as mixed, never ok/forced', () => {
  assert.equal(shouldRetrySectionOnEdge('failed', false), true);
  assert.equal(shouldRetrySectionOnEdge('mixed', false), true);
  assert.equal(shouldRetrySectionOnEdge('ok', false), false);
  assert.equal(shouldRetrySectionOnEdge('failed', true), false);
});

test('withWaitBound returns promptly without cancelling the work', async () => {
  let finished = false;
  const slow = sleep(120).then(() => { finished = true; return 'done'; });
  const bounded = await withWaitBound(slow, 20);
  assert.equal(bounded.completed, false);
  await sleep(150);
  assert.equal(finished, true, 'underlying work continues and can cache');
});

const plan = (setId: string) => ({
  setId, setTitle: setId, section: 1, title: 'S1', questionRange: '1-10',
  speakers: [], spokenChars: 20, estimatedSeconds: 60,
  planHash: `${setId}hash`.padEnd(8, '0'), audioUrl: `/x/${setId}/1`,
  segments: [0, 1].map((i) => ({
    index: i, kind: 'dialogue', speaker: 'A', speakerId: 'speaker_04',
    gender: 'male', text: `line ${i}`, pauseAfterMs: 100,
    deliveryProfile: 'listening_dialogue',
  })),
}) as any;
const stitch = async () => Buffer.alloc(8192, 2);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bs-silent-ready-'));

test('library: Gemini-failed section retries whole section on Edge', async () => {
  const calls: Array<string | undefined> = [];
  const lib = new ListeningAudioLibrary(tmp(), async (_t, speakerId, _g, _d, opts) => {
    calls.push(opts?.forceProvider);
    if (!opts?.forceProvider) return null; // Gemini quota dead on every segment
    return { buffer: Buffer.alloc(1024, 1), providerUsed: 'edge-neural', actualVoiceId: `edge:${speakerId}` };
  }, stitch, [plan('retry')], { env: {}, log: () => {}, ffmpegVersion: null });
  const audio = await lib.readAudio(plan('retry'));
  assert.ok(audio, 'Edge retry must produce the section, not a 503');
  assert.deepEqual(audio!.meta.providers, ['edge-neural']);
  assert.ok(calls.includes('edge-neural'));
});

test('library: Play wait is bounded; generation continues and caches', async () => {
  const lib = new ListeningAudioLibrary(tmp(), async (_t, speakerId) => {
    await sleep(250);
    return { buffer: Buffer.alloc(1024, 1), providerUsed: 'edge-neural', actualVoiceId: `edge:${speakerId}` };
  }, stitch, [plan('bound')], {
    env: {}, log: () => {}, ffmpegVersion: null, generationWaitMs: 40,
  });
  const started = Date.now();
  const first = await lib.readAudio(plan('bound'));
  assert.equal(first, null, 'past the bound: honest null -> 503 -> client fallback');
  assert.ok(Date.now() - started < 200, 'wait must be bounded');
  await sleep(400);
  const second = await lib.readAudio(plan('bound'));
  assert.ok(second, 'background generation cached for the next Play');
});

// ---- Client: dialogue fallback truth ----

test('dialogue: studio down + device speaks = audible labelled fallback completes', async () => {
  deviceMode = 'speak';
  reset(fakeAudio(), studio500);
  let started = false;
  let completed = false;
  let error: any = null;
  await audioService.playDialogueSequentially(
    [{ speakerId: 'speaker_05', gender: 'female', text: 'Good morning, how can I help you today?', pauseAfterMs: 0 }],
    {
      examId: 'silent-ready-device-ok',
      requireAllLinesComplete: false,
      onStart: () => { started = true; },
      onComplete: () => { completed = true; },
      onError: (e: any) => { error = e; },
    }
  );
  assert.equal(started, true, 'device fallback must actually start');
  assert.equal(completed, true);
  assert.equal(error, null);
  assert.ok(deviceSpeakCount >= 1);
  audioService.stop();
});

test('dialogue: studio down + device wedged = visible error, never silent complete', async () => {
  deviceMode = 'wedge';
  reset(fakeAudio(), studio500);
  let started = false;
  let completed = false;
  let error: any = null;
  await audioService.playDialogueSequentially(
    [{ speakerId: 'speaker_05', gender: 'female', text: 'Good morning, how can I help you today?', pauseAfterMs: 0 }],
    {
      examId: 'silent-ready-device-wedge',
      requireAllLinesComplete: false,
      onStart: () => { started = true; },
      onComplete: () => { completed = true; },
      onError: (e: any) => { error = e; },
    }
  );
  assert.equal(started, false, 'onStart must not fire before sound');
  assert.equal(completed, false, 'silent dialogue must not report completion');
  assert.ok(error, 'persistent error path (error+Retry) must fire');
  assert.equal(audioService.getState().isLoading, false);
  assert.equal(audioService.getState().isPlaying, false);
  audioService.stop();
});

test('partner Hear: hung studio hands over to device voice at the deadline', async () => {
  deviceMode = 'speak';
  reset(fakeAudio(), () => new Promise(() => {})); // studio never responds
  let started = false;
  let ended = false;
  let error: any = null;
  const startedAt = Date.now();
  await audioService.speakText('Hello, I am Clara. Shall we practise speaking?', 'speaker_05', {
    owner: 'examiner',
    gender: 'female',
    synthesisDeadlineMs: 300,
    onStart: () => { started = true; },
    onEnd: () => { ended = true; },
    onError: (e: any) => { error = e; },
  });
  assert.ok(Date.now() - startedAt < 5000, 'deadline must bound the studio wait');
  assert.equal(started, true, 'labelled device voice must start');
  assert.equal(ended, true);
  assert.equal(error, null);
  assert.match(audioService.getActiveVoiceLabel(), /browser voice|computer voices/i);
  audioService.stop();
});

test('speakText: element instant-ended at 00:00 falls back to device, not success', async () => {
  deviceMode = 'speak';
  const el = fakeAudio(async (audio) => {
    audio.onloadedmetadata?.();
    audio.onplay?.();
    audio.ended = true;
    audio.onended?.();
  });
  reset(el, studioOk);
  let ended = false;
  let error: any = null;
  await audioService.speakText('A short partner greeting line here.', 'speaker_05', {
    owner: 'examiner',
    gender: 'female',
    onEnd: () => { ended = true; },
    onError: (e: any) => { error = e; },
  });
  assert.ok(deviceSpeakCount >= 1, 'device voice must take over');
  assert.equal(ended, true);
  assert.equal(error, null);
  audioService.stop();
});

test('speakText: metadata+play with no clock progress falls back within bound', async () => {
  deviceMode = 'speak';
  const el = fakeAudio(async (audio) => {
    audio.onloadedmetadata?.();
    audio.onplay?.();
    // Clock never advances: buffering forever at 00:00.
  });
  reset(el, studioOk);
  let ended = false;
  await audioService.speakText('Another partner greeting line here.', 'speaker_05', {
    owner: 'examiner',
    gender: 'female',
    onEnd: () => { ended = true; },
  });
  assert.ok(deviceSpeakCount >= 1, 'stall watchdog must hand over to device voice');
  assert.equal(ended, true);
  audioService.stop();
  audioService.setLoadTimeoutForTesting(25000);
  audioService.setAudioElementForTesting(null);
  audioService.setFetchForTesting(null);
});

// ---- Source contracts: bounded player + partner retry note ----

test('practice player: watchdog fallback + persistent error, no silent Ready', () => {
  const practice = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(practice, /dialogueFallbackRef\.current\?\.\(\)/);
  assert.match(practice, /Audio did not start\. Check your connection and device volume, then press Retry\./);
  assert.match(practice, /practice-audio-retry-btn/);
  // Dialogue estimate clock is not audible proof.
  assert.match(practice, /playbackKind === 'dialogue' && !dialogueAudibleRef\.current/);
});

test('partner Hear: persistent retry note, no unavailable dead-end toast', () => {
  const panel = read('../../components/coaches/SpeakingPartnersPanel.tsx');
  assert.doesNotMatch(panel, /Voice playback unavailable — read the text instead/);
  // Current copy: explicit Retry voice button beside the persistent
  // note, and the note tells the student to tap it (studio retried).
  assert.match(panel, /Tap Retry voice to try the studio voice again/);
  assert.match(panel, /\{voiceRetry && \([\s\S]{0,400}?Retry voice/);
  assert.match(panel, /synthesisDeadlineMs: FAST_VOICE_SYNTHESIS_DEADLINE_MS/);
});

// ---- Reaudit 7.1: pace everywhere, partner chat, cache namespaces ----

test('pace: saved pace applies to partner/examiner device voice after exam transient 1.0', async () => {
  const { setPreferredSpeakingRate, devicePersonaProsody } = await import('../../config/voiceConfig.ts');
  setPreferredSpeakingRate(0.75);
  deviceMode = 'speak';
  reset(fakeAudio(), studio500);
  audioService.setPlaybackRate(1.0, false); // exam mock transient
  await audioService.speakText('Hello, shall we practise speaking together?', 'speaker_05', {
    owner: 'examiner',
    gender: 'female',
  });
  // Saved pace reaches the device fallback, scaled by the persona's
  // distinct prosody rate (speaker_05: x0.92) — never the exam's
  // transient 1.0 (which would give 0.92).
  assert.equal(lastUtteranceRate, 0.75 * devicePersonaProsody('speaker_05', 'female').rate, 'saved pace must reach device fallback');
  setPreferredSpeakingRate(1.0);
  audioService.stop();
});

test('pace+chat+cache source contracts', () => {
  const panel = read('../../components/coaches/SpeakingPartnersPanel.tsx');
  assert.match(panel, /rate: getPreferredSpeakingRate\(\)/);
  assert.doesNotMatch(panel, /rate: 1\.0,/);
  assert.match(panel, /max-w-\[calc\(100%-3\.25rem\)\]/);
  const live = read('../../components/coaches/LivePartnerCall.tsx');
  assert.match(live, /item\.correction\.praise/);
  assert.match(live, /item\.correction\.bandNote/);
  const svc = read('../../services/audioService.ts');
  assert.match(svc, /effectiveSpeakRate/);
  assert.match(svc, /rate: currentRate\(\)/);
  assert.match(svc, /elementRateMode === 'file'/);
  const client = read('../../services/listeningAudioClient.ts');
  assert.match(client, /bandsprint-listening-audio-v6/);
  const vite = read('../../../vite.config.ts');
  assert.match(vite, /listening-audio-mp3-v4/);
  assert.match(vite, /handler: 'NetworkFirst',[\s\S]{0,400}listening-audio-mp3-v4|listening-audio-mp3-v4/);
});
