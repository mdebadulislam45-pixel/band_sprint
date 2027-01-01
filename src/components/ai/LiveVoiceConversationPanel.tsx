import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  Square,
  Volume2,
  AlertCircle,
  Send,
  Radio,
  Sparkles,
  Languages,
  Trash2,
} from 'lucide-react';
import {
  createGaplessPcmPlayer,
  startMicPcmCapture,
  type GaplessPcmPlayer,
  type MicPcmController,
} from '../../utils/livePcmAudio';
import { getStoredSessionToken } from '../../services/authService';

interface TranscriptEntry {
  id: string;
  speaker: 'you' | 'examiner';
  text: string;
}

interface LiveVoiceConversationPanelProps {
  onShowToast?: (msg: string) => void;
  onVoiceActivityChange?: (active: boolean) => void;
}

// Labels name the studio persona each voice belongs to (audit 6.4:
// Fenrir is Australian William, not a British examiner).
const VOICE_OPTIONS = [
  { id: 'Charon', label: 'Charon · Arthur (British examiner)' },
  { id: 'Aoede', label: 'Aoede · Clara (British examiner)' },
  { id: 'Fenrir', label: 'Fenrir · William (Australian)' },
  { id: 'Kore', label: 'Kore · Libby (British)' },
  { id: 'Zephyr', label: 'Zephyr · Jenny (American)' },
  { id: 'Puck', label: 'Puck · Barnaby (companion)' },
];

const PART_OPTIONS = [
  { id: '1', label: 'Part 1 · Interview' },
  { id: '2', label: 'Part 2 · Cue Card' },
  { id: '3', label: 'Part 3 · Discussion' },
  { id: 'coach', label: 'Free Fluency Coach' },
];

const THINKING_OPTIONS = [
  { id: 'minimal', label: 'Instant (MINIMAL)' },
  { id: 'low', label: 'Quick (LOW)' },
  { id: 'medium', label: 'Balanced (MEDIUM)' },
  { id: 'high', label: 'Deep Coach (HIGH)' },
];

