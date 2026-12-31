import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BarnabyAnimationState,
  BarnabyCanonicalPose,
  BarnabyEmoteId,
  BarnabyExpression,
  BarnabyFelineBehavior,
  BarnabyMode,
  BarnabyMoodState,
} from '../types/barnaby';
import { getBarnabyExpressionConfig } from '../utils/barnabyStateEngine';
import {
  BarnabyFiveViseme,
  BarnabyLipSyncState,
  BarnabyMouthShapeIndex,
  useBarnabyLipSync,
} from '../hooks/useBarnabyLipSync';
import {
  BARNABY_FLAIR_UPDATED_EVENT,
  BarnabyFlairId,
  loadSelectedBarnabyFlair,
} from '../utils/barnabyFlair';
import {
  BARNABY_PERFORMANCE_FLAIR_EVENT,
  loadActiveBarnabyPerformanceFlair,
  type BarnabyPerformanceFlairState,
} from '../utils/barnabyPerformanceFlair';
import type { BarnabyGazeRefValue } from './Barnaby3DCanvas';
import { BARNABY_AUDIO_RMS_EVENT } from '../utils/barnabyAudioEvents';
import {
  getLoadedBarnabyPoseSrc,
  loadBarnabyPoseImage,
  preloadBarnabyPoseImages,
} from './barnabyPoseImages';

export type BarnabySpritePose = BarnabyCanonicalPose | 'floating';
export type BarnabyLocomotion = 'walk' | 'stand' | 'hover';
export type BarnabyLipSyncViseme = BarnabyFiveViseme;
export type BarnabySevenActivity =
  | 'idle'
  | 'walking'
  | 'energetic'
  | 'proud'
  | 'encouraging'
  | 'paw-licking'
  | 'bored'
  | 'sleeping'
  | 'thinking'
  | 'speaking';

export type {
  BarnabyAnimationState,
  BarnabyMoodState,
  BarnabyFelineBehavior,
  BarnabyMouthShapeIndex,
};

type BarnabyPoseKey =
  | 'stand'
  | 'idle'
  | 'think'
  | 'proud'
  | 'encourage'
  | 'hover'
  | 'walk'
  | 'sleep';

// Poses are 512px WebP (alpha preserved) base64 data URIs, split
// per pose in ./barnabyPoses and loaded on demand (see
// ./barnabyPoseImages): the Barnaby chunk no longer carries all
// eight poses (~385 KB) up front. The 1024px PNGs in public/ stay
// as the no-WebP / chunk-load-failure fallback.
const TRANSPARENT_PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const BARNABY_POSE_FALLBACK_SRC: Record<BarnabyPoseKey, string> = {
  stand: '/assets/barnaby-3d/stand.png',
  idle: '/assets/barnaby-3d/idle.png',
  think: '/assets/barnaby-3d/think.png',
  proud: '/assets/barnaby-3d/proud.png',
  encourage: '/assets/barnaby-3d/encourage.png',
  hover: '/assets/barnaby-3d/hover.png',
  walk: '/assets/barnaby-3d/walk.png',
  sleep: '/assets/barnaby-3d/sleep.png',
};

// Only the two poses Barnaby starts in are preloaded. Every other
// pose loads on demand the first time it becomes active (and is then
// held by the browser/SW runtime cache).
const BARNABY_PRELOAD_POSES: readonly BarnabyPoseKey[] = ['stand', 'idle'];

let didPreloadBarnabyPoses = false;
function preloadBarnabyPosesOnce(): void {
  if (didPreloadBarnabyPoses || typeof window === 'undefined') return;
  didPreloadBarnabyPoses = true;
  preloadBarnabyPoseImages(BARNABY_PRELOAD_POSES);
}

