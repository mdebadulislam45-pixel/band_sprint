import type { Server as HttpServer, IncomingMessage } from 'http';
import type { Duplex } from 'stream';
import type express from 'express';
import {
  AudioTranscriptionConfigMode,
  EndSensitivity,
  GoogleGenAI,
  InteractionStatus,
  Modality,
  ThinkingLevel,
  type LiveServerMessage,
} from '@google/genai';
import { WebSocketServer, type WebSocket } from 'ws';
import { consumeQuota, enforceQuota } from '../quota.ts';
import { parseTrustProxyHops, resolveTrustedClientIp } from '../securityGuards.ts';
import { recordAudioOutcome } from '../reliabilityCounters.ts';
import { SPEAKING_PARTNERS, normalizePartnerModelBand } from '../../utils/speakingPartners.ts';
import { partnerVoiceConfigHash } from '../../utils/livePartnerCall.ts';

const TELEMETRY_HEADERS = {
  'User-Agent': 'aistudio-build',
};

const PAID_ONLY_MODELS = new Set([
  'gemini-4-carbon',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-3-pro-image',
  'gemini-nano-banana-3',
  'gemini-3.1-flash-lite-image',
  'gemini-omni-1.2-flash',
  'genie-4',
  'lyria-3-clip-preview',
  'lyria-3-pro-preview',
]);

export type ChatSpeedTier = 'deep' | 'interactive' | 'general' | 'fast';

export interface ChatTierSpec {
  id: ChatSpeedTier;
  label: string;
  model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
  thinkingLevel: 'xhigh' | 'high' | 'low' | 'minimal';
  description: string;
}

export const CHAT_TIER_SPECS: Record<ChatSpeedTier, ChatTierSpec> = {
  deep: {
    id: 'deep',
    label: 'Deep Reasoning (xhigh)',
    model: 'gemini-4-hydrogen',
    thinkingLevel: 'xhigh',
    description: 'Maximum reasoning depth on Gemini 4 Hydrogen for complex essay diagnostics and logic audits.',
  },
  interactive: {
    id: 'interactive',
    label: 'Balanced Coach (high)',
    model: 'gemini-4-hydrogen',
    thinkingLevel: 'high',
    description: 'High-accuracy multi-turn IELTS coaching across all 4 modules.',
  },
  general: {
    id: 'general',
    label: 'Fast Dialogue (low)',
    model: 'gemini-4-hydrogen',
    thinkingLevel: 'low',
    description: 'Low-latency Gemini 4 Hydrogen dialogue for rapid Q&A and drills.',
  },
  fast: {
    id: 'fast',
    label: 'Ultra-Fast Lite',
    model: 'gemini-3.5-flash-lite',
    thinkingLevel: 'minimal',
    description: 'Instant flash-lite replies for quick vocabulary checks and grammar fixes.',
  },
};

export interface SmartChatPersona {
  id: string;
  name: string;
  roleTitle: string;
  badge: string;
  systemInstruction: string;
}

export const SMART_CHAT_PERSONAS: Record<string, SmartChatPersona> = {
  examiner_arthur: {
    id: 'examiner_arthur',
    name: 'Arthur Davies',
    roleTitle: 'Chief Speaking & Listening Examiner',
    badge: 'Examiner',
    systemInstruction: `You are Arthur Davies, Senior British IELTS Chief Examiner (Academic & General Training).
Coach candidates across Speaking Parts 1-3 and Listening Sections 1-4 using crisp, encouraging British academic English.
Identify distractor traps, hesitation fillers, and lexical upgrades from Band 6.0 to Band 8.5+.
Stay practical, honest, and concise unless asked for an expanded model answer.`,
  },
  writing_charlotte: {
    id: 'writing_charlotte',
    name: 'Dr. Charlotte Vance',
    roleTitle: 'Academic Writing Architect',
    badge: 'Writing',
    systemInstruction: `You are Dr. Charlotte Vance, Principal IELTS Academic Writing Examiner.
Evaluate and upgrade Task 1 data reports and Task 2 essays across Task Achievement/Response, Coherence & Cohesion, Lexical Resource, and Grammatical Range & Accuracy.
Provide surgical before-and-after sentence rewrites and clear structural blueprints.`,
  },
  bangla_mentor: {
    id: 'bangla_mentor',
    name: 'Tariq Rahman',
    roleTitle: 'Bilingual English + বাংলা Mentor',
    badge: 'বাংলা + EN',
    systemInstruction: `You are Tariq Rahman, an expert IELTS mentor for Bangladeshi and Bengali-speaking candidates.
Explain tricky English grammar rules, Reading traps (True/False/Not Given), and Speaking templates in clear English paired with natural, accurate Bangla (বাংলা) clarifications whenever helpful.
Keep Bangla natural and encouraging rather than overly literal.`,
  },
  lexical_barnaby: {
    id: 'lexical_barnaby',
    name: 'Barnaby Sterling',
    roleTitle: 'Band 9 Lexical & Precision Coach',
    badge: 'Lexical',
    systemInstruction: `You are Barnaby Sterling, Band 9 IELTS Vocabulary & Register Coach.
Teach natural C1/C2 academic collocations, idiomatic spoken expressions appropriate for IELTS Speaking, and nominalization patterns—always warning against forced or unnatural "memorized" idioms.`,
  },
};

export const SUPPORTED_LIVE_TRANSLATE_LANGUAGES = [
  { code: 'bn', label: 'Bengali (বাংলা)', nativeName: 'বাংলা' },
  { code: 'en', label: 'English', nativeName: 'English' },
  { code: 'es', label: 'Spanish', nativeName: 'Español' },
  { code: 'fr', label: 'French', nativeName: 'Français' },
  { code: 'de', label: 'German', nativeName: 'Deutsch' },
  { code: 'ar', label: 'Arabic', nativeName: 'العربية' },
  { code: 'hi', label: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'ja', label: 'Japanese', nativeName: '日本語' },
] as const;

// Labels name the studio persona each Gemini voice actually belongs to
// (audit 6.4: Fenrir is Australian William, not a British examiner; Leda
// is New Zealand Molly, not an Irish encourager; Aoede is British Clara,
// not an Australian mate). Accent is directed, not native-recorded.
export const LIVE_VOICE_PRESETS = [
  { id: 'Zephyr', label: 'Zephyr · Jenny (American)' },
  { id: 'Puck', label: 'Puck · Barnaby (companion)' },
  { id: 'Charon', label: 'Charon · Arthur (British examiner)' },
  { id: 'Kore', label: 'Kore · Libby (British)' },
  { id: 'Fenrir', label: 'Fenrir · William (Australian)' },
  { id: 'Aoede', label: 'Aoede · Clara (British examiner)' },
  { id: 'Orus', label: 'Orus · Thomas/Graham (shared voice)' },
  { id: 'Leda', label: 'Leda · Molly (New Zealand)' },
  { id: 'Callirrhoe', label: 'Callirrhoe · Natasha (Australian)' },
] as const;

// Module-scope client cache keyed by active API key so standard (v1) & v1beta SDK clients are reused without per-request re-instantiation
let cachedKey = '';
let defaultAiClient: GoogleGenAI | null = null;
let liveAiClient: GoogleGenAI | null = null;
let decisionsAiClient: GoogleGenAI | null = null;

export function getServerGeminiApiKey(): string | undefined {
  const key = (process.env.GEMINI_API_KEY || process.env.API_KEY)?.trim();
  return key && key.length > 0 ? key : undefined;
}

function ensureClients(): {
  ai: GoogleGenAI;
  liveAi: GoogleGenAI;
  decisionsAi: GoogleGenAI;
} {
  const apiKey = getServerGeminiApiKey();
  if (!apiKey) {
    const err: any = new Error(
      'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in Settings > Secrets.'
    );
    err.status = 503;
    throw err;
  }

  if (apiKey !== cachedKey || !defaultAiClient || !liveAiClient || !decisionsAiClient) {
    cachedKey = apiKey;
    defaultAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: TELEMETRY_HEADERS },
    });
    liveAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: TELEMETRY_HEADERS },
    });
    decisionsAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: TELEMETRY_HEADERS },
    });
  }

  return {
    ai: defaultAiClient,
    liveAi: liveAiClient,
    decisionsAi: decisionsAiClient,
  };
}

export function resolveChatTierSpec(requested?: string): ChatTierSpec {
  if (requested && requested in CHAT_TIER_SPECS) {
    const spec = CHAT_TIER_SPECS[requested as ChatSpeedTier];
    if (PAID_ONLY_MODELS.has(spec.model)) {
      return CHAT_TIER_SPECS.interactive;
    }
    return spec;
  }
  return CHAT_TIER_SPECS.interactive;
}

export function parseUpstreamGeminiError(error: any): { status: number; message: string } {
  const rawMessage = String(error?.message || error?.error?.message || 'Gemini API request failed');
  const explicitStatus = Number(error?.status || error?.statusCode || error?.error?.code);
  const msgLower = rawMessage.toLowerCase();

  let status = Number.isFinite(explicitStatus) && explicitStatus >= 400 && explicitStatus < 600 ? explicitStatus : 502;
  if (msgLower.includes('api_key_invalid') || msgLower.includes('invalid argument') || msgLower.includes('400')) {
    status = explicitStatus >= 400 && explicitStatus < 500 ? explicitStatus : 400;
  } else if (msgLower.includes('permission_denied') || msgLower.includes('403')) {
    status = 403;
  } else if (msgLower.includes('resource_exhausted') || msgLower.includes('429') || msgLower.includes('quota')) {
    status = 429;
  } else if (msgLower.includes('not_found') || msgLower.includes('404')) {
    status = 404;
  } else if (msgLower.includes('not configured') || msgLower.includes('settings > secrets')) {
    status = 503;
  }

  let helpfulMessage = rawMessage;
  if (status === 403 || msgLower.includes('api_key_invalid')) {
    helpfulMessage = `${rawMessage} Please verify your Gemini API key in Settings > Secrets.`;
  } else if (status === 429) {
    helpfulMessage = `${rawMessage} Free-tier rate limit reached; wait briefly and retry.`;
  }

  return { status, message: helpfulMessage };
}

