/**
 * Real-time PCM16 audio capture (16 kHz mono input) & gapless playback (24 kHz output)
 * for Gemini Live API (gemini-4-live & gemini-4-live-translate).
 */

function downsampleFloat32(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return samples;
  if (fromRate < toRate) {
    // Upsample (e.g. 8kHz Bluetooth mic): never mislabel the rate.
    const targetLen = Math.max(1, Math.floor((samples.length * toRate) / fromRate));
    const out = new Float32Array(targetLen);
    for (let i = 0; i < targetLen; i++) {
      const pos = (i * fromRate) / toRate;
      const lo = Math.floor(pos);
      const hi = Math.min(samples.length - 1, lo + 1);
      const frac = pos - lo;
      out[i] = samples[lo] * (1 - frac) + samples[hi] * frac;
    }
    return out;
  }
  const ratio = fromRate / toRate;
  const targetLen = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(targetLen);
  for (let i = 0; i < targetLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += samples[j];
      count++;
    }
    out[i] = count > 0 ? sum / count : samples[Math.min(start, samples.length - 1)];
  }
  return out;
}

export function float32ToPcm16Base64(floatSamples: Float32Array, sourceRate = 16000): string {
  const mono16k = downsampleFloat32(floatSamples, sourceRate, 16000);
  const buffer = new ArrayBuffer(mono16k.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < mono16k.length; i++) {
    const raw = Number.isFinite(mono16k[i]) ? mono16k[i] : 0;
    const clamped = Math.max(-1, Math.min(1, raw));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export function isValidPcmBase64(base64: unknown, maxChars = 96_000): boolean {
  return (
    typeof base64 === 'string' &&
    base64.length > 0 &&
    base64.length <= maxChars &&
    base64.length % 4 !== 1 &&
    BASE64_RE.test(base64)
  );
}

export function base64ToPcmFloat32(base64: string): Float32Array {
  if (!isValidPcmBase64(base64, 4_000_000)) return new Float32Array(0);
  let binary: string;
  try {
    binary = atob(base64);
  } catch {
    return new Float32Array(0);
  }
  const byteLen = binary.length - (binary.length % 2);
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = new Float32Array(byteLen / 2);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return samples;
}

/** Mobile Safari/WebViews reject forced AudioContext sample rates.
 *  Try the requested rate, fall back to the native rate — callers
 *  already resample from ctx.sampleRate / declare buffer rates. */
export function createAudioContextWithFallback(
  AudioCtx: typeof AudioContext, sampleRate: number,
): AudioContext {
  try { return new AudioCtx({ sampleRate }); }
  catch { return new AudioCtx(); }
}

export interface MicPcmController {
  stop: () => Promise<void>;
}

export async function startMicPcmCapture(options: {
  onChunkBase64: (base64: string) => void;
  onLevel?: (rms: number) => void;
  onError?: (message: string) => void;
}): Promise<MicPcmController> {
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API is not available in this browser.');
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone access requires a secure browser context.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      sampleRate: 16000,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  let ctx: AudioContext;
  try {
    ctx = createAudioContextWithFallback(AudioCtx, 16000);
  } catch {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('Web Audio API could not start in this browser.');
  }
  if (ctx.state === 'suspended') {
    // iOS Safari: resume inside the user-gesture call chain.
    await ctx.resume().catch(() => {});
  }
  if (ctx.state !== 'running') {
    stream.getTracks().forEach((t) => t.stop());
    await ctx.close().catch(() => {});
    throw new Error('Microphone audio context is suspended. Tap Start again to allow audio.');
  }

  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  // Route through a silent gain node so ScriptProcessor stays active without mic sidetone feedback
  const silentSink = ctx.createGain();
  silentSink.gain.value = 0;

  let stopped = false;
  stream.getAudioTracks().forEach((track) => {
    track.addEventListener?.('ended', () => {
      if (!stopped) options.onError?.('Microphone disconnected. Start the live session again.');
    });
  });

  processor.onaudioprocess = (event: AudioProcessingEvent) => {
    if (stopped) return;
    const channelData = event.inputBuffer.getChannelData(0);
    if (options.onLevel) {
      let sumSq = 0;
      for (let i = 0; i < channelData.length; i++) {
        sumSq += channelData[i] * channelData[i];
      }
      const rms = Math.min(1, Math.sqrt(sumSq / channelData.length) * 4.5);
      options.onLevel(rms);
    }
    const base64 = float32ToPcm16Base64(channelData, ctx.sampleRate);
    options.onChunkBase64(base64);
  };

  source.connect(processor);
  processor.connect(silentSink);
  silentSink.connect(ctx.destination);

  return {
    stop: async () => {
      if (stopped) return;
      stopped = true;
      processor.onaudioprocess = null;
      try {
        processor.disconnect();
        source.disconnect();
        silentSink.disconnect();
      } catch {}
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      try {
        if (ctx.state !== 'closed') {
          await ctx.close();
        }
      } catch {}
    },
  };
}

export interface GaplessPcmPlayer {
  /** Create + resume the AudioContext inside the tap handler so the first
   *  partner audio is not swallowed by autoplay policy. */
  prime: () => void;
  enqueueBase64: (base64: string) => void;
  interrupt: () => void;
  dispose: () => Promise<void>;
}

export function createGaplessPcmPlayer(options?: {
  onPlaybackChange?: (playing: boolean) => void;
}): GaplessPcmPlayer {
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  let ctx: AudioContext | null = null;
  let nextStartTime = 0;
  const activeSources = new Set<AudioBufferSourceNode>();

  const ensureContext = () => {
    if (!ctx || ctx.state === 'closed') {
      ctx = createAudioContextWithFallback(AudioCtx, 24000);
      nextStartTime = 0;
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return ctx;
  };

  const notify = () => {
    options?.onPlaybackChange?.(activeSources.size > 0);
  };

  return {
    prime: () => {
      try {
        const audioCtx = ensureContext();
        // Silent 1-frame buffer: fully unlocks output on iOS/Android Chrome.
        const buf = audioCtx.createBuffer(1, 1, 24000);
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        src.connect(audioCtx.destination);
        src.start();
      } catch {}
    },
    enqueueBase64: (base64: string) => {
      if (!base64) return;
      const samples = base64ToPcmFloat32(base64);
      if (samples.length === 0) return;
      // Backpressure: if playback is already >12s behind realtime the
      // stream is unrecoverable lag — drop stale audio, keep live edge.
      if (ctx && nextStartTime - ctx.currentTime > 12) return;

      const audioCtx = ensureContext();
      const buffer = audioCtx.createBuffer(1, samples.length, 24000);
      buffer.copyToChannel(samples, 0);

      const source = audioCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(audioCtx.destination);

      const now = audioCtx.currentTime;
      // 60ms idle cushion absorbs mobile jitter on the first chunk;
      // contiguous chunks stay gapless via nextStartTime.
      const startAt = Math.max(now + (nextStartTime > now ? 0.015 : 0.06), nextStartTime);
      nextStartTime = startAt + buffer.duration;

      activeSources.add(source);
      notify();

      source.onended = () => {
        activeSources.delete(source);
        if (activeSources.size === 0) {
          nextStartTime = 0;
        }
        notify();
      };

      source.start(startAt);
    },
    interrupt: () => {
      activeSources.forEach((src) => {
        try {
          src.onended = null;
          src.stop();
        } catch {}
      });
      activeSources.clear();
      nextStartTime = 0;
      notify();
    },
    dispose: async () => {
      activeSources.forEach((src) => {
        try {
          src.onended = null;
          src.stop();
        } catch {}
      });
      activeSources.clear();
      nextStartTime = 0;
      notify();
      if (ctx && ctx.state !== 'closed') {
        try {
          await ctx.close();
        } catch {}
      }
      ctx = null;
    },
  };
}
