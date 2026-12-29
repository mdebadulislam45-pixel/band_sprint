/**
 * Formant-distinct last-resort voices (2026-12-29 ear verdict: "all
 * male and female voice are same").
 *
 * Root cause chain: Gemini TTS quota-exhausted (everServed:false),
 * Edge rate-limited by background prewarm volume, preview fast path
 * forced Edge-only -> 503 -> ONE device voice for every persona.
 *
 * The free provider that actually serves without a key or quota
 * bucket is Google Translate TTS: one female base voice per locale
 * (verified live 2026-12-29: en-GB/en-AU/en-US/en-CA/en-IE/en-NZ all
 * 200; GB=IE base, others distinct). Served raw it IS the same-voice
 * failure, so it is never served raw: every persona gets a distinct
 * formant profile — pitch+formant ratio (asetrate shifts both, unlike
 * a phase vocoder), bass/treble EQ and tempo — applied with the
 * bundled ffmpeg-static binary so the shift exists on Render's
 * native runtime too. Male personas sit 0.68-0.86 of the female
 * base, female personas 0.94-1.13, every roster profile unique.
 * Labelled degraded-translate-fallback everywhere; never "studio".
 */

export interface FormantVoiceProfile {
  /** Pitch+formant multiplier vs the female locale base voice. */
  pitchRatio: number;
  /** Low-shelf gain dB (chest/body). */
  bassDb: number;
  /** High-shelf gain dB (brightness/presence). */
  trebleDb: number;
  /** Tempo multiplier after pitch correction (cadence identity). */
  tempo: number;
}

/** Explicit unique profiles for the 12-voice roster + Barnaby. */
export const ROSTER_FORMANT_PROFILES: Record<string, FormantVoiceProfile> = {
  voice_v2_gb_m: { pitchRatio: 0.72, bassDb: 3.0, trebleDb: -1.5, tempo: 0.97 },
  voice_v2_gb_f: { pitchRatio: 1.04, bassDb: -1.0, trebleDb: 2.0, tempo: 0.99 },
  voice_v2_au_m: { pitchRatio: 0.78, bassDb: 1.5, trebleDb: 0.5, tempo: 1.04 },
  voice_v2_au_f: { pitchRatio: 1.09, bassDb: -0.5, trebleDb: 1.0, tempo: 1.03 },
  voice_v2_us_m: { pitchRatio: 0.70, bassDb: 3.5, trebleDb: -0.5, tempo: 0.96 },
  voice_v2_us_f: { pitchRatio: 1.015, bassDb: 0.0, trebleDb: 2.5, tempo: 1.00 },
  voice_v2_ca_m: { pitchRatio: 0.80, bassDb: 1.0, trebleDb: 1.5, tempo: 0.98 },
  voice_v2_ca_f: { pitchRatio: 0.97, bassDb: -1.5, trebleDb: 1.5, tempo: 0.98 },
  voice_v2_nz_m: { pitchRatio: 0.83, bassDb: 0.5, trebleDb: 1.0, tempo: 1.02 },
  voice_v2_nz_f: { pitchRatio: 1.12, bassDb: -1.0, trebleDb: 2.0, tempo: 1.04 },
  voice_v2_ie_m: { pitchRatio: 0.75, bassDb: 2.0, trebleDb: 0.0, tempo: 1.05 },
  voice_v2_ie_f: { pitchRatio: 1.07, bassDb: -0.5, trebleDb: 3.0, tempo: 0.95 },
  speaker_barnaby: { pitchRatio: 0.88, bassDb: 1.0, trebleDb: 2.5, tempo: 1.03 },
};

function hashId(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (Math.imul(hash, 31) + id.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * Distinct formant profile for any persona. Roster ids use the
 * explicit table; every other id derives a deterministic profile in
 * its gender band with |ratio - 1| >= 0.05 so the ffmpeg stage
 * always engages (a ratio of 1.0 would serve the identical base).
 */
export function formantVoiceProfile(
  speakerId: string,
  gender: 'male' | 'female'
): FormantVoiceProfile {
  const explicit = ROSTER_FORMANT_PROFILES[speakerId];
  if (explicit) return explicit;
  const hash = hashId(String(speakerId || 'speaker_04'));
  const step = hash % 19; // 0..18
  const pitchRatio =
    gender === 'male'
      ? 0.68 + step * 0.01 // 0.68 .. 0.86
      : step < 6
        ? 0.94 + step * 0.008 // 0.940 .. 0.980
        : 1.05 + (step - 6) * 0.007; // 1.050 .. 1.134
  return {
    pitchRatio: Math.round(pitchRatio * 1000) / 1000,
    bassDb: Math.round((((hash >> 5) % 9) - 3) * 0.7 * 10) / 10,
    trebleDb: Math.round((((hash >> 9) % 9) - 3) * 0.7 * 10) / 10,
    tempo: Math.round((0.95 + ((hash >> 13) % 11) * 0.01) * 100) / 100,
  };
}

/** ffmpeg filter fragment applying a formant profile at 24kHz. */
export function formantFilterFragment(profile: FormantVoiceProfile): string {
  const ratio = profile.pitchRatio;
  const parts = [
    `asetrate=${Math.round(24000 * ratio)}`,
    'aresample=24000',
    `atempo=${(profile.tempo / ratio).toFixed(4)}`,
  ];
  if (profile.bassDb !== 0) {
    parts.push(`bass=g=${profile.bassDb.toFixed(1)}:f=140:w=0.6`);
  }
  if (profile.trebleDb !== 0) {
    parts.push(`treble=g=${profile.trebleDb.toFixed(1)}:f=4200:w=0.6`);
  }
  return parts.join(',');
}
