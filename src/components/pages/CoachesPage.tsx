import { shuffleOptionsWithKeys } from '../../utils/optionShuffle';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic, MicOff, Volume2, PenLine, BookOpen, Headphones, Layers,
  CalendarRange, MessagesSquare, Map as MapIcon, ListOrdered, Sparkles, Timer
} from 'lucide-react';
import type { UserProfile } from '../../types';
import {
  alignWords, analyzeSpeakingTranscript, analyzeWritingDraft, buildAdaptivePlan,
  DICTATION_SENTENCES, LISTENING_MAP_TRAINER, orderVaultQueue, PRONUNCIATION_TARGETS,
  READING_HEADINGS_TRAINER, READING_SPEED_PASSAGE, SHADOWING_SENTENCES,
  SPEAKING_PARTNER_PROMPTS, SPEAKING_SIMULATOR, tokenize
} from '../../utils/coachTrainers';
import { getDueMistakes, recordSM2Review } from '../../utils/vaultStorage';
import { aggregateExamHistory } from '../../utils/historyAggregation';
import { getExamDateSnapshot } from '../../services/examDateStore';
import { getStoredSessionToken } from '../../services/authService';

interface Props {
  user?: UserProfile | null;
  onNavigate: (path: string) => void;
  onShowToast: (msg: string) => void;
}

type TabId = 'speaking' | 'pronunciation' | 'writing' | 'reading' | 'listening' | 'vault' | 'plan' | 'simulator' | 'map-headings';
const TABS: Array<{ id: TabId; label: string; icon: React.ElementType }> = [
  { id: 'speaking', label: 'Speaking Partner', icon: MessagesSquare },
  { id: 'pronunciation', label: 'Pronunciation Heatmap', icon: Mic },
  { id: 'writing', label: 'Writing Rewrite Coach', icon: PenLine },
  { id: 'reading', label: 'Reading Speed', icon: BookOpen },
  { id: 'listening', label: 'Dictation & Shadowing', icon: Headphones },
  { id: 'vault', label: 'Vault SRS Queue', icon: Layers },
  { id: 'plan', label: 'Adaptive Plan', icon: CalendarRange },
  { id: 'simulator', label: 'Speaking Simulator', icon: Timer },
  { id: 'map-headings', label: 'Map & Headings', icon: MapIcon }
];

const card = 'rounded-2xl border border-[#D3DDDA] dark:border-[#1E3330] bg-white dark:bg-[#11201E] p-4 sm:p-5 space-y-4';
const btn = 'min-h-[44px] px-4 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer';
const btnGhost = 'min-h-[44px] px-4 rounded-xl border border-[#0F4C45] text-[#0F4C45] dark:text-[#F4A62A] dark:border-[#F4A62A]/50 text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50';
const input = 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm text-slate-900 dark:text-white';

function speak(text: string, rate = 0.95) {
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-GB';
    u.rate = rate;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch { /* TTS unavailable */ }
}

/** Browser ASR capture; returns null when unsupported (typed fallback stays). */
function useSpeechCapture(onTranscript: (text: string, seconds: number) => void) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<any>(null);
  const startedRef = useRef(0);
  const supported = typeof window !== 'undefined' &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  const start = () => {
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) { setError('Speech recognition is not available in this browser — type your answer instead.'); return; }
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
    rec.onerror = (e: any) => { setError(`Microphone/ASR error: ${e.error || 'unknown'}. You can type instead.`); setListening(false); };
    rec.onend = () => {
      setListening(false);
      if (finalText.trim()) onTranscript(finalText.trim(), Math.max(1, (Date.now() - startedRef.current) / 1000));
    };
    recRef.current = rec;
    startedRef.current = Date.now();
    setError(null);
    setListening(true);
    try { rec.start(); } catch { setListening(false); }
  };
  const stop = () => { try { recRef.current?.stop(); } catch { setListening(false); } };
  return { listening, error, supported, start, stop };
}