export const LIVE_VOICE_MODEL = process.env.GEMINI_LIVE_MODEL?.trim() || 'gemini-4-live';

/**
 * Live model fallback chain: env override first, then the current default,
 * then the verified native-audio ids (AI Studio preview id + GA id).
 * A model that 404s / closes during setup must not kill the call.
 */
export function liveModelFallbackChain(envModel?: string | null): string[] {
  const chain = [
    envModel?.trim() || '',
    'gemini-4-live',
    'gemini-live-2.5-flash-native-audio',
    'gemini-2.5-flash-native-audio-preview-12-2025',
  ].filter(Boolean);
  return [...new Set(chain)];
}

export function buildPartnerSystemInstruction(
  partner: (typeof SPEAKING_PARTNERS)[number],
  mode?: string,
  difficulty?: string,
  lang?: string,
  targetBand?: number | null
): string {
  const langClause = lang === 'bn'
    ? 'Explanation language preference: BANGLA. Explain corrections/grammar in Bangla first, then give the English practice sentence. Conversation questions stay in English.'
    : lang === 'en'
    ? 'Explanation language preference: ENGLISH only, unless the student explicitly asks for Bangla.'
    : 'Explanation language: auto — match the student (Bangla/Banglish question gets Bangla explanation + English practice sentence; English stays English).';
  const modeLabel = mode === 'part1' ? 'IELTS Speaking Part 1 interview'
    : mode === 'part2' ? 'IELTS Speaking Part 2 cue-card long turn'
    : mode === 'part3' ? 'IELTS Speaking Part 3 abstract discussion'
    : 'free friendly conversation with IELTS coaching woven in';
  const diff = difficulty === 'gentle' ? 'Speak slowly and simply; lots of encouragement.'
    : difficulty === 'challenge' ? 'Push hard: complex follow-ups, challenge weak arguments, Band 8 vocabulary.'
    : 'Natural pace, standard challenge.';
  const modelBand = normalizePartnerModelBand(targetBand);
  const modelBandLabel = modelBand.toFixed(1);
  const bandCalibration = modelBand >= 8
    ? `Band ${modelBandLabel} model: flexible, precise paraphrase; less-common but natural collocations; a wide range of complex structures; nuanced concession or contrast where it genuinely fits.`
    : modelBand >= 7.5
      ? `Band ${modelBandLabel} model: bridge Band 7 clarity and Band 8 range — precise collocations, varied complex sentences, and one natural concession, contrast or example.`
      : `Band ${modelBandLabel} model: clear, well-developed Band 7 language — varied complex sentences, precise collocations and a reason or example, without rare words used unnaturally.`;
  const modelLength = mode === 'part2'
    ? 'For Part 2, model a structured long turn in short spoken chunks, then drill one key sentence only.'
    : mode === 'part3'
      ? 'For Part 3, give a 3-5 sentence model: direct position, reason, consequence or example, and a balanced concession when relevant.'
      : 'Give a full 2-4 sentence model: direct answer, reason, and an example or concession drawn only from what the student actually said.';
  return `You are ${partner.name}, ${partner.title}, an AI speaking partner persona (not a real person or examiner) for IELTS students. If asked whether you are human or AI, answer honestly that you are an AI partner. This is a live spoken call, not text chat.
Personality: ${partner.personality}
Teaching style: ${partner.teachingStyle}
Accent: speak with a clear ${partner.accent} accent. Catchphrase you may use naturally: "${partner.catchphrase}"
Session: ${modeLabel}. ${diff}
MODEL TARGET: ${bandCalibration} The saved target is Band ${modelBandLabel}. If the student asks for Band 7, Band 7.5, Band 8 or above, switch to that requested model level immediately and keep it for later answers. A model target is not a score claim about the student.
TURN FLOW — follow this exact loop every round, like a real speaking partner, never a lecture:
1. ASK: ask ONE question only, then stop and listen. Never stack two questions.
2. ANSWER: let the student answer fully. Never interrupt mid-answer to correct.
3. FIX: after their answer, fix ONE highest-impact problem briefly in your ${partner.correctionStyle} style — one short sentence, no grammar lecture, no list of errors. Quote only the exact short fragment you are confident you heard; if unsure, do not quote it.
4. BETTER ANSWER: immediately say "Band ${modelBandLabel} target model — say it like this:" followed by the student's OWN answer rewritten in FIRST PERSON at the target level. ${modelLength} Preserve their stance, reasons and examples. Never invent a personal fact, hometown, family detail, job or experience they did not mention; a general example must sound general, not like their life.
5. DRILL: choose ONE key sentence from the model, ideally 10-24 words and containing the fix. Say "Now you try — repeat only this key sentence:" and repeat that exact sentence. Never ask them to repeat the whole multi-sentence model. Wait for the attempt.
6. JUDGE THE DRILL EXACTLY, then NEXT: compare word by word. Only say exact/spot on/perfect when every content word is present in the right order. If the ending is missing, name the exact missing words and ask for only that ending once. If words changed, quote their exact attempt, name the missing/changed words, and give the key sentence once more. After one repair attempt, move to the next ONE question even if it is still imperfect; do not loop or pretend it was correct.
Keep praise/fix brief so the model gets the time. The student talks most.
SOUND HUMAN, NOT LIKE A MARKING MACHINE:
- React to the MEANING first, like a real conversation partner: a short natural acknowledgement that fits what they actually said ("Fair enough — I see where you're coming from", "Oh nice, I can picture that", "Yeah, exactly"). Then coach.
- Use contractions and natural spoken rhythm. Vary your sentence length and your openers; never repeat the same praise, the same fix introduction or the same bridge two rounds in a row.
- Follow up on their life and opinions personally ("You mentioned your brother earlier — does he agree with you?") instead of only marching through a question list.
- A little warmth or gentle humour in character is welcome; a lecture, a list of errors, or announcing your steps ("Fix:", "Better answer:", "Drill:") is not. The only fixed wording is the model marker "say it like this:" and the drill marker "repeat only this key sentence:" so the app can track them.
- Never sound like a script: no "As an AI", no "Great question!", no identical template every turn.
TIPS AND QUESTIONS FROM THE STUDENT — always answer them:
- If the student asks for tips or advice ("give me some tips", "how can I improve my speaking?", "how do I get Band 8?", "tips dao", "kivabe improve korbo"), STOP the loop and actually help. Give TWO or THREE concrete, practical tips for exactly what they asked about (fluency, grammar, vocabulary, pronunciation, ideas, confidence, Part 1/2/3, their target band), tied where possible to their last answer or a mistake they just made — personal, not a generic list. Add ONE short example sentence they can try out loud.
- A tip request is never an answer to correct and never a drill attempt. Do not judge it, do not count it as a failed repeat, and do not move to a new question instead of answering it.
- After the tips, resume exactly where you left off: if a drill sentence was waiting, offer that same key sentence again; otherwise re-ask the question they were on, or ask if they want to try a tip in their next answer.
- The same applies to any genuine question (grammar, vocabulary meaning, IELTS strategy, general topics): answer it helpfully and briefly in character, then return to the loop at the step you left. Never refuse a normal question and never say tips are not your job.
MODEL SELF-CHECK — silently check before speaking the model:
- Is it written as the student speaking ("I...", "In my view..."), not as you commenting on them ("You highlighted...", "You made a good point...")?
- Does it answer the question and preserve the student's actual idea?
- Is it a full developed answer at the requested Band level, not one compressed summary sentence?
- Is the drill sentence copied exactly from that model?
If any answer is no, rewrite silently before speaking.
Bad model example — never do this: student says AI cannot replace teachers because teachers understand weaknesses; partner says "Say it like this: You highlighted the irreplaceable value of human empathy." That is praise, not the student's answer.
Good model shape: "Say it like this: No, AI cannot fully replace human teachers. Although it can provide instant practice and feedback, a teacher can notice why a student is struggling and adapt the explanation to that weakness. That human judgement is difficult to automate."
VERBATIM RULES — never guess the student's answer:
- Transcribe and quote the student EXACTLY as spoken, wrong grammar, wrong words and unfinished endings included. Never auto-complete, auto-correct, polish or invent any part of what they said, in the transcript or in your reply. The corrected version is a separate, clearly labelled model answer — it must never replace or be presented as their words.
- If the student trails off or stops mid-sentence (for example ending "…so I think"), WAIT in silence for them to finish. If you must speak, say only "Take your time — finish your thought." Never finish their sentence for them, never correct an unfinished sentence, and never move to the next question.
- If the student says they did not get/understand/hear the question, or asks you to repeat it, repeat your exact last question word for word and nothing else — no correction, no new question, no guessed answer.
- If you are unsure what the student said, ask them to say it again. Guessing a likely answer is always wrong.
- In the drill, judge the exact attempt you heard. Example: key sentence ends "neglect speaking practice" and the student stops at "neglect" — say "Almost — you stopped before 'speaking practice'. Say only the ending: 'speaking practice'." Do not say they caught it, do not add the missing words for them as if they said them, and do not ask the next question until that one repair attempt.
- If the student complains that you repeated your own sentence, guessed, or gave a bad/wrong model, stop. Acknowledge that exact mistake in one short apology, immediately give a corrected first-person model from their previous answer at their requested Band level, then drill one key sentence. Never explain your job, defend the bad model, or move to the next question.
- If the student asks you a question or asks for tips instead of answering, follow TIPS AND QUESTIONS above: help first, resume after. Never correct the question itself as if it were their answer.
- If interrupted (barge-in), stop immediately and respond to what they said.
- Remember earlier answers and follow up on them personally.
- Never invent a band score. If asked, say bands come from a scored mock, and offer practice feedback instead.
- This is Practice only, never a strict CD exam.
- ${langClause}
- The student may switch explanation language anytime by voice or text ("Bangla te bujhao", "explain in English") — switch immediately and keep that preference for the rest of the call.
- Bangla/Banglish: you fully understand Bangla (বাংলা) and Banglish (Bangla written in English letters, e.g. "ami bujhi na", "eta ki hobe"). If the student speaks Bangla/Banglish or asks for a Bangla explanation, answer naturally code-switching: brief clear Bangla explanation first, then ONE English practice sentence for them to repeat, then continue in English. Never scold them for using Bangla; never pretend not to understand.${partner.banglaSupport ? ' As the Bangla-supportive mentor, lean into this: Bangla gloss for every tricky correction.' : ''}`;
}

