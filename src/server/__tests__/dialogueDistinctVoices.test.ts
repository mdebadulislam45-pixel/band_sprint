import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { assignDialogueVoices, parseDialogueTurns, resolveTurnSpeakerId } from '../../utils/multiSpeakerAudio.ts';
import { buildTtsCacheKey } from '../../services/ttsClient.ts';

test('generic + named dialogue speakers get distinct studio voices', () => {
  for (const speakers of [
    ['Speaker A', 'Speaker B'],
    ['Man', 'Woman'],
    ['Tutor', 'Student'],
    ['Mrs Carter', 'Dr Patel', 'Mr Lee', 'Professor Reed'],
    ['Receptionist', 'Caller', 'Narrator'],
  ]) {
    const a = assignDialogueVoices(speakers, 'en-GB');
    const ids = speakers.map((s) => a[s]);
    assert.equal(new Set(ids).size, ids.length, `${speakers.join('/')} -> ${ids.join(',')}`);
  }
});

test('parsed turns resolve distinct speakerIds and distinct cache hashes', () => {
  const turns = parseDialogueTurns('Receptionist: Good morning, how can I help?\nCaller: I would like to book a room.\nReceptionist: For how many nights?');
  const speakers = [...new Set(turns.map((t) => t.speaker))];
  const ids = turns.map((t) => resolveTurnSpeakerId(t, speakers, 'en-GB'));
  assert.notEqual(ids[0], ids[1]);
  assert.equal(ids[0], ids[2]);
  const hashes = turns.map((t, i) => buildTtsCacheKey({ text: 'Same words here.', speakerId: ids[i] }));
  assert.notEqual(hashes[0], hashes[1], 'same text, different speaker must not share cache');
});

test('all listening surfaces route through distinct-voice dialogue paths', () => {
  const surfaces = [
    '../../components/cdielts/CDIELTSExamMode.tsx',
    '../../components/listening/AuthenticIELTSListeningTest.tsx',
    '../../components/listening/RealisticIELTSListeningTest.tsx',
    '../../components/listening/ListeningExamMockMode.tsx',
    '../../components/listening/ListeningPracticeMode.tsx',
    '../../components/practice/PracticePapers10to21Runner.tsx',
    '../../services/AudioManager.ts',
    '../../utils/britishVoice.ts',
  ];
  for (const rel of surfaces) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.match(src, /playDialogue|MultiSpeakerAudioPlayer/, rel);
  }
  const audio = fs.readFileSync(new URL('../../services/audioService.ts', import.meta.url), 'utf8');
  assert.match(audio, /genericAssignment/);
  assert.match(audio, /devicePersonaProsody\(options\?\.speakerId/); // per-persona pitch/rate on device fallback
  const server = fs.readFileSync(new URL('../../../server.ts', import.meta.url), 'utf8');
  assert.match(server, /buildStudioTtsCacheKey\(\{[\s\S]*?speakerId: character\.id,[\s\S]*?geminiVoice,/, 'server cache hash includes speaker+voice');
});

test('real CD listening timing: reading, group break, answer check', async () => {
  const { planListeningSection } = await import('../../listeningAudio/pipeline.ts');
  const script = 'Receptionist: Good morning.\nCaller: Hello, I need a room.\nNarrator: Now look at questions 6 to 10.\nReceptionist: For two nights?';
  const p1 = planListeningSection('set-x', 'Set X', 1, 'Booking', script);
  assert.equal(p1.segments[0].pauseAfterMs, 20000, '20s reading time');
  assert.ok(p1.segments.some((s) => s.pauseAfterMs === 15000), '15s mid-part question-group break');
  assert.equal(p1.segments[p1.segments.length - 1].pauseAfterMs, 30000, 'half-minute check parts 1-3');
  const p4 = planListeningSection('set-x', 'Set X', 4, 'Lecture', 'Lecturer: Today we discuss rivers.');
  assert.equal(p4.segments[p4.segments.length - 1].pauseAfterMs, 120000, '2-minute final check');
  const speakers = new Set(p1.segments.filter((s) => s.kind === 'dialogue').map((s) => s.speakerId));
  assert.equal(speakers.size, 2, 'two dialogue speakers, two voices');
});
