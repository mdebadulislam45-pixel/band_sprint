import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fetchTtsAudio, TtsAuthRequiredError } from '../../services/ttsClient.ts';

const audioRes = () => new Response(new Uint8Array(512), { status: 200, headers: { 'content-type': 'audio/mpeg', 'x-audio-provider': 'gemini-tts' } });
const unauth = () => new Response(JSON.stringify({ error: 'Authentication required' }), { status: 401, headers: { 'content-type': 'application/json' } });

test('TTS sends Bearer token when present', async () => {
  let seen: any;
  const fetchImpl = async (_u: any, init: any) => { seen = init; return audioRes(); };
  const r = await fetchTtsAudio({ text: 'hello', speakerId: 'speaker_04' }, { fetchImpl: fetchImpl as any, getBearerToken: () => 'tok123', disableAuthRecovery: true });
  assert.equal(seen.headers.Authorization, 'Bearer tok123');
  assert.equal(seen.credentials, 'same-origin');
  assert.equal(r.provider, 'gemini-tts');
});

test('401 with recoverable signed-in session retries once and succeeds (no sign-in error)', async () => {
  let calls = 0;
  const fetchImpl = async () => (++calls === 1 ? unauth() : audioRes());
  const r = await fetchTtsAudio(
    { text: 'hello', speakerId: 'speaker_04' },
    { fetchImpl: fetchImpl as any, recoverSession: async () => true } as any
  );
  assert.equal(calls, 2);
  assert.equal(r.provider, 'gemini-tts');
});

test('401 with failed recovery throws auth error exactly once (no retry loop)', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return unauth(); };
  await assert.rejects(
    fetchTtsAudio({ text: 'hi', speakerId: 's' }, { fetchImpl: fetchImpl as any, recoverSession: async () => false } as any),
    TtsAuthRequiredError
  );
  assert.equal(calls, 1);
});

test('no false session-expired toast; recovery deduped; cookie-first validate', () => {
  const tts = fs.readFileSync(new URL('../../services/ttsClient.ts', import.meta.url), 'utf8');
  assert.ok(!tts.includes('session expired'));
  assert.match(tts, /ensureServerSessionOnce/, 'recovery deduped inside unified ensure');
  const auth = fs.readFileSync(new URL('../../services/authService.ts', import.meta.url), 'utf8');
  const validate = auth.slice(auth.indexOf('validateCurrentServerSession'));
  assert.ok(
    validate.indexOf("fetch('/api/auth/session'") < validate.indexOf('bridgeFirebaseSessionWithServer'),
    'cookie session check must precede Firebase bridge'
  );
  assert.match(auth, /credentials: 'same-origin',\n      headers: \{ Authorization/);
});

test('401 truly signed out (recovery fails) throws auth error, no retry loop', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return unauth(); };
  await assert.rejects(fetchTtsAudio({ text: 'hi', speakerId: 's' }, { fetchImpl: fetchImpl as any, disableAuthRecovery: true }), TtsAuthRequiredError);
  assert.equal(calls, 1);
});

