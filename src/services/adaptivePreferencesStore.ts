import {
  ADAPTIVE_DIFFICULTY_UPDATED_EVENT,
  DifficultyModePreference,
  loadDifficultyPreference,
  saveDifficultyPreference
} from '../utils/adaptiveLearningPath';

export type ListeningAccentMode = 'uk' | 'au' | 'us' | 'mixed';

export interface AdaptivePreferencesState {
  difficultyPreference: DifficultyModePreference;
  reminderEnabled: boolean;
  reminderTime: string;
  listeningAccent: ListeningAccentMode;
  strictExamListening: boolean;
  updatedAt: number;
}

export interface ActiveLabDraftsState {
  activeModule: 'writing' | 'reading' | 'listening' | 'speaking' | '';
  writingTask1PromptId: string;
  writingTask1Prompt?: string;
  writingTask1PromptVerified?: boolean;
  writingTask1Draft: string;
  writingTask2PromptId?: string;
  writingTask2Prompt?: string;
  writingTask2PromptVerified?: boolean;
  writingTask2Draft: string;
  readingPassageId: string;
  listeningSection: 1 | 2 | 3 | 4;
  updatedAt: number;
  /**
   * Per-field mutation stamps for the deletable draft fields. An
   * empty draft with a newer stamp is a deletion tombstone: merge
   * must keep it empty instead of resurrecting the other device's
   * stale copy via `remote || local` (reaudit 2027-01-01 P1-2).
   * Absent on legacy payloads — merge then falls back to the
   * whole-state updatedAt, preserving the old behaviour.
   */
  draftUpdatedAt?: {
    writingTask1Draft?: number;
    writingTask2Draft?: number;
    readingPassageId?: number;
  };
}

export type ActiveLabDraftField = 'writingTask1Draft' | 'writingTask2Draft' | 'readingPassageId';
export const ACTIVE_LAB_DRAFT_FIELDS: readonly ActiveLabDraftField[] = [
  'writingTask1Draft',
  'writingTask2Draft',
  'readingPassageId'
];

export const ADAPTIVE_PREFERENCES_STORAGE_KEY = 'bandsprint_adaptive_preferences_v1';
export const ACTIVE_LAB_DRAFTS_STORAGE_KEY = 'bandsprint_active_lab_drafts_v1';
export const LISTENING_ACCENT_STORAGE_KEY = 'bandsprint_listening_accent_v1';
export const ADAPTIVE_PREFERENCES_SAVED_EVENT = 'bandsprint_adaptive_preferences_saved';
export const ACTIVE_LAB_DRAFTS_SAVED_EVENT = 'bandsprint_active_lab_drafts_saved';

const VALID_DIFFICULTIES: ReadonlySet<DifficultyModePreference> = new Set([
  'auto',
  'recovery',
  'balanced',
  'stretch'
]);

const VALID_ACCENTS: ReadonlySet<ListeningAccentMode> = new Set([
  'uk',
  'au',
  'us',
  'mixed'
]);

const VALID_MODULES = new Set(['writing', 'reading', 'listening', 'speaking', '']);

function safeReadReminder(): { enabled: boolean; time: string } {
  if (typeof localStorage === 'undefined') {
    return { enabled: false, time: '20:00' };
  }
  try {
    const raw =
      localStorage.getItem('bandsprint_daily_reminder_v1') ||
      localStorage.getItem('bandsprint_streak_reminder_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      const rawTime = parsed?.reminderTime ?? parsed?.time;
      return {
        enabled: Boolean(parsed?.enabled),
        time:
          typeof rawTime === 'string' && /^\d{2}:\d{2}$/.test(rawTime)
            ? rawTime
            : '20:00'
      };
    }
  } catch {
    // ignore
  }
  return { enabled: false, time: '20:00' };
}

