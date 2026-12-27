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
  Trash2,
  Server,
} from 'lucide-react';
import { exportAllUserData, getCurrentUser, deleteUserAccount, BACKUP_SCOPE_LABEL } from '../../utils/userStorage';
import { getMistakes } from '../../utils/vaultStorage';
import { loadSpellingProgress } from '../../utils/spellingProgressStore';
import { loadVocabProgress } from '../../utils/vocabProgressStore';
import { firebaseSyncService } from '../../services/firebaseSyncService';
import { logoutCandidate } from '../../services/authService';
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

  const [serverExportState, setServerExportState] = useState<'idle' | 'working'>('idle');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteState, setDeleteState] = useState<'idle' | 'working' | 'done'>('idle');
  const [deleteMessage, setDeleteMessage] = useState('');

  // Full export: server-store account records + this device's local
  // backup in one file, each labelled with its own scope.
  const handleDownloadServerExport = async () => {
    if (serverExportState === 'working') return;
    setServerExportState('working');
    try {
      const res = await fetch('/api/account/export', {
        credentials: 'same-origin',
        signal: AbortSignal.timeout(20_000)
      });
      if (res.status === 401) {
        onShowToast('Sign in first — server account export needs your signed-in account.');
        return;
      }
      if (!res.ok) throw new Error(`export ${res.status}`);
      const serverData = await res.json();
      let deviceData: unknown = null;
      try { deviceData = JSON.parse(exportAllUserData()); } catch { /* local part optional */ }
      const stamp = new Date().toISOString().slice(0, 10);
      triggerFileDownload(
        JSON.stringify({ exportedAt: new Date().toISOString(), serverAccount: serverData, deviceBackup: deviceData }, null, 2),
        `bandsprint-full-export-${stamp}.json`,
        'application/json;charset=utf-8'
      );
      soundManager.playSuccess();
      onShowToast('Downloaded full export (server account + this device; no passwords or tokens).');
    } catch {
      onShowToast('Could not export server account data right now. Local backup above still works.');
    } finally {
      setServerExportState('idle');
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteState === 'working' || deleteConfirmText.trim() !== 'DELETE') return;
    setDeleteState('working');
    setDeleteMessage('');
    try {
      // 1) Firestore-synced study data first, while the Firebase
      //    identity can still authorise its own deletion.
      const cloud = await firebaseSyncService.deleteCloudUserData();
      // 2) Server account + records; revokes every session.
      const res = await fetch('/api/account', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation: 'DELETE' }),
        signal: AbortSignal.timeout(20_000)
      });
      if (res.status === 401) {
        setDeleteState('idle');
        setDeleteMessage('You are not signed in to a server account on this device, so there is no server account to delete here.');
        return;
      }
      if (!res.ok) throw new Error(`delete ${res.status}`);
      const body = await res.json().catch(() => ({}));
      // 3) Local sign-out + this device's profile for the account.
      const localUser = getCurrentUser();
      await firebaseSyncService.signOut().catch(() => {});
      // Also clear the stored Supabase session so it cannot silently
      // re-bridge into a fresh account after deletion.
      await logoutCandidate().catch(() => {});
      if (localUser?.id) deleteUserAccount(localUser.id);
      setDeleteState('done');
      setDeleteMessage(
        `${body?.note || 'Server account deleted.'} ${cloud.detail} ` +
        'Device-only study stores (drafts, vocab, vault) remain in this browser until you clear site data.'
      );
      onShowToast('Account deleted. You have been signed out.');
    } catch {
      setDeleteState('idle');
      setDeleteMessage('Account deletion did not complete. Nothing was confirmed deleted — check your connection and try again.');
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

          <button
            type="button"
            data-testid="export-server-account-btn"
            onClick={handleDownloadServerExport}
            disabled={serverExportState === 'working'}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#D3DDDA] dark:hover:bg-[#17302C] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0F4C45] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 transition"
          >
            {serverExportState === 'working'
              ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
              : <Server className="w-3.5 h-3.5 text-[#F4A62A]" />}
            <span>Export Full Account Data</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-[#566664] dark:text-slate-400 tabular-nums">
          <ShieldCheck className="w-3.5 h-3.5 text-[#1F8A70]" />
          <span>{lastBackupAt ? `Last backup: ${lastBackupAt}` : 'No local backup downloaded yet'}</span>
        </div>
      </div>

      <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/20 p-4 space-y-3">
        <div className="space-y-1">
          <h4 className="text-sm font-bold text-red-800 dark:text-red-200 inline-flex items-center gap-1.5">
            <Trash2 className="w-4 h-4" /> Delete account &amp; server data
          </h4>
          <p className="text-xs leading-relaxed text-red-900/80 dark:text-red-200/80">
            Permanently erases your BandSprint server account and its records, deletes
            cloud-synced study data, and signs you out everywhere. It does not delete your
            Google/Firebase/Supabase sign-in identity or AI-provider processing logs, and
            rotating server backups age out on rotation. Signing in again with the same
            provider creates a fresh, empty account. Export first if you want a copy.
          </p>
        </div>
        {deleteState === 'done' ? (
          <p data-testid="delete-account-done" className="text-xs leading-relaxed text-red-900 dark:text-red-100">{deleteMessage}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-bold text-red-800 dark:text-red-200" htmlFor="delete-account-confirm">
              Type DELETE to confirm
            </label>
            <input
              id="delete-account-confirm"
              data-testid="delete-account-confirm-input"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              autoComplete="off"
              className="min-h-[40px] px-3 rounded-xl border border-red-300 dark:border-red-800 bg-white dark:bg-[#0B1514] text-sm font-mono text-slate-900 dark:text-white"
              placeholder="DELETE"
            />
            <button
              type="button"
              data-testid="delete-account-btn"
              onClick={handleDeleteAccount}
              disabled={deleteState === 'working' || deleteConfirmText.trim() !== 'DELETE'}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer transition"
            >
              {deleteState === 'working'
                ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                : <Trash2 className="w-3.5 h-3.5" />}
              <span>Delete my account</span>
            </button>
          </div>
        )}
        {deleteMessage && deleteState !== 'done' && (
          <p className="text-xs leading-relaxed text-red-900 dark:text-red-100">{deleteMessage}</p>
        )}
      </div>
    </section>
  );
};
