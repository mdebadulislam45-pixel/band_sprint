/**
 * Listening audio library pipeline (pure, shared client/server/script).
 *
 * Problem it solves: Cambridge-style scripts existed but audio was
 * synthesized turn-by-turn at play time, so first play was slow, voices
 * could drift, and offline/exam playback depended on live TTS.
 *
 * This module turns every full listening section script into a
 * deterministic segment plan: narrator instructions, speaker turns with
 * a distinct studio voice each, and calibrated pauses (reading time,
 * question-group breaks, answer-check). The server pre-generates and
 * loudness-masters one MP3 per section from this plan, caches it by
 * content hash, and serves the identical file to every device.
 */
import { assignDialogueVoices, getSpeakerProfile, parseDialogueTurns } from '../utils/multiSpeakerAudio';
import { estimateSectionFileSeconds } from '../utils/listeningCaptions';

export const LISTENING_AUDIO_VERSION = 'listening-audio-v4-natural-voice';
/** Studio mastering target applied by the server stitch (ffmpeg loudnorm). */
export const LISTENING_LOUDNESS = { integratedLufs: -16, truePeakDb: -1.5, loudnessRange: 11 } as const;

export type ListeningSegmentKind = 'instruction' | 'dialogue' | 'pause';
export interface ListeningSegment {
  index: number;
  kind: ListeningSegmentKind;
  speaker: string;
  speakerId: string;
  gender: 'male' | 'female';
  text: string;
  /** Silence after this segment, baked into the mastered MP3. */
  pauseAfterMs: number;
  deliveryProfile: 'examiner_instruction' | 'listening_dialogue' | 'formal_lecture';
}
export interface ListeningSectionPlan {
  setId: string;
  setTitle: string;
  section: 1 | 2 | 3 | 4;
  title: string;
  questionRange: string;
  speakers: Array<{ label: string; speakerId: string; gender: 'male' | 'female' }>;
  segments: ListeningSegment[];
  spokenChars: number;
  estimatedSeconds: number;
  /** FNV-1a content hash of plan inputs; server stores SHA-256 of audio. */
  planHash: string;
  audioUrl: string;
}
export interface ListeningAudioManifest {
  version: string;
  generatedAt: string;
  providerOrder: string[];
  loudness: typeof LISTENING_LOUDNESS;
  totals: { sets: number; sections: number; segments: number; speakers: number; estimatedMinutes: number };
  sections: Array<Omit<ListeningSectionPlan, 'segments'> & {
    segmentCount: number; status: 'pending-generation' | 'ready';
    /** True when the ready file is formant-degraded fallback audio:
     *  playable, but never counted/displayed as studio-ready. */
    degraded: boolean;
    quality: 'studio' | 'degraded-fallback' | 'pending';
  }>;
}

const QUESTION_RANGES: Record<number, string> = { 1: '1-10', 2: '11-20', 3: '21-30', 4: '31-40' };

