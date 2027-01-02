/**
 * One information architecture for every BandSprint feature.
 *
 * Sidebar, mobile drawer, global search (⌘K), the home "Find a
 * feature" finder and the Learn hub all read this catalog, so a
 * feature can never exist in one surface and be missing from the
 * others. A route test asserts this catalog covers exactly the
 * searchable routes, once each, grouped.
 *
 * Canonical duplicates are deliberately absent: /home duplicates /,
 * /practice/sprint duplicates /learn/daily-sprint, /progress/saved
 * duplicates /progress/mistakes, the partner call needs a chosen
 * partner, and admin analytics is not a student feature.
 */

export type FeatureGroupId =
  | 'start'
  | 'daily'
  | 'exam'
  | 'practice'
  | 'learn'
  | 'progress'
  | 'account';

export interface FeatureGroup {
  id: FeatureGroupId;
  label: string;
  bangla: string;
  hint: string;
}

export const FEATURE_GROUPS: FeatureGroup[] = [
  { id: 'start', label: 'Start Here', bangla: 'এখান থেকে শুরু', hint: 'New to BandSprint? Begin with these.' },
  { id: 'daily', label: 'Daily Sprint', bangla: 'প্রতিদিনের অনুশীলন', hint: 'Your short practice for today.' },
  { id: 'exam', label: 'Exam', bangla: 'পরীক্ষা', hint: 'Strict timed CD Exam rooms. No help inside.' },
  { id: 'practice', label: 'Practice', bangla: 'অনুশীলন', hint: 'Untimed practice with help, replay and explanations.' },
  { id: 'learn', label: 'Learn', bangla: 'শেখা', hint: 'Words, sentences, grammar and guides.' },
  { id: 'progress', label: 'Progress', bangla: 'অগ্রগতি', hint: 'Results, mistakes, streaks and rewards.' },
  { id: 'account', label: 'Account & Help', bangla: 'অ্যাকাউন্ট ও সাহায্য', hint: 'Profile, settings, install and support.' }
];

export interface FeatureEntry {
  path: string;
  group: FeatureGroupId;
  /** Plain label a first-time student understands. */
  label: string;
  /** Bangla subtitle. */
  bangla: string;
  /** One plain line: what happens when you tap it. */
  description: string;
  /** English + Bangla + transliteration search terms. */
  keywords: string;
  /** Hub landing pages group other features; finders skip them. */
  hub?: boolean;
}

const f = (
  path: string,
  group: FeatureGroupId,
  label: string,
  bangla: string,
  description: string,
  keywords: string,
  hub = false
): FeatureEntry => ({ path, group, label, bangla, description, keywords, hub });

