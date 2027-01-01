import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  normalizeRoutePath,
  resolvePath,
  isPublicRoute,
  isProtectedRoute,
  postAuthDestination,
  SEARCHABLE_ROUTES
} from '../../router/useAppRouter';
import { seoForPath, spaShellStatusForPath, normalizeSeoPath } from '../seoShell';
import {
  collectSavedPracticeSessions,
  latestSavedSessionBySkill,
  applySavedPracticeResume,
  type StorageLike
} from '../../utils/savedPracticeSessions';
import {
  DEFAULT_PLAN_CONFIG,
  calculateDaysUntilExam,
  generatePersonalizedStudyPlan
} from '../../services/aiStudyPlanService';
import { startSession, partnerReply } from '../../utils/speakingPartners';
import { LiveTranscript, mergeTranscriptChunk } from '../../utils/livePartnerCall';

const read = (p: string) => readFileSync(p, 'utf8');

function fakeStorage(seed: Record<string, unknown>): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>(
    Object.entries(seed).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])
  );
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v)
  };
}

// ---------------------------------------------------------------- support
test('support: /support is the one canonical help route; /profile/help aliases to it', () => {
  assert.equal(normalizeRoutePath('/profile/help'), '/support');
  assert.equal(normalizeRoutePath('/HELP'), '/support');
  assert.equal(resolvePath('/profile/help'), '/support');
  assert.equal(resolvePath('help'), '/support');
  assert.equal(postAuthDestination('/profile/help'), '/support');
  assert.equal(isPublicRoute('/profile/help'), true, 'help/privacy route needs no sign-in');
  assert.equal(isProtectedRoute('/profile/help'), false);
  const helpRoutes = SEARCHABLE_ROUTES.filter((r) => /help|support/i.test(r.title));
  assert.deepEqual(helpRoutes.map((r) => r.path), ['/support'], 'search offers one help page');
  assert.equal(normalizeSeoPath('/profile/help'), '/support');
  assert.equal(spaShellStatusForPath('/profile/help'), 200);
  assert.equal(seoForPath('/profile/help').path, '/support', 'canonical is /support');
});

test('support: no internal link points at the old help route; no invented mailbox', () => {
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (!path.includes('__tests__')) walk(path);
      } else if (/\.(ts|tsx)$/.test(name)) {
        const src = read(path);
        // Alias definitions + explanatory comments are fine; links are not.
        if (/href="\/profile\/help"|onNavigate\('\/profile\/help'\)|path: '\/profile\/help'|next=%2Fprofile%2Fhelp/.test(src)) {
          offenders.push(path);
        }
      }
    }
  };
  walk('src');
  assert.deepEqual(offenders, []);

  for (const f of [
    'src/components/pages/SupportPage.tsx',
    'src/components/commercial/ContactSupportModal.tsx',
    'src/components/commercial/legalContent.tsx',
    'src/server/pushService.ts'
  ]) {
    assert.doesNotMatch(read(f), /support@|mailto:/, `${f} invents no mailbox`);
  }
  assert.match(read('src/server/pushService.ts'), /https:\/\/band-sprint\.onrender\.com\/support/);
  assert.match(read('src/components/pages/SupportPage.tsx'), /does not have a support mailbox connected yet/i);
  assert.match(read('src/components/pages/ProfilePage.tsx'), /<SupportPage embedded \/>/);
});

// ------------------------------------------------------- dashboard drafts
test('dashboard: saved Set 16 draft is a resumable attempt, not "No attempts yet"', () => {
  const storage = fakeStorage({
    bandsprint_listening_practice_drafts_v1: {
      'practice-16': {
        setId: 'practice-16',
        activePart: 2,
        userAnswers: { 1: 'Emma', 2: 'Callum', 3: '' },
        checkedQuestions: {},
        elapsedSeconds: 300,
        answeredCount: 2,
        updatedAt: 2000
      },
      'practice-17': {
        setId: 'practice-17',
        userAnswers: {},
        answeredCount: 0,
        updatedAt: 3000
      }
    }
  });
  const sessions = collectSavedPracticeSessions(storage, 'user-1');
  assert.equal(sessions.length, 1, 'empty draft does not count');
  assert.equal(sessions[0].skill, 'listening');
  assert.equal(sessions[0].title, 'Set 16');
  assert.equal(sessions[0].progressLabel, '2 answered');
  assert.equal(latestSavedSessionBySkill(sessions).listening?.title, 'Set 16');

  const route = applySavedPracticeResume(sessions[0], storage);
  assert.equal(route, '/practice/listening/practice?set=practice-16');
  assert.equal(storage.map.get('bandsprint_last_lab_set_v1_listening_practice'), 'practice-16');
});

