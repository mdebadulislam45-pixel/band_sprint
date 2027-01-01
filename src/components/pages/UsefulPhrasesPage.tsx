import React, { useState, useMemo } from 'react';
import {
  ArrowLeft,
  Search,
  Volume2,
  VolumeX,
  Loader2,
  MessageSquare,
  Copy,
  Check,
  Filter,
  X,
  BookOpen
} from 'lucide-react';
import { RICH_PHRASES_DATABASE } from '../../data/richVocabulary';
import { BAND_7_9_PHRASES_AND_IDIOMS } from '../../data/band7to9PhrasesAndIdioms';
import { EXPANSION_PHRASES } from '../../data/lexicalExpansion';
import { useLexicalVoice } from '../vocab/useLexicalVoice';
import { soundManager } from '../../utils/audioEffects';
import { VocabVisualBanner } from '../vocab/VocabVisualCue';
import { LexicalTopicPackGrid, LexicalTopicPack, resolveLexicalTopicMeta } from '../vocab/LexicalTopicPackGrid';
import { LexicalAudioToolbar } from '../vocab/LexicalAudioToolbar';
import { plural } from '../../utils/studentNumbers';
import { consumeGlobalSearchTerm } from '../../utils/globalSearchHandoff';
import { useModalDialog } from '../common/useModalDialog';
import { normalizeVocabTerm } from '../../utils/vocabTerm';

interface UsefulPhrasesPageProps {
  onBack: () => void;
  onShowToast: (msg: string) => void;
}

interface PhraseItem {
  id: string;
  phrase: string;
  meaning_bn: string;
  category: string;
  example: string;
  explanation?: string;
  situation?: string;
  formality?: string;
  ielts_speaking?: string;
  ielts_writing?: string;
  warning?: string;
}

export const USEFUL_PHRASE_CATEGORIES = [
  'All',
  'Everyday',
  'Speaking',
  'IELTS Part 1',
  'IELTS Part 2',
  'IELTS Part 3',
  'Opinion',
  'Agreement',
  'Disagreement',
  'Examples',
  'Comparison',
  'Writing'
] as const;

/** Each phrase belongs to exactly one pack, so pack counts partition the total. */
export function normalizePhraseCategory(raw: string): string {
  const map: Record<string, string> = {
    Fillers: 'Speaking',
    Clarification: 'Speaking',
    Comparing: 'Comparison',
    'Giving Examples': 'Examples',
    Opinions: 'Opinion',
    'Part 1': 'IELTS Part 1',
    'Part 2': 'IELTS Part 2',
    'Part 3': 'IELTS Part 3',
    'Agreement/Disagreement': 'Agreement'
  };
  return map[raw] ?? (USEFUL_PHRASE_CATEGORIES.includes(raw as never) ? raw : 'Speaking');
}

export function buildCombinedUsefulPhrases(): PhraseItem[] {
    const list: PhraseItem[] = [];
    const seen = new Set<string>();

    // 1. From RICH_PHRASES_DATABASE
    for (const p of RICH_PHRASES_DATABASE) {
      if (!seen.has(normalizeVocabTerm(p.phrase))) {
        seen.add(normalizeVocabTerm(p.phrase));
        list.push({
          id: p.id,
          phrase: p.phrase,
          meaning_bn: p.banglaMeaning,
          category: normalizePhraseCategory(p.category),
          example: p.exampleSentence,
          explanation: p.explanation || '',
          situation: p.situation || undefined,
          formality: p.formality || undefined,
          ielts_speaking: p.ieltsSpeakingUsefulness || undefined,
          ielts_writing: p.ieltsWritingUsefulness || undefined,
          warning: undefined
        });
      }
    }

    // 2. From BAND_7_9_PHRASES_AND_IDIOMS (type phrase)
    for (const item of BAND_7_9_PHRASES_AND_IDIOMS) {
      if (item.category === 'phrase' && !seen.has(normalizeVocabTerm(item.word))) {
        seen.add(normalizeVocabTerm(item.word));
        let cat = 'Speaking';
        const w = item.word.toLowerCase();
        if (w.includes('opinion') || w.includes('perspective') || w.includes('concerned')) cat = 'Opinion';
        else if (w.includes('contrast') || w.includes('hand') || w.includes('comparison') || w.includes('opposed')) cat = 'Comparison';
        else if (w.includes('agree') || w.includes('consensus') || w.includes('terms with')) cat = 'Agreement';
        else if (w.includes('instance') || w.includes('particular')) cat = 'Examples';
        else if (w.includes('extent') || w.includes('degree') || w.includes('large') || w.includes('saying')) cat = 'Everyday';
        else cat = 'Speaking';

        list.push({
          id: item.id,
          phrase: item.word,
          meaning_bn: item.meaning_bn,
          category: cat,
          example: item.example,
          explanation: item.definition || '', // no English gloss authored for this bank; do not template one
          situation: item.topic || undefined,
          formality: undefined,
          ielts_speaking: item.ielts_usage || undefined,
          ielts_writing: undefined,
          warning: item.warning || undefined
        });
      }
    }

    // 3. Lexical expansion phrases (2026-12-24)
    for (const item of EXPANSION_PHRASES) {
      if (!seen.has(normalizeVocabTerm(item.word))) {
        seen.add(normalizeVocabTerm(item.word));
        const w = item.word.toLowerCase();
        let cat = 'Speaking';
        if (w.includes('opinion') || w.includes('view') || w.includes('standpoint') || w.includes('perspective')) cat = 'Opinion';
        else if (w.includes('contrast') || w.includes('whereas') || w.includes('comparison') || w.includes('unlike')) cat = 'Comparison';
        else if (w.includes('instance') || w.includes('example') || w.includes('illustrat')) cat = 'Examples';
        else if (item.topic === 'IELTS Writing' || item.topic === 'Academic English') cat = 'Writing';
        else if (item.topic === 'IELTS Speaking') cat = 'Speaking';
        list.push({
          id: item.id,
          phrase: item.word,
          meaning_bn: item.meaning_bn,
          category: cat,
          example: item.example,
          explanation: item.definition,
          situation: item.topic,
          formality: undefined,
          ielts_speaking: item.ielts_usage || undefined,
          ielts_writing: undefined,
          warning: item.warning || undefined
        });
      }
    }

    return list;
}

