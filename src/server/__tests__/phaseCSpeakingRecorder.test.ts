import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SpeakingRecorder } from '../../utils/speakingRecorder';
import { audioBlobToEvidence } from '../../utils/speakingAudioEvidence';

/**
 * Synthetic microphone tests only: MediaRecorder/getUserMedia are mocked.
 * Real-microphone behaviour is NOT verified by this suite.
 */

class FakeTrack {
  stopped = false;
  stop() {
    this.stopped = true;
  }
}

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  state: 'inactive' | 'recording' = 'inactive';
  mimeType = 'audio/webm;codecs=opus';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(public stream: { getTracks: () => FakeTrack[] }) {
    FakeMediaRecorder.instances.push(this);
  }
  start() {
    this.state = 'recording';
    // Emit a >2048-byte webm-ish chunk (EBML magic + padding).
    const bytes = Uint8Array.from({ length: 16384 }, (_, i) => (i * 37 + ((i >> 3) * 11)) % 256);
    bytes.set([0x1a, 0x45, 0xdf, 0xa3], 0);
    this.ondataavailable?.({ data: new Blob([bytes], { type: this.mimeType }) });
  }
  stop() {
    this.state = 'inactive';
    queueMicrotask(() => this.onstop?.());
  }
}

function installMocks(granted = true) {
  FakeMediaRecorder.instances = [];
  const tracks = [new FakeTrack()];
  const stream = { getTracks: () => tracks };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: async () => {
          if (!granted) throw new Error('NotAllowedError');
          return stream;
        },
      },
    },
  });
  Object.defineProperty(globalThis, 'MediaRecorder', {
    configurable: true,
    value: FakeMediaRecorder,
  });
  return { tracks };
}

describe('Phase C5 — SpeakingRecorder (synthetic mic)', () => {
  beforeEach(() => installMocks(true));

  it('records a Blob that satisfies the recorded-audio evidence contract', async () => {
    const recorder = new SpeakingRecorder();
    assert.equal(await recorder.start(), true);
    assert.equal(recorder.isRecording, true);
    const blob = await recorder.stop();
    assert.ok(blob && blob.size >= 2048);
    const evidence = await audioBlobToEvidence(blob);
    assert.ok(evidence, 'evidence produced from recorded blob');
    assert.equal(evidence!.mimeType, 'audio/webm');
  });

  it('stop is idempotent and tracks are stopped', async () => {
    const { tracks } = installMocks(true);
    const recorder = new SpeakingRecorder();
    await recorder.start();
    const [a, b] = await Promise.all([recorder.stop(), recorder.stop()]);
    assert.equal(a, b);
    assert.equal(tracks[0].stopped, true);
    assert.equal(await recorder.stop(), a);
  });

  it('permission denied resolves false and produces no blob', async () => {
    installMocks(false);
    const recorder = new SpeakingRecorder();
    assert.equal(await recorder.start(), false);
    assert.equal(await recorder.stop(), null);
  });

  it('discard drops the capture; retake never reuses stale audio', async () => {
    const recorder = new SpeakingRecorder();
    await recorder.start();
    recorder.discard();
    assert.equal(await recorder.stop(), null);
    await recorder.start();
    const blob = await recorder.stop();
    assert.ok(blob && blob.size >= 2048);
  });

  it('stop-then-immediate-restart does not corrupt the first Blob', async () => {
    const recorder = new SpeakingRecorder();
    await recorder.start();
    const firstPromise = recorder.stop();
    await recorder.start();
    const first = await firstPromise;
    assert.ok(first && first.size >= 2048, 'first blob intact');
    const second = await recorder.stop();
    assert.ok(second && second.size >= 2048, 'second blob intact');
    assert.notEqual(first, second);
  });
});