test('dashboard: paper, writing (mirrored stores collapse), scoped reading exam drafts', () => {
  const storage = fakeStorage({
    bandsprint_practice_10_21_drafts_v1: {
      paper_16_ac_t1_reading_40: {
        paperId: 'paper_16_ac_t1_reading',
        volume: 16,
        edition: 'Academic',
        testNumber: 1,
        skill: 'reading',
        fullLength: true,
        answers: { q1: 'TRUE', q2: 'FALSE' },
        answeredCount: 2,
        totalQuestions: 40,
        updatedAt: 1000
      }
    },
    cdielts_writing_draft: {
      provenance: { mode: 'practice', source: 'cd_writing_room', setId: 'practice-16', updatedAt: 5000 },
      task1Text: 'The chart shows a clear rise over time.',
      task2Text: '',
      updatedAt: 5000
    },
    bandsprint_active_lab_drafts_v1: {
      writingTask1Draft: 'The chart shows a clear rise over time.',
      writingTask2Draft: '',
      updatedAt: 5000
    },
    'bandsprint_cd_reading_exam_draft_v1_user-1': {
      setId: 'practice-16',
      userAnswers: { 1: 'TRUE' },
      timeRemainingSec: 1800,
      // Live absolute deadline: the CD clock keeps running after
      // exit, so an expired draft is no longer resumable (6.6).
      deadlineAt: Date.now() + 30 * 60_000,
      updatedAt: 4000
    },
    'bandsprint_cd_reading_exam_draft_v1_someone-else': {
      setId: 'practice-17',
      userAnswers: { 1: 'TRUE', 2: 'FALSE', 3: 'TRUE' },
      timeRemainingSec: 1800,
      updatedAt: 9000
    }
  });
  const sessions = collectSavedPracticeSessions(storage, 'user-1');
  const writing = sessions.filter((s) => s.skill === 'writing');
  assert.equal(writing.length, 1, 'mirrored writing draft is one session');
  assert.equal(writing[0].route, '/practice/writing/practice');
  assert.ok(sessions.some((s) => s.title === 'Vol 16 · Test 1 (Academic)' && s.progressLabel === '2/40 answered'));
  assert.ok(sessions.some((s) => s.skillLabel === 'Reading · CD Exam' && s.title === 'Set 16'));
  assert.ok(!sessions.some((s) => s.title === 'Set 17'), "another account's exam draft never surfaces");
  assert.equal(sessions[0].skill, 'writing', 'newest first');
});

test('dashboard + practice + skill cards share the one collector and resume strip', () => {
  const dashboard = read('src/components/HomeDashboard.tsx');
  assert.match(dashboard, /collectSavedPracticeSessions\(undefined, user\?\.id\)/);
  assert.match(dashboard, /data-testid="dashboard-resume-strip"/);
  assert.match(dashboard, /smartBrief\.nextAction/);
  const practice = read('src/components/pages/PracticePage.tsx');
  assert.match(practice, /collectSavedPracticeSessions\(undefined, getCurrentUser\(\)\?\.id\)/);
  assert.doesNotMatch(practice, /loadAllListeningPracticeDrafts/, 'local duplicate collector gone');
  const skills = read('src/components/home/HomeExtendedBlocks.tsx');
  assert.match(skills, /latestSavedSessionBySkill\(savedSessions\)/);
  assert.match(skills, /Saved draft · \$\{skill\.savedDraft\.title\}/);
  assert.match(skills, /skill\.savedDraft \? 'Resume' : 'Practise'|Resume/);
});

