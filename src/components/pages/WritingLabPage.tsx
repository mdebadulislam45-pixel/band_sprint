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
  CDIELTSWritingExamRoom,
  convertDraftToWritingTestSet,
  type WritingExamFormat
} from '../cdielts/CDIELTSWritingExamRoom';
import { WritingModeSelector } from '../writing/WritingModeSelector';
import { SentenceUpgradeClinic } from '../writing/SentenceUpgradeClinic';
import { CandidateAiPilotPanel } from '../common/CandidateAiPilotPanel';
import { LiveRubricOverlayPanel } from '../writing/LiveRubricOverlayPanel';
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
    onShowToast(`Opened Vol ${item.volume} Part ${item.taskNumber} in CD Exam Room`);
  };

  if (selectedLocalMode === 'exam') {
    return (
      <div className={`${overlayClassName} bg-[#F7F9F8] dark:bg-[#0B1514]`}>
        <CDIELTSWritingExamRoom
          onExit={() => {
            setExamLaunchOverride(null);
            handleExitSubMode();
          }}
          onShowToast={onShowToast}
          initialText={initialText}
          initialTask={examLaunchOverride?.taskNumber || 1}
          initialFormat={examLaunchOverride?.format || 'Academic'}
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

          <div className="flex items-center gap-1 p-1 bg-[#EEF3F1] dark:bg-[#0B1514] rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 overflow-x-auto">
            <button
              onClick={() => {
                setActiveTab('ai_pilots');
                soundManager.playBeep(620, 0.04);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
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
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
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
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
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
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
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
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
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
            <VolumeWritingPromptsPicker
              activePromptId={sandboxPromptSelection?.promptId}
              onLoadInSandbox={handleLoadVolumePromptInSandbox}
              onOpenInExamRoom={handleOpenVolumePromptInExam}
            />
            <LiveRubricOverlayPanel
              initialDraft={initialText || ''}
              taskLabel="Task 1 & 2"
              onShowToast={onShowToast}
            />
            <BandCalibrationLadderCard />
            <AIMockSuite
              initialPrompt={initialPrompt}
              initialText={initialText || ''}
              externalPromptSelection={sandboxPromptSelection}
              onShowToast={onShowToast}
            />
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
