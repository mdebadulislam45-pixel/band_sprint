import React, { useState, useMemo } from 'react';
import {
  ArrowLeft,
  Search,
  Volume2,
  VolumeX,
  Loader2,
  Copy,
  Check,
  X
} from 'lucide-react';
import { ACADEMIC_COLLOCATIONS, CollocationItem } from '../../data/collocationsData';
import { useLexicalVoice } from '../vocab/useLexicalVoice';
import { soundManager } from '../../utils/audioEffects';
import { LexicalTopicPackGrid, LexicalTopicPack, resolveLexicalTopicMeta } from '../vocab/LexicalTopicPackGrid';
import { LexicalAudioToolbar } from '../vocab/LexicalAudioToolbar';

interface CollocationLabPageProps {
  onBack: () => void;
  onShowToast: (msg: string) => void;
}

export const CollocationLabPage: React.FC<CollocationLabPageProps> = ({ onBack, onShowToast }) => {
  const [selectedType, setSelectedType] = useState<string>('All');
  const [selectedTopic, setSelectedTopic] = useState<string>('All');
  const [hasOpenedPack, setHasOpenedPack] = useState<boolean>(false);
  const [packSearchQuery, setPackSearchQuery] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const voice = useLexicalVoice();
  const playingId = voice.activeId;
  const [isSlowRate, setIsSlowRate] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const types = ['All', 'Verb + Noun', 'Adjective + Noun', 'Adverb + Adjective', 'Noun + Noun'];
  const topics = [
    'All',
    'Society & Culture',
    'Environment & Energy',
    'Technology & Science',
    'Education & Work',
    'Economy & Politics'
  ];

  const packs: LexicalTopicPack[] = useMemo(() => {
    const q = packSearchQuery.trim().toLowerCase();
    return topics
      .map((top) => {
        const items =
          top === 'All'
            ? ACADEMIC_COLLOCATIONS
            : ACADEMIC_COLLOCATIONS.filter((item) => item.topic === top);
        const meta =
          top === 'All'
            ? {
                description: 'IELTS Academic collocation practice set for Lexical Resource work.',
                iconKey: 'all' as const
              }
            : resolveLexicalTopicMeta(top);

        return {
          id: top,
          title: top === 'All' ? 'All Academic Collocations' : top,
          description: meta.description,
          iconKey: meta.iconKey,
          primaryCountLabel: `${items.length} pairings`,
          secondaryCountLabel: 'UK voice on tap (generated, not recorded)',
          _count: items.length
        };
      })
      .filter((p) => p._count > 0)
      .filter((p) => !q || p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q));
  }, [packSearchQuery]);

  const filteredCollocations = ACADEMIC_COLLOCATIONS.filter((item) => {
    const matchType = selectedType === 'All' || item.type === selectedType;
    const matchTopic = selectedTopic === 'All' || item.topic === selectedTopic;
    const q = searchQuery.toLowerCase().trim();
    const matchSearch =
      !q ||
      item.phrase.toLowerCase().includes(q) ||
      item.meaning_bn.toLowerCase().includes(q) ||
      item.definition.toLowerCase().includes(q) ||
      item.ieltsExample.toLowerCase().includes(q);

    return matchType && matchTopic && matchSearch;
  });

  const isPackBrowserView = !hasOpenedPack && !searchQuery.trim() && selectedTopic === 'All' && selectedType === 'All';

  const handlePlayVoice = (item: CollocationItem) => {
    voice.play(item.id, `${item.phrase}. Example: ${item.ieltsExample}`, {
      rate: isSlowRate ? 0.75 : 0.96
    });
  };

  const handleCopy = (phrase: string, id: string) => {
    navigator.clipboard.writeText(phrase);
    setCopiedId(id);
    onShowToast(`Copied: "${phrase}"`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="w-full min-h-[calc(100dvh-7rem)] space-y-6 animate-fade-in pb-16">
      {/* Top Bar with Back Button */}
      <div className="flex items-center justify-between gap-3">
        <button
          onClick={
            isPackBrowserView
              ? onBack
              : () => {
                  setHasOpenedPack(false);
                  setSelectedTopic('All');
                  setSelectedType('All');
                  setSearchQuery('');
                  soundManager.playBeep(560, 0.04);
                }
          }
          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45] text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isPackBrowserView ? 'Learn' : 'All Collocation Packs'}</span>
        </button>

        <div className="text-right">
          <div className="text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1] font-mono">COLLOCATION LAB</div>
          <div className="text-[11px] text-[#566664] dark:text-[#96B0AC]">
            {isPackBrowserView
              ? `${ACADEMIC_COLLOCATIONS.length} Pairings · ${topics.length - 1} topic packs + All`
              : `${filteredCollocations.length} Pairings`}
          </div>
        </div>
      </div>

      {/* Hero Banner */}
      <div className="bg-gradient-to-r from-blue-950 via-slate-900 to-indigo-950 text-white p-6 sm:p-7 rounded-2xl shadow-md border border-blue-800/40">
        <div className="flex flex-wrap items-center gap-2 mb-2 text-xs font-mono">
          <span className="text-blue-300 font-bold uppercase tracking-wider">
            {ACADEMIC_COLLOCATIONS.length} PAIRINGS IN THIS LAB
          </span>
          <span className="text-white/40">·</span>
          <span className="text-blue-200">
            Natural Academic Word Pairings
          </span>
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
          Academic Collocations ({ACADEMIC_COLLOCATIONS.length})
        </h1>
        <p className="text-xs sm:text-sm text-slate-300 mt-1 max-w-xl">
          Examiners reward natural word pairings (e.g. <em>"pose a threat"</em> instead of <em>"make a danger"</em>). This lab's {ACADEMIC_COLLOCATIONS.length} pairings are counted once, here; extra collocations on Vocabulary cards are separate examples, not added to this count.
        </p>
      </div>

      {isPackBrowserView ? (
        <LexicalTopicPackGrid
          heading="Choose a Collocation Pack"
          subtitle="Pick an IELTS academic domain and click Start to master high-band word pairings."
          packs={packs}
          searchQuery={packSearchQuery}
          onSearchChange={setPackSearchQuery}
          searchPlaceholder="Search collocation packs..."
          onBrowseAll={() => {
            setSelectedTopic('All');
            setHasOpenedPack(true);
          }}
          browseAllLabel={`Browse All (${ACADEMIC_COLLOCATIONS.length})`}
          onStartPack={(pack) => {
            setSelectedTopic(pack.id);
            setHasOpenedPack(true);
          }}
        />
      ) : (
        <>
          {/* Search Bar */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search collocation or meaning (e.g. pose a threat, stark contrast, deeply ingrained)"
              placeholder="Search collocation or meaning (e.g. pose a threat, stark contrast, deeply ingrained)..."
              className="w-full min-h-[44px] pl-9 pr-9 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] text-xs sm:text-sm bg-white dark:bg-[#11201E] text-[#0E1F1E] dark:text-[#EEF3F1] focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Type Filter Chips + Audio Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              <span className="text-[11px] font-bold text-slate-400 whitespace-nowrap shrink-0 uppercase font-mono">
                Type:
              </span>
              {types.map((type) => {
                const isActive = selectedType === type;
                return (
                  <button
                    key={type}
                    onClick={() => {
                      setSelectedType(type);
                      soundManager.playBeep(600, 0.04);
                    }}
                    className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition border cursor-pointer ${
                      isActive
                        ? 'bg-blue-700 text-white border-blue-700 shadow-2xs'
                        : 'bg-white dark:bg-[#11201E] text-slate-600 dark:text-[#96B0AC] border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45]'
                    }`}
                  >
                    {type}
                  </button>
                );
              })}
            </div>
            <LexicalAudioToolbar
              items={filteredCollocations.map((c) => ({ id: c.id, text: `${c.phrase}. ${c.ieltsExample}` }))}
              isSlowRate={isSlowRate}
              onToggleSlowRate={() => setIsSlowRate((s) => !s)}
              activeId={playingId}
              onActiveIdChange={voice.onBatchActiveChange}
              onActiveStart={voice.onBatchStart}
              stopKey={voice.batchStopKey}
              nounLabel="pairings"
            />
          </div>

          {/* Collocation List */}
          {filteredCollocations.length === 0 && (
            <div className="rounded-2xl border border-dashed border-[#D3DDDA] dark:border-[#1E3330] p-8 text-center space-y-2">
              <h3 className="text-sm font-bold text-slate-800 dark:text-[#EEF3F1]">No collocations match</h3>
              <p className="text-xs text-slate-500">Try a different search or type filter — this lab has {ACADEMIC_COLLOCATIONS.length} pairings in total.</p>
              <button type="button" onClick={() => { setSearchQuery(''); setSelectedType('All'); setSelectedTopic('All'); }} className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F4C45] text-white text-xs font-bold cursor-pointer">Clear filters</button>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredCollocations.map((item) => (
              <div
                key={item.id}
                className="bg-white dark:bg-[#11201E] rounded-2xl border border-[#D3DDDA] dark:border-[#1E3330] p-5 hover:border-[#0F4C45] transition space-y-3 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <span className="font-bold text-blue-700 dark:text-blue-300 uppercase">
                      {item.type}
                    </span>
                    <span className="text-[#566664] dark:text-[#96B0AC]">
                      {item.topic}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-lg font-black text-slate-900 dark:text-[#EEF3F1]">
                      {item.phrase}
                    </h3>
                    <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 font-bengali mt-0.5">
                      বাংলা অর্থ: {item.meaning_bn}
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-[#96B0AC] leading-relaxed">
                    {item.definition}
                  </p>

                  {/* IELTS Example Sentence */}
                  <div className="p-3 bg-slate-50 dark:bg-[#0B1716] rounded-xl border border-slate-100 dark:border-[#1E3330] text-xs text-slate-800 dark:text-[#EEF3F1] italic leading-relaxed">
                    "{item.ieltsExample}"
                  </div>

                  {/* Synonym Alternatives */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#96B0AC]">
                    <span className="font-mono text-slate-400">Synonyms:</span>
                    <span>{item.synonymAlternatives.join(' · ')}</span>
                  </div>
                </div>

                {/* Action Bar */}
                <div className="pt-3 border-t border-slate-100 dark:border-[#1E3330] flex items-center justify-between">
                  <button
                    onClick={() => handlePlayVoice(item)}
                    className="min-h-[44px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#0B1716] hover:bg-blue-100 dark:hover:bg-[#162926] text-slate-700 dark:text-[#EEF3F1] hover:text-blue-800 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                  >
                    {playingId === item.id && voice.voiceTurn?.phase === 'loading' ? (
                      <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin" />
                    ) : playingId === item.id ? (
                      <VolumeX className="w-3.5 h-3.5 text-blue-600" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                    <span>{playingId === item.id && voice.voiceTurn?.phase === 'loading' ? 'Loading voice…' : playingId === item.id ? 'Stop' : 'Studio voice'}</span>
                  </button>

                  <button
                    onClick={() => handleCopy(item.phrase, item.id)}
                    className="min-h-[44px] min-w-[44px] p-2 rounded-xl bg-slate-100 dark:bg-[#0B1716] hover:bg-slate-200 dark:hover:bg-[#162926] text-slate-700 dark:text-[#EEF3F1] transition flex items-center justify-center cursor-pointer"
                    title="Copy collocation"
                  >
                    {copiedId === item.id ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

