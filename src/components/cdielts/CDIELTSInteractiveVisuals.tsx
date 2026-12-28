import React from 'react';
import { Check, Compass, Layers } from 'lucide-react';
import {
  deriveListeningMapPlan,
  type MapQuestionLike,
} from '../../utils/listeningMapVisual';
import { MOCK_EXAM_SETS, getExamListeningSection } from '../../data/mockExams';

interface InteractiveMapProps {
  currentAnswer: string;
  onSelectPin: (letter: string) => void;
  disabled?: boolean;
  /** Listening part this map belongs to (1-4). The header derives
   *  from this — it used to hardcode SECTION 2, so Set 17 Part 1's
   *  map was mislabelled even after a previous header-only fix,
   *  because the plan content was one invented campus for all sets. */
  sectionNumber?: number;
  /** Section title for the header; falls back to a neutral label. */
  title?: string;
  /** The part's map questions; the plan is derived from these.
   *  ListeningPracticeMode (owned by the audio agent) still passes
   *  only title+sectionNumber, so when questions are absent they
   *  are resolved from the canonical set whose section title
   *  matches — titles are unique across sets (unit-tested). */
  questions?: MapQuestionLike[];
}

function resolveQuestions(
  sectionNumber?: number,
  title?: string
): MapQuestionLike[] | undefined {
  if (!sectionNumber || sectionNumber < 1 || sectionNumber > 4 || !title) return undefined;
  for (const set of MOCK_EXAM_SETS) {
    const detail = getExamListeningSection(set, sectionNumber as 1 | 2 | 3 | 4);
    if (detail.title !== title) continue;
    const start = (sectionNumber - 1) * 10;
    return set.questions
      .filter((q) => q.section === 'listening')
      .slice(start, start + 10)
      .filter(
        (q) =>
          (q.type || '').toLowerCase().includes('map') ||
          (q.prompt || '').toLowerCase().includes('floor plan')
      );
  }
  return undefined;
}

