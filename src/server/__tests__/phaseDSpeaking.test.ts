import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  SpeakingRecorder,
  assessRecordedAudioBlob,
  mapSpeakingMicError,
  mapSpeechRecognitionError,
  pickSpeakingRecorderMimeType,
  SPEAKING_RECORDER_MIME_CANDIDATES
} from '../../utils/speakingRecorder';
import {
  audioBlobToEvidence,
  validateRecordedAudioEvidence,
  MIN_RECORDED_AUDIO_BYTES,
  MAX_RECORDED_AUDIO_BYTES
} from '../../utils/speakingAudioEvidence';

/**
 * Phase D — Speaking mic-path hardening.
 * Synthetic microphone only: MediaRecorder/getUserMedia are mocked.
 * Real-microphone behaviour is NOT verified by this suite.
 */

const root = join(process.cwd());
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

describe('Phase D — mime fallback chain (pure)', () => {
  it('prefers WebM/Opus when supported (Chrome/Edge)', () => {
    assert.equal(
      pickSpeakingRecorderMimeType(() => true),
      'audio/webm;codecs=opus'
    );
  });

  it('falls to MP4/AAC on Safari/iOS (no WebM recorder)', () => {
    assert.equal(
      pickSpeakingRecorderMimeType((m) => m === 'audio/mp4'),
      'audio/mp4'
    );
  });

  it('falls to Ogg/Opus on Firefox-style support', () => {
    assert.equal(
      pickSpeakingRecorderMimeType((m) => m.startsWith('audio/ogg')),
      'audio/ogg;codecs=opus'
    );
  });

  it('returns undefined (browser default) when nothing matches', () => {
    assert.equal(pickSpeakingRecorderMimeType(() => false), undefined);
  });

  it('survives a throwing isTypeSupported', () => {
    assert.equal(
      pickSpeakingRecorderMimeType((m) => {
        if (m.includes('webm')) throw new Error('unknown type');
        return m === 'audio/mp4';
      }),
      'audio/mp4'
    );
  });

  it('only offers containers the evidence validator recognises', () => {
    for (const candidate of SPEAKING_RECORDER_MIME_CANDIDATES) {
      const base = candidate.split(';')[0];
      assert.ok(
        ['audio/webm', 'audio/mp4', 'audio/ogg'].includes(base),
        `${candidate} must be evidence-compatible`
      );
    }
  });
});

describe('Phase D — microphone error mapping (pure)', () => {
  const named = (name: string) => Object.assign(new Error(name), { name });

  it('distinguishes denied / no-device / busy with distinct remedies', () => {
    const denied = mapSpeakingMicError(named('NotAllowedError'));
    const noDevice = mapSpeakingMicError(named('NotFoundError'));
    const busy = mapSpeakingMicError(named('NotReadableError'));
    assert.equal(denied.kind, 'permission-denied');
    assert.equal(noDevice.kind, 'no-device');
    assert.equal(busy.kind, 'device-busy');
    assert.match(denied.message, /permission was denied/i);
    assert.match(noDevice.message, /No microphone was detected/i);
    assert.match(busy.message, /busy/i);
    // No raw DOMException names leak to students.
    for (const e of [denied, noDevice, busy]) {
      assert.doesNotMatch(e.message, /NotAllowedError|NotFoundError|NotReadableError/);
    }
  });

  it('maps legacy and constraint names', () => {
    assert.equal(mapSpeakingMicError(named('PermissionDeniedError')).kind, 'permission-denied');
    assert.equal(mapSpeakingMicError(named('DevicesNotFoundError')).kind, 'no-device');
    assert.equal(mapSpeakingMicError(named('OverconstrainedError')).kind, 'no-device');
    assert.equal(mapSpeakingMicError(named('TrackStartError')).kind, 'device-busy');
    assert.equal(mapSpeakingMicError(named('AbortError')).kind, 'device-busy');
  });

  it('insecure context wins over the raw error', () => {
    assert.equal(
      mapSpeakingMicError(named('NotAllowedError'), { secureContext: false }).kind,
      'insecure-context'
    );
  });

  it('unknown failures still produce a clear message', () => {
    const e = mapSpeakingMicError(new Error('???'));
    assert.equal(e.kind, 'unknown');
    assert.ok(e.message.length > 20);
    assert.equal(mapSpeakingMicError(null).kind, 'unknown');
    assert.equal(mapSpeakingMicError(undefined).kind, 'unknown');
  });
});

