import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  REWARD_AMBER,
  battleStreakFire,
  deriveJourney,
  deriveMistakeMonster,
  deriveShareCardData,
  deriveStreakRamp,
  deriveTodayPlan,
  earnedFreezeForStreak,
  freezeMilestonesReached,
  mergeBattleBest,
  scoreBattle
} from '../../utils/creativeBundle.ts';

const BN = /[\u0980-\u09FF]/;

describe('REWARD_AMBER', () => {
  it('is the amber reward token', () => {
    assert.equal(REWARD_AMBER, '#F4A62A');
  });
});

describe('deriveJourney', () => {
  it('no evidence: null position, null band, honest label — never faked', () => {
    const j = deriveJourney({ currentBand: null, targetBand: 7, evidence: 'none' });
    assert.equal(j.startBand, 5.5);
    assert.equal(j.endBand, 8);
    assert.equal(j.currentBand, null);
    assert.equal(j.positionPct, null);
    assert.equal(j.evidence, 'none');
    assert.equal(j.label, 'Not assessed yet');
    assert.ok(j.nextStep.length > 0);
    assert.equal(j.stations.length, 5);
    assert.deepEqual(
      j.stations.map((s) => s.id),
      ['listening', 'reading', 'writing', 'speaking', 'daily']
    );
    assert.ok(j.stations.every((s) => s.state === 'unknown' && s.band === null));
    assert.ok(j.stations.every((s) => BN.test(s.bangla)));
  });

  it('a band without evidence is not displayed', () => {
    const j = deriveJourney({ currentBand: 6.5, targetBand: 7, evidence: 'none' });
    assert.equal(j.currentBand, null);
    assert.equal(j.positionPct, null);
    assert.equal(j.label, 'Not assessed yet');
  });

  it('evidence without a band downgrades to not assessed', () => {
    const j = deriveJourney({ currentBand: null, targetBand: 7, evidence: 'mock-proven' });
    assert.equal(j.evidence, 'none');
    assert.equal(j.positionPct, null);
    assert.equal(j.label, 'Not assessed yet');
  });

  it('estimate is labelled an estimate, mock is labelled mock-proven', () => {
    const est = deriveJourney({ currentBand: 6.5, targetBand: 7.5, evidence: 'estimate' });
    assert.equal(est.label, 'Estimate — not a mock result');
    assert.equal(est.currentBand, 6.5);
    assert.equal(est.positionPct, 40); // (6.5-5.5)/2.5
    assert.equal(est.targetPct, 80); // (7.5-5.5)/2.5
    assert.match(est.nextStep, /mock/i);

    const mock = deriveJourney({ currentBand: 6.5, targetBand: 7.5, evidence: 'mock-proven' });
    assert.equal(mock.label, 'Mock-proven');
    assert.equal(mock.positionPct, 40);
  });

  it('clamps bands to 0-9 half steps and position to the 5.5-8 track', () => {
    const low = deriveJourney({ currentBand: 4.2, targetBand: 7, evidence: 'estimate' });
    assert.equal(low.currentBand, 4); // half-step sanitized
    assert.equal(low.positionPct, 0); // below track start clamps to 0

    const high = deriveJourney({ currentBand: 12, targetBand: 99, evidence: 'mock-proven' });
    assert.equal(high.currentBand, 9);
    assert.equal(high.targetBand, 9);
    assert.equal(high.positionPct, 100);
    assert.equal(high.targetPct, 100);

    const nanTarget = deriveJourney({
      currentBand: 6,
      targetBand: Number.NaN,
      evidence: 'estimate'
    });
    assert.equal(nanTarget.targetBand, 7); // safe default
  });

  it('stations: weakest is current, at-target is done, missing is unknown', () => {
    const j = deriveJourney({
      currentBand: 6.5,
      targetBand: 7,
      evidence: 'mock-proven',
      skillBands: { listening: 7.5, reading: 6.5, writing: 5.5, speaking: null },
      dailyDone: 3,
      dailyTotal: 10
    });
    const byId = Object.fromEntries(j.stations.map((s) => [s.id, s]));
    assert.equal(byId.listening.state, 'done');
    assert.equal(byId.listening.band, 7.5);
    assert.equal(byId.writing.state, 'current'); // weakest known skill
    assert.equal(byId.reading.state, 'ahead');
    assert.equal(byId.speaking.state, 'unknown');
    assert.equal(byId.speaking.band, null);
    assert.equal(byId.daily.state, 'current'); // started, not finished
    assert.equal(byId.daily.band, null);
    assert.match(j.nextStep, /Writing/);
  });

  it('daily station: complete is done, untouched is ahead, unset is unknown', () => {
    const base = { currentBand: 6, targetBand: 7, evidence: 'estimate' as const };
    const dailyOf = (j: ReturnType<typeof deriveJourney>) =>
      j.stations.find((s) => s.id === 'daily')!;
    assert.equal(dailyOf(deriveJourney({ ...base, dailyDone: 10, dailyTotal: 10 })).state, 'done');
    assert.equal(dailyOf(deriveJourney({ ...base, dailyDone: 0, dailyTotal: 10 })).state, 'ahead');
    assert.equal(dailyOf(deriveJourney({ ...base, dailyDone: 0, dailyTotal: 0 })).state, 'unknown');
    assert.equal(dailyOf(deriveJourney(base)).state, 'unknown');
  });

  it('target reached on a mock says so', () => {
    const j = deriveJourney({ currentBand: 7.5, targetBand: 7, evidence: 'mock-proven' });
    assert.match(j.nextStep, /Target reached/);
  });
});

