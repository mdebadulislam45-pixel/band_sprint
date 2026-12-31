import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Volume2, Square, Send, RotateCcw, Sparkles, Phone, ArrowLeft, ChevronDown } from 'lucide-react';
import {
  SPEAKING_PARTNERS, startSession, partnerReply, sessionSummary, getPartner,
  type PartnerMode, type Difficulty, type PartnerSession, type SpeakingPartner
} from '../../utils/speakingPartners';
import { buildPartnerCallPath, PARTNER_SELECTION_PATH } from '../../utils/livePartnerCall';
import { partnerCallParamsFromSearch } from '../../router/useAppRouter';
import { audioService } from '../../services/audioService';
import { getPreferredSpeakingRate } from '../../config/voiceConfig';
import { classifyVoiceLabel } from '../../utils/listeningCaptions';
import { FAST_VOICE_SYNTHESIS_DEADLINE_MS } from '../../services/ttsClient';
import { subscribePlaybackOwner } from '../../services/playbackArbiter';
import {
  isDeviceSpeechAvailable,
  primeDeviceSpeech,
  speakDeviceFallback,
  type DeviceFallbackHandle,
} from '../../services/deviceVoiceFallback';
import { LivePartnerCall } from './LivePartnerCall';
import { loadExamSetup } from '../../services/examSetupService';
import { PartnerAvatar } from './PartnerAvatar';
import { Breadcrumbs } from '../common/Breadcrumbs';

/**
 * Speaking partners live on TWO separate pages (2026-12-25, user report:
 * selection grid + call + chat on one page buried the chat under
 * correction cards):
 *  - PartnerSelectionPage  /learn/coaches/partners       choose + preview
 *  - PartnerCallPage       /learn/coaches/partners/call  call + chat only
 * Correction cards are collapsed one-line rows in both the live-call
 * transcript and the turn-by-turn chat, so the conversation itself is
 * always visible; tap a row to expand Fix → Better → Drill → Next.
 */

const card = 'min-w-0 max-w-full rounded-2xl border border-[#D3DDDA] dark:border-[#1E3330] bg-white dark:bg-[#11201E] p-3.5 sm:p-5 space-y-4';
const btn = 'min-h-[44px] px-4 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer';
const btnGhost = 'min-h-[44px] px-4 rounded-xl border border-[#0F4C45] text-[#0F4C45] dark:text-[#F4A62A] dark:border-[#F4A62A]/50 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50';
const input = 'w-full min-w-0 max-w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2.5 text-base sm:text-sm text-slate-900 dark:text-white';

export const partnerFirstName = (name: string) =>
  name.replace(/^(Dr\.?|Prof\.?|Professor|Mr\.?|Mrs\.?|Ms\.?)\s+/i, '').split(' ')[0];

/**
 * Partner voice playback shared by preview + chat Hear.
 * Preview must sound like the actual live call (user report 2026-12-25:
 * preview differed). Same Gemini voice name already (speakerId's studio
 * voice === partner.liveVoice, test-asserted); the audible difference was
 * delivery: preview used the formal examiner style direction. Now
 * conversational delivery and the partner's own accent. Pace is the
 * student's saved voice pace (reaudit 7.1: pace applied everywhere);
 * voice identity still matches the live call.
 */
