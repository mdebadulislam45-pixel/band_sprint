import React, { useState } from 'react';
import {
  User,
  Settings,
  HelpCircle,
  Volume2,
  VolumeX,
  Globe,
  Bell,
  Sliders,
  Download,
  ShieldCheck,
  LogOut,
  LogIn,
  Sparkles,
  ChevronRight,
  CheckCircle2,
  Edit3,
  Save,
  Calendar,
  Layers,
  BookOpen,
  UserPlus,
  Trash2,
  Check,
  LucideIcon
} from 'lucide-react';
import { UserProfile } from '../../types';
import {
  updateCurrentUserProfile,
  logoutUser,
  getAllUsers,
  switchActiveUser,
  exportAllUserData
} from '../../utils/userStorage';
import {
  soundManager,
  isStreakSoundEnabled,
  setStreakSoundEnabled,
  playStreakCelebrationIfEnabled,
} from '../../utils/audioEffects';
import { logoutCandidate } from '../../services/authService';
import { firebaseSyncService } from '../../services/firebaseSyncService';
import { setSavedExamDate } from '../../services/examDateStore';
import { AccentAuditionModal } from '../audio/AccentAuditionModal';
import { TermsAndPrivacyModal } from '../commercial/TermsAndPrivacyModal';
import { ContactSupportModal } from '../commercial/ContactSupportModal';
import { SupportPage } from './SupportPage';
import { getBarnabyVisibility, setBarnabyVisibility } from '../../utils/barnabyStateEngine';
import type { BarnabyVisibilitySetting } from '../../types/barnaby';
import { BarnabyCrest } from '../common/BarnabyCrest';
import {
  AchievementsCountSummary,
  BandSprintAchievementsPanel,
  PinnedBadgesStrip
} from '../profile/BandSprintAchievementsPanel';
import { BARNABY_VOICE_SAMPLES, IELTS_ACCENTS, STUDIO_VOICE_COUNTS } from '../../config/voiceConfig';
import { speakBritish, stopSpeech, audioService } from '../../utils/britishVoice';
import { classifyVoiceLabel } from '../../utils/listeningCaptions';
import { FAST_VOICE_SYNTHESIS_DEADLINE_MS } from '../../services/ttsClient';
import {
  isDeviceSpeechAvailable,
  primeDeviceSpeech,
  speakDeviceFallback,
  type DeviceFallbackHandle,
} from '../../services/deviceVoiceFallback';
import { AccentAndVoiceStudioPanel } from '../profile/AccentAndVoiceStudioPanel';
import { DataBackupAndSyncCard } from '../profile/DataBackupAndSyncCard';
import { DailyReminderSettingsPanel } from '../reminders/DailyReminderSettingsPanel';
import { NotificationSettingsPanel } from '../reminders/NotificationSettingsPanel';
import { PhoneNumberCard } from '../profile/PhoneNumberCard';
import { OfflineAudioSettingsPanel } from '../common/OfflineAudioSettingsPanel';
import { deriveExamTrack, resolveTargetBand } from '../../utils/studentNumbers';
import { loadDiagnosticResult } from '../../services/diagnosticResultStore';
import { loadOnboardingSurvey } from '../../services/onboardingSurveyStore';
import { loadExamSetup, saveExamSetup } from '../../services/examSetupService';

interface ProfilePageProps {
  user?: UserProfile | null;
  mistakeCount?: number;
  onOpenAuthModal?: () => void;
  onOpenBandModal?: () => void;
  onOpenVault?: () => void;
  onNavigate: (path: string) => void;
  onShowToast: (msg: string) => void;
  onLogout?: () => void;
  subpage?: 'details' | 'settings' | 'subscription' | 'help';
}