export function sanitizeAdaptivePreferences(raw: unknown): AdaptivePreferencesState {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const diffRaw = typeof obj.difficultyPreference === 'string' ? obj.difficultyPreference : 'auto';
  const difficultyPreference: DifficultyModePreference = VALID_DIFFICULTIES.has(
    diffRaw as DifficultyModePreference
  )
    ? (diffRaw as DifficultyModePreference)
    : 'auto';

  const accentRaw = typeof obj.listeningAccent === 'string' ? obj.listeningAccent : 'uk';
  const listeningAccent: ListeningAccentMode = VALID_ACCENTS.has(accentRaw as ListeningAccentMode)
    ? (accentRaw as ListeningAccentMode)
    : 'uk';

  const reminderTime =
    typeof obj.reminderTime === 'string' && /^\d{2}:\d{2}$/.test(obj.reminderTime)
      ? obj.reminderTime
      : '20:00';

  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) && obj.updatedAt > 0
      ? Math.floor(obj.updatedAt)
      : Date.now();

  return {
    difficultyPreference,
    reminderEnabled: Boolean(obj.reminderEnabled),
    reminderTime,
    listeningAccent,
    strictExamListening: Boolean(obj.strictExamListening),
    updatedAt
  };
}

export function loadAdaptivePreferences(): AdaptivePreferencesState {
  const localDiff = loadDifficultyPreference();
  const localReminder = safeReadReminder();

  if (typeof localStorage === 'undefined') {
    return {
      difficultyPreference: localDiff,
      reminderEnabled: localReminder.enabled,
      reminderTime: localReminder.time,
      listeningAccent: 'uk',
      strictExamListening: false,
      updatedAt: 0
    };
  }

  try {
    const raw = localStorage.getItem(ADAPTIVE_PREFERENCES_STORAGE_KEY);
    if (raw) {
      const parsed = sanitizeAdaptivePreferences(JSON.parse(raw));
      return {
        ...parsed,
        difficultyPreference: localDiff || parsed.difficultyPreference
      };
    }
    const legacyAccent = localStorage.getItem(LISTENING_ACCENT_STORAGE_KEY);
    return sanitizeAdaptivePreferences({
      difficultyPreference: localDiff,
      reminderEnabled: localReminder.enabled,
      reminderTime: localReminder.time,
      listeningAccent: legacyAccent || 'uk',
      strictExamListening: false,
      updatedAt: Date.now()
    });
  } catch {
    return {
      difficultyPreference: localDiff,
      reminderEnabled: localReminder.enabled,
      reminderTime: localReminder.time,
      listeningAccent: 'uk',
      strictExamListening: false,
      updatedAt: Date.now()
    };
  }
}

export function saveAdaptivePreferences(
  partial: Partial<AdaptivePreferencesState>,
  options?: { skipCloud?: boolean }
): AdaptivePreferencesState {
  const current = loadAdaptivePreferences();
  const next = sanitizeAdaptivePreferences({
    ...current,
    ...partial,
    updatedAt: partial.updatedAt ?? Date.now()
  });

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(ADAPTIVE_PREFERENCES_STORAGE_KEY, JSON.stringify(next));
      localStorage.setItem(LISTENING_ACCENT_STORAGE_KEY, next.listeningAccent);
      // Mirror difficulty preference cleanly without creating event loops
      if (loadDifficultyPreference() !== next.difficultyPreference) {
        saveDifficultyPreference(next.difficultyPreference);
      }
      // Mirror reminder settings cleanly into canonical bandsprint_daily_reminder_v1
      const existingRem =
        localStorage.getItem('bandsprint_daily_reminder_v1') ||
        localStorage.getItem('bandsprint_streak_reminder_v1');
      let remObj: Record<string, unknown> = {};
      if (existingRem) {
        try {
          remObj = JSON.parse(existingRem) || {};
        } catch {
          remObj = {};
        }
      }
      const mergedReminder = {
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        skipIfCompletedToday: true,
        lastTriggeredDate: '',
        snoozeUntil: null as number | null,
        ...remObj,
        enabled: next.reminderEnabled,
        reminderTime: next.reminderTime
      };
      localStorage.setItem('bandsprint_daily_reminder_v1', JSON.stringify(mergedReminder));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('bandsprint_streak_reminder_updated', { detail: mergedReminder })
        );
      }
    } catch {
      // ignore storage quota failures
    }
  }

  if (typeof window !== 'undefined' && !options?.skipCloud) {
    window.dispatchEvent(
      new CustomEvent(ADAPTIVE_PREFERENCES_SAVED_EVENT, { detail: next })
    );
  }

  return next;
}

