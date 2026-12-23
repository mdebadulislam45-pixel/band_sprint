import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Gauge } from 'lucide-react';
import { isWebSpeechSupported, speakWithWebSpeech, stopSpeech } from '../../utils/britishVoice';
import { soundManager } from '../../utils/audioEffects';

export interface LexicalAudioQueueItem {
  id: string;
  text: string;
}

interface LexicalAudioToolbarProps {
  items: LexicalAudioQueueItem[];
  isSlowRate: boolean;
  onToggleSlowRate: () => void;
  activeId: string | null;
  onActiveIdChange: (id: string | null) => void;
  nounLabel?: string;
}

export function playLexicalSpeech(
  text: string,
  isSlow: boolean,
  callbacks?: { onStart?: () => void; onEnd?: () => void; onError?: () => void }
): void {
  speakWithWebSpeech(text, {
    rate: isSlow ? 0.75 : 0.96,
    onStart: callbacks?.onStart,
    onEnd: callbacks?.onEnd,
    onError: callbacks?.onError
  });
}

export const LexicalAudioToolbar: React.FC<LexicalAudioToolbarProps> = ({
  items,
  isSlowRate,
  onToggleSlowRate,
  activeId,
  onActiveIdChange,
  nounLabel = 'items'
}) => {
  const [isBatchPlaying, setIsBatchPlaying] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(null);
  const batchTokenRef = useRef(0);

  const stopAllPlayback = () => {
    batchTokenRef.current += 1;
    setIsBatchPlaying(false);
    setBatchProgress(null);
    stopSpeech();
    onActiveIdChange(null);
  };

  useEffect(() => {
    return () => {
      batchTokenRef.current += 1;
      stopSpeech();
    };
  }, []);

  const handleTogglePlayPage = () => {
    if (isBatchPlaying) {
      stopAllPlayback();
      soundManager.playBeep(480, 0.04);
      return;
    }

    const queue = items.slice(0, 20);
    if (queue.length === 0) return;

    const myToken = batchTokenRef.current + 1;
    batchTokenRef.current = myToken;
    setIsBatchPlaying(true);

    const step = (idx: number) => {
      if (batchTokenRef.current !== myToken || idx >= queue.length) {
        if (batchTokenRef.current === myToken) {
          setIsBatchPlaying(false);
          setBatchProgress(null);
          onActiveIdChange(null);
        }
        return;
      }

      const entry = queue[idx];
      setBatchProgress({ current: idx + 1, total: queue.length });
      onActiveIdChange(entry.id);

      speakWithWebSpeech(entry.text, {
        rate: isSlowRate ? 0.75 : 0.96,
        onEnd: () => {
          if (batchTokenRef.current !== myToken) return;
          window.setTimeout(() => step(idx + 1), 240);
        },
        onError: () => {
          if (batchTokenRef.current !== myToken) return;
          window.setTimeout(() => step(idx + 1), 180);
        }
      });
    };

    soundManager.playBeep(560, 0.05);
    step(0);
  };

  const webSpeechAvailable = isWebSpeechSupported();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => {
          onToggleSlowRate();
          soundManager.playBeep(isSlowRate ? 620 : 500, 0.04);
        }}
        className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
          isSlowRate
            ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
            : 'bg-white dark:bg-[#11201E] text-[#0E1F1E] dark:text-[#EEF3F1] border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45]'
        }`}
      >
        <Gauge className="w-3.5 h-3.5 shrink-0" />
        <span>{isSlowRate ? '0.75x Slow' : '1.0x Normal'}</span>
      </button>

      <button
        type="button"
        onClick={handleTogglePlayPage}
        disabled={items.length === 0}
        className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer disabled:opacity-50 ${
          isBatchPlaying
            ? 'bg-[#66410B] text-white border-[#66410B]'
            : 'bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0F4C45] dark:text-[#F4A62A] border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45]'
        }`}
      >
        {isBatchPlaying ? (
          <>
            <VolumeX className="w-3.5 h-3.5 shrink-0" />
            <span>
              Stop ({batchProgress?.current}/{batchProgress?.total})
            </span>
          </>
        ) : (
          <>
            <Volume2 className="w-3.5 h-3.5 shrink-0" />
            <span>
              Pronounce Page ({Math.min(items.length, 20)} {Math.min(items.length, 20) === 1 ? nounLabel.replace(/s$/, '') : nounLabel})
            </span>
          </>
        )}
      </button>

      {!webSpeechAvailable && (
        <span className="text-[11px] text-[#566664] dark:text-[#96B0AC]">
          Studio audio fallback active
        </span>
      )}
    </div>
  );
};
