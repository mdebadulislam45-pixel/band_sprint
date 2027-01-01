import React, { useState, useEffect } from 'react';
import { X, Sparkles, CheckCircle2, Zap } from 'lucide-react';
import { getDueMistakes, getMistakes, recordSM2Review, seedHighYieldSampleMistakes } from '../../utils/vaultStorage';
import { MistakeItem } from '../../types';
import { soundManager } from '../../utils/audioEffects';
import { recordDailyChallengeComplete } from '../../services/streakService';
import { useModalDialog } from '../common/useModalDialog';

interface VaultFlashQuizModalProps {
  isOpen: boolean;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

export const VaultFlashQuizModal: React.FC<VaultFlashQuizModalProps> = ({
  isOpen,
  onClose,
  onShowToast
}) => {
  const [queue, setQueue] = useState<MistakeItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isRevealed, setIsRevealed] = useState(false);
  const [sessionXp, setSessionXp] = useState(0);
  const dialogRef = useModalDialog({ isOpen, onClose });

  useEffect(() => {
    if (isOpen) {
      let due = getDueMistakes();
      if (due.length === 0) {
        due = getMistakes().filter(m => !m.mastered && !m.isSample);
      }
      // No auto-seeded fake mistakes: an empty vault stays empty here.
      due = due.filter((m) => !m.isSample);
      setQueue(due.slice(0, 5));
      setCurrentIndex(0);
      setIsRevealed(false);
      setSessionXp(0);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const currentItem = queue[currentIndex];

  const handleReview = (quality: 1 | 3 | 4 | 5) => {
    if (!currentItem) return;
    soundManager.playBeep(quality >= 4 ? 660 : 420, 0.08);
    recordSM2Review(currentItem.id, quality);
    
    if (quality >= 4) {
      setSessionXp(prev => prev + 15);
    }

    if (currentIndex + 1 < queue.length) {
      setCurrentIndex(prev => prev + 1);
      setIsRevealed(false);
    } else {
      recordDailyChallengeComplete();
      onShowToast(`Flash quiz completed! Earned +${sessionXp + 25} XP.`);
      onClose();
    }
  };

  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" tabIndex={-1} aria-label="Mistake Vault flash drill" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in">
      <div className="relative w-full max-w-lg rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/40 p-6 shadow-2xl space-y-6">
        <div className="flex items-center justify-between pb-3 border-b border-[#D3DDDA] dark:border-[#1F8A70]/30">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-[#0F4C45]/10 dark:bg-[#1F8A70]/20 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A]">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
                Mistake Vault Flash Drill
              </h2>
              <p className="text-xs text-[#566664] dark:text-slate-400">
                Card {currentIndex + 1} of {queue.length} · +{sessionXp} XP earned
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#566664] hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {currentItem ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/20 space-y-2">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
                {currentItem.module.toUpperCase()} · {currentItem.questionType || 'Target Trap'}
              </span>
              <h3 className="font-display text-sm font-bold text-[#0E1F1E] dark:text-white">
                {currentItem.title}
              </h3>
              {currentItem.prompt && (
                <p className="text-xs text-[#566664] dark:text-slate-300 italic">
                  “{currentItem.prompt}”
                </p>
              )}
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#566664] dark:text-slate-300">
                What is the correct form or rule?
              </label>
              <div className="p-3 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/30 bg-white dark:bg-[#11201E] text-xs font-mono font-bold text-[#0F4C45] dark:text-[#F4A62A]">
                Correct Answer: {currentItem.correctAnswer}
              </div>
            </div>

            {isRevealed ? (
              <div className="p-4 rounded-xl bg-[#0F4C45]/10 dark:bg-[#1F8A70]/15 border border-[#0F4C45]/30 space-y-3 animate-fade-in">
                <div className="text-xs text-[#0E1F1E] dark:text-white leading-relaxed">
                  <span className="font-bold text-[#0F4C45] dark:text-[#F4A62A]">Explanation: </span>
                  {currentItem.explanation}
                </div>
                {currentItem.trapExplanationBn && (
                  <div className="text-xs text-[#566664] dark:text-slate-300 font-bengali">
                    <span lang="bn" className="font-bold text-[#0F4C45] dark:text-[#F4A62A]">বাংলা টিপস: </span>
                    <span lang="bn">{currentItem.trapExplanationBn}</span>
                  </div>
                )}
                
                <div className="pt-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#566664] dark:text-slate-300">
                    How well did you know this?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleReview(1)}
                      className="px-3 py-1.5 rounded-lg bg-red-100 hover:bg-red-200 text-red-800 text-xs font-bold cursor-pointer transition"
                    >
                      Again (1)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReview(3)}
                      className="px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 text-xs font-bold cursor-pointer transition"
                    >
                      Hard (3)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReview(5)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer transition"
                    >
                      Easy (5)
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  soundManager.playBeep(520, 0.04);
                  setIsRevealed(true);
                }}
                className="w-full py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-bold text-xs transition cursor-pointer"
              >
                Reveal Answer &amp; Explanation
              </button>
            )}
          </div>
        ) : (
          <div className="py-10 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 mx-auto text-emerald-600" />
            <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
              Vault Queue Cleared!
            </h3>
            <p className="text-xs text-[#566664] dark:text-slate-400">
              You have successfully reviewed all due items for today.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl bg-[#0F4C45] text-white font-bold text-xs cursor-pointer"
            >
              Back to Dashboard
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
