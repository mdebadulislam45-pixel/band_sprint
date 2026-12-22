import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { Modality, ThinkingLevel } from '@google/genai';
import {
  CHAT_TIER_SPECS,
  resolveChatTierSpec,
  buildLiveVoiceSessionConfig,
  buildLiveTranslateSessionConfig,
  buildDecisionPresetQuestions,
  sanitizeDecisionKey,
} from '../ai/geminiSmartServices';
import { LiveVoiceConversationPanel } from '../../components/ai/LiveVoiceConversationPanel';
import { GeminiChatbotPanel } from '../../components/ai/GeminiChatbotPanel';
import { LiveTranslationPanel } from '../../components/ai/LiveTranslationPanel';
import { DecisionScorerPanel } from '../../components/ai/DecisionScorerPanel';

const FORBIDDEN_PAID_MODELS = new Set([
  'gemini-4-carbon',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-3-pro-image',
  'gemini-nano-banana-3',
  'gemini-3.1-flash-lite-image',
  'gemini-omni-1.2-flash',
  'genie-4',
]);

test('chat tier resolution strictly uses free-tier compatible Gemini models', () => {
  const tiers = ['deep', 'interactive', 'general', 'fast', 'unknown'] as const;
  for (const tier of tiers) {
    const spec = resolveChatTierSpec(tier);
    assert.equal(FORBIDDEN_PAID_MODELS.has(spec.model), false, `Paid model leaked for ${tier}`);
    assert.ok(
      spec.model === 'gemini-4-hydrogen' || spec.model === 'gemini-3.5-flash-lite',
      `Unexpected model ${spec.model}`
    );
  }
  assert.equal(CHAT_TIER_SPECS.deep.thinkingLevel, 'xhigh');
  assert.equal(CHAT_TIER_SPECS.fast.thinkingLevel, 'minimal');
});

test('Live Voice config enforces gemini-4-live audio rules and valid ThinkingLevel', () => {
  const cfg = buildLiveVoiceSessionConfig({
    voice: 'Fenrir',
    part: '2',
    thinking: 'high',
    bilingualHint: true,
  });

  assert.equal(cfg.model, 'gemini-4-live');
  assert.deepEqual(cfg.config.responseModalities, [Modality.AUDIO]);
  assert.equal(cfg.config.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Fenrir');
  assert.equal(cfg.config.thinkingConfig.thinkingLevel, ThinkingLevel.HIGH);
  assert.equal((cfg.config as any).enableAffectiveDialog, undefined);
  assert.equal((cfg.config as any).proactivity, undefined);

  // Guard against XHIGH sneaking in
  const fallbackThinking = buildLiveVoiceSessionConfig({ thinking: 'xhigh' });
  assert.equal(fallbackThinking.config.thinkingConfig.thinkingLevel, ThinkingLevel.MINIMAL);
});

test('Live Translation config enforces gemini-4-live-translate interpreter constraints', () => {
  const mirrorCfg = buildLiveTranslateSessionConfig({ targetLang: 'bn', voice: 'mirror' });
  assert.equal(mirrorCfg.model, 'gemini-4-live-translate');
  assert.equal(mirrorCfg.targetLanguageCode, 'bn');
  assert.equal(mirrorCfg.config.translationConfig.echoTargetLanguage, false);
  assert.deepEqual(mirrorCfg.config.responseModalities, [Modality.AUDIO]);
  assert.equal(mirrorCfg.config.speechConfig, undefined);
  assert.equal(mirrorCfg.config.tools, undefined);
  assert.equal(mirrorCfg.config.thinkingConfig, undefined);
  assert.equal(mirrorCfg.config.systemInstruction, undefined);

  const presetCfg = buildLiveTranslateSessionConfig({ targetLang: 'es', voice: 'Kore' });
  assert.equal(presetCfg.targetLanguageCode, 'es');
  assert.equal(presetCfg.config.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Kore');
});

test('Decisions preset builders conform to gemini-decision-2 rules', () => {
  const keyPattern = /^[A-Za-z0-9_-]{1,64}$/;
  assert.match(sanitizeDecisionKey('task response!@#', 'fallback'), keyPattern);

  for (const preset of [
    'writing_rubric_check',
    'speaking_transcript_triage',
    'study_priority_router',
  ] as const) {
    const questions = buildDecisionPresetQuestions(preset);
    const keys = Object.keys(questions);
    assert.ok(keys.length >= 3);
    for (const k of keys) {
      assert.match(k, keyPattern);
      const q = questions[k];
      assert.ok(q.instructions.length > 5);
      if (q.type === 'choice') {
        assert.ok(Object.keys(q.criteria).length >= 2);
        assert.equal('none_of_the_above' in q.criteria, false);
      }
      if (q.type === 'score') {
        assert.ok(q.criteria.length >= 2);
      }
    }
  }
});

test('all 4 smart Gemini UI panels render cleanly in SSR', () => {
  const html1 = renderToString(React.createElement(LiveVoiceConversationPanel));
  const html2 = renderToString(React.createElement(GeminiChatbotPanel));
  const html3 = renderToString(React.createElement(LiveTranslationPanel));
  const html4 = renderToString(React.createElement(DecisionScorerPanel));

  assert.match(html1, /Live voice/);
  assert.doesNotMatch(html1, /gemini-4-live/);
  assert.match(html2, /Interactions API/);
  assert.match(html3, /Live translation/);
  assert.doesNotMatch(html3, /gemini-4-live-translate/);
  assert.match(html4, /BandSprint AI/);
});
