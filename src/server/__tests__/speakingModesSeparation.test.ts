import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildSpeakingAnswerRecord,
  getSpeakingModeSets,
  SPEAKING_HUMAN_EXAMINER_DISCLOSURE,
  SPEAKING_PART1_DURATION_SEC,
  SPEAKING_PART2_PREP_SEC,
  SPEAKING_PART2_TALK_SEC,
  SPEAKING_PART3_DURATION_SEC
} from '../../utils/speakingModeContent';
import { evaluateSpeakingSession } from '../../services/SpeakingEvaluationService';
import { buildEnrichedSpeakingResults } from '../../utils/speakingResultsFeedback';
import { SpeakingResultsBreakdown } from '../../components/speaking/SpeakingResultsBreakdown';
import { SpeakingModeSelector } from '../../components/speaking/SpeakingModeSelector';
import { SpeakingExamMockMode } from '../../components/speaking/SpeakingExamMockMode';
import { SpeakingPracticeMode } from '../../components/speaking/SpeakingPracticeMode';
import { PracticePage } from '../../components/pages/PracticePage';
import { SpeakingLabPage } from '../../components/pages/SpeakingLabPage';
import { resolvePath } from '../../router/useAppRouter';

test('Canonical Speaking sets provide authentic 3-part structure, official timings, and Band 8 sample answers', () => {
  const sets = getSpeakingModeSets();
  assert.ok(sets.length >= 5, `Expected at least 5 Speaking topic sets, got ${sets.length}`);

  for (const set of sets) {
    assert.ok(set.part1Questions.length >= 4, `Expected Part 1 familiar questions in ${set.id}`);
    assert.ok(set.part2CueCard.prompt.trim().length > 0, `Expected Part 2 task card prompt in ${set.id}`);
    assert.ok(set.part2CueCard.bulletPoints.length >= 3, `Expected Part 2 bullet points in ${set.id}`);
    assert.ok(set.part3Questions.length >= 3, `Expected Part 3 discussion questions in ${set.id}`);
    assert.ok(set.part2CueCard.examinerTip.trim().length > 0, `Expected practice tip in ${set.id}`);
    assert.ok(set.part2CueCard.sampleAnswer.trim().length > 40, `Expected Part 2 sample answer in ${set.id}`);
    assert.ok(set.part2CueCard.keyPhrases.length >= 2, `Expected Part 2 key phrases in ${set.id}`);
    for (const q of [...set.part1Questions, ...set.part3Questions]) {
      assert.ok(q.sampleAnswer.trim().length > 30, `Expected sampleAnswer for ${q.id}`);
      assert.ok(q.keyPhrases.length >= 2, `Expected keyPhrases for ${q.id}`);
    }
  }

  assert.equal(SPEAKING_PART1_DURATION_SEC, 300);
  assert.equal(SPEAKING_PART2_PREP_SEC, 60);
  assert.equal(SPEAKING_PART2_TALK_SEC, 120);
  assert.equal(SPEAKING_PART3_DURATION_SEC, 300);

  const rec = buildSpeakingAnswerRecord({
    questionId: 'spk_test_q1',
    part: 1,
    topic: 'Technology',
    questionText: 'Do you use smart devices?',
    transcript: 'Yes I use my phone every day to organise schedules and reminders.',
    durationSec: 12
  });
  assert.equal(rec.wordCount, 12);
  assert.equal(rec.part, 1);
});

