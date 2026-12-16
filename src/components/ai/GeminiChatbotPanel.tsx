import React, { useEffect, useRef, useState } from 'react';
import {
  MessageSquare,
  Send,
  RotateCcw,
  Sparkles,
  AlertCircle,
  Copy,
  Check,
  Brain,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  thoughts?: string;
  modelUsed?: string;
  thinkingLevel?: string;
}

interface GeminiChatbotPanelProps {
  onShowToast?: (msg: string) => void;
}

const PERSONAS = [
  { id: 'examiner_arthur', label: 'Arthur Davies', sub: 'Speaking & Listening Examiner' },
  { id: 'writing_charlotte', label: 'Dr. Charlotte Vance', sub: 'Writing Architect' },
  { id: 'bangla_mentor', label: 'Tariq Rahman', sub: 'Bilingual English + বাংলা Mentor' },
  { id: 'lexical_barnaby', label: 'Barnaby Sterling', sub: 'Band 9 Lexical Coach' },
];

const TIERS = [
  { id: 'deep', label: 'Deep Reasoning · gemini-4-hydrogen (xhigh)' },
  { id: 'interactive', label: 'Balanced Coach · gemini-4-hydrogen (high)' },
  { id: 'general', label: 'Fast Dialogue · gemini-4-hydrogen (low)' },
  { id: 'fast', label: 'Ultra-Fast · gemini-3.5-flash-lite' },
];

const STARTER_PROMPTS = [
  'Upgrade this Task 2 thesis to Band 8.5: "Many people think remote work is good because it saves time."',
  'Give me a challenging IELTS Speaking Part 3 question on AI and education, then wait for my answer.',
  'Explain True / False / Not Given trap patterns in English with a quick বাংলা memory trick.',
  'Drill me on 5 C1 academic collocations for IELTS Task 1 trend charts.',
];