describe('Phase D — speech-recognition error mapping (pure)', () => {
  it('benign pause/abort stay silent', () => {
    assert.equal(mapSpeechRecognitionError('no-speech').message, null);
    assert.equal(
      mapSpeechRecognitionError('aborted', { manuallyStopped: true }).message,
      null
    );
  });

  it('denied and no-device are fatal (no restart loop) with clear copy', () => {
    for (const code of ['not-allowed', 'service-not-allowed', 'audio-capture']) {
      const info = mapSpeechRecognitionError(code);
      assert.equal(info.fatal, true, code);
      assert.ok(info.message && info.message.length > 20, code);
      assert.doesNotMatch(info.message!, new RegExp(code));
    }
  });

  it('network errors are recoverable and explained', () => {
    const info = mapSpeechRecognitionError('network');
    assert.equal(info.fatal, false);
    assert.match(info.message!, /network/i);
  });
});

describe('Phase D — empty/too-short rejection (pure)', () => {
  it('rejects null and empty blobs', () => {
    assert.equal(assessRecordedAudioBlob(null).reason, 'empty');
    assert.equal(assessRecordedAudioBlob(undefined).usable, false);
    assert.equal(assessRecordedAudioBlob(new Blob([])).reason, 'empty');
  });

  it('rejects blobs below the evidence minimum', () => {
    const small = new Blob([new Uint8Array(MIN_RECORDED_AUDIO_BYTES - 1)]);
    const result = assessRecordedAudioBlob(small);
    assert.equal(result.usable, false);
    assert.equal(result.reason, 'too-short');
    assert.match(result.message, /too short/i);
  });

  it('accepts blobs at the evidence minimum', () => {
    const ok = new Blob([new Uint8Array(MIN_RECORDED_AUDIO_BYTES)]);
    assert.equal(assessRecordedAudioBlob(ok).usable, true);
  });

  it('evidence helper rejects oversize and never invents a mime', async () => {
    const oversize = new Blob([new Uint8Array(MAX_RECORDED_AUDIO_BYTES + 1)]);
    assert.equal(await audioBlobToEvidence(oversize), null);

    const mp4 = Uint8Array.from({ length: 16384 }, (_, i) => (i * 37 + ((i >> 3) * 11)) % 256);
    mp4.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70], 0); // ftyp
    const unlabelled = await audioBlobToEvidence(new Blob([mp4]));
    assert.ok(unlabelled);
    assert.equal(unlabelled!.mimeType, '', 'must not claim WebM for MP4 bytes');
    const validated = validateRecordedAudioEvidence(unlabelled!);
    assert.equal(validated.valid, true);
    assert.equal(validated.mimeType, 'audio/mp4');
  });
});

/* ---- Synthetic recorder behaviour ---- */

class FakeTrack {
  stopped = false;
  stop() {
    this.stopped = true;
  }
}

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  static supported: (m: string) => boolean = () => true;
  state: 'inactive' | 'recording' = 'inactive';
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(
    public stream: { getTracks: () => FakeTrack[] },
    opts?: { mimeType?: string }
  ) {
    this.mimeType = opts?.mimeType || 'audio/mp4';
    FakeMediaRecorder.instances.push(this);
  }
  static isTypeSupported(m: string) {
    return FakeMediaRecorder.supported(m);
  }
  start() {
    this.state = 'recording';
    const bytes = Uint8Array.from({ length: 16384 }, (_, i) => (i * 37 + ((i >> 3) * 11)) % 256);
    if (this.mimeType.includes('mp4')) {
      bytes.set([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70], 0);
    } else {
      bytes.set([0x1a, 0x45, 0xdf, 0xa3], 0);
    }
    this.ondataavailable?.({ data: new Blob([bytes], { type: this.mimeType }) });
  }
  stop() {
    this.state = 'inactive';
    queueMicrotask(() => this.onstop?.());
  }
}

