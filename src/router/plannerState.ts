import { SURVEY_DAILY_MINUTES, type SurveyDailyMinutes } from '../data/studyPlanNumbers';

/**
 * Landing band-gap planner state: the exact four choices the student
 * made (track / current / target / minutes) must survive the trip to
 * the auth card — via sessionStorage (same-tab redirect to
 * /login?next=…, OAuth round-trip) and via query params (shared /
 * restored links like /?track=general-training&current=6.0&target=7.5
 * &minutes=60). One validator for both sources so a tampered value can
 * never put the planner or the auth card into an impossible state
 * (target <= current, off-step bands, unknown minutes).
 */
export interface PlannerState {
  track: 'Academic' | 'General Training';
  currentBand: number;
  targetBand: number;
  dailyMinutes: SurveyDailyMinutes;
}

export const PLANNER_STATE_SESSION_KEY = 'bandsprint_planner_state_v1';

export const DEFAULT_PLANNER_STATE: PlannerState = {
  track: 'Academic',
  currentBand: 6.0,
  targetBand: 7.5,
  // Canonical daily goal (DEFAULT_DAILY_MINUTES in studentNumbers): the
  // planner must not open on 60 while dashboard/profile default to 30.
  dailyMinutes: 30
};

function validBand(value: unknown): number | null {
  const band = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(band) || band < 5.0 || band > 9.0) return null;
  // Half-band steps only (5.0, 5.5, … 9.0), as the planner selects offer.
  if (Math.abs(band * 2 - Math.round(band * 2)) > 1e-9) return null;
  return Math.round(band * 2) / 2;
}

function validTrack(value: unknown): PlannerState['track'] | null {
  const raw = String(value ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (raw === 'academic') return 'Academic';
  if (raw === 'general-training' || raw === 'general' || raw === 'gt') return 'General Training';
  return null;
}

function validMinutes(value: unknown): SurveyDailyMinutes | null {
  const minutes = typeof value === 'number' ? value : Number(value);
  return (SURVEY_DAILY_MINUTES as readonly number[]).includes(minutes)
    ? (minutes as SurveyDailyMinutes)
    : null;
}

/** Validate a partial/unknown planner shape; null when nothing usable. */
export function normalizePlannerState(raw: unknown): PlannerState | null {
  if (!raw || typeof raw !== 'object') return null;
  const input = raw as Record<string, unknown>;
  const track = validTrack(input.track ?? input.examTrack ?? input.plannerTrack);
  const currentBand = validBand(input.currentBand ?? input.current);
  const targetBand = validBand(input.targetBand ?? input.target);
  const dailyMinutes = validMinutes(input.dailyMinutes ?? input.minutes);
  if (!track || currentBand === null || targetBand === null || dailyMinutes === null) {
    return null;
  }
  if (targetBand <= currentBand) return null;
  return { track, currentBand, targetBand, dailyMinutes };
}

/** Planner from query params; all four must be present and valid. */
export function plannerStateFromSearch(search: string | null | undefined): PlannerState | null {
  if (!search) return null;
  try {
    const query = search.includes('?') ? search.split('?').slice(1).join('?') : search;
    const params = new URLSearchParams(query);
    if (!['track', 'current', 'target', 'minutes'].some((k) => params.has(k))) return null;
    return normalizePlannerState({
      track: params.get('track'),
      current: params.get('current'),
      target: params.get('target'),
      minutes: params.get('minutes')
    });
  } catch {
    return null;
  }
}

/** Query string carrying the exact planner choices (for Edit-plan links). */
export function plannerStateToSearch(state: PlannerState): string {
  const params = new URLSearchParams({
    track: state.track === 'General Training' ? 'general-training' : 'academic',
    current: state.currentBand.toFixed(1),
    target: state.targetBand.toFixed(1),
    minutes: String(state.dailyMinutes)
  });
  return `?${params.toString()}`;
}

export function persistPlannerState(state: PlannerState): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const valid = normalizePlannerState(state);
    if (valid) sessionStorage.setItem(PLANNER_STATE_SESSION_KEY, JSON.stringify(valid));
  } catch { /* storage unavailable: query/survey still carry the plan */ }
}

export function loadPersistedPlannerState(): PlannerState | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(PLANNER_STATE_SESSION_KEY);
    return raw ? normalizePlannerState(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/**
 * Hydration order: an explicit query (newest intent, e.g. Edit plan)
 * wins over the session copy, which wins over nothing (caller falls
 * back to its own survey/defaults).
 */
export function hydratePlannerState(search?: string | null): PlannerState | null {
  return plannerStateFromSearch(search) ?? loadPersistedPlannerState();
}