test('PracticePage, SpeakingModeSelector, SpeakingLabPage, and router expose separated Speaking modes', () => {
  assert.equal(resolvePath('/practice/speaking'), '/practice/speaking');
  assert.equal(resolvePath('/practice/speaking/exam'), '/practice/speaking/exam');
  assert.equal(resolvePath('/practice/speaking/practice'), '/practice/speaking/practice');

  const practiceHtml = renderToStaticMarkup(
    React.createElement(PracticePage, {
      onNavigate: () => {},
      onShowToast: () => {}
    })
  );
  assert.ok(practiceHtml.includes('data-testid="practice-speaking-card"'));
  assert.ok(practiceHtml.includes('data-testid="practice-open-speaking-exam"'));
  assert.ok(practiceHtml.includes('data-testid="practice-open-speaking-practice"'));
  // Ensure Listening & Reading cards remain completely untouched
  assert.ok(practiceHtml.includes('data-testid="practice-listening-card"'));
  assert.ok(practiceHtml.includes('data-testid="practice-reading-card"'));

  const selectorHtml = renderToStaticMarkup(
    React.createElement(SpeakingModeSelector, {
      onSelectExamMock: () => {},
      onSelectPractice: () => {}
    })
  );
  assert.ok(selectorHtml.includes('Practice Simulation'));
  assert.ok(selectorHtml.includes(SPEAKING_HUMAN_EXAMINER_DISCLOSURE));
  assert.ok(selectorHtml.includes('Open CD Exam Mock Test'));
  assert.ok(selectorHtml.includes('Open Practice'));

  const labHtml = renderToStaticMarkup(
    React.createElement(SpeakingLabPage, {
      onBack: () => {},
      onGradeInMock: () => {},
      onShowToast: () => {},
      onNavigate: () => {}
    })
  );
  assert.ok(labHtml.includes('data-testid="speaking-mode-selector"'));
});

test('Mode A (SpeakingExamMockMode) enforces Practice Simulation rules, human-examiner disclosure, 3-part timers, and strict bans', () => {
  const briefingHtml = renderToStaticMarkup(
    React.createElement(SpeakingExamMockMode, {
      onShowToast: () => {}
    })
  );

  assert.ok(briefingHtml.includes('data-testid="speaking-exam-mock-screen"'));
  assert.ok(briefingHtml.includes('Practice Simulation'), 'Must be clearly labelled Practice Simulation');
  assert.ok(briefingHtml.includes('CD Exam Mock Test'), 'Must show CD Exam Mock Test label');
  assert.ok(
    briefingHtml.includes(SPEAKING_HUMAN_EXAMINER_DISCLOSURE),
    'Screen must explicitly say real IELTS Speaking is a face-to-face interview with a human examiner'
  );
  assert.ok(briefingHtml.includes('Part 1 · 4–5 minutes'));
  assert.ok(briefingHtml.includes('Part 2 · 1m Prep + 2m Talk'));
  assert.ok(briefingHtml.includes('Part 3 · 4–5 minutes'));

  const src = fs.readFileSync(
    path.resolve('src/components/speaking/SpeakingExamMockMode.tsx'),
    'utf-8'
  );

  // Examiner-controlled Part 2 prep & 2-minute stop rules
  assert.ok(src.includes('SPEAKING_PART2_PREP_SEC'));
  assert.ok(src.includes('SPEAKING_PART2_TALK_SEC'));
  assert.ok(src.includes('part2TalkExpireActionRef.current()'), 'Examiner must automatically stop 2-minute talk');
  assert.ok(src.includes('Time is up (2:00) — stopped by the examiner.'));
  // Wave 1 strict-exam fix: no live own-transcript/captions mid-exam
  // (that help belongs to labelled untimed Practice).
  assert.ok(src.includes('No Live Transcript in CD Exam Mock'));
  assert.ok(!src.includes('Live Voice Capture (Read-Only'));

  // Strict bans: no examiner picker, no cartoon avatar, no typed answers as speech, no retake on scored path, no tips
  assert.ok(!src.includes('ExaminerHumanoidCanvas'), 'Must not render humanoid/cartoon examiner canvas');
  assert.ok(!src.includes('CuteChubbyExaminerAvatar'), 'Must not render cartoon avatar');
  assert.ok(!src.includes('BarnabyRig'), 'Must not render Barnaby as examiner');
  assert.ok(!src.includes('Dr. Clara') && !src.includes('Prof. Arthur'), 'Must not show pick-your-examiner persona picker');
  assert.ok(!src.includes('examinerTip'), 'Must not show practice tips in Exam Simulation');
  assert.ok(!src.includes('Retake Answer') && !src.includes('Retake Exam') && !src.includes('Try Again') && !src.includes('Re-record'), 'Retake buttons must never appear on scored exam simulation path');
  assert.ok(src.includes('Retakes are locked on scored simulation attempts'));
});

