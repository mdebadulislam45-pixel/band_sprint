import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SPEAKING_PARTNERS } from '../../utils/speakingPartners';
import { PROFESSIONAL_STUDIO_VOICES } from '../../config/voiceConfig';
import {
  ensureLiveCallSession, kickoffAction, voiceMismatchWarning, partnerVoiceConfigHash,
  nextPartnerPhase, partnerPhaseLabel, CORRECTION_CARD_ORDER,
  LIVE_CALL_READY_TIMEOUT_MS, KICKOFF_RETRY_AFTER_MS,
} from '../../utils/livePartnerCall';
import {
  buildLiveVoiceSessionConfig, buildPartnerSystemInstruction, liveModelFallbackChain,
} from '../ai/geminiSmartServices';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const okRes = (authenticated: boolean) => ({
  ok: true, status: 200,
  json: async () => authenticated ? { authenticated: true, user: { id: 'u1' } } : { authenticated: false },
});

test('preflight: cookie session proves call without provider tokens', async () => {
  const r = await ensureLiveCallSession({ fetchFn: async () => okRes(true), memoryToken: null });
  assert.deepEqual(r, { ok: true, via: 'session' });
});

test('preflight: reload (memory token null, no cookie) silently mints from provider token', async () => {
  const seen: any[] = [];
  const r = await ensureLiveCallSession({
    fetchFn: async (url, init) => { seen.push(init?.headers || {}); return okRes(seen.length > 1); },
    memoryToken: null,
    getProviderTokens: async () => ({ firebaseIdToken: 'fb-token' }),
  });
  assert.deepEqual(r, { ok: true, via: 'provider-mint', providerTokens: { firebaseIdToken: 'fb-token' }, cookieRoundTrip: true });
  assert.equal(seen[1]['x-firebase-id-token'], 'fb-token');
});

test('preflight: signed-out fails fast with exact reason, no socket hang', async () => {
  const r = await ensureLiveCallSession({
    fetchFn: async () => okRes(false), memoryToken: null,
    getProviderTokens: async () => ({}),
  });
  assert.equal(r.ok, false);
  assert.match(r.reason!, /not signed in/);
  const net = await ensureLiveCallSession({
    fetchFn: async () => { throw new Error('down'); }, memoryToken: null,
    getProviderTokens: async () => ({}),
  });
  assert.match(net.reason!, /network error/);
  assert.ok(LIVE_CALL_READY_TIMEOUT_MS < 20_000, 'ready wait must never be the old 20s hang');
});

test('server mints session cookie on /api/auth/session preflight', () => {
  const server = readFileSync(new URL('../../../server.ts', import.meta.url), 'utf8');
  assert.match(server, /app\.use\('\/api\/auth\/session', providerTokenSessionMint\)/);
});

test('greeting watchdog: retry kickoff once at ~6s, then fail honestly', () => {
  assert.equal(KICKOFF_RETRY_AFTER_MS, 6_000);
  assert.equal(kickoffAction({ elapsedMs: 1_000, heardPartner: false, retriesUsed: 0 }), 'wait');
  assert.equal(kickoffAction({ elapsedMs: 6_000, heardPartner: false, retriesUsed: 0 }), 'retry');
  assert.equal(kickoffAction({ elapsedMs: 9_000, heardPartner: false, retriesUsed: 1 }), 'wait');
  assert.equal(kickoffAction({ elapsedMs: 12_000, heardPartner: false, retriesUsed: 1 }), 'fail');
  assert.equal(kickoffAction({ elapsedMs: 99_000, heardPartner: true, retriesUsed: 1 }), 'wait');
});