// ------------------------------------------------------------- study plan
test('study plan: no invented exam date; unscheduled is not a 31-day countdown', async () => {
  assert.equal(DEFAULT_PLAN_CONFIG.examDate, '');
  assert.equal(calculateDaysUntilExam(''), null);
  assert.equal(calculateDaysUntilExam(null), null);
  const plan = await generatePersonalizedStudyPlan({
    targetBand: 7.5,
    currentBand: 6.5,
    examDate: '',
    dailyMinutes: 60,
    weakness: 'writing',
    examType: 'academic'
  });
  assert.equal(plan.daysUntilExam, null);
  assert.equal(plan.examDate, null);
  assert.equal(plan.planDays, 30);
  assert.equal(plan.customDailyTasks.length, 30);
  assert.match(plan.executiveSummary, /exam date not scheduled/);

  const inTenDays = new Date(Date.now() + 10 * 86400000).toISOString().split('T')[0];
  const scheduled = await generatePersonalizedStudyPlan({
    targetBand: 7.5,
    currentBand: 6.5,
    examDate: inTenDays,
    dailyMinutes: 60,
    weakness: 'writing',
    examType: 'academic'
  });
  assert.ok(scheduled.daysUntilExam !== null && scheduled.daysUntilExam >= 9 && scheduled.daysUntilExam <= 10);
  assert.equal(scheduled.planDays, scheduled.daysUntilExam);
});

test('study plan: same user + sprint brief as dashboard; countdown from examDateStore', () => {
  const page = read('src/components/pages/StudyPlanPage.tsx');
  assert.match(page, /computeSmartSprintBrief\(user, sprintProgress\)/);
  assert.doesNotMatch(page, /computeSmartSprintBrief\(null/);
  assert.match(page, /useExamDate\(user\)/);
  assert.match(page, /Not scheduled/);
  assert.match(page, /setSavedExamDate\(e\.target\.value \|\| null\)/);
  assert.match(read('src/App.tsx'), /<StudyPlanPage\s+user=\{user\}/);
});

// ---------------------------------------------------------------- partner
test('partner chat: Clara reply has no praise + catchphrase double', () => {
  const longAnswer =
    'Yesterday I went to the market with my family because we needed fresh fish and vegetables for dinner, and afterwards we walked home together through the quiet streets near our house.';
  const reply = partnerReply(startSession('clara', 'free'), longAnswer, { hadAudio: false });
  // Humanized partner (2026-12-31): praise varies, catchphrase is not
  // forced into every reply — but never praise + catchphrase stacked.
  assert.ok((reply.partnerText.match(/lovely/gi) || []).length <= 1, reply.partnerText);
  assert.doesNotMatch(reply.partnerText, /lovely[\s\S]*good start|good start[\s\S]*lovely/i);

  const greeting = partnerReply(startSession('clara', 'free'), 'Hello!', { hadAudio: false });
  assert.ok((greeting.partnerText.match(/lovely/gi) || []).length <= 1, greeting.partnerText);
});

test('partner live transcript: cumulative/resent chunks never duplicate Lovely', () => {
  assert.deepEqual(mergeTranscriptChunk('Lovely', 'Lovely, that flowed well.'), {
    text: 'Lovely, that flowed well.',
    appended: ', that flowed well.'
  });
  assert.equal(mergeTranscriptChunk('Lovely, that flowed well.', 'Lovely, that flowed well.').appended, '');
  assert.equal(mergeTranscriptChunk('Lovely, that flowed', 'that flowed well.').text, 'Lovely, that flowed well.');
  assert.equal(mergeTranscriptChunk('ha', ' ha').text, 'ha ha', 'legitimate repeats survive');

  const t = new LiveTranscript();
  t.append('partner', 'Lovely');
  t.append('partner', 'Lovely, that flowed well.');
  assert.equal(t.turns.length, 1);
  assert.equal(t.turns[0].text, 'Lovely, that flowed well.');
  t.closeTurn();
  // Final cumulative transcription resend after turnComplete:
  t.append('partner', 'Lovely, that flowed well.');
  assert.equal(t.turns.length, 1, 'no duplicate bubble after closeTurn');
  // A genuinely new reply still opens a new turn.
  t.closeTurn();
  t.append('partner', 'What is your name?');
  assert.equal(t.turns.length, 2);

  const u = new LiveTranscript();
  u.append('you', 'I live in');
  u.append('you', 'I live in Dhaka');
  assert.equal(u.takePendingUserText(), 'I live in Dhaka', 'pending user text not doubled');
});
