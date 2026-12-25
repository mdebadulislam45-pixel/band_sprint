/**
 * BandSprint original content expansion (2026).
 *
 * Why this file exists: the practice library's question-type depth was thin —
 * library Listening sets had no map-labelling / form-completion tasks, library
 * Reading sets were 3-option MCQ / TFNG / completion only (no Yes-No-Not
 * Given, no matching-information, no 4-option MCQ), and Writing Task 1
 * prompts in the volume library named a visual without supplying one.
 *
 * Everything below is original BandSprint material written for this file.
 * It is NOT copied or adapted from Cambridge IELTS papers or any other
 * published test. Data figures in the Writing prompts are invented for
 * practice and are labelled as such.
 *
 * Wiring: exported through src/data/mockExams.ts (the data registry) and
 * convertible to the existing QuestionItem / ListeningSectionDetail shapes
 * via the adapters at the bottom. It is deliberately NOT added to
 * MOCK_EXAM_SETS: those sets are full 40+40-question papers, several tests
 * lock their count at 5, and bolting a 13-question Reading set + 10-question
 * Listening section onto that list would misrepresent it as a full paper.
 * UI list surfaces therefore do not show this content yet — see report.
 */

import type { ListeningSectionDetail, QuestionItem } from '../types/mockExam';

/* ------------------------------------------------------------------ types */

export type ExpansionQuestionType =
  | 'yes_no_not_given'
  | 'matching_information'
  | 'multiple_choice_4'
  | 'sentence_completion'
  | 'map_labelling'
  | 'form_completion';

export interface ExpansionQuestion {
  id: string;
  type: ExpansionQuestionType;
  prompt: string;
  /** Present for option-based types; length is part of the type contract. */
  options?: string[];
  answer: string;
  acceptVariants?: string[];
  explanation: string;
  /** Reading: paragraph label (A–E) where the evidence sits, if any. */
  evidenceParagraph?: string;
}

export interface ExpansionReadingSet {
  id: string;
  title: string;
  provenance: 'bandsprint_original';
  instructions: string;
  paragraphs: Array<{ label: string; text: string }>;
  questions: ExpansionQuestion[];
}

export interface ExpansionListeningSection {
  id: string;
  sectionNumber: 2;
  title: string;
  provenance: 'bandsprint_original';
  instructions: string;
  /** Textual map: each labelled point and where it sits on the plan. */
  mapPoints: Array<{ label: string; position: string }>;
  script: string;
  questions: ExpansionQuestion[];
}

export type WritingVisualType = 'process' | 'map' | 'mixed_chart';

export interface ExpansionWritingPrompt {
  id: string;
  visualType: WritingVisualType;
  title: string;
  prompt: string;
  minimumWords: number;
  /** The visual, supplied as data so the task is actually attemptable. */
  visualDescription: string;
  dataTable: { columns: string[]; rows: string[][] };
  keyFeaturesToCover: string[];
  dataNote: string;
}

/* ------------------------------------------------- Reading: YNNG + matching
 * information + 4-option MCQ (types absent from the library sets)          */

