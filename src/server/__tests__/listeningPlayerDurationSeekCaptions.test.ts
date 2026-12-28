import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildFileCaptionLines,
  captionIndexAtProgress,
  classifyVoiceLabel,
  estimateSpeechSeconds,
} from '../../utils/listeningCaptions.ts';
import { planListeningSection } from '../../listeningAudio/pipeline.ts';
import { parseByteRangeHeader } from '../listeningAudioLibrary.ts';
import { audioService, formatAudioVoiceLabel } from '../../services/audioService.ts';

const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

// ---- Captions sync with the mastered file's baked pauses ----

test('captions: file caption lines include intro, reading pause and outro', () => {
  const plan = planListeningSection(
    'set-x', 'Set X', 1, 'Part 1',
    'Receptionist: Good morning, how can I help you today?\nCaller: I would like to book a room for two nights please.',
  );
  const lines = buildFileCaptionLines(plan.segments);
  assert.equal(lines[0].speaker, 'Narrator');
  assert.match(lines[1].text, /Reading time/);
  assert.equal(lines[1].weightSec, 20);
  // Outro speech is captioned, but its 30s check pause is not a
  // caption slice: the server stitcher drops the trailing pad, so
  // that silence never plays (see listeningCaptions).
  assert.match(lines[lines.length - 1].text, /end of Part 1/);
  assert.equal(lines[lines.length - 1].weightSec, undefined);
  // During the 20s reading pause the caption is the pause, not dialogue.
  const total = plan.estimatedSeconds;
  const introSec = estimateSpeechSeconds(lines[0].text);
  const duringPause = captionIndexAtProgress(lines, introSec + 10, total);
  assert.match(lines[duringPause].text, /Reading time/);
  // Dialogue caption only once dialogue actually starts.
  const dialogueStart = introSec + 20 + 1;
  assert.equal(lines[captionIndexAtProgress(lines, dialogueStart, total)].speaker, 'Receptionist');
});

test('captions: practice mode captions file playback from the file plan', () => {
  const src = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(src, /fileCaptionLines/);
  assert.match(src, /fileEstimatedDurationSec/);
  const content = read('../../utils/listeningModeContent.ts');
  assert.match(content, /planListeningSection/);
  assert.match(content, /buildFileCaptionLines\(filePlan\.segments\)/);
});

// ---- Studio / fallback labelling truth ----

test('labels: only confirmed studio audio is classified studio', () => {
  const studio = formatAudioVoiceLabel({
    isConfirmed: true, actualVoice: 'gemini:x', provider: 'gemini-neural-tts',
  });
  assert.equal(classifyVoiceLabel(studio), 'studio');
  // Generic unconfirmed label must not read as studio.
  assert.equal(classifyVoiceLabel(formatAudioVoiceLabel(null)), 'unknown');
  for (const provider of ['edge-neural', 'edge-tts', 'neural-vocal-tract-studio']) {
    const label = formatAudioVoiceLabel({
      isConfirmed: true, actualVoice: 'x', provider,
    });
    assert.equal(classifyVoiceLabel(label), 'fallback', provider);
  }
  assert.equal(
    classifyVoiceLabel('Studio voices need a signed-in session — using your device voice for now.'),
    'device',
  );
});

test('labels: multi-speaker element fallback is not reported as studio', () => {
  const src = read('../../utils/multiSpeakerAudio.ts');
  assert.match(src, /turnTelemetry\?\.provider === 'gemini-neural-tts' \? 'studio' : 'fallback'/);
  assert.doesNotMatch(src, /onProviderChange\?\.\('studio'\)/);
  // Caption fires on actual start, not before synthesis.
  assert.match(src, /const fireTurnStart/);
});

// ---- Duration / seek on the shared element ----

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

test('player: Infinity duration never becomes a fake 180s; pending seek applies on durationchange', async () => {
  const el = fakeAudio();
  audioService.setAudioElementForTesting(el);
  audioService.stop();
  const playing = audioService.playAuthorizedAudioUrl('/api/listening-audio/set-x/1.mp3');
  // Previous track duration/label must not carry over.
  assert.equal(audioService.getState().duration, 0);
  assert.match(audioService.getState().activeVoiceLabel || '', /computer voices/);
  assert.equal(classifyVoiceLabel(audioService.getState().activeVoiceLabel), 'unknown');

  el.duration = Infinity;
  el.onloadedmetadata?.();
  assert.equal(audioService.getState().duration, 0, 'no invented duration');

  audioService.seek(120);
  assert.equal(audioService.getState().currentTime, 120);
  el.duration = 300;
  el.ondurationchange?.();
  assert.equal(audioService.getState().duration, 300);
  assert.equal(el.currentTime, 120, 'pending seek applied to element');

  // Rapid relative seeks base on the element clock.
  audioService.seekRelative(10);
  audioService.seekRelative(10);
  assert.equal(el.currentTime, 140);
  // NaN seek is a no-op, seek clamps to real duration.
  audioService.seek(NaN);
  assert.equal(el.currentTime, 140);
  audioService.seek(9999);
  assert.equal(el.currentTime, 300);

  el.onended?.();
  await playing;
  audioService.stop();
  audioService.setAudioElementForTesting(null);
});

// ---- Server Range / cache revalidation ----

test('server: byte range parsing for media seek', () => {
  assert.deepEqual(parseByteRangeHeader('bytes=0-99', 1000), { start: 0, end: 99 });
  assert.deepEqual(parseByteRangeHeader('bytes=500-', 1000), { start: 500, end: 999 });
  assert.deepEqual(parseByteRangeHeader('bytes=-100', 1000), { start: 900, end: 999 });
  assert.deepEqual(parseByteRangeHeader('bytes=900-5000', 1000), { start: 900, end: 999 });
  assert.equal(parseByteRangeHeader('bytes=1000-', 1000), 'unsatisfiable');
  assert.equal(parseByteRangeHeader('bytes=50-10', 1000), 'unsatisfiable');
  assert.equal(parseByteRangeHeader(undefined, 1000), null);
  assert.equal(parseByteRangeHeader('bytes=0-1,5-6', 1000), null);
});

test('server: listening MP3 endpoint serves 206 ranges and revalidates by ETag', () => {
  const server = read('../../../server.ts');
  assert.match(server, /parseByteRangeHeader\(req\.headers\.range/);
  assert.match(server, /res\.status\(206\)/);
  assert.match(server, /Accept-Ranges/);
  assert.match(server, /private, no-cache/);
  assert.doesNotMatch(server, /max-age=2592000, immutable/);
});
