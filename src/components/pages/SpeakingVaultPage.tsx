import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  Volume2,
  VolumeX,
  Mic,
  Award,
  Copy,
  Check,
  Clock,
  Headphones,
  BookOpen,
  ArrowRight
} from 'lucide-react';
import { SPEAKING_MODEL_VAULT, SpeakingModelItem } from '../../data/speakingVaultData';
import { speakBritish, stopSpeech } from '../../utils/britishVoice';
import { soundManager } from '../../utils/audioEffects';
import { SoundWaveIndicator } from '../audio/SoundWaveIndicator';
import {
  ShadowingPractice,
  SHADOW_CUSTOM_STORAGE_KEY,
  SHADOW_LOAD_EVENT
} from '../speaking/ShadowingPractice';

interface SpeakingVaultPageProps {
  onBack: () => void;
  onShowToast: (msg: string) => void;
}

function extractShadowExcerpt(transcript: string): string {
  const normalized = transcript.replace(/\s+/g, ' ').trim();
  const sentences = normalized.match(/[^.!?]+[.!?]+/g);
  if (!sentences || sentences.length === 0) {
    return normalized.slice(0, 180);
  }
  const first = sentences[0].trim();
  const second = sentences[1]?.trim();
  if (second && first.length + second.length <= 210) {
    return `${first} ${second}`;
  }
  return first;
}

