import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Headphones,
  Mic,
  PenTool,
  RotateCcw,
  Square,
  Volume2,
  XCircle
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { EASE_EDITORIAL } from '../common/MotionPrimitives';
import { soundManager } from '../../utils/audioEffects';
import {
  LISTENING_SAMPLE_TURNS,
  SAMPLE_BAND6_DRAFT,
  SPEAKING_SAMPLE_PARTS,
  type PreviewTabId
} from './landingData';

export interface LandingInteractiveSandboxProps {
  focusRing: string;
  activePreviewTab: PreviewTabId;
  onSelectTab: (tab: PreviewTabId) => void;
  onStopAudio: () => void;
  onPreviewExamRoom: () => void;
  onStartFree: (targetRoute?: string) => void;
  writingDraftMode: 'band6' | 'band8' | 'custom';
  onChangeWritingDraftMode: (mode: 'band6' | 'band8' | 'custom') => void;
  customParagraph: string;
  onChangeCustomParagraph: (val: string) => void;
  activeWritingText: string;
  liveWritingEval: {
    words: number;
    sentences: number;
    uniqueRatio: number;
    scores: { tr: number; cc: number; lr: number; gra: number; overall: number };
    summary: string;
  };
  isPlayingSampleAudio: boolean;
  onPlayListeningSample: () => void;
  selectedListeningAnswer: string | null;
  onSelectListeningAnswer: (val: string) => void;
  showReadingEvidence: boolean;
  onToggleReadingEvidence: () => void;
  selectedReadingAnswer: 'TRUE' | 'FALSE' | 'NOT GIVEN' | null;
  onSelectReadingAnswer: (choice: 'TRUE' | 'FALSE' | 'NOT GIVEN') => void;
  selectedSpeakingPartIndex: number;
  onSelectSpeakingPartIndex: (idx: number) => void;
  onPlaySpeakingPrompt: () => void;
}

