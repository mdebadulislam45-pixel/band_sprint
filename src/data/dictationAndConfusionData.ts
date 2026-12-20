export interface SpeedSprintItem {
  id: string;
  category: 'Name' | 'Postcode' | 'Phone' | 'Date' | 'Price' | 'Email';
  spokenText: string;
  expectedAnswer: string;
  acceptVariants?: string[];
  accent: 'en-GB' | 'en-AU' | 'en-CA';
  accentLabel: 'British' | 'Australian' | 'Canadian';
  hintBn: string;
}

export const SECTION1_SPEED_SPRINT_ITEMS: SpeedSprintItem[] = [
  {
    id: 's1_name_1',
    category: 'Name',
    spokenText: 'My surname is Hargreaves. That is spelled H, A, R, G, R, E, A, V, E, S.',
    expectedAnswer: 'Hargreaves',
    accent: 'en-GB',
    accentLabel: 'British',
    hintBn: 'পদবি (Surname) লিখুন',
  },
  {
    id: 's1_post_1',
    category: 'Postcode',
    spokenText: 'The postcode for the clinic is B, S, 8, 4, Q, T.',
    expectedAnswer: 'BS8 4QT',
    acceptVariants: ['bs84qt', 'BS84QT'],
    accent: 'en-GB',
    accentLabel: 'British',
    hintBn: 'যুক্তরাজ্যের পোস্টকোড (space সহ বা ছাড়া)',
  },
  {
    id: 's1_phone_1',
    category: 'Phone',
    spokenText: 'You can reach reception on zero seven seven double zero, nine five four, three one eight.',
    expectedAnswer: '07700954318',
    acceptVariants: ['07700 954318', '07700 954 318'],
    accent: 'en-AU',
    accentLabel: 'Australian',
    hintBn: 'double zero = 00',
  },
  {
    id: 's1_price_1',
    category: 'Price',
    spokenText: 'The annual membership fee is two hundred and forty-five pounds fifty.',
    expectedAnswer: '245.50',
    acceptVariants: ['£245.50', '245.5'],
    accent: 'en-GB',
    accentLabel: 'British',
    hintBn: 'মোট পরিমাণ লিখুন (সংখ্যায়)',
  },
  {
    id: 's1_date_1',
    category: 'Date',
    spokenText: 'The workshop begins on the fourteenth of October.',
    expectedAnswer: '14 October',
    acceptVariants: ['14th October', 'October 14', 'October 14th'],
    accent: 'en-CA',
    accentLabel: 'Canadian',
    hintBn: 'তারিখ ও মাস লিখুন',
  },
  {
    id: 's1_email_1',
    category: 'Email',
    spokenText: 'Please email your form to bookings at harbour view dot co dot u k.',
    expectedAnswer: 'bookings@harbourview.co.uk',
    accent: 'en-GB',
    accentLabel: 'British',
    hintBn: 'British বানান "harbour" লক্ষ্য করুন',
  },
  {
    id: 's1_name_2',
    category: 'Name',
    spokenText: 'The street is called MacAllister Road. M, A, C, A, double L, I, S, T, E, R.',
    expectedAnswer: 'MacAllister',
    acceptVariants: ['macallister', 'Macallister'],
    accent: 'en-CA',
    accentLabel: 'Canadian',
    hintBn: 'double L খেয়াল রাখুন',
  },
  {
    id: 's1_post_2',
    category: 'Postcode',
    spokenText: 'Send the parcel to M, 14, 6, G, P.',
    expectedAnswer: 'M14 6GP',
    acceptVariants: ['m146gp', 'M146GP'],
    accent: 'en-AU',
    accentLabel: 'Australian',
    hintBn: 'সঠিক অক্ষর ও সংখ্যা লিখুন',
  },
  {
    id: 's1_price_2',
    category: 'Price',
    spokenText: 'With the student discount, the deposit drops to eighty-seven pounds.',
    expectedAnswer: '87',
    acceptVariants: ['£87', '87.00', '£87.00'],
    accent: 'en-AU',
    accentLabel: 'Australian',
    hintBn: 'ছাড়ের পর পরিমাণ',
  },
  {
    id: 's1_date_2',
    category: 'Date',
    spokenText: 'The final submission deadline is the thirtieth of September.',
    expectedAnswer: '30 September',
    acceptVariants: ['30th September', 'September 30', 'September 30th'],
    accent: 'en-GB',
    accentLabel: 'British',
    hintBn: 'Thirteenth নয়, Thirtieth (30)',
  },
];

