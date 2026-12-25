import type { ByobModule } from '../utils/cambridgeScoreBands';

export type PaperSkill = 'listening' | 'reading';
export type PaperEdition = 'Academic' | 'General Training';

export interface PracticePaperQuestion {
  id: string;
  qNum: number;
  section: number;
  type: 'mcq' | 'tfng' | 'completion';
  prompt: string;
  options?: string[];
  answer: string;
  acceptVariants?: string[];
  explanationEn: string;
  explanationBn: string;
}

export interface PracticePaperSection {
  sectionNumber: number;
  title: string;
  subtitle: string;
  accent?: 'en-GB' | 'en-AU' | 'en-CA';
  contentText: string;
  questions: PracticePaperQuestion[];
  /** Every source scenario/passage stitched into this section, in order. */
  sourceTitles: string[];
  /**
   * True when this section stitches questions from more than one unrelated
   * source to reach its question target. Such a section is a set of mixed
   * drills, NOT one coherent recording/passage, and is labelled that way.
   */
  isMixedDrill: boolean;
}

export interface PracticePaperItem {
  id: string;
  volume: number; // 10 - 21
  edition: PaperEdition;
  testNumber: 1 | 2 | 3 | 4;
  skill: PaperSkill;
  title: string;
  difficultyBand: string;
  recommendedMinutes: number;
  bandModule: ByobModule;
  sections: PracticePaperSection[];
  totalQuestions: number;
  /**
   * 'coherent' = every section comes from a single source scenario/passage.
   * 'mixed_drills' = at least one section stitches unrelated sources to reach
   * its question target; the set must not be presented as one coherent paper.
   */
  composition: 'coherent' | 'mixed_drills';
  compositionNotice: string;
}

export const PRACTICE_10_21_NOTICE =
  'BandSprint Practice Library (Academic & General Training). Original IELTS-style practice sets written for BandSprint — not Cambridge IELTS volumes, not affiliated with or reproduced from official IELTS test partners. Sets reuse a shared question bank, so the number of distinct questions is shown and a set never repeats a question to reach a headline total. Full-length sets are mixed drills: each part stitches several short unrelated recordings/passages together to reach its question target, so they are not one coherent paper and are labelled as mixed drills.';

export const PRACTICE_VOLUME_LIST: number[] = Array.from({ length: 12 }, (_, i) => 21 - i); // 21..10

interface ScenarioBankEntry {
  listeningTitle: string;
  listeningAccent: 'en-GB' | 'en-AU' | 'en-CA';
  listeningScript: string;
  listeningQs: Array<{
    type: 'mcq' | 'completion';
    prompt: string;
    options?: string[];
    answer: string;
    acceptVariants?: string[];
    en: string;
    bn: string;
  }>;
  readingTitle: string;
  readingPassage: string;
  readingQs: Array<{
    type: 'tfng' | 'completion' | 'mcq';
    prompt: string;
    options?: string[];
    answer: string;
    acceptVariants?: string[];
    en: string;
    bn: string;
  }>;
}

