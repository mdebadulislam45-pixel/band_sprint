import React, { useState, useEffect, useMemo } from 'react';
import {
  Volume2,
  Copy,
  Check,
  Archive,
  CheckCircle2,
  AlertTriangle,
  Lightbulb,
  Search,
  ChevronRight,
  ArrowLeft
} from 'lucide-react';
import { VocabCard } from '../../types';
import { BanglaText } from '../common/BanglaText';
import { soundManager } from '../../utils/audioEffects';
import { speakWithWebSpeech, stopSpeech } from '../../utils/britishVoice';
import { audioService, AudioPlaybackState } from '../../services/audioService';
import { AudioPlaybackWaveform } from '../audio/AudioPlaybackWaveform';
import { VocabVisualBanner } from './VocabVisualCue';
import { LexicalTopicPackGrid, LexicalTopicPack, LexicalIconKey } from './LexicalTopicPackGrid';
import { LexicalAudioToolbar } from './LexicalAudioToolbar';

interface IdiomsViewProps {
  idioms: VocabCard[];
  onToggleMastery: (id: string, e?: React.MouseEvent) => void;
  onSendToVault: (card: VocabCard, e?: React.MouseEvent) => void;
  onCopy: (card: VocabCard, e?: React.MouseEvent) => void;
  copiedId: string | null;
}

interface IdiomPackDef {
  id: string;
  title: string;
  description: string;
  iconKey: LexicalIconKey;
  match: (card: VocabCard) => boolean;
}

const IDIOM_PACK_DEFS: IdiomPackDef[] = [
  {
    id: 'all',
    title: 'Complete IELTS Idioms Pack',
    description: 'Full collection of natural Band 7–9 expressions for Speaking Parts 1, 2, and 3.',
    iconKey: 'all',
    match: () => true
  },
  {
    id: 'work_effort',
    title: 'Work, Effort & Achievement',
    description: 'Idioms for ambition, determination, solving problems, and workplace success.',
    iconKey: 'work',
    match: (c) => {
      const hay = `${c.topic} ${c.item} ${c.definition} ${c.exampleSentence}`.toLowerCase();
      return /work|job|career|effort|determin|ambit|stone|bird|grind|mile|succeed|study|learn|exam/.test(hay);
    }
  },
  {
    id: 'people_life',
    title: 'People, Friends & Everyday Life',
    description: 'Warm, conversational idioms for hobbies, loyalty, empathy, and personal stories.',
    iconKey: 'lifestyle',
    match: (c) => {
      const hay = `${c.topic} ${c.item} ${c.definition} ${c.exampleSentence}`.toLowerCase();
      return /friend|family|loyal|thick|thin|ice|cake|eye|lifestyle|daily|hobby|feel|happy|smile/.test(hay);
    }
  },
  {
    id: 'society_change',
    title: 'Society, Trends & Change',
    description: 'Expressions for social shifts, consequences, snowball effects, and urban life.',
    iconKey: 'society',
    match: (c) => {
      const hay = `${c.topic} ${c.item} ${c.definition} ${c.exampleSentence}`.toLowerCase();
      return /society|trend|snowball|expense|cost|city|social|public|culture|change|modern/.test(hay);
    }
  },
  {
    id: 'decisions_problems',
    title: 'Decisions, Risk & Dilemmas',
    description: 'Idioms for weighing pros and cons, facing obstacles, and making tough choices.',
    iconKey: 'opinion',
    match: (c) => {
      const hay = `${c.topic} ${c.item} ${c.definition} ${c.exampleSentence}`.toLowerCase();
      return /risk|problem|sword|edge|fence|bullet|corner|challenge|difficult|choice|decide|dilemma/.test(hay);
    }
  },
  {
    id: 'c1_c2_mastery',
    title: 'Band 8+ C1 & C2 Mastery',
    description: 'Sophisticated idiomatic expressions calibrated for Band 8.0–9.0 Speaking descriptors.',
    iconKey: 'idiom',
    match: (c) => c.cefr === 'C1' || c.cefr === 'C2'
  }
];

