/**
 * Barnaby Agent — the local brain under our customized Barnaby.
 *
 * Barnaby stays Barnaby: same character, poses, voice, flair and coach tone
 * (calm, sharp, honest, zero emojis, no hype, no guilt — see
 * src/prompts/barnabySystem.ts). This module only gives him agent behaviour:
 * intent detection, answers grounded in the learner's actual app data,
 * actionable next steps with real routes, lexical lookup against the app's
 * own decks, session follow-up memory, and hard suppression inside CD
 * exam/mock rooms.
 *
 * Grounding contract (never fabricate):
 * - Every number Barnaby states comes from the `BarnabyGrounding` snapshot
 *   the caller builds from the shared derivations (studentNumbers /
 *   activity / vault / vocab stores). This module reads no storage itself.
 * - Unknown band = "not assessed yet". No exam date = say so. No per-card
 *   vocab due dates exist in the app, so Barnaby never invents a due queue.
 * - A lexical term that is not in the supplied deck entries gets an honest
 *   "not in my deck" — never an invented definition.
 *
 * The local brain works standalone (offline / signed out). When the
 * auth-gated AI route is reachable, the drawer may still use it for open
 * walkthroughs, passing `buildBarnabyAgentContextForAi` so cloud answers
 * are grounded in the same facts and keep the same limits.
 */
import { getRouteBubbleTips, isCdExamPath } from '../components/barnaby/barnabyGuard';

export type BarnabySkill = 'listening' | 'reading' | 'writing' | 'speaking';

export const BARNABY_SKILLS: BarnabySkill[] = ['listening', 'reading', 'writing', 'speaking'];

const SKILL_LABEL: Record<BarnabySkill, string> = {
  listening: 'Listening',
  reading: 'Reading',
  writing: 'Writing',
  speaking: 'Speaking',
};

export interface BarnabyGrounding {
  userName?: string | null;
  /** Null = not assessed. Never substitute a guess. */
  overallBand: number | null;
  /** Null = learner has not set one. */
  targetBand: number | null;
  skillBands: Record<BarnabySkill, number | null>;
  /** Plain-words basis for the bands, e.g. "Based on 10-Min Diagnostic". */
  basisLabel?: string | null;
  hasBaseline: boolean;
  /** Free-text weakness label from existing derivations, if any. */
  topWeaknessLabel?: string | null;
  streakDays: number;
  activeToday: boolean;
  /** Explicitly logged minutes today — 0 means none logged, not "resting". */
  todayMinutes: number;
  weeklyXp: number;
  activeDaysLast30: number;
  mistakesDue: number;
  mistakesUnmastered: number;
  topMistakeSummary?: string | null;
  vocabMastered: number;
  vocabSaved: number;
  /** Breakdown so Daily Sprint's 20 and the deck count never disagree silently. */
  vocabMasteredDeck?: number;
  vocabMasteredDaily?: number;
  /** Null = no exam date set. Negative = date has passed. */
  daysUntilExam: number | null;
  examDate?: string | null;
  completedFullMocks: number;
  /** Current app route, for route-context tips and exam suppression. */
  route: string;
  /** True while a CD exam/mock overlay is running anywhere in the app. */
  globalExamActive?: boolean;
}

export type BarnabyActionKind = 'practice' | 'learn' | 'review' | 'progress' | 'plan';

export interface BarnabyAction {
  label: string;
  route: string;
  kind: BarnabyActionKind;
}

/** Every route Barnaby may ever send a learner to. All exist in the router. */
export const BARNABY_AGENT_ROUTES = [
  '/',
  '/practice',
  '/practice/listening',
  '/practice/reading',
  '/practice/writing',
  '/practice/speaking',
  '/practice/mock-tests',
  '/practice/sprint',
  '/learn/vocabulary',
  '/learn/idioms',
  '/learn/collocations',
  '/learn/phrases',
  '/learn/grammar',
  '/learn/spelling',
  '/learn/shadowing',
  '/learn/model-answers',
  '/learn/diagnostic',
  '/learn/study-plan',
  '/progress',
  '/progress/mistakes',
  '/profile',
] as const;

const VALID_ROUTES = new Set<string>(BARNABY_AGENT_ROUTES);

export function isValidBarnabyActionRoute(route: string): boolean {
  return VALID_ROUTES.has(route);
}

function action(label: string, route: string, kind: BarnabyActionKind): BarnabyAction {
  // Defensive: a typo'd route must never reach the UI as a dead button.
  return { label, route: VALID_ROUTES.has(route) ? route : '/practice', kind };
}

export type BarnabyIntent =
  | 'exam_suppressed'
  | 'greeting'
  | 'progress'
  | 'band_gap'
  | 'weak_skill'
  | 'streak'
  | 'mistakes'
  | 'vocab_status'
  | 'study_plan'
  | 'what_next'
  | 'lexical_lookup'
  | 'grammar'
  | 'skill_tip'
  | 'route_tip'
  | 'mock_or_drill'
  | 'motivation'
  | 'capabilities'
  | 'follow_up'
  | 'off_topic'
  | 'general_ielts';

export interface BarnabySessionMemory {
  lastIntent: BarnabyIntent | null;
  lastSkill: BarnabySkill | null;
  lastTerm: string | null;
  lastTopic: string | null;
  turnCount: number;
  /** Index of the last opener used, so Barnaby never loops the same line. */
  lastOpenerIndex: number;
}

export const EMPTY_BARNABY_MEMORY: BarnabySessionMemory = {
  lastIntent: null,
  lastSkill: null,
  lastTerm: null,
  lastTopic: null,
  turnCount: 0,
  lastOpenerIndex: -1,
};

export interface BarnabyLexicalEntry {
  term: string;
  kind: 'word' | 'idiom' | 'collocation' | 'phrase' | 'phrasal verb';
  meaning: string;
  meaningBn?: string | null;
  example?: string | null;
  level?: string | null;
  topic?: string | null;
}

export interface BarnabyAgentReply {
  text: string;
  intent: BarnabyIntent;
  actions: BarnabyAction[];
  memory: BarnabySessionMemory;
  suppressed: boolean;
  /** The exact grounded facts used, for transparency/debugging/tests. */
  groundedFacts: string[];
  /** True when the local brain fully answered; false = AI route may enrich. */
  answeredLocally: boolean;
}

/** CD exam/mock rooms: no help, no tips, no chat answers. Reuses barnabyGuard. */
export function isBarnabyExamSuppressed(route: string, globalExamActive?: boolean): boolean {
  return Boolean(globalExamActive) || isCdExamPath(route || '/');
}

/** Weakest assessed skill from real bands only; null when nothing assessed. */
export function deriveWeakestSkill(
  skillBands: Record<BarnabySkill, number | null>
): BarnabySkill | null {
  let weakest: BarnabySkill | null = null;
  let lowest = Infinity;
  for (const skill of BARNABY_SKILLS) {
    const band = skillBands[skill];
    if (typeof band === 'number' && Number.isFinite(band) && band > 0 && band < lowest) {
      lowest = band;
      weakest = skill;
    }
  }
  return weakest;
}

