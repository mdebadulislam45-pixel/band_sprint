import express from 'express';
import crypto from 'crypto';
import { ThinkingLevel, Type } from '@google/genai';
import { serverDb, type ServerUser, type ServerSession } from '../db.ts';
import {
  VERIFIED_FALLBACK_TEXT_MODEL,
  classifyGeminiError,
  generateContentWithFallback,
  isGeminiFailure
} from '../ai/geminiModelPolicy.ts';
import { isVerifiedAdminUser } from '../auth.ts';
import { enforceQuota } from '../quota.ts';

export interface QuestionRouterDeps {
  extractAuthUser: (req: express.Request) => { user: ServerUser; session: ServerSession } | null;
  checkRateLimit: (key: string, map: Map<string, number[]>, maxRequests: number, windowMs: number) => boolean;
  evaluationRateLimitMap: Map<string, number[]>;
  parseGeminiJsonSafe: (rawText: string) => any;
}

/** ADMIN_EMAILS allowlist membership only — NOT sufficient for admin
 * privileges (see isVerifiedAdminUser: verified email + provider). */
export function isAdminEmail(email: string | undefined | null, adminEmailsEnv: string | undefined): boolean {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalized) return false;
  return (adminEmailsEnv || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(normalized);
}

/**
 * Who may publish under a given public-exam id: anyone authenticated for a
 * new id, but overwriting an existing exam is owner-or-admin only. Legacy
 * exams with no recorded owner are admin-only to overwrite.
 */
export function canPublishPublicExam(opts: {
  existing: { createdBy?: string } | null;
  publisherId: string;
  isAdmin: boolean;
}): boolean {
  if (!opts.existing) return true;
  if (opts.isAdmin) return true;
  return Boolean(opts.existing.createdBy) && opts.existing.createdBy === opts.publisherId;
}

/**
 * Honest verification status for a client-published exam. Publishing is not
 * blind verification: only an admin publish may carry 'blind-verified';
 * community submissions are labelled unverified (and unrated) until reviewed.
 */
export function resolvePublishedVerification(isAdmin: boolean): {
  verificationStatus: 'blind-verified' | 'community-unverified';
  qualityScoreCap: number;
} {
  return isAdmin
    ? { verificationStatus: 'blind-verified', qualityScoreCap: 100 }
    : { verificationStatus: 'community-unverified', qualityScoreCap: 0 };
}


/**
 * Honest quality scores (2026-12-31): no artificial floors/defaults.
 * Unaudited content is 0/unrated; an audit score is clamped 0-99 as
 * reported (a missing/invalid audit score is 0, never a default like
 * 88/90); repairs deduct without a floor; the structural-evidence
 * fallback is proportional to anchored citations with no base floor.
 */
export function clampAuditQualityScore(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(99, Math.round(n)));
}

export function repairedQualityScore(baseAuditScore: number, repairedCount: number): number {
  return Math.max(0, clampAuditQualityScore(baseAuditScore) - Math.max(0, repairedCount) * 3);
}

/** Proportional to verbatim-anchored citations; 0 anchored = 0. */
export function anchoredEvidenceQualityScore(anchored: number, total: number): number {
  if (!Number.isFinite(anchored) || !Number.isFinite(total) || total <= 0 || anchored <= 0) return 0;
  return Math.max(0, Math.min(94, Math.round((anchored / total) * 94)));
}

/**
 * Publication state for a submitted exam (takeover security
 * 2026-12-29): only an admin submission is publicly listable. A
 * non-admin submission is stored pending-review/private — visible to
 * its owner (and admins) in the list, never to other users — until an
 * admin republishes/approves it. Republishing edited content as a
 * non-admin returns it to pending-review.
 */
export function resolveExamPublication(isAdmin: boolean): {
  publicationStatus: 'published' | 'pending-review';
  visibility: 'public' | 'private';
} {
  return isAdmin
    ? { publicationStatus: 'published', visibility: 'public' }
    : { publicationStatus: 'pending-review', visibility: 'private' };
}

/**
 * Whether `exam` may appear in the public-exams list for this viewer.
 * Published/public exams list for any authenticated viewer; pending or
 * private exams list only for their owner or an admin. Legacy rows
 * written before publication state existed list publicly only when
 * they were admin blind-verified (the only reviewed legacy state);
 * legacy community-unverified rows are treated as unreviewed.
 */
export function isPublicExamListable(
  exam: { createdBy?: string; publicationStatus?: string; visibility?: string; verificationStatus?: string },
  viewer: { userId: string; isAdmin: boolean }
): boolean {
  if (!exam) return false;
  if (viewer.isAdmin) return true;
  if (exam.createdBy && exam.createdBy === viewer.userId) return true;
  if (exam.publicationStatus === 'published') return exam.visibility !== 'private';
  if (!exam.publicationStatus && exam.verificationStatus === 'blind-verified') return true;
  return false;
}

