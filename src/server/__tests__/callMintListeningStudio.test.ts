import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ensureLiveCallSession } from '../../utils/livePartnerCall.ts';
import {
  captionIndexAtProgress,
  captionSpeakerLabel,
  DEFAULT_LISTENING_SPEED,
  formatSpeedLabel,
  isTransientVoiceLabel,
} from '../../utils/listeningCaptions.ts';
import { MultiSpeakerAudioPlayer } from '../../utils/multiSpeakerAudio.ts';

const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const okSession = async () => ({ ok: true, status: 200, json: async () => ({ authenticated: true, user: { id: 'u1' } }) });
const noSession = async () => ({ ok: true, status: 200, json: async () => ({ authenticated: false, user: null }) });

// ---- Call session mint (silent, before WS) ----

test('mint: proven memory token is the only token offered for the WS auth frame', async () => {
  const r = await ensureLiveCallSession({ fetchFn: okSession as any, memoryToken: 'tok-live' });
  assert.equal(r.ok, true);
  assert.equal(r.via, 'session');
  assert.equal(r.wsAuthToken, 'tok-live');
});

test('mint: provider mint never offers a stale memory token for the WS auth frame', async () => {
  let calls = 0;
  const fetchFn = async (_url: string, init: any) => {
    calls += 1;
    // First (stale Bearer) fails; provider-header mint succeeds.
    return init?.headers?.['x-supabase-access-token'] ? okSession() : noSession();
  };
  const r = await ensureLiveCallSession({
    fetchFn: fetchFn as any,
    memoryToken: 'tok-stale',
    getProviderTokens: async () => ({ supabaseAccessToken: 'sb' }),
  });
  assert.equal(calls, 3, 'session check + mint + cookie round-trip');
  assert.equal(r.ok, true);
  assert.equal(r.via, 'provider-mint');
  assert.equal(r.wsAuthToken, undefined);
  assert.deepEqual(r.providerTokens, { supabaseAccessToken: 'sb' });
  assert.equal(r.cookieRoundTrip, false);
});

test('mint: hanging provider-token retrieval is bounded and fails fast', async () => {
  const started = Date.now();
  const r = await ensureLiveCallSession({
    fetchFn: noSession as any,
    memoryToken: null,
    getProviderTokens: () => new Promise(() => {}), // never resolves
    timeoutMs: 60,
  });
  assert.ok(Date.now() - started < 2000, 'preflight must not hang on provider SDK');
  assert.equal(r.ok, false);
  assert.match(r.reason || '', /timed out|network/i);
  assert.doesNotMatch(r.reason || '', /not signed in/i);
});

test('call UI: mint before socket, proven-token auth frame, double-tap guard', () => {
  const src = read('../../components/coaches/LivePartnerCall.tsx');
  assert.ok(src.indexOf('ensureLiveCallSession') < src.indexOf('new WebSocket'), 'mint precedes WS');
  assert.match(src, /preflight\.wsAuthToken/);
  assert.doesNotMatch(src, /const token = getStoredSessionToken\(\);\s*\n\s*if \(token\) ws\.send/);
  assert.match(src, /startingRef\.current/);
});

// ---- Listening captions / speaker labels ----

const lines = [
  { speaker: 'Receptionist', text: 'Good morning, how can I help you today?' },
  { speaker: 'Caller', text: 'I would like to book a room for two nights please, with breakfast included if possible.' },
  { speaker: 'Receptionist', text: 'Certainly.' },
];

test('captions: file-playback caption advances with progress and speaker', () => {
  assert.equal(captionIndexAtProgress(lines, 0, 60), 0);
  assert.equal(captionSpeakerLabel(lines[captionIndexAtProgress(lines, 0, 60)]), 'Receptionist');
  const mid = captionIndexAtProgress(lines, 30, 60);
  assert.equal(lines[mid].speaker, 'Caller');
  assert.equal(captionIndexAtProgress(lines, 60, 60), 2);
  assert.equal(captionIndexAtProgress(lines, 999, 60), 2);
  assert.equal(captionIndexAtProgress([], 10, 60), -1);
  // Unknown duration still advances (weighted estimate), never sticks.
  assert.ok(captionIndexAtProgress(lines, 20, 0) >= 1);
  // Monotonic.
  let prev = 0;
  for (let t = 0; t <= 60; t += 3) {
    const idx = captionIndexAtProgress(lines, t, 60);
    assert.ok(idx >= prev);
    prev = idx;
  }
});