test('Mode B (SpeakingPracticeMode) is explicitly untimed practice with retakes, examiner tips, and free navigation', () => {
  const practiceHtml = renderToStaticMarkup(
    React.createElement(SpeakingPracticeMode, {
      onShowToast: () => {},
      initialSetId: 'spk_tech'
    })
  );

  assert.ok(practiceHtml.includes('data-testid="speaking-practice-mode-screen"'));
  assert.ok(practiceHtml.includes('>Practice<'));
  assert.ok(practiceHtml.includes('Untimed practice with retakes and tips — not a timed exam'));
  assert.ok(practiceHtml.includes(SPEAKING_HUMAN_EXAMINER_DISCLOSURE));
  assert.ok(practiceHtml.includes('Examiner Tip (Practice Mode Aid)'));
  assert.ok(practiceHtml.includes('Part 2 Band 8 Response Structure'));
  assert.ok(practiceHtml.includes('data-testid="speaking-practice-part-1"'));
  assert.ok(practiceHtml.includes('data-testid="speaking-practice-part-2"'));
  assert.ok(practiceHtml.includes('data-testid="speaking-practice-part-3"'));

  const src = fs.readFileSync(
    path.resolve('src/components/speaking/SpeakingPracticeMode.tsx'),
    'utf-8'
  );
  assert.ok(src.includes('speaking-practice-retake-btn'), 'Practice mode must support Retake Answer');
  assert.ok(!src.includes('ExaminerHumanoidCanvas') && !src.includes('BarnabyRig'));
});

