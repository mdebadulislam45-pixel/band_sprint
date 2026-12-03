import { SPEAKING_TOPIC_BANK } from '../data/mockExams';
import {
  PART_1_SPEAKING_BANK,
  PART_3_DISCUSSION_BANK
} from '../data/speakingComprehensiveBank';
import { AcousticTelemetry, SpeakingAnswerRecord, SpeakingPart } from '../types/speakingTypes';

export const SPEAKING_PART1_DURATION_SEC = 300; // 4-5 minute interview window (5:00 cap)
export const SPEAKING_PART2_PREP_SEC = 60; // Examiner-controlled 1-minute preparation timer
export const SPEAKING_PART2_TALK_SEC = 120; // 2-minute talk automatically stopped by examiner
export const SPEAKING_PART3_DURATION_SEC = 300; // 4-5 minute two-way discussion window (5:00 cap)

export const SPEAKING_HUMAN_EXAMINER_DISCLOSURE =
  'Real IELTS Speaking is a face-to-face interview with a human examiner — never a computer exam.';

export interface SpeakingModeQuestion {
  id: string;
  part: SpeakingPart;
  topic: string;
  question: string;
  examinerTip: string;
  sampleAnswer: string;
  keyPhrases: string[];
}

export interface SpeakingModeCueCard {
  id: string;
  topic: string;
  prompt: string;
  bulletPoints: string[];
  followUp?: string;
  examinerTip: string;
  sampleOutline: string[];
  sampleAnswer: string;
  keyPhrases: string[];
}

export interface SpeakingModeSet {
  id: string;
  title: string;
  topicName: string;
  part1Questions: SpeakingModeQuestion[];
  part2CueCard: SpeakingModeCueCard;
  part3Questions: SpeakingModeQuestion[];
}

interface SampleEntry {
  sampleAnswer: string;
  keyPhrases: string[];
}