test('captions: practice syncs by progress, official recording never fakes captions', () => {
  const src = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(src, /captionIndexAtProgress/);
  assert.match(src, /playbackKind === 'official'/);
  assert.match(src, /script captions are unavailable/);
  // Speaker always visible: active line, else first line (never blank).
  assert.match(src, /data-testid="practice-caption-speaker"/);
  assert.match(src, /captionSpeakerLabel\(displayCaptionLine/);
});

test('captions: papers runner shows live caption text with speaker label', () => {
  const src = read('../../components/practice/PracticePapers10to21Runner.tsx');
  assert.match(src, /data-testid="listening-live-caption"/);
  assert.match(src, /setActiveCaption\(\{ speaker: turn\.speaker, text: turn\.text \}\)/);
  assert.match(src, /activeCaption\?\.speaker/);
  assert.match(src, /data-testid="listening-caption-speaker"/);
});

// ---- Pause actually pauses ----

test('pause: multi-speaker player holds device voice and next turn until resume', async () => {
  const spoken: any[] = [];
  let pauseCalls = 0;
  let resumeCalls = 0;
  const g = globalThis as any;
  const savedWindow = g.window;
  const savedUtterance = g.SpeechSynthesisUtterance;
  g.window = {
    setTimeout,
    clearTimeout,
    speechSynthesis: {
      getVoices: () => [],
      speak: (u: any) => spoken.push(u),
      pause: () => { pauseCalls += 1; },
      resume: () => { resumeCalls += 1; },
      cancel: () => {},
    },
  };
  g.SpeechSynthesisUtterance = class { lang = ''; rate = 1; pitch = 1; voice: any = null; onend: any = null; onerror: any = null; constructor(public text: string) {} };
  try {
    const player = new MultiSpeakerAudioPlayer();
    const turns = [
      { index: 0, speaker: 'Receptionist', text: 'Good morning.' },
      { index: 1, speaker: 'Caller', text: 'Hello there.' },
    ];
    let completed = false;
    player.play({ turns, onComplete: () => { completed = true; } });
    assert.equal(spoken.length, 1, 'first turn speaking');
    player.pause();
    assert.equal(player.isPaused, true);
    assert.equal(pauseCalls, 1, 'device voice actually paused');
    // Turn 1 ends while paused: turn 2 must NOT start until resume.
    spoken[0].onend();
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(spoken.length, 1, 'next turn held while paused');
    assert.equal(completed, false);
    player.resume();
    assert.equal(player.isPaused, false);
    assert.ok(resumeCalls >= 1);
    assert.equal(spoken.length, 2, 'resume starts the held turn');
    spoken[1].onend();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(completed, true);
    player.dispose();
  } finally {
    g.window = savedWindow;
    g.SpeechSynthesisUtterance = savedUtterance;
  }
});

test('pause: practice button pauses while loading instead of restarting', () => {
  const src = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(src, /\(audioState\.isPlaying \|\| audioState\.isLoading \|\| isStartingAudio\) && !audioState\.isPaused/);
  const runner = read('../../components/practice/PracticePapers10to21Runner.tsx');
  assert.match(runner, /data-testid="listening-pause-resume-btn"/);
  assert.match(runner, /audioPlayerRef\.current\?\.pause\(\)/);
  assert.match(runner, /audioPlayerRef\.current\?\.resume\(\)/);
});

// ---- Speed 1x default / honest label ----

test('speed: 1.0x is the default everywhere and labelled honestly', () => {
  assert.equal(DEFAULT_LISTENING_SPEED, 1);
  assert.equal(formatSpeedLabel(1), '1.0×');
  assert.equal(formatSpeedLabel(0.75), '0.75×');
  assert.equal(formatSpeedLabel(1.25), '1.25×');
  const player = read('../../utils/multiSpeakerAudio.ts');
  // 0.95 survives only as a device-voice pitch offset, never a rate.
  assert.doesNotMatch(player, /(currentRate|baseRate|playbackRate)[^\n]*0\.95/);
  // Default pace is the saved preference, whose own default is 1.0
  // (DEFAULT_LISTENING_SPEED above); no hardcoded 0.95 anywhere.
  assert.match(player, /private currentRate = getPreferredSpeakingRate\(\);/);
  assert.match(player, /baseRate = getPreferredSpeakingRate\(\)/);
  const runner = read('../../components/practice/PracticePapers10to21Runner.tsx');
  assert.doesNotMatch(runner, /0\.95/);
  assert.match(runner, /useState<0\.8 \| 1 \| 1\.15>\(DEFAULT_LISTENING_SPEED as 1\)/);
  assert.match(runner, /1\.0× = exam speed/);
  const practice = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(practice, /setPlaybackRate\(getPreferredSpeakingRate\(\), false\)/); // saved pace, default 1.0
  assert.match(practice, /formatSpeedLabel\(speed\)/);
});

// ---- Listening studio auth: no false banner ----

test('auth label: transient signed-in/reconnecting labels are never persisted', () => {
  assert.equal(isTransientVoiceLabel('Studio voices need a signed-in session — using your device voice for now.'), true);
  assert.equal(isTransientVoiceLabel('Studio voice reconnecting — using your device voice for now.'), true);
  assert.equal(isTransientVoiceLabel('Clara · British RP Female (studio)'), false);
  for (const rel of [
    '../../components/listening/ListeningPracticeMode.tsx',
    '../../components/listening/ListeningExamMockMode.tsx',
  ]) {
    assert.match(read(rel), /isTransientVoiceLabel\(/, rel);
  }
});

test('auth label: multi-speaker fallback distinguishes signed-in reconnecting', () => {
  const src = read('../../utils/multiSpeakerAudio.ts');
  assert.match(src, /isLocallySignedInForStudio\(\)\s*\n?\s*\? 'Studio voice reconnecting/);
  // Auth failure must not latch device voice for the whole part.
  assert.match(src, /authBlockedPrefetches/);
});
