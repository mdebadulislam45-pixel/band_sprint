/**
 * Track-correct default paper selection (Phase A2).
 *
 * Mock/practice setup screens used to preselect `sets[0]` — the General
 * Training paper — or a stale saved set, so an Academic student opened setup
 * on the wrong module. The default must match the signed-in student's track;
 * the student can still switch manually, and an explicit deep-link set id
 * always wins.
 */
export type ExamTrack = 'Academic' | 'General Training';

export interface TrackTaggedSet {
  id: string;
  format: ExamTrack;
}

export function resolveTrackDefaultSetId<T extends TrackTaggedSet>(
  sets: readonly T[],
  options: {
    /** Explicit set requested by navigation/deep link — always respected. */
    initialSetId?: string | null;
    /** Last set the student used on this screen — respected only if it
     *  matches the student's track (a stale wrong-module choice must not
     *  become the new default). */
    savedSetId?: string | null;
    /** Signed-in student's track; null/undefined when unknown. */
    track?: ExamTrack | null;
  }
): string {
  const { initialSetId, savedSetId, track } = options;
  if (initialSetId && sets.some((s) => s.id === initialSetId)) return initialSetId;

  const saved = savedSetId ? sets.find((s) => s.id === savedSetId) : undefined;
  if (saved && (!track || saved.format === track)) return saved.id;

  const trackMatch = track ? sets.find((s) => s.format === track) : undefined;
  if (trackMatch) return trackMatch.id;

  return sets[0]?.id || '';
}

/**
 * Writing room format default: an explicit format prop wins, then a saved
 * draft with actual writing (never move a student's draft to another
 * module), then the student's track, then any stale saved format.
 */
export function resolveWritingDefaultFormat(options: {
  initialFormat?: ExamTrack | null;
  savedDraftFormat?: ExamTrack | null;
  hasSavedDraftText?: boolean;
  track?: ExamTrack | null;
}): ExamTrack {
  const { initialFormat, savedDraftFormat, hasSavedDraftText, track } = options;
  if (initialFormat) return initialFormat;
  if (hasSavedDraftText && savedDraftFormat) return savedDraftFormat;
  if (track) return track;
  return savedDraftFormat || 'Academic';
}