test('text turns use sendClientContent turnComplete, never realtime text', () => {
  const svc = read('../ai/geminiSmartServices.ts');
  assert.match(svc, /session\.sendClientContent\(\{\s*turns: msg\.text/);
  assert.match(svc, /turnComplete: true/);
  assert.doesNotMatch(svc, /sendRealtimeInput\(\{ text:/);
  // audio still realtime
  assert.match(svc, /sendRealtimeInput\(\{\s*audio:/);
});

test('ready only after setupComplete, with model + voice + configHash', () => {
  const svc = read('../ai/geminiSmartServices.ts');
  assert.match(svc, /onopen: \(\) => \{ \/\* socket open only; ready waits for setupComplete \*\//);
  assert.match(svc, /type: 'ready',\s*model,\s*voice,/);
  assert.match(svc, /configHash: partner \? partnerVoiceConfigHash\(partner\)/);
  assert.match(svc, /\[LiveVoiceWS\] session ready model=\$\{model\} voice=\$\{voice\}/);
});

test('model fallback chain: env, gemini-4-live, verified native-audio ids, deduped', () => {
  assert.deepEqual(liveModelFallbackChain(null), [
    'gemini-4-live',
    'gemini-live-2.5-flash-native-audio',
    'gemini-2.5-flash-native-audio-preview-12-2025',
  ]);
  assert.deepEqual(liveModelFallbackChain('gemini-4-live'), liveModelFallbackChain(null));
  assert.equal(liveModelFallbackChain('custom-live')[0], 'custom-live');
  const svc = read('../ai/geminiSmartServices.ts');
  assert.match(svc, /for \(const model of chain\)/);
  assert.match(svc, /failed during setup/);
  assert.match(svc, /Live voice unavailable — tried/);
});

test('fallback models omit thinkingConfig; gemini-4 keeps it; voice unchanged per model', () => {
  for (const p of SPEAKING_PARTNERS) {
    for (const model of liveModelFallbackChain(null)) {
      const cfg = buildLiveVoiceSessionConfig({ partner: p.id, mode: 'free' }, model);
      assert.equal(cfg.model, model);
      assert.equal(cfg.config.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, p.liveVoice,
        `${p.id} voice must stay ${p.liveVoice} on ${model}`);
      if (model.startsWith('gemini-4')) assert.ok((cfg.config as any).thinkingConfig);
      else assert.equal((cfg.config as any).thinkingConfig, undefined);
    }
  }
});

test('distinct voices: live voice, studio speaker, studio gemini voice, config hash all unique', () => {
  assert.equal(new Set(SPEAKING_PARTNERS.map((p) => p.liveVoice)).size, 9);
  assert.equal(new Set(SPEAKING_PARTNERS.map((p) => p.speakerId)).size, 9);
  assert.equal(new Set(SPEAKING_PARTNERS.map((p) => partnerVoiceConfigHash(p))).size, 9);
  // Partner speakerIds are legacy server-registry ids (speaker_04…),
  // not the 12-persona client studio roster (voice_v2_*). Preview/Hear
  // resolves server-side, so alignment is partner liveVoice == the
  // server character's voiceName for that speakerId.
  const server = readFileSync(new URL('../../../server.ts', import.meta.url), 'utf8');
  const serverVoices = SPEAKING_PARTNERS.map((p) => {
    const m = server.match(new RegExp(`id: '${p.speakerId}',[\\s\\S]{0,900}?voiceName: '([A-Za-z]+)'`));
    assert.ok(m, `${p.id} speaker ${p.speakerId} resolves in server registry`);
    return m[1];
  });
  assert.deepEqual(serverVoices, SPEAKING_PARTNERS.map((p) => p.liveVoice),
    'preview voice equals live-call voice per partner');
  assert.equal(new Set(serverVoices).size, 9, `partner voices distinct: ${serverVoices}`);
});

test('voice mismatch warns, match is silent', () => {
  assert.equal(voiceMismatchWarning('Kore', 'Kore'), null);
  assert.match(voiceMismatchWarning('Kore', 'Puck')!, /Voice mismatch: expected Kore.*Puck/);
  assert.match(voiceMismatchWarning('Kore', undefined)!, /without confirming/);
});

test('partner flow encoded: one question -> answer -> fix -> better answer -> drill -> next, no lecture', () => {
  for (const p of SPEAKING_PARTNERS) {
    const si = buildPartnerSystemInstruction(p, 'free', 'standard');
    assert.match(si, /TURN FLOW/);
    assert.match(si, /1\. ASK: ask ONE question only/);
    assert.match(si, /2\. ANSWER: let the student answer fully/);
    assert.match(si, /3\. FIX: after their answer, fix ONE highest-impact problem briefly/);
    assert.match(si, /4\. BETTER ANSWER:.*target model — say it like this:/);
    assert.match(si, /5\. DRILL:.*Now you try — repeat only this key sentence:/);
    assert.match(si, /6\. JUDGE THE DRILL EXACTLY, then NEXT:/);
    assert.match(si, /never a lecture/);
    assert.match(si, /no grammar lecture, no list of errors/);
    assert.match(si, /After one repair attempt, move to the next ONE question/);
    const order = ['1. ASK', '2. ANSWER', '3. FIX', '4. BETTER ANSWER', '5. DRILL', '6. JUDGE THE DRILL EXACTLY']
      .map((s) => si.indexOf(s));
    assert.deepEqual(order, [...order].sort((a, b) => a - b), 'flow steps in order');
  }
});

test('turn-taking state machine walks the exact loop', () => {
  let ph = nextPartnerPhase('partner-asking', 'greeting-sent');
  assert.equal(ph, 'partner-asking');
  ph = nextPartnerPhase(ph, 'partner-turn-complete');
  assert.equal(ph, 'user-answering');
  ph = nextPartnerPhase(ph, 'user-turn-complete');
  assert.equal(ph, 'partner-fixing');
  ph = nextPartnerPhase(ph, 'partner-turn-complete');
  assert.equal(ph, 'user-drilling');
  ph = nextPartnerPhase(ph, 'drill-turn-complete');
  assert.equal(ph, 'next-question');
  ph = nextPartnerPhase(ph, 'partner-turn-complete');
  assert.equal(ph, 'user-answering');
  assert.match(partnerPhaseLabel('user-answering', 'Clara'), /Your turn/);
  assert.match(partnerPhaseLabel('user-drilling', 'Clara'), /repeat the better answer/);
  assert.deepEqual([...CORRECTION_CARD_ORDER], ['Fix', 'Better answer', 'Drill', 'Next']);
});

test('correction cards render Fix / Better answer / Drill / Next in order (call + fallback)', () => {
  for (const rel of ['../../components/coaches/LivePartnerCall.tsx', '../../components/coaches/SpeakingPartnersPanel.tsx']) {
    const src = read(rel);
    const idx = ['1 · Fix', '2 · Band', '3 · Drill', '4 · Next'].map((s) => src.indexOf(s));
    assert.ok(idx.every((i) => i >= 0), `${rel} has all four sections`);
    assert.deepEqual(idx, [...idx].sort((a, b) => a - b), `${rel} sections in flow order`);
  }
});

test('call UI: prime in tap handler, preflight before socket, greeting status, labelled fallback', () => {
  const call = read('../../components/coaches/LivePartnerCall.tsx');
  const body = call.slice(call.indexOf('const startCall'));
  assert.ok(body.indexOf('player.prime()') < body.indexOf('ensureLiveCallSession'),
    'audio unlock before any await/preflight');
  assert.ok(body.indexOf('ensureLiveCallSession') < body.indexOf('new WebSocket'),
    'session preflight before opening the socket');
  assert.match(call, /setStatus\('greeting'\)/);
  assert.match(call, /is greeting you/);
  assert.match(call, /voiceMismatchWarning\(partner\.liveVoice, msg\.voice\)/);
  assert.match(call, /did not speak after two greeting attempts/);
  assert.match(call, /Live call unavailable:/);
  assert.match(call, /partnerPhaseLabel\(phase/);
  const panel = read('../../components/coaches/SpeakingPartnersPanel.tsx');
  assert.match(panel, /speakText\(text, partner\.speakerId/);
  assert.match(panel, /device fallback used for .*not the live-call studio voice/);
  const player = read('../../utils/livePcmAudio.ts');
  assert.match(player, /prime: \(\) =>/);
});
