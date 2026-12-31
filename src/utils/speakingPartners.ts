/**
 * AI Speaking Partners — multiple actual partners, each with their own
 * personality, voice (studio speaker), accent, gender and teaching style.
 * Conversation is turn-taking with session memory, follow-ups, correction
 * after each answer (grammar / vocab / pronunciation tips, better sentence),
 * honest band-relevant feedback (never an invented band without audio),
 * tips + drills, adaptive difficulty, Part 1/2/3 + free talk.
 * Practice only — CD Exam Mock stays strict, no correction during exam.
 */
import { analyzeSpeakingTranscript } from './coachTrainers';
import {
  classifyPartnerUserTurn,
  comparePartnerDrillAttempt,
  parseRequestedModelBand,
  parseTipTopic,
  partnerDrillSentence,
  type PartnerTipTopic,
} from './partnerTurnIntent';

export type PartnerMode = 'free' | 'part1' | 'part2' | 'part3';
export type Difficulty = 'gentle' | 'standard' | 'challenge';

export interface SpeakingPartner {
  id: string;
  name: string;
  title: string;
  personality: string;
  teachingStyle: string;
  accent: string;
  gender: 'male' | 'female';
  /** Studio TTS speaker — distinct per partner. */
  speakerId: string;
  /** Gemini Live native-audio voice — distinct per partner, aligned with
   *  the speakerId's studio Gemini voice so call and Hear sound like the
   *  same person; none reuses Barnaby's Puck. Nasrin's voice is shared
   *  with studio persona Eleanor Vance (same speaker) — disclosed in
   *  her accent label, not counted as an extra distinct voice. */
  liveVoice: string;
  avatar: { emoji: string; bgClass: string; initials: string };
  catchphrase: string;
  greeting: string;
  correctionStyle: 'gentle' | 'direct' | 'strict' | 'encouraging';
  banglaSupport: boolean;
  bestFor: string;
}

export const SPEAKING_PARTNERS: SpeakingPartner[] = [
  {
    id: 'clara', name: 'Dr. Clara Sterling', title: 'Friendly British Coach',
    personality: 'Warm, patient, quietly funny. Celebrates small wins, never rushes you.',
    teachingStyle: 'Gentle corrections with a better sentence you can repeat aloud.',
    accent: 'British', gender: 'female', speakerId: 'speaker_05', liveVoice: 'Aoede',
    avatar: { emoji: '🦉', bgClass: 'bg-[#1F8A70]', initials: 'CS' },
    catchphrase: 'Lovely — let\'s polish that together.',
    greeting: 'Hello! I\'m Clara. No pressure here — we\'ll chat, and I\'ll gently polish your English as we go. What shall we talk about first?',
    correctionStyle: 'gentle', banglaSupport: false, bestFor: 'Building confidence, Part 1 fluency'
  },
  {
    id: 'arthur', name: 'Prof. Arthur Pendelton', title: 'Strict Examiner',
    personality: 'Formal, precise, examiner-like. Short questions, high standards, honest verdicts.',
    teachingStyle: 'Direct correction after each answer; flags band-limiting errors first.',
    accent: 'British', gender: 'male', speakerId: 'speaker_04', liveVoice: 'Charon',
    avatar: { emoji: '🎓', bgClass: 'bg-[#0E1F1E]', initials: 'AP' },
    catchphrase: 'Precision matters. Again, please.',
    greeting: 'Good day. I am Professor Pendelton. I will examine you as the real test does — then tell you exactly what limited your answer. Shall we begin?',
    correctionStyle: 'strict', banglaSupport: false, bestFor: 'Mock pressure, Part 3 depth'
  },
  {
    id: 'natasha', name: 'Natasha Reid', title: 'Australian Mate',
    personality: 'Relaxed, cheerful, lots of energy. Makes speaking feel like a café chat.',
    teachingStyle: 'Encouraging tips, natural collocations, keeps you talking longer.',
    accent: 'Australian', gender: 'female', speakerId: 'speaker_07', liveVoice: 'Callirrhoe',
    avatar: { emoji: '☀️', bgClass: 'bg-[#F4A62A]', initials: 'NR' },
    catchphrase: 'No worries — say it your way first!',
    greeting: 'Hey! Natasha here, from Sydney. Grab a coffee in your mind and just talk — I\'ll throw in handy phrases as we chat. How\'s your day going?',
    correctionStyle: 'encouraging', banglaSupport: false, bestFor: 'Fluency, natural phrases, Part 1'
  },
  {
    id: 'william', name: 'William Fraser', title: 'Australian Storyteller',
    personality: 'Easygoing storyteller who loves examples and personal anecdotes.',
    teachingStyle: 'Pushes Answer → Reason → Example with follow-up "why" questions.',
    accent: 'Australian', gender: 'male', speakerId: 'speaker_06', liveVoice: 'Fenrir',
    avatar: { emoji: '🌏', bgClass: 'bg-[#1F8A70]', initials: 'WF' },
    catchphrase: 'Good start — now give me the story behind it.',
    greeting: 'G\'day, I\'m William. I love a good story, so expect me to ask "why?" a lot. Tell me — what\'s something you enjoyed recently?',
    correctionStyle: 'encouraging', banglaSupport: false, bestFor: 'Part 2 long turns, examples'
  },
  {
    id: 'aria', name: 'Aria Bennett', title: 'American Tutor',
    personality: 'Upbeat, structured, goal-focused. Loves checklists and quick drills.',
    teachingStyle: 'Direct fixes + a 30-second drill after every correction.',
    accent: 'American', gender: 'female', speakerId: 'speaker_20', liveVoice: 'Pulcherrima',
    avatar: { emoji: '⭐', bgClass: 'bg-[#1F8A70]', initials: 'AB' },
    catchphrase: 'Great effort — here\'s your upgrade.',
    greeting: 'Hi, I\'m Aria! We\'ll set a tiny goal each round and smash it. Ready? Tell me about your hometown in three sentences.',
    correctionStyle: 'direct', banglaSupport: false, bestFor: 'Drills, vocabulary upgrades'
  },
  {
    id: 'christopher', name: 'Christopher Brooks', title: 'American Debate Partner',
    personality: 'Curious debater. Challenges your opinion politely, plays devil\'s advocate.',
    teachingStyle: 'Follow-up challenges that force complex sentences and linking words.',
    accent: 'American', gender: 'male', speakerId: 'speaker_09', liveVoice: 'Alnilam',
    avatar: { emoji: '💬', bgClass: 'bg-[#1F8A70]', initials: 'CB' },
    catchphrase: 'Interesting — but what about the other side?',
    greeting: 'Hey, Christopher here. I like big questions. Here\'s one: is technology making us closer or lonelier? Convince me.',
    correctionStyle: 'direct', banglaSupport: false, bestFor: 'Part 3 argument, complex sentences'
  },
  {
    id: 'emily', name: 'Dr. Emily Byrne', title: 'Irish Encourager',
    personality: 'Kind, musical, story-driven. Notices pronunciation kindly and precisely.',
    teachingStyle: 'Pronunciation tips + word-stress practice inside real conversation.',
    accent: 'Irish', gender: 'female', speakerId: 'speaker_16', liveVoice: 'Erinome',
    avatar: { emoji: '🍀', bgClass: 'bg-[#1F8A70]', initials: 'EB' },
    catchphrase: 'Beautiful try — hear how it sings now?',
    greeting: 'Hello there, I\'m Emily from Dublin. We\'ll chat and I\'ll help your words land clearly. What music or films do you love?',
    correctionStyle: 'gentle', banglaSupport: false, bestFor: 'Pronunciation, intonation'
  },
  {
    id: 'reginald', name: 'Grandpa Reginald Whitmore', title: 'Elder Professor',
    personality: 'Slow, wise, grandfatherly. Rich vocabulary, gentle humour, long pauses are fine.',
    teachingStyle: 'Teaches one elegant phrase per answer; models Band 8 phrasing slowly.',
    accent: 'British', gender: 'male', speakerId: 'speaker_23', liveVoice: 'Schedar',
    avatar: { emoji: '📚', bgClass: 'bg-[#566664]', initials: 'RW' },
    catchphrase: 'Ah, a fine thought. Let me lend you a finer phrase.',
    greeting: 'Come in, come in. I\'m Reginald. At my age we savour conversation. Tell me, what has life taught you lately?',
    correctionStyle: 'gentle', banglaSupport: false, bestFor: 'Band 8 phrases, calm pace'
  },
  {
    id: 'nasrin', name: 'Nasrin Rahman', title: 'Bangla-Supportive Mentor',
    personality: 'Warm Bangladeshi mentor. Explains tricky points in simple English, Bangla gloss when stuck.',
    teachingStyle: 'Corrects common Bangla-speaker errors (articles, tense, prepositions) with Bangla hints.',
    accent: 'British — shared with Eleanor Vance', gender: 'female', speakerId: 'speaker_18', liveVoice: 'Gacrux',
    avatar: { emoji: '🌸', bgClass: 'bg-[#B3261E]', initials: 'NR' },
    catchphrase: 'Parba tumi — you can do this, step by step.',
    greeting: 'Assalamu alaikum! I\'m Nasrin. Ami bujhi — speaking English feels hard at first. We\'ll go step by step, Bangla help when you need it. Kemon acho? Tell me about your day in English.',
    correctionStyle: 'encouraging', banglaSupport: true, bestFor: 'Bangla speakers, common-error fixes'
  }
];

export function getPartner(id: string): SpeakingPartner {
  return SPEAKING_PARTNERS.find((p) => p.id === id) || SPEAKING_PARTNERS[0];
}

// ---------------------------------------------------------------------------
// Question banks per mode (follow-ups generated from the answer itself)
// ---------------------------------------------------------------------------

export const PARTNER_QUESTIONS: Record<PartnerMode, string[]> = {
  free: [
    'What did you do yesterday that you enjoyed?',
    'Tell me about your hometown — what makes it special?',
    'What is a hobby you would love more time for?',
    'Describe a person who has influenced you.',
    'What are your plans for the next year?',
    'If you could travel anywhere tomorrow, where would you go?'
  ],
  part1: [
    'Do you work or are you a student?',
    'How often do you use the internet, and for what?',
    'Do you prefer mornings or evenings? Why?',
    'What kind of music do you listen to?',
    'How do you usually spend your weekends?',
    'Do you like cooking? What can you make?'
  ],
  part2: [
    'Describe a memorable journey you have taken. You should say where you went, who you were with, what you did, and explain why it was memorable.',
    'Describe a skill you learned as a child. You should say what it was, who taught you, how you practised, and explain how it helps you now.',
    'Describe a place in Bangladesh you recommend. You should say where it is, what visitors can do there, when to go, and explain why you recommend it.',
    'Describe a time you helped someone. You should say who it was, what happened, what you did, and explain how you felt.'
  ],
  part3: [
    'How has technology changed the way people communicate in your country?',
    'Should public transport be free? Why or why not?',
    'What are the advantages and disadvantages of working from home?',
    'How can governments encourage people to live healthier lives?',
    'Do you think children today have too much screen time?',
    'What skills will be most important for jobs in the future?'
  ]
};

export interface PartnerTurn {
  role: 'partner' | 'user';
  text: string;
  correction?: PartnerCorrection;
}

export interface PartnerCorrection {
  /** The learner's exact words, wrong grammar included. The fix and
   *  better sentence are separate fields — the original is never
   *  silently replaced by its corrected version. */
  originalAnswer: string;
  praise: string;
  fixes: Array<{ issue: string; better: string; why: string }>;
  vocabUpgrade: string | null;
  pronunciationTip: string | null;
  /** Labelled Band-target model in the learner's own first-person voice. */
  betterSentence: string | null;
  /** The same model without its label, for exact drill comparison. */
  modelAnswer: string | null;
  /** Band level the model was calibrated to (7, 7.5, 8 or above). */
  modelBand: number;
  /** One repeatable key sentence — never the whole model at once. */
  drillSentence: string | null;
  drill: string;
  bandNote: string;
}

export interface PartnerSession {
  partnerId: string;
  mode: PartnerMode;
  difficulty: Difficulty;
  /** Learner's saved/requested target; models calibrate to it. */
  targetBand: number;
  turns: PartnerTurn[];
  questionIdx: number;
  topicsMentioned: string[];
  errorCounts: Record<string, number>;
  /** Exact key sentence awaiting a drill repeat, if any. */
  pendingDrill?: { sentence: string; repairSentence?: string; attempts: number; originalAnswer: string } | null;
}

/**
 * Model calibration: every model is at least Band 7 quality, then it
 * follows the learner's need — Band 7 target gets a clear Band 7
 * model, 7.5 a 7.5 bridge model, 8+ a Band 8-or-above model. This is
 * a practice target, never a claimed score for the learner.
 */
export function normalizePartnerModelBand(targetBand?: number | null): number {
  if (typeof targetBand !== 'number' || !Number.isFinite(targetBand)) return 7.5;
  const rounded = Math.round(Math.min(9, Math.max(4, targetBand)) * 2) / 2;
  return Math.max(7, rounded);
}

/**
 * One opening turn, one question. The greeting already ends with its
 * own question ("What shall we talk about first?"); appending the
 * mode's first bank question as a second partner turn duplicated the
 * opening — two questions before the learner could answer either
 * (audit 6.6). Keep the greeting's introduction (sentences before
 * its closing question/instruction) and ask the mode question once.
 */
export function partnerOpeningText(partner: SpeakingPartner, mode: PartnerMode): string {
  const sentences = partner.greeting.match(/[^.!?]+[.!?]+/g)?.map((x) => x.trim()) || [partner.greeting];
  const intro: string[] = [];
  for (const sentence of sentences) {
    const unquoted = sentence.replace(/"[^"]*"/g, '');
    if (intro.length && (/\?/.test(unquoted) || /^(tell me|convince me|ready)\b/i.test(sentence))) break;
    intro.push(sentence);
  }
  return `${intro.join(' ')} ${PARTNER_QUESTIONS[mode][0]}`;
}

export function startSession(
  partnerId: string,
  mode: PartnerMode,
  difficulty: Difficulty = 'standard',
  targetBand?: number | null
): PartnerSession {
  const partner = getPartner(partnerId);
  return {
    partnerId, mode, difficulty,
    targetBand: normalizePartnerModelBand(targetBand),
    turns: [{ role: 'partner', text: partnerOpeningText(partner, mode) }],
    questionIdx: 0, topicsMentioned: [], errorCounts: {}, pendingDrill: null
  };
}

// ---------------------------------------------------------------------------
// Correction engine — deterministic rule pipeline (this is the fallback and,
// today, the only correction path: there is no AI prompt behind the partner
// card, so these rules ARE the product). Every rule rewrites the learner's
// own sentence in place, so the "better sentence" is their sentence with ALL
// detected errors fixed — never a placeholder, never slash alternatives,
// never only the first error fixed. Rules only fire on patterns actually
// present, and ambiguous forms (read/put/cut, "she is like her mother",
// scheduled-present "Tomorrow I go…") are deliberately left alone.
// ---------------------------------------------------------------------------

interface FixHit { issue: string; better: string; why: string }

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const altOf = (words: string[]) => [...new Set(words)].sort((a, b) => b.length - a.length).map(escRe).join('|');

/** Replace + record a fix. Replacer gets (match, ...groups, offset, fullText). */
function sub(
  text: string, re: RegExp,
  issue: string | ((m: string, out: string) => string), why: string,
  replacer: (m: string, ...rest: any[]) => string, hits: FixHit[],
  betterOf?: (m: string, out: string) => string
): string {
  return text.replace(re, (...args: any[]) => {
    const m = args[0] as string;
    const groups = args.slice(1, -2);
    const offset = args[args.length - 2] as number;
    const full = args[args.length - 1] as string;
    let out = replacer(m, ...groups, offset, full);
    if (out === m) return m;
    if (/^[A-Z]/.test(m) && /^[a-z]/.test(out)) out = out[0].toUpperCase() + out.slice(1);
    hits.push({
      issue: typeof issue === 'function' ? issue(m, out) : issue,
      better: (betterOf ? betterOf(m, out) : out).replace(/\s+/g, ' ').trim().replace(/^[.!?]+\s*/, '') || '(remove it)',
      why
    });
    return out;
  });
}

const sentenceAround = (text: string, offset: number): string => {
  const start = Math.max(text.lastIndexOf('.', offset), text.lastIndexOf('!', offset), text.lastIndexOf('?', offset)) + 1;
  const ends = ['.', '!', '?'].map((c) => text.indexOf(c, offset)).filter((i) => i >= 0);
  return text.slice(start, ends.length ? Math.min(...ends) : text.length);
};

// --- Verb lexicon -----------------------------------------------------------
interface VerbForms { base: string; past: string; pp: string; third: string; ing: string }