export const READING_EXPANSION_SET: ExpansionReadingSet = {
  id: 'expansion2026_reading_dark_skies',
  title: 'The Night Sky Over the City',
  provenance: 'bandsprint_original',
  instructions:
    'Read the passage and answer Questions 1–13. Questions 1–4: do the statements agree with the views of the writer? Write YES, NO or NOT GIVEN. Questions 5–8: which paragraph contains the following information? Write the correct letter, A–E. Questions 9–11: choose the correct letter, A, B, C or D. Questions 12–13: complete the sentences using NO MORE THAN TWO WORDS from the passage.',
  paragraphs: [
    {
      label: 'A',
      text: 'For most of human history, the night sky was a shared ceiling. Farmers planted by the moon, sailors steered by constellations, and the pale band of the Milky Way was visible from almost every village on Earth. That changed with electric street lighting in the early twentieth century. As cities grew brighter, astronomers quietly abandoned urban observatories and rebuilt them on remote mountain tops, because the glow above a modern city can wash out all but the brightest stars. Astronomers rate this glow on the Bortle scale, which runs from Class 1, a sky so dark that the Milky Way casts a faint shadow, to Class 9, the washed-out orange dome above a city centre, where perhaps a dozen stars survive. Surveys now suggest that a third of humanity, including most people in Europe and North America, can no longer see the Milky Way from home.',
    },
    {
      label: 'B',
      text: 'The loss is not merely aesthetic. Many animals organise their lives around darkness, and artificial light scrambles the signals they rely on. Newly hatched sea turtles, which evolved to crawl toward the brighter horizon over the ocean, instead head inland toward beachfront hotels and die on roads. Migrating birds, drawn to the lit windows of tall buildings, circle them until they drop from exhaustion. Night-flying insects gather around lamps rather than visiting flowers, which reduces pollination in nearby fields, and some urban trees, fooled into thinking spring has arrived, open their buds weeks early and are then damaged by frost. In each case the problem is not light itself but light in the wrong place, at the wrong time, in the wrong colour.',
    },
    {
      label: 'C',
      text: 'Whether bright nights also harm human health is a harder question, and honest researchers admit the evidence is mixed. Light reaching the eyes at night suppresses melatonin, a hormone that helps regulate sleep, and several large studies have found higher rates of obesity, diabetes and certain cancers among night-shift workers. Yet shift work also disrupts meals, exercise and family life, so isolating light as the single cause is extremely difficult. Laboratory experiments show that blue-rich light in the evening can delay sleep and raise alertness, but how much this matters for someone who simply walks home under street lamps remains unproven. The prudent conclusion is that darkness probably matters for health, without pretending the case is closed.',
    },
    {
      label: 'D',
      text: 'The encouraging news is that light pollution, unlike most pollution, can be reversed at the flick of a switch. The basic tools are unglamorous: fully shielded fixtures that direct light downwards onto the pavement instead of sideways into bedroom windows and upwards into the sky; warmer amber LEDs, which scatter less in the atmosphere and disturb insects less than blue-white ones; and dimming or switching off lights in the small hours when streets are empty. When the American city of Tucson dimmed its street lights late at night as an experiment, measured sky brightness fell by about a third, electricity bills dropped, and complaints were surprisingly few. A growing network of certified Dark Sky reserves, from desert parks to a Welsh national park, now protects the remaining truly dark places and draws visitors precisely because the stars are still there.',
    },
    {
      label: 'E',
      text: 'Resistance usually comes from two directions: safety and business. Shopkeepers fear that dimmer streets will deter evening customers, and residents often assume brighter streets mean less crime. The evidence for that assumption is surprisingly inconsistent: some studies find small reductions in crime after lighting upgrades, others find none, and a few suggest that glare, which creates deep shadows between pools of light, can actually make people feel and be less safe. None of this argues for returning to darkness. Hospitals, crossings and busy junctions plainly need good light. It argues for treating light like water from a tap: enough, where it is needed, for as long as it is needed, and no more. A city that lights its pavements rather than its clouds saves money, helps wildlife, and gives its children back the stars.',
    },
  ],
  questions: [
    {
      id: 'exp26_r_q01',
      type: 'yes_no_not_given',
      prompt: 'Cities should switch off all street lighting after midnight.',
      options: ['YES', 'NO', 'NOT GIVEN'],
      answer: 'NO',
      explanation:
        'Paragraph E rejects returning to darkness and argues for targeted light where it is needed; paragraph D supports dimming empty streets, not switching everything off.',
      evidenceParagraph: 'E',
    },
    {
      id: 'exp26_r_q02',
      type: 'yes_no_not_given',
      prompt: 'The evidence linking light at night to human illness is conclusive.',
      options: ['YES', 'NO', 'NOT GIVEN'],
      answer: 'NO',
      explanation:
        'Paragraph C calls the evidence mixed, notes confounders in shift-work studies, and says the case is not closed.',
      evidenceParagraph: 'C',
    },
    {
      id: 'exp26_r_q03',
      type: 'yes_no_not_given',
      prompt: 'Amber LEDs are cheaper to install than blue-white LEDs.',
      options: ['YES', 'NO', 'NOT GIVEN'],
      answer: 'NOT GIVEN',
      explanation:
        'Paragraph D compares amber and blue-white LEDs on scattering and insects, but never mentions installation cost.',
      evidenceParagraph: 'D',
    },
    {
      id: 'exp26_r_q04',
      type: 'yes_no_not_given',
      prompt: 'Reducing unnecessary lighting can save a city money.',
      options: ['YES', 'NO', 'NOT GIVEN'],
      answer: 'YES',
      explanation:
        'Tucson\'s electricity bills dropped when lights were dimmed (D), and paragraph E says lighting pavements rather than clouds saves money.',
      evidenceParagraph: 'E',
    },
    {
      id: 'exp26_r_q05',
      type: 'matching_information',
      prompt: 'an example of a city that reduced sky brightness by dimming its lights',
      options: ['A', 'B', 'C', 'D', 'E'],
      answer: 'D',
      explanation: 'Paragraph D describes Tucson dimming street lights late at night.',
      evidenceParagraph: 'D',
    },
    {
      id: 'exp26_r_q06',
      type: 'matching_information',
      prompt: 'the effect of artificial light on young animals trying to reach the sea',
      options: ['A', 'B', 'C', 'D', 'E'],
      answer: 'B',
      explanation: 'Paragraph B describes sea-turtle hatchlings heading inland toward hotels.',
      evidenceParagraph: 'B',
    },
    {
      id: 'exp26_r_q07',
      type: 'matching_information',
      prompt: 'a scale used to rate how dark a night sky is',
      options: ['A', 'B', 'C', 'D', 'E'],
      answer: 'A',
      explanation: 'Paragraph A introduces the Bortle scale, Class 1 to Class 9.',
      evidenceParagraph: 'A',
    },
    {
      id: 'exp26_r_q08',
      type: 'matching_information',
      prompt: 'disagreement about whether brighter streets prevent crime',
      options: ['A', 'B', 'C', 'D', 'E'],
      answer: 'E',
      explanation: 'Paragraph E calls the lighting-and-crime evidence inconsistent.',
      evidenceParagraph: 'E',
    },
    {
      id: 'exp26_r_q09',
      type: 'multiple_choice_4',
      prompt: 'Why did astronomers move observatories out of cities?',
      options: [
        'A. Urban land became too expensive for telescopes.',
        'B. City glow washed out all but the brightest stars.',
        'C. Mountain air made telescope mirrors last longer.',
        'D. City councils banned night-time research.',
      ],
      answer: 'B. City glow washed out all but the brightest stars.',
      explanation: 'Paragraph A: the glow above a modern city can wash out all but the brightest stars.',
      evidenceParagraph: 'A',
    },
    {
      id: 'exp26_r_q10',
      type: 'multiple_choice_4',
      prompt: 'What happened when Tucson dimmed its street lights late at night?',
      options: [
        'A. Sky brightness rose because drivers used headlights more.',
        'B. Residents complained so much that the experiment was abandoned.',
        'C. Sky brightness fell by about a third and electricity bills dropped.',
        'D. Crime increased sharply in the dimmed districts.',
      ],
      answer: 'C. Sky brightness fell by about a third and electricity bills dropped.',
      explanation: 'Paragraph D reports both effects, with surprisingly few complaints.',
      evidenceParagraph: 'D',
    },
    {
      id: 'exp26_r_q11',
      type: 'multiple_choice_4',
      prompt: 'What is the writer\'s main purpose in the passage?',
      options: [
        'A. To argue that all artificial lighting should be banned.',
        'B. To prove that street lighting causes serious illness.',
        'C. To explain how observatories choose mountain sites.',
        'D. To argue for using light only where and when it is needed.',
      ],
      answer: 'D. To argue for using light only where and when it is needed.',
      explanation:
        'Paragraph E\'s tap analogy — enough light, where needed, for as long as needed — states the thesis.',
      evidenceParagraph: 'E',
    },
    {
      id: 'exp26_r_q12',
      type: 'sentence_completion',
      prompt: 'Light reaching the eyes at night suppresses ________, a hormone that helps regulate sleep.',
      answer: 'melatonin',
      explanation: 'Paragraph C names melatonin directly.',
      evidenceParagraph: 'C',
    },
    {
      id: 'exp26_r_q13',
      type: 'sentence_completion',
      prompt: 'Fixtures that direct light downwards onto the pavement are described as fully ________.',
      answer: 'shielded',
      explanation: 'Paragraph D: "fully shielded fixtures that direct light downwards".',
      evidenceParagraph: 'D',
    },
  ],
};