const SCENARIO_BANK: ScenarioBankEntry[] = [
  // 1 — British dialogue (Leisure) + Timber Architecture
  {
    listeningTitle: 'Harbour Leisure Centre Membership',
    listeningAccent: 'en-GB',
    listeningScript:
      'Receptionist: Good afternoon, Harbour Leisure Centre. How can I help you today?\nStudent: Hi, I wanted to ask about monthly student membership. Is it forty-eight pounds?\nReceptionist: Normally yes, £48 a month, though if you join before Friday it drops to £36.\nStudent: That sounds great—does that cover the sauna as well?\nReceptionist: Pool and gym are included, while sauna access requires an extra £5 pass. For registration, bring photo ID and go to Desk C opposite the café.\nStudent: And what time does the morning swim open?\nReceptionist: At 6:30 am on weekdays, though Saturdays open later at 8:00 am.',
    listeningQs: [
      {
        type: 'mcq',
        prompt: 'Discounted monthly student membership fee (joining before Friday)',
        options: ['£36', '£48', '£53'],
        answer: '£36',
        en: '£48 is the standard fee; joining before Friday lowers it to £36.',
        bn: '£48 হলো সাধারণ ফি; শুক্রবারের আগে যোগ দিলে ডিসকাউন্টেড ফি £36।'
      },
      {
        type: 'completion',
        prompt: 'Additional pass needed for sauna access: £________',
        answer: '5',
        acceptVariants: ['£5', 'five'],
        en: 'Sauna access costs an extra £5 pass.',
        bn: 'সাউনা ব্যবহারের জন্য অতিরিক্ত £5 পাস লাগবে।'
      },
      {
        type: 'completion',
        prompt: 'Registration desk located opposite the café: Desk ________',
        answer: 'C',
        acceptVariants: ['c', 'desk c'],
        en: 'Applicants must report to Desk C.',
        bn: 'ক্যাফের বিপরীতের Desk C-তে যেতে বলা হয়েছে।'
      },
      {
        type: 'mcq',
        prompt: 'Saturday pool opening time',
        options: ['6:30 am', '7:30 am', '8:00 am'],
        answer: '8:00 am',
        en: '6:30 am is weekdays; Saturdays open later at 8:00 am.',
        bn: 'সপ্তাহের দিনে ৬:৩০; শনিবারে ৮:০০ টায় খোলে।'
      }
    ],
    readingTitle: 'Urban Timber Skyscrapers',
    readingPassage:
      'Cross-laminated timber (CLT) allows architects to construct multi-storey office blocks using engineered wood rather than poured concrete. Because timber stores absorbed carbon throughout its lifespan, lifecycle emissions drop sharply compared with steel frames. Skeptics once questioned fire safety, yet independent furnace trials confirmed that thick timber chars predictably on its outer surface, protecting the structural core for over ninety minutes. Municipal building codes in several Nordic cities have consequently raised height limits for certified timber developments.',
    readingQs: [
      {
        type: 'tfng',
        prompt: 'Cross-laminated timber releases more carbon during its lifespan than steel.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'The passage states timber stores carbon and lifecycle emissions drop sharply compared with steel.',
        bn: 'প্যাসেজে বলা আছে কাঠ কার্বন সংরক্ষণ করে এবং ইস্পাতের তুলনায় নির্গমন অনেক কমায়।'
      },
      {
        type: 'completion',
        prompt: 'ONE WORD: Outer charring protects the structural ________ during furnace tests.',
        answer: 'core',
        en: '“protecting the structural core for over ninety minutes.”',
        bn: 'সঠিক এক শব্দ হলো core।'
      },
      {
        type: 'tfng',
        prompt: 'Insurance companies now offer discounted fire policies for all timber towers.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'NOT GIVEN',
        en: 'Insurance pricing is never mentioned in the passage.',
        bn: 'বীমা বা insurance সম্পর্কে অনুচ্ছেদে কিছুই বলা হয়নি।'
      },
      {
        type: 'mcq',
        prompt: 'What prompted Nordic cities to revise building codes?',
        options: [
          'A. Falling concrete supplies',
          'B. Verified structural fire performance of thick timber',
          'C. Public protests against steel factories'
        ],
        answer: 'B. Verified structural fire performance of thick timber',
        en: 'Independent furnace trials led cities to raise height limits for certified timber buildings.',
        bn: 'অগ্নি-নিরাপত্তা পরীক্ষার সফল ফলাফলের কারণে উচ্চতার সীমা বাড়ানো হয়েছে।'
      }
    ]
  },
  // 2 — Australian dialogue (Museum) + Soil Sensors
  {
    listeningTitle: 'Regional Museum Volunteer Orientation',
    listeningAccent: 'en-AU',
    listeningScript:
      'Coordinator: Welcome to the Maritime Museum team, everyone. Morning shifts start at 9:15—wait, sorry, we moved the doors earlier this month, so please arrive by 8:50 at the West Gate.\nVolunteer: Should we sign in at the front reception?\nCoordinator: Go straight to Room 14 to collect your green lanyard. Also, lunch vouchers are valid at the harbour kiosk up to $12.\nVolunteer: Where can we park if we drive in?\nCoordinator: Please avoid parking in the staff bay since that is reserved for delivery vans; visitor spaces sit behind the old warehouse.',
    listeningQs: [
      {
        type: 'mcq',
        prompt: 'Updated arrival time for morning volunteers',
        options: ['8:50', '9:15', '9:30'],
        answer: '8:50',
        en: 'Self-correction trap: “9:15—wait, sorry... arrive by 8:50.”',
        bn: '9:15 বলে সংশোধন করে 8:50 আসতে বলা হয়েছে।'
      },
      {
        type: 'completion',
        prompt: 'Room number to collect the green lanyard: Room ________',
        answer: '14',
        acceptVariants: ['fourteen'],
        en: 'Collect a green lanyard from Room 14.',
        bn: 'Room 14 থেকে সবুজ ল্যানইয়ার্ড সংগ্রহ করতে হবে।'
      },
      {
        type: 'completion',
        prompt: 'Maximum value of the harbour kiosk lunch voucher: $________',
        answer: '12',
        acceptVariants: ['$12', 'twelve'],
        en: 'Vouchers cover up to $12.',
        bn: 'দুপুরের খাবারের ভাউচারের সর্বোচ্চ মান $12।'
      },
      {
        type: 'mcq',
        prompt: 'Where should volunteers park their cars?',
        options: [
          'A. In the staff bay',
          'B. Outside the West Gate',
          'C. Behind the old warehouse'
        ],
        answer: 'C. Behind the old warehouse',
        en: 'Staff bay is reserved for delivery vans; visitors park behind the old warehouse.',
        bn: 'পুরোনো গুদামের পেছনে পার্ক করতে বলা হয়েছে।'
      }
    ],
    readingTitle: 'Autonomous Soil Sensors in Farming',
    readingPassage:
      'Precision irrigation networks rely on palm-sized probes buried near crop roots to track moisture and nitrate balance in real time. Rather than flooding fields on a fixed calendar, growers trigger drip valves only when readings fall below calibrated thresholds. Trial vineyards in Adelaide cut freshwater extraction by twenty-eight percent while sustaining grape sugar levels. Early adopters note, however, that wireless relays occasionally lose signal during dense summer foliage.',
    readingQs: [
      {
        type: 'tfng',
        prompt: 'Growers using soil probes always water fields on a fixed weekly schedule.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'They trigger valves only when readings fall below thresholds, not on a fixed calendar.',
        bn: 'নির্দিষ্ট সময়সূচীর বদলে রিডিং কমে গেলেই কেবল সেচ দেওয়া হয়।'
      },
      {
        type: 'completion',
        prompt: 'Trial vineyards lowered freshwater extraction by ________ percent.',
        answer: 'twenty-eight',
        acceptVariants: ['28', '28%'],
        en: '“cut freshwater extraction by twenty-eight percent.”',
        bn: 'পানি ব্যবহার ২৮ শতাংশ (twenty-eight) কমেছিল।'
      },
      {
        type: 'tfng',
        prompt: 'Dense summer leaves can sometimes interrupt wireless relay signals.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'TRUE',
        en: 'The final sentence explicitly states relays occasionally lose signal during dense summer foliage.',
        bn: 'ঘন গ্রীষ্মকালীন পাতার কারণে সিগন্যাল বিচ্ছিন্ন হতে পারে।'
      },
      {
        type: 'mcq',
        prompt: 'What key metric did Adelaide vineyards maintain despite using less water?',
        options: ['A. Soil temperature', 'B. Grape sugar levels', 'C. Worker headcount'],
        answer: 'B. Grape sugar levels',
        en: '“while sustaining grape sugar levels.”',
        bn: 'আঙুরের চিনির মাত্রা (grape sugar levels) অক্ষুণ্ণ ছিল।'
      }
    ]
  },
  // 3 — Canadian dialogue (Conference) + Wetlands
  {
    listeningTitle: 'Graduate Research Conference Check-In',
    listeningAccent: 'en-CA',
    listeningScript:
      'Host: Hello, welcome to the Northern Climate Symposium. Are you presenting a keynote or a poster today?\nPresenter: Both, actually! Should I send my keynote slides in PowerPoint format?\nHost: Keynote slides must be uploaded as a PDF file before 10:15 am—not PowerPoint, as our projection rig rejects animated transitions. Your poster board is number G4 in the Atrium.\nPresenter: Has the afternoon panel room changed?\nHost: Yes, it moved from Hall B to the Maple Room on floor three. Oh, and coffee vouchers are stamped with the code NORTH.',
    listeningQs: [
      {
        type: 'completion',
        prompt: 'Required slide file format: ________',
        answer: 'PDF',
        acceptVariants: ['pdf'],
        en: 'PowerPoint is rejected; upload a PDF file.',
        bn: 'PowerPoint নয়, PDF ফরম্যাটে আপলোড করতে হবে।'
      },
      {
        type: 'completion',
        prompt: 'Assigned poster board code: ________',
        answer: 'G4',
        acceptVariants: ['g4'],
        en: 'Poster board G4 in the Atrium.',
        bn: 'পোস্টার বোর্ড নম্বর G4।'
      },
      {
        type: 'mcq',
        prompt: 'Where will the afternoon panel take place?',
        options: ['Hall B', 'Atrium', 'Maple Room'],
        answer: 'Maple Room',
        en: 'Moved from Hall B to the Maple Room.',
        bn: 'Hall B থেকে সরিয়ে Maple Room-এ নেওয়া হয়েছে।'
      },
      {
        type: 'completion',
        prompt: 'Code printed on the coffee vouchers: ________',
        answer: 'NORTH',
        acceptVariants: ['north'],
        en: 'Code word is NORTH.',
        bn: 'ভাউচারের কোড হলো NORTH।'
      }
    ],
    readingTitle: 'Restoring Urban Wetlands',
    readingPassage:
      'City planners previously drained lowland marshes to widen roads and parking lots, unintentionally accelerating flash flooding during storms. Contemporary drainage projects reverse this trend by sculpting terraced reed beds beside rivers. These planted sponges slow peak runoff while filtering microplastics and road salt before water enters coastal estuaries. Equally valuable, residents gain shaded boardwalks linked to commuter cycle paths.',
    readingQs: [
      {
        type: 'tfng',
        prompt: 'Draining historic marshes increased the risk of rapid urban flooding.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'TRUE',
        en: '“unintentionally accelerating flash flooding during storms.”',
        bn: 'জলাভূমি ভরাট করার ফলে আকস্মিক বন্যা বেড়ে গিয়েছিল।'
      },
      {
        type: 'completion',
        prompt: 'ONE WORD: Reed beds filter road ________ and microplastics from runoff.',
        answer: 'salt',
        en: '“filtering microplastics and road salt.”',
        bn: 'সঠিক শব্দটি হলো salt।'
      },
      {
        type: 'tfng',
        prompt: 'Urban wetlands require expensive chemical chlorination every winter.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'NOT GIVEN',
        en: 'Chlorination is never discussed in the passage.',
        bn: 'ক্লোরিনেশন বিষয়ে প্যাসেজে কোনো তথ্য নেই।'
      },
      {
        type: 'mcq',
        prompt: 'Which public benefit is mentioned alongside stormwater control?',
        options: [
          'A. Underground car parks',
          'B. Shaded boardwalks connected to cycle paths',
          'C. Hydroelectric power turbines'
        ],
        answer: 'B. Shaded boardwalks connected to cycle paths',
        en: 'Residents gain shaded boardwalks linked to commuter cycle paths.',
        bn: 'সাইকেল পথের সাথে যুক্ত ছায়াযুক্ত বোর্ডওয়াকের সুবিধা উল্লেখ আছে।'
      }
    ]
  },
  // 4 — British dialogue (Apartment Rental) + Geothermal Heating
  {
    listeningTitle: 'Riverside Apartment Viewing Booking',
    listeningAccent: 'en-GB',
    listeningScript:
      'Agent: Good morning, Riverside Lettings. Which property were you calling about?\nCaller: The two-bedroom flat on Station Road—is the rent still £1,150 per month?\nAgent: Actually, that flat was let yesterday. We have a very similar one on Mill Lane for £1,080, excluding council tax. It includes a private balcony overlooking the canal.\nCaller: Lovely. Could I book a viewing this Thursday afternoon?\nAgent: Thursday is fully booked, so Friday at 2:15 pm works best. Ask for Sarah at our branch office. Oh, and please note pets are not permitted in that block.',
    listeningQs: [
      {
        type: 'completion',
        prompt: 'Monthly rent of the available flat on Mill Lane: £________',
        answer: '1080',
        acceptVariants: ['1,080', '£1080', '£1,080'],
        en: '£1,150 is for the unavailable Station Road flat; Mill Lane is £1,080.',
        bn: 'Mill Lane ফ্ল্যাটের ভাড়া মাসে £1,080।'
      },
      {
        type: 'mcq',
        prompt: 'When is the viewing appointment scheduled?',
        options: ['Thursday 2:15 pm', 'Friday 2:15 pm', 'Friday 4:15 pm'],
        answer: 'Friday 2:15 pm',
        en: 'Thursday is booked out; Friday at 2:15 pm is confirmed.',
        bn: 'বৃহস্পতিবার বুকড, তাই শুক্রবার ২:১৫ pm নির্ধারণ করা হয়েছে।'
      },
      {
        type: 'completion',
        prompt: 'Name of the agent to ask for at the branch: ________',
        answer: 'Sarah',
        acceptVariants: ['sarah'],
        en: 'The caller should ask for Sarah.',
        bn: 'অফিসে গিয়ে Sarah-কে খুঁজতে বলা হয়েছে।'
      },
      {
        type: 'mcq',
        prompt: 'Which restriction applies to the Mill Lane apartment block?',
        options: ['No bicycles', 'No pets', 'No evening visitors'],
        answer: 'No pets',
        en: 'The agent specifies that pets are not permitted.',
        bn: 'সেখানে পোষা প্রাণী (pets) রাখার অনুমতি নেই।'
      }
    ],
    readingTitle: 'District Geothermal Heating Networks',
    readingPassage:
      'Rather than fitting individual gas boilers inside every apartment block, several northern European towns tap geothermal heat stored a kilometre beneath old coal seams. Insulated subterranean pipes pump warm brine to neighbourhood heat exchangers before returning cooled water to the aquifer. Initial drilling demands steep capital investment, yet operating expenses remain steady regardless of international fossil fuel swings. Residents typically pay a fixed monthly standing fee alongside metered consumption.',
    readingQs: [
      {
        type: 'tfng',
        prompt: 'District geothermal systems eliminate the need for individual gas boilers.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'TRUE',
        en: 'They supply heat centrally rather than fitting boilers inside every block.',
        bn: 'প্রতিটি ভবনে আলাদা গ্যাস বয়লার বসানোর বদলে কেন্দ্রীয়ভাবে তাপ সরবরাহ করা হয়।'
      },
      {
        type: 'completion',
        prompt: 'ONE WORD: Cooled water is returned to the underground ________ after heat exchange.',
        answer: 'aquifer',
        en: '“before returning cooled water to the aquifer.”',
        bn: 'সঠিক শব্দটি হলো aquifer।'
      },
      {
        type: 'tfng',
        prompt: 'Drilling geothermal boreholes is cheaper than installing standard boilers initially.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'The text notes initial drilling demands steep capital investment.',
        bn: 'শুরুতে খননের জন্য বড় অঙ্কের মূলধন বিনিয়োগ প্রয়োজন হয়।'
      },
      {
        type: 'mcq',
        prompt: 'Why are operating costs predictable for geothermal towns?',
        options: [
          'A. Government subsidies cover all bills',
          'B. Costs stay unaffected by global fossil fuel price swings',
          'C. The system requires no maintenance staff'
        ],
        answer: 'B. Costs stay unaffected by global fossil fuel price swings',
        en: 'Operating expenses remain steady regardless of international fossil fuel swings.',
        bn: 'আন্তর্জাতিক জ্বালানি মূল্যের ওঠানামার ওপর খরচ নির্ভর করে না।'
      }
    ]
  },
  // 5 — Academic Tutorial (Part 3) + Sleep & Memory Consolidation
  {
    listeningTitle: 'Environmental Science Dissertation Tutorial',
    listeningAccent: 'en-GB',
    listeningScript:
      'Tutor: Thanks for bringing your draft methodology, Daniel. I like the river sampling sites, though twelve stations may be unrealistic in four weeks.\nStudent: Would cutting down to eight stations weaken the dataset?\nTutor: Not if you sample twice during peak rainfall. Keep your literature review under 1,200 words so the analysis section has room to breathe. When you submit next Monday, upload the raw spreadsheet separately to the library archive—not inside the main PDF.\nStudent: Got it. And should I cite the 2019 coastal survey?\nTutor: Definitely—pay particular attention to Table 4 on salinity variance.',
    listeningQs: [
      {
        type: 'completion',
        prompt: 'Recommended number of river sampling stations: ________',
        answer: '8',
        acceptVariants: ['eight'],
        en: 'Tutor suggests reducing from twelve to eight stations.',
        bn: '১২টির বদলে ৮টি স্টেশন নেওয়ার পরামর্শ দেওয়া হয়েছে।'
      },
      {
        type: 'completion',
        prompt: 'Maximum length of the literature review: ________ words',
        answer: '1200',
        acceptVariants: ['1,200'],
        en: 'Keep the literature review under 1,200 words.',
        bn: 'লিটারেচার রিভিউ ১,২০০ শব্দের নিচে রাখতে হবে।'
      },
      {
        type: 'mcq',
        prompt: 'How should the raw spreadsheet be submitted?',
        options: [
          'A. Inside the main PDF appendix',
          'B. Separately to the library archive',
          'C. Emailed to the department secretary'
        ],
        answer: 'B. Separately to the library archive',
        en: 'Upload it separately to the library archive, not inside the PDF.',
        bn: 'মূল PDF-এর ভেতরে নয়, আলাদাভাবে library archive-এ আপলোড করতে হবে।'
      },
      {
        type: 'completion',
        prompt: 'Table number in the 2019 coastal survey to focus on: Table ________',
        answer: '4',
        acceptVariants: ['four'],
        en: 'Table 4 covers salinity variance.',
        bn: 'Table 4 লবণাক্ততার পার্থক্য তুলে ধরে।'
      }
    ],
    readingTitle: 'Sleep Architecture and Memory',
    readingPassage:
      'Neuroscientists divide human rest into recurring ninety-minute cycles alternating between deep slow-wave sleep and rapid-eye-movement (REM) phases. During slow-wave rest, the hippocampus replays newly acquired factual details so long-term networks in the neocortex can stabilize them. By contrast, REM sleep appears vital for creative integration, linking distant ideas into novel problem-solving patterns. University volunteers deprived of the final two hours of sleep retained vocabulary lists adequately yet performed poorly on unfamiliar analytical puzzles.',
    readingQs: [
      {
        type: 'completion',
        prompt: 'ONE WORD: Each recurring human sleep cycle lasts roughly ________ minutes.',
        answer: 'ninety',
        acceptVariants: ['90'],
        en: '“recurring ninety-minute cycles.”',
        bn: 'প্রতিটি ঘুমের চক্র প্রায় ৯০ মিনিটের হয়।'
      },
      {
        type: 'tfng',
        prompt: 'REM sleep primarily stores exact dates and memorized phone numbers.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'Slow-wave sleep stabilizes factual details; REM supports creative integration.',
        bn: 'তথ্য সংরক্ষণ করে slow-wave sleep; REM সৃজনশীল সংযোগ তৈরি করে।'
      },
      {
        type: 'mcq',
        prompt: 'How did sleep-deprived volunteers perform on analytical puzzles?',
        options: ['A. Better than rested peers', 'B. Poorly', 'C. No measurable difference'],
        answer: 'B. Poorly',
        en: 'They retained vocabulary adequately yet performed poorly on unfamiliar puzzles.',
        bn: 'অপরিচিত বিশ্লেষণাত্মক ধাঁধায় তারা খারাপ ফলাফল করেছিল।'
      },
      {
        type: 'tfng',
        prompt: 'Afternoon naps of twenty minutes fully replace REM cycles lost overnight.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'NOT GIVEN',
        en: 'Short afternoon naps are never discussed in the passage.',
        bn: 'দুপুরের ঘুম (naps) নিয়ে অনুচ্ছেদে কিছু বলা হয়নি।'
      }
    ]
  },
  // 6 — Australian Monologue (Part 2 Festival) + Coral Reefs
  {
    listeningTitle: 'Botanical Night Garden Festival Guide',
    listeningAccent: 'en-AU',
    listeningScript:
      'Guide: Kia ora and welcome to the Lantern Trail preview. Entry tickets cost $18 for adults, though local library cardholders pay just $12 before 7:00 pm.\nVisitor: Are cameras with tripods allowed on the boardwalk?\nGuide: Handheld phones are fine, but tripods are restricted after 6:30 pm to keep pathways clear. Refreshments are served inside the Glasshouse Pavilion—don’t miss the ginger tea stand on the north terrace. Should it rain heavily, guided talks move immediately to Lecture Room B.',
    listeningQs: [
      {
        type: 'completion',
        prompt: 'Entry fee for local library cardholders before 7:00 pm: $________',
        answer: '12',
        acceptVariants: ['$12', 'twelve'],
        en: '$18 is the standard adult rate; cardholders pay $12 before 7:00 pm.',
        bn: 'লাইব্রেরি কার্ডধারীদের জন্য ফি $12।'
      },
      {
        type: 'mcq',
        prompt: 'Which item is restricted on the boardwalk after 6:30 pm?',
        options: ['Backpacks', 'Tripods', 'Umbrellas'],
        answer: 'Tripods',
        en: 'Tripods are restricted after 6:30 pm to prevent blocked paths.',
        bn: '৬:৩০ pm-এর পর tripod ব্যবহার নিষিদ্ধ।'
      },
      {
        type: 'completion',
        prompt: 'Location of the refreshment stalls: ________ Pavilion',
        answer: 'Glasshouse',
        acceptVariants: ['glasshouse'],
        en: 'Refreshments are inside the Glasshouse Pavilion.',
        bn: 'Glasshouse Pavilion-এর ভেতরে খাবার পাওয়া যাবে।'
      },
      {
        type: 'completion',
        prompt: 'Backup room for talks during heavy rain: Lecture Room ________',
        answer: 'B',
        acceptVariants: ['b'],
        en: 'Talks move to Lecture Room B during heavy rain.',
        bn: 'ভারী বৃষ্টি হলে Lecture Room B-তে অনুষ্ঠান সরানো হবে।'
      }
    ],
    readingTitle: 'Acoustic Restoration of Coral Reefs',
    readingPassage:
      'Healthy coral reefs generate a lively underwater chorus of snapping shrimp and reef fish that guides drifting larvae toward suitable habitats. When bleaching damages a reef, that biological soundtrack fades, leaving damaged stretches silent and unattractive to young organisms. Marine biologists testing submerged loudspeakers recorded encouraging results: playing healthy reef recordings over degraded rubble doubled juvenile fish settlement within six weeks. Researchers stress, however, that acoustic enrichment cannot replace reductions in ocean warming.',
    readingQs: [
      {
        type: 'tfng',
        prompt: 'Bleached coral reefs usually emit louder biological sounds than healthy reefs.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'The soundtrack fades on damaged reefs, leaving them silent.',
        bn: 'ক্ষতিগ্রস্ত প্রবাল প্রাচীর প্রায় নিস্তব্ধ হয়ে যায়।'
      },
      {
        type: 'completion',
        prompt: 'Submerged loudspeakers doubled young fish settlement within ________ weeks.',
        answer: 'six',
        acceptVariants: ['6'],
        en: '“doubled juvenile fish settlement within six weeks.”',
        bn: 'ছয় সপ্তাহের (six weeks) মধ্যে মাছের বসতি দ্বিগুণ হয়েছিল।'
      },
      {
        type: 'mcq',
        prompt: 'What limitation do researchers explicitly emphasize?',
        options: [
          'A. Speakers scare away sea turtles',
          'B. Sound alone cannot substitute for tackling ocean warming',
          'C. Batteries last only three days'
        ],
        answer: 'B. Sound alone cannot substitute for tackling ocean warming',
        en: 'Acoustic enrichment cannot replace reductions in ocean warming.',
        bn: 'সমুদ্রের উষ্ণতা কমানোর বিকল্প হিসেবে শুধু শব্দ যথেষ্ট নয়।'
      },
      {
        type: 'tfng',
        prompt: 'Underwater loudspeakers are currently funded by international fisheries.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'NOT GIVEN',
        en: 'Funding sources are not mentioned.',
        bn: 'অর্থায়নের উৎস সম্পর্কে কিছু বলা হয়নি।'
      }
    ]
  },
  // 7 — Canadian Lecture (Part 4) + Aviation Biofuels
  {
    listeningTitle: 'History of Nordic Public Libraries',
    listeningAccent: 'en-CA',
    listeningScript:
      'Lecturer: Good afternoon. Today’s lecture examines how civic libraries transformed from quiet book vaults into community design hubs. Early twentieth-century collections relied heavily on private endowments, whereas post-war expansion introduced municipal funding. Notice one remarkable shift: in Helsinki, modern lending includes not just novels, but sewing machines, thermal cameras, and recording booths. Nearly sixty-five percent of registered visitors now attend at least one workshop each year.',
    listeningQs: [
      {
        type: 'completion',
        prompt: 'Early 20th-century collections depended mainly on private ________.',
        answer: 'endowments',
        en: '“relied heavily on private endowments.”',
        bn: 'প্রাথমিক সংগ্রহে বেসরকারি অনুদান (endowments) ব্যবহৃত হতো।'
      },
      {
        type: 'mcq',
        prompt: 'Which non-book item is mentioned as loanable in Helsinki libraries?',
        options: ['Electric scooters', 'Thermal cameras', 'Camping tents'],
        answer: 'Thermal cameras',
        en: 'Sewing machines, thermal cameras, and recording booths are mentioned.',
        bn: 'হেলসিংকির লাইব্রেরিতে থার্মাল ক্যামেরাও ধার নেওয়া যায়।'
      },
      {
        type: 'completion',
        prompt: 'Percentage of registered visitors attending annual workshops: ________%',
        answer: '65',
        acceptVariants: ['sixty-five', '65%'],
        en: 'Nearly sixty-five percent attend a workshop yearly.',
        bn: 'প্রায় ৬৫ শতাংশ নিবন্ধিত দর্শনার্থী কর্মশালায় অংশ নেন।'
      },
      {
        type: 'mcq',
        prompt: 'What financed post-war library expansion?',
        options: ['Ticket fees', 'Municipal funding', 'Airline sponsorships'],
        answer: 'Municipal funding',
        en: 'Post-war expansion introduced municipal funding.',
        bn: 'যুদ্ধ-পরবর্তী সময়ে পৌরসভার তহবিল (municipal funding) চালু হয়।'
      }
    ],
    readingTitle: 'Sustainable Aviation Fuels',
    readingPassage:
      'Electrifying long-haul passenger jets remains constrained by battery weight, pushing airlines toward sustainable aviation fuel (SAF) synthesized from used cooking oil or captured carbon. Unlike experimental hydrogen fuselages, drop-in SAF blends seamlessly into existing jet engines and airport pipelines without costly redesigns. Life-cycle analyses suggest certified blends trim net emissions by up to seventy percent. Still, limited feedstock supplies currently cap SAF below two percent of global aviation consumption.',
    readingQs: [
      {
        type: 'tfng',
        prompt: 'Existing commercial jet engines must be completely rebuilt to burn SAF blends.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'Drop-in SAF works seamlessly with existing engines without costly redesigns.',
        bn: 'নতুন করে ইঞ্জিন তৈরি না করেই বিদ্যমান ইঞ্জিনে SAF ব্যবহার করা যায়।'
      },
      {
        type: 'completion',
        prompt: 'Certified SAF blends can trim net emissions by up to ________ percent.',
        answer: 'seventy',
        acceptVariants: ['70', '70%'],
        en: '“trim net emissions by up to seventy percent.”',
        bn: 'নিট কার্বন নির্গমন সর্বোচ্চ ৭০ শতাংশ পর্যন্ত কমাতে পারে।'
      },
      {
        type: 'mcq',
        prompt: 'Why is SAF currently less than two percent of global jet fuel?',
        options: [
          'A. Pilots reject the fuel smell',
          'B. Feedstock supplies remain limited',
          'C. Airports ban blended fuels in winter'
        ],
        answer: 'B. Feedstock supplies remain limited',
        en: 'Limited feedstock supplies cap current SAF usage.',
        bn: 'কাঁচামালের (feedstock) সরবরাহ সীমিত হওয়ায় ব্যবহার কম।'
      },
      {
        type: 'tfng',
        prompt: 'Airlines expect battery-powered jets to dominate transoceanic flights by 2028.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'NOT GIVEN',
        en: 'No 2028 prediction appears in the passage.',
        bn: '২০২৮ সাল সম্পর্কিত কোনো ভবিষ্যদ্বাণী এখানে নেই।'
      }
    ]
  },
  // 8 — British dialogue (Cycling Club) + Behavioural Nudges
  {
    listeningTitle: 'Community Cycling Club Registration',
    listeningAccent: 'en-GB',
    listeningScript:
      'Secretary: Hi, welcome to Greenway Cyclists. Are you joining our leisure rides or the Sunday racing group?\nMember: Probably the leisure rides on Wednesday evenings.\nSecretary: Those leave at 6:00 pm from the clock tower—except in winter when we meet earlier at 5:15. Annual membership is £25, which covers basic third-party insurance. Your welcome pack includes a reflective vest; pick it up from Locker 9.',
    listeningQs: [
      {
        type: 'mcq',
        prompt: 'Meeting time for Wednesday leisure rides during winter',
        options: ['5:15 pm', '6:00 pm', '6:30 pm'],
        answer: '5:15 pm',
        en: 'Standard is 6:00 pm; winter rides start earlier at 5:15.',
        bn: 'শীতকালে রাইড ৫:১৫ pm-এ শুরু হয়।'
      },
      {
        type: 'completion',
        prompt: 'Annual club membership fee: £________',
        answer: '25',
        acceptVariants: ['£25', 'twenty-five'],
        en: 'Annual membership costs £25.',
        bn: 'বার্ষিক সদস্যপদ ফি £25।'
      },
      {
        type: 'completion',
        prompt: 'Locker number holding the reflective vest: Locker ________',
        answer: '9',
        acceptVariants: ['nine'],
        en: 'Pick up the welcome pack from Locker 9.',
        bn: 'Locker 9 থেকে রিফ্লেক্টিভ ভেস্ট নিতে হবে।'
      },
      {
        type: 'mcq',
        prompt: 'What is included in the annual fee?',
        options: ['Free bicycle tyres', 'Basic third-party insurance', 'Weekend hotel stays'],
        answer: 'Basic third-party insurance',
        en: 'The fee covers basic third-party insurance.',
        bn: 'ফির মধ্যে সাধারণ থার্ড-পার্টি ইনস্যুরেন্স অন্তর্ভুক্ত।'
      }
    ],
    readingTitle: 'Choice Architecture and Daily Habits',
    readingPassage:
      'Behavioural economists use the term "choice architecture" to describe how small layout adjustments steer decisions without restricting personal freedom. Placing fruit at eye level beside office cafeterias elevates healthy snack selection measurably, whereas tucking pastries onto lower shelves quietly dampens impulse sales. Crucially, critics warn that identical tactics can backfire when citizens perceive hidden manipulation, urging transparency about public policy defaults such as automatic pension enrolment.',
    readingQs: [
      {
        type: 'tfng',
        prompt: 'Choice architecture legally bans people from choosing unhealthy items.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'It steers decisions without restricting personal freedom.',
        bn: 'এটি ব্যক্তিগত স্বাধীনতা খর্ব না করেই সিদ্ধান্তকে প্রভাবিত করে।'
      },
      {
        type: 'completion',
        prompt: 'ONE WORD: Critics call for ________ around public policy defaults.',
        answer: 'transparency',
        en: '“urging transparency about public policy defaults.”',
        bn: 'সমালোচকরা স্বচ্ছতার (transparency) দাবি জানান।'
      },
      {
        type: 'mcq',
        prompt: 'Where are fruit bowls positioned in the example cafeteria?',
        options: ['By the front door', 'At eye level', 'On lower shelves'],
        answer: 'At eye level',
        en: 'Placing fruit at eye level raises healthy selections.',
        bn: 'চোখের সমান্তরাল উচ্চতায় (eye level) ফল রাখা হয়।'
      },
      {
        type: 'tfng',
        prompt: 'Automatic pension enrolment always raises workplace satisfaction scores.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'NOT GIVEN',
        en: 'Workplace satisfaction scores are never mentioned.',
        bn: 'কর্মক্ষেত্রের সন্তুষ্টি নিয়ে অনুচ্ছেদে কিছু বলা হয়নি।'
      }
    ]
  },
  // 9 — Australian dialogue (Pharmacy/Clinic) + Biochar Carbon
  {
    listeningTitle: 'University Health Clinic Appointment',
    listeningAccent: 'en-AU',
    listeningScript:
      'Nurse: Good morning, Campus Health Clinic. How can I assist?\nStudent: I need a travel vaccination certificate before flying on the 22nd.\nNurse: Our travel nurse only works Tuesdays and Thursdays. I have an opening this Thursday at 10:40 am. Please bring your student card and your previous immunisation booklet.\nStudent: Do I go to the main desk upstairs?\nNurse: No, check in at Annex 2 beside the pharmacy. The consultation is free with overseas student health cover, though the vaccine itself costs $45.',
    listeningQs: [
      {
        type: 'mcq',
        prompt: 'Which days is the travel nurse available?',
        options: ['Mondays and Fridays', 'Tuesdays and Thursdays', 'Wednesdays only'],
        answer: 'Tuesdays and Thursdays',
        en: 'The nurse works Tuesdays and Thursdays.',
        bn: 'ট্রাভেল নার্স মঙ্গল ও বৃহস্পতিবার থাকেন।'
      },
      {
        type: 'completion',
        prompt: 'Check-in building next to the pharmacy: Annex ________',
        answer: '2',
        acceptVariants: ['two'],
        en: 'Check in at Annex 2 beside the pharmacy.',
        bn: 'ফার্মেসির পাশের Annex 2-তে চেক-ইন করতে হবে।'
      },
      {
        type: 'completion',
        prompt: 'Out-of-pocket price of the vaccine: $________',
        answer: '45',
        acceptVariants: ['$45', 'forty-five'],
        en: 'The consultation is free, but the vaccine costs $45.',
        bn: 'ভ্যাকসিনটির মূল্য $45।'
      },
      {
        type: 'mcq',
        prompt: 'Appointment time confirmed for Thursday',
        options: ['10:15 am', '10:40 am', '11:20 am'],
        answer: '10:40 am',
        en: 'Confirmed slot is Thursday at 10:40 am.',
        bn: 'বৃহস্পতিবার সকাল ১০:৪০ am নির্ধারিত হয়েছে।'
      }
    ],
    readingTitle: 'Biochar for Long-Term Soil Carbon',
    readingPassage:
      'When agricultural trimmings decompose naturally on the ground, stored carbon gradually escapes back into the atmosphere as carbon dioxide. Heating those same husks inside low-oxygen kilns converts them into porous charcoal known as biochar. Mixed into depleted farmland, biochar acts as a microbial refuge that holds moisture while locking carbon safely underground for centuries. Field trials across tropical regions show strongest yield gains in acidic sandy soils rather than already fertile clay.',
    readingQs: [
      {
        type: 'completion',
        prompt: 'ONE WORD: Biochar is created inside low-oxygen ________.',
        answer: 'kilns',
        en: '“Heating those same husks inside low-oxygen kilns.”',
        bn: 'কম অক্সিজেনযুক্ত চুল্লিতে (kilns) বায়োচার তৈরি হয়।'
      },
      {
        type: 'tfng',
        prompt: 'Biochar delivered higher yield gains in fertile clay than in acidic sandy soil.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'Strongest gains appeared in acidic sandy soils rather than fertile clay.',
        bn: 'উর্বর কাদামাটির বদলে অম্লীয় বেলে মাটিতে ফলন বেশি বেড়েছে।'
      },
      {
        type: 'tfng',
        prompt: 'Decomposing crop waste on open ground slowly releases carbon dioxide.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'TRUE',
        en: 'The opening sentence states stored carbon escapes as carbon dioxide.',
        bn: 'খোলা মাটিতে পচন হলে কার্বন ডাই অক্সাইড বাতাসে ছড়িয়ে পড়ে।'
      },
      {
        type: 'mcq',
        prompt: 'How long can biochar keep carbon locked underground?',
        options: ['Several months', 'Roughly five years', 'Centuries'],
        answer: 'Centuries',
        en: '“locking carbon safely underground for centuries.”',
        bn: 'শতাব্দীকাল ধরে (centuries) কার্বন মাটিতে আবদ্ধ রাখতে পারে।'
      }
    ]
  },
  // 10 — Canadian dialogue (Bookstore Order) + Micro-Mobility Safety
  {
    listeningTitle: 'Campus Bookstore Textbook Reservation',
    listeningAccent: 'en-CA',
    listeningScript:
      'Clerk: Campus Books, how may I help you?\nStudent: Hi, I reserved the second edition of Urban Economics last week.\nClerk: Let me check your surname—yes, we actually upgraded orders to the revised third edition at no extra cost because the publisher pulled the older print. It’s $72 with your student discount. Pickup is at Window 3 before 5:30 pm.\nStudent: Can I pay by debit card?\nClerk: Card or mobile tap only—we stopped accepting cash this semester.',
    listeningQs: [
      {
        type: 'completion',
        prompt: 'Edition provided to the student: ________ edition',
        answer: 'third',
        acceptVariants: ['3rd', '3'],
        en: 'Orders were upgraded to the revised third edition.',
        bn: 'সংশোধিত তৃতীয় (third) সংস্করণ দেওয়া হচ্ছে।'
      },
      {
        type: 'completion',
        prompt: 'Discounted textbook price: $________',
        answer: '72',
        acceptVariants: ['$72', 'seventy-two'],
        en: 'The price is $72 with student discount.',
        bn: 'ছাত্র ডিসকাউন্টসহ মূল্য $72।'
      },
      {
        type: 'completion',
        prompt: 'Collection window before 5:30 pm: Window ________',
        answer: '3',
        acceptVariants: ['three'],
        en: 'Pickup is at Window 3.',
        bn: 'Window 3 থেকে বই সংগ্রহ করতে হবে।'
      },
      {
        type: 'mcq',
        prompt: 'Which payment method is NO longer accepted?',
        options: ['Debit card', 'Mobile tap', 'Cash'],
        answer: 'Cash',
        en: 'The bookstore stopped accepting cash this semester.',
        bn: 'নগদ অর্থ (cash) আর গ্রহণ করা হয় না।'
      }
    ],
    readingTitle: 'Dedicated Lanes for Micro-Mobility',
    readingPassage:
      'Rapid growth in electric scooters and cargo bikes has strained urban sidewalks originally measured solely for pedestrians. Cities comparing crash statistics found that painting dashed lines on busy avenues rarely reduced collisions, whereas physically separated kerb lanes lowered serious injuries by forty percent. Delivery riders also appreciate predictable lane widths that eliminate awkward weaving around parked vans. Local shopkeepers initially feared losing kerbside parking, yet foot traffic rose once streets felt calmer.',
    readingQs: [
      {
        type: 'mcq',
        prompt: 'Which measure cut serious injuries by forty percent?',
        options: [
          'A. Painting dashed street lines',
          'B. Building physically separated kerb lanes',
          'C. Banning all cargo bikes'
        ],
        answer: 'B. Building physically separated kerb lanes',
        en: 'Physically separated kerb lanes lowered serious injuries by forty percent.',
        bn: 'শারীরিকভাবে আলাদা করা কার্ব লেন গুরুতর দুর্ঘটনা ৪০% কমিয়েছে।'
      },
      {
        type: 'tfng',
        prompt: 'Local shopkeepers welcomed the removal of kerbside parking immediately.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'They initially feared losing kerbside parking.',
        bn: 'দোকানদাররা শুরুতে পার্কিং হারানোর ভয় পেয়েছিলেন।'
      },
      {
        type: 'tfng',
        prompt: 'Electric scooters in the study were capped at 15 kilometres per hour.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'NOT GIVEN',
        en: 'No speed cap figure appears in the passage.',
        bn: 'গতির সীমা ১৫ কিমি সম্পর্কে কিছু বলা হয়নি।'
      },
      {
        type: 'completion',
        prompt: 'ONE WORD: Calmer streets ultimately boosted ________ traffic outside shops.',
        answer: 'foot',
        en: '“yet foot traffic rose once streets felt calmer.”',
        bn: 'দোকানের সামনে পথচারীর (foot) আনাগোনা বেড়েছিল।'
      }
    ]
  },
  // 11 — British lecture (Part 4 Architecture) + Daylight Offices
  {
    listeningTitle: 'Design Lessons from Vernacular Windcatchers',
    listeningAccent: 'en-GB',
    listeningScript:
      'Lecturer: Before mechanical air conditioning, builders across arid regions engineered tall rooftop towers called windcatchers to channel cool breezes indoors. Air descends along shaded masonry shafts, passing over shallow water basins that accelerate evaporation. Modern architects adapting this heritage technique report energy savings averaging thirty-two percent in public schools. Unlike compressor units, passive shafts operate silently and require minimal replacement parts.',
    listeningQs: [
      {
        type: 'completion',
        prompt: 'ONE WORD: Shaded shafts guide air across shallow ________ basins.',
        answer: 'water',
        en: '“passing over shallow water basins that accelerate evaporation.”',
        bn: 'অগভীর পানির (water) আধারের ওপর দিয়ে বাতাস প্রবাহিত হয়।'
      },
      {
        type: 'completion',
        prompt: 'Average energy savings achieved in adapted public schools: ________%',
        answer: '32',
        acceptVariants: ['thirty-two', '32%'],
        en: 'Savings average thirty-two percent.',
        bn: 'গড়ে ৩২ শতাংশ বিদ্যুৎ সাশ্রয় হয়।'
      },
      {
        type: 'mcq',
        prompt: 'What advantage do passive shafts have over compressor air conditioners?',
        options: ['They heat water for showers', 'They operate silently', 'They fit inside windows'],
        answer: 'They operate silently',
        en: 'Passive shafts operate silently with minimal parts.',
        bn: 'এগুলো সম্পূর্ণ নিঃশব্দে কাজ করে।'
      },
      {
        type: 'mcq',
        prompt: 'Where were historic windcatchers commonly engineered?',
        options: ['Arctic islands', 'Arid regions', 'Tropical rainforests'],
        answer: 'Arid regions',
        en: 'Builders across arid regions engineered windcatchers.',
        bn: 'শুষ্ক (arid) অঞ্চলের স্থপতিরা এগুলো তৈরি করতেন।'
      }
    ],
    readingTitle: 'Circadian Lighting in Workplaces',
    readingPassage:
      'Fluorescent ceiling grids cast uniform glare from morning until dusk, disconnecting indoor workers from natural daylight shifts. Progressive offices now install tunable LED panels that brighten with cool blue wavelengths mid-morning to bolster alertness, then warm gradually after four o’clock. Controlled workplace trials linked circadian lighting to sharper reaction speeds and fewer afternoon headaches. Employees seated near exterior windows still outperformed windowless desks on self-reported mood surveys.',
    readingQs: [
      {
        type: 'tfng',
        prompt: 'Tunable LED panels grow cooler and brighter after four o’clock.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'They warm gradually after four o’clock rather than growing cooler.',
        bn: 'বিকেল চারটার পর আলোর উষ্ণতা ধীরে ধীরে বাড়ে।'
      },
      {
        type: 'completion',
        prompt: 'ONE WORD: Cool ________ wavelengths mid-morning boost workplace alertness.',
        answer: 'blue',
        en: '“cool blue wavelengths mid-morning to bolster alertness.”',
        bn: 'সকালে নীল (blue) তরঙ্গদৈর্ঘ্য মনোযোগ বাড়ায়।'
      },
      {
        type: 'mcq',
        prompt: 'Which group scored highest on self-reported mood surveys?',
        options: [
          'A. Workers seated near exterior windows',
          'B. Workers in basement archives',
          'C. Remote employees working outdoors'
        ],
        answer: 'A. Workers seated near exterior windows',
        en: 'Employees near exterior windows outperformed windowless desks on mood surveys.',
        bn: 'জানালার পাশে বসা কর্মীদের মনমেজাজ সবচেয়ে ভালো ছিল।'
      },
      {
        type: 'tfng',
        prompt: 'Tunable lighting systems double the lifespan of office computer monitors.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'NOT GIVEN',
        en: 'Computer monitor lifespan is not discussed.',
        bn: 'মনিটরের আয়ুষ্কাল সম্পর্কে কিছু বলা হয়নি।'
      }
    ]
  },
  // 12 — Australian Tutorial (Part 3 Marine) + Deep-Sea Mapping
  {
    listeningTitle: 'Marine Conservation Fieldtrip Briefing',
    listeningAccent: 'en-AU',
    listeningScript:
      'Leader: Morning crew. Our ferry departs Pier 6 promptly at 7:45 am—please don’t wait at Pier 4 where the tourist boats leave. Bring waterproof boots and at least two litres of fresh water.\nStudent: Do we need to carry our own sonar tablets?\nLeader: No, tablets are handed out inside the cabin. Record every turtle sighting in Column D of the blue logsheet. If wind speeds exceed 25 knots, we cancel the outer reef survey and switch to shoreline crab counts.',
    listeningQs: [
      {
        type: 'completion',
        prompt: 'Correct ferry departure pier: Pier ________',
        answer: '6',
        acceptVariants: ['six'],
        en: 'Pier 4 is for tourist boats; the fieldtrip ferry leaves from Pier 6.',
        bn: 'Pier 6 থেকে ফেরি ছাড়বে (Pier 4 নয়)।'
      },
      {
        type: 'completion',
        prompt: 'Minimum drinking water to bring: ________ litres',
        answer: '2',
        acceptVariants: ['two'],
        en: 'Bring at least two litres of fresh water.',
        bn: 'কমপক্ষে ২ লিটার পানি আনতে বলা হয়েছে।'
      },
      {
        type: 'completion',
        prompt: 'Column on the blue logsheet for turtle sightings: Column ________',
        answer: 'D',
        acceptVariants: ['d'],
        en: 'Log turtle sightings in Column D.',
        bn: 'নীল লগশিটের Column D-তে কচ্ছপ দেখার তথ্য লিখতে হবে।'
      },
      {
        type: 'mcq',
        prompt: 'What happens if wind speeds go above 25 knots?',
        options: [
          'A. The entire trip is refunded',
          'B. Teams switch to shoreline crab counts',
          'C. Boats anchor overnight at Pier 4'
        ],
        answer: 'B. Teams switch to shoreline crab counts',
        en: 'They cancel the outer reef survey and count crabs on the shoreline.',
        bn: 'তখন তীরে কাঁকড়া গণনার কাজ করা হবে।'
      }
    ],
    readingTitle: 'Autonomous Vessels in Ocean Mapping',
    readingPassage:
      'Until recently, charting the deep seabed demanded crewed research ships burning thousands of litres of diesel daily. Uncrewed surface vessels powered by solar arrays and wave energy now crisscross remote trenches for months at a time. Using multibeam sonar, these compact craft capture high-resolution bathymetric maps at a fraction of legacy expenses. Scientists still dispatch human-operated submersibles whenever fragile volcanic vents require delicate biological sampling.',
    readingQs: [
      {
        type: 'tfng',
        prompt: 'Uncrewed mapping vessels have completely replaced human-operated submersibles.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'Crewed or human-operated submersibles remain needed for delicate sampling.',
        bn: 'সংবেদনশীল নমুনা সংগ্রহের জন্য এখনো মানবচালিত সাবমার্সিবল লাগে।'
      },
      {
        type: 'completion',
        prompt: 'ONE WORD: Compact mapping vessels rely on ________ sonar to chart trenches.',
        answer: 'multibeam',
        en: '“Using multibeam sonar, these compact craft capture high-resolution maps.”',
        bn: 'মানচিত্র তৈরিতে multibeam সোনার ব্যবহৃত হয়।'
      },
      {
        type: 'mcq',
        prompt: 'What powers the uncrewed surface vessels?',
        options: ['Compact nuclear reactors', 'Solar arrays and wave energy', 'Hydrogen canisters'],
        answer: 'Solar arrays and wave energy',
        en: 'Powered by solar arrays and wave energy.',
        bn: 'সৌর প্যানেল ও ঢেউয়ের শক্তি দিয়ে এগুলো চলে।'
      },
      {
        type: 'tfng',
        prompt: 'Bathymetric maps produced by uncrewed vessels are sold to tourism cruises.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'NOT GIVEN',
        en: 'Commercial map sales to cruises are never mentioned.',
        bn: 'ট্যুরিজম ক্রুজের কাছে মানচিত্র বিক্রির কথা বলা হয়নি।'
      }
    ]
  }
];

