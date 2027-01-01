import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  Search,
  Volume2,
  VolumeX,
  Loader2,
  Lightbulb,
  AlertTriangle,
  Copy,
  Check,
  X,
  BookOpen
} from 'lucide-react';
import { RICH_IDIOMS_DATABASE } from '../../data/richVocabulary';
import { BAND_7_9_PHRASES_AND_IDIOMS } from '../../data/band7to9PhrasesAndIdioms';
import { B2_IDIOMS_AND_WORDS } from '../../data/b2IdiomsWords';
import { C1_IDIOMS_AND_PHRASES } from '../../data/c1IdiomsAndPhrasesData';
import { EXPANSION_IDIOMS } from '../../data/lexicalExpansion';
import { useLexicalVoice } from '../vocab/useLexicalVoice';
import { soundManager } from '../../utils/audioEffects';
import { VocabVisualBanner } from '../vocab/VocabVisualCue';
import { LexicalTopicPackGrid, LexicalTopicPack, LexicalIconKey } from '../vocab/LexicalTopicPackGrid';
import { LexicalAudioToolbar } from '../vocab/LexicalAudioToolbar';
import { consumeGlobalSearchTerm } from '../../utils/globalSearchHandoff';
import { normalizeVocabTerm } from '../../utils/vocabTerm';

interface IdiomLabPageProps {
  onBack: () => void;
  onShowToast: (msg: string) => void;
}

interface IdiomItem {
  id: string;
  idiom: string;
  banglaMeaning: string;
  englishMeaning: string;
  example: string;
  difficulty: string;
  warning?: string;
  speaking_suitability?: string;
}

/** Cross-bank idiom list, deduped by normalized term. Exported so the
 *  headline IDIOM_LAB_COUNT is asserted against the real list. */
export function buildAllIdioms(): IdiomItem[] {
    const list: IdiomItem[] = [];
    const seen = new Set<string>();

    // 1. From RICH_IDIOMS_DATABASE
    for (const item of RICH_IDIOMS_DATABASE) {
      if (!seen.has(normalizeVocabTerm(item.idiom))) {
        seen.add(normalizeVocabTerm(item.idiom));
        list.push({
          id: item.id,
          idiom: item.idiom,
          banglaMeaning: item.banglaMeaning,
          englishMeaning: item.englishMeaning,
          example: item.exampleSentence,
          difficulty: item.difficulty,
          warning: item.warning,
          speaking_suitability: item.ieltsSpeakingSuitability
        });
      }
    }

    // 2. From BAND_7_9_PHRASES_AND_IDIOMS (type idiom)
    for (const item of BAND_7_9_PHRASES_AND_IDIOMS) {
      if (item.category === 'idiom' && !seen.has(normalizeVocabTerm(item.word))) {
        seen.add(normalizeVocabTerm(item.word));
        list.push({
          id: item.id,
          idiom: item.word,
          banglaMeaning: item.meaning_bn,
          englishMeaning: item.definition,
          example: item.example,
          difficulty: item.level,
          warning: item.warning,
          speaking_suitability: item.ielts_usage
        });
      }
    }

    // 3. From B2_IDIOMS_AND_WORDS (B2 idioms — the B2 ladder below C1/C2)
    for (const item of B2_IDIOMS_AND_WORDS) {
      if (item.type === 'Idiom' && !seen.has(normalizeVocabTerm(item.phrase))) {
        seen.add(normalizeVocabTerm(item.phrase));
        list.push({
          id: `b2_${item.id}`,
          idiom: item.phrase,
          banglaMeaning: item.banglaMeaning,
          englishMeaning: item.englishDefinition ?? '',
          example: item.exampleSentence,
          difficulty: 'B2',
          speaking_suitability: item.ieltsSuitability
        });
      }
    }

    // 4. From C1_IDIOMS_AND_PHRASES (C1/C2 idioms — were never shown here before)
    for (const item of C1_IDIOMS_AND_PHRASES) {
      if (item.type === 'Idiom' && !seen.has(normalizeVocabTerm(item.phrase))) {
        seen.add(normalizeVocabTerm(item.phrase));
        const level = item.cefrLevel || (item.category === 'C2 Band-9 Mastery' ? 'C2' : 'C1');
        list.push({
          id: `c1c2_${item.id}`,
          idiom: item.phrase,
          banglaMeaning: item.banglaMeaning,
          englishMeaning: item.englishDefinition ?? '',
          example: item.exampleSentence,
          difficulty: level,
          speaking_suitability: item.ieltsSuitability
        });
      }
    }

    // 5. Lexical expansion idioms (2026-12-24)
    for (const item of EXPANSION_IDIOMS) {
      if (!seen.has(normalizeVocabTerm(item.word))) {
        seen.add(normalizeVocabTerm(item.word));
        list.push({
          id: item.id,
          idiom: item.word,
          banglaMeaning: item.meaning_bn,
          englishMeaning: item.definition,
          example: item.example,
          difficulty: item.level,
          speaking_suitability: item.ielts_usage
        });
      }
    }

    return list;
}

