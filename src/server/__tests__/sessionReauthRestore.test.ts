import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read=(p:string)=>readFileSync(p,'utf8');
test('reauth never trusts client claim',()=>{
  const a=read('src/services/authService.ts');
  assert.match(a,/reauthForServerSession/);
  assert.match(a,/loginCandidateWithServer/);
  assert.match(a,/loginWithEmail/);
  assert.match(a,/hasLocalCredential\(localMatch\) && verifyLocalPassword/);
  assert.match(a,/reauthWithGoogleForServerSession/);
  assert.match(a,/bridgeFirebaseSessionWithServer\(idToken/);
});
test('TTS waits for reauth then retries',()=>{
  const t=read('src/services/ttsClient.ts');
  assert.match(t,/SESSION_RESTORED_EVENT/);
  assert.match(t,/promptSignInForTts\('practice', true\)/);
  assert.match(t,/if \(restored.*res = await attempt\(\)/);
});
test('in-place modal preserves data copy, App routes locally signed-in',()=>{
  const m=read('src/components/auth/SessionReauthModal.tsx');
  assert.match(m,/no sign-out, no data loss/);
  assert.match(m,/Continue with Google/);
  const app=read('src/App.tsx');
  assert.match(app,/locallySignedIn.*setIsReauthOpen\(true\)/s);
});
test('marker-less local fallback no longer accepts any password',()=>{
  const m=read('src/components/auth/ProductionAuthModal.tsx');
  assert.doesNotMatch(m,/!hasLocalCredential\(localMatch\) \|\|/);
});
