/**
 * Audit 6.6 partner workstream (2026-12-29):
 * - Clara Hear + reply voice unavailable, Retry instant-fails
 * - studio preview "could not stream"
 * - Play Line honest error but plays no line audio
 * - Speaking Listen to Prompt: no state change
 * - partner duplicate opening + generic template reply ignoring user text
 *
 * Root causes pinned here: device speechSynthesis was never primed on
 * the tap (gesture expired during the studio wait), utterances queued
 * in the same tick after cancel() were swallowed with only one retry,
 * the inflight synthesis entry was deleted at the caller's deadline
 * (Retry started cold / joined an aborted job instead of reusing the
 * clip), and several surfaces had no loading/playing/stop/error state.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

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

type DeviceMode = 'speak' | 'cancel-swallow' | 'first-real-canceled';
let deviceMode: DeviceMode = 'speak';
let primeCount = 0;
let realSpeakCount = 0;
let lastCancelAt = 0;
g.speechSynthesis = {
  speaking: false,
  pending: false,
  paused: false,
  getVoices: () => [{ name: 'Test Voice', lang: 'en-GB', default: true }],
  cancel() { this.speaking = false; this.pending = false; lastCancelAt = Date.now(); },
  resume() { this.paused = false; },
  pause() { this.paused = true; },
  speak(utt: FakeUtterance) {
    if (utt.volume === 0) {
      primeCount += 1;
      setTimeout(() => utt.onend?.(), 2);
      return;
    }
    realSpeakCount += 1;
    // Chrome cancel→speak swallow: utterance queued <120ms after a
    // cancel never starts and errors 'canceled' instantly.
    if (deviceMode === 'cancel-swallow' && Date.now() - lastCancelAt < 120) {
      setTimeout(() => utt.onerror?.({ error: 'canceled' }), 2);
      return;
    }
    if (deviceMode === 'first-real-canceled' && realSpeakCount === 1) {
      setTimeout(() => utt.onerror?.({ error: 'canceled' }), 2);
      return;
    }
    this.speaking = true;
    setTimeout(() => utt.onstart?.(), 5);
    setTimeout(() => { this.speaking = false; utt.onend?.(); }, 350);
  },
};

const { audioService } = await import('../../services/audioService.ts');
const {
  SPEAKING_PARTNERS, startSession, partnerReply, partnerOpeningText, PARTNER_QUESTIONS,
} = await import('../../utils/speakingPartners.ts');

function fakeAudio() {
  const el: any = {
    paused: true, ended: false, muted: false, volume: 1, playbackRate: 1,
    defaultPlaybackRate: 1, currentTime: 0, duration: 5, src: '',
    play() {
      el.paused = false;
      setTimeout(() => {
        el.onplay?.();
        el.currentTime = 1;
        el.ontimeupdate?.();
        el.ended = true;
        el.onended?.();
      }, 10);
      return Promise.resolve();
    },
    pause() { el.paused = true; },
    setAttribute() {},
    removeAttribute() { el.src = ''; },
  };
  return el;
}

function reset(fetchImpl: any) {
  audioService.stop();
  audioService.clearAudioCache();
  audioService.setAudioElementForTesting(fakeAudio());
  audioService.setLoadTimeoutForTesting(2000);
  audioService.setFetchForTesting(fetchImpl);
  primeCount = 0;
  realSpeakCount = 0;
  lastCancelAt = 0;
}

const studio500 = async () =>
  new Response(JSON.stringify({ error: 'unavailable' }), {
    status: 500,
    headers: { 'Content-Type': 'application/json' },
  });

// ---- Partner opening + reply content ----

test('partner opening: one turn, one question, every partner and mode', () => {
  for (const partner of SPEAKING_PARTNERS) {
    for (const mode of ['free', 'part1', 'part2', 'part3'] as const) {
      const s = startSession(partner.id, mode);
      assert.equal(s.turns.length, 1, `${partner.id}/${mode} duplicate opening`);
      assert.equal(s.turns[0].role, 'partner');
      assert.ok(
        s.turns[0].text.endsWith(PARTNER_QUESTIONS[mode][0]),
        `${partner.id}/${mode} opening asks the mode question once: ${s.turns[0].text}`
      );
      assert.ok(
        (s.turns[0].text.match(/\?/g) || []).length <= 1,
        `${partner.id}/${mode} opening has two questions: ${s.turns[0].text}`
      );
      assert.equal(partnerOpeningText(partner, mode), s.turns[0].text);
    }
  }
});

test('partner reply references user content on bank-question turns too', () => {
  let s = startSession('clara', 'part1');
  const r1 = partnerReply(s, 'I am a student and I study English at a college in Satkhira.', { hadAudio: false });
  assert.match(r1.partnerText, /Satkhira|student|English/i, r1.partnerText);
  // Second user turn in Part 1 takes the next bank question; the reply
  // must still reference what the user just said, not only praise +
  // catchphrase + bank question.
  const afterDrill = partnerReply(r1.session, r1.correction.drillSentence!, { hadAudio: false });
  const r2 = partnerReply(afterDrill.session, 'Yesterday I go to the market with my mother and we buyed fresh fish.', { hadAudio: false });
  assert.match(r2.partnerText, /went to the market|bought|mother|fish/i, r2.partnerText);
  assert.match(r2.partnerText, /One fix:/i, r2.partnerText);
});

test('partner replies are not one repeated template', () => {
  let s = startSession('clara', 'free');
  const answers = [
    'I love playing cricket with my friends every Friday afternoon near my home.',
    'Cricket is my favourite sport and I watch every Bangladesh match with my brother.',
    'I play cricket on Fridays and sometimes we practise batting in the field.',
  ];
  const replies: string[] = [];
  for (const a of answers) {
    const r = partnerReply(s, a, { hadAudio: false });
    replies.push(r.partnerText);
    s = partnerReply(r.session, r.correction.drillSentence!, { hadAudio: false }).session;
  }
  assert.equal(new Set(replies).size, replies.length, replies.join('\n'));
  const catchphraseCount = replies.filter((r) => r.includes("let's polish that together")).length;
  assert.ok(catchphraseCount <= 1, `catchphrase repeated: ${replies.join(' | ')}`);
  for (const r of replies) assert.doesNotMatch(r, /\(\d+ words\)/, 'spoken reply must not read the word count');
});

test('greeting-only reply re-asks the opening question once', () => {
  const r = partnerReply(startSession('clara', 'free'), 'Hello!', { hadAudio: false });
  assert.match(r.partnerText, /What did you do yesterday/i, r.partnerText);
  assert.equal((r.partnerText.match(/lovely/gi) || []).length, 1, r.partnerText);
});

// ---- Device fallback actually speaks ----

test('prime on tap + cancel guard: fallback speaks after studio failure', async () => {
  deviceMode = 'cancel-swallow';
  reset(studio500);
  // Simulate the tap sequence: stop cancels, then prime, then speak.
  audioService.stopOwner('examiner');
  assert.equal(audioService.primeSpeechSynthesis(), true, 'prime queues silent utterance');
  let started = false;
  let ended = false;
  let error: any = null;
  await audioService.speakText('Hello, I am Clara. Shall we practise?', 'speaker_05', {
    owner: 'examiner',
    gender: 'female',
    synthesisDeadlineMs: 2000,
    primeDeviceVoice: true,
    onStart: () => { started = true; },
    onEnd: () => { ended = true; },
    onError: (e: any) => { error = e; },
  });
  assert.ok(primeCount >= 1, 'speechSynthesis primed on tap');
  assert.equal(started, true, 'labelled device voice must actually start');
  assert.equal(ended, true);
  assert.equal(error, null);
  assert.match(audioService.getActiveVoiceLabel(), /browser voice|computer voices/i);
  audioService.stop();
});

test('first utterance canceled instantly: bounded retries still speak', async () => {
  deviceMode = 'first-real-canceled';
  reset(studio500);
  let started = false;
  let ended = false;
  let error: any = null;
  await audioService.speakText('Good day. Shall we begin Part One?', 'speaker_05', {
    owner: 'examiner',
    gender: 'female',
    synthesisDeadlineMs: 2000,
    primeDeviceVoice: true,
    onStart: () => { started = true; },
    onEnd: () => { ended = true; },
    onError: (e: any) => { error = e; },
  });
  assert.ok(realSpeakCount >= 2, 'canceled first utterance must be retried');
  assert.equal(started, true);
  assert.equal(ended, true);
  assert.equal(error, null);
  audioService.stop();
});

test('deadline loser job caches: Retry reuses studio clip, one fetch', async () => {
  deviceMode = 'speak';
  let fetchCount = 0;
  const slowStudio = async () => {
    fetchCount += 1;
    await sleep(350);
    return new Response(new Uint8Array(1024).fill(7), {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'x-actual-voice': 'en-GB-SoniaNeural',
        'x-audio-provider': 'edge-neural',
        'x-fallback-status': 'edge-fallback',
      },
    });
  };
  reset(slowStudio);
  const text = 'Hello, I am Clara. What shall we talk about first?';
  let firstStarted = false;
  await audioService.speakText(text, 'speaker_05', {
    owner: 'examiner',
    gender: 'female',
    providerHint: 'edge-primary',
    synthesisDeadlineMs: 60,
    primeDeviceVoice: true,
    onStart: () => { firstStarted = true; },
  });
  assert.equal(firstStarted, true, 'device fallback speaks at the deadline');
  // Background job lands and caches; the Retry tap joins/reuses it.
  await sleep(450);
  let secondStarted = false;
  let secondEnded = false;
  await audioService.speakText(text, 'speaker_05', {
    owner: 'examiner',
    gender: 'female',
    providerHint: 'edge-primary',
    synthesisDeadlineMs: 2000,
    primeDeviceVoice: true,
    onStart: () => { secondStarted = true; },
    onEnd: () => { secondEnded = true; },
  });
  assert.equal(fetchCount, 1, 'Retry must reuse the cached/inflight studio clip');
  assert.equal(secondStarted, true, 'cached studio clip plays on Retry');
  assert.equal(secondEnded, true);
  audioService.stop();
  audioService.setFetchForTesting(null);
  audioService.setAudioElementForTesting(null);
});

// ---- Surface contracts: loading -> playing -> stop / error + retry ----

test('partner Hear/reply: prime on tap, preview voice is the call voice', () => {
  const panel = read('../../components/coaches/SpeakingPartnersPanel.tsx');
  assert.match(panel, /audioService\.primeSpeechSynthesis\(\)/);
  assert.match(panel, /primeDeviceVoice: true/);
  assert.match(panel, /speakText\(text, partner\.speakerId/);
  assert.match(panel, /deliveryProfile: 'partner_conversation'/);
  assert.match(panel, /Retry voice/);
  assert.match(panel, /Loading…/);
});

test('studio preview: inline error + Retry voice, primed lexical hook', () => {
  const hook = read('../../components/vocab/useLexicalVoice.ts');
  assert.match(hook, /primeSpeechSynthesis/);
  assert.match(hook, /voiceError/);
  assert.match(hook, /const retry = useCallback/);
  for (const rel of [
    '../../components/profile/AccentAndVoiceStudioPanel.tsx',
    '../../components/audio/AccentAuditionModal.tsx',
  ]) {
    const src = read(rel);
    assert.match(src, /voice\.voiceError/, rel);
    assert.match(src, /Retry voice/, rel);
    assert.match(src, /onClick=\{voice\.retry\}/, rel);
  }
});

test('Play Line: prime, loading/playing stop toggle, error + Retry line', () => {
  const src = read('../../components/listening/ListeningPracticeMode.tsx');
  assert.match(src, /audioService\.primeSpeechSynthesis\(\)/);
  assert.match(src, /primeDeviceVoice: true/);
  assert.match(src, /Loading… tap to stop/);
  assert.match(src, /Playing… tap to stop/);
  assert.match(src, /Retry line/);
  // Canonical cache identity: no providerHint on Play Line.
  const playLine = src.slice(src.indexOf('const handlePlayLine'), src.indexOf('const handleSelectSet'));
  assert.doesNotMatch(playLine, /providerHint:/);
});

test('Listen to Prompt + Hear greeting: full voice state machines', () => {
  const prompt = read('../../components/speaking/SpeakingPracticeMode.tsx');
  assert.match(prompt, /Loading prompt… tap to stop/);
  assert.match(prompt, /Playing prompt… tap to stop/);
  assert.match(prompt, /Retry prompt/);
  assert.match(prompt, /primeSpeechSynthesis/);
  assert.match(prompt, /synthesisDeadlineMs: FAST_VOICE_SYNTHESIS_DEADLINE_MS/);
  const card = read('../../components/home/AISpeakingPartnerCard.tsx');
  assert.match(card, /Loading… tap to stop/);
  assert.match(card, /Playing… tap to stop/);
  assert.match(card, /Retry greeting/);
  assert.match(card, /primeSpeechSynthesis/);
});

test('audio engine: inflight lives until job settles, abort-join restarts fresh', () => {
  const svc = read('../../services/audioService.ts');
  assert.match(svc, /void job\.finally/);
  assert.match(svc, /poisoned by an earlier caller/);
  assert.match(svc, /readPersistedStudioClip/);
  assert.match(svc, /primeSpeechSynthesis/);
  assert.match(svc, /Cancel→speak guard/);
});