export const LandingInteractiveSandbox: React.FC<LandingInteractiveSandboxProps> = ({
  focusRing,
  activePreviewTab,
  onSelectTab,
  onStopAudio,
  onPreviewExamRoom,
  onStartFree,
  writingDraftMode,
  onChangeWritingDraftMode,
  customParagraph,
  onChangeCustomParagraph,
  activeWritingText,
  liveWritingEval,
  isPlayingSampleAudio,
  onPlayListeningSample,
  selectedListeningAnswer,
  onSelectListeningAnswer,
  showReadingEvidence,
  onToggleReadingEvidence,
  selectedReadingAnswer,
  onSelectReadingAnswer,
  selectedSpeakingPartIndex,
  onSelectSpeakingPartIndex,
  onPlaySpeakingPrompt
}) => {
  // Demos start unsolved: feedback, transcript, evidence and sample
  // answers stay hidden until the visitor has actually attempted each one.
  const [writingAttempted, setWritingAttempted] = useState(false);
  const [listeningAttempted, setListeningAttempted] = useState(false);
  const [speakingSampleRevealedFor, setSpeakingSampleRevealedFor] = useState<number | null>(null);
  const writingFeedbackVisible = writingAttempted && activeWritingText.trim().length > 0;
  const listeningTranscriptVisible = listeningAttempted || selectedListeningAnswer !== null;
  const readingAttempted = selectedReadingAnswer !== null;
  const evidenceVisible = showReadingEvidence && readingAttempted;
  return (
  <section id="practice" className="py-16 sm:py-24 border-t border-[#D3DDDA] bg-white">
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-semibold text-[#0F4C45]">
            Interactive Feedback Sandbox · No account required
          </p>
          <h2 className="font-display text-2xl sm:text-4xl font-bold text-[#0E1F1E] tracking-tight">
            Try one sample question from each IELTS module
          </h2>
        </div>
        <p className="text-sm text-[#566664] max-w-md">
          Try a heuristic Writing estimate on your own paragraph, play one Listening dialogue and Speaking prompts, or inspect Reading evidence for one question.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="IELTS Module Preview Switcher"
        className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 rounded-2xl bg-[#EEF3F1] border border-[#D3DDDA]"
      >
        {[
          { id: 'writing' as PreviewTabId, label: 'Writing', sub: 'Live Rubric Check', icon: PenTool },
          { id: 'listening' as PreviewTabId, label: 'Listening', sub: 'Trap Audio Drill', icon: Headphones },
          { id: 'reading' as PreviewTabId, label: 'Reading', sub: 'Evidence & TFNG', icon: BookOpen },
          { id: 'speaking' as PreviewTabId, label: 'Speaking', sub: 'Examiner Prompts', icon: Mic }
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activePreviewTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`preview-tab-${tab.id}`}
              aria-selected={isActive}
              aria-controls={`preview-panel-${tab.id}`}
              onClick={() => {
                soundManager.playBeep(540, 0.03);
                onStopAudio();
                onSelectTab(tab.id);
              }}
              className={`relative min-h-[52px] px-3.5 py-2.5 rounded-xl text-left transition-colors duration-150 flex items-center gap-3 cursor-pointer ${focusRing} ${
                isActive
                  ? 'bg-[#0F4C45] text-white shadow-sm'
                  : 'bg-transparent text-[#0E1F1E] hover:bg-white/70'
              }`}
            >
              <Icon className={`relative z-10 w-4 h-4 shrink-0 ${isActive ? 'text-[#F4A62A]' : 'text-[#0F4C45]'}`} />
              <div className="relative z-10 min-w-0">
                <div className="text-xs sm:text-sm font-semibold truncate">{tab.label}</div>
                <div className={`text-[11px] truncate ${isActive ? 'text-[#EEF3F1]/80' : 'text-[#566664]'}`}>
                  {tab.sub}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <div
        id={`preview-panel-${activePreviewTab}`}
        role="tabpanel"
        aria-labelledby={`preview-tab-${activePreviewTab}`}
        className="rounded-2xl bg-[#F7F9F8] border border-[#D3DDDA] overflow-hidden"
      >
        <div className="px-4 sm:px-6 py-3.5 bg-white border-b border-[#D3DDDA] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="text-[#566664] font-medium">
            <span className="font-semibold text-[#0E1F1E]">Interactive Preview</span>
            <span aria-hidden="true" className="mx-2">·</span>
            <span>
              {activePreviewTab === 'writing' && 'Writing Task 2 · Live 4-Criteria Rubric Estimator'}
              {activePreviewTab === 'listening' && 'Section 1 · Library Archival Workshop Dialogue'}
              {activePreviewTab === 'reading' && 'Academic Passage 1 · TRUE / FALSE / NOT GIVEN'}
              {activePreviewTab === 'speaking' && 'Speaking Parts 1–3 · Sample Examiner Prompts'}
            </span>
          </div>
          <button
            type="button"
            onClick={onPreviewExamRoom}
            className={`font-semibold text-[#0F4C45] hover:underline underline-offset-4 inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap cursor-pointer ${focusRing}`}
          >
            <span>Preview a full mock test</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={activePreviewTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: EASE_EDITORIAL }}
          >
            {activePreviewTab === 'writing' && (
              <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#566664]">
                      Prompt: Should public transport be free in major cities?
                    </span>
                    <div className="inline-flex rounded-xl bg-[#EEF3F1] p-1 border border-[#D3DDDA]">
                      {[
                        { id: 'band6' as const, label: 'Simpler Draft' },
                        { id: 'band8' as const, label: 'Stronger Revision' },
                        { id: 'custom' as const, label: 'Write Your Own' }
                      ].map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => {
                            setWritingAttempted(true);
                            onChangeWritingDraftMode(mode.id);
                          }}
                          className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${focusRing} ${
                            writingDraftMode === mode.id
                              ? 'bg-white text-[#0E1F1E] shadow-2xs'
                              : 'text-[#566664] hover:text-[#0E1F1E]'
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {writingDraftMode === 'custom' ? (
                    <div className="space-y-2">
                      <textarea
                        value={customParagraph}
                        onChange={(e) => { setWritingAttempted(true); onChangeCustomParagraph(e.target.value); }}
                        rows={6}
                        placeholder="Write or paste a Task 2 body paragraph here to test live rubric scoring..."
                        className={`w-full p-4 rounded-xl bg-white border border-[#D3DDDA] text-sm text-[#0E1F1E] leading-relaxed resize-y ${focusRing}`}
                      />
                      <div className="flex items-center justify-between text-xs text-[#566664]">
                        <span className="font-mono tabular-nums">
                          {liveWritingEval.words} words · {liveWritingEval.sentences} sentences · {liveWritingEval.uniqueRatio}% lexical variety
                        </span>
                        <button
                          type="button"
                          onClick={() => { setWritingAttempted(true); onChangeCustomParagraph(SAMPLE_BAND6_DRAFT); }}
                          className="inline-flex min-h-[44px] items-center gap-1 px-1 text-[#0F4C45] font-semibold hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reset sample</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="p-5 rounded-xl bg-white border border-[#D3DDDA] space-y-3">
                      <div className="flex items-center justify-between text-xs text-[#566664]">
                        <span className="font-semibold text-[#0F4C45]">
                          {writingDraftMode === 'band8'
                            ? 'Rubric-Upgraded Excerpt · C1 Lexical Precision'
                            : 'Candidate Draft · Mechanical Linking & General Lexis'}
                        </span>
                        <span className="font-mono tabular-nums">{liveWritingEval.words} words</span>
                      </div>
                      <p className="text-sm sm:text-base text-[#0E1F1E] leading-relaxed">
                        “{activeWritingText}”
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setWritingAttempted(true);
                          onChangeCustomParagraph(activeWritingText);
                          onChangeWritingDraftMode('custom');
                        }}
                        className="text-xs font-semibold text-[#0F4C45] hover:underline cursor-pointer"
                      >
                        Edit this paragraph to watch the band breakdown update →
                      </button>
                    </div>
                  )}

                  <p className="text-xs text-[#566664] leading-relaxed">
                    Local heuristic preview on one paragraph — not an examiner score. Inside your free account, AI Writing evaluates full Task 1 &amp; Task 2 essays with grammar corrections and model rewrites when available.
                  </p>
                </div>

                <div className="lg:col-span-5 p-5 rounded-xl bg-white border border-[#D3DDDA] flex flex-col justify-between gap-4">
                  <div className="space-y-4">
                    <div className="flex items-baseline justify-between border-b border-[#EEF3F1] pb-3">
                      <div>
                        <div className="text-xs font-semibold text-[#566664]">Estimated Paragraph Band</div>
                        <div className="text-[11px] text-[#566664] mt-0.5">Live heuristic preview</div>
                      </div>
                      <div className="font-mono text-2xl font-bold text-[#0F4C45] tabular-nums">
                        {writingFeedbackVisible && liveWritingEval.scores.overall > 0 ? liveWritingEval.scores.overall.toFixed(1) : '—'}
                      </div>
                    </div>

                    {writingFeedbackVisible ? (
                    <>
                    <div className="grid grid-cols-2 gap-3">
                      {[
                        { code: 'TR', label: 'Task Response', score: liveWritingEval.scores.tr },
                        { code: 'CC', label: 'Coherence', score: liveWritingEval.scores.cc },
                        { code: 'LR', label: 'Lexical Resource', score: liveWritingEval.scores.lr },
                        { code: 'GRA', label: 'Grammar Range', score: liveWritingEval.scores.gra }
                      ].map((crit) => (
                        <div key={crit.code} className="p-3 rounded-xl bg-[#F7F9F8] border border-[#EEF3F1]">
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-xs font-semibold text-[#566664]">{crit.code}</span>
                            <span className="font-mono text-sm font-bold text-[#0E1F1E] tabular-nums">
                              {crit.score > 0 ? crit.score.toFixed(1) : '—'}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#566664] mt-1">{crit.label}</div>
                        </div>
                      ))}
                    </div>

                    <div className="pt-2 border-t border-[#EEF3F1] space-y-1.5">
                      <div className="text-xs font-semibold text-[#0E1F1E]">Diagnostic Feedback</div>
                      <p className="text-xs text-[#566664] leading-relaxed">{liveWritingEval.summary}</p>
                    </div>
                    </>
                    ) : (
                      <div className="space-y-3">
                        <p className="text-xs text-[#566664] leading-relaxed">
                          {activeWritingText.trim()
                            ? 'Read the draft first, then reveal the rubric feedback — or edit it / write your own paragraph and the feedback appears.'
                            : 'Write your own paragraph first — rubric feedback appears once you have attempted a draft.'}
                        </p>
                        {activeWritingText.trim() && (
                          <button
                            type="button"
                            onClick={() => setWritingAttempted(true)}
                            className={`min-h-[44px] px-4 py-2 rounded-xl border border-[#0F4C45] text-[#0F4C45] text-xs font-semibold hover:bg-[#EEF3F1] transition-colors cursor-pointer ${focusRing}`}
                          >
                            Show rubric feedback
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onStartFree('/learn/diagnostic')}
                    className={`min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer ${focusRing}`}
                  >
                    <span>Start free diagnostic</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {activePreviewTab === 'listening' && (
              <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-white border border-[#D3DDDA]">
                    <div>
                      <div className="text-sm font-semibold text-[#0E1F1E]">Multi-Speaker Dialogue Preview</div>
                      <div className="text-xs text-[#566664]">
                        Listen for the speaker’s self-correction — a classic Section 1 distractor.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setListeningAttempted(true); onPlayListeningSample(); }}
                      className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${focusRing} ${
                        isPlayingSampleAudio
                          ? 'bg-rose-700 hover:bg-rose-800 text-white'
                          : 'bg-[#0F4C45] hover:bg-[#0B3833] text-white'
                      }`}
                    >
                      {isPlayingSampleAudio ? (
                        <>
                          <Square className="w-3.5 h-3.5 fill-current" />
                          <span>Stop Audio</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-4 h-4" />
                          <span>Play Dialogue</span>
                        </>
                      )}
                    </button>
                  </div>

                  {listeningTranscriptVisible ? (
                  <div className="divide-y divide-[#EEF3F1] rounded-xl bg-white border border-[#D3DDDA] overflow-hidden">
                    {LISTENING_SAMPLE_TURNS.map((turn, idx) => (
                      <div key={idx} className="p-4 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#0F4C45]">{turn.speaker}</span>
                          <span className="font-mono text-[#566664]">{turn.accent}</span>
                        </div>
                        <p className="text-sm text-[#0E1F1E] leading-relaxed">“{turn.line}”</p>
                      </div>
                    ))}
                  </div>
                  ) : (
                    <div className="p-4 rounded-xl bg-white border border-[#D3DDDA] text-xs text-[#566664] leading-relaxed">
                      Transcript hidden until you attempt it — play the dialogue and answer from what you hear first. The transcript appears after you play it or choose an answer.
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 p-5 rounded-xl bg-white border border-[#D3DDDA] space-y-4">
                  <div className="space-y-1">
                    <p className="text-xs font-mono text-[#566664]">Question 1 · Time Choice (demo)</p>
                    <h3 className="text-base font-bold text-[#0E1F1E]">
                      What time does Saturday registration actually begin?
                    </h3>
                  </div>

                  <div className="space-y-2">
                    {['9:30 AM', '10:15 AM', '11:00 AM'].map((option) => {
                      const shortVal = option;
                      const isSelected = selectedListeningAnswer === shortVal;
                      const isCorrectOption = shortVal === '10:15 AM';
                      return (
                        <button
                          key={option}
                          type="button"
                          onClick={() => {
                            soundManager.playBeep(520, 0.02);
                            onSelectListeningAnswer(shortVal);
                          }}
                          className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-left text-sm font-medium border transition-colors flex items-center justify-between cursor-pointer ${focusRing} ${
                            isSelected
                              ? isCorrectOption
                                ? 'bg-[#EEF3F1] border-[#0F4C45] text-[#0E1F1E] font-semibold'
                                : 'bg-rose-50 border-rose-400 text-rose-900 font-semibold'
                              : 'bg-[#F7F9F8] border-[#D3DDDA] text-[#566664] hover:border-[#0F4C45]/50'
                          }`}
                        >
                          <span>{option}</span>
                          {isSelected && isCorrectOption && (
                            <CheckCircle2 className="w-4 h-4 text-[#0F4C45] shrink-0" />
                          )}
                          {isSelected && !isCorrectOption && (
                            <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {selectedListeningAnswer !== null ? (
                  <div className="pt-3 border-t border-[#EEF3F1] space-y-1.5 text-xs">
                    <div className="font-semibold text-[#0E1F1E]">
                      {selectedListeningAnswer === '10:15 AM'
                        ? 'Correct — 10:15 AM avoids the self-correction trap.'
                        : 'Trap alert — 9:30 AM was superseded by the speaker.'}
                    </div>
                    <p className="text-[#566664] leading-relaxed">
                      In Section 1, speakers often mention an initial time or fee before revising it immediately afterward.
                    </p>
                    <p className="text-[#0F4C45] leading-relaxed font-medium">
                      বাংলা ব্যাখ্যা: ফ্লায়ারে ৯:৩০ লেখা থাকলেও কিউরেটর সময় পরিবর্তন করে ১০:১৫ করেছেন। তাই সঠিক উত্তর ১০:১৫।
                    </p>
                  </div>
                  ) : (
                    <p className="pt-3 border-t border-[#EEF3F1] text-xs text-[#566664]">
                      Choose an answer to see feedback.
                    </p>
                  )}
                </div>
              </div>
            )}

            {activePreviewTab === 'reading' && (
              <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 p-5 rounded-xl bg-white border border-[#D3DDDA] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#566664]">
                      Academic Reading Passage Excerpt
                    </span>
                    <button
                      type="button"
                      disabled={!readingAttempted}
                      title={readingAttempted ? undefined : 'Answer the question first, then reveal the evidence'}
                      onClick={onToggleReadingEvidence}
                      className={`min-h-[44px] text-xs font-semibold px-3 py-1 rounded-lg border transition-colors cursor-pointer ${focusRing} ${
                        evidenceVisible
                          ? 'bg-[#FEF6E8] border-[#F4A62A] text-[#0E1F1E]'
                          : 'bg-[#F7F9F8] border-[#D3DDDA] text-[#566664] disabled:opacity-60 disabled:cursor-not-allowed'
                      }`}
                    >
                      {!readingAttempted
                        ? 'Evidence Highlight: answer first'
                        : evidenceVisible
                        ? 'Evidence Highlight: On'
                        : 'Evidence Highlight: Off'}
                    </button>
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#0E1F1E]">
                    Urban Micro-Climate Regulation in Early Stone Architecture
                  </h3>
                  <p className="text-sm text-[#566664] leading-relaxed">
                    Throughout the nineteenth century, municipal engineers assumed that dense limestone facades merely trapped solar radiation. However, archival thermal measurements from 1894 demonstrate that{' '}
                    <span
                      className={
                        evidenceVisible
                          ? 'bg-[#FEF6E8] text-[#0E1F1E] px-1 py-0.5 rounded font-medium'
                          : 'text-[#0E1F1E]'
                      }
                    >
                      ventilated courtyard corridors reduced midday interior temperatures by up to four degrees Celsius compared with open boulevard structures, though night-time heat retention remained unchanged.
                    </span>
                  </p>
                </div>

                <div className="lg:col-span-5 p-5 rounded-xl bg-white border border-[#D3DDDA] space-y-4">
                  <div className="space-y-1">
                    <p className="text-xs font-mono text-[#566664]">Sample Question · TRUE / FALSE / NOT GIVEN</p>
                    <p className="text-sm font-semibold text-[#0E1F1E] leading-snug">
                      “Ventilated courtyard corridors lowered both midday and night-time temperatures inside stone buildings.”
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {(['TRUE', 'FALSE', 'NOT GIVEN'] as const).map((choice) => {
                      const isSelected = selectedReadingAnswer === choice;
                      return (
                        <button
                          key={choice}
                          type="button"
                          onClick={() => {
                            soundManager.playBeep(520, 0.02);
                            onSelectReadingAnswer(choice);
                          }}
                          className={`min-h-[44px] px-2.5 py-2 rounded-xl font-mono text-xs font-semibold border transition-colors cursor-pointer ${focusRing} ${
                            isSelected
                              ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                              : 'bg-[#F7F9F8] text-[#0E1F1E] border-[#D3DDDA] hover:border-[#0F4C45]/50'
                          }`}
                        >
                          {choice}
                        </button>
                      );
                    })}
                  </div>

                  {readingAttempted ? (
                  <div className="pt-3 border-t border-[#EEF3F1] space-y-1.5 text-xs">
                    <div className="font-semibold text-[#0E1F1E]">
                      {selectedReadingAnswer === 'FALSE'
                        ? 'Correct — FALSE (Direct Contradiction)'
                        : 'Check the qualifier — why the answer is FALSE'}
                    </div>
                    <p className="text-[#566664] leading-relaxed">
                      Midday temperatures dropped, but the passage states explicitly that{' '}
                      <strong className="text-[#0E1F1E]">night-time heat retention remained unchanged</strong>.
                    </p>
                    <p className="text-[#0F4C45] leading-relaxed font-medium">
                      বাংলা ব্যাখ্যা: প্যাসেজে স্পষ্ট বলা হয়েছে রাতের তাপমাত্রা অপরিবর্তিত ছিল (“remained unchanged”), তাই “both midday and night-time” দাবিটি FALSE।
                    </p>
                  </div>
                  ) : (
                    <p className="pt-3 border-t border-[#EEF3F1] text-xs text-[#566664]">
                      Choose TRUE, FALSE or NOT GIVEN to see feedback and unlock the evidence highlight.
                    </p>
                  )}
                </div>
              </div>
            )}

            {activePreviewTab === 'speaking' && (
              <div className="p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 space-y-4">
                  <div className="grid grid-cols-3 gap-2">
                    {['Part 1 · Interview', 'Part 2 · Cue Card', 'Part 3 · Discussion'].map((label, idx) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => {
                          soundManager.playBeep(520, 0.02);
                          onStopAudio();
                          onSelectSpeakingPartIndex(idx);
                        }}
                        className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${focusRing} ${
                          selectedSpeakingPartIndex === idx
                            ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                            : 'bg-white text-[#566664] border-[#D3DDDA] hover:text-[#0E1F1E]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="p-5 rounded-xl bg-white border border-[#D3DDDA] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-[#0F4C45]">
                          {SPEAKING_SAMPLE_PARTS[selectedSpeakingPartIndex].part}
                        </div>
                        <div className="text-xs text-[#566664] mt-0.5">
                          Examiner: {SPEAKING_SAMPLE_PARTS[selectedSpeakingPartIndex].examiner}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={onPlaySpeakingPrompt}
                        className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${focusRing} ${
                          isPlayingSampleAudio
                            ? 'bg-rose-700 hover:bg-rose-800 text-white'
                            : 'bg-[#0F4C45] hover:bg-[#0B3833] text-white'
                        }`}
                      >
                        {isPlayingSampleAudio ? (
                          <>
                            <Square className="w-3.5 h-3.5 fill-current" />
                            <span>Stop Audio</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5" />
                            <span>Hear Examiner Prompt</span>
                          </>
                        )}
                      </button>
                    </div>

                    <p className="text-sm sm:text-base font-semibold text-[#0E1F1E] leading-relaxed">
                      “{SPEAKING_SAMPLE_PARTS[selectedSpeakingPartIndex].prompt}”
                    </p>
                  </div>
                </div>

                <div className="lg:col-span-5 p-5 rounded-xl bg-white border border-[#D3DDDA] space-y-3">
                  {speakingSampleRevealedFor === selectedSpeakingPartIndex ? (
                  <>
                  <div className="text-xs font-semibold text-[#566664]">
                    Short Sample Response &amp; Criterion Note (not examiner-marked)
                  </div>
                  <p className="text-sm text-[#0E1F1E] leading-relaxed">
                    “{SPEAKING_SAMPLE_PARTS[selectedSpeakingPartIndex].sampleResponse}”
                  </p>
                  <div className="pt-3 border-t border-[#EEF3F1] text-xs text-[#566664] leading-relaxed">
                    {SPEAKING_SAMPLE_PARTS[selectedSpeakingPartIndex].rubricNote}
                  </div>
                  </>
                  ) : (
                    <div className="space-y-3">
                      <div className="text-xs font-semibold text-[#566664]">
                        Sample response hidden
                      </div>
                      <p className="text-xs text-[#566664] leading-relaxed">
                        Answer the prompt out loud first — then reveal the short sample response and criterion note to compare. Part 2 samples here are openings, not full 1–2 minute turns.
                      </p>
                      <button
                        type="button"
                        onClick={() => setSpeakingSampleRevealedFor(selectedSpeakingPartIndex)}
                        className={`min-h-[44px] px-4 py-2 rounded-xl border border-[#0F4C45] text-[#0F4C45] text-xs font-semibold hover:bg-[#EEF3F1] transition-colors cursor-pointer ${focusRing}`}
                      >
                        I&apos;ve tried answering — show sample
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  </section>
  );
};
