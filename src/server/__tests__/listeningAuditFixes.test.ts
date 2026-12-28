import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  formatListeningClock,
  getListeningModeSets,
  isRestoredListeningSessionExpired,
} from '../../utils/listeningModeContent.ts';
import { audioService } from '../../services/audioService.ts';
import { LIBRARY_SKILLS } from '../../lib/testPaperLibrary.ts';

const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

// ---- Play stuck at 00:00: metadata/play alone must not clear watchdog ----

test('player: element that loads metadata but never advances fails with retryable error', async () => {
  const el = fakeAudio();
  audioService.setAudioElementForTesting(el);
  audioService.setLoadTimeoutForTesting(60);
  audioService.stop();
  let error: Error | null = null;
  const playing = audioService.playAuthorizedAudioUrl('https://example.com/part1.mp3', {
    onError: (err) => { error = err; },
  });
  // Metadata + play event, but clock stays at 00:00 (buffering forever).
  el.duration = 458;
  el.onloadedmetadata?.();
  el.onplay?.();
  el.ontimeupdate?.();
  assert.equal(audioService.getState().isLoading, true, 'still loading at 00:00, not fake-playing');
  await playing;
  assert.ok(error, 'watchdog must surface an error instead of sticking at 00:00');
  assert.match(String((error as any)?.message || error), /did not start|stalled/i);
  assert.equal(audioService.getState().isLoading, false);
  assert.equal(el.paused, true, 'failed element is silenced, no zombie playback');
  audioService.setLoadTimeoutForTesting(25000);
  audioService.stop();
  audioService.setAudioElementForTesting(null);
});

test('player: advancing clock keeps playback alive past the watchdog', async () => {
  const el = fakeAudio();
  audioService.setAudioElementForTesting(el);
  audioService.setLoadTimeoutForTesting(80);
  audioService.stop();
  let error: Error | null = null;
  const playing = audioService.playAuthorizedAudioUrl('https://example.com/part1.mp3', {
    onError: (err) => { error = err; },
  });
  el.duration = 458;
  el.onloadedmetadata?.();
  el.onplay?.();
  for (let t = 1; t <= 4; t++) {
    el.currentTime = t;
    el.ontimeupdate?.();
    await sleep(50);
  }
  assert.equal(error, null, 'progressing playback must not be killed');
  assert.equal(audioService.getState().currentTime, 4);
  el.onended?.();
  await playing;
  audioService.setLoadTimeoutForTesting(25000);
  audioService.stop();
  audioService.setAudioElementForTesting(null);
});

test('practice: persistent error + Retry UI and bounded start watchdog', () => {
  const src = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(src, /practice-audio-error/);
  assert.match(src, /practice-audio-retry-btn/);
  assert.match(src, /Preparing studio audio/); // notice, not a false timeout
  assert.doesNotMatch(src, /Audio did not start within 10 seconds/);
  // Audit 6.7: labelled fallback starts early (policy constants),
  // never the old 10s-notice + 15s-wait silence.
  assert.match(src, /PRACTICE_STUDIO_FALLBACK_AFTER_MS/);
  assert.match(src, /PREPARING_NOTICE_AFTER_MS/);
  // Own-audio attach stays available in Practice.
  assert.match(src, /OfficialAudioAttachBar/);
});

// ---- Strict CD listening: no own audio ----

test('strict CD listening exam has no own-audio attach (practice only)', () => {
  const exam = read('../../components/listening/ListeningExamMockMode.tsx');
  assert.doesNotMatch(exam, /OfficialAudioAttachBar/);
  assert.doesNotMatch(exam, /officialAudioEntry/);
  assert.doesNotMatch(exam, /Use my own audio file/);
  assert.match(exam, /attaching your own recording is available in Practice, never here/);
});

// ---- Duration honesty ----

