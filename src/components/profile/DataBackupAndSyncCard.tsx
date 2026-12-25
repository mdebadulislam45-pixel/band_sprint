import React, { useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Download,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  ShieldCheck,
  AlertCircle,
} from 'lucide-react';
import { exportAllUserData, getCurrentUser, BACKUP_SCOPE_LABEL } from '../../utils/userStorage';
import { getMistakes } from '../../utils/vaultStorage';
import { loadSpellingProgress } from '../../utils/spellingProgressStore';
import { loadVocabProgress } from '../../utils/vocabProgressStore';
import { firebaseSyncService } from '../../services/firebaseSyncService';
import { soundManager } from '../../utils/audioEffects';
import { getStreakState } from '../../services/streakService';
import {
  deriveActivitySummary,
  deriveVaultCounts,
  deriveVocabMastered,
  isSampleMistake,
  resolveTargetBand
} from '../../utils/studentNumbers';
import { loadDailySprintProgress } from '../../utils/dailySprintProgressStore';
import { loadDiagnosticResult } from '../../services/diagnosticResultStore';
import { loadOnboardingSurvey } from '../../services/onboardingSurveyStore';

interface DataBackupAndSyncCardProps {
  onShowToast: (msg: string) => void;
}

const LAST_BACKUP_KEY = 'bandsprint_last_backup_at_v1';

function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  // Guard against spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function buildProgressCsvReport(): string {
  const user = getCurrentUser();
  // Seeded samples are not the learner's mistakes: never exported or
  // counted as theirs (same scope as every vault count in the UI).
  const mistakes = getMistakes().filter((m) => !isSampleMistake(m));
  const spelling = loadSpellingProgress();
  const vocab = loadVocabProgress();
  const vocabMastered = deriveVocabMastered(
    vocab.masteredVocabIds,
    loadDailySprintProgress().masteredVocabIds
  );
  const target = resolveTargetBand({
    diagnostic: loadDiagnosticResult()?.targetBand,
    profile: user?.progress?.targetBand,
    survey: loadOnboardingSurvey()?.targetBand
  });
  const examHistory = Array.isArray(user?.progress?.examHistory)
    ? user.progress.examHistory
    : [];

  const rows: string[][] = [
    ['Section', 'Date', 'Module / Item', 'Score / Status', 'Details'],
    [
      'Summary',
      new Date().toISOString().slice(0, 10),
      'Account Overview',
      target.isDefault ? 'Target Band not set' : `Target Band ${target.band.toFixed(1)}`,
      `Streak: ${deriveActivitySummary({ streakState: getStreakState(), examHistory }).streakDays}d | Spelling Mastered: ${spelling.masteredWords.length} | Vocab Mastered: ${vocabMastered.total} (deck + Daily Sprint) | Mistakes Logged: ${deriveVaultCounts(mistakes).total}`,
    ],
  ];

  for (const exam of examHistory) {
    rows.push([
      'Mock Test',
      exam?.timestamp ? new Date(exam.timestamp).toISOString().slice(0, 10) : '',
      exam?.examType || 'IELTS Mock',
      exam?.overallBand != null ? String(exam.overallBand) : '',
      `Score: ${exam?.correctCount ?? 0}/${exam?.totalQuestions ?? 0} | Words: ${exam?.wordCount ?? 0}`,
    ]);
  }

  for (const m of mistakes) {
    rows.push([
      'Mistake Vault',
      m?.timestamp ? new Date(m.timestamp).toISOString().slice(0, 10) : '',
      m?.module || 'general',
      m?.mastered ? 'Mastered' : 'Pending Review',
      `${m?.title || ''}${m?.correctAnswer ? ` -> ${m.correctAnswer}` : ''}`,
    ]);
  }

  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

function triggerFileDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const DataBackupAndSyncCard: React.FC<DataBackupAndSyncCardProps> = ({
  onShowToast,
}) => {
  const [syncState, setSyncState] = useState<'idle' | 'checking' | 'ok' | 'offline'>('idle');
  const [syncSummary, setSyncSummary] = useState<string>('');
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => {
    if (typeof localStorage === 'undefined') return null;
    try {
      return localStorage.getItem(LAST_BACKUP_KEY);
    } catch {
      return null;
    }
  });

  const handleCheckSync = async () => {
    if (syncState === 'checking') return;
    setSyncState('checking');
    soundManager.playBeep(560, 0.03);

    try {
      const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
      if (!isOnline) {
        setSyncState('offline');
        setSyncSummary('You are currently offline, so cloud sync cannot be checked. Local study records remain in this browser.');
        onShowToast('Offline — cloud sync cannot be checked right now.');
        return;
      }

      const healthRes = await fetch('/api/health', {
        method: 'GET',
        signal: AbortSignal.timeout(8_000)
      }).catch((): null => null);
      const user = getCurrentUser();
      const vault = deriveVaultCounts(getMistakes());
      const spelling = loadSpellingProgress();
      const vocabMastered = deriveVocabMastered(
        loadVocabProgress().masteredVocabIds,
        loadDailySprintProgress().masteredVocabIds
      );

      // Real check only: ask Firebase sync to read this account's cloud
      // profile from the server. No fake push, no success claim unless
      // the cloud actually answered for the signed-in account.
      const cloud = user?.id
        ? await firebaseSyncService.checkCloudSync()
        : {
            status: 'signed-out' as const,
            detail: 'Not signed in; records are local only.'
          };
      const serverNote = healthRes?.ok
        ? 'App server reachable.'
        : 'App server not reachable from here.';

      setSyncState(cloud.status === 'ok' ? 'ok' : 'offline');
      setSyncSummary(
        `${cloud.detail} ${serverNote} Local records on this device: ${vault.total} vault items (${vault.due} due now), ${spelling.masteredWords.length} mastered spellings, ${vocabMastered.total} vocab words mastered (deck + Daily Sprint).`
      );
      if (cloud.status === 'ok') {
        soundManager.playSuccess();
        onShowToast('Cloud sync verified for your signed-in account.');
      } else {
        onShowToast(
          cloud.status === 'signed-out'
            ? 'Cloud sync is not active — local records only.'
            : 'Cloud sync unavailable right now — local records remain on this device.'
        );
      }
    } catch {
      setSyncState('offline');
      setSyncSummary('Could not reach remote sync service. Local data remains safe.');
      onShowToast('Sync check failed — local records remain safe.');
    }
  };

  const handleDownloadJson = () => {
    try {
      const jsonStr = exportAllUserData();
      const stamp = new Date().toISOString().slice(0, 10);
      triggerFileDownload(
        jsonStr,
        `bandsprint-backup-${stamp}.json`,
        'application/json;charset=utf-8'
      );
      const ts = new Date().toLocaleString();
      setLastBackupAt(ts);
      try {
        localStorage.setItem(LAST_BACKUP_KEY, ts);
      } catch {}
      soundManager.playSuccess();
      onShowToast('Downloaded account JSON backup (profile and progress; no passwords).');
    } catch {
      onShowToast('Could not generate JSON backup right now.');
    }
  };

  const handleDownloadCsv = () => {
    try {
      const csv = buildProgressCsvReport();
      const stamp = new Date().toISOString().slice(0, 10);
      triggerFileDownload(
        `\uFEFF${csv}`,
        `bandsprint-progress-${stamp}.csv`,
        'text/csv;charset=utf-8'
      );
      const ts = new Date().toLocaleString();
      setLastBackupAt(ts);
      try {
        localStorage.setItem(LAST_BACKUP_KEY, ts);
      } catch {}
      soundManager.playSuccess();
      onShowToast('Downloaded CSV progress summary.');
    } catch {
      onShowToast('Could not generate CSV summary right now.');
    }
  };

  return (
    <section
      data-testid="data-backup-sync-card"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#D3DDDA]/70 dark:border-[#1F8A70]/25">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#0F4C45] dark:text-[#6EE7B7] font-bold">
            <Cloud className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>Cloud Sync Check &amp; Portable Backup</span>
          </div>
          <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
            Verify Sync Health or Export Your Study Records
          </h3>
          <p className="text-xs text-[#566664] dark:text-slate-400">
            {BACKUP_SCOPE_LABEL} The CSV is a spreadsheet-ready summary of mock tests, mistakes, spelling, and vocabulary progress. Attempt history is always saved on this device first; when you are signed in, each skill result also syncs to your cloud account. Signed out or offline, records stay local only.
          </p>
        </div>

        <button
          type="button"
          onClick={handleCheckSync}
          disabled={syncState === 'checking'}
          className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 transition"
        >
          {syncState === 'checking' ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Checking...</span>
            </>
          ) : (
            <>
              <RefreshCw className="w-3.5 h-3.5 text-[#F4A62A]" />
              <span>Check Sync Now</span>
            </>
          )}
        </button>
      </div>

      {syncSummary && (
        <div
          className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs leading-relaxed ${
            syncState === 'ok'
              ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200'
              : 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
          }`}
        >
          {syncState === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          )}
          <span>{syncSummary}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="export-json-backup-btn"
            onClick={handleDownloadJson}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#D3DDDA] dark:hover:bg-[#17302C] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0F4C45] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition"
          >
            <Download className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>Export Account JSON Backup</span>
          </button>

          <button
            type="button"
            data-testid="export-csv-summary-btn"
            onClick={handleDownloadCsv}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#D3DDDA] dark:hover:bg-[#17302C] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0F4C45] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>Export CSV Summary</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-[#566664] dark:text-slate-400 tabular-nums">
          <ShieldCheck className="w-3.5 h-3.5 text-[#1F8A70]" />
          <span>{lastBackupAt ? `Last backup: ${lastBackupAt}` : 'No local backup downloaded yet'}</span>
        </div>
      </div>
    </section>
  );
};