interface ProfileHubItem {
  id: string;
  path: string;
  title: string;
  shortName: string;
  description: string;
  icon: LucideIcon;
  badge?: string;
  color: string;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  user,
  mistakeCount = 0,
  onOpenAuthModal,
  onOpenBandModal,
  onNavigate,
  onShowToast,
  onLogout,
  subpage
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [isAccentModalOpen, setIsAccentModalOpen] = useState(false);
  const [showLegalModal, setShowLegalModal] = useState(false);
  const [legalTab, setLegalTab] = useState<'terms' | 'privacy'>('terms');
  const [showContactModal, setShowContactModal] = useState(false);

  const isGuest = !user;
  const effectiveUser: UserProfile = user || {
    id: 'guest_candidate',
    name: 'Guest',
    email: '',
    createdAt: Date.now(),
    progress: {
      completedModules: [],
      targetBand: 0,
      targetCountry: '',
      intendedFormat: 'Academic',
      examHistory: [],
      streakDays: 0,
      lastActiveDate: new Date().toISOString().split('T')[0],
      wordsWrittenTotal: 0
    }
  };

  const safeName = effectiveUser.name || 'Guest';
  const safeEmail = effectiveUser.email || 'Not signed in';
  // 0 = no profile target stored. The edit field below edits that stored
  // profile value, but the displayed goal resolves diagnostic -> profile
  // -> survey like Home/Progress, so a diagnostic/survey goal no longer
  // reads "Not assessed" here while Home shows it. The 7.5 default is
  // never presented as the learner's goal.
  const safeTargetBand = effectiveUser.progress.targetBand || 0;
  const resolvedTarget = resolveTargetBand({
    diagnostic: loadDiagnosticResult()?.targetBand,
    profile: safeTargetBand,
    survey: loadOnboardingSurvey()?.targetBand
  });
  const safeTargetBandLabel = resolvedTarget.isDefault
    ? 'Not set'
    : `Band ${resolvedTarget.band.toFixed(1)}`;
  const safeFormat = deriveExamTrack({
    profileFormat: effectiveUser.progress.intendedFormat,
    diagnosticFormat: loadDiagnosticResult()?.examType,
    surveyTrack: loadOnboardingSurvey()?.examTrack,
    setupMode: loadExamSetup().examMode,
  });
  const safeCountry = effectiveUser.progress.targetCountry || '';
  const safeExamDate = effectiveUser.progress.examDate || '';

  const [editName, setEditName] = useState(safeName);
  const [editEmail, setEditEmail] = useState(safeEmail);
  const [editTargetBand, setEditTargetBand] = useState<number>(safeTargetBand);
  const [editFormat, setEditFormat] = useState<'Academic' | 'General Training'>(safeFormat);
  const [editCountry, setEditCountry] = useState(safeCountry);
  const [editExamDate, setEditExamDate] = useState(safeExamDate);
  const [newPassword, setNewPassword] = useState('');

  const [barnabyVoiceState, setBarnabyVoiceState] = useState<'idle'|'loading'|'playing'>('idle');
  const [barnabyDeviceFallback, setBarnabyDeviceFallback] = useState(false);
  const [barnabyVoiceNote, setBarnabyVoiceNote] = useState<string | null>(null);
  const [barnabyVoiceRetry, setBarnabyVoiceRetry] = useState(false);
  const barnabyVoiceGenRef = React.useRef(0);
  const barnabyVoiceTimerRef = React.useRef<number | null>(null);
  const barnabyFallbackRef = React.useRef<DeviceFallbackHandle | null>(null);
  // Preview must not outlive the page; owner-scoped so it can never
  // stop exam audio.
  React.useEffect(() => () => {
    barnabyVoiceGenRef.current += 1;
    if (barnabyVoiceTimerRef.current) window.clearTimeout(barnabyVoiceTimerRef.current);
    barnabyFallbackRef.current?.stop();
    barnabyFallbackRef.current = null;
    stopSpeech('barnaby');
  }, []);

  const stopBarnabyPreview = () => {
    barnabyVoiceGenRef.current += 1;
    if (barnabyVoiceTimerRef.current) window.clearTimeout(barnabyVoiceTimerRef.current);
    barnabyFallbackRef.current?.stop();
    barnabyFallbackRef.current = null;
    stopSpeech('barnaby');
    setBarnabyVoiceState('idle');
    setBarnabyDeviceFallback(false);
  };

