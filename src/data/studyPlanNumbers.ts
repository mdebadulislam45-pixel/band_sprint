/**
 * Single source for study-plan arithmetic shared by the landing planner,
 * the onboarding survey allocation and the generated study plan.
 *
 * HOURS_PER_BAND_POINT is a rough planning assumption, not a measured
 * outcome or a promise: every surface that shows a figure derived from
 * it must label it an estimate. It previously differed by surface
 * (landing planner used 56h/band, the study plan 90h/band), so the same
 * candidate was quoted two different timelines.
 */
export const HOURS_PER_BAND_POINT = 90;

/** Study days assumed per week in planner estimates. */
export const STUDY_DAYS_PER_WEEK = 6;

/** Daily-minute choices offered by the planner and the survey alike. */
export const SURVEY_DAILY_MINUTES = [15, 30, 45, 60] as const;
export type SurveyDailyMinutes = (typeof SURVEY_DAILY_MINUTES)[number];

/**
 * Split `totalMinutes` across percentage weights so the parts sum to
 * exactly the total (largest-remainder rounding). Plain Math.round per
 * row previously produced splits summing to 31 for a 30-minute day and
 * 21 for a 15-minute day.
 */
export function allocateMinutes(totalMinutes: number, weightsPct: number[]): number[] {
  const total = Math.max(0, Math.round(totalMinutes));
  const exact = weightsPct.map((w) => (total * w) / 100);
  const floors = exact.map((v) => Math.floor(v));
  let remainder = total - floors.reduce((a, b) => a + b, 0);
  const byFraction = exact
    .map((v, i) => ({ i, frac: v - floors[i] }))
    .sort((a, b) => b.frac - a.frac);
  for (const { i } of byFraction) {
    if (remainder <= 0) break;
    floors[i] += 1;
    remainder -= 1;
  }
  return floors;
}

/** Rough weeks to cover a band gap at a daily pace. No silent cap. */
export function estimateWeeksForBandGap(bandGap: number, dailyMinutes: number): number {
  const weeklyHours = (dailyMinutes * STUDY_DAYS_PER_WEEK) / 60;
  if (weeklyHours <= 0 || bandGap <= 0) return 0;
  return Math.ceil((bandGap * HOURS_PER_BAND_POINT) / weeklyHours);
}