function usePartnerVoice(onShowToast: (m: string) => void) {
  const [voiceTurn, setVoiceTurn] = useState<{ key: string; phase: 'loading' | 'playing'; deviceFallback?: boolean } | null>(null);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  // Explicit Retry beside a failure/fallback note (not just "tap Hear
  // again" buried in prose): replays the exact partner/text/key, and
  // always tries the studio voice again first.
  const [voiceRetry, setVoiceRetry] = useState<{ partner: SpeakingPartner; text: string; key: string } | null>(null);
  const voiceGenRef = useRef(0);
  const deviceFallbackRef = useRef<DeviceFallbackHandle | null>(null);

  const stopDeviceFallback = () => {
    deviceFallbackRef.current?.stop();
    deviceFallbackRef.current = null;
  };

  const stopPartnerVoice = () => {
    voiceGenRef.current += 1;
    stopDeviceFallback();
    setVoiceTurn(null);
    // Owner-scoped only. The old fallback cancelled ALL device speech
    // whenever the partner was not the current owner — e.g. tapping
    // Stop after a phrase clip preempted the partner killed the
    // phrase's device fallback too.
    audioService.stopOwner('examiner');
  };

  useEffect(() => () => {
    voiceGenRef.current += 1;
    stopDeviceFallback();
    audioService.stopOwner('examiner');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Preempted by another owner (phrase practice, exam): the partner
  // clip's onEnd may never fire, so clear the loading/playing state
  // instead of leaving it up.
  useEffect(
    () =>
      subscribePlaybackOwner((owner) => {
        if (owner && owner !== 'examiner') {
          voiceGenRef.current += 1;
          stopDeviceFallback();
          setVoiceTurn(null);
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const speakPartner = async (partner: SpeakingPartner, text: string, key: string) => {
    const gen = ++voiceGenRef.current;
    // Prime device speech synchronously on the tap (Hear / Retry /
    // Send): after the 8s studio deadline the gesture is gone and
    // Chrome can refuse/swallow the fallback utterance, which made
    // every Retry instant-fail the same way (audit 6.6 Clara).
    stopDeviceFallback();
    audioService.stopOwner('examiner');
    primeDeviceSpeech();
    audioService.primeSpeechSynthesis();
    setVoiceNote(null);
    setVoiceRetry(null);
    setVoiceTurn({ key, phase: 'loading' });
    let audible = false;
    let fallbackEngaged = false;

    // Studio failure/timeout must still be audible (audit 6.4 partners
    // 0/9): immediately speak on the labelled device voice with this
    // partner's pitch/rate/locale. Loading stays up until it provably
    // starts, then Playing (device fallback) with Stop; the note keeps
    // Retry visible, and Retry tries the studio voice again.
    const engageDeviceFallback = (): boolean => {
      if (gen !== voiceGenRef.current || fallbackEngaged) return fallbackEngaged;
      if (!isDeviceSpeechAvailable()) return false;
      fallbackEngaged = true;
      audioService.stopOwner('examiner');
      const handle = speakDeviceFallback(
        text,
        {
          speakerId: partner.speakerId,
          gender: partner.gender,
          accent: partner.accent,
          rate: getPreferredSpeakingRate(),
        },
        {
          onStart: (label) => {
            if (gen !== voiceGenRef.current) return;
            audible = true;
            clearTimeout(watchdog);
            setVoiceTurn({ key, phase: 'playing', deviceFallback: true });
            setVoiceNote(
              `Studio voice unavailable — device fallback used for ${partner.name} (not the live-call studio voice). Tap Retry voice to try the studio voice again. (${label})`
            );
            setVoiceRetry({ partner, text, key });
          },
          onEnd: () => {
            if (gen !== voiceGenRef.current) return;
            deviceFallbackRef.current = null;
            setVoiceTurn(null);
          },
          onError: () => {
            if (gen !== voiceGenRef.current) return;
            deviceFallbackRef.current = null;
            setVoiceTurn(null);
            setVoiceNote(
              `Voice did not start for ${partner.name}. Tap Retry voice to try the studio voice again.`
            );
            setVoiceRetry({ partner, text, key });
          },
        }
      );
      if (!handle) {
        fallbackEngaged = false;
        return false;
      }
      deviceFallbackRef.current = handle;
      return true;
    };

    const failNote = () => {
      if (gen !== voiceGenRef.current || fallbackEngaged) return;
      clearTimeout(watchdog);
      if (engageDeviceFallback()) return;
      setVoiceTurn(null);
      setVoiceNote(
        isDeviceSpeechAvailable()
          ? `Voice did not start for ${partner.name}. Tap Retry voice to try the studio voice again.`
          : `Studio voice unavailable for ${partner.name} and this browser has no device voice. Tap Retry voice to try the studio voice again.`
      );
      setVoiceRetry({ partner, text, key });
    };

    // Bounded Hear: studio/Edge within the synthesis deadline, then
    // labelled device voice; if nothing is audible within the watchdog
    // bound, the device fallback takes over instead of a dead-end note.
    const watchdog = setTimeout(() => {
      if (gen !== voiceGenRef.current || audible) return;
      failNote();
    }, FAST_VOICE_SYNTHESIS_DEADLINE_MS + 5000);

    try {
      await audioService.speakText(text, partner.speakerId, {
        owner: 'examiner',
        gender: partner.gender,
        accent: partner.accent,
        rate: getPreferredSpeakingRate(),
        deliveryProfile: 'partner_conversation',
        // Edge-primary fast path (same serving listening uses in
        // Gemini quota backoff) + short deadline: Hear/reply must
        // not wait on a Gemini probe, then fall to labelled device
        // voice. speakerId is the partner's own — preview/reply
        // persona identity matches the live call (partner.liveVoice
        // is this speakerId's studio voice); only the provider may
        // be the labelled Edge fallback, and the note below says so.
        providerHint: 'edge-primary',
        synthesisDeadlineMs: FAST_VOICE_SYNTHESIS_DEADLINE_MS,
        primeDeviceVoice: true,
        onStart: () => {
          if (gen !== voiceGenRef.current || fallbackEngaged) return;
          audible = true;
          clearTimeout(watchdog);
          const label = audioService.getActiveVoiceLabel();
          const kind = classifyVoiceLabel(label);
          const deviceFallback = kind === 'device' || kind === 'browser';
          setVoiceTurn({ key, phase: 'playing', deviceFallback });
          if (deviceFallback) {
            setVoiceNote(`Studio voice unavailable — device fallback used for ${partner.name} (not the live-call studio voice). Tap Retry voice to try the studio voice again. (${label})`);
            setVoiceRetry({ partner, text, key });
          } else if (kind === 'fallback') {
            setVoiceNote(`Playing ${partner.name}'s fast fallback voice (same partner, not the live-call studio voice). (${label})`);
          }
        },
        onError: failNote,
      });
    } catch {
      failNote();
    } finally {
      clearTimeout(watchdog);
      // The studio promise settling after the device fallback took
      // over must not clear the fallback's Playing state.
      if (gen === voiceGenRef.current && !fallbackEngaged) setVoiceTurn(null);
    }
  };

  return { voiceTurn, voiceNote, setVoiceNote, voiceRetry, speakPartner, stopPartnerVoice };
}

function ModeDifficultyControls({ mode, difficulty, onMode, onDifficulty }: {
  mode: PartnerMode; difficulty: Difficulty;
  onMode: (m: PartnerMode) => void; onDifficulty: (d: Difficulty) => void;
}) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-2 min-[480px]:flex-row min-[480px]:flex-wrap min-[480px]:items-end">
      <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
        Mode
        <select value={mode} aria-label="Conversation mode"
          onChange={(e) => onMode(e.target.value as PartnerMode)}
          className="min-h-[44px] w-full min-w-0 max-w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-2 text-base sm:text-sm">
          <option value="free">Free talk</option>
          <option value="part1">Part 1</option>
          <option value="part2">Part 2 cue card</option>
          <option value="part3">Part 3 discussion</option>
        </select>
      </label>
      <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
        Difficulty
        <select value={difficulty} aria-label="Difficulty"
          onChange={(e) => onDifficulty(e.target.value as Difficulty)}
          className="min-h-[44px] w-full min-w-0 max-w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-2 text-base sm:text-sm">
          <option value="gentle">Gentle</option>
          <option value="standard">Standard</option>
          <option value="challenge">Challenge</option>
        </select>
      </label>
    </div>
  );
}

/** Page 1: choose a partner, hear the real voice, then go to the call page. */
export const PartnerSelectionPage: React.FC<{
  onNavigate: (path: string) => void;
  onShowToast: (m: string) => void;
}> = ({ onNavigate, onShowToast }) => {
  const [mode, setMode] = useState<PartnerMode>('free');
  const [difficulty, setDifficulty] = useState<Difficulty>('standard');
  const { voiceTurn, voiceNote, voiceRetry, speakPartner, stopPartnerVoice } = usePartnerVoice(onShowToast);

  return (
    <section className={card} aria-labelledby="partners-h">
      <Breadcrumbs
        onNavigate={onNavigate}
        items={[
          { label: 'Learn', path: '/learn' },
          { label: 'Coaches & Trainers', path: '/learn/coaches' },
          { label: 'Speaking Partners' }
        ]}
      />
      <div>
        <h2 id="partners-h" className="text-lg font-extrabold text-slate-900 dark:text-white">Choose your speaking partner</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          AI speaking partners (not real people) — each with their own personality, AI voice and teaching style.
          Hear the voice first, then tap Call: the call opens on its own page with just you and your AI partner.
          Practice only: CD Exam Mock stays strict with no correction during the exam.
        </p>
      </div>

      <ModeDifficultyControls mode={mode} difficulty={difficulty} onMode={setMode} onDifficulty={setDifficulty} />
      {voiceNote && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-amber-600" role="alert">
          <span>{voiceNote}</span>
          {voiceRetry && (
            <button type="button" className="min-h-[32px] font-bold underline cursor-pointer"
              onClick={() => void speakPartner(voiceRetry.partner, voiceRetry.text, voiceRetry.key)}>
              Retry voice
            </button>
          )}
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" role="group" aria-label="Choose your speaking partner">
        {SPEAKING_PARTNERS.map((p) => {
          const first = partnerFirstName(p.name);
          const previewKey = `preview-${p.id}`;
          const previewing = voiceTurn?.key === previewKey;
          return (
            <article key={p.id} className="min-w-0 rounded-2xl border border-slate-200 dark:border-slate-700 p-3.5 sm:p-4 flex flex-col gap-2">
              <span className="flex items-center gap-2.5">
                <PartnerAvatar partnerId={p.id} name={p.name} size={56}
                  state={previewing && voiceTurn?.phase === 'playing' ? 'speaking' : 'idle'} />
                <span className="min-w-0">
                  <span className="block break-words text-sm font-bold text-slate-900 dark:text-white">{p.name}</span>
                  <span className="block text-[11px] font-semibold text-[#0F4C45] dark:text-[#F4A62A]">{p.title} · {p.accent} voice</span>
                </span>
              </span>
              <span className="block text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{p.personality}</span>
              <span className="block text-[11px] text-slate-400">Best for: {p.bestFor}{p.banglaSupport ? ' · Bangla help' : ''}</span>
              {/* Per-card AI label, before Call: the page header alone was
                  easy to miss, and a Call button beside a named person
                  reads as a real person waiting online. */}
              <span className="block">
                <span className="inline-block rounded bg-amber-100 dark:bg-amber-900/40 px-1.5 py-0.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
                  AI partner — not a real person
                </span>
                <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                  No one is online or waiting — this AI starts when you tap Call.
                </span>
              </span>
              <span className="mt-auto flex flex-wrap gap-2 pt-1">
                {previewing ? (
                  <button type="button" className={`${btnGhost} min-w-0 flex-1 px-2 sm:px-4`} aria-pressed
                    aria-busy={voiceTurn?.phase === 'loading'}
                    aria-label={`Stop ${p.name} voice preview`} onClick={stopPartnerVoice}>
                    <Square className="w-4 h-4" aria-hidden /> {voiceTurn?.phase === 'loading' ? 'Loading…' : voiceTurn?.deviceFallback ? 'Playing (device fallback) · Stop' : 'Stop'}
                  </button>
                ) : (
                  <button type="button" className={`${btnGhost} min-w-0 flex-1 px-2 sm:px-4`}
                    aria-label={`Hear ${p.name} voice preview`}
                    onClick={() => void speakPartner(p, p.greeting, previewKey)}>
                    <Volume2 className="w-4 h-4" aria-hidden /> Hear {first}
                  </button>
                )}
                <button type="button" className={`${btn} min-w-0 flex-1 px-2 sm:px-4`}
                  aria-label={`Call ${p.name}, AI partner (not a real person)`}
                  onClick={() => { stopPartnerVoice(); onNavigate(buildPartnerCallPath(p.id, mode, difficulty)); }}>
                  <Phone className="w-4 h-4" aria-hidden /> Call {first}
                </button>
              </span>
            </article>
          );
        })}
      </div>
    </section>
  );
};

/** Page 2: the call itself + turn-by-turn chat. Nothing else. */
export const PartnerCallPage: React.FC<{
  search?: string;
  onNavigate: (path: string) => void;
  onShowToast: (m: string) => void;
}> = ({ search, onNavigate, onShowToast }) => {
  const params = partnerCallParamsFromSearch(search);
  const partner = getPartner(params.partner || SPEAKING_PARTNERS[0].id);
  const [mode, setMode] = useState<PartnerMode>((params.mode as PartnerMode) || 'free');
  const [difficulty, setDifficulty] = useState<Difficulty>((params.difficulty as Difficulty) || 'standard');
  const [targetBand] = useState(() => loadExamSetup().targetBand);
  const [session, setSession] = useState<PartnerSession>(() => startSession(partner.id, mode, difficulty, targetBand));
  const [draft, setDraft] = useState('');
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const { voiceTurn, voiceNote, setVoiceNote, voiceRetry, speakPartner, stopPartnerVoice } = usePartnerVoice(onShowToast);
  const recGenRef = useRef(0);
  const recRef = useRef<any>(null);
  const startedRef = useRef(0);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const first = partnerFirstName(partner.name);
  const supported = typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  // Keep the newest chat visible: scroll the chat box, never the page.
  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [session.turns.length]);

  const stopMicCapture = () => {
    recGenRef.current += 1;
    try { recRef.current?.stop(); } catch {}
    recRef.current = null;
    setListening(false);
  };

  useEffect(() => () => {
    recGenRef.current += 1;
    try { recRef.current?.stop(); } catch {}
  }, []);

  const restart = (m = mode, d = difficulty) => {
    stopPartnerVoice();
    stopMicCapture();
    setVoiceNote(null);
    setSession(startSession(partner.id, m, d, targetBand));
    setDraft('');
  };

  // Back/forward (or a fresh deep link) can change ?partner/mode/
  // difficulty while this page stays mounted — App keys the route by
  // pathname only. Session/mode/difficulty were initialised once, so
  // the header showed the new partner while the chat, corrections and
  // voice still belonged to the previous one. Resync on URL change;
  // local mode/difficulty taps do not change the URL, so they are
  // not reverted by this.
  const urlKey = `${params.partner || ''}|${params.mode || ''}|${params.difficulty || ''}`;
  const lastUrlKeyRef = useRef(urlKey);
  useEffect(() => {
    if (lastUrlKeyRef.current === urlKey) return;
    lastUrlKeyRef.current = urlKey;
    const nextMode = (params.mode as PartnerMode) || 'free';
    const nextDifficulty = (params.difficulty as Difficulty) || 'standard';
    stopPartnerVoice();
    stopMicCapture();
    setVoiceNote(null);
    setMode(nextMode);
    setDifficulty(nextDifficulty);
    setSession(startSession(partner.id, nextMode, nextDifficulty, targetBand));
    setDraft('');
    setMicError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlKey]);


  const submit = (text: string, hadAudio: boolean, secs?: number) => {
    const clean = text.trim();
    if (!clean) return;
    const { session: next, partnerText } = partnerReply(session, clean, { hadAudio, durationSeconds: secs, targetBand });
    setSession(next);
    setDraft('');
    void speakPartner(partner, partnerText, `turn-${next.turns.length - 1}`);
  };

  const toggleMic = () => {
    if (listening) { try { recRef.current?.stop(); } catch { setListening(false); } return; }
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) { setMicError('Speech recognition is not available in this browser — type your answer instead.'); return; }
    const recGen = ++recGenRef.current;
    const rec = new Ctor();
    rec.lang = 'en-GB';
    // One verbatim alternative only: never let recognition swap the
    // learner's wrong words for a polished guess. The exact final
    // transcript is what is submitted and shown; correction is a
    // separate card quoting those exact words.
    rec.maxAlternatives = 1;
    rec.interimResults = false;
    rec.continuous = true;
    let finalText = '';
    rec.onresult = (e: any) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += `${e.results[i][0].transcript} `;
      }
    };
    rec.onerror = (e: any) => { setMicError(`Microphone error: ${e.error || 'unknown'}. You can type instead.`); setListening(false); };
    rec.onend = () => {
      if (recGen !== recGenRef.current) return;
      setListening(false);
      if (finalText.trim()) submit(finalText, true, Math.max(1, (Date.now() - startedRef.current) / 1000));
    };
    recRef.current = rec;
    startedRef.current = Date.now();
    setMicError(null);
    setListening(true);
    try { rec.start(); } catch { setListening(false); }
  };

  const userTurns = session.turns.filter((t) => t.role === 'user').length;

  return (
    <section className={card} aria-labelledby="partner-call-h">
      <Breadcrumbs
        onNavigate={onNavigate}
        items={[
          { label: 'Learn', path: '/learn' },
          { label: 'Coaches & Trainers', path: '/learn/coaches' },
          { label: 'Speaking Partners', path: PARTNER_SELECTION_PATH },
          { label: `Call with ${partner.name}` }
        ]}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnGhost}
          onClick={() => { stopPartnerVoice(); stopMicCapture(); onNavigate(PARTNER_SELECTION_PATH); }}>
          <ArrowLeft className="w-4 h-4" aria-hidden /> All partners
        </button>
        <h2 id="partner-call-h" className="min-w-0 break-words text-lg font-extrabold text-slate-900 dark:text-white">
          {partner.name}
        </h2>
        <span className="text-[11px] font-semibold text-[#0F4C45] dark:text-[#F4A62A]">
          {partner.title} · {partner.accent} voice
        </span>
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <ModeDifficultyControls
          mode={mode} difficulty={difficulty}
          onMode={(m) => { setMode(m); restart(m, difficulty); }}
          onDifficulty={(d) => { setDifficulty(d); restart(mode, d); }} />
        <button type="button" className={`${btnGhost} w-full min-[480px]:w-auto`} onClick={() => restart()}>
          <RotateCcw className="w-4 h-4" aria-hidden /> New conversation
        </button>
        <span className="min-w-0 break-words text-[11px] text-slate-400">{partner.teachingStyle}</span>
      </div>

      <LivePartnerCall partner={partner} mode={mode} difficulty={difficulty} targetBand={targetBand} onShowToast={onShowToast} />
      {voiceNote && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-amber-600" role="alert">
          <span>{voiceNote}</span>
          {voiceRetry && (
            <button type="button" className="min-h-[32px] font-bold underline cursor-pointer"
              onClick={() => void speakPartner(voiceRetry.partner, voiceRetry.text, voiceRetry.key)}>
              Retry voice
            </button>
          )}
        </p>
      )}

      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Or chat turn-by-turn (fallback)</p>
      <div ref={chatScrollRef} className="min-w-0 max-w-full space-y-3 max-h-[60dvh] overflow-y-auto overscroll-contain pr-1 pb-4 scroll-pb-4" aria-live="polite" aria-label={`Conversation with ${partner.name}`}>
        {session.turns.map((turn, i) => turn.role === 'partner' ? (
          <div key={i} className="flex min-w-0 max-w-full gap-2.5">
            <span className="shrink-0">
              <PartnerAvatar partnerId={partner.id} name={partner.name} size={40}
                state={voiceTurn?.key === `turn-${i}` && voiceTurn.phase === 'playing' ? 'speaking' : 'idle'} />
            </span>
            <div className="min-w-0 flex-1 max-w-[calc(100%-3.25rem)] break-words [overflow-wrap:anywhere] rounded-2xl rounded-tl-md bg-[#EEF3F1] dark:bg-[#0B1514] px-3.5 py-2.5">
              <p className="text-[11px] font-bold text-[#0F4C45] dark:text-[#F4A62A]">{partner.name}</p>
              <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">{turn.text}</p>
              {voiceTurn?.key === `turn-${i}` ? (
                <button type="button" className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-400 min-h-[32px] cursor-pointer"
                  aria-pressed aria-busy={voiceTurn.phase === 'loading'}
                  aria-label={`Stop ${partner.name} voice`}
                  onClick={stopPartnerVoice}>
                  <Square className="w-3.5 h-3.5" aria-hidden /> {voiceTurn.phase === 'loading' ? 'Loading… tap to stop' : voiceTurn.deviceFallback ? 'Playing (device fallback) · Stop' : 'Stop'}
                </button>
              ) : (
                <button type="button" className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C45] dark:text-[#F4A62A] min-h-[32px] cursor-pointer"
                  onClick={() => void speakPartner(partner, turn.text, `turn-${i}`)}>
                  <Volume2 className="w-3.5 h-3.5" aria-hidden /> {`Hear ${first}`}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div key={i} className="space-y-2">
            <div className="flex justify-end">
              <div className="min-w-0 max-w-[85%] break-words [overflow-wrap:anywhere] rounded-2xl rounded-tr-md bg-[#0F4C45] text-white px-3.5 py-2.5">
                <p className="text-[11px] font-bold opacity-80">You</p>
                <p className="text-sm leading-relaxed">{turn.text}</p>
              </div>
            </div>
            {turn.correction && (
              <details className="ml-0 min-w-0 max-w-full break-words [overflow-wrap:anywhere] rounded-2xl border border-amber-200 sm:ml-11 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-2 text-xs text-slate-700 dark:text-slate-200 group">
                <summary className="font-bold flex items-center gap-1.5 cursor-pointer min-h-[32px] list-none [&::-webkit-details-marker]:hidden">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1">{first}'s correction — Fix → Better answer → Drill → Next</span>
                  <ChevronDown className="w-4 h-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <div className="space-y-1.5 pb-1.5">
                  <p>{turn.correction.praise}</p>
                  {turn.correction.originalAnswer && (
                    <p>You said: “{turn.correction.originalAnswer}”</p>
                  )}
                  <p className="font-bold">1 · Fix</p>
                  {turn.correction.fixes.length ? turn.correction.fixes.map((f, fi) => (
                    <p key={fi}>✏️ <strong>{f.issue}:</strong> say “{f.better}” — {f.why}</p>
                  )) : <p>✏️ No grammar fix needed — nice.</p>}
                  {turn.correction.vocabUpgrade && <p>📚 Vocab upgrade: {turn.correction.vocabUpgrade}</p>}
                  {turn.correction.pronunciationTip && <p>🎙️ {turn.correction.pronunciationTip}</p>}
                  <p className="font-bold">2 · Band {turn.correction.modelBand.toFixed(1)} target model</p>
                  <p>⭐ {turn.correction.betterSentence || 'Your answer was already clear — say it once more, a little longer.'}</p>
                  <p className="font-bold">3 · Drill</p>
                  <p>🏋️ {turn.correction.drill}</p>
                  <p className="font-bold">4 · Next</p>
                  <p>➡️ The next question is below — answer it when ready.</p>
                  <p className="text-[11px] text-slate-400">{turn.correction.bandNote}</p>
                </div>
              </details>
            )}
          </div>
        ))}
      </div>

      {userTurns >= 3 && (
        <div className="rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] p-3.5 text-xs space-y-1 text-slate-700 dark:text-slate-200">
          <p className="font-bold">Session summary</p>
          {sessionSummary(session).map((line, i) => <p key={i}>{line}</p>)}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className={`${listening ? btnGhost : btn} w-full sm:w-auto`} aria-pressed={listening} onClick={toggleMic}>
          {listening ? <MicOff className="w-4 h-4" aria-hidden /> : <Mic className="w-4 h-4" aria-hidden />}
          {listening ? 'Stop & send answer' : `Answer ${first} by voice`}
        </button>
        {!supported && <span className="text-xs text-slate-500 self-center">Voice capture unsupported here — type below, same corrections.</span>}
      </div>
      {micError && <p className="text-xs text-rose-600" role="alert">{micError}</p>}
      {/* Composer stays in flow after the chat scroll area. A sticky
          composer overlapped Clara's last bubble + Hear button at
          desktop heights (Gemini 7.3); in-flow can never clip a turn. */}
      <div className="space-y-2 bg-white py-2 dark:bg-[#11201E]">
      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
        Or type your answer
        <textarea className={`${input} mt-1 min-h-[80px]`} value={draft} onChange={(e) => setDraft(e.target.value)}
          placeholder={`Reply to ${partner.name}… or ask for tips`}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(draft, false); }} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`${btn} w-full sm:w-auto`} disabled={!draft.trim()} onClick={() => submit(draft, false)}>
          <Send className="w-4 h-4" aria-hidden /> Send answer
        </button>
        <button type="button" className={`${btnGhost} w-full sm:w-auto`} onClick={() => submit('Give me some tips for speaking', false)}>
          <Sparkles className="w-4 h-4" aria-hidden /> Ask {first} for tips
        </button>
      </div>
      </div>
    </section>
  );
};
