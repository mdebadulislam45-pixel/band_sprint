import React, { Suspense, lazy, useState } from 'react';
import { ListeningModeSelector } from './listening/ListeningModeSelector';
import { PageLoader } from './common/LoadingStates';
import { loadChunkWithRetry } from '../utils/lazyChunk';

/**
 * Mode rooms load on demand (audit 6.4): statically importing both
 * rooms made the Listening selector/list first load pull the exam +
 * practice chunks and the full mock-exam banks before painting.
 * The selector now renders immediately; a room chunk loads only when
 * chosen locally (route navigation lazy-loads it in App), behind a
 * skeleton with bounded retry.
 */
const ListeningExamMockMode = lazy(() =>
  loadChunkWithRetry(
    () =>
      import('./listening/ListeningExamMockMode').then((m) => ({
        default: m.ListeningExamMockMode,
      })),
    { retries: 1 }
  )
);
const ListeningPracticeMode = lazy(() =>
  loadChunkWithRetry(
    () =>
      import('./listening/ListeningPracticeMode').then((m) => ({
        default: m.ListeningPracticeMode,
      })),
    { retries: 1 }
  )
);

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
      <Suspense fallback={<PageLoader label="Loading Listening CD Exam Mock Test…" />}>
        <ListeningExamMockMode
          onShowToast={onShowToast}
          onBack={() => setSelectedLocalMode('selector')}
        />
      </Suspense>
    );
  }

  if (selectedLocalMode === 'practice') {
    return (
      <Suspense fallback={<PageLoader label="Loading Listening Practice…" />}>
        <ListeningPracticeMode
          onShowToast={onShowToast}
          onBack={() => setSelectedLocalMode('selector')}
        />
      </Suspense>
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