const QUESTION_SAMPLE_BANK: Record<string, SampleEntry> = {
  // -------- SET 1: TECHNOLOGY --------
  'Do you use any smart devices or applications to organise your daily schedule?': {
    sampleAnswer:
      'To be honest, I rely heavily on a digital calendar synced across my laptop and smartphone. Each morning I block out focused study slots and colour-code urgent deadlines, which keeps my workload manageable and prevents last-minute rushes.',
    keyPhrases: ['rely heavily on', 'block out focused slots', 'keeps my workload manageable']
  },
  'What kind of technological changes have taken place in your home over the last five years?': {
    sampleAnswer:
      'Quite a few practical upgrades have occurred at home recently. We switched from sluggish broadband to high-speed fibre internet and added energy-efficient smart plugs, which has made remote work far smoother and noticeably cut our monthly electricity usage.',
    keyPhrases: ['practical upgrades', 'high-speed fibre', 'noticeably cut usage']
  },
  'Do you currently work, or are you a student?': {
    sampleAnswer:
      'At the moment I am a final-year university student, though I also take on part-time project work. Juggling lectures alongside client deadlines is demanding at times, yet it has taught me how to prioritise tasks realistically.',
    keyPhrases: ['final-year student', 'juggling lectures alongside deadlines', 'prioritise realistically']
  },
  'What is your primary academic major or professional role?': {
    sampleAnswer:
      'I specialise in computer engineering with a particular focus on data systems. What appeals to me most is turning raw statistical patterns into reliable tools that everyday teams can use without technical friction.',
    keyPhrases: ['specialise in', 'particular focus on', 'without technical friction']
  },
  'Describe a useful electronic device or application you could not live without.': {
    sampleAnswer:
      'An application that has genuinely become indispensable in my daily routine is a cloud-based note and task organiser called Notion. I first installed it around two years ago during exam season because scattered paper notebooks and browser tabs were slowing me down. At present, I open it every single morning over coffee to check my study schedule, archive lecture summaries, and track long-term reading goals. Unlike basic reminder apps, it lets me link research articles directly to weekly checklists, which saves me hours of searching. Honestly, without it my academic workflow would feel noticeably more fragmented, as it keeps every commitment visible in one calm workspace.',
    keyPhrases: ['genuinely become indispensable', 'scattered notebooks', 'calm workspace']
  },
  'To what extent do you believe autonomous artificial intelligence might displace white-collar professionals in the coming decade?': {
    sampleAnswer:
      'While autonomous software will undoubtedly absorb repetitive clerical workflows—such as drafting standard compliance summaries or triaging routine queries—I doubt it will make human professionals redundant wholesale. Complex roles demand contextual judgement, ethical accountability, and client trust, which algorithms still cannot replicate reliably. Consequently, the workforce is far more likely to shift toward human-AI collaboration rather than wholesale displacement.',
    keyPhrases: ['absorb repetitive workflows', 'ethical accountability', 'human-AI collaboration']
  },
  'Do older generations face unfair digital exclusion in contemporary cashless societies?': {
    sampleAnswer:
      'Yes, there is a genuine risk of digital marginalisation whenever essential civic or banking services move exclusively online. Older residents who grew up with face-to-face counter service can feel stranded by multi-factor logins or cramped mobile interfaces. Unless municipalities keep in-person support desks alongside user-friendly digital tutorials, rapid modernisation ends up sidelining senior citizens unfairly.',
    keyPhrases: ['digital marginalisation', 'face-to-face counter service', 'sidelining senior citizens']
  },
  'Will the proliferation of autonomous artificial intelligence permanently dismantle traditional white-collar professions?': {
    sampleAnswer:
      'Rather than dismantling entire professions overnight, generative and autonomous tools are reshaping the skill mix required within them. Routine drafting and data reconciliation will shrink, yet demand for strategic oversight, nuanced negotiation, and domain verification is likely to expand. Professionals who adapt by auditing AI outputs effectively will remain in high demand.',
    keyPhrases: ['reshaping the skill mix', 'strategic oversight', 'domain verification']
  },
  'From an economic standpoint, what ethical protocols must be codified before permitting algorithms to take high-stakes clinical or judicial actions?': {
    sampleAnswer:
      'First and foremost, mandatory algorithmic audits and transparent audit trails must be legally enforceable so decisions can be appealed meaningfully. Economically speaking, liability frameworks also need clarity—hospitals or courts cannot outsource moral responsibility to opaque vendor software. Without strict bias testing across diverse populations, automated triage risks compounding systemic unfairness at scale.',
    keyPhrases: ['transparent audit trails', 'outsource moral responsibility', 'compounding systemic unfairness']
  },

  // -------- SET 2: ENVIRONMENT --------
  'Are there many parks or public gardens near where you live?': {
    sampleAnswer:
      'Fortunately, yes—there is a leafy neighbourhood park roughly ten minutes on foot from my apartment. It features shaded walking paths and a small pond, so local families and joggers gather there almost every evening to unwind.',
    keyPhrases: ['leafy neighbourhood park', 'on foot', 'gather to unwind']
  },
  'Do you make a conscious effort to recycle household waste?': {
    sampleAnswer:
      'I certainly try to be consistent about it. At home we separate dry cardboard, glass jars, and food scraps into dedicated bins, and I carry a reusable canvas tote whenever shopping so single-use plastic bags rarely enter the kitchen.',
    keyPhrases: ['separate into dedicated bins', 'reusable canvas tote', 'single-use plastic']
  },
  'Where is your hometown located?': {
    sampleAnswer:
      'My hometown is situated in the central delta region, roughly two hours south of the capital by train. Because it sits near a major river bend, agriculture and bustling riverside markets have shaped daily life there for generations.',
    keyPhrases: ['situated in', 'river bend', 'shaped daily life for generations']
  },
  'What do you like most about living in your hometown?': {
    sampleAnswer:
      'What I appreciate most is the strong sense of community spirit paired with affordable local markets. Even though traffic has grown brisker recently, neighbours still greet each other by name and look out for elderly residents.',
    keyPhrases: ['community spirit', 'affordable local markets', 'look out for residents']
  },
  'Describe an environmental law or initiative you think governments should introduce.': {
    sampleAnswer:
      'One practical regulation I strongly believe municipal governments should introduce is an Extended Producer Responsibility mandate paired with a refundable deposit scheme on plastic and aluminium beverage containers. Right now, millions of single-use bottles still end up clogging storm drains and urban waterways simply because disposal carries zero direct cost to manufacturers or consumers. Under this policy, beverage companies would fund reverse-vending collection kiosks inside supermarkets and transit stations, while shoppers pay a small refundable deposit that they reclaim immediately upon returning clean containers. Countries that have piloted similar deposit systems routinely recover over eighty percent of packaging waste within just a few years. Beyond cutting visible street litter dramatically, this measure would feed high-grade recycled resin back into domestic manufacturing and raise genuine civic awareness about circular consumption.',
    keyPhrases: ['Extended Producer Responsibility', 'clogging storm drains', 'circular consumption']
  },
  'Should individual citizens or multinational corporations bear the primary financial burden of carbon emission reduction?': {
    sampleAnswer:
      'While conscientious consumer habits certainly reinforce greener norms, multinational corporations ought to shoulder the overwhelming share of abatement costs. Industrial supply chains, power generation, and freight logistics account for the vast majority of greenhouse emissions, whereas individual households have limited leverage over national grid choices. Carbon pricing on high-emitting producers drives far faster structural innovation.',
    keyPhrases: ['overwhelming share', 'abatement costs', 'structural innovation']
  },
  'Why do you think some people remain indifferent to international climate summits?': {
    sampleAnswer:
      'A primary driver is summit fatigue combined with a perceived gap between ambitious pledges and tangible local action. When headlines repeatedly announce lofty targets for decades ahead while household energy bills rise today, ordinary citizens can understandably grow cynical. Grounding climate policy in visible community benefits—like cleaner urban air or lower transit fares—rebuilds public engagement.',
    keyPhrases: ['summit fatigue', 'ambitious pledges vs tangible action', 'rebuilds public engagement']
  },
  'What responsibility do contemporary citizens bear toward preserving architectural heritage that holds complex historical connotations?': {
    sampleAnswer:
      'Contemporary societies have a duty to preserve historic architecture not to sanitise the past, but to maintain honest public education. Turning contested landmarks into contextualised civic museums allows younger generations to examine both architectural craftsmanship and difficult historical truths transparently rather than erasing physical evidence.',
    keyPhrases: ['sanitise the past', 'contextualised civic museums', 'physical evidence']
  },
  'Do formal institutional training courses provide more value than informal peer-to-peer mentorship?': {
    sampleAnswer:
      'They serve complementary purposes rather than competing directly. Structured institutional courses build rigorous theoretical foundations and recognised credentials, whereas peer-to-peer mentorship accelerates practical judgement through candid troubleshooting of real mistakes. Combining both yields well-rounded competence.',
    keyPhrases: ['complementary purposes', 'rigorous theoretical foundations', 'candid troubleshooting']
  },

  // -------- SET 3: EDUCATION --------
  'What subjects did you find most engaging when you were in secondary school?': {
    sampleAnswer:
      'Looking back, modern history and biology stood out above everything else. History felt like detective work whenever we debated primary letters and treaties, while biology labs gave us hands-on insight into how living ecosystems stay in balance.',
    keyPhrases: ['stood out above everything else', 'primary letters', 'hands-on insight']
  },
  'Do you prefer studying alone in quiet environments or collaborating with peers?': {
    sampleAnswer:
      'I tend to favour solitary study during the first stage of learning because uninterrupted silence lets me absorb dense texts properly. Once I grasp the core framework, though, discussing tricky problem sets with two or three classmates exposes blind spots immediately.',
    keyPhrases: ['favour solitary study', 'uninterrupted silence', 'exposes blind spots']
  },
  'Describe a teacher or mentor who had a profound influence on your life.': {
    sampleAnswer:
      'An educator who shaped my confidence decisively was Mr. Rahman, my secondary-school English literature and debate teacher. I first joined his afternoon seminar when I was sixteen and deeply hesitant about speaking up in front of peers. Rather than lecturing from notes or marking essays solely with red-ink corrections, he asked probing follow-up questions and challenged every student to defend an original viewpoint with textual evidence. I vividly remember preparing for an inter-school debate where my opening draft felt stilted; he stayed behind after class, patiently taught me how to structure counter-arguments crisply, and reminded me that clarity always outshines flashy jargon. That steady encouragement transformed how I approach writing and public speaking even today, teaching me to stay calm under scrutiny and listen closely before responding.',
    keyPhrases: ['shaped my confidence decisively', 'probing follow-up questions', 'clarity outshines jargon']
  },
  'Do you believe university education should focus strictly on vocational job training rather than abstract theoretical philosophy?': {
    sampleAnswer:
      'Restricting universities purely to narrow vocational drills would be short-sighted in a fast-changing economy. Technical toolkits become dated within five years, whereas abstract analytical reasoning, ethical judgement, and clear writing equip graduates to pivot across evolving industries throughout a forty-year career.',
    keyPhrases: ['short-sighted', 'technical toolkits become dated', 'pivot across evolving industries']
  },
  'How has the emergence of open-source online degrees challenged traditional brick-and-mortar universities?': {
    sampleAnswer:
      'Open online programmes have democratised access for working adults and regional students who cannot relocate or afford steep tuition fees. In response, campus universities can no longer rely on passive lecture halls; they increasingly justify their fees through laboratory access, live seminar critique, and collaborative research networks.',
    keyPhrases: ['democratised access', 'passive lecture halls', 'live seminar critique']
  },
  'To what extent should national school curricula focus on philosophical ethics alongside STEM subjects?': {
    sampleAnswer:
      'Integrating applied ethics directly alongside science and coding is increasingly vital. As graduates engineer algorithms, medical technologies, or media platforms affecting millions, understanding civic fairness and unintended harm ensures technical capability is matched by sound moral judgement.',
    keyPhrases: ['applied ethics', 'unintended harm', 'sound moral judgement']
  },

  // -------- SET 4: TRAVEL --------
  'Do you enjoy visiting historical landmarks or do you prefer natural landscapes?': {
    sampleAnswer:
      'Given the choice, I lean toward dramatic natural landscapes such as coastal cliffs or misty hills. Spending a few hours hiking outdoors clears my head far better than queuing inside crowded monument halls, though I still enjoy occasional historic ruins with strong local stories.',
    keyPhrases: ['lean toward', 'clears my head', 'queuing inside crowded halls']
  },
  'What is the most memorable mode of transport you have experienced while traveling?': {
    sampleAnswer:
      'By far the most unforgettable ride was a slow scenic coastal train through southern hills at sunrise. Watching terraced green fields and quiet fishing harbours glide past from an open carriage window made the journey itself far richer than arriving quickly by plane.',
    keyPhrases: ['unforgettable ride', 'terraced green fields', 'journey itself far richer']
  },
  'What is your favourite season of the year, and why?': {
    sampleAnswer:
      'Autumn is easily my favourite season because the stifling humidity finally breaks into crisp, comfortable afternoons. You can walk briskly outdoors without exhausting heat, and evenings feel welcoming enough to linger with friends at open-air tea stalls.',
    keyPhrases: ['stifling humidity breaks', 'crisp afternoons', 'linger outdoors']
  },
  'Does overcast or rainy weather influence your emotional state or productivity?': {
    sampleAnswer:
      'Surprisingly, steady rainfall often boosts my concentration when I am working indoors. The muffled ambient sound shuts out street distractions and sets a calm, cosy rhythm for reading—though a full week without sunlight does eventually make me feel sluggish.',
    keyPhrases: ['muffled ambient sound', 'cosy rhythm', 'feel sluggish']
  },
  'Describe a trip or journey that did not go according to plan.': {
    sampleAnswer:
      'Two winters ago I set off on an early-morning mountain trip with two close friends, expecting a straightforward four-hour train ride to a hilltop valley. Halfway through the journey, heavy overnight landslides blocked the single rail track ahead, stranding passengers at a tiny rural junction station with zero onward buses available. Initially we felt frustrated because our guesthouse booking and sunset hike itinerary were unravelling by the hour. Instead of waiting passively for vague updates, we pooled funds with another small group of travellers, hired a licensed local jeep driver familiar with mountain bypass roads, and stopped along the route at a quiet hillside tea house run by an elderly family. Although we arrived five hours behind schedule, watching valley fog drift past over warm spiced tea turned out to be the undisputed highlight of the weekend. That detour taught me to keep itineraries flexible and treat sudden travel hiccups as part of the adventure rather than ruined plans.',
    keyPhrases: ['set off on', 'itinerary unravelling', 'undisputed highlight']
  },
  'Does mass international tourism ultimately erode or preserve authentic local traditions?': {
    sampleAnswer:
      'Mass tourism acts very much as a double-edged sword. On the positive side, visitor revenue finances historic restoration and revives regional crafts that might otherwise vanish economically; on the downside, unchecked commercial pressure often reduces sacred festivals into rushed fifteen-minute photo spectacles for tour buses.',
    keyPhrases: ['double-edged sword', 'finances historic restoration', 'rushed photo spectacles']
  },
  'Do you agree that traveling abroad makes people more open-minded and tolerant?': {
    sampleAnswer:
      'In general, yes—provided travellers step beyond insulated resort bubbles. Navigating unfamiliar customs, language barriers, and alternative social norms first-hand softens cultural stereotypes and fosters genuine humility far more effectively than watching documentaries from home.',
    keyPhrases: ['insulated resort bubbles', 'softens cultural stereotypes', 'genuine humility']
  },
  'How can developing nations strike a delicate equilibrium between promoting foreign tourism and preserving fragile historical landmarks?': {
    sampleAnswer:
      'Governments can introduce timed daily visitor caps and tiered conservation pricing, dedicating foreign entry surcharges directly to structural upkeep and local community guides. Equally important is diverting footfall toward lesser-known regional towns so heritage income spreads broadly without trampling one iconic site.',
    keyPhrases: ['timed daily visitor caps', 'tiered conservation pricing', 'diverting footfall']
  },
  'Do commercial mass-tourism enterprises bring substantive economic empowerment to grassroots local communities?': {
    sampleAnswer:
      'Often a disproportionate share leaks back to multinational hotel chains and foreign booking platforms unless local supply chains are deliberately protected. When policy encourages locally owned homestays, regional food sourcing, and resident guides, however, tourism income strengthens household livelihoods directly.',
    keyPhrases: ['disproportionate share leaks back', 'deliberately protected', 'household livelihoods']
  },

  // -------- SET 5: WORKPLACE --------
  'Do you currently work in a traditional office environment or remotely from home?': {
    sampleAnswer:
      'Right now I work under a hybrid arrangement—three days from my home desk and two days on-site with colleagues. That balance spares me exhausting peak-hour commutes while keeping face-to-face brainstorming effortless during critical project sprints.',
    keyPhrases: ['hybrid arrangement', 'spares peak-hour commutes', 'face-to-face brainstorming']
  },
  'What kinds of professions do you anticipate will become increasingly sought after in your country?': {
    sampleAnswer:
      'Healthcare specialists, clean-energy technicians, and cybersecurity analysts are poised to stay in exceptional demand. As urban grids modernise and digital transactions expand, employers urgently need skilled practitioners who combine technical rigour with hands-on problem-solving.',
    keyPhrases: ['poised to stay in demand', 'combine technical rigour', 'hands-on problem-solving']
  },
  'Describe an ambitious professional project or career milestone you hope to achieve in the future.': {
    sampleAnswer:
      'A major career milestone I aim to reach within the next five years is leading a multidisciplinary product team building accessible educational tools for regional students. To get there responsibly, I will need stronger technical fluency in cloud architecture alongside sharper stakeholder negotiation and project budgeting skills—something I am actively developing through night courses and mentoring junior interns. Of course, steep competition and limited early-stage funding in educational technology present real hurdles, especially when balancing fast user feedback against tight engineering budgets. Nevertheless, reaching that goal carries deep personal meaning for me because quality guidance once changed my own academic trajectory, and scaling affordable preparation tools would create tangible social value well beyond a job title.',
    keyPhrases: ['multidisciplinary product team', 'stakeholder negotiation', 'tangible social value']
  },
  'To what extent has the widespread adoption of telecommuting altered corporate culture and team cohesion?': {
    sampleAnswer:
      'Remote work has improved day-to-day autonomy and widened geographic hiring pools dramatically, yet it has thinned out informal workplace camaraderie. New recruits in particular miss effortless over-the-shoulder mentoring when everything requires a scheduled video call, pushing healthy teams toward deliberate periodic in-person workshops.',
    keyPhrases: ['thinned out camaraderie', 'over-the-shoulder mentoring', 'deliberate workshops']
  },
  'Should national governments mandate a four-day working week to counter occupational burnout?': {
    sampleAnswer:
      'A universal state mandate might strain small retail, hospital, or continuous manufacturing operators whose staffing hours cannot simply compress. Instead, incentivising voluntary four-day pilots in output-driven knowledge sectors allows employers to trim redundant meetings and safeguard mental health without harming essential services.',
    keyPhrases: ['continuous manufacturing operators', 'output-driven sectors', 'trim redundant meetings']
  },
  'How has remote home-office culture impacted the psychological well-being and sedentary habits of global workers?': {
    sampleAnswer:
      'Working from home cuts stressful commuting fatigue and affords family flexibility, yet blurring the boundary between living quarters and workstations often leads to subtle always-on anxiety and fewer incidental daily steps. Establishing clear shut-off rituals and scheduled outdoor walks has become essential for long-term health.',
    keyPhrases: ['blurring the boundary', 'always-on anxiety', 'shut-off rituals']
  },
  'From an economic standpoint, how do differing expectations regarding job security and purpose create tension between younger and older employees?': {
    sampleAnswer:
      'Senior staff frequently value predictable tenure and structured promotion ladders forged in stable corporate eras, whereas younger entrants—facing steeper housing costs and rapid industry churn—prioritise rapid skill portability, transparent values, and flexible schedules. Bridging that gap requires clear performance metrics alongside mutual mentorship across generations.',
    keyPhrases: ['predictable tenure', 'steep industry churn', 'skill portability']
  }
};

