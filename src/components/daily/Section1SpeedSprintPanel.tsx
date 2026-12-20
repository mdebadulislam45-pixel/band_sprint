import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  SECTION1_SPEED_SPRINT_ITEMS,
  type SpeedSprintItem,
} from '../../data/dictationAndConfusionData';
import { soundManager } from '../../utils/audioEffects';
import { recordSm2Review } from '../../utils/sm2Scheduler';

interface Section1SpeedSprintPanelProps {
  onShowToast?: (msg: string) => void;
}

function normalizeS1Answer(raw: string): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[£$,]/g, '')
    .replace(/\s+/g, '');
}

function isS1Match(input: string, item: SpeedSprintItem): boolean {
  const user = normalizeS1Answer(input);
  if (!user) return false;
  const targets = [item.expectedAnswer, ...(item.acceptVariants || [])].map(normalizeS1Answer);
  return targets.includes(user);
}

export const Section1SpeedSprintPanel: React.FC<Section1SpeedSprintPanelProps> = ({
  onShowToast,
}) => {
  const [status, setStatus] = useState<'idle' | 'running' | 'done'>('idle');
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [idx, setIdx] = useState(0);
  const [input, setInput] = useState('');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [results, setResults] = useState<Array<{ item: SpeedSprintItem; input: string; ok: boolean }>>([]);

  const currentItem = SECTION1_SPEED_SPRINT_ITEMS[idx % SECTION1_SPEED_SPRINT_ITEMS.length];

  const speakItem = (item: SpeedSprintItem) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(item.spokenText);
      utter.lang = item.accent;
      utter.rate = 0.96;
      const voices = window.speechSynthesis.getVoices();
      const exact = voices.find((v) => v.lang.toLowerCase() === item.accent.toLowerCase());
      const prefix = voices.find((v) =>
        v.lang.toLowerCase().startsWith(item.accent.split('-')[0].toLowerCase())
      );
      if (exact) utter.voice = exact;
      else if (prefix) utter.voice = prefix;
      utter.onstart = () => setIsSpeaking(true);
      utter.onend = () => setIsSpeaking(false);
      utter.onerror = () => setIsSpeaking(false);
      setIsSpeaking(true);
      window.speechSynthesis.speak(utter);
    } catch {
      setIsSpeaking(false);
    }
  };

  useEffect(() => {
    if (status !== 'running') return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setStatus('done');
          soundManager.playChimeTimeUp();
          if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            window.speechSynthesis.cancel();
          }
          setIsSpeaking(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleStart = () => {
    setStatus('running');
    setSecondsLeft(60);
    setIdx(0);
    setInput('');
    setResults([]);
    soundManager.playBeep(640, 0.05);
    speakItem(SECTION1_SPEED_SPRINT_ITEMS[0]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (status !== 'running' || !input.trim()) return;
    const ok = isS1Match(input, currentItem);
    setResults((prev) => [...prev, { item: currentItem, input: input.trim(), ok }]);
    recordSm2Review({
      id: currentItem.id,
      kind: 'spelling',
      label: currentItem.expectedAnswer,
      hint: currentItem.hintBn,
      isCorrect: ok,
    });
    if (ok) soundManager.playSuccess();
    else soundManager.playBeep(340, 0.07);

    const nextIdx = idx + 1;
    if (nextIdx >= SECTION1_SPEED_SPRINT_ITEMS.length) {
      setStatus('done');
      onShowToast?.('Section 1 Speed Sprint complete!');
      return;
    }
    setIdx(nextIdx);
    setInput('');
    speakItem(SECTION1_SPEED_SPRINT_ITEMS[nextIdx]);
  };

  const correctCount = results.filter((r) => r.ok).length;
  const accuracy = results.length > 0 ? Math.round((correctCount / results.length) * 100) : 0;

  return (
    <section
      data-testid="section1-speed-sprint"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#D3DDDA]/70 dark:border-[#1F8A70]/25">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-xs font-mono font-bold text-[#0F4C45] dark:text-[#6EE7B7]">
            <Zap className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>60-Second Section 1 Speed Sprint</span>
          </div>
          <h3 className="text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-white">
            Names, Postcodes, Phone Numbers, Dates, Prices &amp; Emails
          </h3>
        </div>

        <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
          {status === 'running' && (
            <span className="px-3 py-1.5 rounded-lg bg-[#0F4C45] text-white font-bold inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#F4A62A]" />
              0:{String(secondsLeft).padStart(2, '0')}
            </span>
          )}
          {results.length > 0 && (
            <span className="text-[#566664] dark:text-slate-300">
              Score <strong className="text-[#0E1F1E] dark:text-white">{correctCount}/{results.length}</strong> · {accuracy}%
            </span>
          )}
        </div>
      </div>

      {status === 'idle' && (
        <div className="p-6 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 text-center space-y-3">
          <p className="text-sm text-[#0E1F1E] dark:text-slate-200 max-w-lg mx-auto">
            Train real exam-day listening reflex across British, Australian, and Canadian voices. You have 60 seconds to catch as many Section 1 answers as possible.
          </p>
          <button
            type="button"
            data-testid="start-speed-sprint-btn"
            onClick={handleStart}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer transition"
          >
            <Play className="w-4 h-4 text-[#F4A62A]" />
            <span>Start 60s Sprint</span>
          </button>
        </div>
      )}

      {status === 'running' && currentItem && (
        <form onSubmit={handleSubmit} className="space-y-4 max-w-lg mx-auto text-center">
          <div className="text-xs font-mono text-[#566664] dark:text-slate-400">
            Item {idx + 1}/{SECTION1_SPEED_SPRINT_ITEMS.length} · {currentItem.category} · {currentItem.accentLabel} accent
          </div>
          <div className="text-xs font-medium text-[#0F4C45] dark:text-[#6EE7B7]">
            Clue: {currentItem.hintBn}
          </div>

          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => speakItem(currentItem)}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0F4C45] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {isSpeaking ? <VolumeX className="w-4 h-4 text-[#F4A62A]" /> : <Volume2 className="w-4 h-4 text-[#F4A62A]" />}
              <span>{isSpeaking ? 'Speaking...' : 'Replay Audio'}</span>
            </button>
          </div>

          <input
            type="text"
            autoFocus
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Type the ${currentItem.category.toLowerCase()}...`}
            className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border-2 border-[#D3DDDA] dark:border-[#1F8A70]/35 focus:border-[#0F4C45] text-center font-mono text-lg font-bold text-[#0E1F1E] dark:text-white focus:outline-none"
          />

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={!input.trim()}
              className="flex-1 min-h-[44px] rounded-xl bg-[#F4A62A] hover:bg-[#e1961f] text-[#0E1F1E] text-sm font-bold cursor-pointer disabled:opacity-45 transition"
            >
              Submit &amp; Next
            </button>
            <button
              type="button"
              onClick={() => {
                setResults((prev) => [...prev, { item: currentItem, input: '(skipped)', ok: false }]);
                if (idx + 1 >= SECTION1_SPEED_SPRINT_ITEMS.length) setStatus('done');
                else {
                  setIdx(idx + 1);
                  setInput('');
                  speakItem(SECTION1_SPEED_SPRINT_ITEMS[idx + 1]);
                }
              }}
              className="min-h-[44px] px-4 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-semibold text-[#566664] dark:text-slate-300 cursor-pointer"
            >
              Skip
            </button>
          </div>
        </form>
      )}

      {status === 'done' && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 flex flex-wrap items-center justify-between gap-3">
            <div className="font-mono tabular-nums">
              <div className="text-xs text-[#566664] dark:text-slate-400">Sprint Complete</div>
              <div className="text-xl font-black text-[#0F4C45] dark:text-[#6EE7B7]">
                {correctCount} / {results.length} accurate ({accuracy}%)
              </div>
            </div>
            <button
              type="button"
              onClick={handleStart}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F4C45] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#F4A62A]" />
              <span>Run Again</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {results.map((r, i) => (
              <div
                key={`${r.item.id}-${i}`}
                className="p-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono font-bold text-[#0E1F1E] dark:text-white truncate">
                    {r.item.expectedAnswer}
                  </div>
                  <div className="text-[11px] text-[#566664] dark:text-slate-400 truncate">
                    {r.item.category} · You typed: {r.input}
                  </div>
                </div>
                {r.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
