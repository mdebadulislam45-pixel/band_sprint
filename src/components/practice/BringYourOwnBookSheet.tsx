import React, { useEffect, useMemo, useState } from 'react';
import {
  BookmarkCheck,
  CheckCircle2,
  Clock,
  Flag,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  ByobAttemptRecord,
  ByobModule,
  CAMBRIDGE_VOLUMES,
  convertRawToIeltsBand,
  loadByobAttempts,
  normalizeAnswerToken,
  parseAnswerKeyText,
  saveByobAttempt,
} from '../../utils/cambridgeScoreBands';
import { addMistake } from '../../utils/vaultStorage';
import { soundManager } from '../../utils/audioEffects';
import {
  CDContrastTheme,
  CDExamToolkitBar,
  CDTextScale,
  getCDTextScaleClass,
  getCDThemeClasses,
} from '../cdielts/CDExamToolkitBar';

interface BringYourOwnBookSheetProps {
  onShowToast?: (msg: string) => void;
}

const DEFAULT_SECONDS: Record<ByobModule, number> = {
  listening: 40 * 60, // 30m audio + 10m review
  reading_academic: 60 * 60,
  reading_gt: 60 * 60,
};

const MODULE_LABELS: Record<ByobModule, string> = {
  listening: 'Listening (40m)',
  reading_academic: 'Academic Reading (60m)',
  reading_gt: 'General Training Reading (60m)',
};