export const CDIELTSSVGMap: React.FC<InteractiveMapProps> = ({
  currentAnswer,
  onSelectPin,
  disabled,
  sectionNumber,
  title,
  questions
}) => {
  const plan = deriveListeningMapPlan({
    sectionNumber,
    title,
    questions: questions ?? resolveQuestions(sectionNumber, title),
  });
  const pins = plan.pins;

  return (
    <div className="border-2 border-slate-400 bg-[#F8FAFC] p-3 space-y-2 font-mono text-xs select-none">
      <div className="flex items-center justify-between border-b border-slate-300 pb-1.5 text-[11px] font-bold text-[#002F6C]">
        <div className="flex items-center gap-1.5 min-w-0">
          <Compass className="w-3.5 h-3.5 text-blue-700 shrink-0" />
          <span className="min-w-0 truncate">{plan.header}</span>
        </div>
        <span className="text-slate-500 shrink-0">
          {plan.clickable
            ? '[Click a pin to select your answer]'
            : '[Plan points — answer each question below]'}
        </span>
      </div>

      <div className="relative w-full max-w-[500px] mx-auto bg-slate-100 border border-slate-300 shadow-inner rounded-none overflow-hidden">
        <svg
          viewBox="0 0 500 280"
          className="w-full h-auto"
          style={{ maxHeight: '240px' }}
          role="img"
          aria-label={plan.header}
        >
          <rect width="500" height="280" fill="#F1F5F9" />
          <path d="M 0 140 Q 250 120 500 140" stroke="#CBD5E1" strokeWidth="16" fill="none" />
          <path d="M 250 0 L 250 280" stroke="#CBD5E1" strokeWidth="14" fill="none" />

          {/* Subject of the question (single map MCQ), e.g. the
              Pottery Studio in Set 17 Part 1. Landmarks are placed
              neutrally around it — the plan must not reveal which
              one adjoins it; that is what the audio asks. */}
          {plan.subject && (
            <g>
              <rect x="185" y="118" width="130" height="44" fill="#DBEAFE" stroke="#2563EB" strokeWidth="2" />
              <text x="250" y="144" fontSize="11" textAnchor="middle" fill="#1E3A8A" fontWeight="bold">
                {plan.subject.length > 24 ? `${plan.subject.slice(0, 23)}…` : plan.subject}
              </text>
            </g>
          )}

          {/* Compass Rose */}
          <g transform="translate(460, 35)">
            <circle cx="0" cy="0" r="14" fill="white" stroke="#64748B" strokeWidth="1" />
            <path d="M 0 -11 L 3 0 L 0 -3 L -3 0 Z" fill="#DC2626" />
            <path d="M 0 11 L 3 0 L 0 3 L -3 0 Z" fill="#64748B" />
            <text x="0" y="-13" fontSize="8" textAnchor="middle" fontWeight="bold" fill="#DC2626">N</text>
          </g>

          {pins.map((pin) => {
            const isSelected =
              plan.clickable &&
              currentAnswer.trim().toUpperCase().startsWith(pin.answerLetter || pin.letter);
            return (
              <g
                key={pin.letter}
                transform={`translate(${pin.x}, ${pin.y})`}
                onClick={() =>
                  plan.clickable && !disabled && onSelectPin(pin.answerLetter || pin.letter)
                }
                className={plan.clickable ? 'cursor-pointer' : undefined}
              >
                <circle
                  cx="0"
                  cy="0"
                  r="14"
                  fill={isSelected ? '#002F6C' : '#FFFFFF'}
                  stroke={isSelected ? '#001F4D' : '#DC2626'}
                  strokeWidth="3"
                />
                <text
                  x="0"
                  y="4"
                  fontSize="12"
                  textAnchor="middle"
                  fontWeight="black"
                  fill={isSelected ? '#FFFFFF' : '#DC2626'}
                  fontFamily="monospace"
                >
                  {pin.letter}
                </text>
                <text
                  x="0"
                  y="28"
                  fontSize="9"
                  textAnchor="middle"
                  fill="#334155"
                  fontWeight="bold"
                >
                  {pin.label.length > 30 ? `${pin.label.slice(0, 29)}…` : pin.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Pin labels in full; buttons only when a pin click is an
          answer (single map MCQ). Labelling-group points are
          reference chips — their letters are places, not options. */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
        {pins.map((pin) => {
          const isSelected =
            plan.clickable &&
            currentAnswer.trim().toUpperCase().startsWith(pin.answerLetter || pin.letter);
          const content = (
            <>
              <span className="min-w-0 truncate">
                [{pin.letter}] {pin.label}
              </span>
              {isSelected && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
            </>
          );
          return plan.clickable ? (
            <button
              key={pin.letter}
              type="button"
              disabled={disabled}
              onClick={() => onSelectPin(pin.answerLetter || pin.letter)}
              className={`p-1.5 border-2 text-[11px] font-bold flex items-center justify-between cursor-pointer rounded-none ${
                isSelected
                  ? 'bg-[#002F6C] text-white border-[#001F4D]'
                  : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-300'
              }`}
            >
              {content}
            </button>
          ) : (
            <div
              key={pin.letter}
              className="p-1.5 border-2 text-[11px] font-bold flex items-center justify-between rounded-none bg-white text-slate-800 border-slate-300"
            >
              {content}
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface MatchingHeadingsProps {
  currentAnswer: string;
  onSelectHeading: (roman: string) => void;
  disabled?: boolean;
}

export const CDIELTSMatchingHeadingsPicker: React.FC<MatchingHeadingsProps> = ({
  currentAnswer,
  onSelectHeading,
  disabled
}) => {
  const headings = [
    { roman: 'i', text: 'Cognitive reserve and resistance against neurodegeneration' },
    { roman: 'ii', text: 'Reversal of outdated deficit hypotheses through neuroimaging' },
    { roman: 'iii', text: 'Executive control network and bilingual mental gymnastics' },
    { roman: 'iv', text: 'Adult neuroplasticity and hippocampal structural expansions' },
    { roman: 'v', text: 'Monolingual educational interventions and early childhood policy' }
  ];

  return (
    <div className="border-2 border-slate-400 bg-white p-3 space-y-2 font-mono text-xs select-none">
      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-[#002F6C] border-b border-slate-300 pb-1.5">
        <Layers className="w-3.5 h-3.5 text-blue-700" />
        <span>SELECT MATCHING HEADING (LIST OF HEADINGS i–v):</span>
      </div>

      <div className="space-y-1.5">
        {headings.map((h) => {
          const isSelected = currentAnswer.toLowerCase() === h.roman.toLowerCase();
          return (
            <div
              key={h.roman}
              onClick={() => !disabled && onSelectHeading(h.roman)}
              className={`p-2.5 border-2 flex items-start gap-2.5 cursor-pointer rounded-none transition-none ${
                isSelected
                  ? 'bg-[#002F6C] text-white border-[#001F4D]'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-800 border-slate-300'
              }`}
            >
              <span className={`px-1.5 py-0.5 font-bold font-mono text-xs border ${isSelected ? 'border-white bg-white/20' : 'border-slate-400 bg-white'} shrink-0`}>
                {h.roman}
              </span>
              <span className="text-xs font-sans leading-tight flex-1">
                {h.text}
              </span>
              {isSelected && <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />}
            </div>
          );
        })}
      </div>
    </div>
  );
};
