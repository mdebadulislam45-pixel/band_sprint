/**
 * Per-record / per-section merge for cloud study-state payloads.
 *
 * The old sync wrote each store's WHOLE payload with setDoc: whichever
 * device saved last won, and any records the other device had added
 * since this device last synced were silently lost from the cloud.
 * Every push now merges the incoming payload with the payload already
 * in the cloud (inside a Firestore transaction — see
 * firebaseSyncService), using each store's own record-level merge:
 * union by id for record sets, newest-timestamp for scalar settings.
 * A stale device can therefore add its records but can never delete
 * or rewind records it had not seen.
 */
import {
  mergeDailySprintProgress,
  sanitizeDailySprintProgress
} from './dailySprintProgressStore';
import { mergeSpellingProgress, sanitizeSpellingProgress } from './spellingProgressStore';
import { mergeVocabProgress, sanitizeVocabProgress } from './vocabProgressStore';
import { mergeMistakeRescueState, sanitizeMistakeRescueState } from './mistakeRescueQueue';
import { mergeSmartPracticeState, sanitizeSmartPracticeState } from './smartPracticeSyncStore';
import {
  mergeActiveLabDrafts,
  sanitizeActiveLabDrafts,
  sanitizeAdaptivePreferences
} from '../services/adaptivePreferencesStore';
import { mergeAchievementsState, sanitizeAchievementsState } from '../services/achievementService';
import { mergeStreakStates, sanitizeStreakState } from '../services/streakService';

export type StudyStateKind =
  | 'diagnostic'
  | 'examSetup'
  | 'spellingProgress'
  | 'dailySprintProgress'
  | 'adaptivePreferences'
  | 'activeLabDrafts'
  | 'achievements'
  | 'vocabProgress'
  | 'mistakeRescue'
  | 'smartPracticeProgress'
  | 'streakState';

type Payload = Record<string, unknown>;

function asPayload(raw: unknown): Payload {
  return raw && typeof raw === 'object' ? (raw as Payload) : {};
}

function numField(payload: Payload, key: string): number {
  const v = payload[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/** Scalar settings: newest timestamp wins; ties keep the cloud copy. */
function newerScalar(incoming: Payload, existing: Payload, key: string): Payload {
  return numField(incoming, key) > numField(existing, key) ? incoming : existing;
}

/**
 * Merge an incoming (this device) payload with the existing cloud
 * payload for the same kind. Returns the payload to store. With no
 * existing payload the incoming one is stored as-is (sanitized by the
 * caller / store sanitizers below where applicable).
 */
export function mergeStudyStatePayload(
  kind: StudyStateKind,
  incomingRaw: unknown,
  existingRaw: unknown
): Payload {
  const incoming = asPayload(incomingRaw);
  if (!existingRaw || typeof existingRaw !== 'object') return incoming;
  const existing = asPayload(existingRaw);

  switch (kind) {
    case 'diagnostic':
      // One diagnostic record: the newer sitting replaces the older.
      return newerScalar(incoming, existing, 'createdAt');
    case 'examSetup':
      return newerScalar(incoming, existing, 'updatedAt');
    case 'adaptivePreferences': {
      const winner = newerScalar(incoming, existing, 'updatedAt');
      return { ...sanitizeAdaptivePreferences(winner) };
    }
    case 'spellingProgress':
      return { ...mergeSpellingProgress(incoming, existing) };
    case 'dailySprintProgress': {
      const merged = mergeDailySprintProgress(
        sanitizeDailySprintProgress(incoming),
        existing
      );
      return { ...merged };
    }
    case 'activeLabDrafts':
      return { ...mergeActiveLabDrafts(sanitizeActiveLabDrafts(incoming), existing) };
    case 'achievements':
      return { ...mergeAchievementsState(sanitizeAchievementsState(incoming), existing) };
    case 'vocabProgress':
      return { ...mergeVocabProgress(incoming, existing) };
    case 'mistakeRescue':
      return { ...mergeMistakeRescueState(incoming, existing) };
    case 'streakState':
      return { ...mergeStreakStates(sanitizeStreakState(incoming), existing) };
    case 'smartPracticeProgress':
      return {
        ...mergeSmartPracticeState(sanitizeSmartPracticeState(incoming), existing)
      };
    default:
      return incoming;
  }
}

/** Stable stringify for change detection (key order independent). */
export function stablePayloadString(payload: unknown): string {
  if (payload === null || typeof payload !== 'object') return JSON.stringify(payload) ?? '';
  if (Array.isArray(payload)) {
    return `[${payload.map((item) => stablePayloadString(item)).join(',')}]`;
  }
  const entries = Object.entries(payload as Payload)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${stablePayloadString(v)}`)
    .join(',')}}`;
}

export function payloadsEqual(a: unknown, b: unknown): boolean {
  return stablePayloadString(a) === stablePayloadString(b);
}

// Re-exported for callers that sanitize before merging.
export { sanitizeSpellingProgress, sanitizeVocabProgress, sanitizeMistakeRescueState };
