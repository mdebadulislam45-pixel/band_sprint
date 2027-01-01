import React, { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  AUTO_CAPTURED_VOCAB_EVENT,
  autoCaptureFromMistakeVault,
  CapturedVocabCard,
  loadCapturedVocabCards,
  saveCapturedVocabCards,
} from '../../utils/vocabAutoCapture';
import { speakBritish, stopSpeech } from '../../utils/britishVoice';
import { soundManager } from '../../utils/audioEffects';

interface AutoCapturedVocabPanelProps {
  onShowToast?: (msg: string) => void;
}

export const AutoCapturedVocabPanel: React.FC<AutoCapturedVocabPanelProps> = ({
  onShowToast,
}) => {
  const [cards, setCards] = useState<CapturedVocabCard[]>(() => loadCapturedVocabCards());
  const [playingId, setPlayingId] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setCards(loadCapturedVocabCards());
    window.addEventListener(AUTO_CAPTURED_VOCAB_EVENT, sync);
    return () => {
      window.removeEventListener(AUTO_CAPTURED_VOCAB_EVENT, sync);
      stopSpeech();
    };
  }, []);

  const handleScanVault = () => {
    soundManager.playBeep(600, 0.03);
    const { addedCount } = autoCaptureFromMistakeVault(8);
    setCards(loadCapturedVocabCards());
    if (addedCount > 0) {
      soundManager.playSuccess();
      onShowToast?.(`Captured ${addedCount} weak word(s) from your Mistake Vault!`);
    } else {
      onShowToast?.('No new weak words found in unmastered mistakes right now.');
    }
  };

  const handlePlayWord = (card: CapturedVocabCard) => {
    if (playingId === card.id) {
      stopSpeech();
      setPlayingId(null);
      return;
    }
    setPlayingId(card.id);
    speakBritish(`${card.word}. ${card.exampleSentence}`, {
      rate: 0.92,
      onEnd: () => setPlayingId((cur) => (cur === card.id ? null : cur)),
      onError: () => setPlayingId((cur) => (cur === card.id ? null : cur)),
    });
  };

  const handleDeleteCard = (id: string) => {
    const next = cards.filter((c) => c.id !== id);
    saveCapturedVocabCards(next);
    setCards(next);
    onShowToast?.('Removed flashcard from Auto-Captured Deck.');
  };

  return (
    <section
      data-testid="auto-captured-vocab-panel"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#D3DDDA]/70 dark:border-[#1F8A70]/25">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#0F4C45] dark:text-[#6EE7B7] font-bold">
            <Sparkles className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>Smart Vocabulary Auto-Capture (EN + <span lang="bn">বাংলা</span>)</span>
          </div>
          <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
            Bilingual Flashcards Built From Your Mistakes
          </h3>
          <p className="text-xs text-[#566664] dark:text-slate-400">
            Converts missed words from Spelling, Listening, Reading, and Writing evaluations into instant audio flashcards.
          </p>
        </div>

        <button
          type="button"
          data-testid="scan-mistake-vault-vocab-btn"
          onClick={handleScanVault}
          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition"
        >
          <BookmarkPlus className="w-3.5 h-3.5 text-[#F4A62A]" />
          <span>Scan Mistake Vault</span>
        </button>
      </div>

      {cards.length === 0 ? (
        <div className="p-4 sm:p-6 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-dashed border-[#D3DDDA] dark:border-[#1F8A70]/30 text-center space-y-1.5">
          <div className="text-sm font-bold text-[#0E1F1E] dark:text-white">
            No auto-captured words yet
          </div>
          <p className="text-xs text-[#566664] dark:text-slate-400">
            Click &ldquo;Scan Mistake Vault&rdquo; or press &ldquo;Save to Vocab Deck&rdquo; inside Spelling or Writing.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {cards.slice(0, 9).map((card) => (
            <div
              key={card.id}
              className="p-3.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#0F4C45] dark:text-[#6EE7B7] truncate">
                      {card.word}
                    </div>
                    <div lang="bn" className="text-[11px] font-medium text-[#0E1F1E] dark:text-slate-200">
                      {card.meaningBn}
                    </div>
                  </div>
                  <span className="text-[10px] font-mono uppercase text-[#566664] dark:text-slate-400 shrink-0">
                    {card.source.replace('_', ' ')}
                  </span>
                </div>
                <p className="text-[11px] text-[#566664] dark:text-slate-400 leading-relaxed line-clamp-2">
                  {card.meaningEn}
                </p>
                <p className="text-[11px] italic text-[#0E1F1E]/80 dark:text-slate-300 line-clamp-2">
                  &ldquo;{card.exampleSentence}&rdquo;
                </p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#D3DDDA]/60 dark:border-[#1F8A70]/20">
                <button
                  type="button"
                  onClick={() => handlePlayWord(card)}
                  className="min-h-[44px] px-2.5 py-1 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0F4C45] dark:text-[#6EE7B7] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition"
                >
                  {playingId === card.id ? (
                    <>
                      <VolumeX className="w-3 h-3 text-[#F4A62A]" />
                      <span>Stop</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3 h-3 text-[#F4A62A]" />
                      <span>Listen</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteCard(card.id)}
                  aria-label={`Remove ${card.word}`}
                  className="p-1.5 rounded-lg text-[#566664] hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
