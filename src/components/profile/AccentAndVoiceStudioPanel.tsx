import React, { useEffect, useState } from 'react';
import { PWAInstallButton } from '../common/PWAInstallButton';
import {
  Check,
  Download,
  Globe,
  HardDrive,
  Loader2,
  Trash2,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import {
  ACCENT_METADATA,
  getPreferredAccent,
  getPreferredStudioSpeakerId,
  getPreferredVoiceGender,
  IELTS_ACCENTS,
  OfficialIELTSAccent,
  getStudioVoiceDisclosure,
  PROFESSIONAL_STUDIO_VOICES,
  setPreferredAccent,
  setPreferredStudioSpeakerId,
  setPreferredVoiceGender,
  resolveSpeakerForAccentAndGender,
  STUDIO_VOICE_COUNTS,
  StudioVoicePersona,
  getPreferredSpeakingRate,
  setPreferredSpeakingRate,
} from '../../config/voiceConfig';
import { audioService } from '../../services/audioService';
import { FAST_VOICE_SYNTHESIS_DEADLINE_MS } from '../../services/ttsClient';
import { classifyVoiceLabel } from '../../utils/listeningCaptions';
import { LISTENING_PRACTICE_SPEEDS, formatSpeedLabel } from '../../utils/listeningCaptions';
import { useLexicalVoice } from '../vocab/useLexicalVoice';
import { soundManager } from '../../utils/audioEffects';
import {
  clearOfflineStudyPack,
  downloadOfflineStudyPack,
  getOfflinePackStatus,
  OfflinePackStatus,
} from '../../services/offlinePackService';
import { ListeningAccentTrainer } from '../audio/ListeningAccentTrainer';

interface AccentAndVoiceStudioPanelProps {
  onShowToast: (msg: string) => void;
  compact?: boolean;
}

export const AccentAndVoiceStudioPanel: React.FC<AccentAndVoiceStudioPanelProps> = ({
  onShowToast,
  compact = false,
}) => {
  const [voiceGender, setVoiceGender] = useState<'male' | 'female'>(() =>
    getPreferredVoiceGender()
  );
  const [selectedAccent, setSelectedAccent] = useState<OfficialIELTSAccent>(() =>
    getPreferredAccent()
  );
  const [selectedSpeakerId, setSelectedSpeakerId] = useState<string>(() =>
    getPreferredStudioSpeakerId()
  );
  const [voicePace, setVoicePace] = useState<number>(() => getPreferredSpeakingRate());
  const voice = useLexicalVoice();
  const playingSpeakerId = voice.voiceTurn?.phase === 'playing' ? voice.activeId : null;
  const loadingSpeakerId = voice.voiceTurn?.phase === 'loading' ? voice.activeId : null;
  const deviceFallbackSpeakerId =
    voice.voiceTurn?.phase === 'playing' && voice.voiceTurn.deviceFallback
      ? voice.activeId
      : null;

  // Offline-first Mobile PWA Pack state
  const [packStatus, setPackStatus] = useState<OfflinePackStatus>({
    isReady: false,
    accent: null,
    cachedDecksCount: 0,
    cachedAudioClipsCount: 0,
    totalAudioClipsCount: 6,
    updatedAt: null,
  });
  const [isCachingPack, setIsCachingPack] = useState(false);
  const [cacheProgress, setCacheProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });

  useEffect(() => {
    getOfflinePackStatus().then(setPackStatus).catch(() => {});
    const onVoicePrefSync = () => {
      setVoiceGender(getPreferredVoiceGender());
      setSelectedAccent(getPreferredAccent());
      setSelectedSpeakerId(getPreferredStudioSpeakerId());
      setVoicePace(getPreferredSpeakingRate());
    };
    window.addEventListener('ielts_accent_changed', onVoicePrefSync);
    window.addEventListener('ielts_voice_gender_changed', onVoicePrefSync);
    return () => {
      window.removeEventListener('ielts_accent_changed', onVoicePrefSync);
      window.removeEventListener('ielts_voice_gender_changed', onVoicePrefSync);
    };
  }, []);

  const [voiceFilter, setVoiceFilter] = useState<'accent' | 'elder'>('accent');
  const elderVoices = PROFESSIONAL_STUDIO_VOICES.filter((v) => v.voiceCategory === 'elder');
  const voicesForAccent =
    voiceFilter === 'elder'
      ? elderVoices
      : PROFESSIONAL_STUDIO_VOICES.filter((v) => v.accent === selectedAccent);

  // Preview-only browsing: accent/gender/card taps never save. Only the
  // explicit Save / Set Active buttons persist (reaudit: audition saved).
  const [previewSpeakerId, setPreviewSpeakerId] = useState<string | null>(null);
  const handleSelectAccent = (accent: OfficialIELTSAccent) => {
    voice.stop();
    setVoiceFilter('accent');
    setSelectedAccent(accent);
    soundManager.playBeep(580, 0.035);
    onShowToast(`Previewing ${ACCENT_METADATA[accent].label} voices — tap Save accent & voice or Set Active to keep a choice.`);
  };
  const handleExplicitSave = () => {
    setPreferredAccent(selectedAccent);
    setPreferredVoiceGender(voiceGender);
    setSelectedSpeakerId(getPreferredStudioSpeakerId());
    setPreviewSpeakerId(null);
    soundManager.playSuccess();
    onShowToast(`Saved ${ACCENT_METADATA[selectedAccent].label} (${voiceGender}) as your primary IELTS voice.`);
  };

  const handleSelectVoiceGender = (nextGender: 'male' | 'female') => {
    voice.stop();
    setVoiceGender(nextGender);
    if (nextGender === 'female' && voiceFilter === 'elder') setVoiceFilter('accent');
    soundManager.playBeep(nextGender === 'male' ? 520 : 620, 0.035);
    onShowToast(`Previewing ${nextGender === 'female' ? 'Female' : 'Male'} voices — tap Save to keep this choice.`);
  };

  const handleSelectVoicePace = (rate: number) => {
    const saved = setPreferredSpeakingRate(rate);
    audioService.setPlaybackRate(saved, true);
    setVoicePace(saved);
    soundManager.playBeep(560, 0.035);
    onShowToast(`Voice pace set to ${formatSpeedLabel(saved)} for practice audio. Strict CD exam stays at 1.0×.`);
  };

  const handleSelectVoice = (voice: StudioVoicePersona) => {
    const saved = setPreferredStudioSpeakerId(voice.speakerId);
    if (saved) {
      setVoiceGender(saved.gender);
      setSelectedSpeakerId(saved.speakerId);
      setSelectedAccent(saved.accent);
      soundManager.playSuccess();
      onShowToast(`Active studio examiner set: ${saved.name} (${saved.accent}).`);
    }
  };

  const handleAuditionVoice = (persona: StudioVoicePersona) => {
    soundManager.playBeep(520, 0.03);
    // Tap again stops — including while loading. The old button was
    // disabled during loading, so a slow/hung synthesis left a spinner
    // the student could not cancel; stale callbacks could also clear
    // the next voice's state. useLexicalVoice guards both.
    voice.play(persona.speakerId, persona.sampleLine, {
      speakerId: persona.speakerId,
      accent: persona.accent,
      gender: persona.gender,
      deliveryProfile: 'natural_conversation',
      // Edge-primary fast path + short deadline, same as listening
      // in Gemini backoff: preview must not queue behind a Gemini
      // quota probe and end as "Could not stream". Same speakerId
      // practice uses; provider labelled honestly on start.
      providerHint: 'edge-primary',
      synthesisDeadlineMs: FAST_VOICE_SYNTHESIS_DEADLINE_MS,
      // Studio failure/timeout must still be audible: labelled device
      // voice with this persona's pitch/rate/locale, never a dead end.
      deviceFallbackOnError: true,
      onDeviceFallbackStart: (label) => {
        onShowToast(`Studio voice unavailable — playing (device fallback) preview of ${persona.name}, not saved. Tap Retry voice to try the studio voice again. (${label})`);
      },
      onStart: () => {
        const label = audioService.getActiveVoiceLabel();
        const kind = classifyVoiceLabel(label);
        if (kind === 'device' || kind === 'browser') {
          onShowToast(`Fast voice unavailable — labelled device voice previewing ${persona.name}, not saved. Tap Play to retry. (${label})`);
        } else if (kind === 'fallback') {
          onShowToast(`Playing ${persona.name} fast fallback voice preview — not saved until you Set Active. (${label})`);
        } else {
          onShowToast(`Playing ${persona.name} preview — not saved until you Set Active.`);
        }
      },
      onError: (err) => {
        const e = err as { name?: string; authRequired?: boolean } | undefined;
        // Auth failure already surfaced the session-restore prompt; do not
        // overwrite it with a misleading "could not stream" message.
        if (e?.name === 'TtsAuthRequiredError' || e?.authRequired) {
          onShowToast(`${persona.name} needs your signed-in session restored — sign in once, then tap Retry voice to try the studio voice again.`);
        } else {
          onShowToast(`Voice did not start for ${persona.name} — tap Retry voice to try the studio voice again.`);
        }
      }
    });
  };

  const handleDownloadOfflinePack = async () => {
    if (isCachingPack) return;
    setIsCachingPack(true);
    setCacheProgress({ done: 0, total: 6 });
    try {
      const result = await downloadOfflineStudyPack((done, total) => {
        setCacheProgress({ done, total });
      });
      setPackStatus(result);
      if (result.authRequired) {
        onShowToast('Sign in for studio voices before downloading the offline audio pack.');
      } else {
        soundManager.playSuccess();
        onShowToast(
          result.isReady
            ? `Offline pack ready: all ${result.cachedAudioClipsCount} clips readable offline.`
            : `Partial pack: ${result.cachedAudioClipsCount}/${result.totalAudioClipsCount} clips saved — not ready offline yet.`
        );
      }
    } catch {
      onShowToast('Offline caching could not complete—check browser storage settings.');
    } finally {
      setIsCachingPack(false);
    }
  };

  const handleClearOfflinePack = async () => {
    await clearOfflineStudyPack();
    const fresh = await getOfflinePackStatus();
    setPackStatus(fresh);
    onShowToast('Offline study & audio pack cleared.');
  };

  const activePersona =
    PROFESSIONAL_STUDIO_VOICES.find((v) => v.speakerId === selectedSpeakerId) ||
    PROFESSIONAL_STUDIO_VOICES[0];
  // Test Voice auditions the PREVIEWED accent/gender, not the saved voice
  // (reaudit: previewing Australian played British Prof. Arthur).
  const previewPersona =
    PROFESSIONAL_STUDIO_VOICES.find(
      (v) => v.speakerId === resolveSpeakerForAccentAndGender(selectedAccent, voiceGender)
    ) || activePersona;

  return (
    <section
      data-testid="profile-accent-voice-studio"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-[#D3DDDA]/70 dark:border-[#1F8A70]/25">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#0F4C45] dark:text-[#6EE7B7] font-bold">
            <Globe className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>Multi-Accent &amp; Studio Audio Profile</span>
          </div>
          <h2 className="font-display text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-white">
            Choose Your IELTS Accent &amp; Professional Examiner Voice
          </h2>
          <p className="text-xs text-[#566664] dark:text-slate-400">
            Active across Listening labs, Speaking Part 1–3, Vocabulary audio, and Barnaby drills:{' '}
            <strong className="text-[#0E1F1E] dark:text-white">
              {activePersona.name} ({ACCENT_METADATA[activePersona.accent].label})
            </strong>
          </p>
        </div>

        <button
          type="button"
          aria-busy={loadingSpeakerId === previewPersona.speakerId}
          aria-pressed={Boolean(loadingSpeakerId === previewPersona.speakerId || playingSpeakerId === previewPersona.speakerId)}
          onClick={() => handleAuditionVoice(previewPersona)}
          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition"
        >
          {loadingSpeakerId === previewPersona.speakerId ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F4A62A]" />
              <span>Loading voice… tap to stop</span>
            </>
          ) : playingSpeakerId === previewPersona.speakerId ? (
            <>
              <VolumeX className="w-3.5 h-3.5 text-[#F4A62A]" />
              <span>{deviceFallbackSpeakerId === previewPersona.speakerId ? 'Playing (device fallback) — Stop' : 'Stop Preview'}</span>
            </>
          ) : (
            <>
              <Volume2 className="w-3.5 h-3.5 text-[#F4A62A]" />
              <span>Test {ACCENT_METADATA[selectedAccent].label} preview</span>
            </>
          )}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={handleExplicitSave} className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F4A62A] hover:bg-[#d98f1d] text-[#0E1F1E] text-xs font-bold cursor-pointer">
          Save accent &amp; voice
        </button>
        <span className="text-[11px] text-[#566664] dark:text-slate-400">Browsing and auditioning are preview-only — nothing changes until you Save or Set Active.</span>
      </div>
      {voice.voiceError && (
        <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300" role="alert">
          <span>{voice.voiceError.message}</span>
          <button type="button" className="min-h-[32px] font-bold underline cursor-pointer" onClick={voice.retry}>
            Retry voice
          </button>
        </p>
      )}

      {/* Voice Profile Selector (Male / Female) */}
      <div
        data-testid="profile-voice-gender-selector"
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25"
      >
        <div className="space-y-0.5 min-w-0">
          <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#566664] dark:text-slate-400">
            Voice Profile (AI Examiner, Listening &amp; Bangla Coach)
          </div>
          <p className="text-xs text-[#0E1F1E] dark:text-slate-200 font-medium">
            Saved locally and applied automatically during AI speaking sessions.
          </p>
        </div>

        <div
          role="group"
          aria-label="Voice gender profile"
          className="inline-flex items-center p-1 rounded-xl bg-[#EEF3F1] dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 shrink-0 self-start sm:self-center"
        >
          {(['male', 'female'] as const).map((g) => {
            const isActive = voiceGender === g;
            return (
              <button
                key={g}
                type="button"
                data-testid={`profile-voice-gender-${g}`}
                aria-pressed={isActive}
                onClick={() => handleSelectVoiceGender(g)}
                className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer ${
                  isActive
                    ? 'bg-[#0F4C45] text-white'
                    : 'text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E] dark:hover:text-white'
                }`}
              >
                {g === 'male' ? 'Male Voice' : 'Female Voice'}
              </button>
            );
          })}
        </div>
      </div>

      {/* Voice pace — same 0.75× / 1.0× / 1.25× Listening Practice uses.
          Persisted preference; strict CD exam always plays at 1.0×. */}
      <div
        data-testid="profile-voice-pace-selector"
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25"
      >
        <div className="space-y-0.5 min-w-0">
          <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#566664] dark:text-slate-400">
            Voice pace (practice audio)
          </div>
          <p className="text-xs text-[#0E1F1E] dark:text-slate-200 font-medium">
            Applies to Listening Practice, partners and drills. Strict CD exam stays at 1.0×.
          </p>
        </div>
        <div
          role="group"
          aria-label="Voice pace"
          className="inline-flex items-center p-1 rounded-xl bg-[#EEF3F1] dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 shrink-0 self-start sm:self-center"
        >
          {LISTENING_PRACTICE_SPEEDS.map((rate) => {
            const isActive = Math.abs(voicePace - rate) < 0.001;
            return (
              <button
                key={rate}
                type="button"
                data-testid={`profile-voice-pace-${rate}`}
                aria-pressed={isActive}
                onClick={() => handleSelectVoicePace(rate)}
                className={`min-h-[44px] px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer tabular-nums ${
                  isActive
                    ? 'bg-[#0F4C45] text-white'
                    : 'text-[#566664] dark:text-slate-300 hover:text-[#0E1F1E] dark:hover:text-white'
                }`}
              >
                {formatSpeedLabel(rate)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Official IELTS Accent Selector + Deep Elder / Grandpa Voices Toggle */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#566664] dark:text-slate-400">
            1. Select IELTS Accent Target ({IELTS_ACCENTS.length} accent targets) or Elder Voices (included in the {STUDIO_VOICE_COUNTS.personas} personas)
          </div>

          <button
            type="button"
            data-testid="profile-deep-elder-filter-btn"
            aria-pressed={voiceFilter === 'elder'}
            onClick={() => {
              soundManager.playBeep(540, 0.035);
              voice.stop();
              setVoiceFilter((prev) => (prev === 'elder' ? 'accent' : 'elder'));
            }}
            className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              voiceFilter === 'elder'
                ? 'bg-[#F4A62A] text-[#0E1F1E]'
                : 'bg-[#FEF6E8] dark:bg-[#F4A62A]/15 border border-[#F4A62A]/50 text-[#8F5B0E] dark:text-[#F4A62A] hover:brightness-95'
            }`}
          >
            {voiceFilter === 'elder'
              ? `Showing Elder Voices (${elderVoices.length} of ${PROFESSIONAL_STUDIO_VOICES.length})`
              : `Elder Voices (${elderVoices.length} of ${PROFESSIONAL_STUDIO_VOICES.length} total)`}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 min-w-0 [&>*]:min-w-0">
          {IELTS_ACCENTS.map((accent) => {
            const meta = ACCENT_METADATA[accent];
            const isActive = voiceFilter === 'accent' && selectedAccent === accent;
            const voiceCount = PROFESSIONAL_STUDIO_VOICES.filter((v) => v.accent === accent).length;
            return (
              <button
                key={accent}
                type="button"
                data-testid={`profile-accent-btn-${accent.toLowerCase().replace(/\s+/g, '-')}`}
                aria-pressed={isActive}
                onClick={() => handleSelectAccent(accent)}
                className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                  isActive
                    ? 'bg-[#0F4C45] border-[#0F4C45] text-white'
                    : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/25 text-[#0E1F1E] dark:text-slate-200 hover:border-[#0F4C45]'
                }`}
              >
                <div className="text-xs font-bold truncate">{meta.label}</div>
                <div
                  className={`text-[10px] font-mono mt-0.5 tabular-nums ${
                    isActive ? 'text-[#F4A62A]' : 'text-[#566664] dark:text-slate-400'
                  }`}
                >
                  {voiceCount} personas
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Professional Studio Voices Roster for Active Accent or Deep Elder Showcase */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#566664] dark:text-slate-400">
            {voiceFilter === 'elder'
              ? '2. Elder Personas (own studio voice each; elder prosody on Edge, any sharing disclosed per card)'
              : `2. Studio Examiner & Lecturer Voices (${ACCENT_METADATA[selectedAccent].label})`}
          </div>
          <span className="text-[11px] text-[#566664] dark:text-slate-400">
            Gemini AI Studio voices first — {STUDIO_VOICE_COUNTS.personas} personas (incl. {elderVoices.length} elder) with {STUDIO_VOICE_COUNTS.distinctGeminiVoices} distinct Gemini voices and {STUDIO_VOICE_COUNTS.distinctEdgeBaseVoices} distinct Edge base voices ({STUDIO_VOICE_COUNTS.distinctEdgeConfigs} distinct Edge voice+prosody configs); shared base voices disclosed per card, never counted as distinct
          </span>
        </div>

        <details>
          <summary className="min-h-[44px] py-2 cursor-pointer text-xs font-bold text-[#0F4C45] dark:text-[#6EE7B7]">
            Show all voices for this accent (selected voice stays pinned above)
          </summary>
        <div className={`grid grid-cols-1 ${compact ? 'md:grid-cols-2' : 'sm:grid-cols-2'} gap-3 pt-2`}>
          {voicesForAccent.map((voice) => {
            const isSelected = selectedSpeakerId === voice.speakerId;
            const isPlaying = playingSpeakerId === voice.speakerId;
            const isLoading = loadingSpeakerId === voice.speakerId;

            return (
              <div
                key={voice.speakerId}
                data-testid={`studio-voice-card-${voice.speakerId}`}
                onClick={() => { setPreviewSpeakerId(voice.speakerId); handleAuditionVoice(voice); }}
                className={`p-3.5 rounded-xl border transition cursor-pointer flex flex-col justify-between gap-2.5 ${
                  isSelected
                    ? 'bg-[#0F4C45]/6 dark:bg-[#1F8A70]/15 border-[#0F4C45] dark:border-[#6EE7B7]'
                    : 'bg-[#F7F9F8] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1F8A70]/25 hover:border-[#0F4C45]/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-[#0E1F1E] dark:text-white truncate">
                        {voice.name}
                      </span>
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-[#0F4C45] dark:text-[#6EE7B7] shrink-0" />
                      )}
                    </div>
                    <div className="text-[11px] text-[#566664] dark:text-slate-400">
                      {voice.role} · {voice.gender === 'female' ? 'Female' : 'Male'} · {voice.styleTag}
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-busy={isLoading}
                    aria-pressed={isLoading || isPlaying}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAuditionVoice(voice);
                    }}
                    className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 shrink-0 transition cursor-pointer ${
                      isPlaying
                        ? 'bg-[#F4A62A] text-[#0E1F1E]'
                        : 'bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0F4C45] dark:text-[#6EE7B7] hover:bg-[#EEF3F1]'
                    }`}
                  >
                    {isLoading ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : isPlaying ? (
                      <VolumeX className="w-3 h-3" />
                    ) : (
                      <Volume2 className="w-3 h-3" />
                    )}
                    <span>{isLoading ? 'Loading… stop' : isPlaying ? (deviceFallbackSpeakerId === voice.speakerId ? 'Playing (device fallback) · Stop' : 'Stop') : 'Sample'}</span>
                  </button>
                </div>

                {!isSelected && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleSelectVoice(voice); }}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#0F4C45] hover:bg-[#0B3833] text-white text-[11px] font-bold cursor-pointer self-start"
                  >
                    Set Active{previewSpeakerId === voice.speakerId ? ' (previewing)' : ''}
                  </button>
                )}
                <p className="text-[11px] italic text-[#566664] dark:text-slate-400 line-clamp-2">
                  &ldquo;{voice.sampleLine}&rdquo;
                </p>
                <p className="text-[10px] text-[#566664] dark:text-slate-500 leading-snug">
                  {getStudioVoiceDisclosure(voice).summary}
                </p>
              </div>
            );
          })}
        </div>
        </details>
      </div>

      {/* Offline study pack + real install (all surfaces share one prompt) */}
      <div
        data-testid="offline-pwa-pack-card"
        className="pt-4 border-t border-[#D3DDDA]/70 dark:border-[#1F8A70]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#0E1F1E] dark:text-white">
            <HardDrive className="w-4 h-4 text-[#0F4C45] dark:text-[#F4A62A] shrink-0" />
            <span>Offline Mobile PWA Study &amp; Audio Pack</span>
          </div>
          <p className="text-[11px] text-[#566664] dark:text-slate-400 leading-relaxed tabular-nums">
            {packStatus.isReady ? (
              <>
                Cached locally ({packStatus.cachedDecksCount} Daily Sprint drills ·{' '}
                {packStatus.cachedAudioClipsCount} {packStatus.accent || selectedAccent} audio clips
                ready offline).
              </>
            ) : packStatus.cachedAudioClipsCount > 0 ? (
              <>
                Partial pack: {packStatus.cachedAudioClipsCount}/
                {packStatus.totalAudioClipsCount} clips readable — download again to finish it
                before relying on it offline.
              </>
            ) : (
              <>
                Cache Daily Sprint drills and {ACCENT_METADATA[selectedAccent].label} studio audio
                on this device for zero-signal mobile commuting.
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="w-full sm:w-auto min-w-0 sm:min-w-[180px]"><PWAInstallButton variant="drawer" /></div>
          <button
            type="button"
            data-testid="download-offline-pack-btn"
            disabled={isCachingPack}
            onClick={handleDownloadOfflinePack}
            className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#D3DDDA] dark:hover:bg-[#17302C] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0F4C45] dark:text-[#6EE7B7] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition"
          >
            {isCachingPack ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>
                  Caching {cacheProgress.done}/{cacheProgress.total}...
                </span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5 text-[#F4A62A]" />
                <span>{packStatus.isReady ? 'Refresh Offline Pack' : 'Cache Offline Pack'}</span>
              </>
            )}
          </button>

          {packStatus.cachedAudioClipsCount > 0 && (
            <button
              type="button"
              onClick={handleClearOfflinePack}
              title="Clear offline study cache"
              className="min-h-[38px] px-2.5 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/25 text-[#566664] hover:text-rose-600 dark:hover:text-rose-400 text-xs inline-flex items-center gap-1 cursor-pointer transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}

        </div>
      </div>

      {typeof navigator !== 'undefined' && !navigator.onLine && (
        <div className="flex items-center gap-2 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
          <WifiOff className="w-3.5 h-3.5" />
          <span>Offline mode active — cached drills and audio clips remain available.</span>
        </div>
      )}

      {!compact && (
        <details className="rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/25">
          <summary className="min-h-[48px] px-4 py-3 cursor-pointer text-sm font-bold text-[#0E1F1E] dark:text-white">
            Accent trainer — practise hearing each accent
          </summary>
          <div className="px-3 pb-3">
            <ListeningAccentTrainer onShowToast={onShowToast} />
          </div>
        </details>
      )}
    </section>
  );
};