describe('deriveTodayPlan', () => {
  const base = {
    dailyDone: 0,
    dailyTotal: 10,
    weakSkill: 'writing' as const,
    openMistakes: 5,
    mistakesReviewedToday: 0,
    mockDoneToday: false,
    hasMockEvidence: false
  };

  it('returns 4 steps with the real hrefs, none done without real counts', () => {
    const plan = deriveTodayPlan(base);
    assert.deepEqual(
      plan.map((s) => s.id),
      ['daily', 'weak-skill', 'mistakes', 'mock']
    );
    assert.deepEqual(
      plan.map((s) => s.href),
      ['/learn/daily-sprint', '/practice/writing', '/progress/mistakes', '/practice/mock-tests']
    );
    assert.ok(plan.every((s) => s.done === false));
    assert.ok(plan.every((s) => BN.test(s.bangla) && s.label.length > 0 && s.detail.length > 0));
    assert.equal(plan[0].detail, '0/10 done today');
    assert.match(plan[3].detail, /No mock yet/);
  });

  it('daily done only when done >= total > 0', () => {
    assert.equal(deriveTodayPlan({ ...base, dailyDone: 10 })[0].done, true);
    assert.equal(deriveTodayPlan({ ...base, dailyDone: 9 })[0].done, false);
    const unset = deriveTodayPlan({ ...base, dailyDone: 0, dailyTotal: 0 })[0];
    assert.equal(unset.done, false); // 0/0 is not "done"
    assert.equal(unset.detail, 'No daily tasks set yet');
  });

  it('weak skill: diagnostic when unknown, done only when practised today', () => {
    const unknown = deriveTodayPlan({ ...base, weakSkill: null })[1];
    assert.equal(unknown.href, '/learn/diagnostic');
    assert.equal(unknown.done, false);

    assert.equal(deriveTodayPlan(base)[1].done, false);
    assert.equal(
      deriveTodayPlan({ ...base, weakSkillPractisedToday: true })[1].done,
      true
    );
    assert.equal(
      deriveTodayPlan({ ...base, weakSkill: 'listening' })[1].href,
      '/practice/listening'
    );
  });

  it('mistakes: done only from reviews today; zero open is not proof', () => {
    const zeroOpen = deriveTodayPlan({ ...base, openMistakes: 0 })[2];
    assert.equal(zeroOpen.done, false);
    assert.equal(zeroOpen.detail, 'No open mistakes');

    const reviewed = deriveTodayPlan({ ...base, mistakesReviewedToday: 3 })[2];
    assert.equal(reviewed.done, true);
    assert.match(reviewed.detail, /5 open mistakes waiting · 3 reviewed today/);

    const one = deriveTodayPlan({ ...base, openMistakes: 1 })[2];
    assert.equal(one.detail, '1 open mistake waiting');
  });

  it('mock done only from mockDoneToday; detail reflects evidence', () => {
    assert.equal(deriveTodayPlan({ ...base, mockDoneToday: true })[3].done, true);
    assert.match(
      deriveTodayPlan({ ...base, hasMockEvidence: true })[3].detail,
      /Prove your band again/
    );
  });

  it('sanitizes negative/NaN counts instead of crashing or faking done', () => {
    const plan = deriveTodayPlan({
      dailyDone: -3,
      dailyTotal: Number.NaN,
      weakSkill: null,
      openMistakes: -1,
      mistakesReviewedToday: -2,
      mockDoneToday: false,
      hasMockEvidence: false
    });
    assert.ok(plan.every((s) => s.done === false));
    assert.equal(plan[2].detail, 'No open mistakes');
  });
});

