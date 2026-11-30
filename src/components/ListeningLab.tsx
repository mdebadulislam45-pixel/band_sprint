import React, { useState } from 'react';
import { ListeningModeSelector } from './listening/ListeningModeSelector';
import { ListeningExamMockMode } from './listening/ListeningExamMockMode';
import { ListeningPracticeMode } from './listening/ListeningPracticeMode';

interface ListeningLabProps {
  onShowToast: (msg: string) => void;
  onBack?: () => void;
  onNavigate?: (path: string) => void;
}

export const ListeningLab: React.FC<ListeningLabProps> = React.memo(({
  onShowToast,
  onBack,
  onNavigate
}) => {
  const [selectedLocalMode, setSelectedLocalMode] = useState<'selector' | 'exam' | 'practice'>('selector');

  if (selectedLocalMode === 'exam') {
    return (
      <ListeningExamMockMode
        onShowToast={onShowToast}
        onBack={() => setSelectedLocalMode('selector')}
      />
    );
  }

  if (selectedLocalMode === 'practice') {
    return (
      <ListeningPracticeMode
        onShowToast={onShowToast}
        onBack={() => setSelectedLocalMode('selector')}
      />
    );
  }

  return (
    <ListeningModeSelector
      onSelectExamMock={() => {
        if (onNavigate) {
          onNavigate('/practice/listening/exam');
        } else {
          setSelectedLocalMode('exam');
        }
      }}
      onSelectPractice={() => {
        if (onNavigate) {
          onNavigate('/practice/listening/practice');
        } else {
          setSelectedLocalMode('practice');
        }
      }}
      onBack={onBack}
    />
  );
});
