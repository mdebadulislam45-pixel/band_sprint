/**
 * Lightweight shell facade for AudioManager (performance, 2026-12-30).
 *
 * The app shell (App, header, nav, drawer, UI-sound toggle) only ever
 * needed three things from the audio engine: UI click sounds (off by
 * default), the UI-sound opt-in flag, and kill-all-audio on route
 * change. Statically importing AudioManager dragged audioService
 * (~200 KB source), voiceConfig and friends into the entry chunk, so
 * every first paint on a low-end phone parsed the whole voice engine
 * before showing the landing/dashboard.
 *
 * This facade keeps the exact same call sites working while the real
 * AudioManager chunk loads only when sound can actually happen:
 * - playUiClick: no-op without the stored opt-in (the default), so
 *   navigation clicks never download the audio engine. With opt-in,
 *   the engine loads once and its own gate (exam/listening/partner/
 *   over-playing-audio) still decides.
 * - isUiSoundEnabled / setUiSoundEnabled: read/write the same
 *   localStorage key AudioManager uses; its constructor re-reads the
 *   key when the chunk eventually loads, and if the chunk is already
 *   loaded we sync its in-memory flag too.
 * - killAllAudioOnRouteChange: only loads the engine when something
 *   could actually be sounding — a playback-arbiter owner is active,
 *   speechSynthesis is speaking/pending, or an <audio> element is
 *   playing. In those cases the engine chunk is by definition already
 *   loaded (it started the sound), so the dynamic import is a cache
 *   hit and the full owner-aware kill runs unchanged. When nothing is
 *   sounding there is nothing to kill and no download happens.
 */
import { getActivePlaybackOwner } from './playbackArbiter';
import { parseUiSoundPreference } from '../utils/uiSoundGate';

// Same key AudioManager persists (src/services/AudioManager.ts).
const STORAGE_KEY_UI_SOUND_ENABLED = 'bandsprint_ui_sounds_enabled_v1';

type AudioManagerModule = typeof import('./AudioManager');

let loadedModule: AudioManagerModule | null = null;
let loadPromise: Promise<AudioManagerModule> | null = null;

function loadAudioManager(): Promise<AudioManagerModule> {
  if (loadedModule) return Promise.resolve(loadedModule);
  if (!loadPromise) {
    loadPromise = import('./AudioManager')
      .then((mod) => {
        loadedModule = mod;
        return mod;
      })
      .catch((err) => {
        // Allow a later retry instead of caching a failed chunk fetch.
        loadPromise = null;
        throw err;
      });
  }
  return loadPromise;
}

function readUiSoundPreference(): boolean {
  try {
    return parseUiSoundPreference(
      localStorage.getItem(STORAGE_KEY_UI_SOUND_ENABLED)
    );
  } catch {
    return false;
  }
}

export const audioShell = {
  isUiSoundEnabled(): boolean {
    // localStorage is the shared truth: AudioManager.setUiSoundEnabled
    // (e.g. from the Pomodoro hub) writes the same key.
    return readUiSoundPreference();
  },

  setUiSoundEnabled(enabled: boolean): void {
    try {
      localStorage.setItem(
        STORAGE_KEY_UI_SOUND_ENABLED,
        enabled ? 'true' : 'false'
      );
    } catch {}
    try {
      window.dispatchEvent(new Event('bandsprint_ui_sound_changed'));
    } catch {}
    if (loadedModule) {
      loadedModule.audioManager.setUiSoundEnabled(enabled);
    } else if (enabled) {
      // Explicit opt-in: warm the engine now so the confirming click
      // and later nav clicks are instant. Turning sounds off never
      // downloads anything.
      void loadAudioManager()
        .then((mod) => mod.audioManager.setUiSoundEnabled(true))
        .catch(() => {});
    }
  },

  playUiClick(variant: 'soft' | 'tab' | 'toggle' | 'check' = 'soft'): void {
    if (loadedModule) {
      loadedModule.audioManager.playUiClick(variant);
      return;
    }
    // Off by default: without the opt-in this is a silent no-op and
    // the audio chunk is never fetched for a nav click.
    if (!readUiSoundPreference()) return;
    void loadAudioManager()
      .then((mod) => mod.audioManager.playUiClick(variant))
      .catch(() => {});
  },

  /**
   * Route-change teardown. Runs the real force kill only when audio
   * could be sounding; otherwise skips the download entirely.
   */
  killAllAudioOnRouteChange(): void {
    if (loadedModule) {
      loadedModule.audioManager.killAllAudio(null, { force: true });
      return;
    }
    let sounding = false;
    try {
      sounding = getActivePlaybackOwner() !== null;
    } catch {}
    if (!sounding && typeof window !== 'undefined') {
      try {
        const synth = window.speechSynthesis;
        sounding = Boolean(synth && (synth.speaking || synth.pending));
      } catch {}
    }
    if (!sounding && typeof document !== 'undefined') {
      try {
        sounding = Array.from(document.querySelectorAll('audio')).some(
          (el) => !el.paused && !el.ended
        );
      } catch {}
    }
    if (!sounding) return;
    // Something is sounding, so the engine chunk is already in the
    // browser; this import resolves from cache and the full
    // owner-aware kill (abort, stop, bookkeeping) runs as before.
    void loadAudioManager()
      .then((mod) => mod.audioManager.killAllAudio(null, { force: true }))
      .catch(() => {
        try {
          window.speechSynthesis?.cancel();
        } catch {}
      });
  }
};
