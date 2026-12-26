import React, { useEffect, useMemo, useState } from 'react';
import {
  Headphones, BookOpen, PenTool, Mic, Play, RotateCcw,
  CheckCircle2, LifeBuoy, ShieldCheck, FileText,
} from 'lucide-react';
import { MOCK_EXAM_SETS } from '../../data/mockExams';
import type { ExamHistoryRecord } from '../../types';
import {
  buildTestPaperCards, filterCardsByTrack, formatResumeTimer, LIBRARY_SKILLS,
  resumeRemainingSec,
  type LibraryMode, type LibrarySkill, type LibraryTrack,
} from '../../lib/testPaperLibrary';

const SKILL_ICONS = { listening: Headphones, reading: BookOpen, writing: PenTool, speaking: Mic };

interface Props {
  history: ExamHistoryRecord[];
  selectedSetId: string;
  defaultTrack: LibraryTrack;
  resume: {
    setId: string | null;
    stage: LibrarySkill;
    standaloneSkill: boolean;
    /** Persisted absolute stage deadline (epoch ms); banner ticks from it. */
    deadlineAt?: number | null;
  } | null;
  onSelectPaper: (setId: string) => void;
  /** Strict CD exam: full mock or single skill, exact paper chosen. */
  onStartExam: (mode: 'full_mock' | LibrarySkill, setId: string) => void;
  /** Practice with help (replay/transcript/explanations), paper saved first. */
  onStartPractice: (skill: LibrarySkill, setId: string) => void;
  onResume: () => void;
}

/**
 * JumpInto-style library: track → set/test cards → skill sections.
 * Content is BandSprint's original Cambridge-style papers (honestly
 * counted from the real sets), never copied Cambridge book tests.
 */
