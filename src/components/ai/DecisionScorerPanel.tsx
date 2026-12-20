import React, { useState } from 'react';
import {
  Scale,
  Play,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Sliders,
  Plus,
  Trash2,
} from 'lucide-react';

type PresetId =
  | 'writing_rubric_check'
  | 'speaking_transcript_triage'
  | 'study_priority_router'
  | 'custom';

interface DecisionScorerPanelProps {
  onShowToast?: (msg: string) => void;
}

const PRESETS: Array<{ id: PresetId; label: string; sub: string; sample: string }> = [
  {
    id: 'writing_rubric_check',
    label: 'Writing Rubric Audit',
    sub: 'Task response, register & lexical rubric scores',
    sample:
      'Although rapid urbanization places undeniable pressure on municipal infrastructure, strategic investment in public transit networks can mitigate traffic congestion while lowering per-capita carbon emissions. Consequently, metropolitan planners ought to prioritize rail corridors over highway expansion.',
  },
  {
    id: 'speaking_transcript_triage',
    label: 'Speaking Transcript Triage',
    sub: 'Part classification, fluency tier & off-topic gate',
    sample:
      'To be honest, I think remote learning works well for self-disciplined university students, especially those balancing part-time jobs. Having said that, younger pupils still rely heavily on face-to-face classroom interaction to stay motivated and build social confidence.',
  },
  {
    id: 'study_priority_router',
    label: 'Study Priority Router',
    sub: 'Route student study notes to module & urgency level',
    sample:
      'I keep running out of time on Reading Passage 3 and constantly confuse False with Not Given whenever a paragraph paraphrases dates and percentages.',
  },
  {
    id: 'custom',
    label: 'Custom Sort & Score',
    sub: 'Build your own yes/no, choice & rubric checks',
    sample:
      'Governments should subsidize rural broadband expansion because equitable digital access enables remote healthcare and lifelong education.',
  },
];

interface CustomQuestionDraft {
  id: string;
  key: string;
  type: 'noul' | 'choice' | 'score';
  instructions: string;
  optionsText: string;
}

