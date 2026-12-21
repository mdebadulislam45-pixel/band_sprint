import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveTrackDefaultSetId,
  resolveWritingDefaultFormat
} from '../../utils/trackDefaultSet';

// Same order as MOCK_EXAM_SETS: the GT paper is first, which is exactly how
// Academic students ended up with a GT paper preselected (audit A2).
const sets = [
  { id: 'gt-test-1', format: 'General Training' as const },
  { id: 'practice-16', format: 'Academic' as const },
  { id: 'practice-17', format: 'Academic' as const }
];

describe('Phase A2 — track-correct default papers', () => {
  it('Academic account defaults to an Academic paper, never the GT paper', () => {
    assert.equal(resolveTrackDefaultSetId(sets, { track: 'Academic' }), 'practice-16');
  });

  it('General Training account defaults to the GT paper', () => {
    assert.equal(
      resolveTrackDefaultSetId(sets, { track: 'General Training' }),
      'gt-test-1'
    );
  });

  it('a stale saved wrong-module set does not become the default', () => {
    assert.equal(
      resolveTrackDefaultSetId(sets, { savedSetId: 'gt-test-1', track: 'Academic' }),
      'practice-16'
    );
  });

  it('a saved set matching the track is respected', () => {
    assert.equal(
      resolveTrackDefaultSetId(sets, { savedSetId: 'practice-17', track: 'Academic' }),
      'practice-17'
    );
  });

  it('an explicit deep-link set always wins (manual choice preserved)', () => {
    assert.equal(
      resolveTrackDefaultSetId(sets, { initialSetId: 'gt-test-1', track: 'Academic' }),
      'gt-test-1'
    );
  });

  it('writing format: track wins over stale saved format, draft text is protected', () => {
    assert.equal(
      resolveWritingDefaultFormat({
        savedDraftFormat: 'General Training',
        hasSavedDraftText: false,
        track: 'Academic'
      }),
      'Academic'
    );
    assert.equal(
      resolveWritingDefaultFormat({
        savedDraftFormat: 'General Training',
        hasSavedDraftText: true,
        track: 'Academic'
      }),
      'General Training'
    );
    assert.equal(
      resolveWritingDefaultFormat({ initialFormat: 'General Training', track: 'Academic' }),
      'General Training'
    );
    assert.equal(resolveWritingDefaultFormat({}), 'Academic');
  });
});
