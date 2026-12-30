import React, { useState, useEffect } from 'react';
import { Download, CheckCircle2, HardDrive, RefreshCcw, Sparkles } from 'lucide-react';
import {
  downloadOfflineStudyPack,
  getOfflinePackStatus,
  clearOfflineStudyPack,
  type OfflinePackStatus
} from '../../services/offlinePackService';
import { audioManager } from '../../services/AudioManager';
import { downloadListeningOfflinePack, fetchListeningManifest } from '../../services/listeningAudioClient';

interface OfflineAudioSettingsPanelProps {
  onShowToast: (msg: string) => void;
}

export const OfflineAudioSettingsPanel: React.FC<OfflineAudioSettingsPanelProps> = ({ onShowToast }) => {
  const [status, setStatus] = useState<OfflinePackStatus>({
    isReady: false,
    accent: null,
    cachedDecksCount: 0,
    cachedAudioClipsCount: 0,
    totalAudioClipsCount: 6,
    updatedAt: null
  });
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState({ done: 0, total: 6 });

  useEffect(() => {
    getOfflinePackStatus().then((res) => setStatus(res));
  }, []);

  const handleDownload = async () => {
    audioManager.playUiClick('check');
    setIsDownloading(true);
    try {
      const res = await downloadOfflineStudyPack((done, total) => {
        setDownloadProgress({ done, total });
      });
      setStatus(res);
      onShowToast(
        res.authRequired
          ? 'Sign in for studio voices before downloading the offline audio pack.'
          : `Successfully downloaded ${res.cachedAudioClipsCount} neural MP3 audio clips for offline study!`
      );
    } catch {
      onShowToast('Failed to download offline audio pack. Please check connection.');
    } finally {
      setIsDownloading(false);
    }
  };

  const handleClear = async () => {
    audioManager.playUiClick('soft');
    await clearOfflineStudyPack();
    setStatus({
      isReady: false,
      accent: null,
      cachedDecksCount: 0,
      cachedAudioClipsCount: 0,
      totalAudioClipsCount: status.totalAudioClipsCount,
      updatedAt: null
    });
    onShowToast('Cleared offline audio cache.');
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#0F4C45]/10 dark:bg-[#1F8A70]/20 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A]">
            <HardDrive className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
              Offline Commute Audio Pack
            </h3>
            <p className="text-xs text-[#566664] dark:text-slate-400">
              Download official-style neural MP3 audio clips &amp; vocabulary for plane/train study.
            </p>
          </div>
        </div>

        <div className="text-right">
          <span className={`px-2.5 py-1 rounded-full text-xs font-bold inline-flex items-center gap-1 ${
            status.isReady
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
              : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
          }`}>
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>
              {status.isReady
                ? 'Ready Offline'
                : status.cachedAudioClipsCount > 0
                  ? `Partial — ${status.cachedAudioClipsCount}/${status.totalAudioClipsCount} clips`
                  : 'Not Downloaded'}
            </span>
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 text-xs">
        <div className="p-3 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/20">
          <span className="text-[#566664] dark:text-slate-400 block">Cached Audio Clips</span>
          <span className="font-mono font-bold text-sm text-[#0E1F1E] dark:text-white">
            {status.cachedAudioClipsCount}/{status.totalAudioClipsCount} clips
          </span>
        </div>
        <div className="p-3 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/20">
          <span className="text-[#566664] dark:text-slate-400 block">Vocabulary</span>
          <span className="font-mono font-bold text-sm text-[#0E1F1E] dark:text-white">
            {status.cachedDecksCount} high-yield items
          </span>
        </div>
      </div>

      {isDownloading && (
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs text-[#566664] dark:text-slate-400">
            <span>Caching neural audio streams...</span>
            <span className="font-mono font-bold">{downloadProgress.done} / {downloadProgress.total}</span>
          </div>
          <div className="w-full h-2 rounded-full bg-[#D3DDDA] dark:bg-[#0B1514] overflow-hidden">
            <div
              className="h-full bg-[#0F4C45] dark:bg-[#F4A62A] transition-all duration-300"
              style={{ width: `${Math.round((downloadProgress.done / downloadProgress.total) * 100)}%` }}
            />
          </div>
        </div>
      )}

      <div className="flex items-center gap-3 pt-1">
        <button
          type="button"
          disabled={isDownloading}
          onClick={handleDownload}
          className="px-4 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] disabled:opacity-50 text-white font-bold text-xs flex items-center gap-2 cursor-pointer transition"
        >
          <Download className="w-4 h-4 text-[#F4A62A]" />
          <span>{status.isReady ? 'Update Offline Pack' : 'Download Offline Pack'}</span>
        </button>

        <button type="button" disabled={isDownloading} onClick={async () => {
          setIsDownloading(true);
          try {
            const sections = await fetchListeningManifest();
            const res = await downloadListeningOfflinePack(sections, (done,total)=>setDownloadProgress({done,total}));
            onShowToast(`Listening offline pack: ${res.downloadedClean}/${res.total} sections studio-ready${res.degraded ? `, ${res.degraded} degraded fallback (labelled; auto-upgrades when studio voices recover — re-run this download to refresh)` : ''}${res.failed ? `, ${res.failed} failed (generation may still be running)` : ''}.`);
          } catch { onShowToast('Sign in and reconnect to download listening sections.'); }
          finally { setIsDownloading(false); }
        }} className="px-4 py-2.5 rounded-xl border border-[#0F4C45] text-[#0F4C45] dark:text-[#F4A62A] font-bold text-xs flex items-center gap-2 cursor-pointer disabled:opacity-50">
          <Download className="w-4 h-4" /><span>Download Listening Tests (20 sections)</span>
        </button>
        {status.cachedAudioClipsCount > 0 && (
          <button
            type="button"
            disabled={isDownloading}
            onClick={handleClear}
            className="px-3 py-2.5 rounded-xl border border-red-300 text-red-600 hover:bg-red-50 text-xs font-semibold cursor-pointer transition"
          >
            Clear Cache
          </button>
        )}
      </div>
    </div>
  );
};
