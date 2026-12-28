import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { shuffleOptionsWithKeys } from '../../utils/optionShuffle.ts';
import { buildTtsCacheKey, TTS_CACHE_VERSION } from '../../services/ttsClient.ts';
import { assignDialogueSpeakerId } from '../../services/audioService.ts';
import { splitBanglaSegments } from '../../utils/britishVoice.ts';
import { sniffAudioMimeAndDuration } from '../../../server.ts';

describe('reaudit voice', () => {
  it('MCQ relabel shuffle preserves keys, spreads position, TFNG canonical', () => {
    const opts=['A) one','B) two','C) three','D) four'];
    const positions=new Set<number>();
    for(let i=0;i<40;i++){const s=shuffleOptionsWithKeys(opts,`q${i}`);assert.deepEqual(s.map(x=>x.displayLetter),['A','B','C','D']);positions.add(s.findIndex(x=>x.originalLetter==='A'));}
    assert.ok(positions.size>=3);
    assert.deepEqual(shuffleOptionsWithKeys(['TRUE','FALSE','NOT GIVEN'],'x').map(s=>s.original),['TRUE','FALSE','NOT GIVEN']);
    assert.equal(shuffleOptionsWithKeys(['yes','no'],'a').length,2);
  });
  it('cache key includes model/style/version', () => {
    const base={text:'hi',speakerId:'speaker_04'};
    assert.notEqual(buildTtsCacheKey(base),buildTtsCacheKey({...base,model:'other'}));
    assert.notEqual(buildTtsCacheKey(base),buildTtsCacheKey({...base,style:'elder'}));
    assert.match(TTS_CACHE_VERSION,/tts-cache-v10-voice-lab-distinct/);
  });
  it('dialogue speakers distinct per label/gender pool', () => {
    const used=new Set<string>();
    const a=assignDialogueSpeakerId('Tutor','male',used),b=assignDialogueSpeakerId('Student','male',used),c=assignDialogueSpeakerId('Examiner','male',used);
    assert.equal(new Set([a,b,c]).size,3);
  });
  it('Bangla segments routed, not stripped', () => {
    const segs=splitBanglaSegments('Hello মানে হলো world');
    assert.ok(segs.some(s=>s.bangla)); assert.ok(segs.some(s=>!s.bangla));
    const src=fs.readFileSync('src/utils/britishVoice.ts','utf8');
    assert.match(src,/speakBanglaCue/); assert.doesNotMatch(src,/replace\(\/\[\\u0980/);
  });
  it('WAV mime/duration sniffed, MP3 otherwise', () => {
    const wav=Buffer.alloc(44+48000); wav.write('RIFF',0); wav.writeUInt32LE(36+48000,4); wav.write('WAVE',8);
    wav.write('fmt ',12); wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
    wav.writeUInt32LE(24000,24); wav.writeUInt32LE(48000,28); wav.write('data',36); wav.writeUInt32LE(48000,40);
    const r=sniffAudioMimeAndDuration(wav); assert.equal(r.mimeType,'audio/wav'); assert.equal(r.durationMs,1000);
    assert.equal(sniffAudioMimeAndDuration(Buffer.alloc(16000)).mimeType,'audio/mpeg');
  });
  it('audition preview-only, explicit Save/Set Active, Test Voice loading', () => {
    for(const f of ['src/components/audio/AccentAuditionModal.tsx','src/components/profile/AccentAndVoiceStudioPanel.tsx']){
      const src=fs.readFileSync(f,'utf8');
      assert.match(src,/preview-only/i,f); assert.match(src,/Save accent/,f); assert.match(src,/Set Active/,f);
    }
    const panel=fs.readFileSync('src/components/profile/AccentAndVoiceStudioPanel.tsx','utf8');
    assert.match(panel,/Loading voice/); assert.match(panel,/Test Voice/);
  });
});