export function fnv1aHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) { h ^= input.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

const INSTRUCTION_RE = /^(international english|section \d|part \d|first,? you|now listen|now look|listen carefully|that is the end|you now have|you will hear)/i;
const GROUP_BREAK_RE = /^(now look at questions|now listen carefully and answer questions (6|16|26|36))/i;

function cleanSpoken(text: string): string {
  return text.replace(/^["“]|["”]$/g, '').replace(/\s+/g, ' ').trim();
}

/** Segment one section script into instruction/dialogue/pause plan. */
export function planListeningSection(
  setId: string, setTitle: string, section: 1 | 2 | 3 | 4, title: string, script: string,
): ListeningSectionPlan {
  // Unlabelled instruction lines would be glued onto the previous speaker
  // by the dialogue parser; label them Narrator first.
  const labelled = (script || '').split(/\r?\n/).map((line) =>
    INSTRUCTION_RE.test(line.trim()) && !/^[A-Za-z][^:]{0,28}:/.test(line.trim())
      ? `Narrator: ${line.trim()}` : line).join('\n');
  const turns = parseDialogueTurns(labelled);
  const speakers = [...new Set(turns.map((t) => t.speaker))];
  const assignment = assignDialogueVoices(speakers, 'en-GB');
  const segments: ListeningSegment[] = [];
  const push = (s: Omit<ListeningSegment, 'index'>) => segments.push({ ...s, index: segments.length });

  // Exam-authentic opening: instruction, then reading pause before audio.
  push({ kind: 'instruction', speaker: 'Narrator', speakerId: 'speaker_17', gender: 'male',
    text: `Part ${section}. Questions ${QUESTION_RANGES[section]}. First, you have some time to look at the questions.`,
    pauseAfterMs: 20000, deliveryProfile: 'examiner_instruction' });

  let sawGroupBreak = false;
  for (const turn of turns) {
    const text = cleanSpoken(turn.text);
    if (!text) continue;
    const isInstruction = turn.isNarrator || INSTRUCTION_RE.test(text);
    if (isInstruction && GROUP_BREAK_RE.test(text) && !sawGroupBreak) {
      sawGroupBreak = true;
      push({ kind: 'instruction', speaker: 'Narrator', speakerId: 'speaker_17', gender: 'male',
        text: 'Now look at the next questions.', pauseAfterMs: 15000, deliveryProfile: 'examiner_instruction' });
      continue;
    }
    if (isInstruction && /that is the end/i.test(text)) continue; // outro added below
    if (isInstruction && segments.length <= 1) continue; // script's own intro duplicates ours
    const prof = getSpeakerProfile(turn.speaker, speakers);
    push({
      kind: isInstruction ? 'instruction' : 'dialogue',
      speaker: isInstruction ? 'Narrator' : turn.speaker,
      speakerId: isInstruction ? 'speaker_17' : (assignment[turn.speaker] || 'speaker_04'),
      gender: isInstruction ? 'male' : prof.gender,
      text,
      pauseAfterMs: isInstruction ? 900 : 380,
      deliveryProfile: isInstruction ? 'examiner_instruction' : section === 4 ? 'formal_lecture' : 'listening_dialogue',
    });
  }
  push({ kind: 'instruction', speaker: 'Narrator', speakerId: 'speaker_17', gender: 'male',
    text: section === 4
      ? 'That is the end of Part 4 and the end of the listening test. You now have two minutes to check your answers.'
      : `That is the end of Part ${section}. You now have half a minute to check your answers.`,
    pauseAfterMs: section === 4 ? 120000 : 30000, deliveryProfile: 'examiner_instruction' });

  const spokenChars = segments.reduce((n, s) => n + s.text.length, 0);
  const speakerList = [...new Map(segments.filter((s) => s.kind === 'dialogue')
    .map((s) => [s.speaker, { label: s.speaker, speakerId: s.speakerId, gender: s.gender }])).values()];
  const planHash = fnv1aHash(`${LISTENING_AUDIO_VERSION}|${setId}|${section}|` +
    segments.map((s) => `${s.speakerId}:${s.text}:${s.pauseAfterMs}`).join('|'));
  return {
    setId, setTitle, section, title, questionRange: QUESTION_RANGES[section],
    speakers: speakerList, segments, spokenChars,
    // One calibrated estimator (listeningCaptions): speech at the
    // observed studio pace plus the silence the stitcher actually
    // bakes in. The old words/2.2 + every plan pause (including the
    // trailing 30s/120s check pause the stitcher drops) missed the
    // real file by over a minute in both directions, so the
    // displayed total jumped when the real duration loaded.
    estimatedSeconds: estimateSectionFileSeconds(segments),
    planHash, audioUrl: `/api/listening-audio/${encodeURIComponent(setId)}/${section}.mp3?v=${planHash}`,
  };
}

/** Plans for every complete Cambridge-style set (5 sets x 4 sections). */
export interface ListeningSetLike { id: string; title?: string; listeningTitle?: string;
  listeningSections?: Record<number, { title: string; isAvailable: boolean; script?: string }> }
export function buildListeningAudioPlans(sets: ListeningSetLike[]): ListeningSectionPlan[] {
  const plans: ListeningSectionPlan[] = [];
  for (const set of sets) {
    for (const section of [1, 2, 3, 4] as const) {
      const detail = set.listeningSections?.[section] || { title: `Section ${section}`, isAvailable: false };
      if (!detail.isAvailable || !detail.script) continue;
      plans.push(planListeningSection(set.id, (set as any).title || set.listeningTitle || set.id,
        section, detail.title, detail.script));
    }
  }
  return plans;
}

export function buildListeningAudioManifest(
  plans: ListeningSectionPlan[], readyHashes = new Set<string>(),
  degradedHashes = new Set<string>(),
): ListeningAudioManifest {
  return {
    version: LISTENING_AUDIO_VERSION,
    generatedAt: new Date().toISOString(),
    providerOrder: ['gemini-2.5-flash-preview-tts (distinct voice per speaker)', 'gemini-2.5-pro-preview-tts', 'Edge neural locale voice (labelled fallback)'],
    loudness: LISTENING_LOUDNESS,
    totals: {
      sets: new Set(plans.map((p) => p.setId)).size,
      sections: plans.length,
      segments: plans.reduce((n, p) => n + p.segments.length, 0),
      speakers: plans.reduce((n, p) => n + p.speakers.length, 0),
      estimatedMinutes: Math.round(plans.reduce((n, p) => n + p.estimatedSeconds, 0) / 60),
    },
    sections: plans.map(({ segments, ...rest }) => {
      const ready = readyHashes.has(rest.planHash);
      const degraded = ready && degradedHashes.has(rest.planHash);
      return {
        ...rest, segmentCount: segments.length,
        status: ready ? 'ready' as const : 'pending-generation' as const,
        degraded,
        quality: !ready ? 'pending' as const
          : degraded ? 'degraded-fallback' as const : 'studio' as const,
      };
    }),
  };
}
