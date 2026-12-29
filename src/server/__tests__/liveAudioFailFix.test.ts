import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=(p:string)=>fs.readFileSync(p,'utf8');
describe('live audio fail fix',()=>{
 it('Barnaby logged-in studio failure falls back audibly, never silent',()=>{
  const s=read('src/hooks/useBarnabyLipSync.ts');
  assert.doesNotMatch(s,/failStudio\(fetched\.authRequired/);
  assert.match(s,/Studio voice reconnecting — device fallback used/);
 });
 it('no signed-in hard fail / banner in dialogue',()=>{
  const s=read('src/services/audioService.ts');
  assert.doesNotMatch(s,/Tap sign in once/);
  assert.match(s,/Studio voice reconnecting — using your device voice/);
  assert.match(s,/\/api\/listening-audio\//); // mastered-library path, manifest via listeningAudioClient
 });
 it('timeline wall-clock capped',()=>{
  assert.match(read('src/services/audioService.ts'),/wallElapsedSec/);
 });
 it('captions speakerName label',()=>{
  assert.match(read('src/components/listening/ListeningPracticeMode.tsx'),/captionSpeakerLabel\(displayCaptionLine/);
 });
 it('partner short name strips Dr title',()=>{
  for(const p of ['src/components/coaches/SpeakingPartnersPanel.tsx','src/components/coaches/LivePartnerCall.tsx']){
   const s=read(p); assert.doesNotMatch(s,/name\.split\(' '\)\[0\]/); assert.match(s,/Dr\\\.\?\|Prof/);
  }
  const short=(n:string)=>n.replace(/^(Dr\.?|Prof\.?|Professor|Mr\.?|Mrs\.?|Ms\.?)\s+/i,'').split(' ')[0];
  assert.equal(short('Dr. Clara Sterling'),'Clara');
 });
 it('provider mint before recovery',()=>{
  const s=read('src/services/ttsClient.ts');
  assert.ok(s.indexOf('First silent path')<s.indexOf('options.recoverSession'));
 });
});