export function sanitizeActiveLabDrafts(raw: unknown): ActiveLabDraftsState {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const modRaw = typeof obj.activeModule === 'string' ? obj.activeModule : '';
  const activeModule = (
    VALID_MODULES.has(modRaw) ? modRaw : ''
  ) as ActiveLabDraftsState['activeModule'];

  const secRaw = Number(obj.listeningSection);
  const listeningSection: 1 | 2 | 3 | 4 =
    secRaw === 1 || secRaw === 2 || secRaw === 3 || secRaw === 4 ? secRaw : 1;

  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) && obj.updatedAt > 0
      ? Math.floor(obj.updatedAt)
      : 0;

  const rawStamps =
    obj.draftUpdatedAt && typeof obj.draftUpdatedAt === 'object'
      ? (obj.draftUpdatedAt as Record<string, unknown>)
      : {};
  const draftUpdatedAt: NonNullable<ActiveLabDraftsState['draftUpdatedAt']> = {};
  for (const field of ACTIVE_LAB_DRAFT_FIELDS) {
    const v = rawStamps[field];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      draftUpdatedAt[field] = Math.floor(v);
    }
  }

  return {
    activeModule,
    writingTask1PromptId:
      typeof obj.writingTask1PromptId === 'string'
        ? obj.writingTask1PromptId.slice(0, 64)
        : 'renewable_chart',
    writingTask1Prompt:
      typeof obj.writingTask1Prompt === 'string' ? obj.writingTask1Prompt.slice(0, 2000) : '',
    writingTask1PromptVerified: Boolean(obj.writingTask1PromptVerified),
    writingTask1Draft:
      typeof obj.writingTask1Draft === 'string' ? obj.writingTask1Draft.slice(0, 6000) : '',
    writingTask2PromptId:
      typeof obj.writingTask2PromptId === 'string' ? obj.writingTask2PromptId.slice(0, 64) : '',
    writingTask2Prompt:
      typeof obj.writingTask2Prompt === 'string' ? obj.writingTask2Prompt.slice(0, 2000) : '',
    writingTask2PromptVerified: Boolean(obj.writingTask2PromptVerified),
    writingTask2Draft:
      typeof obj.writingTask2Draft === 'string' ? obj.writingTask2Draft.slice(0, 6000) : '',
    readingPassageId:
      typeof obj.readingPassageId === 'string' ? obj.readingPassageId.slice(0, 128) : '',
    listeningSection,
    updatedAt,
    ...(Object.keys(draftUpdatedAt).length > 0 ? { draftUpdatedAt } : {})
  };
}

export function loadActiveLabDrafts(): ActiveLabDraftsState {
  if (typeof localStorage === 'undefined') {
    return sanitizeActiveLabDrafts({});
  }
  try {
    const raw = localStorage.getItem(ACTIVE_LAB_DRAFTS_STORAGE_KEY);
    if (!raw) return sanitizeActiveLabDrafts({});
    return sanitizeActiveLabDrafts(JSON.parse(raw));
  } catch {
    return sanitizeActiveLabDrafts({});
  }
}