test('Speaking results compute 4 criteria + overall band with audio, quote exact mark-loss moments, compare sample answer, and respect retake lock', () => {
  const sampleTranscript =
    'Um I think technology is very good for students and he don\'t need to carry heavy books because because it is very important.';
  const rec = buildSpeakingAnswerRecord({
    questionId: 'spk_tech_p1_1',
    part: 1,
    topic: 'Technology',
    questionText: 'How much do you rely on your smartphone during a typical weekday?',
    transcript: sampleTranscript,
    durationSec: 28,
    pauseCount: 2,
    longPauseCount: 0,
    clarityScore: 78,
    acousticMetrics: {
      isMeasured: true,
      durationSec: 28,
      speechSeconds: 22,
      pauseCount: 2,
      longPauseCount: 0,
      avgEnergyDb: -18,
      pitchVarianceHz: 32,
      energyDropOffs: 1,
      expressivenessScore: 72
    }
  });
  const baseReport = evaluateSpeakingSession([rec]);
  const enriched = buildEnrichedSpeakingResults({
    turns: [
      {
        record: rec,
        audioBytes: 24576
      }
    ],
    baseReport
  });

  assert.equal(enriched.hasAnySpeech, true);
  assert.equal(enriched.hasRecordedAudio, true);
  assert.equal(enriched.criteria.length, 4);
  assert.deepEqual(
    enriched.criteria.map((c) => c.name),
    [
      'Fluency and Coherence',
      'Lexical Resource',
      'Grammatical Range and Accuracy',
      'Pronunciation'
    ]
  );
  // Wave 3 honesty: mic-volume clarity never becomes a Pronunciation/overall
  // band without AI-verified pronunciation assessment.
  for (const c of enriched.criteria.slice(0, 3)) {
    assert.equal(typeof c.band, 'number', `Expected numeric band for ${c.name} when audio recorded`);
  }
  assert.equal(enriched.criteria[3].band, null, 'Pronunciation unassessed without AI-verified audio assessment');
  assert.equal(enriched.overallBand, null, 'No overall band while Pronunciation is unassessed');

  // Verify exact verbatim mark-loss quotes exist inside student's transcript
  assert.ok(enriched.allMarkLossMoments.length >= 3, 'Expected filler, repeat, lexical, and grammar moments');
  for (const moment of enriched.allMarkLossMoments) {
    assert.ok(
      sampleTranscript.toLowerCase().includes(moment.exactQuote.toLowerCase()),
      `Exact quote "${moment.exactQuote}" must appear verbatim in transcript`
    );
  }
  assert.ok(enriched.turnReviews[0].sampleAnswer.length > 40);

  // Scored path SSR: retakes must NOT render
  const scoredHtml = renderToStaticMarkup(
    React.createElement(SpeakingResultsBreakdown, {
      results: enriched,
      allowRetake: false,
      onRetakeTurn: () => {}
    })
  );
  assert.ok(scoredHtml.includes('Fluency and Coherence'));
  assert.ok(scoredHtml.includes('Lexical Resource'));
  assert.ok(scoredHtml.includes('Grammatical Range and Accuracy'));
  assert.ok(scoredHtml.includes('Pronunciation'));
  assert.ok(scoredHtml.includes('Overall Band'));
  assert.ok(scoredHtml.includes('Speech-to-Text Transcript (may contain recognition errors) (What You Said)'));
  assert.ok(scoredHtml.includes('Exact Moments Where You Lost Marks'));
  assert.ok(scoredHtml.includes('Sample Answer to Compare'));
  assert.ok(!scoredHtml.includes('Retake Answer'), 'Scored path must never render Retake Answer');

  // Practice path SSR: retakes ARE allowed
  const practiceHtml = renderToStaticMarkup(
    React.createElement(SpeakingResultsBreakdown, {
      results: enriched,
      allowRetake: true,
      onRetakeTurn: () => {}
    })
  );
  assert.ok(practiceHtml.includes('Retake Answer'), 'Untimed practice path must render Retake Answer');
});

test('Speaking results keep honest Unassessed state whenever no audio or no speech was recorded', () => {
  // Case 1: Zero speech & zero audio recorded -> ALL 4 criteria + Overall Band stay null (Unassessed)
  const silentRec = buildSpeakingAnswerRecord({
    questionId: 'spk_tech_p1_1',
    part: 1,
    topic: 'Technology',
    questionText: 'How much do you rely on your smartphone during a typical weekday?',
    transcript: '',
    durationSec: 5
  });
  const silentReport = evaluateSpeakingSession([silentRec]);
  const silentEnriched = buildEnrichedSpeakingResults({
    turns: [{ record: silentRec, audioBytes: 0 }],
    baseReport: silentReport
  });

  assert.equal(silentEnriched.hasAnySpeech, false);
  assert.equal(silentEnriched.hasRecordedAudio, false);
  assert.equal(silentEnriched.overallBand, null);
  for (const c of silentEnriched.criteria) {
    assert.equal(c.band, null, `Criterion ${c.name} must remain null when no speech was recorded`);
  }

  const silentHtml = renderToStaticMarkup(
    React.createElement(SpeakingResultsBreakdown, {
      results: silentEnriched,
      allowRetake: false
    })
  );
  assert.ok(silentHtml.includes('data-testid="speaking-unassessed-notice"'));
  assert.ok(silentHtml.includes('Unassessed'));
  assert.ok(!silentHtml.includes('NaN'));

  // Case 2: Transcript words present without recorded microphone audio -> Pronunciation & Overall Band stay Unassessed
  const noAudioRec = buildSpeakingAnswerRecord({
    questionId: 'spk_tech_p1_1',
    part: 1,
    topic: 'Technology',
    questionText: 'How much do you rely on your smartphone during a typical weekday?',
    transcript: 'I rely on my smartphone every day for work messages and navigation across the city.',
    durationSec: 15
  });
  const noAudioReport = evaluateSpeakingSession([noAudioRec]);
  const noAudioEnriched = buildEnrichedSpeakingResults({
    turns: [{ record: noAudioRec, audioBytes: 0 }],
    baseReport: noAudioReport
  });
  assert.equal(noAudioEnriched.hasRecordedAudio, false);
  assert.equal(
    noAudioEnriched.criteria.find((c) => c.id === 'pr')?.band,
    null,
    'Pronunciation must stay Unassessed when no audio was recorded'
  );
  assert.equal(noAudioEnriched.overallBand, null, 'Overall Band must stay Unassessed without recorded audio');
});

