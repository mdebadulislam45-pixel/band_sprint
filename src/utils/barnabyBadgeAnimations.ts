/**
 * BandSprint — Barnaby Milestone Badge CSS Animations Reward Registry
 * Links real IELTS milestones (e.g., First Mock Exam, Writing Score 7.5+, 7-Day Streak)
 * directly to unlockable, equippable CSS animations for Barnaby.
 */

import type { UserProfile } from '../types';
import type { BarnabyExpression, BarnabyFelineBehavior } from '../types/barnaby';
import {
  evaluateAchievements,
  loadAchievementsState,
  type AchievementTier,
} from '../services/achievementService';

export type BarnabyBadgeAnimationId =
  | 'classic_calm'
  | 'victory_flip'
  | 'quill_glide'
  | 'starfire_dance'
  | 'acoustic_groove'
  | 'orator_hover'
  | 'grand_spin';

export type BarnabyBadgeCssClass =
  | ''
  | 'animate-barnaby-badge-victory-flip'
  | 'animate-barnaby-badge-quill-glide'
  | 'animate-barnaby-badge-starfire'
  | 'animate-barnaby-badge-acoustic-groove'
  | 'animate-barnaby-badge-orator-hover'
  | 'animate-barnaby-badge-grand-spin';

export interface BarnabyAnimationBadgeSpec {
  id: Exclude<BarnabyBadgeAnimationId, 'classic_calm'>;
  milestoneId: string;
  badgeTitle: string;
  milestoneSubtitle: string;
  animationName: string;
  animationDescription: string;
  cssClass: Exclude<BarnabyBadgeCssClass, ''>;
  tier: AchievementTier;
  accentHex: string;
  sparkleTone: 'gold' | 'emerald' | 'diamond';
  previewExpression: BarnabyExpression;
  previewBehavior: BarnabyFelineBehavior;
  ctaLabel: string;
  ctaRoute: string;
  xpReward: number;
}

export interface EvaluatedBarnabyAnimationBadge extends BarnabyAnimationBadgeSpec {
  isUnlocked: boolean;
  hasEvidence: boolean;
  previouslyRecorded: boolean;
  unlockedAt?: number;
  currentValue: number;
  milestoneGoal: number;
  progressPercent: number;
  unit: string;
  howToEarn: string;
}

export const BARNABY_BADGE_ANIM_STORAGE_KEY = 'bandsprint_barnaby_badge_anim_v1';
export const BARNABY_BADGE_ANIM_UPDATED_EVENT = 'bandsprint_barnaby_badge_anim_updated';
export const BARNABY_BADGE_ANIM_PREVIEW_EVENT = 'bandsprint_barnaby_badge_anim_preview';

export const BARNABY_ANIMATION_BADGES: readonly BarnabyAnimationBadgeSpec[] = [
  {
    id: 'victory_flip',
    milestoneId: 'mock_graduate',
    badgeTitle: 'First Mock Exam',
    milestoneSubtitle: 'Complete 1 Full 4-Skill Mock Test',
    animationName: 'Victory Barrel Bounce',
    animationDescription:
      'Barnaby celebrates with a springy mid-air tilt hop and golden victory aura.',
    cssClass: 'animate-barnaby-badge-victory-flip',
    tier: 'bronze',
    accentHex: '#D97706',
    sparkleTone: 'gold',
    previewExpression: 'celebrating',
    previewBehavior: 'energetic',
    ctaLabel: 'Take Mock Exam',
    ctaRoute: '/practice/mock-tests',
    xpReward: 300,
  },
  {
    id: 'quill_glide',
    milestoneId: 'writing_band_75',
    badgeTitle: 'Writing Score 7.5+',
    milestoneSubtitle: 'Reach Band 7.5+ in Writing Lab or Mock',
    animationName: 'Quill Maestro Glide',
    animationDescription:
      'A poised figure-eight scholarly glide inspired by Band 8 essay flow and cohesion.',
    cssClass: 'animate-barnaby-badge-quill-glide',
    tier: 'gold',
    accentHex: '#0F766E',
    sparkleTone: 'emerald',
    previewExpression: 'proud',
    previewBehavior: 'proud',
    ctaLabel: 'Open Writing Lab',
    ctaRoute: '/practice/writing',
    xpReward: 700,
  },
  {
    id: 'starfire_dance',
    milestoneId: 'streak_7',
    badgeTitle: '7-Day Study Streak',
    milestoneSubtitle: 'Study 7 Consecutive Days in BandSprint',
    animationName: 'Starfire Sparkle Dance',
    animationDescription:
      'Joyful double-bounce celebration paired with orbiting golden stardust.',
    cssClass: 'animate-barnaby-badge-starfire',
    tier: 'gold',
    accentHex: '#F59E0B',
    sparkleTone: 'gold',
    previewExpression: 'celebrating',
    previewBehavior: 'energetic',
    ctaLabel: 'Open Daily Sprint',
    ctaRoute: '/learn/daily-sprint',
    xpReward: 600,
  },
  {
    id: 'acoustic_groove',
    milestoneId: 'listening_ace',
    badgeTitle: 'Band 8.0+ Listening',
    milestoneSubtitle: 'Score Band 8.0+ in IELTS Listening',
    animationName: 'Acoustic Pulse Groove',
    animationDescription:
      'Rhythmic left-right ear sway synced to a crisp emerald acoustic shimmer.',
    cssClass: 'animate-barnaby-badge-acoustic-groove',
    tier: 'silver',
    accentHex: '#10B981',
    sparkleTone: 'emerald',
    previewExpression: 'encouraging',
    previewBehavior: 'encouraging',
    ctaLabel: 'Practice Listening',
    ctaRoute: '/practice/listening',
    xpReward: 400,
  },
  {
    id: 'orator_hover',
    milestoneId: 'speaking_maestro',
    badgeTitle: 'Band 8.0+ Speaking',
    milestoneSubtitle: 'Score Band 8.0+ in Speaking Simulation',
    animationName: 'Orator Levitation',
    animationDescription:
      'Confident hovering poise with smooth elevation sway for elite speakers.',
    cssClass: 'animate-barnaby-badge-orator-hover',
    tier: 'gold',
    accentHex: '#B45309',
    sparkleTone: 'gold',
    previewExpression: 'proud',
    previewBehavior: 'proud',
    ctaLabel: 'Open Speaking Lab',
    ctaRoute: '/practice/speaking',
    xpReward: 800,
  },
  {
    id: 'grand_spin',
    milestoneId: 'sprint_elite',
    badgeTitle: 'Overall Band 8.0+',
    milestoneSubtitle: 'Earn Composite Band 8.0+ on a Full Mock',
    animationName: 'Grand Scholar Lift',
    animationDescription:
      'Triumphant high-altitude crest lift wrapped in diamond-gold radiance.',
    cssClass: 'animate-barnaby-badge-grand-spin',
    tier: 'platinum',
    accentHex: '#0F4C45',
    sparkleTone: 'diamond',
    previewExpression: 'celebrating',
    previewBehavior: 'proud',
    ctaLabel: 'View Mock Tests',
    ctaRoute: '/practice/mock-tests',
    xpReward: 1000,
  },
];

