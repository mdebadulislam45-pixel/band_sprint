import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { IELTS_CHARACTERS, EDGE_PERSONA_PROSODY } from '../../../server.ts';
test('every male persona has unique Edge voice+pitch+rate tuple',()=>{
 const males=Object.values(IELTS_CHARACTERS).filter(c=>c.gender==='male');
 const tuples=males.map(c=>{const p=EDGE_PERSONA_PROSODY[c.id];assert.ok(p,c.id);return `${c.edgeVoice}:${p.pitchHz}:${p.rateOffset}`});
 assert.equal(new Set(tuples).size,tuples.length,tuples.join('\n'));
 const prosody=males.map(c=>`${EDGE_PERSONA_PROSODY[c.id].pitchHz}:${EDGE_PERSONA_PROSODY[c.id].rateOffset}`);
 assert.equal(new Set(prosody).size,prosody.length,'sibling fallback cannot collapse males');
});
test('Irish Emily uses native en-IE voice with labelled sibling fallback (audit 6.4)',()=>{
 assert.equal(IELTS_CHARACTERS['speaker_16'].edgeVoice,'en-IE-EmilyNeural');
 assert.equal(IELTS_CHARACTERS['speaker_uk_scottish_f'].edgeVoice,'en-IE-EmilyNeural');
 const server=fs.readFileSync('server.ts','utf8');
 assert.match(server,/'en-IE-EmilyNeural': \['en-GB-SoniaNeural'/);
 assert.match(server,/'en-GB-OliverNeural': \['en-GB-RyanNeural'/);
 assert.match(server,/'en-GB-HollieNeural': \['en-GB-LibbyNeural'/);
});
