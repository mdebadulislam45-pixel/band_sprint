import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cefrFromBand, cefrLabelFromBand } from '../../utils/cefr';
import { deriveDailyMinutes, deriveExamTrack, deriveWeakestSkill, DEFAULT_DAILY_MINUTES } from '../../utils/studentNumbers';
import { DAILY_QUOTA_COUNTS, dailyQuotaLabel } from '../../utils/dailySprintProgressStore';
import { getRotatedDailySprintPools, isUsableBanglaGloss } from '../../utils/smartSprintEngine';
import { clampSpeakingRate } from '../../config/voiceConfig';

const read = (p: string) => readFileSync(p, 'utf8');

describe('Gemini 7.2 consistency', () => {
  it('track: profile beats stale selection/setup (Gemini 7.3)', () => {
    assert.equal(deriveExamTrack({ profileFormat: 'General Training' }), 'General Training');
    assert.equal(deriveExamTrack({ surveyTrack: 'General Training', setupMode: 'Academic' }), 'General Training');
    assert.equal(deriveExamTrack({ selected: 'Academic', profileFormat: 'General Training' }), 'General Training');
    assert.equal(deriveExamTrack({}), 'Academic');
    const app = read('src/App.tsx');
    assert.doesNotMatch(app, /useState<'Academic' \| 'General Training'>\('Academic'\)/);
    assert.match(app, /deriveExamTrack\(\{/);
    assert.match(app, /saveExamSetup\(\{ \.\.\.loadExamSetup\(\), examMode: mode \}\)/);
  });

  it('daily goal: one default, survey included everywhere', () => {
    assert.equal(deriveDailyMinutes({}), DEFAULT_DAILY_MINUTES);
    assert.equal(DEFAULT_DAILY_MINUTES, 30);
    assert.match(read('src/components/home/HomeExtendedBlocks.tsx'), /surveyDailyMinutes: loadOnboardingSurvey/);
    assert.doesNotMatch(read('src/components/home/DailyGoalMomentumCard.tsx'), /dailyGoalMinutes = 60/);
    assert.doesNotMatch(read('src/components/home/DailyGoalMomentumCard.tsx'), /getItem\('ielts_daily_studied_mins'\)/);
  });

  it('weakest: null when unassessed, never invented', () => {
    assert.equal(deriveWeakestSkill({}), null);
    assert.equal(deriveWeakestSkill({ listening: null, reading: 0 }), null);
    assert.deepEqual(deriveWeakestSkill({ listening: 7, writing: 5.5 }), { skill: 'writing', band: 5.5 });
    assert.doesNotMatch(read('src/utils/smartSprintBrief.ts'), /\|\| 'writing'/);
    assert.doesNotMatch(read('src/components/home/WeeklyReadinessDigestCard.tsx'), /skills\[0\]/);
    assert.doesNotMatch(read('src/services/smartCoachService.ts'), /\|\| 'Reading'/);
    assert.match(read('src/utils/smartSprintBrief.ts'), /Not assessed yet/);
  });

  it('voice pace: clamped, persisted in preference, exam force is transient', () => {
    assert.equal(clampSpeakingRate(0.5), 0.75);
    assert.equal(clampSpeakingRate(2), 1.5);
    assert.equal(clampSpeakingRate(undefined), 1.0);
    assert.match(read('src/config/voiceConfig.ts'), /speakingRate: number/);
    assert.match(read('src/services/audioService.ts'), /playbackRate: getPreferredSpeakingRate\(\)/);
    assert.match(read('src/services/audioService.ts'), /setPlaybackRate\(rate: number, persist: boolean = true\)/);
    assert.match(read('src/components/listening/ListeningExamMockMode.tsx'), /setPlaybackRate\(1\.0, false\)/);
    assert.match(read('src/components/listening/ListeningPracticeMode.tsx'), /getPreferredSpeakingRate\(\)/);
    assert.match(read('src/utils/multiSpeakerAudio.ts'), /baseRate = getPreferredSpeakingRate\(\)/);
  });

  it('Bangla gloss gate + daily pools carry usable glosses', () => {
    assert.equal(isUsableBanglaGloss('প্রচুর পরিমাণে'), true);
    assert.equal(isUsableBanglaGloss('plentiful'), false);
    assert.equal(isUsableBanglaGloss(''), false);
    assert.equal(isUsableBanglaGloss('meaning'), false);
    assert.equal(isUsableBanglaGloss('mostly English gloss অর্থ'), false);
    const pools = getRotatedDailySprintPools('standard', '2026-12-28', 0, { userId: null });
    for (const item of [...pools.vocabulary, ...pools.idioms, ...pools.phrases, ...pools.spelling]) {
      assert.ok(isUsableBanglaGloss(item.banglaMeaning), item.banglaMeaning);
    }
  });

  it('CEFR: one threshold/label set', () => {
    assert.equal(cefrLabelFromBand(null), 'Not assessed');
    assert.equal(cefrFromBand(8.5).level, 'C2');
    assert.equal(cefrFromBand(7.0).level, 'C1');
    assert.equal(cefrFromBand(6.5).level, 'B2');
    assert.equal(cefrFromBand(5.5).label, 'B2 Vantage');
    assert.equal(cefrFromBand(4.0).level, 'B1');
    assert.equal(cefrFromBand(3.5).level, 'A2');
    for (const f of ['src/utils/pdfExport.ts','src/components/cdielts/PostTestDiagnosticReport.tsx','src/components/cdielts/SprintTRFModal.tsx']) {
      assert.match(read(f), /cefr(Label)?FromBand/, f);
    }
    assert.doesNotMatch(read('src/components/cdielts/PostTestDiagnosticReport.tsx'), /C1 - Advanced|B2 - Intermediate/);
  });

  it('daily counts: SSOT totals match pools and labels', () => {
    assert.equal(DAILY_QUOTA_COUNTS.standard.total, 106);
    assert.equal(DAILY_QUOTA_COUNTS.light.total, 64);
    assert.equal(dailyQuotaLabel('standard'), '20/10/10/40/6/10/10');
    const pools = getRotatedDailySprintPools('light', '2026-12-28', 0, { userId: null });
    assert.equal(pools.vocabulary.length + pools.idioms.length + pools.phrases.length + pools.spelling.length + pools.grammar.length + pools.synonyms.length + pools.sentenceStructures.length, 64);
    assert.doesNotMatch(read('src/components/daily/PomodoroDailySprintHub.tsx'), /30–50 range|20\/10\/10\/40\)/);
    assert.doesNotMatch(read('src/utils/smartSprintBrief.ts'), /\? 86 : 44/);
  });

  it('planner survives login; auth dialog has no duplicate h1', () => {
    const modal = read('src/components/auth/ProductionAuthModal.tsx');
    assert.match(modal, /const effectiveTrack = planState\?\.track/);
    assert.match(modal, /dailyMinutes: planState/);
    assert.doesNotMatch(modal, /<h1/);
    assert.equal((read('src/components/landing/PreLoginLanding.tsx').match(/<h1/g) || []).length, 1);
  });
});