/* ------------------------------------------- Listening: map-labelling +
 * form-completion (types absent from the library sets)                     */

export const LISTENING_EXPANSION_SECTION: ExpansionListeningSection = {
  id: 'expansion2026_listening_garden_open_day',
  sectionNumber: 2,
  title: 'Riverside Community Garden Open Day',
  provenance: 'bandsprint_original',
  instructions:
    'Questions 1–5: label the plan of the garden. Write the correct letter, A–H, next to each place. Questions 6–10: complete the form below. Write NO MORE THAN TWO WORDS AND/OR A NUMBER for each answer.',
  mapPoints: [
    { label: 'A', position: 'north-west corner, next to the car park' },
    { label: 'B', position: 'north-east corner, beside the river path' },
    { label: 'C', position: 'centre of the garden, around the old oak tree' },
    { label: 'D', position: 'south-west corner, behind the glasshouse' },
    { label: 'E', position: 'south-east corner, next to the picnic lawn' },
    { label: 'F', position: 'west side, halfway along the fence' },
    { label: 'G', position: 'east side, beside the bicycle racks' },
    { label: 'H', position: 'south side, next to the main gate' },
  ],
  script: [
    'Guide: Good morning, everyone, and welcome to the Riverside Community Garden open day. Before we start, let me point out a few places on your plan.',
    'Guide: We are standing at the main gate on the south side. Right in the centre of the garden, around the old oak tree, you will find the herb garden — that is where our volunteers grow rosemary, thyme and mint for the café.',
    'Guide: If you walk to the south-west corner, behind the glasshouse, you will see the tool shed. Please do not go inside today, as the floor is being repaired.',
    'Guide: In the opposite corner, the north-east, beside the river path, is our compost area. Everything from the café kitchen goes there, and it feeds the beds all year.',
    'Guide: Families usually head for the children\'s plot, in the south-east corner next to the picnic lawn. There is a sunflower competition there at midday.',
    'Guide: And halfway along the west fence you can see our new rainwater tank. It collects water from the glasshouse roof and holds two thousand litres.',
    'Guide: Now some practical details for your form. Guided tours leave from the main gate. The leaflet says ten o\'clock, but that is out of date — the first tour actually leaves at half past ten, and then every hour after that.',
    'Guide: Tickets are four pounds for adults. Members pay three pounds, and children under twelve are free, so please have the right money ready if you can.',
    'Guide: If you need to contact us after today, our head gardener is Priya Nair — that is N-A-I-R. She answers the garden phone on extension two-one-four. Please do not use two-four-one; that rings the café.',
    'Guide: Finally, if you want a place on next month\'s pruning workshop, booking closes on Thursday. The workshop itself is on Saturday, but we need numbers by Thursday evening.',
  ].join('\n'),
  questions: [
    {
      id: 'exp26_l_q01',
      type: 'map_labelling',
      prompt: 'Herb garden',
      options: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
      answer: 'C',
      explanation: 'The herb garden is in the centre, around the old oak tree — point C.',
    },
    {
      id: 'exp26_l_q02',
      type: 'map_labelling',
      prompt: 'Tool shed',
      options: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
      answer: 'D',
      explanation: 'The tool shed is in the south-west corner, behind the glasshouse — point D.',
    },
    {
      id: 'exp26_l_q03',
      type: 'map_labelling',
      prompt: 'Compost area',
      options: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
      answer: 'B',
      explanation: 'The compost area is in the north-east corner, beside the river path — point B.',
    },
    {
      id: 'exp26_l_q04',
      type: 'map_labelling',
      prompt: "Children's plot",
      options: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
      answer: 'E',
      explanation: "The children's plot is in the south-east corner, next to the picnic lawn — point E.",
    },
    {
      id: 'exp26_l_q05',
      type: 'map_labelling',
      prompt: 'Rainwater tank',
      options: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'],
      answer: 'F',
      explanation: 'The rainwater tank is halfway along the west fence — point F.',
    },
    {
      id: 'exp26_l_q06',
      type: 'form_completion',
      prompt: 'First guided tour leaves at: ________',
      answer: '10:30',
      acceptVariants: ['half past ten', '10.30'],
      explanation: 'Correction trap: the leaflet says ten, but the first tour leaves at half past ten.',
    },
    {
      id: 'exp26_l_q07',
      type: 'form_completion',
      prompt: 'Adult ticket price: £________',
      answer: '4',
      acceptVariants: ['four', '£4'],
      explanation: 'Adults pay four pounds; three pounds is the members\' price.',
    },
    {
      id: 'exp26_l_q08',
      type: 'form_completion',
      prompt: 'Head gardener: Priya ________',
      answer: 'Nair',
      acceptVariants: ['NAIR'],
      explanation: 'Spelled out in the recording: N-A-I-R.',
    },
    {
      id: 'exp26_l_q09',
      type: 'form_completion',
      prompt: 'Garden phone extension: ________',
      answer: '214',
      explanation: 'Extension two-one-four; 241 rings the café.',
    },
    {
      id: 'exp26_l_q10',
      type: 'form_completion',
      prompt: 'Pruning workshop booking closes on: ________',
      answer: 'Thursday',
      explanation: 'Booking closes on Thursday, although the workshop itself is on Saturday.',
    },
  ],
};

