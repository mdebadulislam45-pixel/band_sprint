import { C1IdiomPhrase, dedupeIdiomEntries } from './c1IdiomsAndPhrasesData';
import { ENGLISH_DEFINITION_GLOSSES } from './englishDefinitionGlosses';

/**
 * B2 Idioms, Words & Phrases — for IELTS Band 6.0–7.0.
 * Original BandSprint content (ids 1001–1200 before dedupe).
 * No overlap with C1_IDIOMS_AND_PHRASES. No real-test claims.
 */

const B2_IDIOMS_RAW: C1IdiomPhrase[] = [
  {
    id: 1001,
    phrase: 'A change of heart',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'মত বদলে যাওয়া',
    exampleSentence: 'After visiting the village, she had a change of heart about moving abroad.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1002,
    phrase: 'A piece of cake',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'খুব সহজ কাজ',
    exampleSentence: 'The first listening test was a piece of cake for most students.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1003,
    phrase: 'Hit the nail on the head',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'একদম ঠিক কথা বলা',
    exampleSentence: 'When she said the problem was lack of practice, she hit the nail on the head.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Opinion & Argument'
  },
  {
    id: 1004,
    phrase: 'Once in a blue moon',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'খুবই কদাচিৎ',
    exampleSentence: 'I only eat fast food once in a blue moon.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1005,
    phrase: 'Under the weather',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'সামান্য অসুস্থ বোধ করা',
    exampleSentence: 'I felt under the weather yesterday, so I stayed at home and rested.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1006,
    phrase: 'The ball is in your court',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'এবার সিদ্ধান্ত তোমার হাতে',
    exampleSentence: 'I have offered my help, so now the ball is in your court.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Opinion & Argument'
  },
  {
    id: 1007,
    phrase: 'At a loss for words',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'কী বলব বুঝতে না পারা',
    exampleSentence: 'When I heard the good news, I was at a loss for words.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1008,
    phrase: 'Miss the boat',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'সুযোগ হাতছাড়া করা',
    exampleSentence: 'He missed the boat when he refused the scholarship last year.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1009,
    phrase: 'On cloud nine',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'অত্যন্ত খুশি',
    exampleSentence: 'She was on cloud nine when she passed her driving test.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1010,
    phrase: 'Back on your feet',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'আবার সুস্থ বা স্বাভাবিক অবস্থায় ফেরা',
    exampleSentence: 'With some rest, you will soon be back on your feet.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1011,
    phrase: 'Costs an arm and a leg',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'অত্যন্ত দামি',
    exampleSentence: 'A new car costs an arm and a leg in my country.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Opinion & Argument'
  },
  {
    id: 1012,
    phrase: 'Be in two minds',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'দ্বিধায় থাকা; সিদ্ধান্ত নিতে না পারা',
    exampleSentence: 'I am in two minds about whether to take the evening course.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Opinion & Argument'
  },
  {
    id: 1013,
    phrase: 'Catch your breath',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'দম নেওয়া; একটু বিশ্রাম নেওয়া',
    exampleSentence: 'Let us stop for a minute so we can catch our breath.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1014,
    phrase: 'Break a leg',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'শুভকামনা (বিশেষত মঞ্চে ওঠার আগে)',
    exampleSentence: 'Break a leg in your speaking test tomorrow!',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1015,
    phrase: 'Call it a day',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'আজকের মতো কাজ শেষ করা',
    exampleSentence: 'We had studied for six hours, so we decided to call it a day.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1016,
    phrase: 'Down to earth',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'বাস্তববাদী ও সহজ-সরল',
    exampleSentence: 'Our new teacher is very down to earth and easy to talk to.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Opinion & Argument'
  },
  {
    id: 1017,
    phrase: 'Hit the books',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'পড়াশোনা শুরু করা',
    exampleSentence: 'The exam is next month, so it is time to hit the books.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1018,
    phrase: 'In hot water',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'ঝামেলায় পড়া',
    exampleSentence: 'He was in hot water after he missed the deadline.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1019,
    phrase: 'Jump the gun',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'সময়ের আগে তাড়াহুড়ো করে কাজ করা',
    exampleSentence: 'Do not jump the gun — wait until the results are announced.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1020,
    phrase: 'Keep an eye on',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'নজর রাখা',
    exampleSentence: 'Could you keep an eye on my bag while I buy a ticket?',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1021,
    phrase: 'Come rain or shine',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'যাই ঘটুক না কেন',
    exampleSentence: 'Come rain or shine, the market opens at six every morning.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Opinion & Argument'
  },
  {
    id: 1022,
    phrase: 'On the same page',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'একমত হওয়া; একই বোঝাপড়ায় থাকা',
    exampleSentence: 'Before we start the project, we need to be on the same page.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1023,
    phrase: 'Pull someone’s leg',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'মজা করে ঠাট্টা করা',
    exampleSentence: 'Do not worry, I am only pulling your leg — the test was not that hard.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Opinion & Argument'
  },
  {
    id: 1024,
    phrase: 'Get a move on',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'তাড়াতাড়ি করা',
    exampleSentence: 'We need to get a move on or we will miss the bus.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1025,
    phrase: 'Speak of the devil',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'যার কথা বলা হচ্ছে, সে হঠাৎ হাজির হওয়া',
    exampleSentence: 'Speak of the devil! We were just talking about you.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1026,
    phrase: 'Take it easy',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'শান্ত থাকা; চাপ না নেওয়া',
    exampleSentence: 'Take it easy — you have already prepared well for the exam.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1027,
    phrase: 'The best of both worlds',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'দুই দিকের সুবিধা একসাথে পাওয়া',
    exampleSentence: 'Working from home gives me the best of both worlds: a job and time with my family.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1028,
    phrase: 'Give it a shot',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'চেষ্টা করে দেখা',
    exampleSentence: 'I have never cooked Thai food, but I will give it a shot.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1029,
    phrase: 'Have a ball',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'খুব আনন্দ করা',
    exampleSentence: 'The children had a ball at the school picnic.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1030,
    phrase: 'A drop in the ocean',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'বিশাল প্রয়োজনের তুলনায় খুবই সামান্য',
    exampleSentence: 'My savings are just a drop in the ocean compared to the cost of a house.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1031,
    phrase: 'Back to square one',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'আবার শুরু থেকে শুরু করা',
    exampleSentence: 'The plan failed, so we are back to square one.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1032,
    phrase: 'Bend over backwards',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'কাউকে সাহায্য করতে সর্বোচ্চ চেষ্টা করা',
    exampleSentence: 'The staff bent over backwards to help us find a room.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1033,
    phrase: 'By the skin of your teeth',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'কোনোমতে; অল্পের জন্য সফল হওয়া',
    exampleSentence: 'I passed the test by the skin of my teeth.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1034,
    phrase: 'Catch someone red-handed',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'অপরাধ করার সময় হাতেনাতে ধরা',
    exampleSentence: 'The guard caught the thief red-handed.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1035,
    phrase: 'Cry over spilt milk',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'যা হয়ে গেছে তা নিয়ে আফসোস করা',
    exampleSentence: 'There is no point crying over spilt milk — let us plan the next step.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1036,
    phrase: 'In the blink of an eye',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'চোখের পলকে',
    exampleSentence: 'In the blink of an eye, the holidays were over.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Strategic'
  },
  {
    id: 1037,
    phrase: 'Do not judge a book by its cover',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'বাইরের চেহারা দেখে বিচার না করা',
    exampleSentence: 'He looks strict, but do not judge a book by its cover — he is very kind.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1038,
    phrase: 'Face the music',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'নিজের ভুলের পরিণতি মেনে নেওয়া',
    exampleSentence: 'He knew he had to face the music after missing the meeting.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1039,
    phrase: 'Get cold feet',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'হঠাৎ ভয় পেয়ে পিছিয়ে যাওয়া',
    exampleSentence: 'She got cold feet just before her wedding speech.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1040,
    phrase: 'Give someone the benefit of the doubt',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'সন্দেহ থাকা সত্ত্বেও বিশ্বাস করা',
    exampleSentence: 'He was late, but I gave him the benefit of the doubt because of the traffic.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1041,
    phrase: 'Keep your fingers crossed',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'শুভকামনা করা; আশা করা',
    exampleSentence: 'Keep your fingers crossed for me — my interview is tomorrow.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1042,
    phrase: 'In the same boat',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'একই সমস্যায় থাকা',
    exampleSentence: 'We are all in the same boat — none of us has finished the assignment.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1043,
    phrase: 'Keep your chin up',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'হতাশ না হয়ে সাহস রাখা',
    exampleSentence: 'Keep your chin up — you can try the test again next month.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1044,
    phrase: 'Kill two birds with one stone',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'এক কাজে দুই উপকার পাওয়া',
    exampleSentence: 'Cycling to work kills two birds with one stone: it saves money and keeps me fit.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1045,
    phrase: 'Learn the ropes',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'নতুন কাজের নিয়মকানুন শেখা',
    exampleSentence: 'It took her a month to learn the ropes in the new office.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1046,
    phrase: 'Make a long story short',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'সংক্ষেপে বলা',
    exampleSentence: 'To make a long story short, we missed our flight.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1047,
    phrase: 'No pain, no gain',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'কষ্ট ছাড়া সাফল্য নেই',
    exampleSentence: 'Studying every day is hard, but no pain, no gain.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1048,
    phrase: 'On thin ice',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'বিপজ্জনক পরিস্থিতিতে থাকা',
    exampleSentence: 'After three warnings, he knew he was on thin ice at work.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Opinion & Argument'
  },
  {
    id: 1049,
    phrase: 'On the tip of my tongue',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'মনে পড়ছে পড়ছে এমন অবস্থা',
    exampleSentence: 'His name is on the tip of my tongue, but I cannot remember it.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1050,
    phrase: 'Out of the blue',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'হঠাৎ, অপ্রত্যাশিতভাবে',
    exampleSentence: 'Out of the blue, my old friend called me after ten years.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1051,
    phrase: 'Play it by ear',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'পরিস্থিতি দেখে সিদ্ধান্ত নেওয়া',
    exampleSentence: 'We have no fixed plan for the weekend — we will play it by ear.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Strategic'
  },
  {
    id: 1052,
    phrase: 'Put your foot down',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'দৃঢ়ভাবে না বলা; কঠোর অবস্থান নেওয়া',
    exampleSentence: 'The teacher put her foot down and banned phones in class.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Opinion & Argument'
  },
  {
    id: 1053,
    phrase: 'Ring a bell',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'পরিচিত মনে হওয়া',
    exampleSentence: 'That name rings a bell, but I cannot remember where I heard it.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1054,
    phrase: 'Out of practice',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'অনভ্যাসের কারণে দক্ষতা কমে যাওয়া',
    exampleSentence: 'I have not played tennis for years, so I am out of practice.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1055,
    phrase: 'Spill the beans',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'গোপন কথা বলে ফেলা',
    exampleSentence: 'He spilled the beans about the new product before the launch.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Opinion & Argument'
  },
  {
    id: 1056,
    phrase: 'Take someone under your wing',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'নতুন কাউকে দেখাশোনা করে সাহায্য করা',
    exampleSentence: 'The senior engineer took the new intern under her wing.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1057,
    phrase: 'Save the day',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'শেষ মুহূর্তে পরিস্থিতি বাঁচানো',
    exampleSentence: 'Her quick thinking saved the day during the presentation.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1058,
    phrase: 'Throw in the towel',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'হার মেনে নেওয়া; চেষ্টা ছেড়ে দেওয়া',
    exampleSentence: 'After three failed attempts, he almost threw in the towel.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1059,
    phrase: 'Under your nose',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'চোখের সামনেই; খুব কাছেই',
    exampleSentence: 'The answer was right under my nose the whole time.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1060,
    phrase: 'A wild goose chase',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'বৃথা খোঁজাখুঁজি; ফলহীন প্রচেষ্টা',
    exampleSentence: 'Searching for that old document was a wild goose chase.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1061,
    phrase: 'Burn the midnight oil',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'রাত জেগে পড়াশোনা বা কাজ করা',
    exampleSentence: 'She burned the midnight oil for a week before the final exam.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1062,
    phrase: 'Cross that bridge when you come to it',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'সমস্যা এলে তখন মোকাবিলা করা',
    exampleSentence: 'Do not worry about the visa now — we will cross that bridge when we come to it.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Strategic'
  },
  {
    id: 1063,
    phrase: 'Down in the dumps',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'মন খারাপ; হতাশ',
    exampleSentence: 'He has been down in the dumps since he lost his job.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1064,
    phrase: 'Take a break',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'বিরতি নেওয়া',
    exampleSentence: 'Let us take a break and continue after lunch.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1065,
    phrase: 'Get out of hand',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'নিয়ন্ত্রণের বাইরে চলে যাওয়া',
    exampleSentence: 'The party got out of hand when too many people arrived.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1066,
    phrase: 'Hit the road',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'যাত্রা শুরু করা; রওনা দেওয়া',
    exampleSentence: 'We need to hit the road early to avoid the traffic.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1067,
    phrase: 'In a nutshell',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'সংক্ষেপে বলতে গেলে',
    exampleSentence: 'In a nutshell, the course teaches you how to write clear essays.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1068,
    phrase: 'Keep in touch',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'যোগাযোগ রাখা',
    exampleSentence: 'Let us keep in touch after the course ends.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1069,
    phrase: 'Lose track of time',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'সময়ের হিসাব হারিয়ে ফেলা',
    exampleSentence: 'I lost track of time while reading and missed my bus.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1070,
    phrase: 'Rain cats and dogs',
    type: 'Idiom',
    cefrLevel: 'B2',
    banglaMeaning: 'মুষলধারে বৃষ্টি হওয়া',
    exampleSentence: 'It was raining cats and dogs, so the match was cancelled.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1071,
    phrase: 'resilient (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'দুঃখ-কষ্ট থেকে দ্রুত সেরে ওঠার ক্ষমতাসম্পন্ন',
    exampleSentence: 'Resilient children often recover quickly after difficult experiences.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1072,
    phrase: 'inevitable (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'অনিবার্য; যা হবেই',
    exampleSentence: 'Some job losses are inevitable when technology changes so fast.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1073,
    phrase: 'significant (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'গুরুত্বপূর্ণ; উল্লেখযোগ্য',
    exampleSentence: 'The new law had a significant effect on small businesses.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1074,
    phrase: 'controversial (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'বিতর্কিত',
    exampleSentence: 'The plan to build a new airport is highly controversial.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1075,
    phrase: 'efficient (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'দক্ষ; কম সময় ও সম্পদে ভালো ফল দেওয়া',
    exampleSentence: 'Public transport is more efficient than driving in a crowded city.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1076,
    phrase: 'reliable (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'নির্ভরযোগ্য',
    exampleSentence: 'It is important to use reliable sources in your essay.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1077,
    phrase: 'enormous (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'বিশাল; প্রচুর',
    exampleSentence: 'The project needs an enormous amount of money.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1078,
    phrase: 'crucial (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'অত্যন্ত গুরুত্বপূর্ণ',
    exampleSentence: 'Good time management is crucial for success in the exam.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1079,
    phrase: 'benefit (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'সুবিধা; উপকার',
    exampleSentence: 'One benefit of studying abroad is learning about a new culture.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1080,
    phrase: 'impact (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'প্রভাব',
    exampleSentence: 'Social media has a big impact on young people.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1081,
    phrase: 'consequence (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'পরিণতি; ফলাফল',
    exampleSentence: 'One consequence of pollution is poor health in cities.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1082,
    phrase: 'trend (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'প্রবণতা; ধারা',
    exampleSentence: 'There is a growing trend towards online shopping.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1083,
    phrase: 'phenomenon (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'ঘটনা; বিস্ময়কর বিষয়',
    exampleSentence: 'Urban migration is a global phenomenon.',
    ieltsSuitability: 'Writing Formal',
    category: 'Opinion & Argument'
  },
  {
    id: 1084,
    phrase: 'infrastructure (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'অবকাঠামো',
    exampleSentence: 'The government is investing in better roads and infrastructure.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1085,
    phrase: 'sustainable (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'টেকসই; পরিবেশবান্ধব',
    exampleSentence: 'We need sustainable energy sources like wind and solar power.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1086,
    phrase: 'affordable (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'সাশ্রয়ী; কেনার মতো দামে',
    exampleSentence: 'Affordable housing is a major problem in big cities.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1087,
    phrase: 'convenient (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'সুবিধাজনক',
    exampleSentence: 'Online banking is very convenient for busy people.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1088,
    phrase: 'diverse (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'বৈচিত্র্যময়',
    exampleSentence: 'London is home to a diverse population.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1089,
    phrase: 'urban (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'শহুরে',
    exampleSentence: 'Urban areas are growing faster than rural ones.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1090,
    phrase: 'rural (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'গ্রামীণ',
    exampleSentence: 'Many young people leave rural areas to find work in cities.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1091,
    phrase: 'global (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'বৈশ্বিক',
    exampleSentence: 'Climate change is a global problem that needs global solutions.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1092,
    phrase: 'digital (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'ডিজিটাল; কম্পিউটারভিত্তিক',
    exampleSentence: 'Digital skills are now essential for most jobs.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1093,
    phrase: 'rapidly (adverb)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'দ্রুতগতিতে',
    exampleSentence: 'The city is growing rapidly, and new houses are built every year.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1094,
    phrase: 'gradually (adverb)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'ধীরে ধীরে',
    exampleSentence: 'The weather gradually improved during the week.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1095,
    phrase: 'eventually (adverb)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'অবশেষে; শেষ পর্যন্ত',
    exampleSentence: 'After months of practice, she eventually passed the test.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1096,
    phrase: 'approximately (adverb)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'প্রায়; আনুমানিক',
    exampleSentence: 'Approximately half of the students chose to study online.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1097,
    phrase: 'definitely (adverb)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'অবশ্যই; নিশ্চিতভাবে',
    exampleSentence: 'I will definitely apply for that job.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Opinion & Argument'
  },
  {
    id: 1098,
    phrase: 'essential (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'অপরিহার্য',
    exampleSentence: 'Regular exercise is essential for good health.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1099,
    phrase: 'relevant (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'প্রাসঙ্গিক',
    exampleSentence: 'Please give examples that are relevant to the question.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1100,
    phrase: 'accurate (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'সঠিক; নির্ভুল',
    exampleSentence: 'It is important to give accurate information on the form.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1101,
    phrase: 'adequate (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'পর্যাপ্ত; যথেষ্ট',
    exampleSentence: 'The library does not have adequate space for all the students.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1102,
    phrase: 'alternative (adjective)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'বিকল্প',
    exampleSentence: 'We should look for alternative ways to reduce traffic.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1103,
    phrase: 'approach (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'পদ্ধতি; দৃষ্টিভঙ্গি',
    exampleSentence: 'A new approach to teaching reading has improved results.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1104,
    phrase: 'challenge (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'চ্যালেঞ্জ; কঠিন কাজ',
    exampleSentence: 'Finding clean water is a major challenge in some regions.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1105,
    phrase: 'demand (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'চাহিদা',
    exampleSentence: 'There is a high demand for English teachers in Asia.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1106,
    phrase: 'effort (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'প্রচেষ্টা',
    exampleSentence: 'Learning a language takes a lot of effort.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1107,
    phrase: 'evidence (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'প্রমাণ',
    exampleSentence: 'There is strong evidence that exercise improves memory.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1108,
    phrase: 'feature (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'বৈশিষ্ট্য',
    exampleSentence: 'One useful feature of the app is the daily vocabulary quiz.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1109,
    phrase: 'generation (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'প্রজন্ম',
    exampleSentence: 'The younger generation uses technology in a very different way.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1110,
    phrase: 'government (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'সরকার',
    exampleSentence: 'The government should spend more on public transport.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1111,
    phrase: 'industry (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'শিল্প',
    exampleSentence: 'Tourism is an important industry in many countries.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1112,
    phrase: 'issue (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'সমস্যা; বিষয়',
    exampleSentence: 'Pollution is a serious issue in large cities.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1113,
    phrase: 'knowledge (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'জ্ঞান',
    exampleSentence: 'A good knowledge of grammar helps you write clearly.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1114,
    phrase: 'lifestyle (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'জীবনধারা',
    exampleSentence: 'A healthy lifestyle includes regular exercise and good food.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1115,
    phrase: 'measure (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'পদক্ষেপ; ব্যবস্থা',
    exampleSentence: 'The city took measures to reduce air pollution.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1116,
    phrase: 'outcome (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'ফলাফল',
    exampleSentence: 'The outcome of the experiment surprised the researchers.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1117,
    phrase: 'policy (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'নীতি',
    exampleSentence: 'The new school policy bans mobile phones during lessons.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1118,
    phrase: 'pressure (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'চাপ',
    exampleSentence: 'Many students feel pressure to get high marks.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1119,
    phrase: 'progress (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'অগ্রগতি',
    exampleSentence: 'She has made great progress in her speaking skills.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1120,
    phrase: 'quality (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'গুণমান',
    exampleSentence: 'The quality of teaching in this school is very high.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1121,
    phrase: 'resource (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'সম্পদ; উপকরণ',
    exampleSentence: 'Water is a natural resource that we must protect.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1122,
    phrase: 'society (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'সমাজ',
    exampleSentence: 'Education plays a key role in modern society.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1123,
    phrase: 'solution (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'সমাধান',
    exampleSentence: 'There is no simple solution to the problem of traffic.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1124,
    phrase: 'source (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'উৎস',
    exampleSentence: 'The river is the main source of water for the town.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1125,
    phrase: 'standard (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'মান; স্তর',
    exampleSentence: 'The standard of living has improved in recent years.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1126,
    phrase: 'technology (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'প্রযুক্তি',
    exampleSentence: 'Modern technology has changed the way we communicate.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1127,
    phrase: 'value (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'মূল্য; গুরুত্ব',
    exampleSentence: 'Parents should teach children the value of honesty.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1128,
    phrase: 'factor (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'কারণ; উপাদান',
    exampleSentence: 'Cost is an important factor when choosing a university.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1129,
    phrase: 'purpose (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'উদ্দেশ্য',
    exampleSentence: 'The purpose of the meeting was to plan the new course.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1130,
    phrase: 'result (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'ফলাফল',
    exampleSentence: 'As a result of the new rules, accidents fell by 20 percent.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1131,
    phrase: 'system (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'ব্যবস্থা; পদ্ধতি',
    exampleSentence: 'The education system in my country is changing.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1132,
    phrase: 'development (noun)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'উন্নয়ন; বিকাশ',
    exampleSentence: 'The development of new medicines takes many years.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1133,
    phrase: 'increase (verb)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'বৃদ্ধি পাওয়া; বাড়ানো',
    exampleSentence: 'The number of tourists has increased every year.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1134,
    phrase: 'decrease (verb)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'কমে যাওয়া; হ্রাস পাওয়া',
    exampleSentence: 'Smoking has decreased since the new tax was introduced.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1135,
    phrase: 'improve (verb)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'উন্নতি করা',
    exampleSentence: 'Daily practice will improve your listening skills.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1136,
    phrase: 'reduce (verb)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'কমানো',
    exampleSentence: 'Using public transport can reduce traffic in cities.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1137,
    phrase: 'encourage (verb)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'উৎসাহ দেওয়া',
    exampleSentence: 'Parents should encourage children to read every day.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1138,
    phrase: 'prevent (verb)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'প্রতিরোধ করা; আটকানো',
    exampleSentence: 'Regular exercise can prevent many health problems.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1139,
    phrase: 'consider (verb)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'বিবেচনা করা',
    exampleSentence: 'You should consider the cost before you decide.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1140,
    phrase: 'suggest (verb)',
    type: 'B2 Vocabulary',
    cefrLevel: 'B2',
    banglaMeaning: 'পরামর্শ দেওয়া',
    exampleSentence: 'I suggest that we start the lesson with a short discussion.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1141,
    phrase: 'On the other hand',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'অন্যদিকে',
    exampleSentence: 'Cars are convenient. On the other hand, they cause a lot of pollution.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1142,
    phrase: 'In my opinion',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'আমার মতে',
    exampleSentence: 'In my opinion, children should learn a second language at school.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1143,
    phrase: 'As a result',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'ফলস্বরূপ',
    exampleSentence: 'He practised every day, and as a result, his score improved.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1144,
    phrase: 'For example',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'উদাহরণস্বরূপ',
    exampleSentence: 'Many cities are crowded. For example, Dhaka has millions of people.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1145,
    phrase: 'In addition',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'এছাড়াও',
    exampleSentence: 'In addition, the new library offers free internet access.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1146,
    phrase: 'In conclusion',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'উপসংহারে',
    exampleSentence: 'In conclusion, both governments and individuals must act now.',
    ieltsSuitability: 'Writing Formal',
    category: 'Strategic'
  },
  {
    id: 1147,
    phrase: 'On the one hand',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'একদিকে',
    exampleSentence: 'On the one hand, working from home saves time. On the other hand, it can feel lonely.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1148,
    phrase: 'First of all',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'প্রথমত',
    exampleSentence: 'First of all, I would like to thank you for your time.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1149,
    phrase: 'Last but not least',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'সবশেষে কিন্তু কম গুরুত্বপূর্ণ নয়',
    exampleSentence: 'Last but not least, I want to thank my family for their support.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1150,
    phrase: 'As far as I know',
    type: 'Collocation',
    cefrLevel: 'B2',
    banglaMeaning: 'আমার জানা মতে',
    exampleSentence: 'As far as I know, the library opens at eight.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1151,
    phrase: 'At first sight',
    type: 'Collocation',
    cefrLevel: 'B2',
    banglaMeaning: 'প্রথম দেখায়',
    exampleSentence: 'At first sight, the city looks very modern.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1152,
    phrase: 'Make a difference',
    type: 'Collocation',
    cefrLevel: 'B2',
    banglaMeaning: 'পার্থক্য তৈরি করা; প্রভাব ফেলা',
    exampleSentence: 'Small changes in our habits can make a big difference.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1153,
    phrase: 'Come up with',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'নতুন ধারণা বের করা',
    exampleSentence: 'The team came up with a simple solution to the problem.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1154,
    phrase: 'Look forward to',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'অধীর আগ্রহে অপেক্ষা করা',
    exampleSentence: 'I look forward to starting my new job next month.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1155,
    phrase: 'Get used to',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'অভ্যস্ত হয়ে যাওয়া',
    exampleSentence: 'It took me a while to get used to the cold weather.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1156,
    phrase: 'Be responsible for',
    type: 'Collocation',
    cefrLevel: 'B2',
    banglaMeaning: 'কোনো কিছুর জন্য দায়ী থাকা',
    exampleSentence: 'Drivers are responsible for the safety of their passengers.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1157,
    phrase: 'Have an impact on',
    type: 'Collocation',
    cefrLevel: 'B2',
    banglaMeaning: 'কোনো কিছুর উপর প্রভাব ফেলা',
    exampleSentence: 'Cheap flights have had a huge impact on tourism.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1158,
    phrase: 'A wide range of',
    type: 'Collocation',
    cefrLevel: 'B2',
    banglaMeaning: 'বিস্তৃত পরিসর',
    exampleSentence: 'The university offers a wide range of courses.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1159,
    phrase: 'In recent years',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'সাম্প্রতিক বছরগুলোতে',
    exampleSentence: 'In recent years, more people have started working from home.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1160,
    phrase: 'From my point of view',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'আমার দৃষ্টিকোণ থেকে',
    exampleSentence: 'From my point of view, public transport should be free for students.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1161,
    phrase: 'It is widely believed that',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'ব্যাপকভাবে বিশ্বাস করা হয় যে',
    exampleSentence: 'It is widely believed that breakfast is the most important meal of the day.',
    ieltsSuitability: 'Writing Formal',
    category: 'Opinion & Argument'
  },
  {
    id: 1162,
    phrase: 'There is no doubt that',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'কোনো সন্দেহ নেই যে',
    exampleSentence: 'There is no doubt that technology has changed education.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1163,
    phrase: 'By the way',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'প্রসঙ্গত; আচ্ছা',
    exampleSentence: 'By the way, did you finish the homework?',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1164,
    phrase: 'In advance',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'আগে থেকে',
    exampleSentence: 'Please book your tickets in advance.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1165,
    phrase: 'At the end of the day',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'শেষ পর্যন্ত; মূল কথা হলো',
    exampleSentence: 'At the end of the day, what matters most is your health.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Opinion & Argument'
  },
  {
    id: 1166,
    phrase: 'In the meantime',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'ইতিমধ্যে; এই সময়ের মধ্যে',
    exampleSentence: 'The results will come next week. In the meantime, keep practising.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1167,
    phrase: 'As far as I am concerned',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'আমার মতে',
    exampleSentence: 'As far as I am concerned, the new rules are fair.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1168,
    phrase: 'To a certain extent',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'কিছুটা পরিমাণে',
    exampleSentence: 'I agree with this idea to a certain extent, but not completely.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1169,
    phrase: 'In other words',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'অন্য কথায়',
    exampleSentence: 'The exam was easy. In other words, most students passed.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1170,
    phrase: 'In particular',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'বিশেষ করে',
    exampleSentence: 'I enjoy outdoor sports, in particular football.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1171,
    phrase: 'In spite of',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'সত্ত্বেও',
    exampleSentence: 'In spite of the rain, many people came to the festival.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1172,
    phrase: 'Due to the fact that',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'এই কারণে যে',
    exampleSentence: 'Due to the fact that prices rose, fewer people travelled abroad.',
    ieltsSuitability: 'Writing Formal',
    category: 'Opinion & Argument'
  },
  {
    id: 1173,
    phrase: 'Make up your mind',
    type: 'Collocation',
    cefrLevel: 'B2',
    banglaMeaning: 'সিদ্ধান্ত নেওয়া',
    exampleSentence: 'You need to make up your mind about which course to take.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Strategic'
  },
  {
    id: 1174,
    phrase: 'Take part in',
    type: 'Collocation',
    cefrLevel: 'B2',
    banglaMeaning: 'অংশগ্রহণ করা',
    exampleSentence: 'Many students take part in sports after school.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1175,
    phrase: 'Deal with',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'মোকাবিলা করা; সামলানো',
    exampleSentence: 'Teachers need to know how to deal with difficult students.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1176,
    phrase: 'On purpose',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'ইচ্ছাকৃতভাবে',
    exampleSentence: 'He did not break the glass on purpose — it was an accident.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1177,
    phrase: 'Set up',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'প্রতিষ্ঠা করা; চালু করা',
    exampleSentence: 'They set up a small business in their hometown.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1178,
    phrase: 'Find out',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'খুঁজে বের করা; জানতে পারা',
    exampleSentence: 'I need to find out when the next train leaves.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Strategic'
  },
  {
    id: 1179,
    phrase: 'Give up',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'ছেড়ে দেওয়া; হাল ছাড়া',
    exampleSentence: 'Never give up, even if the test feels difficult.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1180,
    phrase: 'Look after',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'দেখাশোনা করা',
    exampleSentence: 'She looks after her younger brother every afternoon.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1181,
    phrase: 'Take advantage of',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'সুযোগ কাজে লাগানো',
    exampleSentence: 'Students should take advantage of the free library.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1182,
    phrase: 'Put off',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'পিছিয়ে দেওয়া; স্থগিত করা',
    exampleSentence: 'Do not put off your revision until the night before the exam.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1183,
    phrase: 'Run out of',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'ফুরিয়ে যাওয়া',
    exampleSentence: 'We ran out of time during the writing test.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1184,
    phrase: 'Get on with',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'ভালো সম্পর্ক রাখা; কাজ চালিয়ে যাওয়া',
    exampleSentence: 'I get on well with my classmates.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1185,
    phrase: 'Under pressure',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'চাপের মধ্যে',
    exampleSentence: 'Many workers feel under pressure to finish quickly.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1186,
    phrase: 'Keep up with',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'তাল মিলিয়ে চলা',
    exampleSentence: 'It is hard to keep up with new technology.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1187,
    phrase: 'Go on',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'চলতে থাকা; ঘটতে থাকা',
    exampleSentence: 'The meeting went on for three hours.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Time & Outcome'
  },
  {
    id: 1188,
    phrase: 'In that case',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'সেক্ষেত্রে; তাহলে',
    exampleSentence: 'If it rains tomorrow, we will stay at home. In that case, bring a book.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1189,
    phrase: 'Lead to',
    type: 'Collocation',
    cefrLevel: 'B2',
    banglaMeaning: 'কোনো কিছুর কারণ হওয়া',
    exampleSentence: 'Lack of sleep can lead to serious health problems.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1190,
    phrase: 'Depend on',
    type: 'Collocation',
    cefrLevel: 'B2',
    banglaMeaning: 'নির্ভর করা',
    exampleSentence: 'The price depends on the season.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1191,
    phrase: 'Focus on',
    type: 'Collocation',
    cefrLevel: 'B2',
    banglaMeaning: 'মনোযোগ দেওয়া',
    exampleSentence: 'This course focuses on academic writing skills.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Strategic'
  },
  {
    id: 1192,
    phrase: 'Refer to',
    type: 'Collocation',
    cefrLevel: 'B2',
    banglaMeaning: 'উল্লেখ করা; নির্দেশ করা',
    exampleSentence: 'In your essay, refer to real examples to support your ideas.',
    ieltsSuitability: 'Writing Formal',
    category: 'Strategic'
  },
  {
    id: 1193,
    phrase: 'Apply for',
    type: 'Collocation',
    cefrLevel: 'B2',
    banglaMeaning: 'আবেদন করা',
    exampleSentence: 'She applied for a scholarship to study in Canada.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1194,
    phrase: 'Take care of',
    type: 'Collocation',
    cefrLevel: 'B2',
    banglaMeaning: 'যত্ন নেওয়া',
    exampleSentence: 'We must take care of our environment for future generations.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Action & Problem'
  },
  {
    id: 1195,
    phrase: 'Sooner or later',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'শীঘ্রই হোক বা দেরিতে হোক; একসময় না একসময়',
    exampleSentence: 'Sooner or later, everyone needs to learn basic computer skills.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1196,
    phrase: 'In charge of',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'দায়িত্বে থাকা',
    exampleSentence: 'She is in charge of organising the school concert.',
    ieltsSuitability: 'Speaking (Recommended)',
    category: 'Action & Problem'
  },
  {
    id: 1197,
    phrase: 'At risk of',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'ঝুঁকিতে',
    exampleSentence: 'Many animals are at risk of losing their homes.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  },
  {
    id: 1198,
    phrase: 'In the future',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'ভবিষ্যতে',
    exampleSentence: 'In the future, most cars may run on electricity.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1199,
    phrase: 'Over the past few years',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'গত কয়েক বছরে',
    exampleSentence: 'Over the past few years, online learning has become very popular.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Time & Outcome'
  },
  {
    id: 1200,
    phrase: 'One of the main reasons',
    type: 'Phrase',
    cefrLevel: 'B2',
    banglaMeaning: 'অন্যতম প্রধান কারণ',
    exampleSentence: 'One of the main reasons people move to cities is to find work.',
    ieltsSuitability: 'Speaking & Writing',
    category: 'Opinion & Argument'
  }
];

export const B2_GUIDE_METADATA = {
  title: 'B2 Idioms, Words & Phrases — Candidate Guide',
  purpose: 'B2-level idioms, vocabulary words and phrases with natural Bangla meanings and IELTS-style example sentences, for Band 6.0–7.0.',
  levelNote: 'B2 Upper-Intermediate expressions for IELTS Band 6.0 to 7.0.'
};

export const B2_IDIOMS_AND_WORDS: C1IdiomPhrase[] = dedupeIdiomEntries(B2_IDIOMS_RAW).map(
  (entry) => ({
    ...entry,
    englishDefinition: ENGLISH_DEFINITION_GLOSSES[`b2:${entry.id}`] ?? entry.englishDefinition
  })
);
