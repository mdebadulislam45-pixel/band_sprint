import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Send, Sparkles, ChevronDown } from 'lucide-react';
import { correctAnswer, type PartnerCorrection, type SpeakingPartner, type PartnerMode, type Difficulty } from '../../utils/speakingPartners';
import { classifyPartnerUserTurn, comparePartnerDrillAttempt, extractPartnerModelAnswer, parseRequestedModelBand, partnerDrillSentence } from '../../utils/partnerTurnIntent';
import { LiveTranscript, liveCallUrl, partnerKickoff, formatCallTimer, shouldCorrect, loadExplainLang, langSwitchInstruction, EXPLAIN_LANG_KEY, ensureLiveCallSession, kickoffAction, mergeTurnIntoTimeline, voiceMismatchWarning, nextPartnerPhase, partnerPhaseLabel, LIVE_CALL_READY_TIMEOUT_MS, type CallStatus, type LiveTurn, type ExplainLang, type PartnerTurnPhase } from '../../utils/livePartnerCall';
import { createGaplessPcmPlayer, startMicPcmCapture, type GaplessPcmPlayer, type MicPcmController } from '../../utils/livePcmAudio';
import { ensureServerSessionOnce } from '../../services/authService';
import { audioService } from '../../services/audioService';
import { PartnerAvatar } from './PartnerAvatar';

/**
 * Real-time voice call with a speaking partner: select partner → tap call →
 * just speak. Full-duplex Gemini Live (mic PCM stream up, partner audio
 * stream down), barge-in, live transcript both ways, correction card after
 * each completed answer, ask-by-text during the call. Any failure falls
 * back to the turn-based chat below — never a dead end.
 */
