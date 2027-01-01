import React, { useEffect, useMemo, useState } from 'react';
import {
  FileDown, Users, Share2, UserPlus, Accessibility, WifiOff, Trophy,
  Copy, RefreshCw, HardDriveDownload
} from 'lucide-react';
import { SwipeDeleteRow } from '../common/ReelEffects2';
import type { UserProfile } from '../../types';
import {
  AccessibilityPrefs, buildLeaderboard, decodeShareSummary, encodeShareSummary,
  loadAccessibilityPrefs, loadFriends, referralCodeFor, saveAccessibilityPrefs,
  saveFriends, ShareSummary, UI_STRINGS, upsertFriend
} from '../../utils/community';
import { aggregateExamHistory } from '../../utils/historyAggregation';
import { getStreakState } from '../../services/streakService';
import { deriveActivitySummary, plural } from '../../utils/studentNumbers';
import { getExamDateSnapshot } from '../../services/examDateStore';
import { exportAnalyticsReportPdf, exportScorecardPdf } from '../../utils/pdfExport';
import { useTheme, ThemeMode } from '../../context/ThemeContext';
import { saveLearnBanglaEnabled } from '../../utils/learnBanglaPreferenceStore';

interface Props {
  user?: UserProfile | null;
  onNavigate: (path: string) => void;
  onShowToast: (msg: string) => void;
}

const card = 'rounded-2xl border border-[#D3DDDA] dark:border-[#1E3330] bg-white dark:bg-[#11201E] p-4 sm:p-5 space-y-4';
const btn = 'min-h-[44px] px-4 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer';
const btnGhost = 'min-h-[44px] px-4 rounded-xl border border-[#0F4C45] text-[#0F4C45] dark:text-[#F4A62A] dark:border-[#F4A62A]/50 text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50';
const input = 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm text-slate-900 dark:text-white';

