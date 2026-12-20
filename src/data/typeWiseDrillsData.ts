import type { DrillQuestionTypeId } from '../utils/typeWiseStatsStore';

export interface TypeWiseQuestionTypeMeta {
  id: DrillQuestionTypeId;
  label: string;
  shortLabel: string;
  skill: 'Reading' | 'Listening';
  tipEn: string;
  tipBn: string;
}

export interface TypeWiseDrillQuestion {
  id: string;
  typeId: DrillQuestionTypeId;
  skill: 'Reading' | 'Listening';
  title: string;
  contextPassage: string;
  prompt: string;
  options?: string[];
  answer: string;
  acceptVariants?: string[];
  explanationEn: string;
  explanationBn: string;
}

export const TYPE_WISE_META: TypeWiseQuestionTypeMeta[] = [
  {
    id: 'tfng',
    label: 'True / False / Not Given',
    shortLabel: 'TFNG',
    skill: 'Reading',
    tipEn: 'FALSE means directly contradicted. NOT GIVEN means the idea is missing or unprovable.',
    tipBn: 'তথ্য সরাসরি বিপরীত হলে FALSE, আর অনুচ্ছেদে উল্লেখ না থাকলে বা নিশ্চিত করা না গেলে NOT GIVEN।'
  },
  {
    id: 'ynng',
    label: 'Yes / No / Not Given',
    shortLabel: 'YNNG',
    skill: 'Reading',
    tipEn: 'Match the writer’s opinion or claim—not general world knowledge.',
    tipBn: 'লেখকের নিজস্ব মতামত বা দাবি মিলান—সাধারণ জ্ঞানের ওপর নির্ভর করবেন না।'
  },
  {
    id: 'matching_headings',
    label: 'Matching Headings',
    shortLabel: 'Headings',
    skill: 'Reading',
    tipEn: 'Read the first and last sentences of the paragraph to capture the main idea, not a single detail.',
    tipBn: 'একটি ছোট উদাহরণের বদলে পুরো প্যারাগ্রাফের মূল ভাব ধরতে প্রথম ও শেষ বাক্য পড়ুন।'
  },
  {
    id: 'matching_info',
    label: 'Matching Information',
    shortLabel: 'Match Info',
    skill: 'Reading',
    tipEn: 'Watch for paraphrased nouns (e.g., “cost” → “financial burden”).',
    tipBn: 'সমার্থক শব্দের পরিবর্তন খেয়াল করুন (যেমন “cost” বদলে “financial burden”)।'
  },
  {
    id: 'summary_completion',
    label: 'Summary Completion',
    shortLabel: 'Summary',
    skill: 'Reading',
    tipEn: 'Check grammar form (noun/verb/plural) and obey the word limit strictly.',
    tipBn: 'শূন্যস্থানে কোন পদ বসবে (noun/verb/plural) এবং শব্দসীমা অবশ্যই পরীক্ষা করুন।'
  },
  {
    id: 'multiple_choice',
    label: 'Multiple Choice (MCQ)',
    shortLabel: 'MCQ',
    skill: 'Listening',
    tipEn: 'Eliminate options that speakers mention only to reject or change later.',
    tipBn: 'স্পিকার যে অপশনটি প্রথমে বলে পরে বাতিল বা সংশোধন করে, সেটি বাদ দিন।'
  },
  {
    id: 'form_note_completion',
    label: 'Form / Note Completion',
    shortLabel: 'Form Notes',
    skill: 'Listening',
    tipEn: 'Predict the missing data type before audio starts (postcode, date, price, surname).',
    tipBn: 'অডিও শুরুর আগেই বুঝে নিন কী লাগবে—পোস্টকোড, তারিখ, দাম নাকি পদবি।'
  },
  {
    id: 'sentence_completion',
    label: 'Sentence Completion',
    shortLabel: 'Sentences',
    skill: 'Reading',
    tipEn: 'Copy the exact word(s) from the passage without changing spelling or tense.',
    tipBn: 'প্যাসেজ থেকে হুবহু সঠিক শব্দটি নিন—বানান বা টেন্স পরিবর্তন করবেন না।'
  },
  {
    id: 'map_labelling',
    label: 'Map / Plan Labelling',
    shortLabel: 'Map Plan',
    skill: 'Listening',
    tipEn: 'Track directional anchors: “opposite”, “adjacent to”, “far corner”, “just past”.',
    tipBn: 'দিকনির্দেশনামূলক শব্দ ধরুন: opposite, adjacent to, far corner, just past।'
  },
  {
    id: 'short_answer',
    label: 'Short Answer Questions',
    shortLabel: 'Short Ans',
    skill: 'Listening',
    tipEn: 'Never exceed the stated word limit (e.g., NO MORE THAN TWO WORDS).',
    tipBn: 'নির্ধারিত শব্দসীমা কখনোই অতিক্রম করবেন না।'
  }
];

