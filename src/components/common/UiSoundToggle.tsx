import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { audioShell as audioManager } from '../../services/audioShell';

export const UI_SOUND_CHANGED_EVENT = 'bandsprint_ui_sound_changed';

/**
 * UI-sound opt-in toggle (Part D). Sounds are off by default; turning
 * them on here is the explicit opt-in. The gate in AudioManager still
 * silences them during CD exams, on listening routes and over any
 * playing audio — the label says so plainly.
 */
export const UiSoundToggle: React.FC<{ compact?: boolean; variant?: 'full' | 'header'; className?: string }> = ({ compact = false, variant = 'full', className = '' }) => {
  const [enabled, setEnabled] = useState<boolean>(() => audioManager.isUiSoundEnabled());

  useEffect(() => {
    const sync = () => setEnabled(audioManager.isUiSoundEnabled());
    window.addEventListener(UI_SOUND_CHANGED_EVENT, sync);
    return () => window.removeEventListener(UI_SOUND_CHANGED_EVENT, sync);
  }, []);

  const toggle = () => {
    const next = !enabled;
    audioManager.setUiSoundEnabled(next);
    setEnabled(next);
    // Keep every other toggle instance (header, dashboard card) in sync.
    window.dispatchEvent(new CustomEvent(UI_SOUND_CHANGED_EVENT));
    // Confirm audibly only when turning on (gate still applies).
    if (next) audioManager.playUiClick('toggle');
  };

  if (variant === 'header') {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={enabled ? 'UI sounds on. Turn off' : 'UI sounds off. Turn on'}
        title={enabled ? 'UI sounds on (never in exams or listening)' : 'UI sounds off'}
        data-testid="ui-sound-toggle-header"
        onClick={toggle}
        className="bs-touch bs-rounded-control inline-flex items-center justify-center bg-white dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/35 text-[#0E1F1E] dark:text-[#EEF3F1] transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4A62A]"
      >
        {enabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-[#566664] dark:text-slate-400" />}
      </button>
    );
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={enabled ? 'UI sounds on. Turn off' : 'UI sounds off. Turn on'}
      data-testid="ui-sound-toggle"
      onClick={toggle}
      className={`inline-flex items-center gap-2 min-h-[44px] px-3 py-2 bs-rounded-control ${className} border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-white dark:bg-[#0B1514] text-xs font-semibold text-[#0F4C45] dark:text-[#6EE7B7] hover:border-[#0F4C45]/50 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4A62A]`}
    >
      {enabled ? <Volume2 className="w-4 h-4 shrink-0" /> : <VolumeX className="w-4 h-4 shrink-0" />}
      <span className="flex-1 text-left leading-tight">
        UI sounds {enabled ? 'on' : 'off'}
        {!compact && (
          <span className="block text-[10px] font-medium text-[#566664] dark:text-slate-400">
            Never in exams or listening
          </span>
        )}
      </span>
      <span
        aria-hidden="true"
        className={`relative w-9 h-5 rounded-full shrink-0 transition-colors ${enabled ? 'bg-[#0F4C45]' : 'bg-[#D3DDDA] dark:bg-slate-700'}`}
      >
        <span
          className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all motion-reduce:transition-none ${enabled ? 'left-[18px]' : 'left-0.5'}`}
        />
      </span>
    </button>
  );
};
