import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Loader2,
  Sparkles,
  Volume2,
  AlertCircle
} from 'lucide-react';
import { getStoredSessionToken } from '../../services/authService';
import { speakWithWebSpeech } from '../../utils/britishVoice';
import { soundManager } from '../../utils/audioEffects';
import { resolveTargetBand } from '../../utils/studentNumbers';
import { getCurrentUser } from '../../utils/userStorage';
import { loadOnboardingSurvey } from '../../services/onboardingSurveyStore';

interface SentenceUpgradeClinicProps {
  initialText?: string;
  onShowToast: (msg: string) => void;
}

interface UpgradeChangeItem {
  original: string;
  upgraded: string;
  reasonEn: string;
  tipBn: string;
}

interface SentenceUpgradeResult {
  band6Assessment: string;
  band8Rewrite: string;
  band9Rewrite: string;
  grammarFocus: string;
  upgrades: UpgradeChangeItem[];
}

const SAMPLE_BAND6_DRAFTS: Array<{ label: string; module: string; text: string }> = [
  {
    label: 'Education & AI',
    module: 'Task 2 Opinion',
    text: 'Nowadays, many students use AI tools for their homework and this makes teachers worried. In my opinion, AI is good because it helps students learn fast, but students should not copy everything from it.'
  },
  {
    label: 'Urban Traffic',
    module: 'Task 2 Problem-Solution',
    text: 'Big cities have a very big traffic jam problem because too many people drive their own cars every day. To solve this problem, the government needs to make buses and trains better and cheaper.'
  },
  {
    label: 'Task 1 Chart Trend',
    module: 'Task 1 Data Report',
    text: 'The bar chart shows the number of people using bikes in three cities from 2010 to 2020. Overall, the number went up a lot in Amsterdam, while in London it went up a little bit.'
  },
  {
    label: 'Remote Work',
    module: 'Task 2 Discuss Both Views',
    text: 'Some people think working from home is better because you save time and money. On the other hand, some people feel lonely when they do not see their coworkers in the office.'
  }
];