export const FEATURE_CATALOG: FeatureEntry[] = [
  // ---- Start Here -------------------------------------------------
  f('/home', 'start', 'Home', 'হোম', 'Today’s plan, your band journey map and your next step.', 'home dashboard start today plan journey map band journey todays plan next step হোম ড্যাশবোর্ড আজকের প্ল্যান যাত্রা ব্যান্ড যাত্রা', true),
  f('/learn/beginner-101', 'start', 'IELTS for Beginners', 'নতুনদের জন্য IELTS', 'What the test is, timing and band scores.', 'beginner new start first time orientation format নতুন শুরু'),
  f('/learn/diagnostic', 'start', 'Check My Level', 'আমার লেভেল যাচাই', 'Short 4-skill check (~10 min est.) to find your weak skill.', 'diagnostic level check test band estimate weak skill লেভেল যাচাই পরীক্ষা'),
  f('/learn/study-plan', 'start', '30-Day Study Plan', '৩০ দিনের পড়ার প্ল্যান', 'Day-by-day checklist to your exam.', 'study plan roadmap schedule 30 day plan পড়ার প্ল্যান রুটিন'),
  f('/learn/bangla-guide', 'start', 'IELTS Guide in Bangla', 'বাংলায় IELTS গাইড', 'Exam strategies explained in Bangla.', 'bangla guide strategy tips বাংলা গাইড কৌশল'),

  // ---- Daily Sprint ----------------------------------------------
  f('/learn/daily-sprint', 'daily', 'Daily Sprint', 'প্রতিদিনের অনুশীলন', 'Today’s words, synonyms, sentences, spelling, streak flame, freeze and Sprint Battle in one place.', 'daily sprint today pomodoro quota streak flame freeze battle sprint battle game review প্রতিদিন আজ অনুশীলন ধারাবাহিকতা আগুন ফ্রিজ যুদ্ধ খেলা'),

  // ---- Exam (strict CD rooms) ------------------------------------
  f('/practice/mock-tests', 'exam', 'Full Mock Test (CD Exam)', 'পূর্ণ মক পরীক্ষা', 'Complete timed computer-delivered mock test.', 'full mock test cd exam computer delivered timed simulator exam room মক পরীক্ষা'),
  f('/practice/listening/exam', 'exam', 'Listening Exam', 'লিসেনিং পরীক্ষা', 'Timed Listening exam. Audio plays once.', 'listening exam exam room cd timed mock লিসেনিং পরীক্ষা শোনা'),
  f('/practice/reading/exam', 'exam', 'Reading Exam', 'রিডিং পরীক্ষা', 'Timed Reading exam, 60 minutes.', 'reading exam exam room cd timed mock রিডিং পরীক্ষা পড়া'),
  f('/practice/writing/exam', 'exam', 'Writing Exam', 'রাইটিং পরীক্ষা', 'Timed Writing exam, Task 1 and Task 2.', 'writing exam exam room cd timed mock essay রাইটিং পরীক্ষা লেখা'),
  f('/practice/speaking/exam', 'exam', 'Speaking Exam', 'স্পিকিং পরীক্ষা', 'Timed Speaking exam with an examiner voice.', 'speaking exam exam room cd timed mock examiner স্পিকিং পরীক্ষা বলা'),

  // ---- Practice (help allowed) -----------------------------------
  f('/practice', 'practice', 'Practice Home', 'অনুশীলন হোম', 'All practice rooms in one place.', 'practice home modules অনুশীলন', true),
  f('/practice/listening', 'practice', 'Listening Practice', 'লিসেনিং অনুশীলন', 'Choose a Listening paper. Replay and transcript in practice.', 'listening practice audio hear transcript replay লিসেনিং শোনা অডিও'),
  f('/practice/listening/practice', 'practice', 'Listening Papers', 'লিসেনিং প্রশ্নপত্র', 'Pick one Listening set to practise.', 'listening papers sets questions practice লিসেনিং প্রশ্ন'),
  f('/practice/reading', 'practice', 'Reading Practice', 'রিডিং অনুশীলন', 'Passages with explanations, untimed.', 'reading practice passage true false headings রিডিং পড়া'),
  f('/practice/reading/practice', 'practice', 'Reading Papers', 'রিডিং প্রশ্নপত্র', 'Pick one Reading set to practise.', 'reading papers sets questions practice রিডিং প্রশ্ন'),
  f('/practice/writing', 'practice', 'Writing Practice', 'রাইটিং অনুশীলন', 'Write Task 1 / Task 2 and get feedback.', 'writing practice essay task 1 task 2 feedback রাইটিং লেখা প্রবন্ধ'),
  f('/practice/writing/practice', 'practice', 'Writing Tasks', 'রাইটিং টাস্ক', 'Untimed writing tasks with help.', 'writing tasks practice essay untimed রাইটিং টাস্ক'),
  f('/practice/speaking', 'practice', 'Speaking Practice', 'স্পিকিং অনুশীলন', 'Part 1, 2 and 3 speaking with feedback.', 'speaking practice cue card part 1 2 3 voice স্পিকিং বলা'),
  f('/practice/speaking/practice', 'practice', 'Speaking Questions', 'স্পিকিং প্রশ্ন', 'Untimed speaking questions. Retake allowed.', 'speaking questions practice retake untimed স্পিকিং প্রশ্ন'),
  f('/practice/question-bank', 'practice', 'Question Bank', 'প্রশ্ন ব্যাংক', 'Extra questions by skill and type.', 'question bank questions extra প্রশ্ন ব্যাংক'),
  f('/practice/speed-reading', 'practice', 'Speed Reading', 'দ্রুত পড়া', 'Read faster without losing meaning.', 'speed reading fast skim scan দ্রুত পড়া'),
  f('/practice/ai-tools', 'practice', 'Ask Barnaby (AI Coach)', 'Barnaby-কে জিজ্ঞাসা করুন', 'Ask questions and get study help from Barnaby.', 'barnaby ai coach tutor ask help mentor companion বার্নাবি সাহায্য'),
  f('/learn/coaches', 'practice', 'Speaking Coaches', 'স্পিকিং কোচ', 'Partner calls, pronunciation and rewrite trainers.', 'coaches trainers speaking partner pronunciation rewrite কোচ'),
  f('/learn/coaches/partners', 'practice', 'Speaking Partners', 'স্পিকিং পার্টনার', 'Choose a partner and practise a real call.', 'speaking partner call conversation voice accent পার্টনার কল কথা'),

  // ---- Learn ------------------------------------------------------
  f('/learn', 'learn', 'Learn Home', 'শেখা হোম', 'All word, sentence and grammar tools.', 'learn home tools শেখা', true),
  f('/learn/vocabulary', 'learn', 'Vocabulary (Word Meanings)', 'শব্দের অর্থ', 'IELTS words with Bangla meanings and review.', 'vocabulary vocab word meaning words bangla meaning flashcards শব্দ অর্থ শব্দভান্ডার'),
  f('/learn/synonyms', 'learn', 'Synonyms (Same-Meaning Words)', 'সমার্থক শব্দ', 'Paraphrase groups: same meaning, different words.', 'synonym synonyms paraphrase thesaurus word meaning same meaning alternative words সমার্থক শব্দ অর্থ'),
  f('/learn/sentence-structures', 'learn', 'Sentence Structures', 'বাক্যের গঠন', '440 sentence patterns, punctuation and typing drills.', 'sentence structures grammar complex conditional passive punctuation capital full stop typing বাক্য গঠন'),
  f('/learn/phrases', 'learn', 'Useful Phrases', 'দরকারি বাক্যাংশ', 'Ready phrases for essays and speaking.', 'useful phrases phrase packs essay speaking expressions বাক্যাংশ'),
  f('/learn/idioms', 'learn', 'Idioms', 'ইডিয়ম', 'Natural expressions for Speaking.', 'idioms idiom expressions speaking ইডিয়ম'),
  f('/learn/collocations', 'learn', 'Word Pairs (Collocations)', 'শব্দজোড়', 'Words that naturally go together.', 'collocations word pairs academic pairings শব্দজোড়'),
  f('/learn/grammar', 'learn', 'Grammar Rules', 'ব্যাকরণ', 'Grammar rules with error drills.', 'grammar rules tense clause passive conditional ব্যাকরণ'),
  f('/learn/spelling', 'learn', 'Spelling Practice', 'বানান অনুশীলন', 'Listen and type the correct spelling.', 'spelling dictation listen type words বানান'),
  f('/learn/shadowing', 'learn', 'Pronunciation & Shadowing', 'উচ্চারণ অনুশীলন', 'Listen and repeat to sound natural.', 'shadowing pronunciation accent voice studio speak aloud উচ্চারণ'),
  f('/learn/model-answers', 'learn', 'Model Answers', 'মডেল উত্তর', 'High-band sample essays, explained.', 'model answers sample essay band 9 examples মডেল উত্তর নমুনা'),
  f('/learn/band-descriptors', 'learn', 'How Bands Are Marked', 'ব্যান্ড কীভাবে দেওয়া হয়', 'What examiners look for at each band.', 'band descriptors marking criteria rubric score ব্যান্ড নম্বর'),
  f('/learn/slide-guide', 'learn', 'Visual Lessons', 'ছবিসহ পাঠ', 'Short visual lessons on key skills.', 'visual slide guide lessons ছবি পাঠ'),
  f('/learn/task1-visualizer', 'learn', 'Task 1 Chart Practice', 'Task 1 চার্ট অনুশীলন', 'Understand graphs, tables and processes.', 'task 1 visualizer chart graph table process চার্ট'),
  f('/learn/argument-matrix', 'learn', 'Task 2 Idea Planner', 'Task 2 আইডিয়া প্ল্যানার', 'Plan essay ideas before you write.', 'task 2 argument matrix idea planner essay plan আইডিয়া'),

  // ---- Progress ---------------------------------------------------
  f('/progress', 'progress', 'My Progress', 'আমার অগ্রগতি', 'Band journey map, estimate, streak, readiness and share card.', 'progress band estimate readiness streak journey map band journey share card অগ্রগতি যাত্রা ব্যান্ড যাত্রা শেয়ার কার্ড', true),
  f('/progress/analytics', 'progress', 'My Results & Charts', 'আমার ফলাফল ও চার্ট', 'Scores and weak areas over time.', 'analytics results charts scores weak areas ফলাফল চার্ট'),
  f('/progress/history', 'progress', 'Past Practice', 'আগের অনুশীলন', 'Everything you practised before.', 'history past practice attempts আগের অনুশীলন'),
  f('/progress/mistakes', 'progress', 'Mistake Vault (Review Errors)', 'ভুলের খাতা', 'Fight the mistake monster: review and fix your past mistakes.', 'mistake vault errors review wrong answers monster fight battle ভুল সংশোধন দানব যুদ্ধ'),
  f('/progress/calendar', 'progress', 'Study Calendar', 'পড়ার ক্যালেন্ডার', 'Your study days and streak.', 'calendar streak study days ক্যালেন্ডার'),
  f('/progress/badges', 'progress', 'Badges & Rewards', 'ব্যাজ ও পুরস্কার', 'Achievements you earned with Barnaby.', 'badges rewards achievements barnaby ব্যাজ পুরস্কার'),
  f('/progress/community', 'progress', 'Share Report & Friends', 'রিপোর্ট শেয়ার ও বন্ধু', 'Share a progress card or report with teacher or family.', 'community friends share report pdf teacher share card progress card রিপোর্ট শেয়ার অগ্রগতি কার্ড'),

  // ---- Account & Help --------------------------------------------
  f('/profile', 'account', 'My Profile', 'আমার প্রোফাইল', 'Your name, target band and exam date.', 'profile account target band exam date প্রোফাইল', true),
  f('/profile/details', 'account', 'My Details', 'আমার তথ্য', 'Edit your name, target and exam date.', 'profile details candidate edit name তথ্য'),
  f('/profile/settings', 'account', 'Settings, Voice & Install', 'সেটিংস, ভয়েস ও ইনস্টল', 'Voice, Barnaby, reminders, theme and install the app.', 'settings voice accent barnaby reminders notifications theme dark mode install app pwa offline home screen সেটিংস ইনস্টল'),
  f('/profile/subscription', 'account', 'Free Plan', 'ফ্রি প্ল্যান', 'Everything is free right now. No payment.', 'free plan subscription price payment premium ফ্রি'),
  f('/support', 'account', 'Help & Support', 'সাহায্য', 'Contact us or read common answers.', 'help support contact problem সাহায্য'),
  f('/privacy', 'account', 'Privacy Policy', 'গোপনীয়তা নীতি', 'How your data is used.', 'privacy policy data গোপনীয়তা'),
  f('/terms', 'account', 'Terms of Service', 'সেবার শর্ত', 'Rules for using BandSprint.', 'terms service rules শর্ত')
];