export const LivePartnerCall: React.FC<{
  partner: SpeakingPartner; mode: PartnerMode; difficulty: Difficulty; targetBand?: number | null;
  onShowToast: (m: string) => void;
}> = ({ partner, mode, difficulty, targetBand, onShowToast }) => {
  const [status, setStatus] = useState<CallStatus>('idle');
  const [partnerSpeaking, setPartnerSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [seconds, setSeconds] = useState(0);
  // One interleaved timeline: chat turns and correction rows in the
  // order they happened. Corrections used to render as a separate
  // block after every turn, burying the chat (user report 2026-12-25).
  type TimelineItem =
    | { kind: 'turn'; turn: LiveTurn }
    | { kind: 'correction'; id: number; correction: PartnerCorrection };
  const [timeline, setTimeline] = useState<TimelineItem[]>([]);
  const correctionIdRef = useRef(0);
  const appendTurn = (turns: LiveTurn[]) => {
    if (turns.length === 0) return;
    // Update by id wherever each turn sits: a late/resent chunk can
    // update an earlier turn (not just the last), and merging only
    // the last left the duplicate bubble on screen.
    setTimeline((prev) =>
      turns.reduce(
        (timeline, turn) => mergeTurnIntoTimeline(timeline, turn) as TimelineItem[],
        prev
      )
    );
  };
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<PartnerTurnPhase>('partner-asking');
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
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
  const startingRef = useRef(false);
  const watchdogRef = useRef<number | null>(null);
  const heardPartnerRef = useRef(false);
  const phaseRef = useRef<PartnerTurnPhase>('partner-asking');
  const targetBandRef = useRef<number | null>(targetBand ?? null);
  const expectedDrillRef = useRef<string | null>(null);
  const drillAttemptsRef = useRef(0);
  const setPhaseBoth = (ph: PartnerTurnPhase) => { phaseRef.current = ph; setPhase(ph); };

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }); }, [timeline]);
  useEffect(() => {
    if (status !== 'live' && status !== 'greeting') return;
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [status]);
  // Switching partner/mode ends any live call — new call, new voice/personality.
  useEffect(() => { void endCall(); setTimeline([]); transcriptRef.current = new LiveTranscript(); expectedDrillRef.current = null; drillAttemptsRef.current = 0; targetBandRef.current = targetBand ?? null; setSeconds(0); setError(null); setStatus('idle'); }, [partner.id, mode, difficulty, targetBand]);
  useEffect(() => () => { void endCall(); }, []);

  // Mic/player/watchdog teardown WITHOUT a generation bump, so the
  // socket onclose path can clean up and still let startCall's catch
  // run failToFallback (its generation check must keep passing).
  const cleanupMedia = async () => {
    startingRef.current = false;
    if (watchdogRef.current) { window.clearInterval(watchdogRef.current); watchdogRef.current = null; }
    setPartnerSpeaking(false); setMicLevel(0);
    const mic = micRef.current; micRef.current = null;
    if (mic) await mic.stop().catch(() => {});
    const player = playerRef.current; playerRef.current = null;
    if (player) await player.dispose().catch(() => {});
  };

  const endCall = async () => {
    generationRef.current += 1;
    // Turn-based Hear/Barnaby audio must not keep talking over (or
    // after) the live call. Owner-scoped: never stops exam audio.
    audioService.stopOwner('examiner');
    audioService.stopOwner('barnaby');
    if (wsRef.current) { try { wsRef.current.close(); } catch {} wsRef.current = null; }
    await cleanupMedia();
  };

  const failToFallback = (message: string) => {
    setError(`Live call unavailable: ${message} Fallback: use the chat below — same partner, same corrections, studio voice per partner (device voice only if studio is unavailable, and labelled there).`);
    setStatus('fallback');
    void endCall();
  };

  const startCall = async () => {
    // Ref guard, not just status state: a double-tap before re-render
    // must not mint twice / open two sockets.
    if (startingRef.current || status === 'connecting' || status === 'live' || status === 'greeting') return;
    startingRef.current = true;
    audioService.stopOwner('examiner');
    audioService.stopOwner('barnaby');
    const generation = ++generationRef.current;
    setError(null); setVoiceNote(null); setStatus('connecting'); setSeconds(0);
    heardPartnerRef.current = false; expectedDrillRef.current = null; drillAttemptsRef.current = 0; targetBandRef.current = targetBand ?? null; setPhaseBoth('partner-asking');
    transcriptRef.current = new LiveTranscript(); setTimeline([]);
    // Unlock audio inside the tap handler, before any await, so the
    // partner's first greeting audio is not swallowed by autoplay policy.
    const player = createGaplessPcmPlayer({
      onPlaybackChange: (playing) => { if (generation === generationRef.current) setPartnerSpeaking(playing); },
    });
    player.prime();
    playerRef.current = player;
    try {
      // Prove/mint the server session BEFORE the socket via the unified
      // deduped ensure (cookie/Bearer, parallel provider tokens,
      // provider mint, bridge-validate fallback, 20s) — the same
      // recovery TTS/Hear Barnaby uses. After a reload the in-memory
      // token is null and the old 6s GET-only flow hung/failed on auth.
      const preflight = await ensureLiveCallSession({
        ensureSession: () => ensureServerSessionOnce(),
      });
      if (generation !== generationRef.current) return;
      if (!preflight.ok) { failToFallback(preflight.reason || 'Sign-in could not be verified.'); return; }
      const ws = new WebSocket(liveCallUrl(window.location, { partnerId: partner.id, mode, difficulty, lang: explainLang, targetBand }));
      wsRef.current = ws;
      let resolveReady: (() => void) | null = null;
      let rejectReady: ((e: Error) => void) | null = null;
      const ready = new Promise<void>((res, rej) => { resolveReady = res; rejectReady = rej; });
      ws.onopen = () => {
        // Auth frame carries every credential the preflight proved:
        // session token AND provider tokens. Live evidence (OPPO PWA,
        // 2026-12-25): the minted session cookie never returned on
        // later requests (health alreadyAuthenticated=0 while
        // mintedFirebase>0), so cookie-only handshake auth failed
        // with 'Authentication required' for a signed-in user. The
        // server tries session token, then provider tokens, and
        // reports the exact reason slug if all fail.
        const frame: Record<string, string> = { type: 'auth' };
        if (preflight.wsAuthToken) frame.token = preflight.wsAuthToken;
        if (preflight.providerTokens?.firebaseIdToken) frame.firebaseIdToken = preflight.providerTokens.firebaseIdToken;
        if (preflight.providerTokens?.supabaseAccessToken) frame.supabaseAccessToken = preflight.providerTokens.supabaseAccessToken;
        if (Object.keys(frame).length > 1) ws.send(JSON.stringify(frame));
      };
      ws.onmessage = (event) => {
        if (generation !== generationRef.current) return;
        let msg: any; try { msg = JSON.parse(event.data); } catch { return; }
        if (msg.type === 'ready') {
          const warn = voiceMismatchWarning(partner.liveVoice, msg.voice);
          if (warn) { setVoiceNote(warn); console.warn('[LivePartnerCall]', warn, 'model=', msg.model); }
          resolveReady?.(); setStatus('greeting');
          setPhaseBoth(nextPartnerPhase(phaseRef.current, 'greeting-sent'));
          onShowToast(`${partner.name} is on the call — greeting you now. Interrupt anytime.`);
          const kickoff = () => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ text: partnerKickoff(partner.name, mode), kickoff: true })); };
          kickoff();
          // Greeting watchdog: no audio/transcript in ~6s -> retry kickoff
          // once; still silent -> honest fallback with the exact reason.
          const startedAt = Date.now(); let retries = 0;
          if (watchdogRef.current) window.clearInterval(watchdogRef.current);
          watchdogRef.current = window.setInterval(() => {
            if (generation !== generationRef.current || heardPartnerRef.current) {
              if (watchdogRef.current) { window.clearInterval(watchdogRef.current); watchdogRef.current = null; }
              return;
            }
            const action = kickoffAction({ elapsedMs: Date.now() - startedAt, heardPartner: heardPartnerRef.current, retriesUsed: retries });
            if (action === 'retry') { retries += 1; kickoff(); }
            else if (action === 'fail') {
              if (watchdogRef.current) { window.clearInterval(watchdogRef.current); watchdogRef.current = null; }
              failToFallback(`${partner.name} connected (model ${msg.model || 'unknown'}, voice ${msg.voice || 'unknown'}) but did not speak after two greeting attempts.`);
            }
          }, 1000);
        } else if (msg.type === 'audio' && msg.data) {
          heardPartnerRef.current = true; setStatus((s) => (s === 'greeting' ? 'live' : s));
          player.enqueueBase64(msg.data);
        } else if (msg.type === 'inputTranscript' && msg.text) {
          appendTurn(transcriptRef.current.append('you', msg.text));
        } else if (msg.type === 'outputTranscript' && msg.text) {
          heardPartnerRef.current = true; setStatus((s) => (s === 'greeting' ? 'live' : s));
          appendTurn(transcriptRef.current.append('partner', msg.text));
          const latestPartner = [...transcriptRef.current.turns].reverse().find((turn) => turn.role === 'partner');
          const model = latestPartner ? extractPartnerModelAnswer(latestPartner.text) : null;
          if (model) expectedDrillRef.current = partnerDrillSentence(model);
        } else if (msg.type === 'interrupted') {
          player.interrupt(); setPartnerSpeaking(false); // barge-in: stop partner audio now
        } else if (msg.type === 'turnComplete') {
          transcriptRef.current.closeTurn();
          const pendingText = transcriptRef.current.peekPendingUserText();
          const intent = pendingText ? classifyPartnerUserTurn(pendingText) : 'answer';
          // Incomplete sentence: partner waits/repeats — no correction
          // card, no phase advance, and the unfinished words stay
          // pending so the completion is corrected as ONE answer.
          // Repeat request: partner repeats the question; clear the
          // request so it never pollutes the next answer's correction.
          const requestedBand = pendingText ? parseRequestedModelBand(pendingText) : null;
          if (requestedBand !== null) targetBandRef.current = requestedBand;
          const drilling = phaseRef.current === 'user-drilling';
          const userText = intent === 'incomplete' && !drilling
            ? ''
            : transcriptRef.current.takePendingUserText();
          if (intent === 'tip-request') {
            // Asked for tips: partner helps, then resumes. Never a
            // correction card, never judged as a drill attempt, and
            // the waiting drill sentence/attempts stay untouched.
            setPhaseBoth(drilling ? 'user-drilling' : 'user-answering');
          } else if (intent === 'model-complaint') {
            // Partner must repair its own model, then drill the key
            // sentence. The complaint itself is never corrected.
            drillAttemptsRef.current = 0;
            setPhaseBoth('partner-fixing');
          } else if (intent === 'repeat-question' || (intent === 'incomplete' && !drilling)) {
            setPhaseBoth('user-answering');
          } else if (userText && drilling) {
            // Judge the repeat against the exact key sentence. First
            // incomplete/wrong attempt stays in drill for one repair;
            // no generic correction card guesses at the repeat.
            const expected = expectedDrillRef.current;
            const comparison = expected
              ? comparePartnerDrillAttempt(expected, userText)
              : null;
            if (comparison?.status === 'exact' || drillAttemptsRef.current >= 1) {
              expectedDrillRef.current = null;
              drillAttemptsRef.current = 0;
              setPhaseBoth(nextPartnerPhase(phaseRef.current, 'drill-turn-complete'));
            } else {
              drillAttemptsRef.current += 1;
              // Partner asks for only the missing ending after an
              // incomplete repeat; judge that ending next, not the
              // full key sentence the learner was not asked to repeat.
              if (comparison?.status === 'incomplete' && comparison.missingWords.length) {
                expectedDrillRef.current = comparison.missingWords.join(' ');
              }
              setPhaseBoth('user-drilling');
            }
          } else if (userText) {
            setPhaseBoth(nextPartnerPhase(phaseRef.current, 'user-turn-complete'));
            if (shouldCorrect(userText)) {
              setTimeline((prev) => [...prev, {
                kind: 'correction',
                id: ++correctionIdRef.current,
                correction: correctAnswer(partner, userText, true, undefined, targetBandRef.current),
              }]);
            }
          } else {
            setPhaseBoth(nextPartnerPhase(phaseRef.current, 'partner-turn-complete'));
          }
        } else if (msg.type === 'error') {
          const exact = msg.message || 'Live call was rejected.';
          rejectReady?.(new Error(exact));
          if (generation === generationRef.current) failToFallback(exact);
        }
      };
      ws.onerror = () => { rejectReady?.(new Error('Connection failed.')); };
      ws.onclose = (e) => {
        if (generation !== generationRef.current) return;
        // Server/network dropped the call: mic must stop capturing and
        // queued partner audio must stop playing, not linger until the
        // user taps End. No generation bump here — when still
        // connecting, rejectReady below routes through startCall's
        // catch -> failToFallback, which finishes teardown.
        if (wsRef.current === ws) wsRef.current = null;
        void cleanupMedia();
        rejectReady?.(new Error(e.code === 4401
          ? 'Authentication required for the live call. Sign in once, then tap Call.'
          : `Call disconnected (code ${e.code}${e.reason ? `: ${e.reason}` : ''}).`));
        setStatus((s) => (s === 'live' || s === 'greeting' ? 'ended' : s));
      };
      await Promise.race([ready, new Promise<never>((_, rej) => window.setTimeout(() => rej(new Error(`Live call did not connect within ${Math.round(LIVE_CALL_READY_TIMEOUT_MS / 1000)}s (server/model setup). Tap Call to retry.`)), LIVE_CALL_READY_TIMEOUT_MS))]);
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
      startingRef.current = false;
    } catch (err: any) {
      if (generation === generationRef.current) failToFallback(err?.message || 'Could not start the live call.');
    }
  };

  const ask = (override?: string) => {
    const text = (override ?? askText).trim();
    if (!text || wsRef.current?.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ text }));
    appendTurn(transcriptRef.current.append('you', text));
    if (!override) setAskText('');
  };

  const live = status === 'live' || status === 'greeting';
  return (
    <div className="min-w-0 max-w-full rounded-2xl border-2 border-[#0F4C45]/30 dark:border-[#F4A62A]/30 bg-[#F7FAF9] dark:bg-[#0B1514] p-3.5 sm:p-4 space-y-3">
      {/* Mobile: avatar+text row, Call button full-width below. The old
          flex-wrap row squeezed the text flex-1 to ~80px on OPPO widths
          (avatar 92 + button ~150), rendering one word per line. */}
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="flex items-center gap-3 min-w-0 sm:flex-1">
        <span className="shrink-0"><PartnerAvatar partnerId={partner.id} name={partner.name} size={72}
          state={live ? (partnerSpeaking ? 'speaking' : 'listening') : 'idle'} /></span>
        <div className="min-w-0 flex-1">
          <p className="font-extrabold text-slate-900 dark:text-white">{partner.name}</p>
          <p className="text-xs text-[#0F4C45] dark:text-[#F4A62A] font-semibold">{partner.title} · {partner.accent} voice · real-time call · <span className="rounded bg-amber-100 dark:bg-amber-900/40 px-1.5 py-0.5">AI partner — not a real person</span></p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1" aria-live="polite">
            {status === 'idle' && `Tap call and just speak — ${partner.name.replace(/^(Dr\.?|Prof\.?|Professor|Mr\.?|Mrs\.?|Ms\.?)\s+/i,'').split(' ')[0]} answers in real time, you can interrupt anytime.`}
            {status === 'connecting' && 'Connecting… verifying sign-in, allow microphone if asked.'}
            {status === 'greeting' && `${partner.name} is greeting you…`}
            {status === 'live' && (partnerSpeaking ? `${partner.name} is speaking — talk to interrupt` : muted ? 'You are muted' : partnerPhaseLabel(phase, partner.name.replace(/^(Dr\.?|Prof\.?|Professor|Mr\.?|Mrs\.?|Ms\.?)\s+/i,'').split(' ')[0]))}
            {status === 'ended' && 'Call ended. Start again anytime.'}
            {status === 'fallback' && 'Live call unavailable right now.'}
          </p>
          {live && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-xs font-mono font-bold tabular-nums bs-numeric inline-block min-w-[2.75rem]">{formatCallTimer(seconds)}</span>
              <span className="h-1.5 w-24 min-[420px]:w-32 max-w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                <span className="block h-full bg-[#0F4C45] dark:bg-[#4DB6A4] transition-all duration-75" style={{ width: `${Math.round(micLevel * 100)}%` }} />
              </span>
            </div>
          )}
        </div>
        </div>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          {live && (
            <button type="button" aria-pressed={muted}
              onClick={() => { mutedRef.current = !muted; setMuted(!muted); }}
              className="min-w-0 flex-1 sm:flex-none justify-center min-h-[48px] px-3 sm:px-4 rounded-full border border-[#0F4C45] text-[#0F4C45] dark:text-[#F4A62A] text-xs font-bold inline-flex items-center gap-2 cursor-pointer">
              {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />} {muted ? 'Unmute' : 'Mute'}
            </button>
          )}
          {live || status === 'connecting' ? (
            <button type="button" onClick={() => { void endCall(); setStatus('ended'); }}
              className="min-w-0 flex-1 sm:flex-none justify-center min-h-[48px] px-3 sm:px-5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer">
              <PhoneOff className="w-4 h-4" /> End call
            </button>
          ) : (
            <button type="button" onClick={() => void startCall()}
              className="min-w-0 flex-1 sm:flex-none justify-center min-h-[48px] px-3 sm:px-5 rounded-full bg-[#0F4C45] hover:bg-[#0B3833] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer">
              <Phone className="w-4 h-4" /> Call {partner.name.replace(/^(Dr\.?|Prof\.?|Professor|Mr\.?|Mrs\.?|Ms\.?)\s+/i,'').split(' ')[0]}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Explanation language">
        <span className="text-[11px] font-bold text-slate-500">Explain in:</span>
        {([['auto', 'Auto'], ['bn', 'বাংলা + English'], ['en', 'English only']] as [ExplainLang, string][]).map(([v, label]) => (
          <button key={v} type="button" aria-pressed={explainLang === v} onClick={() => switchLang(v)}
            className={`min-h-[44px] min-w-0 flex-1 justify-center px-2 sm:flex-none sm:px-3 rounded-full text-xs font-bold cursor-pointer border ${explainLang === v ? 'bg-[#0F4C45] text-white border-[#0F4C45]' : 'border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300'}`}>
            {label}
          </button>
        ))}
        <span className="w-full text-[11px] text-slate-400 sm:w-auto">or just say “Bangla te bujhao”</span>
      </div>
      {voiceNote && <p className="text-xs text-amber-600" role="alert">{voiceNote}</p>}
      {error && <p className="text-xs text-rose-600" role="alert">{error}</p>}

      {timeline.length > 0 && (
        <div ref={scrollRef} className="min-w-0 max-w-full max-h-[50dvh] overflow-y-auto overscroll-contain space-y-2 pr-1 pb-1" aria-live="polite" aria-label="Live call transcript">
          {timeline.map((item) => item.kind === 'turn' ? (
            <div key={`t${item.turn.id}`} className={item.turn.role === 'you' ? 'flex justify-end' : 'flex'}>
              <div className={`min-w-0 max-w-[85%] break-words [overflow-wrap:anywhere] rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${item.turn.role === 'you' ? 'bg-[#0F4C45] text-white rounded-tr-md' : 'bg-white dark:bg-[#11201E] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-tl-md'}`}>
                <p className="text-[10px] font-bold opacity-70">{item.turn.role === 'you' ? 'You' : partner.name}</p>
                <p>{item.turn.text}</p>
              </div>
            </div>
          ) : (
            <details key={`c${item.id}`} className="ml-0 min-w-0 break-words [overflow-wrap:anywhere] rounded-2xl border border-amber-200 sm:ml-2 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-1.5 text-xs text-slate-700 dark:text-slate-200 group">
              <summary className="font-bold flex items-center gap-1.5 cursor-pointer min-h-[32px] list-none [&::-webkit-details-marker]:hidden">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span className="min-w-0 flex-1">Fix → Better answer → Drill → Next</span>
                <ChevronDown className="w-4 h-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <div className="space-y-1 pb-1.5">
                <p>{item.correction.praise}</p>
                {item.correction.originalAnswer && (
                  <p>You said: “{item.correction.originalAnswer}”</p>
                )}
                <p className="font-bold">1 · Fix</p>
                {item.correction.fixes.length ? item.correction.fixes.map((f, fi) => <p key={fi}>✏️ <strong>{f.issue}:</strong> say “{f.better}” — {f.why}</p>) : <p>✏️ No grammar fix needed — nice.</p>}
                {item.correction.vocabUpgrade && <p>📚 {item.correction.vocabUpgrade}</p>}
                {item.correction.pronunciationTip && <p>🎙️ {item.correction.pronunciationTip}</p>}
                <p className="font-bold">2 · Band {item.correction.modelBand.toFixed(1)} target model</p>
                <p>⭐ {item.correction.betterSentence || 'Your answer was already clear — say it once more, a little longer.'}</p>
                <p className="font-bold">3 · Drill</p>
                <p>🏋️ {item.correction.drill}</p>
                <p className="font-bold">4 · Next</p>
                <p>➡️ {partner.name} asks the next one question — listen, then answer.</p>
                <p className="text-[11px] text-slate-400">{item.correction.bandNote}</p>
              </div>
            </details>
          ))}
        </div>
      )}

      {/* Sticky only on tall viewports — at short heights the stuck
          ask bar covered the call controls/transcript above it. */}
      {live && (
        <div className="z-10 flex gap-2 bg-[#F7FAF9] py-2 dark:bg-[#0B1514] [@media(min-height:700px)]:sticky [@media(min-height:700px)]:bottom-[calc(env(safe-area-inset-bottom)+4.25rem)] sm:[@media(min-height:700px)]:bottom-0">
          <input value={askText} onChange={(e) => setAskText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') ask(); }}
            placeholder={`Ask ${partner.name.replace(/^(Dr\.?|Prof\.?|Professor|Mr\.?|Mrs\.?|Ms\.?)\s+/i,'').split(' ')[0]} anything — or just say it`}
            aria-label="Ask partner a question by text"
            className="min-w-0 flex-1 min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 text-base sm:text-sm text-slate-900 dark:text-white" />
          <button type="button" onClick={() => ask('Give me some tips for speaking')}
            className="min-h-[44px] shrink-0 px-3 sm:px-4 rounded-xl border border-[#F4A62A] text-[#0F4C45] dark:text-[#F4A62A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
            <Sparkles className="w-4 h-4" /> Tips
          </button>
          <button type="button" disabled={!askText.trim()} onClick={() => ask()}
            className="min-h-[44px] shrink-0 px-3 sm:px-4 rounded-xl bg-[#0F4C45] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50">
            <Send className="w-4 h-4" /> Ask
          </button>
        </div>
      )}
    </div>
  );
};