export function getBarnabyBadgeSpecById(
  id: BarnabyBadgeAnimationId
): BarnabyAnimationBadgeSpec | null {
  if (id === 'classic_calm') return null;
  return BARNABY_ANIMATION_BADGES.find((item) => item.id === id) ?? null;
}

export function isBarnabyBadgeAnimationUnlocked(
  animId: BarnabyBadgeAnimationId,
  unlockedMap: Record<string, number> = loadAchievementsState().unlockedAtById
): boolean {
  if (animId === 'classic_calm') return true;
  const spec = getBarnabyBadgeSpecById(animId);
  if (!spec) return false;
  return Boolean(unlockedMap[spec.milestoneId]);
}

export function evaluateBarnabyAnimationBadges(
  user?: UserProfile | null,
  mistakeCount = 0
): EvaluatedBarnabyAnimationBadge[] {
  const evaluatedAchievements = evaluateAchievements(user, mistakeCount);
  const byId = new Map(evaluatedAchievements.map((b) => [b.id, b]));

  return BARNABY_ANIMATION_BADGES.map((spec) => {
    const ach = byId.get(spec.milestoneId);
    // Evidence-gated, same as the full badge list: a stored unlock with
    // no current evidence does not count here either.
    const isUnlocked = Boolean(ach?.isUnlocked);
    const currentValue = ach?.currentValue ?? 0;
    const milestoneGoal = ach?.milestoneGoal ?? 1;
    const progressPercent = isUnlocked
      ? 100
      : ach?.progressPercent ??
        Math.min(100, Math.max(0, Math.round((currentValue / Math.max(1, milestoneGoal)) * 100)));

    return {
      ...spec,
      isUnlocked,
      hasEvidence: Boolean(ach?.hasEvidence),
      previouslyRecorded: Boolean(ach?.previouslyRecorded),
      unlockedAt: ach?.unlockedAt,
      currentValue,
      milestoneGoal,
      progressPercent,
      unit: ach?.unit ?? 'goal',
      howToEarn: ach?.howToEarn ?? spec.milestoneSubtitle,
    };
  });
}

export function loadEquippedBarnabyBadgeAnimation(
  unlockedMap: Record<string, number> = loadAchievementsState().unlockedAtById
): BarnabyBadgeAnimationId {
  if (typeof localStorage === 'undefined') return 'classic_calm';
  try {
    const raw = localStorage.getItem(BARNABY_BADGE_ANIM_STORAGE_KEY) as
      | BarnabyBadgeAnimationId
      | null;
    if (
      raw &&
      (raw === 'classic_calm' ||
        (BARNABY_ANIMATION_BADGES.some((b) => b.id === raw) &&
          isBarnabyBadgeAnimationUnlocked(raw, unlockedMap)))
    ) {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'classic_calm';
}

export function saveEquippedBarnabyBadgeAnimation(
  animId: BarnabyBadgeAnimationId,
  unlockedMap: Record<string, number> = loadAchievementsState().unlockedAtById
): BarnabyBadgeAnimationId {
  const safeId: BarnabyBadgeAnimationId = isBarnabyBadgeAnimationUnlocked(animId, unlockedMap)
    ? animId
    : 'classic_calm';

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(BARNABY_BADGE_ANIM_STORAGE_KEY, safeId);
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(BARNABY_BADGE_ANIM_UPDATED_EVENT, { detail: safeId })
    );
  }
  return safeId;
}

export function triggerBarnabyBadgeAnimationPreview(
  animId: Exclude<BarnabyBadgeAnimationId, 'classic_calm'>
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(BARNABY_BADGE_ANIM_PREVIEW_EVENT, { detail: { animId } })
  );
}