const GT_READING_BANK: Array<{
  title: string;
  passage: string;
  qs: ScenarioBankEntry['readingQs'];
}> = [
  {
    title: 'Northbridge Community Library Guide',
    passage:
      'Northbridge Central Library welcomes residents free of charge upon presenting proof of address. Standard loans last three weeks and may be renewed twice online unless another borrower has placed a reservation. Study carrels on Floor 2 can be booked for two-hour blocks starting at 8:30 am; bookings left unclaimed after fifteen minutes are released to waiting visitors. Late returns accrue a 20p daily fee per item, capped at £5.',
    qs: [
      {
        type: 'tfng',
        prompt: 'Standard library items can be borrowed for three weeks.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'TRUE',
        en: '“Standard loans last three weeks.”',
        bn: 'সাধারণ বই তিন সপ্তাহের জন্য ধার নেওয়া যায়।'
      },
      {
        type: 'completion',
        prompt: 'Maximum daily late fine per item: ________p',
        answer: '20',
        acceptVariants: ['20p'],
        en: 'Late returns accrue 20p daily, capped at £5.',
        bn: 'প্রতিদিন দেরির জরিমানা ২০p (সর্বোচ্চ £5)।'
      },
      {
        type: 'tfng',
        prompt: 'Unclaimed study carrels are held for thirty minutes before release.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'Unclaimed bookings are released after fifteen minutes, not thirty.',
        bn: '১৫ মিনিট পর বুকিং বাতিল করা হয়, ৩০ মিনিট নয়।'
      },
      {
        type: 'mcq',
        prompt: 'When can an online renewal be blocked?',
        options: [
          'A. On public holidays',
          'B. When another borrower has reserved the item',
          'C. When you have fewer than five loans'
        ],
        answer: 'B. When another borrower has reserved the item',
        en: 'Items can be renewed twice unless reserved by someone else.',
        bn: 'অন্য কেউ বইটি রিজার্ভ করলে অনলাইনে রিনিউ করা যাবে না।'
      }
    ]
  },
  {
    title: 'Workplace Fire & Evacuation Notice',
    passage:
      'All floor wardens must check that fire doors remain unobstructed throughout working hours. When the continuous siren sounds, leave personal belongings behind and exit briskly using the nearest stairwell—never enter the passenger lifts. Proceed directly to Assembly Point B beside the bicycle shelter and wait until your department lead completes the digital roll call. Monthly alarm tests take place on the first Tuesday at 10:00 am and require no evacuation.',
    qs: [
      {
        type: 'tfng',
        prompt: 'Staff should collect their laptop bags before leaving during a real evacuation.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'The notice instructs staff to leave personal belongings behind.',
        bn: 'ব্যক্তিগত জিনিসপত্র রেখে দ্রুত বের হয়ে যেতে বলা হয়েছে।'
      },
      {
        type: 'completion',
        prompt: 'Designated gathering area beside the bicycle shelter: Assembly Point ________',
        answer: 'B',
        acceptVariants: ['b'],
        en: 'Proceed directly to Assembly Point B.',
        bn: 'সাইকেল শেল্টারের পাশে Assembly Point B-তে যেতে হবে।'
      },
      {
        type: 'mcq',
        prompt: 'Which exit route is strictly prohibited during an alarm?',
        options: ['East stairwell', 'Passenger lifts', 'Ground lobby door'],
        answer: 'Passenger lifts',
        en: 'Staff must never enter passenger lifts during an alarm.',
        bn: 'অ্যালার্ম বাজলে লিফট ব্যবহার সম্পূর্ণ নিষিদ্ধ।'
      },
      {
        type: 'tfng',
        prompt: 'Employees must evacuate the building during the monthly Tuesday test.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'Monthly tests require no evacuation.',
        bn: 'মাসিক পরীক্ষায় ভবন খালি করার প্রয়োজন নেই।'
      }
    ]
  },
  {
    title: 'Metro Commuter Smartcard Terms',
    passage:
      'The CityLink Smartcard cuts off-peak bus and tram fares by thirty percent across Zones 1 to 3. Travellers must tap in on boarding and tap out when exiting rail platforms; failing to tap out triggers the maximum single-zone penalty of £4.50. Lost cards registered online can be frozen immediately and remaining credit transfers to a replacement card for a £3 administration fee. Refunds are unavailable on expired promotional passes.',
    qs: [
      {
        type: 'completion',
        prompt: 'Off-peak fare discount for smartcard users: ________%',
        answer: '30',
        acceptVariants: ['thirty', '30%'],
        en: 'Cuts off-peak fares by thirty percent.',
        bn: 'অফ-পিক সময়ে ভাড়া ৩০ শতাংশ কমে।'
      },
      {
        type: 'completion',
        prompt: 'Administration fee for transferring credit to a replacement card: £________',
        answer: '3',
        acceptVariants: ['£3', 'three'],
        en: 'Replacement credit transfer costs £3.',
        bn: 'কার্ড বদলালে ক্রেডিট ট্রান্সফার ফি £3।'
      },
      {
        type: 'tfng',
        prompt: 'Expired promotional passes qualify for partial cash refunds.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'Refunds are unavailable on expired promotional passes.',
        bn: 'মেয়াদোত্তীর্ণ প্রমোশনাল পাসে কোনো রিফান্ড পাওয়া যায় না।'
      },
      {
        type: 'mcq',
        prompt: 'What happens if a rail passenger forgets to tap out?',
        options: [
          'A. The card is permanently blocked',
          'B. A £4.50 maximum single-zone charge applies',
          'C. The trip is counted as free'
        ],
        answer: 'B. A £4.50 maximum single-zone charge applies',
        en: 'Failing to tap out triggers a £4.50 penalty.',
        bn: 'ট্যাপ আউট না করলে £4.50 জরিমানা কাটা হয়।'
      }
    ]
  },
  {
    title: 'Tenant Move-Out Checklist',
    passage:
      'Tenants vacating managed flats should provide at least four weeks’ written notice via the resident portal. Before returning keys to the concierge desk by noon on move-out day, clear all food from cupboards, defrost the freezer, and photograph both gas and electricity meter readings. Normal wear such as minor carpet flattening will not incur deductions, whereas repainting unauthorized wall colours is charged from the security deposit. Deposits return electronically within ten working days of final inspection.',
    qs: [
      {
        type: 'completion',
        prompt: 'Minimum written notice required before moving out: ________ weeks',
        answer: '4',
        acceptVariants: ['four'],
        en: 'Provide at least four weeks’ written notice.',
        bn: 'কমপক্ষে ৪ সপ্তাহ আগে লিখিত নোটিশ দিতে হবে।'
      },
      {
        type: 'tfng',
        prompt: 'Minor carpet flattening results in a security deposit deduction.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'Normal wear does not incur deductions.',
        bn: 'স্বাভাবিক ব্যবহারের দাগ বা ক্ষয়ক্ষতিতে টাকা কাটা হয় না।'
      },
      {
        type: 'completion',
        prompt: 'Deposits are refunded within ________ working days after inspection.',
        answer: '10',
        acceptVariants: ['ten'],
        en: 'Returned electronically within ten working days.',
        bn: 'চূড়ান্ত পরিদর্শনের ১০ কর্মদিবসের মধ্যে ডিপোজিট ফেরত দেওয়া হয়।'
      },
      {
        type: 'mcq',
        prompt: 'What deadline applies for handing back apartment keys?',
        options: ['9:00 am', 'Noon', '5:00 pm'],
        answer: 'Noon',
        en: 'Return keys by noon on move-out day.',
        bn: 'বাসা ছাড়ার দিন দুপুর ১২টার (noon) মধ্যে চাবি জমা দিতে হবে।'
      }
    ]
  },
  {
    title: 'Employee Training Leave Policy',
    passage:
      'Permanent staff who have completed six months of service may apply for up to five paid study days per calendar year to pursue job-relevant certifications. Requests must include the course syllabus and line manager endorsement at least three weeks prior to the start date. Tuition reimbursement covers seventy-five percent of approved exam fees upon presenting a passing certificate. Employees who resign voluntarily within twelve months of completion may be asked to repay fifty percent of reimbursed costs.',
    qs: [
      {
        type: 'completion',
        prompt: 'Maximum paid study days allowed each calendar year: ________ days',
        answer: '5',
        acceptVariants: ['five'],
        en: 'Up to five paid study days per year.',
        bn: 'বছরে সর্বোচ্চ ৫ দিন বেতনসহ স্টাডি লিভ পাওয়া যায়।'
      },
      {
        type: 'completion',
        prompt: 'Share of approved exam fees covered by tuition reimbursement: ________%',
        answer: '75',
        acceptVariants: ['seventy-five', '75%'],
        en: 'Covers seventy-five percent of approved exam fees.',
        bn: 'অনুমোদিত পরীক্ষার ফির ৭৫% রিইম্বার্স করা হয়।'
      },
      {
        type: 'tfng',
        prompt: 'Contractors in their first month qualify for paid study leave.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'FALSE',
        en: 'Only permanent staff with six months of service qualify.',
        bn: 'শুধুমাত্র ৬ মাস স্থায়ী চাকরি সম্পন্ন কর্মীরাই যোগ্য।'
      },
      {
        type: 'mcq',
        prompt: 'How far in advance must a training request be submitted?',
        options: ['One week', 'Three weeks', 'Two months'],
        answer: 'Three weeks',
        en: 'Submit at least three weeks prior to the course start date.',
        bn: 'কোর্স শুরুর অন্তত ৩ সপ্তাহ আগে আবেদন করতে হবে।'
      }
    ]
  },
  {
    title: 'City Bike-Share Maintenance Note',
    passage:
      'Riders reporting a flat tyre or stiff brake should press the red wrench button on the docking pillar so our workshop locks that bicycle out of circulation. Docking bays near the riverfront station close temporarily next Monday from 7:00 am to 1:00 pm for electrical upgrades; commuters may return bikes at Market Square two hundred metres east. Annual pass holders automatically receive an extra seven days of membership if local docks remain offline overnight.',
    qs: [
      {
        type: 'mcq',
        prompt: 'Which button flags a bicycle as needing mechanical repair?',
        options: ['Blue bell button', 'Red wrench button', 'Green lock button'],
        answer: 'Red wrench button',
        en: 'Press the red wrench button on the docking pillar.',
        bn: 'মেরামতের জন্য ডকিং পিলারের লাল রেঞ্চ বোতামে চাপ দিতে হবে।'
      },
      {
        type: 'completion',
        prompt: 'Temporary replacement station during Monday upgrades: ________ Square',
        answer: 'Market',
        acceptVariants: ['market'],
        en: 'Return bikes at Market Square.',
        bn: 'সোমবার Market Square-এ বাইক রাখা যাবে।'
      },
      {
        type: 'completion',
        prompt: 'Bonus membership days added if docks stay offline overnight: ________ days',
        answer: '7',
        acceptVariants: ['seven'],
        en: 'Annual holders receive seven extra days.',
        bn: '৭ দিন অতিরিক্ত মেয়াদ যোগ করা হয়।'
      },
      {
        type: 'tfng',
        prompt: 'The riverfront station will reopen at 1:00 pm on Monday.',
        options: ['TRUE', 'FALSE', 'NOT GIVEN'],
        answer: 'TRUE',
        en: 'It closes from 7:00 am to 1:00 pm next Monday.',
        bn: 'সোমবার দুপুর ১টা পর্যন্ত বন্ধ থাকবে।'
      }
    ]
  }
];