export const IdiomsView: React.FC<IdiomsViewProps> = ({
  idioms,
  onToggleMastery,
  onSendToVault,
  onCopy,
  copiedId
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [packSearchQuery, setPackSearchQuery] = useState('');
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>('all');
  const [activePackId, setActivePackId] = useState<string | null>(null);
  const [activeIdiomIndex, setActiveIdiomIndex] = useState(0);
  const [pronouncingItem, setPronouncingItem] = useState<string | null>(null);
  const [isSlowRate, setIsSlowRate] = useState<boolean>(false);
  const [audioPlaybackState, setAudioPlaybackState] = useState<AudioPlaybackState>(audioService.getState());

  useEffect(() => {
    const unsub = audioService.subscribe((s) => {
      setAudioPlaybackState(s);
      if (!s.isPlaying && !s.isLoading) {
        setPronouncingItem(null);
      }
    });
    return unsub;
  }, []);

  const packs: LexicalTopicPack[] = useMemo(() => {
    const q = packSearchQuery.trim().toLowerCase();
    return IDIOM_PACK_DEFS.map((def) => {
      const items = idioms.filter(def.match);
      const mastered = items.filter((i) => i.mastered).length;
      return {
        id: def.id,
        title: def.title,
        description: def.description,
        iconKey: def.iconKey,
        primaryCountLabel: `${items.length} idioms`,
        secondaryCountLabel: 'UK voice on tap (generated, not recorded)',
        tertiaryCountLabel: mastered > 0 ? `${mastered} mastered` : undefined,
        _count: items.length
      };
    })
      .filter((p) => p._count > 0)
      .filter((p) => !q || p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q));
  }, [idioms, packSearchQuery]);

  const activePackDef = IDIOM_PACK_DEFS.find((d) => d.id === activePackId) || IDIOM_PACK_DEFS[0];

  const filtered = idioms.filter((item) => {
    const matchPack = !activePackId || activePackDef.match(item);
    const matchDiff = selectedDifficulty === 'all' || item.cefr === selectedDifficulty;
    const q = searchQuery.trim().toLowerCase();
    const matchSearch =
      !q ||
      item.item.toLowerCase().includes(q) ||
      item.banglaMeaning.toLowerCase().includes(q) ||
      item.definition.toLowerCase().includes(q) ||
      item.exampleSentence.toLowerCase().includes(q);

    return matchPack && matchDiff && matchSearch;
  });

  const activeIdiom = filtered[activeIdiomIndex] || filtered[0];

  const handlePronounce = (text: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    stopSpeech();
    setPronouncingItem(text);
    speakWithWebSpeech(text, {
      rate: isSlowRate ? 0.75 : 0.96,
      onEnd: () => setPronouncingItem(null),
      onError: () => setPronouncingItem(null)
    });
    soundManager.playBeep(560, 0.06);
  };

  if (!activePackId && !searchQuery.trim() && selectedDifficulty === 'all') {
    return (
      <div className="w-full space-y-5">
        <LexicalTopicPackGrid
          heading="Idiom Topic Packs"
          subtitle="Pick a Speaking topic pack to practice natural Band 7–9 idiomatic expressions with British audio and Bangla meanings."
          packs={packs}
          searchQuery={packSearchQuery}
          onSearchChange={setPackSearchQuery}
          searchPlaceholder="Search idiom packs..."
          onBrowseAll={() => {
            setActivePackId('all');
            setActiveIdiomIndex(0);
          }}
          browseAllLabel={`Browse All (${idioms.length})`}
          onStartPack={(pack) => {
            setActivePackId(pack.id);
            setActiveIdiomIndex(0);
          }}
        />
      </div>
    );
  }

  return (
    <div className="w-full space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            setActivePackId(null);
            setSearchQuery('');
            setSelectedDifficulty('all');
            setActiveIdiomIndex(0);
            soundManager.playBeep(560, 0.04);
          }}
          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45] text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>All Idiom Packs</span>
        </button>

        {activePackId && (
          <div className="flex flex-wrap items-center gap-3">
            <LexicalAudioToolbar
              items={filtered.map((item) => ({
                id: item.item,
                text: `${item.item}. ${item.exampleSentence}`
              }))}
              isSlowRate={isSlowRate}
              onToggleSlowRate={() => setIsSlowRate((s) => !s)}
              activeId={pronouncingItem}
              onActiveIdChange={setPronouncingItem}
              nounLabel="idioms"
            />
            <div className="text-xs font-semibold text-[#566664] dark:text-[#96B0AC]">
              Pack: <span className="font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">{activePackDef.title}</span> · {filtered.length} idioms
            </div>
          </div>
        )}
      </div>

      {/* Search & Difficulty Filter Bar */}
      <div className="bg-white dark:bg-[#11201E] rounded-2xl border border-[#D3DDDA] dark:border-[#1E3330] p-4 sm:p-5 flex flex-col sm:flex-row gap-3 items-stretch justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setActiveIdiomIndex(0);
            }}
            aria-label="Search idioms or meanings (e.g. break the ice, blue moon)"
            placeholder="Search idioms or meanings (e.g. break the ice, blue moon)..."
            className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] text-xs sm:text-sm focus:outline-hidden focus:ring-2 focus:ring-[#0F4C45] bg-[#F7F9F8] dark:bg-[#0B1716] text-[#0E1F1E] dark:text-[#EEF3F1]"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#0B1716] rounded-xl max-w-full overflow-x-auto snap-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border border-slate-200/80 dark:border-[#1E3330]">
          {['all', 'B1', 'B2', 'C1', 'C2'].map((diff) => (
            <button
              key={diff}
              type="button"
              onClick={() => {
                setSelectedDifficulty(diff);
                setActiveIdiomIndex(0);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                selectedDifficulty === diff
                  ? 'bg-white dark:bg-[#11201E] text-slate-900 dark:text-white shadow-2xs font-black'
                  : 'text-slate-600 dark:text-[#96B0AC] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {diff === 'all' ? 'All Levels' : diff}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#11201E] rounded-2xl border border-[#D3DDDA] dark:border-[#1E3330] p-8 text-center space-y-3">
          <Lightbulb className="w-8 h-8 text-amber-500 mx-auto" />
          <h4 className="text-base font-bold text-slate-800 dark:text-[#EEF3F1]">No idioms found</h4>
          <p className="text-xs text-slate-500 dark:text-[#96B0AC]">Try adjusting your search query or level filter.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Focused Idiom Card (Dedicated IELTS Treatment) */}
          <div className="lg:col-span-8 bg-white rounded-3xl border-2 border-slate-200/90 p-4 sm:p-8 shadow-xs space-y-5">
            {/* Header with Badges & Actions */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 gap-2">
              <div className="flex items-center gap-2">
                <span className="px-3 py-1 rounded-full bg-purple-100 text-purple-900 font-mono text-xs font-black border border-purple-200">
                  {activeIdiom.cefr || 'B2'}
                </span>
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider font-mono">
                  IELTS Speaking Band 8.0+
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => handlePronounce(activeIdiom.item, e)}
                  aria-label="Listen to pronunciation"
                  className="min-w-[44px] min-h-[44px] p-2 rounded-xl text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 transition active:scale-95 flex items-center justify-center shadow-2xs"
                  title="Hear British Pronunciation"
                >
                  <Volume2 className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={(e) => onCopy(activeIdiom, e)}
                  aria-label="Copy idiom"
                  className="min-w-[44px] min-h-[44px] p-2 rounded-xl text-slate-600 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition active:scale-95 flex items-center justify-center shadow-2xs"
                  title="Copy idiom text"
                >
                  {copiedId === activeIdiom.id ? (
                    <Check className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={(e) => onSendToVault(activeIdiom, e)}
                  aria-label="Save to review vault"
                  className="min-w-[44px] min-h-[44px] p-2 rounded-xl text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition active:scale-95 flex items-center justify-center shadow-2xs"
                  title="Add to Review Vault"
                >
                  <Archive className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Large Uppercase Idiom Title */}
            <div className="space-y-1">
              <div className="text-[11px] font-mono font-bold text-purple-600 uppercase tracking-wider">
                Target Expression
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight uppercase">
                {activeIdiom.item}
              </h2>

              {/* Visual Frequency Waveform during pronunciation */}
              {(pronouncingItem === activeIdiom.item || (audioPlaybackState.isPlaying && pronouncingItem === activeIdiom.item)) && (
                <div className="flex items-center gap-2 py-1 animate-fade-in">
                  <AudioPlaybackWaveform
                    isPlaying={audioPlaybackState.isPlaying}
                    isLoading={audioPlaybackState.isLoading}
                    height={28}
                    barCount={20}
                    showLabel={true}
                    label={audioPlaybackState.isLoading ? 'Processing Pronunciation...' : audioPlaybackState.activeVoiceLabel || 'Device voice'}
                  />
                </div>
              )}
            </div>

            {/* Visual Cue & Mnemonic Banner */}
            <VocabVisualBanner
              item={activeIdiom.item}
              topic={activeIdiom.topic}
              category="idiom"
            />

            {/* Meaning & Bangla Meaning Block */}
            <div className="p-4 rounded-2xl bg-amber-50/80 border border-amber-300 text-slate-900 space-y-1.5 shadow-2xs font-bengali">
              <div className="text-[11px] font-mono font-bold uppercase text-amber-800">
                Meaning (<span lang="bn">অর্থ</span>)
              </div>
              <BanglaText as="div" className="text-base sm:text-lg font-bold text-slate-950 font-bengali leading-snug">
                {activeIdiom.banglaMeaning}
              </BanglaText>
              <p className="text-xs text-slate-700 leading-relaxed pt-0.5 font-sans">
                {activeIdiom.definition}
              </p>
            </div>

            {/* Practical Speaking Situation */}
            <div className="space-y-1.5 font-bengali">
              <div className="text-[11px] font-mono font-bold uppercase text-slate-400 font-sans">
                When & Where to Use (<span lang="bn">ব্যবহারের পরিস্থিতি</span>)
              </div>
              <div className="p-3.5 rounded-2xl bg-indigo-50/60 border border-indigo-200 text-xs sm:text-sm text-indigo-950 font-medium leading-relaxed font-bengali">
                {activeIdiom.banglaExplanation ||
                  activeIdiom.ieltsUsage ||
                  'Naturally used in IELTS Speaking Parts 1 & 2 when conveying personal feelings or narrative color.'}
              </div>
            </div>

            {/* Practice Example Sentence */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono font-bold uppercase text-slate-400">
                  Practice Sample Response
                </span>
                <button
                  type="button"
                  onClick={() => handlePronounce(activeIdiom.exampleSentence)}
                  className="text-blue-700 hover:text-blue-900 text-xs font-bold flex items-center gap-1"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Listen</span>
                </button>
              </div>
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs sm:text-sm font-serif italic text-slate-800 leading-relaxed">
                "{activeIdiom.exampleSentence}"
              </div>

              {/* Visual Frequency Waveform during example pronunciation */}
              {(pronouncingItem === activeIdiom.exampleSentence || (audioPlaybackState.isPlaying && pronouncingItem === activeIdiom.exampleSentence)) && (
                <div className="flex items-center gap-2 py-1 animate-fade-in">
                  <AudioPlaybackWaveform
                    isPlaying={audioPlaybackState.isPlaying}
                    isLoading={audioPlaybackState.isLoading}
                    height={26}
                    barCount={18}
                    showLabel={true}
                    label={audioPlaybackState.isLoading ? 'Buffering Example...' : audioPlaybackState.activeVoiceLabel || 'Device voice'}
                  />
                </div>
              )}
            </div>

            {/* Strict Examiner Caution Badge */}
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-rose-700">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>Examiner Caution / <span lang="bn">সতর্কতা</span></span>
              </div>
              <p className="text-[11px] leading-relaxed">
                Use in <strong>IELTS Speaking Parts 1 & 2</strong> to demonstrate idiomatic fluency. Avoid using in Academic Writing Task 1 reports or formal essays.
              </p>
            </div>

            {/* Bottom Actions */}
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
              <span className="text-xs text-slate-500 font-mono">
                Idiom {activeIdiomIndex + 1} of {filtered.length}
              </span>

              <button
                type="button"
                onClick={(e) => onToggleMastery(activeIdiom.id, e)}
                className={`min-h-[44px] px-5 py-2.5 rounded-2xl text-xs font-bold transition active:scale-95 flex items-center gap-2 ${
                  activeIdiom.mastered
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-slate-900 hover:bg-black text-white'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{activeIdiom.mastered ? 'Mastered ✓' : 'Mark as Mastered'}</span>
              </button>
            </div>
          </div>

          {/* Right Column: Browseable Idiom Library List */}
          <div className="lg:col-span-4 bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h4 className="text-xs font-mono font-bold uppercase text-slate-700">
                All Idioms ({filtered.length})
              </h4>
              <span className="text-[11px] text-slate-400 font-mono">Tap to inspect</span>
            </div>

            <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
              {filtered.map((item, idx) => {
                const isSelected = activeIdiomIndex === idx;
                return (
                  <div
                    key={item.id}
                    onClick={() => setActiveIdiomIndex(idx)}
                    className={`p-3 rounded-2xl border transition cursor-pointer flex items-center justify-between gap-2.5 ${
                      isSelected
                        ? 'bg-purple-50/80 border-purple-400 shadow-2xs'
                        : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate uppercase">
                        {item.item}
                      </div>
                      <BanglaText as="div" className="text-[11px] text-slate-500 truncate font-bengali">
                        {item.banglaMeaning}
                      </BanglaText>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.mastered && (
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      )}
                      <ChevronRight className="w-4 h-4 text-slate-400" />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
