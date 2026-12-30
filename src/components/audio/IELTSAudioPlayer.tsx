import React, { useState, useEffect, useRef } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Volume1,
  AlertCircle,
  RefreshCw,
  Headphones,
  Radio,
  ShieldCheck,
  Upload,
  CheckCircle2,
  Globe
} from 'lucide-react';
import { audioService, AudioPlaybackState, IELTS_SPEAKERS } from '../../services/audioService';
import { audioManager } from '../../services/AudioManager';
import { zeroRepetitionEngine } from '../../services/ZeroRepetitionEngine';
import {
  IELTS_ACCENTS,
  ACCENT_METADATA,
  getPreferredAccent,
  setPreferredAccent,
  OfficialIELTSAccent
} from '../../config/voiceConfig';
import { AudioPlaybackWaveform } from './AudioPlaybackWaveform';
import { classifyVoiceLabel, isFallbackVoiceLabel } from '../../utils/listeningCaptions';
import {
  AUDIO_FADE_MS,
  fadeSteps,
  isNativeKeyTarget,
  playerKeyAction
} from '../ui/uxCraftLogic';

interface IELTSAudioPlayerProps {
  title?: string;
  subtitle?: string;
  audioId?: string;
  questionId?: string;
  provenanceBadge?: string;
  isAuthorizedOfficial?: boolean;
  isMockExamMode?: boolean; // Mock/CD mode: plays once — scrub, pause, replay/seek, stop, accent restart and file attach are locked
  /** Explicit mode label; defaults to mock when isMockExamMode, else labelled Practice. */
  mode?: 'mock' | 'practice';
  onPlay?: () => void;
  onPause?: () => void;
  onRetry?: () => void;
  className?: string;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

export const IELTSAudioPlayer: React.FC<IELTSAudioPlayerProps> = ({
  title = 'IELTS Listening Practice Audio',
  subtitle = 'Original Practice Audio (IELTS-style)',
  audioId,
  questionId,
  provenanceBadge,
  isAuthorizedOfficial = false,
  isMockExamMode = false,
  mode,
  onPlay,
  onPause,
  onRetry,
  className = ''
}) => {
  const [state, setState] = useState<AudioPlaybackState>(audioService.getState());
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [accentMenuOpen, setAccentMenuOpen] = useState(false);
  const [currentAccentPref, setCurrentAccentPref] = useState<OfficialIELTSAccent>(() => getPreferredAccent());
  const [customOfficialFileUrl, setCustomOfficialFileUrl] = useState<string | null>(() => {
    if (questionId) {
      return zeroRepetitionEngine.getAuthorizedOfficialAudio(questionId)?.url || null;
    }
    return null;
  });
  const [customOfficialFileName, setCustomOfficialFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const accentTriggerRef = useRef<HTMLButtonElement | null>(null);
  const speedTriggerRef = useRef<HTMLButtonElement | null>(null);

  // Picker menus: Escape closes and returns focus to the trigger.
  useEffect(() => {
    if (!accentMenuOpen && !speedMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (accentMenuOpen) { setAccentMenuOpen(false); accentTriggerRef.current?.focus(); }
      if (speedMenuOpen) { setSpeedMenuOpen(false); speedTriggerRef.current?.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [accentMenuOpen, speedMenuOpen]);

  const isMockLocked = mode ? mode === 'mock' : isMockExamMode;

  const handleSelectAccent = (acc: OfficialIELTSAccent) => {
    if (isMockLocked) return; // accent change would restart the track
    setCurrentAccentPref(acc);
    setPreferredAccent(acc);
    setAccentMenuOpen(false);
    onRetry?.();
  };

  useEffect(() => {
    const unsubscribe = audioService.subscribe((newState) => {
      setState(newState);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (questionId) {
      const existing = zeroRepetitionEngine.getAuthorizedOfficialAudio(questionId);
      setCustomOfficialFileUrl(existing?.url || null);
    }
  }, [questionId]);

  useEffect(() => {
    return () => {
      if (customOfficialFileUrl && customOfficialFileUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(customOfficialFileUrl);
        } catch {}
      }
    };
  }, [customOfficialFileUrl]);

  const isOfficialActive = isAuthorizedOfficial || Boolean(customOfficialFileUrl);

  const handleAttachLicensedAudio = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isMockLocked) return; // no file attach in mock/CD mode
    const file = e.target.files?.[0];
    if (!file) return;
    if (customOfficialFileUrl && customOfficialFileUrl.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(customOfficialFileUrl);
      } catch {}
    }
    const objUrl = URL.createObjectURL(file);
    setCustomOfficialFileUrl(objUrl);
    setCustomOfficialFileName(file.name);
    if (questionId) {
      zeroRepetitionEngine.registerAuthorizedOfficialAudio(
        questionId,
        objUrl,
        `Your audio file: ${file.name} (not verified as official)`
      );
    }
    audioService.playAuthorizedAudioUrl(objUrl);
  };

  // 40ms practice fade: ramp volume down before pausing / up after
  // resuming so there is no hard-cut click. Mock/CD is never faded
  // (pause is locked there; resume must not lose exam audio), and
  // the learner's chosen volume is always restored after a fade-out.
  const fadeTokenRef = useRef(0);
  const fadingRef = useRef(false);
  const rampVolume = (from: number, to: number, done: () => void) => {
    const token = ++fadeTokenRef.current;
    fadingRef.current = true;
    const steps = fadeSteps(from, to);
    steps.forEach((v, i) => {
      window.setTimeout(() => {
        if (fadeTokenRef.current !== token) return;
        audioService.setVolume(v);
        if (i === steps.length - 1) {
          fadingRef.current = false;
          done();
        }
      }, ((i + 1) * AUDIO_FADE_MS) / steps.length);
    });
  };

  const handleTogglePlay = () => {
    if (fadingRef.current) return; // 40ms fade in flight; ignore double-toggle
    audioService.unlockAudio();
    if (state.isPlaying) {
      if (isMockLocked) return; // pause is locked in mock/CD mode
      const restoreVolume = state.volume;
      if (restoreVolume > 0) {
        rampVolume(restoreVolume, 0, () => {
          audioService.pause();
          audioService.setVolume(restoreVolume);
          onPause?.();
        });
      } else {
        audioService.pause();
        onPause?.();
      }
    } else if (state.isPaused) {
      if (!isMockLocked && state.volume > 0) {
        const targetVolume = state.volume;
        audioService.setVolume(0);
        audioService.resume();
        rampVolume(0, targetVolume, () => {});
      } else {
        audioService.resume();
      }
    } else if (customOfficialFileUrl && !isMockLocked) {
      audioService.playAuthorizedAudioUrl(customOfficialFileUrl);
    } else {
      onPlay?.();
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isMockLocked) return; // scrub/seek locked in mock/CD mode
    const val = parseFloat(e.target.value);
    audioService.seek(val);
  };

  const handleSkip = (seconds: number) => {
    if (isMockLocked) return;
    // seekRelative bases on the element clock and tolerates unknown
    // duration; clamping to duration||0 made +10s a no-op (and -10s a
    // restart) whenever metadata had not landed yet.
    audioService.seekRelative(seconds);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    fadeTokenRef.current += 1; // learner volume wins over an in-flight fade
    fadingRef.current = false;
    const vol = parseFloat(e.target.value);
    audioService.setVolume(vol);
  };

  const handleToggleMute = () => {
    fadeTokenRef.current += 1;
    fadingRef.current = false;
    if (state.volume > 0) {
      audioService.setVolume(0);
    } else {
      audioService.setVolume(1);
    }
  };

  const handleSetSpeed = (rate: number) => {
    if (isMockLocked) return;
    // Practice speed applies live on the element and is session-only:
    // it never writes the saved Voice pace in Profile.
    audioService.setPlaybackRate(rate, false);
    setSpeedMenuOpen(false);
  };

  // Scoped keyboard control: only while focus is inside this player
  // and not on a button/input/select (those keep native keys).
  // Space play/pause, Left/Right seek 10s, Up/Down volume, M mute.
  // Seek/pause still pass through the mock/CD locks above.
  const handlePlayerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isNativeKeyTarget(e.target as HTMLElement)) return;
    const action = playerKeyAction(e.key);
    if (!action) return;
    e.preventDefault();
    if (action === 'toggle-play') handleTogglePlay();
    else if (action === 'seek-back') handleSkip(-10);
    else if (action === 'seek-forward') handleSkip(10);
    else if (action === 'volume-up') {
      fadeTokenRef.current += 1;
      audioService.setVolume(Math.min(1, state.volume + 0.1));
    } else if (action === 'volume-down') {
      fadeTokenRef.current += 1;
      audioService.setVolume(Math.max(0, state.volume - 0.1));
    } else if (action === 'toggle-mute') handleToggleMute();
  };

  const currentSpeaker = IELTS_SPEAKERS[state.currentSpeakerId] || IELTS_SPEAKERS['speaker_04'];
  const activeAccent = state.currentAccent || currentSpeaker.accent;
  const activeSpeakerName = state.currentSpeakerName || currentSpeaker.name;
  const voiceKind = classifyVoiceLabel(state.activeVoiceLabel);
  const isFallbackVoice = isFallbackVoiceLabel(state.activeVoiceLabel);
  const canSeek = !isMockLocked && (state.duration > 0 || state.isPlaying || state.isPaused || state.isLoading);

  const getAccentFlag = (accentStr: string) => {
    const a = accentStr.toLowerCase();
    if (a.includes('australian') || a.includes('au')) return '🇦🇺 Australian';
    if (a.includes('canadian') || a.includes('ca')) return '🇨🇦 Canadian';
    if (a.includes('american') || a.includes('us')) return '🇺🇸 American';
    if (a.includes('zealand') || a.includes('nz')) return '🇳🇿 New Zealand';
    if (a.includes('irish') || a.includes('ie')) return '🇮🇪 Irish';
    return '🇬🇧 British RP';
  };

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label={`${title}. Keyboard: Space play or pause, arrow keys seek and volume, M mute.`}
      aria-keyshortcuts="Space ArrowLeft ArrowRight ArrowUp ArrowDown m"
      onKeyDown={handlePlayerKeyDown}
      data-testid="ielts-audio-player"
      className={`bs-panel p-4 sm:p-5 transition ${className}`}
    >
      {/* Header Info */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0 shadow-2xs">
            <Headphones className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-black text-slate-900 dark:text-white truncate">{title}</h4>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300/60 shrink-0">
                {getAccentFlag(activeAccent)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
              <span className="truncate">
                {customOfficialFileName
                  ? `Your recording: ${customOfficialFileName}`
                  : subtitle}
              </span>
              <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
              <span className="text-[11px] font-mono font-semibold text-blue-700 dark:text-blue-300">
                {isOfficialActive
                  ? provenanceBadge || 'Practice audio'
                  : provenanceBadge ||
                    (state.activeVoiceLabel
                      ? state.activeVoiceLabel
                      : `Speaker: ${activeSpeakerName}`)}
              </span>
              {audioId && (
                <>
                  <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                  <span
                    className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0"
                    title={`Unique Audio Fingerprint ID: ${audioId}`}
                  >
                    <ShieldCheck className="w-3 h-3 text-emerald-600" />
                    <span className="truncate max-w-[130px]">{audioId}</span>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <span
          data-testid={isMockLocked ? 'audio-mode-mock-locked' : 'audio-mode-practice'}
          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
            isMockLocked
              ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-300/60'
              : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300/60'
          }`}
        >
          {isMockLocked
            ? 'Mock/CD locked · plays once · no pause, scrub, replay, seek, stop, accent change or file attach'
            : 'Practice controls · pause, scrub, replay and seek available'}
        </span>

        {/* Top Controls: Attach Licensed Official File, Ambience, Speed (Practice only) */}
        <div className="flex flex-wrap items-center gap-2 self-end sm:self-auto shrink-0">
          {!isMockLocked && (
          <>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/x-m4a"
            onChange={handleAttachLicensedAudio}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`bs-touch px-2.5 py-1 bs-rounded-control text-[11px] font-mono font-bold border transition flex items-center gap-1.5 cursor-pointer ${
              customOfficialFileUrl
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
            }`}
            title="Own the audio file for this paper (.mp3/.wav)? Attach it here to play it instead."
          >
            {customOfficialFileUrl ? (
              <>
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                <span>Your Audio Active</span>
              </>
            ) : (
              <>
                <Upload className="w-3 h-3 text-slate-500" />
                <span>Load Your Audio</span>
              </>
            )}
          </button>
          </>
          )}

          {/* Subtle Studio Acoustics Toggle (Practice only) */}
          <button
            type="button"
            onClick={() => { if (!isMockLocked) audioService.toggleAmbience(); }}
            disabled={isMockLocked}
            className={`bs-touch px-2.5 py-1 bs-rounded-control text-[11px] font-mono font-bold border transition flex items-center gap-1.5 cursor-pointer ${
              state.isAmbienceEnabled
                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200'
            }`}
            title="Toggle subtle studio room acoustics"
          >
            <Radio
              className={`w-3 h-3 ${
                state.isAmbienceEnabled ? 'text-emerald-600 animate-pulse' : 'text-slate-400'
              }`}
            />
            <span>{state.isAmbienceEnabled ? 'Acoustics ON' : 'Acoustics Off'}</span>
          </button>

          {/* Accent Switcher */}
          <div className="relative shrink-0">
            <button
              ref={accentTriggerRef}
              type="button"
              disabled={isMockLocked}
              aria-haspopup="menu"
              aria-expanded={accentMenuOpen}
              onClick={() => {
                if (isMockLocked) return;
                setAccentMenuOpen(!accentMenuOpen);
                setSpeedMenuOpen(false);
              }}
              className="bs-touch px-2 sm:px-2.5 py-1 bs-rounded-control bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              title="Switch IELTS listening accent"
            >
              <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span className="hidden sm:inline">{ACCENT_METADATA[currentAccentPref]?.flag || '🇬🇧'} {currentAccentPref}</span>
              <span className="sm:hidden">{ACCENT_METADATA[currentAccentPref]?.flag || '🇬🇧'}</span>
            </button>

            {accentMenuOpen && !isMockLocked && (
              <>
              <button type="button" aria-label="Close accent picker" onClick={() => setAccentMenuOpen(false)} className="fixed inset-0 z-20 bg-black/40 sm:hidden cursor-default" />
              <div role="menu" aria-label="Select native accent" className="bs-sheet fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:bottom-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl p-1.5 flex flex-col gap-1 min-w-[155px]">
                <div className="px-2 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 dark:border-slate-800">
                  Select Native Accent
                </div>
                {IELTS_ACCENTS.map((acc) => (
                  <button
                    key={acc}
                    type="button"
                    role="menuitemradio"
                    aria-checked={currentAccentPref === acc}
                    onClick={() => handleSelectAccent(acc)}
                    className={`bs-touch px-2.5 py-1.5 text-xs font-bold bs-rounded-control text-left transition flex items-center gap-2 ${
                      currentAccentPref === acc
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{ACCENT_METADATA[acc].flag}</span>
                    <span>{acc}</span>
                  </button>
                ))}
              </div>
              </>
            )}
          </div>

