export interface DialogueTurn {
  index: number;
  speaker: string;
  text: string;
}

/**
 * Splits a multi-turn listening script ("Receptionist: ...\nStudent: ...") into discrete speaker turns.
 * Falls back gracefully to sentence chunks for monologues without explicit speaker labels.
 */
export function parseDialogueTurns(script: string): DialogueTurn[] {
  const raw = String(script ?? '').trim();
  if (!raw) return [];

  const lines = raw
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const turns: DialogueTurn[] = [];
  for (const line of lines) {
    const match = line.match(/^([A-Za-z][A-Za-z0-9\s.'()-]{0,28}):\s+(.+)$/);
    if (match) {
      turns.push({
        index: turns.length,
        speaker: match[1].trim(),
        text: match[2].trim(),
      });
    } else if (turns.length > 0 && lines.length > 1) {
      turns[turns.length - 1].text = `${turns[turns.length - 1].text} ${line}`;
    } else {
      turns.push({
        index: turns.length,
        speaker: 'Narrator',
        text: line,
      });
    }
  }

  return turns;
}

/**
 * Assigns contrasting pitch/rate/voice/gender profiles to each unique speaker so dialogues feel distinct.
 */
export function getSpeakerProfile(
  speaker: string,
  allSpeakers: string[]
): { pitch: number; rateDelta: number; voiceOffset: number; gender: 'female' | 'male' } {
  const idx = Math.max(0, allSpeakers.indexOf(speaker));
  const lower = speaker.toLowerCase();

  if (idx === 0) {
    const isLikelyMale =
      lower.includes('lecturer') || lower.includes('tutor') || lower.includes('host');
    return {
      pitch: isLikelyMale ? 0.94 : 1.04,
      rateDelta: 0,
      voiceOffset: 0,
      gender: isLikelyMale ? 'male' : 'female',
    };
  }
  if (idx === 1) {
    return { pitch: 0.88, rateDelta: 0.03, voiceOffset: 1, gender: 'male' };
  }
  return { pitch: 1.12, rateDelta: -0.02, voiceOffset: idx, gender: idx % 2 === 0 ? 'female' : 'male' };
}

function mapAccentToServerCode(accent: 'en-GB' | 'en-AU' | 'en-CA'): string {
  if (accent === 'en-AU') return 'australian';
  if (accent === 'en-CA') return 'canadian';
  return 'british';
}

export class MultiSpeakerAudioPlayer {
  private cancelled = false;
  private pauseTimer: number | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private fetchAbort: AbortController | null = null;
  private studioCache = new Map<string, string>(); // cacheKey -> blob object URL

  public stop(): void {
    this.cancelled = true;
    if (this.fetchAbort) {
      this.fetchAbort.abort();
      this.fetchAbort = null;
    }
    if (this.pauseTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.pauseTimer);
      this.pauseTimer = null;
    }
    if (this.audioEl) {
      try {
        this.audioEl.pause();
        this.audioEl.currentTime = 0;
      } catch {}
      this.audioEl = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  }

  public setPlaybackRate(rate: number): void {
    if (this.audioEl) {
      try {
        this.audioEl.playbackRate = Math.max(0.65, Math.min(1.5, rate));
      } catch {}
    }
  }

  public dispose(): void {
    this.stop();
    if (typeof URL !== 'undefined') {
      this.studioCache.forEach((blobUrl) => {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {}
      });
    }
    this.studioCache.clear();
  }

  public play(params: {
    turns: DialogueTurn[];
    cacheKey?: string;
    startIndex?: number;
    accent?: 'en-GB' | 'en-AU' | 'en-CA';
    baseRate?: number;
    onTurnStart?: (turnIndex: number, turn: DialogueTurn) => void;
    onProviderChange?: (provider: 'studio' | 'browser' | 'loading') => void;
    onComplete?: () => void;
  }): void {
    this.stop();
    const { turns, accent = 'en-GB', baseRate = 0.95 } = params;
    const startIdx = Math.max(0, Math.min(params.startIndex ?? 0, turns.length - 1));
    if (turns.length === 0) {
      params.onComplete?.();
      return;
    }

    this.cancelled = false;
    const sliceTurns = turns.slice(startIdx);

    // Use Studio-mastered multi-speaker MP3 when playing from a browser with Audio + fetch
    if (typeof window !== 'undefined' && typeof fetch === 'function' && typeof Audio !== 'undefined') {
      void this.tryPlayStudioMp3({
        allTurns: turns,
        sliceTurns,
        startIdx,
        cacheKey: params.cacheKey || `${accent}_${startIdx}_${sliceTurns.map((t) => t.text.slice(0, 20)).join('|')}`,
        accent,
        baseRate,
        onTurnStart: params.onTurnStart,
        onProviderChange: params.onProviderChange,
        onComplete: params.onComplete,
      });
      return;
    }

    this.playBrowserFallback(turns, startIdx, accent, baseRate, params.onTurnStart, params.onProviderChange, params.onComplete);
  }

  private async tryPlayStudioMp3(opts: {
    allTurns: DialogueTurn[];
    sliceTurns: DialogueTurn[];
    startIdx: number;
    cacheKey: string;
    accent: 'en-GB' | 'en-AU' | 'en-CA';
    baseRate: number;
    onTurnStart?: (turnIndex: number, turn: DialogueTurn) => void;
    onProviderChange?: (provider: 'studio' | 'browser' | 'loading') => void;
    onComplete?: () => void;
  }): Promise<void> {
    const speakers = Array.from(new Set(opts.allTurns.map((t) => t.speaker)));
    let blobUrl = this.studioCache.get(opts.cacheKey) || null;

    if (!blobUrl) {
      opts.onProviderChange?.('loading');
      opts.onTurnStart?.(opts.startIdx, opts.allTurns[opts.startIdx]);
      const controller = new AbortController();
      this.fetchAbort = controller;
      try {
        const payload = {
          testId: opts.cacheKey.slice(0, 80),
          dialogue: opts.sliceTurns.map((t, idx) => {
            const prof = getSpeakerProfile(t.speaker, speakers);
            return {
              speaker: t.speaker,
              text: t.text,
              gender: prof.gender,
              accent: mapAccentToServerCode(opts.accent),
              pauseAfterMs: idx + 1 < opts.sliceTurns.length ? 480 : 120,
            };
          }),
        };

        const res = await fetch('/api/tts/dialogue', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        if (!res.ok || this.cancelled) {
          if (!this.cancelled) {
            this.playBrowserFallback(
              opts.allTurns,
              opts.startIdx,
              opts.accent,
              opts.baseRate,
              opts.onTurnStart,
              opts.onProviderChange,
              opts.onComplete
            );
          }
          return;
        }
        const blob = await res.blob();
        if (this.cancelled || blob.size < 256) {
          if (!this.cancelled) {
            this.playBrowserFallback(
              opts.allTurns,
              opts.startIdx,
              opts.accent,
              opts.baseRate,
              opts.onTurnStart,
              opts.onProviderChange,
              opts.onComplete
            );
          }
          return;
        }
        blobUrl = URL.createObjectURL(blob);
        this.studioCache.set(opts.cacheKey, blobUrl);
      } catch {
        if (!this.cancelled) {
          this.playBrowserFallback(
            opts.allTurns,
            opts.startIdx,
            opts.accent,
            opts.baseRate,
            opts.onTurnStart,
            opts.onProviderChange,
            opts.onComplete
          );
        }
        return;
      } finally {
        if (this.fetchAbort === controller) this.fetchAbort = null;
      }
    }

    if (this.cancelled || !blobUrl) return;

    const audio = new Audio(blobUrl);
    audio.playbackRate = Math.max(0.65, Math.min(1.5, opts.baseRate));
    this.audioEl = audio;
    opts.onProviderChange?.('studio');

    // Approximate active speaker turn progression proportional to text length during studio MP3 playback
    const charCounts = opts.sliceTurns.map((t) => Math.max(12, t.text.length));
    const totalChars = charCounts.reduce((a, b) => a + b, 0);
    let lastNotified = -1;

    audio.ontimeupdate = () => {
      if (this.cancelled || !audio.duration || !Number.isFinite(audio.duration)) return;
      const ratio = Math.min(0.999, Math.max(0, audio.currentTime / audio.duration));
      let acc = 0;
      for (let i = 0; i < charCounts.length; i++) {
        acc += charCounts[i] / totalChars;
        if (ratio <= acc) {
          const globalIdx = opts.startIdx + i;
          if (globalIdx !== lastNotified) {
            lastNotified = globalIdx;
            opts.onTurnStart?.(globalIdx, opts.allTurns[globalIdx]);
          }
          break;
        }
      }
    };

    audio.onended = () => {
      if (this.audioEl === audio) this.audioEl = null;
      if (!this.cancelled) opts.onComplete?.();
    };
    audio.onerror = () => {
      if (this.audioEl === audio) this.audioEl = null;
      if (!this.cancelled) {
        this.playBrowserFallback(
          opts.allTurns,
          opts.startIdx,
          opts.accent,
          opts.baseRate,
          opts.onTurnStart,
          opts.onProviderChange,
          opts.onComplete
        );
      }
    };

    opts.onTurnStart?.(opts.startIdx, opts.allTurns[opts.startIdx]);
    try {
      await audio.play();
    } catch {
      if (this.audioEl === audio) this.audioEl = null;
      if (!this.cancelled) {
        this.playBrowserFallback(
          opts.allTurns,
          opts.startIdx,
          opts.accent,
          opts.baseRate,
          opts.onTurnStart,
          opts.onProviderChange,
          opts.onComplete
        );
      }
    }
  }

  private playBrowserFallback(
    turns: DialogueTurn[],
    startIdx: number,
    accent: 'en-GB' | 'en-AU' | 'en-CA',
    baseRate: number,
    onTurnStart?: (turnIndex: number, turn: DialogueTurn) => void,
    onProviderChange?: (provider: 'studio' | 'browser' | 'loading') => void,
    onComplete?: () => void
  ): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onComplete?.();
      return;
    }

    onProviderChange?.('browser');
    const speakers = Array.from(new Set(turns.map((t) => t.speaker)));
    const allVoices = window.speechSynthesis.getVoices() || [];
    const exactLangVoices = allVoices.filter(
      (v) => v.lang.toLowerCase() === accent.toLowerCase()
    );
    const englishVoices = allVoices.filter((v) => v.lang.toLowerCase().startsWith('en'));
    const candidateVoices = exactLangVoices.length > 0 ? exactLangVoices : englishVoices;

    const speakStep = (idx: number) => {
      if (this.cancelled || idx >= turns.length) {
        if (!this.cancelled) onComplete?.();
        return;
      }

      const turn = turns[idx];
      const profile = getSpeakerProfile(turn.speaker, speakers);
      onTurnStart?.(idx, turn);

      try {
        const utter = new SpeechSynthesisUtterance(turn.text);
        utter.lang = accent;
        utter.rate = Math.max(0.65, Math.min(1.4, baseRate + profile.rateDelta));
        utter.pitch = profile.pitch;

        if (candidateVoices.length > 0) {
          utter.voice = candidateVoices[profile.voiceOffset % candidateVoices.length];
        }

        utter.onend = () => {
          if (this.cancelled) return;
          if (idx + 1 >= turns.length) {
            onComplete?.();
            return;
          }
          const pauseMs = Math.round(360 / Math.max(0.75, baseRate));
          this.pauseTimer = window.setTimeout(() => {
            this.pauseTimer = null;
            speakStep(idx + 1);
          }, pauseMs);
        };

        utter.onerror = () => {
          if (!this.cancelled) onComplete?.();
        };

        window.speechSynthesis.speak(utter);
      } catch {
        if (!this.cancelled) onComplete?.();
      }
    };

    speakStep(startIdx);
  }
}