export interface BuildPracticePaperOptions {
  fullLength?: boolean;
}

export function buildPracticePaper(
  volume: number,
  edition: PaperEdition,
  testNumber: 1 | 2 | 3 | 4,
  skill: PaperSkill,
  options?: BuildPracticePaperOptions
): PracticePaperItem {
  const safeVol = Math.max(10, Math.min(21, Math.round(volume)));
  const fullLength = Boolean(options?.fullLength);
  const bandModule: ByobModule =
    skill === 'listening'
      ? 'listening'
      : edition === 'General Training'
      ? 'reading_gt'
      : 'reading_academic';

  const difficultyBand =
    safeVol >= 19
      ? 'Band 6.5 – 9.0 (Contemporary)'
      : safeVol >= 15
      ? 'Band 6.0 – 8.5 (Standard)'
      : 'Band 5.5 – 8.0 (Foundation)';

  const sections: PracticePaperSection[] = [];
  let qCounter = 1;
  const usedPrompts = new Set<string>(); // a paper never repeats a question
  const volOffset = safeVol - 10 + (edition === 'General Training' ? 5 : 0);

  // Full 40-question mode: Listening = 4 Parts x 10 Qs = 40; Reading = 3 Passages (13 + 13 + 14 = 40)
  // Quick Sprint mode (default): 3 Sections x 4 Qs = 12 Qs
  const sectionQuestionTargets = fullLength
    ? skill === 'listening'
      ? [10, 10, 10, 10]
      : [13, 13, 14]
    : [4, 4, 4];

  for (let s = 0; s < sectionQuestionTargets.length; s++) {
    const targetQs = sectionQuestionTargets[s];
    const sectionNum = s + 1;
    const prefix = `p${safeVol}_${edition === 'Academic' ? 'ac' : 'gt'}_t${testNumber}_${fullLength ? 'full_' : ''}${skill === 'listening' ? 'l' : 'r'}`;

    if (skill === 'listening') {
      const primaryIdx = (volOffset + (testNumber - 1) * 3 + s) % SCENARIO_BANK.length;
      const primary = SCENARIO_BANK[primaryIdx];
      const collectedQs: PracticePaperQuestion[] = [];
      const scriptChunks: string[] = [primary.listeningScript];
      const sourceTitles: string[] = [primary.listeningTitle];

      let blockOffset = 0;
      while (collectedQs.length < targetQs && blockOffset < SCENARIO_BANK.length) {
        const src = SCENARIO_BANK[(primaryIdx + blockOffset) % SCENARIO_BANK.length];
        if (blockOffset > 0) {
          scriptChunks.push(`\n— Follow-up Recording: ${src.listeningTitle} —\n${src.listeningScript}`);
          sourceTitles.push(src.listeningTitle);
        }
        for (const q of src.listeningQs) {
          if (collectedQs.length >= targetQs) break;
          if (usedPrompts.has(q.prompt)) continue;
          usedPrompts.add(q.prompt);
          collectedQs.push({
            id: `${prefix}_q${qCounter}`,
            qNum: qCounter,
            section: sectionNum,
            type: q.type,
            prompt: q.prompt,
            options: q.options,
            answer: q.answer,
            acceptVariants: q.acceptVariants,
            explanationEn: q.en,
            explanationBn: q.bn,
          });
          qCounter += 1;
        }
        blockOffset += 1;
      }

      const isMixedDrill = sourceTitles.length > 1;
      sections.push({
        sectionNumber: sectionNum,
        title: isMixedDrill
          ? `Part ${sectionNum}: Mixed drills — ${sourceTitles.length} unrelated recordings (not one coherent Part)`
          : `Part ${sectionNum}: ${primary.listeningTitle}`,
        subtitle: isMixedDrill
          ? `Mixed drills stitched from: ${sourceTitles.join(' + ')} · ${collectedQs.length} distinct Qs`
          : `Audio Accent: ${primary.listeningAccent} · BandSprint practice set ${safeVol}-${testNumber} · ${collectedQs.length} distinct Qs`,
        accent: primary.listeningAccent,
        contentText: scriptChunks.join('\n'),
        questions: collectedQs,
        sourceTitles,
        isMixedDrill,
      });
    } else if (edition === 'General Training') {
      const gtPrimaryIdx = (safeVol - 10 + (testNumber - 1) * 2 + s) % GT_READING_BANK.length;
      const gtPrimary = GT_READING_BANK[gtPrimaryIdx];
      const collectedQs: PracticePaperQuestion[] = [];
      const passageChunks: string[] = [gtPrimary.passage];
      const sourceTitles: string[] = [gtPrimary.title];

      let blockOffset = 0;
      while (collectedQs.length < targetQs && blockOffset < GT_READING_BANK.length) {
        const src = GT_READING_BANK[(gtPrimaryIdx + blockOffset) % GT_READING_BANK.length];
        if (blockOffset > 0) {
          passageChunks.push(`\n\n[${src.title}]\n${src.passage}`);
          sourceTitles.push(src.title);
        }
        for (const q of src.qs) {
          if (collectedQs.length >= targetQs) break;
          if (usedPrompts.has(q.prompt)) continue;
          usedPrompts.add(q.prompt);
          collectedQs.push({
            id: `${prefix}_q${qCounter}`,
            qNum: qCounter,
            section: sectionNum,
            type: q.type,
            prompt: q.prompt,
            options: q.options,
            answer: q.answer,
            acceptVariants: q.acceptVariants,
            explanationEn: q.en,
            explanationBn: q.bn,
          });
          qCounter += 1;
        }
        blockOffset += 1;
      }

      const isMixedDrill = sourceTitles.length > 1;
      sections.push({
        sectionNumber: sectionNum,
        title: isMixedDrill
          ? `Section ${sectionNum}: Mixed drills — ${sourceTitles.length} unrelated texts (not one coherent Section)`
          : `Section ${sectionNum}: ${gtPrimary.title}`,
        subtitle: isMixedDrill
          ? `Mixed drills stitched from: ${sourceTitles.join(' + ')} · ${collectedQs.length} distinct Qs`
          : `General Training · BandSprint practice set ${safeVol}-${testNumber} · ${collectedQs.length} distinct Qs`,
        contentText: passageChunks.join(''),
        questions: collectedQs,
        sourceTitles,
        isMixedDrill,
      });
    } else {
      const primaryIdx = (volOffset + (testNumber - 1) * 3 + s) % SCENARIO_BANK.length;
      const primary = SCENARIO_BANK[primaryIdx];
      const collectedQs: PracticePaperQuestion[] = [];
      const passageChunks: string[] = [primary.readingPassage];
      const sourceTitles: string[] = [primary.readingTitle];

      let blockOffset = 0;
      while (collectedQs.length < targetQs && blockOffset < SCENARIO_BANK.length) {
        const src = SCENARIO_BANK[(primaryIdx + blockOffset) % SCENARIO_BANK.length];
        if (blockOffset > 0) {
          passageChunks.push(`\n\n[${src.readingTitle}]\n${src.readingPassage}`);
          sourceTitles.push(src.readingTitle);
        }
        for (const q of src.readingQs) {
          if (collectedQs.length >= targetQs) break;
          if (usedPrompts.has(q.prompt)) continue;
          usedPrompts.add(q.prompt);
          collectedQs.push({
            id: `${prefix}_q${qCounter}`,
            qNum: qCounter,
            section: sectionNum,
            type: q.type,
            prompt: q.prompt,
            options: q.options,
            answer: q.answer,
            acceptVariants: q.acceptVariants,
            explanationEn: q.en,
            explanationBn: q.bn,
          });
          qCounter += 1;
        }
        blockOffset += 1;
      }

      const isMixedDrill = sourceTitles.length > 1;
      sections.push({
        sectionNumber: sectionNum,
        title: isMixedDrill
          ? `Passage ${sectionNum}: Mixed drills — ${sourceTitles.length} unrelated passages (not one coherent Passage)`
          : `Passage ${sectionNum}: ${primary.readingTitle}`,
        subtitle: isMixedDrill
          ? `Mixed drills stitched from: ${sourceTitles.join(' + ')} · ${collectedQs.length} distinct Qs`
          : `Academic Track · BandSprint practice set ${safeVol}-${testNumber} · ${collectedQs.length} distinct Qs`,
        contentText: passageChunks.join(''),
        questions: collectedQs,
        sourceTitles,
        isMixedDrill,
      });
    }
  }

  const isMixed = sections.some((sec) => sec.isMixedDrill);
  return {
    id: `paper_${safeVol}_${edition === 'Academic' ? 'ac' : 'gt'}_t${testNumber}_${fullLength ? 'full_' : ''}${skill}`,
    volume: safeVol,
    edition,
    testNumber,
    skill,
    title: isMixed
      ? `BandSprint Practice Set ${safeVol}-${testNumber} · ${edition} · Mixed drills, not a single coherent paper (original practice, not a Cambridge paper)`
      : `BandSprint Practice Set ${safeVol}-${testNumber} · ${edition} (original practice, not a Cambridge paper)`,
    difficultyBand,
    recommendedMinutes: skill === 'listening' ? 30 : 60,
    bandModule,
    sections,
    totalQuestions: qCounter - 1,
    composition: isMixed ? 'mixed_drills' : 'coherent',
    compositionNotice: isMixed
      ? 'Mixed drills: parts of this set stitch several short unrelated recordings/passages together to reach the question total. Treat it as question-type practice, not as one coherent exam paper; band estimates from it are indicative only.'
      : 'Coherent set: each part comes from a single recording/passage.',
  };
}

