/**
 * Listening map plan derivation (pure, unit-tested).
 *
 * The map visual used to render one invented university-campus plan
 * (Main Dining Hall / Clock Tower / North Auditorium, pins A-E) for
 * every map group in every set, headed "SECTION 2". Set 17 Part 1's
 * only map question asks what the Pottery Studio adjoins (Main
 * Visitor Cafe / Rose Garden Glasshouse / West Gate Arch), so both
 * the header and every landmark mismatched the questions.
 *
 * The plan is now derived from the actual questions of the part:
 * - Header section number always comes from the part being shown,
 *   never from a hardcoded label or a stale title prefix.
 * - A single map MCQ (e.g. Set 17 Part 1 Q5) shows its subject and
 *   its own option landmarks; pins carry the option letters, so a
 *   pin click answers that question.
 * - Map-labelling groups show the point/building letters named in
 *   the prompts with the descriptor each prompt itself gives
 *   ("Point C opposite reedbed"). Answer names are never printed on
 *   the plan (that would leak the key), and pins are reference-only:
 *   a point letter is not an option letter, so clicking one must
 *   not write it as the answer.
 */

export interface MapQuestionLike {
  prompt: string;
  type?: string;
  options?: string[];
}

export interface ListeningMapPin {
  letter: string;
  label: string;
  x: number;
  y: number;
  /** Option letter a click writes; only for single-question plans. */
  answerLetter?: string;
}

export interface ListeningMapPlan {
  header: string;
  subject?: string;
  pins: ListeningMapPin[];
  /** True when pin clicks map onto answer option letters. */
  clickable: boolean;
}

const PIN_SLOTS: Array<{ x: number; y: number }> = [
  { x: 105, y: 68 },
  { x: 395, y: 68 },
  { x: 105, y: 212 },
  { x: 395, y: 212 },
  { x: 250, y: 52 },
  { x: 250, y: 228 },
  { x: 70, y: 140 },
  { x: 430, y: 140 },
];

function validSection(sectionNumber?: number): number | null {
  return sectionNumber && sectionNumber >= 1 && sectionNumber <= 4
    ? Math.floor(sectionNumber)
    : null;
}

/**
 * Header for a part's map. The section number is the part actually
 * being shown; a conflicting "Section N:"/"Part N:" prefix in the
 * title is stripped so it can never mislabel the plan.
 */
export function mapHeaderLabel(sectionNumber?: number, title?: string): string {
  const base = (title || 'Map plan')
    .replace(/^(?:section|part)\s*\d+\s*[:\-–]\s*/i, '')
    .trim()
    .toUpperCase();
  const section = validSection(sectionNumber);
  return section ? `${base} · SECTION ${section}` : base;
}

function stripPromptNumber(prompt: string): string {
  return (prompt || '').replace(/^\s*\d+\s*[.)\-:]\s*/, '').trim();
}

function parseOption(option: string, index: number): { letter: string; label: string } {
  const match = (option || '').trim().match(/^([A-Za-z])\s*[.)\-:]\s*(.+)$/);
  if (match) return { letter: match[1].toUpperCase(), label: match[2].trim() };
  return { letter: String.fromCharCode(65 + index), label: (option || '').trim() };
}

/** Subject of a single directional question, e.g. "Pottery Studio". */
function subjectFromPrompt(prompt: string): string | undefined {
  const text = stripPromptNumber(prompt).replace(/:$/, '');
  const match = text.match(
    /^(?:the\s+)?(.+?)\s+is\s+(?:located|situated|found|positioned)\b/i
  );
  return match ? match[1].trim() : undefined;
}

/** Point/building letter + the descriptor the prompt itself gives. */
function pointFromQuestion(
  question: MapQuestionLike
): { letter: string; label: string } | null {
  const text = stripPromptNumber(question.prompt);
  const match = text.match(/\b(?:point|building)\s+([A-Za-z])\b/i);
  const typeMatch = (question.type || '').match(/\((?:point|building)\s+([A-Za-z])\)/i);
  const letter = (match?.[1] || typeMatch?.[1] || '').toUpperCase();
  if (!letter) return null;
  let descriptor = '';
  if (match) {
    const rest = text.slice((match.index || 0) + match[0].length).trim();
    const parenthetical = rest.match(/^\(([^)]+)\)/);
    descriptor = parenthetical
      ? parenthetical[1].trim()
      : rest
          .replace(/:$/, '')
          .replace(/^on\s+(?:the\s+)?.*\b(?:map|floor plan|plan)$/i, '')
          .trim();
  }
  const label = descriptor
    ? descriptor.charAt(0).toUpperCase() + descriptor.slice(1)
    : `Point ${letter}`;
  return { letter, label };
}

export function deriveListeningMapPlan(input: {
  sectionNumber?: number;
  title?: string;
  questions?: MapQuestionLike[];
}): ListeningMapPlan {
  const header = mapHeaderLabel(input.sectionNumber, input.title);
  const questions = (input.questions || []).filter(Boolean);

  // Single map MCQ: option landmarks around the subject, pins answer.
  if (questions.length === 1 && (questions[0].options || []).length > 0) {
    const pins = (questions[0].options || []).slice(0, PIN_SLOTS.length).map((option, i) => {
      const { letter, label } = parseOption(option, i);
      return { letter, label, answerLetter: letter, ...PIN_SLOTS[i] };
    });
    return { header, subject: subjectFromPrompt(questions[0].prompt), pins, clickable: true };
  }

  // Map-labelling group: prompt-named points, reference-only pins.
  const seen = new Set<string>();
  const pins: ListeningMapPin[] = [];
  for (const question of questions) {
    const point = pointFromQuestion(question);
    if (!point || seen.has(point.letter) || pins.length >= PIN_SLOTS.length) continue;
    seen.add(point.letter);
    pins.push({ ...point, ...PIN_SLOTS[pins.length] });
  }
  return { header, pins, clickable: false };
}