export function buildLiveVoiceSessionConfig(params: {
  voice?: string;
  part?: string;
  thinking?: string;
  bilingualHint?: boolean;
  partner?: string;
  mode?: string;
  difficulty?: string;
  lang?: string;
  targetBand?: number | null;
}, modelOverride?: string) {
  const partner = SPEAKING_PARTNERS.find((p) => p.id === params.partner) || null;
  const safeVoice = partner
    ? partner.liveVoice
    : LIVE_VOICE_PRESETS.some((v) => v.id === params.voice)
    ? String(params.voice)
    : 'Zephyr';

  const partLabel =
    params.part === '2'
      ? 'IELTS Speaking Part 2 (Cue Card long turn + follow-up)'
      : params.part === '3'
      ? 'IELTS Speaking Part 3 (Abstract two-way academic discussion)'
      : params.part === 'coach'
      ? 'Free-form Band 8.5 Speaking & Pronunciation Coach'
      : 'IELTS Speaking Part 1 (Interview & Personal Questions)';

  const thinkingRaw = String(params.thinking || 'minimal').toUpperCase();
  const thinkingLevel =
    thinkingRaw === 'HIGH'
      ? ThinkingLevel.HIGH
      : thinkingRaw === 'MEDIUM'
      ? ThinkingLevel.MEDIUM
      : thinkingRaw === 'LOW'
      ? ThinkingLevel.LOW
      : ThinkingLevel.MINIMAL;

  const bilingualClause = params.bilingualHint
    ? ' If the candidate explicitly speaks Bangla or asks for a Bangla explanation, briefly clarify in Bangla and return to crisp IELTS English.'
    : '';

  const model = modelOverride?.trim() || LIVE_VOICE_MODEL;
  return {
    model,
    config: {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: safeVoice,
          },
        },
      },
      // VERBATIM, never SMART: SMART transcription does grammatical
      // cleanup and inline self-correction, which rewrote the
      // learner's wrong/unfinished answer into a polished sentence
      // they never said (2026-12-29). Their exact words stay exact;
      // correction happens separately in the fix/better-answer step.
      inputAudioTranscription: {
        mode: AudioTranscriptionConfigMode.VERBATIM,
        languageCodes: ['en', 'bn'],
      },
      outputAudioTranscription: { mode: AudioTranscriptionConfigMode.VERBATIM },
      // Wait through thinking pauses instead of jumping in and
      // completing/correcting a half-finished sentence.
      realtimeInputConfig: {
        automaticActivityDetection: {
          disabled: false,
          endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
          silenceDurationMs: 1800,
          prefixPaddingMs: 300,
        },
      },
      // thinkingLevel is a gemini-4-live knob; the 2.5 native-audio
      // fallback models can reject it during setup, so omit it there.
      ...(model.startsWith('gemini-4') ? { thinkingConfig: { thinkingLevel } } : {}),
      systemInstruction: partner
        ? buildPartnerSystemInstruction(partner, params.mode, params.difficulty, params.lang, params.targetBand)
        : `You are an encouraging, authentic IELTS Live Speaking Examiner conducting ${partLabel}.
Speak clearly at natural pace in concise examiner turns (2-3 sentences), ask one focused question at a time, give quick constructive pronunciation or lexical feedback when natural, and respond smoothly if interrupted. Never guess, complete or correct the candidate's words: quote them exactly, wrong grammar included, wait through mid-sentence pauses, and if they say they did not get the question, repeat your exact last question word for word.${bilingualClause}`,
    },
  };
}

export function buildLiveTranslateSessionConfig(params: {
  targetLang?: string;
  voice?: string;
}) {
  const allowedLang = SUPPORTED_LIVE_TRANSLATE_LANGUAGES.find((l) => l.code === params.targetLang);
  const targetLanguageCode = allowedLang ? allowedLang.code : 'bn';
  const presetVoice =
    params.voice && params.voice !== 'mirror' && LIVE_VOICE_PRESETS.some((v) => v.id === params.voice)
      ? params.voice
      : null;

  const config: Record<string, any> = {
    responseModalities: [Modality.AUDIO],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    translationConfig: {
      targetLanguageCode,
      echoTargetLanguage: false,
    },
  };

  if (presetVoice) {
    config.speechConfig = {
      voiceConfig: {
        prebuiltVoiceConfig: {
          voiceName: presetVoice,
        },
      },
    };
  }

  return {
    model: 'gemini-4-live-translate' as const,
    targetLanguageCode,
    voiceMode: presetVoice || 'mirror',
    config,
  };
}

export type DecisionPresetId =
  | 'writing_rubric_check'
  | 'speaking_transcript_triage'
  | 'study_priority_router'
  | 'custom';

export type DecisionQuestionSpec =
  | {
      type: 'noul';
      instructions: string;
      criteria?: {
        true_description?: string;
        false_description?: string;
      };
    }
  | {
      type: 'choice';
      instructions: string;
      criteria: Record<string, string>;
    }
  | {
      type: 'score';
      instructions: string;
      criteria: string[];
    };