/** ALL skills tied at the lowest assessed band (never hide a tie). */
export function deriveWeakestSkills(
  skillBands: Record<BarnabySkill, number | null>
): BarnabySkill[] {
  let lowest = Infinity;
  for (const skill of BARNABY_SKILLS) {
    const band = skillBands[skill];
    if (typeof band === 'number' && Number.isFinite(band) && band > 0 && band < lowest) {
      lowest = band;
    }
  }
  if (!Number.isFinite(lowest)) return [];
  return BARNABY_SKILLS.filter((skill) => skillBands[skill] === lowest);
}

/** "Reading and Speaking (tied at Band 5.5)" / "Reading (Band 5.5)" / null. */
export function weakestSkillsLabel(g: BarnabyGrounding): string | null {
  const tied = deriveWeakestSkills(g.skillBands);
  if (tied.length === 0) return null;
  const band = g.skillBands[tied[0]]!;
  const names = tied.map((skill) => SKILL_LABEL[skill]);
  const joined =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return tied.length > 1
    ? `${joined} (tied weakest at Band ${band.toFixed(1)})`
    : `${joined} (Band ${band.toFixed(1)})`;
}

/** Overall/target state in one clause, e.g. "overall Band 6.5, target 7.5". */
export function overallTargetLabel(g: BarnabyGrounding): string {
  const overall =
    g.overallBand === null ? 'overall not assessed yet' : `overall Band ${g.overallBand.toFixed(1)}`;
  const target =
    g.targetBand === null ? 'no target set' : `target Band ${g.targetBand.toFixed(1)}`;
  return `${overall}, ${target}`;
}

