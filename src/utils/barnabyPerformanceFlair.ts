/**
 * BandSprint — Barnaby Performance Flair (Personal High-Score Glow)
 * Detects new personal best scores across all IELTS practice labs and triggers
 * Barnaby's subtle `barnaby-flair-aura-pulse` golden-emerald glow.
 */

export interface LabPersonalBestRecord {
  labKey: string;
  labLabel: string;
  bestBand?: number;
  bestPct?: number;
  updatedAt: number;
}

export interface BarnabyPerformanceFlairState {
  active: boolean;
  labKey: string;
  labLabel: string;
  scoreLabel: string;
  previousBestLabel: string | null;
  triggeredAt: number;
  expiresAt: number;
}

export const BARNABY_PERSONAL_BESTS_STORAGE_KEY = 'bandsprint_lab_personal_bests_v1';
export const BARNABY_PERFORMANCE_FLAIR_STORAGE_KEY = 'bandsprint_barnaby_performance_flair_v1';
export const BARNABY_PERFORMANCE_FLAIR_EVENT = 'bandsprint_barnaby_performance_flair';

/** Performance flair stays gently glowing for 15 minutes so it greets the candidate back on the dashboard. */
export const BARNABY_PERFORMANCE_FLAIR_DURATION_MS = 15 * 60 * 1000;

function normalizeLabKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'practice_lab';
}

export function loadLabPersonalBests(): Record<string, LabPersonalBestRecord> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(BARNABY_PERSONAL_BESTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, LabPersonalBestRecord>)
      : {};
  } catch {
    return {};
  }
}

function saveLabPersonalBests(map: Record<string, LabPersonalBestRecord>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(BARNABY_PERSONAL_BESTS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function loadActiveBarnabyPerformanceFlair(): BarnabyPerformanceFlairState | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(BARNABY_PERFORMANCE_FLAIR_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BarnabyPerformanceFlairState;
    if (!parsed || !parsed.active || typeof parsed.expiresAt !== 'number') {
      return null;
    }
    if (Date.now() >= parsed.expiresAt) {
      localStorage.removeItem(BARNABY_PERFORMANCE_FLAIR_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearBarnabyPerformanceFlair(): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(BARNABY_PERFORMANCE_FLAIR_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<BarnabyPerformanceFlairState | null>(
        BARNABY_PERFORMANCE_FLAIR_EVENT,
        { detail: null }
      )
    );
  }
}

export interface RecordLabScoreInput {
  labKey: string;
  labLabel: string;
  bandScore?: number | null;
  scorePct?: number | null;
  historicalBestBand?: number | null;
}

/**
 * Evaluates a completed practice lab score against the candidate's stored personal best
 * (and optional exam history best). If a new personal high score is achieved, persists it
 * and broadcasts `BARNABY_PERFORMANCE_FLAIR_EVENT` so Barnaby glows with `barnaby-flair-aura-pulse`.
 */
export function recordLabScoreAndCheckPersonalBest(
  input: RecordLabScoreInput
): BarnabyPerformanceFlairState | null {
  if (typeof window === 'undefined') return null;

  const key = normalizeLabKey(input.labKey || input.labLabel);
  const label = (input.labLabel || 'Practice Lab').trim();
  const band =
    typeof input.bandScore === 'number' && Number.isFinite(input.bandScore) && input.bandScore > 0
      ? Number(input.bandScore.toFixed(1))
      : null;
  const pct =
    typeof input.scorePct === 'number' && Number.isFinite(input.scorePct) && input.scorePct > 0
      ? Math.min(100, Math.round(input.scorePct))
      : null;

  if (band === null && pct === null) return null;

  const allBests = loadLabPersonalBests();
  const existing = allBests[key];
  const historicalBest =
    typeof input.historicalBestBand === 'number' &&
    Number.isFinite(input.historicalBestBand) &&
    input.historicalBestBand > 0
      ? Number(input.historicalBestBand.toFixed(1))
      : null;

  const prevBand =
    existing?.bestBand !== undefined && historicalBest !== null
      ? Math.max(existing.bestBand, historicalBest)
      : existing?.bestBand ?? historicalBest;
  const prevPct = existing?.bestPct ?? null;

  let isNewPersonalBest = false;
  let scoreLabel = '';
  let previousBestLabel: string | null = null;

  if (band !== null) {
    if (prevBand === null) {
      // First recorded band score for this lab establishes a personal high score
      isNewPersonalBest = band >= 5.0;
    } else if (band > prevBand) {
      isNewPersonalBest = true;
      previousBestLabel = `Band ${prevBand.toFixed(1)}`;
    }
    scoreLabel = `Band ${band.toFixed(1)}`;
  } else if (pct !== null) {
    if (prevPct === null) {
      isNewPersonalBest = pct >= 60;
    } else if (pct > prevPct) {
      isNewPersonalBest = true;
      previousBestLabel = `${prevPct}%`;
    }
    scoreLabel = `${pct}%`;
  }

  // Always persist the highest observed score for future comparisons
  const nextBestBand =
    band !== null
      ? prevBand !== null
        ? Math.max(prevBand, band)
        : band
      : existing?.bestBand;
  const nextBestPct =
    pct !== null
      ? prevPct !== null
        ? Math.max(prevPct, pct)
        : pct
      : existing?.bestPct;

  allBests[key] = {
    labKey: key,
    labLabel: label,
    bestBand: nextBestBand,
    bestPct: nextBestPct,
    updatedAt: Date.now(),
  };
  saveLabPersonalBests(allBests);

  if (!isNewPersonalBest) return null;

  const now = Date.now();
  const flairState: BarnabyPerformanceFlairState = {
    active: true,
    labKey: key,
    labLabel: label,
    scoreLabel,
    previousBestLabel,
    triggeredAt: now,
    expiresAt: now + BARNABY_PERFORMANCE_FLAIR_DURATION_MS,
  };

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(
        BARNABY_PERFORMANCE_FLAIR_STORAGE_KEY,
        JSON.stringify(flairState)
      );
    } catch {
      // ignore
    }
  }

  window.dispatchEvent(
    new CustomEvent<BarnabyPerformanceFlairState>(BARNABY_PERFORMANCE_FLAIR_EVENT, {
      detail: flairState,
    })
  );

  return flairState;
}