export interface ConfusionPairItem {
  id: string;
  target: string;
  confusable: string;
  sentenceWithBlank: string;
  fullSentence: string;
  meaningTargetBn: string;
  meaningConfusableBn: string;
  tipEn: string;
  tipBn: string;
}

export const PHONETIC_CONFUSION_PAIRS: ConfusionPairItem[] = [
  {
    id: 'cf_accept_except',
    target: 'accept',
    confusable: 'except',
    sentenceWithBlank: 'The university cannot _____ late applications after Friday.',
    fullSentence: 'The university cannot accept late applications after Friday.',
    meaningTargetBn: 'গ্রহণ করা',
    meaningConfusableBn: 'ব্যতীত / ছাড়া',
    tipEn: 'Accept starts with A for Agree/Allow; Except starts with E for Exclude.',
    tipBn: 'Accept মানে গ্রহণ করা (Agree); Except মানে বাদ দেওয়া (Exclude)।',
  },
  {
    id: 'cf_affect_effect',
    target: 'effect',
    confusable: 'affect',
    sentenceWithBlank: 'Air pollution has a severe _____ on urban respiratory health.',
    fullSentence: 'Air pollution has a severe effect on urban respiratory health.',
    meaningTargetBn: 'প্রভাব (Noun)',
    meaningConfusableBn: 'প্রভাবিত করা (Verb)',
    tipEn: 'After "a severe", you need a noun: effect (Result). Affect is almost always a verb.',
    tipBn: 'Effect হলো Noun (ফলাফল/প্রভাব); Affect হলো Verb (প্রভাবিত করা)।',
  },
  {
    id: 'cf_principal_principle',
    target: 'principle',
    confusable: 'principal',
    sentenceWithBlank: 'Transparency is a core _____ of ethical scientific research.',
    fullSentence: 'Transparency is a core principle of ethical scientific research.',
    meaningTargetBn: 'নীতি / আদর্শ',
    meaningConfusableBn: 'প্রধান / অধ্যক্ষ',
    tipEn: 'Principle = rule/belief (ends in -le like rule). Principal = head/main (ends in -al like chief pal).',
    tipBn: 'Principle = নীতি (rule-এর মতো -le); Principal = প্রধান বা অধ্যক্ষ।',
  },
  {
    id: 'cf_stationary_stationery',
    target: 'stationery',
    confusable: 'stationary',
    sentenceWithBlank: 'Please collect your exam pencils from the _____ cupboard.',
    fullSentence: 'Please collect your exam pencils from the stationery cupboard.',
    meaningTargetBn: 'খাতা-কলম / অফিস সামগ্রী',
    meaningConfusableBn: 'স্থির / অচল',
    tipEn: 'StationEry has E for Envelope & pEn. StationAry has A for stAnding still.',
    tipBn: 'StationEry-তে E আছে (pEn/খাতা-কলম); StationAry মানে স্থির থাকা।',
  },
  {
    id: 'cf_dessert_desert',
    target: 'desert',
    confusable: 'dessert',
    sentenceWithBlank: 'Annual rainfall in the central _____ rarely exceeds fifty millimetres.',
    fullSentence: 'Annual rainfall in the central desert rarely exceeds fifty millimetres.',
    meaningTargetBn: 'মরুভূমি',
    meaningConfusableBn: 'মিষ্টি খাবার',
    tipEn: 'Dessert has double S (Strawberry Shortcake). Desert has one S (Sand).',
    tipBn: 'Desert (একটি S) = মরুভূমি; Dessert (দুটি S) = মিষ্টি খাবার।',
  },
  {
    id: 'cf_lose_loose',
    target: 'loose',
    confusable: 'lose',
    sentenceWithBlank: 'Check the cabinet hinges regularly to ensure no screws have come _____.',
    fullSentence: 'Check the cabinet hinges regularly to ensure no screws have come loose.',
    meaningTargetBn: 'ঢিলা / আলগা',
    meaningConfusableBn: 'হারানো',
    tipEn: 'Loose (double O) means not tight. Lose (single O) means misplace or fail to win.',
    tipBn: 'Loose (oo) = ঢিলা; Lose (একটি o) = হারানো বা হেরে যাওয়া।',
  },
  {
    id: 'cf_advice_advise',
    target: 'advice',
    confusable: 'advise',
    sentenceWithBlank: 'The careers officer offered practical _____ on structuring a CV.',
    fullSentence: 'The careers officer offered practical advice on structuring a CV.',
    meaningTargetBn: 'পরামর্শ (Noun)',
    meaningConfusableBn: 'পরামর্শ দেওয়া (Verb)',
    tipEn: 'Advice (C, /s/) is a noun. Advise (S, /z/) is a verb.',
    tipBn: 'Advice (C) হলো Noun (পরামর্শ); Advise (S) হলো Verb (পরামর্শ দেওয়া)।',
  },
  {
    id: 'cf_complement_compliment',
    target: 'complement',
    confusable: 'compliment',
    sentenceWithBlank: 'Fieldwork sessions effectively _____ the theoretical lectures.',
    fullSentence: 'Fieldwork sessions effectively complement the theoretical lectures.',
    meaningTargetBn: 'পরিপূরক হওয়া',
    meaningConfusableBn: 'প্রশংসা করা',
    tipEn: 'ComplEment = complEte together. ComplIment = I like something (praise).',
    tipBn: 'ComplEment = পরিপূরক (complEte); ComplIment = প্রশংসা।',
  },
];