export const BringYourOwnBookSheet: React.FC<BringYourOwnBookSheetProps> = ({
  onShowToast,
}) => {
  const [volume, setVolume] = useState<number>(19);
  const [testNumber, setTestNumber] = useState<1 | 2 | 3 | 4>(1);
  const [module, setModule] = useState<ByobModule>('reading_academic');
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [flagged, setFlagged] = useState<Record<number, boolean>>({});
  const [secondsLeft, setSecondsLeft] = useState<number>(DEFAULT_SECONDS.reading_academic);
  const [running, setRunning] = useState<boolean>(false);
  const [keyText, setKeyText] = useState<string>('');
  const [graded, setGraded] = useState<boolean>(false);
  const [manualRaw, setManualRaw] = useState<string>('');
  const [recentAttempts, setRecentAttempts] = useState<ByobAttemptRecord[]>([]);
  const [theme, setTheme] = useState<CDContrastTheme>('standard');
  const [textScale, setTextScale] = useState<CDTextScale>('base');
  const [notes, setNotes] = useState<string>('');

  useEffect(() => {
    setRecentAttempts(loadByobAttempts());
  }, []);

  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          soundManager.playChimeTimeUp();
          onShowToast?.('Time is up! Check your answers and calculate your Band score.');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [running, onShowToast]);

  const parsedKey = useMemo(() => parseAnswerKeyText(keyText), [keyText]);
  const hasParsedKey = Object.keys(parsedKey).length > 0;

  const answeredCount = useMemo(
    () => Object.values(answers).filter((v) => String(v || '').trim().length > 0).length,
    [answers]
  );

  const flaggedCount = useMemo(
    () => Object.values(flagged).filter(Boolean).length,
    [flagged]
  );

  const computedScore = useMemo(() => {
    if (hasParsedKey) {
      let correct = 0;
      const wrongQs: number[] = [];
      for (let q = 1; q <= 40; q++) {
        const expected = parsedKey[q];
        if (!expected) continue;
        const userAns = normalizeAnswerToken(answers[q] || '');
        const accepted = expected
          .split('/')
          .map((part) => normalizeAnswerToken(part))
          .filter(Boolean);
        if (userAns && accepted.includes(userAns)) correct += 1;
        else wrongQs.push(q);
      }
      return {
        raw: correct,
        band: convertRawToIeltsBand(correct, module),
        wrongQs,
        source: 'key' as const,
      };
    }

    const parsedManual = Number(manualRaw);
    if (manualRaw.trim() !== '' && Number.isFinite(parsedManual)) {
      const clamped = Math.max(0, Math.min(40, Math.round(parsedManual)));
      return {
        raw: clamped,
        band: convertRawToIeltsBand(clamped, module),
        wrongQs: [] as number[],
        source: 'manual' as const,
      };
    }
    return null;
  }, [answers, hasParsedKey, manualRaw, module, parsedKey]);

  const handleModuleChange = (nextMod: ByobModule) => {
    setModule(nextMod);
    setRunning(false);
    setSecondsLeft(DEFAULT_SECONDS[nextMod]);
    setGraded(false);
  };

  const handleReset = () => {
    setRunning(false);
    setAnswers({});
    setFlagged({});
    setSecondsLeft(DEFAULT_SECONDS[module]);
    setGraded(false);
    setManualRaw('');
  };

  const handleSaveAndGrade = () => {
    setRunning(false);
    setGraded(true);
    const elapsed = Math.max(0, DEFAULT_SECONDS[module] - secondsLeft);
    const record: ByobAttemptRecord = {
      id: `byob_${Date.now()}`,
      volume,
      testNumber,
      module,
      answeredCount,
      correctCount: computedScore?.raw ?? null,
      bandScore: computedScore?.band ?? null,
      durationSeconds: elapsed,
      flaggedCount,
      completedAt: Date.now(),
    };
    const next = saveByobAttempt(record);
    setRecentAttempts(next);
    soundManager.playSuccess();
    onShowToast?.(
      computedScore
        ? `Saved Book ${volume} Test ${testNumber} — ${computedScore.raw}/40 (Band ${computedScore.band.toFixed(1)})`
        : `Saved Book ${volume} Test ${testNumber} answer sheet (${answeredCount}/40 filled).`
    );
  };

  const handleLogMistakesToVault = () => {
    if (!computedScore || computedScore.wrongQs.length === 0) return;
    const modType = module === 'listening' ? 'listening' : 'reading';
    const maxLog = computedScore.wrongQs.slice(0, 12);
    for (const qNum of maxLog) {
      addMistake({
        module: modType,
        title: `Book ${volume} · Test ${testNumber} · Q${qNum}`,
        userAnswer: answers[qNum] || 'Blank',
        correctAnswer: parsedKey[qNum] || 'Check book key',
        explanation: `Logged from your BYOB companion sheet (${MODULE_LABELS[module]}). Re-read the passage/script clue for Q${qNum}.`,
      });
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bandsprint_vault_updated'));
    }
    soundManager.playSuccess();
    onShowToast?.(`Logged ${maxLog.length} missed questions into your Mistake Vault.`);
  };

  const formatClock = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const palette = getCDThemeClasses(theme);
  const scaleClass = getCDTextScaleClass(textScale);

  return (
    <div data-testid="byob-answer-sheet" className={`space-y-4 rounded-2xl p-4 sm:p-5 border ${palette.surface} ${palette.border}`}>
      {/* Legal Companion Notice */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-current/15">
        <div className="space-y-0.5">
          <div className="text-[11px] font-mono uppercase tracking-wider font-semibold text-[#0F4C45] dark:text-[#F4A62A] inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Legal Companion Mode · Books 10–21</span>
          </div>
          <h2 className="font-display text-lg sm:text-xl font-bold">
            Bring-Your-Own-Book Digital Answer Sheet
          </h2>
          <p className={`text-xs ${palette.muted}`}>
            Use your own physical IELTS practice book (Volumes 10–21) alongside our CD-IELTS timer, 40-question sheet, Band converter &amp; Mistake Vault. No copyrighted book text or audio is hosted.
          </p>
        </div>

        {/* Live Timer Control */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="px-3 py-2 rounded-xl bg-[#0F4C45] text-white font-mono text-base font-bold tabular-nums inline-flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-[#F4A62A]" />
            <span>{formatClock(secondsLeft)}</span>
          </div>
          <button
            type="button"
            onClick={() => setRunning((r) => !r)}
            className="min-h-[40px] px-3 py-2 rounded-xl bg-[#F4A62A] hover:bg-[#e1961f] text-[#0E1F1E] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{running ? 'Pause' : 'Start'}</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            aria-label="Reset answer sheet and timer"
            className={`min-h-[40px] px-2.5 py-2 rounded-xl border ${palette.border} ${palette.panel} cursor-pointer`}
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Accessibility Toolkit Bar */}
      <CDExamToolkitBar
        theme={theme}
        onThemeChange={setTheme}
        textScale={textScale}
        onTextScaleChange={setTextScale}
        notes={notes}
        onNotesChange={setNotes}
      />

      {/* Selector Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <label className="space-y-1">
          <span className={`font-semibold ${palette.muted}`}>Book Volume (10–21)</span>
          <select
            value={volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            className={`w-full min-h-[40px] px-3 rounded-xl border font-semibold ${palette.input}`}
          >
            {CAMBRIDGE_VOLUMES.map((v) => (
              <option key={v} value={v}>
                Book {v}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className={`font-semibold ${palette.muted}`}>Test Number</span>
          <select
            value={testNumber}
            onChange={(e) => setTestNumber(Number(e.target.value) as 1 | 2 | 3 | 4)}
            className={`w-full min-h-[40px] px-3 rounded-xl border font-semibold ${palette.input}`}
          >
            {[1, 2, 3, 4].map((t) => (
              <option key={t} value={t}>
                Test {t}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className={`font-semibold ${palette.muted}`}>Module</span>
          <select
            value={module}
            onChange={(e) => handleModuleChange(e.target.value as ByobModule)}
            className={`w-full min-h-[40px] px-3 rounded-xl border font-semibold ${palette.input}`}
          >
            <option value="listening">{MODULE_LABELS.listening}</option>
            <option value="reading_academic">{MODULE_LABELS.reading_academic}</option>
            <option value="reading_gt">{MODULE_LABELS.reading_gt}</option>
          </select>
        </label>
      </div>

      {/* 40-Question Interactive Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {Array.from({ length: 40 }, (_, i) => {
          const qNum = i + 1;
          const val = answers[qNum] || '';
          const isFlagged = Boolean(flagged[qNum]);
          const expected = parsedKey[qNum];
          const isRight =
            graded && expected
              ? expected
                  .split('/')
                  .map(normalizeAnswerToken)
                  .includes(normalizeAnswerToken(val))
              : null;

          return (
            <div
              key={qNum}
              id={`byob-q-${qNum}`}
              className={`p-2 rounded-xl border flex items-center gap-2 ${palette.panel} ${
                isRight === true
                  ? 'border-emerald-500!'
                  : isRight === false
                  ? 'border-rose-500!'
                  : isFlagged
                  ? 'border-[#F4A62A]!'
                  : ''
              }`}
            >
              <span className="w-7 font-mono text-xs font-bold tabular-nums shrink-0 opacity-80">
                {qNum}.
              </span>
              <input
                type="text"
                value={val}
                onChange={(e) => setAnswers((prev) => ({ ...prev, [qNum]: e.target.value }))}
                placeholder={`Answer ${qNum}`}
                aria-label={`Question ${qNum} answer`}
                className={`flex-1 min-w-0 px-2 py-1.5 rounded-lg border font-mono ${scaleClass} ${palette.input} focus:outline-none focus:border-[#0F4C45]`}
              />
              {isRight === true && <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />}
              {isRight === false && <XCircle className="w-4 h-4 text-rose-500 shrink-0" />}
              <button
                type="button"
                aria-label={`Flag question ${qNum}`}
                onClick={() => setFlagged((prev) => ({ ...prev, [qNum]: !prev[qNum] }))}
                className={`p-1 rounded cursor-pointer shrink-0 ${
                  isFlagged ? 'text-[#F4A62A]' : 'opacity-40 hover:opacity-100'
                }`}
              >
                <Flag className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Bottom CD-IELTS Flag & Completion Navigator Palette */}
      <div className="space-y-1.5">
        <div className={`text-[11px] font-mono tabular-nums flex flex-wrap items-center gap-3 ${palette.muted}`}>
          <span>Answered {answeredCount}/40</span>
          <span aria-hidden="true">·</span>
          <span>Flagged {flaggedCount}</span>
        </div>
        <div className="flex flex-wrap gap-1">
          {Array.from({ length: 40 }, (_, i) => {
            const qNum = i + 1;
            const done = Boolean((answers[qNum] || '').trim());
            const flag = Boolean(flagged[qNum]);
            return (
              <button
                key={qNum}
                type="button"
                onClick={() =>
                  document.getElementById(`byob-q-${qNum}`)?.scrollIntoView({
                    behavior: 'smooth',
                    block: 'center',
                  })
                }
                className={`w-7 h-7 rounded-md font-mono text-[11px] font-bold cursor-pointer border transition tabular-nums ${
                  flag
                    ? 'bg-[#F4A62A] border-[#F4A62A] text-[#0E1F1E]'
                    : done
                    ? 'bg-[#0F4C45] border-[#0F4C45] text-white'
                    : `${palette.panel}`
                }`}
              >
                {qNum}
              </button>
            );
          })}
        </div>
      </div>

      {/* Self-Check & Band Conversion Drawer */}
      <div className={`p-4 rounded-xl border space-y-3 ${palette.panel}`}>
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <label className="md:col-span-8 space-y-1 text-xs">
            <span className="font-semibold">
              Optional: Paste Answer Key from your book (one per line or comma-separated)
            </span>
            <textarea
              rows={2}
              value={keyText}
              onChange={(e) => setKeyText(e.target.value)}
              placeholder="e.g. 1. library&#10;2. B7&#10;3. TRUE"
              className={`w-full rounded-lg border p-2 font-mono text-xs ${palette.input}`}
            />
          </label>
          <label className="md:col-span-4 space-y-1 text-xs">
            <span className="font-semibold">Or enter manual raw score (/40)</span>
            <input
              type="number"
              min={0}
              max={40}
              value={manualRaw}
              onChange={(e) => setManualRaw(e.target.value)}
              placeholder="e.g. 32"
              className={`w-full min-h-[40px] rounded-lg border px-3 font-mono text-sm font-bold ${palette.input}`}
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSaveAndGrade}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
            >
              Calculate Band &amp; Save Sheet
            </button>
            {graded && computedScore && computedScore.wrongQs.length > 0 && (
              <button
                type="button"
                onClick={handleLogMistakesToVault}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F4A62A] hover:bg-[#e1961f] text-[#0E1F1E] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookmarkCheck className="w-4 h-4" />
                <span>Log {computedScore.wrongQs.length} Wrong Qs to Vault</span>
              </button>
            )}
          </div>

          {computedScore && (
            <div className="font-mono text-sm font-bold tabular-nums">
              Raw: {computedScore.raw}/40 · Est. Band{' '}
              <span className="text-[#0F4C45] dark:text-[#F4A62A] text-base">
                {computedScore.band.toFixed(1)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Recent Companion Attempts */}
      {recentAttempts.length > 0 && (
        <div className="space-y-1.5 text-xs">
          <div className={`font-semibold ${palette.muted}`}>Recent BYOB Companion Sessions</div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono tabular-nums">
            {recentAttempts.slice(0, 5).map((rec) => (
              <span key={rec.id}>
                Book {rec.volume} T{rec.testNumber} ({rec.module === 'listening' ? 'L' : rec.module === 'reading_gt' ? 'R-GT' : 'R-Ac'})
                {rec.bandScore !== null ? ` · Band ${rec.bandScore.toFixed(1)}` : ` · ${rec.answeredCount}/40`}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
