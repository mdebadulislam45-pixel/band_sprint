import React from 'react';
import { ArrowRight, Volume2, VolumeX } from 'lucide-react';

export interface BarnabyMicroBubbleProps {
  text: string | null;
  visible: boolean;
  performanceEmote: { label: string; lab?: string } | null;
  action: { label: string; route: string } | null;
  isSpeakingCue: boolean;
  voiceLabel?: string | null;
  onActionNavigate: (route: string) => void;
  onToggleSpeakCue: () => void;
}

export const BarnabyMicroBubble: React.FC<BarnabyMicroBubbleProps> = ({
  text,
  visible,
  performanceEmote,
  action,
  isSpeakingCue,
  voiceLabel = null,
  onActionNavigate,
  onToggleSpeakCue,
}) => (
  <div
    data-testid="floating-barnaby-micro-bubble"
    aria-live="polite"
    className={`pointer-events-none fixed right-3 bottom-[174px] md:right-5 md:bottom-[130px] max-w-[calc(100vw-24px)] z-30 transition-all duration-300 ease-out ${
      visible ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-1.5 scale-95'
    }`}
  >
    {text && (
      <div className="bg-white dark:bg-[#11201E] text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-medium px-3.5 py-2.5 rounded-2xl shadow-lg border border-[#134E41]/18 dark:border-[#1F8A70]/35 max-w-full sm:max-w-[288px] flex items-center gap-2 pointer-events-auto">
        <div className="min-w-0 flex-1 space-y-1">
          {performanceEmote && (
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#F4A62A]">
              {performanceEmote.label}
              {performanceEmote.lab ? ` · ${performanceEmote.lab}` : ''}
            </div>
          )}
          <span className="leading-snug break-words block">{text}</span>
          {voiceLabel && (
            <div
              data-testid="barnaby-bubble-voice-label"
              className="text-[10px] font-mono text-[#566664] dark:text-slate-400 truncate"
            >
              {voiceLabel}
            </div>
          )}
          {action && (
            <button
              type="button"
              data-no-drag="true"
              onClick={(e) => {
                e.stopPropagation();
                onActionNavigate(action.route);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C45] dark:text-[#F4A62A] hover:underline cursor-pointer"
            >
              <span>{action.label}</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
        <button
          type="button"
          data-no-drag="true"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSpeakCue();
          }}
          aria-label={isSpeakingCue ? 'Stop Barnaby voice' : 'Listen to Barnaby'}
          title={isSpeakingCue ? 'Stop Barnaby voice' : 'Tap to hear Barnaby'}
          className={`p-1 rounded-full transition-colors cursor-pointer shrink-0 ${
            isSpeakingCue
              ? 'bg-[#134E41]/15 text-[#134E41] dark:bg-[#10B981]/25 dark:text-[#6EE7B7]'
              : 'text-[#566664] hover:text-[#134E41] dark:hover:text-[#F59E0B]'
          }`}
        >
          {isSpeakingCue ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
        </button>
      </div>
    )}
  </div>
);