export const LiveVoiceConversationPanel: React.FC<LiveVoiceConversationPanelProps> = ({
  onShowToast,
  onVoiceActivityChange,
}) => {
  const [voice, setVoice] = useState('Charon');
  const [part, setPart] = useState('1');
  const [thinking, setThinking] = useState('minimal');
  const [bilingualHint, setBilingualHint] = useState(true);

  const [status, setStatus] = useState<'idle' | 'connecting' | 'live'>('idle');
  const [examinerSpeaking, setExaminerSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [interactionState, setInteractionState] = useState<'idle' | 'in_progress'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [textNudge, setTextNudge] = useState('');
  const [entries, setEntries] = useState<TranscriptEntry[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const micRef = useRef<MicPcmController | null>(null);
  const playerRef = useRef<GaplessPcmPlayer | null>(null);
  const isLiveRef = useRef(false);
  const generationRef = useRef(0);
  const outputSpeakingRef = useRef(false);
  const outputEndedAtRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [entries]);

  useEffect(() => {
    onVoiceActivityChange?.(status === 'live' || examinerSpeaking);
  }, [status, examinerSpeaking, onVoiceActivityChange]);

  const appendTranscript = (speaker: 'you' | 'examiner', deltaText: string) => {
    if (!deltaText) return;
    setEntries((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.speaker === speaker) {
        return [
          ...prev.slice(0, -1),
          { ...last, text: `${last.text}${deltaText}` },
        ];
      }
      return [
        ...prev,
        { id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, speaker, text: deltaText },
      ];
    });
  };

  const stopSession = async () => {
    generationRef.current += 1;
    isLiveRef.current = false;
    setStatus('idle');
    setMicLevel(0);
    setInteractionState('idle');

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
    setExaminerSpeaking(false);
  };

  useEffect(() => {
    return () => {
      void stopSession();
    };
  }, []);

  const startSession = async () => {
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
          if (generation === generationRef.current) setExaminerSpeaking(playing);
        },
      });
      playerRef.current = player;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams({
        voice,
        part,
        thinking,
        bilingual: bilingualHint ? '1' : '0',
      });
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live-voice?${qs.toString()}`);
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
          onShowToast?.(`Live Speaking session ready (${msg.voice})`);
        } else if (msg.type === 'audio' && msg.data) {
          player.enqueueBase64(msg.data);
        } else if (msg.type === 'inputTranscript' && msg.text) {
          appendTranscript('you', msg.text);
        } else if (msg.type === 'outputTranscript' && msg.text) {
          appendTranscript('examiner', msg.text);
        } else if (msg.type === 'interrupted') {
          player.interrupt();
        } else if (msg.type === 'interactionStatus') {
          setInteractionState(msg.status === 'in_progress' ? 'in_progress' : 'idle');
        } else if (msg.type === 'error') {
          rejectReady?.(new Error(msg.message || 'Live session was rejected.'));
          setErrorMsg(msg.message || 'Live voice session encountered an error.');
        }
      };

      ws.onerror = () => {
        rejectReady?.(new Error('WebSocket connection failed.'));
        setErrorMsg('WebSocket connection failed. Verify the server is running and try again.');
        void stopSession();
      };

      ws.onclose = () => {
        if (isLiveRef.current) {
          void stopSession();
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
            void stopSession();
          }
        },
        onChunkBase64: (base64) => {
          if (generation !== generationRef.current) return;
          // Backpressure: drop frames rather than buffering unboundedly.
          if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 262_144) {
            ws.send(JSON.stringify({ audio: base64 }));
          }
        },
      });
      if (generation !== generationRef.current) {
        // Stopped/unmounted while mic permission was pending.
        await mic.stop();
        return;
      }
      micRef.current = mic;
    } catch (err: any) {
      if (generation !== generationRef.current) return;
      setErrorMsg(err?.message || 'Could not start live microphone session.');
      await stopSession();
    }
  };

  const handleSendTextNudge = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = textNudge.trim();
    if (!cleaned || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ text: cleaned }));
    appendTranscript('you', cleaned);
    setTextNudge('');
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] overflow-hidden">
      {/* Header Bar */}
      <div className="px-5 py-4 border-b border-[#D3DDDA] dark:border-[#1E3330] flex flex-wrap items-center justify-between gap-3 bg-[#F7FAF9] dark:bg-[#0D1A18]">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0F4C45] text-[#F4A62A] flex items-center justify-center shrink-0">
            <Radio className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-extrabold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Real-Time Live Voice Examiner
              </h2>
              <span className="px-2 py-0.5 rounded bg-[#0F4C45]/10 dark:bg-[#4DB6A4]/15 text-[#0F4C45] dark:text-[#4DB6A4] font-mono text-[11px] font-bold">
                Live voice
              </span>
            </div>
            <p className="text-xs text-[#566664] dark:text-[#96B0AC]">
              Full-duplex 16kHz/24kHz audio conversation with natural interruption &amp; live transcripts.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {status === 'live' && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              {examinerSpeaking
                ? 'Examiner Speaking'
                : interactionState === 'in_progress'
                ? 'Reasoning...'
                : 'Listening'}
            </span>
          )}
          <button
            type="button"
            onClick={status === 'idle' ? startSession : () => void stopSession()}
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
                <span>End Live Session</span>
              </>
            ) : status === 'connecting' ? (
              <span>Connecting Audio...</span>
            ) : (
              <>
                <Mic className="w-4 h-4 text-[#F4A62A]" />
                <span>Start Live Voice</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Controls Strip */}
      <div className="px-5 py-3 border-b border-[#D3DDDA] dark:border-[#1E3330] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-white dark:bg-[#11201E]">
        <label className="space-y-1">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-[#566664] dark:text-[#96B0AC]">
            Gemini Live examiner voice ({VOICE_OPTIONS.length})
          </span>
          <select
            value={voice}
            disabled={status !== 'idle'}
            onChange={(e) => setVoice(e.target.value)}
            className="w-full min-h-[38px] px-3 rounded-lg border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7FAF9] dark:bg-[#0B1514] text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1] disabled:opacity-60"
          >
            {VOICE_OPTIONS.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-[#566664] dark:text-[#96B0AC]">
            IELTS Session Mode
          </span>
          <select
            value={part}
            disabled={status !== 'idle'}
            onChange={(e) => setPart(e.target.value)}
            className="w-full min-h-[38px] px-3 rounded-lg border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7FAF9] dark:bg-[#0B1514] text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1] disabled:opacity-60"
          >
            {PART_OPTIONS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-[#566664] dark:text-[#96B0AC]">
            Live Thinking Depth
          </span>
          <select
            value={thinking}
            disabled={status !== 'idle'}
            onChange={(e) => setThinking(e.target.value)}
            className="w-full min-h-[38px] px-3 rounded-lg border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7FAF9] dark:bg-[#0B1514] text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1] disabled:opacity-60"
          >
            {THINKING_OPTIONS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>

        <div className="flex items-end">
          <button
            type="button"
            disabled={status !== 'idle'}
            onClick={() => setBilingualHint((prev) => !prev)}
            className={`w-full min-h-[38px] px-3 rounded-lg border text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60 ${
              bilingualHint
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                : 'bg-[#F7FAF9] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1E3330] text-[#566664] dark:text-[#96B0AC]'
            }`}
          >
            <Languages className="w-4 h-4 text-amber-600" />
            <span className="whitespace-nowrap"><span lang="bn">বাংলা</span> Clarifications: {bilingualHint ? 'ON' : 'OFF'}</span>
          </button>
        </div>
      </div>

      {/* Live Waveform Meter + Transcript */}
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
              className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition ${
                examinerSpeaking
                  ? 'bg-[#F4A62A] text-[#0E1F1E]'
                  : status === 'live'
                  ? 'bg-[#0F4C45] text-white'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
              }`}
            >
              {examinerSpeaking ? <Volume2 className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                {status === 'live'
                  ? examinerSpeaking
                    ? 'Examiner audio playing (speak anytime to interrupt)'
                    : 'Microphone streaming 16kHz PCM audio'
                  : 'Press Start Live Voice to begin real-time IELTS Speaking dialogue'}
              </div>
              <div className="mt-1.5 w-48 sm:w-64 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[#0F4C45] dark:bg-[#4DB6A4] transition-all duration-75"
                  style={{ width: `${Math.round(micLevel * 100)}%` }}
                />
              </div>
            </div>
          </div>

          {entries.length > 0 && (
            <button
              type="button"
              onClick={() => setEntries([])}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-[#566664] hover:text-rose-600 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Log</span>
            </button>
          )}
        </div>

        <div
          ref={scrollRef}
          className="h-64 overflow-y-auto rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#FAFCFB] dark:bg-[#0B1514] p-4 space-y-3"
        >
          {entries.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-xs text-[#566664] dark:text-[#96B0AC] space-y-2">
              <Sparkles className="w-6 h-6 text-[#F4A62A]" />
              <p className="max-w-md">
                Live input and examiner output transcriptions appear here in real time while voice audio plays automatically.
              </p>
            </div>
          ) : (
            entries.map((entry) => (
              <div
                key={entry.id}
                className={`flex ${entry.speaker === 'you' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    entry.speaker === 'you'
                      ? 'bg-[#0F4C45] text-white'
                      : 'bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] text-[#0E1F1E] dark:text-[#EEF3F1]'
                  }`}
                >
                  <div className="text-[10px] font-mono uppercase opacity-75 mb-1">
                    {entry.speaker === 'you' ? 'Candidate (Mic)' : `Examiner (${voice})`}
                  </div>
                  <p className="whitespace-pre-wrap">{entry.text}</p>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Optional text prompt during active live session */}
        <form onSubmit={handleSendTextNudge} className="flex items-center gap-2">
          <input
            type="text"
            value={textNudge}
            disabled={status !== 'live'}
            onChange={(e) => setTextNudge(e.target.value)}
            placeholder={
              status === 'live'
                ? 'Optional: type a Part 2 cue card topic or prompt to inject into the live voice session...'
                : 'Start Live Voice first to speak or send live topic prompts'
            }
            className="flex-1 min-h-[40px] px-3.5 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-white dark:bg-[#0B1514] text-xs text-[#0E1F1E] dark:text-[#EEF3F1] disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={status !== 'live' || !textNudge.trim()}
            className="min-h-[40px] px-4 rounded-xl bg-[#0F4C45] hover:bg-[#0B3A35] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send Cue</span>
          </button>
        </form>
      </div>
    </div>
  );
};
