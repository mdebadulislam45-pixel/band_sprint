import express from 'express';
import crypto from 'crypto';
import { serverDb, type ServerUser, type ServerSession, type AIDraftExam } from '../db.ts';
import {
  RECOGNIZED_FACTORY_EXAM_TYPES,
  runModuleValidatorForDraft,
  normalizeAdminDraftModuleFilter,
  sanitizeRejectionReason
} from '../ai/questionFactory.ts';
import { analyticsService } from '../analytics.ts';
import { enforceVerifiedAdmin } from '../auth.ts';

type AdminAuthFn = (req: express.Request, res: express.Response) => { user: ServerUser; session: ServerSession } | null;

let _requireAdminAuth: AdminAuthFn = (_req, res) => {
  res.status(500).json({ error: 'Admin auth resolver not initialized.' });
  return null;
};

export function configureAdminDraftAuth(fn: AdminAuthFn) {
  _requireAdminAuth = fn;
}

function requireAdminAuth(req: express.Request, res: express.Response) {
  const auth = _requireAdminAuth(req, res);
  if (!auth) return null;
  // P0: allowlisted email alone is not admin — verified email + linked
  // Google/Firebase provider required (password squat defence).
  if (!enforceVerifiedAdmin(auth.user, res)) return null;
  return auth;
}

// ==========================================
// Phase 5.5H.12F.3: Admin AI Draft Review, Validation & Explicit Approval Workflow
// ==========================================

export const inFlightAdminDraftReviewLocks = new Set<string>();

const ADMIN_PROHIBITED_CONTENT_KEYS = new Set([
  'userId',
  'reviewedBy',
  'email',
  'phone',
  'password',
  'passwordHash',
  'passwordSalt',
  'token',
  'sessionToken',
  'cookie',
  'apiKey',
  'googleId',
  'firebaseUid',
  'ip',
  'userAgent',
  'audio',
  'audioUrl',
  'audioBlob',
  'audioBuffer',
  'recording',
  'recordingUrl',
  'rawTranscript',
  'candidateTranscript',
  'spokenText',
  'essay',
  'essayText',
  'writingText',
  'candidateResponse',
  'rawPrompt',
  'systemInstruction'
]);

const ALLOWED_ADMIN_DRAFT_STATUS_FILTERS = new Set([
  'ALL',
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'VALIDATION_FAILED',
  'FAILED',
  'GENERATING',
  'VALIDATING',
  'REPAIRING',
  'REQUESTED'
]);

function mapExamTypeToModuleId(
  examType: AIDraftExam['examType']
): 'reading' | 'listening' | 'writing' | 'speaking' {
  if (examType === 'academic_reading' || examType === 'general_reading') return 'reading';
  if (examType === 'listening') return 'listening';
  if (examType === 'writing') return 'writing';
  return 'speaking';
}

export function formatSafeAdminDraftId(draft: Pick<AIDraftExam, 'id' | 'examType'>): string {
  const modPrefix =
    draft.examType === 'academic_reading'
      ? 'READING'
      : draft.examType === 'listening'
        ? 'LISTENING'
        : draft.examType === 'writing'
          ? 'WRITING'
          : 'SPEAKING';
  const digest = crypto
    .createHash('sha256')
    .update(String(draft.id || ''))
    .digest('hex')
    .slice(0, 8)
    .toUpperCase();
  return `${modPrefix}-${digest}`;
}