export const SentenceUpgradeClinic: React.FC<SentenceUpgradeClinicProps> = ({
  initialText = '',
  onShowToast
}) => {
  const [draftText, setDraftText] = useState<string>(initialText || SAMPLE_BAND6_DRAFTS[0].text);
  const [taskContext, setTaskContext] = useState<string>('Writing Task 2');
  // Seed from the learner's saved target (canonical 7.5 default), not an invented 8.0.
  const [targetBand, setTargetBand] = useState<number>(() => resolveTargetBand({ profile: getCurrentUser()?.progress?.targetBand, survey: loadOnboardingSurvey()?.targetBand }).band);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<SentenceUpgradeResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleUpgrade = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = draftText.trim();
    if (cleaned.length < 20) {
      setErrorMsg('Please enter at least 20 characters (1–4 sentences) to upgrade.');
      return;
    }

    setErrorMsg(null);
    setIsAnalyzing(true);
    try {
      const token = getStoredSessionToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch('/api/writing/sentence-upgrade', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text: cleaned.slice(0, 2500),
          taskContext,
          targetBand
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.upgrade) {
        throw new Error(data?.error || `Could not upgrade paragraph (HTTP ${res.status}).`);
      }

      setResult(data.upgrade as SentenceUpgradeResult);
      soundManager.playSuccess();
      onShowToast('Band 8+ sentence upgrade ready!');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to connect to the Examiner Upgrade Clinic right now.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    onShowToast('Copied upgraded sentence!');
    setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <div className="space-y-5">
      {/* Clinic Intro & Sample Starter Prompts */}
      <div className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A] font-bold flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Examiner Sentence Clinic · Lexical &amp; Grammar Upgrade</span>
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
              Band 6 → Band 8+ Side-by-Side Sentence Upgrader
            </h2>
            <p className="text-xs text-[#566664] dark:text-[#96B0AC]">
              Paste 1–4 sentences from your essay or choose a sample Band 6 draft to see exact Band 8.0 &amp; Band 9 rewrites with bilingual explanations.
            </p>
          </div>

          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 md:w-auto md:shrink-0">
            <select
              aria-label="Writing Task Context"
              value={taskContext}
              onChange={(e) => setTaskContext(e.target.value)}
              className="min-h-[44px] min-w-0 max-w-full flex-1 px-3 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1514] text-base font-semibold text-[#0E1F1E] dark:text-[#EEF3F1] sm:text-xs md:flex-none"
            >
              <option value="Writing Task 2">Writing Task 2</option>
              <option value="Writing Task 1">Writing Task 1</option>
              <option value="Speaking Part 3">Speaking Part 3</option>
            </select>
            <select
              aria-label="Target Band"
              value={targetBand}
              onChange={(e) => setTargetBand(Number(e.target.value))}
              className="min-h-[44px] min-w-0 max-w-full flex-1 px-3 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1514] text-base font-semibold text-[#0E1F1E] dark:text-[#EEF3F1] sm:text-xs md:flex-none"
            >
              <option value={7.5}>Target Band 7.5</option>
              <option value={8.0}>Target Band 8.0</option>
              <option value={8.5}>Target Band 8.5+</option>
            </select>
          </div>
        </div>

        {/* One-Click Practice Drafts */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-mono font-bold uppercase text-[#566664] dark:text-[#96B0AC]">
            Try Sample Draft:
          </span>
          {SAMPLE_BAND6_DRAFTS.map((sample) => (
            <button
              key={sample.label}
              type="button"
              onClick={() => {
                setDraftText(sample.text);
                setTaskContext(sample.module);
                setResult(null);
                setErrorMsg(null);
              }}
              className="min-h-[36px] px-3 py-1 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:border-[#0F4C45] border border-[#D3DDDA] dark:border-[#1E3330] text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1] cursor-pointer transition"
            >
              {sample.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleUpgrade} className="space-y-3">
          <textarea
            rows={4}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            maxLength={2500}
            placeholder="Paste 1 to 4 Band 6 sentences here..."
            className="w-full p-4 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7F9F8] dark:bg-[#0B1514] text-sm text-[#0E1F1E] dark:text-[#EEF3F1] leading-relaxed focus:outline-none focus:border-[#0F4C45]"
          />

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-mono text-[#566664] dark:text-[#96B0AC]">
              {draftText.trim().split(/\s+/).filter(Boolean).length} words · {draftText.length}/2500 chars
            </span>
            <button
              type="submit"
              disabled={isAnalyzing}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] disabled:opacity-60 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Analyzing &amp; Upgrading...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 text-[#F4A62A]" />
                  <span>Upgrade to Band {targetBand.toFixed(1)}+</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Side-by-Side Comparison Results */}
      {result && (
        <div className="space-y-4 animate-fade-in">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Band 6 Original */}
            <div className="p-5 rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#9B6314] dark:text-[#F4A62A]">
                  Your Band 6 Draft
                </span>
              </div>
              <p className="text-sm text-[#0E1F1E] dark:text-[#EEF3F1] leading-relaxed">
                {draftText}
              </p>
              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-[#0B1514] border border-amber-200 dark:border-[#1E3330] text-xs text-[#384543] dark:text-[#C5D5D2]">
                <strong className="text-[#0E1F1E] dark:text-[#EEF3F1]">Examiner Note: </strong>
                {result.band6Assessment}
              </div>
            </div>

            {/* Band 8+ Upgrade */}
            <div className="p-5 rounded-2xl bg-white dark:bg-[#11201E] border-2 border-[#0F4C45]/50 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#7CD4C4]">
                  Band 8.0–8.5 Upgraded Version
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => speakWithWebSpeech(result.band8Rewrite, { rate: 0.94 })}
                    className="p-2 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0F4C45] dark:text-[#7CD4C4] cursor-pointer"
                    title="Hear Band 8 sentence"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy(result.band8Rewrite, 'band8')}
                    className="p-2 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] cursor-pointer"
                    title="Copy Band 8 version"
                  >
                    {copiedKey === 'band8' ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <p className="text-sm font-medium text-[#0E1F1E] dark:text-[#EEF3F1] leading-relaxed">
                {result.band8Rewrite}
              </p>
              <div className="p-3 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold uppercase text-[#0F4C45] dark:text-[#F4A62A]">
                    Band 9 Benchmark
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(result.band9Rewrite, 'band9')}
                    className="text-[11px] font-bold text-[#0F4C45] dark:text-[#7CD4C4] cursor-pointer"
                  >
                    {copiedKey === 'band9' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="text-[#0E1F1E] dark:text-[#EEF3F1] italic leading-relaxed">
                  {result.band9Rewrite}
                </p>
              </div>
            </div>
          </div>

          {/* Phrase-by-Phrase Upgrade Breakdown */}
          {result.upgrades.length > 0 && (
            <div className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                  Line-by-Line Lexical &amp; Grammar Upgrades
                </h3>
                <span className="text-xs font-mono text-[#0F4C45] dark:text-[#F4A62A] font-semibold">
                  Focus: {result.grammarFocus}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {result.upgrades.map((u, idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 font-medium">
                      <span className="line-through text-rose-700 dark:text-rose-300">
                        {u.original}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#0F4C45] shrink-0" />
                      <span className="font-bold text-emerald-700 dark:text-emerald-300">
                        {u.upgraded}
                      </span>
                    </div>
                    <p className="text-[#384543] dark:text-[#C5D5D2] leading-relaxed">
                      {u.reasonEn}
                    </p>
                    <p className="font-semibold text-[#0F4C45] dark:text-[#7CD4C4]">
                      <span lang="bn">বাংলা টিপ</span>: <span lang="bn">{u.tipBn}</span>
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
