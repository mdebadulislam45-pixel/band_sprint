import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Volume2, Square, Send, RotateCcw, Sparkles } from 'lucide-react';
import {
  SPEAKING_PARTNERS, startSession, partnerReply, sessionSummary,
  type PartnerMode, type Difficulty, type PartnerSession
} from '../../utils/speakingPartners';
import { audioService } from '../../services/audioService';
import { classifyVoiceLabel } from '../../utils/listeningCaptions';
import { LivePartnerCall } from './LivePartnerCall';
import { PartnerAvatar } from './PartnerAvatar';

const card = 'rounded-2xl border border-[#D3DDDA] dark:border-[#1E3330] bg-white dark:bg-[#11201E] p-4 sm:p-5 space-y-4';
const btn = 'min-h-[44px] px-4 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer';
const btnGhost = 'min-h-[44px] px-4 rounded-xl border border-[#0F4C45] text-[#0F4C45] dark:text-[#F4A62A] dark:border-[#F4A62A]/50 text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50';
const input = 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm text-slate-900 dark:text-white';

export const SpeakingPartnersPanel: React.FC<{ onShowToast: (m: string) => void }> = ({ onShowToast }) => {
  const [partnerId, setPartnerId] = useState(SPEAKING_PARTNERS[0].id);
  const [mode, setMode] = useState<PartnerMode>('free');
  const [difficulty, setDifficulty] = useState<Difficulty>('standard');
  const [session, setSession] = useState<PartnerSession>(() => startSession(partnerId, mode, difficulty));
  const [draft, setDraft] = useState('');
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  // Per-turn Hear state: only the tapped/auto-spoken turn shows
  // loading/playing/Stop — never every partner bubble at once.
  const [voiceTurn, setVoiceTurn] = useState<{ index: number; phase: 'loading' | 'playing' } | null>(null);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const voiceGenRef = useRef(0);
  const recGenRef = useRef(0);
  const recRef = useRef<any>(null);
  const startedRef = useRef(0);
  const partner = SPEAKING_PARTNERS.find((p) => p.id === partnerId) || SPEAKING_PARTNERS[0];
  const supported = typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  // Stop only this panel's partner playback (owner 'examiner'); never
  // exam audio. The generation bump makes any in-flight speakPartner
  // settle silently instead of clearing a newer turn's state.
  const stopPartnerVoice = () => {
    voiceGenRef.current += 1;
    setVoiceTurn(null);
    if (!audioService.stopOwner('examiner') && audioService.getActiveOwner() !== 'exam') {
      try { window.speechSynthesis?.cancel(); } catch {}
    }
  };

  const stopMicCapture = () => {
    recGenRef.current += 1; // a late onend must not submit into a new session
    try { recRef.current?.stop(); } catch {}
    recRef.current = null;
    setListening(false);
  };

  // Unmount: no partner voice or mic may outlive the panel.
  useEffect(() => () => {
    voiceGenRef.current += 1;
    recGenRef.current += 1;
    if (!audioService.stopOwner('examiner') && audioService.getActiveOwner() !== 'exam') {
      try { window.speechSynthesis?.cancel(); } catch {}
    }
    try { recRef.current?.stop(); } catch {}
  }, []);

  const restart = (pid = partnerId, m = mode, d = difficulty) => {
    stopPartnerVoice();
    stopMicCapture();
    setVoiceNote(null);
    setSession(startSession(pid, m, d));
    setDraft('');
  };

  const speakPartner = async (text: string, turnIndex: number) => {
    const gen = ++voiceGenRef.current;
    // No overlap: silence the previous turn before starting this one.
    // audioService already falls back to labelled device/browser voice
    // internally — never layer a raw SpeechSynthesisUtterance on top.
    audioService.stopOwner('examiner');
    setVoiceNote(null);
    setVoiceTurn({ index: turnIndex, phase: 'loading' });
    try {
      // Studio TTS with this partner's own distinct speaker voice.
      await audioService.speakText(text, partner.speakerId, {
        gender: partner.gender,
        onStart: () => {
          if (gen !== voiceGenRef.current) return;
          setVoiceTurn({ index: turnIndex, phase: 'playing' });
          // Classify what actually spoke (browser/fallback/device), at
          // start — not only "device voice", and not after it ends.
          const label = audioService.getActiveVoiceLabel();
          const kind = classifyVoiceLabel(label);
          if (kind === 'device' || kind === 'browser') {
            setVoiceNote(`Studio voice unavailable — device voice used, so partners sound alike here. (${label})`);
          } else if (kind === 'fallback') {
            setVoiceNote(`Studio voice unavailable — fallback voice used, so this may not sound like ${partner.name} here. (${label})`);
          }
        },
        onError: () => {
          if (gen !== voiceGenRef.current) return;
          setVoiceTurn(null);
          onShowToast('Voice playback unavailable — read the text instead.');
        },
      });
    } catch {
      if (gen === voiceGenRef.current) onShowToast('Voice playback unavailable — read the text instead.');
    } finally {
      if (gen === voiceGenRef.current) setVoiceTurn(null);
    }
  };

  const submit = (text: string, hadAudio: boolean, secs?: number) => {
    const clean = text.trim();
    if (!clean) return;
    const { session: next, partnerText } = partnerReply(session, clean, { hadAudio, durationSeconds: secs });
    setSession(next);
    setDraft('');
    void speakPartner(partnerText, next.turns.length - 1);
  };

  const toggleMic = () => {
    if (listening) { try { recRef.current?.stop(); } catch { setListening(false); } return; }
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) { setMicError('Speech recognition is not available in this browser — type your answer instead.'); return; }
    const recGen = ++recGenRef.current;
    const rec = new Ctor();
    rec.lang = 'en-GB';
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
      if (recGen !== recGenRef.current) return; // restarted/unmounted mid-capture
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
    <section className={card} aria-labelledby="partners-h">
      <div>
        <h2 id="partners-h" className="font-bold text-slate-900 dark:text-white">AI Speaking Partners</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Real conversation partners — each with their own personality, voice and teaching style.
          They correct you after every answer. Practice only: CD Exam Mock stays strict with no correction during the exam.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2" role="group" aria-label="Choose your speaking partner">
        {SPEAKING_PARTNERS.map((p) => (
          <button key={p.id} type="button" aria-pressed={p.id === partnerId}
            onClick={() => { setPartnerId(p.id); restart(p.id); }}
            className={`text-left rounded-2xl border p-3 min-h-[44px] cursor-pointer transition ${
              p.id === partnerId
                ? 'border-[#0F4C45] bg-[#EEF3F1] dark:bg-[#0B1514] ring-2 ring-[#0F4C45]/30'
                : 'border-slate-200 dark:border-slate-700 hover:border-[#0F4C45]/50'}`}>
            <span className="flex items-center gap-2.5">
              <PartnerAvatar partnerId={p.id} name={p.name} size={52} />
              <span className="min-w-0">
                <span className="block text-sm font-bold text-slate-900 dark:text-white truncate">{p.name}</span>
                <span className="block text-[11px] font-semibold text-[#0F4C45] dark:text-[#F4A62A]">{p.title} · {p.accent} voice</span>
              </span>
            </span>
            <span className="block mt-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{p.personality}</span>
            <span className="block mt-1 text-[11px] text-slate-400">Best for: {p.bestFor}{p.banglaSupport ? ' · Bangla help' : ''}</span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          Mode{' '}
          <select value={mode} aria-label="Conversation mode"
            onChange={(e) => { const m = e.target.value as PartnerMode; setMode(m); restart(partnerId, m); }}
            className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-2 text-sm">
            <option value="free">Free talk</option>
            <option value="part1">Part 1</option>
            <option value="part2">Part 2 cue card</option>
            <option value="part3">Part 3 discussion</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          Difficulty{' '}
          <select value={difficulty} aria-label="Difficulty"
            onChange={(e) => { const d = e.target.value as Difficulty; setDifficulty(d); restart(partnerId, mode, d); }}
            className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-2 text-sm">
            <option value="gentle">Gentle</option>
            <option value="standard">Standard</option>
            <option value="challenge">Challenge</option>
          </select>
        </label>
        <button type="button" className={btnGhost} onClick={() => restart()}>
          <RotateCcw className="w-4 h-4" aria-hidden /> New conversation
        </button>
        <span className="text-[11px] text-slate-400">{partner.teachingStyle}</span>
      </div>

      <LivePartnerCall partner={partner} mode={mode} difficulty={difficulty} onShowToast={onShowToast} />
      {voiceNote && <p className="text-xs text-amber-600" role="alert">{voiceNote}</p>}
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Or chat turn-by-turn (fallback)</p>
      <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1" aria-live="polite" aria-label={`Conversation with ${partner.name}`}>
        {session.turns.map((turn, i) => turn.role === 'partner' ? (
          <div key={i} className="flex gap-2.5">
            <PartnerAvatar partnerId={partner.id} name={partner.name} size={40} state={voiceTurn?.index === i && voiceTurn.phase === 'playing' ? 'speaking' : 'idle'} />
            <div className="rounded-2xl rounded-tl-md bg-[#EEF3F1] dark:bg-[#0B1514] px-3.5 py-2.5 max-w-[85%]">
              <p className="text-[11px] font-bold text-[#0F4C45] dark:text-[#F4A62A]">{partner.name}</p>
              <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">{turn.text}</p>
              {voiceTurn?.index === i ? (
                <button type="button" className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-400 min-h-[32px] cursor-pointer"
                  aria-pressed aria-busy={voiceTurn.phase === 'loading'}
                  aria-label={`Stop ${partner.name} voice`}
                  onClick={stopPartnerVoice}>
                  <Square className="w-3.5 h-3.5" aria-hidden /> {voiceTurn.phase === 'loading' ? 'Loading… tap to stop' : 'Stop'}
                </button>
              ) : (
                <button type="button" className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C45] dark:text-[#F4A62A] min-h-[32px] cursor-pointer"
                  onClick={() => void speakPartner(turn.text, i)}>
                  <Volume2 className="w-3.5 h-3.5" aria-hidden /> {`Hear ${partner.name.replace(/^(Dr\.?|Prof\.?|Professor|Mr\.?|Mrs\.?|Ms\.?)\s+/i,'').split(' ')[0]}`}
                </button>
              )}
            </div>
          </div>
        ) : (
          <div key={i} className="space-y-2">
            <div className="flex justify-end">
              <div className="rounded-2xl rounded-tr-md bg-[#0F4C45] text-white px-3.5 py-2.5 max-w-[85%]">
                <p className="text-[11px] font-bold opacity-80">You</p>
                <p className="text-sm leading-relaxed">{turn.text}</p>
              </div>
            </div>
            {turn.correction && (
              <div className="ml-11 rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-3 space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
                <p className="font-bold flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5" aria-hidden /> {partner.name.replace(/^(Dr\.?|Prof\.?|Professor|Mr\.?|Mrs\.?|Ms\.?)\s+/i,'').split(' ')[0]}'s correction — Fix → Better answer → Drill → Next</p>
                <p>{turn.correction.praise}</p>
                <p className="font-bold">1 · Fix</p>
                {turn.correction.fixes.length ? turn.correction.fixes.map((f, fi) => (
                  <p key={fi}>✏️ <strong>{f.issue}:</strong> say “{f.better}” — {f.why}</p>
                )) : <p>✏️ No grammar fix needed — nice.</p>}
                {turn.correction.vocabUpgrade && <p>📚 Vocab upgrade: {turn.correction.vocabUpgrade}</p>}
                {turn.correction.pronunciationTip && <p>🎙️ {turn.correction.pronunciationTip}</p>}
                <p className="font-bold">2 · Better answer</p>
                <p>⭐ {turn.correction.betterSentence || 'Your answer was already clear — say it once more, a little longer.'}</p>
                <p className="font-bold">3 · Drill</p>
                <p>🏋️ {turn.correction.drill}</p>
                <p className="font-bold">4 · Next</p>
                <p>➡️ Next one question is below — answer it when ready.</p>
                <p className="text-[11px] text-slate-400">{turn.correction.bandNote}</p>
              </div>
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
        <button type="button" className={listening ? btnGhost : btn} aria-pressed={listening} onClick={toggleMic}>
          {listening ? <MicOff className="w-4 h-4" aria-hidden /> : <Mic className="w-4 h-4" aria-hidden />}
          {listening ? 'Stop & send answer' : `Answer ${partner.name.replace(/^(Dr\.?|Prof\.?|Professor|Mr\.?|Mrs\.?|Ms\.?)\s+/i,'').split(' ')[0]} by voice`}
        </button>
        {!supported && <span className="text-xs text-slate-500 self-center">Voice capture unsupported here — type below, same corrections.</span>}
      </div>
      {micError && <p className="text-xs text-rose-600" role="alert">{micError}</p>}
      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
        Or type your answer
        <textarea className={`${input} mt-1 min-h-[80px]`} value={draft} onChange={(e) => setDraft(e.target.value)}
          placeholder={`Reply to ${partner.name}…`}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(draft, false); }} />
      </label>
      <button type="button" className={btn} disabled={!draft.trim()} onClick={() => submit(draft, false)}>
        <Send className="w-4 h-4" aria-hidden /> Send answer
      </button>
    </section>
  );
};
