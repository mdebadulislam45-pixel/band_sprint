import {
  buildPracticePaper,
  PaperEdition,
  PaperSkill,
  PRACTICE_VOLUME_LIST,
} from '../data/practicePapers10to21';

export const PRACTICE_10_21_ATTEMPTS_KEY = 'bandsprint_practice_10_21_attempts_v1';
export const PRACTICE_10_21_ATTEMPTS_EVENT = 'bandsprint_practice_10_21_updated';
export const PRACTICE_PAPER_DRAFTS_KEY = 'bandsprint_practice_10_21_drafts_v1';
export const PRACTICE_PAPER_DRAFT_TOMBSTONES_KEY =
  'bandsprint_practice_10_21_draft_tombstones_v1';
export const PRACTICE_PAPER_DRAFTS_EVENT = 'bandsprint_practice_10_21_drafts_updated';
export const LAST_SELECTION_KEY = 'bandsprint_smart_last_selection_v1';

export interface SmartPaperAttempt {
  paperId: string;
  label: string;
  correct: number;
  total: number;
  band: number;
  completedAt: number;
}

export interface PracticePaperDraft {
  paperId: string;
  volume: number;
  edition: PaperEdition;
  testNumber: 1 | 2 | 3 | 4;
  skill: PaperSkill;
  fullLength: boolean;
  answers: Record<string, string>;
  checkedMap: Record<string, boolean>;
  flaggedMap: Record<string, boolean>;
  activeSectionIdx: number;
  secondsLeft: number;
  notes: string;
  answeredCount: number;
  totalQuestions: number;
  updatedAt: number;
}

export interface LastPaperSelection {
  volume: number;
  edition: PaperEdition;
  testNumber: 1 | 2 | 3 | 4;
  skill: PaperSkill;
  fullLength: boolean;
  updatedAt: number;
}

export interface PaperProgressMeta {
  paperId: string;
  attempts: number;
  bestCorrect: number;
  total: number;
  bestBand: number;
  lastAttemptAt: number;
  needsRetry: boolean;
}

export interface SmartRecommendation {
  volume: number;
  edition: PaperEdition;
  testNumber: 1 | 2 | 3 | 4;
  reason: string;
  mode: 'retry' | 'next';
  bestBand?: number;
}

export function loadSmartPaperAttempts(): SmartPaperAttempt[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(PRACTICE_10_21_ATTEMPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SmartPaperAttempt[]) : [];
  } catch {
    return [];
  }
}

export function saveSmartPaperAttempt(record: SmartPaperAttempt): SmartPaperAttempt[] {
  const next = [record, ...loadSmartPaperAttempts()].slice(0, 80);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(PRACTICE_10_21_ATTEMPTS_KEY, JSON.stringify(next));
    } catch {}
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PRACTICE_10_21_ATTEMPTS_EVENT, { detail: next }));
  }
  return next;
}

export function makePaperId(
  volume: number,
  edition: PaperEdition,
  testNumber: 1 | 2 | 3 | 4,
  skill: PaperSkill
): string {
  return `paper_${volume}_${edition === 'Academic' ? 'ac' : 'gt'}_t${testNumber}_${skill}`;
}

export function makeDraftStorageKey(paperId: string, fullLength: boolean): string {
  return `${paperId}_${fullLength ? '40' : '12'}`;
}

