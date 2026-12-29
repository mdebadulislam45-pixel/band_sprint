/**
 * Formant-distinct last-resort voices.
 *
 * History: 2026-12-29 ear verdicts "all male and female voice are
 * same", then "Audio is robotic". The first fix shifted the single
 * female Translate base voice with asetrate (pitch+formants together)
 * at male ratios 0.68-0.86 plus an atempo correction and heavy EQ
 * (bass +3.5dB, treble +3dB). That separated the personas but the
 * deep resample + WSOLA time-stretch is exactly what sounds
 * chipmunk/robotic, and female ratios up to 1.13 thinned the voice.
 *
 * Natural-voice revision: milder ratios (male 0.78-0.86, female
 * 0.96-1.05, bands still separated by >= 0.10), gentler EQ
 * (|bass| <= 1.8dB, |treble| <= 1.4dB), tempo within +/-2% of 1, and
 * a hybrid shift chain: half the shift (in log terms) via asetrate
 * so the formants move part-way toward the target gender, the other
 * half via rubberband pitch-shift with formants preserved, which
 * also restores the duration — no atempo anywhere. Each stage moves
 * only ~sqrt(ratio), so neither stage is deep enough to warble.
 * A mild de-esser, gentle parallel compression and a -23dB early
 * reflection take the dry, harsh edge off the Translate base.
 * When the ffmpeg build has no rubberband (system ffmpeg without
 * librubberband), the fallback is the old asetrate+atempo shape at
 * the new milder ratios, resampled with soxr when available.
 * Labelled degraded-translate-fallback everywhere; never "studio".
 */

export interface FormantVoiceProfile {
  /** Pitch multiplier vs the female locale base voice. */
  pitchRatio: number;
  /** Low-shelf gain dB (chest/body). */
  bassDb: number;
  /** High-shelf gain dB (brightness/presence). */
  trebleDb: number;
  /** Tempo multiplier (cadence identity), kept near 1. */
  tempo: number;
}

/** Explicit unique profiles for the 12-voice roster + Barnaby. */
export const ROSTER_FORMANT_PROFILES: Record<string, FormantVoiceProfile> = {
  voice_v2_gb_m: { pitchRatio: 0.80, bassDb: 1.6, trebleDb: -0.8, tempo: 0.985 },
  voice_v2_gb_f: { pitchRatio: 1.02, bassDb: -0.5, trebleDb: 1.0, tempo: 0.995 },
  voice_v2_au_m: { pitchRatio: 0.84, bassDb: 0.8, trebleDb: 0.2, tempo: 1.01 },
  voice_v2_au_f: { pitchRatio: 1.045, bassDb: -0.3, trebleDb: 0.6, tempo: 1.005 },
  voice_v2_us_m: { pitchRatio: 0.78, bassDb: 1.8, trebleDb: -0.4, tempo: 0.98 },
  voice_v2_us_f: { pitchRatio: 1.018, bassDb: 0.0, trebleDb: 1.2, tempo: 1.0 },
  voice_v2_ca_m: { pitchRatio: 0.86, bassDb: 0.5, trebleDb: 0.6, tempo: 0.99 },
  voice_v2_ca_f: { pitchRatio: 0.97, bassDb: -0.8, trebleDb: 0.8, tempo: 0.99 },
  voice_v2_nz_m: { pitchRatio: 0.85, bassDb: 0.3, trebleDb: 0.5, tempo: 1.015 },
  voice_v2_nz_f: { pitchRatio: 1.05, bassDb: -0.5, trebleDb: 1.0, tempo: 1.01 },
  voice_v2_ie_m: { pitchRatio: 0.82, bassDb: 1.0, trebleDb: 0.0, tempo: 1.02 },
  voice_v2_ie_f: { pitchRatio: 1.035, bassDb: -0.3, trebleDb: 1.4, tempo: 0.985 },
  speaker_barnaby: { pitchRatio: 0.90, bassDb: 0.5, trebleDb: 1.2, tempo: 1.01 },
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
 * its gender band (male 0.780-0.861, female 0.960-0.980 /
 * 1.015-1.051) so the shift stage always engages (a ratio of 1.0
 * would serve the identical base) without leaving the natural band.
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
      ? 0.78 + step * 0.0045 // 0.780 .. 0.861
      : step < 6
        ? 0.96 + step * 0.004 // 0.960 .. 0.980
        : 1.015 + (step - 6) * 0.003; // 1.015 .. 1.051
  return {
    pitchRatio: Math.round(pitchRatio * 1000) / 1000,
    // Unsigned shifts: signed >> made % negative and pushed bass
    // to -3.1dB / tempo to 0.97 for some ids (robotic-era bug).
    bassDb: Math.round((((hash >>> 5) % 9) - 4) * 0.35 * 10) / 10, // -1.4..1.4
    trebleDb: Math.round((((hash >>> 9) % 9) - 4) * 0.35 * 10) / 10,
    tempo: Math.round((0.985 + ((hash >>> 13) % 7) * 0.005) * 1000) / 1000, // 0.985..1.015
  };
}

