import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DIAGNOSTIC_ESTIMATE_LABEL,
  greetingFirstName,
  greetingWithName,
  JARGON_LABELS
} from '../../utils/copyLabels';
import { SCORE_PREDICTOR_DISCLAIMER } from '../../utils/scorePredictor';
import { buildCombinedUsefulPhrases } from '../../components/pages/UsefulPhrasesPage';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('Wave 4B — labels tell one story', () => {
  it('greeting never uses a truncated name fragment', () => {
    assert.equal(greetingFirstName('Md Imran Hossain Shadhin'), 'Imran');
    assert.equal(greetingFirstName('Md. Imran Hossain'), 'Imran');
    assert.equal(greetingFirstName('Dr. Ayesha Rahman'), 'Ayesha');
    assert.equal(greetingFirstName('Md'), '');
    assert.equal(greetingFirstName('M. Rahman'), 'Rahman');
    assert.equal(greetingFirstName(''), '');
    assert.equal(greetingFirstName(null), '');
    assert.equal(greetingWithName('Md Imran Hossain'), 'Hello, Imran');
    assert.equal(greetingWithName('Md'), 'Hello');
    const voice = read('src/components/VoiceExaminer.tsx');
    assert.doesNotMatch(voice, /name\.split\(' '\)\[0\]/);
    assert.match(voice, /greetingFirstName/);
  });

  it('the two phrase datasets are labelled distinctly, counts derived', () => {
    const packs = read('src/components/pages/UsefulPhrasesPage.tsx');
    assert.match(packs, /Useful phrase packs/);
    assert.match(packs, /different from the larger Vocabulary phrase bank/);
    // Headline count comes from the dataset, never a hardcoded number.
    assert.match(packs, /plural\(combinedPhrases\.length, 'phrase'\)/);
    assert.ok(buildCombinedUsefulPhrases().length > 0);
    const bank = read('src/components/vocab/PhrasesView.tsx');
    assert.match(bank, /Vocabulary phrase bank/);
    assert.match(bank, /larger set than the Useful phrase packs/);
    assert.match(bank, /phrases\.length/);
    assert.match(read('src/components/pages/LearnPage.tsx'), /Useful phrase packs/);
  });

  it('Mistake Rescue queue is labelled separate from the Mistake Vault', () => {
    const learn = read('src/components/pages/LearnPage.tsx');
    assert.match(learn, /due in Rescue queue/);
    assert.match(learn, /separate from your Mistake Vault count/);
    assert.match(learn, /countsBySource\.spelling/);
    const session = read('src/components/daily/MistakeRescueSession.tsx');
    assert.match(session, /Rescue scope only — not your Mistake Vault due count/);
  });

  it('vocabulary streak/today are labelled as vocabulary-only', () => {
    const header = read('src/components/vocab/VocabSprintHeader.tsx');
    assert.match(header, /Vocabulary streak/);
    assert.match(header, /separate from your main study streak/);
    assert.match(header, /Today's vocabulary progress/);
    assert.doesNotMatch(header, />Daily Streak</);
  });

  it('diagnostic estimate vs evaluated score wording is consistent', () => {
    assert.equal(
      DIAGNOSTIC_ESTIMATE_LABEL,
      'Diagnostic estimate — not an evaluated score'
    );
    assert.match(SCORE_PREDICTOR_DISCLAIMER, /Diagnostic estimate — not an evaluated score/);
    for (const rel of [
      'src/components/home/ProgressDonutCard.tsx',
      'src/components/pages/ProgressPage.tsx'
    ]) {
      assert.match(read(rel), /Diagnostic estimate — not an evaluated score/, rel);
    }
    assert.match(
      read('src/components/pages/CandidateAnalyticsPage.tsx'),
      /diagnostic estimate above is not an evaluated score/
    );
    assert.match(
      read('src/components/profile/BandSprintAchievementsPanel.tsx'),
      /No evaluated score yet \(a diagnostic estimate does not count\)/
    );
    assert.match(
      read('src/components/speaking/InstantSpeakingFeedbackModal.tsx'),
      /Diagnostic estimate from this practice answer — not an evaluated or official IELTS score/
    );
  });

  it('jargon is expanded in plain English on first visible use', () => {
    for (const key of ['PESTLE', 'TA', 'CC', 'LR', 'GRA', 'TFNG', 'YNNG', 'CD', 'OSR'] as const) {
      assert.ok(JARGON_LABELS[key].length > key.length, key);
    }
    assert.match(read('src/components/ArgumentMatrix.tsx'), /PESTLE means six idea lenses/);
    assert.match(read('src/components/AIMockSuite.tsx'), /Lexical Resource \(vocabulary\)/);
    assert.match(read('src/components/pages/PracticePage.tsx'), /CD Exam Mock Test \(Computer-Delivered\)/);
    assert.match(read('src/components/BandCalculatorModal.tsx'), /One Skill Retake \(OSR\) simulator/);
    assert.match(read('src/components/home/SkillMasteryMatrix.tsx'), /True\/False\/Not Given/);
  });

  it('no Subscription & Billing residue; Free Access instead', () => {
    for (const rel of [
      'src/components/navigation/AppHeader.tsx',
      'src/router/useAppRouter.ts'
    ]) {
      const src = read(rel);
      assert.doesNotMatch(src, /Subscription & Billing/, rel);
      assert.match(src, /Free Access/, rel);
    }
  });

  it('AuthModal export label states its real scope', () => {
    const auth = read('src/components/AuthModal.tsx');
    assert.doesNotMatch(auth, /Export full test history, essays and mistake vault/);
    assert.match(auth, /Backup account profile &amp; progress \(JSON\)/);
    assert.match(auth, /excludes passwords, other accounts, drafts, vocab, badges, streak and mistake vault/);
  });

  it('server drill responses are community-unverified unless admin', () => {
    const routes = read('src/server/routes/questionRoutes.ts');
    // No hard-coded blind-verified label in a generation response.
    assert.doesNotMatch(routes, /verificationStatus: 'blind-verified',\n\s+verificationNotes/);
    assert.match(routes, /Community-unverified AI-generated drill \(not admin-reviewed\)/);
    const gated = routes.match(/resolvePublishedVerification\(/g) ?? [];
    assert.ok(gated.length >= 2, `expected both drill responses gated, got ${gated.length}`);
    // Label lives in the shared drillQualityLabel helper the page renders.
    assert.match(
      read('src/services/verifiedQuestionBankService.ts'),
      /Community-unverified AI-checked/
    );
    assert.match(read('src/components/pages/QuestionBankPage.tsx'), /drillQualityLabel\(drill\)/);
  });

  it('install modal: real prompt when available, honest manual steps otherwise', () => {
    const modal = read('src/components/common/PWAInstallModal.tsx');
    assert.match(modal, /isInstallable \? \(/);
    assert.match(modal, /Install BandSprint Now/);
    assert.match(modal, /Add to Home Screen/);
    assert.match(read('src/components/common/pwaInstall.ts'), /beforeinstallprompt/);
  });
});