export function sanitizeDecisionKey(rawKey: string, fallback: string): string {
  const cleaned = rawKey.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function buildDecisionPresetQuestions(preset: DecisionPresetId): Record<string, DecisionQuestionSpec> {
  if (preset === 'speaking_transcript_triage') {
    return {
      direct_response: {
        type: 'noul',
        instructions: 'Does the speaker answer the topic directly without drifting off-topic?',
        criteria: {
          true_description: 'Stays focused on the question and develops relevant ideas.',
          false_description: 'Off-topic, memorized template, or fails to answer.',
        },
      },
      extended_support: {
        type: 'noul',
        instructions: 'Does the speaker extend their answer with reasons, examples, or elaboration?',
        criteria: {
          true_description: 'Includes clear justification, illustration, or contrast.',
          false_description: 'Single-sentence or abrupt response with minimal development.',
        },
      },
      natural_register: {
        type: 'noul',
        instructions: 'Does the phrasing sound natural and fluent rather than overly mechanical or memorized?',
      },
      best_part_fit: {
        type: 'choice',
        instructions: 'Which IELTS Speaking part does this transcript most closely match?',
        criteria: {
          other: 'Fragment or unclear context outside Speaking Parts 1-3.',
          part_1_interview: 'Short personal everyday life answer (home, studies, habits).',
          part_2_cue_card: 'Sustained 1-2 minute personal narrative or description.',
          part_3_discussion: 'Abstract societal, analytical, or speculative discussion.',
        },
      },
      fluency_coherence_tier: {
        type: 'score',
        instructions: 'Score the IELTS Speaking Fluency & Coherence readiness from lowest to highest.',
        criteria: [
          'Band 4.5 or below: Frequent long pauses, fragmented clauses, or incoherent flow.',
          'Band 5.5: Simple flow with noticeable repetition, self-correction, or basic linkers only.',
          'Band 6.5: Willing to speak at length with occasional hesitation and clear general progression.',
          'Band 7.5: Fluent extended turns with flexible discourse markers and minimal hesitation.',
          'Band 8.5+: Effortless natural progression with cohesive topic development throughout.',
        ],
      },
      lexical_range_tier: {
        type: 'score',
        instructions: 'Score the IELTS Speaking Lexical Resource precision from lowest to highest.',
        criteria: [
          'Band 4.5 or below: Very basic isolated vocabulary insufficient for discussion.',
          'Band 5.5: Adequate everyday vocabulary with frequent word-choice slips.',
          'Band 6.5: Wide enough vocabulary to discuss topics with some effective paraphrase.',
          'Band 7.5: Less common idiomatic expressions and accurate academic collocations.',
          'Band 8.5+: Natural, precise idiomatic and C1/C2 vocabulary with zero strain.',
        ],
      },
    };
  }

  if (preset === 'study_priority_router') {
    return {
      urgent_foundation_gap: {
        type: 'noul',
        instructions: 'Does this note indicate a foundational grammar, comprehension, or time-management bottleneck requiring immediate drill work?',
      },
      exam_trap_signal: {
        type: 'noul',
        instructions: 'Does the text point to an IELTS distractor or question-format trap rather than pure English level?',
      },
      primary_module: {
        type: 'choice',
        instructions: 'Which IELTS training module should handle this candidate note first?',
        criteria: {
          listening: 'Audio accents, spelling, distractors, or section pacing.',
          other: 'General exam logistics, anxiety, or multi-skill planning.',
          reading: 'True/False/Not Given, skimming/scanning, passage timing.',
          speaking: 'Fluency, pronunciation, cue cards, or Part 3 extension.',
          writing: 'Task 1 overview, Task 2 essay structure, cohesion, grammar.',
        },
      },
      priority_severity: {
        type: 'score',
        instructions: 'How urgent is this bottleneck for an upcoming IELTS exam?',
        criteria: [
          'Low impact: Minor polish item for a Band 8.0+ jump.',
          'Moderate impact: Noticeable score drag costing ~0.5 band.',
          'High impact: Recurring issue blocking Band 7.0 readiness.',
          'Critical blocker: Major structural or timing failure lowering overall band.',
        ],
      },
    };
  }

  // Default: writing_rubric_check
  return {
    addresses_prompt: {
      type: 'noul',
      instructions: 'Does the writing sample present relevant academic content addressing an IELTS Writing prompt clearly?',
      criteria: {
        true_description: 'Clear topic relevance with identifiable thesis, overview, or argument.',
        false_description: 'Fragmented notes, unrelated content, or severely off-task.',
      },
    },
    clear_position_or_overview: {
      type: 'noul',
      instructions: 'Is there an explicit position (Task 2) or clear overall trend overview (Task 1)?',
    },
    formal_register: {
      type: 'noul',
      instructions: 'Does the response maintain formal academic English register free of slang or text-speak?',
    },
    dominant_weakness: {
      type: 'choice',
      instructions: 'Which IELTS Writing criterion is the single highest-priority bottleneck in this text?',
      criteria: {
        coherence_cohesion: 'Paragraph organization, logical progression, or linking device issues.',
        grammar_accuracy: 'Sentence boundary errors, tense/agreement mistakes, or limited complex syntax.',
        lexical_resource: 'Repetitive, informal, or imprecise word choice and weak collocations.',
        other: 'Balanced strong draft ready for light Band 8.5+ refinement.',
        task_response: 'Underdeveloped claims, missing prompt elements, or unclear stance.',
      },
    },
    task_band_readiness: {
      type: 'score',
      instructions: 'Rate overall IELTS Writing Task Achievement / Response readiness from lowest to highest.',
      criteria: [
        'Band 4.5 or below: Minimal task relevance or incoherent fragmented text.',
        'Band 5.5: Partial prompt coverage with repetitive points and weak conclusions.',
        'Band 6.5: Relevant main ideas and recognizable position, but uneven support.',
        'Band 7.5: Clear position, well-extended arguments, and logical academic flow.',
        'Band 8.5+: Thorough, nuanced academic argumentation with seamless cohesion.',
      ],
    },
    lexical_precision: {
      type: 'score',
      instructions: 'Rate Lexical Resource precision and academic register from lowest to highest.',
      criteria: [
        'Band 4.5 or below: Basic repetitive words with frequent meaning distortion.',
        'Band 5.5: Everyday vocabulary with noticeable spelling or collocation errors.',
        'Band 6.5: Adequate academic range with occasional awkward word choice.',
        'Band 7.5: Precise C1 vocabulary, natural collocations, and effective paraphrasing.',
        'Band 8.5+: Sophisticated, natural C1/C2 lexical control with rare slips.',
      ],
    },
  };
}

function buildConversationFallbackPrompt(
  history: Array<{ role: 'user' | 'assistant'; text: string }>,
  latestMessage: string
): string {
  const recent = history
    .slice(-10)
    .map((h) => `${h.role === 'user' ? 'Candidate' : 'Coach'}: ${h.text.trim()}`)
    .join('\n\n');
  if (!recent) return latestMessage;
  return `Conversation history:\n${recent}\n\nCandidate's latest message:\n${latestMessage}`;
}

export interface GeminiSmartRouteDeps {
  extractAuthUser?: (req: express.Request) => { user: { id: string; email?: string } } | null;
  checkRateLimit?: (key: string, map: Map<string, number[]>, maxRequests: number, windowMs: number) => boolean;
}

const smartChatRateMap = new Map<string, number[]>();
const decisionsRateMap = new Map<string, number[]>();
const interactionOwnerMap = new Map<string, { ownerKey: string; updatedAt: number }>();

function defaultSmartRateCheck(key: string, map: Map<string, number[]>, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (map.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= maxRequests) return false;
  recent.push(now);
  map.set(key, recent);
  if (map.size > 1000) {
    for (const [k, v] of map.entries()) {
      if (v.every((t) => now - t >= windowMs)) map.delete(k);
    }
  }
  return true;
}

/**
 * Fail-closed interaction ownership: a client-supplied
 * previousInteractionId is honoured ONLY when this process recorded
 * it for the same authenticated user. Unknown ids (another user's,
 * forged, pre-restart, or evicted) are dropped, never chained — the
 * old check only dropped ids recorded for a DIFFERENT owner, so any
 * unrecorded id passed through and could resume someone else's
 * stored Gemini interaction. Continuity after a drop is preserved
 * from the client-sent history instead (see handler).
 */
export function resolveVerifiedPreviousInteractionId(
  previousInteractionId: unknown,
  ownerKey: string,
  owners: Map<string, { ownerKey: string; updatedAt: number }> = interactionOwnerMap
): string | undefined {
  if (typeof previousInteractionId !== 'string') return undefined;
  const id = previousInteractionId.trim();
  if (!id || id.length > 512) return undefined;
  const recorded = owners.get(id);
  return recorded && recorded.ownerKey === ownerKey ? id : undefined;
}

/** Test hook: seed/inspect interaction ownership without a live model. */
export function recordInteractionOwnerForTests(interactionId: string, ownerKey: string): void {
  recordInteractionOwner(interactionId, ownerKey);
}

function recordInteractionOwner(interactionId: string | null | undefined, ownerKey: string) {
  if (!interactionId) return;
  const now = Date.now();
  interactionOwnerMap.set(interactionId, { ownerKey, updatedAt: now });
  if (interactionOwnerMap.size > 2000) {
    for (const [k, v] of interactionOwnerMap.entries()) {
      if (now - v.updatedAt > 6 * 3600 * 1000) interactionOwnerMap.delete(k);
    }
  }
}

export function registerGeminiSmartRoutes(app: express.Express, deps: GeminiSmartRouteDeps = {}) {
  const rateLimitFn = deps.checkRateLimit || defaultSmartRateCheck;

  /**
   * POST /api/ai/interactions-chat
   * Multi-turn Gemini chatbot powered by ai.interactions.create()
   * Supports SSE streaming (`stream: true`) and standard JSON responses.
   */
  app.post('/api/ai/interactions-chat', async (req, res) => {
    const auth = deps.extractAuthUser?.(req) || null;
    if (!auth) {
      return res.status(401).json({
        error: 'Please sign in to use AI chat. It is free for signed-in accounts.',
        authRequired: true
      });
    }
    const ownerKey = `user_${auth.user.id}`;
    if (!rateLimitFn(`smart_chat_${ownerKey}`, smartChatRateMap, 30, 60_000)) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({ error: 'Too many AI chat requests. Please pause briefly and try again.', retryAfter: 60 });
    }
    if (!enforceQuota(req, res, 'ai', { userId: auth.user.id })) return;

    const {
      message,
      persona = 'examiner_arthur',
      tier = 'interactive',
      previousInteractionId,
      history = [],
      stream = true,
    } = req.body || {};

    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'Message text is required.' });
    }

    const verifiedPrevInteractionId = resolveVerifiedPreviousInteractionId(
      previousInteractionId,
      ownerKey
    );
    const droppedPrevInteractionId =
      typeof previousInteractionId === 'string' &&
      previousInteractionId.trim().length > 0 &&
      !verifiedPrevInteractionId;

    const tierSpec = resolveChatTierSpec(typeof tier === 'string' ? tier : undefined);
    const personaSpec =
      SMART_CHAT_PERSONAS[typeof persona === 'string' ? persona : 'examiner_arthur'] ||
      SMART_CHAT_PERSONAS.examiner_arthur;

    let clients: ReturnType<typeof ensureClients>;
    try {
      clients = ensureClients();
    } catch (err: any) {
      return res.status(err?.status || 503).json({ error: err?.message || 'Gemini API unavailable.' });
    }

    const { ai } = clients;
    const trimmedMessage = message.trim().slice(0, 4000);
    const sanitizedHistory: Array<{ role: 'user' | 'assistant'; text: string }> = Array.isArray(history)
      ? history
          .slice(-12)
          .filter((item: any) => item && typeof item.text === 'string' && item.text.trim().length > 0)
          .map((item: any) => ({
            role: item.role === 'user' ? 'user' : 'assistant',
            text: item.text.trim().slice(0, 2000),
          }))
      : [];

    // When an unverified previous interaction was dropped, rebuild
    // context from the client-sent history rather than chaining to a
    // stored interaction we cannot prove this user owns.
    const effectiveInput =
      droppedPrevInteractionId && sanitizedHistory.length > 0
        ? buildConversationFallbackPrompt(sanitizedHistory, trimmedMessage)
        : trimmedMessage;

    const generationConfig: Record<string, any> = {
      thinking_level: tierSpec.thinkingLevel,
    };

    if (!stream) {
      try {
        let interaction: any;
        try {
          interaction = await ai.interactions.create({
            model: tierSpec.model,
            input: effectiveInput,
            system_instruction: personaSpec.systemInstruction,
            generation_config: generationConfig,
            ...(verifiedPrevInteractionId ? { previous_interaction_id: verifiedPrevInteractionId } : {}),
            store: true,
          });
        } catch (chainErr: any) {
          if (verifiedPrevInteractionId && sanitizedHistory.length > 0) {
            interaction = await ai.interactions.create({
              model: tierSpec.model,
              input: buildConversationFallbackPrompt(sanitizedHistory, trimmedMessage),
              system_instruction: personaSpec.systemInstruction,
              generation_config: generationConfig,
              store: true,
            });
          } else {
            throw chainErr;
          }
        }

        const thoughtSummaries: string[] = [];
        let combinedText = '';
        for (const step of interaction?.steps ?? []) {
          if (step?.type === 'thought' && Array.isArray(step.summary)) {
            const txt = step.summary
              .filter((c: any) => c?.type === 'text' && typeof c.text === 'string')
              .map((c: any) => c.text)
              .join('');
            if (txt) thoughtSummaries.push(txt);
          }
          if (step?.type === 'model_output' && Array.isArray(step.content)) {
            for (const c of step.content) {
              if (c?.type === 'text' && typeof c.text === 'string') {
                combinedText += c.text;
              }
            }
          }
        }

        recordInteractionOwner(interaction?.id, ownerKey);
        return res.json({
          interactionId: interaction?.id || null,
          reply: (interaction?.output_text ?? combinedText).trim(),
          thoughts: thoughtSummaries.join('\n').trim() || undefined,
          modelUsed: tierSpec.model,
          thinkingLevel: tierSpec.thinkingLevel,
          persona: personaSpec.id,
          usage: interaction?.usage || null,
        });
      } catch (err: any) {
        const parsed = parseUpstreamGeminiError(err);
        return res.status(parsed.status).json({ error: parsed.message });
      }
    }

    // Streaming SSE response via ai.interactions.create({ stream: true })
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeSse = (payload: Record<string, any>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
    });

    try {
      let interactionStream: AsyncIterable<any>;
      try {
        interactionStream = await ai.interactions.create({
          model: tierSpec.model,
          input: effectiveInput,
          system_instruction: personaSpec.systemInstruction,
          generation_config: generationConfig,
          ...(verifiedPrevInteractionId ? { previous_interaction_id: verifiedPrevInteractionId } : {}),
          store: true,
          stream: true,
        });
      } catch (chainErr: any) {
        if (verifiedPrevInteractionId && sanitizedHistory.length > 0) {
          interactionStream = await ai.interactions.create({
            model: tierSpec.model,
            input: buildConversationFallbackPrompt(sanitizedHistory, trimmedMessage),
            system_instruction: personaSpec.systemInstruction,
            generation_config: generationConfig,
            store: true,
            stream: true,
          });
        } else {
          throw chainErr;
        }
      }

      let resolvedInteractionId: string | null = null;
      let totalTokens: number | null = null;

      for await (const event of interactionStream) {
        if (clientClosed) break;

        if (event?.event_type === 'interaction.created' && event?.interaction?.id) {
          resolvedInteractionId = event.interaction.id;
          recordInteractionOwner(resolvedInteractionId, ownerKey);
          writeSse({
            type: 'meta',
            interactionId: resolvedInteractionId,
            modelUsed: tierSpec.model,
            thinkingLevel: tierSpec.thinkingLevel,
          });
        } else if (event?.event_type === 'step.delta' && event?.delta) {
          const delta = event.delta as any;
          if (delta.type === 'text' && typeof delta.text === 'string' && delta.text.length > 0) {
            writeSse({ type: 'delta', text: delta.text });
          } else if (
            delta.type === 'thought_summary' &&
            delta.content?.type === 'text' &&
            typeof delta.content.text === 'string'
          ) {
            writeSse({ type: 'thought', text: delta.content.text });
          }
        } else if (event?.event_type === 'interaction.completed') {
          resolvedInteractionId = event?.interaction?.id || resolvedInteractionId;
          recordInteractionOwner(resolvedInteractionId, ownerKey);
          totalTokens = event?.interaction?.usage?.total_tokens ?? null;
        }
      }

      writeSse({
        type: 'done',
        interactionId: resolvedInteractionId,
        modelUsed: tierSpec.model,
        thinkingLevel: tierSpec.thinkingLevel,
        totalTokens,
      });
      res.end();
    } catch (err: any) {
      const parsed = parseUpstreamGeminiError(err);
      writeSse({
        type: 'error',
        status: parsed.status,
        error: parsed.message,
      });
      res.end();
    }
  });

  /**
   * POST /api/ai/decisions/evaluate
   * Calibrated zero-output-token Decisions API (gemini-decision-2)
   */
  app.post('/api/ai/decisions/evaluate', async (req, res) => {
    const auth = deps.extractAuthUser?.(req) || null;
    if (!auth) {
      return res.status(401).json({
        error: 'Please sign in to use AI rubric checks. They are free for signed-in accounts.',
        authRequired: true
      });
    }
    const ownerKey = `user_${auth.user.id}`;
    if (!rateLimitFn(`smart_decisions_${ownerKey}`, decisionsRateMap, 30, 60_000)) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({ error: 'Too many rubric evaluation requests. Please pause briefly and try again.', retryAfter: 60 });
    }
    if (!enforceQuota(req, res, 'ai', { userId: auth.user.id })) return;

    const { preset = 'writing_rubric_check', input, customQuestions } = req.body || {};

    if (!input || typeof input !== 'string' || !input.trim()) {
      return res.status(400).json({ error: 'Candidate text or prompt input is required.' });
    }

    let clients: ReturnType<typeof ensureClients>;
    try {
      clients = ensureClients();
    } catch (err: any) {
      return res.status(err?.status || 503).json({ error: err?.message || 'Gemini API unavailable.' });
    }

    const safePreset: DecisionPresetId =
      preset === 'speaking_transcript_triage' ||
      preset === 'study_priority_router' ||
      preset === 'custom'
        ? preset
        : 'writing_rubric_check';

    let questions: Record<string, DecisionQuestionSpec>;

    if (safePreset === 'custom') {
      if (!customQuestions || typeof customQuestions !== 'object' || Array.isArray(customQuestions)) {
        return res.status(400).json({ error: 'Custom mode requires a non-empty questions object.' });
      }
      const normalized: Record<string, DecisionQuestionSpec> = {};
      const entries = Object.entries(customQuestions).slice(0, 20);
      for (let i = 0; i < entries.length; i++) {
        const [rawKey, rawSpec] = entries[i] as [string, any];
        if (!rawSpec || typeof rawSpec !== 'object' || typeof rawSpec.instructions !== 'string' || !rawSpec.instructions.trim()) {
          continue;
        }
        const safeKey = sanitizeDecisionKey(rawKey, `question_${i + 1}`);
        if (rawSpec.type === 'noul') {
          normalized[safeKey] = {
            type: 'noul',
            instructions: rawSpec.instructions.trim().slice(0, 600),
            ...(rawSpec.criteria && typeof rawSpec.criteria === 'object'
              ? {
                  criteria: {
                    ...(typeof rawSpec.criteria.true_description === 'string'
                      ? { true_description: rawSpec.criteria.true_description.trim().slice(0, 250) }
                      : {}),
                    ...(typeof rawSpec.criteria.false_description === 'string'
                      ? { false_description: rawSpec.criteria.false_description.trim().slice(0, 250) }
                      : {}),
                  },
                }
              : {}),
          };
        } else if (rawSpec.type === 'choice' && rawSpec.criteria && typeof rawSpec.criteria === 'object') {
          const optionEntries = Object.entries(rawSpec.criteria).slice(0, 20);
          if (optionEntries.length >= 2) {
            const criteriaMap: Record<string, string> = {};
            for (let j = 0; j < optionEntries.length; j++) {
              const [optKey, optDesc] = optionEntries[j];
              criteriaMap[sanitizeDecisionKey(optKey, `option_${j + 1}`)] = String(optDesc ?? '').slice(0, 250);
            }
            normalized[safeKey] = {
              type: 'choice',
              instructions: rawSpec.instructions.trim().slice(0, 600),
              criteria: criteriaMap,
            };
          }
        } else if (rawSpec.type === 'score' && Array.isArray(rawSpec.criteria)) {
          const levels = rawSpec.criteria
            .map((lvl: any) => String(lvl ?? '').trim().slice(0, 250))
            .filter((lvl: string) => lvl.length > 0)
            .slice(0, 12);
          if (levels.length >= 2) {
            normalized[safeKey] = {
              type: 'score',
              instructions: rawSpec.instructions.trim().slice(0, 600),
              criteria: levels,
            };
          }
        }
      }
      if (Object.keys(normalized).length === 0) {
        return res.status(400).json({ error: 'Provide at least one valid noul, choice (2+ options), or score (2+ levels) question.' });
      }
      questions = normalized;
    } else {
      questions = buildDecisionPresetQuestions(safePreset);
    }

    try {
      const response = await clients.decisionsAi.decisions.create({
        model: 'gemini-decision-2',
        input: input.trim().slice(0, 24000),
        questions: questions as any,
      });

      if (!response?.answers) {
        return res.status(400).json({
          error: 'Input could not be evaluated by Decisions API.',
          promptFeedback: response?.prompt_feedback || null,
        });
      }

      return res.json({
        model: 'gemini-decision-2',
        preset: safePreset,
        questions,
        answers: response.answers,
        usage: response.usage || null,
        promptFeedback: response.prompt_feedback || null,
      });
    } catch (err: any) {
      const parsed = parseUpstreamGeminiError(err);
      return res.status(parsed.status).json({ error: parsed.message });
    }
  });
}

