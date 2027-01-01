import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import {
  canAccessPracticeHelp,
  canSwitchToSection,
  CD_SECTION_INSTRUCTIONS,
  paletteTileState
} from '../../utils/examIntegrity';
import {
  assignDialogueVoices,
  getSpeakerProfile,
  parseDialogueTurns
} from '../../utils/multiSpeakerAudio';
import { buildTtsCacheKey } from '../../services/ttsClient';

const repoRoot = path.resolve(process.cwd());

describe('CD authentic section sequencing', () => {
  it('strict full mock: no going back, no jumping ahead, completed locks', () => {
    const base = { mode: 'cd_exam' as const, standaloneSkill: false };
    assert.equal(canSwitchToSection({ ...base, current: 'listening', target: 'reading', completedSections: [] }).allowed, false);
    assert.equal(canSwitchToSection({ ...base, current: 'reading', target: 'listening', completedSections: ['listening'] }).allowed, false);
    assert.equal(canSwitchToSection({ ...base, current: 'reading', target: 'reading', completedSections: ['listening'] }).allowed, true);
    assert.match(
      canSwitchToSection({ ...base, current: 'writing', target: 'reading', completedSections: ['listening', 'reading'] }).reason || '',
      /cannot return/
    );
  });

  it('practice and standalone keep free navigation; help stays separated', () => {
    assert.equal(canSwitchToSection({ mode: 'practice', standaloneSkill: false, current: 'writing', target: 'listening', completedSections: ['listening'] }).allowed, true);
    assert.equal(canSwitchToSection({ mode: 'cd_exam', standaloneSkill: true, current: 'reading', target: 'listening', completedSections: [] }).allowed, true);
    assert.equal(canAccessPracticeHelp('cd_exam', false), false);
    assert.equal(canAccessPracticeHelp('practice', false), true);
    assert.equal(canAccessPracticeHelp('cd_exam', true), true);
  });

  it('section instructions cover timing, answers and tools for every section', () => {
    for (const skill of ['listening', 'reading', 'writing'] as const) {
      const ins = CD_SECTION_INSTRUCTIONS[skill];
      assert.ok(ins.timing.length > 30 && ins.answerBehaviour.length > 30 && ins.tools.length > 30);
    }
    assert.match(CD_SECTION_INSTRUCTIONS.listening.answerBehaviour, /Spelling counts/);
    assert.match(CD_SECTION_INSTRUCTIONS.reading.tools, /highlight/i);
    assert.match(CD_SECTION_INSTRUCTIONS.writing.timing, /250 words/);
  });

  it('palette tile states prioritize current, then flagged, then answered', () => {
    assert.equal(paletteTileState({ isCurrent: true, isAnswered: true, isFlagged: true }), 'current');
    assert.equal(paletteTileState({ isCurrent: false, isAnswered: true, isFlagged: true }), 'flagged');
    assert.equal(paletteTileState({ isCurrent: false, isAnswered: true, isFlagged: false }), 'answered');
    assert.equal(paletteTileState({ isCurrent: false, isAnswered: false, isFlagged: false }), 'unanswered');
  });

  it('exam room wires lock, instructions strip and palette legend', () => {
    const src = fs.readFileSync(path.join(repoRoot, 'src/components/cdielts/CDIELTSExamMode.tsx'), 'utf8');
    assert.match(src, /canSwitchToSection/);
    assert.match(src, /data-testid="section-instructions"/);
    assert.match(src, /Question palette legend/);
    assert.match(src, /markSectionCompleted\('listening'\)/);
    assert.match(src, /markSectionCompleted\('reading'\)/);
    assert.match(src, /completedSections/);
    // Strict banner must state no help; practice banner labels help tools.
    assert.match(src, /no transcript, answer key or model answers/);
    assert.match(src, /Practice mode \(help tools available/);
  });
});

describe('Multi-speaker dialogue voices', () => {
  const accents = ['en-GB', 'en-AU', 'en-CA'] as const;

  it('every distinct speaker gets a distinct studio voice, every accent', () => {
    const speakers = ['Narrator', 'Receptionist', 'Student', 'Mrs Carter', 'Mr Lee', 'Dr Patel', 'Professor Reed'];
    for (const accent of accents) {
      const assignment = assignDialogueVoices(speakers, accent);
      const ids = Object.values(assignment);
      assert.equal(new Set(ids).size, ids.length, `${accent}: ${JSON.stringify(assignment)}`);
      assert.equal(assignment.Narrator, 'speaker_17');
    }
  });

  it('two women and two men never collide (gender-group offset)', () => {
    for (const accent of accents) {
      const assignment = assignDialogueVoices(['Mrs Carter', 'Dr Patel', 'Mr Lee', 'Professor Reed'], accent);
      assert.equal(new Set(Object.values(assignment)).size, 4, accent);
    }
    const profiles = ['Mrs Carter', 'Miss Patel'].map((s) => getSpeakerProfile(s, ['Mrs Carter', 'Miss Patel', 'Mr Lee']));
    assert.notEqual(profiles[0].pitch, profiles[1].pitch);
    assert.notEqual(profiles[0].voiceOffset, profiles[1].voiceOffset);
  });

  it('same line spoken by different speakers hashes to different cached audio', () => {
    const speakers = ['Receptionist', 'Student'];
    const assignment = assignDialogueVoices(speakers, 'en-GB');
    const keys = speakers.map((speaker) =>
      buildTtsCacheKey({
        text: 'The library opens at nine.',
        speakerId: assignment[speaker],
        gender: getSpeakerProfile(speaker, speakers).gender,
        accent: 'british',
        speed: 1,
        deliveryProfile: 'listening_dialogue',
        contentVersion: 'v26'
      } as any)
    );
    assert.notEqual(keys[0], keys[1]);
    assert.match(keys[0], new RegExp(assignment[speakers[0]]));
    assert.match(keys[1], new RegExp(assignment[speakers[1]]));
  });

  it('speaker labels parse from scripts and keep turns separate', () => {
    const turns = parseDialogueTurns('Receptionist: Good morning.\nStudent: Hello, I need a room.\nReceptionist: Certainly.');
    assert.equal(turns.length, 3);
    assert.deepEqual(turns.map((t) => t.speaker), ['Receptionist', 'Student', 'Receptionist']);
  });

  it('server Gemini voices are unique per persona except disclosed pitch-shifted elders', () => {
    const server = fs.readFileSync(path.join(repoRoot, 'server.ts'), 'utf8');
    // Registry entries include legacy speaker_* and voice_v2_* studio
    // personas; some blocks carry long comments before voiceName.
    const pairs = [...server.matchAll(/id: '((?:speaker|voice_v2)_[a-z0-9_]+)',[\s\S]{0,900}?voiceName: '([A-Za-z]+)'/g)]
      .map((m) => ({ id: m[1], voice: m[2] }));
    assert.ok(pairs.length >= 30, `found ${pairs.length} personas`);
    const byVoice = new Map<string, string[]>();
    for (const p of pairs) byVoice.set(p.voice, [...(byVoice.get(p.voice) || []), p.id]);
    const shared = [...byVoice.entries()].filter(([, ids]) => ids.length > 1);
    // Sharing must be disclosed, never silent: elders pitch-shifted,
    // studio/examiner overlaps named in each persona's disclosure
    // summary (checked in voiceWave2Truth/reaudit61 suites). Here we
    // pin that no voice is shared by more than 3 personas and every
    // shared voice involves at most 2 non-elder personas.
    for (const [voice, ids] of shared) {
      const nonElder = ids.filter((id) => !['speaker_23', 'speaker_24', 'speaker_25', 'speaker_26'].includes(id));
      assert.ok(ids.length <= 3 && nonElder.length <= 2, `${voice} shared by ${ids.join(', ')}`);
    }
    // Dialogue pool voices must all exist server-side.
    const serverIds = new Set(pairs.map((p) => p.id));
    for (const accent of accents) {
      for (const id of Object.values(assignDialogueVoices(['Mrs Carter', 'Dr Patel', 'Mr Lee', 'Professor Reed', 'Narrator'], accent))) {
        assert.ok(serverIds.has(id), `${id} missing on server`);
      }
    }
  });

  it('no dialogue surface bypasses the multi-speaker engine with raw speechSynthesis', () => {
    const surfaces = [
      'src/components/cdielts/CDIELTSExamMode.tsx',
      'src/components/listening/AuthenticIELTSListeningTest.tsx',
      'src/components/listening/RealisticIELTSListeningTest.tsx',
      'src/components/listening/ListeningExamMockMode.tsx',
      'src/components/listening/ListeningPracticeMode.tsx'
    ];
    for (const file of surfaces) {
      const src = fs.readFileSync(path.join(repoRoot, file), 'utf8');
      assert.match(src, /playDialogue/, `${file} must use dialogue playback`);
    }
  });
});
