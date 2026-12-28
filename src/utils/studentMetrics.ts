/**
 * BandSprint - Unified Student Metrics Derivation & React Hook
 *
 * Single shared source of truth for:
 * 1. Current streak
 * 2. Weekly XP
 * 3. Per-skill estimated band (with explicit "Not assessed" when no attempt exists)
 * 4. Mistake Vault due count
 * 5. Readiness status, percentage, and plain-words basis label
 */

import { useState, useEffect } from 'react';
import { DiagnosticSkill, loadDiagnosticResult } from '../services/diagnosticResultStore';
import { getStreakState, getWeeklyXp } from '../services/streakService';
import { getMistakes, getDueMistakes } from './vaultStorage';
import { aggregateExamHistory } from './historyAggregation';
import { ExamHistoryRecord } from '../types';
import { normalizeCompletedDiagnosticScores } from './scorePredictor';
import { roundOfficialIELTSBand } from './scoringIntegrity';

export interface StudentSkillMetric {
  skill: DiagnosticSkill;
  label: string;
  hasAssessedAttempt: boolean;
  estimatedBand: number | null;
  displayBand: string;
  sourceLabel: string;
  unresolvedMistakeCount: number;
}

export interface StudentMetricsResult {
  currentStreak: number;
  weeklyXp: number;
  mistakeVaultDueCount: number;
  totalMistakeCount: number;
  hasDiagnostic: boolean;
  hasFullMock: boolean;
  completedFullMockCount: number;
  overallEstimate: number | null;
  targetBand: number;
  skillMetrics: Record<DiagnosticSkill, StudentSkillMetric>;
  orderedSkillMetrics: StudentSkillMetric[];
  weakestSkill: StudentSkillMetric | null;
  readinessStatus: 'ready' | 'awaiting_baseline';
  readinessPercentage: number | null;
  readinessBasisText: string;
}

const SKILL_LABELS: Record<DiagnosticSkill, string> = {
  listening: 'Listening',
  reading: 'Reading',
  writing: 'Writing',
  speaking: 'Speaking'
};