export const DecisionScorerPanel: React.FC<DecisionScorerPanelProps> = ({ onShowToast }) => {
  const [preset, setPreset] = useState<PresetId>('writing_rubric_check');
  const [inputText, setInputText] = useState(PRESETS[0].sample);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<{
    questions: Record<string, any>;
    answers: Record<string, any>;
    usage?: any;
  } | null>(null);

  const [customDrafts, setCustomDrafts] = useState<CustomQuestionDraft[]>([
    {
      id: 'cq_1',
      key: 'academic_tone',
      type: 'noul',
      instructions: 'Is this text written in formal academic English suitable for IELTS Academic?',
      optionsText: '',
    },
    {
      id: 'cq_2',
      key: 'topic_category',
      type: 'choice',
      instructions: 'Which IELTS essay theme best fits this statement?',
      optionsText: 'education, technology, environment, health, other',
    },
    {
      id: 'cq_3',
      key: 'argument_clarity',
      type: 'score',
      instructions: 'Rate argument clarity and logical cohesion from lowest to highest.',
      optionsText: 'Unclear assertion | Basic claim | Clear supported claim | Nuanced academic argument',
    },
  ]);

  const handleSelectPreset = (nextPreset: PresetId) => {
    setPreset(nextPreset);
    setResult(null);
    setErrorMsg(null);
    const found = PRESETS.find((p) => p.id === nextPreset);
    if (found) setInputText(found.sample);
  };

  const handleEvaluate = async () => {
    if (!inputText.trim() || loading) return;
    setLoading(true);
    setErrorMsg(null);

    try {
      let customQuestionsPayload: Record<string, any> | undefined;
      if (preset === 'custom') {
        customQuestionsPayload = {};
        for (const q of customDrafts) {
          const cleanKey = q.key.trim().replace(/[^A-Za-z0-9_-]/g, '_') || 'check';
          if (q.type === 'noul') {
            customQuestionsPayload[cleanKey] = {
              type: 'noul',
              instructions: q.instructions.trim(),
            };
          } else if (q.type === 'choice') {
            const opts = q.optionsText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            const criteria: Record<string, string> = {};
            opts.forEach((opt) => {
              const id = opt.toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'option';
              criteria[id] = opt;
            });
            customQuestionsPayload[cleanKey] = {
              type: 'choice',
              instructions: q.instructions.trim(),
              criteria,
            };
          } else {
            const levels = q.optionsText
              .split('|')
              .map((s) => s.trim())
              .filter(Boolean);
            customQuestionsPayload[cleanKey] = {
              type: 'score',
              instructions: q.instructions.trim(),
              criteria: levels,
            };
          }
        }
      }

      const res = await fetch('/api/ai/decisions/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preset,
          input: inputText.trim(),
          ...(customQuestionsPayload ? { customQuestions: customQuestionsPayload } : {}),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Decisions API error (${res.status})`);
      }

      setResult({
        questions: data.questions || {},
        answers: data.answers || {},
        usage: data.usage,
      });
      onShowToast?.('Calibrated rubric decisions computed.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to run Decisions API evaluation.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7FAF9] dark:bg-[#0D1A18] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0F4C45] text-[#F4A62A] flex items-center justify-center shrink-0">
            <Scale className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-extrabold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Sort, Score &amp; Decide Evaluator
              </h2>
              <span className="px-2 py-0.5 rounded bg-[#0F4C45]/10 dark:bg-[#4DB6A4]/15 text-[#0F4C45] dark:text-[#4DB6A4] font-mono text-[11px] font-bold">
                gemini-decision-2
              </span>
            </div>
            <p className="text-xs text-[#566664] dark:text-[#96B0AC]">
              Zero-output-token calibrated probabilities for yes/no rubric gates, category routing &amp; Band scoring.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleEvaluate()}
          disabled={loading || !inputText.trim()}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F4C45] hover:bg-[#0B3A35] text-white text-xs font-bold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          <Play className="w-3.5 h-3.5 text-[#F4A62A] fill-current" />
          <span>{loading ? 'Evaluating...' : 'Run Decisions Audit'}</span>
        </button>
      </div>

      {/* Preset Tabs */}
      <div className="px-5 py-3 border-b border-[#D3DDDA] dark:border-[#1E3330] grid grid-cols-2 lg:grid-cols-4 gap-2">
        {PRESETS.map((p) => {
          const active = preset === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => handleSelectPreset(p.id)}
              className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                active
                  ? 'bg-[#0F4C45] text-white border-[#0F4C45]'
                  : 'bg-[#F7FAF9] dark:bg-[#0B1514] border-[#D3DDDA] dark:border-[#1E3330] text-[#0E1F1E] dark:text-[#EEF3F1] hover:border-[#0F4C45]'
              }`}
            >
              <div className="text-xs font-bold truncate">{p.label}</div>
              <div className={`text-[11px] truncate ${active ? 'text-white/80' : 'text-[#566664] dark:text-[#96B0AC]'}`}>
                {p.sub}
              </div>
            </button>
          );
        })}
      </div>

      <div className="p-5 space-y-5">
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Input */}
        <label className="block space-y-1.5">
          <span className="text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
            Candidate Text / Essay / Transcript / Study Note
          </span>
          <textarea
            rows={4}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Paste an IELTS Task 2 paragraph, Speaking transcript, or study challenge to evaluate..."
            className="w-full p-3.5 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#FAFCFB] dark:bg-[#0B1514] text-xs leading-relaxed text-[#0E1F1E] dark:text-[#EEF3F1]"
          />
        </label>

        {/* Custom Builder */}
        {preset === 'custom' && (
          <div className="p-4 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7FAF9] dark:bg-[#0B1514] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                <Sliders className="w-4 h-4 text-[#0F4C45] dark:text-[#4DB6A4]" />
                <span>Custom Rubric Questions</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setCustomDrafts((prev) => [
                    ...prev,
                    {
                      id: `cq_${Date.now()}`,
                      key: `check_${prev.length + 1}`,
                      type: 'noul',
                      instructions: 'Does this response meet the target quality bar?',
                      optionsText: '',
                    },
                  ])
                }
                className="px-2.5 py-1 rounded-lg bg-[#0F4C45] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Check</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {customDrafts.map((q) => (
                <div
                  key={q.id}
                  className="p-3 rounded-lg bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] grid grid-cols-1 md:grid-cols-12 gap-2 items-center"
                >
                  <input
                    type="text"
                    value={q.key}
                    onChange={(e) =>
                      setCustomDrafts((prev) =>
                        prev.map((item) => (item.id === q.id ? { ...item, key: e.target.value } : item))
                      )
                    }
                    placeholder="key_name"
                    className="md:col-span-2 min-h-[34px] px-2.5 rounded border border-[#D3DDDA] dark:border-[#1E3330] bg-[#FAFCFB] dark:bg-[#0B1514] text-[11px] font-mono"
                  />
                  <select
                    value={q.type}
                    onChange={(e) =>
                      setCustomDrafts((prev) =>
                        prev.map((item) =>
                          item.id === q.id
                            ? {
                                ...item,
                                type: e.target.value as 'noul' | 'choice' | 'score',
                                optionsText:
                                  e.target.value === 'choice' && !item.optionsText
                                    ? 'option_a, option_b, other'
                                    : e.target.value === 'score' && !item.optionsText
                                    ? 'Low | Medium | High'
                                    : item.optionsText,
                              }
                            : item
                        )
                      )
                    }
                    className="md:col-span-2 min-h-[34px] px-2 rounded border border-[#D3DDDA] dark:border-[#1E3330] bg-[#FAFCFB] dark:bg-[#0B1514] text-[11px] font-bold"
                  >
                    <option value="noul">Yes / No (noul)</option>
                    <option value="choice">Category (choice)</option>
                    <option value="score">Rubric (score)</option>
                  </select>
                  <input
                    type="text"
                    value={q.instructions}
                    onChange={(e) =>
                      setCustomDrafts((prev) =>
                        prev.map((item) =>
                          item.id === q.id ? { ...item, instructions: e.target.value } : item
                        )
                      )
                    }
                    placeholder="Question instructions..."
                    className={`${
                      q.type === 'noul' ? 'md:col-span-7' : 'md:col-span-4'
                    } min-h-[34px] px-2.5 rounded border border-[#D3DDDA] dark:border-[#1E3330] bg-[#FAFCFB] dark:bg-[#0B1514] text-[11px]`}
                  />
                  {q.type !== 'noul' && (
                    <input
                      type="text"
                      value={q.optionsText}
                      onChange={(e) =>
                        setCustomDrafts((prev) =>
                          prev.map((item) =>
                            item.id === q.id ? { ...item, optionsText: e.target.value } : item
                          )
                        )
                      }
                      placeholder={
                        q.type === 'choice'
                          ? 'Comma options: opt_a, opt_b, other'
                          : 'Pipe-ordered lowest first: Low | Mid | High'
                      }
                      className="md:col-span-3 min-h-[34px] px-2.5 rounded border border-[#D3DDDA] dark:border-[#1E3330] bg-[#FAFCFB] dark:bg-[#0B1514] text-[11px]"
                    />
                  )}
                  <button
                    type="button"
                    disabled={customDrafts.length <= 1}
                    onClick={() =>
                      setCustomDrafts((prev) => prev.filter((item) => item.id !== q.id))
                    }
                    className="md:col-span-1 justify-self-end p-1.5 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                    title="Remove check"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Results */}
        {result && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#566664] dark:text-[#96B0AC]">
              <span className="font-bold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Calibrated Decisions Output ({Object.keys(result.answers).length} checks)
              </span>
              <span className="font-mono text-[11px]">
                output tokens: {result.usage?.total_output_tokens ?? 0} · input tokens:{' '}
                {result.usage?.total_input_tokens ?? '—'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {Object.entries(result.answers).map(([key, ans]: [string, any]) => {
                const questionSpec = result.questions[key];
                const instructions = questionSpec?.instructions || key;

                if (ans?.type === 'noul') {
                  const probYes = Number(ans.noul ?? 0);
                  const yesPct = Math.round(probYes * 100);
                  const confPct = Math.round(Number(ans.confidence ?? 0) * 100);
                  const isPass = probYes >= 0.5;
                  return (
                    <div
                      key={key}
                      className="p-4 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#FAFCFB] dark:bg-[#0B1514] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-mono uppercase text-[#566664] dark:text-[#96B0AC]">
                            YES / NO CHECK · {key}
                          </div>
                          <div className="text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1] mt-0.5">
                            {instructions}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-bold flex items-center gap-1 shrink-0 ${
                            isPass
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {isPass ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                          <span>{isPass ? 'YES' : 'NO'}</span>
                        </span>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-mono tabular-nums text-[#566664] dark:text-[#96B0AC]">
                          <span>P(yes) = {yesPct}%</span>
                          <span>confidence = {confPct}%</span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full ${isPass ? 'bg-emerald-600' : 'bg-rose-500'}`}
                            style={{ width: `${yesPct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                }

                if (ans?.type === 'choice') {
                  const probs = Object.entries(ans.probabilities || {}).sort(
                    ([, a]: any, [, b]: any) => Number(b) - Number(a)
                  );
                  return (
                    <div
                      key={key}
                      className="p-4 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#FAFCFB] dark:bg-[#0B1514] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-mono uppercase text-[#566664] dark:text-[#96B0AC]">
                            CLASSIFICATION · {key}
                          </div>
                          <div className="text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1] mt-0.5">
                            {instructions}
                          </div>
                        </div>
                        <span className="px-2.5 py-0.5 rounded bg-[#0F4C45] text-[#F4A62A] font-mono text-[11px] font-bold shrink-0">
                          {ans.choice}
                        </span>
                      </div>

                      <div className="space-y-1.5 pt-1">
                        {probs.slice(0, 4).map(([optKey, p]: [string, any]) => {
                          const pct = Math.round(Number(p) * 100);
                          return (
                            <div key={optKey} className="space-y-0.5">
                              <div className="flex justify-between text-[11px] font-mono tabular-nums">
                                <span className="text-[#0E1F1E] dark:text-[#EEF3F1]">{optKey}</span>
                                <span className="text-[#566664] dark:text-[#96B0AC]">{pct}%</span>
                              </div>
                              <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full bg-[#0F4C45] dark:bg-[#4DB6A4]"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                }

                if (ans?.type === 'score') {
                  const maxIdx = Math.max(1, Object.keys(ans.legend || {}).length - 1);
                  const expectedScore = Number(ans.score ?? 0);
                  const pct = Math.round((expectedScore / maxIdx) * 100);
                  const topEntry = Object.entries(ans.probabilities || {}).sort(
                    ([, a]: any, [, b]: any) => Number(b) - Number(a)
                  )[0];
                  const topLabel = topEntry ? ans.legend?.[topEntry[0]] : '';

                  return (
                    <div
                      key={key}
                      className="p-4 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#FAFCFB] dark:bg-[#0B1514] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-mono uppercase text-[#566664] dark:text-[#96B0AC]">
                            RUBRIC SCORE · {key}
                          </div>
                          <div className="text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1] mt-0.5">
                            {instructions}
                          </div>
                        </div>
                        <span className="px-2.5 py-0.5 rounded bg-[#F4A62A]/20 text-[#0E1F1E] dark:text-[#F4A62A] font-mono text-xs font-extrabold tabular-nums shrink-0">
                          {expectedScore.toFixed(2)} / {maxIdx}
                        </span>
                      </div>

                      <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full bg-[#F4A62A]" style={{ width: `${pct}%` }} />
                      </div>

                      {topLabel && (
                        <p className="text-[11px] text-[#566664] dark:text-[#96B0AC] leading-snug">
                          Top level: <strong className="text-[#0E1F1E] dark:text-[#EEF3F1]">{topLabel}</strong>
                        </p>
                      )}
                    </div>
                  );
                }

                return null;
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
