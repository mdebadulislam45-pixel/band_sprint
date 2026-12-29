import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AUDIO_FADE_MS,
  fadeSteps,
  isNativeKeyTarget,
  mcqOptionIndexForKey,
  nextTabIndex,
  normalizationGain,
  playerKeyAction
} from '../../components/ui/uxCraftLogic.ts';
import { shouldPlayUiSound } from '../../utils/uiSoundGate.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

describe('blueprint UX craft: player keyboard', () => {
  it('maps Space/arrows/mute and ignores other keys', () => {
    assert.equal(playerKeyAction(' '), 'toggle-play');
    assert.equal(playerKeyAction('ArrowLeft'), 'seek-back');
    assert.equal(playerKeyAction('ArrowRight'), 'seek-forward');
    assert.equal(playerKeyAction('ArrowUp'), 'volume-up');
    assert.equal(playerKeyAction('ArrowDown'), 'volume-down');
    assert.equal(playerKeyAction('m'), 'toggle-mute');
    assert.equal(playerKeyAction('Enter'), null);
    assert.equal(playerKeyAction('a'), null);
  });

  it('never hijacks typing fields or native button keys', () => {
    assert.equal(isNativeKeyTarget({ tagName: 'INPUT' }), true);
    assert.equal(isNativeKeyTarget({ tagName: 'TEXTAREA' }), true);
    assert.equal(isNativeKeyTarget({ tagName: 'DIV', isContentEditable: true }), true);
    assert.equal(
      isNativeKeyTarget({ tagName: 'SPAN', closest: (sel: string) => (sel.includes('button') ? {} : null) }),
      true
    );
    assert.equal(isNativeKeyTarget({ tagName: 'DIV', closest: () => null }), false);
    assert.equal(isNativeKeyTarget(null), false);
  });
});

describe('blueprint UX craft: MCQ 1-4 keys', () => {
  it('selects within the option count only', () => {
    assert.equal(mcqOptionIndexForKey('1', 4), 0);
    assert.equal(mcqOptionIndexForKey('4', 4), 3);
    assert.equal(mcqOptionIndexForKey('5', 4), null);
    assert.equal(mcqOptionIndexForKey('3', 3), 2); // TFNG
    assert.equal(mcqOptionIndexForKey('0', 4), null);
    assert.equal(mcqOptionIndexForKey('a', 4), null);
  });
});

describe('blueprint UX craft: shared tab pill roving focus', () => {
  it('wraps arrows and honours Home/End', () => {
    assert.equal(nextTabIndex('ArrowRight', 2, 3), 0);
    assert.equal(nextTabIndex('ArrowLeft', 0, 3), 2);
    assert.equal(nextTabIndex('Home', 2, 3), 0);
    assert.equal(nextTabIndex('End', 0, 3), 2);
    assert.equal(nextTabIndex('Tab', 0, 3), null);
    assert.equal(nextTabIndex('ArrowRight', 0, 0), null);
  });
});

describe('blueprint UX craft: 40ms audio fade', () => {
  it('ramps monotonically to the exact target', () => {
    assert.equal(AUDIO_FADE_MS, 40);
    const down = fadeSteps(0.8, 0);
    assert.equal(down.length, 4);
    assert.equal(down[down.length - 1], 0);
    for (let i = 1; i < down.length; i += 1) assert.ok(down[i] < down[i - 1]);
    const up = fadeSteps(0, 0.8);
    assert.equal(up[up.length - 1], 0.8);
    assert.deepEqual(fadeSteps(0.5, 0.5), [0.5]);
    assert.deepEqual(fadeSteps(Number.NaN, 2), [0.25, 0.5, 0.75, 1]);
  });
});

describe('blueprint UX craft: loudness normalisation maths', () => {
  it('boosts quiet, cuts loud, clamps both ways', () => {
    assert.ok(normalizationGain(-22) > 1); // quieter than -16 target
    assert.ok(normalizationGain(-10) < 1); // louder than target
    assert.equal(normalizationGain(-16), 1);
    assert.ok(normalizationGain(-60) <= Math.pow(10, 6 / 20) + 1e-9); // max +6dB
    assert.ok(normalizationGain(0) >= Math.pow(10, -12 / 20) - 1e-9); // max -12dB
    assert.equal(normalizationGain(Number.NaN), 1);
  });
});

