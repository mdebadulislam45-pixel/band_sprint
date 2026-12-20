export const TYPE_WISE_STATS_KEY = 'bandsprint_type_wise_stats_v1';
export const TYPE_WISE_STATS_EVENT = 'bandsprint_type_wise_stats_updated';

export type DrillQuestionTypeId =
  | 'tfng'
  | 'ynng'
  | 'matching_headings'
  | 'matching_info'
  | 'summary_completion'
  | 'multiple_choice'
  | 'form_note_completion'
  | 'sentence_completion'
  | 'map_labelling'
  | 'short_answer';

export interface TypeWiseStatEntry {
  typeId: DrillQuestionTypeId;
  attempts: number;
  correct: number;
  totalSeconds: number;
  lastPracticedAt: number;
}

export interface TypeWiseSummary {
  totalAttempts: number;
  overallAccuracy: number;
  weakestType: DrillQuestionTypeId | null;
  strongestType: DrillQuestionTypeId | null;
}

export function loadTypeWiseStats(): Partial<Record<DrillQuestionTypeId, TypeWiseStatEntry>> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(TYPE_WISE_STATS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveTypeWiseStats(
  stats: Partial<Record<DrillQuestionTypeId, TypeWiseStatEntry>>
): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(TYPE_WISE_STATS_KEY, JSON.stringify(stats));
    } catch {}
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TYPE_WISE_STATS_EVENT, { detail: stats }));
  }
}

export function recordTypeWiseAttempt(params: {
  typeId: DrillQuestionTypeId;
  isCorrect: boolean;
  elapsedSeconds: number;
  now?: number;
}): TypeWiseStatEntry {
  const stats = loadTypeWiseStats();
  const prev = stats[params.typeId] ?? {
    typeId: params.typeId,
    attempts: 0,
    correct: 0,
    totalSeconds: 0,
    lastPracticedAt: 0,
  };
  const next: TypeWiseStatEntry = {
    typeId: params.typeId,
    attempts: prev.attempts + 1,
    correct: prev.correct + (params.isCorrect ? 1 : 0),
    totalSeconds: prev.totalSeconds + Math.max(1, Math.round(params.elapsedSeconds || 1)),
    lastPracticedAt: params.now ?? Date.now(),
  };
  stats[params.typeId] = next;
  saveTypeWiseStats(stats);
  return next;
}

export function summarizeTypeWiseStats(
  stats: Partial<Record<DrillQuestionTypeId, TypeWiseStatEntry>>
): TypeWiseSummary {
  const entries = Object.values(stats).filter(Boolean) as TypeWiseStatEntry[];
  let totalAttempts = 0;
  let totalCorrect = 0;
  let weakest: { id: DrillQuestionTypeId; acc: number } | null = null;
  let strongest: { id: DrillQuestionTypeId; acc: number } | null = null;

  for (const e of entries) {
    if (e.attempts <= 0) continue;
    totalAttempts += e.attempts;
    totalCorrect += e.correct;
    const acc = e.correct / e.attempts;
    if (!weakest || acc < weakest.acc) weakest = { id: e.typeId, acc };
    if (!strongest || acc > strongest.acc) strongest = { id: e.typeId, acc };
  }

  return {
    totalAttempts,
    overallAccuracy: totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : 0,
    weakestType: weakest?.id ?? null,
    strongestType: strongest?.id ?? null,
  };
}