export function getSampleAnswerForPrompt(
  questionText: string,
  part: SpeakingPart,
  topic: string
): SampleEntry {
  const exact = QUESTION_SAMPLE_BANK[questionText.trim()];
  if (exact) return exact;

  const lowerQ = questionText.trim().toLowerCase();
  const fuzzyKey = Object.keys(QUESTION_SAMPLE_BANK).find(
    (k) => k.toLowerCase() === lowerQ || lowerQ.includes(k.toLowerCase().slice(0, 32))
  );
  if (fuzzyKey) return QUESTION_SAMPLE_BANK[fuzzyKey];

  const cleanTopic = (topic || 'everyday life').toLowerCase();
  if (part === 1) {
    return {
      sampleAnswer: `To be perfectly honest, ${cleanTopic} plays a fairly noticeable role in my weekly routine. Whenever my schedule permits, I try to approach it thoughtfully because it keeps daily life balanced and gives me a reliable way to unwind alongside study or work commitments.`,
      keyPhrases: ['to be perfectly honest', 'fairly noticeable role', 'keeps daily life balanced']
    };
  }
  if (part === 2) {
    return {
      sampleAnswer: `If I recall clearly, a particularly meaningful experience connected with ${cleanTopic} stands out from a couple of years ago. Initially, I underestimated how much effort and patience the situation would require; however, breaking it down step by step helped me stay composed and achieve a genuinely rewarding outcome. Looking back, that episode taught me practical resilience that still guides how I handle unfamiliar challenges today.`,
      keyPhrases: ['particularly meaningful experience', 'stay composed', 'genuinely rewarding outcome']
    };
  }
  return {
    sampleAnswer: `That is a nuanced issue with valid arguments on both sides. On the one hand, rapid modernisation around ${cleanTopic} can deliver measurable convenience and broader public access; having said that, long-term fairness depends on thoughtful oversight so vulnerable communities are supported rather than left behind.`,
    keyPhrases: ['nuanced issue', 'deliver measurable convenience', 'thoughtful oversight']
  };
}