  const startBarnabyPreview = () => {
    if (barnabyVoiceState !== 'idle') {
      stopBarnabyPreview();
      return;
    }
    const gen = ++barnabyVoiceGenRef.current;
    // Prime device speech on the tap and bound the studio wait: this
    // preview previously did neither, so after a 12-20s synthesis wait
    // the device fallback was refused and Barnaby dead-ended in
    // synthesis-failed (audit 6.4).
    primeDeviceSpeech();
    audioService.primeSpeechSynthesis();
    setBarnabyVoiceState('loading');
    setBarnabyDeviceFallback(false);
    setBarnabyVoiceNote(null);
    setBarnabyVoiceRetry(false);
    let fallbackEngaged = false;

    const engageDeviceFallback = (): boolean => {
      if (gen !== barnabyVoiceGenRef.current || fallbackEngaged) return fallbackEngaged;
      if (!isDeviceSpeechAvailable()) return false;
      fallbackEngaged = true;
      stopSpeech('barnaby');
      const handle = speakDeviceFallback(
        BARNABY_VOICE_SAMPLES[0],
        { speakerId: 'speaker_barnaby', gender: 'male', accent: 'British', locale: 'en-GB', pitch: 0.92, rate: 1 },
        {
          onStart: (label) => {
            if (gen !== barnabyVoiceGenRef.current) return;
            setBarnabyVoiceState('playing');
            setBarnabyDeviceFallback(true);
            setBarnabyVoiceNote(`Studio voice unavailable — device fallback used, not Barnaby's real voice. Tap Retry voice to try the studio voice again. (${label})`);
            setBarnabyVoiceRetry(true);
          },
          onEnd: () => {
            if (gen !== barnabyVoiceGenRef.current) return;
            barnabyFallbackRef.current = null;
            setBarnabyVoiceState('idle');
            setBarnabyDeviceFallback(false);
          },
          onError: () => {
            if (gen !== barnabyVoiceGenRef.current) return;
            barnabyFallbackRef.current = null;
            setBarnabyVoiceState('idle');
            setBarnabyDeviceFallback(false);
            setBarnabyVoiceNote('Voice did not start — tap Retry voice to try the studio voice again.');
            setBarnabyVoiceRetry(true);
          },
        }
      );
      if (!handle) {
        fallbackEngaged = false;
        return false;
      }
      barnabyFallbackRef.current = handle;
      return true;
    };

    const failPreview = () => {
      if (gen !== barnabyVoiceGenRef.current || fallbackEngaged) return;
      if (barnabyVoiceTimerRef.current) window.clearTimeout(barnabyVoiceTimerRef.current);
      if (engageDeviceFallback()) return;
      setBarnabyVoiceState('idle');
      setBarnabyVoiceNote(
        isDeviceSpeechAvailable()
          ? 'Voice did not start — tap Retry voice to try the studio voice again.'
          : 'Studio voice unavailable and this browser has no device voice — tap Retry voice to try the studio voice again.'
      );
      setBarnabyVoiceRetry(true);
    };

    // Stuck-Loading guard: nothing audible within the bound hands over
    // to the labelled device voice instead of resetting silently.
    if (barnabyVoiceTimerRef.current) window.clearTimeout(barnabyVoiceTimerRef.current);
    barnabyVoiceTimerRef.current = window.setTimeout(() => {
      if (gen === barnabyVoiceGenRef.current) failPreview();
    }, FAST_VOICE_SYNTHESIS_DEADLINE_MS + 5000);

    speakBritish(BARNABY_VOICE_SAMPLES[0], {
      speakerId: 'speaker_barnaby',
      gender: 'male',
      accent: 'British',
      deliveryProfile: 'barnaby_companion',
      owner: 'barnaby',
      synthesisDeadlineMs: FAST_VOICE_SYNTHESIS_DEADLINE_MS,
      primeDeviceVoice: true,
      onStart: () => {
        if (gen !== barnabyVoiceGenRef.current || fallbackEngaged) return;
        if (barnabyVoiceTimerRef.current) window.clearTimeout(barnabyVoiceTimerRef.current);
        setBarnabyVoiceState('playing');
        const label = audioService.getActiveVoiceLabel();
        const kind = classifyVoiceLabel(label);
        // Edge neural backup IS studio audio serving (Gemini quota
        // backoff): never claim "studio unavailable" for it. Only
        // device/browser/degraded voices are not Barnaby.
        const edgeStudioServing = kind === 'fallback' && !/degraded/i.test(label || '');
        const deviceFallback = kind === 'device' || kind === 'browser';
        setBarnabyDeviceFallback(deviceFallback);
        if (deviceFallback) {
          setBarnabyVoiceNote(`Studio voice unavailable — device fallback used, not Barnaby's real voice. Tap Retry voice to try the studio voice again. (${label})`);
          setBarnabyVoiceRetry(true);
        } else {
          onShowToast(kind === 'studio'
            ? "Playing Barnaby's studio voice."
            : edgeStudioServing
              ? "Playing Barnaby's backup studio voice."
              : `Studio voice unavailable — this preview is using a ${kind} voice, not Barnaby's real voice. (${label})`);
        }
      },
      onEnd: () => {
        if (gen !== barnabyVoiceGenRef.current || fallbackEngaged) return;
        if (barnabyVoiceTimerRef.current) window.clearTimeout(barnabyVoiceTimerRef.current);
        setBarnabyVoiceState('idle');
        setBarnabyDeviceFallback(false);
      },
      onError: () => failPreview(),
    });
  };
  const [barnabyVisibility, setBarnabyVisibilityState] = useState<BarnabyVisibilitySetting>(() =>
    getBarnabyVisibility()
  );

