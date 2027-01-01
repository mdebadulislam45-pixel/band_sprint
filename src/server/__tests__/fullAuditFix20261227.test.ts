import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { serverDb, type ServerUser } from '../db.ts';
import { hashPassword } from '../auth.ts';
import { findOrCreateSupabaseUser } from '../supabaseAuth.ts';
import {
  remapOptionRefsInExplanation,
  shuffleOptionsWithKeys
} from '../../utils/optionShuffle.ts';
import { isTrustedCdWritingDraft } from '../../utils/writingDraftPromptResolver.ts';
import { analyzeTextQualitySignals } from '../../utils/scoringIntegrity.ts';
import { evaluateWritingParagraphLive } from '../../components/landing/landingData.ts';
import { correctAnswer, SPEAKING_PARTNERS } from '../../utils/speakingPartners.ts';

const read = (p: string) =>
  fs.readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');

function makeUser(overrides: Partial<ServerUser>): ServerUser {
  const now = Date.now();
  return {
    id: `usr_audit_${crypto.randomBytes(4).toString('hex')}`,
    email: `audit-${crypto.randomBytes(3).toString('hex')}@example.com`,
    name: 'Audit Test',
    createdAt: now,
    updatedAt: now,
    ...overrides
  };
}

describe('Full-audit fixes 2026-12-27', () => {
  let snapshot: string;
  let originalPersistSync: any;
  let prevAdminEmails: string | undefined;

  before(() => {
    prevAdminEmails = process.env.ADMIN_EMAILS;
    process.env.ADMIN_EMAILS = 'audit-admin@example.com';
    snapshot = JSON.stringify(serverDb.data);
    originalPersistSync = (serverDb as any).persistSync;
    if ((serverDb as any).saveTimeout) {
      clearTimeout((serverDb as any).saveTimeout);
      (serverDb as any).saveTimeout = null;
    }
    (serverDb as any).persistSync = () => {};
  });

  after(() => {
    serverDb.data = JSON.parse(snapshot);
    (serverDb as any).persistSync = originalPersistSync;
    process.env.ADMIN_EMAILS = prevAdminEmails;
  });

  it('Supabase: unverified email cannot link into an existing account', () => {
    const email = `sb-link-${Date.now()}@example.com`;
    const pw = hashPassword('old-password-3');
    const existing = serverDb.saveUser(
      makeUser({
        email,
        passwordHash: pw.hash,
        passwordSalt: pw.salt,
        passwordIterations: pw.iterations
      })
    );
    const oldSession = serverDb.createSession(existing.id);

    assert.throws(
      () =>
        findOrCreateSupabaseUser({
          supabaseUid: 'sb-unverified-uid',
          email,
          emailVerified: false
        }),
      /verify your email/
    );
    const untouched = serverDb.findUserByEmail(email)!;
    assert.equal(untouched.supabaseUid, undefined);
    assert.ok(untouched.passwordHash);
    assert.ok(serverDb.getSession(oldSession.token));

    const linked = findOrCreateSupabaseUser({
      supabaseUid: 'sb-verified-uid',
      email,
      emailVerified: true
    });
    assert.equal(linked.id, existing.id);
    assert.equal(linked.supabaseUid, 'sb-verified-uid');
    assert.equal(linked.passwordHash, undefined);
    assert.equal(serverDb.getSession(oldSession.token), null);

    // Repeat sign-in by the same Supabase UID still works.
    const again = findOrCreateSupabaseUser({
      supabaseUid: 'sb-verified-uid',
      email,
      emailVerified: true
    });
    assert.equal(again.id, existing.id);

    // A different Supabase identity cannot steal the link by email.
    assert.throws(
      () =>
        findOrCreateSupabaseUser({
          supabaseUid: 'sb-other-uid',
          email,
          emailVerified: true
        }),
      /already linked/
    );
  });

  it('Supabase: unverified reserved-admin email cannot be claimed', () => {
    assert.throws(
      () =>
        findOrCreateSupabaseUser({
          supabaseUid: 'sb-admin-squat',
          email: 'audit-admin@example.com',
          emailVerified: false
        }),
      /reserved/
    );
    assert.equal(serverDb.findUserByEmail('audit-admin@example.com'), null);
  });

  it('signout clears the Supabase session (no silent re-auth)', () => {
    const s = read('src/services/authService.ts');
    const logout = s.slice(s.indexOf('export async function logoutCandidate'));
    assert.match(logout, /supabaseSignOut\(\)/);
    assert.match(logout, /removeItem\('bandsprint_supabase_session_v1'\)/);
    assert.match(logout, /removeItem\('bandsprint_supabase_recovery'\)/);
  });

  it('CD Writing provenance: only cd_exam-stamped drafts are trusted', () => {
    assert.equal(isTrustedCdWritingDraft(null), false);
    assert.equal(isTrustedCdWritingDraft({ task1Text: 'legacy' }), false);
    assert.equal(
      isTrustedCdWritingDraft({
        task1Text: 'practice',
        provenance: { mode: 'practice', source: 'sandbox', updatedAt: 1 }
      }),
      false
    );
    assert.equal(
      isTrustedCdWritingDraft({
        task1Text: 'exam',
        provenance: { mode: 'cd_exam', source: 'cd_writing_room', updatedAt: 1 }
      }),
      true
    );
    const resolver = read('src/utils/writingDraftPromptResolver.ts');
    // Practice sync must not write the CD store.
    assert.match(resolver, /provenanceMode === 'cd_exam'/);
    const room = read('src/components/cdielts/CDIELTSWritingExamRoom.tsx');
    assert.match(room, /isTrustedCdWritingDraft\(raw\)/);
    assert.match(room, /provenance: \{ mode, source: 'cd_writing_room'/);
    const examMode = read('src/components/cdielts/CDIELTSExamMode.tsx');
    assert.match(examMode, /sampleTextExcluded,/);
    assert.match(examMode, /writing: enteredScoredSkills\.includes\('writing'\) && !sampleTextExcluded/);
  });

  it('grammar explanation refs follow the shuffled display order', () => {
    const options = ['wrong one', 'correct one', 'wrong two', 'wrong three'];
    const shuffled = shuffleOptionsWithKeys(options, 'g1');
    const correctDisplay = shuffled.find((s) => s.originalIndex === 1)!;
    const remapped = remapOptionRefsInExplanation(
      'Options A, C, and D are wrong. Option B correctly uses a comma.',
      shuffled
    );
    assert.ok(
      remapped.includes(`Option ${correctDisplay.displayLetter} correctly`),
      `expected display letter ${correctDisplay.displayLetter} in: ${remapped}`
    );
    // Bangla position reference: authored #3 -> its display position.
    const bn = remapOptionRefsInExplanation('সঠিক উত্তর ৩ নম্বরটি।', shuffled);
    const third = shuffled.find((s) => s.originalIndex === 2)!;
    const banglaDigits = ['০', '১', '২', '৩', '৪'];
    assert.ok(bn.includes(`${banglaDigits[third.displayIndex + 1]} নম্বর`), bn);
    // Daily grammar + GrammarLab render letter labels and remapped text.
    const hub = read('src/components/daily/PomodoroDailySprintHub.tsx');
    assert.match(hub, /remapOptionRefsInExplanation\(/);
    assert.match(hub, /shuffled\.displayLetter/);
    const lab = read('src/components/pages/GrammarLabPage.tsx');
    assert.match(lab, /remapOptionRefsInExplanation\(/);
  });

  it('Bangla button never substitutes English audio', () => {
    const s = read('src/utils/banglaSpeech.ts');
    assert.doesNotMatch(s, /SpeechSynthesisUtterance\(englishPhoneticFallback/);
    assert.match(s, /speaker_bn_m|speaker_bn_f/);
    assert.match(s, /contentVersion: 'bn_v5'/);
    const audio = read('src/services/audioService.ts');
    assert.doesNotMatch(audio, /replace\(\/\[\\u0980-\\u09FF\]\+\/g, ''\)/);
    const server = read('server.ts');
    assert.match(server, /speaker_bn_f' : 'speaker_bn_m'/);
  });

  it('spelling: no fabricated /word/ IPA, IPA hidden until check', () => {
    const engine = read('src/utils/smartSprintEngine.ts');
    assert.doesNotMatch(engine, /phonetic: item\.phonetic \|\| `\/\$\{/);
    assert.doesNotMatch(engine, /: `\/\$\{cleanWord\.toLowerCase\(\)\}\/`/);
    const trainer = read('src/components/daily/SmartDailySpellingTrainer.tsx');
    assert.match(trainer, /feedback !== 'idle' &&\s*\n?\s*currentItem\.phonetic/);
    const drill = read('src/components/daily/QuickSmartDrillModal.tsx');
    assert.match(drill, /answeredState !== 'idle' &&/);
  });

  it('listening cold cache: production prewarm default + render.yaml', () => {
    const server = read('server.ts');
    assert.match(server, /NODE_ENV === 'production' && process\.env\.LISTENING_AUDIO_PREWARM !== '0'/);
    const yaml = read('render.yaml');
    assert.match(yaml, /LISTENING_AUDIO_PREWARM\n\s+value: "1"/);
  });

  it('Barnaby bundle deferred to idle, not first paint', () => {
    const app = read('src/App.tsx');
    assert.match(app, /requestIdleCallback/);
    assert.match(app, /!hideFloatingBarnaby && barnabyReady/);
  });

  it('gibberish writing gets no band (landing + signals)', () => {
    const nonsense = Array.from({ length: 60 }, (_, i) => `flumora${i % 7} brendalix${i % 5} qorvanta${i % 3}`).join(' ') + '.';
    assert.equal(analyzeTextQualitySignals(nonsense).isGibberish, true);
    assert.equal(evaluateWritingParagraphLive(nonsense).scores.overall, 0);
    const real = 'Many people believe that education is important because it helps children find better work in the future. However, others argue that experience matters more than qualifications, and they point to successful business owners who left school early.';
    assert.equal(analyzeTextQualitySignals(real).isGibberish, false);
  });

  it('partner hello is a greeting, not a grammar lecture; AI disclosed', () => {
    const c = correctAnswer(SPEAKING_PARTNERS[0], 'hello', false);
    assert.deepEqual(c.fixes, []);
    assert.match(c.praise, /Hello/);
    assert.doesNotMatch(c.drill, /because/);
    assert.match(read('src/components/coaches/SpeakingPartnersPanel.tsx'), /AI speaking partners \(not real people\)/);
    assert.match(read('src/components/coaches/LivePartnerCall.tsx'), /AI partner — not a real person/);
    assert.match(read('src/server/ai/geminiSmartServices.ts'), /not a real person or examiner/);
  });

  it('signup confirm + terms: explicit consent, confirm handled, resend', () => {
    const modal = read('src/components/auth/ProductionAuthModal.tsx');
    assert.match(modal, /agreeTerms, setAgreeTerms\] = useState\(false\)/);
    assert.match(modal, /needsEmailConfirm/);
    assert.match(modal, /supabaseResendConfirmation/);
    assert.match(modal, /termsAcceptedAt: new Date\(\)\.toISOString\(\)/);
    const sb = read('src/lib/supabaseAuth.ts');
    assert.match(sb, /alreadyRegistered/);
    assert.match(sb, /terms_accepted_at/);
    assert.match(sb, /type.*!== 'recovery'/);
  });
});