const DEFAULT_PART2_OUTLINES: Record<string, string[]> = {
  spk_tech: [
    'Opening: Name the app/device briefly and state how long you have relied on it.',
    'Usage & features: Explain how often you open it and 2 specific workflows it simplifies.',
    'Personal impact: Contrast life before vs. after adopting it, using concrete examples.',
    'Wrap-up: Reflect on why it feels indispensable without overstating dependence.'
  ],
  spk_env: [
    'Opening: State the environmental policy clearly in one crisp sentence.',
    'Target problem: Describe the ecological damage it directly addresses with local context.',
    'Enforcement & funding: Explain realistic incentives, penalties, or municipal rollout.',
    'Societal benefit: Discuss measurable long-term outcomes for public health and nature.'
  ],
  spk_edu: [
    'Opening: Introduce the teacher or mentor and when/where you studied with them.',
    'Subject & style: Describe what they taught and one distinctive teaching habit.',
    'Turning point: Share a brief anecdote where their guidance helped you improve.',
    'Lasting legacy: Explain the mindset or study habit you still apply today.'
  ],
  spk_trav: [
    'Opening: Set the scene quickly — destination, companion, and original plan.',
    'Unexpected disruption: Describe what went wrong using past continuous/past perfect.',
    'Problem-solving: Explain calmly how you adapted transport, timing, or expectations.',
    'Takeaway: Reflect on why the setback turned into a memorable lesson.'
  ],
  spk_work: [
    'Opening: Name the career milestone clearly and why it matters in your field.',
    'Preparation needed: Detail technical credentials and communication skills required.',
    'Potential obstacles: Acknowledge time, competition, or resource constraints realistically.',
    'Intrinsic meaning: Close with how reaching that goal aligns with your values.'
  ]
};

