import test from 'node:test'; import assert from 'node:assert/strict';
import { IELTS_CHARACTERS, EDGE_PERSONA_PROSODY } from '../../../server.ts';
test('every male persona has unique Edge voice+pitch+rate tuple',()=>{
 const males=Object.values(IELTS_CHARACTERS).filter(c=>c.gender==='male');
 const tuples=males.map(c=>{const p=EDGE_PERSONA_PROSODY[c.id];assert.ok(p,c.id);return `${c.edgeVoice}:${p.pitchHz}:${p.rateOffset}`});
 assert.equal(new Set(tuples).size,tuples.length,tuples.join('\n'));
 const prosody=males.map(c=>`${EDGE_PERSONA_PROSODY[c.id].pitchHz}:${EDGE_PERSONA_PROSODY[c.id].rateOffset}`);
 assert.equal(new Set(prosody).size,prosody.length,'sibling fallback cannot collapse males');
});
test('unsupported Emily voice absent',()=>{assert.ok(!Object.values(IELTS_CHARACTERS).some(c=>c.edgeVoice.includes('Emily')));});
