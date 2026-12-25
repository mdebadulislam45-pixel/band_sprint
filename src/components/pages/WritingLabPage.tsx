import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  PenTool,
  BarChart3,
  Lightbulb,
  Sparkles
} from 'lucide-react';
import { AIMockSuite } from '../AIMockSuite';
import { Task1Visualizer } from '../Task1Visualizer';
import { ArgumentMatrix } from '../ArgumentMatrix';
import {
  ACADEMIC_WRITING_SETS,
  CDIELTSWritingExamRoom,
  convertDraftToWritingTestSet,
  GENERAL_TRAINING_WRITING_SETS,
  type WritingExamFormat
} from '../cdielts/CDIELTSWritingExamRoom';
import { MockSetCardsPicker } from '../common/MockSetCardsPicker';
import { WritingModeSelector } from '../writing/WritingModeSelector';
import { SentenceUpgradeClinic } from '../writing/SentenceUpgradeClinic';
import { CandidateAiPilotPanel } from '../common/CandidateAiPilotPanel';
import { BandCalibrationLadderCard } from '../writing/BandCalibrationLadderCard';
import {
  VolumeWritingPromptsPicker,
  type SelectedWritingVolumePrompt
} from '../writing/VolumeWritingPromptsPicker';
import { soundManager } from '../../utils/audioEffects';
import { useFullScreenSection } from '../../hooks/useFullScreenSection';

interface WritingLabPageProps {
  onBack: () => void;
  userApiKey?: string;
  initialText?: string;
  initialPrompt?: string;
  initialLocalMode?: 'selector' | 'exam' | 'practice';
  onShowToast: (msg: string) => void;
  onTransferToMock: (text: string, title: string) => void;
}

