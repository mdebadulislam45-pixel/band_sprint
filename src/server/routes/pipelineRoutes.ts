import express from 'express';
import crypto from 'crypto';
import { serverDb, type ServerUser, type ServerSession, type AIDraftExam, type QuestionProblemReport } from '../db.ts';
import { contentPipelineService, DAILY_ADMIN_GENERATION_CAP } from '../contentPipeline/pipelineService.ts';
import { TOPIC_BANK } from '../contentPipeline/topics.ts';
import { logger } from '../utils/logger.ts';
import { enforceVerifiedAdmin } from '../auth.ts';

export interface PipelineRouterDeps {
  extractAuthUser: (req: express.Request) => { user: ServerUser; session: ServerSession } | null;
  requireAdminAuth: (req: express.Request, res: express.Response) => { user: ServerUser; session: ServerSession } | null;
  sanitizeAdminDraftDetail: (draft: AIDraftExam) => unknown;
}

export function createPipelineRouter(deps: PipelineRouterDeps) {
  const router = express.Router();
  const { extractAuthUser, sanitizeAdminDraftDetail } = deps;
  const requireAdminAuth: PipelineRouterDeps['requireAdminAuth'] = (req, res) => {
    const auth = deps.requireAdminAuth(req, res);
    if (!auth) return null;
    if (!enforceVerifiedAdmin(auth.user, res)) return null;
    return auth;
  };
  const reportRateLimit = new Map<string, number[]>();

  router.get('/admin/pipeline/quota', (req, res) => {
    const auth = requireAdminAuth(req, res);
    if (!auth) return;
    const quota = contentPipelineService.checkAdminQuota(auth.user.id);
    res.json({
      success: true,
      quota: {
        ...quota,
        adminId: auth.user.id,
        adminEmail: auth.user.email
      }
    });
  });

  router.get('/admin/pipeline/bank-stats', (req, res) => {
    const auth = requireAdminAuth(req, res);
    if (!auth) return;
    const stats = contentPipelineService.getBankSizeDashboard();
    res.json({ success: true, stats });
  });

  router.get('/admin/pipeline/topics', (req, res) => {
    const auth = requireAdminAuth(req, res);
    if (!auth) return;
    res.json({
      success: true,
      count: TOPIC_BANK.length,
      topics: TOPIC_BANK
    });
  });

  router.post('/admin/pipeline/generate', async (req, res) => {
    const auth = requireAdminAuth(req, res);
    if (!auth) return;

    const { module: targetModule, topicId, count } = req.body || {};
    const quota = contentPipelineService.checkAdminQuota(auth.user.id);
    if (!quota.allowed) {
      return res.status(429).json({
        success: false,
        error: `Daily generation limit of ${DAILY_ADMIN_GENERATION_CAP} reached for today. Used: ${quota.used}.`,
        code: 'DAILY_CAP_EXCEEDED'
      });
    }

    try {
      if (targetModule === 'academic_reading') {
        const result = await contentPipelineService.generateAcademicReadingTest({
          adminId: auth.user.id,
          topicId
        });
        return res.json({
          success: true,
          message: 'Academic Reading test generated and verified by second-pass solver.',
          draft: sanitizeAdminDraftDetail(result.draft),
          solverReport: result.solverReport
        });
      }

      if (targetModule === 'writing_task1') {
        const safeCount = Math.min(10, Math.max(1, Math.floor(Number(count) || 1)));
        const results = await contentPipelineService.generateWritingTask1Batch({
          adminId: auth.user.id,
          count: safeCount
        });
        return res.json({
          success: true,
          message: `${results.length} Writing Task 1 prompt(s) with code-drawn charts generated.`,
          drafts: results.map(r => sanitizeAdminDraftDetail(r.draft)),
          solverReports: results.map(r => r.solverReport)
        });
      }

      if (targetModule === 'writing_task2') {
        const safeCount = Math.min(10, Math.max(1, Math.floor(Number(count) || 1)));
        const results = await contentPipelineService.generateWritingTask2Batch({
          adminId: auth.user.id,
          count: safeCount
        });
        return res.json({
          success: true,
          message: `${results.length} Writing Task 2 prompt(s) generated.`,
          drafts: results.map(r => sanitizeAdminDraftDetail(r.draft)),
          solverReports: results.map(r => r.solverReport)
        });
      }

      if (targetModule === 'speaking_part1') {
        const result = await contentPipelineService.generateSpeakingPart1Batch({
          adminId: auth.user.id
        });
        return res.json({
          success: true,
          message: 'Speaking Part 1 questions generated and audited.',
          draft: sanitizeAdminDraftDetail(result.draft),
          solverReport: result.solverReport
        });
      }

      return res.status(400).json({
        success: false,
        error: `Invalid module "${targetModule}". Supported: academic_reading, writing_task1, writing_task2, speaking_part1.`,
        code: 'INVALID_MODULE'
      });
    } catch (err: any) {
      logger.error('Pipeline', 'Generation error', { err });
      return res.status(500).json({
        success: false,
        error: 'Failed to generate pipeline item.'
      });
    }
  });

  router.post('/admin/pipeline/run-pilot', async (req, res) => {
    const auth = requireAdminAuth(req, res);
    if (!auth) return;

    try {
      const pilotResults = await contentPipelineService.runPilotGeneration(auth.user.id);
      return res.json({
        success: true,
        message: 'Pilot generation completed: 1 Reading test (40 Qs), 5 Writing Task 1 (with code charts), 5 Writing Task 2, and 10 Speaking Part 1 questions. None are published; all placed in review queue.',
        pilot: {
          reading: {
            draft: sanitizeAdminDraftDetail(pilotResults.reading.draft),
            solverReport: pilotResults.reading.solverReport
          },
          writingTask1: pilotResults.writingTask1.map(w => ({
            draft: sanitizeAdminDraftDetail(w.draft),
            solverReport: w.solverReport
          })),
          writingTask2: pilotResults.writingTask2.map(w => ({
            draft: sanitizeAdminDraftDetail(w.draft),
            solverReport: w.solverReport
          })),
          speakingPart1: {
            draft: sanitizeAdminDraftDetail(pilotResults.speakingPart1.draft),
            solverReport: pilotResults.speakingPart1.solverReport
          }
        }
      });
    } catch (err: any) {
      logger.error('Pipeline', 'Pilot runner error', { err });
      return res.status(500).json({
        success: false,
        error: 'Pilot generation failed.'
      });
    }
  });

  router.post('/feedback/report-question', (req, res) => {
    const clientIp = req.ip || 'unknown';
    const now = Date.now();
    const recent = (reportRateLimit.get(clientIp) || []).filter((t) => now - t < 15 * 60_000);
    if (recent.length >= 10) {
      return res.status(429).json({
        success: false,
        error: 'Too many reports submitted. Please wait before sending another.'
      });
    }
    recent.push(now);
    reportRateLimit.set(clientIp, recent);
    if (reportRateLimit.size > 1000) {
      for (const [k, v] of reportRateLimit.entries()) {
        if (v.every((t) => now - t > 15 * 60_000)) reportRateLimit.delete(k);
      }
    }

    const { questionId, moduleId, examId, examTitle, issueType, comment } = req.body || {};

    if (!questionId || !moduleId || !issueType) {
      return res.status(400).json({
        success: false,
        error: 'questionId, moduleId, and issueType are required fields.',
        code: 'MISSING_FIELDS'
      });
    }

    const auth = extractAuthUser(req);
    const reportId = `rep_${now}_${crypto.randomBytes(6).toString('hex')}`;

    const allowedIssueTypes = new Set<QuestionProblemReport['issueType']>([
      'wrong_key',
      'ambiguous_wording',
      'audio_mismatch',
      'typo',
      'other'
    ]);
    const rawIssueType = String(issueType) as QuestionProblemReport['issueType'];
    const safeIssueType: QuestionProblemReport['issueType'] = allowedIssueTypes.has(rawIssueType)
      ? rawIssueType
      : 'other';

    const report: QuestionProblemReport = {
      id: reportId,
      questionId: String(questionId).slice(0, 128),
      moduleId: String(moduleId).slice(0, 40) as QuestionProblemReport['moduleId'],
      examId: examId ? String(examId).slice(0, 128) : undefined,
      examTitle: examTitle ? String(examTitle).slice(0, 200) : undefined,
      issueType: safeIssueType,
      comment: comment ? String(comment).slice(0, 1000) : undefined,
      studentUserId: auth?.user?.id,
      studentEmail: auth?.user?.email,
      reportedAt: now,
      status: 'open'
    };

    serverDb.saveQuestionProblemReport(report);

    return res.json({
      success: true,
      message: 'Thank you! Your feedback has been logged for examination review.',
      reportId
    });
  });

  router.get('/admin/pipeline/reported-questions', (req, res) => {
    const auth = requireAdminAuth(req, res);
    if (!auth) return;
    const reports = serverDb.listQuestionProblemReports();
    res.json({ success: true, count: reports.length, reports });
  });

  router.post('/admin/pipeline/reported-questions/:id/resolve', (req, res) => {
    const auth = requireAdminAuth(req, res);
    if (!auth) return;
    const reportId = req.params.id;
    const report = serverDb.getQuestionProblemReport(reportId);
    if (!report) {
      return res.status(404).json({ success: false, error: 'Report not found.' });
    }
    const status = req.body?.status;
    if (status !== undefined && status !== 'resolved' && status !== 'dismissed') {
      return res.status(400).json({ success: false, error: 'Status must be "resolved" or "dismissed".' });
    }
    report.status = status === 'dismissed' ? 'dismissed' : 'resolved';
    serverDb.saveQuestionProblemReport(report);
    res.json({ success: true, report });
  });

  return router;
}
