import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  deriveListeningMapPlan,
  mapHeaderLabel,
} from '../../utils/listeningMapVisual';
import {
  estimateSectionFileSeconds,
  estimateStitchedPauseSeconds,
} from '../../utils/listeningCaptions';
import { stableDurationSec } from '../../utils/audioStartPolicy';
import { getListeningModeSets } from '../../utils/listeningModeContent';
import { planListeningSection } from '../../listeningAudio/pipeline';

const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

function mapQuestions(setId: string, part: 1 | 2 | 3 | 4) {
  const set = getListeningModeSets().find((s) => s.id === setId)!;
  const section = set.sections[part];
  return {
    set,
    section,
    questions: section.questions.filter(
      (q) =>
        (q.type || '').toLowerCase().includes('map') ||
        (q.prompt || '').toLowerCase().includes('floor plan')
    ),
  };
}

// ---- Set 17 Part 1 map: header + content match its questions ----

test('map: Set 17 Part 1 header is SECTION 1 with its own landmarks', () => {
  const { section, questions } = mapQuestions('practice-17', 1);
  assert.equal(questions.length, 1);
  const plan = deriveListeningMapPlan({
    sectionNumber: 1,
    title: section.title,
    questions,
  });
  assert.match(plan.header, /SECTION 1$/);
  assert.doesNotMatch(plan.header, /SECTION 2/);
  assert.match(plan.header, /COTSWOLD HERITAGE ARTS CENTRE/);
  assert.equal(plan.subject, 'Pottery Studio');
  assert.deepEqual(
    plan.pins.map((p) => `${p.letter}:${p.label}`),
    [
      'A:Main Visitor Cafe',
      'B:Rose Garden Glasshouse',
      'C:West Gate Arch',
    ]
  );
  // Pins answer Q5 by option letter; no invented campus landmarks.
  assert.equal(plan.clickable, true);
  assert.deepEqual(plan.pins.map((p) => p.answerLetter), ['A', 'B', 'C']);
});

test('map: header section derives from the part, never the title', () => {
  assert.equal(mapHeaderLabel(1, 'Section 2: Coastal Sanctuary'), 'COASTAL SANCTUARY · SECTION 1');
  assert.equal(mapHeaderLabel(2, 'Section 1: Arts Centre'), 'ARTS CENTRE · SECTION 2');
  assert.equal(mapHeaderLabel(3), 'MAP PLAN · SECTION 3');
  assert.equal(mapHeaderLabel(undefined, 'Section 2: X'), 'X');
});

test('map: every map group derives pins from its own questions', () => {
  let groups = 0;
  for (const set of getListeningModeSets()) {
    for (const part of [1, 2, 3, 4] as const) {
      const { section, questions } = mapQuestions(set.id, part);
      if (!questions.length) continue;
      groups += 1;
      const plan = deriveListeningMapPlan({
        sectionNumber: part,
        title: section.title,
        questions,
      });
      assert.ok(plan.header.endsWith(`SECTION ${part}`), `${set.id} P${part}: ${plan.header}`);
      assert.ok(plan.pins.length >= 3, `${set.id} P${part} pins`);
      const labels = plan.pins.map((p) => p.label).join(' ');
      assert.doesNotMatch(labels, /Dining Hall|Clock Tower|North Auditorium|Central Library/);
      if (questions.length > 1) {
        // Labelling group: pins are the prompt-named points with
        // prompt descriptors, reference-only (point letter is not
        // an option letter), and answer names are not printed.
        assert.equal(plan.clickable, false, `${set.id} P${part}`);
        for (const pin of plan.pins) {
          assert.equal(pin.answerLetter, undefined);
          for (const q of questions) {
            assert.ok(
              !(q.correctAnswer || '').includes(pin.label) || pin.label.startsWith('Point'),
              `${set.id} P${part} pin ${pin.letter} leaks answer "${pin.label}"`
            );
          }
        }
      }
    }
  }
  assert.equal(groups, 6, 'six map groups across the five sets');
});

test('map: Set 17 Part 2 points carry prompt descriptors', () => {
  const { section, questions } = mapQuestions('practice-17', 2);
  const plan = deriveListeningMapPlan({ sectionNumber: 2, title: section.title, questions });
  assert.deepEqual(
    plan.pins.map((p) => `${p.letter}:${p.label}`),
    [
      'B:Point B',
      'C:Opposite reedbed',
      'D:Where stream meets estuary',
      'F:At northern extremity',
    ]
  );
});

test('map: component renders the derived plan, sheet passes questions', () => {
  const visuals = read('../../components/cdielts/CDIELTSInteractiveVisuals.tsx');
  assert.match(visuals, /deriveListeningMapPlan/);
  assert.doesNotMatch(visuals, /Main Dining Hall|North Auditorium/);
  const sheet = read('../../components/cdielts/CDIELTSListeningSheet.tsx');
  assert.match(sheet, /questions=\{group\.items\.map\(\(it\) => it\.question\)\}/);
  // Section titles are unique, so the title+section lookup used for
  // ListeningPracticeMode (which passes no questions) is unambiguous.
  const titles = getListeningModeSets().flatMap((s) =>
    ([1, 2, 3, 4] as const).map((p) => s.sections[p].title)
  );
  assert.equal(new Set(titles).size, titles.length);
});

// ---- Duration estimate: one calibrated estimator, no load jump ----

test('duration: estimator models stitched pauses (trailing pad dropped)', () => {
  // Server stitcher: pad every segment except the last, clamp
  // 120ms..30s. The plan's 30s/120s outro check pause never plays.
  assert.equal(
    estimateStitchedPauseSeconds([
      { pauseAfterMs: 20000 },
      { pauseAfterMs: 380 },
      { pauseAfterMs: 120000 },
    ]),
    20.38
  );
  assert.equal(
    estimateStitchedPauseSeconds([{ pauseAfterMs: 90000 }, { pauseAfterMs: 0 }]),
    30,
    'pads cap at 30s'
  );
  assert.equal(estimateStitchedPauseSeconds([{ pauseAfterMs: 30000 }]), 0);
});

