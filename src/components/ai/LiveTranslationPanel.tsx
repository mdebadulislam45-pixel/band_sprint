import React, { useEffect, useRef, useState } from 'react';
import {
  Languages,
  Mic,
  Square,
  Volume2,
  AlertCircle,
  Trash2,
  ArrowRightLeft,
} from 'lucide-react';
import {
  createGaplessPcmPlayer,
  startMicPcmCapture,
  type GaplessPcmPlayer,
  type MicPcmController,
} from '../../utils/livePcmAudio';
import { getStoredSessionToken } from '../../services/authService';

interface TranslationTurn {
  id: string;
  inputText: string;
  translatedText: string;
}

interface LiveTranslationPanelProps {
  onShowToast?: (msg: string) => void;
  onVoiceActivityChange?: (active: boolean) => void;
}

const TARGET_LANGUAGES = [
  { code: 'bn', label: 'Bengali (বাংলা)' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Spanish (Español)' },
  { code: 'fr', label: 'French (Français)' },
  { code: 'de', label: 'German (Deutsch)' },
  { code: 'ar', label: 'Arabic (العربية)' },
  { code: 'hi', label: 'Hindi (हिन्दी)' },
  { code: 'ja', label: 'Japanese (日本語)' },
];

const VOICE_MODES = [
  { id: 'mirror', label: 'Mirror Speaker Voice (Default)' },
  { id: 'Kore', label: 'Kore · Libby (British)' },
  { id: 'Zephyr', label: 'Zephyr · Jenny (American)' },
  { id: 'Fenrir', label: 'Fenrir · William (Australian)' },
  { id: 'Puck', label: 'Puck · Barnaby (companion)' },
  { id: 'Charon', label: 'Charon · Arthur (British examiner)' },
];

export const LiveTranslationPanel: React.FC<LiveTranslationPanelProps> = ({
  onShowToast,
  onVoiceActivityChange,
}) => {
  const [targetLang, setTargetLang] = useState('en');
  const [voiceMode, setVoiceMode] = useState('mirror');
  const [status, setStatus] = useState<'idle' | 'connecting' | 'live'>('idle');
  const [outputSpeaking, setOutputSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [turns, setTurns] = useState<TranslationTurn[]>([]);
  const [activeTurn, setActiveTurn] = useState<{ input: string; output: string }>({
    input: '',
    output: '',
  });

  const wsRef = useRef<WebSocket | null>(null);
  const micRef = useRef<MicPcmController | null>(null);
  const playerRef = useRef<GaplessPcmPlayer | null>(null);
  const isLiveRef = useRef(false);
  const generationRef = useRef(0);
  const outputSpeakingRef = useRef(false);
  const outputEndedAtRef = useRef(0);
  const activeTurnRef = useRef<{ input: string; output: string }>({ input: '', output: '' });

  useEffect(() => {
    onVoiceActivityChange?.(status === 'live' || outputSpeaking);
  }, [status, outputSpeaking, onVoiceActivityChange]);

  const commitTurnIfNonEmpty = () => {
    const cur = activeTurnRef.current;
    if (cur.input.trim() || cur.output.trim()) {
      setTurns((prev) => [
        ...prev,
        {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          inputText: cur.input.trim(),
          translatedText: cur.output.trim(),
        },
      ]);
    }
    activeTurnRef.current = { input: '', output: '' };
    setActiveTurn({ input: '', output: '' });
  };

  const stopTranslation = async () => {
    generationRef.current += 1;
    isLiveRef.current = false;
    setStatus('idle');
    setMicLevel(0);
    commitTurnIfNonEmpty();

    if (micRef.current) {
      await micRef.current.stop();
      micRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {}
      wsRef.current = null;
    }
    if (playerRef.current) {
      await playerRef.current.dispose();
      playerRef.current = null;
    }
    setOutputSpeaking(false);
  };

  useEffect(() => {
    return () => {
      void stopTranslation();
    };
  }, []);

  const startTranslation = async () => {
    if (status !== 'idle') return;
    const generation = ++generationRef.current;
    // Auth before mic: no token, no socket, no microphone.
    if (!getStoredSessionToken()) {
      setErrorMsg('Please sign in to use live voice. Your microphone was not started.');
      return;
    }
    setErrorMsg(null);
    setStatus('connecting');

    try {
      const player = createGaplessPcmPlayer({
        onPlaybackChange: (playing) => {
          outputSpeakingRef.current = playing;
          if (!playing) outputEndedAtRef.current = Date.now();
          if (generation === generationRef.current) setOutputSpeaking(playing);
        },
      });
      playerRef.current = player;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams({
        targetLang,
        voice: voiceMode,
      });
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live-translate?${qs.toString()}`);
      wsRef.current = ws;
      // Server requires auth before opening the Gemini session: send the
      // stored session token as the first frame (never in the URL).
      ws.onopen = () => {
        const token = getStoredSessionToken();
        if (token) ws.send(JSON.stringify({ type: 'auth', token }));
      };

      let resolveReady: (() => void) | null = null;
      let rejectReady: ((err: Error) => void) | null = null;
      const readyPromise = new Promise<void>((resolve, reject) => {
        resolveReady = resolve;
        rejectReady = reject;
      });
      ws.onmessage = (event) => {
        if (generation !== generationRef.current) return;
        let msg: any;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === 'ready') {
          resolveReady?.();
          setStatus('live');
          isLiveRef.current = true;
          const langLabel = TARGET_LANGUAGES.find((l) => l.code === msg.targetLang)?.label || msg.targetLang;
          onShowToast?.(`Live Speech Translator active → ${langLabel}`);
        } else if (msg.type === 'audio' && msg.data) {
          player.enqueueBase64(msg.data);
        } else if (msg.type === 'inputTranscript' && msg.text) {
          activeTurnRef.current = {
            ...activeTurnRef.current,
            input: `${activeTurnRef.current.input}${msg.text}`,
          };
          setActiveTurn({ ...activeTurnRef.current });
        } else if (msg.type === 'outputTranscript' && msg.text) {
          activeTurnRef.current = {
            ...activeTurnRef.current,
            output: `${activeTurnRef.current.output}${msg.text}`,
          };
          setActiveTurn({ ...activeTurnRef.current });
        } else if (msg.type === 'turnComplete') {
          commitTurnIfNonEmpty();
        } else if (msg.type === 'interrupted') {
          player.interrupt();
        } else if (msg.type === 'error') {
          rejectReady?.(new Error(msg.message || 'Live session was rejected.'));
          setErrorMsg(msg.message || 'Live translation encountered an error.');
        }
      };

      ws.onerror = () => {
        rejectReady?.(new Error('WebSocket connection failed.'));
        setErrorMsg('WebSocket translation stream failed.');
        void stopTranslation();
      };

      ws.onclose = () => {
        if (isLiveRef.current) {
          void stopTranslation();
        } else {
          setStatus('idle');
        }
      };

      // Mic starts only after the server confirms auth + upstream
      // session ('ready') — never on socket open alone.
      await Promise.race([
        readyPromise,
        new Promise<never>((_resolve, reject) =>
          window.setTimeout(() => reject(new Error('Connection timed out')), 15000)
        ),
      ]);
      if (generation !== generationRef.current) {
        try { ws.close(); } catch {}
        await player.dispose().catch(() => {});
        return;
      }

      const mic = await startMicPcmCapture({
        onLevel: (rms) => {
          if (generation === generationRef.current) setMicLevel(rms);
        },
        onError: (message) => {
          if (generation === generationRef.current) {
            setErrorMsg(message);
            void stopTranslation();
          }
        },
        onChunkBase64: (base64) => {
          if (generation !== generationRef.current) return;
          // Echo guard: never feed the translated output back into the
          // translator. Mic frames are held while output plays + tail.
          if (outputSpeakingRef.current) return;
          if (Date.now() - outputEndedAtRef.current < 400) return;
          if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 262_144) {
            ws.send(JSON.stringify({ audio: base64 }));
          }
        },
      });
      if (generation !== generationRef.current) {
        await mic.stop();
        return;
      }
      micRef.current = mic;
    } catch (err: any) {
      if (generation !== generationRef.current) return;
      setErrorMsg(err?.message || 'Could not start speech-to-speech translator.');
      await stopTranslation();
    }
  };

  const selectedLanguageLabel =
    TARGET_LANGUAGES.find((l) => l.code === targetLang)?.label || targetLang;

  return (
    <div className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7FAF9] dark:bg-[#0D1A18] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0F4C45] text-[#F4A62A] flex items-center justify-center shrink-0">
            <Languages className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-extrabold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Live Speech-to-Speech Translator
              </h2>
              <span className="px-2 py-0.5 rounded bg-[#0F4C45]/10 dark:bg-[#4DB6A4]/15 text-[#0F4C45] dark:text-[#4DB6A4] font-mono text-[11px] font-bold">
                Live translation
              </span>
            </div>
            <p className="text-xs text-[#566664] dark:text-[#96B0AC]">
              Speak naturally in <span lang="bn">বাংলা</span> or any language to hear instant spoken translation + dual transcripts.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={status === 'idle' ? startTranslation : () => void stopTranslation()}
          disabled={status === 'connecting'}
          className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition ${
            status === 'live'
              ? 'bg-rose-600 hover:bg-rose-700 text-white'
              : 'bg-[#0F4C45] hover:bg-[#0B3A35] text-white disabled:opacity-60'
          }`}
        >
          {status === 'live' ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop Interpreter</span>
            </>
          ) : status === 'connecting' ? (
            <span>Connecting...</span>
          ) : (
            <>
              <Mic className="w-4 h-4 text-[#F4A62A]" />
              <span>Start Live Interpreter</span>
            </>
          )}
        </button>
      </div>

      {/* Config */}
      <div className="px-5 py-3 border-b border-[#D3DDDA] dark:border-[#1E3330] grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-[#566664] dark:text-[#96B0AC]">
            Target Output Language
          </span>
          <select
            value={targetLang}
            disabled={status !== 'idle'}
            onChange={(e) => setTargetLang(e.target.value)}
            className="w-full min-h-[38px] px-3 rounded-lg border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7FAF9] dark:bg-[#0B1514] text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1] disabled:opacity-60"
          >
            {TARGET_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-[#566664] dark:text-[#96B0AC]">
            Translated voice ({VOICE_MODES.length - 1} voices + Mirror mode)
          </span>
          <select
            value={voiceMode}
            disabled={status !== 'idle'}
            onChange={(e) => setVoiceMode(e.target.value)}
            className="w-full min-h-[38px] px-3 rounded-lg border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7FAF9] dark:bg-[#0B1514] text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1] disabled:opacity-60"
          >
            {VOICE_MODES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Body */}
      <div className="p-5 space-y-4">
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#F7FAF9] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330]">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                outputSpeaking
                  ? 'bg-[#F4A62A] text-[#0E1F1E]'
                  : status === 'live'
                  ? 'bg-[#0F4C45] text-white'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
              }`}
            >
              {outputSpeaking ? <Volume2 className="w-4 h-4" /> : <ArrowRightLeft className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                {status === 'live'
                  ? outputSpeaking
                    ? `Speaking ${selectedLanguageLabel} translation...`
                    : `Auto-detecting speech → translating live to ${selectedLanguageLabel}`
                  : 'Practice expressing Bangla thoughts as spoken Academic English, or translate English to Bangla live'}
              </div>
              <div className="mt-1.5 w-48 sm:w-64 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[#0F4C45] dark:bg-[#4DB6A4] transition-all duration-75"
                  style={{ width: `${Math.round(micLevel * 100)}%` }}
                />
              </div>
            </div>
          </div>

          {turns.length > 0 && (
            <button
              type="button"
              onClick={() => setTurns([])}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-[#566664] hover:text-rose-600 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {/* Dual Pane Transcript */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#FAFCFB] dark:bg-[#0B1514] p-4 min-h-[210px] space-y-2.5">
            <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#566664] dark:text-[#96B0AC]">
              Spoken Input Transcript
            </div>
            {turns.length === 0 && !activeTurn.input ? (
              <p className="text-xs text-[#566664] dark:text-[#96B0AC] pt-8 text-center">
                What you say into your microphone will appear here.
              </p>
            ) : (
              <div className="space-y-2 text-xs text-[#0E1F1E] dark:text-[#EEF3F1]">
                {turns.map((t) => (
                  <p key={t.id} className="p-2.5 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA]/70 dark:border-[#1E3330]">
                    {t.inputText || '—'}
                  </p>
                ))}
                {activeTurn.input && (
                  <p className="p-2.5 rounded-lg bg-[#0F4C45]/10 text-[#0E1F1E] dark:text-[#EEF3F1]">
                    {activeTurn.input}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#FAFCFB] dark:bg-[#0B1514] p-4 min-h-[210px] space-y-2.5">
            <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#0F4C45] dark:text-[#4DB6A4]">
              Translated Voice Output ({selectedLanguageLabel})
            </div>
            {turns.length === 0 && !activeTurn.output ? (
              <p className="text-xs text-[#566664] dark:text-[#96B0AC] pt-8 text-center">
                Real-time spoken translation transcript appears here alongside 24kHz audio playback.
              </p>
            ) : (
              <div className="space-y-2 text-xs text-[#0E1F1E] dark:text-[#EEF3F1]">
                {turns.map((t) => (
                  <p key={t.id} className="p-2.5 rounded-lg bg-white dark:bg-[#11201E] border border-[#0F4C45]/30">
                    {t.translatedText || '—'}
                  </p>
                ))}
                {activeTurn.output && (
                  <p className="p-2.5 rounded-lg bg-[#F4A62A]/15 text-[#0E1F1E] dark:text-[#EEF3F1]">
                    {activeTurn.output}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
