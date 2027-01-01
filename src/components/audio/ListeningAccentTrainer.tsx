import React, { useState } from 'react';
import {
  CheckCircle2,
  Globe,
  Headphones,
  Volume2,
  VolumeX,
  XCircle,
  Sparkles,
} from 'lucide-react';
import { speakBritish, stopSpeech } from '../../utils/britishVoice';
import { getPreferredVoiceGender } from '../../config/voiceConfig';
import { soundManager } from '../../utils/audioEffects';

interface AccentTrainerItem {
  id: string;
  word: string;
  meaningBn: string;
  dictationLine: string;
  noteEn: string;
  noteBn: string;
  variants: Array<{
    accent: 'British' | 'Australian' | 'Canadian' | 'Scottish';
    lang: string;
    ipaHint: string;
    tip: string;
    rate: number;
    pitch: number;
    /** Studio TTS persona (Gemini primary, Edge fallback); Scottish Gemini accent-directed, Edge fallback Irish approximation. */
    speakerId: { male: string; female: string };
    voiceNote: string;
  }>;
}

const ACCENT_CONTRASTS: AccentTrainerItem[] = [
  {
    id: 'water',
    word: 'water',
    meaningBn: 'পানি',
    dictationLine: 'Please leave a bottle of cold water beside the lecture podium.',
    noteEn: 'Listening Section 1–2 trap: rhoticity and medial "t" flapping shift dramatically across accents.',
    noteBn: 'লিসেনিংয়ে British "t" স্পষ্ট থাকে, কিন্তু Canadian/Australian-এ দ্রুত "d"-এর মতো শোনায়।',
    variants: [
      { accent: 'British', lang: 'en-GB', ipaHint: '/ˈwɔːtə/', tip: 'Non-rhotic ending; crisp "t"', rate: 0.94, pitch: 0.98, speakerId: { male: 'speaker_04', female: 'speaker_05' }, voiceNote: 'Gemini primary: Charon/Aoede · Edge fallback: en-GB Ryan/Sonia' },
      { accent: 'Australian', lang: 'en-AU', ipaHint: '/ˈwoːɾə/', tip: 'Rounded vowel; soft tapped "t"', rate: 0.95, pitch: 1.02, speakerId: { male: 'speaker_06', female: 'speaker_07' }, voiceNote: 'Gemini primary: Fenrir/Callirrhoe · Edge fallback: en-AU William/Natasha' },
      { accent: 'Canadian', lang: 'en-CA', ipaHint: '/ˈwɑːɾɚ/', tip: 'Flapped "t"; clear trailing "r"', rate: 0.95, pitch: 1.0, speakerId: { male: 'speaker_11', female: 'speaker_12' }, voiceNote: 'Gemini primary: Umbriel/Autonoe · Edge fallback: en-CA Liam/Clara' },
      { accent: 'Scottish', lang: 'en-GB', ipaHint: '/ˈwɔtər/', tip: 'Short vowel; lightly rolled final "r"', rate: 0.9, pitch: 0.95, speakerId: { male: 'speaker_uk_scottish_m', female: 'speaker_uk_scottish_f' }, voiceNote: 'Gemini primary: Algenib/Laomedeia, accent-directed toward Scottish · Edge fallback approximation: Irish en-IE Connor/Emily, same base voice as the Irish personas - not a Scottish voice' },
    ],
  },
  {
    id: 'schedule',
    word: 'schedule',
    meaningBn: 'সময়সূচি',
    dictationLine: 'The updated seminar schedule will be posted on the library noticeboard.',
    noteEn: 'British/Australian often open with "sh-", whereas Canadian uses "sk-".',
    noteBn: 'British-এ "শেডিউল", কিন্তু Canadian-এ "স্কেডিউল" উচ্চারিত হয় — দুটিই IELTS-এ আসে।',
    variants: [
      { accent: 'British', lang: 'en-GB', ipaHint: '/ˈʃedjuːl/', tip: 'Starts with "sh-" sound', rate: 0.92, pitch: 0.98, speakerId: { male: 'speaker_04', female: 'speaker_05' }, voiceNote: 'Gemini primary: Charon/Aoede · Edge fallback: en-GB Ryan/Sonia' },
      { accent: 'Australian', lang: 'en-AU', ipaHint: '/ˈʃedʒuːl/', tip: 'Soft "sh-" opening, clear "-dju"', rate: 0.94, pitch: 1.02, speakerId: { male: 'speaker_06', female: 'speaker_07' }, voiceNote: 'Gemini primary: Fenrir/Callirrhoe · Edge fallback: en-AU William/Natasha' },
      { accent: 'Canadian', lang: 'en-CA', ipaHint: '/ˈskedʒuːl/', tip: 'Hard "sk-" opening', rate: 0.95, pitch: 1.0, speakerId: { male: 'speaker_11', female: 'speaker_12' }, voiceNote: 'Gemini primary: Umbriel/Autonoe · Edge fallback: en-CA Liam/Clara' },
      { accent: 'Scottish', lang: 'en-GB', ipaHint: '/ˈʃɛdjuːl/', tip: 'Crisp "sh-" and tight "e" vowel', rate: 0.89, pitch: 0.94, speakerId: { male: 'speaker_uk_scottish_m', female: 'speaker_uk_scottish_f' }, voiceNote: 'Gemini primary: Algenib/Laomedeia, accent-directed toward Scottish · Edge fallback approximation: Irish en-IE Connor/Emily, same base voice as the Irish personas - not a Scottish voice' },
    ],
  },
  {
    id: 'laboratory',
    word: 'laboratory',
    meaningBn: 'গবেষণাগার',
    dictationLine: 'Safety goggles are mandatory inside the chemistry laboratory.',
    noteEn: 'Word stress shifts between syllable 2 (UK/AU) and syllable 1 (Canadian).',
    noteBn: 'UK-এ দ্বিতীয় সিলেবলে জোর (/ləˈbɒrətri/), কিন্তু Canada-তে প্রথম সিলেবলে জোর।',
    variants: [
      { accent: 'British', lang: 'en-GB', ipaHint: '/ləˈbɒrətri/', tip: 'Stress on 2nd syllable; 4 syllables', rate: 0.9, pitch: 0.98, speakerId: { male: 'speaker_04', female: 'speaker_05' }, voiceNote: 'Gemini primary: Charon/Aoede · Edge fallback: en-GB Ryan/Sonia' },
      { accent: 'Australian', lang: 'en-AU', ipaHint: '/ləˈbɔrətri/', tip: 'Compact ending "-tri"', rate: 0.93, pitch: 1.02, speakerId: { male: 'speaker_06', female: 'speaker_07' }, voiceNote: 'Gemini primary: Fenrir/Callirrhoe · Edge fallback: en-AU William/Natasha' },
      { accent: 'Canadian', lang: 'en-CA', ipaHint: '/ˈlæbrətɔːri/', tip: 'Stress on 1st syllable; clear "-tory"', rate: 0.92, pitch: 1.0, speakerId: { male: 'speaker_11', female: 'speaker_12' }, voiceNote: 'Gemini primary: Umbriel/Autonoe · Edge fallback: en-CA Liam/Clara' },
      { accent: 'Scottish', lang: 'en-GB', ipaHint: '/ləˈbɔrətərɪ/', tip: 'Distinct rolled "r" sound', rate: 0.88, pitch: 0.95, speakerId: { male: 'speaker_uk_scottish_m', female: 'speaker_uk_scottish_f' }, voiceNote: 'Gemini primary: Algenib/Laomedeia, accent-directed toward Scottish · Edge fallback approximation: Irish en-IE Connor/Emily, same base voice as the Irish personas - not a Scottish voice' },
    ],
  },
  {
    id: 'advertisement',
    word: 'advertisement',
    meaningBn: 'বিজ্ঞাপন',
    dictationLine: 'Several applicants responded to the online advertisement for the museum role.',
    noteEn: 'Notice the dramatic stress jump between UK (/ədˈvɜːtɪsmənt/) and CA (/ˌædvərˈtaɪzmənt/).',
    noteBn: 'British-এ "অ্যাড-ভার-টিজ-মেন্ট" এবং Canadian-এ "অ্যাড-ভার-টাইজ-মেন্ট" শোনায়।',
    variants: [
      { accent: 'British', lang: 'en-GB', ipaHint: '/ədˈvɜːtɪsmənt/', tip: 'Stress on "-VER-", weak "-tis-"', rate: 0.9, pitch: 0.98, speakerId: { male: 'speaker_04', female: 'speaker_05' }, voiceNote: 'Gemini primary: Charon/Aoede · Edge fallback: en-GB Ryan/Sonia' },
      { accent: 'Australian', lang: 'en-AU', ipaHint: '/ədˈvɜːtɪsmənt/', tip: 'Non-rhotic, relaxed ending', rate: 0.92, pitch: 1.02, speakerId: { male: 'speaker_06', female: 'speaker_07' }, voiceNote: 'Gemini primary: Fenrir/Callirrhoe · Edge fallback: en-AU William/Natasha' },
      { accent: 'Canadian', lang: 'en-CA', ipaHint: '/ˌædvərˈtaɪzmənt/', tip: 'Strong "-TIZE-" vowel', rate: 0.93, pitch: 1.0, speakerId: { male: 'speaker_11', female: 'speaker_12' }, voiceNote: 'Gemini primary: Umbriel/Autonoe · Edge fallback: en-CA Liam/Clara' },
      { accent: 'Scottish', lang: 'en-GB', ipaHint: '/ədˈvɛrtɪsmənt/', tip: 'Pronounced "r" in "-ver-"', rate: 0.88, pitch: 0.94, speakerId: { male: 'speaker_uk_scottish_m', female: 'speaker_uk_scottish_f' }, voiceNote: 'Gemini primary: Algenib/Laomedeia, accent-directed toward Scottish · Edge fallback approximation: Irish en-IE Connor/Emily, same base voice as the Irish personas - not a Scottish voice' },
    ],
  },
];

