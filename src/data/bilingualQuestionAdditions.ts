import type { QuestionBankItem } from './ieltsQuestionBankData';

/**
 * Bilingual IELTS Question Bank Expansion (21 Cambridge-standard items: 3 per module)
 * Includes English examiner tips + Bangla tips (examinerTipsBn) + Bangla prompt hints
 * + Band 8.5–9.0 model answers / official answer keys.
 */
export const BILINGUAL_QUESTION_BANK_ADDITIONS: QuestionBankItem[] = [
  // =========================================================================
  // LISTENING (3 NEW HIGH-FREQUENCY SECTIONS)
  // =========================================================================
  {
    id: 'qb_lis_bn_1',
    module: 'Listening',
    topic: 'Society & Culture',
    subType: 'Section 1 · Community Workshop Registration',
    frequency: 'High-Frequency',
    title: 'Riverside Pottery & Ceramics Evening Course',
    banglaHint: 'Section 1-এ ফোনে কোর্স রেজিস্ট্রেশনের সময় তারিখ, ফি এবং পোস্টকোড শুনে শূন্যস্থান পূরণ করতে হবে—বক্তা নিজেকে সংশোধন করলে শেষ তথ্যটিই উত্তর।',
    prompt:
      'READ THE SECTION 1 DIALOGUE & ANSWER QUESTIONS 1–4 (NO MORE THAN TWO WORDS AND/OR A NUMBER):\n\nReceptionist: "Good afternoon, Riverside Arts Centre, Maya speaking. How can I help?"\nCaller: "Hi! I’d like to enrol in the beginner’s wheel-throwing pottery class starting next month."\nReceptionist: "Certainly. We originally scheduled it for Tuesday evenings, but our kiln technician is unavailable then, so it’s now on Thursday nights from 6:30 p.m."\nCaller: "Thursday works even better. How much is the eight-week term?"\nReceptionist: "Full tuition is £145, though local council cardholders pay £120. Both fees already include stoneware clay and glazing, though you’ll need to bring your own apron."\nCaller: "Great, I don’t have a council card, so full fee it is. Can I give you my postcode for the receipt?"\nReceptionist: "Yes, please go ahead."\nCaller: "It’s BS8 4QT—wait, sorry, I just moved last week—it’s BS9 2LP."\nReceptionist: "Got it. Just ask for Studio 3B when you arrive."\n\nQUESTIONS:\n1. On which day of the week is the pottery class currently held?\n2. How much will the caller pay for the eight-week course?\n3. What item must participants bring themselves?\n4. What is the caller’s current postcode?',
    suggestedTimeMinutes: 8,
    examinerTips: [
      'Watch out for self-correction traps: the caller first mentions their old postcode ("BS8 4QT") before correcting it to "BS9 2LP".',
      'Listen for eligibility qualifiers on fees: £120 applies only to council cardholders; the caller confirms paying the full fee.',
      'Check pluralization and word limits carefully—write currency symbols or numbers cleanly.'
    ],
    examinerTipsBn: [
      'Self-correction ফাঁদ (Trap) থেকে সতর্ক থাকুন: বক্তা প্রথমে পুরনো পোস্টকোড (BS8 4QT) বলে পরে সংশোধন করে BS9 2LP বলেছেন—সর্বদা শেষ সংশোধিত তথ্য লিখুন।',
      'দুটি টাকার অঙ্ক থাকলে (£145 vs £120) কোনটি এই নির্দিষ্ট ব্যক্তির জন্য প্রযোজ্য তা শুনুন ("I don’t have a council card")।',
      'শব্দের আগে/পরে থাকা preposition লক্ষ্য করে "included" বনাম "bring your own" আলাদা করুন।'
    ],
    keyVocabulary: [
      { word: 'Enrol in a course', meaning_bn: 'কোনো কোর্সে নাম নিবন্ধন করা' },
      { word: 'Council cardholder', meaning_bn: 'স্থানীয় সিটি কাউন্সিল কার্ডধারী' },
      { word: 'Kiln technician', meaning_bn: 'মাটির পাত্র পোড়ানোর চুল্লির কারিগর' }
    ],
    modelAnswer:
      'OFFICIAL ANSWER KEY:\n\n1. Thursday (nights)\n2. £145\n3. (an) apron\n4. BS9 2LP',
    modelBand: 'Band 9.0'
  },
  {
    id: 'qb_lis_bn_2',
    module: 'Listening',
    topic: 'Education',
    subType: 'Section 3 · Research Methodology Tutorial',
    frequency: 'Practice Standard',
    title: 'Bilingual Reading Comprehension Study Design',
    banglaHint: 'Section 3-এ দুই শিক্ষার্থী ও টিউটরের একাডেমিক আলোচনায় সিদ্ধান্ত পরিবর্তন, নমুনার সংখ্যা ও গবেষণা পদ্ধতির ত্রুটি চিহ্নিত করতে হবে।',
    prompt:
      'READ THE SECTION 3 ACADEMIC TUTORIAL & ANSWER QUESTIONS 1–4:\n\nDr. Patel: "Nadia and Ben, let’s review your dissertation proposal on bilingual digital reading habits."\nNadia: "Originally we planned to survey 200 postgraduate students using an online questionnaire, but we realized self-reported reading speeds are unreliable."\nBen: "So Dr. Patel suggested switching to eye-tracking tests with 60 undergraduates instead, comparing screen reading against printed handouts."\nDr. Patel: "That sample size is realistic. Just remember: earlier studies already proved that paper leads to stronger deep recall. Your fresh contribution should measure how hyperlinked footnotes affect distraction."\nNadia: "Right—we’ll record fixation duration on clickable glossary links rather than overall reading speed."\n\nQUESTIONS:\n1. Why did the students abandon the online questionnaire?\n2. How many participants will take part in the eye-tracking study?\n3. What specific feature do Dr. Patel and the students decide to measure as their new contribution?\n4. Which participant group will they recruit (undergraduates / postgraduates)?',
    suggestedTimeMinutes: 10,
    examinerTips: [
      'In Section 3 tutorials, ideas labeled "originally planned" or "earlier studies proved" are distractors—capture the final agreed plan.',
      'Pay close attention to which speaker proposes vs confirms an action.'
    ],
    examinerTipsBn: [
      'Section 3-এ "Originally we planned" বা "Earlier studies" হলো পুরনো/বাতিল তথ্য; চূড়ান্ত সিদ্ধান্ত কোনটি হচ্ছে তা ট্র্যাক করুন।',
      'টিউটর ও শিক্ষার্থীর মধ্যে কে প্রস্তাব প্রত্যাখ্যান করছে আর কে চূড়ান্ত অনুমতি দিচ্ছে তা ভালোভাবে শুনুন।',
      'সংখ্যায় পরিবর্তনের ক্ষেত্রে (200 বনাম 60) চূড়ান্ত স্যাম্পল সাইজটিই সঠিক উত্তর।'
    ],
    keyVocabulary: [
      { word: 'Self-reported data', meaning_bn: 'অংশগ্রহণকারীর নিজস্ব দেওয়া তথ্য (যা প্রায়ই অনির্ভরযোগ্য)' },
      { word: 'Eye-tracking fixation', meaning_bn: 'চোখের দৃষ্টি স্থির থাকার সময়কাল পরিমাপ' },
      { word: 'Fresh contribution', meaning_bn: 'গবেষণায় নতুন সংযোজন বা মৌলিক দিক' }
    ],
    modelAnswer:
      'OFFICIAL ANSWER KEY:\n\n1. Self-reported reading speeds are unreliable\n2. 60\n3. How hyperlinked footnotes affect distraction / fixation duration on clickable glossary links\n4. Undergraduates',
    modelBand: 'Band 9.0'
  },
  {
    id: 'qb_lis_bn_3',
    module: 'Listening',
    topic: 'Environment',
    subType: 'Section 4 · Marine Biology Lecture',
    frequency: 'High-Frequency',
    title: 'Mangrove Forest Carbon Sequestration ("Blue Carbon")',
    banglaHint: 'Section 4-এ বিশ্ববিদ্যালয়ের লেকচার থেকে বিরতিহীনভাবে শুনে বিশেষ বৈজ্ঞানিক শব্দ ও মূল কারণগুলো নোট কমপ্লিশনে লিখতে হবে।',
    prompt:
      'READ THE SECTION 4 LECTURE & COMPLETE THE NOTES (ONE WORD ONLY PER GAP):\n\nLecturer: "Today we examine coastal mangrove ecosystems—often termed ‘blue carbon’ powerhouses. Unlike terrestrial rainforests that store most carbon in woody trunks, mangroves lock up to 80 percent of their carbon inside waterlogged soil beneath their roots. Because tidal mud lacks oxygen, microbial decay slows dramatically, preserving organic matter for millennia.\nBeyond climate mitigation, tangled prop roots dissipate wave energy by up to 65 percent during tropical cyclones, shielding coastal villages from erosion. Unfortunately, industrial shrimp aquaculture and coastal dredging have eliminated over a third of global mangrove belts since 1980. Encouragingly, community-led hydrological restoration—reopening blocked tidal channels rather than merely planting seedlings—has restored natural regeneration across the Sundarbans delta."\n\nCOMPLETE THE NOTES (ONE WORD ONLY):\n1. Mangroves store roughly 80% of their carbon inside oxygen-poor ________.\n2. Low oxygen slows down ________ decay of organic material.\n3. Dense root networks reduce cyclone wave energy and protect against coastal ________.\n4. Reopening blocked tidal ________ works better than simply planting seedlings.',
    suggestedTimeMinutes: 10,
    examinerTips: [
      'Always read the word-limit rubric ("ONE WORD ONLY") before the audio begins.',
      'Predict the part of speech required for each gap (e.g., Gap 1 = noun, Gap 2 = adjective, Gap 3 = noun, Gap 4 = plural noun).',
      'Watch for paraphrasing: "lacks oxygen" in the lecture maps to "oxygen-poor" in the question.'
    ],
    examinerTipsBn: [
      'প্রশ্নে "ONE WORD ONLY" লেখা থাকলে ভুলেও দুটি শব্দ বা article (a/the) লিখবেন না।',
      'অডিও শুরু হওয়ার আগে প্রতিটি শূন্যস্থানে কোন Part of Speech (Noun নাকি Adjective) বসবে তা অনুমান করে রাখুন।',
      'লেকচারের "lacks oxygen" প্রশ্নে "oxygen-poor" হিসেবে paraphrase করা হয়েছে—অর্থের মিল ধরে উত্তর লিখুন।'
    ],
    keyVocabulary: [
      { word: 'Carbon sequestration', meaning_bn: 'প্রাকৃতিকভাবে কার্বন শোষণ ও সংরক্ষণ' },
      { word: 'Dissipate wave energy', meaning_bn: 'ঢেউয়ের প্রচণ্ড শক্তি কমিয়ে দেওয়া' },
      { word: 'Hydrological restoration', meaning_bn: 'পানিপ্রবাহ বা জোয়ার-ভাটার স্বাভাবিক গতি ফিরিয়ে আনা' }
    ],
    modelAnswer:
      'OFFICIAL ANSWER KEY:\n\n1. soil\n2. microbial\n3. erosion\n4. channels',
    modelBand: 'Band 9.0'
  },

  // =========================================================================
  // READING (3 NEW PASSAGES WITH TFNG / YNNG / MATCHING)
  // =========================================================================
  {
    id: 'qb_read_bn_1',
    module: 'Reading',
    topic: 'Technology',
    subType: 'True / False / Not Given',
    frequency: 'High-Frequency',
    title: 'The Economics of Repairable Electronics',
    banglaHint: 'True/False/Not Given প্রশ্নে প্যাসেজের তথ্যের সরাসরি বিপরীত হলে FALSE আর প্যাসেজে একেবারেই উল্লেখ না থাকলে NOT GIVEN নির্বাচন করতে হবে।',
    prompt:
      'READ THE PASSAGE & ANSWER QUESTIONS 1–4 (TRUE / FALSE / NOT GIVEN):\n\nFor decades, consumer electronics manufacturers engineered smartphones and laptops around adhesive batteries and proprietary screws, arguing that sealed frames ensured water resistance and slimness. However, recent European Union "Right to Repair" directives mandate that portable devices feature replaceable cells and standardized components within five years of purchase. Critics inside major hardware firms initially warned that modular designs would inflate retail prices by up to 20 percent. Yet an independent audit of three European repair-first laptop brands revealed that standardized motherboards actually lowered long-term warranty replacement costs for producers. Whether consumers in North America will pay extra upfront for repairable hardware remains largely untested outside small niche communities.\n\nSTATEMENTS:\n1. Electronics companies previously claimed glued batteries helped keep devices slim and water-resistant.\n2. New EU regulations require spare components for portable electronics to remain available for a decade after purchase.\n3. Hardware executives were proven right that modular laptops always cost companies more in warranty expenses.\n4. Most consumers in North America prefer modular phones over waterproof sealed models.',
    suggestedTimeMinutes: 12,
    examinerTips: [
      'Never confuse FALSE with NOT GIVEN: Q2 changes "five years" to "a decade" (contradiction = FALSE), while Q4 claims North American preferences that the text explicitly says remain "largely untested" (= NOT GIVEN).',
      'Watch extreme modifiers like "always" in Q3 against factual audits that showed the opposite.'
    ],
    examinerTipsBn: [
      'FALSE এবং NOT GIVEN আলাদা করার সহজ সূত্র: সংখ্যা বা তথ্য সরাসরি উল্টো হলে FALSE (যেমন "five years" কে প্রশ্নে "a decade" বলা হয়েছে)।',
      'প্যাসেজে যদি বলা হয় কোনো বিষয় "remains largely untested" আর প্রশ্নে সে বিষয়ে "most consumers prefer" দাবি করে—তবে সেটি NOT GIVEN।',
      'প্রশ্নে "always", "never", "only" এর মতো চরম শব্দ থাকলে প্যাসেজের তথ্যের সাথে মিলিয়ে সতর্ক হয়ে উত্তর দিন।'
    ],
    keyVocabulary: [
      { word: 'Proprietary screws', meaning_bn: 'কোম্পানির নিজস্ব বিশেষ স্ক্রু যা সাধারণ যন্ত্রে খোলা যায় না' },
      { word: 'Inflate retail prices', meaning_bn: 'খুচরা বাজারমূল্য বাড়িয়ে দেওয়া' },
      { word: 'Warranty replacement', meaning_bn: 'ওয়ারেন্টির আওতায় পণ্য বদলে দেওয়া' }
    ],
    modelAnswer:
      'OFFICIAL ANSWER KEY:\n\n1. TRUE ("sealed frames ensured water resistance and slimness")\n2. FALSE (EU directives mandate five years, not a decade)\n3. FALSE (audit revealed modular designs "actually lowered long-term warranty replacement costs")\n4. NOT GIVEN (text states North American consumer willingness "remains largely untested")',
    modelBand: 'Band 9.0'
  },
  {
    id: 'qb_read_bn_2',
    module: 'Reading',
    topic: 'Urbanization',
    subType: 'Matching Headings / Summary Completion',
    frequency: 'Practice Standard',
    title: 'Sponge Cities: Reimagining Urban Flood Defence',
    banglaHint: 'প্যাসেজের প্রতিটি অনুচ্ছেদের মূল ভাব (Main Idea) এবং নির্দিষ্ট বৈজ্ঞানিক শব্দের সমার্থক শব্দ খুঁজে শূন্যস্থান পূরণ করুন।',
    prompt:
      'READ THE PASSAGE & ANSWER QUESTIONS 1–4:\n\n[Paragraph A] Twentieth-century civil engineering treated urban rainwater as a nuisance to be expelled as swiftly as possible via concrete storm drains and impermeable asphalt. Yet during extreme monsoon cloudbursts, hard drainage channels overwhelm downstream rivers, triggering catastrophic flash floods while leaving aquifers depleted during dry seasons.\n\n[Paragraph B] Pioneered by landscape architect Kongjian Yu, the "sponge city" paradigm replaces sealed pavements with permeable interlocking bricks, sunken bioswales, and terraced wetlands. Rather than fighting water with higher concrete embankments, these green corridors absorb runoff directly where it falls, filtering heavy metals through plant root zones and recharging depleted groundwater reserves.\n\n[Paragraph C] Pilot retrofits across Wuhan and Shenzhen cut peak stormwater runoff by over 60 percent in moderate storms. Nevertheless, engineers caution that green infrastructure cannot single-handedly neutralize once-in-a-century typhoons without synchronized deep-tunnel reservoirs.\n\nQUESTIONS:\n1. What is the main contrast highlighted in Paragraph A? (Choose: i. Concrete expulsion vs natural drought recovery / ii. High construction cost of asphalt)\n2. Complete using ONE WORD from Paragraph B: Green corridors capture surface ________ and filter pollutants through roots.\n3. Complete using TWO WORDS from Paragraph B: Sponge cities replenish underground ________ reserves.\n4. According to Paragraph C, what else is required alongside green parks to handle extreme typhoons?',
    suggestedTimeMinutes: 12,
    examinerTips: [
      'For Matching Headings, read the first and final sentences of the paragraph and identify the contrast marker ("Yet", "However").',
      'Copy exact spelling from the passage without changing plural endings when filling gaps.'
    ],
    examinerTipsBn: [
      'Matching Headings-এ অনুচ্ছেদের প্রথম ও শেষ বাক্য এবং "Yet / However" যুক্ত বাক্য পড়লে পুরো প্যারাগ্রাফের মূল ভাব পাওয়া যায়।',
      'শূন্যস্থানে শব্দ বসানোর সময় প্যাসেজের হুবহু বানান (exact spelling) এবং একবচন/বহুবচন ঠিক রাখুন।',
      '"recharging depleted groundwater reserves" এর "underground" সমার্থক শব্দটি "groundwater" হিসেবে অনুচ্ছেদ B-তে আছে।'
    ],
    keyVocabulary: [
      { word: 'Impermeable asphalt', meaning_bn: 'পানি অপ্রবেশ্য পিচঢালা রাস্তা' },
      { word: 'Aquifers depleted', meaning_bn: 'ভূগর্ভস্থ পানির স্তর নিচে নেমে যাওয়া' },
      { word: 'Bioswales', meaning_bn: 'বৃষ্টির পানি শোষণের জন্য তৈরি উদ্ভিদযুক্ত ঢালু নালা' }
    ],
    modelAnswer:
      'OFFICIAL ANSWER KEY:\n\n1. i. Concrete expulsion vs natural drought recovery\n2. runoff\n3. groundwater (or depleted groundwater)\n4. (synchronized) deep-tunnel reservoirs',
    modelBand: 'Band 9.0'
  },
  {
    id: 'qb_read_bn_3',
    module: 'Reading',
    topic: 'Health',
    subType: 'Yes / No / Not Given (Writer’s Claims)',
    frequency: 'High-Frequency',
    title: 'Circadian Lighting in Hospital Recovery Wards',
    banglaHint: 'Yes/No/Not Given প্রশ্নে লেখকের মতামত বা দাবির (Writer’s View/Claims) সাথে বিবৃতির মিল আছে কি না তা যাচাই করতে হবে।',
    prompt:
      'READ THE PASSAGE & ANSWER QUESTIONS 1–4 (YES / NO / NOT GIVEN):\n\nHospital wards have long operated under uniform fluorescent illumination twenty-four hours a day—a practical choice for nursing shifts that inadvertently disrupts patients’ internal biological clocks. Clinical trials in Copenhagen demonstrated that "tunable" LED wards—shifting from crisp blue-enriched daylight at noon to warm amber hues after sunset—shortened post-stroke hospital stays by an average of four days. While some hospital administrators hesitate because dynamic fixtures cost roughly 30 percent more to install than standard panels, I am convinced that focusing purely on upfront hardware bills ignores far larger savings from faster patient discharge and reduced sleep-medication prescriptions. Interestingly, whether overnight nursing alertness improves under warm amber lighting has yet to be conclusively established.\n\nSTATEMENTS:\n1. Constant bright fluorescent lighting in hospitals helps patients sleep more soundly during recovery.\n2. Tunable circadian lighting reduced the average length of hospitalization for stroke patients in Copenhagen.\n3. The author believes administrators who reject circadian lighting due to installation prices are overlooking bigger financial benefits.\n4. Night-shift nurses make fewer clinical errors when working under warm amber light.',
    suggestedTimeMinutes: 12,
    examinerTips: [
      'Questions 1 and 2 test factual claims in the text; Question 3 tests the writer’s explicit attitude ("I am convinced that...").',
      'Phrases like "has yet to be conclusively established" signal NOT GIVEN for statements claiming a definitive outcome.'
    ],
    examinerTipsBn: [
      'Yes/No/Not Given-এ "I am convinced", "ignores" ইত্যাদি শব্দের মাধ্যমে লেখকের নিজস্ব মতামত (Writer’s Attitude) চেনা যায়।',
      'প্যাসেজে "yet to be conclusively established" থাকলে এবং প্রশ্নে নিশ্চিত ফলাফল দাবি করলে উত্তর হবে NOT GIVEN।',
      'প্রশ্ন ৩-এ লেখকের বক্তব্যের মূল সারমর্ম paraphrase করা হয়েছে—"upfront hardware bills" = installation prices।'
    ],
    keyVocabulary: [
      { word: 'Inadvertently disrupts', meaning_bn: 'অনিচ্ছাকৃতভাবে ব্যাঘাত ঘটানো' },
      { word: 'Upfront hardware bills', meaning_bn: 'শুরুতে যন্ত্রপাতি কেনার এককালীন খরচ' },
      { word: 'Patient discharge', meaning_bn: 'হাসপাতাল থেকে রোগীর ছুটি হওয়া' }
    ],
    modelAnswer:
      'OFFICIAL ANSWER KEY:\n\n1. NO (text states 24-hour fluorescent light "inadvertently disrupts patients’ internal biological clocks")\n2. YES ("shortened post-stroke hospital stays by an average of four days")\n3. YES (author states focusing on upfront bills "ignores far larger savings from faster patient discharge")\n4. NOT GIVEN ("whether overnight nursing alertness improves... has yet to be conclusively established")',
    modelBand: 'Band 9.0'
  },

  // =========================================================================
  // WRITING TASK 1 (3 NEW PROMPTS: DYNAMIC BAR / PROCESS / MAP)
  // =========================================================================
  {
    id: 'qb_w1_bn_1',
    module: 'Writing Task 1',
    topic: 'Economy & Work',
    subType: 'Bar Chart (Comparison Over Time)',
    frequency: 'High-Frequency',
    title: 'Household Renewable Energy Adoption (2010 vs 2024)',
    banglaHint: 'Task 1 বার চার্টে শুরুতেই একটি স্পষ্ট Overview প্যারাগ্রাফে সর্বোচ্চ, সর্বনিম্ন ও সামগ্রিক বৃদ্ধির ধারা লিখতে হবে; কোনো ব্যক্তিগত মতামত দেবেন না।',
    prompt:
      'The bar chart compares the percentage of urban households using solar rooftop panels across five countries in 2010 and 2024:\n• Australia: 4% (2010) → 34% (2024)\n• Germany: 7% (2010) → 26% (2024)\n• Japan: 3% (2010) → 18% (2024)\n• UK: 1% (2010) → 14% (2024)\n• Canada: 1% (2010) → 9% (2024)\n\nSummarise the information by selecting and reporting the main features, and make comparisons where relevant.',
    targetWordCount: '150–190 words',
    suggestedTimeMinutes: 20,
    examinerTips: [
      'A clear Overview is mandatory for Band 7+ Task Achievement: state that all five nations rose sharply, with Australia leaping from second place to a dominant first by 2024.',
      'Group high-growth leaders (Australia, Germany) in Body 1 and moderate-growth nations (Japan, UK, Canada) in Body 2—never list figures mechanically one by one.'
    ],
    examinerTipsBn: [
      'Overview ছাড়া Band 7 পাওয়া প্রায় অসম্ভব: এখানে উল্লেখ করুন যে ৫টি দেশেই সোলার প্যানেল ব্যবহার উল্লেখযোগ্যভাবে বেড়েছে এবং অস্ট্রেলিয়া শীর্ষে উঠে এসেছে।',
      'একটি একটি করে সংখ্যা না লিখে দেশগুলোকে উচ্চ-বৃদ্ধি ও মাঝারি-বৃদ্ধি গ্রুপে ভাগ করে তুলনা (Comparison) দেখান।',
      'Personal opinion বা কারণ অনুমান ("because electricity became expensive") লিখবেন না—শুধু চার্টের তথ্য দিন।'
    ],
    keyVocabulary: [
      { word: 'Experienced an eightfold surge', meaning_bn: 'আট গুণ বৃদ্ধি পাওয়া' },
      { word: 'Surpassed its peers', meaning_bn: 'অন্যান্য দেশগুলোকে ছাড়িয়ে যাওয়া' },
      { word: 'Modest uptake', meaning_bn: 'তুলনামূলক ধীর বা পরিমিত গ্রহণ' }
    ],
    modelAnswer:
      'The bar chart illustrates the proportion of city households equipped with rooftop solar panels in five developed nations between 2010 and 2024.\n\nOverall, solar adoption climbed substantially across all five countries over the fourteen-year period. Notably, while Germany initially led in 2010, Australia recorded the fastest expansion to occupy first place by a considerable margin in 2024, whereas Canada consistently remained at the bottom.\n\nIn 2010, rooftop solar penetration was negligible everywhere, led modestly by Germany at 7% and Australia at 4%. By 2024, however, Australia’s share had surged more than eightfold to 34%, overtaking Germany, which nonetheless nearly quadrupled its rate to reach 26%.\n\nThe remaining three countries followed a similar upward trajectory from smaller bases. Japan expanded sixfold from 3% to 18%, while the UK rose from just 1% to 14%. Canada also started at 1% in 2010, yet achieved a comparatively restrained rise to 9% by 2024.',
    modelBand: 'Band 8.5'
  },
  {
    id: 'qb_w1_bn_2',
    module: 'Writing Task 1',
    topic: 'Environment',
    subType: 'Process Diagram (Linear Manufacturing)',
    frequency: 'Practice Standard',
    title: 'Industrial Recycling of Glass Bottles',
    banglaHint: 'Process Diagram লেখার সময় Present Simple Passive Voice (is sorted, are crushed) এবং ধাপ যুক্ত করার Sequencers (Subsequently, Once sorted) ব্যবহার করুন।',
    prompt:
      'The diagram below illustrates the cyclical stages involved in collecting, processing, and remanufacturing discarded glass bottles into new commercial containers.\nStage 1: Used glass bottles placed in recycling bins.\nStage 2: Transported by truck to a municipal treatment plant.\nStage 3: Washed in high-pressure water & sorted by colour (clear, green, brown).\nStage 4: Crushed into cullet and melted in a furnace at 1,500°C with sand and limestone.\nStage 5: Molten glass moulded into new bottles, filled at factories, and returned to retail shelves.',
    targetWordCount: '150–185 words',
    suggestedTimeMinutes: 20,
    examinerTips: [
      'Use Present Simple Passive ("are sorted", "is melted") throughout man-made industrial processes.',
      'In the Overview, mention both the total number of distinct stages and the fact that it is a continuous closed-loop cycle.'
    ],
    examinerTipsBn: [
      'ম্যানুফ্যাকচারিং বা শিল্প প্রক্রিয়ায় Present Simple Passive Voice ব্যবহার করতে হয় (যেমন: "The bottles are sorted", "Glass is melted")।',
      'Overview-তে মোট কয়টি ধাপ আছে এবং এটি একটি চক্রাকার (closed-loop/cyclical) প্রক্রিয়া—তা স্পষ্টভাবে উল্লেখ করুন।',
      'প্রতিটি ধাপের মাঝে সংযোগ তৈরি করতে First, Subsequently, Once washed, Finally ব্যবহার করুন।'
    ],
    keyVocabulary: [
      { word: 'Closed-loop recycling cycle', meaning_bn: 'পুনঃব্যবহারের অবিচ্ছিন্ন চক্রাকার প্রক্রিয়া' },
      { word: 'High-pressure sterilization', meaning_bn: 'উচ্চচাপে জীবাণুমুক্তকরণ ও ধোয়া' },
      { word: 'Molten cullet', meaning_bn: 'গলিত ভাঙা কাঁচের টুকরা' }
    ],
    modelAnswer:
      'The diagram outlines the closed-loop industrial process through which used glass bottles are collected, refined, and transformed into brand-new commercial containers.\n\nOverall, the cyclical operation comprises five primary phases, beginning with household disposal and culminating in bottled products returning to retail stores after high-temperature thermal processing.\n\nIn the initial collection phase, discarded glass bottles are deposited into public recycling bins before being transported via collection lorries to a central treatment facility. Upon arrival, the containers undergo thorough cleansing with high-pressure water jets and are manually or optically separated into three distinct colour categories: clear, green, and brown.\n\nOnce sorted, the bottles enter the manufacturing phase, where they are crushed into fine fragments known as cullet. This material is blended with silica sand and limestone and heated inside an industrial furnace at 1,500°C until liquefied. Finally, the molten glass is poured into precision moulds to form new bottles, which are dispatched to bottling plants, filled for sale, and placed back on supermarket shelves.',
    modelBand: 'Band 8.5'
  },
  {
    id: 'qb_w1_bn_3',
    module: 'Writing Task 1',
    topic: 'Urbanization',
    subType: 'Map Comparison (Past vs Present)',
    frequency: 'High-Frequency',
    title: 'Redevelopment of Harbourside Wharf (1995 vs Today)',
    banglaHint: 'Map বর্ণনায় দিকনির্দেশনা (north-west, adjacent to) এবং পরিবর্তনের ভাষ্য (was demolished to make way for, replaced by) সঠিকভাবে ব্যবহার করতে হয়।',
    prompt:
      'The two maps show transformations at Blackwater Harbourside between 1995 and the present day.\n• 1995: Cargo warehouses along the north pier, railway goods yard to the east, single-lane road running parallel to the waterfront, open fishing dock to the south, and uncultivated marshland in the north-west.\n• Present: Warehouses converted into waterfront apartments and dining pavilions, railway yard replaced by a light-rail commuter station, waterfront road pedestrianized with a cycle lane, fishing dock upgraded into a public marina, and marshland turned into an ecological boardwalk park.',
    targetWordCount: '155–190 words',
    suggestedTimeMinutes: 20,
    examinerTips: [
      'Anchor every change using compass bearings (north-west, eastern edge) and precise transformation verbs ("converted into", "pedestrianized", "replaced by").',
      'Highlight the overarching shift in purpose in your Overview: moving from heavy industrial cargo transport to mixed residential, recreational, and green-commuter use.'
    ],
    examinerTipsBn: [
      'Map প্রশ্নে দিকনির্দেশনা (to the north-west, along the eastern border) ও পরিবর্তনের বিশেষ ক্রিয়া ("was converted into", "gave way to") ব্যবহার করলে Lexical Resource ও TA স্কোর বাড়ে।',
      'Overview-তে পুরো এলাকার চরিত্রগত পরিবর্তন বলুন—যেমন: এটি একটি শিল্প/কার্গো বন্দর থেকে আবাসিক ও বিনোদনকেন্দ্রে রূপান্তরিত হয়েছে।',
      '১৯৯৫-এর পরিবর্তনের জন্য Past Simple Passive এবং বর্তমান অবস্থার জন্য Present Perfect Passive ("has been turned into") ব্যবহার করুন।'
    ],
    keyVocabulary: [
      { word: 'Pedestrianized promenade', meaning_bn: 'গাড়িমুক্ত হাঁটার রাস্তা বা চত্বর' },
      { word: 'Industrial-to-residential shift', meaning_bn: 'শিল্পাঞ্চল থেকে আবাসিক এলাকায় রূপান্তর' },
      { word: 'Adjacent to the waterfront', meaning_bn: 'জলসীমা বা তীরের ঠিক পাশেই' }
    ],
    modelAnswer:
      'The two maps illustrate the extensive spatial redevelopment of Blackwater Harbourside from 1995 to the present day.\n\nOverall, the district has undergone a complete functional transformation from an industrial freight and fishing port into a pedestrian-friendly residential, commercial, and recreational precinct.\n\nAlong the northern waterfront, the former cargo warehouses that stood in 1995 have been retained structurally yet converted into modern apartment blocks and dining pavilions. Immediately to the north-west, previously uncultivated marshland has been landscaped into an ecological park featuring elevated boardwalks. Further south, the original open fishing dock has been upgraded into a landscaped public marina.\n\nMajor transport upgrades are also evident across the eastern and central zones. The railway goods yard on the eastern perimeter was demolished to construct a modern light-rail commuter station. Meanwhile, the single-lane road running parallel to the shore has been fully pedestrianized and fitted with a dedicated cycle lane, connecting the marina directly to the new residential quarter.',
    modelBand: 'Band 8.5'
  },

  // =========================================================================
  // WRITING TASK 2 (3 NEW PROMPTS: DISCUSS BOTH / ADVANTAGES-DISADVANTAGES / TWO-PART)
  // =========================================================================
  {
    id: 'qb_w2_bn_1',
    module: 'Writing Task 2',
    topic: 'Education',
    subType: 'Discuss Both Views & Give Opinion',
    frequency: 'Practice Standard',
    title: 'University Tuition: Free State Funding vs Student Fees',
    banglaHint: 'Discuss Both Views প্রশ্নে দুটি আলাদা Body Paragraph-এ উভয় পক্ষের যুক্তি বিশ্লেষণ করে Introduction ও Conclusion-এ নিজের স্পষ্ট অবস্থান জানাতে হবে।',
    prompt:
      'Some people argue that university education should be funded entirely by the government so that every student can attend free of charge. Others contend that students should pay their own tuition fees since higher education primarily benefits their personal career earnings. Discuss both views and give your own opinion.',
    targetWordCount: '260–310 words',
    suggestedTimeMinutes: 40,
    examinerTips: [
      'Give fair, developed reasoning for BOTH views before stating your own nuanced verdict (e.g., means-tested scholarships or income-contingent loans).',
      'Use concession and contrast structures ("Proponents of state funding maintain...", "Conversely, advocates of user-pays tuition argue...").'
    ],
    examinerTipsBn: [
      'উভয় মতামতই সমান গুরুত্ব দিয়ে ব্যাখ্যা করুন—এক পক্ষকে ছোট করলে Task Response কমে যায়।',
      'নিজের মতামত (Opinion) শুধু শেষে নয়, Introduction-এই সংক্ষেপে ইঙ্গিত দিন এবং পুরো প্রবন্ধে তা ধরে রাখুন।',
      'জটিল ও সাধারণ শব্দ মিলিয়ে লিখুন: যেমন "social mobility", "regressive tax burden", "income-contingent loans"।'
    ],
    keyVocabulary: [
      { word: 'Socioeconomic mobility', meaning_bn: 'অর্থনৈতিক ও সামাজিক অবস্থানের উন্নতি' },
      { word: 'Regressive fiscal burden', meaning_bn: 'স্বল্প আয়ের করদাতাদের ওপর অসম আর্থিক চাপ' },
      { word: 'Income-contingent repayment', meaning_bn: 'চাকরি পাওয়ার পর আয়ের ওপর ভিত্তি করে ঋণ পরিশোধ' }
    ],
    modelAnswer:
      'Whether higher education should be fully subsidized by taxpayers or financed by individual undergraduates remains a contentious policy dilemma. While universal free tuition promotes equal social opportunity, personal fee contributions acknowledge private wage premiums. In my view, a hybrid model offering targeted grants for lower-income scholars alongside income-contingent loans for affluent students achieves the fairest balance.\n\nAdvocates of entirely free universities emphasize that talent should never be restricted by parental wealth. When tuition barriers are removed, bright students from disadvantaged households can enter medicine, engineering, and public administration, strengthening national productivity and narrowing wealth inequality. Furthermore, society as a whole reaps indirect rewards from an educated citizenry through higher tax revenues and civic innovation.\n\nConversely, proponents of student-paid fees point out that university graduates earn markedly higher lifetime salaries than non-graduates. Asking low-income non-graduate taxpayers to subsidize the degrees of future high-earning lawyers or executives can therefore be viewed as financially regressive. Moreover, modest tuition charges often discourage frivolous degree switching and compel universities to maintain rigorous teaching standards.\n\nUltimately, neither blanket subsidies nor prohibitive upfront fees serve the public optimally. By waiving tuition for economically vulnerable learners while allowing higher-earning graduates to repay subsidized loans gradually after securing employment, governments can safeguard both accessibility and fiscal sustainability.',
    modelBand: 'Band 8.5'
  },
  {
    id: 'qb_w2_bn_2',
    module: 'Writing Task 2',
    topic: 'Economy & Work',
    subType: 'Advantages vs Disadvantages',
    frequency: 'High-Frequency',
    title: 'Permanent Remote Work & Distributed Teams',
    banglaHint: 'Do the advantages outweigh the disadvantages প্রশ্নে একটি পক্ষকে স্পষ্টভাবে শক্তিশালী দেখাতে হবে এবং প্রতিটি অনুচ্ছেদে বাস্তব উদাহরণ দিতে হবে।',
    prompt:
      'A growing proportion of corporations are allowing staff to work permanently from home rather than commuting to central offices. Do the advantages of this shift outweigh the disadvantages?',
    targetWordCount: '260–300 words',
    suggestedTimeMinutes: 40,
    examinerTips: [
      'Make an explicit comparative judgment ("the advantages clearly outweigh the drawbacks, provided...") rather than merely listing pros and cons.',
      'Extend points with cause-and-effect chains: saved commute hours → reduced emissions and lower burnout.'
    ],
    examinerTipsBn: [
      '"Do the advantages outweigh the disadvantages?" প্রশ্নে সুবিধা ও অসুবিধা দুটিই লিখে শেষে কোনটির পাল্লা ভারী তা স্পষ্টভাবে তুলনা করে জানাতে হবে।',
      'পয়েন্টগুলো লম্বা না করে গভীর করুন: যেমন যাতায়াতের সময় বাঁচলে কর্মীদের মানসিক চাপ কমে এবং শহরের যানজট হ্রাস পায়।',
      'অসুবিধা অংশে "mentorship deficit" ও "blurred work-life boundaries" উল্লেখ করলে লেখাটি পরিণত শোনাবে।'
    ],
    keyVocabulary: [
      { word: 'Blurred work-life boundaries', meaning_bn: 'কর্মজীবন ও ব্যক্তিগত সময়ের সীমারেখা ঝাপসা হওয়া' },
      { word: 'Informal mentorship deficit', meaning_bn: 'সরাসরি কাজের পরিবেশে জ্যেষ্ঠদের থেকে শেখার ঘাটতি' },
      { word: 'Commuting overhead', meaning_bn: 'দৈনন্দিন যাতায়াতের সময় ও অর্থের অপচয়' }
    ],
    modelAnswer:
      'The widespread adoption of permanent remote employment has reshaped modern corporate culture. Although working exclusively from home presents genuine obstacles regarding team cohesion and junior mentorship, I believe its environmental, financial, and lifestyle advantages substantially outweigh these drawbacks.\n\nAdmittedly, full-time remote arrangements can foster professional isolation and weaken spontaneous collaboration. Early-career employees often struggle to absorb institutional knowledge when quick desk-side feedback is replaced by scheduled video calls. Additionally, without physical separation between home and workplace, some staff experience longer digital hours and heightened burnout.\n\nNevertheless, the structural benefits for both workers and urban societies are compelling. Eliminating daily peak-hour commutes frees up hundreds of hours annually, allowing parents and caregivers greater autonomy and lowering transport-related carbon emissions. Employers simultaneously gain access to a geographically unrestricted talent pool while reducing expensive metropolitan office leases—savings that can be reinvested into staff well-being or competitive wages.\n\nIn conclusion, while permanent telecommuting requires deliberate management practices to prevent isolation, its capacity to curb environmental congestion, lower living costs, and elevate employee autonomy makes it decisively more advantageous than rigid office mandates.',
    modelBand: 'Band 8.5'
  },
  {
    id: 'qb_w2_bn_3',
    module: 'Writing Task 2',
    topic: 'Society & Culture',
    subType: 'Two-Part Direct Question',
    frequency: 'Practice Standard',
    title: 'Declining Youth Interest in Traditional Heritage & History',
    banglaHint: 'Two-part প্রশ্নের দুটি আলাদা অংশই (কেন হচ্ছে এবং কী করা যায়) দুটি আলাদা Body Paragraph-এ সমানভাবে উত্তর দিতে হবে।',
    prompt:
      'In many nations, younger generations appear increasingly disconnected from local historical traditions and heritage sites. Why is this happening, and what measures could encourage young people to engage with their cultural history?',
    targetWordCount: '255–300 words',
    suggestedTimeMinutes: 40,
    examinerTips: [
      'Address BOTH direct questions equally: Body 1 = 2 causes; Body 2 = 2 practical solutions.',
      'Avoid vague clichés like "government should raise awareness"—specify mechanisms such as AR museum apps, living history workshops, or free youth passes.'
    ],
    examinerTipsBn: [
      'Two-part প্রশ্নে দুটি প্রশ্নেরই সমান ওজন দিন—প্রথম প্যারায় কারণ (Why), দ্বিতীয় প্যারায় সমাধান (Measures)।',
      '"Government should take steps" টাইপের অস্পষ্ট বাক্য না লিখে সুনির্দিষ্ট সমাধান লিখুন—যেমন AR-ভিত্তিক মিউজিয়াম ট্যুর বা স্কুলের হেরিটেজ প্রজেক্ট।',
      'দুই প্রশ্নের মধ্যে যৌক্তিক যোগসূত্র রাখুন যাতে লেখাটি খণ্ডিত না লাগে।'
    ],
    keyVocabulary: [
      { word: 'Cultural alienation', meaning_bn: 'নিজস্ব সংস্কৃতি ও ঐতিহ্য থেকে বিচ্ছিন্নতাবোধ' },
      { word: 'Passive museum exhibits', meaning_bn: 'নিরস ও একঘেয়ে প্রদর্শনী ব্যবস্থা' },
      { word: 'Interactive storytelling', meaning_bn: 'অংশগ্রহণমূলক ও আকর্ষণীয় ইতিহাস উপস্থাপন' }
    ],
    modelAnswer:
      'Across rapidly globalizing societies, adolescents and young adults frequently show greater enthusiasm for international digital trends than for domestic historical landmarks. This widening disconnect stems primarily from homogenized global entertainment and uninspiring educational presentation, yet targeted interactive reforms can effectively rekindle youth engagement.\n\nTwo key forces drive this detachment. First, globalized streaming platforms and social media algorithms immerse young audiences in uniform pop culture, leaving local folklore and regional history appearing dated by comparison. Second, school curricula and traditional museums often reduce history to rote memorization of dates behind glass display cases, failing to show how past events shape contemporary identity.\n\nReversing this apathy requires bridging heritage with modern storytelling formats. Cultural ministries and museums can deploy augmented-reality mobile guides and short-form documentary collaborations with local creators so historic sites feel vivid rather than static. Equally important, secondary schools should replace passive textbook drills with hands-on community archaeology days, oral-history interviews with elders, and complimentary youth passes to national monuments.\n\nIn summary, young people do not reject heritage out of hostility, but because traditional presentation rarely speaks their language. Modernizing museum experiences and embedding experiential history into schools can restore pride in cultural roots.',
    modelBand: 'Band 8.5'
  },

  // =========================================================================
  // SPEAKING PART 1 (3 NEW SETS WITH NATURAL BAND 8.5 ANSWERS)
  // =========================================================================
  {
    id: 'qb_s1_bn_1',
    module: 'Speaking Part 1',
    topic: 'Society & Culture',
    subType: 'Part 1 · Daily Routine & Mornings',
    frequency: 'Practice Standard',
    title: 'Morning Routines & Productivity',
    banglaHint: 'Part 1-এ ২-৩টি স্বাভাবিক ও প্রাসঙ্গিক বাক্যে উত্তর দিন—একটি মূল উত্তর, একটি কারণ এবং একটি সংক্ষিপ্ত উদাহরণ (PEEL-lite)।',
    prompt:
      '1. Are you an early riser or a night owl?\n2. What is the very first thing you do after waking up on weekdays?\n3. Has your morning routine changed compared to your school days?',
    suggestedTimeMinutes: 4,
    examinerTips: [
      'Avoid one-word or robotic answers ("Yes, I am an early riser"). Aim for 2–3 natural sentences per question.',
      'Use Used to / Would when contrasting your present routine with your school days (Q3).'
    ],
    examinerTipsBn: [
      'Part 1-এ এক কথায় উত্তর দেবেন না—প্রতিটি প্রশ্নে ২ থেকে ৩টি স্বাভাবিক বাক্যে উত্তর ও কারণ বলুন।',
      'অতীত ও বর্তমানের পার্থক্য (Q3) বলতে "I used to..." বা "Back in school, I would..." ব্যবহার করলে Grammar স্কোর বাড়ে।',
      'মুখস্থ টেমপ্লেট ব্যবহার না করে নিজের বাস্তব জীবনের ছোট একটি ডিটেইলস যোগ করুন।'
    ],
    keyVocabulary: [
      { word: 'Early riser / night owl', meaning_bn: 'ভোরে ওঠা মানুষ / রাতজাগা মানুষ' },
      { word: 'Hit the snooze button', meaning_bn: 'অ্যালার্ম বন্ধ করে আরও কিছুক্ষণ ঘুমানো' },
      { word: 'Ease into the day', meaning_bn: 'তাড়াহুড়ো না করে শান্তভাবে দিন শুরু করা' }
    ],
    modelAnswer:
      '1. Honestly, I lean toward being an early riser now, although that wasn’t always the case. Getting up around 6:30 gives me an hour of quiet before emails and city traffic kick in.\n2. Before checking any notifications, I usually brew a cup of black tea and drink a tall glass of water to wake up properly. It stops me from scrolling mindlessly in bed.\n3. Quite a bit, actually. Back in high school, I used to hit the snooze button three times and sprint out the door, whereas nowadays I prefer to ease into the morning with a light stretch.',
    modelBand: 'Band 8.5'
  },
  {
    id: 'qb_s1_bn_2',
    module: 'Speaking Part 1',
    topic: 'Technology',
    subType: 'Part 1 · Apps & Digital Tools',
    frequency: 'High-Frequency',
    title: 'Everyday Smartphone Apps & Digital Habits',
    banglaHint: 'প্রযুক্তি বিষয়ক Part 1 প্রশ্নে ভারী জটিল শব্দ নয়, বরং স্বাভাবিক phrasal verbs ("rely on", "cut down on") ব্যবহার করুন।',
    prompt:
      '1. Which smartphone application do you open most frequently?\n2. Have you ever deleted an app because it wasted too much of your time?\n3. Do you prefer messaging friends by text or voice notes?',
    suggestedTimeMinutes: 4,
    examinerTips: [
      'Give specific context (e.g., naming a type of app like maps, calendar, or podcast player) to trigger natural descriptive vocabulary.',
      'Keep your intonation conversational and vary sentence openers.'
    ],
    examinerTipsBn: [
      'সাবলীলভাবে কথা বলার জন্য "scroll through", "cut back on", "keep track of" এর মতো স্বাভাবিক Phrasal Verbs ব্যবহার করুন।',
      'কেন নির্দিষ্ট একটি অ্যাপ পছন্দ করেন বা ডিলিট করেছেন তার ১ লাইনের কারণ বলুন।',
      'উচ্চারণে P/F এবং V/W ধ্বনির পার্থক্য স্পষ্ট রাখার চেষ্টা করুন।'
    ],
    keyVocabulary: [
      { word: 'Cut back on screen time', meaning_bn: 'মোবাইল স্ক্রিন দেখার সময় কমানো' },
      { word: 'Get my point across', meaning_bn: 'নিজের কথা স্পষ্টভাবে বোঝাতে পারা' },
      { word: 'Handy everyday utility', meaning_bn: 'দৈনন্দিন কাজে অত্যন্ত দরকারি টুল' }
    ],
    modelAnswer:
      '1. Definitely my calendar and notes app, because I rely on it to keep track of study deadlines and errands. Without colour-coded reminders, I’d easily double-book myself.\n2. Yes, I uninstalled two short-video apps last year because I noticed I was losing an hour every evening without realizing it. Removing them instantly freed up time for reading.\n3. It depends on the situation—I send quick texts during work hours since they’re quieter to read, whereas voice notes are great for catching up with close friends when I’m walking.',
    modelBand: 'Band 8.5'
  },
  {
    id: 'qb_s1_bn_3',
    module: 'Speaking Part 1',
    topic: 'Urbanization',
    subType: 'Part 1 · Public Parks & Green Spaces',
    frequency: 'Practice Standard',
    title: 'Neighbourhood Parks & Outdoor Spaces',
    banglaHint: 'নিজের এলাকা সম্পর্কে বলার সময় সংক্ষিপ্ত চিত্রকল্প (sensory details—যেমন trees, jogging track) দিলে Fluency ও Vocabulary উভয়ই উজ্জ্বল হয়।',
    prompt:
      '1. Are there many public parks near where you live?\n2. What do local residents typically do when they visit parks?\n3. Should city planners build more green spaces even in crowded neighbourhoods?',
    suggestedTimeMinutes: 4,
    examinerTips: [
      'Notice Q3 shifts slightly toward opinion—give a crisp reason (mental relief, heat reduction) without launching into a 2-minute Part 3 speech.'
    ],
    examinerTipsBn: [
      '৩ নম্বর প্রশ্নে মতামত চাইলেও এটি Part 1—তাই ২-৩ বাক্যেই সুন্দর কারণ দিয়ে শেষ করুন।',
      'এলাকার পরিবেশ বর্ণনায় "tree-lined walkways", "breath of fresh air" এর মতো স্বাভাবিক collocation ব্যবহার করুন।'
    ],
    keyVocabulary: [
      { word: 'Tree-lined walkways', meaning_bn: 'সারিবদ্ধ গাছঘেরা হাঁটার পথ' },
      { word: 'Unwind after work', meaning_bn: 'কাজের পর মানসিকভাবে প্রশান্তি পাওয়া' },
      { word: 'Pocket parks', meaning_bn: 'জনাকীর্ণ শহরের ভেতর ছোট ছোট সবুজ পার্ক' }
    ],
    modelAnswer:
      '1. There aren’t huge botanical gardens right outside my door, though we do have a well-kept neighbourhood park about ten minutes away on foot.\n2. Early in the morning it’s packed with older residents doing stretching exercises and joggers looping the track, while families bring young children there around sunset.\n3. Absolutely—even tiny pocket parks give residents a mental break from concrete traffic and help cool down crowded streets during summer.',
    modelBand: 'Band 8.5'
  },

  // =========================================================================
  // SPEAKING PART 2 (3 NEW CUE CARDS WITH STRUCTURED STORYTELLING)
  // =========================================================================
  {
    id: 'qb_s2_bn_1',
    module: 'Speaking Part 2',
    topic: 'Economy & Work',
    subType: 'Part 2 Cue Card · Personal Advice',
    frequency: 'High-Frequency',
    title: 'Helpful Advice You Received About Study or Career',
    banglaHint: 'Part 2 Cue Card-এ ১ মিনিট প্রস্তুতির সময় PPF (Past–Present–Future) ফর্মুলায় বুলেট পয়েন্ট নোট করুন যাতে ২ মিনিট অনায়াসে বলা যায়।',
    prompt: 'Describe a valuable piece of advice someone gave you about your studies or future career.',
    cueCardBulletPoints: [
      'Who gave you this advice and what the situation was',
      'What exact suggestion they offered you',
      'Whether you followed it immediately or hesitated at first',
      'And explain why that advice proved so influential in the long run'
    ],
    suggestedTimeMinutes: 3,
    examinerTips: [
      'Spend 30% on setup/context, 40% on the actual advice & your reaction, and 30% on the long-term impact so you never run out of things to say before 2 minutes.',
      'Include a brief direct quote or reported speech ("She told me not to chase...") for natural fluency.'
    ],
    examinerTipsBn: [
      '১ মিনিট প্রস্তুতির সময় কাগজে পুরো বাক্য না লিখে কেবল ৪টি মূল শব্দ (Who, Context, Advice, Impact) লিখে নিন।',
      'সময় পূরণ করতে Past → Present → Future (তখন কী হয়েছিল, আপনি কীভাবে অনুসরণ করলেন এবং এখন তার প্রভাব কী) ধারায় বলুন।',
      'গল্পে "At first I was skeptical, yet..." ব্যবহার করলে Fluency ও Coherence উন্নত হয়।'
    ],
    keyVocabulary: [
      { word: 'Turned out to be a turning point', meaning_bn: 'পরবর্তীতে জীবনের গুরুত্বপূর্ণ মোড় হিসেবে প্রমাণিত হওয়া' },
      { word: 'Skeptical at first', meaning_bn: 'শুরুতে কিছুটা সন্দিহান বা দ্বিধাগ্রস্ত থাকা' },
      { word: 'Constructive mentorship', meaning_bn: 'গঠনমূলক দিকনির্দেশনা' }
    ],
    modelAnswer:
      'One piece of career advice that genuinely reshaped my academic path came from my senior university mentor, Tariq, roughly three years ago. At that time, I was overwhelmed during my final semester, trying to juggle part-time internships alongside my thesis while chasing prestigious corporate titles.\n\nOver coffee after a stressful seminar, he told me something surprisingly simple: "Don’t pick a first role for the logo on the building; pick it for the person who will teach you daily skills." Rather than applying blindly to massive firms where graduates often handle repetitive clerical tasks, he encouraged me to interview with a smaller analytical research team where I would gain hands-on mentorship.\n\nTo be honest, I was slightly hesitant at first because family expectations favoured recognizable company names. However, after thinking it over for a week, I accepted an offer with a mid-sized data consultancy. That decision turned out to be a watershed moment: within twelve months, I was presenting directly to clients and mastering technical workflows that my peers at giant firms hadn’t even touched. Looking back, Tariq’s advice taught me to prioritize steep learning curves over superficial prestige.',
    modelBand: 'Band 8.5'
  },
  {
    id: 'qb_s2_bn_2',
    module: 'Speaking Part 2',
    topic: 'Environment',
    subType: 'Part 2 Cue Card · Place Near Water',
    frequency: 'Practice Standard',
    title: 'A Place Near Water You Enjoy Visiting',
    banglaHint: 'জায়গা বিষয়ক Cue Card-এ ইন্দ্রিয়গ্রাহ্য বর্ণনা (দৃশ্য, শব্দ, বাতাস) ও ব্যক্তিগত অনুভূতি যোগ করলে ২ মিনিট বলা সহজ হয়।',
    prompt: 'Describe a natural place near water (a river, lake, or coastline) that you enjoy visiting.',
    cueCardBulletPoints: [
      'Where this place is located and how you reach it',
      'What the surrounding scenery looks and sounds like',
      'What activities you usually do there',
      'And explain why visiting this waterside spot makes you feel refreshed'
    ],
    suggestedTimeMinutes: 3,
    examinerTips: [
      'Use sensory adjectives ("gently rippling water", "humid afternoon breeze", "sunlit horizon") rather than repeating "beautiful" and "nice".',
      'Finish strong by connecting the place to stress relief or creative reflection.'
    ],
    examinerTipsBn: [
      '"Nice" বা "Beautiful" বারবার না বলে "tranquil", "shimmering", "panoramic view" ব্যবহার করুন।',
      'কোনো বিশেষ একটি দিনের স্মৃতি ছোট করে যোগ করলে গল্পটি প্রাণবন্ত ও বিশ্বাসযোগ্য হয়ে ওঠে।',
      'কেন জায়গাটি আপনাকে মানসিকভাবে সতেজ করে (শেষ বুলেট) তার ওপর ৩০-৪০ সেকেন্ড বিস্তারিত বলুন।'
    ],
    keyVocabulary: [
      { word: 'Panoramic waterfront view', meaning_bn: 'নদী বা সমুদ্রের বিস্তৃত মনোরম দৃশ্য' },
      { word: 'Gently rippling current', meaning_bn: 'মৃদু ঢেউ খেলানো স্রোত' },
      { word: 'Mental decompression', meaning_bn: 'দৈনন্দিন চাপ থেকে মানসিক মুক্তি' }
    ],
    modelAnswer:
      'A waterside spot I genuinely love visiting is a quiet lakeside promenade located about forty minutes outside the city centre. Whenever a week feels overly hectic, I usually catch an early morning commuter train and walk the final ten minutes along a shaded pathway lined with rain trees.\n\nWhat strikes you immediately upon arriving is the contrast in acoustics—the distant hum of city traffic fades completely, replaced by gentle waves lapping against wooden jetties and kingfishers darting over the reeds. Around five o’clock, the western sky reflects warm amber light across the water, creating a genuinely peaceful panoramic view.\n\nWhen I visit, I rarely bring heavy work; instead, I like to take a slow walk along the embankment, grab roasted corn or hot tea from a nearby kiosk, and sketch ideas in a small notebook. Having no notifications demanding my attention lets my thoughts settle naturally. For me, spending an hour beside moving water acts as instant mental decompression—it reminds me to slow down and return to the city with a far clearer head.',
    modelBand: 'Band 8.5'
  },
  {
    id: 'qb_s2_bn_3',
    module: 'Speaking Part 2',
    topic: 'Education',
    subType: 'Part 2 Cue Card · Public Event / Speech',
    frequency: 'High-Frequency',
    title: 'An Inspiring Talk or Workshop You Attended',
    banglaHint: 'বক্তৃতা বা ওয়ার্কশপ নিয়ে বলার সময় বক্তার উপস্থাপন শৈলী এবং দর্শকদের প্রতিক্রিয়া বর্ণনা করে উপসংহার টানুন।',
    prompt: 'Describe an informative talk, seminar, or workshop you attended that left a strong impression on you.',
    cueCardBulletPoints: [
      'When and where the event took place',
      'Who delivered the talk and what the core subject was',
      'What made the presentation engaging or memorable',
      'And explain how you applied what you learned afterwards'
    ],
    suggestedTimeMinutes: 3,
    examinerTips: [
      'Contrast a typical dry lecture with why THIS speaker stood out (live demonstrations, humour, Q&A clarity).'
    ],
    examinerTipsBn: [
      'বক্তা কেন আলাদা ছিলেন—যেমন কঠিন বিষয়কে বাস্তব উদাহরণ দিয়ে সহজ করেছিলেন—তা উল্লেখ করলে উত্তরটি উচ্চ মানের হয়।',
      'উপসংহারে অবশ্যই বলুন ওই ওয়ার্কশপের কোন কৌশলটি আপনি পরবর্তীতে বাস্তবে কাজে লাগিয়েছেন।'
    ],
    keyVocabulary: [
      { word: 'Captivated the audience', meaning_bn: 'দর্শকদের মনোযোগ পুরোপুরি ধরে রাখা' },
      { word: 'Demystified complex concepts', meaning_bn: 'জটিল বিষয়কে সহজবোধ্য করে তোলা' },
      { word: 'Immediate practical takeaway', meaning_bn: 'তাৎক্ষণিক বাস্তব জীবনে ব্যবহারযোগ্য শিক্ষা' }
    ],
    modelAnswer:
      'Roughly six months ago, I attended a packed Saturday-morning workshop on science communication hosted inside our university’s main auditorium. The keynote speaker was Dr. Nadia Karim, a climate journalist known for translating dense atmospheric data into stories ordinary citizens care about.\n\nUnlike typical academic seminars overloaded with unreadable spreadsheets, she opened with just a single photograph of a coastal embankment and asked the audience to guess how much farmland it protected. Throughout the ninety-minute session, she demystified complex concepts using everyday analogies and invited students onto the stage to rewrite clumsy jargon-filled headlines in real time.\n\nWhat impressed me most was how effortlessly she captivated an audience of mixed undergraduates and senior professors without ever talking down to anyone. Since that morning, I’ve consciously applied her "lead with human impact first, numbers second" rule whenever I draft essays or deliver class presentations, and my feedback from tutors has improved noticeably.',
    modelBand: 'Band 8.5'
  },

  // =========================================================================
  // SPEAKING PART 3 (3 NEW ANALYTICAL DISCUSSION SETS)
  // =========================================================================
  {
    id: 'qb_s3_bn_1',
    module: 'Speaking Part 3',
    topic: 'Technology',
    subType: 'Part 3 · Abstract Analytical Discussion',
    frequency: 'Practice Standard',
    title: 'AI Automation, Creativity & Future Careers',
    banglaHint: 'Part 3-এ ব্যক্তিগত গল্প না বলে সমাজ ও অর্থনীতির বৃহত্তর প্রেক্ষাপটে OREC (Opinion–Reason–Example–Contrast) কাঠামোয় উত্তর দিন।',
    prompt:
      '1. Why do some workers fear artificial intelligence more than earlier technological inventions?\n2. Are there creative or human-centred skills that machines will never truly replicate?\n3. What responsibility do governments have to retrain workers whose jobs are automated?',
    suggestedTimeMinutes: 6,
    examinerTips: [
      'Avoid "I / my friend" personal anecdotes in Part 3; frame answers around societies, industries, and policy trade-offs.',
      'Use hedging language ("It is conceivable that...", "To a significant extent...") to show Band 8+ analytical nuance.'
    ],
    examinerTipsBn: [
      'Part 3 হলো বিমূর্ত ও সমাজকেন্দ্রিক আলোচনা—এখানে "My friend..." ধরনের ব্যক্তিগত গল্প না বলে সার্বজনীন উদাহরণ দিন।',
      'OREC ফর্মুলা (Opinion → Reason → Societal Example → Contrast/Caveat) মেনে ৪-৬ বাক্যে উত্তর সাজান।',
      'নিশ্চিত দাবি না করে "To a large extent", "In the long run" দিয়ে ভারসাম্যপূর্ণ যুক্তি উপস্থাপন করুন।'
    ],
    keyVocabulary: [
      { word: 'Cognitive displacement', meaning_bn: 'বুদ্ধিবৃত্তিক পেশায় মানুষের বদলে যন্ত্রের ব্যবহার' },
      { word: 'Lived emotional nuance', meaning_bn: 'মানবিক অনুভূতি ও অভিজ্ঞতার সূক্ষ্ম প্রকাশ' },
      { word: 'Subsidized reskilling programmes', meaning_bn: 'সরকারি সহায়তায় কর্মীদের নতুন দক্ষতা প্রশিক্ষণ কর্মসূচি' }
    ],
    modelAnswer:
      '1. Earlier industrial machines largely replaced physical muscle, giving displaced workers time to transition into clerical or service jobs. By contrast, generative AI directly targets cognitive tasks—from drafting legal summaries to coding—so white-collar professionals feel vulnerable simultaneously across multiple sectors.\n2. While algorithms can remix existing patterns impressively, genuine artistic empathy and high-stakes moral judgment still belong to humans. A palliative care doctor or a diplomat navigating unspoken cultural tension draws on lived vulnerability that statistical code cannot feel.\n3. In my view, states cannot leave displaced workers to adapt alone, as rapid unemployment destabilizes whole communities. Partnering with universities and employers to fund subsidized mid-career reskilling vouchers is far more sustainable than passive welfare alone.',
    modelBand: 'Band 8.5'
  },
  {
    id: 'qb_s3_bn_2',
    module: 'Speaking Part 3',
    topic: 'Urbanization',
    subType: 'Part 3 · Policy & Urban Planning',
    frequency: 'High-Frequency',
    title: 'Housing Affordability & City Transport',
    banglaHint: 'শহর পরিকল্পনা নিয়ে Part 3 উত্তরে দীর্ঘমেয়াদী ও স্বল্পমেয়াদী ফলাফলের তুলনা করুন।',
    prompt:
      '1. Why has affordable housing become such an acute crisis in major capital cities?\n2. How does investing in reliable public transit influence where people choose to live?\n3. Should historic low-rise neighbourhoods be preserved if doing so worsens housing shortages?',
    suggestedTimeMinutes: 6,
    examinerTips: [
      'In Q3, acknowledge both heritage value and housing supply pressure to demonstrate balanced critical thinking.'
    ],
    examinerTipsBn: [
      'তৃতীয় প্রশ্নে ঐতিহ্য সংরক্ষণ বনাম আবাসন সংকট—উভয় দিক স্বীকার করে একটি মাঝামাঝি সমাধান (যেমন ট্রানজিট স্টেশনের পাশে বহুতল নির্মাণ) বলুন।',
      '"Housing speculation", "Transit-oriented development", "Commuter belt" শব্দগুলো ব্যবহার করলে Lexical Resource উন্নত হয়।'
    ],
    keyVocabulary: [
      { word: 'Housing speculation', meaning_bn: 'মুনাফার আশায় বাড়তি দামে জমি ও ফ্ল্যাট মজুত করা' },
      { word: 'Transit-oriented development', meaning_bn: 'মেট্রোরেল বা গণপরিবহন ঘিরে পরিকল্পিত আবাসন' },
      { word: 'Architectural heritage', meaning_bn: 'ঐতিহাসিক স্থাপত্য ঐতিহ্য' }
    ],
    modelAnswer:
      '1. Housing prices soar when high-paying industries concentrate inside a single downtown core while restrictive zoning and speculative property investment choke new apartment construction.\n2. Fast, dependable metro networks dramatically widen a city’s liveable commuter belt. When outer suburbs connect to business districts in twenty-five minutes, young families no longer need to overbid for tiny central flats.\n3. Rather than an all-or-nothing choice, cities can protect genuinely rare historical landmarks while permitting tasteful mid-rise apartments near major transit corridors.',
    modelBand: 'Band 8.5'
  },
  {
    id: 'qb_s3_bn_3',
    module: 'Speaking Part 3',
    topic: 'Health',
    subType: 'Part 3 · Society, Stress & Wellness',
    frequency: 'Practice Standard',
    title: 'Preventive Healthcare & Modern Work Stress',
    banglaHint: 'স্বাস্থ্য ও জীবনধারা সংক্রান্ত Part 3 প্রশ্নে ব্যক্তি ও রাষ্ট্রের যৌথ দায়িত্ব স্পষ্টভাবে আলাদা করে দেখান।',
    prompt:
      '1. Why do modern professionals often neglect physical exercise despite knowing its health benefits?\n2. Is preventive health education in schools more effective than taxing unhealthy foods later in life?\n3. How can employers genuinely reduce chronic workplace stress beyond offering superficial perks?',
    suggestedTimeMinutes: 6,
    examinerTips: [
      'Avoid listing 4–5 shallow points; develop 1–2 concrete mechanisms per question with clear cause and effect.'
    ],
    examinerTipsBn: [
      'অনেকগুলো পয়েন্ট তাড়াহুড়ো করে না বলে ১-২টি শক্তিশালী কারণ ও তার প্রভাব পরিষ্কারভাবে বুঝিয়ে দিন।',
      'প্রশ্ন ৩-এ "superficial perks" বলতে কী বোঝানো হয়েছে (যেমন অফিসে ফ্রি কফি দেওয়া বনাম কাজের চাপ কমানো) তা তুলনা করলে দারুণ ইমপ্রেশন তৈরি হয়।'
    ],
    keyVocabulary: [
      { word: 'Sedentary office culture', meaning_bn: 'দীর্ঘক্ষণ বসে কাজ করার অভ্যাস' },
      { word: 'Preventive literacy', meaning_bn: 'রোগ প্রতিরোধমূলক স্বাস্থ্য সচেতনতা' },
      { word: 'Tokenistic wellness perks', meaning_bn: 'মূল সমস্যা না কমিয়ে লোকদেখানো সুবিধা দেওয়া' }
    ],
    modelAnswer:
      '1. Knowledge rarely fails—time scarcity and mental exhaustion do. After ten hours of commuting and screen fatigue inside a sedentary office culture, even motivated adults lack the willpower to cook fresh meals or visit a gym.\n2. Both measures work best in tandem. Childhood nutrition habits last decades, yet modest taxes on ultra-processed sugary drinks immediately nudge food manufacturers to reformulate recipes.\n3. Instead of tokenistic perks like meditation apps, meaningful change requires realistic staffing ratios, protected after-hours disconnect policies, and predictable deadlines.',
    modelBand: 'Band 8.5'
  }
];
