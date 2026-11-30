import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  Check,
  Flame,
  Headphones,
  Lock,
  Mic,
  PenTool,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type { UserProfile } from '../../types';
import {
  ACHIEVEMENTS_SAVED_EVENT,
  TIER_CONFIGS,
} from '../../services/achievementService';
import {
  BARNABY_BADGE_ANIM_UPDATED_EVENT,
  evaluateBarnabyAnimationBadges,
  loadEquippedBarnabyBadgeAnimation,
  saveEquippedBarnabyBadgeAnimation,
  triggerBarnabyBadgeAnimationPreview,
  type BarnabyBadgeAnimationId,
  type EvaluatedBarnabyAnimationBadge,
} from '../../utils/barnabyBadgeAnimations';
import { BarnabyRig } from '../BarnabyRig';
import { soundManager } from '../../utils/audioEffects';

export interface BarnabyBadgesModuleProps {
  user?: UserProfile | null;
  mistakeCount?: number;
  onNavigate: (path: string) => void;
  onShowToast?: (msg: string) => void;
}

type BadgeFilter = 'all' | 'unlocked' | 'locked';

const BADGE_ICON_MAP: Record<string, React.FC<{ className?: string }>> = {
  mock_graduate: Award,
  writing_band_75: PenTool,
  streak_7: Flame,
  listening_ace: Headphones,
  speaking_maestro: Mic,
  sprint_elite: Trophy,
};

function formatMilestoneProgress(badge: EvaluatedBarnabyAnimationBadge): string {
  if (badge.unit === 'Band') {
    const cur = badge.currentValue > 0 ? badge.currentValue.toFixed(1) : '0.0';
    return `Band ${cur} / ${badge.milestoneGoal.toFixed(1)}`;
  }
  return `${badge.currentValue} / ${badge.milestoneGoal} ${badge.unit}`;
}