describe('deriveMistakeMonster', () => {
  it('none when nothing is open; maxHp still shows mastered work', () => {
    const m = deriveMistakeMonster({ open: 0, repeated: 0, mastered: 12, due: 0 });
    assert.equal(m.state, 'none');
    assert.equal(m.hp, 0);
    assert.equal(m.maxHp, 12);
    assert.equal(m.level, 0);
    assert.match(m.detail, /12 mistakes mastered/);
    assert.ok(BN.test(m.bangla));

    const fresh = deriveMistakeMonster({ open: 0, repeated: 0, mastered: 0, due: 0 });
    assert.equal(fresh.state, 'none');
    assert.equal(fresh.maxHp, 0);
  });

  it('hp = open + repeated; maxHp = mastered + hp', () => {
    const m = deriveMistakeMonster({ open: 4, repeated: 2, mastered: 10, due: 3 });
    assert.equal(m.hp, 6);
    assert.equal(m.maxHp, 16);
    assert.equal(m.state, 'strong');
    assert.match(m.detail, /4 open mistakes, 2 repeated · 3 due for review/);
  });

  it('level/state bands by hp', () => {
    const at = (open: number) => deriveMistakeMonster({ open, repeated: 0, mastered: 0, due: 0 });
    assert.deepEqual([at(1).state, at(1).level], ['weak', 1]);
    assert.deepEqual([at(5).state, at(5).level], ['weak', 1]);
    assert.deepEqual([at(6).state, at(6).level], ['strong', 2]);
    assert.deepEqual([at(11).state, at(11).level], ['strong', 3]);
    assert.deepEqual([at(16).state, at(16).level], ['boss', 4]);
    assert.deepEqual([at(40).state, at(40).level], ['boss', 5]);
    assert.match(at(20).label, /Boss/);
    assert.match(at(20).detail, /double damage/);
  });

  it('repeated/due are clamped to open; negatives sanitized', () => {
    const m = deriveMistakeMonster({ open: 2, repeated: 99, mastered: -5, due: 99 });
    assert.equal(m.hp, 4); // 2 open + at most 2 repeated
    assert.equal(m.maxHp, 4);
    assert.match(m.detail, /2 due for review/);
  });
});