describe('blueprint UX craft: UI sounds stay practice-only', () => {
  it('gate silences exams/listening even when opted in', () => {
    const base = { enabled: true, pathname: '/practice/reading', examActive: false, audioPlaying: false };
    assert.equal(shouldPlayUiSound(base).play, true);
    assert.equal(shouldPlayUiSound({ ...base, examActive: true }).play, false);
    assert.equal(shouldPlayUiSound({ ...base, pathname: '/practice/listening' }).play, false);
    assert.equal(shouldPlayUiSound({ ...base, enabled: false }).play, false);
  });

  it('drill player routes every UI sound through the gate', () => {
    const src = read('src/components/questions/VerifiedDrillPlayer.tsx');
    assert.doesNotMatch(src, /soundManager\./);
    assert.match(src, /audioManager\.playUiClick\('check'\)/);
    assert.match(src, /mcqOptionIndexForKey/);
    assert.match(src, /aria-pressed=\{selected\}/);
  });
});

describe('blueprint UX craft: source contracts', () => {
  it('player wires scoped keys, fade, and mock locks together', () => {
    const src = read('src/components/audio/IELTSAudioPlayer.tsx');
    assert.match(src, /playerKeyAction\(e\.key\)/);
    assert.match(src, /isNativeKeyTarget/);
    assert.match(src, /AUDIO_FADE_MS/);
    assert.match(src, /pause is locked in mock\/CD mode/);
    assert.match(src, /bs-numeric/);
    assert.match(src, /aria-keyshortcuts=/);
  });

  it('waveform stills under reduced motion and only meters real levels', () => {
    const src = read('src/components/audio/AudioPlaybackWaveform.tsx');
    assert.match(src, /prefers-reduced-motion: reduce/);
    assert.match(src, /visibilitychange/);
    assert.match(src, /role="meter"/);
    assert.match(src, /aria-hidden="true"/);
  });

  it('css carries hairline/radius/reading/tab-pill/focus tokens', () => {
    const css = read('src/index.css');
    for (const token of [
      '--bs-hairline:',
      '--bs-radius-panel:',
      '--bs-reading-measure: 68ch',
      '.bs-reading--sepia',
      '.bs-tab-indicator',
      '.bs-numeric',
      'font-variant-numeric: tabular-nums',
      'forced-colors: active',
      'input[type="range"]:focus-visible'
    ]) {
      assert.ok(css.includes(token), `missing ${token}`);
    }
  });

  it('tab pill and skeletons expose the right semantics', () => {
    const pill = read('src/components/ui/SharedTabPill.tsx');
    assert.match(pill, /role="tablist"/);
    assert.match(pill, /layoutId=\{group\}/);
    assert.match(pill, /useReducedMotion/);
    const skeletons = read('src/components/ui/MatchedSkeletons.tsx');
    assert.match(skeletons, /PlayerSkeleton/);
    assert.match(skeletons, /aria-busy="true"/);
  });
});

import {
  authorizedWatchdogMs,
  isStudioLibraryUrl,
  stableDurationSec,
  STUDIO_LIBRARY_START_TIMEOUT_MS
} from '../../utils/audioStartPolicy.ts';
import { LiveTranscript, mergeTurnIntoTimeline } from '../../utils/livePartnerCall.ts';