export const BarnabyBadgesModule: React.FC<BarnabyBadgesModuleProps> = ({
  user,
  mistakeCount = 0,
  onNavigate,
  onShowToast,
}) => {
  const [filter, setFilter] = useState<BadgeFilter>('all');
  const [revision, setRevision] = useState(0);
  const [equippedAnimId, setEquippedAnimId] = useState<BarnabyBadgeAnimationId>(() =>
    loadEquippedBarnabyBadgeAnimation()
  );
  const [previewBadgeId, setPreviewBadgeId] = useState<
    Exclude<BarnabyBadgeAnimationId, 'classic_calm'> | null
  >(null);

  useEffect(() => {
    const syncState = () => {
      setRevision((r) => r + 1);
      setEquippedAnimId(loadEquippedBarnabyBadgeAnimation());
    };
    window.addEventListener(ACHIEVEMENTS_SAVED_EVENT, syncState);
    window.addEventListener(BARNABY_BADGE_ANIM_UPDATED_EVENT, syncState);
    window.addEventListener('bandsprint_streak_updated', syncState);
    window.addEventListener('bandsprint_tasks_updated', syncState);
    window.addEventListener('bandsprint_cloud_sync_updated', syncState);
    return () => {
      window.removeEventListener(ACHIEVEMENTS_SAVED_EVENT, syncState);
      window.removeEventListener(BARNABY_BADGE_ANIM_UPDATED_EVENT, syncState);
      window.removeEventListener('bandsprint_streak_updated', syncState);
      window.removeEventListener('bandsprint_tasks_updated', syncState);
      window.removeEventListener('bandsprint_cloud_sync_updated', syncState);
    };
  }, []);

  const badges = useMemo(
    () => evaluateBarnabyAnimationBadges(user, mistakeCount),
    [user, mistakeCount, revision]
  );

  const unlockedCount = useMemo(
    () => badges.filter((b) => b.isUnlocked).length,
    [badges]
  );

  const filteredBadges = useMemo(() => {
    if (filter === 'unlocked') return badges.filter((b) => b.isUnlocked);
    if (filter === 'locked') return badges.filter((b) => !b.isUnlocked);
    return badges;
  }, [badges, filter]);

  const activeStageBadge = useMemo(() => {
    if (previewBadgeId) {
      return badges.find((b) => b.id === previewBadgeId) ?? null;
    }
    if (equippedAnimId !== 'classic_calm') {
      return badges.find((b) => b.id === equippedAnimId) ?? null;
    }
    return null;
  }, [badges, equippedAnimId, previewBadgeId]);

  const handleEquipAnimation = (badge: EvaluatedBarnabyAnimationBadge) => {
    if (!badge.isUnlocked) return;
    soundManager.playBeep(700, 0.06);
    const saved = saveEquippedBarnabyBadgeAnimation(badge.id);
    setEquippedAnimId(saved);
    setPreviewBadgeId(badge.id);
    triggerBarnabyBadgeAnimationPreview(badge.id);
    onShowToast?.(`Barnaby equipped "${badge.animationName}"!`);
  };

  const handleResetClassic = () => {
    soundManager.playBeep(520, 0.04);
    const saved = saveEquippedBarnabyBadgeAnimation('classic_calm');
    setEquippedAnimId(saved);
    setPreviewBadgeId(null);
    onShowToast?.('Barnaby returned to Classic Scholar Calm.');
  };

  const handlePreviewInStage = (badge: EvaluatedBarnabyAnimationBadge) => {
    soundManager.playBeep(580, 0.04);
    setPreviewBadgeId(badge.id);
    if (badge.isUnlocked) {
      triggerBarnabyBadgeAnimationPreview(badge.id);
    }
  };

  const stageCssClass = activeStageBadge ? activeStageBadge.cssClass : 'animate-barnaby-float';

  return (
    <section
      data-testid="barnaby-badges-module"
      className="space-y-6 animate-fade-in"
      aria-label="Barnaby Milestone Badges and Unlockable Animations"
    >
      {/* Live Barnaby Animation Reward Stage */}
      <div className="rounded-2xl bg-[#0F4C45] dark:bg-[#0C2421] border border-[#0B3833] dark:border-[#1F8A70]/40 p-5 sm:p-6 text-white overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-3 max-w-xl">
            <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#F4A62A] font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Barnaby Animation Rewards · {unlockedCount} of {badges.length} Unlocked</span>
            </div>

            <div className="space-y-1">
              <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white">
                {activeStageBadge
                  ? activeStageBadge.animationName
                  : 'Classic Scholar Calm'}
              </h2>
              <p className="text-xs sm:text-sm text-[#EEF3F1]/80 leading-relaxed">
                {activeStageBadge
                  ? activeStageBadge.animationDescription
                  : 'Complete IELTS milestones like your First Mock Exam or Writing Score 7.5+ to unlock custom CSS animations for Barnaby.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {activeStageBadge && !activeStageBadge.isUnlocked && (
                <button
                  type="button"
                  onClick={() => onNavigate(activeStageBadge.ctaRoute)}
                  className="min-h-[38px] px-4 py-2 rounded-xl bg-[#F4A62A] hover:bg-[#D0891F] text-[#0E1F1E] text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <span>Unlock via {activeStageBadge.badgeTitle}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              {activeStageBadge && activeStageBadge.isUnlocked && equippedAnimId !== activeStageBadge.id && (
                <button
                  type="button"
                  onClick={() => handleEquipAnimation(activeStageBadge)}
                  className="min-h-[38px] px-4 py-2 rounded-xl bg-[#F4A62A] hover:bg-[#D0891F] text-[#0E1F1E] text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Equip on Barnaby</span>
                </button>
              )}

              {activeStageBadge && activeStageBadge.isUnlocked && (
                <button
                  type="button"
                  onClick={() => triggerBarnabyBadgeAnimationPreview(activeStageBadge.id)}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-white/12 hover:bg-white/20 border border-white/15 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 text-[#F4A62A]" />
                  <span>Play on Floating Barnaby</span>
                </button>
              )}

              {(equippedAnimId !== 'classic_calm' || previewBadgeId !== null) && (
                <button
                  type="button"
                  onClick={handleResetClassic}
                  className="min-h-[38px] px-3 py-2 rounded-xl text-[#EEF3F1]/80 hover:text-white hover:bg-white/10 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Classic Calm</span>
                </button>
              )}
            </div>
          </div>

          {/* Live Isolated Animation Stage for Barnaby */}
          <div className="relative flex flex-col items-center justify-center shrink-0 self-center md:self-auto">
            <div className="relative w-32 h-32 sm:w-36 sm:h-36 rounded-2xl bg-[#0A3530] dark:bg-[#081917] border border-white/15 flex items-center justify-center overflow-visible">
              {/* Subtle radial glow behind Barnaby */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-2 rounded-full blur-xl opacity-45"
                style={{
                  background: activeStageBadge
                    ? `radial-gradient(circle, ${activeStageBadge.accentHex}, transparent 70%)`
                    : 'radial-gradient(circle, #1F8A70, transparent 70%)',
                }}
              />

              {/* Sparkle stars when previewing/equipping a badge animation */}
              {activeStageBadge && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute inset-0 z-20"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    className="barnaby-rig-sparkle absolute top-2 left-2.5 w-3.5 h-3.5 text-[#F4A62A]"
                  >
                    <path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z" />
                  </svg>
                  <svg
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    style={{ animationDelay: '0.6s' }}
                    className="animate-barnaby-celebratory-sparkle absolute bottom-3 right-2.5 w-3 h-3 text-[#6EE7B7]"
                  >
                    <path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z" />
                  </svg>
                </span>
              )}

              <div
                data-testid="barnaby-badges-stage-anim"
                data-badge-css-class={stageCssClass}
                className={`relative z-10 w-24 h-24 sm:w-28 sm:h-28 flex items-center justify-center ${stageCssClass}`}
              >
                <BarnabyRig
                  expression={activeStageBadge?.previewExpression ?? 'curious'}
                  mode={activeStageBadge?.isUnlocked ? 'celebration' : 'companion'}
                  felineBehavior={activeStageBadge?.previewBehavior ?? 'idle'}
                  animationState={activeStageBadge ? 'celebratory' : 'idle'}
                  moodState={activeStageBadge ? 'proud' : 'neutral'}
                  interactive={false}
                  enableVoiceCues={false}
                  className="w-full h-full"
                  canvasClassName="w-full h-full pointer-events-none select-none"
                  testId="barnaby-badges-preview-rig"
                />
              </div>
            </div>

            <div className="mt-2 text-[10px] font-mono uppercase tracking-wider text-[#EEF3F1]/75 text-center">
              {activeStageBadge
                ? activeStageBadge.isUnlocked
                  ? equippedAnimId === activeStageBadge.id
                    ? 'Equipped Live'
                    : 'Unlocked Preview'
                  : 'Locked Motion Preview'
                : 'Default Motion'}
            </div>
          </div>
        </div>
      </div>

      {/* Filter Bar & Progress Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
            Milestone Badges &amp; Animation Unlocks
          </h3>
          <p className="text-xs text-[#566664] dark:text-slate-400">
            Every verified milestone permanently unlocks its signature CSS animation for Barnaby.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Filter milestone badges"
          className="inline-flex items-center p-1 rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 self-start sm:self-auto"
        >
          {(
            [
              { id: 'all', label: `All (${badges.length})` },
              { id: 'unlocked', label: `Unlocked (${unlockedCount})` },
              { id: 'locked', label: `Locked (${badges.length - unlockedCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                filter === tab.id
                  ? 'bg-white dark:bg-[#11201E] text-[#0F4C45] dark:text-[#6EE7B7] shadow-xs'
                  : 'text-[#566664] dark:text-slate-400 hover:text-[#0E1F1E] dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Badges Grid */}
      {filteredBadges.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/30 p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-[#0E1F1E] dark:text-white">
            {filter === 'unlocked'
              ? 'No animation badges unlocked yet.'
              : 'Every single Barnaby animation badge is unlocked!'}
          </p>
          <p className="text-xs text-[#566664] dark:text-slate-400">
            {filter === 'unlocked'
              ? 'Complete your First Mock Exam or score Band 7.5+ in Writing to unlock your first reward.'
              : 'Equip any animation above to customize Barnaby on your dashboard.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredBadges.map((badge) => {
            const Icon = BADGE_ICON_MAP[badge.milestoneId] || Award;
            const tierCfg = TIER_CONFIGS[badge.tier];
            const isEquipped = equippedAnimId === badge.id;
            const isPreviewing = activeStageBadge?.id === badge.id;

            return (
              <article
                key={badge.id}
                data-testid={`barnaby-badge-card-${badge.milestoneId}`}
                data-badge-unlocked={badge.isUnlocked ? 'true' : 'false'}
                className={`relative rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-4 transition ${
                  isEquipped
                    ? 'bg-[#0F4C45]/[0.05] dark:bg-[#1F8A70]/15 border-[#0F4C45] dark:border-[#6EE7B7] shadow-sm'
                    : isPreviewing
                    ? 'bg-white dark:bg-[#11201E] border-[#F4A62A] dark:border-[#F4A62A]/80 shadow-sm'
                    : badge.isUnlocked
                    ? 'bg-white dark:bg-[#11201E] border-[#D3DDDA] dark:border-[#1F8A70]/35 hover:border-[#0F4C45]/50'
                    : 'bg-[#F7F9F8] dark:bg-[#0D1A19] border-[#D3DDDA]/80 dark:border-[#1F8A70]/20'
                }`}
              >
                <div className="space-y-3.5">
                  {/* Top Row: Metallic Emblem + Title + Tier */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={`relative w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 ${
                          badge.isUnlocked
                            ? `${tierCfg.badgeBg} ${tierCfg.border}`
                            : 'bg-[#E9EFECE0] dark:bg-[#132321] border-[#D3DDDA] dark:border-[#1F8A70]/25 text-[#566664] dark:text-slate-500'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                        {!badge.isUnlocked && (
                          <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-md bg-white dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 flex items-center justify-center text-[#566664] dark:text-slate-400">
                            <Lock className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-display text-sm font-bold text-[#0E1F1E] dark:text-white leading-tight">
                            {badge.badgeTitle}
                          </h4>
                          <span
                            className={`text-[10px] font-mono font-bold uppercase tracking-wider ${
                              badge.isUnlocked
                                ? tierCfg.accentText
                                : 'text-[#566664] dark:text-slate-400'
                            }`}
                          >
                            {tierCfg.label}
                          </span>
                        </div>
                        <p className="text-xs text-[#566664] dark:text-slate-400 mt-0.5 leading-snug">
                          {badge.milestoneSubtitle}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-mono text-[11px] font-bold text-[#9A630B] dark:text-[#F4A62A] tabular-nums">
                        +{badge.xpReward} XP
                      </span>
                    </div>
                  </div>

                  {/* Unlocked Animation Reward Strip */}
                  <div className="rounded-xl bg-[#EEF3F1]/80 dark:bg-[#0B1514]/80 border border-[#D3DDDA]/70 dark:border-[#1F8A70]/20 px-3 py-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[#0F4C45] dark:text-[#6EE7B7] inline-flex items-center gap-1.5">
                        <Sparkles className="w-3 h-3 text-[#F4A62A]" />
                        <span>Unlocks: {badge.animationName}</span>
                      </span>
                      {isEquipped && (
                        <span className="font-mono text-[10px] font-bold uppercase text-[#0F4C45] dark:text-[#6EE7B7]">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#566664] dark:text-slate-400 leading-relaxed">
                      {badge.animationDescription}
                    </p>
                  </div>

                  {/* Real Milestone Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                      <span className="text-[#566664] dark:text-slate-400">
                        {badge.isUnlocked ? 'Milestone Completed' : formatMilestoneProgress(badge)}
                      </span>
                      <span
                        className={`font-bold ${
                          badge.isUnlocked
                            ? 'text-[#0F4C45] dark:text-[#6EE7B7]'
                            : 'text-[#0E1F1E] dark:text-slate-300'
                        }`}
                      >
                        {badge.progressPercent}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[#E2EAE7] dark:bg-[#0B1514] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          badge.isUnlocked
                            ? 'bg-[#0F4C45] dark:bg-[#10B981]'
                            : 'bg-[#F4A62A]'
                        }`}
                        style={{ width: `${badge.progressPercent}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Action Row */}
                <div className="pt-2 border-t border-[#E6EEEC] dark:border-[#1F8A70]/20 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handlePreviewInStage(badge)}
                    className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold text-[#0F4C45] dark:text-[#6EE7B7] hover:bg-[#0F4C45]/10 dark:hover:bg-[#1F8A70]/20 inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{badge.isUnlocked ? 'Test Live' : 'Preview Motion'}</span>
                  </button>

                  {badge.isUnlocked ? (
                    isEquipped ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0F4C45] dark:text-[#6EE7B7]">
                        <Check className="w-3.5 h-3.5" />
                        <span>Equipped</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleEquipAnimation(badge)}
                        className="min-h-[34px] px-3.5 py-1.5 rounded-lg bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#F4A62A]" />
                        <span>Equip Animation</span>
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={() => onNavigate(badge.ctaRoute)}
                      className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#EEF3F1] dark:bg-[#152826] hover:bg-[#E2ECE8] dark:hover:bg-[#1B3532] text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <span>{badge.ctaLabel}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#F4A62A]" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