export interface ContextualSentenceDictationItem {
  id: string;
  targetWord: string;
  syllables: string;
  sentence: string;
  meaningBn: string;
  sectionTag: string;
}

export const CONTEXTUAL_SENTENCE_DICTATION: ContextualSentenceDictationItem[] = [
  {
    id: 'cs_1',
    targetWord: 'accommodation',
    syllables: 'ac · com · mo · DA · tion',
    sentence: 'Students arriving early must arrange temporary accommodation near campus.',
    meaningBn: 'আবাসন / থাকার ব্যবস্থা',
    sectionTag: 'Listening Sec 1',
  },
  {
    id: 'cs_2',
    targetWord: 'questionnaire',
    syllables: 'ques · tion · NAIRE',
    sentence: 'Participants completed a brief online questionnaire before the interview.',
    meaningBn: 'প্রশ্নাবলি',
    sectionTag: 'Listening Sec 3',
  },
  {
    id: 'cs_3',
    targetWord: 'maintenance',
    syllables: 'MAIN · te · nance',
    sentence: 'The indoor pool closes every Monday morning for routine maintenance.',
    meaningBn: 'রক্ষণাবেক্ষণ',
    sectionTag: 'Listening Sec 2',
  },
  {
    id: 'cs_4',
    targetWord: 'curriculum',
    syllables: 'cur · RIC · u · lum',
    sentence: 'Digital literacy now forms an essential part of the national curriculum.',
    meaningBn: 'পাঠ্যক্রম',
    sectionTag: 'Listening Sec 4',
  },
  {
    id: 'cs_5',
    targetWord: 'entrepreneur',
    syllables: 'en · tre · pre · NEUR',
    sentence: 'The local entrepreneur launched a solar-powered irrigation service.',
    meaningBn: 'উদ্যোক্তা',
    sectionTag: 'Writing Task 2',
  },
  {
    id: 'cs_6',
    targetWord: 'surveillance',
    syllables: 'sur · VEIL · lance',
    sentence: 'Critics argue that excessive urban surveillance undermines personal privacy.',
    meaningBn: 'নজরদারি',
    sectionTag: 'Writing Task 2',
  },
];