interface PoseEyeAnchor {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

interface PosePartLayerSpec {
  clipPath: string;
  origin: string;
}

interface PoseAnatomySpec {
  eyes: readonly PoseEyeAnchor[];
  eyelidColor: string;
  lashColor: string;
  mouth: { x: number; y: number; w: number; h: number };
  glassesBox: { top: number; left: number; width: number; height: number };
  earL: PosePartLayerSpec | null;
  earR: PosePartLayerSpec | null;
  tail: PosePartLayerSpec | null;
  bodyClipPath: string | null;
}

const POSE_ANATOMY_SPEC: Record<BarnabyPoseKey, PoseAnatomySpec> = {
  stand: {
    eyes: [
      { cx: 33.4, cy: 26.8, rx: 4.2, ry: 3.2 },
      { cx: 45.4, cy: 26.6, rx: 4.2, ry: 3.2 },
    ],
    eyelidColor: '#90D2C4',
    lashColor: '#3C2D59',
    mouth: { x: 38.4, y: 34.4, w: 7.4, h: 4.4 },
    glassesBox: { top: 20.5, left: 26.2, width: 25.5, height: 11.8 },
    earL: { clipPath: 'polygon(18% 1%, 34.2% 1%, 34.2% 15.8%, 21.5% 17.5%)', origin: '29% 14%' },
    earR: { clipPath: 'polygon(47.4% 1%, 63.5% 1%, 63.5% 16.5%, 47.4% 15.8%)', origin: '53% 14%' },
    tail: {
      clipPath: 'polygon(53% 20%, 94% 20%, 94% 84%, 53% 84%, 53% 65%, 60.5% 45%, 60.5% 20%)',
      origin: '55% 68%',
    },
    bodyClipPath:
      'polygon(0% 15.5%, 32.5% 13.5%, 33% 0%, 48.5% 0%, 48.5% 13.5%, 63% 15.5%, 63% 38%, 55.8% 42%, 55.8% 66%, 56% 84%, 100% 84%, 100% 100%, 0% 100%)',
  },
  idle: {
    eyes: [
      { cx: 28.0, cy: 28.5, rx: 4.1, ry: 2.2 },
      { cx: 40.0, cy: 28.0, rx: 4.1, ry: 2.2 },
    ],
    eyelidColor: '#8CCDC0',
    lashColor: '#3C2D59',
    mouth: { x: 34.4, y: 35.0, w: 7.4, h: 4.4 },
    glassesBox: { top: 21.8, left: 20.8, width: 25.0, height: 11.4 },
    earL: { clipPath: 'polygon(14% 1%, 28.8% 1%, 28.8% 15.8%, 16% 17.5%)', origin: '24% 14%' },
    earR: { clipPath: 'polygon(41.8% 1%, 57.5% 1%, 57.5% 16.5%, 41.8% 15.8%)', origin: '48% 14%' },
    tail: {
      clipPath: 'polygon(48% 20%, 88% 20%, 88% 83%, 48% 83%, 48% 64%, 55.5% 44%, 55.5% 20%)',
      origin: '50% 68%',
    },
    bodyClipPath:
      'polygon(0% 15.5%, 27.8% 13.5%, 28% 0%, 42.5% 0%, 42.5% 13.5%, 56.8% 15.5%, 56.8% 38%, 51.5% 43%, 51.5% 65%, 50.5% 83%, 100% 83%, 100% 100%, 0% 100%)',
  },
  think: {
    eyes: [
      { cx: 32.5, cy: 26.8, rx: 4.2, ry: 3.2 },
      { cx: 43.9, cy: 26.6, rx: 4.2, ry: 3.2 },
    ],
    eyelidColor: '#91D2C4',
    lashColor: '#3C2D59',
    mouth: { x: 37.6, y: 34.0, w: 7.0, h: 4.2 },
    glassesBox: { top: 21.0, left: 25.4, width: 24.5, height: 11.5 },
    earL: { clipPath: 'polygon(18% 1%, 34.2% 1%, 34.2% 15.5%, 21% 17.5%)', origin: '28% 14%' },
    earR: { clipPath: 'polygon(46.2% 1%, 62.5% 1%, 62.5% 16.5%, 46.2% 15.8%)', origin: '52% 14%' },
    tail: {
      clipPath: 'polygon(53% 20%, 92% 20%, 92% 83%, 53% 83%, 53% 65%, 60% 45%, 60% 20%)',
      origin: '55% 68%',
    },
    bodyClipPath:
      'polygon(0% 15.5%, 33% 13%, 33% 0%, 47% 0%, 47% 13%, 62% 15.5%, 62% 38%, 55.8% 43%, 55.8% 65%, 55.5% 83%, 100% 83%, 100% 100%, 0% 100%)',
  },
  proud: {
    eyes: [
      { cx: 36.6, cy: 27.0, rx: 4.2, ry: 3.2 },
      { cx: 47.7, cy: 26.6, rx: 4.2, ry: 3.2 },
    ],
    eyelidColor: '#92D3C5',
    lashColor: '#3C2D59',
    mouth: { x: 42.1, y: 34.0, w: 8.6, h: 5.0 },
    glassesBox: { top: 20.5, left: 29.6, width: 24.6, height: 11.5 },
    earL: { clipPath: 'polygon(25% 1%, 38.5% 1%, 38.5% 15.5%, 26% 17%)', origin: '32% 14%' },
    earR: { clipPath: 'polygon(51.2% 1%, 66.5% 1%, 66.5% 16.5%, 51.2% 15.8%)', origin: '57% 14%' },
    tail: {
      clipPath: 'polygon(57% 20%, 95% 20%, 95% 84%, 57% 84%, 57% 65%, 65% 45%, 65% 20%)',
      origin: '59% 68%',
    },
    bodyClipPath:
      'polygon(0% 15%, 25% 15%, 37.5% 12.5%, 37.5% 0%, 52% 0%, 52% 12.5%, 66% 15%, 66% 38%, 65.8% 58%, 59.5% 65%, 59.5% 83%, 100% 83%, 100% 100%, 0% 100%)',
  },
  encourage: {
    eyes: [
      { cx: 33.4, cy: 26.8, rx: 4.1, ry: 3.2 },
      { cx: 45.2, cy: 26.8, rx: 4.2, ry: 3.2 },
    ],
    eyelidColor: '#90D2C4',
    lashColor: '#3C2D59',
    mouth: { x: 39.6, y: 34.9, w: 8.6, h: 5.0 },
    glassesBox: { top: 21.0, left: 26.8, width: 25.0, height: 11.6 },
    earL: { clipPath: 'polygon(20% 1%, 34.2% 1%, 34.2% 15.8%, 21% 17.5%)', origin: '29% 14%' },
    earR: { clipPath: 'polygon(47.4% 1%, 63% 1%, 63% 16.5%, 47.4% 15.8%)', origin: '53% 14%' },
    tail: {
      clipPath:
        'polygon(64% 20%, 95% 20%, 95% 84%, 55% 84%, 55% 58%, 68.5% 52%, 69.5% 38%, 64% 33%)',
      origin: '56% 68%',
    },
    bodyClipPath:
      'polygon(0% 15.5%, 33% 13.5%, 33% 0%, 48.5% 0%, 48.5% 13.5%, 63% 15.5%, 63% 36%, 68.5% 42%, 68.5% 54%, 56% 58%, 56% 83%, 100% 83%, 100% 100%, 0% 100%)',
  },
  hover: {
    eyes: [
      { cx: 29.1, cy: 28.0, rx: 4.4, ry: 3.3 },
      { cx: 42.1, cy: 27.9, rx: 4.4, ry: 3.3 },
    ],
    eyelidColor: '#90D3C4',
    lashColor: '#3C2D59',
    mouth: { x: 36.0, y: 36.8, w: 7.6, h: 4.6 },
    glassesBox: { top: 22.0, left: 22.0, width: 26.0, height: 12.2 },
    earL: { clipPath: 'polygon(14% 1%, 31.8% 1%, 31.8% 15.8%, 16% 17.5%)', origin: '26% 14%' },
    earR: { clipPath: 'polygon(43.8% 1%, 61% 1%, 61% 16.5%, 43.8% 15.8%)', origin: '50% 14%' },
    tail: {
      clipPath: 'polygon(51.5% 20%, 96% 20%, 96% 85%, 51% 85%, 51% 65%, 59.5% 45%, 59.5% 20%)',
      origin: '54% 68%',
    },
    bodyClipPath:
      'polygon(0% 15.5%, 31% 13%, 31% 0%, 44.8% 0%, 44.8% 13%, 60% 15.5%, 60% 38%, 59.5% 59%, 52% 65%, 52% 85%, 100% 85%, 100% 100%, 0% 100%)',
  },
  walk: {
    eyes: [
      { cx: 7.3, cy: 40.3, rx: 1.7, ry: 2.6 },
      { cx: 14.3, cy: 40.0, rx: 3.0, ry: 2.7 },
    ],
    eyelidColor: '#8BCAC1',
    lashColor: '#3C2D59',
    mouth: { x: 10.6, y: 46.8, w: 5.6, h: 3.2 },
    glassesBox: { top: 35.5, left: 4.5, width: 15.0, height: 9.8 },
    earL: { clipPath: 'polygon(21% 4%, 39.5% 4%, 39.5% 21.5%, 22% 21.5%)', origin: '30% 20%' },
    earR: null,
    tail: { clipPath: 'polygon(59% 5%, 97% 5%, 97% 67%, 59% 67%)', origin: '61% 56%' },
    bodyClipPath:
      'polygon(0% 18%, 23% 18%, 23% 4%, 38.5% 4%, 38.5% 20%, 60.8% 20%, 60.8% 66%, 100% 66%, 100% 100%, 0% 100%)',
  },
  sleep: {
    eyes: [],
    eyelidColor: '#8ECDC1',
    lashColor: '#3C2D59',
    mouth: { x: 34.5, y: 59.5, w: 7.2, h: 4.2 },
    glassesBox: { top: 44.0, left: 18.0, width: 32.0, height: 15.0 },
    earL: null,
    earR: null,
    tail: null,
    bodyClipPath: null,
  },
};

const BarnabyLayeredPose: React.FC<{
  pose: BarnabyPoseKey;
  src: string;
  isSleepingState: boolean;
  isHappyTail: boolean;
  isHoverPose: boolean;
  isHiddenForFadeIn: boolean;
  filterClass: string;
  blinkOverlay?: React.ReactNode;
  onImageError: () => void;
}> = ({
  pose,
  src,
  isSleepingState,
  isHappyTail,
  isHoverPose,
  isHiddenForFadeIn,
  filterClass,
  blinkOverlay,
  onImageError,
}) => {
  const spec = POSE_ANATOMY_SPEC[pose];

  const breatheClass = isSleepingState
    ? 'barnaby-rig-sleep-breathe'
    : isHoverPose
    ? 'barnaby-rig-hover-float'
    : 'barnaby-rig-idle-breathe';

  const tailClass = isHappyTail ? 'barnaby-rig-cat-tail-happy' : 'barnaby-rig-cat-tail';

  if (isSleepingState || pose === 'sleep' || !spec.bodyClipPath) {
    return (
      <div
        className={`relative w-full h-full flex items-center justify-center transition-opacity duration-300 ease-out barnaby-silhouette-contrast ${breatheClass} ${
          isHiddenForFadeIn ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <img
          key={`in-${pose}`}
          src={src}
          alt=""
          aria-hidden="true"
          data-barnaby-decorative-layer="true"
          referrerPolicy="no-referrer"
          decoding="sync"
          draggable={false}
          onError={onImageError}
          className={`w-full h-full object-contain pointer-events-none select-none transition-[filter] duration-300 ease-out ${filterClass}`}
        />
      </div>
    );
  }

  return (
    <div
      className={`relative w-full h-full flex items-center justify-center transition-opacity duration-300 ease-out barnaby-silhouette-contrast ${breatheClass} ${
        isHiddenForFadeIn ? 'opacity-0' : 'opacity-100'
      }`}
    >
      {/* Tail layer rendered behind torso seam with continuous gentle sway */}
      {spec.tail && (
        <img
          src={src}
          alt=""
          aria-hidden="true"
          data-barnaby-decorative-layer="true"
          referrerPolicy="no-referrer"
          decoding="sync"
          draggable={false}
          className={`absolute inset-0 w-full h-full object-contain pointer-events-none select-none z-[1] ${tailClass} ${filterClass}`}
          style={{
            clipPath: spec.tail.clipPath,
            transformOrigin: spec.tail.origin,
          }}
        />
      )}

      {/* Left ear subtle organic motion layer */}
      {spec.earL && (
        <img
          src={src}
          alt=""
          aria-hidden="true"
          data-barnaby-decorative-layer="true"
          referrerPolicy="no-referrer"
          decoding="sync"
          draggable={false}
          className={`absolute inset-0 w-full h-full object-contain pointer-events-none select-none z-[2] barnaby-rig-ear-left ${filterClass}`}
          style={{
            clipPath: spec.earL.clipPath,
            transformOrigin: spec.earL.origin,
          }}
        />
      )}

      {/* Right ear subtle organic motion layer */}
      {spec.earR && (
        <img
          src={src}
          alt=""
          aria-hidden="true"
          data-barnaby-decorative-layer="true"
          referrerPolicy="no-referrer"
          decoding="sync"
          draggable={false}
          className={`absolute inset-0 w-full h-full object-contain pointer-events-none select-none z-[2] barnaby-rig-ear-right ${filterClass}`}
          style={{
            clipPath: spec.earR.clipPath,
            transformOrigin: spec.earR.origin,
          }}
        />
      )}

      {/* Main head/torso layer covering ear & tail root hinges cleanly */}
      <img
        key={`in-${pose}`}
        src={src}
        alt=""
        aria-hidden="true"
        data-barnaby-decorative-layer="true"
        referrerPolicy="no-referrer"
        decoding="sync"
        draggable={false}
        onError={onImageError}
        className={`relative z-[5] w-full h-full object-contain pointer-events-none select-none transition-[filter] duration-300 ease-out ${filterClass}`}
        style={{ clipPath: spec.bodyClipPath }}
      />

      {/* Eyelid blink overlay stays locked 1:1 to head motion inside the pose stage */}
      {blinkOverlay}
    </div>
  );
};

/**
 * Matching Mint-and-Lavender Celestial Scholar Cat fallback vector portrait
 * (round gold glasses, lavender tuft, emerald gold-trimmed collar).
 * Rendered only if image assets fail to load.
 */
const BarnabyCatFallbackSvg: React.FC<{ isSleeping: boolean }> = ({ isSleeping }) => (
  <svg
    viewBox="0 0 64 64"
    className="w-full h-full select-none pointer-events-none"
    aria-hidden="true"
  >
    <defs>
      <radialGradient id="barnabyMintBg" cx="50%" cy="35%" r="72%">
        <stop offset="0%" stopColor="#E6FAF4" />
        <stop offset="100%" stopColor="#A7E3D4" />
      </radialGradient>
    </defs>
    <circle cx="32" cy="32" r="32" fill="url(#barnabyMintBg)" />
    <path d="M13 64 C16 49 48 49 51 64 Z" fill="#136F52" />
    <path d="M23 52 Q32 56 41 52" fill="none" stroke="#E5B03B" strokeWidth="2" strokeLinecap="round" />
    <path d="M16 30 L13 11 L27 21 Z" fill="#8CDAC7" />
    <path d="M17 26 L16 15 L24 21 Z" fill="#B794F4" />
    <path d="M48 30 L51 11 L37 21 Z" fill="#8CDAC7" />
    <path d="M47 26 L48 15 L40 21 Z" fill="#B794F4" />
    <ellipse cx="32" cy="34" rx="18" ry="15" fill="#9AE3D1" />
    <ellipse cx="21" cy="38" rx="7" ry="5.5" fill="#F2FBF8" />
    <ellipse cx="43" cy="38" rx="7" ry="5.5" fill="#F2FBF8" />
    <ellipse cx="32" cy="40" rx="11" ry="7" fill="#F2FBF8" />
    <path d="M26 22 Q29 12 34 17 Q38 13 39 22 Q33 25 26 22 Z" fill="#B794F4" />
    {isSleeping ? (
      <>
        <path d="M20 33 Q24 36 28 33" fill="none" stroke="#3B2B5C" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M36 33 Q40 36 44 33" fill="none" stroke="#3B2B5C" strokeWidth="2.1" strokeLinecap="round" />
      </>
    ) : (
      <g className="barnaby-rig-blink" style={{ transformOrigin: '32px 33px' }}>
        <circle cx="24" cy="33" r="4.1" fill="#FFFFFF" />
        <circle cx="40" cy="33" r="4.1" fill="#FFFFFF" />
        <g
          style={{
            transform:
              'translate3d(calc(var(--barnaby-gaze-x, 0px) * 0.25), calc(var(--barnaby-gaze-y, 0px) * 0.25), 0)',
          }}
        >
          <circle cx="24.2" cy="33.2" r="2.7" fill="#6D44B8" />
          <circle cx="40.2" cy="33.2" r="2.7" fill="#6D44B8" />
          <circle cx="23.2" cy="32" r="1.1" fill="#FFFFFF" />
          <circle cx="39.2" cy="32" r="1.1" fill="#FFFFFF" />
        </g>
      </g>
    )}
    <circle cx="24" cy="33" r="6.4" fill="rgba(255,255,255,0.12)" stroke="#D9A441" strokeWidth="2" />
    <circle cx="40" cy="33" r="6.4" fill="rgba(255,255,255,0.12)" stroke="#D9A441" strokeWidth="2" />
    <path d="M30.4 33 Q32 31.8 33.6 33" fill="none" stroke="#D9A441" strokeWidth="1.9" />
    <polygon points="30.5,37.8 33.5,37.8 32,39.6" fill="#6D44B8" />
    <path d="M27.5 41.5 Q32 45.2 36.5 41.5" fill="none" stroke="#4C366B" strokeWidth="1.7" strokeLinecap="round" />
  </svg>
);

/**
 * Visible Achievement Flair Locker accessories rendered cleanly onto Barnaby's 3D companion.
 */
const BarnabyFlairAccessory: React.FC<{ flairId: BarnabyFlairId }> = ({ flairId }) => {
  if (flairId === 'classic') return null;

  if (flairId === 'sprint_laurel') {
    return (
      <>
        <span
          aria-hidden="true"
          data-testid="barnaby-flair-aura"
          className="barnaby-flair-aura pointer-events-none absolute inset-[6%] rounded-full bg-[radial-gradient(circle,rgba(244,166,42,0.22)_0%,rgba(16,185,129,0.08)_55%,transparent_76%)]"
        />
        <svg
          aria-hidden="true"
          data-testid="barnaby-flair-accessory"
          data-flair-id="sprint_laurel"
          viewBox="0 0 40 18"
          className="pointer-events-none absolute -top-2 left-[42%] -translate-x-1/2 w-9 h-4 z-20 drop-shadow-[0_1px_4px_rgba(244,166,42,0.75)]"
        >
          <path
            d="M7 15 C5 9 9 4 16 4 M33 15 C35 9 31 4 24 4"
            fill="none"
            stroke="#F59E0B"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <circle cx="20" cy="4.5" r="2.3" fill="#FDE68A" stroke="#D97706" strokeWidth="1" />
          <circle cx="11" cy="7.5" r="1.4" fill="#F59E0B" />
          <circle cx="29" cy="7.5" r="1.4" fill="#F59E0B" />
        </svg>
      </>
    );
  }

  if (flairId === 'early_bird_mug') {
    return (
      <svg
        aria-hidden="true"
        data-testid="barnaby-flair-accessory"
        data-flair-id="early_bird_mug"
        viewBox="0 0 28 28"
        className="pointer-events-none absolute bottom-1 -left-0.5 w-6 h-6 z-20 drop-shadow-[0_2px_4px_rgba(14,31,30,0.4)]"
      >
        <path d="M10 7 Q9 4 11 2 M15 7 Q14 4 16 2" fill="none" stroke="#FDE68A" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="6" y="10" width="13" height="12" rx="3" fill="#D97706" stroke="#FEF3C7" strokeWidth="1.2" />
        <path d="M19 12.5 H22 A2.5 2.5 0 0 1 22 18 H19" fill="none" stroke="#FEF3C7" strokeWidth="1.6" />
        <circle cx="12.5" cy="16" r="2.2" fill="#FEF3C7" />
      </svg>
    );
  }

  if (flairId === 'grammar_spectacles') {
    return (
      <svg
        aria-hidden="true"
        data-testid="barnaby-flair-accessory"
        data-flair-id="grammar_spectacles"
        viewBox="0 0 28 28"
        className="pointer-events-none absolute top-0.5 left-1 w-5 h-5 z-20 drop-shadow-[0_1px_5px_rgba(31,138,112,0.75)]"
      >
        <path d="M5 23 L14 14 L23 5 C20 5 15 8 11 13 C8 16 6 20 5 23 Z" fill="#10B981" stroke="#FDE68A" strokeWidth="1.3" />
        <path d="M5 23 L9 19" stroke="#F59E0B" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }

  if (flairId === 'focus_chronometer') {
    return (
      <svg
        aria-hidden="true"
        data-testid="barnaby-flair-accessory"
        data-flair-id="focus_chronometer"
        viewBox="0 0 28 28"
        className="pointer-events-none absolute bottom-1 right-0 w-5 h-5 z-20 drop-shadow-[0_2px_5px_rgba(14,31,30,0.45)]"
      >
        <rect x="11.5" y="2" width="5" height="2.5" rx="1" fill="#F59E0B" />
        <circle cx="14" cy="15" r="9" fill="#0F4C45" stroke="#F59E0B" strokeWidth="2" />
        <line x1="14" y1="15" x2="14" y2="10" stroke="#FDE68A" strokeWidth="1.7" strokeLinecap="round" />
        <line x1="14" y1="15" x2="18.2" y2="16.8" stroke="#6EE7B7" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  if (flairId === 'acoustic_crest') {
    return (
      <>
        <span
          aria-hidden="true"
          data-testid="barnaby-flair-aura"
          className="barnaby-flair-aura pointer-events-none absolute inset-[8%] rounded-full border border-[#1F8A70]/35"
        />
        <svg
          aria-hidden="true"
          data-testid="barnaby-flair-accessory"
          data-flair-id="acoustic_crest"
          viewBox="0 0 28 20"
          className="pointer-events-none absolute -top-1 right-0 w-5 h-4 z-20 text-[#1F8A70] dark:text-[#6EE7B7] drop-shadow-[0_1px_3px_rgba(19,78,65,0.45)]"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="M5 12 V8 M10 15 V5 M15 17 V3 M20 14 V6 M25 11 V9" />
        </svg>
      </>
    );
  }

  return null;
};

export interface BarnabyRigProps {
  expression?: BarnabyExpression;
  mode?: BarnabyMode;
  /** Explicit behavior state (idle, walking, paw-licking, energetic, proud, encouraging, bored, sleeping, thinking, speaking) */
  felineBehavior?: BarnabyFelineBehavior;
  /** Explicit animation state override */
  animationState?: BarnabyAnimationState;
  /** Semantic mood state used when animationState is not explicitly forced */
  moodState?: BarnabyMoodState;
  activityId?: string;
  spokenText?: string | null;
  cueText?: string | null;
  speakSignal?: number;
  stopSpeakSignal?: number;
  enableVoiceCues?: boolean;
  onSpeakingChange?: (isSpeaking: boolean) => void;
  onLipSyncChange?: (lipSync: {
    energy: number;
    viseme: BarnabyLipSyncViseme;
    mouthShapeIndex?: BarnabyMouthShapeIndex;
    cheekPuff?: number;
  }) => void;
  locomotion?: BarnabyLocomotion;
  walkSpeedFactor?: number;
  facingDirection?: 'left' | 'right';
  spritePose?: BarnabySpritePose;
  isSpeaking?: boolean;
  /** Live user microphone level (0..1) for voice-reactive rim light & attentive posture */
  micLevel?: number;
  /** True while the learner is actively typing so Barnaby keeps an attentive listening posture */
  isUserTyping?: boolean;
  /** Override selected flair accessory (defaults to user's saved Flair Locker selection) */
  equippedFlair?: BarnabyFlairId;
  /** Activates subtle thin rim highlight when user hits a new personal high score */
  hasPerformanceFlair?: boolean;
  /** Short-lived randomized eye-blink state driven by FloatingBarnaby's blink controller */
  isBlinking?: boolean;
  /** Pauses subtle animations when needed */
  paused?: boolean;
  /** Short-lived soft spectacle glint shimmer */
  isGlassesShimmering?: boolean;
  interactive?: boolean;
  trackWindowPointer?: boolean;
  dragVelocity?: { vx: number; vy: number };
  isDragging?: boolean;
  hopSignal?: number;
  affectionSignal?: number;
  isAffectionate?: boolean;
  isSleeping?: boolean;
  isPurring?: boolean;
  isCelebratingSpin?: boolean;
  isEncouragingIdle?: boolean;
  activeEmote?: BarnabyEmoteId | null;
  emoteSignal?: number;
  showCelestialStars?: boolean;
  /** Compact circular portrait styling for small icons, sidebar badges, and hint cards */
  lightweightBadge?: boolean;
  /** Retained for caller compatibility */
  priority3D?: boolean;
  /** Cursor gaze-tracking head rotation in degrees (-9..+9) */
  gazeRotationDeg?: number;
  /** Cursor gaze-tracking subtle head offset in px */
  gazeOffset?: { x: number; y: number };
  /** High-frequency cursor gaze ref kept for compatibility alongside CSS variable mapping */
  gazeRef?: React.MutableRefObject<BarnabyGazeRefValue>;
  onTap?: () => void;
  className?: string;
  canvasClassName?: string;
  ariaLabel?: string;
  /**
   * True when a labelled ancestor already names Barnaby (the floating
   * character button, docked-badge button, BarnabyAvatar's role="img",
   * inline tutor button). The rig then contributes no accessible name
   * of its own — previously button label + rig role="img" label + img
   * alt announced Barnaby three times for one character.
   */
  decorative?: boolean;
  testId?: string;
}

function resolveSevenActivity(params: {
  felineBehavior?: BarnabyFelineBehavior;
  explicitAnimationState?: BarnabyAnimationState;
  moodState?: BarnabyMoodState;
  mode: BarnabyMode;
  expression: BarnabyExpression;
  activeEmote?: BarnabyEmoteId | null;
  isSleeping: boolean;
  isCurrentlySpeaking: boolean;
  isAffectionate: boolean;
  isPurring: boolean;
  isDragging: boolean;
  locomotion: BarnabyLocomotion;
}): BarnabySevenActivity {
  const {
    felineBehavior,
    explicitAnimationState,
    moodState,
    mode,
    expression,
    activeEmote,
    isSleeping,
    isCurrentlySpeaking,
    isAffectionate,
    isPurring,
    isDragging,
    locomotion,
  } = params;

  const hasExplicitCelebration =
    felineBehavior === 'energetic' ||
    explicitAnimationState === 'energetic' ||
    explicitAnimationState === 'celebratory' ||
    moodState === 'celebratory' ||
    mode === 'celebration' ||
    expression === 'celebrating' ||
    expression === 'excited' ||
    activeEmote === 'celebrating';

  if (hasExplicitCelebration) {
    return 'energetic';
  }
  if (isCurrentlySpeaking || felineBehavior === 'speaking' || explicitAnimationState === 'speaking') {
    return 'speaking';
  }
  if (
    isSleeping ||
    felineBehavior === 'sleeping' ||
    explicitAnimationState === 'sleeping'
  ) {
    return 'sleeping';
  }
  if (
    felineBehavior === 'bored' ||
    explicitAnimationState === 'bored' ||
    moodState === 'bored'
  ) {
    return 'bored';
  }
  if (moodState === 'sleepy' || expression === 'sleepy') {
    return 'sleeping';
  }
  if (
    isAffectionate ||
    isPurring ||
    isDragging
  ) {
    return 'energetic';
  }
  if (
    felineBehavior === 'proud' ||
    explicitAnimationState === 'proud' ||
    moodState === 'proud' ||
    activeEmote === 'proud' ||
    expression === 'proud'
  ) {
    return 'proud';
  }
  if (
    felineBehavior === 'encouraging' ||
    explicitAnimationState === 'encouraging' ||
    moodState === 'encouraging' ||
    activeEmote === 'encouraging' ||
    expression === 'encouraging'
  ) {
    return 'encouraging';
  }
  if (felineBehavior === 'paw-licking' || explicitAnimationState === 'paw-licking') {
    return 'paw-licking';
  }
  if (
    felineBehavior === 'walking' ||
    explicitAnimationState === 'walking' ||
    locomotion === 'walk'
  ) {
    return 'walking';
  }
  if (
    felineBehavior === 'thinking' ||
    explicitAnimationState === 'thinking' ||
    explicitAnimationState === 'focused' ||
    activeEmote === 'thinking' ||
    expression === 'analytical' ||
    expression === 'thinking'
  ) {
    return 'thinking';
  }
  return 'idle';
}

function deriveMoodState(
  explicitMoodState: BarnabyMoodState | undefined,
  activity: BarnabySevenActivity,
  expression: BarnabyExpression
): BarnabyMoodState {
  if (explicitMoodState) return explicitMoodState;
  if (activity === 'energetic' || expression === 'celebrating' || expression === 'excited') {
    return 'celebratory';
  }
  if (activity === 'proud' || expression === 'proud') return 'proud';
  if (activity === 'encouraging' || expression === 'encouraging' || expression === 'welcoming') {
    return 'encouraging';
  }
  if (activity === 'sleeping') return 'sleepy';
  if (activity === 'bored') return 'bored';
  if (activity === 'thinking' || expression === 'analytical' || expression === 'focused') {
    return 'focused';
  }
  return 'neutral';
}

function resolvePoseKey(params: {
  activity: BarnabySevenActivity;
  isSleepingState: boolean;
  isCelebratingState: boolean;
  isProudState: boolean;
  isEncouragingState: boolean;
  isThinkingState: boolean;
  isDragging: boolean;
  locomotion: BarnabyLocomotion;
}): BarnabyPoseKey {
  const {
    activity,
    isSleepingState,
    isCelebratingState,
    isProudState,
    isEncouragingState,
    isThinkingState,
    isDragging,
    locomotion,
  } = params;

  if (isDragging) return 'hover';
  if (isCelebratingState || isProudState) return 'proud';
  if (isSleepingState || activity === 'sleeping') return 'sleep';
  if (locomotion === 'hover') return 'hover';
  if (activity === 'walking' || locomotion === 'walk') return 'walk';
  if (isEncouragingState) return 'encourage';
  if (isThinkingState) return 'think';
  if (activity === 'paw-licking' || activity === 'bored') return 'idle';
  return 'stand';
}

export const BarnabyRig: React.FC<BarnabyRigProps> = ({
  expression = 'neutral',
  mode = 'ambient',
  felineBehavior,
  animationState: explicitAnimationState,
  moodState: explicitMoodState,
  activityId = 'idle',
  spokenText = null,
  cueText = null,
  speakSignal = 0,
  stopSpeakSignal = 0,
  enableVoiceCues = false,
  onSpeakingChange,
  onLipSyncChange,
  locomotion = 'stand',
  facingDirection = 'left',
  isSpeaking = false,
  micLevel,
  isUserTyping = false,
  equippedFlair,
  hasPerformanceFlair,
  isBlinking,
  paused = false,
  isGlassesShimmering = false,
  interactive = true,
  isDragging = false,
  isAffectionate = false,
  isSleeping = false,
  isPurring = false,
  isCelebratingSpin = false,
  isEncouragingIdle = false,
  activeEmote = null,
  showCelestialStars = true,
  lightweightBadge = false,
  gazeRotationDeg = 0,
  onTap,
  className = '',
  canvasClassName = 'w-full h-full',
  ariaLabel,
  decorative = false,
  testId = 'barnaby-vector-rig',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [usePngFallback, setUsePngFallback] = useState(false);
  const [loadedPoseSrcs, setLoadedPoseSrcs] = useState<
    Partial<Record<BarnabyPoseKey, string>>
  >({});
  const lastLoadedPoseSrcRef = useRef<string>(TRANSPARENT_PIXEL);
  const poseSrc = useCallback(
    (pose: BarnabyPoseKey) => {
      if (usePngFallback) return BARNABY_POSE_FALLBACK_SRC[pose];
      // Until this pose's chunk arrives keep showing the previous
      // pose (no blank flash, no premature 700KB+ PNG download).
      return (
        loadedPoseSrcs[pose] ??
        getLoadedBarnabyPoseSrc(pose) ??
        lastLoadedPoseSrcRef.current
      );
    },
    [usePngFallback, loadedPoseSrcs]
  );
  // WebP failed (old browser / missing file): retry once with the PNG
  // before giving up to the vector fallback.
  const handlePoseImageError = useCallback(() => {
    if (!usePngFallback) setUsePngFallback(true);
    else setImgFailed(true);
  }, [usePngFallback]);
  const [savedFlair, setSavedFlair] = useState<BarnabyFlairId>(() => loadSelectedBarnabyFlair());
  const [livePerformanceFlair, setLivePerformanceFlair] = useState<boolean>(() =>
    Boolean(loadActiveBarnabyPerformanceFlair())
  );
  const [liveMicLevel, setLiveMicLevel] = useState(0);
  const [internalBlinking, setInternalBlinking] = useState(false);
  const [blinkSeq, setBlinkSeq] = useState(0);
  const [isSpeechSynthActive, setIsSpeechSynthActive] = useState(false);
  const prevEffectiveBlinkRef = useRef(false);

  const prevSpeakSignalRef = useRef<number>(speakSignal);
  const prevStopSignalRef = useRef<number>(stopSpeakSignal);
  const lastAutoCueRef = useRef<string>('');

  useEffect(() => {
    preloadBarnabyPosesOnce();
  }, []);

  // Sync directly with browser window.speechSynthesis speaking state (speaking vs idle)
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      lightweightBadge ||
      isSleeping ||
      paused ||
      !('speechSynthesis' in window)
    ) {
      setIsSpeechSynthActive(false);
      return;
    }

    const syncSpeechState = () => {
      try {
        const synth = window.speechSynthesis;
        const active = Boolean(synth && synth.speaking && !synth.paused);
        setIsSpeechSynthActive((prev) => (prev === active ? prev : active));
      } catch {
        setIsSpeechSynthActive(false);
      }
    };

    syncSpeechState();
    const timer = window.setInterval(syncSpeechState, 80);
    window.addEventListener('bandsprint_barnaby_speaking', syncSpeechState);
    window.addEventListener(BARNABY_AUDIO_RMS_EVENT, syncSpeechState);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('bandsprint_barnaby_speaking', syncSpeechState);
      window.removeEventListener(BARNABY_AUDIO_RMS_EVENT, syncSpeechState);
    };
  }, [isSleeping, lightweightBadge, paused, speakSignal, stopSpeakSignal, isSpeaking]);

  // Regular natural awake blink fallback (2.0-3.5s randomized, occasional natural double-blink)
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      lightweightBadge ||
      isBlinking !== undefined ||
      isSleeping ||
      paused
    ) {
      setInternalBlinking(false);
      return;
    }
    let cancelled = false;
    let startTimer: number | null = null;
    let endTimer: number | null = null;
    let followupTimer: number | null = null;

    const doSingleBlink = (afterDone: () => void) => {
      if (cancelled) return;
      setInternalBlinking(true);
      endTimer = window.setTimeout(() => {
        endTimer = null;
        if (cancelled) return;
        setInternalBlinking(false);
        afterDone();
      }, 350);
    };

    const schedule = (initial: boolean) => {
      if (cancelled) return;
      const minMs = initial ? 800 : 2000;
      const maxMs = initial ? 1400 : 3500;
      const delayMs = Math.round(minMs + Math.random() * (maxMs - minMs));
      startTimer = window.setTimeout(() => {
        startTimer = null;
        if (cancelled) return;
        const doDouble = Math.random() < 0.18;
        doSingleBlink(() => {
          if (cancelled) return;
          if (doDouble) {
            followupTimer = window.setTimeout(() => {
              followupTimer = null;
              doSingleBlink(() => schedule(false));
            }, 220);
          } else {
            schedule(false);
          }
        });
      }, delayMs);
    };
    schedule(true);
    return () => {
      cancelled = true;
      if (startTimer !== null) window.clearTimeout(startTimer);
      if (endTimer !== null) window.clearTimeout(endTimer);
      if (followupTimer !== null) window.clearTimeout(followupTimer);
    };
  }, [isBlinking, isSleeping, lightweightBadge, paused]);

  // Sync Achievement Flair Locker selections live across all Barnaby mounts
  useEffect(() => {
    if (typeof window === 'undefined' || equippedFlair !== undefined) return;
    const onFlairUpdated = (e: Event) => {
      const detail = (e as CustomEvent<BarnabyFlairId>).detail;
      if (detail) {
        setSavedFlair(detail);
      } else {
        setSavedFlair(loadSelectedBarnabyFlair());
      }
    };
    window.addEventListener(BARNABY_FLAIR_UPDATED_EVENT, onFlairUpdated);
    return () => window.removeEventListener(BARNABY_FLAIR_UPDATED_EVENT, onFlairUpdated);
  }, [equippedFlair]);

  // Listen for live microphone volume events from Speaking labs / 60s Warm-Up
  useEffect(() => {
    if (typeof window === 'undefined' || lightweightBadge || micLevel !== undefined) return;
    const onMicLevel = (e: Event) => {
      const detail = (e as CustomEvent<{ level?: number; active?: boolean }>).detail;
      if (!detail || detail.active === false) {
        setLiveMicLevel(0);
      } else {
        const clamped = Math.max(0, Math.min(1, Number(detail.level) || 0));
        setLiveMicLevel(clamped);
      }
    };
    window.addEventListener('bandsprint_barnaby_mic_level', onMicLevel);
    return () => window.removeEventListener('bandsprint_barnaby_mic_level', onMicLevel);
  }, [lightweightBadge, micLevel]);

  // Listen for Personal High-Score Performance Flair events across all practice labs
  useEffect(() => {
    if (typeof window === 'undefined' || lightweightBadge || hasPerformanceFlair !== undefined) return;
    let expiryTimer: number | null = null;
    const syncFlair = (flair: BarnabyPerformanceFlairState | null) => {
      if (expiryTimer !== null) {
        window.clearTimeout(expiryTimer);
        expiryTimer = null;
      }
      if (!flair || !flair.active || Date.now() >= flair.expiresAt) {
        setLivePerformanceFlair(false);
        return;
      }
      setLivePerformanceFlair(true);
      const remaining = Math.max(0, flair.expiresAt - Date.now());
      expiryTimer = window.setTimeout(() => {
        setLivePerformanceFlair(false);
        expiryTimer = null;
      }, remaining);
    };

    syncFlair(loadActiveBarnabyPerformanceFlair());
    const onPerfFlair = (e: Event) => {
      const detail = (e as CustomEvent<BarnabyPerformanceFlairState | null>).detail;
      syncFlair(detail ?? null);
    };
    window.addEventListener(BARNABY_PERFORMANCE_FLAIR_EVENT, onPerfFlair);
    return () => {
      window.removeEventListener(BARNABY_PERFORMANCE_FLAIR_EVENT, onPerfFlair);
      if (expiryTimer !== null) window.clearTimeout(expiryTimer);
    };
  }, [lightweightBadge, hasPerformanceFlair]);

  const handleHookLipSyncChange = useCallback(
    (state: BarnabyLipSyncState) => {
      onLipSyncChange?.({
        energy: state.rms,
        viseme: state.viseme,
        mouthShapeIndex: state.mouthShapeIndex,
        cheekPuff: state.cheekPuff,
      });
    },
    [onLipSyncChange]
  );

  const { lipSync, speak, stop } = useBarnabyLipSync({
    onSpeakingChange,
    onLipSyncChange: handleHookLipSyncChange,
  });

  const exprConfig = getBarnabyExpressionConfig(expression);
  const activeCue = spokenText ?? cueText ?? null;

  const isCurrentlySpeaking =
    (Boolean(isSpeaking) || lipSync.isSpeaking || isSpeechSynthActive) && !paused;
  const effectiveMicLevel = micLevel !== undefined ? Math.max(0, Math.min(1, micLevel)) : liveMicLevel;
  const isListeningToUser =
    !isSleeping && !paused && (effectiveMicLevel > 0.04 || Boolean(isUserTyping));
  const effectiveBlinking = (isBlinking !== undefined ? isBlinking : internalBlinking) && !paused;
  useEffect(() => {
    if (effectiveBlinking && !prevEffectiveBlinkRef.current) {
      setBlinkSeq((n) => n + 1);
    }
    prevEffectiveBlinkRef.current = effectiveBlinking;
  }, [effectiveBlinking]);
  const effectiveLocomotion: BarnabyLocomotion =
    isDragging || isAffectionate ? 'hover' : locomotion;

  const resolvedActivity: BarnabySevenActivity = resolveSevenActivity({
    felineBehavior,
    explicitAnimationState,
    moodState: explicitMoodState,
    mode,
    expression,
    activeEmote,
    isSleeping,
    isCurrentlySpeaking,
    isAffectionate,
    isPurring,
    isDragging,
    locomotion: effectiveLocomotion,
  });

  const resolvedMoodState = deriveMoodState(explicitMoodState, resolvedActivity, expression);

  const isCelebratingState =
    resolvedActivity === 'energetic' ||
    isCelebratingSpin ||
    activeEmote === 'celebrating';
  const isProudState =
    !isCelebratingState &&
    (resolvedActivity === 'proud' || resolvedMoodState === 'proud' || activeEmote === 'proud');
  const isThinkingState = resolvedActivity === 'thinking';
  const isSleepingState = !isCelebratingState && (resolvedActivity === 'sleeping' || isSleeping);
  const isEncouragingState =
    !isCelebratingState &&
    !isProudState &&
    (resolvedActivity === 'encouraging' ||
      resolvedMoodState === 'encouraging' ||
      isEncouragingIdle ||
      activeEmote === 'encouraging');

  const activePose: BarnabyPoseKey = lightweightBadge
    ? isSleepingState
      ? 'sleep'
      : 'stand'
    : resolvePoseKey({
        activity: resolvedActivity,
        isSleepingState,
        isCelebratingState,
        isProudState,
        isEncouragingState,
        isThinkingState,
        isDragging,
        locomotion: effectiveLocomotion,
      });

  const visualPose: BarnabyPoseKey = activePose;
  const isSleepingVisual = isSleepingState;

  // Fetch this pose's chunk on first use; on failure (offline before
  // first cache) fall back to the public PNG, then the vector rig.
  useEffect(() => {
    if (usePngFallback) return;
    const already = getLoadedBarnabyPoseSrc(visualPose);
    if (already) {
      lastLoadedPoseSrcRef.current = already;
      setLoadedPoseSrcs((prev) =>
        prev[visualPose] === already ? prev : { ...prev, [visualPose]: already }
      );
      return;
    }
    let cancelled = false;
    loadBarnabyPoseImage(visualPose)
      .then((src) => {
        if (cancelled) return;
        lastLoadedPoseSrcRef.current = src;
        setLoadedPoseSrcs((prev) => ({ ...prev, [visualPose]: src }));
      })
      .catch(() => {
        if (!cancelled) setUsePngFallback(true);
      });
    return () => {
      cancelled = true;
    };
  }, [visualPose, usePngFallback]);

  // Smooth cross-fade state between pose transitions (prevents hard visual snapping)
  const [outgoingPose, setOutgoingPose] = useState<BarnabyPoseKey | null>(null);
  const [fadeInReady, setFadeInReady] = useState(true);
  const lastPoseRef = useRef<BarnabyPoseKey>(visualPose);

  useEffect(() => {
    if (lightweightBadge || lastPoseRef.current === visualPose) return;
    const prev = lastPoseRef.current;
    lastPoseRef.current = visualPose;
    setOutgoingPose(prev);
    setFadeInReady(false);

    const raf = window.requestAnimationFrame(() => {
      setFadeInReady(true);
    });
    const clearTimer = window.setTimeout(() => {
      setOutgoingPose(null);
    }, 320);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(clearTimer);
    };
  }, [visualPose, lightweightBadge]);

  useEffect(() => {
    if (speakSignal > prevSpeakSignalRef.current) {
      prevSpeakSignalRef.current = speakSignal;
      if (activeCue) speak(activeCue);
    }
  }, [speakSignal, activeCue, speak]);

  useEffect(() => {
    if (stopSpeakSignal > prevStopSignalRef.current) {
      prevStopSignalRef.current = stopSpeakSignal;
      stop();
    }
  }, [stopSpeakSignal, stop]);

  useEffect(() => {
    if (!enableVoiceCues || !activeCue) return;
    const trimmed = activeCue.trim();
    if (!trimmed || lastAutoCueRef.current === trimmed) return;
    lastAutoCueRef.current = trimmed;
    speak(trimmed);
  }, [enableVoiceCues, activeCue, speak]);

  const handleClick = () => {
    if (!onTap) return;
    onTap();
  };

  const activeFlair: BarnabyFlairId = equippedFlair ?? savedFlair;
  // Drive Barnaby's mouth whenever he is actively speaking (props, Web Audio RMS, or browser speechSynthesis),
  // and keep it strictly closed whenever idle, sleeping, or paused.
  const isSsrPreviewSpeaking =
    typeof window === 'undefined' && Boolean(isSpeaking) && !isSleepingState && !paused;
  const isSpeechActive =
    !isSleepingState &&
    !paused &&
    (Boolean(isSpeaking) || lipSync.isSpeaking || isSpeechSynthActive || isSsrPreviewSpeaking);
  const hasLiveEnvelopeEnergy =
    typeof window !== 'undefined' &&
    isSpeechActive &&
    lipSync.isSpeaking &&
    lipSync.rms > 0.06;
  const activePoseAnatomy = POSE_ANATOMY_SPEC[activePose];
  const mouthEnergy = hasLiveEnvelopeEnergy
    ? Math.max(0.18, Math.min(1, lipSync.rms))
    : isSpeechActive
    ? 0.7
    : 0;
  const mouthJaw = hasLiveEnvelopeEnergy
    ? Math.max(0.18, Math.min(1, lipSync.jawOpen || mouthEnergy * 0.8))
    : isSpeechActive
    ? 0.72
    : 0;
  const mouthWidth = hasLiveEnvelopeEnergy
    ? Math.max(0.7, Math.min(1.24, lipSync.lipWidth || 1))
    : 1;
  const mouthRound = hasLiveEnvelopeEnergy ? Math.max(0, Math.min(1, lipSync.lipRound || 0)) : 0;

  const flipX = activePose === 'walk' && facingDirection === 'right' ? -1 : 1;
  const stageScale = isDragging
    ? 1.05
    : isCelebratingSpin
    ? 1.05
    : isListeningToUser
    ? Number((1.015 + effectiveMicLevel * 0.035).toFixed(3))
    : isThinkingState
    ? 1.01
    : 1;

  return (
    <div
      onClick={interactive && onTap ? handleClick : undefined}
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative || undefined}
      aria-label={
        decorative
          ? undefined
          : ariaLabel ||
            `Barnaby, BandSprint's study mentor companion (${exprConfig.statusLabel}, ${resolvedMoodState})`
      }
      data-testid={testId}
      data-character="barnaby-celestial-familiar"
      data-renderer={lightweightBadge ? 'studio-3d-cat-badge' : 'studio-3d-cat-companion'}
      data-barnaby-pose={activePose}
      data-barnaby-flair={activeFlair}
      data-barnaby-performance-flair={
        (hasPerformanceFlair ?? livePerformanceFlair) ? 'true' : 'false'
      }
      data-locomotion={effectiveLocomotion}
      data-facing={facingDirection}
      data-expression={expression}
      data-barnaby-mode={mode}
      data-barnaby-behavior={resolvedActivity}
      data-barnaby-mood-state={resolvedMoodState}
      data-barnaby-animation-state={resolvedActivity}
      data-barnaby-activity={activityId}
      data-barnaby-emote={activeEmote || 'none'}
      data-barnaby-sleeping={isSleepingState ? 'true' : 'false'}
      data-barnaby-blinking={effectiveBlinking && !isSleepingState ? 'true' : 'false'}
      data-barnaby-purring={isPurring ? 'true' : 'false'}
      data-barnaby-speaking={isSpeechActive ? 'true' : 'false'}
      data-barnaby-listening={isListeningToUser ? 'true' : 'false'}
      data-barnaby-lipsync={lipSync.viseme}
      data-barnaby-mouth-shape={lipSync.mouthShapeIndex}
      data-barnaby-cheek-puff={lipSync.cheekPuff.toFixed(2)}
      data-barnaby-speech-level={lipSync.rms.toFixed(2)}
      className={`relative select-none flex items-center justify-center ${
        paused ? 'barnaby-anim-paused' : ''
      } ${interactive && onTap ? 'cursor-pointer' : ''} ${className}`}
    >
      {lightweightBadge ? (
        <div
          data-testid="barnaby-rig-look-head"
          data-gaze-tracking="false"
          className={`barnaby-rig-look-head relative overflow-visible bg-transparent ${canvasClassName}`}
        >
          {imgFailed ? (
            <BarnabyCatFallbackSvg isSleeping={isSleepingState} />
          ) : (
            <img
              src={poseSrc(activePose)}
              alt=""
              aria-hidden="true"
              data-barnaby-decorative-layer="true"
              referrerPolicy="no-referrer"
              draggable={false}
              onError={handlePoseImageError}
              className="w-full h-full object-contain pointer-events-none select-none barnaby-silhouette-contrast"
            />
          )}
          {isSleepingState && (
            <span
              aria-hidden="true"
              data-testid="barnaby-badge-sleep-z"
              className="pointer-events-none select-none absolute top-0.5 right-1.5 text-[9px] font-bold leading-none text-[#F5C038] drop-shadow-[0_1px_2px_rgba(11,21,20,0.9)]"
            >
              z
            </span>
          )}
        </div>
      ) : (
        <>
          {/* Borderless performance-flair & acoustic markers (no circular cage or bars around Barnaby) */}
          {(hasPerformanceFlair ?? livePerformanceFlair) && !isSleepingState && (
            <span
              aria-hidden="true"
              data-testid="barnaby-performance-flair-aura"
              className="barnaby-flair-aura pointer-events-none absolute inset-0 bg-transparent"
            />
          )}

          {(isSpeechActive || isListeningToUser) && !isSleepingState && (
            <span
              aria-hidden="true"
              data-testid="barnaby-acoustic-aura"
              className="pointer-events-none absolute inset-0 bg-transparent"
              style={{
                opacity: isListeningToUser
                  ? Number(Math.min(0.85, 0.35 + effectiveMicLevel * 0.5).toFixed(2))
                  : 0.45,
              }}
            />
          )}

          {/* Soft grounded studio contact shadow directly under Barnaby's paws */}
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute bottom-[3%] left-1/2 -translate-x-1/2 rounded-full bg-[#0B1514]/35 dark:bg-black/55 blur-[4px] transition-all duration-300 ${
              activePose === 'hover'
                ? 'w-[46%] h-[6px] opacity-50'
                : activePose === 'sleep'
                ? 'w-[68%] h-[7px] opacity-65'
                : 'w-[54%] h-[7px] opacity-70'
            }`}
          />

          {/* CSS-Variable Gaze-Tracked 3D Stage (.barnaby-rig-look-head) */}
          <div
            data-testid="barnaby-rig-look-head"
            data-gaze-tracking={
              !isSleepingState && Math.abs(gazeRotationDeg) > 0.05 ? 'true' : 'false'
            }
            data-gaze-rotation={gazeRotationDeg.toFixed(2)}
            className={`barnaby-rig-look-head relative flex items-center justify-center ${canvasClassName}`}
            style={
              {
                '--barnaby-gaze-flip-x': String(flipX),
                '--barnaby-gaze-scale': String(stageScale),
              } as React.CSSProperties
            }
          >
            {/* Square 1:1 stage so per-pose 0..100 coordinates align 1:1 with the 1024x1024 sprites */}
            <div
              className="relative aspect-square w-full h-full max-w-full max-h-full flex items-center justify-center transition-transform duration-300 ease-out"
              style={{
                transform: isListeningToUser ? 'rotate(-2deg) translateY(-1px)' : undefined,
              }}
            >
              {imgFailed ? (
                <div className="w-[82%] h-[82%] rounded-full overflow-hidden border-2 border-[#F59E0B]/80 shadow-lg">
                  <BarnabyCatFallbackSvg isSleeping={isSleepingState} />
                </div>
              ) : (
                <>
                  {/* Outgoing pose layer for silky 300ms cross-fade */}
                  {outgoingPose && (
                    <img
                      key={`out-${outgoingPose}`}
                      src={poseSrc(outgoingPose)}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      draggable={false}
                      className={`absolute inset-0 w-full h-full object-contain pointer-events-none select-none transition-opacity duration-300 ease-out barnaby-silhouette-contrast ${
                        fadeInReady ? 'opacity-0' : 'opacity-100'
                      }`}
                    />
                  )}

                  {/* Active anatomical layered pose (continuous gentle breath/bob + ear + tail + synced blink motion) */}
                  <BarnabyLayeredPose
                    pose={visualPose}
                    src={poseSrc(visualPose)}
                    isSleepingState={isSleepingVisual}
                    isHappyTail={isCelebratingState || isProudState || isEncouragingState}
                    isHoverPose={visualPose === 'hover'}
                    isHiddenForFadeIn={Boolean(outgoingPose && !fadeInReady)}
                    filterClass={
                      isSleepingVisual
                        ? 'brightness-[0.95] saturate-[0.94]'
                        : isCelebratingState || isProudState
                        ? 'brightness-[1.04] saturate-[1.06]'
                        : ''
                    }
                    blinkOverlay={
                      effectiveBlinking &&
                      !isSleepingState &&
                      visualPose !== 'sleep' &&
                      activePoseAnatomy.eyes.length > 0 ? (
                        <span
                          aria-hidden="true"
                          data-testid="barnaby-rig-eye-blink-overlay"
                          className="pointer-events-none select-none absolute inset-0 z-[7]"
                        >
                          {activePoseAnatomy.eyes.map((eye, idx) => (
                            <svg
                              key={`${blinkSeq}-${idx}`}
                              viewBox="0 0 24 20"
                              preserveAspectRatio="none"
                              className="barnaby-eyelid-blink pointer-events-none absolute"
                              style={{
                                left: `${(eye.cx - eye.rx * 1.18).toFixed(2)}%`,
                                top: `${(eye.cy - eye.ry * 1.32).toFixed(2)}%`,
                                width: `${(eye.rx * 2.36).toFixed(2)}%`,
                                height: `${(eye.ry * 2.52).toFixed(2)}%`,
                                transformOrigin: '50% 8%',
                              }}
                              fill="none"
                            >
                              <ellipse
                                cx="12"
                                cy="10"
                                rx="11.6"
                                ry="9.6"
                                fill={activePoseAnatomy.eyelidColor}
                              />
                              <ellipse
                                cx="12"
                                cy="7.2"
                                rx="10.4"
                                ry="6.4"
                                fill="#73BEAF"
                                opacity="0.38"
                              />
                              <path
                                d="M2.2 12.2 Q12 18.6 21.8 12.2"
                                stroke="#251640"
                                strokeWidth="2.9"
                                strokeLinecap="round"
                              />
                            </svg>
                          ))}
                        </span>
                      ) : null
                    }
                    onImageError={handlePoseImageError}
                  />
                </>
              )}

              {/* Occasional subtle spectacle lens gleam */}
              {isGlassesShimmering && !isSleepingState && activePose !== 'sleep' && (
                <span
                  aria-hidden="true"
                  data-testid="barnaby-rig-lens-shimmer"
                  className="pointer-events-none select-none absolute overflow-hidden rounded-full z-20"
                  style={{
                    top: `${activePoseAnatomy.glassesBox.top}%`,
                    left: `${activePoseAnatomy.glassesBox.left}%`,
                    width: `${activePoseAnatomy.glassesBox.width}%`,
                    height: `${activePoseAnatomy.glassesBox.height}%`,
                  }}
                >
                  <span className="barnaby-lens-shimmer block w-4 h-full bg-gradient-to-r from-transparent via-white/65 to-transparent" />
                </span>
              )}

              {/* Speech-Synchronized Mouth (.barnaby-rig-speak-jaw) — opens & closes while speaking, rests closed when idle */}
              {isSpeechActive && (
                <span
                  aria-hidden="true"
                  data-testid="barnaby-rig-speak-jaw"
                  data-mouth-state="speaking-active"
                  className="pointer-events-none select-none absolute -translate-x-1/2 -translate-y-1/2 z-20 flex items-center justify-center"
                  style={{
                    left: `${activePoseAnatomy.mouth.x}%`,
                    top: `${activePoseAnatomy.mouth.y}%`,
                    width: `${activePoseAnatomy.mouth.w}%`,
                    height: `${activePoseAnatomy.mouth.h}%`,
                  }}
                >
                  <span
                    className={`barnaby-rig-speak-jaw ${
                      !hasLiveEnvelopeEnergy ? 'barnaby-rig-speak-jaw-talking' : ''
                    } relative overflow-hidden block w-full h-full bg-gradient-to-b from-[#3B122C] via-[#6D1742] to-[#BE185D] ring-[0.9px] ring-[#3C2D59] shadow-[0_0.5px_1.5px_rgba(14,31,30,0.38)]`}
                    style={{
                      borderRadius: mouthRound > 0.55 ? '9999px' : '44% 44% 66% 66%',
                      transform: hasLiveEnvelopeEnergy
                        ? `scaleY(${(0.22 + mouthJaw * 1.12).toFixed(3)}) scaleX(${(
                            0.78 +
                            (mouthWidth - 1) * 0.65 -
                            mouthRound * 0.14
                          ).toFixed(3)})`
                        : undefined,
                      opacity: hasLiveEnvelopeEnergy
                        ? Number(Math.min(0.98, 0.84 + mouthEnergy * 0.14).toFixed(3))
                        : 0.96,
                    }}
                  >
                    <span className="pointer-events-none absolute inset-x-[18%] bottom-0 h-[46%] rounded-t-full bg-[#FB7185]/85" />
                  </span>
                </span>
              )}

              {/* Equipped Achievement Flair Locker Accessory */}
              <BarnabyFlairAccessory flairId={activeFlair} />
            </div>
          </div>

          {/* Crisp golden 4-point star sparkle during celebrations or proud milestones */}
          {showCelestialStars && (isCelebratingState || isProudState) && (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="barnaby-rig-sparkle pointer-events-none absolute -top-1 right-0 w-4 h-4 text-[#F59E0B] drop-shadow-[0_1px_5px_rgba(245,158,11,0.8)]"
              fill="currentColor"
            >
              <path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z" />
            </svg>
          )}

          {/* Subtle floating z accent when sleeping */}
          {isSleepingState && (
            <span
              aria-hidden="true"
              className="barnaby-rig-zzz pointer-events-none absolute top-0 right-1 text-[11px] font-bold text-[#F5C038] drop-shadow-[0_1px_3px_rgba(11,21,20,0.85)]"
            >
              z
            </span>
          )}
        </>
      )}
    </div>
  );
};
