import React, { useRef, useState } from 'react';
import { Upload, Link2, CheckCircle2, X, ChevronDown, ChevronUp } from 'lucide-react';
import {
  OfficialAudioEntry,
  clearOfficialAudio,
  isValidExternalAudioUrl,
  setOfficialAudioFile,
  setOfficialAudioUrl,
} from '../../utils/officialAudioStore';

interface OfficialAudioAttachBarProps {
  storageKey: string;
  currentEntry: OfficialAudioEntry | null;
  onChange: (next: OfficialAudioEntry | null) => void;
  disabled?: boolean;
  compact?: boolean;
  onNotify?: (msg: string) => void;
}

export const OfficialAudioAttachBar: React.FC<OfficialAudioAttachBarProps> = ({
  storageKey,
  currentEntry,
  onChange,
  disabled = false,
  compact = false,
  onNotify,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type && !file.type.startsWith('audio/')) {
      setUrlError('Please choose an audio file (.mp3, .wav, .m4a, .ogg).');
      return;
    }
    const entry = setOfficialAudioFile(storageKey, file);
    setUrlError(null);
    setIsOpen(false);
    onChange(entry);
    onNotify?.(`Official audio attached: ${file.name}`);
  };

  const handleSaveUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!isValidExternalAudioUrl(trimmed)) {
      setUrlError('Enter a valid https:// or http:// audio link (e.g. direct .mp3 URL).');
      return;
    }
    const saved = setOfficialAudioUrl(storageKey, trimmed);
    if (!saved) {
      setUrlError('Could not save that audio link.');
      return;
    }
    setUrlInput('');
    setUrlError(null);
    setIsOpen(false);
    onChange(saved);
    onNotify?.(`Official audio link saved: ${saved.label}`);
  };

  const handleRemove = () => {
    clearOfficialAudio(storageKey);
    onChange(null);
    onNotify?.('Switched back to Studio Multi-Voice audio.');
  };

  return (
    <div className={compact ? 'space-y-2' : 'space-y-2 pt-1'}>
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/mp4,audio/x-m4a,audio/webm"
        onChange={handleFileChange}
        className="hidden"
      />

      <div className="flex flex-wrap items-center gap-2">
        {currentEntry ? (
          <div className="inline-flex items-center gap-2 min-h-[38px] px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 text-xs font-semibold max-w-full">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span className="truncate max-w-[210px]" title={currentEntry.label}>
              Official Audio: {currentEntry.label}
            </span>
            {!disabled && (
              <button
                type="button"
                onClick={handleRemove}
                aria-label="Remove attached official audio"
                className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-md hover:bg-emerald-200/70 dark:hover:bg-emerald-900/70 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setIsOpen((v) => !v)}
            data-testid="attach-official-audio-toggle"
            className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-[#F7F9F8] dark:bg-[#0B1514] hover:border-[#0F4C45] dark:hover:border-[#F4A62A] text-xs font-semibold text-[#0F4C45] dark:text-[#F4A62A] transition disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-[#F4A62A] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 shrink-0" />
            <span>Attach Official Audio</span>
            {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        )}

        {currentEntry && !disabled && (
          <button
            type="button"
            onClick={() => setIsOpen((v) => !v)}
            className="min-h-[36px] px-2 rounded-md text-xs font-semibold text-[#0F4C45] dark:text-[#F4A62A] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-[#F4A62A] cursor-pointer"
          >
            Change
          </button>
        )}
      </div>

      {isOpen && !disabled && (
        <div className="rounded-xl border border-[#D3DDDA] dark:border-[#1F8A70]/35 bg-[#F7F9F8] dark:bg-[#0B1514] p-3.5 space-y-3 text-xs">
          <p className="text-[11px] text-[#566664] dark:text-slate-300 leading-relaxed">
            Copyrighted official IELTS recordings cannot be bundled directly. Attach your own
            licensed MP3/WAV file (this session) or paste an authorized HTTPS audio URL (saved on this device).
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] sm:min-h-[36px] px-3.5 py-2 rounded-lg bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold inline-flex items-center gap-1.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] focus-visible:ring-offset-1 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Audio File</span>
            </button>
          </div>

          <form onSubmit={handleSaveUrl} className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1 min-w-0">
              <Link2 className="w-3.5 h-3.5 text-[#566664] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="url"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (urlError) setUrlError(null);
                }}
                placeholder="https://example.com/your-licensed-part1.mp3"
                className="w-full min-h-[40px] sm:min-h-[36px] pl-9 pr-3 py-2 rounded-lg border border-[#D3DDDA] dark:border-[#1F8A70]/40 bg-white dark:bg-[#11201E] text-[#0E1F1E] dark:text-slate-100 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-[#F4A62A]"
              />
            </div>
            <button
              type="submit"
              className="min-h-[40px] sm:min-h-[36px] px-3.5 py-2 rounded-lg border border-[#0F4C45] text-[#0F4C45] dark:border-[#F4A62A] dark:text-[#F4A62A] text-xs font-bold hover:bg-[#0F4C45]/5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C45] dark:focus-visible:ring-[#F4A62A] cursor-pointer shrink-0"
            >
              Use URL
            </button>
          </form>

          {urlError && (
            <p className="text-[11px] text-rose-700 dark:text-rose-300 font-medium">{urlError}</p>
          )}
        </div>
      )}
    </div>
  );
};