export function sanitizeDraftContentForAdmin(value: any, depth = 0): any {
  if (depth > 12 || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(item => sanitizeDraftContentForAdmin(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (ADMIN_PROHIBITED_CONTENT_KEYS.has(k)) {
        continue;
      }
      out[k] = sanitizeDraftContentForAdmin(v, depth + 1);
    }
    return out;
  }
  return value;
}

export function sanitizeAdminDraftSummary(draft: AIDraftExam) {
  const hasValidContentObj = Boolean(
    draft.content && typeof draft.content === 'object' && !Array.isArray(draft.content)
  );
  const liveValidation = hasValidContentObj ? runModuleValidatorForDraft(draft) : null;
  const liveValidationPassed = Boolean(
    hasValidContentObj &&
      liveValidation &&
      liveValidation.passed &&
      liveValidation.structuralOk &&
      liveValidation.answersOk &&
      liveValidation.evidenceOk &&
      liveValidation.qualityOk &&
      liveValidation.errors.length === 0
  );
  const storedValidationOk =
    draft.validationStatus === 'PASSED' || draft.validationStatus === 'REPAIRED';
  const canApprove =
    draft.status === 'PENDING_REVIEW' &&
    RECOGNIZED_FACTORY_EXAM_TYPES.has(draft.examType) &&
    storedValidationOk &&
    liveValidationPassed;
  const canReject =
    draft.status === 'PENDING_REVIEW' &&
    RECOGNIZED_FACTORY_EXAM_TYPES.has(draft.examType);

  let approvalBlockedReason: string | null = null;
  if (!canApprove) {
    if (!RECOGNIZED_FACTORY_EXAM_TYPES.has(draft.examType)) {
      approvalBlockedReason = `Unrecognized factory module "${draft.examType}".`;
    } else if (draft.status === 'APPROVED') {
      approvalBlockedReason = 'Draft is already APPROVED.';
    } else if (draft.status === 'REJECTED') {
      approvalBlockedReason = 'Draft has been REJECTED and cannot be approved.';
    } else if (draft.status !== 'PENDING_REVIEW') {
      approvalBlockedReason = `Draft is in status "${draft.status}". Only PENDING_REVIEW drafts can be approved.`;
    } else if (!storedValidationOk) {
      approvalBlockedReason = `Draft validationStatus is "${draft.validationStatus}". Approval requires PASSED or REPAIRED.`;
    } else if (!hasValidContentObj) {
      approvalBlockedReason = 'Draft content is missing or malformed.';
    } else {
      const firstErr = liveValidation?.errors?.[0] || 'Structural validation errors detected.';
      approvalBlockedReason = `Draft failed server-side ${draft.examType} validation: ${firstErr}`;
    }
  }

  const storedErrors = Array.isArray(draft.validationFindings?.errors)
    ? draft.validationFindings.errors
    : [];
  const storedWarnings = Array.isArray(draft.validationFindings?.warnings)
    ? draft.validationFindings.warnings
    : [];
  const liveErrors = Array.isArray(liveValidation?.errors) ? liveValidation.errors : [];
  const liveWarnings = Array.isArray(liveValidation?.warnings) ? liveValidation.warnings : [];

  const mergedErrors = Array.from(new Set([...storedErrors, ...liveErrors]));
  const mergedWarnings = Array.from(new Set([...storedWarnings, ...liveWarnings]));

  const format: 'Academic' | 'General Training' =
    draft.content?.format === 'General Training' ? 'General Training' : 'Academic';
  const difficulty: string =
    typeof draft.content?.difficulty === 'string' && draft.content.difficulty.trim()
      ? draft.content.difficulty.trim()
      : draft.examType === 'speaking'
        ? 'Standard'
        : 'B2-C1';

  const moduleId = mapExamTypeToModuleId(draft.examType);
  const validationFindings = {
    passed: liveValidationPassed && Boolean(draft.validationFindings?.passed ?? true),
    structuralOk: Boolean(liveValidation ? liveValidation.structuralOk : draft.validationFindings?.structuralOk),
    answersOk: Boolean(liveValidation ? liveValidation.answersOk : draft.validationFindings?.answersOk),
    evidenceOk: Boolean(liveValidation ? liveValidation.evidenceOk : draft.validationFindings?.evidenceOk),
    qualityOk: Boolean(liveValidation ? liveValidation.qualityOk : draft.validationFindings?.qualityOk),
    errors: mergedErrors,
    warnings: mergedWarnings
  };

  return {
    id: draft.id,
    safeId: formatSafeAdminDraftId(draft),
    moduleId,
    module: moduleId,
    examType: draft.examType,
    title:
      typeof draft.content?.title === 'string' && draft.content.title.trim()
        ? draft.content.title.trim()
        : `AI ${moduleId.toUpperCase()} Draft (${formatSafeAdminDraftId(draft)})`,
    format,
    difficulty,
    targetBand: typeof draft.content?.targetBand === 'number' ? draft.content.targetBand : 7.5,
    topicDomain:
      typeof draft.content?.topicDomain === 'string'
        ? draft.content.topicDomain
        : typeof draft.content?.task2?.topicCategory === 'string'
          ? draft.content.task2.topicCategory
          : undefined,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
    model: draft.model,
    status: draft.status,
    validationStatus: draft.validationStatus,
    repairAttempts: draft.repairAttempts || 0,
    errorCount: mergedErrors.length,
    warningCount: mergedWarnings.length,
    validationFindings,
    validationReport: {
      isValid: validationFindings.passed,
      structuralOk: validationFindings.structuralOk,
      answersOk: validationFindings.answersOk,
      evidenceOk: validationFindings.evidenceOk,
      qualityOk: validationFindings.qualityOk,
      errors: mergedErrors,
      warnings: mergedWarnings
    },
    stats: liveValidation?.stats || {
      passageCount: 0,
      totalQuestions: 0,
      passageQuestions: [],
      wordCounts: []
    },
    liveValidationPassed,
    canApprove,
    canReject,
    approvalBlockedReason,
    pipelineStatus: draft.pipelineStatus || (draft.status === 'APPROVED' ? 'published' : 'draft'),
    origin: draft.origin || {
      model: draft.model || 'gemini-3.5-flash-lite',
      date: new Date(draft.createdAt).toISOString(),
      promptVersion: 'v1.0-standard'
    },
    solverResult: draft.solverResult || null,
    duplicateCheck: draft.duplicateCheck || null,
    isBeta: draft.isBeta ?? (draft.status !== 'APPROVED'),
    reviewer: draft.reviewedBy || null,
    isReviewed: Boolean(draft.reviewedBy || draft.reviewedAt),
    reviewedAt: draft.reviewedAt ?? null,
    rejectionReason: draft.rejectionReason ?? null
  };
}

export function sanitizeAdminDraftDetail(draft: AIDraftExam) {
  const summary = sanitizeAdminDraftSummary(draft);
  const hasValidContentObj = Boolean(
    draft.content && typeof draft.content === 'object' && !Array.isArray(draft.content)
  );
  return {
    ...summary,
    tokenUsage: draft.tokenUsage ? { ...draft.tokenUsage } : undefined,
    content: hasValidContentObj ? sanitizeDraftContentForAdmin(draft.content) : null
  };
}

// 1. Admin Review Queue Listing (Protected Admin Route)
export function handleAdminListAiDrafts(req: express.Request, res: express.Response) {
  const auth = requireAdminAuth(req, res);
  if (!auth) return;

  const rawModule = req.query.module ?? req.query.examType;
  const modFilter = normalizeAdminDraftModuleFilter(rawModule);
  if (!modFilter.valid) {
    return res.status(400).json({
      success: false,
      error: `Invalid module filter "${String(rawModule)}". Allowed: ALL, reading, academic_reading, listening, writing, speaking.`,
      code: 'INVALID_MODULE_FILTER'
    });
  }

  const rawStatus =
    req.query.status !== undefined && req.query.status !== null && String(req.query.status).trim() !== ''
      ? String(req.query.status).trim().toUpperCase()
      : 'PENDING_REVIEW';

  if (!ALLOWED_ADMIN_DRAFT_STATUS_FILTERS.has(rawStatus)) {
    return res.status(400).json({
      success: false,
      error: `Invalid status filter "${rawStatus}".`,
      code: 'INVALID_STATUS_FILTER'
    });
  }

  const rawLimit = parseInt(String(req.query.limit || '25'), 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 25;
  const rawOffset = parseInt(String(req.query.offset || '0'), 10);
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0;

  const allRecognizedDrafts = serverDb
    .listAiDraftExams()
    .filter(d => d && RECOGNIZED_FACTORY_EXAM_TYPES.has(d.examType));

  const counts = {
    total: allRecognizedDrafts.length,
    pendingReview: 0,
    approved: 0,
    rejected: 0,
    validationFailed: 0,
    failed: 0,
    generating: 0,
    byModule: {
      reading: 0,
      listening: 0,
      writing: 0,
      speaking: 0
    },
    pendingByModule: {
      reading: 0,
      listening: 0,
      writing: 0,
      speaking: 0
    }
  };

  for (const d of allRecognizedDrafts) {
    const modKey = mapExamTypeToModuleId(d.examType);
    counts.byModule[modKey] = (counts.byModule[modKey] || 0) + 1;
    if (d.status === 'PENDING_REVIEW') {
      counts.pendingReview++;
      counts.pendingByModule[modKey] = (counts.pendingByModule[modKey] || 0) + 1;
    } else if (d.status === 'APPROVED') {
      counts.approved++;
    } else if (d.status === 'REJECTED') {
      counts.rejected++;
    } else if (d.status === 'VALIDATION_FAILED') {
      counts.validationFailed++;
    } else if (d.status === 'FAILED') {
      counts.failed++;
    } else {
      counts.generating++;
    }
  }

  const filtered = allRecognizedDrafts.filter(d => {
    if (modFilter.examType !== 'ALL' && d.examType !== modFilter.examType) {
      return false;
    }
    if (rawStatus !== 'ALL' && d.status !== rawStatus) {
      return false;
    }
    return true;
  });

  const paginated = filtered.slice(offset, offset + limit).map(sanitizeAdminDraftSummary);
  const hasMore = offset + paginated.length < filtered.length;

  return res.status(200).json({
    success: true,
    filters: {
      module: modFilter.examType,
      status: rawStatus,
      limit,
      offset
    },
    pagination: {
      limit,
      offset,
      total: filtered.length,
      hasMore
    },
    summary: {
      pendingTotal: counts.pendingReview,
      modulePendingCounts: {
        academic_reading: counts.pendingByModule.reading,
        listening: counts.pendingByModule.listening,
        writing: counts.pendingByModule.writing,
        speaking: counts.pendingByModule.speaking
      },
      statusCounts: {
        PENDING_REVIEW: counts.pendingReview,
        APPROVED: counts.approved,
        REJECTED: counts.rejected,
        VALIDATION_FAILED: counts.validationFailed,
        FAILED: counts.failed,
        GENERATING: counts.generating
      }
    },
    counts,
    totalMatching: filtered.length,
    hasMore,
    drafts: paginated
  });
}



// 2. Admin Draft Detail Inspection (Protected Admin Route)
export function handleAdminGetAiDraftById(req: express.Request, res: express.Response) {
  const auth = requireAdminAuth(req, res);
  if (!auth) return;

  const draftId = String(req.params.id || '').trim();
  if (!draftId) {
    return res.status(400).json({
      success: false,
      error: 'Draft ID is required.',
      code: 'MISSING_DRAFT_ID'
    });
  }

  const draft = serverDb.getAiDraftExam(draftId);
  if (!draft) {
    return res.status(404).json({
      success: false,
      error: 'Draft exam not found.',
      code: 'DRAFT_NOT_FOUND'
    });
  }

  if (!RECOGNIZED_FACTORY_EXAM_TYPES.has(draft.examType)) {
    return res.status(400).json({
      success: false,
      error: `Draft examType "${draft.examType}" is not a recognized AI factory module.`,
      code: 'UNRECOGNIZED_MODULE'
    });
  }

  const rawExpectedModule = req.query.module ?? req.query.examType;
  if (rawExpectedModule !== undefined && rawExpectedModule !== null && String(rawExpectedModule).trim() !== '') {
    const expectedMod = normalizeAdminDraftModuleFilter(rawExpectedModule);
    if (!expectedMod.valid || (expectedMod.examType !== 'ALL' && expectedMod.examType !== draft.examType)) {
      return res.status(400).json({
        success: false,
        error: `Draft module mismatch: draft is "${draft.examType}", but requested "${String(rawExpectedModule)}".`,
        code: 'MODULE_MISMATCH'
      });
    }
  }

  return res.status(200).json({
    success: true,
    draft: sanitizeAdminDraftDetail(draft)
  });
}



// 3. Explicit Admin Draft Approval Action (Protected Admin Route)
export async function handleAdminApproveAiDraft(req: express.Request, res: express.Response) {
  const auth = requireAdminAuth(req, res);
  if (!auth) return;

  const draftId = String(req.params.id || '').trim();
  if (!draftId) {
    return res.status(400).json({
      success: false,
      error: 'Draft ID is required.',
      code: 'MISSING_DRAFT_ID'
    });
  }

  if (req.body && req.body.action !== undefined && req.body.action !== 'approve') {
    return res.status(400).json({
      success: false,
      error: 'Invalid review action for approval endpoint.',
      code: 'INVALID_REVIEW_ACTION'
    });
  }

  if (inFlightAdminDraftReviewLocks.has(draftId)) {
    return res.status(409).json({
      success: false,
      error: 'A review action is already in progress for this draft.',
      code: 'REVIEW_IN_PROGRESS'
    });
  }

  inFlightAdminDraftReviewLocks.add(draftId);
  try {
    await Promise.resolve();

    const draft = serverDb.getAiDraftExam(draftId);
    if (!draft) {
      return res.status(404).json({
        success: false,
        error: 'Draft exam not found.',
        code: 'DRAFT_NOT_FOUND'
      });
    }

    if (!RECOGNIZED_FACTORY_EXAM_TYPES.has(draft.examType)) {
      return res.status(400).json({
        success: false,
        error: `Draft examType "${draft.examType}" is not a recognized AI factory module.`,
        code: 'UNRECOGNIZED_MODULE'
      });
    }

    const rawExpectedModule = req.body?.module ?? req.body?.examType ?? req.query?.module ?? req.query?.examType;
    if (rawExpectedModule !== undefined && rawExpectedModule !== null && String(rawExpectedModule).trim() !== '') {
      const expectedMod = normalizeAdminDraftModuleFilter(rawExpectedModule);
      if (!expectedMod.valid || (expectedMod.examType !== 'ALL' && expectedMod.examType !== draft.examType)) {
        return res.status(400).json({
          success: false,
          error: `Draft module mismatch: draft is "${draft.examType}", but requested "${String(rawExpectedModule)}".`,
          code: 'MODULE_MISMATCH'
        });
      }
    }

    // Idempotent handling if the draft is already APPROVED and remains structurally valid
    if (draft.status === 'APPROVED') {
      const hasValidContentObj = Boolean(
        draft.content && typeof draft.content === 'object' && !Array.isArray(draft.content)
      );
      const validation = hasValidContentObj ? runModuleValidatorForDraft(draft) : null;
      const isStructurallyValid = Boolean(
        validation &&
          validation.passed &&
          validation.structuralOk &&
          validation.answersOk &&
          validation.evidenceOk &&
          validation.qualityOk &&
          validation.errors.length === 0
      );
      if (
        (draft.validationStatus === 'PASSED' || draft.validationStatus === 'REPAIRED') &&
        isStructurallyValid
      ) {
        return res.status(200).json({
          success: true,
          idempotent: true,
          alreadyApproved: true,
          draft: sanitizeAdminDraftDetail(draft)
        });
      }
      return res.status(400).json({
        success: false,
        error: 'Draft is marked APPROVED but failed structural validation check.',
        code: 'STRUCTURAL_VALIDATION_FAILED'
      });
    }

    // Require current status PENDING_REVIEW
    if (draft.status !== 'PENDING_REVIEW') {
      return res.status(400).json({
        success: false,
        error: `Draft cannot be approved from current status "${draft.status}". Only PENDING_REVIEW drafts can be approved.`,
        code: 'INVALID_REVIEW_STATE'
      });
    }

    // Require validationStatus PASSED or REPAIRED
    if (draft.validationStatus !== 'PASSED' && draft.validationStatus !== 'REPAIRED') {
      return res.status(400).json({
        success: false,
        error: `Draft validationStatus is "${draft.validationStatus}". Approval requires PASSED or REPAIRED validation status.`,
        code: 'VALIDATION_STATUS_INVALID'
      });
    }

    // Verify content object is present and non-array
    if (!draft.content || typeof draft.content !== 'object' || Array.isArray(draft.content)) {
      return res.status(400).json({
        success: false,
        error: 'Draft content is missing or malformed and cannot be approved.',
        code: 'MALFORMED_DRAFT_CONTENT'
      });
    }

    // Re-run the exact module-specific structural validator server-side
    const validation = runModuleValidatorForDraft(draft);
    if (
      !validation ||
      !validation.passed ||
      !validation.structuralOk ||
      !validation.answersOk ||
      !validation.evidenceOk ||
      !validation.qualityOk ||
      validation.errors.length > 0
    ) {
      return res.status(400).json({
        success: false,
        error: `Draft failed server-side ${draft.examType} structural validation and cannot be approved.`,
        code: 'STRUCTURAL_VALIDATION_FAILED',
        validationFindings: validation
          ? {
              passed: validation.passed,
              structuralOk: validation.structuralOk,
              answersOk: validation.answersOk,
              evidenceOk: validation.evidenceOk,
              qualityOk: validation.qualityOk,
              errors: validation.errors,
              warnings: validation.warnings
            }
          : undefined
      });
    }

    const reviewedAt = Date.now();
    draft.status = 'APPROVED';
    draft.reviewedBy = auth.user.id;
    draft.reviewedAt = reviewedAt;
    draft.rejectionReason = undefined;
    draft.validationFindings = {
      passed: validation.passed,
      structuralOk: validation.structuralOk,
      answersOk: validation.answersOk,
      evidenceOk: validation.evidenceOk,
      qualityOk: validation.qualityOk,
      errors: validation.errors,
      warnings: validation.warnings
    };

    const saved = serverDb.saveAiDraftExam(draft);

    return res.status(200).json({
      success: true,
      idempotent: false,
      alreadyApproved: false,
      draft: sanitizeAdminDraftDetail(saved)
    });
  } finally {
    inFlightAdminDraftReviewLocks.delete(draftId);
  }
}



// 4. Explicit Admin Draft Rejection Action (Protected Admin Route)
export async function handleAdminRejectAiDraft(req: express.Request, res: express.Response) {
  const auth = requireAdminAuth(req, res);
  if (!auth) return;

  const draftId = String(req.params.id || '').trim();
  if (!draftId) {
    return res.status(400).json({
      success: false,
      error: 'Draft ID is required.',
      code: 'MISSING_DRAFT_ID'
    });
  }

  if (req.body && req.body.action !== undefined && req.body.action !== 'reject') {
    return res.status(400).json({
      success: false,
      error: 'Invalid review action for rejection endpoint.',
      code: 'INVALID_REVIEW_ACTION'
    });
  }

  const rawReason = req.body?.reason ?? req.body?.rejectionReason;
  const reasonCheck = sanitizeRejectionReason(rawReason, 300);
  if (!reasonCheck.valid) {
    return res.status(400).json({
      success: false,
      error: reasonCheck.error || 'Invalid rejection reason.',
      code: 'INVALID_REJECTION_REASON'
    });
  }

  if (inFlightAdminDraftReviewLocks.has(draftId)) {
    return res.status(409).json({
      success: false,
      error: 'A review action is already in progress for this draft.',
      code: 'REVIEW_IN_PROGRESS'
    });
  }

  inFlightAdminDraftReviewLocks.add(draftId);
  try {
    await Promise.resolve();

    const draft = serverDb.getAiDraftExam(draftId);
    if (!draft) {
      return res.status(404).json({
        success: false,
        error: 'Draft exam not found.',
        code: 'DRAFT_NOT_FOUND'
      });
    }

    if (!RECOGNIZED_FACTORY_EXAM_TYPES.has(draft.examType)) {
      return res.status(400).json({
        success: false,
        error: `Draft examType "${draft.examType}" is not a recognized AI factory module.`,
        code: 'UNRECOGNIZED_MODULE'
      });
    }

    const rawExpectedModule = req.body?.module ?? req.body?.examType ?? req.query?.module ?? req.query?.examType;
    if (rawExpectedModule !== undefined && rawExpectedModule !== null && String(rawExpectedModule).trim() !== '') {
      const expectedMod = normalizeAdminDraftModuleFilter(rawExpectedModule);
      if (!expectedMod.valid || (expectedMod.examType !== 'ALL' && expectedMod.examType !== draft.examType)) {
        return res.status(400).json({
          success: false,
          error: `Draft module mismatch: draft is "${draft.examType}", but requested "${String(rawExpectedModule)}".`,
          code: 'MODULE_MISMATCH'
        });
      }
    }

    if (draft.status !== 'PENDING_REVIEW') {
      return res.status(400).json({
        success: false,
        error: `Draft cannot be rejected from current status "${draft.status}". Only PENDING_REVIEW drafts can be rejected.`,
        code: 'INVALID_REVIEW_STATE'
      });
    }

    const reviewedAt = Date.now();
    draft.status = 'REJECTED';
    draft.reviewedBy = auth.user.id;
    draft.reviewedAt = reviewedAt;
    draft.rejectionReason = reasonCheck.sanitized;

    const saved = serverDb.saveAiDraftExam(draft);

    return res.status(200).json({
      success: true,
      draft: sanitizeAdminDraftDetail(saved)
    });
  } finally {
    inFlightAdminDraftReviewLocks.delete(draftId);
  }
}



export function createAdminDraftRouter(authFn: AdminAuthFn) {
  configureAdminDraftAuth(authFn);
  const router = express.Router();
  router.get('/admin/ai-drafts', handleAdminListAiDrafts);
  router.get('/admin/ai-drafts/:id', handleAdminGetAiDraftById);
  router.post('/admin/ai-drafts/:id/approve', handleAdminApproveAiDraft);
  router.post('/admin/ai-drafts/:id/reject', handleAdminRejectAiDraft);
  return router;
}