/* -------------------------------------- Writing Task 1: visual types with
 * the visual actually supplied as a data table (process / map / mixed)     */

export const WRITING_TASK1_EXPANSION_PROMPTS: ExpansionWritingPrompt[] = [
  {
    id: 'exp26_w1_process_glass',
    visualType: 'process',
    title: 'Recycling glass bottles into new jars',
    prompt:
      'The diagram shows how used glass bottles are recycled into new glass jars. Summarise the information by selecting and reporting the main features, and make comparisons where relevant. Write at least 150 words.',
    minimumWords: 150,
    visualDescription:
      'A linear process diagram with six stages, from collection of used bottles to distribution of finished jars. One stage (colour sorting) splits the stream into clear, green and brown glass before crushing.',
    dataTable: {
      columns: ['Stage', 'What happens'],
      rows: [
        ['1. Collection', 'Used bottles are collected from bottle banks and kerbside boxes.'],
        ['2. Sorting', 'Bottles are sorted by colour into clear, green and brown streams; metal caps and labels are removed.'],
        ['3. Crushing', 'Sorted glass is crushed into small fragments called cullet.'],
        ['4. Melting', 'Cullet is melted in a furnace at about 1,500°C, using less energy than melting raw sand.'],
        ['5. Moulding', 'Molten glass is poured into moulds and shaped into new jars.'],
        ['6. Distribution', 'Finished jars are inspected, packed and sent to food producers.'],
      ],
    },
    keyFeaturesToCover: [
      'Overall: a cyclical, six-stage man-made process',
      'Colour sorting happens before crushing, not after',
      'Melting cullet uses less energy than raw materials',
      'Use passive voice and sequencing language',
    ],
    dataNote: 'Original BandSprint prompt; stage details written for practice.',
  },
  {
    id: 'exp26_w1_map_market_square',
    visualType: 'map',
    title: 'Northgate Market Square, 2012 and 2026',
    prompt:
      'The two maps show Northgate Market Square in 2012 and in 2026. Summarise the information by selecting and reporting the main features, and make comparisons where relevant. Write at least 150 words.',
    minimumWords: 150,
    visualDescription:
      'Two plans of the same square. In 2012 the centre is a car park with market stalls around the edges; by 2026 the car park has gone and the centre is pedestrianised.',
    dataTable: {
      columns: ['Feature', '2012', '2026'],
      rows: [
        ['Centre of square', 'Car park for 80 cars', 'Pedestrian plaza with fountain and seating'],
        ['Market stalls', 'Around all four edges', 'Along the north and east edges only'],
        ['North side', 'Post office', 'Post office (unchanged)'],
        ['West side', 'Bus stop and taxi rank', 'Cycle hub with 60 stands; bus stop moved to south entrance'],
        ['South-east corner', 'Empty plot', 'Community library with café'],
        ['Trees', '4 trees', '18 trees'],
      ],
    },
    keyFeaturesToCover: [
      'Overall: square changed from vehicle-centred to pedestrian-centred',
      'Car park removed; stalls reduced but retained',
      'Post office is the only unchanged feature',
      'New library and cycle hub added',
    ],
    dataNote: 'Original BandSprint prompt; place and figures invented for practice.',
  },
  {
    id: 'exp26_w1_mixed_library',
    visualType: 'mixed_chart',
    title: 'Library visits and e-book loans, 2015–2025',
    prompt:
      'The bar chart shows the number of visits to public libraries by age group in 2015 and 2025, and the line graph shows e-book loans as a percentage of all loans over the same period. Summarise the information by selecting and reporting the main features, and make comparisons where relevant. Write at least 150 words.',
    minimumWords: 150,
    visualDescription:
      'A mixed visual: grouped bars for library visits (millions per year) for three age groups in 2015 and 2025, plus a line showing e-book loans rising as a share of all loans between 2015 and 2025.',
    dataTable: {
      columns: ['Measure', '2015', '2020', '2025'],
      rows: [
        ['Visits by under-25s (millions/year)', '42', '—', '31'],
        ['Visits by 25–54-year-olds (millions/year)', '58', '—', '49'],
        ['Visits by over-55s (millions/year)', '36', '—', '39'],
        ['E-book loans (% of all loans)', '8%', '21%', '34%'],
      ],
    },
    keyFeaturesToCover: [
      'Overall: physical visits fell for younger groups while e-book share rose sharply',
      'Over-55s are the exception: visits rose slightly',
      'E-book share more than quadrupled (8% to 34%)',
      'Compare age groups in both years, not just one',
    ],
    dataNote: 'Original BandSprint prompt; figures invented for practice, not official statistics.',
  },
];