function Heatmap({ target, heard }: { target: string; heard: string }) {
  const result = useMemo(() => alignWords(target, heard), [target, heard]);
  if (!heard.trim()) return null;
  return (
    <div className="space-y-2" aria-label="Word match heatmap">
      <div className="flex flex-wrap gap-1.5">
        {result.words.map((w, i) => (
          <span key={i} className={`px-2 py-1 rounded-lg text-sm font-semibold ${
            w.status === 'match' ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100'
            : w.status === 'close' ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100'
            : 'bg-rose-100 text-rose-900 dark:bg-rose-900/40 dark:text-rose-100'}`}>
            {w.word}
          </span>
        ))}
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Word match {result.accuracy}% — green: recogniser heard it clearly, amber: close, red: not heard.
        This is intelligibility evidence from the transcript, not a phoneme-level pronunciation score.
      </p>
    </div>
  );
}

export const CoachesPage: React.FC<Props> = ({ user, onNavigate, onShowToast }) => {
  const [tab, setTab] = useState<TabId>('speaking');

  // Speaking partner
  const [promptIdx, setPromptIdx] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [duration, setDuration] = useState<number | undefined>(undefined);
  const partnerMic = useSpeechCapture((text, secs) => { setTranscript(text); setDuration(secs); });
  const speaking = useMemo(() => (transcript.trim() ? analyzeSpeakingTranscript(transcript, duration) : null), [transcript, duration]);

  // Pronunciation
  const [targetIdx, setTargetIdx] = useState(0);
  const [heard, setHeard] = useState('');
  const pronMic = useSpeechCapture((text) => setHeard(text));

  // Writing
  const [draft, setDraft] = useState('');
  const [aiResult, setAiResult] = useState<any>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const writing = useMemo(() => (draft.trim() ? analyzeWritingDraft(draft) : null), [draft]);

  const runAiUpgrade = async () => {
    setAiBusy(true); setAiError(null); setAiResult(null);
    try {
      const token = getStoredSessionToken();
      const res = await fetch('/api/writing/sentence-upgrade', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ text: draft.trim().slice(0, 2500), taskContext: 'Writing Task 2', targetBand: user?.progress?.targetBand ?? null })
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) throw new Error('Sign in to use the AI writing upgrade — it is free for signed-in accounts. The local coach feedback above works without signing in.');
      let upgrade = data?.upgrade;
      if (typeof upgrade === 'string') { try { upgrade = JSON.parse(upgrade); } catch { upgrade = { upgradedText: upgrade }; } }
      if (!res.ok || !upgrade) throw new Error(data?.error || `AI upgrade unavailable (HTTP ${res.status}). Local coach feedback above still applies.`);
      setAiResult(upgrade);
    } catch (err: any) {
      setAiError(err?.message || 'AI upgrade unavailable right now.');
    } finally { setAiBusy(false); }
  };

  // Reading speed
  const [readingStarted, setReadingStarted] = useState<number | null>(null);
  const [readingSeconds, setReadingSeconds] = useState<number | null>(null);
  const [readingAnswers, setReadingAnswers] = useState<Record<number, number>>({});
  const passageWords = tokenize(READING_SPEED_PASSAGE.text).length;

  // Listening dictation / shadowing
  const [dictIdx, setDictIdx] = useState(0);
  const [dictTyped, setDictTyped] = useState('');
  const [dictChecked, setDictChecked] = useState(false);
  const [shadowIdx, setShadowIdx] = useState(0);
  const [shadowHeard, setShadowHeard] = useState('');
  const shadowMic = useSpeechCapture((text) => setShadowHeard(text));

  // Vault queue
  const [vaultQueue, setVaultQueue] = useState(() => orderVaultQueue(getDueMistakes().filter((m) => !m.mastered)));
  const [vaultRevealed, setVaultRevealed] = useState(false);
  const [vaultDone, setVaultDone] = useState(0);
  const gradeVault = (quality: 1 | 3 | 4 | 5) => {
    const current = vaultQueue[0];
    if (!current) return;
    recordSM2Review(current.id, quality);
    setVaultQueue(orderVaultQueue(getDueMistakes().filter((m) => !m.mastered && m.id !== current.id)));
    setVaultRevealed(false);
    setVaultDone((d) => d + 1);
  };

  // Adaptive plan
  const [minutesPerDay, setMinutesPerDay] = useState(60);
  const plan = useMemo(() => {
    const history = user?.progress?.examHistory || [];
    const agg = aggregateExamHistory(history);
    return buildAdaptivePlan({
      skillBands: {
        listening: agg.skills.listening.latest,
        reading: agg.skills.reading.latest,
        writing: agg.skills.writing.latest,
        speaking: agg.skills.speaking.latest
      },
      daysUntilExam: getExamDateSnapshot(user).daysRemaining,
      minutesPerDay,
      dueReviewCount: vaultQueue.length
    });
  }, [user, minutesPerDay, vaultQueue.length]);

  // Simulator
  const simSteps = useMemo(() => [
    ...SPEAKING_SIMULATOR.part1.map((q) => ({ part: 'Part 1', prompt: q, seconds: 45 })),
    { part: 'Part 2', prompt: `${SPEAKING_SIMULATOR.part2.cue} You should say: ${SPEAKING_SIMULATOR.part2.bullets.join('; ')}.`, seconds: 120 },
    ...SPEAKING_SIMULATOR.part3.map((q) => ({ part: 'Part 3', prompt: q, seconds: 60 }))
  ], []);
  const [simIdx, setSimIdx] = useState(0);
  const [simAnswers, setSimAnswers] = useState<string[]>([]);
  const [simDraft, setSimDraft] = useState('');
  const [simLeft, setSimLeft] = useState<number | null>(null);
  const simMic = useSpeechCapture((text) => setSimDraft(text));
  useEffect(() => {
    if (simLeft === null) return;
    if (simLeft <= 0) { setSimLeft(null); return; }
    const t = window.setTimeout(() => setSimLeft((s) => (s === null ? null : s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [simLeft]);

  // Map & headings
  const [mapAnswers, setMapAnswers] = useState<Record<number, number>>({});
  const [mapChecked, setMapChecked] = useState(false);
  const [headingAnswers, setHeadingAnswers] = useState<Record<number, number>>({});
  const [headingChecked, setHeadingChecked] = useState(false);

  const micButton = (mic: ReturnType<typeof useSpeechCapture>, label: string) => (
    <button type="button" className={mic.listening ? btnGhost : btn} aria-pressed={mic.listening}
      onClick={() => (mic.listening ? mic.stop() : mic.start())}>
      {mic.listening ? <MicOff className="w-4 h-4" aria-hidden /> : <Mic className="w-4 h-4" aria-hidden />}
      {mic.listening ? 'Stop & analyse' : label}
    </button>
  );

  return (
    <main className="max-w-5xl mx-auto px-4 py-6 space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-black text-[#0E1F1E] dark:text-white">Coaches &amp; Trainers</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Practice-mode coaching with honest evidence — transcript analysis, word-match heatmaps and your real Vault/history.
          These never change CD Exam Mock rules or scores. Everything here is free.
        </p>
      </header>

      <nav aria-label="Trainer tabs" className="flex flex-wrap gap-2">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" onClick={() => setTab(id)} aria-pressed={tab === id}
            className={`min-h-[44px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === id ? 'bg-[#0F4C45] text-white' : 'bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] text-slate-700 dark:text-slate-200'}`}>
            <Icon className="w-4 h-4" aria-hidden /> {label}
          </button>
        ))}
      </nav>

      {tab === 'speaking' && (
        <section className={card} aria-labelledby="partner-h">
          <h2 id="partner-h" className="font-bold text-slate-900 dark:text-white">AI Speaking Partner</h2>
          <p className="text-base font-semibold text-[#0F4C45] dark:text-[#F4A62A]">{SPEAKING_PARTNER_PROMPTS[promptIdx]}</p>
          <div className="flex flex-wrap gap-2">
            {micButton(partnerMic, 'Answer by voice')}
            <button type="button" className={btnGhost} onClick={() => speak(SPEAKING_PARTNER_PROMPTS[promptIdx])}>
              <Volume2 className="w-4 h-4" aria-hidden /> Hear question
            </button>
            <button type="button" className={btnGhost} onClick={() => { setPromptIdx((i) => (i + 1) % SPEAKING_PARTNER_PROMPTS.length); setTranscript(''); setDuration(undefined); }}>
              Next question
            </button>
          </div>
          {partnerMic.error && <p className="text-xs text-rose-600" role="alert">{partnerMic.error}</p>}
          {!partnerMic.supported && <p className="text-xs text-slate-500">Voice capture is not supported in this browser — type your answer below for the same analysis.</p>}
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
            Your answer transcript
            <textarea className={`${input} mt-1 min-h-[96px]`} value={transcript}
              onChange={(e) => { setTranscript(e.target.value); setDuration(undefined); }}
              placeholder="Speak or type your answer…" />
          </label>
          {speaking && (
            <div className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
              <div className="flex flex-wrap gap-2 text-xs font-bold">
                <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">{speaking.wordCount} words</span>
                <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">Diversity {Math.round(speaking.lexicalDiversity * 100)}%</span>
                <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">Fillers {speaking.fillersPer100}/100 words</span>
                <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">Avg sentence {speaking.avgSentenceWords} words</span>
                {speaking.wordsPerMinute !== null && <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">{speaking.wordsPerMinute} wpm</span>}
              </div>
              <ul className="list-disc pl-5 space-y-1 text-xs leading-relaxed">
                {speaking.tips.map((t, i) => <li key={i}>{t}</li>)}
              </ul>
              <p className="text-[11px] text-slate-400">Analysis is from the transcript only — no pronunciation band is claimed here.</p>
            </div>
          )}
        </section>
      )}

      {tab === 'pronunciation' && (
        <section className={card} aria-labelledby="pron-h">
          <h2 id="pron-h" className="font-bold text-slate-900 dark:text-white">Pronunciation Heatmap</h2>
          <p className="text-base font-semibold text-[#0F4C45] dark:text-[#F4A62A]">“{PRONUNCIATION_TARGETS[targetIdx]}”</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnGhost} onClick={() => speak(PRONUNCIATION_TARGETS[targetIdx], 0.85)}>
              <Volume2 className="w-4 h-4" aria-hidden /> Hear it slowly
            </button>
            {micButton(pronMic, 'Read it aloud')}
            <button type="button" className={btnGhost} onClick={() => { setTargetIdx((i) => (i + 1) % PRONUNCIATION_TARGETS.length); setHeard(''); }}>
              Next sentence
            </button>
          </div>
          {pronMic.error && <p className="text-xs text-rose-600" role="alert">{pronMic.error}</p>}
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
            What the recogniser heard (or type what you said)
            <input className={`${input} mt-1`} value={heard} onChange={(e) => setHeard(e.target.value)} placeholder="Your spoken sentence appears here…" />
          </label>
          <Heatmap target={PRONUNCIATION_TARGETS[targetIdx]} heard={heard} />
        </section>
      )}

      {tab === 'writing' && (
        <section className={card} aria-labelledby="writing-h">
          <h2 id="writing-h" className="font-bold text-slate-900 dark:text-white">Writing Rewrite Coach</h2>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
            Paste a paragraph from your essay
            <textarea className={`${input} mt-1 min-h-[128px]`} value={draft} onChange={(e) => setDraft(e.target.value)}
              placeholder="Many people think technology is good for education because…" />
          </label>
          {writing && (
            <div className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
              <div className="flex flex-wrap gap-2 text-xs font-bold">
                <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">{writing.wordCount} words</span>
                <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">{writing.sentenceCount} sentences</span>
                <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">Linking words {writing.connectorCount}</span>
              </div>
              {writing.weakWordHits.length > 0 && (
                <ul className="text-xs space-y-1">
                  {writing.weakWordHits.map((h) => (
                    <li key={h.word}><strong>{h.word}</strong> ×{h.count} → try {h.alternatives.join(', ')}</li>
                  ))}
                </ul>
              )}
              <ul className="list-disc pl-5 space-y-1 text-xs leading-relaxed">
                {writing.tips.map((t, i) => <li key={i}>{t}</li>)}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-2 items-center">
            <button type="button" className={btn} disabled={aiBusy || draft.trim().length < 20} onClick={runAiUpgrade}>
              <Sparkles className="w-4 h-4" aria-hidden /> {aiBusy ? 'Rewriting…' : 'AI Band 8+ rewrite (free, sign-in)'}
            </button>
            <span className="text-[11px] text-slate-400">Local coach above works offline; AI rewrite uses the existing Gemini route when available.</span>
          </div>
          {aiError && <p className="text-xs text-rose-600" role="alert">{aiError}</p>}
          {aiResult && (
            <div className="rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] p-4 text-sm space-y-2 text-slate-800 dark:text-slate-100">
              {typeof aiResult === 'string' ? <p>{aiResult}</p> : (
                <>
                  {aiResult.band8 && <p><strong>Band 8:</strong> {aiResult.band8}</p>}
                  {aiResult.band9 && <p><strong>Band 9:</strong> {aiResult.band9}</p>}
                  {aiResult.upgraded && <p>{aiResult.upgraded}</p>}
                  {aiResult.explanation && <p className="text-xs">{aiResult.explanation}</p>}
                  {!aiResult.band8 && !aiResult.band9 && !aiResult.upgraded && <pre className="whitespace-pre-wrap text-xs">{JSON.stringify(aiResult, null, 2)}</pre>}
                </>
              )}
            </div>
          )}
        </section>
      )}

      {tab === 'reading' && (
        <section className={card} aria-labelledby="reading-h">
          <h2 id="reading-h" className="font-bold text-slate-900 dark:text-white">Reading Speed Trainer — {READING_SPEED_PASSAGE.title}</h2>
          {readingStarted === null && readingSeconds === null && (
            <button type="button" className={btn} onClick={() => setReadingStarted(Date.now())}>
              <Timer className="w-4 h-4" aria-hidden /> Start timed read ({passageWords} words)
            </button>
          )}
          {(readingStarted !== null || readingSeconds !== null) && (
            <>
              {READING_SPEED_PASSAGE.text.split('\n\n').map((p, i) => (
                <p key={i} className="text-sm leading-relaxed text-slate-800 dark:text-slate-100">{p}</p>
              ))}
              {readingStarted !== null && (
                <button type="button" className={btn} onClick={() => { setReadingSeconds(Math.max(1, (Date.now() - readingStarted) / 1000)); setReadingStarted(null); }}>
                  Finished reading
                </button>
              )}
            </>
          )}
          {readingSeconds !== null && (
            <div className="space-y-3">
              <p className="text-sm font-bold text-[#0F4C45] dark:text-[#F4A62A]">
                {Math.round(passageWords / (readingSeconds / 60))} words per minute
                <span className="font-medium text-slate-500"> — IELTS Reading rewards ~150–200 wpm with comprehension.</span>
              </p>
              {READING_SPEED_PASSAGE.questions.map((q, qi) => (
                <fieldset key={qi} className="space-y-1">
                  <legend className="text-sm font-semibold text-slate-800 dark:text-slate-100">{qi + 1}. {q.q}</legend>
                  {shuffleOptionsWithKeys(q.options, `coach-r-${qi}-${q.q}`).map((s) => { const oi = s.originalIndex; const opt = s.display;
                    const chosen = readingAnswers[qi] === oi;
                    const revealed = readingAnswers[qi] !== undefined;
                    return (
                      <button key={oi} type="button" aria-pressed={chosen}
                        onClick={() => setReadingAnswers((a) => ({ ...a, [qi]: oi }))}
                        className={`block w-full text-left min-h-[44px] px-3 py-2 rounded-xl border text-sm cursor-pointer ${
                          revealed && oi === q.answer ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20'
                          : chosen ? 'border-rose-400 bg-rose-50 dark:bg-rose-900/20'
                          : 'border-slate-200 dark:border-slate-700'}`}>
                        {opt}
                      </button>
                    );
                  })}
                </fieldset>
              ))}
              <button type="button" className={btnGhost} onClick={() => { setReadingSeconds(null); setReadingAnswers({}); }}>Retry</button>
            </div>
          )}
        </section>
      )}

      {tab === 'listening' && (
        <div className="space-y-5">
          <section className={card} aria-labelledby="dict-h">
            <h2 id="dict-h" className="font-bold text-slate-900 dark:text-white">Listening Dictation</h2>
            <p className="text-xs text-slate-500">Listen, then type exactly what you hear. Spelling counts in IELTS Listening.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btn} onClick={() => speak(DICTATION_SENTENCES[dictIdx], 0.9)}>
                <Volume2 className="w-4 h-4" aria-hidden /> Play sentence
              </button>
              <button type="button" className={btnGhost} onClick={() => speak(DICTATION_SENTENCES[dictIdx], 0.7)}>Play slowly</button>
              <button type="button" className={btnGhost} onClick={() => { setDictIdx((i) => (i + 1) % DICTATION_SENTENCES.length); setDictTyped(''); setDictChecked(false); }}>Next</button>
            </div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              What you heard
              <input className={`${input} mt-1`} value={dictTyped} onChange={(e) => { setDictTyped(e.target.value); setDictChecked(false); }} placeholder="Type the sentence…" />
            </label>
            <button type="button" className={btn} disabled={!dictTyped.trim()} onClick={() => setDictChecked(true)}>Check</button>
            {dictChecked && (
              <>
                <Heatmap target={DICTATION_SENTENCES[dictIdx]} heard={dictTyped} />
                <p className="text-xs text-slate-500">Answer: “{DICTATION_SENTENCES[dictIdx]}”</p>
              </>
            )}
          </section>

          <section className={card} aria-labelledby="shadow-h">
            <h2 id="shadow-h" className="font-bold text-slate-900 dark:text-white">Shadowing</h2>
            <p className="text-base font-semibold text-[#0F4C45] dark:text-[#F4A62A]">“{SHADOWING_SENTENCES[shadowIdx]}”</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnGhost} onClick={() => speak(SHADOWING_SENTENCES[shadowIdx], 0.9)}>
                <Volume2 className="w-4 h-4" aria-hidden /> Listen, then repeat with the voice
              </button>
              {micButton(shadowMic, 'Shadow by voice')}
              <button type="button" className={btnGhost} onClick={() => { setShadowIdx((i) => (i + 1) % SHADOWING_SENTENCES.length); setShadowHeard(''); }}>Next</button>
            </div>
            {shadowMic.error && <p className="text-xs text-rose-600" role="alert">{shadowMic.error}</p>}
            <Heatmap target={SHADOWING_SENTENCES[shadowIdx]} heard={shadowHeard} />
          </section>
        </div>
      )}

      {tab === 'vault' && (
        <section className={card} aria-labelledby="vault-h">
          <h2 id="vault-h" className="font-bold text-slate-900 dark:text-white">Vault SRS Smart Queue</h2>
          <p className="text-xs text-slate-500">
            Most overdue and hardest cards first, from your real Mistake Vault. Grading reschedules each card with spaced repetition.
            {vaultDone > 0 && ` Reviewed ${vaultDone} this session.`}
          </p>
          {vaultQueue.length === 0 ? (
            <div className="space-y-2">
              <p className="text-sm text-slate-700 dark:text-slate-200">No Mistake Vault cards due now — your vault queue is clear. 🎉</p>
              <button type="button" className={btnGhost} onClick={() => onNavigate('/progress/mistakes')}>Open Mistake Vault</button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                {vaultQueue.length} Mistake Vault cards due now · {vaultQueue[0].module} · {vaultQueue[0].title}
              </p>
              {vaultQueue[0].prompt && <p className="text-sm text-slate-800 dark:text-slate-100">{vaultQueue[0].prompt}</p>}
              {!vaultRevealed ? (
                <button type="button" className={btn} onClick={() => setVaultRevealed(true)}>Reveal answer</button>
              ) : (
                <>
                  <div className="rounded-xl bg-[#EEF3F1] dark:bg-[#0B1514] p-4 space-y-1">
                    <p className="text-sm font-bold text-[#0F4C45] dark:text-[#F4A62A]">{vaultQueue[0].correctAnswer}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{vaultQueue[0].explanation}</p>
                  </div>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Grade your recall">
                    <button type="button" className={btnGhost} onClick={() => gradeVault(1)}>Again</button>
                    <button type="button" className={btnGhost} onClick={() => gradeVault(3)}>Hard</button>
                    <button type="button" className={btn} onClick={() => gradeVault(4)}>Good</button>
                    <button type="button" className={btn} onClick={() => gradeVault(5)}>Easy</button>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {tab === 'plan' && (
        <section className={card} aria-labelledby="plan-h">
          <h2 id="plan-h" className="font-bold text-slate-900 dark:text-white">Adaptive Study Plan</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">{plan.note}</p>
          <label className="flex items-center gap-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
            Minutes per day
            <select value={minutesPerDay} onChange={(e) => setMinutesPerDay(Number(e.target.value))}
              className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 text-sm" aria-label="Minutes per day">
              {[30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
          <ol className="space-y-2">
            {plan.days.map((day) => (
              <li key={day.dayOffset} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {day.dayOffset === 0 ? 'Today' : `Day +${day.dayOffset}`} · {day.focus} · {day.minutes} min
                </p>
                <ul className="list-disc pl-5 text-xs text-slate-600 dark:text-slate-300 space-y-0.5 mt-1">
                  {day.tasks.map((t, i) => <li key={i}>{t}</li>)}
                </ul>
              </li>
            ))}
          </ol>
          <button type="button" className={btnGhost} onClick={() => onNavigate('/learn/study-plan')}>Open full 30-day study plan</button>
        </section>
      )}

      {tab === 'simulator' && (
        <section className={card} aria-labelledby="sim-h">
          <h2 id="sim-h" className="font-bold text-slate-900 dark:text-white">Speaking Simulator (Parts 1–3)</h2>
          {simIdx < simSteps.length ? (
            <>
              <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
                {simSteps[simIdx].part} · question {simIdx + 1} of {simSteps.length}
                {simLeft !== null && ` · ${simLeft}s left`}
              </p>
              <p className="text-base font-semibold text-[#0F4C45] dark:text-[#F4A62A]">{simSteps[simIdx].prompt}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnGhost} onClick={() => speak(simSteps[simIdx].prompt)}>
                  <Volume2 className="w-4 h-4" aria-hidden /> Hear examiner
                </button>
                <button type="button" className={btnGhost} onClick={() => setSimLeft(simSteps[simIdx].seconds)}>
                  <Timer className="w-4 h-4" aria-hidden /> Start {simSteps[simIdx].seconds}s timer
                </button>
                {micButton(simMic, 'Answer by voice')}
              </div>
              {simMic.error && <p className="text-xs text-rose-600" role="alert">{simMic.error}</p>}
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Your answer
                <textarea className={`${input} mt-1 min-h-[96px]`} value={simDraft} onChange={(e) => setSimDraft(e.target.value)} placeholder="Speak or type…" />
              </label>
              <button type="button" className={btn} onClick={() => {
                setSimAnswers((a) => [...a, simDraft]);
                setSimDraft(''); setSimLeft(null); setSimIdx((i) => i + 1);
              }}>
                {simIdx === simSteps.length - 1 ? 'Finish simulation' : 'Next question'}
              </button>
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-sm font-bold text-slate-900 dark:text-white">Simulation complete — transcript review</p>
              {simSteps.map((step, i) => {
                const ans = simAnswers[i] || '';
                const analysis = ans.trim() ? analyzeSpeakingTranscript(ans) : null;
                return (
                  <div key={i} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-1">
                    <p className="text-xs font-bold text-slate-500">{step.part}: {step.prompt}</p>
                    <p className="text-sm text-slate-800 dark:text-slate-100">{ans || '(no answer recorded)'}</p>
                    {analysis && <p className="text-xs text-slate-500">{analysis.wordCount} words · fillers {analysis.fillersPer100}/100 · {analysis.tips[0]}</p>}
                  </div>
                );
              })}
              <p className="text-[11px] text-slate-400">Practice simulation only — for a scored Speaking mock use CD Exam Mock Test mode.</p>
              <button type="button" className={btnGhost} onClick={() => { setSimIdx(0); setSimAnswers([]); }}>Restart</button>
            </div>
          )}
        </section>
      )}

      {tab === 'map-headings' && (
        <div className="space-y-5">
          <section className={card} aria-labelledby="map-h">
            <h2 id="map-h" className="font-bold text-slate-900 dark:text-white">Listening Map Trainer</h2>
            <p className="text-xs text-slate-500">{LISTENING_MAP_TRAINER.intro}</p>
            <button type="button" className={btn} onClick={() => speak(LISTENING_MAP_TRAINER.script, 0.92)}>
              <Volume2 className="w-4 h-4" aria-hidden /> Play campus tour
            </button>
            {LISTENING_MAP_TRAINER.places.map((item, qi) => (
              <fieldset key={qi} className="space-y-1">
                <legend className="text-sm font-semibold text-slate-800 dark:text-slate-100">Where is the {item.place.toLowerCase()}?</legend>
                {item.options.map((opt, oi) => (
                  <button key={oi} type="button" aria-pressed={mapAnswers[qi] === oi}
                    onClick={() => setMapAnswers((a) => ({ ...a, [qi]: oi }))}
                    className={`block w-full text-left min-h-[44px] px-3 py-2 rounded-xl border text-sm cursor-pointer ${
                      mapChecked && oi === item.answer ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20'
                      : mapChecked && mapAnswers[qi] === oi ? 'border-rose-400 bg-rose-50 dark:bg-rose-900/20'
                      : 'border-slate-200 dark:border-slate-700'}`}>
                    {opt}
                  </button>
                ))}
              </fieldset>
            ))}
            <div className="flex gap-2">
              <button type="button" className={btn} onClick={() => setMapChecked(true)}>Check answers</button>
              {mapChecked && <p className="text-sm font-bold self-center">
                {LISTENING_MAP_TRAINER.places.filter((p, i) => mapAnswers[i] === p.answer).length}/{LISTENING_MAP_TRAINER.places.length} correct
              </p>}
            </div>
            {mapChecked && <p className="text-xs text-slate-500">Script: {LISTENING_MAP_TRAINER.script}</p>}
          </section>

          <section className={card} aria-labelledby="headings-h">
            <h2 id="headings-h" className="font-bold text-slate-900 dark:text-white">Reading Headings Trainer</h2>
            <p className="text-xs text-slate-500">Match each paragraph to its heading. Read for the main idea, not every word.</p>
            <ul className="text-sm font-semibold text-[#0F4C45] dark:text-[#F4A62A] space-y-0.5">
              {READING_HEADINGS_TRAINER.headings.map((h) => <li key={h}>{h}</li>)}
            </ul>
            {READING_HEADINGS_TRAINER.paragraphs.map((para, qi) => (
              <div key={qi} className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-700 p-3">
                <p className="text-xs font-bold text-slate-400">{para.label}</p>
                <p className="text-sm text-slate-800 dark:text-slate-100">{para.text}</p>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Heading
                  <select value={headingAnswers[qi] ?? ''} aria-label={`Heading for ${para.label}`}
                    onChange={(e) => setHeadingAnswers((a) => ({ ...a, [qi]: Number(e.target.value) }))}
                    className="mt-1 block w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 text-sm">
                    <option value="" disabled>Choose…</option>
                    {READING_HEADINGS_TRAINER.headings.map((h, hi) => <option key={h} value={hi}>{h}</option>)}
                  </select>
                </label>
                {headingChecked && (
                  <p className={`text-xs font-bold ${headingAnswers[qi] === para.answer ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {headingAnswers[qi] === para.answer ? 'Correct' : `Answer: ${READING_HEADINGS_TRAINER.headings[para.answer]}`}
                  </p>
                )}
              </div>
            ))}
            <div className="flex gap-2">
              <button type="button" className={btn} onClick={() => setHeadingChecked(true)}>Check answers</button>
              {headingChecked && <p className="text-sm font-bold self-center">
                {READING_HEADINGS_TRAINER.paragraphs.filter((p, i) => headingAnswers[i] === p.answer).length}/{READING_HEADINGS_TRAINER.paragraphs.length} correct
              </p>}
            </div>
          </section>
        </div>
      )}
    </main>
  );
};
