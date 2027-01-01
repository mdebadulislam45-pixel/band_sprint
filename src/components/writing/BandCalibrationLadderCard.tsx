import React, { useState } from 'react';
import { Award, CheckCircle2 } from 'lucide-react';

interface CalibrationExample {
  id: string;
  criterion: string;
  band6: string;
  band7: string;
  band8: string;
  strictNoteEn: string;
  strictNoteBn: string;
}

const CALIBRATION_EXAMPLES: CalibrationExample[] = [
  {
    id: 'task_response',
    criterion: 'Task Response & Thesis',
    band6: 'Some people say technology is good for education, while others think it is bad. I think both sides have good points.',
    band7: 'Although excessive screen time can distract students, digital tools significantly widen access to quality education.',
    band8: 'While poorly supervised devices risk fragmenting classroom attention, targeted educational technology substantially narrows access gaps between urban and rural learners.',
    strictNoteEn: 'Examiner cap: “both sides have good points” stays Band 6 because it lacks a clear position.',
    strictNoteBn: 'সতর্কতা: “both sides have good points” বললে স্পষ্ট অবস্থান না থাকায় Band 6-এ আটকে যাবেন।',
  },
  {
    id: 'cohesion',
    criterion: 'Coherence & Overview',
    band6: 'First of all, cars make pollution. Moreover, buses are better. In conclusion, we should use buses.',
    band7: 'A primary driver of urban air pollution is private car ownership; consequently, expanding reliable public transit offers a practical remedy.',
    band8: 'Because private car dependency compounds peak-hour emissions, shifting municipal budgets toward high-frequency rail directly addresses both congestion and air quality.',
    strictNoteEn: 'Avoid mechanical starters (“First of all”, “Moreover”). Link ideas through cause-and-effect nouns.',
    strictNoteBn: 'যান্ত্রিক সংযোগকারী (“First of all”, “Moreover”) কমিয়ে কারণ-ফলাফলের মাধ্যমে বাক্য জোড়া দিন।',
  },
  {
    id: 'lexical',
    criterion: 'Lexical Precision',
    band6: 'This problem is very big and governments must do many things to make it better quickly.',
    band7: 'This issue is increasingly urgent, and governments need to implement effective policies promptly.',
    band8: 'This escalating challenge warrants coordinated regulatory intervention alongside targeted public investment.',
    strictNoteEn: 'Replacing vague words (“big”, “things”, “make it better”) unlocks Band 7–8 Lexical Resource.',
    strictNoteBn: '“big”, “things”, “make it better” ধরনের সাধারণ শব্দের বদলে সুনির্দিষ্ট একাডেমিক শব্দ ব্যবহার করুন।',
  },
];

export const BandCalibrationLadderCard: React.FC = () => {
  const [selectedId, setSelectedId] = useState<string>(CALIBRATION_EXAMPLES[0].id);
  const example =
    CALIBRATION_EXAMPLES.find((c) => c.id === selectedId) || CALIBRATION_EXAMPLES[0];

  return (
    <section
      data-testid="band-calibration-ladder"
      className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1F8A70]/35 p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#EEF3F1] dark:border-[#1F8A70]/25">
        <div className="space-y-0.5">
          <div className="text-[11px] font-mono uppercase tracking-wider font-semibold text-[#0F4C45] dark:text-[#F4A62A] inline-flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5" />
            <span>Strict Examiner Calibration · Side-by-Side Rewrites</span>
          </div>
          <h3 className="font-display text-base sm:text-lg font-bold text-[#0E1F1E] dark:text-white">
            Band 6 → Band 7 → Band 8 Rewrite Ladder
          </h3>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
          {CALIBRATION_EXAMPLES.map((ex) => (
            <button
              key={ex.id}
              type="button"
              onClick={() => setSelectedId(ex.id)}
              className={`min-h-[34px] px-3 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition ${
                ex.id === selectedId
                  ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                  : 'bg-[#F7F9F8] dark:bg-[#0B1514] text-[#566664] dark:text-slate-300 border-[#D3DDDA] dark:border-[#1F8A70]/30'
              }`}
            >
              {ex.criterion}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="p-3.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1F8A70]/25 space-y-1.5">
          <div className="font-mono font-bold text-[#566664] dark:text-slate-400">
            Band 6.0 · Baseline
          </div>
          <p className="text-[#0E1F1E] dark:text-slate-200 leading-relaxed">{example.band6}</p>
        </div>

        <div className="p-3.5 rounded-xl bg-[#F7F9F8] dark:bg-[#0B1514] border border-[#0F4C45]/40 space-y-1.5">
          <div className="font-mono font-bold text-[#0F4C45] dark:text-[#6EE7B7]">
            Band 7.0 · Upgraded
          </div>
          <p className="text-[#0E1F1E] dark:text-white leading-relaxed">{example.band7}</p>
        </div>

        <div className="p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-400/50 space-y-1.5">
          <div className="font-mono font-bold text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Band 8.0 · Examiner Target</span>
          </div>
          <p className="text-[#0E1F1E] dark:text-emerald-50 leading-relaxed">{example.band8}</p>
        </div>
      </div>

      <div className="text-xs space-y-0.5 pt-1">
        <div className="text-[#0E1F1E] dark:text-slate-200">{example.strictNoteEn}</div>
        <div lang="bn" className="text-[#0F4C45] dark:text-[#6EE7B7] font-medium">{example.strictNoteBn}</div>
      </div>
    </section>
  );
};