const FAMILIAR_TOPIC_MAP: Record<string, string[]> = {
  spk_tech: ['Technology', 'Daily Routine', 'Work & Studies'],
  spk_env: ['Nature', 'Neighbourhood', 'Hometown'],
  spk_edu: ['Work & Studies', 'Reading', 'Memory'],
  spk_trav: ['Travel', 'Transportation', 'Weather'],
  spk_work: ['Work & Studies', 'Daily Routine', 'Transportation']
};

export function getSpeakingModeSets(): SpeakingModeSet[] {
  return SPEAKING_TOPIC_BANK.map((set, idx) => {
    const preferredTopics = FAMILIAR_TOPIC_MAP[set.id] || ['Hometown', 'Work & Studies'];

    // Build 4 realistic Part 1 familiar-topic questions (~4-5 min interview pacing)
    const bankP1Matches = PART_1_SPEAKING_BANK.filter((q) =>
      preferredTopics.includes(q.topic)
    ).filter(
      (q) =>
        !set.part1Questions.some(
          (existing) => existing.question.toLowerCase() === q.questionText.toLowerCase()
        )
    );

    const p1FromTopicSet: SpeakingModeQuestion[] = set.part1Questions.map((item, qIdx) => {
      const sample = getSampleAnswerForPrompt(item.question, 1, set.topicName);
      return {
        id: `${set.id}_p1_${qIdx + 1}`,
        part: 1,
        topic: set.topicName,
        question: item.question,
        examinerTip: item.examinerTip,
        sampleAnswer: sample.sampleAnswer,
        keyPhrases: sample.keyPhrases
      };
    });

    const p1Extra: SpeakingModeQuestion[] = bankP1Matches.slice(0, 2).map((item, qIdx) => {
      const sample = getSampleAnswerForPrompt(item.questionText, 1, item.topic);
      return {
        id: `${set.id}_p1_ext_${qIdx + 1}`,
        part: 1,
        topic: item.topic,
        question: item.questionText,
        examinerTip:
          'Give a direct answer first, then add one concrete reason or personal example (2–4 natural sentences).',
        sampleAnswer: sample.sampleAnswer,
        keyPhrases: sample.keyPhrases
      };
    });

    // Build 4 abstract Part 3 discussion questions (~4-5 min discussion pacing)
    const keywords = set.topicName
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length >= 4);

    const bankP3Matches = PART_3_DISCUSSION_BANK.filter((q) => {
      const text = `${q.topic} ${q.questionText}`.toLowerCase();
      return keywords.some((kw) => text.includes(kw));
    }).filter(
      (q) =>
        !set.part3Questions.some(
          (existing) => existing.question.toLowerCase() === q.questionText.toLowerCase()
        )
    );

    const fallbackP3 = PART_3_DISCUSSION_BANK.filter(
      (q) => !bankP3Matches.some((m) => m.id === q.id)
    );

    const p3ExtraSource = [...bankP3Matches, ...fallbackP3].slice(0, 2);

    const p3FromTopicSet: SpeakingModeQuestion[] = set.part3Questions.map((item, qIdx) => {
      const sample = getSampleAnswerForPrompt(item.question, 3, set.topicName);
      return {
        id: `${set.id}_p3_${qIdx + 1}`,
        part: 3,
        topic: set.topicName,
        question: item.question,
        examinerTip: item.examinerTip,
        sampleAnswer: sample.sampleAnswer,
        keyPhrases: sample.keyPhrases
      };
    });

    const p3Extra: SpeakingModeQuestion[] = p3ExtraSource.map((item, qIdx) => {
      const sample = getSampleAnswerForPrompt(item.questionText, 3, item.topic);
      return {
        id: `${set.id}_p3_ext_${qIdx + 1}`,
        part: 3,
        topic: item.topic,
        question: item.questionText,
        examinerTip:
          'Move beyond personal stories: weigh broader social, economic, or generational perspectives with examples.',
        sampleAnswer: sample.sampleAnswer,
        keyPhrases: sample.keyPhrases
      };
    });

    const part2Sample = getSampleAnswerForPrompt(set.part2CueCard.prompt, 2, set.topicName);

    return {
      id: set.id,
      title: `Speaking Set ${idx + 1}`,
      topicName: set.topicName,
      part1Questions: [...p1FromTopicSet, ...p1Extra],
      part2CueCard: {
        id: `${set.id}_p2`,
        topic: set.topicName,
        prompt: set.part2CueCard.prompt,
        bulletPoints: [...set.part2CueCard.bulletPoints],
        followUp: set.part2CueCard.followUp,
        examinerTip: set.part2CueCard.examinerTip,
        sampleOutline: DEFAULT_PART2_OUTLINES[set.id] || [
          'Introduce the topic clearly with immediate context.',
          'Cover each bullet point in chronological or logical sequence.',
          'Spend the final half elaborating on reasons and personal significance.'
        ],
        sampleAnswer: part2Sample.sampleAnswer,
        keyPhrases: part2Sample.keyPhrases
      },
      part3Questions: [...p3FromTopicSet, ...p3Extra]
    };
  });
}

