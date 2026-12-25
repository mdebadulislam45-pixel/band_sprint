import React, { useRef, useState } from 'react';
import { Mic, MicOff, Volume2, Send, RotateCcw, Sparkles } from 'lucide-react';
import {
  SPEAKING_PARTNERS, startSession, partnerReply, sessionSummary,
  type PartnerMode, type Difficulty, type PartnerSession
} from '../../utils/speakingPartners';
import { audioService } from '../../services/audioService';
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
  const [speaking, setSpeaking] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const recRef = useRef<any>(null);
  const startedRef = useRef(0);
  const partner = SPEAKING_PARTNERS.find((p) => p.id === partnerId) || SPEAKING_PARTNERS[0];
  const supported = typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  const restart = (pid = partnerId, m = mode, d = difficulty) => {
    setSession(startSession(pid, m, d));
    setDraft('');
  };

  const speakPartner = async (text: string) => {
    setSpeaking(true); setVoiceNote(null);
    try {
      // Studio TTS with this partner's own distinct speaker voice.
      await (audioService as any).speakText(text, partner.speakerId, { gender: partner.gender });
      const label = (audioService as any).getActiveVoiceLabel?.() || '';
      if (/device voice/i.test(label)) {
        setVoiceNote(`Studio voice unavailable — device voice used, so partners sound alike here. (${label})`);
      }
    } catch {
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = partner.accent === 'American' ? 'en-US' : partner.accent === 'Australian' ? 'en-AU' : 'en-GB';
        window.speechSynthesis.speak(u);
        setVoiceNote('Studio voice unavailable — device voice used, so partners sound alike here.');
      } catch { onShowToast('Voice playback unavailable — read the text instead.'); }
    } finally { setSpeaking(false); }
  };

  const submit = (text: string, hadAudio: boolean, secs?: number) => {
    const clean = text.trim();
    if (!clean) return;
    const { session: next, partnerText } = partnerReply(session, clean, { hadAudio, durationSeconds: secs });
    setSession(next);
    setDraft('');
    void speakPartner(partnerText);
  };

  const toggleMic = () => {
    if (listening) { try { recRef.current?.stop(); } catch { setListening(false); } return; }
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) { setMicError('Speech recognition is not available in this browser — type your answer instead.'); return; }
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
            <PartnerAvatar partnerId={partner.id} name={partner.name} size={40} state={speaking ? 'speaking' : 'idle'} />
            <div className="rounded-2xl rounded-tl-md bg-[#EEF3F1] dark:bg-[#0B1514] px-3.5 py-2.5 max-w-[85%]">
              <p className="text-[11px] font-bold text-[#0F4C45] dark:text-[#F4A62A]">{partner.name}</p>
              <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">{turn.text}</p>
              <button type="button" className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-[#0F4C45] dark:text-[#F4A62A] min-h-[32px] cursor-pointer"
                disabled={speaking} onClick={() => void speakPartner(turn.text)}>
                <Volume2 className="w-3.5 h-3.5" aria-hidden /> {speaking ? 'Speaking…' : `Hear ${partner.name.replace(/^(Dr\.?|Prof\.?|Professor|Mr\.?|Mrs\.?|Ms\.?)\s+/i,'').split(' ')[0]}`}
              </button>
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
