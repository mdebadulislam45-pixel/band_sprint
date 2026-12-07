export type BarnabyMode =
  | 'ambient'
  | 'companion'
  | 'tutor'
  | 'focus'
  | 'celebration';

export type BarnabyMoodState =
  | 'neutral'
  | 'focused'
  | 'bored'
  | 'proud'
  | 'celebratory'
  | 'curious'
  | 'sleepy'
  | 'encouraging';

export type BarnabyFelineBehavior =
  | 'idle'
  | 'patrol'
  | 'walking'
  | 'paw-licking'
  | 'grooming'
  | 'energetic'
  | 'proud'
  | 'encouraging'
  | 'bored'
  | 'hovering'
  | 'thinking'
  | 'speaking'
  | 'sleeping';

export type BarnabyAnimationState =
  | 'idle'
  | 'walking'
  | 'paw-licking'
  | 'grooming'
  | 'energetic'
  | 'proud'
  | 'encouraging'
  | 'hovering'
  | 'focused'
  | 'thinking'
  | 'bored'
  | 'celebratory'
  | 'patrol'
  | 'speaking'
  | 'sleeping'
  | 'affectionate';

export type BarnabyVisibilitySetting =
  | 'ambient_and_tutor'
  | 'minimal_badge'
  | 'hidden_focus_only';

export type BarnabyCanonicalPose =
  | 'greeting'
  | 'analyzing'
  | 'encouraging'
  | 'studying'
  | 'celebrating';

export type BarnabyAuraTone = 'emerald' | 'gold' | 'lavender';

export type BarnabyExpression =
  | 'neutral'
  | 'happy'
  | 'curious'
  | 'thinking'
  | 'analytical'
  | 'focused'
  | 'encouraging'
  | 'proud'
  | 'excited'
  | 'celebrating'
  | 'confused'
  | 'surprised'
  | 'sleepy'
  | 'relaxed'
  | 'empathetic'
  | 'determined'
  | 'playful'
  | 'shy'
  | 'listening'
  | 'welcoming';

export interface BarnabyExpressionConfig {
  expression: BarnabyExpression;
  pose: BarnabyCanonicalPose;
  spritePath: string;
  statusLabel: string;
  auraTone: BarnabyAuraTone;
  auraHex: string;
  ringClasses: string;
  pillClasses: string;
  hoverDurationSec: number;
}

export type BarnabyEmoteId =
  | 'celebrating'
  | 'proud'
  | 'thinking'
  | 'encouraging'
  | 'surprised';

export interface BarnabyEmoteEventDetail {
  emote: BarnabyEmoteId;
  message?: string;
  lab?: string;
  durationMs?: number;
  intensity?: 'subtle' | 'normal' | 'high';
}

export const BARNABY_CORE_TAGLINE = 'Calm, evidence-based IELTS guidance tailored to your target band.';