export const WritingLabPage: React.FC<WritingLabPageProps> = ({
  onBack,
  initialText,
  initialPrompt,
  initialLocalMode = 'selector',
  onShowToast,
  onTransferToMock
}) => {
  const [selectedLocalMode, setSelectedLocalMode] = useState<'selector' | 'exam' | 'practice'>(
    initialLocalMode
  );
  const [activeTab, setActiveTab] = useState<'task2' | 'upgrades' | 'task1' | 'pestle' | 'ai_pilots'>('task2');
  const [customPilotSet, setCustomPilotSet] = useState<any>(null);
  const [sandboxPromptSelection, setSandboxPromptSelection] = useState<{
    prompt: string;
    taskNumber: 1 | 2;
    promptId: string;
    nonce: number;
  } | null>(null);
  const [examLaunchOverride, setExamLaunchOverride] = useState<{
    taskNumber: 1 | 2;
    promptText: string;
    format: WritingExamFormat;
    volume: number;
  } | null>(null);
  const [selectedExamSet, setSelectedExamSet] = useState<{
    id: string;
    format: WritingExamFormat;
  } | null>(null);
  const [pickerFormat, setPickerFormat] = useState<WritingExamFormat>('Academic');
  const [editorPromptId, setEditorPromptId] = useState<string>('');
  const { overlayClassName } = useFullScreenSection(selectedLocalMode === 'exam');

  useEffect(() => {
    setSelectedLocalMode(initialLocalMode);
  }, [initialLocalMode]);

  const handleExitSubMode = () => {
    if (initialLocalMode !== 'selector') {
      onBack();
      return;
    }
    setSelectedLocalMode('selector');
  };

  const handleLoadVolumePromptInSandbox = (item: SelectedWritingVolumePrompt) => {
    soundManager.playBeep(600, 0.04);
    setSandboxPromptSelection({
      prompt: item.promptText,
      taskNumber: item.taskNumber,
      promptId: item.promptId,
      nonce: Date.now()
    });
    setActiveTab('task2');
    onShowToast(`Loaded Vol ${item.volume} (${item.format} · Part ${item.taskNumber}) prompt`);
  };

  const handleOpenVolumePromptInExam = (item: SelectedWritingVolumePrompt) => {
    soundManager.playSuccess();
    setCustomPilotSet(null);
    setExamLaunchOverride({
      taskNumber: item.taskNumber,
      promptText: item.promptText,
      format: item.format,
      volume: item.volume
    });
    setSelectedLocalMode('exam');
    onShowToast(`Opened Vol ${item.volume} Part ${item.taskNumber} in CD Exam Mock Test`);
  };

  if (selectedLocalMode === 'exam') {
    const hasChosenExamPaper = Boolean(
      selectedExamSet || examLaunchOverride || customPilotSet || initialPrompt
    );

    if (!hasChosenExamPaper) {
      const formatSets =
        pickerFormat === 'Academic' ? ACADEMIC_WRITING_SETS : GENERAL_TRAINING_WRITING_SETS;
      return (
        <div
          data-testid="writing-exam-initial-picker"
          className={`${overlayClassName} h-dvh max-h-dvh overflow-y-auto bg-[#F7F9F8] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] font-sans`}
        >
          <header className="sticky top-0 z-20 w-full bg-white dark:bg-[#11201E] border-b border-[#D3DDDA] dark:border-[#1F8A70]/30 px-4 sm:px-6 py-3">
            <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={handleExitSubMode}
                  className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/40 hover:border-[#0F4C45] text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
                <span className="hidden min-[430px]:inline px-2.5 py-0.5 rounded bg-[#0F4C45] text-white text-[11px] font-mono font-bold uppercase tracking-wider shrink-0">
                  CD Exam Mock Test
                </span>
                <h1 className="font-display text-sm sm:text-base font-bold truncate min-w-0">
                  Choose a Writing Exam Paper
                </h1>
              </div>
            </div>
          </header>

          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-16 space-y-6">
            <section className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="font-display text-base sm:text-lg font-bold">
                    Full 60-Minute Writing Sets (Task 1 &amp; Task 2)
                  </h2>
                  <p className="text-xs text-[#566664] dark:text-slate-300">
                    Choose Academic or General Training and pick the exact paper before the timer starts.
                  </p>
                </div>

                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25">
                  {(['Academic', 'General Training'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setPickerFormat(fmt)}
                      className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                        pickerFormat === fmt
                          ? 'bg-[#0F4C45] text-white'
                          : 'text-[#566664] dark:text-slate-300'
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>

              <MockSetCardsPicker
                variant="exam"
                columns={2}
                testIdPrefix="writing-exam-lobby-card"
                selectedId=""
                items={formatSets.map((s) => ({
                  id: s.id,
                  title: s.title,
                  format: s.format || pickerFormat,
                  questionCount: 2,
                  draftSummary: 'Task 1 & 2'
                }))}
                onSelect={(nextId) => {
                  soundManager.playSuccess();
                  setExamLaunchOverride(null);
                  setCustomPilotSet(null);
                  setSelectedExamSet({ id: nextId, format: pickerFormat });
                }}
              />
            </section>

            <section className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-5 sm:p-6">
              <VolumeWritingPromptsPicker
                activePromptId={sandboxPromptSelection?.promptId}
                onLoadInSandbox={(item) => {
                  handleLoadVolumePromptInSandbox(item);
                  setSelectedLocalMode('practice');
                }}
                onOpenInExamRoom={(item) => {
                  setSelectedExamSet(null);
                  handleOpenVolumePromptInExam(item);
                }}
              />
            </section>
          </div>
        </div>
      );
    }

    return (
      <div className={`${overlayClassName} h-dvh max-h-dvh min-h-0 overflow-hidden bg-[#F7F9F8] dark:bg-[#0B1514]`}>
        <CDIELTSWritingExamRoom
          key={selectedExamSet?.id || examLaunchOverride?.promptText || customPilotSet?.id || 'writing-exam'}
          onExit={() => {
            setExamLaunchOverride(null);
            setSelectedExamSet(null);
            handleExitSubMode();
          }}
          onShowToast={onShowToast}
          initialText={initialText}
          initialTask={examLaunchOverride?.taskNumber || 1}
          initialFormat={selectedExamSet?.format || examLaunchOverride?.format || 'Academic'}
          initialSetId={selectedExamSet?.id}
          initialPrompt={examLaunchOverride?.promptText || initialPrompt}
          customPilotSet={customPilotSet}
          onExitPilot={() => {
            setCustomPilotSet(null);
            onShowToast('Exited AI Writing Pilot and restored standard Writing sets.');
          }}
          onOpenAiPilots={() => {
            setSelectedLocalMode('practice');
            setActiveTab('ai_pilots');
            soundManager.playBeep(620, 0.04);
          }}
          onOpenAuxiliaryLabs={() => {
            setSelectedLocalMode('practice');
            setActiveTab('task1');
            soundManager.playBeep(600, 0.04);
          }}
        />
      </div>
    );
  }

  if (selectedLocalMode === 'practice') {
    return (
      <div className="w-full min-h-[calc(100dvh-7rem)] space-y-5 animate-fade-in pb-16">
        {/* Top Bar with Back Button & Tab Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={handleExitSubMode}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45] text-[#0E1F1E] dark:text-slate-200 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{initialLocalMode !== 'selector' ? 'Back' : 'Writing Modes'}</span>
          </button>

          <div className="flex items-center gap-1 p-1 max-w-full bg-[#EEF3F1] dark:bg-[#0B1514] rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 overflow-x-auto">
            <button
              onClick={() => {
                setActiveTab('ai_pilots');
                soundManager.playBeep(620, 0.04);
              }}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer shrink-0 ${
                activeTab === 'ai_pilots'
                  ? 'bg-[#0F4C45] text-white'
                  : 'text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Pilots</span>
            </button>

            <button
              onClick={() => {
                setActiveTab('task1');
                soundManager.playBeep(600, 0.04);
              }}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer shrink-0 ${
                activeTab === 'task1'
                  ? 'bg-[#0F4C45] text-white'
                  : 'text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Task 1 Visualizer</span>
            </button>

            <button
              onClick={() => {
                setActiveTab('pestle');
                soundManager.playBeep(600, 0.04);
              }}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer shrink-0 ${
                activeTab === 'pestle'
                  ? 'bg-[#0F4C45] text-white'
                  : 'text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E]'
              }`}
            >
              <Lightbulb className="w-3.5 h-3.5" />
              <span>Idea Generator</span>
            </button>

            <button
              onClick={() => {
                setActiveTab('task2');
                soundManager.playBeep(600, 0.04);
              }}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer shrink-0 ${
                activeTab === 'task2'
                  ? 'bg-[#0F4C45] text-white'
                  : 'text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E]'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>Practice Sandbox</span>
            </button>

            <button
              onClick={() => {
                setActiveTab('upgrades');
                soundManager.playBeep(620, 0.04);
              }}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer shrink-0 ${
                activeTab === 'upgrades'
                  ? 'bg-[#0F4C45] text-white'
                  : 'text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Band 6 → 8+ Upgrades</span>
            </button>
          </div>
        </div>

        {/* Auxiliary Practice Views */}
        {activeTab === 'ai_pilots' && (
          <CandidateAiPilotPanel
            module="writing"
            moduleTitle="Writing"
            onLaunchApprovedPilot={(examSet) => {
              const converted = convertDraftToWritingTestSet(examSet);
              setCustomPilotSet(converted);
              soundManager.playSuccess();
              onShowToast(`Launched Approved AI Writing Pilot: "${converted.title}"`);
              setSelectedLocalMode('exam');
            }}
          />
        )}

        {activeTab === 'task2' && (
          <div className="space-y-5">
            {/* One editor, one prompt (Phase B5): the picker loads into the
                single editor below, and its highlight mirrors the editor's
                actual prompt. */}
            <VolumeWritingPromptsPicker
              activePromptId={editorPromptId || sandboxPromptSelection?.promptId}
              onLoadInSandbox={handleLoadVolumePromptInSandbox}
              onOpenInExamRoom={handleOpenVolumePromptInExam}
            />
            <AIMockSuite
              initialPrompt={initialPrompt}
              initialText={initialText || ''}
              externalPromptSelection={sandboxPromptSelection}
              onShowToast={onShowToast}
              onPromptChange={(info) => setEditorPromptId(info.promptId)}
            />
            <BandCalibrationLadderCard />
          </div>
        )}

        {activeTab === 'upgrades' && (
          <SentenceUpgradeClinic initialText={initialText || ''} onShowToast={onShowToast} />
        )}

        {activeTab === 'task1' && <Task1Visualizer onShowToast={onShowToast} />}

        {activeTab === 'pestle' && (
          <ArgumentMatrix
            onTransferToMock={(paragraph) => {
              onTransferToMock(paragraph, 'PESTLE Matrix Essay Arguments');
              setSelectedLocalMode('exam');
            }}
            onShowToast={onShowToast}
          />
        )}
      </div>
    );
  }

  return (
    <WritingModeSelector
      onSelectExamMock={() => setSelectedLocalMode('exam')}
      onSelectPractice={() => setSelectedLocalMode('practice')}
      onBack={onBack}
    />
  );
};