test('transient synthesis failure retries once (cold start / 503 fallback), then succeeds', async () => {
  // Network drop on first attempt.
  let calls = 0;
  const flaky = async () => {
    calls++;
    if (calls === 1) throw new TypeError('fetch failed');
    return audioRes();
  };
  const r1 = await fetchTtsAudio({ text: 'hello', speakerId: 'speaker_04' },
    { fetchImpl: flaky as any, disableAuthRecovery: true });
  assert.equal(calls, 2);
  assert.equal(r1.provider, 'gemini-tts');

  // 200 JSON fallback payload (all providers momentarily down) retries once.
  calls = 0;
  const fallbackThenAudio = async () => {
    calls++;
    if (calls === 1) {
      return new Response(JSON.stringify({ fallback: true }), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
    return audioRes();
  };
  const r2 = await fetchTtsAudio({ text: 'hello', speakerId: 'speaker_04' },
    { fetchImpl: fallbackThenAudio as any, disableAuthRecovery: true });
  assert.equal(calls, 2);
  assert.equal(r2.provider, 'gemini-tts');

  // Persistent failure: exactly one retry, no loop.
  calls = 0;
  const alwaysDown = async () => { calls++; throw new TypeError('fetch failed'); };
  await assert.rejects(
    fetchTtsAudio({ text: 'hello', speakerId: 'speaker_04' },
      { fetchImpl: alwaysDown as any, disableAuthRecovery: true }),
    TypeError
  );
  assert.equal(calls, 2);
});

test('signed-in session-restore prompt is honest; bridge/token recovery hardened', () => {
  const tts = fs.readFileSync(new URL('../../services/ttsClient.ts', import.meta.url), 'utf8');
  assert.match(tts, /UI logged in = never prompt/);
  assert.match(tts, /locallySignedIn/);
  const auth = fs.readFileSync(new URL('../../services/authService.ts', import.meta.url), 'utf8');
  assert.match(auth, /getIdToken\(false\)/, 'cached-token fallback when force-refresh fails');
  assert.match(auth, /attempt < 2/, 'bridge retries once on transient failure');
  const routes = fs.readFileSync(new URL('../routes/authRoutes.ts', import.meta.url), 'utf8');
  assert.match(routes, /secure: isSecureRequest\(req\)/, 'Secure cookie only on HTTPS/production');
  assert.match(routes, /fb_session_ip_\$\{clientIp\}`, authRateLimitMap, 180/, 'bridge cap survives shared carrier IPs');
  const audio = fs.readFileSync(new URL('../../services/audioService.ts', import.meta.url), 'utf8');
  assert.match(audio, /retryWithDefaultVoiceOnce/, 'wedged device synthesis retries with default voice');
});

test('authService distinguishes server session from local fallback; bridge timeout generous', () => {
  const src = fs.readFileSync(new URL('../../services/authService.ts', import.meta.url), 'utf8');
  assert.match(src, /serverAuthenticated: true/);
  assert.match(src, /serverAuthenticated: false/);
  assert.match(src, /timeoutMs \?\? 15000/);
  assert.doesNotMatch(src, /abort\(\), 4000\)/);
  const tts = fs.readFileSync(new URL('../../services/ttsClient.ts', import.meta.url), 'utf8');
  assert.match(src, /ENSURE_SERVER_SESSION_TIMEOUT_MS = 20_000/, 'unified 20s ensure budget');
  assert.match(tts, /ensureServerSessionOnce/);
  assert.match(tts, /Authorization: `Bearer/);
});

test('Barnaby preview unified with British; stale Bearer cookie-only; no signed-in device fallback', async () => {
  let calls=0; const seen:any[]=[];
  const fetchImpl=async(_u:any,init:any)=>{seen.push(init); return ++calls===1?unauth():audioRes();};
  await fetchTtsAudio({text:'hi Barnaby',speakerId:'speaker_barnaby'},{fetchImpl:fetchImpl as any,getBearerToken:()=>'stale',disableAuthRecovery:true});
  assert.equal(seen[0].headers.Authorization,'Bearer stale');
  assert.equal(seen[1].headers.Authorization,undefined);
  const profile=fs.readFileSync(new URL('../../components/pages/ProfilePage.tsx',import.meta.url),'utf8');
  assert.match(profile,/speakBritish\(BARNABY_VOICE_SAMPLES/);
  assert.match(profile,/Loading Barnaby/); assert.match(profile,/Stop Barnaby preview/);
  const audio=fs.readFileSync(new URL('../../services/audioService.ts',import.meta.url),'utf8');
  assert.match(audio,/isLocallySignedInForStudio\(\) \? 'Studio voice reconnecting/);
  const app=fs.readFileSync(new URL('../../App.tsx',import.meta.url),'utf8');
  assert.match(app,/left-4 right-auto/);
});