export const featureByPath = (path: string): FeatureEntry | undefined =>
  FEATURE_CATALOG.find((entry) => entry.path === path);

export const featuresInGroup = (group: FeatureGroupId): FeatureEntry[] =>
  FEATURE_CATALOG.filter((entry) => entry.group === group);

/** Finder cards: every feature once; hub landings are group headers. */
export const FINDER_FEATURES: FeatureEntry[] = FEATURE_CATALOG.filter((entry) => !entry.hub);

const normalize = (value: string): string =>
  value.toLowerCase().replace(/[·—–/()&,.-]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Ranked feature search for ⌘K and the home finder. Every query
 * token must match; exact label/keyword phrases rank first, so
 * "word meaning" surfaces Vocabulary + Synonyms and "sentence"
 * surfaces Sentence Structures before Grammar.
 */
export function searchFeatures(query: string, limit = 24): FeatureEntry[] {
  const q = normalize(query);
  if (!q) return [];
  const tokens = q.split(' ').filter(Boolean);
  const scored: Array<{ entry: FeatureEntry; score: number }> = [];
  for (const entry of FEATURE_CATALOG) {
    const label = normalize(entry.label);
    const haystack = normalize(
      `${entry.label} ${entry.bangla} ${entry.description} ${entry.keywords} ${entry.path}`
    );
    if (!tokens.every((token) => haystack.includes(token))) continue;
    let score = 0;
    if (label === q) score += 100;
    if (label.startsWith(q)) score += 60;
    if (label.includes(q)) score += 40;
    if (normalize(entry.keywords).includes(q)) score += 35;
    if (normalize(entry.bangla).includes(q)) score += 30;
    for (const token of tokens) {
      if (label.includes(token)) score += 8;
      if (normalize(entry.keywords).includes(token)) score += 4;
    }
    if (entry.hub) score -= 5;
    scored.push({ entry, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.entry.label.localeCompare(b.entry.label))
    .slice(0, limit)
    .map((item) => item.entry);
}
