import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import {
  alignWords,
  analyzeSpeakingTranscript,
  analyzeWritingDraft,
  buildAdaptivePlan,
  LISTENING_MAP_TRAINER,
  orderVaultQueue,
  READING_HEADINGS_TRAINER,
  READING_SPEED_PASSAGE,
  SPEAKING_SIMULATOR
} from '../../utils/coachTrainers';

const repoRoot = path.resolve(process.cwd());

describe('Wave B speaking partner analysis', () => {
  it('counts fillers, diversity and pace from transcript only', () => {
    const a = analyzeSpeakingTranscript(
      'Um, I think technology is, you know, very important because it helps people learn new skills quickly and communicate with family abroad every day.',
      30
    );
    assert.ok(a.wordCount >= 20);
    assert.ok(a.fillerCount >= 2);
    assert.ok(a.wordsPerMinute !== null && a.wordsPerMinute > 30);
    assert.ok(a.tips.length > 0);
  });

  it('short answers get extension tip; no band is invented', () => {
    const a = analyzeSpeakingTranscript('Yes, I like it.');
    assert.match(a.tips.join(' '), /Extend your answer/);
    assert.equal((a as any).band, undefined);
    assert.equal(a.wordsPerMinute, null);
  });
});

describe('Wave B heatmap / dictation alignment', () => {
  it('exact match scores 100, misses and closes are distinguished', () => {
    const exact = alignWords('The library opens at nine', 'the library opens at nine');
    assert.equal(exact.accuracy, 100);
    const partial = alignWords('The government should invest more', 'the goverment should invest');
    const byWord = Object.fromEntries(partial.words.map((w) => [w.word, w.status]));
    assert.equal(byWord.government, 'close');
    assert.equal(byWord.more, 'miss');
    assert.ok(partial.accuracy < 100 && partial.accuracy > 40);
  });
});

describe('Wave B writing coach', () => {
  it('flags weak words, missing connectors and repetition', () => {
    const r = analyzeWritingDraft(
      'Technology is good. Technology is good for people. Many people think technology is very good and big companies get many benefits from technology every day in modern life today.'
    );
    assert.ok(r.weakWordHits.some((h) => h.word === 'good'));
    assert.ok(r.weakWordHits.some((h) => h.word === 'many'));
    assert.equal(r.connectorCount, 0);
    assert.match(r.tips.join(' '), /linking words|Upgrade weak/);
  });
});

describe('Wave B adaptive plan + vault queue', () => {
  it('weakest scored skill repeats; exam-eve is light review', () => {
    const plan = buildAdaptivePlan({
      skillBands: { listening: 7, reading: 6.5, writing: 5.5, speaking: 6 },
      daysUntilExam: 7,
      minutesPerDay: 60,
      dueReviewCount: 12
    });
    assert.equal(plan.weakest, 'writing');
    assert.equal(plan.days.filter((d) => d.focus === 'writing').length >= 2, true);
    assert.equal(plan.days[plan.days.length - 1].focus, 'review');
    assert.match(plan.note, /writing is currently your weakest/);
  });

  it('no history gives honest balanced starter note', () => {
    const plan = buildAdaptivePlan({ skillBands: {}, daysUntilExam: null });
    assert.equal(plan.weakest, null);
    assert.match(plan.note, /No scored attempts yet/);
    assert.equal(plan.days.length, 7);
  });

  it('vault queue orders most overdue, then hardest', () => {
    const now = 1_000_000;
    const q = orderVaultQueue([
      { id: 'a', module: 'reading', title: 'A', correctAnswer: 'x', explanation: '', nextReviewAt: now - 1000, easeFactor: 2.5 },
      { id: 'b', module: 'reading', title: 'B', correctAnswer: 'x', explanation: '', nextReviewAt: now - 9000, easeFactor: 2.5 },
      { id: 'c', module: 'reading', title: 'C', correctAnswer: 'x', explanation: '', nextReviewAt: now - 1000, easeFactor: 1.4 }
    ], now);
    assert.deepEqual(q.map((i) => i.id), ['b', 'c', 'a']);
  });
});

describe('Wave B trainer content integrity', () => {
  it('all authored exercises have valid answer keys', () => {
    for (const q of READING_SPEED_PASSAGE.questions) assert.ok(q.answer >= 0 && q.answer < q.options.length);
    for (const p of LISTENING_MAP_TRAINER.places) assert.ok(p.answer >= 0 && p.answer < p.options.length);
    for (const p of READING_HEADINGS_TRAINER.paragraphs) assert.ok(p.answer >= 0 && p.answer < READING_HEADINGS_TRAINER.headings.length);
    assert.equal(new Set(READING_HEADINGS_TRAINER.paragraphs.map((p) => p.answer)).size, 4);
    assert.ok(SPEAKING_SIMULATOR.part1.length >= 3 && SPEAKING_SIMULATOR.part3.length >= 3);
  });

  it('coaches route is wired and labelled practice-only', () => {
    const app = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
    assert.match(app, /case '\/learn\/coaches'/);
    const router = fs.readFileSync(path.join(repoRoot, 'src/router/useAppRouter.ts'), 'utf8');
    assert.match(router, /'\/learn\/coaches'/);
    const page = fs.readFileSync(path.join(repoRoot, 'src/components/pages/CoachesPage.tsx'), 'utf8');
    assert.match(page, /never change CD Exam Mock rules/);
    assert.match(page, /not a phoneme-level pronunciation score/);
    assert.match(page, /api\/writing\/sentence-upgrade/);
    assert.match(page, /recordSM2Review/);
  });
});
