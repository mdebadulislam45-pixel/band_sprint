export interface QuestionItem {
  id: number;
  section: 'listening' | 'reading';
  type: string;
  prompt: string;
  options?: string[];
  correctAnswer: string;
  acceptableAnswers?: string[];
  explanation: string;
  passage?: 1 | 2 | 3;
}

export interface ListeningSectionDetail {
  sectionNumber: 1 | 2 | 3 | 4;
  title: string;
  isAvailable: boolean;
  script?: string;
  missingReason?: string;
}

export interface MockExamSet {
  id: string;
  title: string;
  source: string;
  badge: string;
  level: string; // e.g. 'B1-B2', 'B2', 'B2-C1', 'C1'
  format: 'Academic' | 'General Training';
  listeningTitle: string;
  listeningScript: string;
  listeningSections?: Record<1 | 2 | 3 | 4, ListeningSectionDetail>;
  audioSrc?: string;
  readingTitle: string;
  readingPassage: string;
  writingPrompt: string;
  task1Type?: 'chart' | 'table' | 'process' | 'letter' | 'map';
  task1Prompt?: string;
  task1Model?: string;
  modelEssay: string;
  questions: QuestionItem[];
}

export interface SpeakingTopicSet {
  id: string;
  topicName: string;
  part1Questions: {
    question: string;
    examinerTip: string;
  }[];
  part2CueCard: {
    prompt: string;
    bulletPoints: string[];
    followUp: string;
    examinerTip: string;
  };
  part3Questions: {
    question: string;
    examinerTip: string;
  }[];
}