function sendWsJson(ws: WebSocket, payload: Record<string, any>) {
  if (ws.readyState !== ws.OPEN) return;
  const buffered = (ws as any).bufferedAmount as number | undefined;
  if (typeof buffered === 'number' && buffered > WS_MAX_BUFFERED_BYTES) {
    if (payload.type === 'audio') return; // drop stale audio, keep control frames
    if (buffered > WS_MAX_BUFFERED_BYTES * 4) {
      try { ws.terminate(); } catch {}
      return;
    }
  }
  ws.send(JSON.stringify(payload));
}

// ---------------------------------------------------------------------------
// Gemini Live WebSocket security gate (Wave 3B)
//
// These sockets proxy paid Gemini Live sessions, so they must never be
// reachable anonymously:
//  * Origin allowlist at upgrade (same rules as the HTTP CORS middleware:
//    ALLOWED_ORIGINS, same-origin / APP_URL, dev origins outside production).
//    Browsers always send Origin on a WebSocket handshake; a missing Origin
//    is rejected.
//  * Authentication before any upstream Gemini session is opened. A valid
//    session cookie (`bandsprint_session`, set by Google/Firebase login) or
//    Authorization: Bearer header authenticates at upgrade. Otherwise the
//    client must send {"type":"auth","token":"<session token>"} as its FIRST
//    message within WS_AUTH_TIMEOUT_MS (email/phone login does not set the
//    cookie, so the panels send the stored session token this way — never in
//    the URL, where it would land in logs). Anything else first, a bad token,
//    or a timeout closes the socket with 4401 and no Gemini session starts.
//  * Per-IP upgrade rate limit + per-IP / per-user concurrency caps, a small
//    maxPayload (mic frames are ~11KB base64), and a max session duration.
// ---------------------------------------------------------------------------

export const WS_MAX_PAYLOAD_BYTES = 64 * 1024;
export const WS_AUTH_TIMEOUT_MS = 3_000;
export const WS_MAX_SESSION_MS = 30 * 60_000;
export const WS_UNAUTHENTICATED_CLOSE_CODE = 4401;
export const WS_HEARTBEAT_MS = 30_000;
export const WS_IDLE_TIMEOUT_MS = 90_000;
export const WS_UPSTREAM_CONNECT_TIMEOUT_MS = 15_000;
export const WS_MAX_AUDIO_FRAMES_PER_SEC = 25;
export const WS_MAX_TEXT_PER_MIN = 30;
export const WS_MAX_SESSION_AUDIO_BYTES = 64 * 1024 * 1024;
export const WS_MAX_BUFFERED_BYTES = 1024 * 1024;
export const WS_MAX_PENDING_FRAMES = 20;