test('durations: Set 16 clock covers its audio; no hard-coded 30:54/2h45 cards', () => {
  const sets = getListeningModeSets();
  const set16 = sets.find((s) => s.id === 'practice-16')!;
  const fileSum = [1, 2, 3, 4].reduce(
    (a, p) => a + set16.sections[p as 1].fileEstimatedDurationSec, 0
  );
  assert.equal(Math.round(set16.totalAudioSeconds), Math.round(fileSum));
  const clock = Math.ceil(set16.totalAudioSeconds) + 120;
  assert.ok(clock >= fileSum, 'exam clock must cover the audio it plays');
  assert.notEqual(formatListeningClock(clock), '24:10');

  const mockPage = read('../../components/pages/MockTestPage.tsx');
  assert.doesNotMatch(mockPage, /30:54 clock/);
  assert.doesNotMatch(mockPage, />2h 45m</);
  assert.match(mockPage, /getListeningTimingForSetId\(selectedSet\?\.id\)/);
  assert.match(mockPage, /Total stage time for this paper/);

  const exam = read('../../components/listening/ListeningExamMockMode.tsx');
  assert.match(exam, /Exam clock for this paper: about/);
  assert.match(exam, /listeningTimingForSet\(activeSet\)\.examClockSeconds/);

  const cd = read('../../components/cdielts/CDIELTSExamMode.tsx');
  assert.doesNotMatch(cd, /formatTimer\(CDIELTS_LISTENING_INITIAL_CLOCK_SECONDS\)/);
  assert.match(cd, /Single-play audio for this paper runs about/);

  const listeningMeta = LIBRARY_SKILLS.find((s) => s.id === 'listening')!.meta;
  assert.match(listeningMeta, /by set/);
});

// ---- Transcript named speakers ----

test('transcript: dialogue lines carry named speakers, not generic Narrator', () => {
  const set16 = getListeningModeSets().find((s) => s.id === 'practice-16')!;
  for (const part of [1, 2, 3, 4] as const) {
    const names = set16.sections[part].dialogueLines.map((l) => l.speakerName);
    assert.ok(names.every((n) => n && n !== 'Narrator'), `part ${part}: ${names}`);
  }
  const part1Names = new Set(set16.sections[1].dialogueLines.map((l) => l.speakerName));
  assert.ok(part1Names.has('Emma') && part1Names.has('Callum'));
});

// ---- Section 1 everyday level ----

test('section 1: everyday hall-booking content, answers present in script', () => {
  const set16 = getListeningModeSets().find((s) => s.id === 'practice-16')!;
  const script = set16.sections[1].script;
  assert.doesNotMatch(script, /autonomous|municipal|sensor|depot|transformer|substation/i);
  assert.match(script, /community centre/i);
  assert.match(set16.sections[1].title, /Community Hall/);
  // Every Q1-10 answer fact is spoken.
  for (const fact of ['T-R-E-V-I-T-H-I-C-K', '07822 550443', 'party package',
    'twelve people', 'reception desk', 'twenty-fourth of October',
    'three hundred and fifty pounds', 'bay three', '0800 449 1102', 'weekly']) {
    assert.ok(script.toLowerCase().includes(fact.toLowerCase()), fact);
  }
  const q3 = set16.allQuestions[2];
  assert.match(String(q3.correctAnswer), /Party package/);
});

// ---- Pre-existing COMPLETED 0/40 ----

test('expired restored session is detected and never auto-submitted on entry', () => {
  const now = 1_000_000;
  assert.equal(isRestoredListeningSessionExpired({ deadlineAt: now - 1 }, now), true);
  assert.equal(isRestoredListeningSessionExpired({ deadlineAt: now + 60_000 }, now), false);
  assert.equal(
    isRestoredListeningSessionExpired(
      { deadlineAt: now - 1, finalCheckDeadlineAt: now + 60_000 }, now
    ),
    false,
    'final-check window still open means not expired'
  );
  assert.equal(isRestoredListeningSessionExpired(null, now), false);

  const exam = read('../../components/listening/ListeningExamMockMode.tsx');
  assert.match(exam, /cd-listening-expired-session/);
  assert.match(exam, /cd-listening-submit-expired-btn/);
  assert.match(exam, /cd-listening-discard-expired-btn/);
  assert.match(exam, /not<\/strong> been submitted or scored/);

  const cd = read('../../components/cdielts/CDIELTSExamMode.tsx');
  assert.match(cd, /previous untouched attempt expired and was discarded/);
});
