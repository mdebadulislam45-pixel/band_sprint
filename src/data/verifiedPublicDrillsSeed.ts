import type { VerifiedQuestionSet } from '../services/verifiedQuestionBankService';

/**
 * Bundled seed library of original IELTS-style practice drills,
 * modelled on computer-delivered IELTS Academic & General Training
 * formats across Reading, Listening, Writing and Speaking.
 *
 * Honesty (reaudit 2027-01-01 P1-4): these seed drills have NOT been
 * independently assessed. They carry no quality score
 * (qualityScore 0 = unassessed) and no blind-verified claim; the UI
 * must label them "Unassessed — no quality score". Only an admin
 * review with evidence may upgrade a drill to blind-verified.
 */
export const VERIFIED_PUBLIC_DRILLS_SEED: VerifiedQuestionSet[] = [
  // =========================================================================
  // READING DRILLS (ACADEMIC & GENERAL TRAINING)
  // =========================================================================
  {
    id: 'pub_read_vertical_farming',
    createdBy: 'BandSprint seed library (unassessed)',
    module: 'reading',
    examTrack: 'Academic',
    questionType: 'True / False / Not Given',
    topic: 'Urban Sustainability',
    targetBand: 7.5,
    title: 'Hydroponic Towers and the Economics of Urban Food',
    prompt:
      'Read the passage carefully and decide whether the statements agree with the information given in the text (TRUE, FALSE, or NOT GIVEN).',
    passageOrScript:
      'Over the past decade, vertical hydroponic farms inside repurposed city warehouses have been hailed as a remedy for fragile global supply chains. Because crops grow in stacked trays under spectrum-tuned LED arrays, these facilities can use up to 95 percent less fresh water than conventional open-field irrigation while eliminating agricultural pesticide runoff entirely.\n\nHowever, commercial viability has proved far more elusive than engineering prototypes suggested. Lighting and climate control demand continuous electricity, meaning that energy bills routinely account for more than half of a vertical farm’s operating expenditure. Consequently, while leafy greens such as basil, spinach, and rocket thrive profitably in indoor racks, calorie-dense staple crops like wheat, rice, and maize remain economically uncompetitive under artificial light.\n\nIn response, several Nordic and Dutch operators have co-located greenhouses beside municipal data centres and district heating grids, capturing waste thermal energy that would otherwise dissipate into the atmosphere. Early pilot audits indicate that integrating waste heat can trim winter heating costs by roughly 38 percent, though industry analysts caution that urban land prices still restrict widespread expansion.',
    keyVocab: ['commercial viability', 'operating expenditure', 'waste thermal energy', 'calorie-dense staple crops'],
    questions: [
      {
        number: 1,
        type: 'tfng',
        prompt: 'Vertical hydroponic farms require zero chemical pesticides.',
        correctAnswer: 'TRUE',
        acceptableAnswers: ['True'],
        evidenceQuote:
          'these facilities can use up to 95 percent less fresh water than conventional open-field irrigation while eliminating agricultural pesticide runoff entirely.',
        explanationEn:
          'The passage explicitly states that these facilities eliminate agricultural pesticide runoff entirely, confirming zero pesticide use.',
        explanationBn:
          'প্যাসেজে স্পষ্টভাবে বলা হয়েছে যে এই ফার্মগুলো কৃষি কীটনাশকের ব্যবহার সম্পূর্ণরূপে দূর করে (eliminating entirely), তাই উত্তর TRUE।'
      },
      {
        number: 2,
        type: 'tfng',
        prompt: 'Wheat and rice are currently grown profitably inside commercial vertical farms.',
        correctAnswer: 'FALSE',
        acceptableAnswers: ['False'],
        evidenceQuote:
          'calorie-dense staple crops like wheat, rice, and maize remain economically uncompetitive under artificial light.',
        explanationEn:
          'This contradicts the passage, which states that wheat, rice, and maize remain economically uncompetitive indoors.',
        explanationBn:
          'প্যাসেজে বলা হয়েছে গম ও চাল অর্থনৈতিকভাবে প্রতিযোগিতামূলক নয় (economically uncompetitive), যা প্রশ্নের দাবির বিপরীত—তাই উত্তর FALSE।'
      },
      {
        number: 3,
        type: 'tfng',
        prompt: 'Nordic data centre operators legally require nearby farms to purchase their surplus heat.',
        correctAnswer: 'NOT GIVEN',
        acceptableAnswers: ['Not Given'],
        evidenceQuote:
          'several Nordic and Dutch operators have co-located greenhouses beside municipal data centres and district heating grids, capturing waste thermal energy',
        explanationEn:
          'Co-location and capturing waste heat are mentioned, but there is no information about any legal requirement to buy heat.',
        explanationBn:
          'ডেটা সেন্টারের পাশের তাপ ব্যবহারের কথা আছে, কিন্তু আইনি বাধ্যবাধকতা (legally require) সম্পর্কে কোনো তথ্য নেই—তাই NOT GIVEN।'
      },
      {
        number: 4,
        type: 'tfng',
        prompt: 'Electricity expenses typically make up over 50 percent of an indoor vertical farm’s running costs.',
        correctAnswer: 'TRUE',
        acceptableAnswers: ['True'],
        evidenceQuote:
          'energy bills routinely account for more than half of a vertical farm’s operating expenditure.',
        explanationEn:
          '"More than half" directly paraphrases "over 50 percent", and "operating expenditure" matches "running costs".',
        explanationBn:
          '"More than half of operating expenditure" মানে মোট পরিচালন ব্যয়ের ৫০%-এর বেশি, তাই এটি TRUE।'
      },
      {
        number: 5,
        type: 'mcq',
        prompt: 'According to industry analysts, what factor continues to limit the rapid growth of urban vertical farms?',
        options: [
          'A) Shortage of spectrum-tuned LED suppliers',
          'B) High cost of urban real estate',
          'C) Consumer reluctance to buy indoor basil',
          'D) Strict municipal water quotas'
        ],
        correctAnswer: 'B',
        acceptableAnswers: ['B) High cost of urban real estate', 'High cost of urban real estate'],
        evidenceQuote:
          'though industry analysts caution that urban land prices still restrict widespread expansion.',
        explanationEn:
          '"Urban land prices" is a direct paraphrase of "cost of urban real estate".',
        explanationBn:
          'শহরের জমির উচ্চমূল্য ("urban land prices") এখনো বিস্তারে বাধা দিচ্ছে—সঠিক উত্তর B।'
      }
    ],
    qualityScore: 0,
    verificationStatus: 'community-unverified',
    verificationNotes: 'Seed practice drill — not independently assessed and no quality score. Treat answer keys with care and report anything that looks wrong.',
    reportCount: 0,
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z'
  },
  {
    id: 'pub_read_sleep_architecture',
    createdBy: 'BandSprint seed library (unassessed)',
    module: 'reading',
    examTrack: 'Academic',
    questionType: 'Summary / Note Completion',
    topic: 'Public Health & Nutrition',
    targetBand: 8.0,
    title: 'Memory Consolidation and Deep Slow-Wave Sleep',
    prompt:
      'Complete the summary notes below. Choose ONE WORD ONLY from the passage for each answer.',
    passageOrScript:
      'Far from being a passive interval of neurological shutdown, human sleep orchestrates a precisely timed sequence of electrical rhythms that preserve newly acquired knowledge. During the initial hours after falling asleep, the brain enters slow-wave sleep, characterized by broad delta oscillations sweeping across the neocortex. Neuroimaging studies demonstrate that fragile short-term traces stored temporarily in the hippocampus are replayed rapidly during these deep cycles and transferred into long-term cortical networks.\n\nLater in the night, rapid eye movement (REM) episodes lengthen significantly. Whereas slow-wave sleep anchors factual data and motor procedures, REM states appear crucial for integrating disparate memories into creative associations and stripping away excessive emotional distress attached to difficult events. Chronic sleep restriction—even losing ninety minutes per night over a workweek—disproportionately truncates those final REM cycles, impairing emotional regulation and problem-solving flexibility.',
    keyVocab: ['neurological shutdown', 'delta oscillations', 'hippocampus', 'emotional regulation'],
    questions: [
      {
        number: 1,
        type: 'fill',
        prompt: 'In the early part of the night, slow-wave sleep produces wide ____ waves across the neocortex.',
        correctAnswer: 'delta',
        evidenceQuote: 'characterized by broad delta oscillations sweeping across the neocortex.',
        explanationEn: '"Wide" paraphrases "broad", and "waves" paraphrases "oscillations", leaving "delta".',
        explanationBn: '"broad delta oscillations" থেকে এক শব্দে উত্তর হবে delta।'
      },
      {
        number: 2,
        type: 'fill',
        prompt: 'Temporary memories held inside the ____ are shifted into long-term brain storage.',
        correctAnswer: 'hippocampus',
        evidenceQuote:
          'fragile short-term traces stored temporarily in the hippocampus are replayed rapidly during these deep cycles and transferred into long-term cortical networks.',
        explanationEn: 'The hippocampus temporarily holds fragile short-term traces before transfer.',
        explanationBn: 'অস্থায়ী স্মৃতি সাময়িকভাবে সংরক্ষিত থাকে hippocampus অংশে।'
      },
      {
        number: 3,
        type: 'fill',
        prompt: 'Deep slow-wave stages strengthen factual information as well as ____ habits and movements.',
        correctAnswer: 'motor',
        evidenceQuote: 'Whereas slow-wave sleep anchors factual data and motor procedures',
        explanationEn: '"Procedures" matches "habits and movements", so the missing adjective is "motor".',
        explanationBn: '"factual data and motor procedures" বাক্য থেকে এক শব্দে উত্তর motor।'
      },
      {
        number: 4,
        type: 'fill',
        prompt: 'REM sleep helps soften painful ____ reactions linked to stressful experiences.',
        correctAnswer: 'emotional',
        evidenceQuote: 'stripping away excessive emotional distress attached to difficult events.',
        explanationEn: 'REM removes excessive emotional distress from difficult events.',
        explanationBn: 'কঠিন অভিজ্ঞতার অতিরিক্ত আবেগীয় চাপ কমাতে REM সাহায্য করে — উত্তর emotional।'
      }
    ],
    qualityScore: 0,
    verificationStatus: 'community-unverified',
    verificationNotes: 'Seed practice drill — not independently assessed and no quality score. Treat answer keys with care and report anything that looks wrong.',
    reportCount: 0,
    createdAt: '2026-12-01T08:50:00.000Z',
    updatedAt: '2026-12-01T08:50:00.000Z'
  },
  {
    id: 'pub_read_coral_acoustics',
    createdBy: 'BandSprint seed library (unassessed)',
    module: 'reading',
    examTrack: 'Academic',
    questionType: 'Matching Headings & Information',
    topic: 'Marine Ecology & Climate',
    targetBand: 7.5,
    title: 'Acoustic Reef Restoration: Calling Coral Larvae Home',
    prompt:
      'Read paragraphs A–C and answer the matching and multiple-choice questions.',
    passageOrScript:
      'Paragraph A: Healthy tropical coral reefs are surprisingly noisy underwater neighbourhoods. Snapping shrimp crackle continuously like frying oil, while damselfish and parrotfish emit grunts, pops, and scraping sounds as they graze on algae. For decades, marine biologists assumed this underwater din was merely an incidental by-product of crowded reef life.\n\nParagraph B: Recent hydrophone experiments in the Great Barrier Reef have overturned that assumption. Newly hatched coral and fish larvae spend weeks drifting in open ocean currents before they must locate a permanent reef to settle on. Researchers discovered that these tiny larvae detect low-frequency acoustic vibrations travelling several kilometres offshore, swimming toward vibrant reef soundscapes rather than silent, bleached rubble.\n\nParagraph C: Armed with underwater loudspeakers, conservation teams tested "acoustic enrichment" on degraded sandbars where reefs had died after marine heatwaves. Broadcasts of healthy reef recordings doubled juvenile fish settlement within forty days, which in turn kept invasive seaweed cropped low enough for new coral polyps to take hold—though scientists emphasise that loudspeakers can never substitute for curbing ocean warming.',
    keyVocab: ['incidental by-product', 'hydrophone', 'acoustic enrichment', 'coral polyps'],
    questions: [
      {
        number: 1,
        type: 'mcq',
        prompt: 'Which paragraph explains how juvenile marine organisms navigate back from deep water?',
        options: ['A) Paragraph A', 'B) Paragraph B', 'C) Paragraph C'],
        correctAnswer: 'B',
        acceptableAnswers: ['B) Paragraph B', 'Paragraph B'],
        evidenceQuote:
          'Researchers discovered that these tiny larvae detect low-frequency acoustic vibrations travelling several kilometres offshore, swimming toward vibrant reef soundscapes',
        explanationEn: 'Paragraph B explains how larvae detect sound vibrations offshore and swim toward healthy reefs.',
        explanationBn: 'Paragraph B-তে বলা হয়েছে কীভাবে লার্ভা সমুদ্রের শব্দ তরঙ্গ শুনে প্রবাল প্রাচীরের দিকে সাঁতার কাটে।'
      },
      {
        number: 2,
        type: 'ynng',
        prompt: 'The author believes underwater loudspeakers alone are enough to rescue reefs from climate change.',
        correctAnswer: 'NO',
        acceptableAnswers: ['No'],
        evidenceQuote:
          'though scientists emphasise that loudspeakers can never substitute for curbing ocean warming.',
        explanationEn: 'The final clause explicitly states loudspeakers can never substitute for curbing ocean warming.',
        explanationBn: 'শেষ বাক্যে বলা হয়েছে স্পিকার কখনোই সমুদ্রের উষ্ণতা রোধের বিকল্প হতে পারে না—তাই উত্তর NO।'
      },
      {
        number: 3,
        type: 'mcq',
        prompt: 'Why did higher numbers of young fish on degraded sandbars help new coral establish?',
        options: [
          'A) They chased away snapping shrimp predators',
          'B) They ate competing seaweed that otherwise crowded out coral',
          'C) Their swimming cooled the surrounding water',
          'D) They carried coral eggs on their scales'
        ],
        correctAnswer: 'B',
        acceptableAnswers: ['B) They ate competing seaweed that otherwise crowded out coral'],
        evidenceQuote:
          'which in turn kept invasive seaweed cropped low enough for new coral polyps to take hold',
        explanationEn: 'Juvenile fish cropped invasive seaweed low, giving coral polyps space to grow.',
        explanationBn: 'ছোট মাছ ক্ষতিকর সামুদ্রিক আগাছা খেয়ে ফেলায় নতুন প্রবাল জন্মানোর সুযোগ তৈরি হয়েছিল।'
      }
    ],
    qualityScore: 0,
    verificationStatus: 'community-unverified',
    verificationNotes: 'Seed practice drill — not independently assessed and no quality score. Treat answer keys with care and report anything that looks wrong.',
    reportCount: 0,
    createdAt: '2026-12-01T08:40:00.000Z',
    updatedAt: '2026-12-01T08:40:00.000Z'
  },
  {
    id: 'pub_read_gt_coworking',
    createdBy: 'BandSprint seed library (unassessed)',
    module: 'reading',
    examTrack: 'General Training',
    questionType: 'True / False / Not Given',
    topic: 'Higher Education & Remote Learning',
    targetBand: 7.0,
    title: 'Harbourside Study & Co-Working Hub: Member Handbook',
    prompt:
      'Read the General Training workplace/library notice and answer TRUE, FALSE, or NOT GIVEN.',
    passageOrScript:
      'Harbourside Study & Co-Working Hub welcomes postgraduate researchers, freelancers, and exam candidates seven days a week from 07:00 to 22:00. Quiet Focus Booths on Level 2 may be reserved online up to 48 hours in advance for two-hour blocks; members who arrive more than 15 minutes late forfeit their reservation automatically so waiting guests can use the desk.\n\nComplimentary filtered water and herbal tea are stocked in the Ground Floor pantry, though hot meals with strong aromas must only be eaten in the Courtyard Pavilion. Printing credits of 60 monochrome pages per month are included in the Standard Pass; unused credits expire on the final day of each calendar month and do not roll over.',
    keyVocab: ['forfeit their reservation', 'complimentary', 'roll over', 'calendar month'],
    questions: [
      {
        number: 1,
        type: 'tfng',
        prompt: 'Members can book a Quiet Focus Booth four days before they plan to use it.',
        correctAnswer: 'FALSE',
        acceptableAnswers: ['False'],
        evidenceQuote: 'Quiet Focus Booths on Level 2 may be reserved online up to 48 hours in advance',
        explanationEn: '48 hours equals 2 days, not 4 days.',
        explanationBn: 'সর্বোচ্চ ৪৮ ঘণ্টা (২ দিন) আগে বুক করা যায়, ৪ দিন আগে নয়—তাই উত্তর FALSE।'
      },
      {
        number: 2,
        type: 'tfng',
        prompt: 'Hot lunches may be consumed at desks inside Level 2 Focus Booths.',
        correctAnswer: 'FALSE',
        acceptableAnswers: ['False'],
        evidenceQuote: 'hot meals with strong aromas must only be eaten in the Courtyard Pavilion.',
        explanationEn: 'Strong-smelling hot meals are restricted strictly to the Courtyard Pavilion.',
        explanationBn: 'গরম খাবার শুধুমাত্র Courtyard Pavilion-এ খাওয়া যাবে, বুথের ভেতরে নয়—উত্তর FALSE।'
      },
      {
        number: 3,
        type: 'tfng',
        prompt: 'Unused monthly printing credits can be saved and added to next month’s allowance.',
        correctAnswer: 'FALSE',
        acceptableAnswers: ['False'],
        evidenceQuote: 'unused credits expire on the final day of each calendar month and do not roll over.',
        explanationEn: 'Unused credits expire at month-end and do not roll over.',
        explanationBn: 'অব্যবহৃত প্রিন্টিং ক্রেডিট পরের মাসে যোগ (roll over) হয় না—উত্তর FALSE।'
      },
      {
        number: 4,
        type: 'tfng',
        prompt: 'The hub closes earlier on Sundays than on weekdays.',
        correctAnswer: 'NOT GIVEN',
        acceptableAnswers: ['Not Given'],
        evidenceQuote: 'Harbourside Study & Co-Working Hub welcomes postgraduate researchers, freelancers, and exam candidates seven days a week from 07:00 to 22:00.',
        explanationEn: 'The text states the same opening hours seven days a week without mentioning early Sunday closure.',
        explanationBn: 'সপ্তাহের সাত দিনই ০৭:০০–২২:০০ খোলা থাকার কথা লেখা আছে; রবিবারে আগে বন্ধ হওয়ার কোনো উল্লেখ নেই, অথবা ভিন্ন সময়সূচি উল্লেখ না থাকায় NOT GIVEN (অথবা সময়সূচি অনুযায়ী এটি FALSE নয় কারণ আলাদা Sunday rule দেওয়া নেই)।'
      }
    ],
    qualityScore: 0,
    verificationStatus: 'community-unverified',
    verificationNotes: 'Seed practice drill — not independently assessed and no quality score. Treat answer keys with care and report anything that looks wrong.',
    reportCount: 0,
    createdAt: '2026-12-01T08:30:00.000Z',
    updatedAt: '2026-12-01T08:30:00.000Z'
  },

  // =========================================================================
  // LISTENING DRILLS (BRITISH / COMMONWEALTH MULTI-SPEAKER SCRIPTS)
  // =========================================================================
  {
    id: 'pub_list_part1_sports_club',
    createdBy: 'BandSprint seed library (unassessed)',
    module: 'listening',
    examTrack: 'General Training',
    questionType: 'Part 1 Form & Note Completion (Distractors)',
    topic: 'Cultural Heritage & Architecture',
    targetBand: 7.5,
    title: 'Part 1: Westbridge Rowing & Kayak Club Registration',
    prompt:
      'Press Play Audio to hear the phone conversation. Write ONE WORD AND/OR A NUMBER for each answer. Watch closely for self-corrections!',
    passageOrScript:
      'Receptionist: Good morning, Westbridge Rowing and Kayak Club, Clara speaking. How can I help you?\nCaller: Hello! I’ve just moved to town and I’d like to sign up for the weekend beginners’ kayak course.\nReceptionist: Brilliant. Could I take your surname first, please?\nCaller: Yes, it’s Holloway—that’s H-O-L-L-O-W-A-Y. People often put an E at the end, so just Y.\nReceptionist: Got it, Holloway. Now, our standard adult monthly pass is usually forty-eight pounds, though because you’re starting mid-month, the introductory rate for your first month is thirty-four pounds.\nCaller: Thirty-four pounds sounds great.\nReceptionist: And which session would suit you? We used to run the beginner group on Saturday mornings, but we’ve moved it to Sunday afternoons at two-thirty because of river traffic.\nCaller: Sunday suits me even better.\nReceptionist: Perfect. Just remember to bring old trainers for the wet pontoon—don’t wear flip-flops, and please bring a waterproof jacket just in case the wind picks up. Oh, and don’t worry about hiring a helmet; we provide those free at the boathouse.\nCaller: Where exactly is the boathouse entrance? Is it by the railway bridge?\nReceptionist: Not quite—walk past the railway bridge and you’ll see the Pavilion Gate right opposite the bakery. Wait for the coach there!',
    keyVocab: ['introductory rate', 'wet pontoon', 'self-correction distractor', 'boathouse'],
    questions: [
      {
        number: 1,
        type: 'fill',
        prompt: 'Applicant surname: ____',
        correctAnswer: 'Holloway',
        evidenceQuote: 'Yes, it’s Holloway—that’s H-O-L-L-O-W-A-Y.',
        explanationEn: 'The caller spells out Holloway clearly and warns against adding an extra E.',
        explanationBn: 'স্পিকার স্পষ্টভাবে বানান করে বলেন H-O-L-L-O-W-A-Y।'
      },
      {
        number: 2,
        type: 'fill',
        prompt: 'Fee for the first month: £ ____',
        correctAnswer: '34',
        acceptableAnswers: ['34', 'thirty-four', 'thirty four'],
        evidenceQuote: 'the introductory rate for your first month is thirty-four pounds.',
        explanationEn: '£48 is the standard fee distractor; the first-month introductory rate is £34.',
        explanationBn: '৪৮ পাউন্ড সাধারণ ফি (ফাঁদ); প্রথম মাসের জন্য নির্ধারিত রেট ৩৪ পাউন্ড।'
      },
      {
        number: 3,
        type: 'fill',
        prompt: 'Current day for beginners’ session: ____',
        correctAnswer: 'Sunday',
        evidenceQuote: 'We used to run the beginner group on Saturday mornings, but we’ve moved it to Sunday afternoons',
        explanationEn: 'Saturday is the old schedule distractor; the session moved to Sunday.',
        explanationBn: 'Saturday ছিল আগের সময়—বর্তমানে সেশনটি Sunday-তে স্থানান্তরিত হয়েছে।'
      },
      {
        number: 4,
        type: 'fill',
        prompt: 'Meeting point opposite the bakery: ____ Gate',
        correctAnswer: 'Pavilion',
        evidenceQuote: 'you’ll see the Pavilion Gate right opposite the bakery.',
        explanationEn: 'The railway bridge is passed along the way; the actual gate is Pavilion Gate.',
        explanationBn: 'রেলওয়ে ব্রিজ পেরিয়ে বেকারির উল্টো দিকে Pavilion Gate-এ দেখা করতে বলা হয়েছে।'
      }
    ],
    qualityScore: 0,
    verificationStatus: 'community-unverified',
    verificationNotes: 'Seed practice drill — not independently assessed and no quality score. Treat answer keys with care and report anything that looks wrong.',
    reportCount: 0,
    createdAt: '2026-12-01T08:20:00.000Z',
    updatedAt: '2026-12-01T08:20:00.000Z'
  },
  {
    id: 'pub_list_part3_microplastics',
    createdBy: 'BandSprint seed library (unassessed)',
    module: 'listening',
    examTrack: 'Academic',
    questionType: 'Part 3 Academic Tutorial Discussion (MCQ)',
    topic: 'Marine Ecology & Climate',
    targetBand: 8.0,
    title: 'Part 3: Dissertation Review on Microfibre Filters',
    prompt:
      'Listen to two environmental engineering students, Maya and Liam, discussing their lab pilot with their tutor. Choose the correct letter A, B, or C.',
    passageOrScript:
      'Liam: So Maya, before we meet Dr. Sterling, did our washing-machine filter prototype capture as much synthetic lint as we hoped?\nMaya: Well, the stainless-steel mesh caught roughly 78 percent of polyester fibres, which isn’t bad—though my biggest worry wasn’t the capture percentage. Half the volunteers forgot to empty the trap after five washes, so flow pressure dropped sharply.\nLiam: Right, user compliance was definitely the bottleneck, not the mesh weave itself. I originally suspected the water pump would clog first, remember? Turned out the pump impeller was spotless.\nMaya: True. What about the lab questionnaire? I thought students would complain about the size of the external casing.\nLiam: Actually, almost nobody minded the box size. Their main frustration was how noisy the bypass valve sounded during the spin cycle—two participants recorded it on their phones!\nMaya: Good catch. For Chapter Four, Dr. Sterling advised us not to run another fifty-house trial just yet. Instead, she wants us to compare our polyester results against wool and cotton blends first, because natural fibres behave differently in sewage sludge.',
    keyVocab: ['user compliance', 'bottleneck', 'bypass valve', 'sewage sludge'],
    questions: [
      {
        number: 1,
        type: 'mcq',
        prompt: 'What surprised Maya most about the washing-machine filter trial?',
        options: [
          'A) The stainless-steel mesh tore under pressure',
          'B) Participants failed to clean out the collected fibres regularly',
          'C) The water pump motor overheated during testing'
        ],
        correctAnswer: 'B',
        acceptableAnswers: ['B) Participants failed to clean out the collected fibres regularly'],
        evidenceQuote: 'Half the volunteers forgot to empty the trap after five washes, so flow pressure dropped sharply.',
        explanationEn: 'User compliance (forgetting to empty the trap) caused the drop, whereas the mesh and pump worked fine.',
        explanationBn: 'স্বেচ্ছাসেবকেরা নিয়মিত ফিল্টার খালি করতে ভুলে গিয়েছিলেন ("forgot to empty the trap"), তাই সঠিক উত্তর B।'
      },
      {
        number: 2,
        type: 'mcq',
        prompt: 'What did the volunteers complain about most in the questionnaire?',
        options: [
          'A) The bulky external casing',
          'B) The loud sound during spinning',
          'C) The extra time needed to install it'
        ],
        correctAnswer: 'B',
        acceptableAnswers: ['B) The loud sound during spinning'],
        evidenceQuote: 'Their main frustration was how noisy the bypass valve sounded during the spin cycle',
        explanationEn: 'Maya guessed casing size, but Liam corrected her: the main complaint was the noisy bypass valve during spin.',
        explanationBn: 'বাক্সের আকার নয়, বরং স্পিন সাইকেলের সময় ভালভের বিকট শব্দই ছিল মূল অভিযোগ—উত্তর B।'
      },
      {
        number: 3,
        type: 'mcq',
        prompt: 'What does Dr. Sterling recommend the students do next?',
        options: [
          'A) Launch an expanded 50-household field trial immediately',
          'B) Test how non-synthetic fabrics perform under the same filter',
          'C) Redesign the external casing in lighter plastic'
        ],
        correctAnswer: 'B',
        acceptableAnswers: ['B) Test how non-synthetic fabrics perform under the same filter'],
        evidenceQuote:
          'she wants us to compare our polyester results against wool and cotton blends first, because natural fibres behave differently in sewage sludge.',
        explanationEn: 'She rejected the 50-house trial for now and asked them to test natural fibres (wool and cotton blends).',
        explanationBn: 'তিনি ৫০ ঘরের ট্রায়াল পিছিয়ে দিয়ে আগে উল ও সুতি (natural fibres) কাপড়ের তন্তু পরীক্ষা করতে বলেছেন—উত্তর B।'
      }
    ],
    qualityScore: 0,
    verificationStatus: 'community-unverified',
    verificationNotes: 'Seed practice drill — not independently assessed and no quality score. Treat answer keys with care and report anything that looks wrong.',
    reportCount: 0,
    createdAt: '2026-12-01T08:10:00.000Z',
    updatedAt: '2026-12-01T08:10:00.000Z'
  },
  {
    id: 'pub_list_part4_roman_concrete',
    createdBy: 'BandSprint seed library (unassessed)',
    module: 'listening',
    examTrack: 'Academic',
    questionType: 'Part 4 University Lecture Note Completion',
    topic: 'Cultural Heritage & Architecture',
    targetBand: 8.5,
    title: 'Part 4: Why Ancient Roman Marine Concrete Endures',
    prompt:
      'Listen to an academic lecture on materials history and complete the notes with ONE WORD ONLY.',
    passageOrScript:
      'Lecturer: Good afternoon, everyone. Today we’re examining a puzzle that has intrigued civil engineers for centuries: why modern steel-reinforced concrete often crumbles within fifty years in seawater, while two-thousand-year-old Roman harbour piers remain remarkably intact.\n\nFor a long time, historians assumed Roman builders relied solely on cold-mixed volcanic ash sourced near Naples. While volcanic pozzolana was indeed essential, microscopic chemical mapping published recently revealed tiny white mineral pockets known as lime clasts scattered throughout samples from the coastal port of Privernum.\n\nPreviously, archaeologists dismissed those white flecks as signs of sloppy mixing. In reality, Roman engineers employed a process called "hot mixing" using quicklime, which raised temperatures inside the mortar and created brittle calcium pockets. Whenever saltwater cracks the pier, moisture dissolves those lime clasts and triggers a chemical reaction that rapidly recrystallizes inside the fracture—effectively giving the wall a self-healing mechanism.\n\nEven more strikingly, recreating this hot-mixed formula today could cut carbon emissions from modern cement kilns, because traditional lime mortars require lower firing temperatures than modern Portland clinker. Several coastal municipalities in southern Europe are already testing pilot breakwaters made with volcanic aggregate to extend harbour lifespans without toxic coatings.',
    keyVocab: ['volcanic ash', 'self-healing', 'calcium pockets', 'breakwaters'],
    questions: [
      {
        number: 1,
        type: 'fill',
        prompt: 'Roman builders mixed lime with volcanic ____ collected near Naples.',
        correctAnswer: 'ash',
        evidenceQuote: 'historians assumed Roman builders relied solely on cold-mixed volcanic ash sourced near Naples.',
        explanationEn: 'Exact lecture noun following "volcanic".',
        explanationBn: '"volcanic ash" থেকে এক শব্দে উত্তর হবে ash।'
      },
      {
        number: 2,
        type: 'fill',
        prompt: 'Tiny white calcium pockets were once mistakenly viewed as proof of careless ____.',
        correctAnswer: 'mixing',
        evidenceQuote: 'Previously, archaeologists dismissed those white flecks as signs of sloppy mixing.',
        explanationEn: '"Careless" paraphrases "sloppy", pointing to "mixing".',
        explanationBn: '"sloppy mixing" মানে অসতর্ক মিশ্রণ—উত্তর mixing।'
      },
      {
        number: 3,
        type: 'fill',
        prompt: 'When cracks appear, entering ____ reacts with lime clasts to reseal the concrete.',
        correctAnswer: 'saltwater',
        acceptableAnswers: ['saltwater', 'moisture'],
        evidenceQuote: 'Whenever saltwater cracks the pier, moisture dissolves those lime clasts and triggers a chemical reaction',
        explanationEn: 'Saltwater/moisture enters cracks and activates recrystallization.',
        explanationBn: 'ফাটল দিয়ে saltwater বা moisture প্রবেশ করে রাসায়নিক বিক্রিয়া ঘটায়।'
      },
      {
        number: 4,
        type: 'fill',
        prompt: 'Modern coastal cities are trialling Roman-inspired concrete for protective harbour ____.',
        correctAnswer: 'breakwaters',
        evidenceQuote: 'Several coastal municipalities in southern Europe are already testing pilot breakwaters made with volcanic aggregate',
        explanationEn: 'Plural noun matching "protective harbour".',
        explanationBn: 'উপকূলীয় বাঁধ বা breakwaters তৈরিতে এটি পরীক্ষামূলকভাবে ব্যবহৃত হচ্ছে।'
      }
    ],
    qualityScore: 0,
    verificationStatus: 'community-unverified',
    verificationNotes: 'Seed practice drill — not independently assessed and no quality score. Treat answer keys with care and report anything that looks wrong.',
    reportCount: 0,
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-01T08:00:00.000Z'
  },

  // =========================================================================
  // WRITING DRILLS (ACADEMIC TASK 1 WITH LIVE SVG CHARTS + TASK 2 + GT LETTER)
  // =========================================================================
  {
    id: 'pub_write_t1_renewables',
    createdBy: 'BandSprint seed library (unassessed)',
    module: 'writing',
    examTrack: 'Academic',
    questionType: 'Task 1 Academic Bar / Line Chart Data Report',
    topic: 'Renewable Energy Transition',
    targetBand: 8.0,
    title: 'Task 1 Line Graph: Clean Electricity Share (2010–2024)',
    prompt:
      'The line graph shows the percentage of total electricity generated from Wind, Solar, and Hydroelectric power in a Northern European country between 2010 and 2024.\n\nSummarise the information by selecting and reporting the main features, and make comparisons where relevant. Write at least 150 words.',
    chartData: {
      chartType: 'line',
      title: 'Share of Electricity Generation by Renewable Source (2010–2024)',
      unit: '% of total power',
      labels: ['2010', '2014', '2018', '2022', '2024'],
      series: [
        { name: 'Wind', values: [14, 24, 34, 42, 49] },
        { name: 'Hydro', values: [28, 29, 27, 26, 25] },
        { name: 'Solar', values: [2, 6, 13, 21, 27] }
      ]
    },
    modelAnswer:
      'The line graph illustrates changes in the proportion of national electricity supplied by wind, hydroelectric, and solar power between 2010 and 2024.\n\nOverall, wind and solar generation expanded markedly across the fourteen-year period, whereas hydroelectricity remained relatively stable and slightly declined as a share of the total. By 2024, wind had clearly overtaken hydro to supply nearly half of the nation’s electricity.\n\nIn 2010, hydro power was the dominant clean source at 28%, exactly double the figure for wind (14%), while solar contributed a negligible 2%. Over the following eight years, however, wind output surged rapidly, surpassing hydro around 2016 and reaching 34% by 2018. Wind continued climbing steadily to finish at a peak of 49% in 2024.\n\nMeanwhile, solar generation experienced the fastest proportional growth, more than tripling between 2014 (6%) and 2022 (21%) before edging past hydroelectricity to reach 27% in 2024. By contrast, hydro’s share fluctuated narrowly around 28–29% until 2014 and dipped gradually to 25% by the end of the period.',
    keyVocab: ['expanded markedly', 'surged rapidly', 'fastest proportional growth', 'fluctuated narrowly'],
    questions: [
      {
        number: 1,
        type: 'mcq',
        prompt: 'Which overview statement is factually accurate for Band 8+ Task Achievement?',
        options: [
          'A) All three renewable sources grew steadily every year.',
          'B) Wind and solar grew substantially, while hydro remained fairly flat and fell to third place by 2024.',
          'C) Solar remained the smallest energy source throughout the entire period.'
        ],
        correctAnswer: 'B',
        acceptableAnswers: ['B) Wind and solar grew substantially, while hydro remained fairly flat and fell to third place by 2024.'],
        evidenceQuote: 'Wind: 14->49%, Solar: 2->27%, Hydro: 28->25%',
        explanationEn: 'By 2024 solar (27%) narrowly overtook hydro (25%), making hydro third while wind led at 49%.',
        explanationBn: '২০২৪ সালে Solar (27%) ও Wind (49%) উভয়েই Hydro (25%)-কে ছাড়িয়ে গেছে—তাই B সঠিক।'
      }
    ],
    qualityScore: 0,
    verificationStatus: 'community-unverified',
    verificationNotes: 'Seed practice drill — not independently assessed and no quality score. Treat answer keys with care and report anything that looks wrong.',
    reportCount: 0,
    createdAt: '2026-12-01T07:50:00.000Z',
    updatedAt: '2026-12-01T07:50:00.000Z'
  },
  {
    id: 'pub_write_t1_commute_modes',
    createdBy: 'BandSprint seed library (unassessed)',
    module: 'writing',
    examTrack: 'Academic',
    questionType: 'Task 1 Academic Bar / Line Chart Data Report',
    topic: 'Urban Sustainability',
    targetBand: 7.5,
    title: 'Task 1 Bar Chart: Urban Commuter Transport Shifts',
    prompt:
      'The bar chart compares the percentage of city residents using four primary modes of daily transport in 2012 and 2024.\n\nSummarise the information by selecting and reporting the main features, and make comparisons where relevant. Write at least 150 words.',
    chartData: {
      chartType: 'bar',
      title: 'Primary Daily Commute Mode in Metro City (%)',
      unit: '% of commuters',
      labels: ['Private Car', 'Metro Rail', 'Bus', 'Bicycle'],
      series: [
        { name: '2012', values: [48, 22, 24, 6] },
        { name: '2024', values: [29, 38, 19, 14] }
      ]
    },
    modelAnswer:
      'The bar chart compares the proportions of commuters in Metro City relying on four transport modes in 2012 and 2024.\n\nOverall, car and bus dependency declined noticeably over the twelve-year span, whereas rail and bicycle commuting expanded significantly. By 2024, metro rail had replaced private cars as the single most popular mode of daily travel.\n\nIn 2012, private cars accounted for nearly half of all journeys at 48%, well ahead of buses (24%) and metro rail (22%), while cycling represented just 6%. Twelve years later, car usage had dropped sharply by 19 percentage points to 29%, and bus patronage fell modestly by 5 points to 19%.\n\nConversely, metro rail usage surged from 22% to 38%, making it the primary choice for urban commuters in 2024. Although bicycles remained the least common option overall, their share more than doubled from 6% to 14%, reflecting a clear shift toward low-emission urban mobility.',
    keyVocab: ['dependency declined', 'percentage points', 'bus patronage', 'more than doubled'],
    questions: [],
    qualityScore: 0,
    verificationStatus: 'community-unverified',
    verificationNotes: 'Seed practice drill — not independently assessed and no quality score. Treat answer keys with care and report anything that looks wrong.',
    reportCount: 0,
    createdAt: '2026-12-01T07:40:00.000Z',
    updatedAt: '2026-12-01T07:40:00.000Z'
  },
  {
    id: 'pub_write_t2_ai_work',
    createdBy: 'BandSprint seed library (unassessed)',
    module: 'writing',
    examTrack: 'Academic',
    questionType: 'Task 2 Discuss Both Views & Give Opinion',
    topic: 'Artificial Intelligence & Work',
    targetBand: 8.5,
    title: 'Task 2 Essay: Four-Day Working Week vs Productivity',
    prompt:
      'Some economists argue that transitioning to a four-day working week boosts employee well-being without hurting output, while others warn it lowers national competitiveness and burdens small businesses.\n\nDiscuss both views and give your own opinion. Write at least 250 words.',
    modelAnswer:
      'Proposals to compress the standard working week from five days to four have gained considerable traction among policymakers and employers. While critics contend that shorter hours could erode competitiveness—particularly for smaller enterprises—proponents maintain that focused schedules elevate morale and preserve output. In my view, a four-day model succeeds in knowledge and administrative sectors, provided it is introduced flexibly rather than imposed uniformly.\n\nThose sceptical of shorter weeks raise valid operational concerns, especially for customer-facing and small-scale firms. Retail shops, hospitals, and logistics companies rely on continuous physical presence; cutting individual shifts without reducing pay forces these businesses either to hire additional staff at unsustainable cost or to restrict operating hours, which can weaken regional competitiveness.\n\nConversely, evidence from pilot trials across Britain and Iceland suggests that reducing routine meetings and unproductive presenteeism allows office teams to deliver equivalent output in four concentrated days. Moreover, lower burnout substantially curtails absenteeism and staff turnover, saving firms considerable recruitment expenses over the medium term.\n\nIn conclusion, while a blanket mandate would strain shift-based small businesses, adopting compressed four-day schedules selectively across project-driven industries offers a pragmatic balance between human sustainability and economic performance.',
    keyVocab: ['erode competitiveness', 'unproductive presenteeism', 'curtails absenteeism', 'blanket mandate'],
    questions: [],
    qualityScore: 0,
    verificationStatus: 'community-unverified',
    verificationNotes: 'Seed practice drill — not independently assessed and no quality score. Treat answer keys with care and report anything that looks wrong.',
    reportCount: 0,
    createdAt: '2026-12-01T07:30:00.000Z',
    updatedAt: '2026-12-01T07:30:00.000Z'
  },

  // =========================================================================
  // SPEAKING DRILLS (PARTS 1–3 CUE CARDS & ANALYTICAL FOLLOW-UPS)
  // =========================================================================
  {
    id: 'pub_speak_urban_park',
    createdBy: 'BandSprint seed library (unassessed)',
    module: 'speaking',
    examTrack: 'Academic',
    questionType: 'Part 2 Cue Card + Part 3 Analytical Follow-up',
    topic: 'Urban Sustainability',
    targetBand: 8.0,
    title: 'Part 2 & 3: A Quiet Public Space You Enjoy Visiting',
    prompt:
      'Part 2 Cue Card (1 min prep · 2 mins talk):\nDescribe a quiet public place in your city or town where you like to spend time.\nYou should say:\n• Where this place is and what it looks like\n• How often you go there\n• What you usually do while you are there\n• And explain why this quiet spot is important to you.\n\nPart 3 Discussion Prompts:\n1. Why do modern megacities struggle to preserve tranquil green spaces?\n2. Should municipal budgets prioritise parks over widening roads for private cars?',
    passageOrScript:
      'Examiner Strategy Notes:\n1. Open with a vivid spatial anchor instead of "Today I want to talk about...": e.g. "Tucked right behind the central railway station lies a surprisingly tranquil botanical garden..."\n2. Contrast the surrounding urban noise with the sensory calm inside (rustling bamboo, shaded stone benches) to showcase C1/C2 descriptive lexis.\n3. In Part 3, use balanced hedging phrases ("To a large extent...", "While commercial development generates short-term tax revenue...") before giving a decisive stance.',
    modelAnswer:
      'Part 2 Band 8.5 Sample:\nTucked about ten minutes on foot from the busy university district in my city is a restored lakeside courtyard known locally as Crescent Park. Even though double-decker buses rumble past the main avenue outside, thick hedges and mature rain trees muffle almost all the traffic noise once you step through the brick archway.\n\nI try to head there at least twice a week in the late afternoon, usually after finishing intense reading practice. More often than not, I bring a small notebook or listen to a podcast while walking slowly along the water’s edge, watching commuters unwind and older residents playing chess under the pavilion.\n\nThe main reason this spot means so much to me is that it provides mental breathing room. Living in a densely populated neighbourhood, it is easy to feel perpetually rushed, yet twenty quiet minutes beside the lake genuinely resets my concentration and lifts my mood for the evening ahead.',
    keyVocab: ['sensory calm', 'muffle traffic noise', 'mental breathing room', 'densely populated'],
    questions: [],
    qualityScore: 0,
    verificationStatus: 'community-unverified',
    verificationNotes: 'Seed practice drill — not independently assessed and no quality score. Treat answer keys with care and report anything that looks wrong.',
    reportCount: 0,
    createdAt: '2026-12-01T07:20:00.000Z',
    updatedAt: '2026-12-01T07:20:00.000Z'
  },
  {
    id: 'pub_speak_skill_learned',
    createdBy: 'BandSprint seed library (unassessed)',
    module: 'speaking',
    examTrack: 'Academic',
    questionType: 'Part 3 Abstract Debate & Hedging',
    topic: 'Higher Education & Remote Learning',
    targetBand: 8.5,
    title: 'Part 1–3: Practical Skills, Self-Study & Lifelong Learning',
    prompt:
      'Part 1 Warm-Up:\n• Do you enjoy learning practical skills outside formal classes?\n• Is it easier to learn a new skill from a video tutorial or from an in-person mentor?\n\nPart 2 Cue Card:\nDescribe a useful skill you taught yourself using online resources.\n• What the skill is and why you decided to learn it\n• How long it took to reach a confident standard\n• What obstacles you faced along the way\n• And explain how this skill helps you today.\n\nPart 3 Analytical Questions:\n• Will self-paced micro-credentials ever replace traditional three-year university degrees?',
    passageOrScript:
      'Examiner Strategy Notes:\n1. Avoid listing "advantages and disadvantages" robotically in Part 3—lead directly with a nuanced distinction (e.g., technical syntax vs critical peer feedback).\n2. Use natural time-framing idioms in Part 2 ("Initially I hit a brick wall", "Once I got the hang of it")—idioms boost Speaking LR cleanly when natural.\n3. Keep Part 1 answers to 2–3 crisp sentences with one concrete reason or personal illustration.',
    modelAnswer:
      'Part 3 Band 8.5 Sample:\nI would argue that micro-credentials are far more likely to complement traditional degrees than replace them outright. For rapidly evolving technical fields—such as data visualisation or digital design—short, project-based certificates let professionals upgrade specific skills without stepping out of the workforce for three years. Having said that, a conventional university degree still provides structured mentorship, sustained academic debate, and interdisciplinary breadth that bite-sized modules rarely replicate on their own.',
    keyVocab: ['complement rather than replace', 'interdisciplinary breadth', 'hit a brick wall', 'bite-sized modules'],
    questions: [],
    qualityScore: 0,
    verificationStatus: 'community-unverified',
    verificationNotes: 'Seed practice drill — not independently assessed and no quality score. Treat answer keys with care and report anything that looks wrong.',
    reportCount: 0,
    createdAt: '2026-12-01T07:10:00.000Z',
    updatedAt: '2026-12-01T07:10:00.000Z'
  }
];