const IRREGULAR_VERBS: Record<string, [string, string]> = {
  arise: ['arose', 'arisen'], bear: ['bore', 'borne'], beat: ['beat', 'beaten'],
  become: ['became', 'become'], begin: ['began', 'begun'], bite: ['bit', 'bitten'],
  blow: ['blew', 'blown'], break: ['broke', 'broken'], bring: ['brought', 'brought'],
  build: ['built', 'built'], buy: ['bought', 'bought'], catch: ['caught', 'caught'],
  choose: ['chose', 'chosen'], come: ['came', 'come'], cost: ['cost', 'cost'],
  cut: ['cut', 'cut'], deal: ['dealt', 'dealt'], dig: ['dug', 'dug'],
  do: ['did', 'done'], draw: ['drew', 'drawn'], drink: ['drank', 'drunk'],
  drive: ['drove', 'driven'], eat: ['ate', 'eaten'], fall: ['fell', 'fallen'],
  feed: ['fed', 'fed'], feel: ['felt', 'felt'], fight: ['fought', 'fought'],
  find: ['found', 'found'], fly: ['flew', 'flown'], forget: ['forgot', 'forgotten'],
  forgive: ['forgave', 'forgiven'], freeze: ['froze', 'frozen'], get: ['got', 'got'],
  give: ['gave', 'given'], go: ['went', 'gone'], grow: ['grew', 'grown'],
  hang: ['hung', 'hung'], have: ['had', 'had'], hear: ['heard', 'heard'],
  hide: ['hid', 'hidden'], hit: ['hit', 'hit'], hold: ['held', 'held'],
  hurt: ['hurt', 'hurt'], keep: ['kept', 'kept'], know: ['knew', 'known'],
  lead: ['led', 'led'], learn: ['learnt', 'learnt'], leave: ['left', 'left'],
  lend: ['lent', 'lent'], let: ['let', 'let'], lie: ['lay', 'lain'],
  light: ['lit', 'lit'], lose: ['lost', 'lost'], make: ['made', 'made'],
  mean: ['meant', 'meant'], meet: ['met', 'met'], overcome: ['overcame', 'overcome'],
  pay: ['paid', 'paid'], put: ['put', 'put'], read: ['read', 'read'],
  ride: ['rode', 'ridden'], ring: ['rang', 'rung'], rise: ['rose', 'risen'],
  run: ['ran', 'run'], say: ['said', 'said'], see: ['saw', 'seen'],
  seek: ['sought', 'sought'], sell: ['sold', 'sold'], send: ['sent', 'sent'],
  set: ['set', 'set'], shake: ['shook', 'shaken'], shine: ['shone', 'shone'],
  shoot: ['shot', 'shot'], show: ['showed', 'shown'], shut: ['shut', 'shut'],
  sing: ['sang', 'sung'], sink: ['sank', 'sunk'], sit: ['sat', 'sat'],
  sleep: ['slept', 'slept'], slide: ['slid', 'slid'], speak: ['spoke', 'spoken'],
  spend: ['spent', 'spent'], stand: ['stood', 'stood'], steal: ['stole', 'stolen'],
  stick: ['stuck', 'stuck'], strike: ['struck', 'struck'], swear: ['swore', 'sworn'],
  sweep: ['swept', 'swept'], swim: ['swam', 'swum'], take: ['took', 'taken'],
  teach: ['taught', 'taught'], tear: ['tore', 'torn'], tell: ['told', 'told'],
  think: ['thought', 'thought'], throw: ['threw', 'thrown'],
  understand: ['understood', 'understood'], wake: ['woke', 'woken'],
  wear: ['wore', 'worn'], weep: ['wept', 'wept'], win: ['won', 'won'],
  wind: ['wound', 'wound'], write: ['wrote', 'written']
};

const REGULAR_VERBS = (
  'achieve affect allow appear apply argue avoid believe belong call cause celebrate change ' +
  'collect communicate compare complete concentrate connect consist contain continue control cook ' +
  'count cover create dance decide deliver depend describe design destroy develop die discover ' +
  'discuss divide earn edit employ enable encourage enjoy enter exist expect experience explain ' +
  'express fail fear fill film fish fix focus follow force form garden gather graduate greet ' +
  'guess guide handle hate help hope hunt identify imagine improve include increase indicate ' +
  'influence introduce invite involve join jump kick knock laugh launch like limit link list ' +
  'listen live lock look love manage marry match measure mention miss mix move need notice ' +
  'offer operate order organise organize own pack paint park participate pass perform phone ' +
  'pick plan play please point pollute possess post pour practise practice prefer prepare ' +
  'present prevent print produce promise pronounce protect provide publish pull push qualify ' +
  'question rain raise reach realise realize receive recognise recognize recommend record ' +
  'recycle reduce reflect refuse relax release rely remain remember remind remove repair ' +
  'repeat replace reply report represent require research respect respond rest retire return ' +
  'review risk roll ruin rush satisfy save scare search seem select separate serve settle ' +
  'share shop shout sign smile smoke solve sort sound start stay stop store study submit ' +
  'succeed suffer suggest suit supply support suppose surprise survive switch talk taste ' +
  'thank tie touch tour trade train translate travel treat try turn type use visit volunteer ' +
  'vote wait walk want warn wash waste watch wave wish wonder work worry wrap agree answer ' +
  'arrive ask attend close exercise finish happen help join listen look open prepare rain ' +
  'snow start stay try use wait walk watch'
).split(/\s+/);

const DOUBLING = new Set(['stop', 'plan', 'shop', 'drop', 'grab', 'hug', 'jog', 'nod', 'rob', 'slip', 'step', 'trip', 'wrap', 'begin', 'forget', 'prefer', 'occur', 'admit', 'permit', 'regret', 'control', 'travel', 'cancel', 'label', 'model', 'fuel', 'enrol', 'chat', 'clap', 'drag', 'fit', 'grin', 'knit', 'mop', 'pat', 'pin', 'rub', 'scan', 'skip', 'slam', 'sob', 'spin', 'stir', 'tap', 'trap', 'trim']);
const isCvc = (w: string) => /^[^aeiou]*[aeiou][^aeiouwxy]$/.test(w) && (w.match(/[aeiou]/g) || []).length === 1;

function thirdForm(base: string): string {
  if (base === 'have') return 'has';
  if (/(s|x|z|ch|sh|o)$/.test(base)) return base + 'es';
  if (/[^aeiou]y$/.test(base)) return base.slice(0, -1) + 'ies';
  return base + 's';
}
function ingForm(base: string): string {
  if (/ie$/.test(base)) return base.slice(0, -2) + 'ying';
  if (/(ee|ye|oe)$/.test(base)) return base + 'ing';
  if (/e$/.test(base) && base.length > 2) return base.slice(0, -1) + 'ing';
  if (DOUBLING.has(base) || isCvc(base)) return base + base.slice(-1) + 'ing';
  return base + 'ing';
}
function pastRegular(base: string): string {
  if (/e$/.test(base)) return base + 'd';
  if (/[^aeiou]y$/.test(base)) return base.slice(0, -1) + 'ied';
  if (DOUBLING.has(base) || isCvc(base)) return base + base.slice(-1) + 'ed';
  return base + 'ed';
}

const VERBS = new Map<string, VerbForms>();
for (const base of [...Object.keys(IRREGULAR_VERBS), ...REGULAR_VERBS]) {
  if (VERBS.has(base)) continue;
  const [past, pp] = IRREGULAR_VERBS[base] || [pastRegular(base), pastRegular(base)];
  VERBS.set(base, { base, past, pp, third: thirdForm(base), ing: ingForm(base) });
}
/** form -> verb + every kind that form can be (played = past AND pp;
 * read = base/past/pp, so it is never treated as a tense error). */
const FORM_INFO = new Map<string, { verb: VerbForms; kinds: Set<string>; verbs: Set<string> }>();
for (const verb of VERBS.values()) {
  (['base', 'past', 'pp', 'third', 'ing'] as const).forEach((kind) => {
    const form = verb[kind];
    const info = FORM_INFO.get(form) || { verb, kinds: new Set<string>(), verbs: new Set<string>() };
    info.kinds.add(kind); info.verbs.add(verb.base);
    FORM_INFO.set(form, info);
  });
}
const verbOf = (form: string) => {
  const info = FORM_INFO.get(form.toLowerCase());
  return info && info.verbs.size === 1 ? info.verb : undefined;
};
const kindsOf = (form: string) => FORM_INFO.get(form.toLowerCase())?.kinds || new Set<string>();
const formsWhere = (pred: (kinds: Set<string>) => boolean) =>
  altOf([...FORM_INFO.entries()].filter(([f, i]) => i.verbs.size === 1 && pred(i.kinds)).map(([f]) => f));

const BASE_ALT = altOf([...VERBS.keys()]);
// goes / plays / studies — only ever a 3rd-person present form
const THIRD_ALT = formsWhere((k) => k.size === 1 && k.has('third'));
// went / came / ate — past simple that is NOT also a participle ("was eaten" is a correct passive)
const PAST_ONLY_ALT = formsWhere((k) => k.has('past') && !k.has('pp') && !k.has('base'));
// went / played / eaten — past or participle, never a base form
const PAST_OR_PP_ALT = formsWhere((k) => (k.has('past') || k.has('pp')) && !k.has('base') && !k.has('third') && !k.has('ing'));
// gone / played / eaten — participle readings (for have/has + … + yesterday)
const PP_ALT = formsWhere((k) => k.has('pp') && !k.has('base'));
const ING_ALT = formsWhere((k) => k.size === 1 && k.has('ing'));
const STATIVE = new Set(['know', 'understand', 'agree', 'believe', 'remember', 'forget', 'want', 'need', 'prefer', 'belong', 'contain', 'consist', 'seem', 'mean', 'own', 'possess', 'wish', 'hope', 'love', 'hate']);

// --- Nouns ------------------------------------------------------------------
const IRREGULAR_PLURALS: Record<string, string> = {
  person: 'people', child: 'children', man: 'men', woman: 'women', foot: 'feet',
  tooth: 'teeth', mouse: 'mice', goose: 'geese', life: 'lives', wife: 'wives',
  knife: 'knives', leaf: 'leaves', thief: 'thieves', potato: 'potatoes',
  tomato: 'tomatoes', mango: 'mangoes', hero: 'heroes', echo: 'echoes', analysis: 'analyses',
  crisis: 'crises', phenomenon: 'phenomena', criterion: 'criteria'
};
const COUNTABLE_NOUNS = (
  'book student friend day year teacher school city country problem reason thing idea question ' +
  'answer word sentence mistake hour minute week month place house room car bus job subject exam ' +
  'class box watch dish story family activity opportunity photo video song movie film game player ' +
  'member visitor tourist village river tree flower animal dog cat bird brother sister cousin ' +
  'parent mother father uncle aunt neighbour neighbor shop market restaurant hospital office ' +
  'university college library park road bridge building computer phone laptop bag pen pencil ' +
  'chair table door window key ticket dollar way point example advantage disadvantage benefit ' +
  'skill habit hobby person child man woman foot tooth mouse goose life wife knife leaf potato ' +
  'tomato hero echo name language subject lesson course programme program result level band score ' +
  'part section paragraph essay letter email message call meeting holiday trip journey flight ' +
  'train boat bicycle motorbike road street area region district town capital season festival ' +
  'subject chapter page line paragraph topic title picture image sound voice accent mistake error ' +
  'rule pattern structure tense verb noun adjective adverb pronoun article preposition ' +
  'apple banana mango orange egg vegetable onion carrot chicken goat cow horse duck field pond ' +
  'lake island beach mountain hill forest garden seed crop basket bottle cup glass plate spoon fork'
).split(/\s+/);
const COUNTABLE = new Set(COUNTABLE_NOUNS);
function pluralOf(noun: string): string {
  const n = noun.toLowerCase();
  if (IRREGULAR_PLURALS[n]) return IRREGULAR_PLURALS[n];
  if (/(s|x|z|ch|sh)$/.test(n)) return n + 'es';
  if (/[^aeiou]y$/.test(n)) return n.slice(0, -1) + 'ies';
  if (/fe$/.test(n)) return n.slice(0, -2) + 'ves';
  return n + 's';
}
function singularOf(noun: string): string {
  const n = noun.toLowerCase();
  for (const [sing, plur] of Object.entries(IRREGULAR_PLURALS)) if (plur === n) return sing;
  if (/ies$/.test(n) && n.length > 3) return n.slice(0, -3) + 'y';
  if (/(ses|xes|zes|ches|shes)$/.test(n)) return n.slice(0, -2);
  if (/ves$/.test(n)) return n.slice(0, -3) + 'fe';
  if (/oes$/.test(n)) return n.slice(0, -2);
  if (/s$/.test(n) && !/(ss|us|is)$/.test(n)) return n.slice(0, -1);
  return n;
}
const PLURAL_NOUN_ALT = altOf(COUNTABLE_NOUNS.map(pluralOf));
const SINGULAR_NOUN_ALT = altOf(COUNTABLE_NOUNS);
const isPluralNoun = (w: string) => COUNTABLE_NOUNS.some((n) => pluralOf(n) === w.toLowerCase());

const UNCOUNTABLE = new Set(['information', 'advice', 'furniture', 'equipment', 'homework', 'luggage', 'baggage', 'jewellery', 'jewelry', 'machinery', 'traffic', 'money', 'water', 'rice', 'knowledge', 'evidence', 'research', 'progress', 'work', 'music', 'education', 'pollution', 'weather', 'hair', 'bread', 'software', 'feedback', 'vocabulary', 'grammar', 'pronunciation', 'fluency', 'transport', 'accommodation', 'scenery', 'poetry', 'cash', 'time']);
const ROLES = (
  'student teacher doctor engineer driver nurse farmer worker writer singer player officer manager ' +
  'businessman businesswoman shopkeeper cook chef waiter waitress policeman policewoman lawyer ' +
  'judge professor lecturer scientist artist actor actress designer developer programmer journalist ' +
  'photographer translator librarian secretary assistant guard cleaner tailor barber mechanic ' +
  'electrician plumber carpenter painter musician dancer athlete coach referee captain leader ' +
  'member visitor tourist passenger customer patient client guest neighbour neighbor friend partner ' +
  'husband wife brother sister mother father son daughter uncle aunt cousin grandfather grandmother ' +
  'boy girl man woman child person baby adult teenager volunteer candidate examiner'
).split(/\s+/);
const ROLE_ALT = altOf(ROLES);

/** a vs an by sound, not spelling: an hour / an honest man, a university / a one-way street. */
function articleFor(nextWord: string): 'a' | 'an' {
  if (/^[A-Z]{2,}$/.test(nextWord)) return /^[AEFHILMNORSX]/.test(nextWord) ? 'an' : 'a';
  const w = nextWord.toLowerCase();
  if (/^(hour|honest|honour|honor|heir)/.test(w)) return 'an';
  if (/^(uni|use|user|usual|euro|one|once|ufo)/.test(w)) return 'a';
  return /^[aeiou]/.test(w) ? 'an' : 'a';
}

const PAST_MARKER = /\b(yesterday|last (night|week|month|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday|summer|winter|eid|ramadan)|(\d+|one|two|three|four|five|six|seven|eight|nine|ten) (days?|weeks?|months?|years?) ago)\b/i;
const FUTURE_MARKER = /\b(tomorrow|next (week|month|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday|summer|winter|eid|ramadan)|in the future)\b/i;
const HABITUAL = /\b(every (day|morning|evening|night|week)|always|usually|often|generally|regularly|normally|daily|on (mondays|tuesdays|wednesdays|thursdays|fridays|saturdays|sundays))\b/i;