async function copyText(text: string, toast: (m: string) => void, label: string) {
  try {
    if (navigator.share) {
      await navigator.share({ title: 'BandSprint', text, url: text.startsWith('http') ? text : undefined });
      return;
    }
    throw new Error('no share');
  } catch {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label} copied.`);
    } catch {
      toast('Copy failed — select and copy the link manually.');
    }
  }
}

export const CommunityPage: React.FC<Props> = ({ user, onNavigate, onShowToast }) => {
  const { theme, setTheme } = useTheme();
  const [a11y, setA11y] = useState<AccessibilityPrefs>(() => loadAccessibilityPrefs());
  const t = UI_STRINGS[a11y.uiLanguage];
  const [friends, setFriends] = useState<ShareSummary[]>(() => loadFriends());
  const [importCode, setImportCode] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [offlineInfo, setOfflineInfo] = useState<string>('Checking…');
  const [sharedView, setSharedView] = useState<ShareSummary | null>(null);

  const history = user?.progress?.examHistory || [];
  const agg = useMemo(() => aggregateExamHistory(history), [history]);
  // Single streak source: the same derivation Barnaby/Home/Progress use,
  // refreshed live when study activity lands — not a raw mount-time read
  // of the stored counter that could disagree with every other page.
  const [streakTick, setStreakTick] = useState(0);
  useEffect(() => {
    const bump = () => setStreakTick((n) => n + 1);
    window.addEventListener('bandsprint_streak_updated', bump);
    window.addEventListener('focus', bump);
    return () => {
      window.removeEventListener('bandsprint_streak_updated', bump);
      window.removeEventListener('focus', bump);
    };
  }, []);
  const streak = useMemo(() => {
    void streakTick;
    const state = getStreakState();
    return {
      ...state,
      currentStreak: deriveActivitySummary({
        streakState: state,
        examHistory: user?.progress?.examHistory
      }).streakDays
    };
  }, [streakTick, user?.progress?.examHistory]);
  const examSnap = getExamDateSnapshot(user);
  const latestFullMock = useMemo(
    () => [...agg.evaluatedRecords].filter((r) => r.isCompletedFullMock)
      .sort((a, b) => b.record.timestamp - a.record.timestamp)[0] || null,
    [agg]
  );

  const selfSummary: ShareSummary = useMemo(() => ({
    v: 1,
    name: user?.name?.trim() || 'BandSprint learner',
    streakDays: streak.currentStreak,
    totalXp: streak.totalXp,
    latestOverallBand: agg.overall.latest,
    bestOverallBand: agg.overall.best,
    completedFullMocks: agg.completedFullMockCount,
    targetBand: user?.progress?.targetBand || null,
    daysUntilExam: examSnap.daysRemaining,
    generatedAt: Date.now()
  }), [user, streak, agg, examSnap.daysRemaining]);

  const leaderboard = useMemo(() => buildLeaderboard(selfSummary, friends), [selfSummary, friends]);
  const referralCode = referralCodeFor(user?.id, user?.name);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const referralLink = `${origin}/?ref=${referralCode}`;
  const shareLink = `${origin}/progress/community?share=${encodeShareSummary(selfSummary)}`;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('share');
    if (code) setSharedView(decodeShareSummary(code));
    const ref = params.get('ref');
    if (ref) {
      try { localStorage.setItem('bandsprint_referral_code', ref.slice(0, 32)); } catch { /* ignore */ }
    }
  }, []);

  const refreshOfflineInfo = async () => {
    const parts: string[] = [navigator.onLine ? 'Online' : 'Offline'];
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        parts.push(reg?.active ? 'App shell cached (offline-ready)' : 'Service worker not active yet');
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        parts.push(`${keys.length} cache store${keys.length === 1 ? '' : 's'}`);
      }
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        if (est.usage) parts.push(`${(est.usage / 1024 / 1024).toFixed(1)} MB stored on device`);
      }
    } catch { /* honest partial info */ }
    setOfflineInfo(parts.join(' · '));
  };
  useEffect(() => { void refreshOfflineInfo(); }, []);

  const updateA11y = (next: AccessibilityPrefs) => {
    const saved = saveAccessibilityPrefs(next);
    setA11y(saved);
    if (saved.uiLanguage === 'bn') saveLearnBanglaEnabled(true);
  };

  const downloadFullMockPdf = async () => {
    if (!latestFullMock) return;
    setPdfBusy(true);
    try {
      const r = latestFullMock;
      const name = await exportScorecardPdf({
        reportTitle: 'Full CD Mock Test Report',
        subtitle: 'Computer-delivered IELTS practice mock — not an official IELTS result',
        candidateName: selfSummary.name,
        candidateEmailOrId: user?.email || undefined,
        examMode: 'CD Exam Mock Test (full)',
        targetBand: selfSummary.targetBand || undefined,
        examDateLabel: examSnap.formattedDate,
        daysLeft: examSnap.daysRemaining,
        overallBand: r.overallBand,
        generatedDate: new Date(r.record.timestamp).toLocaleDateString('en-GB'),
        skills: [
          { label: 'Listening', band: r.listeningBand },
          { label: 'Reading', band: r.readingBand },
          { label: 'Writing', band: r.writingBand },
          { label: 'Speaking', band: r.speakingBand }
        ],
        summaryText: `Completed full mocks so far: ${agg.completedFullMockCount}. Best overall: ${agg.overall.best?.toFixed(1) ?? '—'}. Streak: ${plural(streak.currentStreak, 'day')}.`,
        recentAttempts: agg.evaluatedRecords.slice(-8).reverse().map((rec) => ({
          date: new Date(rec.record.timestamp).toLocaleDateString('en-GB'),
          title: rec.isCompletedFullMock ? 'Full CD mock' : rec.classification.replace(/_/g, ' '),
          detail: `L ${rec.listeningBand?.toFixed(1) ?? '—'} · R ${rec.readingBand?.toFixed(1) ?? '—'} · W ${rec.writingBand?.toFixed(1) ?? '—'} · S ${rec.speakingBand?.toFixed(1) ?? '—'}`,
          score: rec.overallBand !== null ? rec.overallBand.toFixed(1) : '—'
        }))
      });
      onShowToast(`Report downloaded: ${name}`);
    } catch {
      onShowToast('PDF generation failed in this browser.');
    } finally { setPdfBusy(false); }
  };

  const downloadAnalyticsPdf = async () => {
    setPdfBusy(true);
    try {
      const skillRows = (['listening', 'reading', 'writing', 'speaking'] as const).map((skill) => ({
        name: skill[0].toUpperCase() + skill.slice(1),
        latestBand: agg.skills[skill].latest,
        bestBand: agg.skills[skill].best,
        evaluatedCount: agg.skills[skill].sampleCount,
        attemptedCount: agg.skills[skill].sampleCount
      }));
      const name = await exportAnalyticsReportPdf({
        candidateName: selfSummary.name,
        candidateEmail: user?.email || undefined,
        selectedFormat: user?.progress?.intendedFormat || 'Academic',
        dateRangeLabel: 'All recorded attempts',
        latestBand: agg.overall.latest,
        latestModule: 'Overall',
        latestDate: agg.overall.latestTimestamp ? new Date(agg.overall.latestTimestamp).toLocaleDateString('en-GB') : null,
        trendDelta: agg.overall.trend.delta,
        completedFullMocks: agg.completedFullMockCount,
        bestOverallBand: agg.overall.best,
        averageOverallBand: agg.overall.average,
        evaluatedCount: agg.evaluatedAnySkillCount,
        excludedCount: Math.max(0, agg.totalAttempts - agg.evaluatedAnySkillCount),
        totalRecorded: agg.totalAttempts,
        completionRatePct: agg.totalAttempts ? Math.round((agg.completedFullMockCount / agg.totalAttempts) * 100) : null,
        completedCount: agg.completedFullMockCount,
        exitedCount: agg.incompleteMockCount,
        moduleBreakdown: skillRows,
        scorePoints: agg.chartSeries.filter((p) => p.overallBand !== null).map((p) => ({
          date: p.dateLabel, module: 'Overall', band: p.overallBand as number
        })),
        historyRows: agg.evaluatedRecords.slice(-12).reverse().map((rec) => ({
          date: new Date(rec.record.timestamp).toLocaleDateString('en-GB'),
          title: rec.classification.replace(/_/g, ' '),
          detail: `L ${rec.listeningBand?.toFixed(1) ?? '—'} · R ${rec.readingBand?.toFixed(1) ?? '—'} · W ${rec.writingBand?.toFixed(1) ?? '—'} · S ${rec.speakingBand?.toFixed(1) ?? '—'}`,
          score: rec.overallBand !== null ? rec.overallBand.toFixed(1) : '—'
        }))
      });
      onShowToast(`Analytics report downloaded: ${name}`);
    } catch {
      onShowToast('PDF generation failed in this browser.');
    } finally { setPdfBusy(false); }
  };

  const importFriend = () => {
    const decoded = decodeShareSummary(importCode);
    if (!decoded) {
      onShowToast('That code/link could not be read. Ask your friend to copy their share link again.');
      return;
    }
    setFriends(upsertFriend(friends, decoded));
    setImportCode('');
    onShowToast(`${decoded.name} added to your leaderboard.`);
  };

  const warmOfflineCache = async () => {
    const routes = ['/', '/learn/coaches', '/learn/daily-sprint', '/progress/community'];
    let ok = 0;
    for (const route of routes) {
      try { const res = await fetch(route, { credentials: 'include' }); if (res.ok) ok++; } catch { /* offline */ }
    }
    onShowToast(ok ? `Warmed offline cache for ${ok} core pages.` : 'Could not warm cache — check your connection.');
    void refreshOfflineInfo();
  };

  const checkForUpdate = async () => {
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (!reg) { onShowToast('No service worker registered yet.'); return; }
      await reg.update();
      onShowToast('Checked for app updates.');
    } catch { onShowToast('Update check failed.'); }
    void refreshOfflineInfo();
  };

  return (
    <div className="w-full min-w-0 max-w-5xl mx-auto pb-6 space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-black text-[#0E1F1E] dark:text-white">{t.community}</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Real numbers only: your history, your streak, and friends who shared their summary with you.
          No invented users or ranks. Everything free.
        </p>
      </header>

      {sharedView && (
        <section className={card} aria-labelledby="shared-h">
          <h2 id="shared-h" className="font-bold text-slate-900 dark:text-white">
            Shared progress — {sharedView.name}
          </h2>
          <p className="text-xs text-slate-500">Teacher/parent view. These numbers were encoded in the link by the learner; nothing was uploaded.</p>
          <div className="flex flex-wrap gap-2 text-xs font-bold">
            <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">{sharedView.streakDays} {t.streak}</span>
            <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">{sharedView.totalXp.toLocaleString()} XP</span>
            <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              Latest {sharedView.latestOverallBand?.toFixed(1) ?? '—'} · Best {sharedView.bestOverallBand?.toFixed(1) ?? '—'}
            </span>
            <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">{a11y.uiLanguage === 'en' ? plural(sharedView.completedFullMocks, 'full mock completed', 'full mocks completed') : `${sharedView.completedFullMocks} ${t.mocks}`}</span>
            {sharedView.targetBand && <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">{t.target} {sharedView.targetBand.toFixed(1)}</span>}
            {sharedView.daysUntilExam !== null && <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">{t.examIn} {a11y.uiLanguage === 'en' ? plural(sharedView.daysUntilExam, 'day') : `${sharedView.daysUntilExam} ${t.days}`}</span>}
          </div>
        </section>
      )}

      <section className={card} aria-labelledby="report-h">
        <h2 id="report-h" className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <FileDown className="w-5 h-5" aria-hidden /> {t.report}
        </h2>
        {latestFullMock ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Latest completed full mock: <strong>{new Date(latestFullMock.record.timestamp).toLocaleDateString('en-GB')}</strong>
            {latestFullMock.overallBand !== null && <> · Overall <strong>{latestFullMock.overallBand.toFixed(1)}</strong></>}
            {' '}· L {latestFullMock.listeningBand?.toFixed(1) ?? '—'} R {latestFullMock.readingBand?.toFixed(1) ?? '—'} W {latestFullMock.writingBand?.toFixed(1) ?? '—'} S {latestFullMock.speakingBand?.toFixed(1) ?? '—'}
          </p>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No completed full CD mock on record yet, so there is no full-mock report to print — we will not fabricate one.
            The analytics PDF below uses whatever real attempts you have.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} disabled={pdfBusy || !latestFullMock} onClick={downloadFullMockPdf}>
            <FileDown className="w-4 h-4" aria-hidden /> Download full mock report PDF
          </button>
          <button type="button" className={btnGhost} disabled={pdfBusy} onClick={downloadAnalyticsPdf}>
            <FileDown className="w-4 h-4" aria-hidden /> Download analytics PDF
          </button>
          {!latestFullMock && (
            <button type="button" className={btnGhost} onClick={() => onNavigate('/practice/mock-tests')}>Take a full mock</button>
          )}
        </div>
      </section>

      <section className={card} aria-labelledby="board-h">
        <h2 id="board-h" className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Trophy className="w-5 h-5" aria-hidden /> {t.leaderboard}
        </h2>
        <ol className="space-y-2">
          {leaderboard.map((row, i) => {
            const content = (
              <span className={`flex items-center gap-3 rounded-xl border p-3 w-full ${row.isSelf ? 'border-[#0F4C45] bg-[#EEF3F1] dark:bg-[#0B1514]' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-transparent'}`}>
                <span className="font-black text-slate-400 w-6 text-center">{i + 1}</span>
                <span className="flex-1 min-w-0">
                  <span className="block font-bold text-sm text-slate-900 dark:text-white truncate">
                    {row.name}{row.isSelf && ' (you)'}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {row.streakDays} {t.streak} · {a11y.uiLanguage === 'en' ? plural(row.completedFullMocks, 'full mock completed', 'full mocks completed') : `${row.completedFullMocks} ${t.mocks}`}
                    {row.bestOverallBand !== null && ` · best ${row.bestOverallBand.toFixed(1)}`}
                  </span>
                </span>
                <span className="font-black text-[#0F4C45] dark:text-[#F4A62A]">{row.totalXp.toLocaleString()} XP</span>
              </span>
            );
            return (
              <li key={`${row.name}-${i}`}>
                {row.isSelf ? content : (
                  /* 8-reel swipe-to-delete (button kept for keyboard users). */
                  <SwipeDeleteRow
                    deleteLabel={`Remove ${row.name}`}
                    onDelete={() => setFriends(saveFriends(friends.filter((f) => f.name !== row.name)))}
                  >
                    {content}
                  </SwipeDeleteRow>
                )}
              </li>
            );
          })}
        </ol>
        {friends.length === 0 && (
          <p className="text-xs text-slate-500">
            Only you so far. Ask a friend to open this page and send you their teacher/parent share link, then paste it below — their real summary joins your board.
          </p>
        )}
        <div className="flex flex-col sm:flex-row gap-2">
          <label className="flex-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
            Friend's share link or code
            <input className={`${input} mt-1`} value={importCode} onChange={(e) => setImportCode(e.target.value)} placeholder="Paste link/code…" />
          </label>
          <button type="button" className={`${btn} self-end`} disabled={!importCode.trim()} onClick={importFriend}>
            <Users className="w-4 h-4" aria-hidden /> Add friend
          </button>
        </div>
      </section>

      <section className={card} aria-labelledby="share-h">
        <h2 id="share-h" className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Share2 className="w-5 h-5" aria-hidden /> {t.share} · {t.referral}
        </h2>
        <div className="space-y-3">
          <div>
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Teacher/parent summary link (your real streak, XP, bands, exam countdown)</p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input className={input} readOnly value={shareLink} aria-label="Teacher parent share link" onFocus={(e) => e.target.select()} />
              <button type="button" className={btn} onClick={() => copyText(shareLink, onShowToast, 'Share link')}>
                <Copy className="w-4 h-4" aria-hidden /> Share / copy
              </button>
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Referral link · your code <strong>{referralCode}</strong> (free for them, no payment involved)
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input className={input} readOnly value={referralLink} aria-label="Referral link" onFocus={(e) => e.target.select()} />
              <button type="button" className={btnGhost} onClick={() => copyText(referralLink, onShowToast, 'Referral link')}>
                <UserPlus className="w-4 h-4" aria-hidden /> Invite / copy
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className={card} aria-labelledby="a11y-h">
        <h2 id="a11y-h" className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Accessibility className="w-5 h-5" aria-hidden /> {t.appearance}
        </h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Theme
            <select value={theme} onChange={(e) => setTheme(e.target.value as ThemeMode)}
              className="mt-1 block w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 text-sm" aria-label="Theme">
              <option value="light">Light</option>
              <option value="dark">Dark</option>
              <option value="system">System</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Interface language / <span lang="bn">ইন্টারফেসের ভাষা</span>
            <select value={a11y.uiLanguage}
              onChange={(e) => updateA11y({ ...a11y, uiLanguage: e.target.value as 'en' | 'bn' })}
              className="mt-1 block w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 text-sm" aria-label="Interface language">
              <option value="en">English</option>
              <option value="bn">বাংলা (Bangla labels + Bangla learning layer)</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Text size
            <select value={String(a11y.fontScale)}
              onChange={(e) => updateA11y({ ...a11y, fontScale: Number(e.target.value) as AccessibilityPrefs['fontScale'] })}
              className="mt-1 block w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 text-sm" aria-label="Text size">
              <option value="1">100%</option>
              <option value="1.125">112.5%</option>
              <option value="1.25">125%</option>
            </select>
          </label>
          <div className="space-y-2">
            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200 min-h-[44px] cursor-pointer">
              <input type="checkbox" checked={a11y.reduceMotion}
                onChange={(e) => updateA11y({ ...a11y, reduceMotion: e.target.checked })}
                className="w-4 h-4 accent-[#0F4C45]" />
              Reduce motion
            </label>
            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200 min-h-[44px] cursor-pointer">
              <input type="checkbox" checked={a11y.highContrast}
                onChange={(e) => updateA11y({ ...a11y, highContrast: e.target.checked })}
                className="w-4 h-4 accent-[#0F4C45]" />
              Higher contrast text &amp; focus rings
            </label>
          </div>
        </div>
        <p className="text-[11px] text-slate-400">
          Keyboard: Tab moves through controls with a visible focus ring; Ctrl/Cmd+K opens search anywhere in the app.
        </p>
      </section>

      <section className={card} aria-labelledby="offline-h">
        <h2 id="offline-h" className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <WifiOff className="w-5 h-5" aria-hidden /> {t.offline}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300" role="status">{offlineInfo}</p>
        <p className="text-xs text-slate-500">
          Pages and audio you have opened are cached for offline use. AI feedback and new audio need a connection and sign-in.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnGhost} onClick={warmOfflineCache}>
            <HardDriveDownload className="w-4 h-4" aria-hidden /> Cache core pages for offline
          </button>
          <button type="button" className={btnGhost} onClick={checkForUpdate}>
            <RefreshCw className="w-4 h-4" aria-hidden /> Check for app update
          </button>
        </div>
      </section>
    </div>
  );
};
