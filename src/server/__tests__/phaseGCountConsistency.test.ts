import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateAchievements,
  getAchievementCounts,
  getGamificationStats
} from '../../services/achievementService';
import {
  IELTS_ACCENTS,
  PROFESSIONAL_STUDIO_VOICES
} from '../../config/voiceConfig';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('Phase G — badge count single source', () => {
  it('collapsed row, banner and panel counts all derive from one badge list', () => {
    const badges = evaluateAchievements(null, 0);
    const counts = getAchievementCounts(badges);
    assert.equal(counts.totalCount, badges.length);
    assert.equal(
      counts.unlockedCount,
      badges.filter((b) => b.isUnlocked).length
    );
    // Expanded panel stats must agree with the same derivation.
    const stats = getGamificationStats(badges, null);
    assert.equal(stats.unlockedCount, counts.unlockedCount);
    assert.equal(stats.totalCount, counts.totalCount);
  });

  it('Profile collapsed row, banner strip and panel share the hook/helper', () => {
    const panel = read('src/components/profile/BandSprintAchievementsPanel.tsx');
    assert.match(panel, /useEvaluatedAchievementBadges/);
    assert.match(panel, /export const AchievementsCountSummary/);
    assert.match(panel, /getAchievementCounts\(badges\)/);
    // No second, independently-derived unlocked/total pair in the panel file.
    assert.doesNotMatch(panel, /unlockedCount: unlocked\.length/);
    assert.doesNotMatch(panel, /totalCount: badges\.length/);

    const profile = read('src/components/pages/ProfilePage.tsx');
    assert.match(profile, /<AchievementsCountSummary/);
    assert.match(profile, /<PinnedBadgesStrip/);
    assert.match(profile, /<BandSprintAchievementsPanel/);
  });
});

describe('Phase G — voice/accent counts derived, never hardcoded', () => {
  it('accent and voice lists are non-empty and internally consistent', () => {
    assert.ok(IELTS_ACCENTS.length > 0);
    assert.ok(PROFESSIONAL_STUDIO_VOICES.length > 0);
    for (const voice of PROFESSIONAL_STUDIO_VOICES) {
      assert.ok(
        IELTS_ACCENTS.includes(voice.accent),
        `${voice.name} accent ${voice.accent} must be a listed IELTS accent`
      );
    }
  });

  it('Settings summary derives counts from the actual lists', () => {
    const profile = read('src/components/pages/ProfilePage.tsx');
    assert.match(profile, /\{IELTS_ACCENTS\.length\} IELTS accent targets/);
    assert.match(profile, /\{STUDIO_VOICE_COUNTS\.personas\} studio personas/);
    assert.match(profile, /\{STUDIO_VOICE_COUNTS\.distinctGeminiVoices\} distinct Gemini voices/);
    assert.match(profile, /\{STUDIO_VOICE_COUNTS\.distinctEdgeBaseVoices\} distinct Edge base voices/);
    assert.doesNotMatch(profile, /\b\d+ IELTS accents/);
    assert.doesNotMatch(profile, /\b\d+ studio (neural voices|personas)/);
  });

  it('accent panel and audition modal derive the accent count', () => {
    const panel = read('src/components/profile/AccentAndVoiceStudioPanel.tsx');
    assert.match(panel, /Select IELTS Accent Target \(\{IELTS_ACCENTS\.length\} accents/);
    assert.match(panel, /New roster — \{STUDIO_VOICE_COUNTS\.personas\} voices/);
    assert.match(panel, /\{STUDIO_VOICE_COUNTS\.distinctEdgeConfigs\} distinct Edge voice\+prosody configs/);
    assert.doesNotMatch(panel, /\(\d+ accents\)/);

    const modal = read('src/components/audio/AccentAuditionModal.tsx');
    assert.match(modal, /all \{IELTS_ACCENTS\.length\} official IELTS accent targets/);
    assert.match(modal, /\{STUDIO_VOICE_COUNTS\.distinctGeminiVoices\} distinct Gemini voices/);
    assert.doesNotMatch(modal, /all \d+ official IELTS accents/);
  });
});
