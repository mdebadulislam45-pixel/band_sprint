/**
 * Content honesty + auth-health clarity (Task A, 2026-12-30).
 *
 * - User-facing copy must not call BandSprint's original practice
 *   "Cambridge-style" or a student-attached file an "official /
 *   licensed recording" (it is unverified). Legal/disclaimer mentions
 *   of Cambridge / official IELTS stay.
 * - googleOAuthConfigured=false is expected in production: it only
 *   reports the optional direct server OAuth code exchange. Student
 *   Google sign-in runs through Firebase; health must say so instead
 *   of implying Google login is down.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  isGoogleOAuthConfigured,
  getAuthProviderHealthMetadata
} from '../auth.ts';

const read = (rel: string) =>
  fs.readFileSync(path.join(process.cwd(), rel), 'utf-8');

test('wording: no Cambridge-style / official-recording claims in fixed surfaces', () => {
  const listeningPractice = read('src/components/listening/ListeningPracticeMode.tsx');
  assert.doesNotMatch(listeningPractice, /Finished official Part/);
  assert.match(listeningPractice, /Finished your attached Part .* practice recording/);

  for (const rel of [
    'src/components/landing/PreLoginLanding.tsx',
    'src/components/landing/landingData.ts'
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /Cambridge-style/, rel);
    assert.match(src, /original IELTS-style practice simulations/, rel);
    // Disclaimer kept, not scrubbed.
    assert.match(src, /not affiliated with Cambridge, British Council, or IDP/, rel);
  }

  const library = read('src/components/practice/TestPaperLibrary.tsx');
  assert.doesNotMatch(library, /Cambridge style|Cambridge-style/);
  assert.match(library, /papers in IELTS style/);
  assert.match(library, /Not copied Cambridge book tests/);

  assert.doesNotMatch(
    read('src/components/listening/ListeningMapLab.tsx'),
    /Official Recording Transcript/
  );

  const player = read('src/components/audio/IELTSAudioPlayer.tsx');
  assert.doesNotMatch(player, /Authorized Official Recording|Licensed Recording|Licensed Audio/);
  assert.match(player, /not verified as official/);

  const provenance = read('src/services/ZeroRepetitionEngine.ts');
  assert.doesNotMatch(provenance, /verified licensed official|Authorized Official Audio/);
  assert.match(provenance, /not verified it as an official or licensed recording/);
});

test('auth health: direct server OAuth is optional, Firebase serves Google sign-in', () => {
  assert.equal(isGoogleOAuthConfigured({} as NodeJS.ProcessEnv), false);
  assert.equal(
    isGoogleOAuthConfigured({
      GOOGLE_CLIENT_ID: '  ',
      GOOGLE_CLIENT_SECRET: 'secret'
    } as NodeJS.ProcessEnv),
    false,
    'whitespace-only client id is not configured'
  );
  assert.equal(
    isGoogleOAuthConfigured({
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'secret'
    } as NodeJS.ProcessEnv),
    true
  );

  const health = getAuthProviderHealthMetadata({} as NodeJS.ProcessEnv);
  assert.equal(health.googleSignInProvider, 'firebase');
  assert.equal(health.googleOAuthConfigured, false);
  assert.equal(health.directServerGoogleOAuthConfigured, false);
  assert.equal(health.directServerGoogleOAuthRequiredForGoogleSignIn, false);
  // Firebase client config ships in firebase-applet-config.json.
  assert.equal(health.firebaseGoogleSignInConfigured, true);
  // No credential material in health metadata.
  assert.doesNotMatch(JSON.stringify(health), /secret|clientId|apiKey/i);

  const server = read('server.ts');
  assert.match(server, /getAuthProviderHealthMetadata\(\)/);
  assert.match(server, /supabaseAuthConfigured: isSupabaseAuthServerConfigured\(\)/);
});