/* ------------------------------------------------------- derived counts
 * Computed from the data above — never hand-typed totals.                  */

function countByType(questions: ExpansionQuestion[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const q of questions) counts[q.type] = (counts[q.type] ?? 0) + 1;
  return counts;
}

export const CONTENT_EXPANSION_COUNTS = {
  readingSets: 1,
  readingQuestions: READING_EXPANSION_SET.questions.length,
  readingByType: countByType(READING_EXPANSION_SET.questions),
  listeningSections: 1,
  listeningQuestions: LISTENING_EXPANSION_SECTION.questions.length,
  listeningByType: countByType(LISTENING_EXPANSION_SECTION.questions),
  writingTask1Prompts: WRITING_TASK1_EXPANSION_PROMPTS.length,
  writingVisualTypes: [...new Set(WRITING_TASK1_EXPANSION_PROMPTS.map((p) => p.visualType))],
};

/* ------------------------------------------------------------- adapters
 * Convert to the existing mock-exam shapes so any surface that already
 * renders QuestionItem / ListeningSectionDetail can consume this content
 * without a new renderer. Numeric ids are offset by the caller.            */

const TYPE_LABELS: Record<ExpansionQuestionType, string> = {
  yes_no_not_given: 'Yes / No / Not Given',
  matching_information: 'Matching Information',
  multiple_choice_4: 'Multiple Choice (4 options)',
  sentence_completion: 'Sentence Completion',
  map_labelling: 'Map Labelling',
  form_completion: 'Form Completion',
};

export function expansionReadingToQuestionItems(idOffset = 0): QuestionItem[] {
  return READING_EXPANSION_SET.questions.map((q, i) => ({
    id: idOffset + i + 1,
    section: 'reading' as const,
    type: TYPE_LABELS[q.type],
    prompt: q.prompt,
    options: q.options,
    correctAnswer: q.answer,
    acceptableAnswers: q.acceptVariants,
    explanation: q.explanation,
    passage: 1 as const,
  }));
}

export function expansionListeningToQuestionItems(idOffset = 0): QuestionItem[] {
  return LISTENING_EXPANSION_SECTION.questions.map((q, i) => ({
    id: idOffset + i + 1,
    section: 'listening' as const,
    type: TYPE_LABELS[q.type],
    prompt: q.prompt,
    options: q.options,
    correctAnswer: q.answer,
    acceptableAnswers: q.acceptVariants,
    explanation: q.explanation,
  }));
}

export function expansionListeningSectionDetail(): ListeningSectionDetail {
  return {
    sectionNumber: LISTENING_EXPANSION_SECTION.sectionNumber,
    title: `Section 2: ${LISTENING_EXPANSION_SECTION.title}`,
    isAvailable: true,
    script: LISTENING_EXPANSION_SECTION.script,
  };
}
