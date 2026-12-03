import React, { useState } from 'react';
import {
  ArrowLeft,
  Award,
  Layers,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  TrendingUp,
  Filter
} from 'lucide-react';
import { IELTS_BAND_DESCRIPTORS, DescriptorCriterion } from '../../data/bandDescriptorsData';
import { soundManager } from '../../utils/audioEffects';
import { useLearnBanglaToggle } from '../../utils/learnBanglaPreferenceStore';
import { LearnBanglaToggleBar } from '../learn/LearnBanglaToggleBar';

const BANGLA_CRITERION_EXPLANATIONS: Record<
  string,
  { whatItAsks: string; bdMistake: string; example: string }
> = {
  TR: {
    whatItAsks: 'প্রশ্নের সব অংশের ওপর সুস্পষ্ট অবস্থান নিয়ে যুক্তি ও বাস্তব উদাহরণ দিয়ে কমপক্ষে ২৫০ শব্দে উত্তর দেওয়া হয়েছে কিনা তা দেখা হয়।',
    bdMistake: 'মুখস্থ টেমপ্লেট দিয়ে প্রবন্ধ শুরু করা এবং একই অনুচ্ছেদে একগাদা পয়েন্ট লিখে কোনোটিরই গভীর ব্যাখ্যা না দেওয়া।',
    example: 'প্রতিটি Body প্যারাগ্রাফে ১টি মূল আইডিয়া → কারণ → নির্দিষ্ট উদাহরণ ("For instance, Dhaka Metro Rail...") দিয়ে বিস্তারিত লিখুন।'
  },
  TA: {
    whatItAsks: 'Task 1-এ গ্রাফ/ম্যাপ/প্রক্রিয়ার মূল চিত্র (Overview) এবং সঠিক ডেটা তুলনা করে বস্তুনিষ্ঠ বর্ণনা দেওয়া হয়েছে কিনা দেখা হয়।',
    bdMistake: 'Overview প্যারাগ্রাফ বাদ দেওয়া অথবা চার্টের বাইরে থেকে মনগড়া কারণ ব্যাখ্যা করা।',
    example: 'Overview: "Overall, renewable energy climbed across all nations while coal declined." (এখানে সংখ্যা দেবেন না)।'
  },
  CC: {
    whatItAsks: 'প্যারাগ্রাফগুলোর ভেতরে ও এক বাক্য থেকে পরের বাক্যে যুক্তির স্বাভাবিক প্রবাহ ও সংযোগ আছে কিনা দেখা হয়।',
    bdMistake: 'প্রতিটি বাক্যের শুরুতে যান্ত্রিকভাবে "Furthermore, Moreover, Besides" বসানো।',
    example: '"Besides" বারবার না লিখে "This trend...", "Such policies..."-এর মতো reference word ব্যবহার করুন।'
  },
  LR: {
    whatItAsks: 'বিষয়ভিত্তিক নির্ভুল শব্দ, স্বাভাবিক collocation এবং নির্ভুল বানান ব্যবহারের ক্ষমতা যাচাই করা হয়।',
    bdMistake: 'বাক্যের সাথে না মিলিয়ে কঠিন ও পুরনো GRE শব্দ ("plethora / ubiquitous") জোর করে ঢোকানো এবং "government / accommodation"-এর মতো বানান ভুল করা।',
    example: '"car smoke"-এর বদলে "automobile emissions" বা "big problem"-এর বদলে "pressing challenge" লিখুন।'
  },
  GRA: {
    whatItAsks: 'বিভিন্ন ধরনের সরল, যৌগিক ও জটিল বাক্য (Complex clauses, conditionals, passive voice) কতটা নির্ভুলভাবে লিখছেন ও বলছেন তা দেখা হয়।',
    bdMistake: 'কঠিন বাক্য বানাতে গিয়ে অযথা দীর্ঘ বাক্যে Subject-Verb agreement, article বা comma splice ভুল করা।',
    example: '"Although congestion persists, electric buses offer immediate relief." — ছোট অথচ নিখুঁত complex sentence।'
  },
  FC: {
    whatItAsks: 'কথা বলার সময় অযথা দীর্ঘ বিরতি বা পুনরাবৃত্তি ছাড়া সাবলীলভাবে আইডিয়া এগিয়ে নেওয়ার দক্ষতা দেখা হয়।',
    bdMistake: 'প্রশ্নের উত্তর ভেবে বের করার সময় বারবার "umm / basically / actually" বলা বা Part 2-এ ১ মিনিটের আগেই থেমে যাওয়া।',
    example: 'ভাবার জন্য সময় নিতে চাইলে স্বাভাবিকভাবে বলুন: "That is an interesting angle; let me think for a second..."'
  },
  PR: {
    whatItAsks: 'আপনার ইংরেজি উচ্চারণ, স্বরভঙ্গি (intonation) এবং শব্দের stress পরীক্ষকের জন্য কতটা স্পষ্ট ও সহজবোধ্য তা যাচাই করা হয়।',
    bdMistake: 'কৃত্রিম বিদেশি অ্যাকসেন্ট নকল করতে গিয়ে উচ্চারণ জড়তাপূর্ণ করা এবং "P/F" বা "V/B" ধ্বনি ও "-s / -ed" বাদ পড়া।',
    example: 'নিজের স্বাভাবিক স্পষ্ট উচ্চারণে শব্দের সঠিক অংশে stress (যেমন "de-VEL-op-ment") বজায় রাখুন।'
  }
};