export interface FormantFilterOptions {
  /** librubberband present in the ffmpeg build (probed by server). */
  rubberband?: boolean;
  /** libsoxr resampler present in the ffmpeg build (probed). */
  soxr?: boolean;
}

/**
 * ffmpeg filter fragment applying a formant profile at 24kHz.
 * Preferred chain (rubberband available): asetrate by sqrt(ratio)
 * (formants move half-way), soxr resample back to 24kHz, then
 * rubberband pitch by sqrt(ratio) with formants preserved and tempo
 * set to restore duration at the profile tempo. No atempo/WSOLA.
 * Fallback chain: full asetrate + atempo at the milder ratio.
 * Both end with gentle EQ, de-ess, light compression and a faint
 * early reflection; loudness mastering happens in the stitch chain.
 */
export function formantFilterFragment(
  profile: FormantVoiceProfile,
  options: FormantFilterOptions = {}
): string {
  const ratio = profile.pitchRatio;
  const resample = options.soxr
    ? 'aresample=24000:resampler=soxr:precision=28'
    : 'aresample=24000';
  const parts: string[] = [];
  if (options.rubberband) {
    const half = Math.sqrt(ratio);
    parts.push(
      `asetrate=${Math.round(24000 * half)}`,
      resample,
      // Duration after asetrate is 1/half; rubberband tempo
      // tempo/half brings the total to 1/tempo at pitch `ratio`.
      `rubberband=pitch=${half.toFixed(5)}:tempo=${(profile.tempo / half).toFixed(5)}` +
        ':formant=preserved:transients=mixed:detector=soft:phase=laminar:smoothing=on:pitchq=quality'
    );
  } else {
    parts.push(
      `asetrate=${Math.round(24000 * ratio)}`,
      resample,
      `atempo=${(profile.tempo / ratio).toFixed(4)}`
    );
  }
  if (profile.bassDb !== 0) {
    parts.push(`bass=g=${profile.bassDb.toFixed(1)}:f=140:w=0.6`);
  }
  if (profile.trebleDb !== 0) {
    parts.push(`treble=g=${profile.trebleDb.toFixed(1)}:f=4200:w=0.6`);
  }
  parts.push(
    // Tame the harsh sibilance the Translate base + treble shelf add.
    'deesser=i=0.25:m=0.35:f=0.55',
    // Gentle parallel compression (mix < 1) for a steadier, less
    // brittle level without pumping; loudnorm follows in mastering.
    'acompressor=threshold=0.125:ratio=2:attack=8:release=160:knee=4:mix=0.6',
    // Faint 16ms early reflection (-23dB): a hint of room so the
    // voice stops sounding pasted-on dry, far below echo audibility.
    'aecho=0.9:0.25:16:0.07'
  );
  return parts.join(',');
}
