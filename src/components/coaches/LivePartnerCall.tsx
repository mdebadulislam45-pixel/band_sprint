import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Send, Sparkles } from 'lucide-react';
import { correctAnswer, type PartnerCorrection, type SpeakingPartner, type PartnerMode, type Difficulty } from '../../utils/speakingPartners';
import { LiveTranscript, liveCallUrl, partnerKickoff, formatCallTimer, shouldCorrect, loadExplainLang, langSwitchInstruction, EXPLAIN_LANG_KEY, type CallStatus, type LiveTurn, type ExplainLang } from '../../utils/livePartnerCall';
import { createGaplessPcmPlayer, startMicPcmCapture, type GaplessPcmPlayer, type MicPcmController } from '../../utils/livePcmAudio';
import { getStoredSessionToken } from '../../services/authService';
import { PartnerAvatar } from './PartnerAvatar';

/**
 * Real-time voice call with a speaking partner: select partner → tap call →
 * just speak. Full-duplex Gemini Live (mic PCM stream up, partner audio
 * stream down), barge-in, live transcript both ways, correction card after
 * each completed answer, ask-by-text during the call. Any failure falls
 * back to the turn-based chat below — never a dead end.
 */
export const LivePartnerCall: React.FC<{
  partner: SpeakingPartner; mode: PartnerMode; difficulty: Difficulty;
  onShowToast: (m: string) => void;
}> = ({ partner, mode, difficulty, onShowToast }) => {
  const [status, setStatus] = useState<CallStatus>('idle');
  const [partnerSpeaking, setPartnerSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [turns, setTurns] = useState<LiveTurn[]>([]);
  const [corrections, setCorrections] = useState<PartnerCorrection[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [askText, setAskText] = useState('');
  const [explainLang, setExplainLang] = useState<ExplainLang>(() => {
    try { return loadExplainLang(window.localStorage); } catch { return 'auto'; }
  });
  const switchLang = (lang: ExplainLang) => {
    setExplainLang(lang);
    try { window.localStorage.setItem(EXPLAIN_LANG_KEY, lang); } catch {}
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ text: langSwitchInstruction(lang) }));
    }
    onShowToast(lang === 'bn' ? 'Explanation: Bangla + English practice' : lang === 'en' ? 'Explanation: English only' : 'Explanation: auto (match you)');
  };
  const wsRef = useRef<WebSocket | null>(null);
  const micRef = useRef<MicPcmController | null>(null);
  const playerRef = useRef<GaplessPcmPlayer | null>(null);
  const transcriptRef = useRef(new LiveTranscript());
  const generationRef = useRef(0);
  const mutedRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }); }, [turns, corrections]);
  useEffect(() => {
    if (status !== 'live') return;
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [status]);
  // Switching partner/mode ends any live call — new call, new voice/personality.
  useEffect(() => { void endCall(); setTurns([]); setCorrections([]); transcriptRef.current = new LiveTranscript(); setSeconds(0); setError(null); setStatus('idle'); }, [partner.id, mode, difficulty]);
  useEffect(() => () => { void endCall(); }, []);

  const endCall = async () => {
    generationRef.current += 1;
    setPartnerSpeaking(false); setMicLevel(0);
    if (micRef.current) { await micRef.current.stop().catch(() => {}); micRef.current = null; }
    if (wsRef.current) { try { wsRef.current.close(); } catch {} wsRef.current = null; }
    if (playerRef.current) { await playerRef.current.dispose().catch(() => {}); playerRef.current = null; }
  };

  const failToFallback = (message: string) => {
    setError(`${message} Use the chat below instead — same partner, same corrections.`);
    setStatus('fallback');
    void endCall();
  };

  const startCall = async () => {
    if (status === 'connecting' || status === 'live') return;
    const generation = ++generationRef.current;
    setError(null); setStatus('connecting'); setSeconds(0);
    transcriptRef.current = new LiveTranscript(); setTurns([]); setCorrections([]);
    try {
      const player = createGaplessPcmPlayer({
        onPlaybackChange: (playing) => { if (generation === generationRef.current) setPartnerSpeaking(playing); },
      });
      playerRef.current = player;
      const ws = new WebSocket(liveCallUrl(window.location, { partnerId: partner.id, mode, difficulty, lang: explainLang }));
      wsRef.current = ws;
      let resolveReady: (() => void) | null = null;
      let rejectReady: ((e: Error) => void) | null = null;
      const ready = new Promise<void>((res, rej) => { resolveReady = res; rejectReady = rej; });
      ws.onopen = () => {
        const token = getStoredSessionToken();
        if (token) ws.send(JSON.stringify({ type: 'auth', token }));
      };
      ws.onmessage = (event) => {
        if (generation !== generationRef.current) return;
        let msg: any; try { msg = JSON.parse(event.data); } catch { return; }
        if (msg.type === 'ready') {
          resolveReady?.(); setStatus('live');
          onShowToast(`${partner.name} is on the call — just speak. Interrupt anytime.`);
          ws.send(JSON.stringify({ text: partnerKickoff(partner.name, mode) }));
        } else if (msg.type === 'audio' && msg.data) {
          player.enqueueBase64(msg.data);
        } else if (msg.type === 'inputTranscript' && msg.text) {
          setTurns(transcriptRef.current.append('you', msg.text));
        } else if (msg.type === 'outputTranscript' && msg.text) {
          setTurns(transcriptRef.current.append('partner', msg.text));
        } else if (msg.type === 'interrupted') {
          player.interrupt(); setPartnerSpeaking(false); // barge-in: stop partner audio now
        } else if (msg.type === 'turnComplete') {
          const userText = transcriptRef.current.takePendingUserText();
          if (shouldCorrect(userText)) {
            setCorrections((prev) => [...prev, correctAnswer(partner, userText, true)]);
          }
        } else if (msg.type === 'error') {
          rejectReady?.(new Error(msg.message || 'Live call was rejected.'));
          if (generation === generationRef.current) failToFallback(msg.message || 'Live call failed.');
        }
      };
      ws.onerror = () => { rejectReady?.(new Error('Connection failed.')); };
      ws.onclose = (e) => {
        if (generation !== generationRef.current) return;
        rejectReady?.(new Error(e.code === 4401 ? 'Please sign in once, then start the call.' : 'Call disconnected.'));
        setStatus((s) => (s === 'live' ? 'ended' : s));
        setPartnerSpeaking(false);
      };
      await Promise.race([ready, new Promise<never>((_, rej) => window.setTimeout(() => rej(new Error('Connection timed out.')), 20000))]);
      if (generation !== generationRef.current) return;
      const mic = await startMicPcmCapture({
        onLevel: (rms) => { if (generation === generationRef.current) setMicLevel(mutedRef.current ? 0 : rms); },
        onError: (m) => { if (generation === generationRef.current) failToFallback(m); },
        onChunkBase64: (base64) => {
          if (generation !== generationRef.current || mutedRef.current) return;
          if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 262_144) {
            ws.send(JSON.stringify({ audio: base64 }));
          }
        },
      });
      if (generation !== generationRef.current) { await mic.stop(); return; }
      micRef.current = mic;
    } catch (err: any) {
      if (generation === generationRef.current) failToFallback(err?.message || 'Could not start the live call.');
    }
  };

  const ask = () => {
    const text = askText.trim();
    if (!text || wsRef.current?.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ text }));
    setTurns(transcriptRef.current.append('you', text));
    setAskText('');
  };

  const live = status === 'live';
  return (
    <div className="rounded-2xl border-2 border-[#0F4C45]/30 dark:border-[#F4A62A]/30 bg-[#F7FAF9] dark:bg-[#0B1514] p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-4">
        <PartnerAvatar partnerId={partner.id} name={partner.name} size={92}
          state={live ? (partnerSpeaking ? 'speaking' : 'listening') : 'idle'} />
        <div className="min-w-0 flex-1">
          <p className="font-extrabold text-slate-900 dark:text-white">{partner.name}</p>
          <p className="text-xs text-[#0F4C45] dark:text-[#F4A62A] font-semibold">{partner.title} · {partner.accent} voice · real-time call</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1" aria-live="polite">
            {status === 'idle' && `Tap call and just speak — ${partner.name.replace(/^(Dr\.?|Prof\.?|Professor|Mr\.?|Mrs\.?|Ms\.?)\s+/i,'').split(' ')[0]} answers in real time, you can interrupt anytime.`}
            {status === 'connecting' && 'Connecting… allow microphone if asked.'}
            {live && (partnerSpeaking ? `${partner.name} is speaking — talk to interrupt` : muted ? 'You are muted' : 'Listening… speak now')}
            {status === 'ended' && 'Call ended. Start again anytime.'}
            {status === 'fallback' && 'Live call unavailable right now.'}
          </p>
          {live && (
            <div className="mt-2 flex items-center gap-2">
              <span className="text-xs font-mono font-bold">{formatCallTimer(seconds)}</span>
              <span className="h-1.5 w-32 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                <span className="block h-full bg-[#0F4C45] dark:bg-[#4DB6A4] transition-all duration-75" style={{ width: `${Math.round(micLevel * 100)}%` }} />
              </span>
            </div>
          )}
        </div>
        <div className="flex gap-2">
          {live && (
            <button type="button" aria-pressed={muted}
              onClick={() => { mutedRef.current = !muted; setMuted(!muted); }}
              className="min-h-[48px] px-4 rounded-full border border-[#0F4C45] text-[#0F4C45] dark:text-[#F4A62A] text-xs font-bold inline-flex items-center gap-2 cursor-pointer">
              {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />} {muted ? 'Unmute' : 'Mute'}
            </button>
          )}
          {live || status === 'connecting' ? (
            <button type="button" onClick={() => { void endCall(); setStatus('ended'); }}
              className="min-h-[48px] px-5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer">
              <PhoneOff className="w-4 h-4" /> End call
            </button>
          ) : (
            <button type="button" onClick={() => void startCall()}
              className="min-h-[48px] px-5 rounded-full bg-[#0F4C45] hover:bg-[#0B3833] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer">
              <Phone className="w-4 h-4" /> Call {partner.name.replace(/^(Dr\.?|Prof\.?|Professor|Mr\.?|Mrs\.?|Ms\.?)\s+/i,'').split(' ')[0]}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Explanation language">
        <span className="text-[11px] font-bold text-slate-500">Explain in:</span>
        {([['auto', 'Auto'], ['bn', 'বাংলা + English'], ['en', 'English only']] as [ExplainLang, string][]).map(([v, label]) => (
          <button key={v} type="button" aria-pressed={explainLang === v} onClick={() => switchLang(v)}
            className={`min-h-[36px] px-3 rounded-full text-xs font-bold cursor-pointer border ${explainLang === v ? 'bg-[#0F4C45] text-white border-[#0F4C45]' : 'border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300'}`}>
            {label}
          </button>
        ))}
        <span className="text-[11px] text-slate-400">or just say “Bangla te bujhao”</span>
      </div>
      {error && <p className="text-xs text-rose-600" role="alert">{error}</p>}

      {(turns.length > 0 || corrections.length > 0) && (
        <div ref={scrollRef} className="max-h-72 overflow-y-auto space-y-2 pr-1" aria-live="polite" aria-label="Live call transcript">
          {turns.map((t) => (
            <div key={t.id} className={t.role === 'you' ? 'flex justify-end' : 'flex'}>
              <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${t.role === 'you' ? 'bg-[#0F4C45] text-white rounded-tr-md' : 'bg-white dark:bg-[#11201E] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-tl-md'}`}>
                <p className="text-[10px] font-bold opacity-70">{t.role === 'you' ? 'You' : partner.name}</p>
                <p>{t.text}</p>
              </div>
            </div>
          ))}
          {corrections.map((c, i) => (
            <div key={`c${i}`} className="ml-2 rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs space-y-1 text-slate-700 dark:text-slate-200">
              <p className="font-bold flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5" /> Correction</p>
              {c.fixes.map((f, fi) => <p key={fi}>✏️ <strong>{f.issue}:</strong> say “{f.better}” — {f.why}</p>)}
              {c.vocabUpgrade && <p>📚 {c.vocabUpgrade}</p>}
              {c.betterSentence && <p>⭐ {c.betterSentence}</p>}
              <p>🏋️ {c.drill}</p>
            </div>
          ))}
        </div>
      )}

      {live && (
        <div className="flex gap-2">
          <input value={askText} onChange={(e) => setAskText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') ask(); }}
            placeholder={`Ask ${partner.name.replace(/^(Dr\.?|Prof\.?|Professor|Mr\.?|Mrs\.?|Ms\.?)\s+/i,'').split(' ')[0]} anything — or just say it`}
            aria-label="Ask partner a question by text"
            className="flex-1 min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 text-sm text-slate-900 dark:text-white" />
          <button type="button" disabled={!askText.trim()} onClick={ask}
            className="min-h-[44px] px-4 rounded-xl bg-[#0F4C45] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50">
            <Send className="w-4 h-4" /> Ask
          </button>
        </div>
      )}
    </div>
  );
};