export function createQuestionRouter(deps: QuestionRouterDeps) {
  const router = express.Router();
  const {
    extractAuthUser,
    checkRateLimit,
    evaluationRateLimitMap,
    parseGeminiJsonSafe
  } = deps;

  /**
   * Layer 1 & 2: Blueprint Question Factory + Pass-2 Blind Examiner Auto-Verifier
   * Uses gemini-4-hydrogen with structured JSON schemas (server-side only).
   */
  router.post('/generate-verified-drill', async (req, res) => {
    try {
      // No guest AI generation (login-once; takeover security 2026-12-29):
      // auth is required before rate-limit/quota/AI spend.
      const auth = extractAuthUser(req);
      if (!auth) {
        return res.status(401).json({ error: 'Please sign in to generate a drill.' });
      }
      const rateKey = auth.user.id;
      if (!checkRateLimit(`gen_verified_drill_${rateKey}`, evaluationRateLimitMap, 10, 60_000)) {
        return res.status(429).json({
          error: 'You have generated several fresh drills in the last minute. Please pause 60 seconds and try again.'
        });
      }
      if (!enforceQuota(req, res, 'ai', { userId: auth.user.id, units: 3, scopes: ['ip', 'user'] })) return;

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(503).json({
          error: 'Server Gemini API key is not configured. Live 2-pass drill generation is currently unavailable.'
        });
      }

      const {
        module = 'reading',
        examTrack = 'Academic',
        questionType = 'True / False / Not Given',
        topic = 'Urban Sustainability',
        targetBand = 7.5
      } = req.body || {};

      const validModule = ['reading', 'listening', 'writing', 'speaking'].includes(String(module).toLowerCase())
        ? (String(module).toLowerCase() as 'reading' | 'listening' | 'writing' | 'speaking')
        : 'reading';
      const validTrack = examTrack === 'General Training' ? 'General Training' : 'Academic';
      const cleanType = String(questionType || 'Mixed Practice Set').trim().slice(0, 120) || 'Mixed Practice Set';
      const cleanTopic = String(topic || 'Global Innovation').trim().slice(0, 120) || 'Global Innovation';
      const numericBand = Math.max(5.0, Math.min(9.0, Math.round((Number(targetBand) || 7.5) * 2) / 2));

      const isObjectiveModule = validModule === 'reading' || validModule === 'listening';
      const isTask1Academic =
        validModule === 'writing' &&
        validTrack === 'Academic' &&
        /task\s*1|chart|graph|bar|line|table|data/i.test(cleanType);

      const pass1Prompt = isObjectiveModule
        ? [
            `Create a 100% ORIGINAL, copyright-safe IELTS ${validTrack} ${validModule.toUpperCase()} practice drill modelled strictly on the structural patterns, cognitive difficulty, and distractor style of modern IELTS Academic & General Training sets.`,
            `Target Band Level: ${numericBand.toFixed(1)}`,
            `Primary Question Type Focus: ${cleanType}`,
            `Topic Domain: ${cleanTopic}`,
            validModule === 'reading'
              ? `Requirements for READING:
- Write a crisp, original 260–340 word exam-grade passage split into 4 labelled paragraphs (Paragraph A, Paragraph B, Paragraph C, Paragraph D) with academic register, subtle paraphrasing, and zero factual contradictions.
- Create exactly 5 exam-grade questions matching "${cleanType}" (TRUE/FALSE/NOT GIVEN, YES/NO/NOT GIVEN, Multiple Choice A-D, Summary/Note Completion, or Matching Headings).
- Every question MUST have ONE unambiguous answer provable from the passage (or provably absent for NOT GIVEN).
- Include verbatim evidenceQuote (1 concise sentence from the passage), a sharp 1-sentence English explanationEn, and a concise natural Bengali (বাংলা) explanationBn.
- Include 5 Band 8+ vocabulary items in keyVocab formatted as "word — short meaning (বাংলা অর্থ)".`
              : `Requirements for LISTENING:
- Write a crisp, natural 260–330 word spoken British/Commonwealth IELTS Listening transcript (labelled by speaker turns like "Advisor: ...", "Student: ..." or "Lecturer: ..."). Embed authentic exam distractors (self-corrections, number/date revisions, synonym paraphrases).
- Create exactly 5 exam-grade questions matching "${cleanType}" (Multiple Choice A-D, Note/Form Completion, or Matching).
- Every question MUST have ONE unambiguous answer stated clearly in the transcript.
- Include verbatim evidenceQuote (1 concise sentence from the transcript), a sharp 1-sentence English explanationEn, and a concise natural Bengali (বাংলা) explanationBn.
- Include 5 high-value listening collocations in keyVocab formatted as "phrase — short meaning (বাংলা অর্থ)".`
          ].join('\n\n')
        : validModule === 'writing'
        ? [
            `Create a 100% ORIGINAL, copyright-safe IELTS ${validTrack} WRITING drill modelled on modern IELTS standards.`,
            `Target Band Level: ${numericBand.toFixed(1)}`,
            `Task Type: ${cleanType}`,
            `Topic Domain: ${cleanTopic}`,
            isTask1Academic
              ? `CRITICAL FOR ACADEMIC WRITING TASK 1:
- You MUST include realistic structured chartData (chartType: "bar" or "line", title, unit, labels array of 4-5 categories/years, and 2 data series with exact numeric values).
- Write a crisp official-style Task 1 prompt describing the chart.
- Write a Band 8.5–9.0 modelAnswer (175–210 words) with an unmistakable Overview paragraph and exact figures that match chartData 100% verbatim.
- Also provide 3 quick diagnostic check questions in "questions" (type: "mcq") testing key IELTS Task 1 skills (Overview quality, data accuracy, and Band 8+ lexical upgrade) with options, correctAnswer, evidenceQuote, explanationEn, and explanationBn.`
              : `Requirements for WRITING:
- Write an authentic IELTS-style ${validTrack} prompt for "${cleanType}" on "${cleanTopic}".
- Write a Band 8.5–9.0 modelAnswer (260–310 words for Task 2, or 170–200 words for Task 1 Letter/Report) with clear paragraphing, nuanced position, and natural cohesion.
- Include 6 Band 8+ collocations in keyVocab formatted as "collocation — meaning (বাংলা অর্থ)".
- Include 3 quick examiner self-check questions in "questions" (type: "mcq") testing thesis clarity, paragraph cohesion, and lexical precision, each with options, correctAnswer, evidenceQuote from the model essay, explanationEn, and explanationBn.`
          ].join('\n\n')
        : [
            `Create a 100% ORIGINAL, copyright-safe IELTS SPEAKING drill modelled on official IELTS Speaking Part 1, Part 2 Cue Card, and Part 3 analytical follow-ups.`,
            `Target Band Level: ${numericBand.toFixed(1)}`,
            `Speaking Focus: ${cleanType}`,
            `Topic Domain: ${cleanTopic}`,
            `Requirements:
- Put the full Cue Card / Examiner Prompt (including "You should say:" bullet points if Part 2, or 4 sequenced examiner questions if Part 1/3) in "prompt".
- Put a natural, spoken-register Band 8.5+ candidate sample transcript (with natural discourse markers, idiomatic collocations, and complex structures) in "modelAnswer".
- Put examiner coaching strategy & pronunciation/fluency checklist in "passageOrScript".
- Include 6 natural spoken Band 8+ expressions in keyVocab formatted as "expression — meaning (বাংলা অর্থ)".
- Include 3 interactive examiner drill questions in "questions" (type: "mcq") testing spoken fluency upgrades, Part 3 abstract reasoning, and avoiding memorized clichés, each with options, correctAnswer, evidenceQuote, explanationEn, and explanationBn.`
          ].join('\n\n');

      const pass1SchemaProperties: Record<string, any> = {
        title: { type: Type.STRING },
        passageOrScript: { type: Type.STRING },
        prompt: { type: Type.STRING },
        modelAnswer: { type: Type.STRING },
        keyVocab: {
          type: Type.ARRAY,
          items: { type: Type.STRING }
        },
        questions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              number: { type: Type.INTEGER },
              type: { type: Type.STRING, enum: ['tfng', 'ynng', 'mcq', 'fill'] },
              prompt: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              correctAnswer: { type: Type.STRING },
              acceptableAnswers: { type: Type.ARRAY, items: { type: Type.STRING } },
              evidenceQuote: { type: Type.STRING },
              explanationEn: { type: Type.STRING },
              explanationBn: { type: Type.STRING }
            },
            required: [
              'number',
              'type',
              'prompt',
              'correctAnswer',
              'evidenceQuote',
              'explanationEn',
              'explanationBn'
            ]
          }
        }
      };

      if (isTask1Academic) {
        pass1SchemaProperties.chartData = {
          type: Type.OBJECT,
          properties: {
            chartType: { type: Type.STRING, enum: ['bar', 'line'] },
            title: { type: Type.STRING },
            unit: { type: Type.STRING },
            labels: { type: Type.ARRAY, items: { type: Type.STRING } },
            series: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  values: { type: Type.ARRAY, items: { type: Type.NUMBER } }
                },
                required: ['name', 'values']
              }
            }
          },
          required: ['chartType', 'title', 'unit', 'labels', 'series']
        };
      }

      const pass1Outcome = await generateContentWithFallback({
        apiKey,
        contents: pass1Prompt,
        config: {
          systemInstruction:
            'You are a senior IELTS item writer. Write 100% original, factually consistent, zero-ambiguity practice material. Never copy copyrighted third-party texts verbatim. Always provide natural, idiomatic Bengali (বাংলা) in explanationBn.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: pass1SchemaProperties,
            required: isTask1Academic
              ? ['title', 'passageOrScript', 'prompt', 'keyVocab', 'chartData', 'questions']
              : ['title', 'passageOrScript', 'prompt', 'keyVocab', 'questions']
          }
        },
        timeoutMs: 22_000,
        taskLabel: 'generate_verified_drill_pass1'
      });

      if (isGeminiFailure(pass1Outcome)) {
        return res.status(pass1Outcome.httpStatus).json({
          error: pass1Outcome.userMessage,
          errorCategory: pass1Outcome.errorCategory,
          canRetry: pass1Outcome.canRetry
        });
      }

      let generated: any;
      try {
        generated = parseGeminiJsonSafe(pass1Outcome.text);
      } catch {
        return res.status(502).json({
          error: 'The drill generator returned incomplete JSON. Please click Generate again.'
        });
      }

      const rawQuestions = Array.isArray(generated.questions) ? generated.questions.slice(0, 10) : [];

      // Unaudited until a pass-2 audit actually returns a score: 0/unrated.
      let qualityScore = 0;
      let verificationNotes = 'Not yet audited (quality unrated).';
      let finalQuestions = rawQuestions
        .map((q: any, idx: number) => ({
          number: Number(q?.number) || idx + 1,
          type: ['tfng', 'ynng', 'mcq', 'fill'].includes(q?.type) ? q.type : 'mcq',
          prompt: String(q?.prompt || '').trim(),
          options: Array.isArray(q?.options)
            ? q.options.map((o: any) => String(o).trim()).filter(Boolean).slice(0, 6)
            : [],
          correctAnswer: String(q?.correctAnswer || '').trim(),
          acceptableAnswers: Array.isArray(q?.acceptableAnswers)
            ? q.acceptableAnswers.map((a: any) => String(a).trim()).filter(Boolean).slice(0, 6)
            : [],
          evidenceQuote: String(q?.evidenceQuote || '').trim(),
          explanationEn: String(q?.explanationEn || '').trim(),
          explanationBn: String(q?.explanationBn || '').trim()
        }))
        .filter((q: any) => q.prompt.length > 0 && q.correctAnswer.length > 0);

      if (isObjectiveModule && finalQuestions.length > 0) {
        const blindQuestionsPayload = finalQuestions.map((q: any) => ({
          number: q.number,
          type: q.type,
          prompt: q.prompt,
          options: q.options
        }));

        const pass2Outcome = await generateContentWithFallback({
          apiKey,
          contents: [
            `You are an INDEPENDENT BLIND IELTS CHIEF EXAMINER auditing a freshly drafted ${validModule.toUpperCase()} drill.`,
            `You have NOT been shown the writer's answer key. Solve every question strictly from the text below, check whether each question has ONE unambiguous exam-standard answer, and score the set's overall IELTS authenticity (0–100).`,
            `--- PASSAGE OR TRANSCRIPT ---\n${String(generated.passageOrScript || '').slice(0, 10000)}\n--- END ---`,
            `--- QUESTIONS TO SOLVE BLIND ---\n${JSON.stringify(blindQuestionsPayload, null, 2)}`
          ].join('\n\n'),
          config: {
            systemInstruction:
              'Solve strictly from the provided text without outside assumptions. Distinguish FALSE (contradicted) vs NOT GIVEN (absent) rigorously. Be concise.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                qualityScore: { type: Type.INTEGER },
                verificationNotes: { type: Type.STRING },
                blindSolutions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      number: { type: Type.INTEGER },
                      blindAnswer: { type: Type.STRING },
                      confidence: { type: Type.INTEGER },
                      evidenceQuote: { type: Type.STRING },
                      isAmbiguous: { type: Type.BOOLEAN }
                    },
                    required: ['number', 'blindAnswer', 'confidence', 'evidenceQuote', 'isAmbiguous']
                  }
                }
              },
              required: ['qualityScore', 'verificationNotes', 'blindSolutions']
            }
          },
          requestedModel: VERIFIED_FALLBACK_TEXT_MODEL,
          timeoutMs: 9_000,
          taskLabel: 'generate_verified_drill_pass2'
        });

        if (pass2Outcome.ok) {
          try {
            const audit = parseGeminiJsonSafe(pass2Outcome.text);
            const blindMap = new Map<number, any>();
            if (Array.isArray(audit.blindSolutions)) {
              for (const sol of audit.blindSolutions) {
                blindMap.set(Number(sol.number), sol);
              }
            }

            let matchedCount = 0;
            let repairedCount = 0;
            finalQuestions = finalQuestions.map((q: any) => {
              const blind = blindMap.get(q.number);
              if (!blind) return q;
              const normKey = q.correctAnswer.trim().toLowerCase();
              const normBlind = String(blind.blindAnswer || '').trim().toLowerCase();
              const normAcceptable = q.acceptableAnswers.map((a: string) => a.trim().toLowerCase());
              const agrees =
                normKey === normBlind ||
                normAcceptable.includes(normBlind) ||
                (q.type === 'mcq' && normKey.charAt(0) === normBlind.charAt(0));

              if (agrees && !blind.isAmbiguous) {
                matchedCount += 1;
                return {
                  ...q,
                  evidenceQuote: q.evidenceQuote || String(blind.evidenceQuote || '').trim()
                };
              }
              if (Number(blind.confidence) >= 85 && String(blind.blindAnswer || '').trim()) {
                repairedCount += 1;
                return {
                  ...q,
                  correctAnswer: String(blind.blindAnswer).trim(),
                  evidenceQuote: String(blind.evidenceQuote || q.evidenceQuote || '').trim(),
                  explanationEn: `${q.explanationEn} [Verified by Pass-2 Blind Examiner: "${String(blind.blindAnswer).trim()}".]`
                };
              }
              return q;
            });

            const baseAuditScore = clampAuditQualityScore(audit.qualityScore);
            qualityScore = repairedCount > 0 ? repairedQualityScore(baseAuditScore, repairedCount) : baseAuditScore;
            verificationNotes = `Pass-2 Blind Examiner matched ${matchedCount}/${finalQuestions.length} answers independently${
              repairedCount > 0 ? ` and auto-repaired ${repairedCount} item(s)` : ' with zero ambiguity'
            }. ${String(audit.verificationNotes || '').trim()}`.slice(0, 950);
          } catch {
            const lowerPassage = String(generated.passageOrScript || '').toLowerCase();
            const anchored = finalQuestions.filter(
              (q: any) =>
                q.evidenceQuote.length >= 12 &&
                lowerPassage.includes(q.evidenceQuote.toLowerCase().slice(0, 32))
            ).length;
            qualityScore = anchoredEvidenceQualityScore(anchored, finalQuestions.length);
            verificationNotes = `Structural evidence verification confirmed ${anchored}/${finalQuestions.length} verbatim passage citations (AI Pass-2 JSON skipped; score is proportional, no floor).`;
          }
        } else {
          const lowerPassage = String(generated.passageOrScript || '').toLowerCase();
          const anchored = finalQuestions.filter(
            (q: any) =>
              q.evidenceQuote.length >= 12 &&
              lowerPassage.includes(q.evidenceQuote.toLowerCase().slice(0, 32))
          ).length;
          qualityScore = anchoredEvidenceQualityScore(anchored, finalQuestions.length);
          verificationNotes = `Structural evidence verification confirmed ${anchored}/${finalQuestions.length} verbatim text citations while live Pass-2 verifier was busy (score is proportional, no floor).`;
        }
      } else {
        const auditOutcome = await generateContentWithFallback({
          apiKey,
          contents: [
            `Audit this IELTS ${validTrack} ${validModule.toUpperCase()} drill for rubric fidelity, exam authenticity, and internal consistency (including chart numbers vs model essay if chartData is present). Score qualityScore honestly 0-99 (low for weak material; never inflate).`,
            `Prompt: ${String(generated.prompt || '')}`,
            `ChartData: ${JSON.stringify(generated.chartData || null)}`,
            `Model Answer: ${String(generated.modelAnswer || '').slice(0, 4000)}`
          ].join('\n\n'),
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                qualityScore: { type: Type.INTEGER },
                verificationNotes: { type: Type.STRING }
              },
              required: ['qualityScore', 'verificationNotes']
            }
          },
          requestedModel: VERIFIED_FALLBACK_TEXT_MODEL,
          timeoutMs: 8_000,
          taskLabel: 'generate_verified_drill_pass2_productive'
        });
        if (auditOutcome.ok) {
          try {
            const audit = parseGeminiJsonSafe(auditOutcome.text);
            qualityScore = clampAuditQualityScore(audit.qualityScore);
            verificationNotes = String(audit.verificationNotes || verificationNotes).trim().slice(0, 950);
          } catch {
            qualityScore = 0;
            verificationNotes = 'Pass-2 audit returned unusable output — quality unrated (0), not defaulted.';
          }
        } else {
          qualityScore = 0;
          verificationNotes = 'Pass-2 audit unavailable — quality unrated (0), not defaulted. Pass-1 schema shape only.';
        }
      }

      const nowIso = new Date().toISOString();
      const id = `vq_${validModule}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;

      const sanitizedChartData =
        isTask1Academic &&
        generated.chartData &&
        Array.isArray(generated.chartData.labels) &&
        generated.chartData.labels.length >= 2 &&
        Array.isArray(generated.chartData.series) &&
        generated.chartData.series.length >= 1
          ? {
              chartType: generated.chartData.chartType === 'line' ? 'line' : 'bar',
              title: String(generated.chartData.title || generated.title || 'Data Summary').slice(0, 160),
              unit: String(generated.chartData.unit || '%').slice(0, 40),
              labels: generated.chartData.labels.slice(0, 8).map((l: any) => String(l).slice(0, 40)),
              series: generated.chartData.series.slice(0, 3).map((s: any) => ({
                name: String(s?.name || 'Series').slice(0, 50),
                values: Array.isArray(s?.values) ? s.values.slice(0, 8).map((v: any) => Number(v) || 0) : []
              }))
            }
          : null;

      return res.json({
        success: true,
        modelUsed: pass1Outcome.modelUsed,
        drill: {
          id,
          module: validModule,
          examTrack: validTrack,
          questionType: cleanType,
          topic: cleanTopic,
          targetBand: numericBand,
          title: String(generated.title || `${cleanTopic} (${cleanType})`).trim().slice(0, 210),
          passageOrScript: String(generated.passageOrScript || '').trim().slice(0, 11800),
          prompt: String(generated.prompt || `Complete the following IELTS ${validModule} drill.`).trim().slice(0, 2900),
          modelAnswer: String(generated.modelAnswer || '').trim().slice(0, 7800),
          keyVocab: Array.isArray(generated.keyVocab)
            ? generated.keyVocab.map((v: any) => String(v).trim().slice(0, 180)).filter(Boolean).slice(0, 12)
            : [],
          questions: finalQuestions,
          chartData: sanitizedChartData,
          qualityScore,
          // AI self-audit is not blind verification: only an admin
          // request may carry the 'blind-verified' label.
          verificationStatus: resolvePublishedVerification(
            isVerifiedAdminUser(auth?.user)
          ).verificationStatus,
          verificationNotes: isVerifiedAdminUser(auth?.user)
            ? verificationNotes
            : `Community-unverified AI-generated drill (not admin-reviewed). ${verificationNotes}`.slice(0, 1000),
          reportCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso
        }
      });
    } catch (err: any) {
      console.error('[Generate Verified Drill Error]:', err);
      const classified = classifyGeminiError(err);
      return res.status(classified.httpStatus).json({
        error: classified.userMessage,
        errorCategory: classified.category,
        canRetry: classified.canRetry
      });
    }
  });

  /**
   * Layer 3: Private "Practice Your Own PDF" CD-IELTS Parser (Strictly Stateless & Private)
   */
  router.post('/parse-private-pdf', async (req, res) => {
    try {
      const auth = extractAuthUser(req);
      if (!auth) {
        return res.status(401).json({ error: 'Please sign in to convert a PDF.' });
      }
      const rateKey = auth.user.id;
      if (!checkRateLimit(`parse_pdf_${rateKey}`, evaluationRateLimitMap, 12, 60_000)) {
        return res.status(429).json({
          error: 'Rate limit reached for PDF conversions. Please wait a minute and try again.'
        });
      }
      if (!enforceQuota(req, res, 'ai', { userId: auth.user.id, units: 1, scopes: ['ip', 'user'] })) return;

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(503).json({
          error: 'Server Gemini API key is not configured. PDF-to-CD-IELTS conversion is unavailable.'
        });
      }

      const { extractedText, fileName, pageRangeLabel, moduleHint } = req.body || {};
      const cleanText = typeof extractedText === 'string' ? extractedText.trim() : '';
      if (cleanText.length < 120) {
        return res.status(400).json({
          error: 'Extracted PDF text is too short (under 120 characters). Please pick pages that contain selectable text (not scanned images).'
        });
      }

      const truncatedText = cleanText.slice(0, 22000);
      const safeFileName = String(fileName || 'Personal Study PDF').trim().slice(0, 140);
      const safePageRange = String(pageRangeLabel || 'Selected Pages').trim().slice(0, 60);
      const validHint = ['reading', 'listening', 'writing', 'speaking', 'auto'].includes(String(moduleHint))
        ? String(moduleHint)
        : 'auto';

      const pdfOutcome = await generateContentWithFallback({
        apiKey,
        contents: [
          `Convert the following raw text extracted from a student's PERSONAL study PDF (${safeFileName}, ${safePageRange}) into a clean, interactive Computer-Delivered IELTS practice room object.`,
          `Module hint: ${validHint}`,
          `Instructions:
1. Clean PDF line-break artifacts and separate the main Reading passage / Listening transcript / Writing prompt into "passageOrScript" (keep paragraphs crisp and readable).
2. Extract all interactive questions found in the excerpt (up to 14 questions) into "questions". If the excerpt contains only a passage without questions, create 5 faithful IELTS comprehension questions (TFNG, MCQ, Fill-in-the-blank) directly from the passage so the student can immediately test themselves.
3. For every question, solve it carefully from the passage so the student gets accurate instant auto-grading ("correctAnswer", "acceptableAnswers"), the exact supporting sentence ("evidenceQuote"), English explanation ("explanationEn"), and natural Bengali ("explanationBn").
4. Estimate realistic CD-IELTS timing in "suggestedMinutes" (e.g., 20 for one Reading passage, 10 for a Listening section, 40 for Writing Task 2).`,
          `--- RAW EXTRACTED PDF TEXT ---\n${truncatedText}\n--- END ---`
        ].join('\n\n'),
        config: {
          systemInstruction:
            'You format raw student-supplied study PDF text into clean Computer-Delivered IELTS exam UI JSON. Preserve original question numbering where visible, fix broken PDF line wraps, and provide accurate bilingual English + Bengali explanations.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              module: { type: Type.STRING, enum: ['reading', 'listening', 'writing', 'speaking'] },
              instructions: { type: Type.STRING },
              suggestedMinutes: { type: Type.INTEGER },
              passageOrScript: { type: Type.STRING },
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    number: { type: Type.INTEGER },
                    type: { type: Type.STRING, enum: ['tfng', 'ynng', 'mcq', 'fill'] },
                    prompt: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    correctAnswer: { type: Type.STRING },
                    acceptableAnswers: { type: Type.ARRAY, items: { type: Type.STRING } },
                    evidenceQuote: { type: Type.STRING },
                    explanationEn: { type: Type.STRING },
                    explanationBn: { type: Type.STRING }
                  },
                  required: [
                    'number',
                    'type',
                    'prompt',
                    'correctAnswer',
                    'evidenceQuote',
                    'explanationEn',
                    'explanationBn'
                  ]
                }
              }
            },
            required: ['title', 'module', 'instructions', 'suggestedMinutes', 'passageOrScript', 'questions']
          }
        },
        timeoutMs: 38_000,
        taskLabel: 'parse_private_pdf'
      });

      if (isGeminiFailure(pdfOutcome)) {
        return res.status(pdfOutcome.httpStatus).json({
          error: pdfOutcome.userMessage,
          errorCategory: pdfOutcome.errorCategory,
          canRetry: pdfOutcome.canRetry
        });
      }

      const parsed = parseGeminiJsonSafe(pdfOutcome.text);
      const questions = Array.isArray(parsed.questions)
        ? parsed.questions.slice(0, 15).map((q: any, idx: number) => ({
            number: Number(q?.number) || idx + 1,
            type: ['tfng', 'ynng', 'mcq', 'fill'].includes(q?.type) ? q.type : 'fill',
            prompt: String(q?.prompt || '').trim(),
            options: Array.isArray(q?.options) ? q.options.map((o: any) => String(o).trim()).filter(Boolean).slice(0, 6) : [],
            correctAnswer: String(q?.correctAnswer || '').trim(),
            acceptableAnswers: Array.isArray(q?.acceptableAnswers)
              ? q.acceptableAnswers.map((a: any) => String(a).trim()).filter(Boolean).slice(0, 6)
              : [],
            evidenceQuote: String(q?.evidenceQuote || '').trim(),
            explanationEn: String(q?.explanationEn || '').trim(),
            explanationBn: String(q?.explanationBn || '').trim()
          })).filter((q: any) => q.prompt.length > 0)
        : [];

      return res.json({
        success: true,
        modelUsed: pdfOutcome.modelUsed,
        exam: {
          id: `priv_pdf_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`,
          sourceFileName: safeFileName,
          pageRangeLabel: safePageRange,
          title: String(parsed.title || safeFileName).trim().slice(0, 200),
          module: ['reading', 'listening', 'writing', 'speaking'].includes(parsed.module) ? parsed.module : 'reading',
          instructions: String(parsed.instructions || 'Answer the questions based on your uploaded study excerpt.').trim().slice(0, 600),
          suggestedMinutes: Math.max(5, Math.min(60, Number(parsed.suggestedMinutes) || 20)),
          passageOrScript: String(parsed.passageOrScript || truncatedText).trim().slice(0, 24000),
          questions,
          createdAt: new Date().toISOString()
        }
      });
    } catch (err: any) {
      console.error('[Parse Private PDF Error]:', err);
      const classified = classifyGeminiError(err);
      return res.status(classified.httpStatus).json({
        error: classified.userMessage,
        errorCategory: classified.category,
        canRetry: classified.canRetry
      });
    }
  });

  /**
   * Public Exam Importer: List & Publish extracted public PDF question sets
   */
  router.get('/public-exams', (req, res) => {
    // Auth + rate limit (takeover security 2026-12-29): the full exam
    // sets (passages + answer keys) are not an anonymous dump, and
    // pending/private submissions are never publicly listable.
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Please sign in to view shared exam sets.' });
    }
    if (!checkRateLimit(`list_public_exams_${auth.user.id}`, evaluationRateLimitMap, 60, 60_000)) {
      return res.status(429).json({
        error: 'Too many exam-library requests. Please wait a minute and try again.'
      });
    }
    // createdBy is stored sanitized at publish time; match that form.
    const viewer = {
      userId: String(auth.user.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120),
      isAdmin: isVerifiedAdminUser(auth.user)
    };
    const all = serverDb.listPublicPdfExams().filter((exam: any) => isPublicExamListable(exam, viewer));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    // Paginated full sets (client plays them); never an unbounded dump.
    const page = all.slice(offset, offset + limit);
    res.json({ ok: true, exams: page, total: all.length, limit, offset,
      hasMore: offset + limit < all.length });
  });

  router.post('/public-exams', (req, res) => {
    try {
      const auth = extractAuthUser(req);
      if (!auth) {
        return res.status(401).json({ error: 'Authentication required to publish public exam sets.' });
      }
      if (
        !checkRateLimit(`publish_public_exam_${auth.user.id}`, evaluationRateLimitMap, 10, 60_000) ||
        !checkRateLimit(`publish_public_exam_hourly_${auth.user.id}`, evaluationRateLimitMap, 30, 60 * 60_000)
      ) {
        return res.status(429).json({
          error: 'You have published several exam sets recently. Please wait a minute and try again.'
        });
      }
      const raw = req.body?.exam || req.body || {};
      const title = String(raw.title || '').trim().slice(0, 220);
      const prompt = String(raw.prompt || 'Complete the imported IELTS exam questions below.').trim().slice(0, 3000);
      if (!title || !prompt) {
        return res.status(400).json({ error: 'Public exam title and prompt are required.' });
      }

      const safeModule = ['reading', 'listening', 'writing', 'speaking'].includes(String(raw.module))
        ? String(raw.module)
        : 'reading';
      const safeTrack = raw.examTrack === 'General Training' ? 'General Training' : 'Academic';
      const safeId =
        String(raw.id || `pub_pdf_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`)
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 120);
      const nowIso = new Date().toISOString();
      const publisherId = String(auth.user.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
      const isAdmin = isVerifiedAdminUser(auth.user);
      const existing = serverDb.getPublicPdfExam(safeId);
      if (!canPublishPublicExam({ existing, publisherId, isAdmin })) {
        return res.status(403).json({
          error: 'This exam set belongs to another contributor and cannot be overwritten.'
        });
      }
      const verification = resolvePublishedVerification(isAdmin);
      const publication = resolveExamPublication(isAdmin);

      const sanitizedQuestions = Array.isArray(raw.questions)
        ? raw.questions.slice(0, 20).map((q: any, idx: number) => ({
            number: Number(q?.number) || idx + 1,
            type: ['tfng', 'ynng', 'mcq', 'fill'].includes(q?.type) ? q.type : 'fill',
            prompt: String(q?.prompt || '').trim().slice(0, 600),
            options: Array.isArray(q?.options)
              ? q.options.map((o: any) => String(o).trim().slice(0, 220)).filter(Boolean).slice(0, 6)
              : [],
            correctAnswer: String(q?.correctAnswer || '').trim().slice(0, 220),
            acceptableAnswers: Array.isArray(q?.acceptableAnswers)
              ? q.acceptableAnswers.map((a: any) => String(a).trim().slice(0, 220)).filter(Boolean).slice(0, 6)
              : [],
            evidenceQuote: String(q?.evidenceQuote || '').trim().slice(0, 500),
            explanationEn: String(q?.explanationEn || '').trim().slice(0, 700),
            explanationBn: String(q?.explanationBn || '').trim().slice(0, 700)
          })).filter((q: any) => q.prompt.length > 0)
        : [];

      const saved = serverDb.savePublicPdfExam({
        id: safeId,
        // Owner is always the authenticated publisher (preserved on an
        // admin overwrite of someone else's exam); client-supplied
        // createdBy is never trusted.
        createdBy: existing?.createdBy || publisherId,
        module: safeModule,
        examTrack: safeTrack,
        questionType: String(raw.questionType || 'Imported Exam Set').trim().slice(0, 120),
        topic: String(raw.topic || 'Public Study PDF').trim().slice(0, 120),
        targetBand: Math.max(4.0, Math.min(9.0, Number(raw.targetBand) || 7.5)),
        title,
        passageOrScript: raw.passageOrScript ? String(raw.passageOrScript).trim().slice(0, 18000) : undefined,
        prompt,
        modelAnswer: raw.modelAnswer ? String(raw.modelAnswer).trim().slice(0, 8000) : undefined,
        keyVocab: Array.isArray(raw.keyVocab)
          ? raw.keyVocab.map((v: any) => String(v).trim().slice(0, 180)).filter(Boolean).slice(0, 15)
          : [],
        questions: sanitizedQuestions,
        sourceType: 'public-pdf-import',
        suggestedMinutes: Math.max(1, Math.min(180, Math.round(Number(raw.suggestedMinutes) || 20))),
        // Publishing is not verification: non-admin submissions are
        // community-unverified and unrated, whatever the client claims.
        qualityScore: Math.max(
          0,
          Math.min(verification.qualityScoreCap, Math.round(Number(raw.qualityScore) || 0))
        ),
        verificationStatus: verification.verificationStatus,
        // Non-admin submissions are pending-review/private and are not
        // publicly listable (see isPublicExamListable); client-supplied
        // publication/visibility claims are never trusted.
        publicationStatus: publication.publicationStatus,
        visibility: publication.visibility,
        verificationNotes: isAdmin
          ? String(raw.verificationNotes || 'Reviewed and published by an administrator').slice(0, 1000)
          : 'Community-submitted exam set, pending review. Not blind-verified; treat answer keys with care.',
        // Republishing must not reset the report count or rewrite history.
        reportCount: Math.max(0, Math.round(Number(existing?.reportCount) || 0)),
        createdAt: existing?.createdAt ? String(existing.createdAt).slice(0, 64) : nowIso,
        updatedAt: nowIso
      });

      if (!saved) {
        return res.status(429).json({
          error: 'The public exam library is full right now. Please try again later.'
        });
      }

      return res.json({ ok: true, exam: saved });
    } catch (err: any) {
      console.error('[Save Public Exam Error]:', err);
      return res.status(500).json({ error: 'Could not save public exam set.' });
    }
  });

  router.post('/extract-public-pdf-exam', async (req, res) => {
    try {
      const auth = extractAuthUser(req);
      if (!auth) {
        return res.status(401).json({ error: 'Please sign in to extract a PDF exam.' });
      }
      const rateKey = auth.user.id;
      if (!checkRateLimit(`extract_pub_pdf_${rateKey}`, evaluationRateLimitMap, 12, 60_000)) {
        return res.status(429).json({
          error: 'Rate limit reached for public PDF extraction. Please wait a minute and try again.'
        });
      }
      if (!enforceQuota(req, res, 'ai', { userId: auth.user.id, units: 1, scopes: ['ip', 'user'] })) return;

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(503).json({
          error: 'Server Gemini API key is not configured. PDF exam extraction is unavailable.'
        });
      }

      const { extractedText, fileName, pageRangeLabel, moduleHint, examTrack, targetBand } = req.body || {};
      const cleanText = typeof extractedText === 'string' ? extractedText.trim() : '';
      if (cleanText.length < 120) {
        return res.status(400).json({
          error: 'Extracted text is too short (under 120 characters). Please select pages with readable text or paste a full passage.'
        });
      }

      const truncatedText = cleanText.slice(0, 24000);
      const safeFileName = String(fileName || 'Public Study Exam PDF').trim().slice(0, 140);
      const safePageRange = String(pageRangeLabel || 'Selected Excerpt').trim().slice(0, 60);
      const validHint = ['reading', 'listening', 'writing', 'speaking', 'auto'].includes(String(moduleHint))
        ? String(moduleHint)
        : 'auto';
      const safeTrack = examTrack === 'General Training' ? 'General Training' : 'Academic';
      const safeBand = Math.max(4.5, Math.min(9.0, Number(targetBand) || 7.5));

      const outcome = await generateContentWithFallback({
        apiKey,
        contents: [
          `Extract and structure a complete, public-ready IELTS practice set from the following exam excerpt (${safeFileName}, ${safePageRange}).`,
          `Module hint: ${validHint} | Track: ${safeTrack} | Target Band: ${safeBand.toFixed(1)}`,
          `Requirements:
1. Clean any broken PDF line wraps and place the Reading passage, Listening transcript/notes, or Writing/Speaking task context into "passageOrScript" (under 17,500 chars).
2. Extract ALL questions present in the text (up to 20 questions) with exact numbering, question type ("tfng", "ynng", "mcq", or "fill"), options (for MCQ), accurate "correctAnswer" and "acceptableAnswers", verbatim "evidenceQuote" from the passage, English explanation ("explanationEn"), and clear Bengali explanation ("explanationBn"). If no explicit questions exist in the excerpt, generate 6 faithful IELTS exam questions strictly grounded in the text.
3. Provide a clear "title", concise "topic" (under 60 chars), "questionType" label (e.g. "Mixed Academic Reading Set" or "True/False/Not Given & Summary"), task "prompt", optional "modelAnswer" (for Writing/Speaking), 5–8 "keyVocab" phrases, realistic "suggestedMinutes" (1–180), and a self-audit "qualityScore" (0–99, honest: use low scores for weak/ambiguous material; never inflate) + "verificationNotes".`,
          `--- EXAM EXCERPT ---\n${truncatedText}\n--- END EXCERPT ---`
        ].join('\n\n'),
        config: {
          systemInstruction:
            'You convert uploaded IELTS exam PDFs or pasted passages into clean, accurate, public Computer-Delivered IELTS practice sets with verified answer keys and bilingual English + Bengali explanations.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              module: { type: Type.STRING, enum: ['reading', 'listening', 'writing', 'speaking'] },
              questionType: { type: Type.STRING },
              topic: { type: Type.STRING },
              prompt: { type: Type.STRING },
              suggestedMinutes: { type: Type.INTEGER },
              passageOrScript: { type: Type.STRING },
              modelAnswer: { type: Type.STRING },
              keyVocab: { type: Type.ARRAY, items: { type: Type.STRING } },
              qualityScore: { type: Type.INTEGER },
              verificationNotes: { type: Type.STRING },
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    number: { type: Type.INTEGER },
                    type: { type: Type.STRING, enum: ['tfng', 'ynng', 'mcq', 'fill'] },
                    prompt: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    correctAnswer: { type: Type.STRING },
                    acceptableAnswers: { type: Type.ARRAY, items: { type: Type.STRING } },
                    evidenceQuote: { type: Type.STRING },
                    explanationEn: { type: Type.STRING },
                    explanationBn: { type: Type.STRING }
                  },
                  required: [
                    'number',
                    'type',
                    'prompt',
                    'correctAnswer',
                    'evidenceQuote',
                    'explanationEn',
                    'explanationBn'
                  ]
                }
              }
            },
            required: [
              'title',
              'module',
              'questionType',
              'topic',
              'prompt',
              'suggestedMinutes',
              'passageOrScript',
              'qualityScore',
              'questions'
            ]
          }
        },
        timeoutMs: 42_000,
        taskLabel: 'extract_public_pdf_exam'
      });

      if (isGeminiFailure(outcome)) {
        return res.status(outcome.httpStatus).json({
          error: outcome.userMessage,
          errorCategory: outcome.errorCategory,
          canRetry: outcome.canRetry
        });
      }

      const parsed = parseGeminiJsonSafe(outcome.text);
      const questions = Array.isArray(parsed.questions)
        ? parsed.questions.slice(0, 20).map((q: any, idx: number) => ({
            number: Number(q?.number) || idx + 1,
            type: ['tfng', 'ynng', 'mcq', 'fill'].includes(q?.type) ? q.type : 'fill',
            prompt: String(q?.prompt || '').trim().slice(0, 600),
            options: Array.isArray(q?.options)
              ? q.options.map((o: any) => String(o).trim().slice(0, 220)).filter(Boolean).slice(0, 6)
              : [],
            correctAnswer: String(q?.correctAnswer || '').trim().slice(0, 220),
            acceptableAnswers: Array.isArray(q?.acceptableAnswers)
              ? q.acceptableAnswers.map((a: any) => String(a).trim().slice(0, 220)).filter(Boolean).slice(0, 6)
              : [],
            evidenceQuote: String(q?.evidenceQuote || '').trim().slice(0, 500),
            explanationEn: String(q?.explanationEn || '').trim().slice(0, 700),
            explanationBn: String(q?.explanationBn || '').trim().slice(0, 700)
          })).filter((q: any) => q.prompt.length > 0)
        : [];

      const nowIso = new Date().toISOString();
      const resolvedModule = ['reading', 'listening', 'writing', 'speaking'].includes(parsed.module)
        ? parsed.module
        : validHint !== 'auto'
        ? validHint
        : 'reading';

      return res.json({
        success: true,
        modelUsed: outcome.modelUsed,
        drill: {
          id: `pub_pdf_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`,
          module: resolvedModule,
          examTrack: safeTrack,
          questionType: String(parsed.questionType || 'Imported PDF Exam Set').trim().slice(0, 120),
          topic: String(parsed.topic || 'Public Study PDF').trim().slice(0, 120),
          targetBand: safeBand,
          title: String(parsed.title || `${safeFileName} (${safePageRange})`).trim().slice(0, 220),
          passageOrScript: String(parsed.passageOrScript || truncatedText).trim().slice(0, 18000),
          prompt: String(parsed.prompt || 'Read the excerpt and answer every question carefully.').trim().slice(0, 3000),
          modelAnswer: parsed.modelAnswer ? String(parsed.modelAnswer).trim().slice(0, 8000) : undefined,
          keyVocab: Array.isArray(parsed.keyVocab)
            ? parsed.keyVocab.map((v: any) => String(v).trim().slice(0, 180)).filter(Boolean).slice(0, 15)
            : [],
          questions,
          sourceType: 'public-pdf-import',
          suggestedMinutes: Math.max(1, Math.min(180, Number(parsed.suggestedMinutes) || 20)),
          qualityScore: clampAuditQualityScore(parsed.qualityScore),
          // Extraction is not blind verification: admin only.
          verificationStatus: resolvePublishedVerification(
            isVerifiedAdminUser(auth?.user)
          ).verificationStatus,
          verificationNotes: String(
            parsed.verificationNotes || `Extracted from ${safeFileName} (${safePageRange})`
          ).trim().slice(0, 1000),
          reportCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso
        }
      });
    } catch (err: any) {
      console.error('[Extract Public PDF Exam Error]:', err);
      const classified = classifyGeminiError(err);
      return res.status(classified.httpStatus).json({
        error: classified.userMessage,
        errorCategory: classified.category,
        canRetry: classified.canRetry
      });
    }
  });

  return router;
}