export function sanitizePracticePaperDraft(raw: unknown): PracticePaperDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const paperId = String(d.paperId || '').slice(0, 64);
  if (!paperId) return null;

  const volume = Math.min(21, Math.max(10, Math.round(Number(d.volume) || 21)));
  const edition: PaperEdition = d.edition === 'General Training' ? 'General Training' : 'Academic';
  const rawTest = Math.round(Number(d.testNumber) || 1);
  const testNumber = (rawTest >= 1 && rawTest <= 4 ? rawTest : 1) as 1 | 2 | 3 | 4;
  const skill: PaperSkill = d.skill === 'reading' ? 'reading' : 'listening';
  const fullLength = Boolean(d.fullLength);

  const answers: Record<string, string> = {};
  if (d.answers && typeof d.answers === 'object') {
    for (const [k, v] of Object.entries(d.answers as Record<string, unknown>).slice(0, 45)) {
      const cleanVal = String(v ?? '').slice(0, 120);
      if (cleanVal.length > 0) {
        answers[String(k).slice(0, 64)] = cleanVal;
      }
    }
  }

  const checkedMap: Record<string, boolean> = {};
  if (d.checkedMap && typeof d.checkedMap === 'object') {
    for (const [k, v] of Object.entries(d.checkedMap as Record<string, unknown>).slice(0, 45)) {
      if (v) checkedMap[String(k).slice(0, 64)] = true;
    }
  }

  const flaggedMap: Record<string, boolean> = {};
  if (d.flaggedMap && typeof d.flaggedMap === 'object') {
    for (const [k, v] of Object.entries(d.flaggedMap as Record<string, unknown>).slice(0, 45)) {
      if (v) flaggedMap[String(k).slice(0, 64)] = true;
    }
  }

  const totalQuestions = Math.min(40, Math.max(1, Math.round(Number(d.totalQuestions) || (fullLength ? 40 : 12))));
  const answeredCount = Math.min(
    totalQuestions,
    Math.max(
      0,
      Object.values(answers).filter((v) => v.trim().length > 0).length
    )
  );

  return {
    paperId,
    volume,
    edition,
    testNumber,
    skill,
    fullLength,
    answers,
    checkedMap,
    flaggedMap,
    activeSectionIdx: Math.min(3, Math.max(0, Math.round(Number(d.activeSectionIdx) || 0))),
    secondsLeft: Math.min(7200, Math.max(0, Math.round(Number(d.secondsLeft) || 0))),
    notes: String(d.notes || '').slice(0, 2000),
    answeredCount,
    totalQuestions,
    updatedAt: Math.max(0, Number(d.updatedAt) || Date.now()),
  };
}

export function sanitizeDraftMap(raw: unknown): Record<string, PracticePaperDraft> {
  if (!raw || typeof raw !== 'object') return {};
  const collected: Array<[string, PracticePaperDraft]> = [];
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 20)) {
    const clean = sanitizePracticePaperDraft(v);
    if (!clean) continue;
    const key = String(k || makeDraftStorageKey(clean.paperId, clean.fullLength)).slice(0, 72);
    collected.push([key, clean]);
  }
  collected.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  return Object.fromEntries(collected.slice(0, 8));
}

/**
 * Paper-draft deletion tombstones: draftKey -> deletedAt. Draft maps
 * merge by union across devices, so without tombstones a cleared
 * draft re-uploads from any stale device (reaudit 2027-01-01 P1-2).
 * A draft only survives its tombstone if edited after the deletion.
 */
export type PaperDraftTombstones = Record<string, number>;

export const PAPER_DRAFT_TOMBSTONE_CAP = 32;

export function sanitizePaperDraftTombstones(raw: unknown): PaperDraftTombstones {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries: Array<[string, number]> = [];
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const deletedAt = typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
    const key = String(k || '').slice(0, 72);
    if (key && deletedAt) entries.push([key, deletedAt]);
  }
  entries.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(entries.slice(0, PAPER_DRAFT_TOMBSTONE_CAP));
}

export function mergePaperDraftTombstones(
  a: PaperDraftTombstones,
  b: PaperDraftTombstones
): PaperDraftTombstones {
  const merged: PaperDraftTombstones = { ...sanitizePaperDraftTombstones(a) };
  for (const [k, v] of Object.entries(sanitizePaperDraftTombstones(b))) {
    merged[k] = Math.max(merged[k] ?? 0, v);
  }
  return sanitizePaperDraftTombstones(merged);
}

export function applyPaperDraftTombstones(
  drafts: Record<string, PracticePaperDraft>,
  tombstones: PaperDraftTombstones
): Record<string, PracticePaperDraft> {
  const clean = sanitizePaperDraftTombstones(tombstones);
  if (Object.keys(clean).length === 0) return drafts;
  return Object.fromEntries(
    Object.entries(drafts).filter(([key, draft]) => {
      const deletedAt = clean[key];
      return deletedAt === undefined || draft.updatedAt > deletedAt;
    })
  );
}

export function loadPaperDraftTombstones(): PaperDraftTombstones {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(PRACTICE_PAPER_DRAFT_TOMBSTONES_KEY);
    return raw ? sanitizePaperDraftTombstones(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function writePaperDraftTombstones(
  tombstones: PaperDraftTombstones
): PaperDraftTombstones {
  const clean = sanitizePaperDraftTombstones(tombstones);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(PRACTICE_PAPER_DRAFT_TOMBSTONES_KEY, JSON.stringify(clean));
    } catch {}
  }
  return clean;
}