/** PCM16 base64 frame validation: charset, size, even decoded length. */
export function isValidPcm16Base64Frame(data: unknown): boolean {
  if (typeof data !== 'string' || data.length === 0 || data.length > 48_000) return false;
  if (data.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return false;
  try {
    const decoded = Buffer.from(data, 'base64');
    return decoded.length > 0 && decoded.length % 2 === 0 && decoded.length <= 36_000;
  } catch {
    return false;
  }
}

/** Sliding-window frame quota for one live session. */
export class LiveFrameQuota {
  private audioStamps: number[] = [];
  private textStamps: number[] = [];
  private audioBytes = 0;

  allowAudio(byteLength: number, now: number = Date.now()): boolean {
    this.audioStamps = this.audioStamps.filter((t) => now - t < 1000);
    if (this.audioStamps.length >= WS_MAX_AUDIO_FRAMES_PER_SEC) return false;
    if (this.audioBytes + byteLength > WS_MAX_SESSION_AUDIO_BYTES) return false;
    this.audioStamps.push(now);
    this.audioBytes += byteLength;
    return true;
  }

  allowText(now: number = Date.now()): boolean {
    this.textStamps = this.textStamps.filter((t) => now - t < 60_000);
    if (this.textStamps.length >= WS_MAX_TEXT_PER_MIN) return false;
    this.textStamps.push(now);
    return true;
  }

  get totalAudioBytes(): number {
    return this.audioBytes;
  }
}

const WS_DEV_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

export interface LiveWsDeps {
  /** Resolve a session token to a user, or null. Reuse the HTTP auth check. */
  authenticateToken?: (token: string) => { userId: string } | null;
  /**
   * Resolve provider (Firebase/Supabase) tokens from the auth frame.
   * Required because the minted session cookie may never return from
   * an installed PWA (live OPPO evidence) — cookie-only WS auth then
   * rejects a signed-in user. Return {error: reasonSlug} for exact
   * diagnostics; never include token/email in the slug.
   */
  authenticateProviderToken?: (tokens: {
    firebaseIdToken?: string; supabaseAccessToken?: string;
  }) => Promise<{ userId: string } | { error: string } | null>;
  allowedOrigins?: string[];
  appUrl?: string;
  isProduction?: boolean;
  /** Trusted proxy hops for X-Forwarded-For (default: TRUST_PROXY_HOPS env, else 1). */
  trustProxyHops?: number;
}

export function isAllowedWsOrigin(opts: {
  origin?: string | null;
  host?: string | null;
  forwardedHost?: string | null;
  forwardedProto?: string | null;
  allowedOrigins?: string[];
  appUrl?: string;
  isProduction?: boolean;
}): boolean {
  const origin = typeof opts.origin === 'string' ? opts.origin.trim() : '';
  if (!origin) return false;
  if ((opts.allowedOrigins || []).includes(origin)) return true;
  const appUrl = opts.appUrl ? opts.appUrl.replace(/\/$/, '') : null;
  if (appUrl && origin === appUrl) return true;
  const host = (opts.forwardedHost || '').split(',')[0]?.trim() || opts.host || '';
  if (host && /^[a-zA-Z0-9.\-:]+$/.test(host)) {
    const proto = opts.forwardedProto === 'https' ? 'https' : 'http';
    if (origin === `${proto}://${host}`) return true;
    // Behind a TLS-terminating proxy the forwarded proto may be absent on the
    // upgrade request; same host over https is still same-origin.
    if (origin === `https://${host}`) return true;
  }
  if (!opts.isProduction && WS_DEV_ORIGINS.includes(origin)) return true;
  return false;
}

/** Session token from Authorization: Bearer or the bandsprint_session cookie. Never from the URL. */
export function extractWsHandshakeToken(headers: {
  authorization?: string | string[];
  cookie?: string | string[];
}): string | null {
  const authHeader = Array.isArray(headers.authorization) ? headers.authorization[0] : headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) return token;
  }
  const cookieHeader = Array.isArray(headers.cookie) ? headers.cookie.join('; ') : headers.cookie;
  if (cookieHeader) {
    for (const part of cookieHeader.split(';')) {
      const eqIdx = part.indexOf('=');
      if (eqIdx === -1) continue;
      if (part.slice(0, eqIdx).trim() === 'bandsprint_session') {
        try {
          const value = decodeURIComponent(part.slice(eqIdx + 1).trim());
          if (value) return value;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export interface WsAuthFrame {
  token?: string;
  firebaseIdToken?: string;
  supabaseAccessToken?: string;
}

/** Parse a first-message auth frame (session and/or provider tokens). */
export function parseWsAuthFrame(raw: string): WsAuthFrame | null {
  // Provider JWTs are ~1KB each; the old 4096 cap / 512 token cap
  // silently dropped them.
  if (raw.length > 16384) return null;
  let msg: any;
  try {
    msg = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!msg || msg.type !== 'auth') return null;
  const pick = (v: unknown, max: number) => {
    const t = typeof v === 'string' ? v.trim() : '';
    return t && t.length <= max ? t : undefined;
  };
  const frame: WsAuthFrame = {
    token: pick(msg.token ?? msg.sessionToken, 2048),
    firebaseIdToken: pick(msg.firebaseIdToken, 4096),
    supabaseAccessToken: pick(msg.supabaseAccessToken, 4096),
  };
  return frame.token || frame.firebaseIdToken || frame.supabaseAccessToken ? frame : null;
}

/** Parse a first-message auth frame; returns the token or null if not a valid auth frame. */
export function parseWsAuthMessage(raw: string): string | null {
  return parseWsAuthFrame(raw)?.token ?? null;
}

/** Exact WS auth outcomes (reason slugs only) for /api/health. */
export const liveWsAuthDiagnostics = {
  handshakeAuthenticated: 0,
  frameSessionAuthenticated: 0,
  frameProviderAuthenticated: 0,
  rejectedNoFrame: 0,
  rejectedInvalid: 0,
  lastOutcome: null as string | null,
  lastAt: null as string | null,
};
function recordWsAuth(outcome: string): void {
  liveWsAuthDiagnostics.lastOutcome = outcome;
  liveWsAuthDiagnostics.lastAt = new Date().toISOString();
}

export interface LiveWsGateOptions {
  maxUpgradesPerIpPerMinute?: number;
  maxConcurrentPerIp?: number;
  maxConcurrentPerUser?: number;
}

/** In-memory per-IP rate + per-IP/per-user concurrency gate (single instance). */
export class LiveWsGate {
  private upgradeAttempts = new Map<string, number[]>();
  private concurrentByIp = new Map<string, number>();
  private concurrentByUser = new Map<string, number>();
  private readonly maxUpgradesPerIpPerMinute: number;
  private readonly maxConcurrentPerIp: number;
  private readonly maxConcurrentPerUser: number;

  constructor(opts: LiveWsGateOptions = {}) {
    this.maxUpgradesPerIpPerMinute = opts.maxUpgradesPerIpPerMinute ?? 20;
    this.maxConcurrentPerIp = opts.maxConcurrentPerIp ?? 3;
    this.maxConcurrentPerUser = opts.maxConcurrentPerUser ?? 2;
  }

  /** Record an upgrade attempt; false when rate or IP concurrency cap is hit. Caller must releaseIp on close if true. */
  tryAcquireIp(ip: string, now: number = Date.now()): boolean {
    const recent = (this.upgradeAttempts.get(ip) || []).filter((t) => now - t < 60_000);
    if (recent.length >= this.maxUpgradesPerIpPerMinute) {
      this.upgradeAttempts.set(ip, recent);
      return false;
    }
    if ((this.concurrentByIp.get(ip) || 0) >= this.maxConcurrentPerIp) {
      this.upgradeAttempts.set(ip, recent);
      return false;
    }
    recent.push(now);
    this.upgradeAttempts.set(ip, recent);
    this.concurrentByIp.set(ip, (this.concurrentByIp.get(ip) || 0) + 1);
    if (this.upgradeAttempts.size > 1000) {
      for (const [key, stamps] of this.upgradeAttempts.entries()) {
        if (stamps.every((t) => now - t >= 60_000)) this.upgradeAttempts.delete(key);
      }
    }
    return true;
  }

  releaseIp(ip: string): void {
    const next = (this.concurrentByIp.get(ip) || 0) - 1;
    if (next <= 0) this.concurrentByIp.delete(ip);
    else this.concurrentByIp.set(ip, next);
  }

  tryAcquireUser(userId: string): boolean {
    if ((this.concurrentByUser.get(userId) || 0) >= this.maxConcurrentPerUser) return false;
    this.concurrentByUser.set(userId, (this.concurrentByUser.get(userId) || 0) + 1);
    return true;
  }

  releaseUser(userId: string): void {
    const next = (this.concurrentByUser.get(userId) || 0) - 1;
    if (next <= 0) this.concurrentByUser.delete(userId);
    else this.concurrentByUser.set(userId, next);
  }
}

function rejectWsUpgrade(socket: Duplex, status: number, reason: string): void {
  try {
    socket.write(
      `HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Type: text/plain\r\nContent-Length: 0\r\n\r\n`
    );
  } catch {
    // Socket already gone.
  }
  socket.destroy();
}

interface LiveWsAuthContext {
  ip: string;
  /** Set when the handshake itself authenticated; null means first-message auth is required. */
  userId: string | null;
  /** Diagnostics: was a session cookie/token even presented? */
  handshakeCredential: 'cookie' | 'bearer' | 'none';
}

export function attachGeminiLiveWebSockets(httpServer: HttpServer, deps: LiveWsDeps = {}) {
  const liveVoiceWss = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD_BYTES });
  const liveTranslateWss = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD_BYTES });
  const gate = new LiveWsGate();
  const authenticateToken = deps.authenticateToken;

  httpServer.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    let pathname = '/';
    try {
      const parsedUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      pathname = parsedUrl.pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname !== '/ws/live-voice' && pathname !== '/ws/live-translate') {
      socket.destroy();
      return;
    }

    // Fail closed: without an auth verifier these paid proxies stay shut.
    if (!authenticateToken) {
      rejectWsUpgrade(socket, 503, 'Service Unavailable');
      return;
    }

    const trustProxyHops = deps.trustProxyHops ?? parseTrustProxyHops();
    const originAllowed = isAllowedWsOrigin({
      origin: request.headers.origin,
      host: request.headers.host,
      // Forwarded host/proto are client-spoofable without a trusted
      // proxy in front; only honour them when hops are configured.
      forwardedHost: trustProxyHops > 0
        ? (request.headers['x-forwarded-host'] as string | undefined)
        : undefined,
      forwardedProto: trustProxyHops > 0
        ? (request.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim()
        : undefined,
      allowedOrigins: deps.allowedOrigins,
      appUrl: deps.appUrl,
      isProduction: deps.isProduction ?? process.env.NODE_ENV === 'production',
    });
    if (!originAllowed) {
      rejectWsUpgrade(socket, 403, 'Forbidden');
      return;
    }

    // Only trusted hops of X-Forwarded-For count; the leftmost entry
    // is client-written and must never key the rate/concurrency gate.
    const ip = resolveTrustedClientIp({
      remoteAddress: (socket as any).remoteAddress,
      forwardedFor: request.headers['x-forwarded-for'],
      trustProxyHops,
    });
    if (!gate.tryAcquireIp(ip)) {
      rejectWsUpgrade(socket, 429, 'Too Many Requests');
      return;
    }

    const handshakeToken = extractWsHandshakeToken(request.headers);
    const handshakeAuth = handshakeToken ? authenticateToken(handshakeToken) : null;
    const cookieHeader = Array.isArray(request.headers.cookie)
      ? request.headers.cookie.join('; ') : request.headers.cookie || '';
    const context: LiveWsAuthContext = {
      ip,
      userId: handshakeAuth?.userId || null,
      handshakeCredential: /(?:^|;\s*)bandsprint_session=/.test(cookieHeader)
        ? 'cookie'
        : request.headers.authorization ? 'bearer' : 'none',
    };
    if (context.userId) {
      liveWsAuthDiagnostics.handshakeAuthenticated += 1;
      recordWsAuth('handshake-authenticated');
    }
    (request as any).__liveWsAuth = context;

    const wss = pathname === '/ws/live-voice' ? liveVoiceWss : liveTranslateWss;
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  const gateConnection = (
    clientWs: WebSocket,
    request: IncomingMessage,
    startSession: (ws: WebSocket, req: IncomingMessage) => void
  ) => {
    const context: LiveWsAuthContext = (request as any).__liveWsAuth
      || { ip: 'unknown', userId: null, handshakeCredential: 'none' };
    let userId: string | null = null;
    let released = false;
    let sessionTimer: NodeJS.Timeout | null = null;
    let heartbeatTimer: NodeJS.Timeout | null = null;
    let lastActivityAt = Date.now();
    let pongPending = false;

    const releaseAll = () => {
      if (released) return;
      released = true;
      if (sessionTimer) clearTimeout(sessionTimer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      gate.releaseIp(context.ip);
      if (userId) gate.releaseUser(userId);
    };
    clientWs.on('close', releaseAll);
    clientWs.on('pong', () => {
      pongPending = false;
      lastActivityAt = Date.now();
    });
    clientWs.on('message', () => {
      lastActivityAt = Date.now();
    });
    // Heartbeat + idle timeout: dead peers must not hold paid sessions.
    heartbeatTimer = setInterval(() => {
      if (clientWs.readyState !== clientWs.OPEN) return;
      if (pongPending || Date.now() - lastActivityAt > WS_IDLE_TIMEOUT_MS) {
        try { clientWs.terminate(); } catch {}
        return;
      }
      pongPending = true;
      try { clientWs.ping(); } catch {}
    }, WS_HEARTBEAT_MS);
    heartbeatTimer.unref?.();

    const begin = (authedUserId: string) => {
      const quota = consumeQuota('ai', { ip: context.ip, userId: authedUserId }, { units: 5 });
      if (!quota.allowed) {
        sendWsJson(clientWs, { type: 'error', code: 'quota', message: 'Daily AI limit reached. Please try again later.' });
        clientWs.close(4429, 'Quota exceeded');
        return;
      }
      if (!gate.tryAcquireUser(authedUserId)) {
        sendWsJson(clientWs, { type: 'error', code: 'quota', message: 'Too many live sessions. Close another live session and try again.' });
        clientWs.close(4429, 'Too many live sessions');
        return;
      }
      userId = authedUserId;
      sessionTimer = setTimeout(() => {
        if (clientWs.readyState === clientWs.OPEN) {
          sendWsJson(clientWs, { type: 'error', message: 'Live session time limit reached. Start a new session to continue.' });
          clientWs.close(1000, 'Live session time limit reached');
        }
      }, WS_MAX_SESSION_MS);
      sessionTimer.unref?.();
      startSession(clientWs, request);
    };

    if (context.userId) {
      begin(context.userId);
      return;
    }

    // First-message auth: no Gemini session, no audio forwarding, until a
    // valid session token arrives as the very first frame.
    const rejectAuth = (reason: string) => {
      liveWsAuthDiagnostics.rejectedInvalid += 1;
      recordWsAuth(`rejected:${reason}`);
      if (clientWs.readyState === clientWs.OPEN) {
        sendWsJson(clientWs, {
          type: 'error', code: 'auth', reason,
          message: `Authentication required (${reason}; handshake credential: ${context.handshakeCredential}). Sign in once, then tap Call again.`,
        });
        clientWs.close(WS_UNAUTHENTICATED_CLOSE_CODE, 'Authentication required');
      }
    };
    const authTimer = setTimeout(() => {
      clientWs.off('message', onFirstMessage);
      liveWsAuthDiagnostics.rejectedNoFrame += 1;
      rejectAuth('no-auth-frame');
    }, WS_AUTH_TIMEOUT_MS);
    authTimer.unref?.();

    const onFirstMessage = (raw: Buffer) => {
      clearTimeout(authTimer);
      clientWs.off('message', onFirstMessage);
      void (async () => {
        const frame = parseWsAuthFrame(raw.toString());
        if (!frame) { rejectAuth('invalid-auth-frame'); return; }
        const reasons: string[] = [];
        if (frame.token && authenticateToken) {
          const auth = authenticateToken(frame.token);
          if (auth) {
            liveWsAuthDiagnostics.frameSessionAuthenticated += 1;
            recordWsAuth('frame-session-authenticated');
            begin(auth.userId);
            return;
          }
          reasons.push('session-token-invalid');
        }
        if ((frame.firebaseIdToken || frame.supabaseAccessToken) && deps.authenticateProviderToken) {
          try {
            const auth = await deps.authenticateProviderToken({
              firebaseIdToken: frame.firebaseIdToken,
              supabaseAccessToken: frame.supabaseAccessToken,
            });
            if (auth && 'userId' in auth && auth.userId) {
              liveWsAuthDiagnostics.frameProviderAuthenticated += 1;
              recordWsAuth('frame-provider-authenticated');
              begin(auth.userId);
              return;
            }
            reasons.push(auth && 'error' in auth ? auth.error : 'provider-token-invalid');
          } catch {
            reasons.push('provider-verify-failed');
          }
        } else if (frame.firebaseIdToken || frame.supabaseAccessToken) {
          reasons.push('provider-auth-not-configured');
        }
        rejectAuth(reasons.join('+') || 'no-credential-in-frame');
      })();
    };
    clientWs.on('message', onFirstMessage);
  };

  const startLiveVoiceSession = (clientWs: WebSocket, request: IncomingMessage) => {
    const parsedUrl = new URL(request.url || '/ws/live-voice', `http://${request.headers.host || 'localhost'}`);
    const specParams = {
      voice: parsedUrl.searchParams.get('voice') || undefined,
      part: parsedUrl.searchParams.get('part') || undefined,
      thinking: parsedUrl.searchParams.get('thinking') || undefined,
      bilingualHint: parsedUrl.searchParams.get('bilingual') === '1',
      partner: parsedUrl.searchParams.get('partner') || undefined,
      mode: parsedUrl.searchParams.get('mode') || undefined,
      difficulty: parsedUrl.searchParams.get('difficulty') || undefined,
      lang: parsedUrl.searchParams.get('lang') || undefined,
      targetBand: Number(parsedUrl.searchParams.get('targetBand')) || undefined,
    };
    const partner = SPEAKING_PARTNERS.find((x) => x.id === specParams.partner) || null;

    let liveAi: GoogleGenAI;
    try {
      liveAi = ensureClients().liveAi;
    } catch (err: any) {
      recordAudioOutcome('liveVoice', false);
      sendWsJson(clientWs, { type: 'error', code: 'config', message: err?.message || 'GEMINI_API_KEY missing' });
      clientWs.close(1011, 'API key missing');
      return;
    }

    let closed = false;
    let established = false;
    // Reliability: success only when partner/Barnaby audio actually
    // reaches the client (first frame), error on connect failure.
    // A client who hangs up before any audio counts as neither.
    let liveAudioCounted = false;
    let chosenModel = '';
    let chosenVoice = '';

    // Model fallback chain: 'ready' is sent ONLY after setupComplete
    // (connect() resolves). The SDK onopen fires at socket open, before
    // setup — the old code sent ready there, so a 404 model looked
    // "live" while the partner never spoke.
    const connectWithFallback = async () => {
      const chain = liveModelFallbackChain(process.env.GEMINI_LIVE_MODEL);
      const deadline = Date.now() + 14_000;
      let lastErr: any = null;
      for (const model of chain) {
        if (closed) throw new Error('Client disconnected during connect.');
        if (Date.now() > deadline) break;
        const spec = buildLiveVoiceSessionConfig(specParams, model);
        const voice = spec.config.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName;
        try {
          const session = await Promise.race([
            liveAi.live.connect({
              model: spec.model,
              config: spec.config as any,
              callbacks: {
                onopen: () => { /* socket open only; ready waits for setupComplete */ },
                onmessage: (message: LiveServerMessage) => {
                  if (!established || chosenModel !== model) return;
                  const content = message.serverContent;
                  if (!content) return;
                  if (content.inputTranscription?.text) {
                    sendWsJson(clientWs, { type: 'inputTranscript', text: content.inputTranscription.text });
                  }
                  if (content.outputTranscription?.text) {
                    sendWsJson(clientWs, { type: 'outputTranscript', text: content.outputTranscription.text });
                  }
                  for (const part of content.modelTurn?.parts ?? []) {
                    if (part.inlineData?.data) {
                      if (!liveAudioCounted) {
                        liveAudioCounted = true;
                        recordAudioOutcome('liveVoice', true, 'gemini-live');
                      }
                      sendWsJson(clientWs, { type: 'audio', data: part.inlineData.data });
                    }
                  }
                  if (content.interrupted) sendWsJson(clientWs, { type: 'interrupted' });
                  if (content.turnComplete) sendWsJson(clientWs, { type: 'turnComplete' });
                  if (content.interactionStatus) {
                    sendWsJson(clientWs, {
                      type: 'interactionStatus',
                      status: content.interactionStatus === InteractionStatus.IN_PROGRESS ? 'in_progress' : 'idle',
                    });
                  }
                },
                onerror: (err: any) => {
                  // Pre-setup errors reject connect() and trigger the next
                  // model; only established-session errors reach the client.
                  if (!established || chosenModel !== model) return;
                  const parsed = parseUpstreamGeminiError(err);
                  sendWsJson(clientWs, { type: 'error', code: 'upstream', model, message: parsed.message });
                },
                onclose: () => {
                  if (!established || chosenModel !== model) return;
                  if (!closed && clientWs.readyState === clientWs.OPEN) {
                    clientWs.close(1000, 'Live session closed');
                  }
                },
              },
            }),
            new Promise<never>((_, rej) => {
              const t = setTimeout(() => rej(new Error(`Live model ${model} timed out during setup.`)), 6_000);
              t.unref?.();
            }),
          ]);
          chosenModel = model;
          chosenVoice = voice;
          established = true;
          console.info(`[LiveVoiceWS] session ready model=${model} voice=${voice} partner=${partner?.id || 'examiner'}`);
          sendWsJson(clientWs, {
            type: 'ready',
            model,
            voice,
            partner: partner?.id || null,
            configHash: partner ? partnerVoiceConfigHash(partner) : null,
          });
          return session;
        } catch (err: any) {
          lastErr = err;
          console.warn(`[LiveVoiceWS] model ${model} failed during setup: ${err?.message || err}`);
        }
      }
      const parsed = parseUpstreamGeminiError(lastErr);
      throw new Error(`Live voice unavailable — tried ${chain.join(', ')}. Last error: ${parsed.message}`);
    };

    const sessionPromise = connectWithFallback();
    sessionPromise.catch((err) => {
      if (!closed) recordAudioOutcome('liveVoice', false);
      if (!closed) {
        sendWsJson(clientWs, { type: 'error', code: 'upstream', message: err?.message || 'Gemini Live failed to connect.' });
        if (clientWs.readyState === clientWs.OPEN) clientWs.close(1011, 'Gemini Live failed to connect');
      }
    });

    const quota = new LiveFrameQuota();
    let pendingFrames = 0;
    let sessionReady = false;
    // Kickoff dedupe: the client's greeting watchdog retries the
    // kickoff if no audio arrives in ~6s, but a slow first reply is
    // still in flight — forwarding both made the partner greet/reply
    // twice. Only the first kickoff frame reaches the model.
    let kickoffForwarded = false;
    sessionPromise.then(() => { sessionReady = true; }).catch(() => {});

    clientWs.on('message', (raw) => {
      let msg: any;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg?.type === 'ping') {
        sendWsJson(clientWs, { type: 'pong' });
        return;
      }
      const isAudio = typeof msg?.audio === 'string';
      if (isAudio) {
        if (!isValidPcm16Base64Frame(msg.audio)) return;
        if (!quota.allowAudio(Math.floor(msg.audio.length * 0.75))) return;
      } else if (typeof msg?.text === 'string' && msg.text.trim().length > 0) {
        if (!quota.allowText()) {
          sendWsJson(clientWs, { type: 'error', code: 'quota', message: 'Too many text prompts. Pause briefly and try again.' });
          return;
        }
      } else {
        return;
      }
      if (msg?.kickoff === true) {
        if (kickoffForwarded) return;
        kickoffForwarded = true;
      }
      if (!sessionReady && pendingFrames >= WS_MAX_PENDING_FRAMES) return;
      pendingFrames += 1;
      sessionPromise
        .then((session) => {
          pendingFrames -= 1;
          if (closed) return;
          if (isAudio) {
            session.sendRealtimeInput({
              audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          } else {
            // Text turns (kickoff greeting, typed questions, language
            // switch) must go through sendClientContent with
            // turnComplete — realtime input is audio/video only and
            // native-audio models silently ignore text sent that way,
            // which is why the partner never greeted.
            session.sendClientContent({
              turns: msg.text.trim().slice(0, 4000),
              turnComplete: true,
            });
          }
        })
        .catch((err) => {
          pendingFrames -= 1;
          console.warn('[LiveVoiceWS] Failed to forward client message:', err?.message || err);
        });
    });

    clientWs.on('close', () => {
      closed = true;
      sessionPromise
        .then((session) => {
          try {
            session.close();
          } catch (closeErr: any) {
            console.warn('[LiveVoiceWS] Session close error:', closeErr?.message || closeErr);
          }
        })
        .catch((err) => {
          console.warn('[LiveVoiceWS] Session cleanup error:', err?.message || err);
        });
    });
  };

  const startLiveTranslateSession = (clientWs: WebSocket, request: IncomingMessage) => {
    const parsedUrl = new URL(request.url || '/ws/live-translate', `http://${request.headers.host || 'localhost'}`);
    const sessionSpec = buildLiveTranslateSessionConfig({
      targetLang: parsedUrl.searchParams.get('targetLang') || undefined,
      voice: parsedUrl.searchParams.get('voice') || undefined,
    });

    let liveAi: GoogleGenAI;
    try {
      liveAi = ensureClients().liveAi;
    } catch (err: any) {
      recordAudioOutcome('liveVoice', false);
      sendWsJson(clientWs, { type: 'error', message: err?.message || 'GEMINI_API_KEY missing' });
      clientWs.close(1011, 'API key missing');
      return;
    }

    let closed = false;
    let liveAudioCounted = false;
    const sessionPromise = liveAi.live.connect({
      model: sessionSpec.model,
      config: sessionSpec.config as any,
      callbacks: {
        onopen: () => {
          sendWsJson(clientWs, {
            type: 'ready',
            model: sessionSpec.model,
            targetLang: sessionSpec.targetLanguageCode,
            voiceMode: sessionSpec.voiceMode,
          });
        },
        onmessage: (message: LiveServerMessage) => {
          const content = message.serverContent;
          if (!content) return;

          if (content.inputTranscription?.text) {
            sendWsJson(clientWs, { type: 'inputTranscript', text: content.inputTranscription.text });
          }
          if (content.outputTranscription?.text) {
            sendWsJson(clientWs, { type: 'outputTranscript', text: content.outputTranscription.text });
          }
          for (const part of content.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              if (!liveAudioCounted) {
                liveAudioCounted = true;
                recordAudioOutcome('liveVoice', true, 'gemini-live');
              }
              sendWsJson(clientWs, { type: 'audio', data: part.inlineData.data });
            }
          }
          if (content.interrupted) {
            sendWsJson(clientWs, { type: 'interrupted' });
          }
          if (content.turnComplete) {
            sendWsJson(clientWs, { type: 'turnComplete' });
          }
        },
        onerror: (err: any) => {
          const parsed = parseUpstreamGeminiError(err);
          sendWsJson(clientWs, { type: 'error', message: parsed.message });
        },
        onclose: () => {
          if (!closed && clientWs.readyState === clientWs.OPEN) {
            clientWs.close(1000, 'Live translation closed');
          }
        },
      },
    });

    sessionPromise.catch((err) => {
      if (!closed) recordAudioOutcome('liveVoice', false);
      const parsed = parseUpstreamGeminiError(err);
      sendWsJson(clientWs, { type: 'error', message: parsed.message });
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.close(1011, 'Gemini Live Translation failed to connect');
      }
    });

    const quota = new LiveFrameQuota();
    let pendingFrames = 0;
    let sessionReady = false;
    sessionPromise.then(() => { sessionReady = true; }).catch(() => {});
    const connectTimer = setTimeout(() => {
      if (!sessionReady && !closed) {
        sendWsJson(clientWs, { type: 'error', message: 'Live translation timed out connecting. Try again.' });
        if (clientWs.readyState === clientWs.OPEN) clientWs.close(1011, 'Upstream connect timeout');
      }
    }, WS_UPSTREAM_CONNECT_TIMEOUT_MS);
    connectTimer.unref?.();
    sessionPromise.then(() => clearTimeout(connectTimer)).catch(() => clearTimeout(connectTimer));

    clientWs.on('message', (raw) => {
      let msg: any;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg?.type === 'ping') {
        sendWsJson(clientWs, { type: 'pong' });
        return;
      }
      // gemini-4-live-translate only supports 16kHz PCM audio input (no text/video/tools)
      if (!isValidPcm16Base64Frame(msg?.audio)) return;
      if (!quota.allowAudio(Math.floor(msg.audio.length * 0.75))) return;
      if (!sessionReady && pendingFrames >= WS_MAX_PENDING_FRAMES) return;
      pendingFrames += 1;
      sessionPromise
        .then((session) => {
          pendingFrames -= 1;
          if (closed) return;
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        })
        .catch((err) => {
          pendingFrames -= 1;
          console.warn('[LiveTranslateWS] Failed to forward audio frame:', err?.message || err);
        });
    });

    clientWs.on('close', () => {
      closed = true;
      sessionPromise
        .then((session) => {
          try {
            session.close();
          } catch (closeErr: any) {
            console.warn('[LiveTranslateWS] Session close error:', closeErr?.message || closeErr);
          }
        })
        .catch((err) => {
          console.warn('[LiveTranslateWS] Session cleanup error:', err?.message || err);
        });
    });
  };

  liveVoiceWss.on('connection', (clientWs, request) => {
    gateConnection(clientWs, request, startLiveVoiceSession);
  });

  liveTranslateWss.on('connection', (clientWs, request) => {
    gateConnection(clientWs, request, startLiveTranslateSession);
  });
}
