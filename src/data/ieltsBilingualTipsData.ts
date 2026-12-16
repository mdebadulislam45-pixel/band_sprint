export type TipsModuleId = 'listening' | 'reading' | 'writing' | 'speaking' | 'exam_day';

export interface BilingualTipItem {
  id: string;
  module: TipsModuleId;
  categoryEn: string;
  categoryBn: string;
  bandImpact: string;
  titleEn: string;
  titleBn: string;
  tipEn: string;
  tipBn: string;
  trapEn: string;
  trapBn: string;
  exampleEn: string;
  exampleBn: string;
}

export const TIPS_MODULE_META: Record<
  TipsModuleId,
  { labelEn: string; labelBn: string; descriptionEn: string; descriptionBn: string }
> = {
  listening: {
    labelEn: 'Listening',
    labelBn: 'লিসেনিং',
    descriptionEn: 'Distractor traps, pre-listening prediction, and Section 3–4 accuracy.',
    descriptionBn: 'ডিস্ট্র্যাক্টর ফাঁদ, অডিওর আগে অনুমান ও Section 3–4-এ নির্ভুল উত্তর লেখার কৌশল।'
  },
  reading: {
    labelEn: 'Reading',
    labelBn: 'রিডিং',
    descriptionEn: 'TFNG vs False precision, skimming vs scanning, and 20-min pacing.',
    descriptionBn: 'TFNG বনাম False পার্থক্য, স্কিমিং-স্ক্যানিং ও ৬০ মিনিটে ৪০ প্রশ্ন শেষ করার কৌশল।'
  },
  writing: {
    labelEn: 'Writing',
    labelBn: 'রাইটিং',
    descriptionEn: 'Task 1 overviews, Task 2 PEEL depth, and breaking template ceilings.',
    descriptionBn: 'Task 1 Overview ফর্মুলা, Task 2 গভীর যুক্তি এবং মুখস্থ টেমপ্লেট এড়ানোর উপায়।'
  },
  speaking: {
    labelEn: 'Speaking',
    labelBn: 'স্পিকিং',
    descriptionEn: 'Part 1–3 frameworks, hedging, and Bangladeshi pronunciation clarity.',
    descriptionBn: 'Part 1–3 উত্তর কাঠামো, স্বাভাবিক ভঙ্গি ও বাংলাদেশী উচ্চারণের সাধারণ ভুল সংশোধন।'
  },
  exam_day: {
    labelEn: 'Exam-Day & CD',
    labelBn: 'পরীক্ষার দিন ও CD',
    descriptionEn: 'Computer-Delivered shortcuts, OSR strategy, and passport readiness.',
    descriptionBn: 'কম্পিউটার টেস্টের শর্টকাট, One Skill Retake (OSR) ও পরীক্ষার দিনের করণীয়।'
  }
};