test('duration: Set 17 Part 2 estimate lands on the real 06:59 file', () => {
  const { section } = mapQuestions('practice-17', 2);
  // Reaudit: displayed 05:42 (dialogue table) -> 06:59 real file.
  assert.equal(Math.ceil(section.estimatedDurationSec), 342);
  assert.ok(
    Math.abs(section.fileEstimatedDurationSec - 419) <= 3,
    `estimate ${section.fileEstimatedDurationSec} vs real 419`
  );
});

test('duration: every section estimate is the one plan estimator', () => {
  for (const set of getListeningModeSets()) {
    for (const part of [1, 2, 3, 4] as const) {
      const section = set.sections[part];
      const plan = planListeningSection(set.id, set.title, part, section.title, section.script);
      assert.equal(section.fileEstimatedDurationSec, plan.estimatedSeconds);
      assert.equal(plan.estimatedSeconds, estimateSectionFileSeconds(plan.segments));
      // Displayed estimate includes baked pauses, so it is never
      // the dialogue-only table value that caused the +77s jump
      // (Set 16 Part 1's table is itself an outlier at 1.97 wps,
      // so compare against the table only where it is calibrated).
      if (!(set.id === 'practice-16' && part === 1)) {
        assert.ok(
          section.fileEstimatedDurationSec > section.estimatedDurationSec,
          `${set.id} P${part} estimate must include pauses`
        );
      }
    }
  }
});

test('duration: streamed refinements within a second do not move the label', () => {
  assert.equal(stableDurationSec(419, 419.6), 419);
  assert.equal(stableDurationSec(419, 418.2), 419);
  assert.equal(stableDurationSec(419, 425), 425);
  assert.equal(stableDurationSec(0, 419), 419);
});

// ---- Gemini reaudit 7.1: CEFR label + Bangla gloss single source ----

test('cefr: one band->CEFR mapping, VoiceExaminer included', async () => {
  const { cefrLabelFromBand } = await import('../../utils/cefr');
  assert.equal(cefrLabelFromBand(8.0), 'C1 Effective Operational Proficiency');
  assert.equal(cefrLabelFromBand(8.5), 'C2 Mastery');
  assert.equal(cefrLabelFromBand(5.5), 'B2 Vantage');
  assert.equal(cefrLabelFromBand(3.5), 'A2 Waystage');
  const voice = read('../../components/VoiceExaminer.tsx');
  assert.match(voice, /cefrLabelFromBand\(overallBand\)/);
  // Its old invented thresholds: C2 at >=8.0, B1 for everything <5.5.
  assert.doesNotMatch(voice, /overallBand >= 8\.0|C2 \(Mastery\)|B1 \(Threshold\)/);
});

test('gloss: dashboard bank and search deck agree on gloss + CEFR', async () => {
  const { MASTER_VOCAB_DATABASE } = await import('../../data/masterVocabDatabase');
  const { ALL_COMBINED_VOCAB, normalizeVocabTerm } = await import(
    '../../components/VocabDeck'
  );
  // Dashboard Word of the Day reads MASTER_VOCAB_DATABASE; Cmd-K
  // search reads ALL_COMBINED_VOCAB. Same term must show the same
  // Bangla gloss and CEFR level on both (44 glosses / 3 levels
  // diverged before the alignment).
  const byKey = new Map(ALL_COMBINED_VOCAB.map((c) => [normalizeVocabTerm(c.item), c]));
  assert.ok(MASTER_VOCAB_DATABASE.length > 150);
  for (const master of MASTER_VOCAB_DATABASE) {
    const combined = byKey.get(normalizeVocabTerm(master.item));
    assert.ok(combined, `${master.item} present in combined deck`);
    assert.equal(combined!.banglaMeaning, master.banglaMeaning, `${master.item} gloss`);
    assert.equal(combined!.cefr, master.cefr, `${master.item} CEFR`);
  }
});

test('deploy/cache: a new deploy cannot be masked by stale shell/SW', () => {
  const vite = read('../../../vite.config.ts');
  assert.match(vite, /registerType: 'autoUpdate'/);
  assert.match(vite, /skipWaiting: true/);
  assert.match(vite, /clientsClaim: true/);
  assert.match(vite, /cleanupOutdatedCaches: true/);
  const main = read('../../main.tsx');
  assert.match(main, /registration\.update\(\)/);
  // Render server: shell/SW revalidate, only hashed assets immutable.
  const compression = read('../compression.ts');
  assert.match(compression, /endsWith\('\/sw\.js'\)/);
  assert.match(compression, /no-cache, no-store, must-revalidate/);
  // Static hosts match: /sw.js and /index.html never cached.
  const netlify = read('../../../netlify.toml');
  assert.match(netlify, /for = "\/sw\.js"[\s\S]*?no-cache, no-store, must-revalidate/);
  const vercel = JSON.parse(read('../../../vercel.json'));
  for (const source of ['/sw.js', '/index.html']) {
    const entry = vercel.headers.find((h: any) => h.source === source);
    assert.ok(entry, `vercel ${source} headers`);
    assert.match(entry.headers[0].value, /no-cache/);
  }
  // Returning-user vocab cache keeps only mastered flags; gloss/CEFR
  // always come from the fresh deck, never the saved snapshot.
  const deck = read('../../components/VocabDeck.tsx');
  assert.match(deck, /ALL_COMBINED_VOCAB\.map\(item => \(\{\s*\.\.\.item,/);
});