export function loadPracticePaperDrafts(): Record<string, PracticePaperDraft> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(PRACTICE_PAPER_DRAFTS_KEY);
    if (!raw) return {};
    return applyPaperDraftTombstones(
      sanitizeDraftMap(JSON.parse(raw)),
      loadPaperDraftTombstones()
    );
  } catch {
    return {};
  }
}

export function writePracticePaperDraftsMap(
  map: Record<string, PracticePaperDraft>,
  opts?: { silent?: boolean }
): Record<string, PracticePaperDraft> {
  const clean = applyPaperDraftTombstones(
    sanitizeDraftMap(map),
    loadPaperDraftTombstones()
  );
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(PRACTICE_PAPER_DRAFTS_KEY, JSON.stringify(clean));
    } catch {}
  }
  if (!opts?.silent && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PRACTICE_PAPER_DRAFTS_EVENT, { detail: clean }));
  }
  return clean;
}

export function getPracticePaperDraft(
  paperId: string,
  fullLength?: boolean
): PracticePaperDraft | null {
  const all = loadPracticePaperDrafts();
  if (typeof fullLength === 'boolean') {
    return all[makeDraftStorageKey(paperId, fullLength)] || null;
  }
  const exact40 = all[makeDraftStorageKey(paperId, true)];
  const exact12 = all[makeDraftStorageKey(paperId, false)];
  if (exact40 && exact12) {
    return exact40.updatedAt >= exact12.updatedAt ? exact40 : exact12;
  }
  return exact40 || exact12 || null;
}

export function savePracticePaperDraft(draft: PracticePaperDraft): Record<string, PracticePaperDraft> {
  const clean = sanitizePracticePaperDraft(draft);
  if (!clean) return loadPracticePaperDrafts();
  const current = loadPracticePaperDrafts();
  const key = makeDraftStorageKey(clean.paperId, clean.fullLength);
  return writePracticePaperDraftsMap({
    ...current,
    [key]: { ...clean, updatedAt: clean.updatedAt || Date.now() },
  });
}

export function clearPracticePaperDraft(
  paperId: string,
  fullLength?: boolean
): Record<string, PracticePaperDraft> {
  const current = { ...loadPracticePaperDrafts() };
  const keys =
    typeof fullLength === 'boolean'
      ? [makeDraftStorageKey(paperId, fullLength)]
      : [makeDraftStorageKey(paperId, true), makeDraftStorageKey(paperId, false)];
  // Tombstone first (persisted + synced via smartPracticeProgress),
  // so a stale device cannot re-upload the cleared draft.
  const deletedAt = Date.now();
  const tombstones = loadPaperDraftTombstones();
  for (const key of keys) {
    delete current[key];
    tombstones[key] = Math.max(tombstones[key] ?? 0, deletedAt);
  }
  writePaperDraftTombstones(tombstones);
  return writePracticePaperDraftsMap(current);
}

export function sanitizeLastPaperSelection(raw: unknown): LastPaperSelection | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  const volume = Math.min(21, Math.max(10, Math.round(Number(s.volume) || 21)));
  const edition: PaperEdition = s.edition === 'General Training' ? 'General Training' : 'Academic';
  const rawTest = Math.round(Number(s.testNumber) || 1);
  const testNumber = (rawTest >= 1 && rawTest <= 4 ? rawTest : 1) as 1 | 2 | 3 | 4;
  const skill: PaperSkill = s.skill === 'reading' ? 'reading' : 'listening';
  return {
    volume,
    edition,
    testNumber,
    skill,
    fullLength: Boolean(s.fullLength),
    updatedAt: Math.max(0, Number(s.updatedAt) || 0),
  };
}

export function loadLastPaperSelection(): LastPaperSelection | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LAST_SELECTION_KEY);
    if (!raw) return null;
    return sanitizeLastPaperSelection(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveLastPaperSelection(
  selection: Omit<LastPaperSelection, 'updatedAt'> & { updatedAt?: number },
  opts?: { silent?: boolean }
): LastPaperSelection {
  const clean: LastPaperSelection = {
    volume: Math.min(21, Math.max(10, Math.round(selection.volume || 21))),
    edition: selection.edition === 'General Training' ? 'General Training' : 'Academic',
    testNumber: ([1, 2, 3, 4].includes(selection.testNumber) ? selection.testNumber : 1) as 1 | 2 | 3 | 4,
    skill: selection.skill === 'reading' ? 'reading' : 'listening',
    fullLength: Boolean(selection.fullLength),
    updatedAt: selection.updatedAt || Date.now(),
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(LAST_SELECTION_KEY, JSON.stringify(clean));
    } catch {}
  }
  if (!opts?.silent && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PRACTICE_PAPER_DRAFTS_EVENT, { detail: { lastSelection: clean } }));
  }
  return clean;
}