function installMocks(
  getUserMedia: () => Promise<{ getTracks: () => FakeTrack[] }>
) {
  FakeMediaRecorder.instances = [];
  FakeMediaRecorder.supported = () => true;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia } }
  });
  Object.defineProperty(globalThis, 'MediaRecorder', {
    configurable: true,
    value: FakeMediaRecorder
  });
}

const grantedStream = () => {
  const tracks = [new FakeTrack()];
  return { tracks, stream: { getTracks: () => tracks } };
};

describe('Phase D — SpeakingRecorder failure states (synthetic mic)', () => {
  beforeEach(() => {
    const { stream } = grantedStream();
    installMocks(async () => stream);
  });

  it('denied permission: start false, lastError names the remedy', async () => {
    installMocks(async () => {
      throw Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    });
    const recorder = new SpeakingRecorder();
    assert.equal(await recorder.start(), false);
    assert.equal(recorder.lastError?.kind, 'permission-denied');
    assert.equal(await recorder.stop(), null);
  });

  it('no device and busy device map distinctly', async () => {
    installMocks(async () => {
      throw Object.assign(new Error('none'), { name: 'NotFoundError' });
    });
    const a = new SpeakingRecorder();
    assert.equal(await a.start(), false);
    assert.equal(a.lastError?.kind, 'no-device');

    installMocks(async () => {
      throw Object.assign(new Error('busy'), { name: 'NotReadableError' });
    });
    const b = new SpeakingRecorder();
    assert.equal(await b.start(), false);
    assert.equal(b.lastError?.kind, 'device-busy');
  });

  it('Safari path: MP4 mime picked and blob honestly labelled', async () => {
    const { stream } = grantedStream();
    installMocks(async () => stream);
    FakeMediaRecorder.supported = (m) => m === 'audio/mp4';
    const recorder = new SpeakingRecorder();
    assert.equal(await recorder.start(), true);
    const blob = await recorder.stop();
    assert.ok(blob);
    assert.equal(blob!.type, 'audio/mp4');
    const evidence = await audioBlobToEvidence(blob);
    assert.equal(evidence?.mimeType, 'audio/mp4');
    assert.equal(validateRecordedAudioEvidence(evidence!).valid, true);
  });

  it('discard during the permission prompt releases the granted stream', async () => {
    const { tracks, stream } = grantedStream();
    let grant!: (s: typeof stream) => void;
    installMocks(
      () =>
        new Promise((resolve) => {
          grant = resolve;
        })
    );
    const recorder = new SpeakingRecorder();
    const starting = recorder.start();
    recorder.discard();
    grant(stream);
    assert.equal(await starting, false);
    assert.equal(recorder.isRecording, false);
    assert.equal(tracks[0].stopped, true, 'granted-after-exit mic must be released');
  });

  it('stop during the permission prompt cancels the start', async () => {
    const { tracks, stream } = grantedStream();
    let grant!: (s: typeof stream) => void;
    installMocks(
      () =>
        new Promise((resolve) => {
          grant = resolve;
        })
    );
    const recorder = new SpeakingRecorder();
    const starting = recorder.start();
    assert.equal(await recorder.stop(), null);
    grant(stream);
    assert.equal(await starting, false);
    assert.equal(recorder.isRecording, false);
    assert.equal(tracks[0].stopped, true);
  });

  it('recorder error: partial audio is never presented as evidence', async () => {
    const { stream } = grantedStream();
    installMocks(async () => stream);
    const recorder = new SpeakingRecorder();
    assert.equal(await recorder.start(), true);
    FakeMediaRecorder.instances[0].onerror?.();
    assert.equal(await recorder.stop(), null);
    assert.equal(recorder.lastError?.kind, 'recorder-error');
  });

  it('concurrent starts share one capture', async () => {
    const { stream } = grantedStream();
    installMocks(async () => stream);
    const recorder = new SpeakingRecorder();
    const [a, b] = await Promise.all([recorder.start(), recorder.start()]);
    assert.equal(a, true);
    assert.equal(b, true);
    assert.equal(FakeMediaRecorder.instances.length, 1);
    await recorder.stop();
  });
});

