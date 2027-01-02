import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SPEAKING_PARTNERS } from '../../utils/speakingPartners.ts';
import {
  PARTNER_SEARCH_INDEX,
  PARTNER_SEARCH_DESTINATION
} from '../../utils/partnerSearchIndex.ts';
import {
  PROFESSIONAL_STUDIO_VOICES,
  getStudioVoiceDisclosure
} from '../../config/voiceConfig.ts';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

test('partner cards: per-card AI label before Call, no availability claim', () => {
  const panel = read('src/components/coaches/SpeakingPartnersPanel.tsx');
  const card = panel.slice(panel.indexOf('SPEAKING_PARTNERS.map'));
  const labelAt = card.indexOf('AI partner — not a real person');
  const callAt = card.indexOf('Call {first}');
  assert.ok(labelAt > -1 && callAt > labelAt, 'AI label must render before the Call button');
  assert.match(card, /No one is online or waiting — this AI starts when you tap Call/);
  assert.match(card, /aria-label=\{`Call \$\{p\.name\}, AI partner \(not a real person\)`\}/);
  assert.doesNotMatch(panel, /Available now|Online now/i);
});

test('voice settings disclosure: no ghost Alistair/Northern names, sharing still disclosed', () => {
  for (const persona of PROFESSIONAL_STUDIO_VOICES) {
    const d = getStudioVoiceDisclosure(persona);
    assert.doesNotMatch(d.summary, /Alistair/, persona.speakerId);
    assert.doesNotMatch(d.summary, /Northern (UK|English)/, persona.speakerId);
    // Full-roster truth is kept in the arrays even when names are hidden.
    if (d.sharedEdgeVoiceWith.length > 0) {
      assert.match(d.edgeSummary, /shared with /, persona.speakerId);
    }
    if (d.sharedGeminiVoiceWith.length > 0) {
      assert.match(d.geminiSummary, /shared with |also used/, persona.speakerId);
    }
  }
  // Fallback sharing with non-grid personas is disclosed generically.
  const niamh = PROFESSIONAL_STUDIO_VOICES.find((v) => v.speakerId === 'voice_v2_ie_f')!;
  assert.match(
    getStudioVoiceDisclosure(niamh).edgeSummary,
    /en-IE-EmilyNeural, shared with other BandSprint personas? not listed here/
  );
});

test('global search indexes partners: "Clara" finds Dr. Clara Sterling', () => {
  // Index stays in sync with the real partner roster.
  assert.deepEqual(
    PARTNER_SEARCH_INDEX.map((p) => [p.id, p.name, p.title, p.accent]),
    SPEAKING_PARTNERS.map((p) => [p.id, p.name, p.title, p.accent])
  );
  const clara = PARTNER_SEARCH_INDEX.filter((p) =>
    `${p.name} ${p.title} ${p.accent}`.toLowerCase().includes('clara')
  );
  assert.equal(clara.length, 1);
  assert.equal(clara[0].name, 'Dr. Clara Sterling');
  assert.equal(PARTNER_SEARCH_DESTINATION, '/learn/coaches/partners');
  const modal = read('src/components/modals/GlobalSearchModal.tsx');
  assert.match(modal, /PARTNER_SEARCH_INDEX\.filter/);
  assert.match(modal, /AI speaking partner/);
  assert.match(modal, /onNavigate\(PARTNER_SEARCH_DESTINATION\)/);
});

test('speaking page cannot start invisible after 404 → Home', () => {
  const app = read('src/App.tsx');
  // CSS-only route entrance keyed by route, starting at opacity
  // 0.35 — never 0, so a route cannot start invisible.
  assert.match(app, /className=\{routeTransitionClass\(hideExamChrome\)\}/);
  const logic = read('src/components/common/premiumEffectsLogic.ts');
  assert.match(logic, /'page-shell bs-route-enter/);
  const css = read('src/index.css');
  assert.match(css, /@keyframes bs-route-enter \{\s*from \{\s*opacity: 0\.35;/); // never 0
  assert.doesNotMatch(app, /initial=\{isFullScreenSection \? \{ opacity: 0 \}/);
  const selector = read('src/components/speaking/SpeakingModeSelector.tsx');
  assert.doesNotMatch(selector, /className="[^"]*animate-fade-in/);
});

test('reading practice headings carry explicit colours', () => {
  const reading = read('src/components/reading/ReadingPracticeMode.tsx');
  for (const heading of [
    'Choose a Reading Test',
    'Reading practice library',
    'Full 40-Question Reading Practice Sets'
  ]) {
    const at = reading.indexOf(heading);
    assert.ok(at > -1, heading);
    const tag = reading.slice(reading.lastIndexOf('<h', at), at);
    assert.match(tag, /text-(white|\[#0E1F1E\])/, `${heading}: ${tag}`);
  }
  // Passage heading too, and no bg-only wrappers left to inherit from.
  assert.match(
    reading,
    /<h1 className="font-display text-lg sm:text-xl font-bold leading-snug text-\[#0E1F1E\] dark:text-white">/
  );
  assert.doesNotMatch(reading, /bg-\[#F7F9F8\] dark:bg-\[#0B1514\]`\}>/);
});