export const UsefulPhrasesPage: React.FC<UsefulPhrasesPageProps> = ({ onBack, onShowToast }) => {
  const combinedPhrases = React.useMemo(buildCombinedUsefulPhrases, []);

  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  // Global-search handoff: land on the tapped phrase, not the pack browser.
  const [searchQuery, setSearchQuery] = useState<string>(() => consumeGlobalSearchTerm('phrases'));
  const [hasOpenedPack, setHasOpenedPack] = useState<boolean>(() => searchQuery.trim().length > 0);
  const [packSearchQuery, setPackSearchQuery] = useState<string>('');
  const [selectedPhrase, setSelectedPhrase] = useState<PhraseItem | null>(null);
  const voice = useLexicalVoice();
  const playingId = voice.activeId;
  const [isSlowRate, setIsSlowRate] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const categories: string[] = [...USEFUL_PHRASE_CATEGORIES];

  const categoryMatch = (phraseCat: string, selectedCat: string) =>
    selectedCat === 'All' || phraseCat === selectedCat;

  const packs: LexicalTopicPack[] = useMemo(() => {
    const q = packSearchQuery.trim().toLowerCase();
    return categories
      .map((cat) => {
        const items = combinedPhrases.filter((p) => categoryMatch(p.category, cat));
        const meta =
          cat === 'All'
            ? {
                description: 'Complete library of IELTS discourse markers, opinion openers, and connectors.',
                iconKey: 'all' as const
              }
            : resolveLexicalTopicMeta(cat);
        return {
          id: cat,
          title: cat === 'All' ? 'All useful phrase packs' : cat,
          description: meta.description,
          iconKey: meta.iconKey,
          primaryCountLabel: plural(items.length, 'phrase'),
          secondaryCountLabel: 'UK voice on tap (generated, not recorded)',
          _count: items.length
        };
      })
      .filter((p) => p._count > 0)
      .filter((p) => !q || p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q));
  }, [combinedPhrases, packSearchQuery]);

  const filteredPhrases = combinedPhrases.filter((p) => {
    const matchCategory = categoryMatch(p.category, selectedCategory);

    const q = searchQuery.trim().toLowerCase();
    const matchSearch =
      !q ||
      p.phrase.toLowerCase().includes(q) ||
      p.meaning_bn.toLowerCase().includes(q) ||
      p.example.toLowerCase().includes(q);

    return matchCategory && matchSearch;
  });

  const isPackBrowserView = !hasOpenedPack && !searchQuery.trim() && selectedCategory === 'All';

  const handlePlayVoice = (item: PhraseItem, e?: React.MouseEvent) => {
    e?.stopPropagation();
    voice.play(item.id, `${item.phrase}. For example: ${item.example}`, {
      rate: isSlowRate ? 0.75 : 0.96
    });
  };
  const closeSelectedPhrase = () => {
    voice.stop();
    setSelectedPhrase(null);
  };
  // Phrase-detail dialog: Escape, focus trap, initial + return focus,
  // scroll lock. Escape takes the same path as the close button.
  const phraseDialogRef = useModalDialog({
    isOpen: selectedPhrase !== null,
    onClose: closeSelectedPhrase,
  });

  const handleCopy = (text: string, id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    onShowToast(`Copied: "${text}"`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="w-full min-h-[calc(100dvh-7rem)] space-y-5 animate-fade-in pb-16">
      {/* Top Bar with Back Button */}
      <div className="flex items-center justify-between gap-3">
        <button
          onClick={
            isPackBrowserView
              ? onBack
              : () => {
                  setHasOpenedPack(false);
                  setSelectedCategory('All');
                  setSearchQuery('');
                  soundManager.playBeep(560, 0.04);
                }
          }
          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45] text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isPackBrowserView ? 'Learn' : 'All useful phrase packs'}</span>
        </button>

        <div className="text-right">
          <div className="text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1] font-mono">USEFUL PHRASE PACKS</div>
          <div className="text-[11px] text-[#566664] dark:text-[#96B0AC]">
            {isPackBrowserView ? `${plural(combinedPhrases.length, 'phrase')} · ${plural(packs.length, 'pack')}` : `${filteredPhrases.length} Items`}
          </div>
        </div>
      </div>

      {/* Hero Banner */}
      <div className="bg-[#0F4C45] text-white p-5 sm:p-6 rounded-2xl shadow-sm border border-blue-800/50">
        <div className="flex items-center gap-2 mb-1 text-xs font-mono">
          <span className="text-blue-300 font-bold uppercase tracking-wider">
            BAND 7–9 DISCOURSE
          </span>
          <span className="text-white/40">·</span>
          <span className="text-blue-200">🇬🇧 British Pronunciation</span>
        </div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
          Useful phrase packs
        </h1>
        <p className="text-xs sm:text-sm text-blue-100/90 mt-1 max-w-xl">
          Connective phrases and discussion openers for Speaking and Writing. This is the Useful phrase packs set — different from the larger Vocabulary phrase bank in Vocabulary, so the counts differ.
        </p>
      </div>

      {isPackBrowserView ? (
        <LexicalTopicPackGrid
          heading="Choose a useful phrase pack"
          subtitle="Pick a Speaking or Essay discourse pack and click Start to explore examples and Bangla nuances."
          packs={packs}
          searchQuery={packSearchQuery}
          onSearchChange={setPackSearchQuery}
          searchPlaceholder="Search phrase packs..."
          onBrowseAll={() => {
            setSelectedCategory('All');
            setHasOpenedPack(true);
          }}
          browseAllLabel={`Browse All (${combinedPhrases.length})`}
          onStartPack={(pack) => {
            setSelectedCategory(pack.id);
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
          aria-label="Search phrase in English or Bengali (e.g. In the long run, তীব্র বৈপরীত্যে, In my opinion)"
          placeholder="Search phrase in English or Bengali (e.g. In the long run, তীব্র বৈপরীত্যে, In my opinion)..."
          className="w-full min-h-[44px] pl-9 pr-9 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#0F4C45] bg-white dark:bg-[#11201E] text-[#0E1F1E] dark:text-[#EEF3F1]"
        />
        {searchQuery && (
          <button
            onClick={() => setSearchQuery('')}
            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Category Filter Chips + Audio Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          <span className="text-[11px] font-bold text-slate-400 whitespace-nowrap shrink-0 flex items-center gap-1 font-mono uppercase">
            <Filter className="w-3.5 h-3.5 text-blue-600" />
            Category:
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {categories.map((cat) => {
              const isActive = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  onClick={() => {
                    setSelectedCategory(cat);
                    soundManager.playBeep(600, 0.04);
                  }}
                  className={`min-h-[44px] px-3 py-1 rounded-xl text-xs font-bold whitespace-nowrap transition border cursor-pointer ${
                    isActive
                      ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                      : 'bg-white dark:bg-[#11201E] text-slate-600 dark:text-[#96B0AC] border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>
        <LexicalAudioToolbar
          items={filteredPhrases.map((p) => ({ id: p.id, text: `${p.phrase}. ${p.example}` }))}
          isSlowRate={isSlowRate}
          onToggleSlowRate={() => setIsSlowRate((s) => !s)}
          activeId={playingId}
          onActiveIdChange={voice.onBatchActiveChange}
          onActiveStart={voice.onBatchStart}
          stopKey={voice.batchStopKey}
          nounLabel="phrases"
        />
      </div>

      {/* Phrase Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {filteredPhrases.map((item) => (
          <div
            key={item.id}
            onClick={() => setSelectedPhrase(item)}
            className="p-4 rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] hover:border-blue-400 transition cursor-pointer flex flex-col justify-between space-y-3 group"
          >
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider bg-blue-50 text-blue-700 px-2 py-0.5 rounded-md border border-blue-100">
                  {item.category}
                </span>

                <div className="flex items-center gap-1">
                  <button
                    onClick={(e) => handlePlayVoice(item, e)}
                    className="p-1.5 rounded-lg bg-slate-100 hover:bg-blue-100 text-slate-700 hover:text-blue-700 transition cursor-pointer"
                    title="Listen in British English"
                  >
                    {playingId === item.id && voice.voiceTurn?.phase === 'loading' ? (
                      <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin" />
                    ) : playingId === item.id ? (
                      <VolumeX className="w-3.5 h-3.5 text-blue-600" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <button
                    onClick={(e) => handleCopy(item.phrase, item.id, e)}
                    className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer"
                    title="Copy phrase"
                  >
                    {copiedId === item.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-[#EEF3F1] group-hover:text-blue-700 dark:group-hover:text-blue-400 transition">
                  {item.phrase}
                </h3>
                <p className="text-xs font-bold text-emerald-800 dark:text-emerald-400 mt-0.5 font-bengali leading-relaxed">
                  <span lang="bn">বাংলা অর্থ</span>: <span lang="bn">{item.meaning_bn}</span>
                </p>
              </div>

              {/* Visual Category & Mnemonic Cue */}
              <VocabVisualBanner
                item={item.phrase}
                topic={item.category}
                category="phrase"
                compact={true}
              />

              <p className="text-xs text-slate-600 dark:text-[#96B0AC] italic bg-slate-50 dark:bg-[#0B1716] p-2.5 rounded-xl border border-slate-100 dark:border-[#1E3330]">
                "{item.example}"
              </p>
            </div>

            <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-[#1E3330] text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 text-blue-900 dark:text-blue-300 font-bold text-[11px] font-bengali flex items-center gap-1 transition">
                <BookOpen className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                <span lang="bn">বিস্তারিত অর্থ ও পরীক্ষার টিপস দেখুন →</span>
              </span>
            </div>
          </div>
        ))}
      </div>

      {filteredPhrases.length === 0 && (
        <div className="p-10 text-center bg-white dark:bg-[#11201E] rounded-2xl border border-[#D3DDDA] dark:border-[#1E3330] space-y-3">
          <MessageSquare className="w-8 h-8 text-slate-400 mx-auto" />
          <h3 className="text-sm font-bold text-slate-800 dark:text-[#EEF3F1]">No phrases found</h3>
          <p className="text-xs text-slate-500 dark:text-[#96B0AC] max-w-sm mx-auto">
            Try adjusting your search query or reset the category filter to view more IELTS phrases.
          </p>
          <button
            onClick={() => {
              setSearchQuery('');
              setSelectedCategory('All');
            }}
            className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold text-xs cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      )}
        </>
      )}

      {/* Phrase Details Modal - Light-themed, accessible, mobile-first, zero blanking */}
      {selectedPhrase && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) closeSelectedPhrase();
          }}
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-fade-in"
        >
          <div
            ref={phraseDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Phrase details"
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-lg w-full max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-4 shadow-2xl border-2 border-slate-200 animate-fade-in relative text-slate-900"
          >
            {/* Header */}
            <div className="sticky top-0 z-10 -mx-5 px-5 sm:-mx-6 sm:px-6 -mt-5 pt-5 sm:-mt-6 sm:pt-6 flex items-center justify-between pb-2 border-b border-slate-100 bg-white">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider bg-blue-50 text-blue-700 px-2.5 py-0.5 rounded-md border border-blue-200">
                  {selectedPhrase.category}
                </span>
                <span className="text-[10px] font-mono font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                  {selectedPhrase.formality || selectedPhrase.category}
                </span>
              </div>
              <button
                type="button"
                onClick={closeSelectedPhrase}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition active:scale-95"
                title="Close dialog"
                aria-label="Close dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Phrase Title & Audio */}
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-xl sm:text-2xl font-black text-slate-900 leading-snug">
                  "{selectedPhrase.phrase}"
                </h2>
                <button
                  type="button"
                  onClick={() => handlePlayVoice(selectedPhrase)}
                  className="p-2.5 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 transition shrink-0 shadow-2xs active:scale-95"
                  title="Listen in British accent"
                  aria-label="Pronounce in British accent"
                >
                  {playingId === selectedPhrase.id && voice.voiceTurn?.phase === 'loading' ? (
                    <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />
                  ) : playingId === selectedPhrase.id ? (
                    <VolumeX className="w-4 h-4 text-blue-600" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
              </div>

              {/* Visual Banner */}
              <VocabVisualBanner
                item={selectedPhrase.phrase}
                topic={selectedPhrase.category}
                category="phrase"
              />

              {/* Bangla Meaning Box */}
              <div className="p-3.5 rounded-2xl bg-amber-50/90 border border-amber-300 text-slate-900 text-xs sm:text-sm font-medium shadow-2xs space-y-1">
                <div lang="bn" className="font-mono text-[11px] uppercase font-bold text-amber-900">
                  বাংলা অর্থ ও মূল ভাব:
                </div>
                <div lang="bn" className="font-extrabold text-slate-900 text-sm sm:text-base font-bengali leading-snug">
                  {selectedPhrase.meaning_bn}
                </div>
              </div>
            </div>

            {/* Practice Context & Deep IELTS Details */}
            <div className="space-y-2.5 text-xs">
              {/* Practice Example */}
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                <span className="text-[10px] uppercase font-bold text-slate-500 block mb-1 font-mono">
                  Practice Example in Context
                </span>
                <p className="text-slate-800 italic font-serif leading-relaxed text-xs sm:text-sm">
                  "{selectedPhrase.example}"
                </p>
              </div>

              {/* Academic Meaning & Explanation (only when authored) */}
              {selectedPhrase.explanation && (
                <div className="bg-blue-50/70 p-3 rounded-2xl border border-blue-200">
                  <span className="text-[10px] uppercase font-bold text-blue-800 block mb-1 font-mono">
                    📖 Academic English Nuance & Purpose
                  </span>
                  <p className="text-slate-800 leading-relaxed font-medium">
                    {selectedPhrase.explanation}
                  </p>
                </div>
              )}

              {/* Exam Timing & Situation */}
              {selectedPhrase.situation && (
                <div className="bg-slate-100/80 p-3 rounded-2xl border border-slate-200">
                  <span className="text-[10px] uppercase font-bold text-slate-600 block mb-1 font-mono">
                    ⏱️ Optimal Exam Setting & Timing
                  </span>
                  <p className="text-slate-800 leading-relaxed font-medium">
                    {selectedPhrase.situation}
                  </p>
                </div>
              )}

              {/* IELTS Speaking Application (only when authored) */}
              {selectedPhrase.ielts_speaking && (
              <div className="bg-rose-50/80 p-3 rounded-2xl border border-rose-200">
                <span className="text-[10px] uppercase font-bold text-rose-700 block mb-1 font-mono">
                  🗣️ IELTS Speaking Application
                </span>
                <p className="text-slate-800 leading-relaxed font-medium">
                  {selectedPhrase.ielts_speaking}
                </p>
              </div>
              )}

              {/* IELTS Writing Application (only when authored) */}
              {selectedPhrase.ielts_writing && (
              <div className="bg-purple-50/80 p-3 rounded-2xl border border-purple-200">
                <span className="text-[10px] uppercase font-bold text-purple-700 block mb-1 font-mono">
                  ✍️ IELTS Writing Application (Task 2)
                </span>
                <p className="text-slate-800 leading-relaxed font-medium">
                  {selectedPhrase.ielts_writing}
                </p>
              </div>
              )}

              {/* Candidate Pitfall / Warning */}
              {selectedPhrase.warning && (
                <div className="bg-amber-50/80 p-3 rounded-2xl border border-amber-200 text-amber-950">
                  <span className="text-[10px] uppercase font-bold text-amber-800 block mb-0.5 font-mono">
                    ⚠️ Candidate Note
                  </span>
                  <p className="leading-relaxed font-medium text-[11px]">
                    {selectedPhrase.warning}
                  </p>
                </div>
              )}
            </div>

            {/* Footer Buttons */}
            <div className="sticky bottom-0 z-10 -mx-5 px-5 sm:-mx-6 sm:px-6 -mb-5 pb-5 sm:-mb-6 sm:pb-6 pt-2 flex items-center justify-between border-t border-slate-100 gap-2 bg-white">
              <button
                type="button"
                onClick={(e) => handleCopy(selectedPhrase.phrase, selectedPhrase.id, e)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1.5 transition active:scale-95"
              >
                {copiedId === selectedPhrase.id ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-700 font-bold">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-slate-500" />
                    <span>Copy Phrase</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={closeSelectedPhrase}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-xs transition active:scale-95"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