export function saveActiveLabDrafts(
  partial: Partial<ActiveLabDraftsState>,
  options?: { skipCloud?: boolean }
): ActiveLabDraftsState {
  const current = loadActiveLabDrafts();
  const stampAt = partial.updatedAt ?? Date.now();
  // Stamp every draft field this save actually changes — including
  // clearing it to '' — so the change (or deletion) wins merges
  // against stale copies on other devices. A caller-supplied
  // draftUpdatedAt (merge/hydration) is preserved, never rewound.
  const draftUpdatedAt = { ...(current.draftUpdatedAt ?? {}), ...(partial.draftUpdatedAt ?? {}) };
  for (const field of ACTIVE_LAB_DRAFT_FIELDS) {
    if (
      field in partial &&
      partial[field] !== current[field] &&
      typeof partial.draftUpdatedAt?.[field] !== 'number'
    ) {
      // Only stamp fresh user edits. Merge/hydration saves carry the
      // winning stamp explicitly; bumping it to the whole-state
      // updatedAt would inflate the tombstone/edit time.
      draftUpdatedAt[field] = Math.max(draftUpdatedAt[field] ?? 0, stampAt);
    }
  }
  const next = sanitizeActiveLabDrafts({
    ...current,
    ...partial,
    draftUpdatedAt,
    updatedAt: stampAt
  });

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(ACTIVE_LAB_DRAFTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }

  if (typeof window !== 'undefined' && !options?.skipCloud) {
    window.dispatchEvent(
      new CustomEvent(ACTIVE_LAB_DRAFTS_SAVED_EVENT, { detail: next })
    );
  }

  return next;
}

export function mergeActiveLabDrafts(
  local: ActiveLabDraftsState,
  remoteRaw: unknown
): ActiveLabDraftsState {
  const remote = sanitizeActiveLabDrafts(remoteRaw);
  const cleanLocal = sanitizeActiveLabDrafts(local);
  const base = remote.updatedAt >= cleanLocal.updatedAt ? remote : cleanLocal;

  // Per-field last-writer-wins for deletable drafts. The old
  // `remote.draft || local.draft` union resurrected cleared drafts:
  // an empty value could never win. Now an empty draft carrying a
  // newer per-field stamp is a deletion tombstone and stays empty;
  // a genuinely newer edit on the other device still wins.
  // Legacy payloads (no stamps at all) fall back to whole-state
  // updatedAt so pre-tombstone data merges exactly as before.
  const fieldTime = (side: ActiveLabDraftsState, field: ActiveLabDraftField): number => {
    const stamp = side.draftUpdatedAt?.[field];
    if (typeof stamp === 'number' && stamp > 0) return stamp;
    const hasAnyStamp = ACTIVE_LAB_DRAFT_FIELDS.some(
      (f) => typeof side.draftUpdatedAt?.[f] === 'number'
    );
    return hasAnyStamp ? 0 : side.updatedAt;
  };

  const merged: ActiveLabDraftsState = {
    ...base,
    updatedAt: Math.max(cleanLocal.updatedAt, remote.updatedAt)
  };
  const draftUpdatedAt: NonNullable<ActiveLabDraftsState['draftUpdatedAt']> = {};
  const winnerByField = new Map<ActiveLabDraftField, ActiveLabDraftsState>();

  for (const field of ACTIVE_LAB_DRAFT_FIELDS) {
    const localTime = fieldTime(cleanLocal, field);
    const remoteTime = fieldTime(remote, field);
    let winner: ActiveLabDraftsState;
    const neitherStamped =
      typeof cleanLocal.draftUpdatedAt?.[field] !== 'number' &&
      typeof remote.draftUpdatedAt?.[field] !== 'number';
    if (neitherStamped && Boolean(cleanLocal[field]) !== Boolean(remote[field])) {
      // Legacy vs legacy: no tombstone evidence either way, keep the
      // old union behaviour so a fresh/empty device cannot wipe a
      // draft written before per-field stamps existed.
      winner = cleanLocal[field] ? cleanLocal : remote;
    } else if (localTime !== remoteTime) {
      winner = localTime > remoteTime ? cleanLocal : remote;
    } else if (!cleanLocal[field] || !remote[field]) {
      // Tie: deletion wins over a stale copy with the same stamp.
      winner = !cleanLocal[field] ? cleanLocal : remote;
    } else {
      winner = base;
    }
    winnerByField.set(field, winner);
    merged[field] = winner[field];
    const stamp = Math.max(
      cleanLocal.draftUpdatedAt?.[field] ?? 0,
      remote.draftUpdatedAt?.[field] ?? 0
    );
    if (stamp > 0) draftUpdatedAt[field] = stamp;
  }
  if (Object.keys(draftUpdatedAt).length > 0) merged.draftUpdatedAt = draftUpdatedAt;

  // Prompt metadata follows the side whose draft won, so a restored
  // draft never pairs with the other device's prompt (and a cleared
  // draft does not keep a stale prompt alive on its own).
  const t1Winner = winnerByField.get('writingTask1Draft') ?? base;
  const t1Loser = t1Winner === cleanLocal ? remote : cleanLocal;
  merged.writingTask1Prompt =
    t1Winner.writingTask1Prompt || (merged.writingTask1Draft ? t1Loser.writingTask1Prompt : '');
  merged.writingTask1PromptVerified =
    t1Winner.writingTask1PromptVerified ||
    (merged.writingTask1Draft ? t1Loser.writingTask1PromptVerified : false);
  merged.writingTask1PromptId =
    t1Winner.writingTask1PromptId || base.writingTask1PromptId;

  const t2Winner = winnerByField.get('writingTask2Draft') ?? base;
  const t2Loser = t2Winner === cleanLocal ? remote : cleanLocal;
  merged.writingTask2PromptId =
    t2Winner.writingTask2PromptId || (merged.writingTask2Draft ? t2Loser.writingTask2PromptId : '');
  merged.writingTask2Prompt =
    t2Winner.writingTask2Prompt || (merged.writingTask2Draft ? t2Loser.writingTask2Prompt : '');
  merged.writingTask2PromptVerified =
    t2Winner.writingTask2PromptVerified ||
    (merged.writingTask2Draft ? t2Loser.writingTask2PromptVerified : false);

  return sanitizeActiveLabDrafts(merged);
}