/** Tense-marker conversion inside one sentence: "I go to school yesterday" → went. */
function tenseByMarker(sentence: string, hits: FixHit[]): string {
  const past = PAST_MARKER.test(sentence);
  const future = FUTURE_MARKER.test(sentence);
  if (past === future) return sentence; // neither, or a deliberate contrast
  // The time marker governs its whole narrative: the main clause AND its
  // subordinate/coordinate clauses backshift together ("Yesterday I go to
  // the park because the weather is nice" → went … was). Only an explicit
  // present/habitual contrast keeps present tense ("…but today I am…",
  // "…because I go there every day"), and an earlier independent present
  // clause ("I am a student and yesterday I go…") is left alone. A leading
  // subordinate clause belongs to the past event, so it backshifts too
  // ("Although the weather is nice, I stay home yesterday" → was … stayed).
  const marker = sentence.match(past ? PAST_MARKER : FUTURE_MARKER);
  const markerAt = marker?.index ?? 0;
  let start = 0;
  for (const b of sentence.matchAll(/[,;]\s+|\s+(?:and|but|because|although|so|when|while|that)\s+/gi)) {
    if ((b.index ?? 0) + b[0].length <= markerAt) start = (b.index ?? 0) + b[0].length;
  }
  if (/^\s*(although|because|when|while|as|since|after|before)\b/i.test(sentence) &&
      !/\b(today|now|nowadays|usually|always|every day)\b/i.test(sentence.slice(0, markerAt))) {
    start = 0;
  }
  let cut = sentence.length;
  const presentContrast = sentence.slice(markerAt)
    .match(/\b(today|nowadays|these days|at present|currently|usually|generally|normally|always|every day|right now|but now|and now)\b/i);
  if (presentContrast && presentContrast.index !== undefined && presentContrast.index > 0) {
    // Cut at the clause boundary before the present marker so its verb
    // ("because I go there every day") is not backshifted either.
    const contrastAt = markerAt + presentContrast.index;
    cut = contrastAt;
    for (const b of sentence.slice(markerAt, contrastAt)
      .matchAll(/[,;]\s+|\s+(?:and|but|because|although|so|where|which|who|when|while)\s+/gi)) {
      cut = markerAt + (b.index ?? 0);
    }
  }
  // A wh-question's verb is handled by the question rule ("Where you go yesterday?"
  // -> "Where did you go yesterday?"), not converted here.
  const whQuestion = /^(where|what|why|when|how|who|which) (I|you|he|she|it|we|they) /i.test(sentence.trim());
  let head = sentence.slice(start, cut);
  const tail = sentence.slice(cut);
  const prefix = sentence.slice(0, start);
  const issue = past ? 'Past time, present verb' : 'Future time, past verb';
  const why = past
    ? 'A past time marker (yesterday / last week / … ago) needs the past tense.'
    : 'A future time marker (tomorrow / next week) cannot take a past verb — use "will".';

  if (past) {
    // I have gone / have went yesterday → I went yesterday (finished time ≠ present perfect)
    head = sub(head, new RegExp(`\\b(I|you|we|they|he|she|it) (have|has) (${PP_ALT}|${PAST_ONLY_ALT})\\b`, 'gi'), issue,
      'Finished past time (yesterday) takes the past simple, not "have/has + participle".',
      (_m, subj, _aux, verb) => `${subj} ${verbOf(verb)?.past || verb}`, hits);
    // I will go yesterday → I went yesterday
    head = sub(head, new RegExp(`\\bwill (${BASE_ALT})\\b`, 'gi'), issue, why,
      (_m, verb) => verbOf(verb)?.past || verb, hits);
    // I can go yesterday → I could go yesterday
    head = sub(head, new RegExp(`\\bcan (${BASE_ALT})\\b`, 'gi'), issue, why,
      (_m, verb) => `could ${verb.toLowerCase()}`, hits);
    // I don't go yesterday → I didn't go yesterday
    head = sub(head, new RegExp(`\\b(don't|doesn't) (${BASE_ALT})\\b`, 'gi'), issue, why,
      (_m, _aux, verb) => `didn't ${verb.toLowerCase()}`, hits);
    // I am / he is / they are … yesterday → was / were
    head = sub(head, /\b(I|he|she|it) (am|is)\b/gi, issue, why, (_m, subj) => `${subj} was`, hits);
    head = sub(head, /\b(you|we|they) are\b/gi, issue, why, (_m, subj) => `${subj} were`, hits);
    head = sub(head, /\bthere (is|are)\b/gi, issue, why,
      (_m, be) => `there ${be.toLowerCase() === 'is' ? 'was' : 'were'}`, hits);
    // Noun-subject be: "the weather is nice" → was, "my friends are happy"
    // → were, "people is kind" → were (agreement fixed in the same step).
    // The subject phrase is determiner + up to three words ("the weather in
    // Dhaka is…"); plurality comes from the determiner / head noun.
    head = sub(head, /\b((?:the|a|an|my|his|her|their|our|your|this|that|these|those)(?: [a-z][a-z'-]*){1,3}?) (is|are)\b/gi,
      issue, why,
      (m, subject) => {
        const words = subject.toLowerCase().split(/\s+/);
        const headNoun = words[words.length - 1];
        if (['who', 'which', 'that'].includes(headNoun)) return `${subject} was`;
        const plural = /^(these|those)$/.test(words[0]) || isPluralNoun(headNoun) ||
          ['people', 'children', 'men', 'women'].includes(headNoun) ||
          (/s$/.test(headNoun) && !/(ss|us|is)$/.test(headNoun) && !UNCOUNTABLE.has(headNoun));
        return `${subject} ${plural ? 'were' : 'was'}`;
      }, hits);
    // Bare noun subjects: "weather is nice", "students are happy",
    // "everyone is ready" (no determiner).
    head = sub(head, new RegExp(`\\b(weather|food|people|everyone|everybody|someone|somebody|${PLURAL_NOUN_ALT}) (is|are)\\b`, 'gi'),
      issue, why,
      (_m, subject) => {
        const s = subject.toLowerCase();
        const plural = s === 'people' || isPluralNoun(s);
        return `${subject} ${plural ? 'were' : 'was'}`;
      }, hits);
    // subject + present verb → past (also fixes agreement in the same step: he go → he went)
    if (!whQuestion) head = sub(head, new RegExp(`\\b(I|you|we|they|he|she|it) (${BASE_ALT}|${THIRD_ALT})\\b`, 'gi'), issue, why,
      (m, subj, verb) => {
        const v = verbOf(verb);
        if (!v || v.past === verb.toLowerCase()) return m; // read/put: already spelled as past
        return `${subj} ${v.past}`;
      }, hits);
    // Noun-subject lexical verbs: "my brother goes…", "the weather
    // changes…", "the students play…" → past, in main and subordinate
    // clauses alike. Optional adjective between determiner and noun.
    head = sub(head, new RegExp(`\\b(my|his|her|their|our|your|the|this|that|these|those) ((?:[a-z][a-z'-]* )?(?:${altOf(ROLES)}|${SINGULAR_NOUN_ALT}|${PLURAL_NOUN_ALT}|weather|food|people)) (${BASE_ALT}|${THIRD_ALT})\\b`, 'gi'), issue, why,
      (m, det, nounPhrase, verb) => {
        const v = verbOf(verb);
        if (!v || v.past === verb.toLowerCase()) return m;
        return `${det} ${nounPhrase} ${v.past}`;
      }, hits);
    // Bare plural/uncountable subjects: "students play…", "weather changes…"
    head = sub(head, new RegExp(`\\b(${PLURAL_NOUN_ALT}|people|weather|food) (${BASE_ALT}|${THIRD_ALT})\\b`, 'gi'), issue, why,
      (m, noun, verb) => {
        const v = verbOf(verb);
        if (!v || v.past === verb.toLowerCase()) return m;
        return `${noun} ${v.past}`;
      }, hits);
    // …and meet my friend (shared subject)
    if (/\b(I|you|we|they|he|she|it)\b/i.test(head)) {
      head = sub(head, new RegExp(`\\band (${BASE_ALT}|${THIRD_ALT})\\b`, 'gi'), issue, why,
        (m, verb) => {
          const v = verbOf(verb);
          if (!v || v.past === verb.toLowerCase()) return m;
          return `and ${v.past}`;
        }, hits);
    }
  } else {
    // Tomorrow I went → Tomorrow I will go. (Scheduled present "Tomorrow I go" is fine — untouched.)
    head = sub(head, new RegExp(`\\b(I|you|we|they|he|she|it) (${PAST_OR_PP_ALT})\\b`, 'gi'), issue, why,
      (_m, subj, verb) => `${subj} will ${verbOf(verb)?.base || verb}`, hits);
    head = sub(head, /\b(I|you|we|they|he|she|it) (was|were)\b/gi, issue, why,
      (_m, subj) => `${subj} will be`, hits);
    head = sub(head, /\b((?:the|a|an|my|his|her|their|our|your|this|that|these|those)(?: [a-z][a-z'-]*){1,3}?) (was|were)\b/gi,
      issue, why, (_m, subject) => `${subject} will be`, hits);
  }
  return prefix + head + tail;
}

const EPISODIC_STATE_ADJ =
  'nice|good|great|beautiful|sunny|rainy|hot|cold|warm|cool|lovely|amazing|wonderful|bad|terrible|delicious|fresh|clear|cloudy|windy|perfect|fun|interesting|exciting|quiet|crowded|busy|happy|tired|hungry|excited|glad|sad|ready|kind|friendly|helpful|welcoming';

/**
 * Past-narrative carryover: a state sentence right after a past-marker
 * sentence describes that past occasion ("Yesterday I went to the park.
 * The weather is nice and I am happy." → was … was). Only episodic
 * be + adjective states backshift; identity/general facts ("I am a
 * student.", "It is the capital.") and explicit present markers stay.
 */
function pastStateCarryover(sentence: string, hits: FixHit[]): string {
  if (PAST_MARKER.test(sentence) || FUTURE_MARKER.test(sentence) || HABITUAL.test(sentence) ||
      /\b(today|now|nowadays|these days|currently)\b/i.test(sentence)) return sentence;
  const issue = 'Past time, present verb';
  const why = 'This sentence continues yesterday\'s story, so its state verb stays in the past tense too.';
  let out = sentence;
  out = sub(out, new RegExp(`\\b(the (?:weather|food|place|sea|sky|day|trip|journey|park|beach|city|village|market|hotel|room)|it) is ((?:very |really |so )?(?:${EPISODIC_STATE_ADJ}))\\b`, 'gi'),
    issue, why, (_m, subject, adj) => `${subject} was ${adj}`, hits);
  out = sub(out, new RegExp(`\\b(people|the people|my friends|the students|everyone|everybody) (is|are) ((?:very |really |so )?(?:${EPISODIC_STATE_ADJ}))\\b`, 'gi'),
    issue, why,
    (_m, subject, _be, adj) => `${subject} ${/^(everyone|everybody)$/i.test(subject) ? 'was' : 'were'} ${adj}`, hits);
  out = sub(out, new RegExp(`\\b(I|he|she) (am|is) ((?:very |really |so )?(?:${EPISODIC_STATE_ADJ}))\\b`, 'gi'),
    issue, why, (_m, subj, _be, adj) => `${subj} was ${adj}`, hits);
  out = sub(out, new RegExp(`\\b(we|they|you) are ((?:very |really |so )?(?:${EPISODIC_STATE_ADJ}))\\b`, 'gi'),
    issue, why, (_m, subj, adj) => `${subj} were ${adj}`, hits);
  return out;
}

/** Run every rule over the answer; returns the cleaned text + every fix found. */
function cleanAnswer(raw: string): { text: string; hits: FixHit[] } {
  const hits: FixHit[] = [];
  let t = raw.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();

  // Silent transcript tidy (not learner errors): contractions, "alot".
  const silent: FixHit[] = [];
  t = sub(t, /\b(dont|doesnt|didnt|cant|isnt|arent|wasnt|werent|havent|hasnt|couldnt|shouldnt|wouldnt|im|thats|whats|lets)\b/gi,
    '', '', (m) => ({ dont: "don't", doesnt: "doesn't", didnt: "didn't", cant: "can't", isnt: "isn't", arent: "aren't", wasnt: "wasn't", werent: "weren't", havent: "haven't", hasnt: "hasn't", couldnt: "couldn't", shouldnt: "shouldn't", wouldnt: "wouldn't", im: "I'm", thats: "that's", whats: "what's", lets: "let's" } as Record<string, string>)[m.toLowerCase()], silent);
  t = sub(t, /\balot\b/gi, '', '', () => 'a lot', silent);

  // Repeated word: "the the", "I I", "very very" (not "had had" / "that that").
  t = sub(t, /\b(the|a|an|i|you|he|she|it|we|they|is|are|was|were|to|of|in|on|and|very|really|so|my|this|that is)\s+\1\b/gi,
    'Repeated word', 'Say the word once — repetition sounds like a stumble, not emphasis.',
    (_m, w) => w, hits);
  t = sub(t, /\b(very|really) \1\b/gi, 'Repeated word',
    'Say it once, or use a stronger word: very big → huge.', (_m, w) => w, hits);

  // Wrong plurals of uncountable / irregular nouns.
  const wrongPlurals: Record<string, string> = {
    informations: 'information', advices: 'advice', furnitures: 'furniture', equipments: 'equipment',
    homeworks: 'homework', luggages: 'luggage', baggages: 'baggage', jewelleries: 'jewellery',
    machineries: 'machinery', traffics: 'traffic', moneys: 'money', softwares: 'software',
    feedbacks: 'feedback', vocabularies: 'vocabulary', grammars: 'grammar', hairs: 'hair',
    peoples: 'people', childrens: 'children', childs: 'children', mens: 'men', womens: 'women',
    foots: 'feet', tooths: 'teeth', mouses: 'mice', gooses: 'geese', sheeps: 'sheep', deers: 'deer',
    fishs: 'fish', lifes: 'lives', wifes: 'wives', knifes: 'knives', leafs: 'leaves',
    photoes: 'photos', videoes: 'videos', citys: 'cities', countrys: 'countries', familys: 'families',
    storys: 'stories', activitys: 'activities', hobbys: 'hobbies', buss: 'buses', classs: 'classes'
  };
  t = sub(t, new RegExp(`\\b(${altOf(Object.keys(wrongPlurals))})\\b`, 'gi'),
    (m) => `“${m.toLowerCase()}” is not the plural`,
    'Some nouns are uncountable (information, advice, furniture — no -s) and some plurals are irregular (children, people, men).',
    (m) => wrongPlurals[m.toLowerCase()], hits);

  const wrongPast: Record<string, string> = {
    buyed: 'bought', goed: 'went', comed: 'came', eated: 'ate', drinked: 'drank', speaked: 'spoke',
    writed: 'wrote', teached: 'taught', bringed: 'brought', thinked: 'thought', catched: 'caught',
    sleeped: 'slept', feeled: 'felt', leaved: 'left', losed: 'lost', winned: 'won', runned: 'ran',
    swimmed: 'swam', gived: 'gave', taked: 'took', maked: 'made', finded: 'found', keeped: 'kept',
    holded: 'held', telled: 'told', sayed: 'said', sended: 'sent', builded: 'built', growed: 'grew',
    knowed: 'knew', throwed: 'threw', drawed: 'drew', flyed: 'flew', weared: 'wore', breaked: 'broke',
    choosed: 'chose', forgeted: 'forgot', understanded: 'understood', becomed: 'became', begined: 'began',
    drived: 'drove', rided: 'rode', rised: 'rose', stealed: 'stole', sitted: 'sat', standed: 'stood'
  };
  t = sub(t, new RegExp(`\\b(${altOf(Object.keys(wrongPast))})\\b`, 'gi'),
    (m) => `Irregular past: “${m.toLowerCase()}”`,
    'This verb has an irregular past form — learn it as a pair: buy–bought, go–went, teach–taught.',
    (m) => wrongPast[m.toLowerCase()], hits);

  // Common spelling (typed answers).
  const spelling: Record<string, string> = {
    goverment: 'government', enviroment: 'environment', occassion: 'occasion', recieve: 'receive',
    adress: 'address', seperate: 'separate', definately: 'definitely', acheive: 'achieve',
    experiance: 'experience', knowlege: 'knowledge', libary: 'library', tommorow: 'tomorrow',
    yestarday: 'yesterday', becuase: 'because', freind: 'friend', freinds: 'friends',
    studing: 'studying', writting: 'writing', comming: 'coming', runing: 'running',
    happyness: 'happiness', successfull: 'successful', beautifull: 'beautiful', usefull: 'useful',
    helpfull: 'helpful', carefull: 'careful', truely: 'truly', finaly: 'finally', realy: 'really',
    basicly: 'basically', usualy: 'usually', especialy: 'especially', immediatly: 'immediately'
  };
  t = sub(t, new RegExp(`\\b(${altOf(Object.keys(spelling))})\\b`, 'gi'),
    (m) => `Spelling: “${m.toLowerCase()}”`, 'Fix the spelling so the written form matches the word you said.',
    (m) => spelling[m.toLowerCase()], hits);

  // Quantifier + noun number agreement.
  t = sub(t, new RegExp(`\\bone of (my|his|her|their|our|your|the) (${SINGULAR_NOUN_ALT})\\b`, 'gi'),
    'Plural after "one of"', '"One of my friends" — the noun after "one of" is plural.',
    (_m, det, noun) => `one of ${det} ${pluralOf(noun)}`, hits);
  t = sub(t, new RegExp(`\\b(each|every) (${PLURAL_NOUN_ALT})\\b`, 'gi'),
    'Singular after each/every', '"Each student", "every day" — each/every take a singular noun.',
    (_m, q, noun) => `${q} ${singularOf(noun)}`, hits);
  t = sub(t, new RegExp(`\\bone (${PLURAL_NOUN_ALT})\\b`, 'gi'),
    'Singular after "one"', '"One book" — one takes a singular noun.',
    (_m, noun) => `one ${singularOf(noun)}`, hits);
  t = sub(t, new RegExp(`\\b(many|several|few|both|these|those|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|hundred|[2-9]|\\d{2,}) (${SINGULAR_NOUN_ALT})\\b`, 'gi'),
    'Plural noun needed', 'After many / two / several, the noun is plural: many students, two books.',
    (m, q, noun, offset, full) => {
      const next = full.slice(offset + m.length).match(/^\s+(\w+)/)?.[1] || '';
      // Attributive singular is correct: "a two day trip", "a three hour exam".
      if (/^(day|week|month|year|hour|minute)$/i.test(noun) && /^(trip|exam|course|journey|holiday|break|programme|program|workshop|training|flight|drive|walk|meeting|class|tour|visit)$/i.test(next)) return m;
      return `${q} ${pluralOf(noun)}`;
    }, hits);
  t = sub(t, new RegExp(`\\bmuch (${PLURAL_NOUN_ALT}|people)\\b`, 'gi'),
    '"Much" with countable nouns', 'Countable plural → many (many people); uncountable → much (much money).',
    (_m, noun) => `many ${noun}`, hits);
  t = sub(t, new RegExp(`\\bmany (${altOf([...UNCOUNTABLE])})\\b`, 'gi'),
    '"Many" with uncountable nouns', 'Uncountable → much: much money, much information.',
    (_m, noun) => `much ${noun}`, hits);
  t = sub(t, new RegExp(`\\bless (${PLURAL_NOUN_ALT}|people)\\b`, 'gi'),
    '"Less" with countable nouns', 'Countable → fewer (fewer people); uncountable → less (less money).',
    (_m, noun) => `fewer ${noun}`, hits);
  t = sub(t, new RegExp(`\\b(a few|few) (${altOf([...UNCOUNTABLE])})\\b`, 'gi'),
    '"Few" with uncountable nouns', 'Uncountable → a little: a little money, a little time.',
    (_m, q, noun) => `${q.toLowerCase().includes('a') ? 'a little' : 'little'} ${noun}`, hits);
  t = sub(t, new RegExp(`\\ba little (${PLURAL_NOUN_ALT}|people)\\b`, 'gi'),
    '"A little" with countable nouns', 'Countable plural → a few: a few friends.',
    (_m, noun) => `a few ${noun}`, hits);
  t = sub(t, new RegExp(`\\bamount of (${PLURAL_NOUN_ALT}|people)\\b`, 'gi'),
    '"Amount" with countable nouns', 'Countable → number of people; uncountable → amount of money.',
    (_m, noun) => `number of ${noun}`, hits);
  t = sub(t, /\ba lots of\b/gi, '"A lots of"', 'Say "a lot of" or "lots of" — not both.',
    () => 'a lot of', hits);

  // --- Articles -------------------------------------------------------------
  // a/an + plural noun → singular ("a books" → "a book")
  t = sub(t, new RegExp(`\\b(a|an) (${PLURAL_NOUN_ALT})\\b`, 'gi'),
    'Article with a plural noun', '"A" goes with one thing: a book, an apple.',
    (_m, _art, noun) => `${articleFor(singularOf(noun))} ${singularOf(noun)}`, hits);
  // a/an by sound ("a apple" → "an apple", "an university" → "a university")
  t = sub(t, /\b(a|an) ([a-z][a-z-]*)\b/gi,
    'a / an', 'Use "an" before a vowel sound (an apple, an hour) and "a" before a consonant sound (a book, a university).',
    (m, art, word) => {
      const right = articleFor(word);
      return right === art.toLowerCase() ? m : `${right} ${word}`;
    }, hits);
  // Missing article before a job/role: "I am student", "She is a good teacher" needs it too.
  t = sub(t, new RegExp(`\\b(am|is|are|was|were|be|become|became) ((?:good |great |hardworking |new |young |old |best |famous |successful |experienced |qualified |happy |proud |talented |skilled |honest |kind |smart |intelligent |brilliant |excellent |wonderful |amazing |regular |primary |secondary |university |school |college |english |bangladeshi )?)(${ROLE_ALT})\\b`, 'gi'),
    'Missing article before a job/role', 'Jobs and roles need "a/an": I am a student, she is an engineer.',
    (m, be, adj, role) => {
      if (/^best $/i.test(adj)) return `${be} the best ${role}`;
      return `${be} ${articleFor(adj || role)} ${adj}${role}`;
    }, hits);
  // Superlative needs "the": "he is best student" (above), "it is most important"
  t = sub(t, /\b(am|is|are|was|were) (most|least) (important|popular|common|difficult|useful|beautiful|interesting|dangerous|expensive|famous)\b/gi,
    'Missing "the" with a superlative', 'Superlatives take "the": the most important, the best.',
    (_m, be, sup, adj) => `${be} the ${sup} ${adj}`, hits);
  t = sub(t, /\b(in|during) (morning|evening|afternoon)\b/gi,
    'Missing "the"', 'Say "in the morning / in the evening / in the afternoon" (but "at night").',
    (_m, prep, part) => `${prep} the ${part}`, hits);
  t = sub(t, /\bat (morning|evening|afternoon)\b/gi,
    'Wrong preposition for time of day', 'Say "in the morning / in the evening" (but "at night", "at noon").',
    (_m, part) => `in the ${part}`, hits);
  t = sub(t, /\bin night\b/gi, 'Wrong preposition for time of day',
    'Say "at night" (but "in the morning").', () => 'at night', hits);
  t = sub(t, /\b(on|in) (yesterday|tomorrow)\b/gi, 'Extra preposition',
    'No preposition with yesterday/tomorrow: "I went yesterday."',
    (_m, _prep, when) => when, hits);

  // --- Collocations / prepositions (common Bangla-speaker patterns) ---------
  const phrases: Array<[RegExp, string, string, string]> = [
    [/\b(discuss|discusses|discussed|discussing) about\b/gi, '$1', '"Discuss about"', 'Discuss is transitive: discuss the topic (no "about").'],
    [/\b(describe|describes|described|mention|mentions|mentioned|emphasise|emphasize|emphasised|emphasized) about\b/gi, '$1', 'Extra "about"', 'Describe / mention / emphasise something — no "about".'],
    [/\bmarried with\b/gi, 'married to', '"Married with"', 'The collocation is married to someone.'],
    [/\b(helpful|useful|important|essential|beneficial) to ([a-z]+ing)\b/gi, '$1 for $2', '"Helpful to achieving"', 'Use helpful/useful/important for + -ing: helpful for achieving fluency.'],
    [/\bdepend(s|ed|ing)? of\b/gi, 'depend$1 on', '"Depend of"', 'The collocation is depend on.'],
    [/\bafraid from\b/gi, 'afraid of', '"Afraid from"', 'The collocation is afraid of.'],
    [/\binterested about\b/gi, 'interested in', '"Interested about"', 'The collocation is interested in.'],
    [/\bproud from\b/gi, 'proud of', '"Proud from"', 'The collocation is proud of.'],
    [/\bsimilar with\b/gi, 'similar to', '"Similar with"', 'The collocation is similar to.'],
    [/\bdifferent with\b/gi, 'different from', '"Different with"', 'The collocation is different from.'],
    [/\bresponsible of\b/gi, 'responsible for', '"Responsible of"', 'The collocation is responsible for.'],
    [/\bfull with\b/gi, 'full of', '"Full with"', 'The collocation is full of.'],
    [/\bsuffer with\b/gi, 'suffer from', '"Suffer with"', 'The collocation is suffer from.'],
    [/\bbelong with\b/gi, 'belong to', '"Belong with"', 'The collocation is belong to.'],
    [/\bconsist(s|ed)? from\b/gi, 'consist$1 of', '"Consist from"', 'The collocation is consist of.'],
    [/\bfocus in\b/gi, 'focus on', '"Focus in"', 'The collocation is focus on.'],
    [/\bconcentrate in\b/gi, 'concentrate on', '"Concentrate in"', 'The collocation is concentrate on.'],
    [/\bparticipate on\b/gi, 'participate in', '"Participate on"', 'The collocation is participate in.'],
    [/\bangry on\b/gi, 'angry with', '"Angry on"', 'Say angry with a person, angry about a thing.'],
    [/\bcope up with\b/gi, 'cope with', '"Cope up with"', 'The collocation is cope with.'],
    [/\bgood in (english|maths|math|science|football|cricket|speaking|writing|reading|listening|grammar|vocabulary|studies|sport|sports|music|drawing|cooking)\b/gi, 'good at $1', '"Good in"', 'Say good at a subject or skill: good at English.'],
    [/\b(bad|weak|strong) in (english|maths|math|science|football|cricket|speaking|writing|reading|listening|grammar|vocabulary|studies|sport|sports|music|drawing|cooking)\b/gi, '$1 at $2', '"Weak/strong in"', 'Say weak/strong at a subject or skill.'],
    [/\blisten (me|him|her|us|them|music|the radio|english)\b/gi, 'listen to $1', 'Missing "to" after listen', 'Listen to someone/something.'],
    [/\bwait (me|him|her|us|them)\b/gi, 'wait for $1', 'Missing "for" after wait', 'Wait for someone.'],
    [/\barrive to (school|college|university|the office|the station|the airport|the hospital|the market)\b/gi, 'arrive at $1', '"Arrive to"', 'Arrive at a place (arrive in a city/country).'],
    [/\benter into (the|a|my|our|his|her) (room|house|building|class|classroom|office|school)\b/gi, 'enter $1 $2', '"Enter into"', 'Enter a room — no "into" for a physical place.'],
    [/\breach to\b/gi, 'reach', '"Reach to"', 'Reach a place — no "to".'],
    [/\b(go|come|went|came|going|coming) to (office|market|village|city|station|airport|hospital|bank|library|park|beach|cinema|theatre|theater|shop|restaurant)\b/gi, '$1 to the $2', 'Missing "the"', 'Say go to the office / the market / the station (but go to school, go home, go to work).'],
    [/\bat office\b/gi, 'at the office', 'Missing "the"', 'Say "at the office" (but "at work", "at school").'],
    [/\bgo to home\b/gi, 'go home', '"Go to home"', 'Home takes no "to": go home, come home.'],
    [/\bcome to home\b/gi, 'come home', '"Come to home"', 'Home takes no "to": go home, come home.'],
    [/\bgo to abroad\b/gi, 'go abroad', '"Go to abroad"', 'Abroad takes no "to": go abroad.'],
    [/\btoday morning\b/gi, 'this morning', '"Today morning"', 'Say "this morning" (and "last night", not "yesterday night").'],
    [/\byesterday night\b/gi, 'last night', '"Yesterday night"', 'Say "last night".'],
    [/\bcousin (brother|sister)\b/gi, 'cousin', '"Cousin brother/sister"', 'In English just "cousin" — add "my male/female cousin" only if it matters.'],
    [/\bmake (my |the |your |his |her )?homework\b/gi, 'do $1homework', '"Make homework"', 'Do homework; make a mistake / make progress.'],
    [/\bdo a mistake\b/gi, 'make a mistake', '"Do a mistake"', 'Make a mistake; do homework / do exercise.'],
    [/\bmake a (photo|picture)\b/gi, 'take a $1', '"Make a photo"', 'Take a photo/picture.'],
    [/\bsay me\b/gi, 'tell me', '"Say me"', 'Tell me; say something (to someone).'],
    [/\b(tell|tells|told|telling) to (me|him|her|us|them)\b/gi, '$1 $2', '"Tell to me"', 'Tell someone directly: tell me.'],
    [/\bexplain me\b/gi, 'explain to me', '"Explain me"', 'Explain something to someone.'],
    [/\bsince ((?:two|three|four|five|six|seven|eight|nine|ten|\d+) (?:years|months|weeks|days))\b/gi, 'for $1', '"Since" with a duration', 'Duration → for (for two years); point in time → since (since 2020).'],
    [/\b(protect|protects|protected|save|saves|saved|pollute|pollutes|damage|damages|harm|harms) environment\b/gi, '$1 the environment', 'Missing "the"', 'Say "the environment".'],
    [/\bin internet\b/gi, 'on the internet', '"In internet"', 'Say "on the internet".'],
    [/\b(from|use|using|through) internet\b/gi, '$1 the internet', 'Missing "the"', 'Say "the internet".'],
    [/\breach (office|station|airport|hospital|market|village|city)\b/gi, 'reach the $1', 'Missing "the"', 'Say reach the office / the station.'],
    [/\bmade by (wood|plastic|metal|glass|gold|silver|iron|paper|cloth)\b/gi, 'made of $1', '"Made by" for material', 'Made of a material; made by a person/company.']
  ];
  for (const [re, replacement, issue, why] of phrases) {
    t = sub(t, re, issue, why, (m, ...groups) => {
      let out = replacement;
      groups.forEach((g, i) => { out = out.replace(`$${i + 1}`, g || ''); });
      return out === m ? m : out;
    }, hits);
  }

  // --- Wordy / duplicated phrasing ------------------------------------------
  const wordy: Array<[RegExp, string, string]> = [
    [/\bbecause of the reason that\b/gi, 'because', '"Because of the reason that" is wordy — just "because".'],
    [/\bdue to the fact that\b/gi, 'because', '"Due to the fact that" is wordy — just "because".'],
    [/\bin spite of the fact that\b/gi, 'although', '"In spite of the fact that" is wordy — just "although".'],
    [/\bat this point in time\b/gi, 'now', '"At this point in time" is wordy — just "now".'],
    [/\bin the event that\b/gi, 'if', '"In the event that" is wordy — just "if".'],
    [/\ba large number of\b/gi, 'many', '"A large number of" is wordy — just "many".'],
    [/\beach and every\b/gi, 'every', '"Each and every" says the same thing twice — just "every".'],
    [/\bfirst and foremost\b/gi, 'first', '"First and foremost" says the same thing twice — just "first".'],
    [/\b(return|returns|returned|returning) back\b/gi, '$1', '"Return back" repeats the idea — return already means go back.'],
    [/\b(repeat|repeats|repeated|repeating) again\b/gi, '$1', '"Repeat again" repeats the idea — just "repeat".'],
    [/\brefer back\b/gi, 'refer', '"Refer back" is wordy here — just "refer".'],
    [/\bjoin together\b/gi, 'join', '"Join together" repeats the idea — just "join".'],
    [/\bcombine together\b/gi, 'combine', '"Combine together" repeats the idea — just "combine".'],
    [/\bpast history\b/gi, 'history', '"Past history" repeats the idea — history is already past.'],
    [/\bin my opinion,? i think\b/gi, 'in my opinion', '"In my opinion, I think" says it twice — choose one.'],
    [/\bi think,? in my opinion\b/gi, 'in my opinion', '"I think, in my opinion" says it twice — choose one.'],
    [/\bcan be able to\b/gi, 'can', '"Can be able to" says it twice — just "can".'],
    [/\bin order to\b/gi, 'to', '"In order to" is wordy — just "to".']
  ];
  for (const [re, replacement, why] of wordy) {
    t = sub(t, re, 'Wordy phrasing', why, (m, ...groups) => {
      let out = replacement;
      groups.forEach((g, i) => { out = out.replace(`$${i + 1}`, typeof g === 'string' ? g : ''); });
      return out === m ? m : out;
    }, hits);
  }
  // Double comparative / superlative
  t = sub(t, /\bmore (better|worse|easier|faster|bigger|smaller|happier|smarter|stronger|weaker|cheaper|safer|healthier|busier|earlier|later|higher|lower|longer|shorter|harder|softer|louder|quieter|brighter|darker|cleaner|dirtier|richer|poorer|younger|older|newer|nicer|kinder|warmer|colder|hotter|cooler|thinner|fatter|wider|narrower|deeper|shallower)\b/gi,
    'Double comparative', 'Use the comparative alone: better, easier, faster — not "more better".',
    (_m, comp) => comp, hits);
  t = sub(t, /\bmost (best|worst|easiest|fastest|biggest|smallest|happiest|smartest|strongest|cheapest|safest|healthiest|busiest|earliest|latest|highest|lowest|longest|shortest|hardest|brightest|cleanest|richest|poorest|youngest|oldest|newest|nicest|kindest|warmest|coldest|hottest|coolest|widest|deepest)\b/gi,
    'Double superlative', 'Use the superlative alone: the best, the easiest — not "most best".',
    (_m, sup) => sup, hits);
  t = sub(t, /\b(gooder|badder|worser|bestest|more good|more bad)\b/gi,
    'Irregular comparative', 'Good → better → best; bad → worse → worst.',
    (m) => ({ gooder: 'better', 'more good': 'better', badder: 'worse', worser: 'worse', 'more bad': 'worse', bestest: 'best' } as Record<string, string>)[m.toLowerCase()], hits);
  t = sub(t, /\bvery (better|worse|easier|faster|bigger|smaller|happier|more)\b/gi,
    '"Very" with a comparative', 'Comparatives take "much", not "very": much better.',
    (_m, comp) => `much ${comp}`, hits);
  t = sub(t, /\b(better|worse|easier|faster|bigger|smaller|happier|smarter|stronger|more|less|higher|lower|longer|shorter|older|younger) then\b/gi,
    '"Then" for "than"', 'Comparisons use "than": better than, more than.',
    (_m, comp) => `${comp} than`, hits);

  // --- Verb-phrase errors -----------------------------------------------------
  // look forward to + base → -ing (before generic "to + verb" rules)
  t = sub(t, new RegExp(`\\blook(s|ed|ing)? forward to (${BASE_ALT})\\b`, 'gi'),
    '"Look forward to" + -ing', 'After "look forward to", use the -ing form: look forward to meeting you.',
    (_m, suffix, verb) => `look${suffix || ''} forward to ${verbOf(verb)?.ing || verb}`, hits);
  // be used to + base → -ing
  t = sub(t, new RegExp(`\\b(am|is|are|was|were) used to (${BASE_ALT})\\b`, 'gi'),
    '"Be used to" + -ing', '"Be used to" takes -ing: I am used to waking early. (Past habit "used to wake" is different.)',
    (_m, be, verb) => `${be} used to ${verbOf(verb)?.ing || verb}`, hits);
  // enjoy/avoid/finish… + to + base → -ing
  t = sub(t, new RegExp(`\\b(enjoy|enjoys|enjoyed|avoid|avoids|avoided|finish|finishes|finished|keep|keeps|kept|practise|practices|practised|practice|practiced|mind|suggest|suggests|suggested|recommend|recommends|recommended|consider|considers|considered|imagine|imagines|imagined) to (${BASE_ALT})\\b`, 'gi'),
    'Verb + -ing, not "to"', 'Enjoy / avoid / finish / practise / suggest take -ing: enjoy playing, avoid making mistakes.',
    (_m, verb1, verb2) => `${verb1} ${verbOf(verb2)?.ing || verb2}`, hits);
  // make/let + person + to + base → no "to"
  t = sub(t, new RegExp(`\\b(make|makes|made|let|lets) (me|him|her|us|them|you) to (${BASE_ALT})\\b`, 'gi'),
    'Make/let + verb (no "to")', 'Make/let someone do something — no "to": make me laugh.',
    (_m, verb1, person, verb2) => `${verb1} ${person} ${verb2}`, hits);
  // want/need/hope… + base (missing "to")
  t = sub(t, new RegExp(`\\b(want|wants|wanted|need|needs|needed|hope|hopes|hoped|plan|plans|planned|decide|decides|decided|learn|learns|learnt|learned|try|tries|tried|promise|promises|promised|agree|agrees|agreed|refuse|refuses|refused|offer|offers|offered|manage|manages|managed|fail|fails|failed|prepare|prepares|prepared) (${BASE_ALT})\\b`, 'gi'),
    'Missing "to" before the verb', 'Want / need / hope / plan / decide take "to": I want to go, she decided to study.',
    (m, verb1, verb2) => {
      if (['help', 'work', 'rest', 'change', 'hope'].includes(verb2.toLowerCase())) return m; // noun readings: need help/work/rest
      return `${verb1} to ${verb2}`;
    }, hits);
  // modal + to / past / 3rd / -ing → base
  t = sub(t, new RegExp(`\\b(can|cannot|can't|could|will|would|shall|should|may|might|must) to (${BASE_ALT})\\b`, 'gi'),
    'Modal + verb (no "to")', 'Modals take the base verb directly: can go, must study, will come.',
    (_m, modal, verb) => `${modal} ${verb}`, hits);
  t = sub(t, new RegExp(`\\b(can|cannot|can't|could|will|would|shall|should|may|might|must) (${PAST_OR_PP_ALT}|${THIRD_ALT}|${ING_ALT})\\b`, 'gi'),
    'Modal + base verb', 'After can/will/must/should, use the base verb: will go (not will went), can swim (not can swims).',
    (_m, modal, verb) => `${modal} ${verbOf(verb)?.base || verb}`, hits);
  t = sub(t, /\bwill can\b/gi, '"Will can"', 'Say "will be able to" — two modals cannot sit together.',
    () => 'will be able to', hits);
  t = sub(t, new RegExp(`\\bwill be (${BASE_ALT})\\b`, 'gi'),
    '"Will be" + base verb', 'Say "will go" (future simple) or "will be going" (future continuous).',
    (_m, verb) => `will ${verb}`, hits);
  // do/have agreement first, so "she don't likes" becomes one clean fix
  t = sub(t, new RegExp(`\\b(he|she|it) don't (${THIRD_ALT})\\b`, 'gi'),
    'Subject–verb agreement', 'He/she/it takes "doesn\'t" + base verb: she doesn\'t like it.',
    (_m, subj, verb) => `${subj} doesn't ${verbOf(verb)?.base || verb}`, hits);
  t = sub(t, new RegExp(`\\b(I|you|we|they) doesn't (${THIRD_ALT})\\b`, 'gi'),
    'Subject–verb agreement', 'I/you/we/they take "don\'t" + base verb: they don\'t like it.',
    (_m, subj, verb) => `${subj} don't ${verbOf(verb)?.base || verb}`, hits);
  t = sub(t, /\b(he|she|it|everyone|everybody|someone|somebody|nobody) don't\b/gi,
    'Subject–verb agreement', 'He/she/it takes "doesn\'t": she doesn\'t like it.',
    (_m, subj) => `${subj} doesn't`, hits);
  t = sub(t, /\b(I|you|we|they) doesn't\b/gi, 'Subject–verb agreement',
    'I/you/we/they take "don\'t": they don\'t know.',
    (_m, subj) => `${subj} don't`, hits);
  // did / didn't / doesn't / don't + past / 3rd → base
  t = sub(t, new RegExp(`\\b(did|didn't|doesn't|don't|does not|did not|do not) (${PAST_OR_PP_ALT}|${THIRD_ALT})\\b`, 'gi'),
    'Base verb after did/doesn\'t', 'Did/does already carries the tense: did go, doesn\'t like (not did went / doesn\'t likes).',
    (_m, aux, verb) => `${aux} ${verbOf(verb)?.base || verb}`, hits);
  // to + past / 3rd → to + base ("want to went", "to goes")
  t = sub(t, new RegExp(`\\bto (${PAST_ONLY_ALT}|${THIRD_ALT})\\b`, 'gi'),
    '"To" + base verb', 'After "to", use the base verb: to go, to study (not to went / to goes).',
    (_m, verb) => `to ${verbOf(verb)?.base || verb}`, hits);
  // have/has/had + past-simple → participle ("has went" → "has gone")
  t = sub(t, new RegExp(`\\b(I|you|we|they|he|she|it)? ?(have|has|had) (${PAST_ONLY_ALT})\\b`, 'gi'),
    'Participle after have/has', 'Have/has/had take the participle: has gone, have eaten, had seen. With a finished past time, use the past simple: I went yesterday.',
    (m, subj, aux, verb, offset, full) => {
      const v = verbOf(verb);
      if (!v) return m;
      if (subj && aux.toLowerCase() !== 'had' && PAST_MARKER.test(sentenceAround(full, offset))) {
        return `${subj} ${v.past}`; // I have went yesterday -> I went yesterday
      }
      return `${subj ? subj + ' ' : ''}${aux} ${v.pp}`;
    }, hits);
  // have/has + base → participle ("I have eat" → "I have eaten"; not "have work/help" nouns)
  t = sub(t, new RegExp(`\\b(have|has) (${BASE_ALT})\\b`, 'gi'),
    'Participle after have/has', 'Have/has take the participle: have eaten, has finished.',
    (m, aux, verb) => {
      if (['work', 'help', 'rest', 'hope', 'change', 'fear', 'doubt'].includes(verb.toLowerCase())) return m;
      const v = verbOf(verb);
      return v && v.pp !== verb.toLowerCase() ? `${aux} ${v.pp}` : m;
    }, hits);
  // be + past-simple → past simple alone ("I am went" → "I went", "was went" → "went")
  t = sub(t, new RegExp(`\\b(am|is|are|was|were) (${PAST_ONLY_ALT})\\b`, 'gi'),
    'Extra "be" before a past verb', 'The past verb stands alone: I went (not I am went), he came (not was came).',
    (_m, _be, verb) => verb, hits);
  // be + 3rd-person form → drop "be" ("She is goes" → "She goes"); was/were → past
  t = sub(t, new RegExp(`\\b(am|is|are) (${THIRD_ALT})\\b`, 'gi'),
    'Extra "be" before the verb', 'Present simple stands alone: she goes (not she is goes), it rains (not it is rains).',
    (_m, _be, verb) => verb, hits);
  t = sub(t, new RegExp(`\\b(was|were) (${THIRD_ALT})\\b`, 'gi'),
    'Past tense after was/were', 'Past time needs the past verb: he went (not he was goes).',
    (_m, _be, verb) => verbOf(verb)?.past || verb, hits);
  // was/were + base → past simple ("He was go" → "He went")
  t = sub(t, new RegExp(`\\b(was|were) (${BASE_ALT})\\b`, 'gi'),
    'Past tense after was/were', 'Say "he went" (past simple) or "he was going" (past continuous) — not "he was go".',
    (m, _be, verb) => {
      const v = verbOf(verb);
      if (!v || verb.toLowerCase() === 'like') return m; // "was like his father" is a comparison
      return v.past;
    }, hits);
  // am/is/are + base → -ing, stative → drop be, habitual → present simple
  t = sub(t, new RegExp(`\\b(I|you|we|they|he|she|it) (am|is|are) (${BASE_ALT})\\b`, 'gi'),
    'Verb form after "be"',
    'After am/is/are use -ing (she is going); for habits use the present simple (she goes every day); stative verbs stand alone (I know).',
    (m, subj, be, verb, offset, full) => {
      const v = verbOf(verb);
      if (!v) return m;
      const base = verb.toLowerCase();
      if (PAST_MARKER.test(sentenceAround(full, offset))) return `${subj} ${v.past}`; // she is go yesterday -> she went
      const after = full.slice(offset + m.length).trim();
      if (base === 'like' && !/^(to|playing|reading|watching|listening|studying|singing|dancing|cooking|travelling|traveling)\b/i.test(after)) {
        // "She is like her mother" (comparison) vs "I am like music" (verb + thing)
        if (/^(my|his|her|their|our|your|a|an|the|him|them|me|us)\b/i.test(after) || !after) return m;
      }
      if (['love', 'hate', 'hope'].includes(base) && !/^[a-z]/i.test(after)) return m; // "It is love."
      if (STATIVE.has(base) || base === 'like') {
        const third = /^(he|she|it)$/i.test(subj);
        return `${subj} ${third ? v.third : v.base}`;
      }
      if (HABITUAL.test(sentenceAround(full, offset))) {
        const third = /^(he|she|it)$/i.test(subj);
        return `${subj} ${third ? v.third : v.base}`;
      }
      return `${subj} ${be} ${v.ing}`;
    }, hits);
  // be + base with a noun subject ("My brother is go…")
  t = sub(t, new RegExp(`\\b(my|his|her|their|our|your|the) (${altOf(ROLES)}) (am|is|are) (${BASE_ALT})\\b`, 'gi'),
    'Verb form after "be"', 'After am/is/are use -ing: my brother is going (not is go).',
    (m, det, noun, be, verb, offset, full) => {
      const v = verbOf(verb);
      if (!v) return m;
      if (STATIVE.has(verb.toLowerCase())) return `${det} ${noun} ${v.third}`;
      if (HABITUAL.test(sentenceAround(full, offset))) return `${det} ${noun} ${v.third}`;
      return `${det} ${noun} ${be} ${v.ing}`;
    }, hits);

  // --- Tense by time marker, sentence by sentence -----------------------------
  // A past-marker sentence also anchors the episodic state sentences that
  // follow it, until an explicit present/habitual sentence breaks the story.
  let inPastNarrative = false;
  t = t.split(/(?<=[.!?])\s+/).map((s) => {
    const converted = tenseByMarker(s, hits);
    if (PAST_MARKER.test(s) && !FUTURE_MARKER.test(s)) { inPastNarrative = true; return converted; }
    if (FUTURE_MARKER.test(s) || HABITUAL.test(s) || /\b(today|nowadays|these days|currently)\b/i.test(s)) {
      inPastNarrative = false;
      return converted;
    }
    return inPastNarrative ? pastStateCarryover(converted, hits) : converted;
  }).join(' ');

  // Present perfect for duration: "I live here for five years / since 2020"
  t = sub(t, new RegExp(`\\b(I|you|we|they|he|she|it) (${BASE_ALT}|${THIRD_ALT}) ((?:\\w+ ){0,3}?)(for (?:two|three|four|five|six|seven|eight|nine|ten|\\d+) (?:years|months)|since (?:\\d{4}|(?:my )?childhood|then|january|february|march|april|may|june|july|august|september|october|november|december))\\b`, 'gi'),
    'Present perfect for duration',
    'Something that started in the past and continues now takes have/has + participle: I have lived here for five years.',
    (m, subj, verb, middle, duration, offset, full) => {
      if (HABITUAL.test(sentenceAround(full, offset)) || /\b(will|going to|want to|plan to|hope to)\b/i.test(sentenceAround(full, offset))) return m;
      const v = verbOf(verb);
      if (!v) return m;
      const aux = /^(he|she|it)$/i.test(subj) ? 'has' : 'have';
      return `${subj} ${aux} ${v.pp} ${middle}${duration}`;
    }, hits);
  t = sub(t, /\b(I|you|we|they|he|she|it) (am|is|are) ((?:\w+ ){0,2}?)(for (?:two|three|four|five|six|seven|eight|nine|ten|\d+) (?:years|months)|since (?:\d{4}|(?:my )?childhood|then))\b/gi,
    'Present perfect for duration',
    'Something that started in the past and continues now takes have/has been: I have been here for two years.',
    (_m, subj, _be, middle, duration) => {
      const aux = /^(he|she|it)$/i.test(subj) ? 'has' : 'have';
      return `${subj} ${aux} been ${middle}${duration}`;
    }, hits);

  // --- Subject–verb agreement -------------------------------------------------
  t = sub(t, /\bI (is|are)\b/gi, 'Subject–verb agreement', '"I am" — I always takes am.',
    () => 'I am', hits);
  t = sub(t, /\b(he|she|it) are\b/gi, 'Subject–verb agreement', 'He/she/it takes "is": he is, she is.',
    (_m, subj) => `${subj} is`, hits);
  t = sub(t, /\b(you|we|they) is\b/gi, 'Subject–verb agreement', 'You/we/they take "are": they are, we are.',
    (_m, subj) => `${subj} are`, hits);
  t = sub(t, /\b(you|we|they) was\b/gi, 'Subject–verb agreement', 'You/we/they take "were" in the past.',
    (_m, subj) => `${subj} were`, hits);
  t = sub(t, /\b(he|she|it) were\b/gi, 'Subject–verb agreement', 'He/she/it takes "was" in the past (except after "if").',
    (m, subj, offset, full) => (/\b(if|wish|as if)\b[^.!?]*$/i.test(full.slice(0, offset)) ? m : `${subj} was`), hits);
  t = sub(t, /\bI were\b/gi, 'Subject–verb agreement', '"I was" in the past (except after "if": if I were you).',
    (m, offset, full) => (/\b(if|wish|as if)\b[^.!?]*$/i.test(full.slice(0, offset)) ? m : 'I was'), hits);
  t = sub(t, new RegExp(`\\bthere is ((?:\\w+ ){0,3}?)(${PLURAL_NOUN_ALT}|people|children|men|women)\\b`, 'gi'),
    'Subject–verb agreement', '"There are" with a plural noun: there are many students.',
    (m, middle, noun) => (/\b(a|an|one|and)\b/i.test(middle) ? m : `there are ${middle}${noun}`), hits);
  t = sub(t, new RegExp(`\\bthere are (a|an|one) (${SINGULAR_NOUN_ALT})\\b`, 'gi'),
    'Subject–verb agreement', '"There is" with a singular noun: there is a problem.',
    (_m, det, noun) => `there is ${det} ${noun}`, hits);
  t = sub(t, /\b(everyone|everybody|someone|somebody|anyone|anybody|nobody) (are|were)\b/gi,
    'Subject–verb agreement', 'Everyone/somebody/nobody are singular: everyone is, nobody was.',
    (_m, subj, be) => `${subj} ${be.toLowerCase() === 'are' ? 'is' : 'was'}`, hits);
  t = sub(t, /\bthe number of (\w+) are\b/gi, 'Subject–verb agreement',
    '"The number of … is" — the subject is "number", singular.',
    (_m, noun) => `the number of ${noun} is`, hits);
  t = sub(t, /\ba number of (\w+) is\b/gi, 'Subject–verb agreement',
    '"A number of … are" — it means several, so plural.',
    (_m, noun) => `a number of ${noun} are`, hits);
  t = sub(t, /\bnews are\b/gi, 'Subject–verb agreement', '"News" is singular: the news is good.',
    () => 'news is', hits);
  t = sub(t, /\b(mathematics|physics|economics|politics|athletics) are\b/gi,
    'Subject–verb agreement', 'Subjects ending in -ics are singular here: mathematics is, physics is.',
    (_m, subj) => `${subj} is`, hits);
  // do/does, have/has agreement
  t = sub(t, /\b(he|she|it|everyone|everybody|someone|somebody|nobody) don't\b/gi,
    'Subject–verb agreement', 'He/she/it takes "doesn\'t": she doesn\'t like it.',
    (_m, subj) => `${subj} doesn't`, hits);
  t = sub(t, /\b(I|you|we|they) doesn't\b/gi, 'Subject–verb agreement',
    'I/you/we/they take "don\'t": they don\'t know.',
    (_m, subj) => `${subj} don't`, hits);
  t = sub(t, /\b(he|she|it) have\b/gi, 'Subject–verb agreement', 'He/she/it takes "has": he has a car.',
    (_m, subj) => `${subj} has`, hits);
  t = sub(t, /\b(I|you|we|they) has\b/gi, 'Subject–verb agreement', 'I/you/we/they take "have": we have time.',
    (_m, subj) => `${subj} have`, hits);
  t = sub(t, /\b(he|she|it) do\b/gi, 'Subject–verb agreement', 'He/she/it takes "does".',
    (_m, subj) => `${subj} does`, hits);
  t = sub(t, /\b(I|you|we|they) does\b/gi, 'Subject–verb agreement', 'I/you/we/they take "do".',
    (_m, subj) => `${subj} do`, hits);
  // pronoun + verb form
  t = sub(t, new RegExp(`\\b(he|she|it|everyone|everybody|someone|somebody|nobody) (${BASE_ALT})\\b`, 'gi'),
    'Subject–verb agreement', 'He/she/it adds -s in the present simple: he goes, she studies, it rains.',
    (m, subj, verb) => {
      if (['be'].includes(verb.toLowerCase())) return m;
      const v = verbOf(verb);
      return v ? `${subj} ${v.third}` : m;
    }, hits);
  t = sub(t, new RegExp(`\\b(I|you|we|they) (${THIRD_ALT})\\b`, 'gi'),
    'Subject–verb agreement', 'I/you/we/they take the base verb: they go, we study (no -s).',
    (_m, subj, verb) => `${subj} ${verbOf(verb)?.base || verb}`, hits);
  // noun subjects
  t = sub(t, new RegExp(`\\b(my|his|her|their|our|your|the|this|that) (${altOf(ROLES)}) (${BASE_ALT})\\b`, 'gi'),
    'Subject–verb agreement', 'A singular subject adds -s: my brother goes, the teacher speaks.',
    (m, det, noun, verb) => {
      const v = verbOf(verb);
      return v ? `${det} ${noun} ${v.third}` : m;
    }, hits);
  t = sub(t, new RegExp(`\\b(my|his|her|their|our|your|the|this|that) (${altOf(ROLES)}) (are|were|have|do|don't)\\b`, 'gi'),
    'Subject–verb agreement', 'A singular subject takes is/was/has/does: my brother is, the teacher has.',
    (_m, det, noun, verb) => `${det} ${noun} ${({ are: 'is', were: 'was', have: 'has', do: 'does', "don't": "doesn't" } as Record<string, string>)[verb.toLowerCase()]}`, hits);
  t = sub(t, new RegExp(`\\b(students|teachers|people|children|friends|parents|brothers|sisters|cousins|neighbours|neighbors|visitors|tourists|players|members|workers|farmers|drivers|officers|men|women|boys|girls) (${THIRD_ALT}|is|was|has|does|doesn't)\\b`, 'gi'),
    'Subject–verb agreement', 'A plural subject takes the base verb: students go, people are, children have.',
    (m, noun, verb, offset, full) => {
      if (/\bone of (my|his|her|their|our|your|the)\s*$/i.test(full.slice(0, offset))) return m; // one of my friends lives
      const map: Record<string, string> = { is: 'are', was: 'were', has: 'have', does: 'do', "doesn't": "don't" };
      return `${noun} ${map[verb.toLowerCase()] || verbOf(verb)?.base || verb}`;
    }, hits);

  t = sub(t, new RegExp(`\\b(each|every) (${SINGULAR_NOUN_ALT}) (have|do|don't|are|were)\\b`, 'gi'),
    'Subject–verb agreement', 'Each/every + singular noun takes has/does/is: each student has, every day is.',
    (_m, q, noun, verb) => `${q} ${noun} ${({ have: 'has', do: 'does', "don't": "doesn't", are: 'is', were: 'was' } as Record<string, string>)[verb.toLowerCase()]}`, hits);
  t = sub(t, new RegExp(`\\b(each|every) (${SINGULAR_NOUN_ALT}) (${BASE_ALT})\\b`, 'gi'),
    'Subject–verb agreement', 'Each/every + singular noun adds -s: each student studies.',
    (m, q, noun, verb) => { const v = verbOf(verb); return v ? `${q} ${noun} ${v.third}` : m; }, hits);
  t = sub(t, /\bone of (my|his|her|their|our|your|the) (\w+) (are|were|have|do|don't)\b/gi,
    'Subject–verb agreement', '"One of my friends is…" — the subject is "one", singular.',
    (_m, det, noun, verb) => `one of ${det} ${noun} ${({ are: 'is', were: 'was', have: 'has', do: 'does', "don't": "doesn't" } as Record<string, string>)[verb.toLowerCase()]}`, hits);

  // Double subject: "My mother she cooks…"
  t = sub(t, new RegExp(`\\b(my|his|her|their|our|your|the) (${altOf(ROLES)}),? (he|she|it|they) (${THIRD_ALT}|${BASE_ALT}|is|was|has|are|were|have)\\b`, 'gi'),
    'Double subject', 'One subject is enough: my mother cooks (not my mother she cooks).',
    (_m, det, noun, _pron, verb) => `${det} ${noun} ${verb}`, hits);
  // "I very like football" / adverb before be
  t = sub(t, new RegExp(`\\b(I|you|we|they|he|she|it) very (${BASE_ALT})\\b`, 'gi'),
    'Adverb position', '"Very" cannot sit before a verb: I really like it / I like it very much.',
    (_m, subj, verb) => `${subj} really ${verb}`, hits);
  t = sub(t, /\b(I|you|we|they|he|she|it) (always|often|usually|sometimes|never|rarely|seldom) (am|is|are|was|were)\b/gi,
    'Adverb position', 'Frequency adverbs go after "be": I am always late, she is often busy.',
    (_m, subj, adv, be) => `${subj} ${be} ${adv}`, hits);
  // "speaks English very good" -> very well
  t = sub(t, /\b(speak|speaks|spoke|play|plays|sing|sings|dance|dances|cook|cooks|write|writes|read|reads|work|works|study|studies|drive|drives|swim|swims|draw|draws|teach|teaches) (english )?(very )?good\b/gi,
    '"Good" for "well"', 'After a verb use the adverb "well": she speaks English very well. ("Good" describes a noun: good English.)',
    (_m, verb, lang) => `${verb} ${lang || ''}very well`, hits);
  // purpose "for improve" -> "to improve"
  t = sub(t, /\bfor (improve|learn|study|practise|practice|get|become|make|save|earn|pass|win|buy|visit|see|meet|achieve|develop|build|find) (my|your|his|her|their|our|a|an|the|english|money|good|better|more)\b/gi,
    'Purpose: "to", not "for"', 'Purpose takes "to": I study to improve my speaking. ("For" + noun/-ing: for my future, for improving.)',
    (_m, verb, next) => `to ${verb} ${next}`, hits);
  // -ed / -ing adjectives
  t = sub(t, /\b(lesson|class|film|movie|book|story|subject|job|day|lecture|match|game) (is|was|are|were) (very |really |so )?(bored|interested|excited|surprised|confused|embarrassed|disappointed|tired)\b/gi,
    '-ed / -ing adjective', 'Things are boring/interesting (-ing); people feel bored/interested (-ed).',
    (_m, noun, be, intensifier, adj) => `${noun} ${be} ${intensifier || ''}${({ bored: 'boring', interested: 'interesting', excited: 'exciting', surprised: 'surprising', confused: 'confusing', embarrassed: 'embarrassing', disappointed: 'disappointing', tired: 'tiring' } as Record<string, string>)[adj.toLowerCase()]}`, hits);
  t = sub(t, /\b(feel|feels|felt|feeling) (very |really |so )?(boring|interesting|exciting|surprising|confusing|embarrassing|disappointing|tiring)\b/gi,
    '-ed / -ing adjective', 'People feel bored/interested (-ed); things are boring/interesting (-ing).',
    (_m, verb, intensifier, adj) => `${verb} ${intensifier || ''}${({ boring: 'bored', interesting: 'interested', exciting: 'excited', surprising: 'surprised', confusing: 'confused', embarrassing: 'embarrassed', disappointing: 'disappointed', tiring: 'tired' } as Record<string, string>)[adj.toLowerCase()]}`, hits);

  // --- Negation ---------------------------------------------------------------
  t = sub(t, new RegExp(`\\b(I|you|we|they) (no|not) (${BASE_ALT})\\b`, 'gi'),
    'Negative form', 'Negatives need don\'t/doesn\'t: I don\'t know, they don\'t go.',
    (_m, subj, _neg, verb) => `${subj} don't ${verb}`, hits);
  t = sub(t, new RegExp(`\\b(he|she|it) (no|not) (${BASE_ALT}|${THIRD_ALT})\\b`, 'gi'),
    'Negative form', 'Negatives need doesn\'t: he doesn\'t know, she doesn\'t go.',
    (_m, subj, _neg, verb) => `${subj} doesn't ${verbOf(verb)?.base || verb}`, hits);
  t = sub(t, /\b(don't|doesn't|didn't|can't|cannot|couldn't|won't|isn't|aren't|wasn't|weren't|haven't|hasn't) ((?:\w+ ){0,3}?)(nothing|nobody|nowhere|never)\b/gi,
    'Double negative', 'One negative is enough: I don\'t know anything (not nothing), he doesn\'t tell anybody.',
    (m, aux, middle, neg) => {
      if (neg.toLowerCase() === 'never') return m; // "don't ever" handled by ear; leave never
      const map: Record<string, string> = { nothing: 'anything', nobody: 'anybody', nowhere: 'anywhere' };
      return `${aux} ${middle}${map[neg.toLowerCase()]}`;
    }, hits);

  // --- Age --------------------------------------------------------------------
  t = sub(t, /\b(I|you|we|they) have (\d+) years old\b/gi, 'Age with "be"',
    'Age takes "be", not "have": I am 20 years old.',
    (_m, subj, age) => `${subj} ${subj.toLowerCase() === 'i' ? 'am' : 'are'} ${age} years old`, hits);
  t = sub(t, /\b(he|she|it) has (\d+) years old\b/gi, 'Age with "be"',
    'Age takes "be", not "have": she is 20 years old.',
    (_m, subj, age) => `${subj} is ${age} years old`, hits);
  t = sub(t, /\b(am|is|are) (\d+) years\b(?! old)/gi, 'Age expression',
    'Say the full form: I am 20 years old (or just I am 20).',
    (_m, be, age) => `${be} ${age} years old`, hits);

  // --- Question word order (sentence-initial only, not embedded questions) ----
  t = sub(t, /(^|[.!?]\s+)(where|what|why|when|how|who|which) (I|you|he|she|it|we|they) (am|is|are|was|were)\b/gi,
    'Question word order', 'Questions invert: Where are you? Why is he late? (not Where you are?)',
    (m, prefix, wh, subj, be, offset, full) => {
      const tail = full.slice(offset); const end = tail.search(/[.!?]/);
      if (end < 0 || tail[end] !== '?') return m;
      return `${prefix}${wh} ${be} ${subj}`;
    }, hits);
  t = sub(t, /(^|[.!?]\s+)(where|what|why|when|how|who|which) (I|you|he|she|it|we|they) did( (?:\w+))?/gi,
    'Question word order', 'Questions invert with did: What did you do? Where did he go?',
    (m, prefix, wh, subj, rest, offset, full) => {
      const tail = full.slice(offset); const end = tail.search(/[.!?]/);
      if (end < 0 || tail[end] !== '?') return m;
      const word = (rest || '').trim();
      if (word && verbOf(word) && kindsOf(word).has('base')) return `${prefix}${wh} did ${subj} ${word}`;
      return `${prefix}${wh} did ${subj} do${rest || ''}`;
    }, hits, (_m, out) => out.replace(/\s+(yesterday|today|tomorrow|last|next)\b.*$/i, ''));
  t = sub(t, /(^|[.!?]\s+)(where|what|why|when|how|who|which) (I|you|he|she|it|we|they) ([a-z]+)\b/gi,
    'Question word order', 'Questions need do/does: Where do you live? What does he want?',
    (m, prefix, wh, subj, verb, offset, full) => {
      const tail = full.slice(offset); const end = tail.search(/[.!?]/);
      if (end < 0 || tail[end] !== '?') return m;
      const v = verbOf(verb);
      if (!v || ['am', 'is', 'are', 'was', 'were', 'did'].includes(verb.toLowerCase())) return m;
      if (PAST_MARKER.test(tail) || (['past', 'pp'].some((k) => kindsOf(verb).has(k)) && !kindsOf(verb).has('base'))) {
        return `${prefix}${wh} did ${subj} ${v.base}`; // Where you went? -> Where did you go?
      }
      if (!['base', 'third'].some((k) => kindsOf(verb).has(k))) return m;
      const aux = /^(he|she|it)$/i.test(subj) ? 'does' : 'do';
      return `${prefix}${wh} ${aux} ${subj} ${v.base}`;
    }, hits);
  t = sub(t, /(^|[.!?]\s+)(how (?:many|much) [a-z]+) (I|you|he|she|it|we|they) ([a-z]+)\b/gi,
    'Question word order', 'Questions need do/does: How many students do you have?',
    (m, prefix, wh, subj, verb, offset, full) => {
      const tail = full.slice(offset); const end = tail.search(/[.!?]/);
      if (end < 0 || tail[end] !== '?') return m;
      const v = verbOf(verb);
      if (!v || !['base', 'third'].some((k) => kindsOf(verb).has(k))) return m;
      const aux = /^(he|she|it)$/i.test(subj) ? 'does' : 'do';
      return `${prefix}${wh} ${aux} ${subj} ${v.base}`;
    }, hits);
  t = sub(t, /\b(do|does) (I|you|he|she|it|we|they) (can|could|will|would|should|must)\b/gi,
    'Question word order', 'Modals invert directly: Can you swim? (not Do you can swim?)',
    (_m, _aux, subj, modal) => `${modal} ${subj}`, hits);

  // Final tidy: spacing, capitalisation, terminal punctuation (silent).
  t = t.replace(/\s+([,.!?;:])/g, '$1').replace(/([,.!?;:])([A-Za-z])/g, '$1 $2')
    .replace(/\.{2,}/g, '.').replace(/\s+/g, ' ').trim();
  t = t.replace(/\bi\b/g, 'I')
    .replace(/\b(english|bangla|bengali|dhaka|bangladesh|satkhira|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)\b/gi,
      (m) => m[0].toUpperCase() + m.slice(1).toLowerCase())
    .replace(/\bielts\b/gi, 'IELTS');
  t = t.replace(/(^|[.!?]\s+)([a-z])/g, (_m, prefix, ch) => `${prefix}${ch.toUpperCase()}`);
  if (t && !/[.!?]$/.test(t)) t += '.';
  return { text: t, hits };
}

const VOCAB_UPGRADES: Array<{ re: RegExp; upgrade: string }> = [
  { re: /\bvery important\b/i, upgrade: '"very important" → "crucial" or "essential"' },
  { re: /\bvery good\b/i, upgrade: '"very good" → "excellent"' },
  { re: /\bvery bad\b/i, upgrade: '"very bad" → "terrible" or "harmful"' },
  { re: /\bvery big\b/i, upgrade: '"very big" → "enormous" or "significant"' },
  { re: /\bvery happy\b/i, upgrade: '"very happy" → "delighted"' },
  { re: /\ba lot of\b/i, upgrade: '"a lot of" → "many" (countable) or "much" (uncountable)' },
  { re: /\bi think\b/i, upgrade: '"I think" → "In my view" (once per answer is enough)' },
  { re: /\bgood for\b/i, upgrade: '"good for" → "beneficial for"' },
  { re: /\bbad for\b/i, upgrade: '"bad for" → "harmful to"' },
  { re: /\bmany people\b/i, upgrade: '"many people" → "a large proportion of people"' },
  { re: /\bget better\b/i, upgrade: '"get better" → "improve"' },
  { re: /\bthings\b/i, upgrade: '"things" → name it precisely: "factors", "aspects", "items"' }
];

/** First corrected sentences, cut at a sentence/clause boundary — never mid-word. */
function betterSentenceFrom(cleaned: string): string {
  const sentences = cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
  let out = '';
  for (const s of sentences) {
    if (out && (out.length + 1 + s.length) > 560) break;
    out = out ? `${out} ${s}` : s;
    if (out.length > 360) break;
  }
  if (out.length > 560) {
    const clause = out.slice(0, 560);
    const cut = Math.max(clause.lastIndexOf(';'), clause.lastIndexOf(','), clause.lastIndexOf(' and '), clause.lastIndexOf(' but '));
    out = (cut > 160 ? clause.slice(0, cut) : clause.slice(0, clause.lastIndexOf(' '))).replace(/[,;:]$/, '') + '.';
  }
  return out;
}

const MODEL_LEXICAL_UPGRADES: Array<[RegExp, string]> = [
  [/\bvery important\b/gi, 'crucial'],
  [/\bvery good\b/gi, 'excellent'],
  [/\bvery bad\b/gi, 'harmful'],
  [/\bvery big\b/gi, 'significant'],
  [/\bvery happy\b/gi, 'delighted'],
  [/\bgood for\b/gi, 'beneficial for'],
  [/\bbad for\b/gi, 'harmful to'],
  [/\bget better\b/gi, 'improve'],
  [/\ba lot of people\b/gi, 'a large proportion of people'],
  [/\bmany people\b/gi, 'a large proportion of people'],
  [/\bin my opinion,?\s+I think\b/gi, 'In my view,'],
  [/\bI think that\b/gi, 'In my view,'],
];

/**
 * Deterministic fallback model: the learner's own corrected answer,
 * lexically upgraded and labelled for the requested Band 7–8 target.
 * It never turns partner praise into the model, never switches to
 * second person, and never invents a personal example the learner did
 * not give. The live AI partner does the fuller semantic rewrite; this
 * card must still be a usable first-person model when the call falls
 * back to chat.
 */
function modelAnswerFrom(cleaned: string, _modelBand: number): string {
  let model = betterSentenceFrom(cleaned);
  for (const [re, replacement] of MODEL_LEXICAL_UPGRADES) {
    model = model.replace(re, (match) =>
      /^[A-Z]/.test(match)
        ? replacement[0].toUpperCase() + replacement.slice(1)
        : replacement
    );
  }
  return model.replace(/\s+/g, ' ').trim();
}

export function correctAnswer(
  partner: SpeakingPartner,
  answer: string,
  hadAudio: boolean,
  durationSeconds?: number,
  targetBand?: number | null
): PartnerCorrection {
  const modelBand = normalizePartnerModelBand(targetBand);
  const analysis = analyzeSpeakingTranscript(answer, durationSeconds);
  const { text: cleaned, hits } = cleanAnswer(answer);
  // Dedupe identical fixes; keep at most two examples per issue type, eight total.
  // The better sentence always carries EVERY fix, even beyond the card list.
  const seen = new Set<string>();
  const perIssue = new Map<string, number>();
  const fixes: PartnerCorrection['fixes'] = [];
  for (const hit of hits) {
    const key = `${hit.issue}|${hit.better.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const count = perIssue.get(hit.issue) || 0;
    if (count >= 2 || fixes.length >= 8) continue;
    perIssue.set(hit.issue, count + 1);
    fixes.push(hit);
  }
  const rank = (issue: string) =>
    /past time|future time|verb|modal|participle|subject|negative|question|present perfect|extra "be"|missing "to"/i.test(issue) ? 0
    : /article|plural|singular|a \/ an|missing "the"|much|many|less|few|little|amount/i.test(issue) ? 1
    : /comparative|superlative|than|wordy|repeated|spelling/i.test(issue) ? 3 : 2;
  fixes.sort((a, b) => rank(a.issue) - rank(b.issue));
  const vocab = VOCAB_UPGRADES.find((v) => v.re.test(answer));
  const praiseByStyle: Record<SpeakingPartner['correctionStyle'], string> = {
    gentle: analysis.wordCount >= 40 ? 'Lovely, that flowed well.' : 'Good start — let\'s stretch it a little.',
    encouraging: analysis.wordCount >= 40 ? 'Yes! That was a proper answer.' : 'Nice try — now let\'s make it longer together.',
    direct: analysis.wordCount >= 40 ? 'Solid answer. Here is the upgrade.' : 'Too short for a strong band — extend it.',
    strict: analysis.wordCount >= 60 ? 'Acceptable length. Now precision.' : 'Insufficient development. An examiner needs more.'
  };
  const modelAnswer = modelAnswerFrom(cleaned, modelBand);
  const drillSentence = partnerDrillSentence(modelAnswer);
  const betterSentence =
    `Band ${modelBand.toFixed(1)} target model — say it like this: "${modelAnswer}"`;
  // A greeting ("hello", "hi, how are you") is not an exam answer: no
  // grammar lecture, no word-count scolding, no extension drill.
  const isGreetingOnly =
    analysis.wordCount <= 6 &&
    /^\s*(hi|hello|hey|assalamu alaikum|salam|good (morning|afternoon|evening))\b/i.test(answer) &&
    !/\b(because|i think|i live|i am from|my name)\b/i.test(answer);
  if (isGreetingOnly) {
    return {
      originalAnswer: answer,
      praise: 'Hello! Lovely to meet you.',
      fixes: [],
      vocabUpgrade: null,
      pronunciationTip: hadAudio
        ? 'Warm, clear greeting — keep that friendly tone.'
        : 'Tip: greetings sound best spoken aloud — try the call when you are ready.',
      betterSentence: null,
      modelAnswer: null,
      modelBand,
      drillSentence: null,
      drill: 'No drill for a greeting — just answer my first question in two or three sentences.',
      bandNote: 'Greetings are not scored — your band-relevant feedback starts with your first real answer.'
    };
  }
  return {
    originalAnswer: answer,
    praise: `${praiseByStyle[partner.correctionStyle]} (${analysis.wordCount} words${analysis.wordsPerMinute ? `, ${analysis.wordsPerMinute} wpm` : ''})`,
    fixes,
    vocabUpgrade: vocab ? vocab.upgrade : null,
    pronunciationTip: hadAudio
      ? (analysis.fillersPer100 > 4
        ? 'Pause silently instead of fillers — calm pauses sound confident and raise fluency.'
        : 'Stress the key words in each sentence and let your voice fall at full stops.')
      : 'Tip (typed answer, so no pronunciation judgement): read your better sentence aloud twice, stressing the key words.',
    betterSentence,
    modelAnswer,
    modelBand,
    drillSentence,
    drill: `Drill: repeat only this key sentence exactly: “${drillSentence}”`,
    bandNote: hadAudio
      ? `Model calibrated to your Band ${modelBand.toFixed(1)} target; it is not a score for your answer. A full Speaking band needs the scored mock with validated audio.`
      : `Model calibrated to your Band ${modelBand.toFixed(1)} target; no band is claimed from typed text — record your voice for band-relevant feedback, or use CD Exam Mock for a scored result.`
  };
}

// ---------------------------------------------------------------------------
// Follow-ups: always anchored to what the learner actually said. Specific
// topic hooks first (two variants each, never repeating one already asked),
// then a question built from the learner's own words, then — for very short
// answers — the topic of the question they were answering. No generic
// "Why do you think that is?" with no topic in it.
// ---------------------------------------------------------------------------
const FOLLOW_UP_HOOKS: Array<{ re: RegExp; qs: [string, string] }> = [
  { re: /\b(ielts|exam|band score|speaking test|writing task)\b/i, qs: ['Which part of the IELTS test do you find hardest, and how are you practising it?', 'What band score are you aiming for, and what will it help you do?'] },
  { re: /\b(cricket|football|soccer|badminton|tennis|volleyball|basketball|sport|sports|match|tournament)\b/i, qs: ['Do you play yourself, or mostly watch? Tell me about a match you still remember.', 'Who is your favourite player, and what makes them special?'] },
  { re: /\b(cook|cooking|biryani|rice|food|eat|eating|restaurant|breakfast|lunch|dinner|tea|coffee|fish|curry)\b/i, qs: ['Who taught you that, and could you cook it for a guest?', 'Is that food you eat every day, or only on special occasions?'] },
  { re: /\b(music|song|songs|sing|singing|singer|film|films|movie|movies|book|books|read|reading|novel|story|stories)\b/i, qs: ['Why does that appeal to you so much? Has your taste changed over time?', 'Can you recommend one to me — what should I listen to, watch or read first?'] },
  { re: /\b(family|mother|father|parents|sister|brother|husband|wife|son|daughter|grandmother|grandfather|uncle|aunt|cousin)\b/i, qs: ['How much time do you spend with them, and what do you enjoy doing together?', 'Who are you closest to in your family, and why?'] },
  { re: /\b(hometown|home town|my village|my town|my city|where i live|live in|comes? from|born in)\b/i, qs: ['What do you like most about living there — and what would you change?', 'If I visited for one day, where would you take me first?'] },
  { re: /\b(travel|travelling|traveling|trip|journey|visit|visited|tour|holiday|vacation|beach|sea|mountain|hill|river|cox'?s bazar|sylhet|chattogram|chittagong|khulna|rajshahi|barishal|rangpur|saint martin|sajek|bandarban)\b/i, qs: ['What was the most memorable moment of that trip? Paint me a picture.', 'Would you go back there, or try somewhere new next time? Why?'] },
  { re: /\b(work|job|office|business|career|boss|colleague|salary|company|shop|factory)\b/i, qs: ['What do you enjoy most about that work, and what is the hardest part?', 'Is that the job you always wanted, or did life take you there?'] },
  { re: /\b(study|studying|student|university|college|school|class|teacher|subject|degree|homework|lesson|library)\b/i, qs: ['How do you usually study — alone, or with friends? What works best for you?', 'Which subject do you enjoy most, and what makes it interesting?'] },
  { re: /\b(phone|internet|facebook|youtube|online|technology|computer|laptop|app|apps|social media|video|videos|game|games|gaming|free fire|pubg)\b/i, qs: ['Do you think that has made life better overall, or are there downsides?', 'How much time do you spend on it each day — and is that too much?'] },
  { re: /\b(health|healthy|exercise|gym|run|running|walk|walking|swim|swimming|yoga|sleep|doctor|hospital|ill|sick)\b/i, qs: ['How do you fit that into your day? Is it easy to keep the habit?', 'Do people in your area take health seriously, in your view?'] },
  { re: /\b(friend|friends|friendship)\b/i, qs: ['What makes a good friend, in your view?', 'How did you meet your closest friend?'] },
  { re: /\b(hobby|hobbies|garden|gardening|drawing|painting|photography|photo|photos|dance|dancing|fishing|chess|collect)\b/i, qs: ['How did you get started with that, and how often do you do it now?', 'What do you enjoy most about it — the calm, or the challenge?'] },
  { re: /\b(rain|weather|summer|winter|monsoon|hot|cold|season|flood)\b/i, qs: ['How does that weather change your daily routine?', 'Which season do you like best in Bangladesh, and why?'] },
  { re: /\b(bus|train|rickshaw|cng|traffic|road|journey to|commute|bicycle|motorbike|car)\b/i, qs: ['How long does that journey usually take you?', 'Is transport getting better or worse in your area?'] },
  { re: /\b(market|shopping|shop|buy|bought|price|taka|money|expensive|cheap)\b/i, qs: ['Do you enjoy shopping, or is it just something you have to do?', 'Have prices changed much recently where you live?'] },
  { re: /\b(childhood|when i was (a )?(child|young|small)|as a child|grew up)\b/i, qs: ['What do you miss most about that time?', 'How is life different for children now, compared with your childhood?'] },
  { re: /\b(dream|future|plan|plans|hope|goal|ambition|one day|someday|abroad|foreign)\b/i, qs: ['What is the first step you need to take towards that?', 'What might stop you, and how will you deal with it?'] },
  { re: /\b(eid|ramadan|festival|celebrate|celebration|wedding|birthday|pohela|boishakh)\b/i, qs: ['How does your family usually celebrate it?', 'What is your favourite memory of that celebration?'] },
  { re: /\b(morning|evening|night|wake|woke|routine|daily|every day|weekend|friday|saturday|sunday)\b/i, qs: ['Is that your usual routine, or was that day different?', 'What is the best part of your day, usually?'] },
  { re: /\b(english|bangla|language|languages|speak|speaking|vocabulary|grammar|pronunciation)\b/i, qs: ['What is the hardest thing about speaking English for you?', 'How do you practise English outside this app?'] },
  { re: /\b(home|house|flat|apartment|room|live|lives|living|neighbour|neighbor|area|district)\b/i, qs: ['What do you like about the area where you live?', 'Would you like to move somewhere else one day? Why?'] },
  { re: /\b(nature|tree|trees|flower|flowers|bird|birds|animal|animals|cat|dog|pet|environment|pollution|climate)\b/i, qs: ['Do you think people in Bangladesh protect nature enough?', 'Where is the most beautiful natural place you have seen?'] },
  { re: /\b(money|rich|poor|salary|income|save|saving|bank|bkash|nagad)\b/i, qs: ['Do you find it easy to save money, or does it disappear quickly?', 'What would you do first if you suddenly had a lot of money?'] }
];

const FOLLOW_UP_STOP = new Set(('the a an and or but if then so because although however i you he she it we they me him her us them my your his its our their mine yours this that these those is am are was were be been being have has had do does did will would can could shall should may might must to of in on at for with from by about as into over after before between through during without within per via not no yes very really just also too quite rather pretty much many more most less least own same other another each every any some all both few several such only over under again further once here there when where why how what which who whom whose am is are'.split(/\s+/)));

/** The learner's own topic phrase, for an anchored fallback question. */
function topicPhrase(answer: string): string | null {
  const cleaned = answer.replace(/[.!?,;:"]/g, ' ').replace(/\s+/g, ' ').trim();
  // "I like / love / enjoy / study / play … X" — X is the topic.
  const interest = cleaned.match(/\b(?:like|love|enjoy|prefer|hate|study|play|watch|read|learn|practise|practice|talk about|interested in)\s+(?:the\s+|a\s+|an\s+|to\s+)?([a-z][a-z'-]*(?:\s+[a-z][a-z'-]*)?)/i);
  if (interest) {
    const words = interest[1].split(/\s+/).filter((w) => !FOLLOW_UP_STOP.has(w.toLowerCase()));
    if (words.length) return words.join(' ');
  }
  // A capitalised name (place/person) mid-sentence.
  const proper = cleaned.match(/(?<=[a-z]\s)([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})?)/);
  if (proper && !FOLLOW_UP_STOP.has(proper[1].split(/\s+/)[0].toLowerCase())
    && !/^(what|where|when|why|how|who|which)$/i.test(proper[1])) return proper[1];
  // Longest content word — usually the subject they chose to mention.
  const words = cleaned.split(/\s+/)
    .map((w) => w.replace(/[^A-Za-z'-]/g, ''))
    .filter((w) => w.length >= 4 && !FOLLOW_UP_STOP.has(w.toLowerCase())
      && !verbOf(w) && !/^(yesterday|tomorrow|today|morning|evening|night|really|very|because|people|thing|things|something|anything|everything|nothing)$/i.test(w));
  if (!words.length) return null;
  return words.sort((a, b) => b.length - a.length)[0].toLowerCase();
}

function followUp(session: PartnerSession, answer: string): string {
  const asked = new Set(session.turns.filter((t) => t.role === 'partner').map((t) => t.text));
  const alreadyAsked = (q: string) => [...asked].some((text) => text.includes(q));
  // The learner's own words win; only a topic-free short answer ("Yes, I do.")
  // falls back to the topic of the question they were answering. Within the
  // answer, the earliest-mentioned topic is usually the main one — an
  // incidental later mention ("…and we ate food") must not hijack it.
  const lastQuestion = [...session.turns].reverse().find((t) => t.role === 'partner')?.text || '';
  const pickHook = (text: string) => {
    let best: { hook: typeof FOLLOW_UP_HOOKS[number]; match: RegExpMatchArray } | null = null;
    for (const hook of FOLLOW_UP_HOOKS) {
      const match = text.match(hook.re);
      if (match && match.index !== undefined && (!best || match.index < (best.match.index ?? Infinity))) {
        best = { hook, match };
      }
    }
    return best;
  };
  const picked = pickHook(answer) || pickHook(lastQuestion);
  if (picked) {
    const { hook, match } = picked;
    const fresh = hook.qs.find((q) => !alreadyAsked(q));
    if (fresh) return fresh;
    // Both variants asked: stay on this topic with an anchored question
    // instead of drifting to a side topic mentioned in passing.
    const word = match[0].toLowerCase();
    const anchored = [
      `Staying with ${word}: can you give me a specific example from your own life?`,
      `And ${word} — how has that changed for you over the years?`,
      `What would you change about ${word} if you could?`
    ];
    return anchored.find((q) => !alreadyAsked(q)) || anchored[0];
  }
  const topic = answer.trim().split(/\s+/).filter(Boolean).length >= 4 ? topicPhrase(answer) : null;
  const anchored = topic
    ? [
      `You mentioned ${topic} — tell me more about that. What do you like most about it?`,
      `Staying with ${topic}: can you give me a specific example from your own life?`,
      `And ${topic} — how has that changed for you over the years?`,
      `What would you change about ${topic} if you could?`
    ]
    : [
      'Can you give me a specific example from your own life?',
      'Tell me a little more — what happened, step by step?',
      'How did that make you feel at the time?'
    ];
  return anchored.find((q) => !alreadyAsked(q)) || anchored[0];
}

/**
 * Spoken praise rotates by turn so consecutive replies do not read
 * as the same template; the correction card keeps correctAnswer's
 * praise (with word count), the spoken line never reads "(42 words)".
 */
function spokenPraise(
  partner: SpeakingPartner,
  answer: string,
  userTurns: number,
  cardPraise: string
): string {
  if (/^Hello! Lovely to meet you\./.test(cardPraise)) return cardPraise;
  const words = answer.trim().split(/\s+/).filter(Boolean).length;
  const long = words >= (partner.correctionStyle === 'strict' ? 60 : 40);
  const variants: Record<SpeakingPartner['correctionStyle'], { long: string[]; short: string[] }> = {
    gentle: {
      long: ['Lovely, that flowed well.', 'That was clear and easy to follow.', 'Good — I could picture that as you spoke.'],
      short: ["Good start — let's stretch it a little.", 'Nice beginning — one more detail will lift it.', 'Thank you, that was clear. Let\'s build on it.']
    },
    encouraging: {
      long: ['Yes! That was a proper answer.', 'That had real detail in it — well done.', 'Strong answer, you kept it moving.'],
      short: ["Nice try — now let's make it longer together.", 'Good effort — add a reason and it grows.', 'That works; now give me the story behind it.']
    },
    direct: {
      long: ['Solid answer. Here is the upgrade.', 'Good structure. One upgrade now.', 'That covered it. Here is the sharper version.'],
      short: ['Too short for a strong band — extend it.', 'Brief. An examiner needs more than that.', 'Extend it: answer, reason, example.']
    },
    strict: {
      long: ['Acceptable length. Now precision.', 'Developed enough. Now we refine.', 'Adequate. Precision next.'],
      short: ['Insufficient development. An examiner needs more.', 'Too brief. Develop the point.', 'More substance, please — reasons and examples.']
    }
  };
  const pool = long ? variants[partner.correctionStyle].long : variants[partner.correctionStyle].short;
  return pool[userTurns % pool.length];
}

/**
 * Tips on request. When the learner asks "give me some tips" or
 * "how can I speak more fluently?", the partner stops the loop and
 * actually helps: three concrete, do-it-today tips for that topic
 * (rotated so asking twice does not repeat the same list), plus one
 * sentence to try out loud right now. If their last answer had a
 * fix, the first tip is that exact pattern — personal, not generic.
 */
const TIP_POOLS: Record<PartnerTipTopic, { tips: string[]; tryNow: string }> = {
  general: {
    tips: [
      'Use answer → reason → example. One short answer, then "because…", then a real example from your life — that alone makes answers sound a band higher.',
      'Do not memorise paragraphs. Examiners hear memorised answers instantly; your own ideas in simple, correct English score better.',
      'Record yourself for one minute a day and listen once. You will catch your own repeated mistakes faster than any teacher can.',
      'Steal the question\'s words, then paraphrase them: "Do you enjoy…?" → "Yes, I really enjoy it because…".',
      'Speak a little every day rather than a lot once a week — ten minutes daily beats two hours on Friday.',
    ],
    tryNow: 'I enjoy learning English because it opens up more opportunities for my future.',
  },
  fluency: {
    tips: [
      'Do not stop to fix yourself mid-sentence. Keep going and fix it next time — fluency is flow first, accuracy second.',
      'Buy thinking time like a native: "Well, let me think…", "That\'s a good question…" — silence feels longer to you than to the examiner.',
      'Speak in chunks, not word by word: pause between ideas, not inside them.',
      'If a word will not come, describe it: "the thing you use for…" — paraphrasing is a Band 7 skill, not a failure.',
      'Link your ideas out loud: firstly, on top of that, having said that, in the end.',
    ],
    tryNow: 'Well, let me think — I would say technology has made learning much easier than before.',
  },
  grammar: {
    tips: [
      'Watch your verb tense with time words: yesterday/last week → past ("I went"), every day → present ("I go").',
      'Bangla has no a/the, so articles need conscious effort: "I am a student", "the market near my home".',
      'One sentence, one main verb. "Because I was tired, I went home" — not "Because I was tired, so I went home".',
      'After "discuss" there is no "about": discuss the problem, talk about the problem.',
      'Comparatives never double up: "easier" or "more difficult", never "more easier".',
    ],
    tryNow: 'Yesterday I went to the market because I needed some fresh vegetables for my family.',
  },
  vocabulary: {
    tips: [
      'Learn collocations, not single fancy words: "make a decision", "heavy traffic", "a wide range of" — that is what Band 7+ sounds like.',
      'Build five phrases per topic (education, technology, environment) and reuse them until they feel automatic.',
      'Replace "very good / very bad" with precise words: excellent, beneficial, harmful, challenging.',
      'Paraphrase instead of repeating the question: "children" → "youngsters", "important" → "essential".',
      'A natural common word beats a rare word used wrongly, every time.',
    ],
    tryNow: 'In my view, a wide range of skills is essential if you want to succeed in the modern workplace.',
  },
  pronunciation: {
    tips: [
      'Stress the content words and relax the small ones: "I WENT to the MARKET yesterday" — that rhythm is English.',
      'Finish your word endings, especially -s and -ed: "students", "worked". Examiners listen for them.',
      'Shadow a native speaker for 20 seconds a day: play, pause, copy the music of the sentence exactly.',
      'Slow down on long words and break them into parts: en-vi-ron-ment, go-vern-ment.',
      'Record one sentence, listen, re-record. Three takes of the same sentence fix more than an hour of theory.',
    ],
    tryNow: 'The environment is becoming a serious problem in many large cities around the world.',
  },
  ideas: {
    tips: [
      'Use opinion → reason → example → concession: "I think X, because Y. For example… Having said that…" — you will never run dry.',
      'Your own life in Bangladesh is a goldmine of examples: traffic in Dhaka, coaching classes, Eid, cricket, the rainy season.',
      'In Part 3, talk about society, not only yourself: "Many people…", "In general…", "Governments should…".',
      'If you truly have no opinion, say so and explore both sides — that is still a developed answer.',
      'Prepare idea banks, not scripts: three reasons for and against common topics like technology, education and cities.',
    ],
    tryNow: 'I think online learning is useful because students can study anywhere, although it can feel lonely at times.',
  },
  confidence: {
    tips: [
      'The examiner wants communication, not perfection. A clear answer with small mistakes beats a perfect sentence you never finish.',
      'Make your first sentence slow and simple. A calm start settles your nerves for the whole answer.',
      'Everyone gets stuck. Smile, say "Let me think…", and continue — examiners see it every day.',
      'Practise out loud, not in your head. Your mouth needs the training, not just your brain.',
      'You already speak Bangla fluently — you are not bad at languages, you are just building a second one.',
    ],
    tryNow: 'To be honest, I feel more confident when I practise speaking a little every day.',
  },
  band: {
    tips: [
      'Band 7 is clear, developed answers with some complex sentences and precise collocations — not rare words everywhere.',
      'Band 8 adds flexibility: paraphrasing naturally, conceding a point ("although…"), and very few errors that block meaning.',
      'Develop every answer: a one-sentence reply cannot show range, however correct it is.',
      'Accuracy and range together. Ten complex sentences full of errors score lower than varied sentences you control.',
      'Answer the exact question asked. A brilliant answer to a different question still loses marks.',
    ],
    tryNow: 'Although technology can be distracting, it has undoubtedly made education more accessible for students everywhere.',
  },
  part1: {
    tips: [
      'Part 1 wants two or three sentences: answer, then a reason or a small example. One word is too little, a speech is too much.',
      'Talk about yourself naturally — your home, your studies, your routine. Personal detail sounds fluent.',
      'Use present tenses for habits and past tenses for memories; Part 1 quietly tests both.',
      'Smile in your voice. Part 1 is a friendly chat, and relaxed answers flow better.',
      'If a question surprises you, buy a second: "Oh, let me think…" then answer simply.',
    ],
    tryNow: 'I live in a small town, and I like it because life there is calm and everyone knows each other.',
  },
  part2: {
    tips: [
      'Use your one minute for keywords only — who, where, when, why it mattered. Full sentences waste the minute.',
      'Tell it like a story: background, what happened, how you felt, and why you still remember it.',
      'Aim for the full two minutes. If you run dry, describe feelings, compare with now, or say what you would do differently.',
      'Cover every bullet on the cue card, but spend longest on the last one — that is where depth shows.',
      'Past tense for the story, present tense for your feelings now. That contrast sounds advanced.',
    ],
    tryNow: 'I would like to talk about a journey I took with my family, which I still remember very clearly.',
  },
  part3: {
    tips: [
      'Part 3 is a discussion: give a position, a reason, an example, and concede the other side — "Having said that…".',
      'Speak about people in general and society, not only your own experience.',
      'Compare past and future: "In the past…", "These days…", "In the future, I expect…".',
      'Use hedging language: "tend to", "in many cases", "it depends on…" — that is Band 7+ thinking out loud.',
      'If the examiner pushes back, stay calm and defend or adjust your view politely. That is the test working.',
    ],
    tryNow: 'In general, I think governments should invest more in education, although budgets are always limited.',
  },
};

export interface PartnerTips {
  topic: PartnerTipTopic;
  tips: string[];
  tryNow: string;
}

export function partnerTipsFor(opts: {
  request: string;
  mode?: PartnerMode;
  targetBand?: number;
  seed?: number;
  lastFix?: { issue: string; better: string; why: string } | null;
}): PartnerTips {
  let topic = parseTipTopic(opts.request);
  if (topic === 'general' && opts.mode && opts.mode !== 'free'
    && /\b(part|exam|test|speaking)\b/i.test(opts.request)) {
    topic = opts.mode;
  }
  const pool = TIP_POOLS[topic];
  const seed = Math.abs(opts.seed ?? 0);
  const tips = [0, 1, 2].map((i) => pool.tips[(seed + i) % pool.tips.length]);
  if (opts.lastFix && (topic === 'general' || topic === 'grammar')) {
    tips[0] = `From your own last answer, watch this one: say “${opts.lastFix.better}” — ${opts.lastFix.why}`;
  }
  if (topic === 'band' && opts.targetBand) {
    tips[0] = `For your Band ${opts.targetBand.toFixed(1)} target: ${tips[0].charAt(0).toLowerCase()}${tips[0].slice(1)}`;
  }
  return { topic, tips, tryNow: pool.tryNow };
}

/**
 * A short human reaction before the coaching, so replies sound like
 * a person who listened — not a marking machine reading a template.
 * Rotates by turn and matches the partner's correction style.
 */
function humanReaction(
  partner: SpeakingPartner,
  answer: string,
  userTurns: number
): string {
  const lower = answer.trim().toLowerCase();
  if (/^(no|nope|not really)\b/.test(lower)) return 'Fair enough — I see where you\'re coming from.';
  if (/^(yes|yeah|yep|of course)\b/.test(lower)) return 'Yeah, I can see that.';
  if (/\b(yesterday|last week|last year|when i was)\b/.test(lower)) {
    return 'Oh nice — I can picture that.';
  }
  const variants: Record<SpeakingPartner['correctionStyle'], string[]> = {
    gentle: ['Mm, I hear you.', 'Oh, that\'s a lovely way to put it.', 'Right — that makes sense to me.'],
    encouraging: ['Yeah, exactly — I get that.', 'Oh, I like that thinking.', 'See, that\'s a real point.'],
    direct: ['Fair point.', 'Right. Clear position.', 'Okay, that holds together.'],
    strict: ['Understood.', 'A clear position.', 'Noted.'],
  };
  const pool = variants[partner.correctionStyle];
  return pool[userTurns % pool.length];
}

/** One full exchange: user answer → fix → Band-target model → exact drill → next. */
export function partnerReply(
  session: PartnerSession,
  answer: string,
  opts: { hadAudio: boolean; durationSeconds?: number; targetBand?: number | null }
): { session: PartnerSession; correction: PartnerCorrection; partnerText: string } {
  const partner = getPartner(session.partnerId);
  const requestedBand = parseRequestedModelBand(answer);
  const targetBand = normalizePartnerModelBand(
    requestedBand ?? opts.targetBand ?? session.targetBand
  );
  const correction = correctAnswer(
    partner, answer, opts.hadAudio, opts.durationSeconds, targetBand
  );
  const intent = classifyPartnerUserTurn(answer);
  const lastCorrection = [...session.turns].reverse()
    .find((turn) => turn.role === 'user' && turn.correction)?.correction;
  const appendExchange = (
    partnerText: string,
    patch: Partial<PartnerSession> = {},
    userCorrection?: PartnerCorrection
  ): PartnerSession => ({
    ...session,
    targetBand,
    ...patch,
    turns: [
      ...session.turns,
      { role: 'user', text: answer, ...(userCorrection ? { correction: userCorrection } : {}) },
      { role: 'partner', text: partnerText }
    ]
  });

  // A complaint about the model is repaired, never corrected as an
  // answer and never skipped past. Regenerate from the learner's
  // previous idea at the requested/saved target band.
  if (intent === 'model-complaint') {
    const repaired = lastCorrection
      ? correctAnswer(
          partner,
          lastCorrection.originalAnswer,
          opts.hadAudio,
          opts.durationSeconds,
          targetBand
        )
      : correction;
    const partnerText = repaired.modelAnswer && repaired.drillSentence
      ? `You're right — sorry, that was my comment, not your model answer. Band ${repaired.modelBand.toFixed(1)} target model — say it like this: “${repaired.modelAnswer}” Now you try — repeat only this key sentence: “${repaired.drillSentence}”`
      : `You're right — sorry. Give me your answer once more and I will turn your own idea into a Band ${targetBand.toFixed(1)} target model.`;
    return {
      session: appendExchange(partnerText, {
        pendingDrill: repaired.drillSentence
          ? { sentence: repaired.drillSentence, attempts: 0, originalAnswer: repaired.originalAnswer }
          : null,
      }),
      correction: repaired,
      partnerText,
    };
  }

  if (intent === 'repeat-question') {
    const lastPartnerText = [...session.turns].reverse().find((t) => t.role === 'partner')?.text || '';
    const questions = lastPartnerText.match(/[^.!?]*\?/g)?.map((q) => q.trim()).filter(Boolean) || [];
    const lastQuestion = questions[questions.length - 1] || PARTNER_QUESTIONS[session.mode][session.questionIdx];
    const openers = [
      'Of course — here is the question again:',
      'No problem at all, let me ask that again:',
      'Sure — same question, nice and clear:',
    ];
    const userTurns = session.turns.filter((t) => t.role === 'user').length;
    const partnerText = `${openers[userTurns % openers.length]} ${lastQuestion}`;
    return { session: appendExchange(partnerText), correction, partnerText };
  }

  // Tips on request: stop the loop, actually help, then resume
  // exactly where the conversation left off. A tip request mid-drill
  // is never judged as a drill attempt and never uses up the repair.
  if (intent === 'tip-request') {
    const userTurns = session.turns.filter((t) => t.role === 'user').length;
    const { tips, tryNow } = partnerTipsFor({
      request: answer,
      mode: session.mode,
      targetBand,
      seed: userTurns,
      lastFix: lastCorrection?.fixes[0] || null,
    });
    const banglaAsk = /[\u0980-\u09FF]/.test(answer)
      || /\b(tips?\s+(dao|den)|kivabe|kibhabe|poramorsho)\b/i.test(answer);
    const openers = banglaAsk
      ? ['Thik ache, simple kore boli — here are three tips that actually help:']
      : [
          'Of course — happy to. Here are three tips that actually help:',
          'Good question — three tips that will genuinely move you forward:',
          'Sure, let\'s pause the questions for a second. Try these three tips:',
        ];
    const tipText = tips.map((tip, i) => `${i + 1}. ${tip}`).join(' ');
    let resume: string;
    if (session.pendingDrill) {
      resume = `Want to try one out loud? Say this: “${tryNow}” Then back to your drill sentence: “${session.pendingDrill.sentence}”`;
    } else {
      const lastPartnerText = [...session.turns].reverse().find((t) => t.role === 'partner')?.text || '';
      const questions = lastPartnerText.match(/[^.!?]*\?/g)?.map((q) => q.trim()).filter(Boolean) || [];
      const lastQuestion = questions[questions.length - 1];
      resume = lastQuestion
        ? `Try one in your next answer — here is that question again: ${lastQuestion}`
        : `Want to try one out loud? Say this: “${tryNow}”`;
    }
    const partnerText = `${openers[userTurns % openers.length]} ${tipText} ${resume}`;
    return {
      session: appendExchange(partnerText, {
        pendingDrill: session.pendingDrill ?? null,
      }),
      correction: lastCorrection || correction,
      partnerText,
    };
  }

  const chooseNextQuestion = (originalAnswer: string) => {
    const bank = PARTNER_QUESTIONS[session.mode];
    const userTurns = session.turns.filter((t) => t.role === 'user').length;
    const useFollowUp = session.mode === 'free' || userTurns % 2 === 0;
    const nextIdx = Math.min(session.questionIdx + 1, bank.length - 1);
    return {
      question: useFollowUp ? followUp(session, originalAnswer) : bank[nextIdx],
      questionIdx: useFollowUp ? session.questionIdx : nextIdx,
    };
  };

  // Drill repeats are judged against the exact key sentence. A
  // dropped tail is named word-for-word and repaired once; it is
  // never praised as correct and never treated as a fresh answer.
  if (session.pendingDrill) {
    const pending = session.pendingDrill;
    if (/^\s*(skip|next question|move on|let'?s move on)\b/i.test(answer)) {
      const next = chooseNextQuestion(pending.originalAnswer);
      const partnerText = `No problem at all — let's not get stuck on one sentence. ${next.question}`;
      return {
        session: appendExchange(partnerText, { pendingDrill: null, questionIdx: next.questionIdx }),
        correction: lastCorrection || correction,
        partnerText,
      };
    }
    const comparison = comparePartnerDrillAttempt(pending.repairSentence || pending.sentence, answer);
    if (comparison.status === 'exact') {
      const next = chooseNextQuestion(pending.originalAnswer);
      const bridges = [
        'Exact — every word was there.',
        'Exact — every word was there, nicely done.',
        'Exact — every word was there. See, you\'ve got this.',
      ];
      const turns = session.turns.filter((t) => t.role === 'user').length;
      const partnerText = `${bridges[turns % bridges.length]} Right, let's keep going — ${next.question}`;
      return {
        session: appendExchange(partnerText, { pendingDrill: null, questionIdx: next.questionIdx }),
        correction: lastCorrection || correction,
        partnerText,
      };
    }
    if (pending.attempts < 1) {
      const missing = comparison.missingWords.join(' ');
      const extra = comparison.extraWords.join(' ');
      const partnerText = comparison.status === 'incomplete'
        ? `Almost — you stopped before “${missing}”. Say only the ending: “${missing}.”`
        : `Not exact yet. You said: “${answer.trim()}”${missing ? ` Missing: “${missing}.”` : ''}${extra ? ` Extra: “${extra}.”` : ''} Repeat only this key sentence: “${pending.sentence}”`;
      return {
        session: appendExchange(partnerText, {
          pendingDrill: {
            ...pending,
            attempts: pending.attempts + 1,
            repairSentence: comparison.status === 'incomplete' ? missing : undefined,
          },
        }),
        correction: lastCorrection || correction,
        partnerText,
      };
    }
    const next = chooseNextQuestion(pending.originalAnswer);
    const partnerText = `Here is the exact key sentence once more: “${pending.sentence}” Don't worry about it — we'll come back to that pattern. ${next.question}`;
    return {
      session: appendExchange(partnerText, { pendingDrill: null, questionIdx: next.questionIdx }),
      correction: lastCorrection || correction,
      partnerText,
    };
  }

  if (intent === 'incomplete') {
    const partnerText = `No rush at all. Take your time — finish your thought. You were saying: “${answer.trim()}”`;
    return { session: appendExchange(partnerText), correction, partnerText };
  }

  const errorCounts = { ...session.errorCounts };
  for (const f of correction.fixes) errorCounts[f.issue] = (errorCounts[f.issue] || 0) + 1;
  const userTurns = session.turns.filter((t) => t.role === 'user').length;
  const greetingOnly =
    answer.trim().split(/\s+/).filter(Boolean).length <= 6 &&
    /^\s*(hi|hello|hey|assalamu alaikum|salam|good (morning|afternoon|evening))\b/i.test(answer) &&
    !/\b(because|i think|i live|i am from|my name)\b/i.test(answer);
  const praise = spokenPraise(partner, answer, userTurns, correction.praise);

  if (greetingOnly) {
    const bridges = ['So —', 'Right then —', 'Okay, let\'s start easy —'];
    const partnerText = `${praise} ${bridges[userTurns % bridges.length]} ${PARTNER_QUESTIONS[session.mode][session.questionIdx]}`;
    return {
      session: appendExchange(partnerText, { errorCounts, pendingDrill: null }, correction),
      correction,
      partnerText,
    };
  }

  const firstFix = correction.fixes[0];
  const fixIntros = ['One fix:', 'Just one fix:', 'Okay, one fix:', 'And one fix:'];
  const fixLine = firstFix
    ? `${fixIntros[userTurns % fixIntros.length]} ${firstFix.issue.toLowerCase()} — say “${firstFix.better}”.`
    : 'Honestly, your meaning was clear — here is a stronger version of your own answer.';
  const modelIntros = [
    `Band ${correction.modelBand.toFixed(1)} target model — say it like this:`,
    `Here's a Band ${correction.modelBand.toFixed(1)} target model — say it like this:`,
    `Try this Band ${correction.modelBand.toFixed(1)} target model — say it like this:`,
  ];
  const drillIntros = [
    'Now you try — repeat only this key sentence:',
    'Your turn — repeat only this key sentence:',
    'Okay, over to you — repeat only this key sentence:',
  ];
  const partnerText =
    `${humanReaction(partner, answer, userTurns)} ${praise} ${fixLine} ${modelIntros[userTurns % modelIntros.length]} “${correction.modelAnswer}” ` +
    `${drillIntros[userTurns % drillIntros.length]} “${correction.drillSentence}”`;

  return {
    session: appendExchange(partnerText, {
      errorCounts,
      pendingDrill: correction.drillSentence
        ? { sentence: correction.drillSentence, attempts: 0, originalAnswer: answer }
        : null,
      topicsMentioned: [...new Set([
        ...session.topicsMentioned,
        ...(topicPhrase(answer) ? [topicPhrase(answer)!] : []),
      ])],
    }, correction),
    correction,
    partnerText,
  };
}

export function sessionSummary(session: PartnerSession): string[] {
  const userTurns = session.turns.filter((t) => t.role === 'user' && t.correction);
  const totalWords = userTurns.reduce((a, t) => a + t.text.split(/\s+/).filter(Boolean).length, 0);
  const topErrors = Object.entries(session.errorCounts).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return [
    `${userTurns.length} answers, ${totalWords} words spoken/typed this session.`,
    topErrors.length
      ? `Watch these: ${topErrors.map(([k, c]) => `${k} ×${c}`).join('; ')}.`
      : 'No repeated grammar patterns flagged — keep extending answers.',
    'Next: retell your best answer with the better sentences, then try a stricter partner or Part 3.'
  ];
}