test('PracticePage exposes symmetric 2-mode cards across all 4 IELTS skills and Speaking card pickers / draft storage work cleanly', () => {
  assert.equal(resolvePath('/practice/writing'), '/practice/writing');
  assert.equal(resolvePath('/practice/writing/exam'), '/practice/writing/exam');
  assert.equal(resolvePath('/practice/writing/practice'), '/practice/writing/practice');

  const practiceHtml = renderToStaticMarkup(
    React.createElement(PracticePage, {
      onNavigate: () => {},
      onShowToast: () => {}
    })
  );
  assert.ok(practiceHtml.includes('data-testid="practice-writing-card"'));
  assert.ok(practiceHtml.includes('data-testid="practice-open-writing-exam"'));
  assert.ok(practiceHtml.includes('data-testid="practice-open-writing-practice"'));

  const examBriefingHtml = renderToStaticMarkup(
    React.createElement(SpeakingExamMockMode, {
      onShowToast: () => {}
    })
  );
  assert.ok(examBriefingHtml.includes('data-testid="speaking-sim-set-select"'));
  assert.ok(examBriefingHtml.includes('data-testid="speaking-sim-card-'));
  assert.ok(!examBriefingHtml.includes('<select'), 'SpeakingExamMockMode must use scannable cards instead of raw <select>');

  const speakingPracticeHtml = renderToStaticMarkup(
    React.createElement(SpeakingPracticeMode, {
      onShowToast: () => {},
      initialSetId: 'spk_tech'
    })
  );
  assert.ok(speakingPracticeHtml.includes('data-testid="speaking-practice-set-picker-toggle"'));
  assert.ok(!speakingPracticeHtml.includes('<select'), 'SpeakingPracticeMode must use scannable drawer/cards instead of raw <select>');
});

test('SpeakingPracticeDraft persistence saves transcripts and Strips transient audio blobs while capping stored sets', async () => {
  const store = new Map<string, string>();
  const origStorage = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage?: Storage }).localStorage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, v);
    }
  };

  try {
    const {
      saveSpeakingPracticeDraft,
      getSpeakingPracticeDraft,
      clearSpeakingPracticeDraft,
      loadLastLabSetId,
      saveLastLabSetId
    } = await import('../../utils/practiceLabDrafts');

    saveLastLabSetId('speaking_practice', 'spk-travel-cities');
    assert.equal(loadLastLabSetId('speaking_practice'), 'spk-travel-cities');

    saveSpeakingPracticeDraft({
      setId: 'spk-travel-cities',
      activePart: 2,
      part1Index: 1,
      part3Index: 0,
      practiceNotes: 'Kyoto temple gardens',
      showStudyClock: false,
      showPart2Outline: true,
      part2GuidePhase: 'prep',
      volumePromptVol: 20,
      turns: {
        'spk_travel_p2:vol:20': {
          questionId: 'spk_travel_p2:vol:20',
          part: 2,
          topic: 'Volume 20 Cue Card',
          questionText: 'Describe a memorable trip',
          transcript: 'Last autumn I visited Kyoto with two close friends.',
          durationSec: 42,
          wordCount: 9,
          feedback: null,
          ...({ audioUrl: 'blob:http://localhost/fake', audioBlob: { size: 99 } } as Record<string, unknown>)
        }
      },
      answeredCount: 1,
      updatedAt: 1700000000000
    });

    const loaded = getSpeakingPracticeDraft('spk-travel-cities');
    assert.ok(loaded, 'Saved draft must load back cleanly');
    assert.equal(loaded?.volumePromptVol, 20);
    assert.equal(loaded?.answeredCount, 1);
    const savedTurn = loaded?.turns['spk_travel_p2:vol:20'] as Record<string, unknown> | undefined;
    assert.ok(savedTurn, 'Turn record must exist');
    assert.equal(savedTurn?.audioUrl, undefined, 'Non-persistent blob URL must be stripped');
    assert.equal(savedTurn?.audioBlob, undefined, 'Blob object must be stripped');

    clearSpeakingPracticeDraft('spk-travel-cities');
    assert.equal(getSpeakingPracticeDraft('spk-travel-cities'), null);
  } finally {
    if (origStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage?: Storage }).localStorage = origStorage;
    }
  }
});

