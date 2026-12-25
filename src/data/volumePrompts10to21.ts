export interface VolumeCompanionPrompts {
  volume: number;
  year: number;
  /**
   * These are standalone prompts grouped by a practice-set number. They were
   * not written as one coherent exam paper and must not be presented as one:
   * the Writing Task 1, Task 2 and Speaking cue card for a given volume are
   * unrelated drills.
   */
  composition: 'standalone_drills';
  compositionNotice: string;
  writingTask1Academic: string;
  writingTask1General: string;
  writingTask2: string;
  speakingPart2CueCard: string;
  speakingPart2Bullets: string[];
}

const VOLUME_PROMPT_MAP: Record<
  number,
  Omit<VolumeCompanionPrompts, 'volume' | 'year' | 'composition' | 'compositionNotice'>
> = {
  21: {
    writingTask1Academic:
      'Compare household electricity sources (solar, wind, hydro, gas) across three coastal cities between 2015 and 2025.',
    writingTask1General:
      'Write a formal letter to your city council requesting safer bicycle lanes along your daily commute.',
    writingTask2:
      'Remote work gives employees greater freedom, yet some argue it weakens mentorship and innovation. Discuss both views and give your opinion.',
    speakingPart2CueCard: 'Describe a useful digital tool that simplified your daily routine.',
    speakingPart2Bullets: [
      'what the tool is and how you found it',
      'how often you use it',
      'what problem it solved for you',
      'and explain why you would recommend it to others',
    ],
  },
  20: {
    writingTask1Academic:
      'Summarize the process diagram illustrating how municipal food waste is converted into biogas and compost.',
    writingTask1General:
      'Write a letter to a hotel manager praising a helpful staff member while noting a minor issue with your invoice.',
    writingTask2:
      'Public universities should prioritize practical vocational training over purely theoretical research. To what extent do you agree or disagree?',
    speakingPart2CueCard: 'Describe a neighborhood place where you enjoy relaxing or studying.',
    speakingPart2Bullets: [
      'where it is located',
      'what it looks like',
      'what you usually do there',
      'and explain why it feels special to you',
    ],
  },
  19: {
    writingTask1Academic:
      'Analyze two bar charts showing average weekly hours spent reading print books versus e-books by age group.',
    writingTask1General:
      'Write a letter to your landlord reporting a recurring plumbing leak and proposing convenient repair times.',
    writingTask2:
      'Urban traffic congestion can only be solved by restricting private cars rather than building wider roads. Do you agree or disagree?',
    speakingPart2CueCard: 'Describe a practical skill you learned from a family member or colleague.',
    speakingPart2Bullets: [
      'what the skill was',
      'who taught you',
      'how difficult it was at first',
      'and explain how it helps you today',
    ],
  },
  18: {
    writingTask1Academic:
      'Describe a map comparing a university campus layout in 2010 with its expanded green spaces in 2024.',
    writingTask1General:
      'Write a letter applying to volunteer at a local science museum during weekends.',
    writingTask2:
      'Automation will create more rewarding jobs than it eliminates over the coming decades. Discuss both perspectives.',
    speakingPart2CueCard: 'Describe a journey that did not go as planned.',
    speakingPart2Bullets: [
      'where you were travelling',
      'what caused the delay or change',
      'how you solved the situation',
      'and explain what you learned from it',
    ],
  },
  17: {
    writingTask1Academic:
      'Summarize a table presenting international student enrolment percentages across five faculties from 2012 to 2022.',
    writingTask1General:
      'Write a letter to a friend apologizing for missing their celebration and inviting them to dinner.',
    writingTask2:
      'Advertising aimed at children should be strictly regulated because it shapes unhealthy spending and eating habits. Give your opinion.',
    speakingPart2CueCard: 'Describe a book or article that changed how you think about a topic.',
    speakingPart2Bullets: [
      'what it was about',
      'when you read it',
      'what idea surprised you most',
      'and explain why it influenced you',
    ],
  },
  16: {
    writingTask1Academic:
      'Compare line graph trends in urban recycling rates for glass, paper, aluminium, and plastics over twenty years.',
    writingTask1General:
      'Write a letter to your employer requesting two days of flexible leave to attend a professional seminar.',
    writingTask2:
      'Some people believe historic buildings should be preserved at all costs, while others prefer replacing them with modern housing. Discuss both views.',
    speakingPart2CueCard: 'Describe a piece of good advice someone gave you before an important event.',
    speakingPart2Bullets: [
      'who gave the advice',
      'what the event was',
      'what the advice suggested',
      'and explain how it helped you succeed',
    ],
  },
  15: {
    writingTask1Academic:
      'Explain a flowchart showing how desalinated seawater is filtered, mineralized, and distributed to households.',
    writingTask1General:
      'Write a letter to an airline customer service team regarding damaged luggage from a recent flight.',
    writingTask2:
      'Libraries are still essential community institutions even though most books and journals are available online. Do you agree or disagree?',
    speakingPart2CueCard: 'Describe an outdoor activity you would like to try for the first time.',
    speakingPart2Bullets: [
      'what the activity is',
      'where you could do it',
      'what equipment or training it requires',
      'and explain why it appeals to you',
    ],
  },
  14: {
    writingTask1Academic:
      'Compare pie charts illustrating household water usage across four regions during summer and winter months.',
    writingTask1General:
      'Write a letter thanking a former teacher for helping you prepare for university applications.',
    writingTask2:
      'Countries should invest more heavily in high-speed rail networks than in expanding domestic airports. To what extent do you agree?',
    speakingPart2CueCard: 'Describe a memorable meal you shared with friends or relatives.',
    speakingPart2Bullets: [
      'what the occasion was',
      'where you ate',
      'what dishes you enjoyed',
      'and explain why you still remember it',
    ],
  },
  13: {
    writingTask1Academic:
      'Describe changes shown in two maps of a harbour town before and after a new ferry terminal and promenade opened.',
    writingTask1General:
      'Write a letter to a gym manager suggesting improvements to evening equipment maintenance.',
    writingTask2:
      'Working shorter four-day weeks improves both mental health and workplace productivity. Discuss both sides and share your view.',
    speakingPart2CueCard: 'Describe a time you helped a stranger or neighbour solve a problem.',
    speakingPart2Bullets: [
      'who needed help',
      'what the problem was',
      'how you assisted them',
      'and explain how you felt afterwards',
    ],
  },
  12: {
    writingTask1Academic:
      'Summarize bar chart data comparing average commuting times by train, bus, car, and bicycle in four metropolitan areas.',
    writingTask1General:
      'Write a letter inviting a visiting colleague to stay at your apartment and outlining local transport options.',
    writingTask2:
      'Schools should teach basic financial literacy alongside traditional academic subjects. To what extent do you agree or disagree?',
    speakingPart2CueCard: 'Describe a public event or festival you attended recently.',
    speakingPart2Bullets: [
      'what the event celebrated',
      'who you went with',
      'what activities stood out',
      'and explain whether you would go again',
    ],
  },
  11: {
    writingTask1Academic:
      'Compare line graph projections for global coffee, tea, and cocoa production volumes over a fifteen-year span.',
    writingTask1General:
      'Write a letter to a library director proposing extended opening hours during final exam season.',
    writingTask2:
      'International tourism brings vital revenue to local economies, yet often damages fragile environments. Discuss both effects and propose solutions.',
    speakingPart2CueCard: 'Describe an object you keep because it reminds you of an important memory.',
    speakingPart2Bullets: [
      'what the object is',
      'how you got it',
      'where you keep it',
      'and explain why it is meaningful',
    ],
  },
  10: {
    writingTask1Academic:
      'Describe a table showing average annual rainfall and sunshine hours across six tourist destinations.',
    writingTask1General:
      'Write a letter recommending a reliable coworker for a team leadership promotion.',
    writingTask2:
      'Young adults today face greater career uncertainty than previous generations, yet also enjoy far wider opportunities. Discuss both views.',
    speakingPart2CueCard: 'Describe a website or course that helped you improve your English.',
    speakingPart2Bullets: [
      'what it offers',
      'how you practiced with it',
      'which skill improved most',
      'and explain why you found it effective',
    ],
  },
};

export function getVolumeCompanionPrompts(volume: number): VolumeCompanionPrompts {
  const safeVol = Math.max(10, Math.min(21, Math.round(volume)));
  return {
    volume: safeVol,
    year: 2005 + safeVol,
    composition: 'standalone_drills',
    compositionNotice:
      'Standalone practice prompts grouped by set number — not one coherent exam paper. The Task 1, Task 2 and Speaking prompts for a set are unrelated drills.',
    ...VOLUME_PROMPT_MAP[safeVol],
  };
}
