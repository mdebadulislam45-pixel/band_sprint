/**
 * Generate listening audio manifest + sample plan locally; on the server
 * (GEMINI_API_KEY present) POST /api/listening-audio/prewarm generates
 * the mastered MP3s. Without keys this is honest: status stays
 * pending-generation, no fake audio is written.
 * Usage: npx tsx scripts/generate-listening-audio.ts [--sample]
 */
import fs from 'fs';
import path from 'path';
import { buildListeningAudioManifest, buildListeningAudioPlans } from '../src/listeningAudio/pipeline.ts';
import { MOCK_EXAM_SETS } from '../src/data/mockExams.ts';

const plans = buildListeningAudioPlans(MOCK_EXAM_SETS as any);
const manifest = buildListeningAudioManifest(plans);
const outDir = path.join(process.cwd(), 'public/listening-audio');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
const sample = plans[0];
fs.writeFileSync(path.join(outDir, 'sample-section-plan.json'), JSON.stringify({
  note: process.env.GEMINI_API_KEY
    ? 'Key present: run server prewarm to synthesize this sample section.'
    : 'No GEMINI_API_KEY locally: sample is the exact segment/voice/pause plan the server will synthesize on deploy.',
  setId: sample.setId, section: sample.section, planHash: sample.planHash,
  speakers: sample.speakers, segments: sample.segments.slice(0, 12),
}, null, 2));
console.log(`Listening audio: ${manifest.totals.sets} sets, ${manifest.totals.sections} sections, ` +
  `${manifest.totals.segments} segments, ~${manifest.totals.estimatedMinutes} min, status pending-generation`);
