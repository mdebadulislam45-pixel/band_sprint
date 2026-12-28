import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Gauge } from 'lucide-react';
import { isWebSpeechSupported, speakWithWebSpeech, stopSpeech } from '../../utils/britishVoice';
import { subscribePlaybackOwner } from '../../services/playbackArbiter';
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
  /** Fired when the batch item actually starts speaking (not loading). */
  onActiveStart?: (id: string) => void;
  /** Increment to stop the batch queue (single-item play/stop in parent). */
  stopKey?: number;
  nounLabel?: string;
}

export function playLexicalSpeech(
  text: string,
  isSlow: boolean,
  callbacks?: { onStart?: () => void; onEnd?: () => void; onError?: () => void }
): void {
  speakWithWebSpeech(text, {
    owner: 'practice',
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
  onActiveStart,
  stopKey,
  nounLabel = 'items'
}) => {
  const [isBatchPlaying, setIsBatchPlaying] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(null);
  const batchTokenRef = useRef(0);
  const isBatchPlayingRef = useRef(false);
  isBatchPlayingRef.current = isBatchPlaying;

  const stopAllPlayback = (notifyParent = true) => {
    batchTokenRef.current += 1;
    setIsBatchPlaying(false);
    setBatchProgress(null);
    stopSpeech('practice');
    if (notifyParent) onActiveIdChange(null);
  };

  // Parent single-item play/stop increments stopKey: the queue must
  // stop advancing (it used to stay on "Stop (n/20)" forever after a
  // single tap preempted it, because its onEnd never fired). No parent
  // notification here — the parent already owns the new active state,
  // and clearing it would erase the single item's loading state.
  const firstStopKeyRef = useRef(true);
  useEffect(() => {
    if (firstStopKeyRef.current) {
      firstStopKeyRef.current = false;
      return;
    }
    if (isBatchPlayingRef.current) stopAllPlayback(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopKey]);

  // Preemption by another owner (partner/examiner/exam): stop the
  // queue instead of letting the next step preempt them back.
  useEffect(
    () =>
      subscribePlaybackOwner((owner) => {
        if (owner && owner !== 'practice' && isBatchPlayingRef.current) {
          stopAllPlayback(true);
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    return () => {
      batchTokenRef.current += 1;
      // Only stop audio this toolbar actually started. The old
      // unconditional stopSpeech() killed unrelated playback (and, via
      // the inferred examiner owner, could interrupt exam audio).
      if (isBatchPlayingRef.current) stopSpeech('practice');
    };
  }, []);

  const handleTogglePlayPage = () => {
    if (isBatchPlaying) {
      stopAllPlayback();
      soundManager.playBeep(480, 0.04);
      return;
    }

    // Pronounce the whole page the student is looking at: callers pass
    // the actual visible page items, so the queue and its label count
    // derive from items.length — never a hard-coded cap.
    const queue = items;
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
        owner: 'practice',
        rate: isSlowRate ? 0.75 : 0.96,
        onStart: () => {
          if (batchTokenRef.current !== myToken) return;
          onActiveStart?.(entry.id);
        },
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
              Pronounce Page ({items.length} {items.length === 1 ? nounLabel.replace(/s$/, '') : nounLabel})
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
