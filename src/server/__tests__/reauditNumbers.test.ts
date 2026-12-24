import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { derivePlanPercent, deriveVocabMastered, deriveVaultCounts, resolveTargetBand, DUE_LABELS } from '../../utils/studentNumbers.ts';
import { isTimedExamRoute } from '../../components/reminders/DailyReminderManager.tsx';
import { assignVocabPack, ALL_COMBINED_VOCAB, VOCAB_PACK_ORDER } from '../../components/VocabDeck.tsx';

describe('reaudit numbers SSOT', () => {
  it('plan % one formula, 100 reachable, capped parts', () => {
    assert.equal(derivePlanPercent([{done:86,total:86},{done:30,total:30}]),100);
    assert.equal(derivePlanPercent([{done:999,total:10}]),100);
    assert.equal(derivePlanPercent([{done:1,total:4}]),25);
    assert.equal(derivePlanPercent([]),0);
  });
  it('vocab mastered union deck+daily no double count', () => {
    const v=deriveVocabMastered(['a','b'],['b','c']);
    assert.equal(v.total,3); assert.match(v.label,/deck \+ Daily Sprint/);
  });
  it('sample mistakes excluded from vault counts/due', () => {
    const mk=(id:string,isSample=false)=>({id,isSample,mastered:false,nextReviewAt:0} as any);
    const c=deriveVaultCounts([mk('a'),mk('sample_1',true)]);
    assert.equal(c.total,1); assert.equal(c.due,1);
  });
  it('target default labelled, chosen wins', () => {
    assert.equal(resolveTargetBand({}).isDefault,true);
    assert.equal(resolveTargetBand({profile:8}).band,8);
    assert.match(DUE_LABELS.vault(2),/Mistake Vault/);
    assert.match(DUE_LABELS.dailyReview(2),/Daily Sprint/);
  });
  it('P0 reminder defers in CD exam routes', () => {
    for (const r of ['/practice/cd-exam/exam','/practice/mock-tests','/listening/exam','/practice/exam-mode']) assert.equal(isTimedExamRoute(r),true,r);
    assert.equal(isTimedExamRoute('/learn/daily-sprint'),false);
    const src=fs.readFileSync('src/components/reminders/DailyReminderManager.tsx','utf8');
    assert.match(src,/Defer: re-check/);
  });
  it('packs partition deck exactly, template definitions gone', () => {
    const counts=new Map<string,number>();
    for (const c of ALL_COMBINED_VOCAB) counts.set(assignVocabPack(c.topic),(counts.get(assignVocabPack(c.topic))||0)+1);
    assert.equal([...counts.values()].reduce((a,b)=>a+b,0),ALL_COMBINED_VOCAB.length);
    for (const k of counts.keys()) assert.ok((VOCAB_PACK_ORDER as readonly string[]).includes(k),k);
    const template=ALL_COMBINED_VOCAB.filter(c=>/^(Idiom|Phrase|C1 Vocabulary|C2 Vocabulary|B2 Vocabulary|Adjective|Adverb|Collocation|Phrasal verb) \((B2|C1|C2)\) for IELTS/.test(c.definition||''));
    assert.equal(template.length,0);
    console.log('vocab total',ALL_COMBINED_VOCAB.length,'packs',Object.fromEntries(counts));
  });
});