export const SpeakingVaultPage: React.FC<SpeakingVaultPageProps> = ({ onBack, onShowToast }) => {
  const [activeWorkspace, setActiveWorkspace] = useState<'studio' | 'vault'>('studio');
  const [selectedPart, setSelectedPart] = useState<'All' | 'Part 1' | 'Part 2' | 'Part 3'>('All');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(SHADOW_CUSTOM_STORAGE_KEY)) {
        setActiveWorkspace('studio');
      }
    } catch {
      // Ignore storage errors
    }

    const onCustomLoad = () => setActiveWorkspace('studio');
    window.addEventListener(SHADOW_LOAD_EVENT, onCustomLoad);
    return () => {
      window.removeEventListener(SHADOW_LOAD_EVENT, onCustomLoad);
      stopSpeech();
    };
  }, []);

  const filteredItems = SPEAKING_MODEL_VAULT.filter((item) => {
    return selectedPart === 'All' || item.part === selectedPart;
  });

  const handlePlayVoice = (item: SpeakingModelItem) => {
    if (playingId === item.id) {
      stopSpeech();
      setPlayingId(null);
      return;
    }
    setPlayingId(item.id);
    speakBritish(item.modelAnswerTranscript, {
      onStart: () => setPlayingId(item.id),
      onEnd: () => setPlayingId((prev) => (prev === item.id ? null : prev)),
      onError: () => setPlayingId((prev) => (prev === item.id ? null : prev))
    });
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    onShowToast('Transcript copied to clipboard!');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleShadowExcerpt = (item: SpeakingModelItem) => {
    stopSpeech();
    setPlayingId(null);
    const excerpt = extractShadowExcerpt(item.modelAnswerTranscript);
    const payload = {
      text: excerpt,
      topic: `${item.part}: ${item.topic}`,
      ts: Date.now()
    };
    try {
      sessionStorage.setItem(SHADOW_CUSTOM_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage errors
    }
    setActiveWorkspace('studio');
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent(SHADOW_LOAD_EVENT, { detail: payload }));
    }, 30);
    soundManager.playBeep(640, 0.04);
  };

  return (
    <div className="w-full min-h-[calc(100dvh-7rem)] space-y-6 animate-fade-in pb-16">
      {/* Top Bar with Back Button & Workspace Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            stopSpeech();
            onBack();
          }}
          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45] text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-bold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        {/* Clean 2-Tab Switcher: Interactive Shadowing vs Model Audio Vault (Band 9 target) */}
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#EEF3F1] dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330]">
          <button
            type="button"
            onClick={() => {
              stopSpeech();
              setPlayingId(null);
              setActiveWorkspace('studio');
              soundManager.playBeep(600, 0.03);
            }}
            className={`min-h-[44px] px-4 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeWorkspace === 'studio'
                ? 'bg-[#0F4C45] text-white'
                : 'text-[#566664] dark:text-[#96B0AC] hover:text-[#0E1F1E] dark:hover:text-white'
            }`}
          >
            <Headphones className="w-4 h-4" />
            <span>Interactive Shadowing</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveWorkspace('vault');
              soundManager.playBeep(640, 0.03);
            }}
            className={`min-h-[44px] px-4 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeWorkspace === 'vault'
                ? 'bg-[#0F4C45] text-white'
                : 'text-[#566664] dark:text-[#96B0AC] hover:text-[#0E1F1E] dark:hover:text-white'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>Model Audio Vault (Band 9 target)</span>
          </button>
        </div>
      </div>

      {activeWorkspace === 'studio' ? (
        <ShadowingPractice onShowToast={onShowToast} />
      ) : (
        <div className="space-y-6 animate-fade-in">
          {/* Hero Banner */}
          <div className="bg-[#0F4C45] text-white p-6 sm:p-7 rounded-2xl border border-[#1F8A70]/45 space-y-2">
            <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#F4A62A]">
              NATIVE BRITISH FLUENCY &amp; CADENCE · PARTS 1, 2 &amp; 3
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
              IELTS Speaking Model Audio Vault (Band 9 target)
            </h1>
            <p className="text-xs sm:text-sm text-[#EEF3F1]/85 max-w-2xl leading-relaxed">
              Listen to full model candidate answers written to a Band 9 target (not examiner-verified) with natural discourse markers and academic collocations — or send any answer straight into the interactive Shadowing Studio.
            </p>
          </div>

          {/* Part Filter Strip */}
          <div className="flex flex-wrap items-center gap-2">
            {(['All', 'Part 1', 'Part 2', 'Part 3'] as const).map((part) => {
              const isActive = selectedPart === part;
              return (
                <button
                  key={part}
                  type="button"
                  onClick={() => {
                    setSelectedPart(part);
                    soundManager.playBeep(600, 0.04);
                  }}
                  className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-bold transition-colors border cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                      : 'bg-white dark:bg-[#11201E] text-[#354745] dark:text-[#C5D6D3] border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45]'
                  }`}
                >
                  {part}
                </button>
              );
            })}
          </div>

          {/* Speaking Cards */}
          <div className="space-y-5">
            {filteredItems.map((item) => {
              const isPlaying = playingId === item.id;
              return (
                <div
                  key={item.id}
                  className="bg-white dark:bg-[#11201E] rounded-2xl border border-[#D3DDDA] dark:border-[#1E3330] p-5 sm:p-6 shadow-xs space-y-4 transition-colors hover:border-[#0F4C45]/60"
                >
                  {/* Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EEF3F1] dark:border-[#1E3330] pb-3.5">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                        <span className="px-2 py-0.5 rounded-md bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0F4C45] dark:text-[#F4A62A] font-bold border border-[#D3DDDA] dark:border-[#1E3330]">
                          {item.part}
                        </span>
                        <span className="text-[#566664] dark:text-[#96B0AC]">·</span>
                        <span className="px-2 py-0.5 rounded-md bg-[#FEF6E6] dark:bg-[#231D10] text-[#9A5B06] dark:text-[#F4A62A] font-bold border border-[#F4A62A]/40">
                          Band {item.bandScore}
                        </span>
                        <span className="text-[#566664] dark:text-[#96B0AC]">·</span>
                        <span className="text-[#566664] dark:text-[#96B0AC] flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>{item.durationEstimate}</span>
                        </span>
                      </div>
                      <h2 className="text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-[#EEF3F1] flex items-center gap-2 flex-wrap">
                        <span>{item.topic}</span>
                        <SoundWaveIndicator active={isPlaying} size="sm" tone="pine" />
                      </h2>
                    </div>

                    {/* Controls */}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handlePlayVoice(item)}
                        className={`min-h-[44px] px-3.5 py-2 rounded-lg text-xs font-bold transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                          isPlaying
                            ? 'bg-[#F4A62A] text-[#0E1F1E]'
                            : 'bg-[#0F4C45] hover:bg-[#145E55] text-white'
                        }`}
                      >
                        {isPlaying ? (
                          <>
                            <VolumeX className="w-4 h-4" />
                            <span>Stop Audio</span>
                            <SoundWaveIndicator active={true} size="sm" tone="pine" />
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-4 h-4" />
                            <span>Play Model Audio</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleShadowExcerpt(item)}
                        className="min-h-[44px] px-3.5 py-2 rounded-lg bg-[#FEF6E6] dark:bg-[#231D10] hover:bg-[#F4A62A] text-[#9A5B06] dark:text-[#F4A62A] hover:text-[#0E1F1E] border border-[#F4A62A]/50 text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        title="Send the opening sentences directly into the Shadowing Studio"
                      >
                        <Headphones className="w-3.5 h-3.5" />
                        <span>Shadow Excerpt</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopy(item.modelAnswerTranscript, item.id)}
                        className="min-h-[44px] min-w-[44px] p-2 rounded-lg bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#DFE8E5] dark:hover:bg-[#182D2A] border border-[#D3DDDA] dark:border-[#1E3330] text-[#354745] dark:text-[#C5D6D3] transition-colors flex items-center justify-center cursor-pointer"
                        title="Copy transcript"
                      >
                        {copiedId === item.id ? (
                          <Check className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Prompt or Cue Card Frame */}
                  <div className="p-3.5 bg-[#FEF6E6]/60 dark:bg-[#231D10]/50 border border-[#F4A62A]/35 rounded-xl text-xs space-y-2">
                    <div className="font-bold text-[#0E1F1E] dark:text-[#F4A62A] flex items-center gap-1.5">
                      <Mic className="w-3.5 h-3.5 text-[#9A5B06] dark:text-[#F4A62A]" />
                      <span>Examiner Prompt: {item.promptOrCue}</span>
                    </div>

                    {item.cuePoints && (
                      <div className="pl-5 space-y-1 text-[#354745] dark:text-[#C5D6D3]">
                        <div className="text-[10px] font-mono text-[#566664] dark:text-[#96B0AC] uppercase">
                          You should say:
                        </div>
                        <ul className="list-disc space-y-0.5">
                          {item.cuePoints.map((pt, idx) => (
                            <li key={idx}>{pt}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  {/* Model Transcript */}
                  <div className="p-4 bg-[#F7F9F8] dark:bg-[#0B1514] rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] text-xs sm:text-sm text-[#0E1F1E] dark:text-[#EEF3F1] leading-relaxed font-serif whitespace-pre-line">
                    {item.modelAnswerTranscript}
                  </div>

                  {/* High-Band Lexical Highlights */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[10px] font-mono text-[#566664] dark:text-[#96B0AC] uppercase font-bold mr-1">
                      Model-answer collocations:
                    </span>
                    {item.highBandPhrases.map((p, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded-md bg-[#EEF3F1] dark:bg-[#0B1514] text-[#0E1F1E] dark:text-[#EEF3F1] border border-[#D3DDDA] dark:border-[#1E3330] text-[11px]"
                        title={`Bangla: ${p.meaning_bn}`}
                      >
                        <strong>{p.phrase}</strong> ({p.meaning_bn})
                      </span>
                    ))}
                  </div>

                  {/* Coach tip */}
                  <div className="p-3 bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] rounded-xl text-xs text-[#0E1F1E] dark:text-[#EEF3F1] flex items-start gap-2">
                    <Award className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A] shrink-0 mt-0.5" />
                    <div>
                      <strong>Examiner Secret: </strong>
                      <span className="text-[#354745] dark:text-[#C5D6D3]">{item.examinerNotes}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