export function normalizeBarnabyTerm(term: string): string {
  return (term || '')
    .toLowerCase()
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/[^a-z0-9 ]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Look a term up in the app's lexical decks. Exact normalized match first,
 * then a unique prefix match ("predicamen" -> "predicament"). Returns null
 * rather than guessing when the term is not in the deck.
 */
export function lookupLexical(
  term: string,
  entries: readonly BarnabyLexicalEntry[]
): BarnabyLexicalEntry | null {
  const needle = normalizeBarnabyTerm(term);
  if (!needle || entries.length === 0) return null;
  for (const entry of entries) {
    if (normalizeBarnabyTerm(entry.term) === needle) return entry;
  }
  if (needle.length >= 5) {
    const prefixMatches = entries.filter((e) =>
      normalizeBarnabyTerm(e.term).startsWith(needle)
    );
    if (prefixMatches.length === 1) return prefixMatches[0];
  }
  return null;
}

const LEXICAL_PATTERNS: RegExp[] = [
  /what (?:does|do) ["'“]?(.+?)["'”]? mean/i,
  /meaning of ["'“]?(.+?)["'”]?(?:\?|$)/i,
  /(?:define|definition of) ["'“]?(.+?)["'”]?(?:\?|$)/i,
  /(?:explain|teach me) (?:the )?(?:word|idiom|phrase|collocation) ["'“]?(.+?)["'”]?(?:\?|$)/i,
  /how (?:do i|to) use ["'“]?(.+?)["'”]? in a sentence/i,
  /use ["'“](.+?)["'”] in a sentence/i,
  /["'“]([^"'”]{2,60})["'”]\s*(?:meaning|means|definition)?\s*\??$/i,
];

export function extractLexicalTerm(message: string): string | null {
  const text = (message || '').trim();
  for (const pattern of LEXICAL_PATTERNS) {
    const match = text.match(pattern);
    if (match?.[1]) {
      const term = match[1].replace(/[?.!,]+$/, '').trim();
      // Guard against swallowing a whole question as a "term".
      if (term && term.split(/\s+/).length <= 6) return term;
    }
  }
  return null;
}

function detectSkillMention(lower: string): BarnabySkill | null {
  for (const skill of BARNABY_SKILLS) {
    if (new RegExp(`\\b${skill}\\b`).test(lower)) return skill;
  }
  if (/\bessay|task 1|task 2\b/.test(lower)) return 'writing';
  if (/\bcue card|fluency\b/.test(lower)) return 'speaking';
  return null;
}

export interface BarnabyIntentResult {
  intent: BarnabyIntent;
  skill: BarnabySkill | null;
  term: string | null;
}

export function detectBarnabyIntent(
  message: string,
  memory: BarnabySessionMemory = EMPTY_BARNABY_MEMORY
): BarnabyIntentResult {
  const lower = ` ${(message || '').toLowerCase().trim()} `;
  const skill = detectSkillMention(lower);
  const term = extractLexicalTerm(message || '');

  if (term) return { intent: 'lexical_lookup', skill, term };
  if (/^\s*(hi|hello|hey|salam|assalamu|good (morning|afternoon|evening))\b/.test(lower) && lower.trim().split(/\s+/).length <= 5) {
    return { intent: 'greeting', skill, term: null };
  }
  if (/\b(what can you do|who are you|your limits|can you grade|help me with what)\b/.test(lower)) {
    return { intent: 'capabilities', skill, term: null };
  }
  // Short follow-ups lean on session memory ("and then?", "why?", "more").
  if (
    memory.lastIntent &&
    /^\s*(and then|then what|why|how so|more|go on|continue|example( please)?|another example|what about (it|that)|ok(ay)?,? (and|then)|next)\b/.test(lower) &&
    lower.trim().split(/\s+/).length <= 6
  ) {
    return { intent: 'follow_up', skill: skill ?? memory.lastSkill, term: memory.lastTerm };
  }
  if (/\b(study plan|plan my|plan for|minute plan|schedule|routine|how many days|days (left|until|to)|exam date|countdown)\b/.test(lower)) {
    return { intent: 'study_plan', skill, term: null };
  }
  if (/\b(what should i (do|study|practice)|what next|where (do i|to) start|start (today|now)|today'?s (plan|task|study))\b/.test(lower)) {
    return { intent: 'what_next', skill, term: null };
  }
  if (/\b(mock|full test)\b/.test(lower) && /\b(should|take|do|or|next|ready)\b/.test(lower)) {
    return { intent: 'mock_or_drill', skill, term: null };
  }
  if (/\b(weak|weakest|worst|improve|raise|move up|0\.5|half band)\b/.test(lower) && (skill || /\b(skill|weak|weakest)\b/.test(lower))) {
    return { intent: 'weak_skill', skill, term: null };
  }
  if (/\b(my band|current band|overall|progress|how am i doing|my score|readiness|assessed)\b/.test(lower)) {
    return { intent: 'progress', skill, term: null };
  }
  if (/\b(target|gap|reach band|get band|need band|how far)\b/.test(lower)) {
    return { intent: 'band_gap', skill, term: null };
  }
  if (/\b(streak|xp|minutes|active days|studied today)\b/.test(lower)) {
    return { intent: 'streak', skill, term: null };
  }
  if (/\b(mistake|mistakes|vault|wrong answers|review due|due for review)\b/.test(lower)) {
    return { intent: 'mistakes', skill, term: null };
  }
  if ((/\b(vocab|vocabulary|deck|idioms?|collocations?|phrases?)\b/.test(lower) ||
       /\bwords?\b[^.]*\b(mastered|saved|due|left)\b/.test(lower) ||
       /\b(mastered|saved)\b[^.]*\bwords?\b/.test(lower)) &&
      /\b(how many|due|mastered|saved|status|left|review|which deck|deck helps)\b/.test(lower)) {
    return { intent: 'vocab_status', skill, term: null };
  }
  if (/\b(tired|overwhelmed|stressed|give up|no motivation|motivat|burned out|burnt out|exhausted|anxious)\b/.test(lower)) {
    return { intent: 'motivation', skill, term: null };
  }
  if (/\b(grammar|article|conditional|passive|relative clause|present perfect|past simple|subject.verb|comparative|linker|cohesion|tense)\b/.test(lower)) {
    return { intent: 'grammar', skill, term: null };
  }
  if (/\b(this (page|screen)|here|what is this)\b/.test(lower)) {
    return { intent: 'route_tip', skill, term: null };
  }
  if (skill && /\b(tip|tips|advice|strategy|how|improve|better|help)\b/.test(lower)) {
    return { intent: 'skill_tip', skill, term: null };
  }
  if (/\b(ielts|band|reading|listening|writing|speaking|essay|passage|true false|not given|tfng|paraphrase)\b/.test(lower)) {
    return { intent: 'general_ielts', skill, term: null };
  }
  return { intent: 'off_topic', skill, term: null };
}

// ---------------------------------------------------------------------------
// Barnaby's voice: varied, calm, coach-like. Deterministic pick from
// (message, turn) so replies vary turn to turn but tests stay stable, and
// the previous opener is never repeated back-to-back.
// ---------------------------------------------------------------------------

const OPENERS: Record<string, string[]> = {
  progress: [
    'Right — let us look at what your record actually says.',
    'Paws on the data first, opinions second.',
    'Here is your honest picture, straight from your tracked work.',
    'No guessing from me. This is what is on your record.',
  ],
  plan: [
    'Let us build this around your real weak point, not a generic timetable.',
    'A plan only works if it fits your actual days. Here is yours.',
    'Steady and specific beats long and vague. Try this shape.',
  ],
  next: [
    'One clear next step, in the right order.',
    'If I were pacing your session today, I would start here.',
    'Small, finished, and pointed at your weak spot — that is the move.',
  ],
  redirect: [
    'That sits outside my study desk, so let me pull us back to your band.',
    'I will leave that one to the wider world. Your next mark is in here.',
    'Not my department — but this next step is.',
  ],
  encouragement: [
    'Slow down with me for a second. Small still counts.',
    'No guilt from this corner. We just make today smaller.',
    'Tired is information, not failure. Let us shrink the task.',
  ],
};

function pickOpener(pool: string[], seedText: string, memory: BarnabySessionMemory): { text: string; index: number } {
  let hash = memory.turnCount * 31;
  for (let i = 0; i < seedText.length; i += 1) hash = (hash * 33 + seedText.charCodeAt(i)) >>> 0;
  let index = hash % pool.length;
  if (pool.length > 1 && index === memory.lastOpenerIndex) index = (index + 1) % pool.length;
  return { text: pool[index], index };
}

function fmtBand(band: number | null): string {
  return band === null ? 'not assessed yet' : `Band ${band.toFixed(1)}`;
}

function skillBandLines(g: BarnabyGrounding): string {
  return BARNABY_SKILLS.map(
    (s) => `${SKILL_LABEL[s]} ${g.skillBands[s] === null ? 'not assessed' : g.skillBands[s]!.toFixed(1)}`
  ).join(' · ');
}

function practiceAction(skill: BarnabySkill | null): BarnabyAction {
  return skill
    ? action(`Practice ${SKILL_LABEL[skill]}`, `/practice/${skill}`, 'practice')
    : action('Open Practice', '/practice', 'practice');
}

function weakSkillOf(g: BarnabyGrounding): BarnabySkill | null {
  return deriveWeakestSkill(g.skillBands);
}

const SKILL_TIPS: Record<BarnabySkill, string[]> = {
  listening: [
    'Listen for the correction, not the first number you hear — speakers revise themselves, and the revised detail is the answer.',
    'Use the pause before each section to predict what kind of word fits each gap: a name, a number, or a noun.',
    'Watch signposts like "however" and "actually" — they usually mark where the real answer replaces the trap.',
  ],
  reading: [
    'IELTS Reading rewards paraphrase recognition: the passage rarely repeats the question words, it rewords them.',
    'False means the passage contradicts the claim; Not Given means the passage simply never says it. That distinction is worth marks.',
    'For matching headings, read the first and last sentence of each paragraph before reading the whole thing.',
  ],
  writing: [
    'A clear overview in Task 1 — the main trend in your own words — protects your Task Achievement band before details even start.',
    'One accurate complex sentence beats three risky ones. Range matters, but accuracy is what examiners can reward.',
    'Spend your final two minutes only on subject-verb agreement and clause punctuation. Those slips are cheap to fix.',
  ],
  speaking: [
    'Extend every answer with a reason and a short example: answer, because, for instance. That structure carries fluency.',
    'In Part 2, tell it in time order — beginning, middle, end — so you never stall searching for what comes next.',
    'A natural collocation you own beats a rare word you are guessing at. Precision reads as higher band.',
  ],
};

const GRAMMAR_LESSONS: Array<{ keys: RegExp; title: string; body: string }> = [
  {
    keys: /\barticle|a\/an|the\b.*\b(use|when)\b/,
    title: 'Articles',
    body: 'Use "a/an" for one countable thing mentioned for the first time, "the" when both you and the reader know which one, and no article for general plural or uncountable ideas: "Cars pollute cities" but "The car outside is electric." In Task 2, most band losses come from adding "the" before general nouns like "the society" or "the education".',
  },
  {
    keys: /\bconditional|if clause\b/,
    title: 'Conditionals',
    body: 'For real future possibilities use first conditional: "If governments invest in rail, emissions will fall." For imagined or unlikely situations use second: "If rail were cheaper, more people would switch." Mixing them — "If governments will invest" — is the classic slip. One clean conditional per paragraph shows range safely.',
  },
  {
    keys: /\bpassive\b/,
    title: 'Passive voice',
    body: 'Task 1 loves the passive for processes: "The beans are dried, then roasted." Form it as be + past participle, and keep the tense on "be": "was built", "are produced", "will be completed". Use it when the doer is unknown or unimportant — not in every sentence.',
  },
  {
    keys: /\brelative clause|which|who\b.*\bclause\b/,
    title: 'Relative clauses',
    body: 'A relative clause adds detail without a new sentence: "Cities, which house most jobs, attract young workers." Use "who" for people, "which" for things, and commas when the detail is extra rather than essential. That comma pair is exactly what examiners scan for.',
  },
  {
    keys: /\bpresent perfect|past simple|has been|have been\b/,
    title: 'Present perfect vs past simple',
    body: 'Past simple is finished time: "Emissions rose in 2019." Present perfect connects past to now: "Emissions have risen since 2019." If your sentence names a finished time (yesterday, in 2019, last year), present perfect is wrong. That one check fixes most tense errors I see.',
  },
  {
    keys: /\bsubject.verb|agreement|singular|plural\b.*\bverb\b/,
    title: 'Subject-verb agreement',
    body: 'Find the real subject, ignoring words in between: "The number of cars is rising" (number = singular) but "A number of cars are parked outside" (a number of = several). Check this in your final two minutes — it is the cheapest accuracy you can buy back.',
  },
  {
    keys: /\bcomparative|more than|er than\b/,
    title: 'Comparatives',
    body: 'Short adjectives take -er ("higher", "faster"), longer ones take "more" ("more expensive"), and never both. For Task 1 trends, pair the comparative with data: "roughly twice as high as" and "slightly lower than" read as precise, band-worthy comparisons.',
  },
  {
    keys: /\blinker|cohesion|cohesive|however|moreover\b/,
    title: 'Cohesion without the robot voice',
    body: 'Examiners penalise mechanical linking — "Firstly, Secondly, In conclusion" in every essay. Use linkers only where the logic genuinely turns: "however" for contrast, "as a result" for consequence, and let pronoun reference ("this trend", "such measures") carry the rest.',
  },
];

export interface BarnabyAnswerInput {
  message: string;
  grounding: BarnabyGrounding;
  memory?: BarnabySessionMemory;
  /** Deck entries for lexical lookup; omit/empty = honest "deck not loaded". */
  lexicalEntries?: readonly BarnabyLexicalEntry[];
}

/**
 * Answer as Barnaby, locally. Always returns a reply (the local brain is
 * the graceful fallback when the AI route is offline or signed out).
 * `answeredLocally: false` marks open questions where the AI route, when
 * reachable, may give a richer walkthrough — the local text still stands
 * on its own if it cannot.
 */
export function answerAsBarnaby(input: BarnabyAnswerInput): BarnabyAgentReply {
  const g = input.grounding;
  const memory = input.memory ?? EMPTY_BARNABY_MEMORY;
  const message = (input.message || '').trim();
  const nextMemory: BarnabySessionMemory = {
    ...memory,
    turnCount: memory.turnCount + 1,
  };
  const facts: string[] = [];
  const finish = (
    intent: BarnabyIntent,
    text: string,
    actions: BarnabyAction[],
    opts: { suppressed?: boolean; answeredLocally?: boolean; skill?: BarnabySkill | null; term?: string | null; topic?: string | null; openerIndex?: number } = {}
  ): BarnabyAgentReply => ({
    text,
    intent,
    actions: actions.filter((a) => isValidBarnabyActionRoute(a.route)).slice(0, 3),
    suppressed: Boolean(opts.suppressed),
    answeredLocally: opts.answeredLocally ?? true,
    groundedFacts: facts,
    memory: {
      ...nextMemory,
      lastIntent: intent,
      lastSkill: opts.skill !== undefined ? opts.skill : nextMemory.lastSkill,
      lastTerm: opts.term !== undefined ? opts.term : nextMemory.lastTerm,
      lastTopic: opts.topic !== undefined ? opts.topic : nextMemory.lastTopic,
      lastOpenerIndex: opts.openerIndex ?? nextMemory.lastOpenerIndex,
    },
  });

  // Exam integrity first: inside a CD exam/mock room Barnaby says nothing
  // that could help — no tips, no answers, no actions into practice help.
  if (isBarnabyExamSuppressed(g.route, g.globalExamActive)) {
    return finish(
      'exam_suppressed',
      'I stay quiet inside exam rooms — no hints from me while the clock is running, just like the real test. Finish this sitting, and I will go through every mistake with you afterwards.',
      [],
      { suppressed: true }
    );
  }

  const { intent, skill, term } = detectBarnabyIntent(message, memory);
  const weakest = weakSkillOf(g);
  const firstName = (g.userName || '').trim().split(/\s+/)[0] || null;

  switch (intent) {
    case 'greeting': {
      const fact = g.mistakesDue > 0
        ? `You have ${g.mistakesDue} mistake${g.mistakesDue === 1 ? '' : 's'} due for review — a good first win today.`
        : g.overallBand !== null
          ? `Your tracked overall is ${fmtBand(g.overallBand)}${g.targetBand !== null ? `, heading for ${g.targetBand.toFixed(1)}` : ''}.`
          : 'We have no assessed band on record yet, so a short diagnostic would give us a real starting point.';
      facts.push(fact);
      return finish(
        intent,
        `Hello${firstName ? ` ${firstName}` : ''}. ${fact} Ask me for a plan, a word, or what to do next — I answer from your actual record, not from a script.`,
        [action('What should I do next?', '/practice', 'practice')],
        { topic: 'greeting' }
      );
    }

    case 'capabilities': {
      return finish(
        intent,
        [
          'I am Barnaby — your BandSprint coach, not a generic assistant. I can read your tracked bands, streak, mistake vault and vocabulary progress, build a study plan around your weakest skill and exam date, explain words and idioms from our own decks, and send you straight into the right practice.',
          'My honest limits: I never invent a band or a score, I stay silent inside CD exam rooms, and I cannot judge pronunciation from text. For a full essay walkthrough I use the live tutor connection when it is reachable; everything else I can answer right here, even offline.',
        ].join('\n\n'),
        [action('See my progress', '/progress', 'progress'), practiceAction(weakest)],
        { topic: 'capabilities' }
      );
    }

    case 'progress': {
      const opener = pickOpener(OPENERS.progress, message, memory);
      const lines = [opener.text];
      if (g.overallBand === null) {
        lines.push(
          'You have no assessed overall band on record yet, so I will not put a number on you. ' +
            `Per skill: ${skillBandLines(g)}.`
        );
        facts.push('overallBand=null (not assessed)');
      } else {
        lines.push(
          `Overall you are tracking at ${fmtBand(g.overallBand)}${g.basisLabel ? ` (${g.basisLabel.toLowerCase()})` : ''}. Per skill: ${skillBandLines(g)}.`
        );
        facts.push(`overallBand=${g.overallBand.toFixed(1)}`);
      }
      if (g.targetBand !== null) {
        lines.push(
          g.overallBand === null
            ? `Your target is Band ${g.targetBand.toFixed(1)} — the diagnostic tells us how far the climb really is.`
            : g.overallBand >= g.targetBand
              ? `That already meets your Band ${g.targetBand.toFixed(1)} target on tracked work. A full mock under timed conditions is how we prove it holds.`
              : `Your target is Band ${g.targetBand.toFixed(1)}, so the gap is ${(g.targetBand - g.overallBand).toFixed(1)} band${g.targetBand - g.overallBand === 1 ? '' : 's'}${weakestSkillsLabel(g) ? `, and ${weakestSkillsLabel(g)} is where most of it sits` : ''}.`
        );
        facts.push(`targetBand=${g.targetBand.toFixed(1)}`);
      } else {
        lines.push('You have not set a target band yet — set one in your profile and I can pace the plan properly.');
      }
      if (g.completedFullMocks > 0) {
        lines.push(`Full mocks completed so far: ${g.completedFullMocks}.`);
        facts.push(`completedFullMocks=${g.completedFullMocks}`);
      }
      return finish(intent, lines.join(' '), [
        action('Open Progress', '/progress', 'progress'),
        g.hasBaseline ? practiceAction(weakest) : action('Take the diagnostic (~10 min, estimate)', '/learn/diagnostic', 'learn'),
      ], { skill: weakest, topic: 'progress', openerIndex: opener.index });
    }

    case 'band_gap': {
      if (g.targetBand === null) {
        return finish(intent,
          'You have not set a target band yet, so there is no gap I can honestly measure. Set your target and exam date in your profile, and I will pace everything against them.',
          [action('Set target in Profile', '/profile', 'plan')],
          { topic: 'band_gap' });
      }
      if (g.overallBand === null) {
        facts.push(`targetBand=${g.targetBand.toFixed(1)}`, 'overallBand=null (not assessed)');
        return finish(intent,
          `Your target is Band ${g.targetBand.toFixed(1)}, but you have no assessed band on record yet — anyone who quotes you a gap right now is guessing. Ten minutes of diagnostic gives us the real starting line.`,
          [action('Take the diagnostic (~10 min, estimate)', '/learn/diagnostic', 'learn')],
          { topic: 'band_gap' });
      }
      const gap = Number((g.targetBand - g.overallBand).toFixed(1));
      facts.push(`overallBand=${g.overallBand.toFixed(1)}`, `targetBand=${g.targetBand.toFixed(1)}`, `gap=${gap}`);
      const days = g.daysUntilExam !== null && g.daysUntilExam >= 0
        ? ` With ${g.daysUntilExam} day${g.daysUntilExam === 1 ? '' : 's'} to your exam, that means ${weakestSkillsLabel(g) ? `${weakestSkillsLabel(g)} first, every session` : 'your weakest skill first, every session'}.`
        : ' Add your exam date and I will turn that gap into a weekly pace.';
      return finish(intent,
        gap <= 0
          ? `On tracked work you are at ${fmtBand(g.overallBand)} against a ${g.targetBand.toFixed(1)} target — the gap is closed on paper. The remaining job is proving it under timed mock conditions.${days}`
          : `You are tracking at ${fmtBand(g.overallBand)} against a Band ${g.targetBand.toFixed(1)} target — a ${gap.toFixed(1)}-band gap.${weakestSkillsLabel(g) ? ` ${weakestSkillsLabel(g)} is holding most of it.` : ''}${days}`,
        [practiceAction(weakest), action('Open study plan', '/learn/study-plan', 'plan')],
        { skill: weakest, topic: 'band_gap' });
    }

    case 'weak_skill': {
      const focus = skill ?? weakest;
      if (!focus) {
        return finish(intent,
          `No skill has been assessed yet (${skillBandLines(g)}), so naming a weakest skill would be theatre, not coaching.${g.topWeaknessLabel ? ` Your recorded focus area is "${g.topWeaknessLabel}" — we can start there while we get real bands.` : ''} The diagnostic settles it in ten minutes.`,
          [action('Take the diagnostic (~10 min, estimate)', '/learn/diagnostic', 'learn')],
          { topic: 'weak_skill' });
      }
      const band = g.skillBands[focus];
      facts.push(`focusSkill=${focus}`, `focusBand=${band === null ? 'not assessed' : band.toFixed(1)}`);
      const tied = deriveWeakestSkills(g.skillBands);
      if (!skill && tied.length > 1) {
        facts.push(`weakestTied=${tied.join('+')}`, `state=${overallTargetLabel(g)}`);
        const tip = SKILL_TIPS[focus][memory.turnCount % SKILL_TIPS[focus].length];
        return finish(intent,
          `Your state: ${overallTargetLabel(g)}. The weakest skills are tied — ${weakestSkillsLabel(g)} — so neither one alone is "the" problem; alternate them session by session. ${tip} Short daily sets on each, then review every mistake the same day — that loop is how a half band actually moves.`,
          tied.map((t) => practiceAction(t)),
          { skill: focus, topic: `weak_${focus}` });
      }
      const tip = SKILL_TIPS[focus][memory.turnCount % SKILL_TIPS[focus].length];
      return finish(intent,
        `Your state: ${overallTargetLabel(g)}. ${SKILL_LABEL[focus]} is the one to move${band !== null ? ` — it is tracking at Band ${band.toFixed(1)}${g.targetBand !== null ? ` against your ${g.targetBand.toFixed(1)} target` : ''}` : ', though it has not been assessed yet'}. ${tip} Short daily sets on ${SKILL_LABEL[focus]}, then review every mistake the same day — that loop is how a half band actually moves.`,
        [practiceAction(focus), action('Review mistakes', '/progress/mistakes', 'review')],
        { skill: focus, topic: `weak_${focus}` });
    }

    case 'streak': {
      facts.push(`streakDays=${g.streakDays}`, `todayMinutes=${g.todayMinutes}`, `weeklyXp=${g.weeklyXp}`);
      const today = g.activeToday
        ? g.todayMinutes > 0
          ? `You have ${g.todayMinutes} logged minute${g.todayMinutes === 1 ? '' : 's'} today.`
          : 'You have activity recorded today, though no study minutes are logged yet.'
        : 'Nothing is recorded for today yet — one short set fixes that.';
      return finish(intent,
        g.streakDays > 0
          ? `Your streak is ${g.streakDays} day${g.streakDays === 1 ? '' : 's'}, with ${g.activeDaysLast30} active day${g.activeDaysLast30 === 1 ? '' : 's'} in the last 30 and ${g.weeklyXp} XP this week. ${today}`
          : `No active streak on record right now, and ${g.activeDaysLast30} active day${g.activeDaysLast30 === 1 ? '' : 's'} in the last 30. ${today} Streaks are just footprints — the study underneath is what moves the band.`,
        [action('Daily Sprint', '/practice/sprint', 'practice')],
        { topic: 'streak' });
    }

    case 'mistakes': {
      facts.push(`mistakesDue=${g.mistakesDue}`, `mistakesUnmastered=${g.mistakesUnmastered}`);
      if (g.mistakesUnmastered === 0) {
        return finish(intent,
          'Your Mistake Vault is empty — no unmastered mistakes on record. That usually means practice answers have not been saved to the vault yet, not that there is nothing to learn. Finish a practice set and I will have real patterns to coach from.',
          [practiceAction(weakest)],
          { topic: 'mistakes' });
      }
      return finish(intent,
        g.mistakesDue > 0
          ? `${g.mistakesDue} of your ${g.mistakesUnmastered} unmastered mistake${g.mistakesUnmastered === 1 ? '' : 's'} ${g.mistakesDue === 1 ? 'is' : 'are'} due for review now.${g.topMistakeSummary ? ` Recent patterns: ${g.topMistakeSummary}.` : ''} Clearing due cards before new practice is the highest-value ten minutes in this app.`
          : `You have ${g.mistakesUnmastered} unmastered mistake${g.mistakesUnmastered === 1 ? '' : 's'} in the vault, none due right now.${g.topMistakeSummary ? ` Recent patterns: ${g.topMistakeSummary}.` : ''} They will resurface on schedule — that spacing is what makes them stick.`,
        [action('Review due mistakes', '/progress/mistakes', 'review')],
        { topic: 'mistakes' });
    }

    case 'vocab_status': {
      facts.push(`vocabMastered=${g.vocabMastered}`, `vocabSaved=${g.vocabSaved}`);
      const breakdown =
        typeof g.vocabMasteredDeck === 'number' && typeof g.vocabMasteredDaily === 'number'
          ? ` (${g.vocabMasteredDeck} in the vocabulary deck + ${g.vocabMasteredDaily} in Daily Sprint — the same total the Daily page shows)`
          : '';
      return finish(intent,
        `You have mastered ${g.vocabMastered} word${g.vocabMastered === 1 ? '' : 's'}${breakdown} and saved ${g.vocabSaved} to revisit. Honest note: the deck does not keep per-card due dates, so I will not invent a "due today" number — your saved-but-not-mastered words are the real review queue. Learn each one inside a collocation, not on its own, and it will survive into Writing and Speaking.`,
        [
          action('Vocabulary deck', '/learn/vocabulary', 'learn'),
          action('Idioms', '/learn/idioms', 'learn'),
          action('Collocations', '/learn/collocations', 'learn'),
        ],
        { topic: 'vocab_status' });
    }

    case 'study_plan': {
      const opener = pickOpener(OPENERS.plan, message, memory);
      const focusLabel = weakestSkillsLabel(g) || g.topWeaknessLabel || null;
      const lines = [opener.text];
      if (g.daysUntilExam === null) {
        lines.push('You have no exam date set, so I will pace this weekly rather than pretend a countdown exists. Set the date in your profile and I will sharpen it.');
      } else if (g.daysUntilExam < 0) {
        lines.push('Your recorded exam date has passed — update it in your profile so the plan points at the right day.');
      } else {
        lines.push(`You have ${g.daysUntilExam} day${g.daysUntilExam === 1 ? '' : 's'} until your exam${g.examDate ? ` (${g.examDate})` : ''}.`);
        facts.push(`daysUntilExam=${g.daysUntilExam}`);
      }
      const phase =
        g.daysUntilExam !== null && g.daysUntilExam >= 0 && g.daysUntilExam <= 7
          ? 'Final week shape: one timed section a day, mistake review the same evening, no brand-new material after day five.'
          : g.daysUntilExam !== null && g.daysUntilExam <= 21
            ? 'Three-week shape: alternate a timed section with a weak-skill drill day, and one full mock each week to check the pace.'
            : 'Steady shape: five study days a week — weak-skill drill, one timed section, vocabulary inside collocations, and mistake review to close.';
      lines.push(phase);
      lines.push(
        focusLabel
          ? `Weight it toward ${focusLabel} — roughly half your practice time until it stops being the lowest.`
          : 'Once a diagnostic gives us real skill bands, I will weight the plan toward your lowest skill automatically.'
      );
      if (g.mistakesDue > 0) {
        lines.push(`Start today by clearing your ${g.mistakesDue} due mistake${g.mistakesDue === 1 ? '' : 's'} — that is already-planned revision.`);
        facts.push(`mistakesDue=${g.mistakesDue}`);
      }
      return finish(intent, lines.join(' '), [
        action('Open 30-day study plan', '/learn/study-plan', 'plan'),
        g.mistakesDue > 0 ? action('Review due mistakes', '/progress/mistakes', 'review') : practiceAction(weakest),
      ], { skill: weakest, topic: 'study_plan', openerIndex: opener.index });
    }

    case 'what_next': {
      const opener = pickOpener(OPENERS.next, message, memory);
      const steps: string[] = [];
      const actions: BarnabyAction[] = [];
      if (g.mistakesDue > 0) {
        steps.push(`1. Clear your ${g.mistakesDue} due mistake${g.mistakesDue === 1 ? '' : 's'} in the vault — spaced review first, while the patterns are warm.`);
        actions.push(action('Review due mistakes', '/progress/mistakes', 'review'));
        facts.push(`mistakesDue=${g.mistakesDue}`);
      }
      if (!g.hasBaseline) {
        steps.push(`${steps.length + 1}. Take the diagnostic (~10 min, estimate) so we coach from real bands, not guesses.`);
        actions.push(action('Take the diagnostic', '/learn/diagnostic', 'learn'));
      } else if (weakest) {
        steps.push(`${steps.length + 1}. One focused set on ${weakestSkillsLabel(g)} — your lowest assessed skill${deriveWeakestSkills(g.skillBands).length > 1 ? 's, tied' : ''} (${overallTargetLabel(g)}).`);
        actions.push(practiceAction(weakest));
        facts.push(`weakest=${weakest}`);
      }
      steps.push(`${steps.length + 1}. Finish with ten vocabulary cards, each learned inside a collocation.`);
      actions.push(action('Vocabulary deck', '/learn/vocabulary', 'learn'));
      return finish(intent, `${opener.text}\n${steps.join('\n')}`, actions,
        { skill: weakest, topic: 'what_next', openerIndex: opener.index });
    }

    case 'mock_or_drill': {
      facts.push(`completedFullMocks=${g.completedFullMocks}`, `hasBaseline=${g.hasBaseline}`);
      if (!g.hasBaseline) {
        return finish(intent,
          'Drill first, briefly: you have no diagnostic or full-mock baseline on record, so a full mock now would mostly measure surprise. Take the diagnostic (~10 min, estimate), then a mock becomes a measurement instead of a guess.',
          [action('Take the diagnostic', '/learn/diagnostic', 'learn')],
          { topic: 'mock_or_drill' });
      }
      const nearExam = g.daysUntilExam !== null && g.daysUntilExam >= 0 && g.daysUntilExam <= 21;
      return finish(intent,
        nearExam
          ? `With ${g.daysUntilExam} days to your exam and ${g.completedFullMocks} full mock${g.completedFullMocks === 1 ? '' : 's'} done, a timed full mock this week earns its place — then drill whatever it exposes${weakest ? `, starting with ${SKILL_LABEL[weakest]}` : ''}.`
          : `You have ${g.completedFullMocks} full mock${g.completedFullMocks === 1 ? '' : 's'} on record${g.daysUntilExam !== null && g.daysUntilExam > 21 ? ` and ${g.daysUntilExam} days to the exam` : ''}. At this distance, targeted drills${weakest ? ` on ${SKILL_LABEL[weakest]}` : ''} move the band faster; save the next full mock for a weekly checkpoint.`,
        [action('Full mock tests', '/practice/mock-tests', 'practice'), practiceAction(weakest)],
        { skill: weakest, topic: 'mock_or_drill' });
    }

    case 'lexical_lookup': {
      const entries = input.lexicalEntries ?? [];
      const found = term ? lookupLexical(term, entries) : null;
      if (!found) {
        return finish(intent,
          entries.length === 0
            ? `I could not load the vocabulary deck just now, so I will not invent a meaning for "${term ?? 'that'}". Open the deck and search it there — every entry carries a meaning and an example.`
            : `"${term}" is not in our decks yet, and I would rather say that plainly than invent a definition. Search the vocabulary deck for close matches, or ask me about a word from your current set.`,
          [action('Vocabulary deck', '/learn/vocabulary', 'learn'), action('Collocations', '/learn/collocations', 'learn')],
          { term, topic: 'lexical_miss' });
      }
      facts.push(`lexical=${found.term} (${found.kind})`);
      const deckRoute =
        found.kind === 'idiom' ? '/learn/idioms'
        : found.kind === 'collocation' ? '/learn/collocations'
        : found.kind === 'phrase' || found.kind === 'phrasal verb' ? '/learn/phrases'
        : '/learn/vocabulary';
      const lines = [
        `"${found.term}" (${found.kind}${found.level ? `, ${found.level}` : ''}${found.topic ? `, ${found.topic}` : ''}) means: ${found.meaning}`,
      ];
      if (found.meaningBn) lines.push(`Bangla: ${found.meaningBn}.`);
      if (found.example) lines.push(`In use: "${found.example}"`);
      lines.push(
        found.kind === 'idiom'
          ? 'Use it in Speaking where it sounds natural; keep idioms out of formal Writing Task 2.'
          : 'Learn it inside that example sentence, not as a lone word — that is how it survives into your own writing.'
      );
      return finish(intent, lines.join(' '), [
        action(`Open ${found.kind === 'idiom' ? 'Idioms' : found.kind === 'collocation' ? 'Collocations' : found.kind === 'word' ? 'Vocabulary' : 'Useful Phrases'}`, deckRoute, 'learn'),
      ], { term: found.term, topic: `lexical_${found.kind}` });
    }

    case 'grammar': {
      const lesson = GRAMMAR_LESSONS.find((l) => l.keys.test(message.toLowerCase()));
      if (lesson) {
        return finish(intent, `${lesson.title}. ${lesson.body}`, [
          action('Grammar Lab', '/learn/grammar', 'learn'),
        ], { topic: `grammar_${lesson.title.toLowerCase().replace(/\s+/g, '_')}` });
      }
      return finish(intent,
        'Grammar is where quiet marks hide. Tell me the exact point — articles, conditionals, passive voice, relative clauses, present perfect, comparatives, or cohesion — and I will teach it with IELTS examples. Or work through the Grammar Lab and bring me the sentence that trips you.',
        [action('Grammar Lab', '/learn/grammar', 'learn')],
        { topic: 'grammar', answeredLocally: false });
    }

    case 'skill_tip': {
      const focus = skill ?? weakest ?? 'reading';
      const tip = SKILL_TIPS[focus][memory.turnCount % SKILL_TIPS[focus].length];
      const band = g.skillBands[focus];
      facts.push(`skill=${focus}`, `band=${band === null ? 'not assessed' : band.toFixed(1)}`);
      return finish(intent,
        `${SKILL_LABEL[focus]}${band !== null ? ` is tracking at Band ${band.toFixed(1)} for you` : ' has not been assessed for you yet'}. ${tip}`,
        [practiceAction(focus)],
        { skill: focus, topic: `tip_${focus}` });
    }

    case 'route_tip': {
      const tips = getRouteBubbleTips(g.route);
      const tip = tips.length > 0 ? tips[memory.turnCount % tips.length] : 'Pick one focused set and finish it before switching.';
      facts.push(`route=${g.route}`);
      return finish(intent,
        `On this screen, my honest advice: ${tip}${g.mistakesDue > 0 ? ` And you still have ${g.mistakesDue} due mistake${g.mistakesDue === 1 ? '' : 's'} waiting — worth ten minutes after this.` : ''}`,
        g.mistakesDue > 0
          ? [action('Review due mistakes', '/progress/mistakes', 'review')]
          : [practiceAction(weakest)],
        { skill: weakest, topic: 'route_tip' });
    }

    case 'motivation': {
      const opener = pickOpener(OPENERS.encouragement, message, memory);
      const smallStep = g.mistakesDue > 0
        ? `Clear just ${Math.min(g.mistakesDue, 5)} due mistake${Math.min(g.mistakesDue, 5) === 1 ? '' : 's'} — five minutes, then stop cleanly.`
        : 'Do five vocabulary cards inside their collocations — five minutes, then stop cleanly.';
      facts.push(`streakDays=${g.streakDays}`);
      return finish(intent,
        `${opener.text} ${smallStep}${g.streakDays > 0 ? ` Your ${g.streakDays}-day streak was built exactly like this, one small day at a time.` : ''} Rest is part of training; quitting is the only real band-killer.`,
        g.mistakesDue > 0
          ? [action('Review a few mistakes', '/progress/mistakes', 'review')]
          : [action('Vocabulary deck', '/learn/vocabulary', 'learn')],
        { topic: 'motivation', openerIndex: opener.index });
    }

    case 'follow_up': {
      const last = memory.lastIntent;
      if (last === 'lexical_lookup' && memory.lastTerm) {
        const found = lookupLexical(memory.lastTerm, input.lexicalEntries ?? []);
        return finish(intent,
          found?.example
            ? `Use "${found.term}" like this: "${found.example}" Now make it yours — say one sentence about your own town or studies with it, out loud. That personal sentence is the one you will remember in the exam room.`
            : `For "${memory.lastTerm}", the move is the same: one sentence about your own life, said out loud. Personal examples stick; copied ones evaporate.`,
          [action('Vocabulary deck', '/learn/vocabulary', 'learn')],
          { term: memory.lastTerm, topic: 'follow_up_lexical' });
      }
      if (last === 'study_plan' || last === 'what_next') {
        return finish(intent,
          g.mistakesDue > 0
            ? `Then the order holds: due mistakes first (${g.mistakesDue} waiting), then ${weakest ? `${SKILL_LABEL[weakest]} practice` : 'one focused practice set'}, then vocabulary to close. Finish the first block before judging the day.`
            : `Then keep the order simple: ${weakest ? `${SKILL_LABEL[weakest]} practice first` : 'one focused practice set first'}, vocabulary to close, and log every mistake into the vault the same day.`,
          [practiceAction(weakest), action('Review mistakes', '/progress/mistakes', 'review')],
          { skill: weakest, topic: 'follow_up_plan' });
      }
      if ((last === 'weak_skill' || last === 'skill_tip') && memory.lastSkill) {
        const focus = memory.lastSkill;
        const tip = SKILL_TIPS[focus][(memory.turnCount + 1) % SKILL_TIPS[focus].length];
        return finish(intent,
          `More on ${SKILL_LABEL[focus]}, then: ${tip} Do one short set now while it is fresh — advice only becomes band when it meets a question.`,
          [practiceAction(focus)],
          { skill: focus, topic: `follow_up_${focus}` });
      }
      if (last === 'progress' || last === 'band_gap') {
        return finish(intent,
          weakest
            ? `The next lever is ${SKILL_LABEL[weakest]} at Band ${g.skillBands[weakest]!.toFixed(1)} — your lowest assessed skill. Half your practice time there, mistake review daily, and re-measure with a timed set in a week.`
            : 'The next lever is measurement itself: one diagnostic, then we stop guessing and start targeting.',
          [weakest ? practiceAction(weakest) : action('Take the diagnostic', '/learn/diagnostic', 'learn')],
          { skill: weakest, topic: 'follow_up_progress' });
      }
      return finish(intent,
        'I want to follow your thread properly — tell me which part to expand: your plan, your weakest skill, a word we looked at, or your progress numbers.',
        [practiceAction(weakest)],
        { topic: 'follow_up_clarify' });
    }

    case 'general_ielts': {
      // Open IELTS question: local answer stands alone; the AI route may
      // enrich it into a full walkthrough when reachable.
      const tips = getRouteBubbleTips(g.route);
      const focus = skill ?? weakest;
      if (/true\s*\/?\s*false|not given|tfng/.test(message.toLowerCase())) {
        return finish(intent,
          'True / False / Not Given, simply: True means the passage says the same thing in different words. False means the passage says the opposite. Not Given means the passage never mentions it at all — and that is the trap, because the statement often sounds reasonable in real life. Judge only by the passage, never by what you know. If you cannot point to the line that proves or contradicts it, it is Not Given.',
          [action('Practice Reading', '/practice/reading', 'practice')],
          { skill: 'reading', topic: 'tfng' });
      }
      if (/paraphrase/.test(message.toLowerCase())) {
        return finish(intent,
          'Paraphrase traps work like this: the question uses one wording, the passage uses a synonym, and the wrong options repeat the question words exactly to bait word-matching. Train by underlining the key idea in the question, then hunting for its synonym — "reduce" becoming "cut", "children" becoming "youngsters" — not its twin.',
          [action('Practice Reading', '/practice/reading', 'practice')],
          { skill: 'reading', topic: 'paraphrase' });
      }
      const tip = focus
        ? SKILL_TIPS[focus][memory.turnCount % SKILL_TIPS[focus].length]
        : tips[0] || 'Work one focused set, then review every mistake the same day.';
      return finish(intent,
        `${tip}${g.mistakesDue > 0 ? ` Also, ${g.mistakesDue} due mistake${g.mistakesDue === 1 ? '' : 's'} in your vault ${g.mistakesDue === 1 ? 'is' : 'are'} worth clearing before new material.` : ''} Ask me something specific — a word, a grammar point, your plan — and I will go deeper.`,
        [practiceAction(focus)],
        { skill: focus, topic: 'general_ielts', answeredLocally: false });
    }

    case 'off_topic':
    default: {
      const opener = pickOpener(OPENERS.redirect, message, memory);
      const anchor = g.mistakesDue > 0
        ? `your ${g.mistakesDue} due mistake${g.mistakesDue === 1 ? '' : 's'}`
        : weakest
          ? `${SKILL_LABEL[weakest]}, your lowest assessed skill at Band ${g.skillBands[weakest]!.toFixed(1)}`
          : 'getting a real baseline with the diagnostic';
      facts.push(`redirectAnchor=${anchor}`);
      return finish(intent,
        `${opener.text} The most useful thing on your record right now is ${anchor}. Ten focused minutes there beats an hour of drifting.`,
        g.mistakesDue > 0
          ? [action('Review due mistakes', '/progress/mistakes', 'review')]
          : weakest
            ? [practiceAction(weakest)]
            : [action('Take the diagnostic', '/learn/diagnostic', 'learn')],
        { skill: weakest, topic: 'off_topic', openerIndex: opener.index });
    }
  }
}

/**
 * Grounded context block for the auth-gated AI route, so cloud Barnaby
 * answers from the same facts, keeps the same limits, and never invents
 * numbers the local brain would not state.
 */
export function buildBarnabyAgentContextForAi(
  g: BarnabyGrounding,
  memory: BarnabySessionMemory = EMPTY_BARNABY_MEMORY
): string {
  const weakest = deriveWeakestSkill(g.skillBands);
  const lines = [
    'BARNABY AGENT GROUNDING (use only these tracked facts; never invent bands, streaks, dates or counts; say "not assessed yet" / "no data" when a value is missing):',
    `- Overall band: ${g.overallBand === null ? 'not assessed yet' : g.overallBand.toFixed(1)}${g.basisLabel ? ` (${g.basisLabel})` : ''}`,
    `- Skill bands: ${skillBandLines(g)}`,
    `- Target band: ${g.targetBand === null ? 'not set' : g.targetBand.toFixed(1)}`,
    `- Weakest assessed skill(s): ${weakestSkillsLabel(g) || 'none assessed yet'}${deriveWeakestSkills(g.skillBands).length > 1 ? ' — name the tie, never pick one silently' : ''}${g.topWeaknessLabel ? `; recorded focus: ${g.topWeaknessLabel}` : ''}`,
    `- Exam countdown: ${g.daysUntilExam === null ? 'no exam date set' : `${g.daysUntilExam} days`}`,
    `- Streak: ${g.streakDays} days; active today: ${g.activeToday ? 'yes' : 'no'}; minutes logged today: ${g.todayMinutes}; weekly XP: ${g.weeklyXp}`,
    `- Mistake Vault: ${g.mistakesDue} due now, ${g.mistakesUnmastered} unmastered${g.topMistakeSummary ? `; recent patterns: ${g.topMistakeSummary}` : ''}`,
    `- Vocabulary: ${g.vocabMastered} mastered${typeof g.vocabMasteredDaily === 'number' ? ` (${g.vocabMasteredDeck ?? 0} deck + ${g.vocabMasteredDaily} Daily Sprint)` : ''}, ${g.vocabSaved} saved (no per-card due dates exist — never invent a vocab due count)`,
    `- Full mocks completed: ${g.completedFullMocks}`,
    `- Current route: ${g.route}`,
  ];
  if (memory.lastIntent) {
    lines.push(
      `- Conversation thread: last topic ${memory.lastTopic || memory.lastIntent}${memory.lastSkill ? `, skill ${SKILL_LABEL[memory.lastSkill]}` : ''}${memory.lastTerm ? `, term "${memory.lastTerm}"` : ''}. Answer follow-ups in that thread.`
    );
  }
  lines.push(
    'Stay Barnaby: calm, sharp, honest coach tone; zero emojis; no hype or guilt; explain why before encouraging; end with one concrete next step when useful.'
  );
  return lines.join('\n');
}