interface BandDescriptorsPageProps {
  onBack: () => void;
  onShowToast: (msg: string) => void;
}

export const BandDescriptorsPage: React.FC<BandDescriptorsPageProps> = ({ onBack, onShowToast }) => {
  const [selectedCriterionCode, setSelectedCriterionCode] = useState<string>('TR');
  const [selectedBand, setSelectedBand] = useState<number>(7);
  const [showBangla, , toggleBangla] = useLearnBanglaToggle();

  const activeCriterion: DescriptorCriterion =
    IELTS_BAND_DESCRIPTORS.find((c) => c.criterionCode === selectedCriterionCode) ||
    IELTS_BAND_DESCRIPTORS[0];

  const activeBandDescription =
    activeCriterion.bandDescriptions.find((b) => b.band === selectedBand) ||
    activeCriterion.bandDescriptions[1];

  return (
    <div className="w-full min-h-[calc(100dvh-7rem)] space-y-6 animate-fade-in pb-16">
      {/* Top Bar with Back Button */}
      <div className="flex items-center justify-between gap-3">
        <button
          onClick={onBack}
          className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-bold transition flex items-center gap-1.5 shadow-2xs"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Learn</span>
        </button>

        <div className="text-right">
          <div className="text-xs font-bold text-slate-900 font-mono">BAND DESCRIPTORS</div>
          <div className="text-[10px] text-slate-400">Official Rubric Decoder</div>
        </div>
      </div>

      {/* Hero Banner */}
      <div className="bg-gradient-to-r from-purple-950 via-slate-900 to-indigo-950 text-white p-6 sm:p-7 rounded-3xl shadow-md border border-purple-800/40">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <span className="px-3 py-1 rounded-full bg-purple-500/20 text-purple-300 text-[10px] font-mono font-bold uppercase tracking-wider border border-purple-400/30">
            OFFICIAL IDP & Coach CRITERIA
          </span>
          <span className="text-[11px] text-purple-200">
            Learn How Examiners Score
          </span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-black text-white">
          IELTS Band Descriptors Decoder
        </h1>
        <p className="text-xs sm:text-sm text-slate-300 mt-1 max-w-xl">
          Decode what examiners look for at Band 6, 7, 8, and 9. Discover the exact linguistic leaps required to jump from Band 6.5 to 7.5+ in Writing and Speaking.
        </p>
      </div>

      {/* Criteria Selection Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {IELTS_BAND_DESCRIPTORS.map((crit) => {
          const isSelected = activeCriterion.criterionCode === crit.criterionCode;
          return (
            <button
              key={crit.criterionCode}
              onClick={() => {
                setSelectedCriterionCode(crit.criterionCode);
                soundManager.playBeep(600, 0.04);
              }}
              className={`p-3.5 rounded-2xl border text-left transition ${
                isSelected
                  ? 'bg-purple-900 text-white border-purple-800 shadow-md'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="text-[10px] font-mono font-bold uppercase opacity-80">
                {crit.module}
              </div>
              <div className="text-xs sm:text-sm font-black mt-0.5 truncate">
                {crit.criterionName}
              </div>
            </button>
          );
        })}
      </div>

      {/* Band Level Selector Tabs */}
      <div className="flex items-center gap-2 bg-slate-100 p-1.5 rounded-2xl">
        {[6, 7, 8, 9].map((bandNum) => {
          const isSelected = selectedBand === bandNum;
          return (
            <button
              key={bandNum}
              onClick={() => {
                setSelectedBand(bandNum);
                soundManager.playBeep(700, 0.04);
              }}
              className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${
                isSelected
                  ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Band {bandNum}.0
            </button>
          );
        })}
      </div>

      {/* Active Description Detail Card */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-7 shadow-xs space-y-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-3 py-1 rounded-full bg-purple-100 text-purple-900 font-mono font-bold text-xs">
              Band {selectedBand}.0 · {activeCriterion.criterionName}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-800 font-medium leading-relaxed mt-2 bg-slate-50 p-4 rounded-2xl border border-slate-100">
            "{activeBandDescription.description}"
          </p>
        </div>

        {/* Key Characteristics */}
        <div className="space-y-2">
          <div className="text-xs font-mono font-bold text-slate-400 uppercase">
            Examiner Checkmarks for Band {selectedBand}.0:
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {activeBandDescription.keyCharacteristics.map((char, idx) => (
              <div
                key={idx}
                className="p-3 bg-purple-50/50 border border-purple-200/60 rounded-xl text-xs text-purple-950 flex items-start gap-2"
              >
                <CheckCircle2 className="w-4 h-4 text-purple-600 shrink-0 mt-0.5" />
                <span>{char}</span>
              </div>
            ))}
          </div>
        </div>

        {/* 🚀 How to Jump to Band 7.5+ Blueprint */}
        <div className="p-5 bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-200 rounded-2xl space-y-3">
          <div className="flex items-center gap-2 font-bold text-emerald-950 text-xs sm:text-sm font-mono uppercase">
            <TrendingUp className="w-4 h-4 text-emerald-600" />
            <span>How to Jump from Band 6.5 to Band 7.5+ in {activeCriterion.criterionCode}</span>
          </div>

          <div className="space-y-2 text-xs text-emerald-950">
            {activeCriterion.howToJumpToBand7Plus.map((tip, idx) => (
              <div key={idx} className="flex items-start gap-2 font-medium">
                <span className="w-5 h-5 rounded-full bg-emerald-200 text-emerald-900 text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  {idx + 1}
                </span>
                <span className="leading-relaxed">{tip}</span>
              </div>
            ))}
          </div>
        </div>

        {/* ⚠️ Trap Alert Keeping Candidates at Band 6 */}
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl space-y-1 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-rose-900 font-mono">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>The Fatal Mistake Keeping Candidates at Band 6.0:</span>
          </div>
          <p className="text-rose-950 font-medium pl-5 leading-relaxed">
            {activeCriterion.commonMistakeThatKeepsYouAtBand6}
          </p>
        </div>

        {/* Toggleable Bangla Explanation Layer */}
        <LearnBanglaToggleBar showBangla={showBangla} onToggle={toggleBangla} compact />

        {showBangla && BANGLA_CRITERION_EXPLANATIONS[activeCriterion.criterionCode] && (
          <div
            data-testid={`descriptor-bangla-${activeCriterion.criterionCode}`}
            className="rounded-2xl bg-[#FEF6E8]/75 border border-[#F4A62A]/50 p-4 sm:p-5 space-y-2 text-xs text-[#0E1F1E] leading-relaxed"
          >
            <div className="font-mono font-bold uppercase tracking-wider text-[11px] text-[#0F4C45]">
              বাংলা ব্যাখ্যা · {activeCriterion.criterionName}
            </div>
            <p>
              <strong className="text-[#0F4C45]">মূল্যায়নে কী দেখা হয়: </strong>
              {BANGLA_CRITERION_EXPLANATIONS[activeCriterion.criterionCode].whatItAsks}
            </p>
            <p>
              <strong className="text-[#9B6314]">বাংলাদেশী শিক্ষার্থীদের সাধারণ ভুল: </strong>
              {BANGLA_CRITERION_EXPLANATIONS[activeCriterion.criterionCode].bdMistake}
            </p>
            <p>
              <strong className="text-[#0F4C45]">উদাহরণ: </strong>
              {BANGLA_CRITERION_EXPLANATIONS[activeCriterion.criterionCode].example}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
