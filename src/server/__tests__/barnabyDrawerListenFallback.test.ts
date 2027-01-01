import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  resolveSessionSecret,
  sessionSecretSource,
  issueSignedSessionToken,
  verifySignedSessionToken,
} from '../sessionToken.ts';
import { getBarnabyFootprint, BARNABY_UTILITY_STRIP_HEIGHT } from '../../utils/barnabyPosition.ts';

const read = (p: string) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

describe('Barnaby drawer Listen fallback', () => {
  it('derived secret is deterministic across deploys when SESSION_SECRET unsynced', () => {
    const env = { NODE_ENV: 'production', GEMINI_API_KEY: 'persistent-host-secret-123456' } as any;
    assert.equal(sessionSecretSource(env), 'derived:GEMINI_API_KEY');
    assert.equal(resolveSessionSecret(env), resolveSessionSecret({ ...env }));
    assert.notEqual(resolveSessionSecret(env), env.GEMINI_API_KEY);
    const explicit = { SESSION_SECRET: 'x'.repeat(40), GEMINI_API_KEY: env.GEMINI_API_KEY } as any;
    assert.equal(sessionSecretSource(explicit), 'SESSION_SECRET');
    assert.equal(resolveSessionSecret(explicit), 'x'.repeat(40));
  });

  it('signed token verifies under derived secret (restart simulation)', () => {
    const prev = process.env.SESSION_SECRET;
    const prevGemini = process.env.GEMINI_API_KEY;
    delete process.env.SESSION_SECRET;
    process.env.GEMINI_API_KEY = 'persistent-host-secret-123456';
    try {
      const { token } = issueSignedSessionToken({ id: 'u1', email: 'a@b.c', name: 'Imran' } as any);
      // Simulate redeploy: same env, fresh verify — must still pass.
      assert.equal(verifySignedSessionToken(token)?.sub, 'u1');
    } finally {
      if (prev === undefined) delete process.env.SESSION_SECRET; else process.env.SESSION_SECRET = prev;
      if (prevGemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prevGemini;
    }
  });

  it('auth.ts shares the one secret resolver', () => {
    const auth = read('../auth.ts');
    assert.match(auth, /import \{ resolveSessionSecret \} from '\.\/sessionToken\.ts'/);
    assert.doesNotMatch(auth, /randomBytes\(32\)\.toString\('hex'\)/);
  });

  it('lip-sync hook device-falls-back signed-in too; labelled, loading/playing/error', () => {
    const hook = read('../../hooks/useBarnabyLipSync.ts');
    // Audit 6.4 superseded the signed-in no-fallback policy: studio
    // failure must be audible on the labelled device voice, never a
    // synthesis-failed dead end. Retry tries the studio voice again.
    assert.doesNotMatch(hook, /NEVER device-falls-back/);
    assert.match(hook, /speakDeviceFallback\(/);
    assert.match(hook, /primeDeviceSpeech\(\)/);
    assert.match(hook, /deadlineMs: FAST_VOICE_SYNTHESIS_DEADLINE_MS/);
    assert.match(hook, /setVoice\('loading', 'Loading Barnaby studio voice…'\)/);
    assert.match(hook, /setVoice\('playing', resolvedVoiceLabel\)/);
    assert.match(hook, /voiceState/);
    assert.match(hook, /voiceDeviceFallback/);
  });

  it('dialogue path falls back audibly with an honest reconnecting label', () => {
    const svc = read('../../services/audioService.ts');
    assert.match(svc, /if \(this\.dialogueAuthRequired\)/);
    assert.match(svc, /Studio voice reconnecting — using your device voice for now/);
    assert.match(svc, /if \(fetched\.authRequired\) \{ this\.dialogueAuthRequired = true;/);
  });

  it('drawer Listen states + header/notice wrap, bubble label wraps', () => {
    const drawer = read('../../components/BarnabyTutorDrawer.tsx');
    assert.match(drawer, /Loading Barnaby…/);
    assert.match(drawer, /drawerVoiceState === 'loading'/);
    assert.doesNotMatch(drawer, /<span className="truncate">\{drawerVoiceLabel\}<\/span>/);
    const bubble = read('../../components/barnaby/BarnabyMicroBubble.tsx');
    assert.doesNotMatch(bubble, /barnaby-bubble-voice-label"[\s\S]{0,120}truncate/);
  });

  it('dock footprint reserves full 44px quick-action strip', () => {
    assert.ok(BARNABY_UTILITY_STRIP_HEIGHT >= 48);
    assert.equal(getBarnabyFootprint(390).height, 52 + BARNABY_UTILITY_STRIP_HEIGHT); // 52px phone character + strip
  });
});
