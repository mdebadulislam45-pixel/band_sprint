export type LearnSkillModule = 'listening' | 'reading' | 'writing' | 'speaking';

export interface QuestionTypeExplanationItem {
  id: string;
  module: LearnSkillModule;
  title: string;
  partLabel: string;
  whatItAsksEn: string;
  exampleEn: string;
  practiceRoute: string;
  bangla: {
    whatItAsks: string;
    bdMistake: string;
    example: string;
  };
}

export const LEARN_SKILL_META: Record<
  LearnSkillModule,
  { label: string; subtitle: string; defaultRoute: string }
> = {
  listening: {
    label: 'Listening',
    subtitle: 'Parts 1–4 · All 6 Official Question Types',
    defaultRoute: '/practice/listening/practice'
  },
  reading: {
    label: 'Reading',
    subtitle: 'Passages 1–3 · All 8 Official Question Types',
    defaultRoute: '/practice/reading/practice'
  },
  writing: {
    label: 'Writing',
    subtitle: 'Task 1 & Task 2 · All 7 Essay & Report Types',
    defaultRoute: '/practice/writing'
  },
  speaking: {
    label: 'Speaking',
    subtitle: 'Parts 1–3 · All 4 Interview & Rubric Areas',
    defaultRoute: '/practice/speaking/practice'
  }
};