export const IELTS_BILINGUAL_TIPS: BilingualTipItem[] = [
  // =========================================================================
  // LISTENING (5 TIPS)
  // =========================================================================
  {
    id: 'tip_lis_1',
    module: 'listening',
    categoryEn: 'Distractor Defence',
    categoryBn: 'ডিস্ট্র্যাক্টর প্রতিরোধ',
    bandImpact: 'Band 6.5 -> 8.0',
    titleEn: 'Catch Self-Corrections ("Oh wait, actually...")',
    titleBn: 'বক্তার নিজের কথা সংশোধনের (Self-Correction) ফাঁদ চেনা',
    tipEn:
      'In Part 1 & 2, speakers routinely state an old date, fee, or postcode and immediately revise it using "sorry", "actually", "no, hang on", or "that changed last week". Never lock your pen on the first number you hear.',
    tipBn:
      'Part 1 ও 2-এ বক্তা প্রায়ই প্রথমে একটি ভুল তারিখ, ফি বা পোস্টকোড বলে পরক্ষণেই "actually", "sorry", বা "that changed" বলে আসল উত্তরটি দেয়। তাই প্রথম শোনা তথ্যটি চূড়ান্ত ধরে নেবেন না।',
    trapEn: 'Writing down the initial price or time and mentally switching off before the correction arrives.',
    trapBn: 'প্রথম সংখ্যাটি লিখেই পরের প্রশ্নে চলে যাওয়া—ফলে সংশোধিত উত্তরটি মিস হয়ে যায়।',
    exampleEn: '"The bus leaves at 7:15—oh, sorry, that was the winter timetable, it’s 7:30 now." -> Answer: 7:30.',
    exampleBn: '"The fee is £40—actually, students pay £32." -> উত্তর হবে £32 (যদি প্রশ্ন স্টুডেন্ট ফি নিয়ে হয়)।'
  },
  {
    id: 'tip_lis_2',
    module: 'listening',
    categoryEn: 'Pre-Listening Window',
    categoryBn: 'অডিও শুরুর আগের ৩০ সেকেন্ড',
    bandImpact: 'Band 7.0 -> 8.5',
    titleEn: 'Predict Grammar Class & Units Before Audio Starts',
    titleBn: 'অডিও চালুর আগেই শূন্যস্থানের Grammar ও Unit অনুমান করুন',
    tipEn:
      'Use the 30-second check window to underline anchor nouns before each gap and predict whether you need a plural noun, adjective, price, or date. This primes your brain to filter noise.',
    tipBn:
      'অডিও শুরু হওয়ার আগের ৩০ সেকেন্ডে প্রশ্নের মূল শব্দগুলো দাগ দিন এবং প্রতিটি শূন্যস্থানে কী ধরনের শব্দ (Plural Noun, Adjective, নাকি সংখ্যা) বসবে তা আগে থেকেই ঠিক করে রাখুন।',
    trapEn: 'Reading ahead into unrelated sections while missing the word-limit instruction (e.g., ONE WORD ONLY).',
    trapBn: '"ONE WORD ONLY" বা "AND/OR A NUMBER" নির্দেশনা না পড়েই দুই শব্দ লিখে ফেলা।',
    exampleEn: '"The museum charges no fee for ______." -> Predict plural noun (e.g., children / pensioners).',
    exampleBn: '"Located near the ______." -> শূন্যস্থানে অবশ্যই কোনো স্থানের নাম বা Noun বসবে।'
  },
  {
    id: 'tip_lis_3',
    module: 'listening',
    categoryEn: 'Section 3 Agreement',
    categoryBn: 'Section 3-এ সম্মতি ও প্রত্যাখ্যান',
    bandImpact: 'Band 6.5 -> 8.0',
    titleEn: 'Track Who Agrees vs Who Rejects in Academic Discussions',
    titleBn: 'Section 3-এ কে প্রস্তাব মানল আর কে বাতিল করল তা আলাদা করুন',
    tipEn:
      'In Section 3 tutorials, one student often proposes an option enthusiastically while the other student or tutor politely shoots it down ("That sounds tempting, though we’d never finish in time"). Only the jointly agreed plan is the answer.',
    tipBn:
      'Section 3-এ একজন শিক্ষার্থী একটি আইডিয়া দেয়, কিন্তু অন্যজন বা টিউটর ভদ্রভাবে তা বাতিল করে দেয় ("Good idea in theory, but...")। দুজনে মিলে যেটি চূড়ান্ত করে সেটিই সঠিক উত্তর।',
    trapEn: 'Picking option A just because the first speaker praised it.',
    trapBn: 'প্রথম বক্তা প্রশংসা করেছে বলেই Option A সিলেক্ট করা, পরের নেতিবাচক বাক্য না শুনে।',
    exampleEn: '"Let’s survey 500 alumni." / "Too messy—let’s interview 20 seniors instead." / "Agreed." -> 20 seniors.',
    exampleBn: '"আমরা জরিপ করি?" -> "সময় কম, বরং ল্যাব টেস্ট করি।" -> "ঠিক আছে।" -> উত্তর: ল্যাব টেস্ট।'
  },
  {
    id: 'tip_lis_4',
    module: 'listening',
    categoryEn: 'Map Labelling',
    categoryBn: 'ম্যাপ লেবেলিং কৌশল',
    bandImpact: 'Band 7.0 -> 8.5',
    titleEn: 'Anchor Left/Right from the "You Are Here" Entry Arrow',
    titleBn: 'ম্যাপের শুরুর দিক ("You Are Here") ও কম্পাস আগে স্থির করুন',
    tipEn:
      'Before audio starts in Part 2 maps, locate the entrance/starting point and lightly trace N/S/E/W. Follow the speaker’s exact walking route with your cursor or pencil so "on your immediate left" never flips.',
    tipBn:
      'ম্যাপ প্রশ্ন আসার সাথে সাথে Entrance বা শুরুর বিন্দু এবং North/South চিহ্ন দেখে নিন। বক্তার হাঁটার পথ ধরে চোখ চালান—তাহলে "on your far left" বা "opposite" কখনোই গুলিয়ে যাবে না।',
    trapEn: 'Ignoring landmarks already printed on the map (e.g., Reception, Pond) that act as signposts.',
    trapBn: 'ম্যাপে আগে থেকে লেখা নামগুলো (যেমন: Cafe, Bridge) খেয়াল না করা, যেগুলো ধরে পরের অবস্থান বলা হয়।',
    exampleEn: '"Walk past the café and turn right before the bridge; the bike shed is straight ahead."',
    exampleBn: '"ক্যাফে পার হয়ে ব্রিজের ঠিক আগে ডানে ঘুরুন"—এখানে ক্যাফে ও ব্রিজ আপনার ম্যাপের প্রধান দিকনির্দেশক।'
  },
  {
    id: 'tip_lis_5',
    module: 'listening',
    categoryEn: 'Spelling & Plurals',
    categoryBn: 'বানান ও বহুবচন রক্ষা',
    bandImpact: 'Band 6.5 -> 7.5',
    titleEn: 'Guard Final "-s" Plurals & British Double Letters',
    titleBn: 'শব্দের শেষের "-s" এবং ব্রিটিশ বানানের ডাবল অক্ষর পরীক্ষা করুন',
    tipEn:
      'A missing plural "-s" marks an answer completely wrong even when the root word is right. Watch fast consonant links where speakers glide over plurals (e.g., "books and", "parks are").',
    tipBn:
      'শব্দের শেষে প্রয়োজনীয় "-s" না দিলে পুরো নম্বর কাটা যায়। এছাড়া Accommodation, Committee, Questionnaire-এর মতো ডাবল অক্ষরের বানান নিয়মিত ঝালাই করুন।',
    trapEn: 'Leaving singular nouns after clues like "various", "several", or "a range of".',
    trapBn: 'প্রশ্নে "several", "many" বা "types of" থাকার পরও একবচন (Singular) উত্তর লেখা।',
    exampleEn: '"Several rare ______ live here." -> "bird" (0 marks) vs "birds" (1 mark).',
    exampleBn: '"Various local ______" শূন্যস্থানে অবশ্যই বহুবচন (যেমন: markets, festivals) বসবে।'
  },

  // =========================================================================
  // READING (5 TIPS)
  // =========================================================================
  {
    id: 'tip_read_1',
    module: 'reading',
    categoryEn: 'TFNG / YNNG Mastery',
    categoryBn: 'TFNG বনাম NOT GIVEN নির্ণয়',
    bandImpact: 'Band 6.5 -> 8.5',
    titleEn: 'Use the "Opposite Statement Test" for FALSE vs NOT GIVEN',
    titleBn: 'FALSE নাকি NOT GIVEN—সিদ্ধান্ত নিতে "বিপরীত বাক্য পরীক্ষা" ব্যবহার করুন',
    tipEn:
      'Flip the question statement into its opposite. If the passage clearly proves that opposite version, mark FALSE/NO. If neither the statement nor its opposite can be proven from the text, mark NOT GIVEN.',
    tipBn:
      'প্রশ্নের বাক্যটিকে মনে মনে উল্টো (Opposite) বানিয়ে দেখুন। প্যাসেজে যদি ওই উল্টো কথাটি স্পষ্টভাবে লেখা থাকে, তবে উত্তর FALSE/NO। আর প্যাসেজ যদি পুরোপুরি নীরব থাকে, তবে উত্তর NOT GIVEN।',
    trapEn: 'Marking FALSE simply because you personally know something is untrue in real life.',
    trapBn: 'বাস্তব জীবনের সাধারণ জ্ঞান ব্যবহার করে উত্তর দেওয়া—প্যাসেজে না থাকলে সত্য হলেও সেটি NOT GIVEN।',
    exampleEn: 'Text: "Costs rose modestly in 2022." Question: "Costs fell sharply in 2022." -> Direct contradiction = FALSE.',
    exampleBn: 'প্যাসেজে "অনেকে চা পছন্দ করে" থাকলে আর প্রশ্নে "কফির চেয়ে চা বেশি জনপ্রিয়" বললে (তুলনা না থাকায়) উত্তর NOT GIVEN।'
  },
  {
    id: 'tip_read_2',
    module: 'reading',
    categoryEn: 'Time Budget',
    categoryBn: '৬০ মিনিটের টাইম-বাজেট',
    bandImpact: 'Band 6.5 -> 8.0',
    titleEn: 'Enforce the 17 / 20 / 23 Minute Rule (No Extra Transfer Time!)',
    titleBn: '১৭ / ২০ / ২৩ মিনিটের টাইম রুল মানুন (Reading-এ বাড়তি সময় নেই)',
    tipEn:
      'Unlike Listening, Reading gives ZERO extra transfer time. Spend at most 17 minutes on Passage 1, 20 on Passage 2, and 23 on Passage 3. Never stall more than 90 seconds on one hard question.',
    tipBn:
      'Listening-এর মতো Reading-এ উত্তর তোলার কোনো বাড়তি সময় দেওয়া হয় না। Passage 1-এ ১৭ মিনিট, Passage 2-এ ২০ মিনিট এবং Passage 3-এ ২৩ মিনিট বরাদ্দ রাখুন।',
    trapEn: 'Spending 32 minutes perfecting Passage 1 and rushing Passage 3 in 8 panicked minutes.',
    trapBn: 'একটি কঠিন প্রশ্নে ৫ মিনিট নষ্ট করে শেষ প্যাসেজের সহজ ১০টি প্রশ্ন পড়ার সময় না পাওয়া।',
    exampleEn: 'Flag tough Q#19 with Review/Bookmark in CD-IELTS, finish easier completion Q#23–26 first, then return.',
    exampleBn: 'কঠিন প্রশ্নটি Flag করে সামনের সহজ Gap-fill আগে শেষ করুন, হাতে সময় থাকলে ফিরে এসে সমাধান করুন।'
  },
  {
    id: 'tip_read_3',
    module: 'reading',
    categoryEn: 'Synonym Mapping',
    categoryBn: 'হুবহু শব্দ নয়, সমার্থক খুঁজুন',
    bandImpact: 'Band 7.0 -> 8.5',
    titleEn: 'Hunt for Paraphrased Concepts Instead of Identical Words',
    titleBn: 'হুবহু শব্দ খোঁজার বদলে সমার্থক অর্থ (Paraphrase) খুঁজুন',
    tipEn:
      'IELTS distractors frequently place the exact question word inside a decoy paragraph while placing the real answer in a paragraph using synonyms ("declined" -> "plummeted", "elderly" -> "senior citizens").',
    tipBn:
      'প্যাসেজে প্রশ্নের হুবহু শব্দটি প্রায়ই ভুল অনুচ্ছেদে ফাঁদ হিসেবে থাকে; আসল উত্তরটি থাকে সমার্থক শব্দ বা ভিন্ন বাক্যগঠনের ভেতরে।',
    trapEn: 'Matching a paragraph purely because it repeats one noun from the heading.',
    trapBn: 'প্রশ্নের একটি শব্দ কোনো প্যারাগ্রাফে হুবহু মিললেই সেটি সঠিক ধরে নেওয়া।',
    exampleEn: 'Question: "Financial barriers for rural patients" -> Text: "Affordability obstacles outside metropolitan hubs".',
    exampleBn: 'প্রশ্নের "Lack of sleep" প্যাসেজে "Chronic sleep deprivation" বা "Inadequate rest" হিসেবে থাকতে পারে।'
  },
  {
    id: 'tip_read_4',
    module: 'reading',
    categoryEn: 'Matching Headings',
    categoryBn: 'Matching Headings দ্রুত সমাধান',
    bandImpact: 'Band 7.0 -> 8.5',
    titleEn: 'Read Topic + Concluding Sentences First & Spot Contrast Pivots',
    titleBn: 'প্রথমে অনুচ্ছেদের প্রথম ও শেষ বাক্য এবং "However / Yet" অংশ পড়ুন',
    tipEn:
      'Every academic paragraph introduces a focus in sentence 1–2 and delivers its main takeaway after contrast pivots ("However", "Yet", "Nevertheless") or in the final sentence. Match headings before doing detail questions.',
    tipBn:
      'Matching Headings সবার আগে করলে পুরো প্যাসেজের মানচিত্র মাথায় গেঁথে যায়। অনুচ্ছেদের শুরুর ২ বাক্য ও "However / Yet"-এর পরের অংশে মূল ভাব লুকিয়ে থাকে।',
    trapEn: 'Picking a heading that summarizes only one minor example inside the middle of the paragraph.',
    trapBn: 'পুরো প্যারাগ্রাফের মূল ভাব বাদ দিয়ে মাঝখানের ছোট্ট একটি উদাহরণের ভিত্তিতে হেডিং বেছে নেওয়া।',
    exampleEn: 'Paragraph starts: "Critics feared X..." -> "Yet empirical trials proved Y." -> Heading is about Y proving X wrong.',
    exampleBn: '"প্রথমে সবাই এটি ব্যর্থ ভেবেছিল, কিন্তু গবেষণায় এর সাফল্য প্রমাণিত হয়"—হেডিং হবে সাফল্য বিষয়ক।'
  },
  {
    id: 'tip_read_5',
    module: 'reading',
    categoryEn: 'Gap-Fill Order',
    categoryBn: 'শূন্যস্থানের ধারাবাহিকতা',
    bandImpact: 'Band 6.5 -> 7.5',
    titleEn: 'Exploit Question Order in Completion & TFNG Tasks',
    titleBn: 'TFNG এবং Summary Completion সাধারণত প্যাসেজের ক্রম অনুসরণ করে',
    tipEn:
      'Answers for TFNG, YNNG, Multiple Choice, and Sentence Completion almost always appear sequentially in the passage. If you found Q5 in Paragraph B and Q7 in Paragraph D, Q6 must lie between them.',
    tipBn:
      'TFNG এবং শূন্যস্থান পূরণের উত্তরগুলো প্যাসেজে ধারাবাহিকভাবে আসে। ৫ নম্বর উত্তর অনুচ্ছেদ B-তে এবং ৭ নম্বর অনুচ্ছেদ D-তে পেলে ৬ নম্বর অবশ্যই এই দুটির মাঝেই আছে।',
    trapEn: 'Re-reading from Paragraph A for every single new question.',
    trapBn: 'প্রতিটি নতুন প্রশ্নের জন্য প্যাসেজের একদম শুরু থেকে আবার পড়া শুরু করে সময় নষ্ট করা।',
    exampleEn: 'Anchor proper nouns/dates first (e.g., "1994", "Dr. Rossi") to bracket surrounding questions immediately.',
    exampleBn: 'সাল বা ব্যক্তির নাম (যেমন: 1998, Kyoto) দ্রুত খুঁজে বের করে তার আশপাশের প্রশ্নের অবস্থান লক করুন।'
  },

  // =========================================================================
  // WRITING (5 TIPS)
  // =========================================================================
  {
    id: 'tip_wri_1',
    module: 'writing',
    categoryEn: 'Task 1 Overview',
    categoryBn: 'Task 1-এ Overview অপরিহার্য',
    bandImpact: 'Band 6.0 -> 8.0',
    titleEn: 'Write a Zero-Number High-Level Overview Directly After Intro',
    titleBn: 'Introduction-এর ঠিক পরেই সংখ্যা ছাড়া স্পষ্ট Overview প্যারাগ্রাফ লিখুন',
    tipEn:
      'Under official IELTS descriptors, a Task 1 response without a clear Overview summarizing overarching trends, highest/lowest peaks, or overall process stages is capped at Band 5.0–6.0 for Task Achievement.',
    tipBn:
      'স্পষ্ট Overview ছাড়া Task 1-এ Task Achievement ব্যান্ড ৫ বা ৬-এ আটকে যায়। Overview-তে কোনো খুঁটিনাটি সংখ্যা না দিয়ে সামগ্রিক প্রবণতা (সবচেয়ে বেশি/কম বা প্রধান পরিবর্তন) লিখুন।',
    trapEn: 'Putting detailed percentages inside the Overview or omitting it altogether.',
    trapBn: 'Overview প্যারাগ্রাফেই সব সাল ও শতাংশ ঢুকিয়ে দেওয়া বা একদম শেষে সময় না পেয়ে বাদ দেওয়া।',
    exampleEn: '"Overall, renewable energy climbed steadily in all four nations, with wind overtaking coal by 2022."',
    exampleBn: '"Overall, শহরটির জনসংখ্যা দ্রুত বাড়লেও কৃষিজমির পরিমাণ উল্লেখযোগ্যভাবে কমে গেছে।"'
  },
  {
    id: 'tip_wri_2',
    module: 'writing',
    categoryEn: 'Task 2 Anti-Template',
    categoryBn: 'মুখস্থ টেমপ্লেট বর্জন করুন',
    bandImpact: 'Band 6.0 -> 7.5',
    titleEn: 'Ditch Memorized Openings ("In this modern era of globalization...")',
    titleBn: '"In this modern era..." টাইপের মুখস্থ ওপেনিং বাদ দিয়ে সরাসরি টপিকে যান',
    tipEn:
      'Examiners immediately spot recycled stock phrases ("Now it is a burning issue", "Every coin has two sides"). Paraphrase the prompt naturally in one crisp sentence and deliver a direct thesis statement in sentence two.',
    tipBn:
      'পরীক্ষকরা মুখস্থ ভূমিকা ("It is a burning question nowadays", "Coins have two sides") দেখলেই বুঝে যান এবং Lexical/Coherence নম্বর সীমিত করে দেন। প্রশ্নের মূল বিষয় নিজের ভাষায় লিখে সরাসরি মতামত দিন।',
    trapEn: 'Writing a 5-line generic philosophical intro that fails to answer the exact essay question.',
    trapBn: 'প্রশ্নের আসল টপিকের বাইরে গিয়ে বিশাল ভূমিকা লিখে সময় ও শব্দ নষ্ট করা।',
    exampleEn: '"While remote work lowers commute stress, I believe full-time home working weakens junior mentorship."',
    exampleBn: 'সরাসরি থিসিস: "যদিও অনলাইন শিক্ষা সময় বাঁচায়, তবুও প্রথাগত শ্রেণিকক্ষের বিকল্প হতে পারে না।"'
  },
  {
    id: 'tip_wri_3',
    module: 'writing',
    categoryEn: 'PEEL Paragraph Depth',
    categoryBn: 'PEEL মেথডে গভীর যুক্তি',
    bandImpact: 'Band 6.5 -> 8.0',
    titleEn: 'Develop 1–2 Ideas Deeply Rather Than Listing 5 Shallow Bullets',
    titleBn: 'পাঁচটি অগভীর পয়েন্ট না লিখে ১-২টি পয়েন্ট PEEL কাঠামোতে গভীরভাবে ব্যাখ্যা করুন',
    tipEn:
      'Band 8 Task Response rewards fully extended, well-supported ideas over laundry lists. Follow Point -> Explain (why/mechanism) -> Example (concrete mechanism) -> Link back to the prompt.',
    tipBn:
      'এক অনুচ্ছেদে ৪-৫টি পয়েন্ট দিলে কোনোটিই পূর্ণতা পায় না। ১টি বা ২টি শক্তিশালী পয়েন্ট নিয়ে Point → Explanation → Example → Link কাঠামোতে ৮০-১০০ শব্দ লিখুন।',
    trapEn: 'Dropping unsubstantiated statistics ("According to Harvard research, 83% of people...").',
    trapBn: 'বানানো ভুয়া জরিপ বা শতাংশ ("85% people in BBC survey") লেখা—আইইএলটিএস পরীক্ষক বাস্তব যুক্তি চান।',
    exampleEn: 'Instead of fake stats, write: "For instance, an entry-level engineer working remotely misses informal code reviews."',
    exampleBn: 'ভুয়া তথ্যের বদলে বাস্তব মেকানিজম লিখুন: "যেমন, বাড়িতে বসে কাজ করলে জুনিয়র কর্মীরা সহকর্মীদের সরাসরি পরামর্শ থেকে বঞ্চিত হন।"'
  },
  {
    id: 'tip_wri_4',
    module: 'writing',
    categoryEn: 'Weighting & Grammar',
    categoryBn: '৪০ + ২০ মিনিট ও গ্রামার বৈচিত্র্য',
    bandImpact: 'Band 6.5 -> 8.0',
    titleEn: 'Write Task 2 First (66% Score Weight) & Mix Sentence Structures',
    titleBn: 'Task 2 আগে লিখুন (৬৬% নম্বর) এবং Complex + Simple বাক্যের ভারসাম্য রাখুন',
    tipEn:
      'Task 2 carries double the weight of Task 1. Complete Task 2 in 40 minutes first (saving 4 minutes to proofread subject-verb agreement and articles), then tackle Task 1 cleanly in 20 minutes.',
    tipBn:
      'Writing-এ মোট নম্বরের দুই-তৃতীয়াংশ (৬৬%) আসে Task 2 থেকে। তাই ৪০ মিনিটে Task 2 আগে শেষ করুন এবং শেষ ৪ মিনিট দিয়ে Tense, Preposition ও Spelling চেক করুন।',
    trapEn: 'Using overly long 45-word run-on sentences full of commas just to look "advanced".',
    trapBn: 'বড় স্কোরের আশায় প্রতিটি বাক্য অনেক লম্বা করতে গিয়ে Punctuation ও Grammar ভুল করা।',
    exampleEn: 'Follow one clear complex sentence (Although..., ...) with a punchy 9-word simple sentence for rhythm.',
    exampleBn: 'একটি জটিল বাক্যের (Although / Whereas) পর একটি ছোট পরিষ্কার Simple sentence লিখলে লেখাটি প্রাঞ্জল হয়।'
  },
  {
    id: 'tip_wri_5',
    module: 'writing',
    categoryEn: 'Linker Restraint',
    categoryBn: 'Cohesive Devices পরিমিত ব্যবহার',
    bandImpact: 'Band 6.5 -> 8.0',
    titleEn: 'Avoid Mechanical Over-Linking ("Firstly / Furthermore / Moreover")',
    titleBn: 'প্রতিটি বাক্যে "Moreover / Furthermore / However" বসালে স্কোর কমে',
    tipEn:
      'Starting every sentence with a heavy front-loaded adverb feels robotic and caps Coherence & Cohesion around Band 6–7. Use referencing ("This shift", "Such policies") and mid-sentence pivots instead.',
    tipBn:
      'প্রতি বাক্যের শুরুতে কৃত্রিমভাবে "First of all / Furthermore / Besides / In a nutshell" বসালে Band 7+ পাওয়া কঠিন হয়। এর বদলে "This approach", "Such measures" ব্যবহার করে প্রাকৃতিকভাবে বাক্য জোড়া লাগান।',
    trapEn: 'Using "On the other hand" without having stated "On the one hand", or confusing "In spite" with "Despite".',
    trapBn: '"Despite of" লেখা (সঠিক হলো "Despite" অথবা "In spite of") কিংবা অযথা "Therefore" দিয়ে বাক্য জোড়া।',
    exampleEn: '"Public transit cuts emissions. This shift also eases household fuel bills." (Natural cohesion without "Moreover").',
    exampleBn: '"গণপরিবহন বাড়লে যানজট কমে। এই পরিবর্তন সাধারণ মানুষের যাতায়াত খরচও সাশ্রয় করে।"'
  },

  // =========================================================================
  // SPEAKING (5 TIPS)
  // =========================================================================
  {
    id: 'tip_spk_1',
    module: 'speaking',
    categoryEn: 'Natural Part 1–3 Depth',
    categoryBn: 'Part 1–3 উত্তর দৈর্ঘ্য ও কাঠামো',
    bandImpact: 'Band 6.5 -> 8.0',
    titleEn: 'Size Your Answer to Each Part (2–3 / 120s / 4–6 Sentences)',
    titleBn: 'প্রতিটি পার্টের সঠিক দৈর্ঘ্য বজায় রাখুন: Part 1 সংক্ষিপ্ত, Part 2 গল্প, Part 3 বিশ্লেষণ',
    tipEn:
      'In Part 1, deliver 2–3 conversational sentences (Answer + Reason + Quick Detail). In Part 2, keep speaking for the full 2 minutes until the examiner stops you. In Part 3, give 4–6 analytical societal sentences.',
    tipBn:
      'Part 1-এ ২-৩ বাক্য, Part 2-এ পরীক্ষক না থামানো পর্যন্ত ২ মিনিট নিরবচ্ছিন্ন বলা এবং Part 3-এ ব্যক্তিগত গল্পের বদলে সমাজ/নীতিভিত্তিক ৪-৬ বাক্যে বিশ্লেষণ দিন।',
    trapEn: 'Giving 1-word answers in Part 1 or telling personal family stories during abstract Part 3 prompts.',
    trapBn: 'Part 3-এ "My cousin bought a car..." ধরনের ব্যক্তিগত গল্প বলা—যেখানে সমাজ নিয়ে প্রশ্ন করা হয়েছে।',
    exampleEn: 'Part 3 prompt on technology: Frame your reply around "urban commuters" or "working parents" broadly.',
    exampleBn: 'Part 3-এ সাধারণ নাগরিক ("Most city residents", "Employers") নিয়ে বললে উচ্চ ব্যান্ডের বিশ্লেষণ বোঝা যায়।'
  },
  {
    id: 'tip_spk_2',
    module: 'speaking',
    categoryEn: 'Smart Stalling',
    categoryBn: 'ভেবে নেওয়ার স্বাভাবিক কৌশল',
    bandImpact: 'Band 6.5 -> 7.5',
    titleEn: 'Replace Awkward "Umm / Aaa" Silences with Natural Thinking Phrases',
    titleBn: '"Umm... Eee..." বা নীরবতা কাটাতে স্বাভাবিক Thinking Phrases ব্যবহার করুন',
    tipEn:
      'When hit by a surprise Part 3 question, buy 2 seconds of natural thinking time without repeating the prompt word-for-word: "That’s an interesting angle—off the top of my head, I’d say..."',
    tipBn:
      'Part 3-এ কঠিন প্রশ্ন এলে চুপ না থেকে বা "Umm..." না বলে স্বাভাবিক বাক্যাংশ ব্যবহার করুন: "That’s a tricky question to answer offhand, though I suppose..." এতে Fluency ঠিক থাকে।',
    trapEn: 'Going completely silent for 5 seconds or parroting the examiner’s entire question back verbatim.',
    trapBn: '৫-৬ সেকেন্ড চুপ করে থাকা কিংবা পরীক্ষকের প্রশ্নটি হুবহু মুখস্থ বলে সময় নষ্ট করা।',
    exampleEn: '"Honestly, I’ve never weighed that trade-off directly, yet looking at city schools..."',
    exampleBn: '"সত্যি বলতে আমি এভাবে আগে ভাবিনি, তবে আমার মনে হয়..."—এটি স্বাভাবিক স্টাইল।'
  },
  {
    id: 'tip_spk_3',
    module: 'speaking',
    categoryEn: 'Part 2 Cue Card Rule',
    categoryBn: 'Part 2 বুলেট পয়েন্টের আসল নিয়ম',
    bandImpact: 'Band 7.0 -> 8.5',
    titleEn: 'Use Past–Present–Future Storytelling Instead of Rushing the Bullets',
    titleBn: 'বুলেট পয়েন্ট ৪০ সেকেন্ডে শেষ না করে PPF (Past–Present–Future) ফর্মুলায় বলুন',
    tipEn:
      'You do NOT lose marks if you expand beyond the bullet points, as long as you stay on topic. Use the 1-minute prep to jot keywords for: Background (Past) -> Event Details -> Current Impact/Future Reflection.',
    tipBn:
      'বুলেট পয়েন্টগুলো যন্ত্রের মতো ৩০ সেকেন্ডে বলে চুপ হয়ে যাওয়া সবচেয়ে বড় ভুল। একই টপিকে থেকে অতীতের প্রেক্ষাপট, ঘটনার বিস্তারিত ও ভবিষ্যতের শিক্ষা যোগ করলে ২ মিনিট অনায়াসে ভরে যায়।',
    trapEn: 'Writing full sentences during the 1-minute preparation time and running out of notes halfway.',
    trapBn: '১ মিনিট প্রস্তুতির সময় পুরো বাক্য লিখতে গিয়ে পরের অংশের নোট নেওয়ার সময় না পাওয়া।',
    exampleEn: 'Jot only 6 keywords: "Dhaka book fair | 2023 | History novel | Crowded stall | Taught patience | Still re-read".',
    exampleBn: 'খাতায় শুধু ৬-৭টি মূল শব্দ (Keywords) লিখুন—বাক্য বলার সময় নিজের মতো বানিয়ে নিন।'
  },
  {
    id: 'tip_spk_4',
    module: 'speaking',
    categoryEn: 'Pronunciation Clarity',
    categoryBn: 'বাংলাদেশী উচ্চারণের সূক্ষ্ম উন্নতি',
    bandImpact: 'Band 6.5 -> 8.0',
    titleEn: 'Sharpen /p/ vs /f/, /v/ vs /bh/, and Natural Word Stress',
    titleBn: 'P/F এবং V/B ধ্বনির স্পষ্ট পার্থক্য ও শব্দের সঠিক Stress বজায় রাখুন',
    tipEn:
      'IELTS does NOT require a fake British or American accent—clarity and syllable stress matter most. Bangladeshi speakers gain an instant clarity boost by keeping /f/ ("film", "coffee") distinct from /p/, and biting the lower lip lightly for /v/ ("very", "video").',
    tipBn:
      'আইইএলটিএস-এ নকল ব্রিটিশ বা আমেরিকান অ্যাকসেন্টের প্রয়োজন নেই—স্পষ্ট উচ্চারণই যথেষ্ট। "Film/Coffee" বলার সময় P-এর বদলে পরিষ্কার F, এবং "Very/Video" বলার সময় V উচ্চারণ (ভ নয়) স্পষ্ট করলে Pronunciation স্কোর দ্রুত বাড়ে।',
    trapEn: 'Speaking overly fast in monotone just to sound "fluent"—fast blurred speech actually hurts Pronunciation.',
    trapBn: 'দ্রুত কথা বললেই Fluency বাড়ে ভেবে অস্পষ্ট ও একঘেয়ে স্বরে গড়গড় করে বলে যাওয়া।',
    exampleEn: 'Pause slightly on key contrast words ("HOWever", "eSSENtial", "signifiCANTly") to add natural rhythm.',
    exampleBn: 'গুরুত্বপূর্ণ শব্দের ঠিক জায়গায় জোর (Stress) ও স্বাভাবিক বিরতি দিন—যেমন: "imPORtant", "DEfinitely"।',
  },
  {
    id: 'tip_spk_5',
    module: 'speaking',
    categoryEn: 'Self-Correction Confidence',
    categoryBn: 'ভুল হলে সাবলীল সংশোধন',
    bandImpact: 'Band 6.5 -> 7.5',
    titleEn: 'Correct Slips Calmly Once and Keep Flowing',
    titleBn: 'ছোটখাটো Grammar স্লিপ হলে ঘাবড়ে না গিয়ে সহজেই ঠিক করে এগিয়ে যান',
    tipEn:
      'Native speakers self-correct too! If you say "Yesterday I go—sorry, went—to the library", stay relaxed and continue smoothly. Panicking after a tense slip causes far more hesitation damage than the slip itself.',
    tipBn:
      'ভুল করে ফেললে থমকে না গিয়ে "Yesterday I go—I mean, I went to..." বলে এগিয়ে যান। পরীক্ষকরা আত্মসংশোধনকে ইতিবাচক হিসেবে দেখেন, কিন্তু ভুলের পর ভয়ে তোতলানো শুরু করলে Fluency কমে যায়।',
    trapEn: 'Apologizing repeatedly ("Sorry sir, my English grammar is weak") during the interview.',
    trapBn: 'পরীক্ষকের কাছে নিজের ইংরেজি দুর্বল বলে বারবার "Sorry sir" বলা—এতে আত্মবিশ্বাসহীনতা প্রকাশ পায়।',
    exampleEn: '"She give—well, gave—me great feedback during that semester."',
    exampleBn: '"They was—sorry, were—really supportive." বলেই পরের বাক্যে চলে যান।'
  },

  // =========================================================================
  // EXAM DAY & COMPUTER-DELIVERED TIPS (5 TIPS)
  // =========================================================================
  {
    id: 'tip_day_1',
    module: 'exam_day',
    categoryEn: 'CD-IELTS Highlight & Notes',
    categoryBn: 'কম্পিউটার টেস্টের Highlight ও Notes টুল',
    bandImpact: 'Speed +5–7 mins',
    titleEn: 'Master Right-Click Highlighting & Split-Screen Keyboard Navigation',
    titleBn: 'কম্পিউটার টেস্টে Right-Click Highlight এবং Tab/Copy-Paste শর্টকাট কাজে লাগান',
    tipEn:
      'In Computer-Delivered Reading, highlight proper nouns/dates right on the screen and add brief sticky notes to locate evidence fast. In Writing, use Ctrl+C / Ctrl+V to rearrange whole sentences without retyping.',
    tipBn:
      'কম্পিউটার টেস্টে মাউস দিয়ে প্রশ্ন ও প্যাসেজের মূল শব্দ Highlight করা যায়। Writing-এ লেখা এডিট করার সময় Ctrl+C/V ব্যবহার করে পুরো বাক্য স্থানান্তর করা যায় এবং স্ক্রিনে সরাসরি Word Count দেখা যায়।',
    trapEn: 'Using Ctrl+F in CD-IELTS expecting browser search—official IELTS software disables Ctrl+F!',
    trapBn: 'আসল পরীক্ষার সফটওয়্যারে Ctrl+F কাজ করে ভেবে বসে থাকা—পরীক্ষায় Ctrl+F বন্ধ থাকে!',
    exampleEn: 'Highlight anchor dates ("1987", "UNESCO") visually while skimming Paragraph A–F once.',
    exampleBn: 'প্যাসেজ প্রথমবার স্কিমিং করার সময়েই সাল ও ব্যক্তির নাম হলুদ হাইলাইট করে রাখুন।'
  },
  {
    id: 'tip_day_2',
    module: 'exam_day',
    categoryEn: 'One Skill Retake (OSR)',
    categoryBn: 'One Skill Retake (OSR) কৌশল',
    bandImpact: 'Save Full Retake Fee',
    titleEn: 'Confirm University Acceptance Before Booking IELTS One Skill Retake',
    titleBn: 'OSR নেওয়ার আগে আপনার বিশ্ববিদ্যালয় বা ভিসা কর্তৃপক্ষ তা গ্রহণ করে কি না নিশ্চিত হোন',
    tipEn:
      'If one module (e.g., Writing 6.0) misses your Band 6.5 threshold on Computer-Delivered IELTS, you can retake just that single skill within 60 days. Always verify your target university/visa portal lists OSR acceptance first.',
    tipBn:
      'কম্পিউটার টেস্টে বাকি ৩টি মডিউলে ভালো স্কোর পেলেও যদি একটিতে (যেমন Writing) ০.৫ বা ১.০ কম থাকে, তবে ৬০ দিনের মধ্যে শুধু সেই মডিউলটি পুনরায় দেওয়া যায়। তবে বুকিংয়ের আগে বিশ্ববিদ্যালয় OSR মানে কি না যাচাই করুন।',
    trapEn: 'Taking Paper-Based IELTS and later discovering OSR only applies to Computer-Delivered tests.',
    trapBn: 'পেপার-বেসড পরীক্ষা দিয়ে পরে OSR পাওয়ার আশা করা—OSR কেবল Computer-Delivered টেস্টের জন্য প্রযোজ্য।',
    exampleEn: 'OSR generates a fresh Test Report Form showing your updated score alongside the original 3 scores.',
    exampleBn: 'OSR-এ আপনার আগের ৩টি স্কোর অপরিবর্তিত থাকে এবং নতুন আপডেটেড TRF ইস্যু করা হয়।'
  },
  {
    id: 'tip_day_3',
    module: 'exam_day',
    categoryEn: 'Listening CD Transfer Window',
    categoryBn: 'CD Listening-এ মাত্র ২ মিনিট রিভিউ',
    bandImpact: 'Band +0.5 Accuracy',
    titleEn: 'Type Directly While Listening—CD Gives Only 2 Minutes at the End',
    titleBn: 'CD Listening-এ কাগজে লিখে রেখে পরে তোলার ভুল করবেন না—হাতে থাকে মাত্র ২ মিনিট',
    tipEn:
      'Paper-based Listening provides 10 minutes to copy answers onto an answer sheet, whereas Computer-Delivered Listening gives only 2 minutes to check spelling and typos. Type directly into each box as you listen.',
    tipBn:
      'পেপার টেস্টে উত্তর তোলার জন্য ১০ মিনিট পাওয়া গেলেও কম্পিউটার টেস্টে শেষে মাত্র ২ মিনিট সময় থাকে। তাই অডিও চলার সাথে সাথেই সরাসরি স্ক্রিনের বক্সে উত্তর টাইপ করুন।',
    trapEn: 'Scribbling all 40 answers on rough paper and running out of time during the 2-minute check.',
    trapBn: 'রাফ কাগজে ৪০টি উত্তর লিখে রেখে শেষ ২ মিনিটে টাইপ করতে গিয়ে অর্ধেক বাকি রাখা।',
    exampleEn: 'Use rough paper ONLY to note a missed question number or quickly jot a two-speaker debate before typing.',
    exampleBn: 'রাফ কাগজ কেবল মিস হয়ে যাওয়া প্রশ্নের নম্বর বা দ্বিধাগ্রস্ত অপশন টুকে রাখার জন্য ব্যবহার করুন।'
  },
  {
    id: 'tip_day_4',
    module: 'exam_day',
    categoryEn: 'Passport & Entry Rules',
    categoryBn: 'পাসপোর্ট ও টেস্ট সেন্টার নিয়ম',
    bandImpact: 'Zero Entry Risk',
    titleEn: 'Bring Your Exact Original Valid Passport (Never Photocopy or NID)',
    titleBn: 'অবশ্যই মূল ও মেয়াদোত্তীর্ণ নয় এমন পাসপোর্ট আনুন (NID বা ফটোকপি চলবে না)',
    tipEn:
      'British Council and IDP strictly deny entry without the exact original valid passport used during registration. Arrive 45 minutes early for biometric fingerprint and photo verification—especially before morning LRW sessions.',
    tipBn:
      'ব্রিটিশ কাউন্সিল ও আইডিপি সেন্টারে মূল বৈধ পাসপোর্ট ছাড়া কোনোভাবেই প্রবেশ করতে দেওয়া হয় না (জাতীয় পরিচয়পত্র বা রঙিন ফটোকপি গ্রহণযোগ্য নয়)। বায়োমেট্রিক যাচাইয়ের জন্য ৪৫ মিনিট আগে পৌঁছান।',
    trapEn: 'Forgetting your passport renewal updated number differs from the expired passport used at booking.',
    trapBn: 'রেজিস্ট্রেশনের পর পাসপোর্ট রিনিউ করে থাকলে পরীক্ষার ৩-৫ দিন আগে টেস্ট সেন্টারকে ইমেইলে আপডেট না জানানো।',
    exampleEn: 'Bring a clear transparent water bottle (label removed) and dress in layers for chilly AC exam rooms.',
    exampleBn: 'স্বচ্ছ পানির বোতল (লেবেল খোলা) নিন এবং শীতাতপ নিয়ন্ত্রিত পরীক্ষার হলের জন্য হালকা জ্যাকেট/সোয়েটার সাথে রাখুন।'
  },
  {
    id: 'tip_day_5',
    module: 'exam_day',
    categoryEn: '48-Hour Final Prep',
    categoryBn: 'পরীক্ষার ৪৮ ঘণ্টা আগে করণীয়',
    bandImpact: 'Peak Mental Stamina',
    titleEn: 'Switch from Full Mocks to Light Speaking Warm-Ups & Sleep 48h Before',
    titleBn: 'পরীক্ষার আগের ৪৮ ঘণ্টায় নতুন কঠিন মক টেস্ট বন্ধ করে হালকা স্পিকিং ও ঘুমে গুরুত্ব দিন',
    tipEn:
      'Cramming three Reading papers the night before causes severe eye fatigue during the real 3-hour exam. Instead, review your personal Spelling Trap list, listen to 15 minutes of UK podcasts, and sleep 8 hours.',
    tipBn:
      'পরীক্ষার আগের রাতে টানা মক টেস্ট দিলে আসল ৩ ঘণ্টার পরীক্ষায় চোখ ও মস্তিষ্ক ক্লান্ত হয়ে পড়ে। আগের দুই দিন কেবল নিজের ভুল বানানের তালিকা দেখুন, ১৫ মিনিট ব্রিটিশ অডিও শুনুন এবং পর্যাপ্ত ঘুমান।',
    trapEn: 'Panicking over a tough Practice mock score the night before and changing your entire essay strategy.',
    trapBn: 'পরীক্ষার আগের রাতে একটা কঠিন মকের স্কোর দেখে ঘাবড়ে গিয়ে পুরো রাইটিং স্ট্র্যাটেজি বদলে ফেলা।',
    exampleEn: 'Speak aloud for 10 minutes on test morning ("tea/breakfast warm-up") so your first words to the examiner flow smoothly.',
    exampleBn: 'পরীক্ষার দিন সকালে নিজের সাথে ১০ মিনিট ইংরেজিতে কথা বলে মুখ খুলে নিন—এতে হলে জড়তা কেটে যাবে।'
  }
];
