/**
 * Audit 6.4 client voice fallback (2026-12-29):
 * - 21 studio previews: 0 audible, no device fallback
 * - 9 partner previews: 0 audible
 * - Barnaby Listen: synthesis-failed dead end
 *
 * Root causes pinned here: Barnaby's drawer hook explicitly refused
 * device fallback for signed-in users and never primed/bounded the
 * studio wait; the Barnaby profile preview likewise never primed or
 * bounded it; preview/partner surfaces dead-ended when the engine's
 * own device utterance was refused (pinned voice / unsupported
 * locale). The shared deviceVoiceFallback ladder (persona voice+locale
 * → default+locale → default, no locale) must provably start, stay
 * labelled, keep per-persona pitch/rate/locale distinct, and leave
 * Retry to try the studio voice again.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Browser-ish globals BEFORE importing the fallback module.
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

type Mode = 'speak' | 'pinned-fail' | 'locale-fail' | 'all-fail';
let mode: Mode = 'speak';
let speakLog: Array<{ text: string; voice: string | null; lang: string; pitch: number; rate: number; volume: number }> = [];
let cancelCount = 0;
const fakeVoices = [
  { name: 'Google UK English Female', lang: 'en-GB', default: true },
  { name: 'Google UK English Male', lang: 'en-GB', default: false },
  { name: 'Google Australian English Female', lang: 'en-AU', default: false },
];
g.speechSynthesis = {
  speaking: false,
  pending: false,
  paused: false,
  getVoices: () => fakeVoices,
  cancel() { this.speaking = false; this.pending = false; cancelCount += 1; },
  resume() { this.paused = false; },
  pause() { this.paused = true; },
  speak(utt: FakeUtterance) {
    speakLog.push({
      text: utt.text,
      voice: utt.voice?.name ?? null,
      lang: utt.lang,
      pitch: utt.pitch,
      rate: utt.rate,
      volume: utt.volume,
    });
    if (utt.volume === 0) {
      setTimeout(() => utt.onend?.(), 1);
      return;
    }
    const fails =
      mode === 'all-fail' ||
      (mode === 'pinned-fail' && Boolean(utt.voice)) ||
      (mode === 'locale-fail' && Boolean(utt.lang));
    if (fails) {
      setTimeout(() => utt.onerror?.({ error: 'synthesis-failed' }), 2);
      return;
    }
    this.speaking = true;
    setTimeout(() => utt.onstart?.(), 5);
    setTimeout(() => utt.onboundary?.({ charIndex: 0, charLength: 5 }), 10);
    setTimeout(() => { this.speaking = false; utt.onend?.(); }, 400);
  },
};

const {
  accentToDeviceLocale,
  chunkDeviceFallbackText,
  deviceFallbackProsody,
  isDeviceSpeechAvailable,
  primeDeviceSpeech,
  speakDeviceFallback,
} = await import('../../services/deviceVoiceFallback.ts');
const { PROFESSIONAL_STUDIO_VOICES } = await import('../../config/voiceConfig.ts');
const { SPEAKING_PARTNERS } = await import('../../utils/speakingPartners.ts');

function reset(nextMode: Mode) {
  mode = nextMode;
  speakLog = [];
  cancelCount = 0;
  g.speechSynthesis.speaking = false;
  g.speechSynthesis.pending = false;
  g.speechSynthesis.paused = false;
}

async function speakAndWait(text: string, persona: any) {
  const events: string[] = [];
  const boundaries: number[] = [];
  let error: Error | null = null;
  const handle = speakDeviceFallback(text, persona, {
    onStart: (label) => events.push(`start:${label}`),
    onEnd: () => events.push('end'),
    onError: (err) => { error = err; events.push('error'); },
    onBoundary: (idx) => boundaries.push(idx),
  });
  for (let i = 0; i < 100 && !events.includes('end') && !events.includes('error'); i++) {
    await sleep(50);
  }
  return { handle, events, boundaries, error };
}

const clara = { speakerId: 'speaker_05', gender: 'female' as const, accent: 'British' };

test('prime on tap queues one silent utterance, never over real speech', async () => {
  reset('speak');
  assert.equal(isDeviceSpeechAvailable(), true);
  assert.equal(primeDeviceSpeech(), true);
  assert.equal(speakLog.length, 1);
  assert.equal(speakLog[0].volume, 0);
  g.speechSynthesis.speaking = true;
  assert.equal(primeDeviceSpeech(), false);
  g.speechSynthesis.speaking = false;
  await sleep(10);
});

test('pinned voice synthesis-failed: default-voice rung speaks, labelled', async () => {
  reset('pinned-fail');
  const { events, error } = await speakAndWait('Hello, I am Clara. Shall we practise?', clara);
  assert.equal(error, null);
  assert.ok(events[0].startsWith('start:Playing (device fallback)'), events.join('|'));
  assert.equal(events[events.length - 1], 'end');
  const real = speakLog.filter((u) => u.volume > 0);
  assert.ok(real.length >= 2, 'must retry past the refused pinned voice');
  assert.equal(real[real.length - 1].voice, null, 'winning rung uses the default voice');
  assert.equal(real[real.length - 1].lang, 'en-GB');
});

test('unsupported locale synthesis-failed: langless rung speaks', async () => {
  reset('locale-fail');
  const { events, error } = await speakAndWait('Kia ora, let us begin Part One today.', {
    speakerId: 'speaker_14', gender: 'female', accent: 'New Zealand',
  });
  assert.equal(error, null);
  assert.ok(events.some((e) => e.startsWith('start:Playing (device fallback)')));
  const real = speakLog.filter((u) => u.volume > 0);
  // Rung 0 pins the best gender-verified voice (its own lang); rung 1
  // asks the default voice for the persona locale; rung 2 drops it.
  assert.equal(real[1].lang, 'en-NZ');
  assert.equal(real[1].voice, null);
  assert.equal(real[real.length - 1].lang, '', 'final rung drops the unsupported locale');
});

test('every rung fails: honest error, bounded attempts, no fake start', async () => {
  reset('all-fail');
  const { events, error } = await speakAndWait('Hello, I am Clara. Shall we practise?', clara);
  assert.ok(error, 'must surface an error after the ladder');
  assert.match((error as Error).message, /Retry to try the studio voice again/);
  assert.ok(!events.some((e) => e.startsWith('start:')), 'never claim Playing when silent');
  assert.equal(speakLog.filter((u) => u.volume > 0).length, 3, 'exactly three rungs');
});

test('speechSynthesis unavailable: null handle for the honest error', async () => {
  reset('speak');
  const saved = g.speechSynthesis;
  delete g.speechSynthesis;
  try {
    assert.equal(isDeviceSpeechAvailable(), false);
    assert.equal(primeDeviceSpeech(), false);
    assert.equal(speakDeviceFallback('Hello there, shall we begin?', clara), null);
  } finally {
    g.speechSynthesis = saved;
  }
});

test('stop silences the fallback with no end callback', async () => {
  reset('speak');
  const events: string[] = [];
  const handle = speakDeviceFallback('Hello, I am Clara. Shall we practise speaking today?', clara, {
    onStart: () => events.push('start'),
    onEnd: () => events.push('end'),
    onError: () => events.push('error'),
  });
  assert.ok(handle);
  await sleep(250);
  assert.deepEqual(events, ['start']);
  handle!.stop();
  assert.ok(cancelCount >= 1);
  await sleep(500);
  assert.deepEqual(events, ['start'], 'stop must not fire end/error');
});

test('long Barnaby reply chunks with full-text boundary offsets', async () => {
  reset('speak');
  const sentence = 'Small steps every day will build your fluency and your confidence. ';
  const text = sentence.repeat(8).trim();
  assert.ok(chunkDeviceFallbackText(text).length >= 2);
  const { events, boundaries, error } = await speakAndWait(text, {
    speakerId: 'speaker_barnaby', gender: 'male', accent: 'British', locale: 'en-GB', pitch: 0.92, rate: 1,
  });
  assert.equal(error, null);
  assert.equal(events[events.length - 1], 'end');
  assert.ok(boundaries.length >= 2, `boundaries per chunk: ${boundaries}`);
  assert.ok(boundaries[1] > boundaries[0], 'second chunk offset is into the full text');
  const real = speakLog.filter((u) => u.volume > 0);
  assert.ok(real.every((u) => u.pitch === 0.92 && u.lang === 'en-GB'));
});

test('distinct pitch/rate/locale for all 21 personas and 9 partners', () => {
  assert.equal(PROFESSIONAL_STUDIO_VOICES.length, 21);
  const personaKeys = PROFESSIONAL_STUDIO_VOICES.map((v: any) => {
    const p = deviceFallbackProsody({ speakerId: v.speakerId, gender: v.gender, accent: v.accent });
    return `${p.pitch}/${p.rate}/${p.locale}`;
  });
  assert.equal(new Set(personaKeys).size, 21, personaKeys.join(' '));
  assert.equal(SPEAKING_PARTNERS.length, 9);
  const partnerKeys = SPEAKING_PARTNERS.map((p: any) => {
    const prosody = deviceFallbackProsody({ speakerId: p.speakerId, gender: p.gender, accent: p.accent });
    return `${prosody.pitch}/${prosody.rate}/${prosody.locale}`;
  });
  assert.equal(new Set(partnerKeys).size, 9, partnerKeys.join(' '));
  assert.equal(accentToDeviceLocale('Australian'), 'en-AU');
  assert.equal(accentToDeviceLocale('Irish'), 'en-IE');
  assert.equal(accentToDeviceLocale('en-CA'), 'en-CA');
});

test('surface contracts: preview, partner, Barnaby fallback + truthful states', () => {
  const hook = read('../../components/vocab/useLexicalVoice.ts');
  assert.match(hook, /primeDeviceSpeech\(\)/);
  assert.match(hook, /deviceFallbackOnError/);
  assert.match(hook, /speakDeviceFallback\(/);
  assert.match(hook, /deviceFallback: true/);
  for (const rel of [
    '../../components/profile/AccentAndVoiceStudioPanel.tsx',
    '../../components/audio/AccentAuditionModal.tsx',
  ]) {
    const src = read(rel);
    assert.match(src, /deviceFallbackOnError: true/, rel);
    assert.match(src, /Playing \(device fallback\)/, rel);
    assert.match(src, /Retry voice/, rel);
  }

  const panel = read('../../components/coaches/SpeakingPartnersPanel.tsx');
  assert.match(panel, /primeDeviceSpeech\(\)/);
  assert.match(panel, /engageDeviceFallback/);
  assert.match(panel, /Playing \(device fallback\) · Stop/);
  assert.match(panel, /Retry voice to try the studio voice again/);
  // Watchdog hands over to the fallback instead of dead-ending.
  assert.match(panel, /const watchdog = setTimeout\(\(\) => \{\s*if \(gen !== voiceGenRef\.current \|\| audible\) return;\s*failNote\(\);/);

  const profile = read('../../components/pages/ProfilePage.tsx');
  assert.match(profile, /primeDeviceSpeech\(\)/);
  assert.match(profile, /synthesisDeadlineMs: FAST_VOICE_SYNTHESIS_DEADLINE_MS/);
  assert.match(profile, /primeDeviceVoice: true/);
  assert.match(profile, /Playing \(device fallback\) — Stop/);
  assert.match(profile, /Retry voice/);

  const barnaby = read('../../hooks/useBarnabyLipSync.ts');
  assert.doesNotMatch(barnaby, /NEVER device-falls-back/);
  assert.doesNotMatch(barnaby, /failStudio\('Barnaby studio voice is reconnecting/);
  assert.match(barnaby, /primeDeviceSpeech\(\)/);
  assert.match(barnaby, /deadlineMs: FAST_VOICE_SYNTHESIS_DEADLINE_MS/);
  assert.match(barnaby, /speakDeviceFallback\(/);
  assert.match(barnaby, /voiceDeviceFallback/);
  assert.match(barnaby, /no device voice — tap Listen to retry the studio voice/);

  const drawer = read('../../components/BarnabyTutorDrawer.tsx');
  assert.match(drawer, /Playing \(device fallback\) · Stop/);
  assert.match(drawer, /Retry voice/);
});