export const IdiomLabPage: React.FC<IdiomLabPageProps> = ({ onBack, onShowToast }) => {
  const allIdioms: IdiomItem[] = React.useMemo(buildAllIdioms, []);

  // Global-search handoff: land on the tapped idiom, not the pack browser.
  const [searchQuery, setSearchQuery] = useState<string>(() => consumeGlobalSearchTerm('idioms'));
  const [packSearchQuery, setPackSearchQuery] = useState<string>('');
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>('All');
  const [activePackId, setActivePackId] = useState<string | null>(null);
  const [selectedIdiom, setSelectedIdiom] = useState<IdiomItem | null>(null);
  const voice = useLexicalVoice();
  const playingId = voice.activeId;
  const [isSlowRate, setIsSlowRate] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const packDefs: Array<{
    id: string;
    title: string;
    description: string;
    iconKey: LexicalIconKey;
    match: (i: IdiomItem) => boolean;
  }> = useMemo(
    () => [
      {
        id: 'all',
        title: 'All Spoken Idioms',
        description: 'Complete IELTS idiom collection with British audio, Bangla meanings, and Task 2 cautions.',
        iconKey: 'all',
        match: () => true
      },
      {
        id: 'b2_fluency',
        title: 'B2 Everyday Fluency',
        description: 'Natural conversational idioms suited for Speaking Parts 1 and 2.',
        iconKey: 'lifestyle',
        match: (i) => i.difficulty === 'B1' || i.difficulty === 'B2'
      },
      {
        id: 'c1_persuasive',
        title: 'C1 Analytical & Persuasive',
        description: 'High-band idiomatic expressions for Part 3 discussions and nuanced opinions.',
        iconKey: 'opinion',
        match: (i) => i.difficulty === 'C1'
      },
      {
        id: 'c2_mastery',
        title: 'C2 Band 8.5–9.0 Mastery',
        description: 'Sophisticated, natural C2 idioms for top Lexical Resource scoring.',
        iconKey: 'idiom',
        match: (i) => i.difficulty === 'C2'
      },
      {
        id: 'work_study',
        title: 'Work, Study & Effort',
        description: 'Expressions for ambition, perseverance, jobs, exams, and problem-solving.',
        iconKey: 'work',
        match: (i) => /work|job|career|study|learn|effort|stone|bird|grind|mile|succeed|task|exam/.test(
          `${i.idiom} ${i.englishMeaning} ${i.example}`.toLowerCase()
        )
      },
      {
        id: 'people_society',
        title: 'People, Culture & Society',
        description: 'Idioms for relationships, communication, trends, and social change.',
        iconKey: 'society',
        match: (i) => /friend|people|social|society|trend|ice|cake|thick|thin|culture|talk|speak|eye/.test(
          `${i.idiom} ${i.englishMeaning} ${i.example}`.toLowerCase()
        )
      },
      {
        id: 'decisions_risk',
        title: 'Decisions, Risk & Challenges',
        description: 'Idioms for weighing pros and cons, surprises, risks, and turning points.',
        iconKey: 'law',
        match: (i) => /risk|problem|fence|bullet|sword|edge|challenge|difficult|choice|decide|cost|expense/.test(
          `${i.idiom} ${i.englishMeaning} ${i.example}`.toLowerCase()
        )
      }
    ],
    []
  );

  const packs: LexicalTopicPack[] = useMemo(() => {
    const q = packSearchQuery.trim().toLowerCase();
    return packDefs
      .map((def) => {
        const items = allIdioms.filter(def.match);
        return {
          id: def.id,
          title: def.title,
          description: def.description,
          iconKey: def.iconKey,
          primaryCountLabel: `${items.length} idioms`,
          secondaryCountLabel: 'UK voice on tap (generated, not recorded)',
          _count: items.length
        };
      })
      .filter((p) => p._count > 0)
      .filter((p) => !q || p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q));
  }, [allIdioms, packDefs, packSearchQuery]);

  const activePackDef = packDefs.find((d) => d.id === activePackId) || packDefs[0];

  const filteredIdioms = allIdioms.filter((i) => {
    const matchPack = !activePackId || activePackDef.match(i);
    const matchDiff = selectedDifficulty === 'All' || i.difficulty === selectedDifficulty;
    const q = searchQuery.trim().toLowerCase();
    const matchSearch =
      !q ||
      i.idiom.toLowerCase().includes(q) ||
      i.banglaMeaning.toLowerCase().includes(q) ||
      i.englishMeaning.toLowerCase().includes(q) ||
      i.example.toLowerCase().includes(q);

    return matchPack && matchDiff && matchSearch;
  });

  const isPackBrowserView = !activePackId && !searchQuery.trim() && selectedDifficulty === 'All';

  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);

  // Close modal on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        voice.stop();
        setSelectedIdiom(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleCardClick = (item: IdiomItem) => {
    // Toggle inline expansion for instant zero-modal view, or open preview
    setExpandedCardId(prev => (prev === item.id ? null : item.id));
    soundManager.playBeep(650, 0.04);
  };

  const handlePlayVoice = (item: IdiomItem, e?: React.MouseEvent) => {
    e?.stopPropagation();
    voice.play(item.id, `${item.idiom}. Example: ${item.example}`, {
      rate: isSlowRate ? 0.75 : 0.96
    });
  };
  const closeSelectedIdiom = () => {
    voice.stop();
    setSelectedIdiom(null);
  };

  const handleCopy = (text: string, id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    onShowToast(`Copied idiom: "${text}"`);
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
                  setActivePackId(null);
                  setSearchQuery('');
                  setSelectedDifficulty('All');
                  soundManager.playBeep(560, 0.04);
                }
          }
          className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45] text-[#0E1F1E] dark:text-[#EEF3F1] text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{isPackBrowserView ? 'Learn' : 'All Idiom Packs'}</span>
        </button>

        <div className="text-right">
          <div className="text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1] font-mono">IDIOM LAB</div>
          <div className="text-[11px] text-[#566664] dark:text-[#96B0AC]">
            {isPackBrowserView ? `${allIdioms.length} Idioms · ${packs.length} Packs` : `${filteredIdioms.length} Idioms`}
          </div>
        </div>
      </div>

      {/* Hero Banner */}
      <div className="bg-[#66410B] text-white p-5 sm:p-6 rounded-2xl shadow-sm border border-amber-800/40">
        <div className="flex items-center gap-2 mb-1 text-xs font-mono">
          <span className="text-amber-300 font-bold uppercase tracking-wider">
            IELTS SPEAKING HIGH-SCORE
          </span>
          <span className="text-white/40">·</span>
          <span className="text-amber-200">🇬🇧 British Pronunciation</span>
        </div>
        <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
          IELTS Spoken Idioms Lab
        </h1>
        <p className="text-xs sm:text-sm text-amber-100/90 mt-1 max-w-xl">
          Natural idiomatic expressions for Speaking Parts 1, 2, and 3 with clear warnings to protect your Academic Writing score.
        </p>
        <p className="text-[11px] text-amber-100/75 mt-2 max-w-xl">
          Note: some of these {allIdioms.length} idioms also appear in the Vocabulary deck's idiom tab — the two counts overlap, so don't add them together.
        </p>
      </div>

      {isPackBrowserView ? (
        <LexicalTopicPackGrid
          heading="Choose an Idiom Pack"
          subtitle="Browse by CEFR band or Speaking theme, then click Start to practice."
          packs={packs}
          searchQuery={packSearchQuery}
          onSearchChange={setPackSearchQuery}
          searchPlaceholder="Search idiom packs..."
          onBrowseAll={() => setActivePackId('all')}
          browseAllLabel={`Browse All (${allIdioms.length})`}
          onStartPack={(pack) => setActivePackId(pack.id)}
        />
      ) : (
        <>
      {/* Search & Level Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search idiom or Bangla meaning (e.g. Break the ice, কদাচিৎ, Piece of cake)"
            placeholder="Search idiom or Bangla meaning (e.g. Break the ice, কদাচিৎ, Piece of cake)..."
            className="w-full min-h-[44px] pl-9 pr-9 py-2 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white dark:bg-[#11201E] text-[#0E1F1E] dark:text-[#EEF3F1]"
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

        {/* Difficulty Chips + Audio Toolbar */}
        <div className="flex flex-wrap items-center gap-2 justify-between">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            {['All', 'B1', 'B2', 'C1', 'C2'].map((diff) => {
              const isActive = selectedDifficulty === diff;
              return (
                <button
                  key={diff}
                  onClick={() => {
                    setSelectedDifficulty(diff);
                    soundManager.playBeep(600, 0.04);
                  }}
                  className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition border cursor-pointer ${
                    isActive
                      ? 'bg-amber-400 text-slate-950 font-black border-amber-500 shadow-2xs'
                      : 'bg-white dark:bg-[#11201E] text-slate-600 dark:text-[#96B0AC] border-[#D3DDDA] dark:border-[#1E3330] hover:border-[#0F4C45]'
                  }`}
                >
                  {diff === 'All' ? 'All Levels' : diff}
                </button>
              );
            })}
          </div>
          <LexicalAudioToolbar
            items={filteredIdioms.map((i) => ({ id: i.id, text: `${i.idiom}. ${i.example}` }))}
            isSlowRate={isSlowRate}
            onToggleSlowRate={() => setIsSlowRate((s) => !s)}
            activeId={playingId}
            onActiveIdChange={voice.onBatchActiveChange}
            onActiveStart={voice.onBatchStart}
            stopKey={voice.batchStopKey}
            nounLabel="idioms"
          />
        </div>
      </div>

      {/* Idioms List Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {filteredIdioms.map((item) => {
          const isExpanded = expandedCardId === item.id;
          return (
            <div
              key={item.id}
              onClick={() => handleCardClick(item)}
              className={`p-4 rounded-2xl bg-white dark:bg-[#11201E] border transition cursor-pointer flex flex-col justify-between space-y-3 group hover:border-[#0F4C45] ${
                isExpanded ? 'border-amber-400 ring-2 ring-amber-100 dark:ring-amber-900/40' : 'border-[#D3DDDA] dark:border-[#1E3330]'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider bg-amber-50 text-amber-900 px-2 py-0.5 rounded-md border border-amber-200">
                    {item.difficulty} Level
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={(e) => handlePlayVoice(item, e)}
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-amber-100 text-slate-700 hover:text-amber-800 transition"
                      title="British English audio"
                    >
                      {playingId === item.id && voice.voiceTurn?.phase === 'loading' ? (
                        <Loader2 className="w-3.5 h-3.5 text-amber-600 animate-spin" />
                      ) : playingId === item.id ? (
                        <VolumeX className="w-3.5 h-3.5 text-amber-600" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      onClick={(e) => handleCopy(item.idiom, item.id, e)}
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
                      title="Copy idiom"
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
                  <h3 className="text-sm font-black text-slate-900 dark:text-[#EEF3F1] group-hover:text-amber-700 dark:group-hover:text-[#F4A62A] transition">
                    {item.idiom}
                  </h3>
                  <p className="text-xs font-bold text-emerald-800 dark:text-emerald-400 mt-0.5 font-bengali leading-relaxed">
                    <span lang="bn">বাংলা অর্থ</span>: <span lang="bn">{item.banglaMeaning}</span>
                  </p>
                </div>

                {/* Visual Metaphor & Idiomatic Cue */}
                <VocabVisualBanner
                  item={item.idiom}
                  category="idiom"
                  compact={true}
                />

                {item.englishMeaning && (
                  <p className="text-xs text-slate-600 dark:text-[#96B0AC] leading-relaxed">
                    {item.englishMeaning}
                  </p>
                )}

                {/* Inline Expansion (No Black Screen) */}
                {isExpanded && (
                  <div className="pt-2 border-t border-amber-100 dark:border-[#1E3330] space-y-2.5 text-xs animate-fadeIn">
                    <div className="bg-slate-50 dark:bg-[#0B1716] p-2.5 rounded-xl border border-slate-200 dark:border-[#1E3330]">
                      <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-[#96B0AC] block mb-0.5 font-mono">
                        Practice Example:
                      </span>
                      <p className="text-slate-800 dark:text-[#EEF3F1] italic font-medium">
                        "{item.example}"
                      </p>
                    </div>

                    {item.speaking_suitability && (
                      <div className="bg-indigo-50/70 dark:bg-indigo-950/40 p-2.5 rounded-xl border border-indigo-100 dark:border-indigo-900/50 text-[11px] text-indigo-950 dark:text-indigo-200 font-bengali">
                        <span className="font-bold text-indigo-700 dark:text-indigo-300 block mb-0.5 font-sans">
                          🗣 Speaking Band 8+ Tip:
                        </span>
                        {item.speaking_suitability}
                      </div>
                    )}

                    {item.warning && (
                      <div className="bg-amber-50 dark:bg-amber-950/35 p-2.5 rounded-xl border border-amber-200 dark:border-amber-800/40 text-[11px] text-amber-950 dark:text-amber-200 flex items-start gap-1.5 font-bengali">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <strong className="block text-amber-900 dark:text-amber-300 font-sans">Task 2 Caution:</strong>
                          {item.warning}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Bottom Card Footer: Inline toggle + Full Details Modal Button */}
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-[#1E3330] text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setExpandedCardId(isExpanded ? null : item.id);
                    soundManager.playBeep(520, 0.03);
                  }}
                  className="text-[11px] font-bold text-slate-500 dark:text-[#96B0AC] hover:text-slate-800 dark:hover:text-white transition cursor-pointer"
                >
                  {isExpanded ? <span lang="bn">সংক্ষেপ করুন ▴</span> : <span lang="bn">উদাহরণ দেখুন ▾</span>}
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    soundManager.playBeep(620, 0.04);
                    setSelectedIdiom(item);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-900 dark:text-[#F4A62A] font-bold text-[11px] font-bengali flex items-center gap-1 transition cursor-pointer"
                >
                  <BookOpen className="w-3 h-3 text-amber-700 dark:text-[#F4A62A]" />
                  <span lang="bn">বিস্তারিত অর্থ ও ব্যবহার →</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {filteredIdioms.length === 0 && (
        <div className="p-10 text-center bg-white dark:bg-[#11201E] rounded-2xl border border-[#D3DDDA] dark:border-[#1E3330] space-y-3">
          <Lightbulb className="w-8 h-8 text-slate-400 mx-auto" />
          <h3 className="text-sm font-bold text-slate-800 dark:text-[#EEF3F1]">No idioms found</h3>
          <p className="text-xs text-slate-500 dark:text-[#96B0AC] max-w-sm mx-auto">
            Try adjusting your search query or reset the difficulty filter.
          </p>
          <button
            onClick={() => {
              setSearchQuery('');
              setSelectedDifficulty('All');
            }}
            className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      )}
        </>
      )}

      {/* Idiom Details Modal with Clean Backdrop & Click-Outside Dismissal */}
      {selectedIdiom && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) closeSelectedIdiom();
          }}
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 cursor-pointer overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl border border-slate-200 animate-fadeIn my-auto cursor-default text-slate-900"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider bg-amber-50 text-amber-900 px-2.5 py-0.5 rounded-md border border-amber-200">
                {selectedIdiom.difficulty} Difficulty · Idiom Details
              </span>
              <button
                onClick={closeSelectedIdiom}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition cursor-pointer"
                title="Close dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-black text-slate-900">
                  {selectedIdiom.idiom}
                </h2>
                <button
                  onClick={() => handlePlayVoice(selectedIdiom)}
                  aria-label={playingId === selectedIdiom.id ? 'Stop idiom audio' : 'Listen to idiom'}
                  aria-pressed={playingId === selectedIdiom.id}
                  aria-busy={playingId === selectedIdiom.id && voice.voiceTurn?.phase === 'loading'}
                  className="p-1.5 rounded-lg bg-amber-100 text-amber-900 hover:bg-amber-200 transition cursor-pointer"
                  title={playingId === selectedIdiom.id ? 'Stop audio' : 'Listen to studio voice'}
                >
                  {playingId === selectedIdiom.id && voice.voiceTurn?.phase === 'loading' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : playingId === selectedIdiom.id ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
              </div>

              {/* Highlighted Bangla Meaning Box with Bangla Font */}
              <div className="p-3.5 rounded-2xl bg-amber-50/90 border border-amber-300 text-slate-900 mt-2.5 space-y-1">
                <div lang="bn" className="text-[11px] font-mono font-bold uppercase text-amber-900">
                  বাংলা অর্থ ও ভাবার্থ:
                </div>
                <div lang="bn" className="text-base font-extrabold text-slate-900 font-bengali leading-snug">
                  {selectedIdiom.banglaMeaning}
                </div>
              </div>

              {selectedIdiom.englishMeaning && (
                <div className="text-xs text-slate-600 mt-2 leading-relaxed">
                  <span className="font-bold text-slate-700">English Definition: </span>
                  {selectedIdiom.englishMeaning}
                </div>
              )}
            </div>

            <div className="space-y-3 text-xs max-h-[45vh] overflow-y-auto pr-1">
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                <span className="text-[10px] uppercase font-bold text-slate-500 block mb-1 font-mono">
                  Practice Example in Context
                </span>
                <p className="text-slate-800 italic font-serif leading-relaxed">
                  "{selectedIdiom.example}"
                </p>
              </div>

              {selectedIdiom.speaking_suitability && (
                <div className="bg-indigo-50/80 p-3 rounded-2xl border border-indigo-200 font-bengali">
                  <span className="text-[10px] uppercase font-bold text-indigo-800 block mb-1 font-sans">
                    🗣 IELTS Speaking Band 8+ <span lang="bn">টিপস</span>:
                  </span>
                  <p className="text-slate-800 leading-relaxed font-medium">
                    {selectedIdiom.speaking_suitability}
                  </p>
                </div>
              )}

              {selectedIdiom.warning && (
                <div className="bg-amber-50 p-3 rounded-2xl border border-amber-200 font-bengali">
                  <span className="text-[10px] uppercase font-bold text-amber-900 block mb-1 flex items-center gap-1 font-sans">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                    <span>Writing Task 2 <span lang="bn">সতর্কতা</span> (Safety Warning):
                  </span></span>
                  <p className="text-amber-950 font-medium leading-relaxed">
                    {selectedIdiom.warning}
                  </p>
                </div>
              )}
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={closeSelectedIdiom}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-black text-white font-bold text-xs transition cursor-pointer"
              >
                <span lang="bn">বন্ধ করুন</span> (Close)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