describe('streak ramp + freeze milestones', () => {
  it('phases and dayInRamp', () => {
    assert.deepEqual(
      [deriveStreakRamp(0, 0).phase, deriveStreakRamp(0, 0).dayInRamp],
      ['first-10', 1]
    );
    assert.deepEqual(
      [deriveStreakRamp(3, 0).phase, deriveStreakRamp(3, 0).dayInRamp],
      ['first-10', 3]
    );
    assert.match(deriveStreakRamp(3, 0).message, /Day 3 of your first 10/);
    assert.deepEqual(
      [deriveStreakRamp(10, 1).phase, deriveStreakRamp(10, 1).dayInRamp],
      ['building', null]
    );
    assert.equal(deriveStreakRamp(29, 0).phase, 'building');
    assert.equal(deriveStreakRamp(30, 2).phase, 'established');
    assert.equal(deriveStreakRamp(100, 2).dayInRamp, null);
  });

  it('copy has no guilt and always carries Bangla', () => {
    for (const streak of [0, 1, 5, 9, 10, 21, 30, 90]) {
      const ramp = deriveStreakRamp(streak, 1);
      assert.ok(BN.test(ramp.bangla), `bangla at ${streak}`);
      assert.doesNotMatch(
        `${ramp.message} ${ramp.freezeHint}`,
        /lose|lost|broken|shame|fail|don't break/i,
        `no guilt at ${streak}`
      );
    }
  });

  it('freeze hint reflects held freezes; freezes clamped 0-2', () => {
    assert.match(deriveStreakRamp(3, 0).freezeHint, /7-day streak to earn/);
    assert.match(deriveStreakRamp(12, 1).freezeHint, /1 streak freeze —/);
    assert.match(deriveStreakRamp(12, 2).freezeHint, /2 streak freezes/);
    assert.equal(deriveStreakRamp(12, 99).freezes, 2);
    assert.equal(deriveStreakRamp(12, -1).freezes, 0);
  });

  it('freezeMilestonesReached: 1 per 7 days, capped at 2', () => {
    assert.equal(freezeMilestonesReached(0), 0);
    assert.equal(freezeMilestonesReached(6), 0);
    assert.equal(freezeMilestonesReached(7), 1);
    assert.equal(freezeMilestonesReached(13), 1);
    assert.equal(freezeMilestonesReached(14), 2);
    assert.equal(freezeMilestonesReached(365), 2);
    assert.equal(freezeMilestonesReached(-5), 0);
    assert.equal(earnedFreezeForStreak(14), 2);
  });
});

describe('battles', () => {
  it('score = correct x10 + accuracy bonus only at 5+ attempted', () => {
    assert.deepEqual(
      scoreBattle({ pool: 'synonyms', correct: 8, attempted: 10, seconds: 60 }),
      { score: 96, accuracyPct: 80, valid: true } // 80 + round(0.8*20)
    );
    assert.deepEqual(
      scoreBattle({ pool: 'spelling', correct: 4, attempted: 4, seconds: 40 }),
      { score: 40, accuracyPct: 100, valid: true } // no bonus under 5 attempted
    );
    assert.deepEqual(
      scoreBattle({ pool: 'sentences', correct: 5, attempted: 5, seconds: 75 }),
      { score: 70, accuracyPct: 100, valid: true } // bonus capped at +20
    );
    assert.deepEqual(
      scoreBattle({ pool: 'synonyms', correct: 0, attempted: 0, seconds: 60 }),
      { score: 0, accuracyPct: null, valid: true }
    );
  });

  it('invalid results score 0', () => {
    const invalid = [
      { pool: 'synonyms' as const, correct: 6, attempted: 5, seconds: 60 },
      { pool: 'synonyms' as const, correct: -1, attempted: 5, seconds: 60 },
      { pool: 'synonyms' as const, correct: 1, attempted: -5, seconds: 60 },
      { pool: 'synonyms' as const, correct: 5, attempted: 5, seconds: 76 },
      { pool: 'synonyms' as const, correct: 5, attempted: 5, seconds: -1 },
      { pool: 'synonyms' as const, correct: Number.NaN, attempted: 5, seconds: 60 }
    ];
    for (const result of invalid) {
      assert.deepEqual(scoreBattle(result), { score: 0, accuracyPct: null, valid: false });
    }
  });

  it('mergeBattleBest keeps the max, never mutates prev', () => {
    const prev = { synonyms: 80, spelling: 30 };
    const better = mergeBattleBest(prev, 'synonyms', 96);
    assert.deepEqual(better, { synonyms: 96, spelling: 30 });
    assert.deepEqual(prev, { synonyms: 80, spelling: 30 }); // untouched

    assert.deepEqual(mergeBattleBest(prev, 'synonyms', 50), {
      synonyms: 80,
      spelling: 30
    });
    assert.deepEqual(mergeBattleBest(undefined, 'sentences', 70), { sentences: 70 });
    assert.deepEqual(mergeBattleBest(prev, 'synonyms', Number.NaN), {
      synonyms: 80,
      spelling: 30
    });
    assert.deepEqual(mergeBattleBest(undefined, 'spelling', -10), { spelling: 0 });
  });

  it('battleStreakFire tiers at 3/5/8', () => {
    assert.deepEqual(battleStreakFire(0), { tier: 0, label: '' });
    assert.equal(battleStreakFire(2).tier, 0);
    assert.equal(battleStreakFire(3).tier, 1);
    assert.equal(battleStreakFire(4).tier, 1);
    assert.equal(battleStreakFire(5).tier, 2);
    assert.equal(battleStreakFire(7).tier, 2);
    assert.equal(battleStreakFire(8).tier, 3);
    assert.equal(battleStreakFire(20).tier, 3);
    assert.ok(battleStreakFire(8).label.length > 0);
  });
});