export const TestPaperLibrary: React.FC<Props> = ({
  history, selectedSetId, defaultTrack, resume,
  onSelectPaper, onStartExam, onStartPractice, onResume,
}) => {
  const [track, setTrack] = useState<LibraryTrack | 'All'>(defaultTrack);
  const [mode, setMode] = useState<LibraryMode>('exam');
  const cards = useMemo(
    () => filterCardsByTrack(buildTestPaperCards(MOCK_EXAM_SETS, history), track),
    [history, track]
  );
  const total = MOCK_EXAM_SETS.length;

  // Resume banner clock: derived from the persisted absolute deadline
  // on every tick, so it shows the real remaining time even though the
  // CD clock kept running while the candidate was away.
  const resumeDeadlineAt = resume?.deadlineAt ?? null;
  const [resumeNow, setResumeNow] = useState(() => Date.now());
  useEffect(() => {
    if (!resumeDeadlineAt) return;
    setResumeNow(Date.now());
    const timer = window.setInterval(() => setResumeNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [resumeDeadlineAt]);
  const resumeRemaining =
    resumeDeadlineAt !== null ? resumeRemainingSec(resumeDeadlineAt, resumeNow) : null;

  return (
    <section data-testid="test-paper-library" className="space-y-4" aria-label="Test paper library">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#0E1F1E] dark:text-white flex items-center gap-2">
            <FileText className="w-5 h-5 text-[#0F4C45] dark:text-[#4DB6A4]" />
            Test Paper Library
          </h2>
          <p className="text-xs text-[#566664] dark:text-[#96B0AC] mt-1 max-w-xl">
            {total} original BandSprint papers in Cambridge style — pick a paper, then a skill
            or the full CD mock. Not copied Cambridge book tests.
          </p>
        </div>
        {/* Exam strict vs Practice help — never merged */}
        <div role="tablist" aria-label="Library mode" className="flex max-w-full overflow-x-auto snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden p-1 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25">
          {([
            { id: 'exam' as const, label: 'CD Exam Mock Test', icon: ShieldCheck },
            { id: 'practice' as const, label: 'Practice (with help)', icon: LifeBuoy },
          ]).map(({ id, label, icon: Icon }) => (
            <button
              key={id} type="button" role="tab" aria-selected={mode === id}
              data-testid={`library-mode-${id}`}
              onClick={() => setMode(id)}
              className={`shrink-0 snap-start whitespace-nowrap min-h-[44px] px-3 sm:px-3.5 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
                mode === id ? 'bg-[#0F4C45] text-white' : 'text-[#566664] dark:text-slate-300'
              }`}
            >
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </div>
      </div>

      <p className="text-xs rounded-xl px-3.5 py-2.5 bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 text-[#33403E] dark:text-slate-300">
        {mode === 'exam'
          ? 'Exam mode is strict like test day: timed, listening audio plays once, no transcript, captions or explanations until you finish.'
          : 'Practice mode helps you learn: replay audio, read the transcript and captions, see explanations, untimed. Your chosen paper is saved for the practice room.'}
      </p>

      {resume && (
        <button
          type="button" data-testid="library-resume-exam" onClick={onResume}
          className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#F4A62A] hover:bg-[#E0951B] text-[#0E1F1E] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span>
            Resume your in-progress CD exam ({resume.stage})
            {resumeRemaining !== null ? (
              <>
                {' — '}
                <span data-testid="library-resume-timer" className="font-mono tabular-nums">
                  {resumeRemaining > 0
                    ? `${formatResumeTimer(resumeRemaining)} left`
                    : 'stage time expired'}
                </span>
                {' (timer kept running)'}
              </>
            ) : (
              ' — timer kept running honestly'
            )}
          </span>
        </button>
      )}

      <div className="flex gap-2 max-w-full overflow-x-auto snap-x pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Track">
        {(['Academic', 'General Training', 'All'] as const).map((t) => (
          <button
            key={t} type="button" role="tab" aria-selected={track === t}
            data-testid={`library-track-${t === 'All' ? 'all' : t === 'Academic' ? 'academic' : 'gt'}`}
            onClick={() => setTrack(t)}
            className={`shrink-0 snap-start whitespace-nowrap min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-xs font-bold cursor-pointer border transition ${
              track === t
                ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                : 'bg-white dark:bg-[#11201E] text-[#566664] dark:text-slate-300 border-[#D3DDDA] dark:border-[#1E3330]'
            }`}
          >
            {t} ({t === 'All' ? total : buildTestPaperCards(MOCK_EXAM_SETS, history).filter((c) => c.track === t).length})
          </button>
        ))}
      </div>

      {cards.length === 0 ? (
        <p className="text-sm text-[#566664] dark:text-[#96B0AC] p-4 rounded-xl border border-dashed border-[#D3DDDA]">
          No {track} papers yet — we only list papers that really exist.
        </p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {cards.map((card) => {
            const selected = card.setId === selectedSetId;
            return (
              <article
                key={card.setId}
                data-testid={`library-paper-${card.setId}`}
                className={`p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#11201E] border transition ${
                  selected ? 'border-[#F4A62A] shadow-sm' : 'border-[#D3DDDA] dark:border-[#1E3330]'
                }`}
              >
                <button
                  type="button" onClick={() => onSelectPaper(card.setId)}
                  aria-pressed={selected}
                  className="w-full text-left cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#4DB6A4]">
                        {card.label}
                      </div>
                      <div className="text-sm font-bold text-[#0E1F1E] dark:text-white mt-0.5">{card.title}</div>
                      <div className="text-[11px] font-mono text-[#566664] dark:text-[#96B0AC] mt-1">
                        {card.difficulty} · Listening {card.listeningQuestions} Qs / {card.listeningSections} sections ·
                        Reading {card.readingQuestions} Qs · Writing 2 tasks · Speaking Parts 1–3
                      </div>
                    </div>
                    {selected && <CheckCircle2 className="w-5 h-5 text-[#0F4C45] dark:text-[#F4A62A] shrink-0" />}
                  </div>
                  <div className="mt-2 text-[11px] font-semibold">
                    {card.done ? (
                      <span className="text-[#0F4C45] dark:text-[#4DB6A4]">
                        Done ×{card.attempts}
                        {card.bestOverallBand !== null && <> · Best overall Band {card.bestOverallBand.toFixed(1)}</>}
                      </span>
                    ) : (
                      <span className="text-[#566664] dark:text-[#96B0AC]">Not attempted yet</span>
                    )}
                  </div>
                </button>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
                  {LIBRARY_SKILLS.map(({ id, label, meta }) => {
                    const Icon = SKILL_ICONS[id];
                    return (
                      <button
                        key={id} type="button"
                        data-testid={`library-${mode}-${card.setId}-${id}`}
                        onClick={() => {
                          onSelectPaper(card.setId);
                          if (mode === 'exam') onStartExam(id, card.setId);
                          else onStartPractice(id, card.setId);
                        }}
                        className="min-h-[48px] px-2 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#0F4C45] hover:text-white border border-[#D3DDDA] dark:border-[#1E3330] text-[#0E1F1E] dark:text-white text-xs font-bold cursor-pointer transition flex flex-col items-center justify-center gap-0.5"
                      >
                        <span className="inline-flex items-center gap-1.5"><Icon className="w-4 h-4" />{label}</span>
                        <span className="text-[10px] font-medium opacity-70">{meta}</span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  data-testid={`library-full-${card.setId}`}
                  disabled={mode === 'practice'}
                  title={mode === 'practice' ? 'Full mock is exam-only; pick a skill above for practice help' : undefined}
                  onClick={() => { onSelectPaper(card.setId); onStartExam('full_mock', card.setId); }}
                  className="mt-3 w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#0F4C45] hover:bg-[#0D3833] disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {mode === 'exam' ? 'Start full CD mock with this paper' : 'Full mock is CD Exam only — pick a skill for Practice'}
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