test('PracticePage & LearnPage render smooth card elevation, momentum bar, real-draft resume strip, and QuickSmartDrillModal logs XP/combo', async () => {
  const { LearnPage } = await import('../../components/pages/LearnPage');

  // Empty localStorage: momentum bar & elevation render cleanly, resume bar stays hidden (no mock drafts)
  const practiceEmptyHtml = renderToStaticMarkup(
    React.createElement(PracticePage, {
      onNavigate: () => {},
      onShowToast: () => {}
    })
  );
  assert.ok(practiceEmptyHtml.includes('data-testid="practice-momentum-strip"'));
  assert.ok(practiceEmptyHtml.includes('data-testid="practice-quick-sprint-btn"'));
  assert.ok(practiceEmptyHtml.includes('hover:-translate-y-1'), 'PracticePage cards must include smooth hover elevation');
  assert.ok(!practiceEmptyHtml.includes('data-testid="practice-resume-strip"'), 'Resume strip must not render fake/empty drafts');

  const learnHtml = renderToStaticMarkup(
    React.createElement(LearnPage, {
      onNavigate: () => {},
      onShowToast: () => {}
    })
  );
  assert.ok(learnHtml.includes('hover:-translate-y-1'), 'LearnPage cards must include smooth hover elevation');
  assert.ok(learnHtml.includes('4-Skill Diagnostic Test'));

  // With a saved draft in localStorage: resume strip appears cleanly with real saved entry
  const store = new Map<string, string>();
  const origStorage = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage?: Storage }).localStorage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, v);
    }
  };

  try {
    const { savePracticePaperDraft } = await import('../../utils/smartTestProgress');
    savePracticePaperDraft({
      paperId: 'vol-21-test-1-reading-12',
      volume: 21,
      edition: 'Academic',
      testNumber: 1,
      skill: 'reading',
      fullLength: false,
      answers: { '1': 'TRUE' },
      answeredCount: 1,
      totalQuestions: 12,
      updatedAt: 1700000005000
    });

    const practiceResumeHtml = renderToStaticMarkup(
      React.createElement(PracticePage, {
        onNavigate: () => {},
        onShowToast: () => {}
      })
    );
    assert.ok(practiceResumeHtml.includes('data-testid="practice-resume-strip"'));
    assert.ok(practiceResumeHtml.includes('Vol 21 · Test 1'));
  } finally {
    if (origStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage?: Storage }).localStorage = origStorage;
    }
  }

  const drillSrc = fs.readFileSync(
    path.resolve('src/components/daily/QuickSmartDrillModal.tsx'),
    'utf-8'
  );
  assert.ok(drillSrc.includes('recordDailyChallengeComplete'), 'QuickSmartDrillModal must log daily sprint XP');
  assert.ok(drillSrc.includes('x Combo'), 'QuickSmartDrillModal must display live combo feedback');
});