/**
 * Resolves a speaker ID & accent metadata for IELTS Listening Accent Rotation (`uk`, `au`, `us`, `mixed`).
 * Maps cleanly to verified server studio voices in `IELTS_SPEAKERS` (`speaker_04/05`, `speaker_06/07`, `speaker_09/10`).
 */
export function resolveListeningSpeakerForAccent(
  accentMode: ListeningAccentMode,
  gender: 'male' | 'female' = 'male',
  lineIndex: number = 0,
  section: 1 | 2 | 3 | 4 = 1
): { speakerId: string; accentLabel: string; accentCode: string } {
  const effectiveAccent: 'uk' | 'au' | 'us' =
    accentMode === 'mixed'
      ? (['uk', 'au', 'us'] as const)[(section - 1 + (lineIndex % 2)) % 3]
      : accentMode;

  if (effectiveAccent === 'au') {
    return {
      speakerId: gender === 'female' ? 'speaker_07' : 'speaker_06',
      accentLabel: 'Australian (en-AU)',
      accentCode: 'en-AU'
    };
  }
  if (effectiveAccent === 'us') {
    return {
      speakerId: gender === 'female' ? 'speaker_10' : 'speaker_09',
      accentLabel: 'American (en-US)',
      accentCode: 'en-US'
    };
  }
  return {
    speakerId: gender === 'female' ? 'speaker_05' : 'speaker_04',
    accentLabel: 'British RP (en-GB)',
    accentCode: 'en-GB'
  };
}

export { ADAPTIVE_DIFFICULTY_UPDATED_EVENT };
