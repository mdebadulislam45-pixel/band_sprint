import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SPEAKING_PARTNERS } from '../../utils/speakingPartners';
import { LiveTranscript, liveCallUrl, partnerKickoff, formatCallTimer, shouldCorrect, isBanglaOrBanglish } from '../../utils/livePartnerCall';
import { buildLiveVoiceSessionConfig, buildPartnerSystemInstruction } from '../ai/geminiSmartServices';
import { PARTNER_AVATARS } from '../../components/coaches/PartnerAvatar';

test('9 partners, distinct live voices + distinct avatars', () => {
  assert.equal(SPEAKING_PARTNERS.length, 9);
  assert.equal(new Set(SPEAKING_PARTNERS.map((p) => p.liveVoice)).size, 9);
  assert.equal(new Set(SPEAKING_PARTNERS.map((p) => p.speakerId)).size, 9);
  for (const p of SPEAKING_PARTNERS) {
    const a = PARTNER_AVATARS[p.id];
    assert.ok(a, `avatar ${p.id}`);
    assert.ok(a.ageLabel.length > 3 && a.skin && a.hair && a.outfit);
  }
  const specs = Object.values(PARTNER_AVATARS).map((a) => `${a.skin}|${a.hair}|${a.hairStyle}|${a.outfit}`);
  assert.equal(new Set(specs).size, 9, 'no two avatars alike');
  assert.ok(PARTNER_AVATARS.reginald.wrinkles && PARTNER_AVATARS.reginald.beard, 'elder professor reads old');
  assert.ok(PARTNER_AVATARS.aria.skin !== PARTNER_AVATARS.emily.skin, 'ethnicity variety');
});

test('partner live config: own voice, personality, answers questions, barge-in, correction after turn', () => {
  for (const p of SPEAKING_PARTNERS) {
    const cfg = buildLiveVoiceSessionConfig({ partner: p.id, mode: 'free', difficulty: 'standard' });
    assert.equal(cfg.config.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, p.liveVoice);
    assert.match(cfg.config.systemInstruction, new RegExp(p.name.replace('.', '\\.')));
    assert.match(cfg.config.systemInstruction, /TIPS AND QUESTIONS FROM THE STUDENT — always answer them/);
    assert.match(cfg.config.systemInstruction, /barge-in/);
    assert.match(cfg.config.systemInstruction, /Never interrupt mid-answer to correct/);
    assert.match(cfg.config.systemInstruction, /Bangla\/Banglish/);
    assert.match(cfg.config.systemInstruction, /English practice sentence/);
    assert.match(cfg.config.systemInstruction, new RegExp(p.accent));
  }
  const nasrin = buildPartnerSystemInstruction(SPEAKING_PARTNERS.find((p) => p.id === 'nasrin')!, 'part1', 'gentle');
  assert.match(nasrin, /Bangla-supportive mentor/);
  assert.match(nasrin, /Part 1/);
  // Unknown partner falls back to examiner, never crashes
  const fallback = buildLiveVoiceSessionConfig({ partner: 'nobody', voice: 'Fenrir' });
  assert.equal(fallback.config.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Fenrir');
});

test('live transcript accumulates deltas, correction after turn only', () => {
  const t = new LiveTranscript();
  t.append('partner', 'Hello! ');
  t.append('partner', 'How are you?');
  t.append('you', 'Yesterday I go ');
  t.append('you', 'to the market.');
  assert.equal(t.turns.length, 2);
  assert.equal(t.turns[1].text, 'Yesterday I go to the market.');
  assert.equal(t.takePendingUserText(), 'Yesterday I go to the market.');
  assert.equal(t.hasPendingUser, false);
  assert.equal(shouldCorrect('Yesterday I go to the market.'), true);
  assert.equal(shouldCorrect('Yes.'), false);
});

test('Bangla/Banglish detection skips English correction', () => {
  assert.equal(isBanglaOrBanglish('আমি বুঝতে পারছি না, এটা কী হবে?'), true);
  assert.equal(isBanglaOrBanglish('ami bujhi na eta ki hobe'), true);
  assert.equal(isBanglaOrBanglish('Yesterday I went to the market with my friend.'), false);
  assert.equal(shouldCorrect('ami bujhi na eta ki hobe bolen'), false);
});

test('call url + kickoff + timer', () => {
  const url = liveCallUrl({ protocol: 'https:', host: 'band-sprint.onrender.com' }, { partnerId: 'nasrin', mode: 'part1', difficulty: 'gentle' });
  assert.equal(url, 'wss://band-sprint.onrender.com/ws/live-voice?partner=nasrin&mode=part1&difficulty=gentle&lang=auto');
  assert.match(partnerKickoff('Nasrin Rahman', 'free'), /Greet the student/);
  assert.equal(formatCallTimer(125), '02:05');
});

test('call UI wiring: mic stream, barge-in interrupt, fallback, avatar states', () => {
  const call = readFileSync(new URL('../../components/coaches/LivePartnerCall.tsx', import.meta.url), 'utf8');
  assert.match(call, /startMicPcmCapture/);
  assert.match(call, /player\.interrupt\(\)/);
  assert.match(call, /inputTranscript/);
  assert.match(call, /outputTranscript/);
  assert.match(call, /turnComplete/);
  assert.match(call, /fallback/);
  assert.match(call, /PartnerAvatar/);
  const panel = readFileSync(new URL('../../components/coaches/SpeakingPartnersPanel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /LivePartnerCall/);
  assert.match(panel, /PartnerAvatar/);
  const avatar = readFileSync(new URL('../../components/coaches/PartnerAvatar.tsx', import.meta.url), 'utf8');
  assert.match(avatar, /partner-avatar-mouth/);
  assert.match(avatar, /animate-ping/);
  assert.match(avatar, /prefers-reduced-motion/);
});

test('explanation language preference bn/en/auto persists + switches mid-call', async () => {
  const { loadExplainLang, langSwitchInstruction, EXPLAIN_LANG_KEY } = await import('../../utils/livePartnerCall');
  const store = new Map([[EXPLAIN_LANG_KEY, 'bn']]);
  assert.equal(loadExplainLang({ getItem: (k) => store.get(k) ?? null }), 'bn');
  assert.equal(loadExplainLang({ getItem: () => 'junk' }), 'auto');
  assert.match(langSwitchInstruction('bn'), /Bangla/);
  assert.match(langSwitchInstruction('en'), /English only/);
  const bn = buildLiveVoiceSessionConfig({ partner: 'clara', lang: 'bn' });
  assert.match(bn.config.systemInstruction, /Explanation language preference: BANGLA/);
  assert.match(bn.config.systemInstruction, /switch explanation language anytime/);
  const en = buildLiveVoiceSessionConfig({ partner: 'clara', lang: 'en' });
  assert.match(en.config.systemInstruction, /ENGLISH only/);
});
