import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Volume2, VolumeX, Loader2, CheckCircle2, Globe, ShieldCheck } from 'lucide-react';
import { soundManager } from '../../utils/audioEffects';
import {
  OfficialIELTSAccent,
  ACCENT_METADATA,
  IELTS_ACCENTS,
  getStudioVoiceDisclosure,
  PROFESSIONAL_STUDIO_VOICES,
  setPreferredAccent,
  getPreferredAccent,
  getPreferredStudioSpeakerId,
  getPreferredVoiceGender,
  setPreferredStudioSpeakerId,
  setPreferredVoiceGender,
  STUDIO_VOICE_COUNTS,
} from '../../config/voiceConfig';
import { useLexicalVoice } from '../vocab/useLexicalVoice';
import { FAST_VOICE_SYNTHESIS_DEADLINE_MS } from '../../services/ttsClient';
import { audioService } from '../../services/audioService';
import { classifyVoiceLabel } from '../../utils/listeningCaptions';
import { useModalDialog } from '../common/useModalDialog';

interface AccentAuditionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

export const AccentAuditionModal: React.FC<AccentAuditionModalProps> = ({
  isOpen,
  onClose,
  onShowToast
}) => {
  const voice = useLexicalVoice();
  const playingSpeakerId = voice.voiceTurn?.phase === 'playing' ? voice.activeId : null;
  const loadingSpeakerId = voice.voiceTurn?.phase === 'loading' ? voice.activeId : null;
  const deviceFallbackSpeakerId =
    voice.voiceTurn?.phase === 'playing' && voice.voiceTurn.deviceFallback
      ? voice.activeId
      : null;
  const [voiceGender, setVoiceGender] = useState<'male' | 'female'>(() => getPreferredVoiceGender());
  const [selectedAccent, setSelectedAccent] = useState<OfficialIELTSAccent>(() => getPreferredAccent());
  const [selectedSpeakerId, setSelectedSpeakerId] = useState<string>(() => getPreferredStudioSpeakerId());

  useEffect(() => {
    const onVoiceSync = () => {
      setVoiceGender(getPreferredVoiceGender());
      setSelectedAccent(getPreferredAccent());
      setSelectedSpeakerId(getPreferredStudioSpeakerId());
    };
    window.addEventListener('ielts_voice_gender_changed', onVoiceSync);
    window.addEventListener('ielts_accent_changed', onVoiceSync);
    return () => {
      window.removeEventListener('ielts_voice_gender_changed', onVoiceSync);
      window.removeEventListener('ielts_accent_changed', onVoiceSync);
    };
  }, []);

  // This modal stays mounted with isOpen toggled by the parent, so the
  // unmount cleanup never runs on close: stop the audition explicitly
  // or it keeps talking behind the closed modal.
  // Escape, focus trap, initial + return focus, scroll lock. Escape
  // stops the audition first, matching backdrop/close-button behaviour.
  const dialogRef = useModalDialog({
    isOpen,
    onClose: () => { voice.stop(); onClose(); },
  });

  useEffect(() => {
    if (!isOpen) voice.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAuditionVoice = (speakerId: string, accent: OfficialIELTSAccent, sampleLine: string, gender: 'male' | 'female') => {
    soundManager.playBeep(520, 0.03);
    // Tap again stops, including while loading (was disabled then).
    voice.play(speakerId, sampleLine, {
      speakerId,
      accent,
      gender,
      deliveryProfile: 'natural_conversation',
      providerHint: 'edge-primary',
      synthesisDeadlineMs: FAST_VOICE_SYNTHESIS_DEADLINE_MS,
      deviceFallbackOnError: true,
      onDeviceFallbackStart: (label) => {
        onShowToast(`Studio voice unavailable — playing (device fallback) audition. Tap Retry voice to try the studio voice again. (${label})`);
      },
      onStart: () => {
        const label = audioService.getActiveVoiceLabel();
        const kind = classifyVoiceLabel(label);
        if (kind === 'device' || kind === 'browser') {
          onShowToast(`Fast voice unavailable — labelled device voice audition. Tap Audition to retry. (${label})`);
        } else if (kind === 'fallback') {
          onShowToast(`Playing fast fallback voice audition. (${label})`);
        }
      },
      onError: () => {
        onShowToast('Voice did not start — tap Retry voice to try the studio voice again.');
      }
    });
  };

  // Audition is preview-only: browsing accents/genders never saves.
  // Only the explicit Save button / Set Active persists a choice.
  const handleSaveAccent = (accent: OfficialIELTSAccent) => {
    voice.stop();
    setSelectedAccent(accent);
    soundManager.playBeep(560, 0.03);
  };
  const handleExplicitSave = () => {
    setPreferredAccent(selectedAccent);
    setPreferredVoiceGender(voiceGender);
    setSelectedSpeakerId(getPreferredStudioSpeakerId());
    soundManager.playSuccess();
    onShowToast(`Saved ${ACCENT_METADATA[selectedAccent].label} (${voiceGender}) as your primary IELTS exam voice.`);
  };

  const handleSelectStudioSpeaker = (speakerId: string) => {
    const updated = setPreferredStudioSpeakerId(speakerId);
    if (updated) {
      setVoiceGender(updated.gender);
      setSelectedSpeakerId(updated.speakerId);
      setSelectedAccent(updated.accent);
      soundManager.playSuccess();
      onShowToast(`Active studio voice set to ${updated.name} (${updated.accent}).`);
    }
  };

  const handleToggleGender = (nextGender: 'male' | 'female') => {
    voice.stop();
    setVoiceGender(nextGender);
    soundManager.playBeep(nextGender === 'male' ? 520 : 620, 0.035);
    onShowToast(`Previewing ${nextGender === 'female' ? 'Female' : 'Male'} voices — tap Save to keep this choice.`);
  };

  return (
    <AnimatePresence>
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            voice.stop();
            onClose();
          }
        }}
        ref={dialogRef}
        tabIndex={-1}
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#0E1F1E]/75 backdrop-blur-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="accent-modal-title"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          className="relative w-full max-w-3xl max-h-[92dvh] overflow-y-auto bg-white dark:bg-[#0D1A19] border border-[#D3DDDA] dark:border-[#1F8A70]/35 rounded-t-[14px] sm:rounded-[14px] shadow-2xl text-[#0E1F1E] dark:text-[#EEF3F1] pb-[env(safe-area-inset-bottom)]"
        >
          {/* Top Header */}
          <div className="p-5 border-b border-[#D3DDDA] dark:border-[#1F8A70]/25 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Globe className="w-5 h-5 text-[#0F4C45] dark:text-[#F4A62A]" />
                <h3 id="accent-modal-title" className="font-display text-lg font-bold text-[#0E1F1E] dark:text-white">
                  Multi-Accent &amp; Studio Voice Audition Suite
                </h3>
              </div>
              <p className="text-xs text-[#566664] dark:text-slate-400">
                Computer-voice personas across all {IELTS_ACCENTS.length} official IELTS accent targets — {STUDIO_VOICE_COUNTS.personas} personas, {STUDIO_VOICE_COUNTS.distinctGeminiVoices} distinct Gemini voices, {STUDIO_VOICE_COUNTS.distinctEdgeBaseVoices} distinct Edge base voices ({STUDIO_VOICE_COUNTS.distinctEdgeConfigs} distinct Edge voice+prosody configs); shared base voices disclosed on each card, never counted as distinct. Auditioning is preview-only and changes nothing until you tap Save or Set Active.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                voice.stop();
                onClose();
              }}
              aria-label="Close accent audition suite"
              className="bs-touch bs-rounded-control inline-flex items-center justify-center bg-[#EEF3F1] dark:bg-[#11201E] text-[#566664] hover:text-[#0E1F1E] dark:hover:text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {voice.voiceError && (
            <p className="flex flex-wrap items-center gap-2 px-5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300" role="alert">
              <span>{voice.voiceError.message}</span>
              <button type="button" className="min-h-[32px] font-bold underline cursor-pointer" onClick={voice.retry}>
                Retry voice
              </button>
            </p>
          )}

          {/* Accent & Gender Filter Bar */}
          <div className="px-5 py-3 bg-[#F7F9F8] dark:bg-[#11201E] border-b border-[#D3DDDA] dark:border-[#1F8A70]/20 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {IELTS_ACCENTS.map((accent) => {
                const active = selectedAccent === accent;
                return (
                  <button
                    key={accent}
                    type="button"
                    onClick={() => handleSaveAccent(accent)}
                    className={`bs-touch px-3 py-1.5 bs-rounded-control text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#0F4C45] text-white'
                        : 'bg-white dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0E1F1E] dark:text-slate-200 hover:border-[#0F4C45]'
                    }`}
                  >
                    {ACCENT_METADATA[accent].label}
                  </button>
                );
              })}
            </div>

            <div
              role="group"
              aria-label="Voice gender profile"
              className="inline-flex items-center p-0.5 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 shrink-0"
            >
              {(['male', 'female'] as const).map((g) => {
                const active = voiceGender === g;
                return (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleToggleGender(g)}
                    className={`bs-touch px-3 py-1 bs-rounded-control text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer ${
                      active
                        ? 'bg-[#0F4C45] text-white'
                        : 'text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E] dark:hover:text-white'
                    }`}
                  >
                    {g === 'male' ? 'Male' : 'Female'}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Voices Grid for Active Accent */}
          <div className="p-5 max-h-[60vh] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {PROFESSIONAL_STUDIO_VOICES.filter((v) => v.accent === selectedAccent).map((voice) => {
              const isPlaying = playingSpeakerId === voice.speakerId;
              const isLoading = loadingSpeakerId === voice.speakerId;
              const isSelected = selectedSpeakerId === voice.speakerId;

              return (
                <div
                  key={voice.speakerId}
                  className={`p-4 rounded-xl border transition flex flex-col justify-between space-y-3 ${
                    isSelected
                      ? 'bg-[#0F4C45]/5 dark:bg-[#1F8A70]/15 border-[#0F4C45] dark:border-[#6EE7B7]'
                      : 'bg-[#F7F9F8] dark:bg-[#11201E] border-[#D3DDDA] dark:border-[#1F8A70]/25'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="font-bold text-sm text-[#0E1F1E] dark:text-white">{voice.name}</h4>
                      <p className="text-[11px] text-[#566664] dark:text-slate-400">
                        {voice.role} · {voice.styleTag}
                      </p>
                    </div>
                    {isSelected && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C45] dark:text-[#6EE7B7]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Active</span>
                      </span>
                    )}
                  </div>

                  <p className="text-xs italic text-[#566664] dark:text-slate-300 leading-relaxed">
                    &ldquo;{voice.sampleLine}&rdquo;
                  </p>
                  <p className="text-[10px] text-[#566664] dark:text-slate-500 leading-snug">
                    {getStudioVoiceDisclosure(voice).summary}
                  </p>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#D3DDDA]/60 dark:border-[#1F8A70]/20">
                    <button
                      type="button"
                      onClick={() => handleAuditionVoice(voice.speakerId, voice.accent, voice.sampleLine, voice.gender)}
                      aria-busy={isLoading}
                      aria-pressed={isLoading || isPlaying}
                      className={`bs-touch px-3 py-1.5 bs-rounded-control text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer ${
                        isPlaying
                          ? 'bg-[#F4A62A] text-[#0E1F1E]'
                          : 'bg-[#0E1F1E] dark:bg-[#162E2A] hover:bg-[#0F4C45] text-white'
                      }`}
                    >
                      {isLoading ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Loading… tap to stop</span>
                        </>
                      ) : isPlaying ? (
                        <>
                          <VolumeX className="w-3.5 h-3.5" />
                          <span>{deviceFallbackSpeakerId === voice.speakerId ? 'Playing (device fallback) · Stop' : 'Stop'}</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Play Sample</span>
                        </>
                      )}
                    </button>

                    {!isSelected && (
                      <button
                        type="button"
                        onClick={() => handleSelectStudioSpeaker(voice.speakerId)}
                        className="bs-touch px-3 py-1.5 bs-rounded-control bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold transition cursor-pointer"
                      >
                        Set Active
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Footer */}
          <div className="p-4 bg-[#F7F9F8] dark:bg-[#11201E] border-t border-[#D3DDDA] dark:border-[#1F8A70]/25 flex items-center justify-between text-xs text-[#566664] dark:text-slate-400">
            <div className="flex items-center gap-1.5 font-medium">
              <ShieldCheck className="w-4 h-4 text-[#0F4C45] dark:text-[#6EE7B7]" />
              <span>24kHz Studio-Mastered Multi-Accent Neural Audio</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExplicitSave}
                className="px-4 py-2 rounded-xl bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E] font-bold text-xs transition cursor-pointer"
              >
                Save accent &amp; voice
              </button>
              <button
                type="button"
                onClick={() => {
                  voice.stop();
                  onClose();
                }}
                className="px-4 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-bold text-xs transition cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
