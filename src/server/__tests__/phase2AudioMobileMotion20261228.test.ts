import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ENVELOPE_MAX_DURATION_SEC,
  WAVEFORM_BAR_COUNT,
  WAVEFORM_FLOOR,
  clampLevel,
  fiveBarScales,
  pushLevelSample,
  sampleDue,
  shouldDecodeEnvelope
} from '../../utils/waveformLevel.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('phase2 audio: 5-bar waveform from real amplitude', () => {
  it('history keeps newest 5 measured samples, clamped', () => {
    let h: number[] = [];
    for (const v of [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 2, Number.NaN]) h = pushLevelSample(h, v);
    assert.equal(h.length, WAVEFORM_BAR_COUNT);
    assert.deepEqual(h, [0.4, 0.5, 0.6, 1, 0]);
    assert.equal(clampLevel(-1), 0);
  });

  it('bars rest at floor with no signal, newest sample rightmost', () => {
    assert.deepEqual(fiveBarScales([]), new Array(5).fill(WAVEFORM_FLOOR));
    const scales = fiveBarScales([0, 1]);
    assert.equal(scales.length, 5);
    assert.equal(scales[4], 1);
    assert.equal(scales[3], WAVEFORM_FLOOR);
    assert.ok(fiveBarScales([0.25])[4] > WAVEFORM_FLOOR);
  });

  it('sampling throttles and envelope decode is capped to short files', () => {
    assert.equal(sampleDue(0, 50), false);
    assert.equal(sampleDue(0, 90), true);
    assert.equal(shouldDecodeEnvelope(60), true);
    assert.equal(shouldDecodeEnvelope(ENVELOPE_MAX_DURATION_SEC), true);
    assert.equal(shouldDecodeEnvelope(ENVELOPE_MAX_DURATION_SEC + 1), false);
    assert.equal(shouldDecodeEnvelope(480), false); // studio section MP3
    assert.equal(shouldDecodeEnvelope(0), false);
    assert.equal(shouldDecodeEnvelope(Number.POSITIVE_INFINITY), false);
  });

  it('player uses five-bar meter fed by measured RMS events, no simulation', () => {
    const player = read('src/components/audio/IELTSAudioPlayer.tsx');
    assert.match(player, /variant="five"/);
    const wave = read('src/components/audio/AudioPlaybackWaveform.tsx');
    assert.match(wave, /BARNABY_AUDIO_RMS_EVENT/);
    assert.match(wave, /data-testid="five-bar-waveform"/);
    assert.match(wave, /role="meter"/);
    assert.match(wave, /motion-reduce:transition-none/);
    // SoundWaveIndicator is 5 bars too.
    assert.match(read('src/components/audio/SoundWaveIndicator.tsx'), /\[0, 1, 2, 3, 4\]/);
    assert.match(read('src/index.css'), /\.bs-soundwave-bar-5/);
  });

  it('authorized file playback decodes envelope only under the cap', () => {
    const svc = read('src/services/audioService.ts');
    assert.match(svc, /shouldDecodeEnvelope\(dur\)/);
    assert.match(svc, /envelopeStarted/);
    // Never reroute the shared element through WebAudio (silence risk).
    assert.doesNotMatch(svc, /createMediaElementSource/);
  });
});

describe('phase2 mobile/motion: header mute, sheets, 44px, radii', () => {
  it('header carries UI-sound mute; toggle instances stay in sync', () => {
    const header = read('src/components/navigation/AppHeader.tsx');
    assert.match(header, /UiSoundToggle variant="header"/);
    assert.match(header, /min-\[430px\]:inline-flex/); // never clips account at 360px with Back
    const toggle = read('src/components/common/UiSoundToggle.tsx');
    assert.match(toggle, /data-testid="ui-sound-toggle-header"/);
    assert.match(toggle, /dispatchEvent\(new CustomEvent\(UI_SOUND_CHANGED_EVENT\)\)/);
    assert.match(toggle, /bs-touch/);
  });

  it('accent/speed pickers are mobile bottom sheets with 44px options', () => {
    const player = read('src/components/audio/IELTSAudioPlayer.tsx');
    assert.equal((player.match(/bs-sheet fixed inset-x-3 bottom-\[max\(0\.75rem,env\(safe-area-inset-bottom\)\)\]/g) || []).length, 2);
    assert.match(player, /role="menuitemradio"/);
    assert.match(player, /aria-expanded=\{accentMenuOpen\}/);
    assert.match(player, /Escape/);
    assert.match(player, /accentTriggerRef\.current\?\.focus\(\)/);
    // Mock/CD locks untouched by the picker rework.
    assert.match(player, /pause is locked in mock\/CD mode/);
    assert.match(player, /Exam Speed Locked \(1\.0×\)/);
    assert.doesNotMatch(player, /min-w-\[36px\]|min-w-\[38px\]/);
  });

  it('speaking settings + accent audition sheet on mobile, 44px controls', () => {
    const drawer = read('src/components/speaking/SpeakingSettingsDrawer.tsx');
    assert.match(drawer, /max-h-\[92dvh\]/);
    assert.match(drawer, /rounded-t-\[14px\]/);
    assert.match(drawer, /role="switch"/);
    assert.match(drawer, /env\(safe-area-inset-bottom\)/);
    const modal = read('src/components/audio/AccentAuditionModal.tsx');
    assert.match(modal, /items-end sm:items-center/);
    assert.match(modal, /max-h-\[92dvh\]/);
    assert.doesNotMatch(modal, /min-h-\[34px\]/);
  });

  it('craft layer radii are the 8/10/999 scale with sheet/touch utilities', () => {
    const css = read('src/index.css');
    for (const token of [
      '--bs-radius-sm: 8px',
      '--bs-radius-control: 8px',
      '--bs-radius-panel: 10px', // panel radius tightened 14 -> 10 in craft layer
      '--bs-radius-pill: 999px',
      '.bs-rounded-control',
      '.bs-touch',
      'min-height: 44px',
      '.bs-sheet',
      'env(safe-area-inset-bottom, 0px)'
    ]) {
      assert.ok(css.includes(token), `missing ${token}`);
    }
  });
});