export function getStudentMetrics(): StudentMetricsResult {
  const streak = getStreakState();
  const weeklyXp = getWeeklyXp(streak);
  const mistakes = getMistakes();
  const dueMistakes = getDueMistakes();
  const diagnostic = loadDiagnosticResult();
  const normDiag = normalizeCompletedDiagnosticScores(diagnostic);

  let examHistory: ExamHistoryRecord[] = [];
  if (typeof localStorage !== 'undefined') {
    try {
      const rawHistory = localStorage.getItem('bandsprint_exam_history_v1');
      if (rawHistory) {
        const parsed = JSON.parse(rawHistory);
        if (Array.isArray(parsed)) {
          examHistory = parsed;
        }
      }
    } catch {}
  }

  const agg = aggregateExamHistory(examHistory);
  const targetBand = normDiag?.targetBand ?? 7.5;

  const hasDiagnostic = normDiag !== null;
  const hasFullMock = agg.overall.latest !== null;
  const completedFullMockCount = agg.completedFullMockCount;

  const mistakeCounts: Record<DiagnosticSkill, number> = {
    listening: 0,
    reading: 0,
    writing: 0,
    speaking: 0
  };
  for (const m of mistakes) {
    if (m && !m.mastered && m.module in mistakeCounts) {
      mistakeCounts[m.module as DiagnosticSkill]++;
    }
  }

  const skillKeys: DiagnosticSkill[] = ['listening', 'reading', 'writing', 'speaking'];
  const skillMetricsMap = {} as Record<DiagnosticSkill, StudentSkillMetric>;
  const skillBandsForOverall: number[] = [];

  let assessedSkillCount = 0;

  for (const skill of skillKeys) {
    const hist = agg.skills[skill];
    const hasHistoryAttempt = hist.latest !== null;
    const hasDiagAttempt = normDiag !== null;

    const hasAssessedAttempt = hasHistoryAttempt || hasDiagAttempt;

    let estimatedBand: number | null = null;
    let sourceLabel = 'Not assessed';

    if (hasHistoryAttempt && hist.latest !== null) {
      estimatedBand = hist.latest;
      sourceLabel = 'Exam History / Mock';
      assessedSkillCount++;
      skillBandsForOverall.push(estimatedBand);
    } else if (hasDiagAttempt && normDiag) {
      estimatedBand = normDiag.scores[skill];
      sourceLabel = '10-Min Diagnostic';
      assessedSkillCount++;
      skillBandsForOverall.push(estimatedBand);
    }

    skillMetricsMap[skill] = {
      skill,
      label: SKILL_LABELS[skill],
      hasAssessedAttempt,
      estimatedBand,
      displayBand: estimatedBand !== null ? `Band ${estimatedBand.toFixed(1)}` : 'Not assessed',
      sourceLabel,
      unresolvedMistakeCount: mistakeCounts[skill]
    };
  }

  const orderedSkillMetrics = skillKeys.map((s) => skillMetricsMap[s]).sort((a, b) => {
    if (a.estimatedBand === null && b.estimatedBand !== null) return 1;
    if (a.estimatedBand !== null && b.estimatedBand === null) return -1;
    if (a.estimatedBand !== null && b.estimatedBand !== null && a.estimatedBand !== b.estimatedBand) {
      return a.estimatedBand - b.estimatedBand;
    }
    return 0;
  });

  const weakestSkill = orderedSkillMetrics.find((s) => s.hasAssessedAttempt) || null;

  let overallEstimate: number | null = null;
  if (skillBandsForOverall.length > 0) {
    const sum = skillBandsForOverall.reduce((a, b) => a + b, 0);
    overallEstimate = roundOfficialIELTSBand(sum / skillBandsForOverall.length);
  } else if (hasFullMock && agg.overall.latest !== null) {
    overallEstimate = agg.overall.latest;
  }

  let readinessBasisText = 'Complete a diagnostic or full mock to see your readiness';
  let readinessPercentage: number | null = null;
  let status: 'ready' | 'awaiting_baseline' = 'awaiting_baseline';

  if (!hasDiagnostic && !hasFullMock && assessedSkillCount === 0) {
    status = 'awaiting_baseline';
    readinessPercentage = null;
    readinessBasisText = 'Complete a diagnostic or full mock to see your readiness';
  } else {
    status = 'ready';
    if (overallEstimate !== null) {
      readinessPercentage = Math.min(100, Math.max(15, Math.round((overallEstimate / targetBand) * 100)));
    } else {
      readinessPercentage = 65;
    }

    if (hasFullMock && completedFullMockCount > 0) {
      readinessBasisText = completedFullMockCount > 1
        ? `based on your diagnostic + ${completedFullMockCount} full mock tests`
        : 'based on your diagnostic + full mock test';
    } else if (hasDiagnostic) {
      readinessBasisText = assessedSkillCount > 1
        ? `based on your 10-min diagnostic + ${assessedSkillCount} skill practices`
        : 'based on your 10-min diagnostic baseline';
    } else {
      readinessBasisText = 'based on recent practice mock history';
    }
  }

  return {
    currentStreak: streak.currentStreak,
    weeklyXp,
    mistakeVaultDueCount: dueMistakes.length,
    totalMistakeCount: mistakes.filter((m) => !m.mastered).length,
    hasDiagnostic,
    hasFullMock,
    completedFullMockCount,
    overallEstimate,
    targetBand,
    skillMetrics: skillMetricsMap,
    orderedSkillMetrics,
    weakestSkill,
    readinessStatus: status,
    readinessPercentage,
    readinessBasisText
  };
}

export function useStudentMetrics(): StudentMetricsResult {
  const [metrics, setMetrics] = useState<StudentMetricsResult>(() => getStudentMetrics());

  useEffect(() => {
    const update = () => {
      setMetrics(getStudentMetrics());
    };
    window.addEventListener('bandsprint_streak_updated', update);
    window.addEventListener('vault_updated', update);
    window.addEventListener('ielts_mistakes_updated', update);
    window.addEventListener('bandsprint_diagnostic_saved', update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener('bandsprint_streak_updated', update);
      window.removeEventListener('vault_updated', update);
      window.removeEventListener('ielts_mistakes_updated', update);
      window.removeEventListener('bandsprint_diagnostic_saved', update);
      window.removeEventListener('storage', update);
    };
  }, []);

  return metrics;
}