export function isPracticePaperAnswerCorrect(
  userRaw: string,
  question: PracticePaperQuestion
): boolean {
  const norm = (s: string) =>
    String(s ?? '')
      .trim()
      .toLowerCase()
      .replace(/[£$,]/g, '')
      .replace(/\s+/g, ' ');
  const user = norm(userRaw);
  if (!user) return false;
  const targets = [question.answer, ...(question.acceptVariants || [])].map(norm);
  return targets.includes(user);
}

/**
 * Selectable Volume × Edition × Test combinations. These are rotations
 * over the shared banks below, NOT distinct papers: every combination
 * reuses the same distinct questions, so a headline must pair the
 * combination count with the unique-question count (e.g. Listening is
 * 96 combinations over 48 distinct questions from 12 recordings — the
 * Academic and General Training editions share one Listening bank).
 */
export const PRACTICE_LIBRARY_COUNTS = {
  volumes: PRACTICE_VOLUME_LIST.length,
  editions: 2,
  testsPerVolume: 4,
  combinationsPerEdition: PRACTICE_VOLUME_LIST.length * 4,
  combinationsPerSkill: PRACTICE_VOLUME_LIST.length * 2 * 4,
};

/** Distinct questions actually in the shared banks — the honest ceiling
 *  for any set built from them. */
export const PRACTICE_UNIQUE_QUESTION_COUNTS = {
  listening: new Set(SCENARIO_BANK.flatMap((e) => e.listeningQs.map((q) => q.prompt))).size,
  readingAcademic: new Set(SCENARIO_BANK.flatMap((e) => e.readingQs.map((q) => q.prompt))).size,
  readingGeneral: new Set(GT_READING_BANK.flatMap((e) => e.qs.map((q) => q.prompt))).size,
  scenarioSets: SCENARIO_BANK.length,
  gtSets: GT_READING_BANK.length,
};