  React.useEffect(() => {
    setEditName(safeName);
    setEditEmail(safeEmail);
    setEditTargetBand(safeTargetBand);
    setEditFormat(safeFormat);
    setEditCountry(safeCountry);
    setEditExamDate(safeExamDate);
    setIsEditing(false);
    setNewPassword('');
  }, [effectiveUser.id, safeName, safeEmail, safeTargetBand, safeFormat, safeCountry, safeExamDate]);

  const handleSelectBarnabyVisibility = (setting: BarnabyVisibilitySetting) => {
    setBarnabyVisibilityState(setting);
    setBarnabyVisibility(setting);
    soundManager.playBeep(560, 0.035);
    const label =
      setting === 'ambient_and_tutor'
        ? 'Ambient & Tutor'
        : setting === 'minimal_badge'
        ? 'Minimal Badge'
        : 'Hidden / Focus Only';
    onShowToast(`Barnaby Companion visibility set to ${label}.`);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim()) {
      onShowToast('Candidate name cannot be empty.');
      return;
    }

    const updated = updateCurrentUserProfile({
      name: editName.trim(),
      email: editEmail.trim(),
      targetBand: editTargetBand,
      intendedFormat: editFormat,
      targetCountry: editCountry.trim(),
      examDate: editExamDate || undefined,
      password: newPassword.trim() ? newPassword.trim() : undefined
    });