export const QUESTION_TYPE_BANGLA_EXPLANATIONS: QuestionTypeExplanationItem[] = [
  // =========================================================================
  // LISTENING (6 QUESTION TYPES)
  // =========================================================================
  {
    id: 'listening-form-note-table-completion',
    module: 'listening',
    title: 'Form, Note, Table & Flow-Chart Completion',
    partLabel: 'Parts 1 & 4 · Gap Fill',
    whatItAsksEn:
      'Listen to the recording and type the exact missing word, name, date, phone number, or figure into each blank within the strict word/number limit.',
    exampleEn:
      'Prompt: "Student fee: £____ (NO MORE THAN ONE NUMBER)" · Audio: "Usually £45, sorry, £35 for full-time students." -> Answer: 35',
    practiceRoute: '/practice/listening/practice',
    bangla: {
      whatItAsks:
        'অডিও শুনে নির্দিষ্ট শূন্যস্থানে নাম, তারিখ, ফোন নম্বর বা মূল তথ্য নির্ধারিত word limit (যেমন ONE WORD AND/OR A NUMBER) মেনে হুবহু লিখতে হয়।',
      bdMistake:
        'স্পিকার প্রথমে একটি সংখ্যা বা তথ্য বলে সাথে সাথেই সংশোধন করেন (Self-Correction Distractor), কিন্তু বাংলাদেশী শিক্ষার্থীরা প্রায়ই প্রথম তথ্যটি শুনেই লিখে ফেলে। পাশাপাশি "-s / -es" (singular vs plural), double letter বানান এবং "14 vs 40" বা "15 vs 50"-এর উচ্চারণ গুলিয়ে ফেলে।',
      example:
        'অডিও: "Meet me at 14 Elm Street... wait, they relocated to 40 Elm Street." → অনেকেই ভুল করে "14" লিখে ফেলে, সঠিক উত্তর হবে "40"। এছাড়া ডিক্টেশনে "M-I-L-L-E-R" শুনে বানান নির্ভুল রাখতে হয়।'
    }
  },
  {
    id: 'listening-multiple-choice',
    module: 'listening',
    title: 'Multiple Choice (Single & Multi-Select)',
    partLabel: 'Parts 2, 3 & 4 · A–C / A–E',
    whatItAsksEn:
      'Choose the option (or set of two/three options) that accurately matches the speaker’s final decision, attitude, or stated reason.',
    exampleEn:
      'Prompt: "Main commercial barrier:" Options: A) High CapEx & HVAC energy, B) Seed supply, C) Pests -> Audio discusses steep electricity & setup costs -> Answer: A',
    practiceRoute: '/practice/listening/practice',
    bangla: {
      whatItAsks:
        'প্রদত্ত ৩টি বা ৫টি অপশনের মধ্য থেকে স্পিকারের চূড়ান্ত মতামত, সিদ্ধান্ত বা মূল কারণ অনুযায়ী সঠিক অপশন বেছে নিতে হয়।',
      bdMistake:
        'অডিওতে কোনো অপশনের হুবহু শব্দ শুনলেই সেটিকে সঠিক ধরে নেওয়া (Keyword Trap)। বাস্তবে পরীক্ষক ভুল অপশনগুলোর শব্দ সরাসরি উচ্চারণ করে পরক্ষণেই "actually / however / used to think" দিয়ে সেগুলো বাতিল করেন এবং সঠিক উত্তরটি paraphrase করে বলেন।',
      example:
        'অপশন B-তে "Seed availability" লেখা থাকলে অডিওতে বলতে পারে "We worried about seed availability initially, though high electricity bills turned out to be the real hurdle." → সঠিক উত্তর হবে A (High energy cost), B নয়।'
    }
  },
  {
    id: 'listening-map-plan-diagram',
    module: 'listening',
    title: 'Map, Plan & Diagram Labelling',
    partLabel: 'Part 2 · Spatial Directions',
    whatItAsksEn:
      'Follow a guided tour description using compass and relative directions (opposite, adjacent, just past, north-east) to label locations on a map or plan.',
    exampleEn:
      'Prompt: "Label Building C on the campus plan" · Audio: "From Reception, walk past the café; the bike shelter sits directly opposite the library." -> Match box opposite library',
    practiceRoute: '/practice/listening/practice',
    bangla: {
      whatItAsks:
        'ম্যাপ বা বিল্ডিং প্ল্যানে থাকা শুরু করার স্থান (Starting Point) থেকে বক্তার দিকনির্দেশনা অনুসরণ করে খালি বক্স বা অক্ষরের (A–H) জায়গায় সঠিক স্থানটি বসাতে হয়।',
      bdMistake:
        'অডিও শুরুর আগেই ম্যাপের উত্তর-দক্ষিণ (North/South) ও "You are here" চিহ্ন না দেখা এবং "opposite" (মুখোমুখি/রাস্তার ওপারে) বনাম "next to / beside" (পাশে) গুলিয়ে ফেলা। রাস্তার বাঁক ঘোরার পর ডান-বাম দিক মিলিয়ে ফেললে পরের সব প্রশ্ন পরপর ভুল হয়ে যায়।',
      example:
        'অডিও: "Head north from the Main Gate, take the first turning on your left, and the refectory is just before the pond." → পুকুরের ঠিক আগের ডান-বাম পাশের ঘরটিই সঠিক উত্তর।'
    }
  },
  {
    id: 'listening-matching',
    module: 'listening',
    title: 'Matching (Speakers, Assignments & Features)',
    partLabel: 'Part 3 · Academic Discussion',
    whatItAsksEn:
      'Match each numbered prompt (e.g., research duties, opinions, or schedule days) to the correct option in a fixed list (such as Speaker A, Speaker B, or Both).',
    exampleEn:
      'Prompt: "26. Bibliography Compilation" -> Chloe offers first, then Ethan confirms he already collected citations -> Answer: A) Ethan',
    practiceRoute: '/practice/listening/practice',
    bangla: {
      whatItAsks:
        'দুই বা তিনজন স্পিকারের আলোচনা শুনে প্রতিটি কাজ বা মতামতের সাথে প্রদত্ত তালিকা থেকে সঠিক ব্যক্তি, দিন বা বৈশিষ্ট্য মেলাতে হয়।',
      bdMistake:
        'প্রথম বক্তা কোনো কাজ করার আগ্রহ দেখালেই সাথে সাথে উত্তর লিখে ফেলা — অথচ পরের বাক্যেই দ্বিতীয় বক্তা ভিন্নমত দেন বা দায়িত্ব বদলে যায়। কথোপকথনে "চূড়ান্ত সম্মতি" কে দিল তা শেষ পর্যন্ত না শোনাই সবচেয়ে বড় ভুল।',
      example:
        'Chloe বলে "I could compile the bibliography," কিন্তু Ethan সাথে সাথেই বলে "Wait, I already saved every reference in Zotero, so let me handle that part." → এখানে উত্তর হবে Ethan, Chloe নয়।'
    }
  },
  {
    id: 'listening-sentence-summary',
    module: 'listening',
    title: 'Sentence & Summary Completion',
    partLabel: 'Parts 3 & 4 · Paraphrased Gaps',
    whatItAsksEn:
      'Complete a paraphrased sentence or summary paragraph using exact words from the audio that fit both meaning and sentence grammar.',
    exampleEn:
      'Prompt: "Photovoltaic roof arrays enhance urban food ____." -> Audio: "vital component of future urban food security." -> Answer: SECURITY',
    practiceRoute: '/practice/listening/practice',
    bangla: {
      whatItAsks:
        'অডিওর তথ্যগুলোর সংক্ষিপ্ত বাক্যে শূন্যস্থান এমন শব্দ দিয়ে পূরণ করতে হয় যা অর্থ ও বাক্যের ব্যাকরণ (Noun/Verb/Adjective) দুই দিক থেকেই মিলে যায়।',
      bdMistake:
        'শূন্যস্থানের আগে থাকা "a / an" বা "preposition" না দেখা এবং প্রশ্নের সমার্থক শব্দ (paraphrase) চিনতে না পেরে অডিওতে হুবহু প্রশ্নের শব্দ খুঁজতে গিয়ে লাইন মিস করা।',
      example:
        'প্রশ্নে লেখা "reduces demand for freshwater", আর অডিওতে বলে "cuts agricultural water consumption by 70%" — প্রশ্নের paraphrase বুঝে পরবর্তী শব্দটি ধরতে হবে।'
    }
  },
  {
    id: 'listening-short-answer',
    module: 'listening',
    title: 'Short-Answer Questions',
    partLabel: 'Parts 1–4 · Direct Facts',
    whatItAsksEn:
      'Answer direct factual questions (prices, durations, capacities, age limits, materials) with a concise phrase inside the word/number limit.',
    exampleEn:
      'Prompt: "Silt removal frequency for swales (years): ____" · Audio: "requires silt removal every three years." -> Answer: 3',
    practiceRoute: '/practice/listening/practice',
    bangla: {
      whatItAsks:
        'অডিও শুনে সময়, পরিমাণ, দূরত্ব, বয়স বা নির্দিষ্ট কারণ সংক্ষেপে নির্ধারিত word/number সীমার মধ্যে লিখতে হয়।',
      bdMistake:
        'প্রশ্নেই একক (যেমন "(years)" বা "$") দেওয়া থাকার পরও উত্তরে আবার বাড়তি শব্দ জুড়ে দেওয়া, অথবা word limit ভেঙে দুই-তিন শব্দ বেশি লিখে ফেলা।',
      example:
        'প্রশ্ন: "Maximum capacity (people): ____" → অডিও: "holds up to forty-five people" → প্রশ্নে "(people)" দেওয়াই আছে, তাই শুধু "45" লিখাই সবচেয়ে নিরাপদ।'
    }
  },

  // =========================================================================
  // READING (8 QUESTION TYPES)
  // =========================================================================
  {
    id: 'reading-tfng',
    module: 'reading',
    title: 'True / False / Not Given',
    partLabel: 'Passages 1–3 · Factual Claims',
    whatItAsksEn:
      'Compare each statement against facts stated in the passage: TRUE if it matches, FALSE if it directly contradicts the passage, NOT GIVEN if the text neither confirms nor denies it.',
    exampleEn:
      'Text: "Cryogenic storage requires no cobalt." | Statement: "LAES requires rare cobalt." -> Direct contradiction -> FALSE',
    practiceRoute: '/practice/reading/practice',
    bangla: {
      whatItAsks:
        'প্যাসেজের তথ্যের সাথে প্রশ্নটি হুবহু মিললে TRUE, তথ্যের সরাসরি বিপরীত বা সাংঘর্ষিক হলে FALSE, আর তথ্যটি প্যাসেজে অনুপস্থিত থাকলে NOT GIVEN দিতে হয়।',
      bdMistake:
        'FALSE ও NOT GIVEN গুলিয়ে ফেলা! নিজের সাধারণ জ্ঞান থেকে *"এটা তো সত্যিই হবে"* বা *"প্যাসেজে তো বলেনি তাই FALSE"* ভেবে নেওয়া। এছাড়া "all / only / always / never"-এর মতো qualifier শব্দগুলোর দিকে নজর না দেওয়া।',
      example:
        'প্যাসেজে লেখা: "LAES requires no cobalt." প্রশ্ন: "LAES needs cobalt." → সরাসরি বিপরীত তাই FALSE। কিন্তু প্রশ্ন যদি হতো "Cobalt mining is profitable in Asia" (যা প্যাসেজেই নেই) → তাহলে হতো NOT GIVEN।'
    }
  },
  {
    id: 'reading-ynng',
    module: 'reading',
    title: 'Yes / No / Not Given',
    partLabel: 'Passages 2–3 · Writer’s Views',
    whatItAsksEn:
      'Decide whether each statement agrees with the author’s stated opinions or claims (YES), contradicts the author’s view (NO), or is unaddressed by the author (NOT GIVEN).',
    exampleEn:
      'Text: "Although critics claim subsidies fail, evidence shows grid stability improves." | Statement: "The writer views subsidies as useless." -> NO',
    practiceRoute: '/practice/reading/practice',
    bangla: {
      whatItAsks:
        'প্যাসেজের তথ্য নয় বরং **লেখকের নিজস্ব মতামত বা দাবির (Writer’s Views)** সাথে বিবৃতিটি মিললে YES, লেখকের মতের বিপরীত হলে NO, এবং লেখক কিছু না বলে থাকলে NOT GIVEN দিতে হয়।',
      bdMistake:
        'একটি বড় ভুল হলো তাড়াহুড়োয় YES/NO-এর বদলে TRUE/FALSE লেখা! আরেকটি ভুল হলো প্যাসেজে উদ্ধৃত **অন্য কোনো গবেষক বা সমালোচকের মতামতকে** লেখকের মত ভেবে নেওয়া।',
      example:
        'প্যাসেজ: "Many economists argue tariffs slow trade, yet I contend local jobs benefit first." → লেখকের মত শেষে ("yet I contend..."), শুরুতে নয়।'
    }
  },
  {
    id: 'reading-matching-headings',
    module: 'reading',
    title: 'Matching Headings',
    partLabel: 'Passages 1–3 · Paragraph Theme',
    whatItAsksEn:
      'Choose the heading (i, ii, iii…) that best summarises the overarching topic of each labelled paragraph rather than a minor supporting detail.',
    exampleEn:
      'Paragraph C details 700-fold expansion and 75% efficiency -> Correct Heading: "i) Volumetric Expansion and Efficiency"',
    practiceRoute: '/practice/reading/practice',
    bangla: {
      whatItAsks:
        'প্রতিটি প্যারাগ্রাফের মূল ভাব (Central Theme) বুঝে তালিকা থেকে সবচেয়ে উপযুক্ত শিরোনাম (i, ii, iii...) মেলাতে হয়।',
      bdMistake:
        'পুরো প্যারাগ্রাফের প্রথম ২ লাইন ও শেষ লাইন না পড়ে মাঝখানে কোনো একটি চেনা শব্দ ("Solar" বা "Costs") দেখেই ওই নামের হেডিং বেছে নেওয়া (Word-Matching Distractor)।',
      example:
        'প্যারাগ্রাফ B-তে পুরোটা সময় Liquid Air Energy Storage-এর গঠন নিয়ে কথা বলে শেষে একবার "unlike solar arrays" লিখলে হেডিং হবে LAES, "Solar Arrays" নয়।'
    }
  },
  {
    id: 'reading-matching-info',
    module: 'reading',
    title: 'Matching Information (Paragraph Locating)',
    partLabel: 'Passages 1–3 · Non-Sequential',
    whatItAsksEn:
      'Identify which paragraph (A–G) contains a specific piece of evidence, example, explanation, or contrast. Answers do not appear in text order.',
    exampleEn:
      'Prompt: "Which paragraph explains why rare mineral dust triggers freezing?" -> Scan synonyms ("volcanic ash / aerosol") in Paragraph D.',
    practiceRoute: '/practice/reading/practice',
    bangla: {
      whatItAsks:
        'প্রশ্নে চাওয়া একটি নির্দিষ্ট উদাহরণ, কারণ, তুলনা বা পরিসংখ্যান কোন প্যারাগ্রাফে (A–G) আছে তা খুঁজে বের করতে হয়; একই প্যারাগ্রাফ একাধিকবার উত্তর হতে পারে।',
      bdMistake:
        'প্রশ্নগুলো প্যাসেজে সিরিয়াল অনুযায়ী (in order) থাকবে ভেবে আগের প্যারাগ্রাফ বাদ দিয়ে শুধু নিচে খুঁজতে থাকা, অথবা প্যারাগ্রাফের প্রতিটি শব্দের বাংলা অনুবাদ করতে গিয়ে সময় নষ্ট করা।',
      example:
        'প্রশ্নে থাকলে "economic drawback", প্যারাগ্রাফে স্ক্যান করে খুঁজতে হবে "steep capital cost / financially unviable"-এর মতো সমার্থক শব্দ।'
    }
  },
  {
    id: 'reading-matching-features',
    module: 'reading',
    title: 'Matching Features, People & Dates',
    partLabel: 'Passages 2–3 · Attribution',
    whatItAsksEn:
      'Connect researchers, historical eras, or institutions listed in a box with their verified discoveries, claims, or characteristics in the passage.',
    exampleEn:
      'Prompt: "Confirmed sleep deprivation reduces prefrontal connectivity" -> Scan all mentions of Dr. Chen across Paragraphs B and E -> Match Dr. Chen.',
    practiceRoute: '/practice/reading/practice',
    bangla: {
      whatItAsks:
        'প্যাসেজে উল্লিখিত গবেষক, লেখক, প্রতিষ্ঠান বা সময়কালের সাথে তাঁদের নির্দিষ্ট মতামত বা আবিষ্কার মেলাতে হয়।',
      bdMistake:
        'একজন গবেষকের নাম প্যারাগ্রাফ B ও E—দুই জায়গাতেই থাকলে কেবল প্রথম জায়গায় নাম দেখেই উত্তর বসানো; অথচ প্যারাগ্রাফ E-তে তাঁর মূল উপসংহার বা ভিন্নমত লেখা ছিল।',
      example:
        'Dr. Patel প্যারাগ্রাফ B-তে পুরনো থিওরি উল্লেখ করে প্যারাগ্রাফ E-তে নিজের পরীক্ষার ফল দিলে, পরীক্ষকের প্রশ্ন অনুযায়ী প্যারাগ্রাফ E-এর তথ্যই ম্যাচ করতে হবে।'
    }
  },
  {
    id: 'reading-multiple-choice',
    module: 'reading',
    title: 'Multiple Choice Questions (A–D)',
    partLabel: 'Passages 1–3 · Detail & Purpose',
    whatItAsksEn:
      'Select the single best answer among four options by verifying both meaning and scope against the relevant paragraph.',
    exampleEn:
      'Passage: "40-year lifecycle with zero toxicity." Prompt: "What advantage is confirmed?" -> Option B: Long-term environmental safety.',
    practiceRoute: '/practice/reading/practice',
    bangla: {
      whatItAsks:
        'প্যাসেজের কোনো অংশের মূল কারণ, উদ্দেশ্য বা ফলাফল অনুযায়ী চারটি অপশন (A–D) থেকে সবচেয়ে সঠিক উত্তরটি বেছে নিতে হয়।',
      bdMistake:
        'যে অপশনে প্যাসেজের কঠিন ও হুবহু শব্দ ব্যবহার করা হয়েছে সেটিকেই সঠিক ধরে নেওয়া — অথচ সেখানে ছোট একটি শব্দ (যেমন "never" বা "only") পুরো অর্থ বদলে দিয়েছে। ভুল ৩টি অপশন বাদ দেওয়ার (Elimination) অভ্যাস না রাখা।',
      example:
        'অপশন A-তে প্যাসেজের শব্দ মিলিয়ে লিখেছে "Cobalt extraction drives LAES", আর প্যাসেজে লেখা ছিল "requires NO cobalt" → কেবল শব্দ মিলে গেলেই উত্তর সঠিক হয় না।'
    }
  },
  {
    id: 'reading-summary-note-table',
    module: 'reading',
    title: 'Summary, Note, Table & Sentence Completion',
    partLabel: 'Passages 1–3 · Exact Word Copy',
    whatItAsksEn:
      'Fill gaps in a summary or table using exact words lifted directly from the passage (or from a provided word-bank box) while obeying word limits and grammar.',
    exampleEn:
      'Passage: "discharge durations exceeding eight hours." | Prompt: "Superior for durations over ____" (TWO WORDS) -> EIGHT HOURS',
    practiceRoute: '/practice/reading/practice',
    bangla: {
      whatItAsks:
        'প্যাসেজ থেকে হুবহু শব্দ নিয়ে (অথবা বক্সে দেওয়া শব্দ তালিকা থেকে সমার্থক শব্দ বেছে নিয়ে) সারাংশ বা বাক্যের শূন্যস্থান পূরণ করতে হয়।',
      bdMistake:
        'প্যাসেজের শব্দ হুবহু কপি না করে নিজের ভাষায় পরিবর্তন করা বা plural "-s" বাদ দেওয়া; এছাড়া NO MORE THAN TWO WORDS-এর নিয়ম ভেঙে তিন শব্দ লিখে ফেলা।',
      example:
        'প্যাসেজে লেখা "seventy-five percent efficiency" — কিন্তু শূন্যস্থানের পরেই "%" চিহ্ন থাকলে উত্তরে "75%" না লিখে শুধু "75" লিখতে হবে।'
    }
  },
  {
    id: 'reading-short-answer-vocab',
    module: 'reading',
    title: 'Short-Answer & Vocabulary-in-Context',
    partLabel: 'Passages 1–3 · Precision & Context',
    whatItAsksEn:
      'Provide short factual answers straight from the text or identify the contextual meaning of a highlighted word within its surrounding sentence.',
    exampleEn:
      'Passage: "Ambient air plummets to -196°C, condensing into liquid." | Prompt: "\"Plummets\" means:" -> A) Drops sharply',
    practiceRoute: '/practice/reading/practice',
    bangla: {
      whatItAsks:
        'প্যাসেজ থেকে সরাসরি নির্দিষ্ট তথ্য (সংখ্যা, কারণ, উপাদান) অথবা বাক্যের প্রসঙ্গ অনুযায়ী একটি কঠিন শব্দের কাছাকাছি অর্থ বের করতে হয়।',
      bdMistake:
        'আগে জানা শব্দের অভিধানিক অর্থ অন্ধভাবে বসিয়ে দেওয়া, অথচ আগের ও পরের বাক্য ("-196°C" বা "condensing") দেখলেই বোঝা যায় এখানে শব্দটি ভিন্ন অর্থে ব্যবহৃত হয়েছে।',
      example:
        '"Temperatures plummet to -196°C" — এখানে "plummet" মানে শুধু পড়া নয়, বরং প্রসঙ্গ অনুযায়ী "Drops sharply" (হঠাৎ তীব্রভাবে কমে যাওয়া)।'
    }
  },

  // =========================================================================
  // WRITING (7 QUESTION TYPES)
  // =========================================================================
  {
    id: 'writing-t1-charts-tables',
    module: 'writing',
    title: 'Task 1 Academic — Line, Bar, Pie & Table',
    partLabel: 'Task 1 · 150+ Words · 20 Mins',
    whatItAsksEn:
      'Summarise the main trends, extremes, and meaningful comparisons across charts or tables objectively, featuring a clear Overview and supporting data paragraphs.',
    exampleEn:
      'Overview: "Overall, solar capacity surged sharply across all three nations, whereas coal consumption declined steadily." (Zero raw numbers inside Overview)',
    practiceRoute: '/practice/writing',
    bangla: {
      whatItAsks:
        'চার্ট বা টেবিলের সবচেয়ে বড় ও ছোট প্রবণতাগুলো নিয়ে একটি **Overview** এবং মূল সংখ্যাগুলো তুলনা করে ২টি Body প্যারাগ্রাফে কমপক্ষে ১৫০ শব্দে নিরপেক্ষ প্রতিবেদন লিখতে হয়।',
      bdMistake:
        '(১) **Overview প্যারাগ্রাফ না লেখা** বা Overview-এর ভেতরেই সব % ও সংখ্যা ঢুকিয়ে দেওয়া — এতে Task Achievement Band 5.0-এ আটকে যায়; (২) নিজের মনগড়া কারণ লেখা (যেমন "because population grew"), যা চার্টে দেওয়াই নেই!',
      example:
        'সঠিক Overview: "Overall, urban transit usage climbed across every age group, with commuters aged 18–30 recording the steepest rise." (সংখ্যাগুলো দেবেন Body প্যারাগ্রাফে)।'
    }
  },
  {
    id: 'writing-t1-maps-process',
    module: 'writing',
    title: 'Task 1 Academic — Maps & Process Diagrams',
    partLabel: 'Task 1 · Spatial / Sequenced',
    whatItAsksEn:
      'Describe step-by-step industrial or natural cycles using passive voice and sequencers, or compare two-period maps using compass directions and transformation verbs.',
    exampleEn:
      'Map sentence: "The former warehouse in the north-east corner was demolished and replaced by a pedestrian plaza by 2025."',
    practiceRoute: '/practice/writing',
    bangla: {
      whatItAsks:
        'Process diagram-এ একটি প্রক্রিয়ার প্রথম থেকে শেষ ধাপগুলো ধারাবাহিকভাবে (এবং Map-এ দুই সময়ের পরিবর্তন দিকনির্দেশনাসহ) স্পষ্টভাবে বর্ণনা করতে হয়।',
      bdMistake:
        'Process diagram-এ **Passive Voice** ("is heated / are sorted") বাদ দিয়ে বারবার "it heats / workers sort" লেখা এবং শুরু থেকে শেষ পর্যন্ত ধাপ সংখ্যা নিয়ে Overview না দেওয়া। Map-এ উত্তর-দক্ষিণ (north-west, opposite) উল্লেখ না করা।',
      example:
        'প্রক্রিয়া বর্ণনায় Passive Voice ও ধাপ সংযোগের উদাহরণ: "After the raw beans are washed and sorted by size, they are roasted at 200°C before being ground into powder."'
    }
  },
  {
    id: 'writing-t1-gt-letter',
    module: 'writing',
    title: 'Task 1 General Training — Formal, Semi-Formal & Informal Letters',
    partLabel: 'Task 1 GT · 150+ Words',
    whatItAsksEn:
      'Write a natural letter addressing every bullet point in the prompt while maintaining a consistent tone matching the recipient (stranger, manager, or close friend).',
    exampleEn:
      'Formal opener: "Dear Sir or Madam, I am writing to report a billing discrepancy on my annual library membership..." -> Sign-off: "Yours faithfully"',
    practiceRoute: '/practice/writing',
    bangla: {
      whatItAsks:
        'প্রশ্নে দেওয়া নির্দিষ্ট ৩টি বুলেট পয়েন্ট সম্পূর্ণভাবে কাভার করে প্রাপকের সাথে সম্পর্ক অনুযায়ী Formal, Semi-Formal বা Informal টোনে কমপক্ষে ১৫০ শব্দের চিঠি লিখতে হয়।',
      bdMistake:
        '৩টি বুলেট পয়েন্টের কোনো একটিকে ১ লাইনে সেরে বা বাদ দিয়ে যাওয়া এবং Formal চিঠিতে অজান্তেই Informal শব্দ ("hi", "a lot of stuff", contractions "I\'m") ও ভুল sign-off ("Yours sincerely" vs "Yours faithfully") ব্যবহার করা।',
      example:
        'নাম অজানা থাকলে `Dear Sir or Madam ... Yours faithfully`; নাম জানা থাকলে (`Dear Ms. Karim`) → `Yours sincerely`; বন্ধুকে লিখলে `Dear Tariq ... Best wishes`।'
    }
  },
  {
    id: 'writing-t2-opinion',
    module: 'writing',
    title: 'Task 2 — Opinion (Agree or Disagree)',
    partLabel: 'Task 2 · 250+ Words · 40 Mins',
    whatItAsksEn:
      'Take a clear, consistent position (strongly agree, strongly disagree, or partially agree) in the introduction and justify it with developed reasoning and examples.',
    exampleEn:
      'Thesis: "I completely agree that subsidising electric buses is more effective than widening urban highways for easing chronic congestion."',
    practiceRoute: '/practice/writing',
    bangla: {
      whatItAsks:
        'প্রদত্ত মতামতের সাথে আপনি একমত নাকি দ্বিমত — ভূমিকা থেকেই একটি **সুস্পষ্ট অবস্থান** নিয়ে ২টি যুক্তিপূর্ণ Body প্যারাগ্রাফ ও উপসংহারে কমপক্ষে ২৫০ শব্দে তা প্রমাণ করতে হয়।',
      bdMistake:
        '(১) "With the rapid development of science and technology" বা "Every coin has two sides"-এর মতো **মুখস্থ ও পুরনো টেমপ্লেট** দিয়ে লেখা শুরু করা; (২) ভূমিকায় "I strongly agree" লিখে Body ২-এ গিয়ে নিজের বক্তব্যের বিরুদ্ধে যুক্তি দেখানো।',
      example:
        'দুর্বল: "I will give my opinion at the end." → শক্তিশালী Band 8 Thesis: "This essay strongly agrees that preventive health taxes lower hospital burdens when paired with fresh food subsidies."'
    }
  },
  {
    id: 'writing-t2-discuss-both',
    module: 'writing',
    title: 'Task 2 — Discuss Both Views & Give Opinion',
    partLabel: 'Task 2 · Balanced Evaluation',
    whatItAsksEn:
      'Fairly examine why supporters hold both opposing viewpoints (one paragraph per view) and clearly state which view you support and why.',
    exampleEn:
      'Thesis: "While remote employment slashes commuting emissions, I believe hybrid schedules remain vital for mentoring early-career staff."',
    practiceRoute: '/practice/writing',
    bangla: {
      whatItAsks:
        'সমাজের দুটি বিপরীত মতামতকে আলাদা প্যারাগ্রাফে সমান গুরুত্ব দিয়ে ব্যাখ্যা করতে হয় এবং পাশাপাশি **আপনার নিজস্ব মতামত** স্পষ্টভাবে তুলে ধরতে হয়।',
      bdMistake:
        'উভয় দিক লিখলেও নিজের অবস্থান স্পষ্ট না করে উপসংহার পর্যন্ত অপেক্ষা করা, অথবা নিজের পছন্দের দিক নিয়ে পুরো প্রবন্ধ লিখে বিপরীত মতটিকে উপেক্ষা করা।',
      example:
        'Body 1-এ লিখুন "Proponents of remote work argue..." এবং Body 2-এ লিখুন "However, in-office collaboration..." সাথে "In my view..." যোগ করে অবস্থান পরিষ্কার করুন।'
    }
  },
  {
    id: 'writing-t2-advantages-disadvantages',
    module: 'writing',
    title: 'Task 2 — Advantages & Disadvantages (Outweigh)',
    partLabel: 'Task 2 · Comparative Judgement',
    whatItAsksEn:
      'Evaluate both benefits and drawbacks; whenever the prompt asks whether one outweighs the other, state and defend a clear overall verdict.',
    exampleEn:
      'Thesis: "Although rapid urbanisation strains affordable housing, the wider access to specialist healthcare and skilled employment clearly outweighs these drawbacks."',
    practiceRoute: '/practice/writing',
    bangla: {
      whatItAsks:
        'কোনো সিদ্ধান্ত বা প্রবণতার সুবিধা ও অসুবিধা বিশ্লেষণ করতে হয় — আর "Do advantages outweigh disadvantages?" থাকলে কোন দিকটি ভারী তা সুস্পষ্টভাবে প্রমাণ করতে হয়।',
      bdMistake:
        'Outweigh প্রশ্নে শুধু ২টি সুবিধা আর ২টি অসুবিধার তালিকা দিয়ে "Both have pros and cons" লিখে শেষ করা — কোন পাল্লা ভারী তা না বললে Task Response Band 6.0-এ আটকে যায়।',
      example:
        'যদি মনে করেন সুবিধা বেশি, তবে অসুবিধার প্যারাগ্রাফটি ছোট রেখে দেখান কীভাবে তা সামাল দেওয়া যায় এবং সুবিধার প্যারাগ্রাফে দীর্ঘমেয়াদী প্রভাব জোর দিয়ে লিখুন।'
    }
  },
  {
    id: 'writing-t2-problem-solution-double',
    module: 'writing',
    title: 'Task 2 — Problem / Cause & Solution · Double Question',
    partLabel: 'Task 2 · Targeted Responses',
    whatItAsksEn:
      'Directly answer both parts of the prompt—either root causes paired with concrete policy solutions, or two distinct direct questions—each in its own dedicated paragraph.',
    exampleEn:
      'Specific solution: "Rather than vague campaigns, municipal governments should pair congestion pricing with dedicated electric bus corridors."',
    practiceRoute: '/practice/writing',
    bangla: {
      whatItAsks:
        'প্রশ্নে থাকা **দুটি আলাদা অংশের** (কারণ ও সমাধান অথবা দুটি সরাসরি প্রশ্ন) প্রতিটি আলাদা আলাদা Body প্যারাগ্রাফে সুনির্দিষ্ট যুক্তি ও বাস্তব উদাহরণসহ উত্তর দিতে হয়।',
      bdMistake:
        'সমাধান লিখতে গিয়ে প্রতিবার "Government should take steps / people must be aware"-এর মতো ভাসা-ভাসা সাধারণ কথা লেখা এবং Double Question-এর দ্বিতীয় প্রশ্নটি ভুলে যাওয়া বা ১ বাক্যে শেষ করা।',
      example:
        '"Raise awareness"-এর বদলে লিখুন: "Schools can integrate mandatory media-literacy modules so teenagers verify online news sources independently."'
    }
  },

  // =========================================================================
  // SPEAKING (4 QUESTION TYPES)
  // =========================================================================
  {
    id: 'speaking-part1-interview',
    module: 'speaking',
    title: 'Part 1 — Introduction & Everyday Interview',
    partLabel: '4–5 Minutes · Familiar Topics',
    whatItAsksEn:
      'Respond naturally in 2–4 well-connected sentences to short examiner questions about your hometown, studies, work, daily habits, and preferences.',
    exampleEn:
      'Examiner: "Do you prefer mornings or evenings?" -> "I am definitely more productive at night because my neighbourhood in Dhaka gets quiet after 10 p.m., letting me concentrate."',
    practiceRoute: '/practice/speaking/practice',
    bangla: {
      whatItAsks:
        'পড়াশোনা, কাজ, শহর, শখ বা দৈনন্দিন অভ্যাসের মতো পরিচিত বিষয়ে পরীক্ষকের সংক্ষিপ্ত প্রশ্নের সাবলীল ও স্বাভাবিক উত্তর (২–৪টি পূর্ণ বাক্য) দিতে হয়।',
      bdMistake:
        '"Yes", "No", "Fine" বলে এক শব্দে থেমে যাওয়া — অথবা বিপরীতভাবে প্রতিটি ছোট প্রশ্নে মুখস্থ "Actually, to be honest, first of all..." দিয়ে ২ মিনিটের বক্তৃতা শুরু করা।',
      example:
        'প্রশ্ন: "Do you enjoy cooking?" → সংক্ষিপ্ত ভালো ফর্মুলা (উত্তর + কারণ): "I quite enjoy it on weekends. Preparing spicy curries with my family helps me unwind after university classes."'
    }
  },
  {
    id: 'speaking-part2-cue-card',
    module: 'speaking',
    title: 'Part 2 — Candidate Task Card (Long Turn)',
    partLabel: '1 Min Prep + Up to 2 Min Talk',
    whatItAsksEn:
      'Use 60 seconds to jot quick keyword notes on the cue card topic, then speak continuously for 1–2 minutes covering the story or experience until the examiner stops you.',
    exampleEn:
      'Card: "Describe a useful skill you learned." Prep shorthand: Python coding | 2024 summer | debug struggle | now builds charts -> Tell as a cohesive narrative.',
    practiceRoute: '/practice/speaking/practice',
    bangla: {
      whatItAsks:
        'কার্ডে দেওয়া মূল বিষয় ও ৩–৪টি নির্দেশনা দেখে **১ মিনিট প্রস্তুতি** নিয়ে পরীক্ষক না থামানো পর্যন্ত (১ থেকে ২ মিনিট) বিরতিহীনভাবে নিজের অভিজ্ঞতা বা গল্প বলতে হয়।',
      bdMistake:
        '(১) ১ মিনিটে পূর্ণ বাক্য লিখতে গিয়ে অর্ধেক সময় নষ্ট করা; (২) ৪৫ সেকেন্ডেই থেমে যাওয়া; (৩) অতীতের ঘটনা ("Describe a time when...") বলার সময় সব verb Present Tense-এ বলা।',
      example:
        'নোটপ্যাডে লিখুন শুধু ৩–৪টি keyword (কোথায়, কার সাথে, কী বাধা, অনুভূতি) এবং Past Tense ("worked, felt, realised") ঠিক রেখে পুরো ২ মিনিট গল্পের মতো বলুন।'
    }
  },
  {
    id: 'speaking-part3-discussion',
    module: 'speaking',
    title: 'Part 3 — Abstract Two-Way Discussion',
    partLabel: '4–5 Minutes · Analytical Follow-Up',
    whatItAsksEn:
      'Discuss broader social trends, generational shifts, pros and cons, and future predictions linked to your Part 2 topic with developed reasons and contrasts.',
    exampleEn:
      'Examiner: "How has skill-learning changed for young people?" -> "Compared to older generations who relied on formal apprenticeships, youth today tend to use self-paced online tutorials..."',
    practiceRoute: '/practice/speaking/practice',
    bangla: {
      whatItAsks:
        'পার্ট ২-এর টপিকের সাথে মিল রেখে বৃহত্তর সমাজ, প্রযুক্তি, শিক্ষা বা ভবিষ্যৎ নিয়ে পরীক্ষকের গভীর প্রশ্নে তুলনা, কারণ ও ব্যাখ্যাসহ ৪–৬ বাক্যে যুক্তি দিতে হয়।',
      bdMistake:
        'পার্ট ৩-এও নিজের ব্যক্তিগত জীবনের গল্প বলা (যেমন "My cousin bought a car..."), যেখানে পরীক্ষক চাচ্ছেন সমাজ বা মানুষের **সাধারণ প্রবণতা**! আর "always / 100%" না বলে "tend to / might" ব্যবহার না করা।',
      example:
        'ব্যক্তিগত উত্তরের বদলে বলুন: "In many fast-growing cities, commuters increasingly prefer ride-sharing apps over owning cars because of rising parking costs."'
    }
  },
  {
    id: 'speaking-rubric-delivery',
    module: 'speaking',
    title: 'Speaking Delivery & Pronunciation Focus (FC · LR · GRA · PR)',
    partLabel: 'All 3 Parts · Live Interview Criteria',
    whatItAsksEn:
      'Examiners score Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy, and clear, intelligible Pronunciation across the live face-to-face interview.',
    exampleEn:
      'Natural hesitation repair: Instead of repeating "umm basically", bridge smoothly with "Let me think for a second — I would probably say..."',
    practiceRoute: '/practice/speaking/practice',
    bangla: {
      whatItAsks:
        'সম্পূর্ণ সাক্ষাৎকারে আপনি কতটা নির্বিঘ্নে কথা বলতে পারেন, কথার মাঝে স্বাভাবিক যুক্তি থাকে কিনা, যথাযথ শব্দ/ব্যাকরণ ব্যবহার করেন কিনা এবং আপনার উচ্চারণ কতটা স্পষ্ট — এ ৪টি দিক মূল্যায়ন করা হয়।',
      bdMistake:
        'কৃত্রিম ব্রিটিশ অ্যাকসেন্ট নকল করতে গিয়ে উচ্চারণ জটিল ও অস্পষ্ট করে ফেলা, "umm / basically / actually" অতিরিক্ত বলা, এবং বাংলা উচ্চারণের প্রভাবে "P/F" বা "V/B" ও ক্রিয়ার শেষের "-ed/-s" বাদ দিয়ে যাওয়া।',
      example:
        'কোনো নির্দিষ্ট দেশের অ্যাকসেন্ট নয় — শব্দের **stress** ও **"-s / -ed"** স্পষ্ট রেখে স্বাভাবিক গতিতে বললেই Pronunciation-এ Band 7.5+ পাওয়া যায়।'
    }
  }
];
