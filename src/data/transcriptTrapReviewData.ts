export interface TranscriptTurn {
  id: string;
  speaker: string;
  accent: 'en-GB' | 'en-AU' | 'en-CA';
  text: string;
  timestampLabel: string;
}

export interface TranscriptQuestionReview {
  qNumber: number;
  prompt: string;
  userWrongDistractor: string;
  correctAnswer: string;
  linkedTurnId: string;
  trapType: string;
  explanationEn: string;
  explanationBn: string;
}

export interface TranscriptReviewSet {
  id: string;
  title: string;
  sectionLabel: string;
  turns: TranscriptTurn[];
  questions: TranscriptQuestionReview[];
}

export const TRANSCRIPT_TRAP_REVIEW_SETS: TranscriptReviewSet[] = [
  {
    id: 'tr_set_housing',
    title: 'Student Accommodation & Utility Inquiry',
    sectionLabel: 'Section 1 · Self-Correction & Number Traps',
    turns: [
      {
        id: 't1',
        speaker: 'Agent (UK)',
        accent: 'en-GB',
        timestampLabel: '00:12',
        text: 'Good morning, Greenfield Lettings. Yes, the two-bedroom flat near Elm Park is still open. The rent used to be £790, though the landlord reduced it last week to £745 per month excluding electricity.'
      },
      {
        id: 't2',
        speaker: 'Student (AU)',
        accent: 'en-AU',
        timestampLabel: '00:28',
        text: 'That sounds great! Is the deposit equal to one month’s rent? My friend mentioned it might be £800.'
      },
      {
        id: 't3',
        speaker: 'Agent (UK)',
        accent: 'en-GB',
        timestampLabel: '00:36',
        text: 'No, it’s actually a flat £650 refundable deposit. And if you want a viewing, I originally had Thursday free, wait—sorry, Thursday is booked by a plumber. Let’s lock in Friday at 3:15 pm instead.'
      },
      {
        id: 't4',
        speaker: 'Student (AU)',
        accent: 'en-AU',
        timestampLabel: '00:54',
        text: 'Friday 3:15 works! Should I park on River Road?'
      },
      {
        id: 't5',
        speaker: 'Agent (UK)',
        accent: 'en-GB',
        timestampLabel: '01:02',
        text: 'River Road is permit-only until 6 pm. Use the free bay behind the post office on Station Avenue—it’s spelled S-T-A-T-I-O-N.'
      }
    ],
    questions: [
      {
        qNumber: 1,
        prompt: 'Current monthly rent (excluding electricity)',
        userWrongDistractor: '£790',
        correctAnswer: '£745',
        linkedTurnId: 't1',
        trapType: 'Old Price Distractor',
        explanationEn: '£790 is the *previous* rent mentioned first. Listen for the signal “reduced it last week to”.',
        explanationBn: '£790 হলো আগের ভাড়া। “reduced it last week to” সংকেতটির পরের £745 হলো সঠিক উত্তর।'
      },
      {
        qNumber: 2,
        prompt: 'Refundable security deposit',
        userWrongDistractor: '£800',
        correctAnswer: '£650',
        linkedTurnId: 't3',
        trapType: 'Speaker Guess Refuted',
        explanationEn: 'The student guesses £800, which the agent immediately rejects with “No, it’s actually a flat £650.”',
        explanationBn: 'ছাত্রটি £800 অনুমান করলেও এজেন্ট সরাসরি তা বাতিল করে £650 বলে।'
      },
      {
        qNumber: 3,
        prompt: 'Confirmed viewing day',
        userWrongDistractor: 'Thursday',
        correctAnswer: 'Friday',
        linkedTurnId: 't3',
        trapType: 'Self-Correction Trap',
        explanationEn: 'Classic IELTS pivot: “wait—sorry, Thursday is booked... Let’s lock in Friday.”',
        explanationBn: '“wait—sorry” শুনেই সতর্ক হোন! Thursday বাতিল করে চূড়ান্ত করা হয়েছে Friday।'
      },
      {
        qNumber: 4,
        prompt: 'Street with free visitor parking',
        userWrongDistractor: 'River Road',
        correctAnswer: 'Station Avenue',
        linkedTurnId: 't5',
        trapType: 'Restriction Warning',
        explanationEn: 'River Road requires a permit until 6 pm. The free bay is on Station Avenue.',
        explanationBn: 'River Road-এ পারমিট লাগে; বিনামূল্যের পার্কিং হলো Station Avenue-তে।'
      }
    ]
  },
  {
    id: 'tr_set_seminar',
    title: 'University Field Trip & Equipment Briefing',
    sectionLabel: 'Section 3 · Academic Discussion Distractors',
    turns: [
      {
        id: 's1',
        speaker: 'Dr. Patel (UK)',
        accent: 'en-GB',
        timestampLabel: '00:18',
        text: 'For the coastal geology trip, please bring waterproof boots. The department will supply hard hats and compasses, though unlike last year we can no longer lend out thermal flasks.'
      },
      {
        id: 's2',
        speaker: 'Hannah (CA)',
        accent: 'en-CA',
        timestampLabel: '00:34',
        text: 'Got it! Do we submit our field notes as a printed booklet like in Semester 1?'
      },
      {
        id: 's3',
        speaker: 'Dr. Patel (UK)',
        accent: 'en-GB',
        timestampLabel: '00:42',
        text: 'Actually, we’ve moved to a single uploaded PDF by next Wednesday—not Tuesday, as the syllabus draft printed.'
      },
      {
        qTurn: true,
        id: 's4',
        speaker: 'Dr. Patel (UK)',
        accent: 'en-GB',
        timestampLabel: '00:55',
        text: 'Oh, and keep the bibliography to a maximum of 12 sources. Quality matters more than padding it to 20.'
      } as TranscriptTurn
    ],
    questions: [
      {
        qNumber: 1,
        prompt: 'Item students must bring themselves (no longer lent)',
        userWrongDistractor: 'compasses',
        correctAnswer: 'thermal flasks',
        linkedTurnId: 's1',
        trapType: 'Negation Shift (“no longer”)',
        explanationEn: 'Hard hats and compasses are provided; thermal flasks are the item *no longer* lent out.',
        explanationBn: 'Hard hats ও compasses বিভাগ দেবে, কিন্তু “no longer lend out” বলেছে thermal flasks-এর কথা।'
      },
      {
        qNumber: 2,
        prompt: 'Updated submission deadline day',
        userWrongDistractor: 'Tuesday',
        correctAnswer: 'Wednesday',
        linkedTurnId: 's3',
        trapType: 'Syllabus Correction',
        explanationEn: 'The printed draft said Tuesday, but the speaker overrides it to “next Wednesday”.',
        explanationBn: 'সিলেবাসে Tuesday লেখা থাকলেও স্পিকার সংশোধন করে Wednesday বলেছেন।'
      },
      {
        qNumber: 3,
        prompt: 'Maximum number of bibliography sources',
        userWrongDistractor: '20',
        correctAnswer: '12',
        linkedTurnId: 's4',
        trapType: 'Contrast Distractor',
        explanationEn: '“20” is mentioned as unnecessary padding; the strict cap is 12 sources.',
        explanationBn: '20টি সোর্সকে অপ্রয়োজনীয় বলা হয়েছে; সর্বোচ্চ সীমা 12।'
      }
    ]
  }
];