describe('Phase D — wiring contracts (source)', () => {
  const bespokeSurfaces = [
    'src/components/speaking/SpeakingPracticeMode.tsx',
    'src/components/speaking/SpeakingExamMockMode.tsx',
    'src/components/cdielts/CDIELTSSpeakingSuite.tsx',
    'src/components/speaking/PronunciationDrillStudio.tsx',
    'src/components/speaking/ShadowingPractice.tsx',
    'src/services/SpeechRecognitionService.ts'
  ];

  it('every bespoke recorder uses the shared mime chain + error mapping', () => {
    for (const file of bespokeSurfaces) {
      const src = read(file);
      assert.match(src, /createSpeakingMediaRecorder/, file);
      assert.match(src, /mapSpeakingMicError/, file);
      assert.doesNotMatch(src, /new MediaRecorder\(/, `${file} bypasses mime chain`);
      assert.doesNotMatch(
        src,
        /\|\| 'audio\/webm'/,
        `${file} hardcodes WebM container`
      );
    }
  });

  it('CD suite awaits recorder stop before reading evidence', () => {
    const src = read('src/components/cdielts/CDIELTSSpeakingSuite.tsx');
    assert.match(src, /await handleStopRecording\(\)/);
    assert.match(src, /audioBlobToEvidence\(lockedTurnBlobsRef\.current\['part2_speak-0'\]/);
    assert.match(src, /validateSpeakingTurnEvidence\(part2Turn\)\.matched/);
  });

  it('CD suite has no typed-transcript edit path in strict exam', () => {
    // Wave 1 strict-exam fix: stronger than "typed edits are unscored" —
    // the live transcript is never rendered/editable mid-exam, so typed
    // text cannot reach scoring at all. Recorded-audio evidence flow
    // is unchanged.
    const src = read('src/components/cdielts/CDIELTSSpeakingSuite.tsx');
    assert.doesNotMatch(src, /handleManualTranscriptEdit/);
    assert.doesNotMatch(src, /value=\{spokenTranscript\}/);
    assert.match(src, /No Live Transcript in CD Exam Mock/);
    assert.doesNotMatch(src, /manual fallback/);
    assert.doesNotMatch(src, /type your (spoken )?response below/);
  });

  it('recognition service: no stale evidence, no fatal restart loop', () => {
    const src = read('src/services/SpeechRecognitionService.ts');
    assert.match(src, /fatalRecognitionError/);
    assert.match(src, /RecognitionRestartGuard/); // bounded restart with backoff, no unbounded loop
    assert.match(src, /sessionGeneration/);
    // Stale-blob reset happens at session start, before permission resolves.
    assert.match(src, /No stale evidence may survive into this session/);
    assert.doesNotMatch(src, /type answers in Practice Mode/);
  });

  it('VoiceExaminer does not prompt for mic on mount', () => {
    const src = read('src/components/VoiceExaminer.tsx');
    assert.match(src, /permissions[\s\S]{0,40}\.query\(\{ name: 'microphone' \}\)/);
    assert.match(src, /lastError/);
  });

  it('mode separation copy stays intact on mic-error paths', () => {
    const exam = read('src/components/speaking/SpeakingExamMockMode.tsx');
    assert.match(exam, /typed answers are not permitted as speech in Exam Simulation/i);
    const practice = read('src/components/speaking/SpeakingPracticeMode.tsx');
    assert.match(practice, /typed notes stay unscored/i);
  });

  it('no vendor/internal labels on speaking video surface', () => {
    const src = read('src/components/speaking/DIDStreamingExaminerVideo.tsx');
    assert.doesNotMatch(src, /'Enable D-ID'|Connecting D-ID|Switch to Cute Chubby/);
  });
});