    if (updated) {
      setSavedExamDate(editExamDate ? editExamDate : null);
      // Canonical sync: Practice/App/header read exam setup + the
      // selected-track key; a Profile edit must move all of them.
      saveExamSetup({
        ...loadExamSetup(),
        targetBand: editTargetBand > 0 ? editTargetBand : loadExamSetup().targetBand,
        examMode: editFormat,
        examDate: editExamDate || null,
      });
      try {
        localStorage.setItem('ielts_exam_mode', editFormat);
        window.dispatchEvent(new CustomEvent('ielts_exam_mode_changed', { detail: editFormat }));
      } catch {}
      soundManager.playSuccess();
      setIsEditing(false);
      setNewPassword('');
      onShowToast('Profile information successfully saved!');
    }
  };

  const handlePerformLogout = async () => {
    soundManager.playBeep(600, 0.04);
    if (onLogout) {
      await onLogout();
      return;
    }
    try {
      await firebaseSyncService.signOut();
    } catch {}
    await logoutCandidate();
    logoutUser();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sign_out_candidate'));
    }
    onShowToast('You have been logged out successfully.');
  };

  // If on `/profile` hub root, show grid of Hub Cards
  if (!subpage) {
    const hubItems: ProfileHubItem[] = [
      {
        id: 'details',
        path: '/profile/details',
        title: 'Candidate Profile',
        shortName: 'Profile',
        description: 'Target Band, exam date countdown, format track & personal details.',
        icon: User,
        badge: safeTargetBandLabel,
        color: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800'
      },
      {
        id: 'settings',
        path: '/profile/settings',
        title: 'App, Voice & Daily Reminders',
        shortName: 'Settings',
        description: 'Recurring streak reminders, examiner accents, deep elder voices & Barnaby settings.',
        icon: Settings,
        badge: 'Voice & Alerts',
        color: 'bg-[#F59E0B]/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800'
      },
      {
        id: 'subscription',
        path: '/profile/subscription',
        title: 'Free Access',
        shortName: 'Free Access',
        description: 'Everything is free right now — all features unlocked, nothing to pay.',
        icon: CheckCircle2,
        badge: 'Everything free',
        color: 'bg-[#F59E0B]/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800'
      },
      {
        id: 'help',
        path: '/support',
        title: 'Help & Support',
        shortName: 'Help',
        description: 'Help routes that work today (no support mailbox yet), Terms of Service & Privacy Policy.',
        icon: HelpCircle,
        badge: 'Support',
        color: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
      }
    ];

    return (
      <div className="w-full space-y-6 animate-fade-in pb-16">
        {/* Unified BandSprint Pine Header */}
        <section className="p-4 sm:p-7 rounded-2xl bg-[#0F4C45] text-white border border-[#0B3833] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#F4A62A] font-semibold break-words">
              {isGuest ? 'Guest — not signed in' : 'Candidate Account'} · {safeFormat} Track
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight break-words">
              {safeName}
            </h1>
            <p className="text-xs sm:text-sm text-[#EEF3F1]/80 leading-relaxed break-all sm:break-words">
              {safeEmail} · {resolvedTarget.isDefault ? 'Target band not set' : `Target Band ${resolvedTarget.band.toFixed(1)}`}
            </p>
            <PinnedBadgesStrip user={effectiveUser} mistakeCount={mistakeCount} />
          </div>

          {user && user.id !== 'guest_candidate' && (
            <button
              type="button"
              onClick={handlePerformLogout}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold text-xs transition inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <LogOut className="w-4 h-4 text-[#F4A62A]" />
              <span>Sign Out</span>
            </button>
          )}
        </section>

        {/* Achievements: collapsed by default so Profile opens clean */}
        <details className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35">
          <summary className="min-h-[52px] px-4 sm:px-5 py-3.5 cursor-pointer font-display text-base font-bold text-[#0E1F1E] dark:text-white flex items-center justify-between gap-2">
            <span>Achievements</span>
            <span className="text-xs font-semibold text-[#566664] dark:text-slate-400 text-right min-w-0">
              <AchievementsCountSummary user={effectiveUser} mistakeCount={mistakeCount} />
              {' · Tap to view badges'}
            </span>
          </summary>
          <div className="px-3 pb-3 sm:px-4 sm:pb-4">
            <BandSprintAchievementsPanel
              user={effectiveUser}
              mistakeCount={mistakeCount}
              onShowToast={onShowToast}
              onNavigate={onNavigate}
            />
          </div>
        </details>

        {/* Grid of Clean BandSprint Hub Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {hubItems.map((item) => {
            const Icon = item.icon;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  soundManager.playBeep(600, 0.035);
                  onNavigate(item.path);
                }}
                className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 hover:border-[#0F4C45] dark:hover:border-[#F4A62A]/70 transition text-left flex flex-col justify-between space-y-4 group cursor-pointer min-h-[144px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45]"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="w-10 h-10 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center text-[#0F4C45] dark:text-[#F4A62A]">
                      <Icon className="w-5 h-5" />
                    </div>
                    {item.badge && (
                      <span className="text-[11px] font-mono font-semibold text-[#566664] dark:text-slate-400">
                        {item.badge}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    <h2 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white group-hover:text-[#0F4C45] dark:group-hover:text-[#F4A62A] transition">
                      {item.title}
                    </h2>
                    <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </div>

                <div className="text-xs font-semibold text-[#0F4C45] dark:text-[#F4A62A] flex items-center gap-1">
                  <span>Manage {item.shortName}</span>
                  <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // Subpage: Details / Settings / Free Access / Help
  return (
    <div className="w-full min-h-[calc(100dvh-7rem)] space-y-6 animate-fade-in pb-20 select-none">
      {/* Subpage Header Card */}
      <div className="bg-white dark:bg-[#101B32] rounded-3xl border border-slate-200/90 dark:border-slate-800 p-4 sm:p-8 shadow-xs space-y-6">

        {subpage === 'details' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-3 min-w-0 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 flex items-center justify-center font-bold">
                  <User className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Candidate Profile & Target Goals</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Target Band score, test date countdown & intended exam format</p>
                </div>
              </div>
              {onOpenBandModal && (
                <button
                  type="button"
                  onClick={onOpenBandModal}
                  className="shrink-0 whitespace-nowrap px-3 sm:px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs transition shadow-xs cursor-pointer"
                >
                  Edit Targets
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
                <div className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 uppercase">Full Name</div>
                <div className="text-sm font-bold text-slate-900 dark:text-white break-words">{safeName}</div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
                <div className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 uppercase">Email Address</div>
                <div className="text-sm font-bold text-slate-900 dark:text-white break-all">{safeEmail}</div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
                <div className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 uppercase">Target Band Score</div>
                <div className="text-sm font-bold text-blue-600 dark:text-blue-400 font-mono">{safeTargetBandLabel}</div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-1">
                <div className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 uppercase">Exam Track Format</div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">IELTS {safeFormat}</div>
              </div>
            </div>
          </div>
        )}

        {subpage === 'settings' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#0F4C45]/10 dark:bg-[#1F8A70]/20 text-[#0F4C45] dark:text-[#F4A62A] flex items-center justify-center font-bold">
                  <Settings className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Examiner Accent, Studio Audio &amp; Companion Settings</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Choose from all {IELTS_ACCENTS.length} IELTS accent targets, {STUDIO_VOICE_COUNTS.personas} studio personas ({STUDIO_VOICE_COUNTS.distinctGeminiVoices} distinct Gemini voices, {STUDIO_VOICE_COUNTS.distinctEdgeBaseVoices} distinct Edge base voices — sharing disclosed per card), offline audio packs, and Barnaby visibility</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAccentModalOpen(true)}
                className="min-h-[44px] px-3.5 py-1.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-bold text-xs transition inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Globe className="w-3.5 h-3.5 text-[#F4A62A]" />
                <span>Full Accent Audition</span>
              </button>
            </div>

            <details className="rounded-2xl border border-slate-200 dark:border-slate-800" open>
              <summary className="min-h-[48px] px-4 py-3 cursor-pointer text-sm font-bold text-slate-900 dark:text-white">Study reminders &amp; sound</summary>
              <div className="px-3 pb-3 space-y-4">
                <DailyReminderSettingsPanel
                  onShowToast={onShowToast}
                  onNavigate={onNavigate}
                  targetBand={safeTargetBand}
                />
                <NotificationSettingsPanel onShowToast={onShowToast} />
                <PhoneNumberCard user={user} onShowToast={onShowToast} />
                <StreakSoundToggleCard onShowToast={onShowToast} />
              </div>
            </details>

            <details className="rounded-2xl border border-slate-200 dark:border-slate-800">
              <summary className="min-h-[48px] px-4 py-3 cursor-pointer text-sm font-bold text-slate-900 dark:text-white">Voice, accent &amp; offline audio</summary>
              <div className="px-3 pb-3 space-y-4">
                <AccentAndVoiceStudioPanel onShowToast={onShowToast} />
                <OfflineAudioSettingsPanel onShowToast={onShowToast} />
              </div>
            </details>

            <details className="rounded-2xl border border-slate-200 dark:border-slate-800">
              <summary className="min-h-[48px] px-4 py-3 cursor-pointer text-sm font-bold text-slate-900 dark:text-white">Data &amp; backup</summary>
              <div className="px-3 pb-3">
                <DataBackupAndSyncCard onShowToast={onShowToast} />
              </div>
            </details>

            {/* Barnaby Companion Visibility Setting */}
            <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-3" data-testid="barnaby-visibility-settings">
              <div className="flex items-center gap-2.5">
                <BarnabyCrest size={22} variant="badge" />
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    Barnaby Companion Visibility
                  </label>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Choose how Barnaby appears on Home, Learn, and Progress. Active timed exams always hide Barnaby automatically.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {(
                  [
                    {
                      id: 'ambient_and_tutor' as BarnabyVisibilitySetting,
                      title: 'Ambient & Tutor',
                      desc: 'Full contextual briefings, floating physics & interactive hints',
                    },
                    {
                      id: 'minimal_badge' as BarnabyVisibilitySetting,
                      title: 'Minimal Badge',
                      desc: 'Compact crest strip with one-tap Ask Barnaby access',
                    },
                    {
                      id: 'hidden_focus_only' as BarnabyVisibilitySetting,
                      title: 'Hidden / Focus Only',
                      desc: 'Hide dashboard companion cards while keeping exam focus clean',
                    },
                  ] as const
                ).map((option) => {
                  const active = barnabyVisibility === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => handleSelectBarnabyVisibility(option.id)}
                      aria-pressed={active}
                      className={`p-4 rounded-2xl border text-left transition cursor-pointer ${
                        active
                          ? 'border-[#134E41] bg-[#134E41]/5 dark:bg-[#1F8A70]/15 text-[#0E1F1E] dark:text-[#EEF3F1]'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/50 dark:bg-slate-900/50 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm">{option.title}</span>
                        {active && <Check className="w-4 h-4 text-[#134E41] dark:text-[#6EE7B7] shrink-0" />}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                        {option.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
              <button type="button" data-testid="barnaby-voice-preview" aria-busy={barnabyVoiceState==='loading'}
                aria-pressed={barnabyVoiceState!=='idle'}
                onClick={startBarnabyPreview}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#134E41] text-white text-sm font-bold cursor-pointer">
                {barnabyVoiceState==='loading' ? 'Loading Barnaby… tap to stop' : barnabyVoiceState==='playing' ? (barnabyDeviceFallback ? 'Playing (device fallback) — Stop' : 'Stop Barnaby preview') : "Hear Barnaby's voice"}
              </button>
              {barnabyVoiceNote && (
                <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-300" role="alert">
                  <span>{barnabyVoiceNote}</span>
                  {barnabyVoiceRetry && barnabyVoiceState==='idle' && (
                    <button type="button" className="min-h-[32px] font-bold underline cursor-pointer" onClick={startBarnabyPreview}>
                      Retry voice
                    </button>
                  )}
                </p>
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400">Warm young-adult companion voice — same Barnaby on every device when the studio voice plays. If studio is unavailable, the preview falls back to your device voice and labels it; that fallback is not Barnaby's real voice.</p>
            </div>
          </div>
        )}

        {subpage === 'subscription' && (
          <div className="space-y-5">
            <div className="flex items-center gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 flex items-center justify-center font-bold">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Everything is free right now</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">All features unlocked for every candidate</p>
              </div>
            </div>
            <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-2">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Everything is free right now — all features unlocked. Paid plans may come later; nothing to pay today.
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Mock tests, AI Speaking and Writing evaluations, voice examiner, model answers and every lab are open
                to you with no card, no trial and no checkout. If paid plans are introduced later, we will tell you
                clearly before anything changes.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/practice')}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white font-bold text-sm transition cursor-pointer"
            >
              Start practising
            </button>
          </div>
        )}

        {subpage === 'help' && (
          // One help implementation: the canonical /support page,
          // embedded. (Route /profile/help aliases to /support, so
          // this only renders if a caller passes subpage="help".)
          <SupportPage embedded />
        )}

      </div>

      {/* Commercial & Legal Modals */}
      <TermsAndPrivacyModal
        isOpen={showLegalModal}
        initialTab={legalTab}
        onClose={() => setShowLegalModal(false)}
      />

      <ContactSupportModal
        isOpen={showContactModal}
        onClose={() => setShowContactModal(false)}
        onShowToast={onShowToast}
      />


      <AccentAuditionModal
        isOpen={isAccentModalOpen}
        onClose={() => setIsAccentModalOpen(false)}
        onShowToast={onShowToast}
      />
    </div>
  );
};

interface StreakSoundToggleCardProps {
  onShowToast: (msg: string) => void;
}

const StreakSoundToggleCard: React.FC<StreakSoundToggleCardProps> = ({ onShowToast }) => {
  const [enabled, setEnabled] = useState<boolean>(() => isStreakSoundEnabled());

  const handleToggle = () => {
    const next = !enabled;
    setEnabled(next);
    setStreakSoundEnabled(next);
    if (next) {
      playStreakCelebrationIfEnabled({ force: true });
      onShowToast('Streak celebration sound effects turned ON.');
    } else {
      onShowToast('Streak celebration sound effects turned OFF.');
    }
  };

  const handlePreview = () => {
    playStreakCelebrationIfEnabled({ force: true });
    onShowToast('Played streak celebration chime.');
  };

  return (
    <section
      data-testid="streak-sound-toggle-card"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
    >
      <div className="flex items-start gap-3 min-w-0">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition ${
            enabled
              ? 'bg-[#F4A62A]/15 text-[#9B6314] dark:text-[#F4A62A]'
              : 'bg-[#EEF3F1] dark:bg-[#0B1514] text-[#566664] dark:text-slate-400'
          }`}
        >
          {enabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
        </div>
        <div className="space-y-0.5 min-w-0">
          <h3 className="text-sm font-bold text-[#0E1F1E] dark:text-white">
            Streak Counter Celebration Sound Effects
          </h3>
          <p className="text-xs text-[#566664] dark:text-slate-400 leading-relaxed">
            Play a soft celebratory chime whenever your daily study streak increments or unlocks a milestone.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={handlePreview}
          className="min-h-[44px] px-3 py-1.5 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] hover:bg-[#D3DDDA] dark:hover:bg-[#17302C] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-[#0F4C45] dark:text-[#6EE7B7] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition"
        >
          Preview Sound
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          data-testid="streak-sound-switch"
          onClick={handleToggle}
          className={`relative inline-flex h-8 w-14 items-center rounded-full border transition cursor-pointer shrink-0 ${
            enabled
              ? 'bg-[#0F4C45] border-[#0F4C45]'
              : 'bg-[#D3DDDA] dark:bg-slate-700 border-[#BAC8C4] dark:border-slate-600'
          }`}
          aria-label="Toggle streak counter celebration sound effects"
        >
          <span
            className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-xs transition ${
              enabled ? 'translate-x-7' : 'translate-x-1'
            }`}
          />
        </button>
      </div>
    </section>
  );
};