export function indexProgressByPaperId(
  attempts: SmartPaperAttempt[]
): Record<string, PaperProgressMeta> {
  const map: Record<string, PaperProgressMeta> = {};
  for (const a of attempts) {
    const prev = map[a.paperId];
    if (!prev) {
      map[a.paperId] = {
        paperId: a.paperId,
        attempts: 1,
        bestCorrect: a.correct,
        total: a.total,
        bestBand: a.band,
        lastAttemptAt: a.completedAt,
        needsRetry: a.band < 6.5,
      };
    } else {
      const bestBand = Math.max(prev.bestBand, a.band);
      map[a.paperId] = {
        paperId: a.paperId,
        attempts: prev.attempts + 1,
        bestCorrect: Math.max(prev.bestCorrect, a.correct),
        total: a.total,
        bestBand,
        lastAttemptAt: Math.max(prev.lastAttemptAt, a.completedAt),
        needsRetry: bestBand < 6.5,
      };
    }
  }
  return map;
}

export function getVolumeDifficultyTier(
  volume: number
): 'foundation' | 'standard' | 'contemporary' {
  if (volume >= 19) return 'contemporary';
  if (volume >= 15) return 'standard';
  return 'foundation';
}

export function getVolumeYear(volume: number): number {
  return 2005 + volume; // Vol 10 = 2015 ... Vol 21 = 2026
}

export function getVolumeTopicPreview(
  volume: number,
  edition: PaperEdition,
  testNumber: 1 | 2 | 3 | 4,
  skill: PaperSkill
): string {
  const paper = buildPracticePaper(volume, edition, testNumber, skill);
  const firstTitle = paper.sections[0]?.title.replace(/^(Part|Passage|Section)\s+\d+:\s*/i, '') || '';
  const secondTitle = paper.sections[1]?.title.replace(/^(Part|Passage|Section)\s+\d+:\s*/i, '') || '';
  return [firstTitle, secondTitle].filter(Boolean).join(' · ');
}

export function computeSmartNextPaper(
  attempts: SmartPaperAttempt[],
  skill: PaperSkill,
  edition: PaperEdition
): SmartRecommendation {
  const progressMap = indexProgressByPaperId(attempts);

  // 1. Prioritize weakest retry candidate (< Band 6.5)
  let weakest: { vol: number; test: 1 | 2 | 3 | 4; band: number } | null = null;
  for (const vol of PRACTICE_VOLUME_LIST) {
    for (const test of [1, 2, 3, 4] as const) {
      const meta = progressMap[makePaperId(vol, edition, test, skill)];
      if (meta && meta.needsRetry) {
        if (!weakest || meta.bestBand < weakest.band) {
          weakest = { vol, test, band: meta.bestBand };
        }
      }
    }
  }

  if (weakest) {
    return {
      volume: weakest.vol,
      edition,
      testNumber: weakest.test,
      mode: 'retry',
      bestBand: weakest.band,
      reason: `Lowest recent score (Band ${weakest.band.toFixed(1)}) — retry to lock in Band 6.5+`,
    };
  }

  // 2. Otherwise recommend newest untried paper from Vol 21 -> Vol 10
  for (const vol of PRACTICE_VOLUME_LIST) {
    for (const test of [1, 2, 3, 4] as const) {
      if (!progressMap[makePaperId(vol, edition, test, skill)]) {
        return {
          volume: vol,
          edition,
          testNumber: test,
          mode: 'next',
          reason:
            vol >= 19
              ? 'Next rotation set for exam-day readiness'
              : `Next unattempted paper in Volume ${vol}`,
        };
      }
    }
  }

  return {
    volume: 21,
    edition,
    testNumber: 1,
    mode: 'next',
    reason: 'All papers attempted — replay Volume 21 Test 1 to raise your peak Band',
  };
}