          {/* Speed button (Practice mode only) */}
          {!isMockLocked ? (
            <div className="relative shrink-0">
              <button
                ref={speedTriggerRef}
                type="button"
                aria-haspopup="menu"
                aria-expanded={speedMenuOpen}
                onClick={() => { setSpeedMenuOpen(!speedMenuOpen); setAccentMenuOpen(false); }}
                className="bs-touch px-2.5 py-1 bs-rounded-control bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 font-mono text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                title="Practice speed — applies live, this session only (Voice pace unchanged)"
              >
                <span className="bs-numeric">{state.playbackRate.toFixed(2).replace(/\.00$/, '')}×</span>
              </button>

              {speedMenuOpen && (
                <>
                <button type="button" aria-label="Close speed picker" onClick={() => setSpeedMenuOpen(false)} className="fixed inset-0 z-20 bg-black/40 sm:hidden cursor-default" />
                <div role="menu" aria-label="Playback speed" className="bs-sheet fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:bottom-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl p-1.5 flex flex-col gap-1 min-w-[90px]">
                  {[0.75, 1.0, 1.25, 1.5].map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="menuitemradio"
                      aria-checked={state.playbackRate === s}
                      onClick={() => handleSetSpeed(s)}
                      className={`bs-touch px-3 py-1.5 text-xs font-mono font-bold bs-rounded-control text-left transition ${
                        state.playbackRate === s
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {s}× {s === 1.0 ? '(Standard)' : ''}
                    </button>
                  ))}
                </div>
                </>
              )}
            </div>
          ) : (
            <span className="text-[10px] font-mono font-bold text-amber-700 dark:text-amber-300 px-2 py-1 shrink-0">
              Exam Speed Locked (1.0×)
            </span>
          )}
        </div>
      </div>

      {/* Error state if failed */}
      {state.error ? (
        <div className="my-2 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{isMockLocked ? 'Audio stream interrupted. Resume continues from the interruption point only — the part does not replay.' : 'Audio stream encountered an issue. Tap retry to reconnect.'}</span>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="bs-touch px-3 py-1 bs-rounded-control bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-1 shadow-2xs transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isMockLocked ? 'Resume from interruption' : 'Retry'}</span>
            </button>
          )}
        </div>
      ) : null}

      {/* Main Scrubber Progress Bar */}
      <div className="space-y-1 my-2">
        <div className="relative flex items-center">
          <input
            type="range"
            min={0}
            max={state.duration > 0 ? state.duration : 100}
            step={0.5}
            value={Math.max(0, Math.min(state.currentTime, state.duration > 0 ? state.duration : 100))}
            onChange={handleSeek}
            disabled={!canSeek}
            className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-blue-600"
            aria-label={isMockLocked ? 'Audio progress (scrubbing locked in mock mode)' : 'Audio scrubber progress'}
          />
        </div>

        <div className="flex items-center justify-between text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400 px-0.5 bs-numeric">
          <span className="inline-block min-w-[2.75rem]">{formatTime(state.currentTime)}</span>
          <span className="text-slate-500 dark:text-slate-400 font-sans font-medium text-[10px]">
            {state.isPlaying
              ? isOfficialActive
                ? '▶ Playing your attached recording'
                : isFallbackVoice
                  ? '▶ Playing practice audio (fallback voice)'
                  : voiceKind === 'studio'
                    ? '▶ Playing original practice recording (studio voice)'
                    : '▶ Playing original practice audio'
              : state.isPaused
              ? '⏸ Paused'
              : isOfficialActive
              ? 'Attached recording ready'
              : 'Original Practice Audio Ready'}
          </span>
          <span className="inline-block min-w-[2.75rem] text-right">{state.duration > 0 ? formatTime(state.duration) : '--:--'}</span>
        </div>
      </div>

      {/* Visual Frequency Waveform Feedback Animation */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-800 my-2">
        <AudioPlaybackWaveform
          variant="five"
          isPlaying={state.isPlaying}
          isLoading={state.isLoading}
          height={28}
          showLabel={true}
          label={
            state.isLoading
              ? 'Buffering practice audio...'
              : state.isPlaying
              ? isOfficialActive
                ? 'Practice audio'
                : isFallbackVoice
                  ? 'Practice audio (fallback voice)'
                  : 'Original Practice Audio Stream'
              : 'Audio Engine Ready'
          }
        />
        <div className="text-[10px] font-mono font-bold text-slate-400 tracking-wider uppercase hidden sm:block">
          {isOfficialActive
            ? 'Attached recording'
            : isFallbackVoice
              ? 'Original Practice · fallback voice'
              : 'Original Practice'}
        </div>
      </div>

      {/* Primary Player Controls */}
      <div className="flex items-center justify-between pt-1">
        {/* Play / Pause / Skip Touch Buttons */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={state.isLoading}
            className={`min-w-[44px] min-h-[44px] sm:min-w-[48px] sm:min-h-[48px] rounded-2xl flex items-center justify-center font-bold text-white shadow-md transition transform active:scale-95 cursor-pointer ${
              state.isPlaying
                ? 'bg-amber-600 hover:bg-amber-700 shadow-amber-600/30'
                : 'bg-blue-600 hover:bg-blue-700 shadow-blue-600/30'
            }`}
            title={isMockLocked && state.isPlaying ? 'Playing (pause locked in mock mode)' : state.isPlaying ? 'Pause Audio' : 'Play Audio'}
            aria-label={isMockLocked && state.isPlaying ? 'Playing, pause locked in mock mode' : state.isPlaying ? 'Pause Audio' : 'Play Audio'}
          >
            {state.isLoading ? (
              <RefreshCw className="w-5 h-5 animate-spin" />
            ) : state.isPlaying ? (
              <Pause className="w-5 h-5 fill-current" />
            ) : (
              <Play className="w-5 h-5 fill-current ml-0.5" />
            )}
          </button>

          {/* Quick -10s skip back */}
          {!isMockLocked && (
            <button
              type="button"
              onClick={() => handleSkip(-10)}
              disabled={!canSeek}
              className="bs-touch bs-rounded-control border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-mono font-bold flex items-center justify-center transition disabled:opacity-40 cursor-pointer"
              title="Skip back 10 seconds"
            >
              -10s
            </button>
          )}

          {/* Quick +10s skip forward */}
          {!isMockLocked && (
            <button
              type="button"
              onClick={() => handleSkip(10)}
              disabled={!canSeek}
              className="bs-touch bs-rounded-control border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-mono font-bold flex items-center justify-center transition disabled:opacity-40 cursor-pointer"
              title="Skip forward 10 seconds"
            >
              +10s
            </button>
          )}

          {!isMockLocked && (
          <button
            type="button"
            onClick={() => audioManager.stopAll({ force: true })}
            className="bs-touch bs-rounded-control border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center transition cursor-pointer"
            title="Reset / Stop Audio"
            aria-label="Reset Audio"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          )}
        </div>

        {!isMockLocked && (
          <span className="hidden lg:inline-flex items-center gap-1 text-[10px] text-slate-400 dark:text-slate-500" aria-hidden="true">
            <span className="bs-kbd">Space</span> play
            <span className="bs-kbd">←</span><span className="bs-kbd">→</span> 10s
            <span className="bs-kbd">M</span> mute
          </span>
        )}

        {/* Volume Slider Controls */}
        <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
          <button
            type="button"
            onClick={handleToggleMute}
            className="bs-touch bs-rounded-control inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            title={state.volume === 0 ? 'Unmute' : 'Mute'}
            aria-label="Toggle mute"
          >
            {state.volume === 0 ? (
              <VolumeX className="w-4 h-4 text-rose-500" />
            ) : state.volume < 0.5 ? (
              <Volume1 className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={state.volume}
            onChange={handleVolumeChange}
            className="w-16 sm:w-20 min-h-[44px] bg-slate-200 dark:bg-slate-700 bs-rounded-control appearance-none cursor-pointer accent-blue-600"
            title={`Volume: ${Math.round(state.volume * 100)}%`}
            aria-label="Volume slider"
          />
        </div>
      </div>
    </div>
  );
};
