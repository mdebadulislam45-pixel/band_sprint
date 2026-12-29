import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { searchTokenMatches, searchVocabItems } from '../../utils/globalSearchVocab';
describe('search word boundary 6.6', () => {
  it('art does not hit partner/partly/heart, cat does not hit notification/category', () => {
    for (const h of ['AI speaking partner','partly cloudy','heart']) assert.equal(searchTokenMatches(h,'art'),false,h);
    for (const h of ['Notification categories','Category']) assert.equal(searchTokenMatches(h,'cat'),false,h);
    assert.equal(searchTokenMatches('art and design','art'),true);
    assert.equal(searchTokenMatches('listening practice','listen'),true);
  });
  it('vocab search keeps exact/prefix headwords', () => {
    const items=[{item:'category',banglaMeaning:'x'},{item:'cat',banglaMeaning:'y'}];
    assert.deepEqual(searchVocabItems(items,'cat').map(i=>i.item),['cat']);
  });
});