describe('reaudit 6.8: studio serving false timeout', () => {
  it('studio library start bound covers on-demand generation, not 10s', () => {
    assert.equal(isStudioLibraryUrl('/api/listening-audio/set/1.mp3'), true);
    assert.equal(isStudioLibraryUrl('https://example.com/a.mp3'), false);
    assert.equal(
      authorizedWatchdogMs({ url: '/api/listening-audio/set/1.mp3', loadTimeoutMs: 25000, hasProgressed: false }),
      STUDIO_LIBRARY_START_TIMEOUT_MS
    );
    assert.ok(STUDIO_LIBRARY_START_TIMEOUT_MS >= 60_000);
    // Attached files still fail fast; mid-play stall is a true failure.
    assert.equal(
      authorizedWatchdogMs({ url: 'blob:x', loadTimeoutMs: 25000, hasProgressed: false }), 6000);
    assert.equal(
      authorizedWatchdogMs({ url: '/api/listening-audio/set/1.mp3', loadTimeoutMs: 25000, hasProgressed: true }), 15000);
    // Test hook shrinks bounds.
    assert.equal(
      authorizedWatchdogMs({ url: '/api/listening-audio/set/1.mp3', loadTimeoutMs: 200, hasProgressed: false }), 200);
  });

  it('practice+exam: preparing notice then early labelled fallback (practice)', () => {
    const practice = read('src/components/listening/ListeningPracticeMode.tsx');
    assert.match(practice, /Preparing studio audio\$\{preparingProgress\}/); // honest segment progress (audit 6.6)
    assert.match(practice, /fallback practice voices \(not the studio recording\)/);
    assert.doesNotMatch(practice, /Audio did not start within 10 seconds/);
    const exam = read('src/components/listening/ListeningExamMockMode.tsx');
    assert.match(exam, /Preparing Part/);
    assert.match(exam, /fallback exam voices \(not the studio recording\)/);
    assert.doesNotMatch(exam, /\}, 12000\);/);
    const svc = read('src/services/audioService.ts');
    assert.match(svc, /authorizedWatchdogMs\(/);
  });
});

describe('reaudit 6.8: Play Line duration + layout shift', () => {
  it('stable duration ignores refinement jitter, adopts real changes', () => {
    assert.equal(stableDurationSec(420, 421), 420);
    assert.equal(stableDurationSec(420, 400), 400);
    assert.equal(stableDurationSec(0, 420), 420);
    assert.equal(stableDurationSec(420, Number.NaN), 420);
  });

  it('Play Line preserves section display state', () => {
    const practice = read('src/components/listening/ListeningPracticeMode.tsx');
    assert.match(practice, /preserveDisplayState: true/);
    const svc = read('src/services/audioService.ts');
    assert.match(svc, /preserveDisplayState\?: boolean/);
    assert.match(svc, /displaySnapshot/);
    assert.match(svc, /stableDurationSec\(this\.state\.duration/);
  });
});

describe('reaudit 6.8: partner duplicate reply', () => {
  it('closed turn: next same-role delta opens a new turn', () => {
    const t = new LiveTranscript();
    t.append('partner', 'Lovely to meet you. ');
    t.append('partner', 'What is your name?');
    t.closeTurn();
    t.append('partner', 'Lovely — tell me more.');
    assert.equal(t.turns.length, 2);
    assert.equal(t.turns[0].text, 'Lovely to meet you. What is your name?');
    assert.equal(t.turns[1].text, 'Lovely — tell me more.');
  });

  it('late delta updates its turn in place, never duplicates', () => {
    const timeline: Array<{ kind: string; id?: number; turn?: any }> = [
      { kind: 'turn', turn: { id: 1, role: 'partner', text: 'Lovely' } },
      { kind: 'correction', id: 9 }
    ];
    const merged = mergeTurnIntoTimeline(timeline as any, { id: 1, role: 'partner', text: 'Lovely, great answer.' });
    assert.equal(merged.length, 2);
    assert.equal((merged[0] as any).turn.text, 'Lovely, great answer.');
    const appended = mergeTurnIntoTimeline(merged as any, { id: 2, role: 'you', text: 'Hi' });
    assert.equal(appended.length, 3);
  });

  it('server forwards only the first kickoff', () => {
    const server = read('src/server/ai/geminiSmartServices.ts');
    assert.match(server, /kickoffForwarded/);
    const call = read('src/components/coaches/LivePartnerCall.tsx');
    assert.match(call, /mergeTurnIntoTimeline/);
    assert.match(call, /closeTurn\(\)/);
  });
});
