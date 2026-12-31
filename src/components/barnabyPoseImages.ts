/**
 * Barnaby pose art, split per pose.
 *
 * Previously all eight 512px WebP poses were inlined as base64 in one
 * module (~385 KB of JS), so the lazy Barnaby chunk paid for every
 * pose up front even though a session typically shows one or two.
 * Each pose now lives in its own module under ./barnabyPoses and is
 * fetched by dynamic import only when that pose first becomes active;
 * the hashed chunk is then runtime-cached by the service worker
 * (CacheFirst), so repeat/offline views need no network. The 1024px
 * PNGs in public/assets/barnaby-3d remain the no-WebP fallback.
 */

export type BarnabyPoseImageKey =
  | 'stand'
  | 'idle'
  | 'think'
  | 'proud'
  | 'encourage'
  | 'hover'
  | 'walk'
  | 'sleep';

const POSE_LOADERS: Record<
  BarnabyPoseImageKey,
  () => Promise<{ default: string }>
> = {
  stand: () => import('./barnabyPoses/stand'),
  idle: () => import('./barnabyPoses/idle'),
  think: () => import('./barnabyPoses/think'),
  proud: () => import('./barnabyPoses/proud'),
  encourage: () => import('./barnabyPoses/encourage'),
  hover: () => import('./barnabyPoses/hover'),
  walk: () => import('./barnabyPoses/walk'),
  sleep: () => import('./barnabyPoses/sleep'),
};

const loadedPoseSrcs = new Map<BarnabyPoseImageKey, string>();
const pendingPoseLoads = new Map<BarnabyPoseImageKey, Promise<string>>();

export function getLoadedBarnabyPoseSrc(
  pose: BarnabyPoseImageKey
): string | undefined {
  return loadedPoseSrcs.get(pose);
}

export function loadBarnabyPoseImage(
  pose: BarnabyPoseImageKey
): Promise<string> {
  const loaded = loadedPoseSrcs.get(pose);
  if (loaded) return Promise.resolve(loaded);
  const pending = pendingPoseLoads.get(pose);
  if (pending) return pending;
  const request = POSE_LOADERS[pose]()
    .then((mod) => {
      loadedPoseSrcs.set(pose, mod.default);
      pendingPoseLoads.delete(pose);
      return mod.default;
    })
    .catch((err) => {
      pendingPoseLoads.delete(pose);
      throw err;
    });
  pendingPoseLoads.set(pose, request);
  return request;
}

/** Warm the poses Barnaby starts in; failures are non-fatal (the rig
 * falls back to the public PNG, then to its vector fallback). */
export function preloadBarnabyPoseImages(
  poses: readonly BarnabyPoseImageKey[]
): void {
  poses.forEach((pose) => {
    loadBarnabyPoseImage(pose)
      .then((src) => {
        if (typeof window === 'undefined') return;
        const img = new window.Image();
        img.decoding = 'async';
        img.src = src;
      })
      .catch(() => {});
  });
}
