import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripMarkdownMarkers } from '../../utils/plainText';
import { formatAudioVoiceLabel } from '../../services/audioService';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

function allTsx(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...allTsx(full));
    else if (entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

describe('Phase A5 — no internal/engineering labels on student screens', () => {
  it('voice label is plain language and never leaks a raw voice ID', () => {
    assert.equal(
      formatAudioVoiceLabel(null),
      'Practice audio uses computer voices, not real exam recordings.'
    );
    const label = formatAudioVoiceLabel({
      requestedVoice: 'en-GB-RyanNeural',
      actualVoice: 'en-GB-RyanNeural:official-uk-rp-male-arthur-examiner-v18',
      provider: 'edge-tts',
      fallbackStatus: 'none',
      isConfirmed: true,
      isFallback: false,
    } as any);
    // Edge-family provider = fallback voice, disclosed as such.
    assert.equal(label, 'Practice audio uses a fallback computer voice, not real exam recordings.');
    assert.doesNotMatch(label, /Neural|en-GB|v18/);
  });

  it('student components contain no SM-2, model names, or Official-Style wording', () => {
    const banned = ['SM-2', 'gemini-decision', 'Official-Style', 'Attach Official Audio', 'Volumes 10–21'];
    const dataTs = fs
      .readdirSync(path.join(repoRoot, 'src/data'))
      .filter((f) => f.endsWith('.ts'))
      .map((f) => path.join(repoRoot, 'src/data', f));
    for (const file of [...allTsx(path.join(repoRoot, 'src/components')), ...dataTs]) {
      // Student screens = rendered text; code comments are not shown
      // to students, so strip them before the banned-term scan.
      const text = fs.readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      const terms = file.includes(`${path.sep}data${path.sep}`) ? ['SM-2'] : banned;
      for (const term of terms) {
        assert.ok(!text.includes(term), `${term} still in ${path.relative(repoRoot, file)}`);
      }
    }
  });

  it('markdown markers are stripped from explanation text', () => {
    assert.equal(stripMarkdownMarkers('Use **however** here'), 'Use however here');
    assert.equal(stripMarkdownMarkers('**বাংলা** ব্যাখ্যা'), 'বাংলা ব্যাখ্যা');
    assert.equal(stripMarkdownMarkers(null), '');
  });

  it('not-affiliated disclaimer stays intact', () => {
    const practice = read('src/components/pages/PracticePage.tsx');
    assert.match(practice, /not the official IELTS test/);
  });
});