export const TYPE_WISE_DRILL_QUESTIONS: TypeWiseDrillQuestion[] = [
  // TFNG
  {
    id: 'tw_tfng_1',
    typeId: 'tfng',
    skill: 'Reading',
    title: 'Urban Roof Gardens',
    contextPassage: 'A municipal survey across twelve coastal towns found that buildings fitted with green roofs lowered indoor summer temperatures by up to 3.4°C. Although installation costs initially discouraged small landlords, maintenance fees over a decade proved substantially lower than repairing heat-damaged asphalt.',
    prompt: 'Small landlords were reluctant to install green roofs at first because of upkeep expenses.',
    options: ['TRUE', 'FALSE', 'NOT GIVEN'],
    answer: 'FALSE',
    explanationEn: 'The text states initial *installation costs* discouraged small landlords, while *maintenance fees* (upkeep) were actually lower over time.',
    explanationBn: 'প্যাসেজে বলা আছে শুরুর *ইনস্টলেশন খরচ* তাদের নিরুৎসাহিত করেছিল; কিন্তু দীর্ঘমেয়াদে রক্ষণাবেক্ষণ খরচ (upkeep) বরং কম ছিল।'
  },
  {
    id: 'tw_tfng_2',
    typeId: 'tfng',
    skill: 'Reading',
    title: 'Tidal Energy Turbines',
    contextPassage: 'Unlike wind farms, tidal turbines operate beneath the ocean surface where currents follow predictable lunar cycles. Marine biologists are currently monitoring whether acoustic hum from newer blade designs alters dolphin migration routes.',
    prompt: 'Newer turbine blade designs have already forced dolphins to abandon coastal bays.',
    options: ['TRUE', 'FALSE', 'NOT GIVEN'],
    answer: 'NOT GIVEN',
    explanationEn: 'Biologists are *currently monitoring* whether it alters migration routes; no conclusion is given yet.',
    explanationBn: 'জীববিজ্ঞানীরা এখনো পর্যবেক্ষণ করছেন প্রভাব পড়ে কি না—ফলাফল নিশ্চিতভাবে বলা হয়নি, তাই NOT GIVEN।'
  },
  // YNNG
  {
    id: 'tw_ynng_1',
    typeId: 'ynng',
    skill: 'Reading',
    title: 'Remote Work Productivity',
    contextPassage: 'Critics often claim that remote teams lose creative spontaneity. Yet in my view, structured asynchronous tools frequently yield deeper ideas because quieter staff members finally have space to refine proposals before sharing them.',
    prompt: 'The writer believes remote work can help reserved employees contribute stronger ideas.',
    options: ['YES', 'NO', 'NOT GIVEN'],
    answer: 'YES',
    explanationEn: '“In my view... quieter staff members finally have space to refine proposals” directly matches the claim.',
    explanationBn: '“in my view... quieter staff members” অংশটি সরাসরি লেখকের মতামতের সাথে মিলে যায়।'
  },
  // Matching Headings
  {
    id: 'tw_mh_1',
    typeId: 'matching_headings',
    skill: 'Reading',
    title: 'Ancient Seed Vaults',
    contextPassage: 'To survive decades without refrigeration, desert farmers sealed grain inside clay jars lined with ash. This simple coating absorbed residual moisture and deterred beetles, allowing villages to replant staple crops even after three consecutive droughts.',
    prompt: 'Choose the best heading for the paragraph above.',
    options: [
      'A. Modern robotic seed storage facilities',
      'B. Low-tech preservation against climate stress',
      'C. Trade routes of ancient grain merchants',
      'D. Rising global demand for organic rice'
    ],
    answer: 'B. Low-tech preservation against climate stress',
    explanationEn: 'The paragraph explains a simple clay-and-ash method that preserved seeds through multi-year droughts.',
    explanationBn: 'প্যারাগ্রাফে মাটির পাত্র ও ছাই ব্যবহার করে খরার সময়েও বীজ সংরক্ষণের সহজ পদ্ধতির কথা বলা হয়েছে।'
  },
  // Matching Information
  {
    id: 'tw_mi_1',
    typeId: 'matching_info',
    skill: 'Reading',
    title: 'Night-Sky Tourism',
    contextPassage: 'Paragraph A: Rural councils once viewed dark-sky ordinances as restrictive. Paragraph B: By shielding streetlamps downward, one mountain village cut electricity bills by 42% while doubling winter lodge bookings. Paragraph C: Amateur astronomers still advise bringing warm layers.',
    prompt: 'Which paragraph mentions a financial saving achieved alongside higher visitor numbers?',
    options: ['Paragraph A', 'Paragraph B', 'Paragraph C'],
    answer: 'Paragraph B',
    explanationEn: '“cut electricity bills by 42%” = financial saving, and “doubling winter lodge bookings” = higher visitor numbers.',
    explanationBn: 'বিদ্যুৎ বিল ৪২% কমানো (আর্থিক সাশ্রয়) ও দর্শনার্থী দ্বিগুণ হওয়ার তথ্যটি Paragraph B-তে আছে।'
  },
  // Summary Completion
  {
    id: 'tw_sum_1',
    typeId: 'summary_completion',
    skill: 'Reading',
    title: 'Acoustic Glass Innovation',
    contextPassage: 'By laminating two thin panes around a microscopic polymer layer, engineers developed glazing that absorbs mid-frequency traffic noise without reducing natural daylight entering office floors.',
    prompt: 'Complete with ONE WORD from the passage: A thin ________ layer inside laminated glass dampens road noise.',
    answer: 'polymer',
    explanationEn: '“a microscopic polymer layer” fits grammatically between “thin” and “layer”.',
    explanationBn: '“microscopic polymer layer” অংশ থেকে সঠিক এক শব্দটি হলো polymer।'
  },
  // Multiple Choice
  {
    id: 'tw_mcq_1',
    typeId: 'multiple_choice',
    skill: 'Listening',
    title: 'Campus Bike Scheme',
    contextPassage: 'Advisor: “The annual bike pass used to be £35, and students asked about a monthly £8 option. Starting September, we scrapped both and introduced a single semester pass for £22, which includes free puncture repair.”',
    prompt: 'How much does a student pay for the new semester bike pass?',
    options: ['£8', '£22', '£35'],
    answer: '£22',
    explanationEn: '£35 and £8 are distractors from old/rejected options. The active semester pass costs £22.',
    explanationBn: '£35 ও £8 দুটি বিভ্রান্তিকর তথ্য (বাতিল)। নতুন সেমিস্টার পাসের আসল দাম £22।'
  },
  // Form / Note Completion
  {
    id: 'tw_form_1',
    typeId: 'form_note_completion',
    skill: 'Listening',
    title: 'Library Room Booking',
    contextPassage: 'Student: “I’d like the seminar room on the 14th.” Receptionist: “Hold on—the 14th is fully booked for exams. How about the 40th? Oh sorry, I mean the 24th—room B7, next to the lift.”',
    prompt: 'Complete the booking note — Room code: ________',
    answer: 'B7',
    acceptVariants: ['b7'],
    explanationEn: 'Ignore the date self-correction distraction and capture the exact room code “B7”.',
    explanationBn: 'তারিখের বিভ্রান্তি বাদ দিয়ে সঠিক রুম কোডটি লিখুন: B7।'
  },
  // Sentence Completion
  {
    id: 'tw_sent_1',
    typeId: 'sentence_completion',
    skill: 'Reading',
    title: 'Coral Heat Resilience',
    contextPassage: 'Marine researchers discovered that reef systems exposed to mild daily temperature fluctuations recover far faster after extreme heatwaves than corals living in unusually stable lagoons.',
    prompt: 'Complete with ONE WORD: Corals adapted to small temperature ________ tend to bounce back sooner.',
    answer: 'fluctuations',
    explanationEn: 'Plural noun “fluctuations” matches the exact word in the passage.',
    explanationBn: 'প্যাসেজের হুবহু বহুবচন শব্দটি হলো fluctuations।'
  },
  // Map Labelling
  {
    id: 'tw_map_1',
    typeId: 'map_labelling',
    skill: 'Listening',
    title: 'Botanical Garden Walk',
    contextPassage: 'Guide: “Walk straight through the North Gate past the fountain. Keep going until the path forks. Don’t turn right toward the café; instead, take the left bend and the Orchid Pavilion is the second glass building directly opposite the pond.”',
    prompt: 'Where is the Orchid Pavilion located?',
    options: [
      'A. Immediately right of the North Gate',
      'B. Along the left fork, opposite the pond',
      'C. Behind the café beside the fountain'
    ],
    answer: 'B. Along the left fork, opposite the pond',
    explanationEn: 'The guide explicitly rejects turning right toward the café and places it along the left fork, opposite the pond.',
    explanationBn: 'ডানদিকে ক্যাফের দিকটি বাতিল করে বাম বাঁকের পুকুরের বিপরীতে Orchid Pavilion-এর অবস্থান বলা হয়েছে।'
  },
  // Short Answer
  {
    id: 'tw_sa_1',
    typeId: 'short_answer',
    skill: 'Listening',
    title: 'Museum Volunteer Briefing',
    contextPassage: 'Coordinator: “Before doors open at 9:30, volunteers should collect a security lanyard from the west desk. Do not pick up keys yet—those stay with the duty manager until 10 o’clock.”',
    prompt: 'NO MORE THAN TWO WORDS: What must volunteers collect before 9:30?',
    answer: 'security lanyard',
    acceptVariants: ['a security lanyard', 'lanyard'],
    explanationEn: '“collect a security lanyard” is exact; keys are only available after 10 o’clock.',
    explanationBn: '৯:৩০-এর আগে security lanyard সংগ্রহ করতে হবে; চাবি ১০টার আগে দেওয়া হয় না।'
  }
];