interface ListeningAccentTrainerProps {
  onShowToast?: (msg: string) => void;
}

export const ListeningAccentTrainer: React.FC<ListeningAccentTrainerProps> = ({
  onShowToast,
}) => {
  const [activeIdx, setActiveIdx] = useState(0);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [dictationInput, setDictationInput] = useState('');
  const [dictationChecked, setDictationChecked] = useState<boolean | null>(null);

  const item = ACCENT_CONTRASTS[activeIdx] || ACCENT_CONTRASTS[0];

  const speakVariant = (variant: AccentTrainerItem['variants'][number], speakSentence = false) => {
    const key = `${item.id}_${variant.accent}_${speakSentence ? 's' : 'w'}`;
    if (playingKey === key) {
      stopSpeech();
      setPlayingKey(null);
      return;
    }

    stopSpeech();
    // Studio TTS personas (Gemini primary, labelled Edge/Translate
    // fallback) instead of an arbitrary device voice whose accent label
    // was fictional. The requested rate is passed through
    // and applied; pitch is the studio persona's own (the variant pitch only
    // reaches the device-voice fallback).
    const gender = getPreferredVoiceGender();
    setPlayingKey(key);
    speakBritish(speakSentence ? item.dictationLine : item.word, {
      speakerId: variant.speakerId[gender],
      gender,
      accent: variant.accent === 'Scottish' ? 'British' : variant.accent,
      rate: variant.rate,
      pitch: variant.pitch,
      deliveryProfile: 'pronunciation_model',
      onEnd: () => setPlayingKey((cur) => (cur === key ? null : cur)),
      onError: () => {
        setPlayingKey((cur) => (cur === key ? null : cur));
        onShowToast?.('Studio audio unavailable right now - please try again.');
      },
    });
  };

  const handleCheckDictation = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = dictationInput.trim().toLowerCase();
    if (!clean) return;
    const isOk = clean === item.word.toLowerCase();
    setDictationChecked(isOk);
    if (isOk) {
      soundManager.playSuccess();
      onShowToast?.(`Spot-on dictation: "${item.word}"!`);
    } else {
      soundManager.playBeep(340, 0.08);
      onShowToast?.(`Close! Target spelling is "${item.word}".`);
    }
  };

  return (
    <section
      data-testid="listening-accent-trainer"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#D3DDDA]/70 dark:border-[#1F8A70]/25">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-[#0F4C45] dark:text-[#6EE7B7] font-bold">
            <Globe className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>Interactive Listening Accent Trainer</span>
          </div>
          <h3 className="font-display text-base font-bold text-[#0E1F1E] dark:text-white">
            Compare British, Australian, Canadian &amp; Scottish Pronunciation
          </h3>
          <p className="text-xs text-[#566664] dark:text-slate-400">
            Play all four accents side-by-side, shadow the vowel shift, and verify with a quick blind dictation.
            Audio uses studio computer voices (Gemini studio voices first, Edge locale fallback).
            Scottish is accent-directed on Gemini; only the Edge fallback is an Irish-voice
            approximation, so use its IPA note as the target.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {ACCENT_CONTRASTS.map((entry, idx) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => {
                setActiveIdx(idx);
                setDictationInput('');
                setDictationChecked(null);
                setPlayingKey(null);
                if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                  window.speechSynthesis.cancel();
                }
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize whitespace-nowrap shrink-0 cursor-pointer border transition ${
                idx === activeIdx
                  ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#566664] dark:text-slate-300 border-[#D3DDDA] dark:border-[#1F8A70]/25 hover:border-[#0F4C45]'
              }`}
            >
              {entry.word}
            </button>
          ))}
        </div>
      </div>

      {/* Contrast Note */}
      <div className="p-3.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 space-y-1">
        <div className="flex items-center gap-2">
          <span className="text-base font-black text-[#0F4C45] dark:text-[#6EE7B7] capitalize">
            {item.word}
          </span>
          <span className="text-xs font-semibold text-[#566664] dark:text-slate-400">
            (<span lang="bn">{item.meaningBn}</span>)
          </span>
        </div>
        <p className="text-xs text-[#0E1F1E] dark:text-slate-200">{item.noteEn}</p>
        <p lang="bn" className="text-[11px] text-[#566664] dark:text-slate-400">{item.noteBn}</p>
      </div>

      {/* 4 Accent Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {item.variants.map((v) => {
          const wordKey = `${item.id}_${v.accent}_w`;
          const sentKey = `${item.id}_${v.accent}_s`;
          const isWordPlaying = playingKey === wordKey;
          const isSentPlaying = playingKey === sentKey;
          return (
            <div
              key={v.accent}
              className="p-3.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0E1F1E] dark:text-white">
                    {v.accent}
                  </span>
                  <span className="text-[10px] font-mono text-[#566664] dark:text-slate-400">
                    {v.lang}
                  </span>
                </div>
                <div className="text-xs font-mono font-semibold text-[#0F4C45] dark:text-[#F4A62A]">
                  {v.ipaHint}
                </div>
                <p className="text-[11px] text-[#566664] dark:text-slate-400 leading-snug">
                  {v.tip}
                </p>
                <p className="text-[10px] text-[#566664] dark:text-slate-500 leading-snug">
                  {v.voiceNote}
                </p>
              </div>

              <div className="flex items-center gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => speakVariant(v, false)}
                  className={`flex-1 min-h-[34px] px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer border transition ${
                    isWordPlaying
                      ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                      : 'bg-white dark:bg-[#11201E] text-[#0F4C45] dark:text-[#6EE7B7] border-[#D3DDDA] dark:border-[#1F8A70]/30'
                  }`}
                >
                  {isWordPlaying ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                  <span>Word</span>
                </button>
                <button
                  type="button"
                  onClick={() => speakVariant(v, true)}
                  className={`flex-1 min-h-[34px] px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer border transition ${
                    isSentPlaying
                      ? 'bg-[#F4A62A] text-[#0E1F1E] border-[#F4A62A]'
                      : 'bg-white dark:bg-[#11201E] text-[#566664] dark:text-slate-300 border-[#D3DDDA] dark:border-[#1F8A70]/30'
                  }`}
                >
                  <Headphones className="w-3 h-3" />
                  <span>Shadow</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Dictation Verification */}
      <form
        onSubmit={handleCheckDictation}
        className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-2 border-t border-[#D3DDDA]/70 dark:border-[#1F8A70]/25"
      >
        <div className="flex items-center gap-1.5 text-xs font-bold text-[#0E1F1E] dark:text-white shrink-0">
          <Sparkles className="w-3.5 h-3.5 text-[#F4A62A]" />
          <span>Quick Dictation:</span>
        </div>
        <input
          type="text"
          value={dictationInput}
          onChange={(e) => {
            setDictationInput(e.target.value);
            if (dictationChecked !== null) setDictationChecked(null);
          }}
          placeholder="Type the word you heard..."
          className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/30 text-xs font-mono text-[#0E1F1E] dark:text-white focus:outline-none focus:border-[#0F4C45]"
        />
        <button
          type="submit"
          disabled={!dictationInput.trim()}
          className="min-h-[38px] px-4 rounded-xl bg-[#0F4C45] hover:bg-[#0B3833] text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 transition"
        >
          Check
        </button>
        {dictationChecked !== null && (
          <span
            className={`inline-flex items-center gap-1 text-xs font-bold whitespace-nowrap ${
              dictationChecked ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {dictationChecked ? (
              <>
                <CheckCircle2 className="w-4 h-4" /> Correct!
              </>
            ) : (
              <>
                <XCircle className="w-4 h-4" /> Target: {item.word}
              </>
            )}
          </span>
        )}
      </form>
    </section>
  );
};
