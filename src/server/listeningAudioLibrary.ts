/**
 * Server listening-audio library: pre-generates one loudness-mastered
 * multi-speaker MP3 per listening section, caches by plan hash on disk,
 * and serves the identical file to every device (exam once-only and
 * practice replay are client rules over the same recording).
 * Synthesis is injected from server.ts (Gemini primary, Edge fallback,
 * truthful provider labels) — this module never fabricates audio: a
 * section is 'ready' only when every segment synthesized and stitched.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  buildListeningAudioManifest, buildListeningAudioPlans,
  type ListeningAudioManifest, type ListeningSectionPlan,
} from '../listeningAudio/pipeline.ts';
import { MOCK_EXAM_SETS } from '../data/mockExams.ts';

export interface SegmentSynthResult { buffer: Buffer; providerUsed: string; actualVoiceId: string }
export type SegmentSynthesizer = (
  text: string, speakerId: string, gender: 'male' | 'female', deliveryProfile: string,
) => Promise<SegmentSynthResult | null>;
export type DialogueStitcher = (
  turns: Array<{ buffer: Buffer; pauseAfterMs?: number }>,
) => Promise<Buffer>;

export interface SectionAudioMeta {
  planHash: string; audioSha256: string; bytes: number; providers: string[];
  voices: string[]; generatedAt: string; segmentCount: number;
}

export class ListeningAudioLibrary {
  private plans: ListeningSectionPlan[];
  private inflight = new Map<string, Promise<SectionAudioMeta | null>>();
  private queue: Promise<unknown> = Promise.resolve();
  constructor(
    private cacheDir: string,
    private synthesize: SegmentSynthesizer,
    private stitch: DialogueStitcher,
    plans = buildListeningAudioPlans(MOCK_EXAM_SETS as any),
  ) { this.plans = plans; fs.mkdirSync(cacheDir, { recursive: true }); }

  private fileFor(plan: ListeningSectionPlan) {
    return path.join(this.cacheDir, `listening_${plan.setId}_s${plan.section}_${plan.planHash}.mp3`);
  }
  private metaFor(plan: ListeningSectionPlan) { return `${this.fileFor(plan)}.meta.json`; }
  find(setId: string, section: number) {
    return this.plans.find((p) => p.setId === setId && p.section === section) || null;
  }
  async readyMeta(plan: ListeningSectionPlan): Promise<SectionAudioMeta | null> {
    try {
      const [metaRaw, stat] = await Promise.all([
        fs.promises.readFile(this.metaFor(plan), 'utf8'), fs.promises.stat(this.fileFor(plan)),
      ]);
      const meta = JSON.parse(metaRaw) as SectionAudioMeta;
      return meta.planHash === plan.planHash && stat.size > 4096 ? meta : null;
    } catch { return null; }
  }
  async manifest(): Promise<ListeningAudioManifest & { ready: number }> {
    const ready = new Set<string>();
    for (const plan of this.plans) if (await this.readyMeta(plan)) ready.add(plan.planHash);
    return { ...buildListeningAudioManifest(this.plans, ready), ready: ready.size };
  }
  /** Generate (or return cached) mastered MP3 for one section. Deduped. */
  generate(plan: ListeningSectionPlan): Promise<SectionAudioMeta | null> {
    const key = plan.planHash;
    if (!this.inflight.has(key)) {
      const run = this.queue.then(() => this.generateNow(plan));
      this.queue = run.catch((): null => null);
      this.inflight.set(key, run.finally(() => this.inflight.delete(key)));
    }
    return this.inflight.get(key)!;
  }
  private async generateNow(plan: ListeningSectionPlan): Promise<SectionAudioMeta | null> {
    const existing = await this.readyMeta(plan);
    if (existing) return existing;
    const turns: Array<{ buffer: Buffer; pauseAfterMs?: number }> = [];
    const providers = new Set<string>(); const voices = new Set<string>();
    for (const seg of plan.segments) {
      const result = await this.synthesize(seg.text, seg.speakerId, seg.gender, seg.deliveryProfile);
      if (!result || result.buffer.length < 256) return null; // partial = failure, never served
      providers.add(result.providerUsed); voices.add(result.actualVoiceId);
      turns.push({ buffer: result.buffer, pauseAfterMs: seg.pauseAfterMs });
    }
    const families = new Set([...providers].map((p) => p.startsWith('gemini') ? 'gemini' : p));
    if (families.size > 1) return null; // never bake mixed-provider audio as canonical
    const mastered = await this.stitch(turns); // ffmpeg loudnorm I=-16 TP=-1.5 in server stitcher
    if (!mastered || mastered.length < 4096) return null;
    const meta: SectionAudioMeta = {
      planHash: plan.planHash,
      audioSha256: crypto.createHash('sha256').update(mastered).digest('hex'),
      bytes: mastered.length, providers: [...providers], voices: [...voices],
      generatedAt: new Date().toISOString(), segmentCount: plan.segments.length,
    };
    const tmp = `${this.fileFor(plan)}.tmp-${process.pid}`;
    await fs.promises.writeFile(tmp, mastered);
    await fs.promises.rename(tmp, this.fileFor(plan)); // atomic publish
    await fs.promises.writeFile(this.metaFor(plan), JSON.stringify(meta, null, 2));
    return meta;
  }
  /** Sequential prewarm of the whole library (deploy/boot, quota-safe). */
  async prewarm(limit = Infinity): Promise<{ ready: number; failed: number; total: number }> {
    let ready = 0, failed = 0;
    for (const plan of this.plans.slice(0, limit)) {
      (await this.generate(plan)) ? ready++ : failed++;
    }
    return { ready, failed, total: Math.min(limit, this.plans.length) };
  }
  async readAudio(plan: ListeningSectionPlan): Promise<{ buffer: Buffer; meta: SectionAudioMeta } | null> {
    const meta = (await this.readyMeta(plan)) || (await this.generate(plan));
    if (!meta) return null;
    return { buffer: await fs.promises.readFile(this.fileFor(plan)), meta };
  }
}