export function buildSpeakingAnswerRecord(params: {
  questionId: string;
  part: SpeakingPart;
  topic: string;
  questionText: string;
  transcript: string;
  durationSec: number;
  startTime?: number;
  endTime?: number;
  pauseCount?: number | null;
  longPauseCount?: number | null;
  clarityScore?: number;
  acousticMetrics?: AcousticTelemetry;
}): SpeakingAnswerRecord {
  const cleanTranscript = (params.transcript || '').trim();
  const words = cleanTranscript ? cleanTranscript.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const safeDuration = Math.max(1, Math.round(params.durationSec));
  const wordsPerMinute = wordCount >= 5 ? Math.round((wordCount / safeDuration) * 60) : 0;
  const fillerMatches = cleanTranscript.match(/\b(um|uh|er|like|you know|basically|actually)\b/gi) || [];

  return {
    questionId: params.questionId,
    part: params.part,
    topic: params.topic,
    questionText: params.questionText,
    transcript: cleanTranscript,
    startTime: params.startTime ?? Date.now() - safeDuration * 1000,
    endTime: params.endTime ?? Date.now(),
    durationSec: safeDuration,
    wordCount,
    wordsPerMinute,
    pauseCount: typeof params.pauseCount === 'number' ? params.pauseCount : null,
    longPauseCount: typeof params.longPauseCount === 'number' ? params.longPauseCount : null,
    fillerCount: fillerMatches.length,
    detectedFillers: fillerMatches,
    ...(typeof params.clarityScore === 'number' ? { clarityScore: params.clarityScore } : {}),
    ...(params.acousticMetrics ? { acousticMetrics: params.acousticMetrics } : {})
  };
}

export function formatSpeakingClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}