export const GeminiChatbotPanel: React.FC<GeminiChatbotPanelProps> = ({ onShowToast }) => {
  const [persona, setPersona] = useState('examiner_arthur');
  const [tier, setTier] = useState('interactive');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [previousInteractionId, setPreviousInteractionId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openThoughts, setOpenThoughts] = useState<Record<string, boolean>>({});

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const handleResetThread = () => {
    setMessages([]);
    setPreviousInteractionId(null);
    setErrorMsg(null);
    onShowToast?.('Started a fresh conversation thread.');
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {}
  };

  const sendPrompt = async (promptText: string) => {
    const cleaned = promptText.trim();
    if (!cleaned || isStreaming) return;

    setErrorMsg(null);
    setInput('');

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: cleaned,
    };
    const assistantId = `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      thoughts: '',
    };

    const historySnapshot = messages.map((m) => ({ role: m.role, text: m.text }));
    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setIsStreaming(true);

    try {
      const response = await fetch('/api/ai/interactions-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: cleaned,
          persona,
          tier,
          previousInteractionId,
          history: historySnapshot,
          stream: true,
        }),
      });

      if (!response.ok || !response.body) {
        let serverError = `Request failed (${response.status})`;
        try {
          const payload = await response.json();
          if (payload?.error) serverError = payload.error;
        } catch {}
        throw new Error(serverError);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n\n');
        buffer = lines.pop() || '';

        for (const chunk of lines) {
          const dataLine = chunk
            .split('\n')
            .find((line) => line.startsWith('data: '));
          if (!dataLine) continue;

          let evt: any;
          try {
            evt = JSON.parse(dataLine.slice(6));
          } catch {
            continue;
          }

          if (evt.type === 'meta') {
            if (evt.interactionId) setPreviousInteractionId(evt.interactionId);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, modelUsed: evt.modelUsed, thinkingLevel: evt.thinkingLevel }
                  : m
              )
            );
          } else if (evt.type === 'delta' && evt.text) {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + evt.text } : m))
            );
          } else if (evt.type === 'thought' && evt.text) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, thoughts: (m.thoughts || '') + evt.text } : m
              )
            );
          } else if (evt.type === 'done') {
            if (evt.interactionId) setPreviousInteractionId(evt.interactionId);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, modelUsed: evt.modelUsed || m.modelUsed, thinkingLevel: evt.thinkingLevel || m.thinkingLevel }
                  : m
              )
            );
          } else if (evt.type === 'error') {
            throw new Error(evt.error || 'Gemini Interactions stream error.');
          }
        }
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to complete Gemini chat response.');
      setMessages((prev) => prev.filter((m) => m.id !== assistantId || m.text.trim().length > 0));
    } finally {
      setIsStreaming(false);
    }
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7FAF9] dark:bg-[#0D1A18] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0F4C45] text-[#F4A62A] flex items-center justify-center shrink-0">
            <MessageSquare className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-extrabold text-[#0E1F1E] dark:text-[#EEF3F1]">
                Multi-Turn Gemini IELTS Coach
              </h2>
              <span className="px-2 py-0.5 rounded bg-[#0F4C45]/10 dark:bg-[#4DB6A4]/15 text-[#0F4C45] dark:text-[#4DB6A4] font-mono text-[11px] font-bold">
                Interactions API
              </span>
            </div>
            <p className="text-xs text-[#566664] dark:text-[#96B0AC]">
              Stateful chained dialogue with specialized IELTS personas &amp; adaptive reasoning depth.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleResetThread}
          className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-white dark:bg-[#11201E] text-xs font-bold text-[#0E1F1E] dark:text-[#EEF3F1] hover:border-[#0F4C45] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>New Thread</span>
        </button>
      </div>

      {/* Persona & Model Tier Selectors */}
      <div className="px-5 py-3 border-b border-[#D3DDDA] dark:border-[#1E3330] space-y-3">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {PERSONAS.map((p) => {
            const active = persona === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPersona(p.id);
                  setPreviousInteractionId(null);
                }}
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

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-xs font-semibold text-[#566664] dark:text-[#96B0AC]">
            <span>Reasoning Profile:</span>
            <select
              value={tier}
              disabled={isStreaming}
              onChange={(e) => setTier(e.target.value)}
              className="min-h-[36px] px-3 rounded-lg border border-[#D3DDDA] dark:border-[#1E3330] bg-[#F7FAF9] dark:bg-[#0B1514] text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]"
            >
              {TIERS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          {previousInteractionId && (
            <span className="text-[11px] font-mono text-[#566664] dark:text-[#96B0AC]">
              Thread Chained · {messages.filter((m) => m.role === 'user').length} turns
            </span>
          )}
        </div>
      </div>

      {/* Scrollable Thread */}
      <div className="p-5 space-y-4">
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div
          ref={scrollRef}
          className="h-80 overflow-y-auto rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-[#FAFCFB] dark:bg-[#0B1514] p-4 space-y-3"
        >
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center space-y-4">
              <div className="space-y-1">
                <Sparkles className="w-6 h-6 text-[#F4A62A] mx-auto" />
                <p className="text-xs font-semibold text-[#0E1F1E] dark:text-[#EEF3F1]">
                  Pick a quick IELTS prompt or write your own question
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-w-2xl w-full">
                {STARTER_PROMPTS.map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => void sendPrompt(sp)}
                    className="p-3 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-white dark:bg-[#11201E] hover:border-[#0F4C45] text-left text-xs text-[#0E1F1E] dark:text-[#EEF3F1] transition cursor-pointer"
                  >
                    {sp}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-xl px-4 py-3 text-xs leading-relaxed space-y-2 ${
                    msg.role === 'user'
                      ? 'bg-[#0F4C45] text-white'
                      : 'bg-white dark:bg-[#11201E] border border-[#D3DDDA] dark:border-[#1E3330] text-[#0E1F1E] dark:text-[#EEF3F1]'
                  }`}
                >
                  {msg.role === 'assistant' && msg.thoughts && (
                    <div className="rounded-lg bg-[#F7FAF9] dark:bg-[#0B1514] border border-[#D3DDDA] dark:border-[#1E3330] p-2">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenThoughts((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                        }
                        className="w-full flex items-center justify-between text-[11px] font-bold text-[#0F4C45] dark:text-[#4DB6A4] cursor-pointer"
                      >
                        <span className="flex items-center gap-1.5">
                          <Brain className="w-3.5 h-3.5" />
                          <span>Reasoning Trace</span>
                        </span>
                        {openThoughts[msg.id] ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {openThoughts[msg.id] && (
                        <p className="mt-2 text-[11px] text-[#566664] dark:text-[#96B0AC] whitespace-pre-wrap">
                          {msg.thoughts}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="whitespace-pre-wrap">
                    {msg.text || (isStreaming ? 'Thinking...' : '')}
                  </div>

                  {msg.role === 'assistant' && msg.text && (
                    <div className="pt-1.5 border-t border-[#D3DDDA]/60 dark:border-[#1E3330] flex items-center justify-between gap-2 text-[10px] text-[#566664] dark:text-[#96B0AC]">
                      <span className="font-mono">
                        {msg.modelUsed || 'gemini-4-hydrogen'}
                        {msg.thinkingLevel ? ` · ${msg.thinkingLevel}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(msg.id, msg.text)}
                        className="inline-flex items-center gap-1 hover:text-[#0F4C45] cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendPrompt(input);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask for Task 2 feedback, Reading passage logic, Speaking upgrades, or বাংলা explanations..."
            className="flex-1 min-h-[42px] px-4 rounded-xl border border-[#D3DDDA] dark:border-[#1E3330] bg-white dark:bg-[#0B1514] text-xs text-[#0E1F1E] dark:text-[#EEF3F1]"
          />
          <button
            type="submit"
            disabled={isStreaming || !input.trim()}
            className="min-h-[42px] px-4 rounded-xl bg-[#0F4C45] hover:bg-[#0B3A35] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5 text-[#F4A62A]" />
            <span>{isStreaming ? 'Streaming...' : 'Send'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