describe('deriveShareCardData', () => {
  const base = {
    name: 'Imran',
    streak: 12,
    currentBand: 6.5,
    evidence: 'estimate' as const,
    targetBand: 7.5,
    dailyDone: 10,
    dailyTotal: 10,
    monsterDefeated: 2,
    lang: 'en' as const
  };

  it('english card: estimate labelled, band separate from lines', () => {
    const card = deriveShareCardData(base);
    assert.equal(card.title, "Imran's BandSprint journey");
    assert.equal(card.bandLine, 'Band 6.5 (estimate) → target 7.5');
    assert.ok(card.lines.some((l) => l.includes('12-day streak')));
    assert.ok(card.lines.some((l) => l.includes('Daily Sprint 10/10')));
    assert.ok(card.lines.some((l) => l.includes('2 mistake monsters defeated')));
    assert.ok(!card.lines.some((l) => l.includes('Band 6.5'))); // no duplication
    assert.match(card.footer, /BandSprint/);
  });

  it('no evidence: bandLine is null — no fake band on the card', () => {
    const none = deriveShareCardData({ ...base, evidence: 'none', currentBand: null });
    assert.equal(none.bandLine, null);
    assert.ok(!none.lines.some((l) => /Band \d/.test(l)));

    const bandNoEvidence = deriveShareCardData({ ...base, evidence: 'none' });
    assert.equal(bandNoEvidence.bandLine, null);

    const mock = deriveShareCardData({ ...base, evidence: 'mock-proven' });
    assert.equal(mock.bandLine, 'Band 6.5 (mock-proven) → target 7.5');
  });

  it('bangla card: Bangla lines and Bengali numerals', () => {
    const card = deriveShareCardData({ ...base, lang: 'bn' });
    assert.ok(BN.test(card.title));
    assert.ok(card.lines.every((l) => BN.test(l)));
    assert.ok(card.lines.some((l) => l.includes('১২'))); // streak 12
    assert.ok(card.bandLine !== null && BN.test(card.bandLine));
    assert.ok(card.bandLine!.includes('৬.৫'));
    assert.ok(card.bandLine!.includes('আনুমানিক')); // estimate, honestly labelled
    assert.ok(BN.test(card.footer));

    const mockBn = deriveShareCardData({ ...base, lang: 'bn', evidence: 'mock-proven' });
    assert.ok(mockBn.bandLine!.includes('মক টেস্টে প্রমাণিত'));
  });

  it('handles no name, zero streak, unset daily, no monster', () => {
    const card = deriveShareCardData({
      streak: 0,
      currentBand: null,
      evidence: 'none',
      targetBand: 7,
      dailyDone: 0,
      dailyTotal: 0,
      lang: 'en'
    });
    assert.equal(card.title, 'My BandSprint journey');
    assert.equal(card.bandLine, null);
    assert.equal(card.lines.length, 1); // just-getting-started only
    assert.match(card.lines[0], /Just getting started/);
  });
});
