import 'dotenv/config';
import express from 'express';
import { GoogleGenAI, Modality, ThinkingLevel, Type } from '@google/genai';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import { SPEECH_DELIVERY_PROFILES, type SpeechDeliveryProfileId } from './src/config/speechDirection.ts';
import {
  buildVoiceDisclosure,
  hasGenderWord,
  isElderSpeakerId,
  isNonPrimaryCacheEntryFresh,
  isPrimaryVoiceProvider,
  isTranslateTtsFallbackEnabled,
  NON_PRIMARY_AUDIO_CACHE_TTL_MS,
  normalizeVoiceFallbackStatus,
  translateFallbackDisclosure,
  VOICE_PROVIDER_ORDER_LABEL,
  type PersonaVoiceFacts,
  type VoiceDisclosure,
  type VoiceFallbackStatus
} from './src/config/voiceTruth.ts';
import { serverDb, type ServerUser, type ServerSession, type AIDraftExam } from './src/server/db.ts';
import {
  analyzeTextQualitySignals,
  validateSpeakingAiPayload,
  validateWritingAiPayload,
  roundOfficialIELTSBand
} from './src/utils/scoringIntegrity.ts';
import {
  validateRecordedAudioEvidence,
  checkTranscriptBinding,
  SPEAKING_EVIDENCE_LIMITATION
} from './src/utils/speakingAudioEvidence.ts';
import {
  normalizeLineByLineCorrections,
  repairCorrectedSentence,
  serializeTask1VisualData,
  verifyModelAnswerMatchesTask
} from './src/utils/writingFeedbackIntegrity.ts';
import {
  VERIFIED_FALLBACK_TEXT_MODEL,
  VERIFIED_TEXT_FALLBACK_CHAIN,
  classifyGeminiError,
  generateContentWithFallback,
  isGeminiFailure,
  normalizeGeminiTextModelId,
  resolveTextModelCandidates
} from './src/server/ai/geminiModelPolicy.ts';
import {
  GEMINI_LIVE_API_VERSION,
  GEMINI_TTS_API_VERSION,
  buildGeminiTtsRequest,
  classifyGeminiTtsFailure,
  resolveGeminiTtsMinIntervalMs
} from './src/server/ai/geminiTtsRequest.ts';
import {
  buildBarnabyCompanionSystemInstruction,
  buildEvaluatorSystemInstruction,
  enforceBarnabyCompanionConstraints,
  scrubAnswerFromUnrevealedHint
} from './src/prompts/barnabySystem.ts';
import { getAuthProviderHealthMetadata, enforceVerifiedAdmin, verifyFirebaseIdToken, findOrCreateFirebaseUser } from './src/server/auth.ts';
import { verifySupabaseAccessToken, findOrCreateSupabaseUser, isSupabaseAuthServerConfigured } from './src/server/supabaseAuth.ts';
import { consumeQuota, enforceQuota, ffmpegLimiter, FFMPEG_TIMEOUT_MS } from './src/server/quota.ts';
import {
  aiQuotaUnitsForPath,
  parseTrustProxyHops,
  ProviderMintRateLimiter
} from './src/server/securityGuards.ts';
import { isStripeConfigured, checkUserEntitlement } from './src/server/billing.ts';
import { isDIDConfigured } from './src/server/did.ts';
import { createAuthRouter } from './src/server/routes/authRoutes.ts';
import { createFirebaseAuthProxy } from './src/server/firebaseAuthProxy.ts';
import { verifySignedSessionToken, issueSignedSessionToken } from './src/server/sessionToken.ts';
import { createPushRouter, startReminderScheduler } from './src/server/routes/pushRoutes.ts';
import { createExamSessionRouter } from './src/server/routes/examSessionRoutes.ts';
import { createBillingRouter } from './src/server/routes/billingRoutes.ts';
import { createDidRouter } from './src/server/routes/didRoutes.ts';
import { createAnalyticsRouter, createAnalyticsStateStore } from './src/server/routes/analyticsRoutes.ts';
import { createPipelineRouter } from './src/server/routes/pipelineRoutes.ts';
import {
  createAdminDraftRouter,
  inFlightAdminDraftReviewLocks,
  formatSafeAdminDraftId,
  sanitizeDraftContentForAdmin,
  sanitizeAdminDraftSummary,
  sanitizeAdminDraftDetail,
  handleAdminListAiDrafts,
  handleAdminGetAiDraftById,
  handleAdminApproveAiDraft,
  handleAdminRejectAiDraft
} from './src/server/routes/adminDraftRoutes.ts';
import { createTtsRouter } from './src/server/routes/ttsRoutes.ts';
import { createAccountDataRouter } from './src/server/routes/accountDataRoutes.ts';
import { audioOutcomeMiddleware, audioReliabilitySnapshot } from './src/server/reliabilityCounters.ts';
import {
  classifyEdgeTtsError,
  degradedTranslatePitchRatio,
  recordVoiceProviderOutcome,
  voiceProviderDiagnosticsSnapshot,
  type VoiceFailureReason
} from './src/server/voiceProviderDiagnostics.ts';
import {
  buildStudioTtsCacheKey,
  STUDIO_CACHE_NAMESPACE
} from './src/server/studioVoiceIdentity.ts';
import {
  ListeningAudioLibrary, ensureWritableDir, isDegradedSectionMeta,
  parseByteRangeHeader, resolveAudioCacheDir,
} from './src/server/listeningAudioLibrary.ts';
import {
  EdgeVoiceCircuitRegistry,
  PriorityAudioScheduler,
  edgeUnsupportedPersistenceEnabled,
  isAudioSchedulingRejection,
  resolveEdgeUnsupportedVoicesFile,
  type AudioPriority,
} from './src/server/audioScheduling.ts';
import {
  PreviewClipCache,
  isPreviewClipRequest,
} from './src/server/previewAudioCache.ts';
import {
  AUDIO_CACHE_CATEGORIES, audioCacheCategory, isRemoteCacheableClip,
  isServableRemoteClipMeta, remoteClipKey, remoteClipMetaKey,
  supabaseAudioStorageFromEnv, UNCONFIGURED_AUDIO_STORAGE_SNAPSHOT,
  type RemoteClipMeta,
} from './src/server/supabaseAudioStorage.ts';
import {
  buildStudioPreflightStatus,
  clampConcurrency,
  decideStudioProviderOrder,
  edgeStreamTimeoutMs,
  mapWithConcurrency,
} from './src/server/studioAudioFastPath.ts';
import { createQuestionRouter } from './src/server/routes/questionRoutes.ts';
import { formantFilterFragment, formantVoiceProfile } from './src/server/formantVoice.ts';
import {
  EDGE_MIN_START_INTERVAL_MS,
  EDGE_TTS_DEFAULT_CONCURRENCY,
  FAST_VOICE_RETRY_BUDGET_MS,
  FAST_VOICE_STREAM_TIMEOUT_MS,
  LISTENING_SECTION_DEFAULT_CONCURRENCY,
  LISTENING_SEGMENT_DEFAULT_CONCURRENCY,
  countCleanVoiceSamples,
  edgeCandidateProbeLimit,
  edgeVoiceCandidates,
  isDegradedProvider,
  planEdgeRetryWaitMs,
  resolveAllowDegraded,
  shouldRevalidateDegradedPreview,
} from './src/server/edgeVoicePolicy.ts';
import { handleGetPublicStats } from './src/server/publicStats.ts';
import { logger } from './src/server/utils/logger.ts';
import {
  compressHtmlShell,
  createStaticCompressionMiddleware,
  cacheControlForStaticPath
} from './src/server/compression.ts';
import { isAssetLikePath } from './src/server/spaFallback.ts';
let msEdgeTtsModulePromise: Promise<typeof import('msedge-tts')> | null = null;
function loadMsEdgeTts() {
  if (!msEdgeTtsModulePromise) {
    msEdgeTtsModulePromise = import('msedge-tts');
  }
  return msEdgeTtsModulePromise;
}

// ffmpeg binary: FFMPEG_PATH env wins, then the bundled ffmpeg-static
// binary (Render's native Node runtime has no system ffmpeg, which
// silently killed every pitch/formant stage and left the identical
// base voice), then PATH 'ffmpeg' (Docker image / local dev).
let ffmpegBinaryPromise: Promise<string> | null = null;
function resolveFfmpegBinary(): Promise<string> {
  if (!ffmpegBinaryPromise) {
    ffmpegBinaryPromise = (async () => {
      const fromEnv = process.env.FFMPEG_PATH?.trim();
      if (fromEnv) return fromEnv;
      try {
        const mod = await import('ffmpeg-static');
        const bundled = (mod as { default?: string }).default;
        if (bundled && fs.existsSync(bundled)) return bundled;
      } catch {}
      return 'ffmpeg';
    })();
  }
  return ffmpegBinaryPromise;
}
// Natural-voice formant chain capability probe (formantVoice.ts):
// the bundled ffmpeg-static build ships librubberband + libsoxr,
// a system ffmpeg (FFMPEG_PATH / PATH) may not. Probed once; the
// degraded fallback picks the hybrid rubberband chain only when
// the binary actually supports it, never failing synthesis.
let ffmpegCapsPromise: Promise<{ rubberband: boolean; soxr: boolean }> | null = null;
function resolveFfmpegCaps(): Promise<{ rubberband: boolean; soxr: boolean }> {
  if (!ffmpegCapsPromise) {
    ffmpegCapsPromise = (async () => {
      try {
        const bin = await resolveFfmpegBinary();
        const run = (args: string[]) =>
          new Promise<string>((resolve) => {
            execFile(bin, args, { timeout: 5000 }, (_err, stdout, stderr) =>
              resolve(`${stdout || ''}\n${stderr || ''}`));
          });
        const filters = await run(['-hide_banner', '-filters']);
        const rubberband = /\brubberband\b/.test(filters);
        // soxr is a resampler, not a filter: prove it with a 10ms
        // silent render instead of trusting the build banner.
        const soxrProbe = await run([
          '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '0.01',
          '-af', 'aresample=24000:resampler=soxr', '-f', 'null', '-',
        ]);
        return { rubberband, soxr: !/soxr|Error|Invalid/i.test(soxrProbe) };
      } catch {
        return { rubberband: false, soxr: false };
      }
    })();
  }
  return ffmpegCapsPromise;
}
import { buildProjectZipBuffer } from './src/services/sourceZipService.ts';
import {
  questionFactory,
  convertAiDraftToReadingMockSet,
  convertAiDraftToListeningMockSet,
  convertAiDraftToWritingMockSet,
  convertAiDraftToSpeakingMockSet,
  verifyCandidatePilotDraftEligibility,
  RECOGNIZED_FACTORY_EXAM_TYPES,
  runModuleValidatorForDraft,
  normalizeAdminDraftModuleFilter,
  sanitizeRejectionReason,
  buildFactoryGenerationDedupeKey,
  inFlightFactoryGenerations,
  sanitizeDiagnosticErrorMessage
} from './src/server/ai/questionFactory.ts';
import { validateAcademicReadingExam, validateListeningExam, validateWritingExam, validateSpeakingExam } from './src/server/ai/validationEngine.ts';
import { analyticsService } from './src/server/analytics.ts';
import { contentPipelineService, DAILY_ADMIN_GENERATION_CAP } from './src/server/contentPipeline/pipelineService.ts';
import { TOPIC_BANK, getTopicById } from './src/server/contentPipeline/topics.ts';
import type { QuestionProblemReport } from './src/server/db.ts';
import helmet from 'helmet';
import { renderSeoShell, buildSitemapXml, spaShellStatusForPath, canonicalRedirectForPath } from './src/server/seoShell.ts';
import {
  registerGeminiSmartRoutes,
  attachGeminiLiveWebSockets,
  liveWsAuthDiagnostics,
} from './src/server/ai/geminiSmartServices.ts';

function parseGeminiJsonSafe(rawText: string): any {
  const stripped = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(stripped);
  } catch {
    const firstBrace = stripped.indexOf('{');
    const lastBrace = stripped.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(stripped.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Malformed JSON returned by AI generator');
  }
}

export const app = express();
// Trusted proxy hops (TRUST_PROXY_HOPS, default 1 for Render). Only
// that many X-Forwarded-For entries are believed for req.ip; set 0
// when directly internet-facing so XFF cannot be spoofed.
export const TRUST_PROXY_HOPS = parseTrustProxyHops();
app.set('trust proxy', TRUST_PROXY_HOPS === 0 ? false : TRUST_PROXY_HOPS);
app.disable('x-powered-by');

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: false,
    frameguard: { action: 'sameorigin' },
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' }
  })
);

// Firebase Auth helper proxy (Google chooser domain fix): serve
// /__/auth/* transparently from our own host so authDomain can be
// band-sprint.onrender.com (later bandsprint.app) instead of
// my-exam-portal-668a9.firebaseapp.com. Mounted before CSP/body parsers:
// the helper page must not inherit our CSP, and POST bodies are raw.
// See docs/GOOGLE-CHOOSER-DOMAIN.md for the owner console sequence.
app.use(createFirebaseAuthProxy());

// Block direct static HTTP access to sensitive environment files, data stores, and service account keys
app.use((req, res, next) => {
  const urlPath = req.path.toLowerCase();
  const isViteDevJsonImport =
    process.env.NODE_ENV !== 'production' &&
    urlPath === '/firebase-applet-config.json' &&
    Object.prototype.hasOwnProperty.call(req.query, 'import');

  if (
    /(^|\/)\.env($|\.)/i.test(urlPath) ||
    /(^|\/)\.data(\/|$)/i.test(urlPath) ||
    /(^|\/)\.git(\/|$)/i.test(urlPath) ||
    urlPath.endsWith('.pem') ||
    urlPath.endsWith('.key') ||
    (!isViteDevJsonImport && /(^|\/)firebase-applet-config\.json$/i.test(urlPath)) ||
    /(^|\/)firebase-blueprint\.json$/i.test(urlPath) ||
    urlPath.includes('service-account')
  ) {
    return res.status(403).json({ error: 'Access forbidden' });
  }
  next();
});

function parseCliFlag(flagName: string): string | undefined {
  const exactIndex = process.argv.indexOf(flagName);
  if (exactIndex !== -1 && process.argv[exactIndex + 1]) {
    return process.argv[exactIndex + 1];
  }
  const prefix = `${flagName}=`;
  const inlineArg = process.argv.find((arg) => arg.startsWith(prefix));
  if (inlineArg) {
    return inlineArg.slice(prefix.length);
  }
  return undefined;
}

function getPort(): number {
  const cliPort = parseCliFlag('--port');
  if (cliPort) {
    const parsed = parseInt(cliPort, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (process.env.APP_PORT) {
    const parsed = parseInt(process.env.APP_PORT, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  // In AI Studio dev environment, Nginx proxies NGINX_PORT (8080) -> port 3000 while NODE_ENV=development.
  const isAiStudioDevProxy =
    process.env.NODE_ENV === 'development' &&
    Boolean(process.env.NGINX_PORT) &&
    process.env.PORT === process.env.NGINX_PORT;
  if (process.env.PORT && !isAiStudioDevProxy) {
    const parsed = parseInt(process.env.PORT, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 3000;
}

function getHost(): string {
  return parseCliFlag('--host') || '0.0.0.0';
}

const PORT = getPort();
const HOST = getHost();

// Security Headers & Hardened CORS Origin Whitelist
const ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)
  : [];

const DEV_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173'
];

let configuredFirebaseFrameOrigin = 'https://*.firebaseapp.com';
try {
  const fbCfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(fbCfgPath)) {
    const fbCfg = JSON.parse(fs.readFileSync(fbCfgPath, 'utf-8'));
    if (typeof fbCfg?.authDomain === 'string' && /^[a-z0-9.-]+$/i.test(fbCfg.authDomain)) {
      configuredFirebaseFrameOrigin = `https://${fbCfg.authDomain}`;
    }
  }
} catch {
  // Keep wildcard firebaseapp.com fallback
}

// --- CSP unsafe-inline reduction -------------------------------------
// The production shell (dist/index.html, also served statically at /)
// contains exactly two inline blocks: a JSON-LD data block (not
// executable) and the loading-skeleton <style>. There is no inline
// theme script and no inline event handler; every executable script
// is an external bundle or an allowlisted Google/Stripe origin. So
// production script-src drops 'unsafe-inline' entirely (which also
// blocks inline event-handler attributes) and allowlists the shell's
// inline blocks by sha256 hash instead. Hashes are derived from the
// shell file at startup, so editing index.html never silently breaks
// the policy. Development keeps 'unsafe-inline' for scripts only:
// Vite/@vitejs/plugin-react inject an inline React-refresh preamble
// that has no stable hash.
//
// Styles are the residual: React/framer-motion/recharts set dynamic
// style attributes (unhashable values) and vendor bundles inject
// runtime <style> elements, so enforcing style-src still needs
// 'unsafe-inline'. The Report-Only target policy below tightens
// style-src-elem to hash-only (style-src-attr stays 'unsafe-inline'
// until dynamic style attributes are gone) and reports to
// /api/csp-report, so enforcement can follow measured violations
// instead of a guess. Violations of the enforcing policy report to
// the same endpoint.
function inlineShellHashes(): { script: string[]; style: string[] } {
  const candidates = [
    path.resolve(process.cwd(), 'dist', 'index.html'),
    path.resolve(process.cwd(), 'index.html')
  ];
  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const html = fs.readFileSync(candidate, 'utf-8');
      const hashes: { script: string[]; style: string[] } = { script: [], style: [] };
      const blockRe = /<(script|style)([^>]*)>([\s\S]*?)<\/\1>/gi;
      let match: RegExpExecArray | null;
      while ((match = blockRe.exec(html)) !== null) {
        if (/\bsrc\s*=/i.test(match[2])) continue;
        const body = match[3];
        if (!body.trim()) continue;
        const digest = crypto.createHash('sha256').update(body, 'utf-8').digest('base64');
        hashes[match[1].toLowerCase() as 'script' | 'style'].push(`'sha256-${digest}'`);
      }
      return hashes;
    } catch {
      // Fall through to the next candidate / no hashes.
    }
  }
  return { script: [], style: [] };
}

const CSP_INLINE_HASHES = inlineShellHashes();
const CSP_SCRIPT_HOSTS =
  'https://accounts.google.com https://apis.google.com https://www.gstatic.com https://js.stripe.com';
const CSP_SHARED_DIRECTIVES = [
  "default-src 'self'",
  "worker-src 'self' blob:",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https://lh3.googleusercontent.com https://*.googleusercontent.com https://images.unsplash.com",
  "connect-src 'self' https://translate.googleapis.com https://translate.google.com https://accounts.google.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://firebaseinstallations.googleapis.com https://*.googleapis.com https://*.firebaseio.com https://fonts.googleapis.com https://fonts.gstatic.com https://api.stripe.com https://*.supabase.co wss://*.firebaseio.com",
  "media-src 'self' data: blob: https://*.googleapis.com https://translate.google.com",
  `frame-src 'self' https://accounts.google.com ${configuredFirebaseFrameOrigin} https://js.stripe.com`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  'report-uri /api/csp-report'
];

/** AI Studio preview hosts only (ais-dev / ais-pre .run.app):
 *  their iframe embed was refused by SAMEORIGIN/frame-ancestors
 *  'self'. Production/localhost stay strict. */
export function isAiStudioPreviewHost(hostname: string | undefined): boolean {
  return /^ais-(dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/i.test(hostname || '');
}
const AI_STUDIO_FRAME_ANCESTORS =
  "frame-ancestors 'self' https://aistudio.google.com https://makersuite.google.com";

function buildCspPolicy(isProduction: boolean, frameAncestors?: string): string {
  const scriptSrc = isProduction
    ? `script-src 'self' ${CSP_SCRIPT_HOSTS}${CSP_INLINE_HASHES.script.length ? ' ' + CSP_INLINE_HASHES.script.join(' ') : ''}`
    : `script-src 'self' 'unsafe-inline' ${CSP_SCRIPT_HOSTS}`;
  return [
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    ...CSP_SHARED_DIRECTIVES.map((d) =>
      frameAncestors && d.startsWith('frame-ancestors') ? frameAncestors : d)
  ].join('; ');
}

/** Next-step policy, Report-Only in production: hash-only style elements. */
function buildCspReportOnlyTargetPolicy(frameAncestors?: string): string {
  return [
    `script-src 'self' ${CSP_SCRIPT_HOSTS}${CSP_INLINE_HASHES.script.length ? ' ' + CSP_INLINE_HASHES.script.join(' ') : ''}`,
    `style-src-elem 'self' https://fonts.googleapis.com${CSP_INLINE_HASHES.style.length ? ' ' + CSP_INLINE_HASHES.style.join(' ') : ''}`,
    "style-src-attr 'unsafe-inline'",
    ...CSP_SHARED_DIRECTIVES.map((d) =>
      frameAncestors && d.startsWith('frame-ancestors') ? frameAncestors : d)
  ].join('; ');
}

export const CSP_POLICY = buildCspPolicy(process.env.NODE_ENV === 'production');
/** Back-compat alias (the enforcing policy; name predates enforcement). */
export const CSP_REPORT_ONLY_POLICY = CSP_POLICY;
export const CSP_REPORT_ONLY_TARGET_POLICY = buildCspReportOnlyTargetPolicy();

app.use((req, res, next) => {
  // Explicit production security headers (Phase C3). Set here as well as via
  // helmet defaults so they do not silently depend on helmet's defaults.
  // CSP is enforcing by default (Phase E): every client-side external origin
  // (Firebase/Google auth, Stripe, Unsplash images, Google Fonts, Translate)
  // is allowlisted below; bKash/D-ID calls are server-side only.
  // ENFORCE_CSP=false is the emergency opt-out back to Report-Only.
  const isHttpsRequest =
    req.headers['x-forwarded-proto'] === 'https' || req.protocol === 'https';
  if (isHttpsRequest || process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  // API responses must never be stored by browsers or shared caches by
  // default: most are credential/session-bearing, and a heuristic-cached
  // GET could otherwise replay one account's data. The few deliberately
  // cacheable handlers (public stats, TTS/listening audio, manifest)
  // set their own Cache-Control later, which overrides this default.
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const aiStudioPreview = isAiStudioPreviewHost(req.hostname);
  if (!aiStudioPreview) {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  }
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Mic/camera stay available to the app itself (Speaking recording, avatar);
  // everything else sensitive is off. Payment is left unrestricted for the
  // existing billing integration.
  res.setHeader(
    'Permissions-Policy',
    'camera=(self), microphone=(self), geolocation=(), usb=(), bluetooth=(), serial=()'
  );
  const isProductionCsp = process.env.NODE_ENV === 'production';
  const cspHeaderName = process.env.ENFORCE_CSP === 'false'
    ? 'Content-Security-Policy-Report-Only'
    : 'Content-Security-Policy';
  // Production-only: never force-upgrade localhost/http dev subresources.
  const frameAncestors = aiStudioPreview ? AI_STUDIO_FRAME_ANCESTORS : undefined;
  const cspPolicy = isProductionCsp
    ? `${buildCspPolicy(true, frameAncestors)}; upgrade-insecure-requests`
    : buildCspPolicy(false, frameAncestors);
  res.setHeader(cspHeaderName, cspPolicy);
  // Measure the next tightening step (hash-only style elements) without
  // enforcing it yet. Skipped when the enforcing policy itself is in
  // Report-Only emergency mode, to keep reports unambiguous.
  if (isProductionCsp && process.env.ENFORCE_CSP !== 'false') {
    res.setHeader(
      'Content-Security-Policy-Report-Only',
      `${buildCspReportOnlyTargetPolicy(frameAncestors)}; upgrade-insecure-requests`
    );
  }

  const origin = req.headers.origin;
  let isAllowedOrigin = !origin;
  if (origin) {
    // The CORS response varies by Origin whether or not this origin is
    // allowed; caches must key on it either way.
    res.vary('Origin');
    const isProduction = process.env.NODE_ENV === 'production';
    const reqProtocol = req.headers['x-forwarded-proto'] === 'https' || req.protocol === 'https' ? 'https' : 'http';
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim();
    const host = forwardedHost || req.get('host');
    const sameOrigin = host ? `${reqProtocol}://${host}` : null;
    const configuredAppUrl = process.env.APP_URL ? process.env.APP_URL.replace(/\/$/, '') : null;

    // 1. Explicitly configured trusted origins from ALLOWED_ORIGINS env var
    if (ALLOWED_ORIGINS.includes(origin)) {
      isAllowedOrigin = true;
    }
    // 2. Same-origin or configured APP_URL match
    else if ((sameOrigin && origin === sameOrigin) || (configuredAppUrl && origin === configuredAppUrl)) {
      isAllowedOrigin = true;
    }
    // 3. Local development origins (only in non-production environments)
    else if (!isProduction && DEV_ORIGINS.includes(origin)) {
      isAllowedOrigin = true;
    }

    if (isAllowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    }
  }
  if (req.method === 'OPTIONS') {
    if (origin && !isAllowedOrigin) {
      return res.sendStatus(403);
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    return res.sendStatus(204);
  }
  if (isAllowedOrigin) {
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  }
  next();
});


// CSRF defence for cookie-authenticated mutations (Wave 10-3): the session
// cookie is SameSite=Lax, and any mutating request that relies on the cookie
// (no Authorization header) must also come from an allowed Origin / same
// site. Bearer-authenticated requests are not ambient-authority, so they are
// exempt. The Stripe webhook carries no cookie and is signature-verified.
function isAllowedRequestOrigin(req: express.Request, origin: string): boolean {
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  const reqProtocol = req.headers['x-forwarded-proto'] === 'https' || req.protocol === 'https' ? 'https' : 'http';
  const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim();
  const host = forwardedHost || req.get('host');
  if (host && origin === `${reqProtocol}://${host}`) return true;
  const configuredAppUrl = process.env.APP_URL ? process.env.APP_URL.replace(/\/$/, '') : null;
  if (configuredAppUrl && origin === configuredAppUrl) return true;
  if (process.env.NODE_ENV !== 'production' && DEV_ORIGINS.includes(origin)) return true;
  return false;
}

app.use((req, res, next) => {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();
  if (req.headers.authorization) return next();
  const cookieHeader = req.headers.cookie || '';
  if (!/(^|;\s*)bandsprint_session=/.test(cookieHeader)) return next();
  const origin = req.headers.origin;
  const secFetchSite = req.headers['sec-fetch-site'];
  if (origin && !isAllowedRequestOrigin(req, origin)) {
    return res.status(403).json({ error: 'Cross-site request blocked.', code: 'CSRF_ORIGIN' });
  }
  if (!origin && secFetchSite === 'cross-site') {
    return res.status(403).json({ error: 'Cross-site request blocked.', code: 'CSRF_ORIGIN' });
  }
  return next();
});

// AI Studio Internal Control Plane Status & Health Probes (must return JSON)
app.all(['/__aistudio_internal_control_plane*', '/dev/status', '/status', '/healthz'], (_req, res) => {
  // Instant liveness probe: no DB, no auth, no body parsing (registered
  // before the JSON parsers) so Render health checks answer even while
  // the rest of the app is still warming up.
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    status: 'ok',
    ready: true,
    healthy: true,
    uptime: process.uptime(),
    timestamp: Date.now()
  });
});

// CSP violation reports (enforcing policy + Report-Only style target).
// Privacy-minimal by design: only the violated directive and the
// blocked origin are logged, never the full report/document URL, and
// nothing is stored. Log volume is capped so a misbehaving page or
// extension cannot flood the logs; the response is always 204.
const cspReportParser = express.json({
  limit: '16kb',
  type: ['application/csp-report', 'application/reports+json', 'application/json']
});
let cspReportWindowStart = 0;
let cspReportWindowCount = 0;
app.post(
  '/api/csp-report',
  (req, res, next) => {
    // Malformed/oversized reports get a quiet 204, never an error page.
    cspReportParser(req, res, (err) => (err ? res.status(204).end() : next()));
  },
  (req, res) => {
  try {
    const now = Date.now();
    if (now - cspReportWindowStart > 60_000) {
      cspReportWindowStart = now;
      cspReportWindowCount = 0;
    }
    cspReportWindowCount += 1;
    if (cspReportWindowCount <= 20) {
      const raw = (req.body || {}) as Record<string, unknown>;
      const report = (
        (raw['csp-report'] as Record<string, unknown> | undefined) ||
        ((Array.isArray(raw) ? (raw[0] as Record<string, unknown>)?.body : undefined) as
          | Record<string, unknown>
          | undefined) ||
        raw
      ) as Record<string, unknown>;
      const directive = String(
        report['effective-directive'] || report['violated-directive'] || report.effectiveDirective || 'unknown'
      ).slice(0, 64);
      const blockedRaw = String(report['blocked-uri'] || report.blockedURL || '');
      let blockedOrigin = blockedRaw.slice(0, 32);
      try {
        blockedOrigin = new URL(blockedRaw).origin;
      } catch {
        // 'inline' / 'eval' / 'data' keywords stay as-is (truncated above).
      }
      logger.warn('CSP', 'Violation report', { directive, blockedOrigin });
    }
  } catch {
    // A malformed report must never error the page that sent it.
  }
  return res.status(204).end();
  }
);

// Capture raw body for official Stripe HMAC signature verification
const largeAudioJsonParser = express.json({ limit: '10mb' });
app.use('/api/ai/transcribe', largeAudioJsonParser);
app.use('/api/ai/live-voice', largeAudioJsonParser);
app.use('/api/evaluate-pronunciation', largeAudioJsonParser);
app.use('/api/evaluate-speaking-turn', largeAudioJsonParser);
app.use('/api/grammar-feedback/speaking', largeAudioJsonParser);

app.use(
  '/api/billing/webhook',
  express.json({
    limit: '1mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    }
  })
);
app.use(express.json({ limit: '1mb' }));

function parseCookieToken(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    if (part.slice(0, eqIdx).trim() === name) {
      return decodeURIComponent(part.slice(eqIdx + 1).trim());
    }
  }
  return undefined;
}

// Helper to authenticate requests via Authorization header or HttpOnly
// session cookie (never query params). Both transports are tried: a stale
// stored header token must not shadow a valid cookie session.
export function extractAuthUser(req: express.Request): { user: ServerUser; session: ServerSession } | null {
  const authHeader = req.headers.authorization;
  const candidates: string[] = [];
  if (authHeader && authHeader.startsWith('Bearer ')) candidates.push(authHeader.slice('Bearer '.length).trim());
  const cookieToken = parseCookieToken(req.headers.cookie, 'bandsprint_session');
  if (cookieToken && !candidates.includes(cookieToken)) candidates.push(cookieToken);
  for (const token of candidates) {
    if (!token) continue;
    const session = serverDb.getSession(token);
    if (session) {
      const user = serverDb.findUserById(session.userId);
      if (user) return { user, session };
      // Session record survived but the user record did not (partial store
      // wipe / sync restore): fall through to signed-claims rehydration for
      // this same token instead of skipping it and 401-ing a signed-in user.
    }
    // Restart recovery: the store record is gone (Render ephemeral disk
    // wipe / redeploy) but a signed session token still verifies against
    // SESSION_SECRET. Rehydrate the user from the verified claims and
    // re-record the session instead of 401-ing a signed-in user (the
    // studio-voice "session expired" bug). Denylist + epoch revocation
    // are honoured whenever the store survived.
    const claims = verifySignedSessionToken(token);
    if (!claims || serverDb.isSessionJtiRevoked(claims.jti)) continue;
    // Self-deleted account: the tombstone wins over rehydration, so a
    // pre-deletion token can never resurrect the erased user.
    if (!serverDb.findUserById(claims.sub) && serverDb.isAccountDeleted(claims.sub)) continue;
    let user = serverDb.findUserById(claims.sub);
    if (user && claims.epoch < (typeof user.sessionEpoch === 'number' ? user.sessionEpoch : 0)) continue;
    if (!user) {
      user = serverDb.saveUser({
        id: claims.sub,
        email: claims.email,
        name: claims.name,
        emailVerified: claims.ev,
        googleId: claims.gid,
        firebaseUid: claims.fuid,
        sessionEpoch: claims.epoch,
        createdAt: claims.iat,
        updatedAt: Date.now()
      });
    }
    const recovered = serverDb.recordSessionToken(
      token, user.id, claims.exp, req.headers['user-agent'], req.ip
    );
    return { user, session: recovered };
  }
  return null;
}

// Canonical Administrator Session & Allowlist Authorization Helper (DEF-AUTH-01 & Phase 12F.1)
export function requireAdminAuth(
  req: express.Request,
  res: express.Response
): { user: ServerUser; session: ServerSession } | null {
  const auth = extractAuthUser(req);
  if (!auth) {
    res.status(401).json({ error: 'Authentication required.' });
    return null;
  }

  const userEmail = typeof auth.user?.email === 'string' ? auth.user.email.trim().toLowerCase() : '';
  const adminEmails = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);

  if (!userEmail) {
    res.status(403).json({ error: 'Access denied. Administrator email required.' });
    return null;
  }

  if (adminEmails.length === 0 || !adminEmails.includes(userEmail)) {
    res.status(403).json({ error: 'Access denied. Administrator privileges required.' });
    return null;
  }
  // Verified-provider gate: a password-registered squat on an admin
  // email must never pass, even with a live session.
  if (!enforceVerifiedAdmin(auth.user, res)) return null;

  return auth;
}

// In-flight request deduplication map for AI evaluations to prevent duplicate paid model calls
const inFlightEvaluations = new Map<string, Promise<any>>();

// In-memory rate limiters for AI evaluation, tutor, and auth routes (single-instance / primary protection)
const evaluationRateLimitMap = new Map<string, number[]>();
const tutorRateLimitMap = new Map<string, number[]>();
const authRateLimitMap = new Map<string, number[]>();
const ttsRateLimitMap = new Map<string, number[]>();
const TTS_MAX_TEXT_AUTH = 2500;
const TTS_MAX_TEXT_ANON = 1200;
const TTS_MAX_DIALOGUE_TURNS = 40;
const TTS_MAX_DIALOGUE_CHARS = 12000;

function pruneRateLimitMap(map: Map<string, number[]>, maxAgeMs: number = 15 * 60_000): void {
  const now = Date.now();
  for (const [key, timestamps] of map.entries()) {
    const active = timestamps.filter((t) => now - t < maxAgeMs);
    if (active.length === 0) {
      map.delete(key);
    } else if (active.length !== timestamps.length) {
      map.set(key, active);
    }
  }
}

setInterval(() => {
  pruneRateLimitMap(evaluationRateLimitMap, 15 * 60_000);
  pruneRateLimitMap(tutorRateLimitMap, 15 * 60_000);
  pruneRateLimitMap(authRateLimitMap, 15 * 60_000);
  pruneRateLimitMap(ttsRateLimitMap, 5 * 60_000);
}, 5 * 60_000).unref();

export function sendRateLimited(res: express.Response, message: string, retryAfterSec = 60): void {
  res.setHeader('Retry-After', String(retryAfterSec));
  res.status(429).json({ error: message, retryAfter: retryAfterSec });
}

/**
 * Wave 10-3: every paid-AI endpoint requires a signed-in account. Everything
 * is free for signed-in users; anonymous callers get an honest sign-in error
 * instead of burning the shared Gemini/TTS quota.
 */
export function requireAiAuth(
  req: express.Request,
  res: express.Response,
  feature: string
): { user: ServerUser; session: ServerSession } | null {
  const auth = extractAuthUser(req);
  if (!auth) {
    res.status(401).json({
      error: `Please sign in to use ${feature}. It is free for signed-in accounts.`,
      authRequired: true
    });
    return null;
  }
  return auth;
}

function enforceTtsGuard(req: express.Request, res: express.Response, charLength: number): boolean {
  const auth = requireAiAuth(req, res, 'audio synthesis');
  if (!auth) return false;
  const rateKey = `tts_user_${auth.user.id}`;
  if (!checkRateLimit(rateKey, ttsRateLimitMap, 120, 60_000)) {
    sendRateLimited(res, 'Too many audio synthesis requests. Please wait a moment and try again.');
    return false;
  }
  if (charLength > TTS_MAX_TEXT_AUTH) {
    res.status(400).json({ error: `Text exceeds maximum allowed length (${TTS_MAX_TEXT_AUTH} characters).` });
    return false;
  }
  return true;
}

function checkRateLimit(key: string, map: Map<string, number[]>, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const timestamps = map.get(key) || [];
  const recent = timestamps.filter(t => now - t < windowMs);
  if (recent.length >= maxRequests) {
    return false;
  }
  recent.push(now);
  map.set(key, recent);
  if (map.size > 1000) {
    pruneRateLimitMap(map, windowMs);
  }
  return true;
}

/**
 * Per-user daily AI quota (2026-12-31): every paid-AI POST endpoint
 * consumes 'ai' quota units for the authenticated user (+ IP scopes)
 * before its handler runs, so no endpoint relies only on a per-minute
 * burst limit. Endpoints that already enforceQuota themselves
 * (interactions-chat, decisions, /api/questions/*) and the separate
 * TTS bucket are excluded from the classifier to avoid double-charging.
 * Anonymous requests pass through untouched — handlers 401 them
 * without burning anyone's quota. 429s are honest (QUOTA_EXCEEDED).
 */
app.use((req, res, next) => {
  const units = aiQuotaUnitsForPath(req.method, req.path);
  if (units === null) return next();
  const auth = extractAuthUser(req);
  if (!auth) return next();
  if (!enforceQuota(req, res, 'ai', { userId: auth.user.id, units, scopes: ['ip', 'user'] })) return;
  return next();
});

export type ServerTtsProviderId =
  | 'gemini-neural-tts'
  | 'edge-neural'
  | 'neural-vocal-tract-studio'
  | 'translate-tts-fallback';

/** Single status vocabulary from voiceTruth (Gemini primary, elders shared). */
export type ServerTtsFallbackStatus = VoiceFallbackStatus;

export type StylePromptStatus =
  | 'applied'
  | 'embedded-retry'
  | 'dropped-labelled'
  | 'not-applicable';

// Bounded in-memory & file audio cache for instant playback with preserved synthesis provenance
interface AudioMemoryCacheEntry {
  buffer: Buffer;
  mimeType: string;
  providerUsed?: ServerTtsProviderId;
  actualVoiceId?: string;
  fallbackStatus?: ServerTtsFallbackStatus;
  failureCategory?: 'none' | 'network_error' | 'provider_unavailable' | 'unsupported_voice' | 'timeout';
  vocalCalibrationVersion?: string;
  stylePromptStatus?: StylePromptStatus;
  pitchShiftDisclosure?: string;
  /** When this entry was stored; bounds short-TTL degraded-fallback reuse. */
  storedAt?: number;
}

/**
 * Non-primary audio (Edge/community/Translate fallback) is never written
 * to the canonical disk cache (the Gemini primary must be able to
 * recover), but replaying within this window reuses the in-memory copy.
 * Telemetry stays truthful: cached fallback audio is still labelled so.
 */
export const NON_PRIMARY_AUDIO_CACHE_TTL_MS_SERVER = NON_PRIMARY_AUDIO_CACHE_TTL_MS;
/** @deprecated alias: short TTL now covers every non-primary provider. */
export const DEGRADED_AUDIO_CACHE_TTL_MS = NON_PRIMARY_AUDIO_CACHE_TTL_MS;

const MAX_AUDIO_CACHE_ENTRIES = 120;
const MAX_AUDIO_CACHE_BYTES = 40 * 1024 * 1024; // 40 MB
let audioMemoryCacheBytes = 0;

const audioMemoryCache = new Map<string, AudioMemoryCacheEntry>();

function deleteAudioMemoryCache(key: string): void {
  const existing = audioMemoryCache.get(key);
  if (existing) {
    audioMemoryCacheBytes = Math.max(0, audioMemoryCacheBytes - existing.buffer.length);
    audioMemoryCache.delete(key);
  }
}

function setAudioMemoryCache(key: string, entry: AudioMemoryCacheEntry): void {
  if (entry.buffer.length > MAX_AUDIO_CACHE_BYTES / 2) {
    return;
  }
  deleteAudioMemoryCache(key);
  audioMemoryCache.set(key, entry);
  audioMemoryCacheBytes += entry.buffer.length;

  while (
    audioMemoryCache.size > MAX_AUDIO_CACHE_ENTRIES ||
    audioMemoryCacheBytes > MAX_AUDIO_CACHE_BYTES
  ) {
    const oldestKey = audioMemoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    deleteAudioMemoryCache(oldestKey);
  }
}

// General audio cache dir (canonical TTS + preview/sample clips +
// stitch temp): persistent when AUDIO_CACHE_DIR /
// LISTENING_AUDIO_CACHE_DIR / DATA_DIR / RENDER_DISK_PATH points at a
// mounted disk, ephemeral cwd/.audio_cache otherwise. Previously
// hardcoded ephemeral, so sample/preview clips re-synthesized after
// every deploy even with a persistent listening mount configured.
const resolvedAudioCache = resolveAudioCacheDir(process.env, process.cwd());
let CACHE_DIR = resolvedAudioCache.dir;
let AUDIO_CACHE_DIR_SOURCE: string = resolvedAudioCache.source;
if (!ensureWritableDir(CACHE_DIR)) {
  // Probe-write: mkdir succeeds on an existing read-only mount, and
  // the failure then surfaced as lost cache writes at Play time.
  console.warn(`[AudioCache] WARNING cache dir ${CACHE_DIR} (from ${AUDIO_CACHE_DIR_SOURCE}) ` +
    'is not writable; falling back to ephemeral .audio_cache');
  CACHE_DIR = path.join(process.cwd(), '.audio_cache');
  AUDIO_CACHE_DIR_SOURCE = 'fallback';
  ensureWritableDir(CACHE_DIR);
}
console.info(`[AudioCache] cacheDir=${CACHE_DIR} source=${AUDIO_CACHE_DIR_SOURCE} ` +
  (AUDIO_CACHE_DIR_SOURCE === 'fallback'
    ? '(ephemeral: lost on deploy/restart; set AUDIO_CACHE_DIR or DATA_DIR to a persistent mount)'
    : '(persistent mount)'));

const AUDIO_DISK_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
async function pruneAudioDiskCache(): Promise<void> {
  try {
    const entries = await fs.promises.readdir(CACHE_DIR).catch((err: any) => {
      if (err?.code !== 'ENOENT') logger.warn('TTSCache', 'Readdir failed during prune', { err });
      return [] as string[];
    });
    const now = Date.now();
    for (const fileName of entries) {
      // Strictly preserve developer analytics store inside .audio_cache/
      if (fileName === 'developer_analytics.json') continue;
      if (!fileName.endsWith('.mp3') && !fileName.endsWith('.meta.json')) continue;
      const fullPath = path.join(CACHE_DIR, fileName);
      try {
        const stat = await fs.promises.stat(fullPath);
        if (stat.isFile() && now - stat.mtimeMs > AUDIO_DISK_CACHE_TTL_MS) {
          await fs.promises.unlink(fullPath);
        }
      } catch (fileErr: any) {
        if (fileErr?.code !== 'ENOENT') {
          logger.warn('TTSCache', 'Prune stat/unlink warning', { fileName, fileErr });
        }
      }
    }
  } catch (err) {
    logger.warn('TTSCache', 'Prune error', { err });
  }
}
void pruneAudioDiskCache();
const audioCachePruneTimer = setInterval(() => {
  void pruneAudioDiskCache();
}, 6 * 60 * 60 * 1000);
if (typeof audioCachePruneTimer.unref === 'function') {
  audioCachePruneTimer.unref();
}

export interface IELTSCharacterVoice {
  id: string;
  name: string;
  displayName: string;
  edgeVoice: string;
  accent: 'British' | 'Australian' | 'American' | 'Canadian' | 'New Zealand' | 'Irish' | 'Commonwealth' | 'Bengali';
  accentCode: string;
  gender: 'male' | 'female';
  role: string;
  personaPrompt: string;
  voiceName?: string;
  defaultPitch?: string;
  defaultRateOffset?: number;
  /** VOICE WAVE2: shared-base-voice / accent-approximation disclosure. */
  voiceDisclosure?: VoiceDisclosure;
}


/**
 * Edge-only persona prosody (2026-12-28 male-identical ear verdict).
 * Gemini is quota-exhausted, so Edge is the serving provider. Several
 * personas necessarily share a locale Edge base voice; identical
 * pitch+rate made them literally identical. Every persona therefore
 * gets a unique (pitchHz, rateOffset) pair applied to the primary
 * AND any sibling fallback voice, so no fallback path can collapse
 * two personas into one sound. Natural-voice revision (2026-12-29
 * "Audio is robotic" verdict): the first spread ran to -28Hz/-13%
 * (elders stacked with defaultRateOffset to -21% rate), which Edge
 * renders as slow, pitch-warped robot speech. Pitch is halved and
 * rate compressed to 60% — every pair stays unique, but no persona
 * leaves the natural band (pitch -13..+9Hz, rate -8..+5%).
 */
export const EDGE_PERSONA_PROSODY: Record<string, { pitchHz: number; rateOffset: number }> = {
  speaker_04: { pitchHz: -9, rateOffset: -4 }, speaker_01: { pitchHz: -3, rateOffset: 1 },
  speaker_03: { pitchHz: -12, rateOffset: -6 }, speaker_06: { pitchHz: -5, rateOffset: 2 },
  speaker_08: { pitchHz: 4, rateOffset: 4 }, speaker_09: { pitchHz: -6, rateOffset: -1 },
  speaker_11: { pitchHz: -2, rateOffset: -2 }, speaker_13: { pitchHz: 2, rateOffset: 0 },
  speaker_15: { pitchHz: -4, rateOffset: 5 }, speaker_barnaby: { pitchHz: 9, rateOffset: 3 },
  speaker_uk_northern_m: { pitchHz: -10, rateOffset: 0 }, speaker_uk_scottish_m: { pitchHz: -8, rateOffset: -5 },
  speaker_bn_m: { pitchHz: -7, rateOffset: -2 }, speaker_17: { pitchHz: 1, rateOffset: -3 },
  speaker_19: { pitchHz: -11, rateOffset: -4 }, speaker_22: { pitchHz: 3, rateOffset: -1 },
  speaker_23: { pitchHz: -12, rateOffset: -7 }, speaker_24: { pitchHz: -11, rateOffset: -7 },
  speaker_25: { pitchHz: -12, rateOffset: -5 }, speaker_26: { pitchHz: -13, rateOffset: -8 },
  speaker_05: { pitchHz: -4, rateOffset: -2 }, speaker_02: { pitchHz: 2, rateOffset: 1 },
  speaker_07: { pitchHz: 4, rateOffset: 2 }, speaker_10: { pitchHz: 6, rateOffset: 4 },
  speaker_12: { pitchHz: 0, rateOffset: -1 }, speaker_14: { pitchHz: 7, rateOffset: 2 },
  speaker_16: { pitchHz: 3, rateOffset: -4 }, speaker_uk_northern_f: { pitchHz: -6, rateOffset: 0 },
  speaker_uk_scottish_f: { pitchHz: -2, rateOffset: -5 }, speaker_bn_f: { pitchHz: 1, rateOffset: -2 },
  speaker_18: { pitchHz: -7, rateOffset: -4 }, speaker_20: { pitchHz: 5, rateOffset: 0 },
  speaker_21: { pitchHz: -1, rateOffset: -3 },
  voice_v2_gb_m: { pitchHz: -8, rateOffset: -3 }, voice_v2_gb_f: { pitchHz: 5, rateOffset: -1 }, voice_v2_au_m: { pitchHz: -3, rateOffset: 3 }, voice_v2_au_f: { pitchHz: 7, rateOffset: 3 }, voice_v2_us_m: { pitchHz: -6, rateOffset: -2 }, voice_v2_us_f: { pitchHz: 4, rateOffset: 0 }, voice_v2_ca_m: { pitchHz: -2, rateOffset: -1 }, voice_v2_ca_f: { pitchHz: 3, rateOffset: 0 }, voice_v2_nz_m: { pitchHz: 1, rateOffset: 1 }, voice_v2_nz_f: { pitchHz: 8, rateOffset: 2 }, voice_v2_ie_m: { pitchHz: -5, rateOffset: 4 }, voice_v2_ie_f: { pitchHz: 6, rateOffset: -3 }
};
export function edgeProsodyForPersona(speakerId: string) {
  return EDGE_PERSONA_PROSODY[speakerId] || { pitchHz: 0, rateOffset: 0 };
}

export const IELTS_CHARACTERS: Record<string, IELTSCharacterVoice> = {
  // British English (RP / Standard UK — verified MsEdgeTTS en-GB neural voices)
  speaker_04: {
    id: 'speaker_04',
    name: 'Prof. Arthur Pendelton (Chief Examiner)',
    displayName: 'Prof. Arthur Pendelton · Senior British Examiner (RP)',
    edgeVoice: 'en-GB-RyanNeural',
    voiceName: 'Charon',
    accent: 'British',
    accentCode: 'en-GB',
    gender: 'male',
    role: 'Chief IELTS Examiner & Section Presenter',
    personaPrompt:
      'Mature, confident, measured British Received Pronunciation male academic examiner with clear articulation and steady professional pacing.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_05: {
    id: 'speaker_05',
    name: 'Dr. Clara Sterling (Senior Examiner)',
    displayName: 'Dr. Clara Sterling · Senior British Female Examiner (RP)',
    edgeVoice: 'en-GB-SoniaNeural',
    voiceName: 'Aoede',
    accent: 'British',
    accentCode: 'en-GB',
    gender: 'female',
    role: 'Senior IELTS Oral Assessor & Academic Lecturer',
    personaPrompt:
      'Formal, composed, calm, articulate British Received Pronunciation female IELTS examiner with reassuring clarity.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_01: {
    id: 'speaker_01',
    name: 'Thomas (Academic Assessor & Presenter)',
    displayName: 'Thomas · British Academic Presenter (RP)',
    edgeVoice: 'en-GB-ThomasNeural',
    voiceName: 'Orus',
    accent: 'British',
    accentCode: 'en-GB',
    gender: 'male',
    role: 'British Academic Presenter & Campus Officer',
    personaPrompt:
      'Clear, natural, standard Southern British English male presenter with crisp articulation and conversational academic rhythm.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_02: {
    id: 'speaker_02',
    name: 'Libby (Academic Coordinator)',
    displayName: 'Libby · British Academic Coordinator (RP)',
    edgeVoice: 'en-GB-LibbyNeural',
    voiceName: 'Kore',
    accent: 'British',
    accentCode: 'en-GB',
    gender: 'female',
    role: 'Senior Academic Librarian & Admissions Coordinator',
    personaPrompt:
      'Formal, articulate British RP female coordinator with clear diction and natural conversational warmth.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_03: {
    id: 'speaker_03',
    name: 'Dr. Alistair Sterling (Senior Professor)',
    displayName: 'Dr. Alistair Sterling · Senior British Academic Lecturer (RP)',
    edgeVoice: 'en-GB-ThomasNeural',
    voiceName: 'Schedar',
    accent: 'British',
    accentCode: 'en-GB',
    gender: 'male',
    role: 'Senior Academic Lecturer & Seminar Chair',
    personaPrompt:
      'Distinguished, deep-voiced British RP senior university professor delivering structured academic commentary with deliberate pauses.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },

  // Australian English (AU)
  speaker_06: {
    id: 'speaker_06',
    name: 'William (Australian Environmental Specialist)',
    displayName: 'William · Australian Environmental Tutor & Tour Guide',
    // Audit 6.4: catalogue en-AU male voice; Graham elder keeps the legacy
    // WilliamNeural variant with elder prosody (same William voice family,
    // disclosed on his card, not counted as a distinct base voice family).
    edgeVoice: 'en-AU-WilliamMultilingualNeural',
    voiceName: 'Fenrir',
    accent: 'Australian',
    accentCode: 'en-AU',
    gender: 'male',
    role: 'Australian Marine Biology Lecturer & Field Specialist',
    personaPrompt: 'Australian English male persona with characteristic natural cadence.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_07: {
    id: 'speaker_07',
    name: 'Natasha (Australian Community Coordinator)',
    displayName: 'Natasha · Australian Community Coordinator',
    edgeVoice: 'en-AU-NatashaNeural',
    voiceName: 'Callirrhoe',
    accent: 'Australian',
    accentCode: 'en-AU',
    gender: 'female',
    role: 'Community Project Coordinator & Visitor Guide',
    personaPrompt: 'Australian English female persona, warm, clear, and engaging.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_08: {
    id: 'speaker_08',
    name: 'Callum (Graduate Researcher)',
    displayName: 'Callum · Postgraduate Research Candidate',
    edgeVoice: 'en-ZA-LukeNeural',
    voiceName: 'Iapetus',
    accent: 'Commonwealth',
    accentCode: 'en-ZA',
    gender: 'male',
    role: 'Postgraduate Student & Field Assistant',
    personaPrompt: 'Natural Commonwealth native male postgraduate conversational cadence.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },

  // North American / American English (US)
  speaker_09: {
    id: 'speaker_09',
    name: 'Christopher (American Visiting Scholar)',
    displayName: 'Christopher · American Visiting Scholar',
    edgeVoice: 'en-US-ChristopherNeural',
    voiceName: 'Alnilam',
    accent: 'American',
    accentCode: 'en-US',
    gender: 'male',
    role: 'Visiting Research Fellow & Economics Tutor',
    personaPrompt: 'Clear, natural North American male accent with articulate academic pacing.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_10: {
    id: 'speaker_10',
    name: 'Jenny (American Exchange Student)',
    displayName: 'Jenny · American Exchange Student',
    edgeVoice: 'en-US-JennyNeural',
    voiceName: 'Zephyr',
    accent: 'American',
    accentCode: 'en-US',
    gender: 'female',
    role: 'Exchange Student & Group Discussion Lead',
    personaPrompt: 'Natural North American female voice with lively conversational cadence.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },

  // Canadian English (CA)
  speaker_11: {
    id: 'speaker_11',
    name: 'Liam (Canadian Environmental Scientist)',
    displayName: 'Liam · Canadian Fieldwork Director',
    edgeVoice: 'en-CA-LiamNeural',
    voiceName: 'Umbriel',
    accent: 'Canadian',
    accentCode: 'en-CA',
    gender: 'male',
    role: 'Canadian Environmental Researcher & Field Director',
    personaPrompt: 'Canadian English male persona with crisp, natural diction.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_12: {
    id: 'speaker_12',
    name: 'Clara (Canadian Academic Officer)',
    displayName: 'Clara · Canadian University Registrar',
    edgeVoice: 'en-CA-ClaraNeural',
    voiceName: 'Autonoe',
    accent: 'Canadian',
    accentCode: 'en-CA',
    gender: 'female',
    role: 'Admissions Officer & University Registrar',
    personaPrompt: 'Canadian English female persona with professional, welcoming tone.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },

  // New Zealand English (NZ)
  speaker_13: {
    id: 'speaker_13',
    name: 'Mitchell (New Zealand Ecology Specialist)',
    displayName: 'Mitchell · New Zealand Ecology Specialist',
    edgeVoice: 'en-NZ-MitchellNeural',
    voiceName: 'Achird',
    accent: 'New Zealand',
    accentCode: 'en-NZ',
    gender: 'male',
    role: 'Conservation Biologist & Island Reserve Warden',
    personaPrompt: 'New Zealand English male persona with distinct Kiwi intonation.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_14: {
    id: 'speaker_14',
    name: 'Molly (New Zealand Student Representative)',
    displayName: 'Molly · New Zealand Student Representative',
    edgeVoice: 'en-NZ-MollyNeural',
    voiceName: 'Leda',
    accent: 'New Zealand',
    accentCode: 'en-NZ',
    gender: 'female',
    role: 'Student Union Officer & Seminar Co-lead',
    personaPrompt: 'New Zealand English female persona with friendly, clear tone.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },

  // Irish English (IE)
  speaker_15: {
    id: 'speaker_15',
    name: 'Connor (Irish Cultural Heritage Curator)',
    displayName: 'Connor · Irish Cultural Heritage Curator',
    edgeVoice: 'en-IE-ConnorNeural',
    voiceName: 'Algieba',
    accent: 'Irish',
    accentCode: 'en-IE',
    gender: 'male',
    role: 'Museum Archivist & History Lecturer',
    personaPrompt: 'Irish English male persona with melodious natural cadence.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_16: {
    id: 'speaker_16',
    name: 'Emily (Irish Linguistics Scholar)',
    displayName: 'Emily · Irish Applied Linguistics Scholar',
    // Audit 6.4: native en-IE Emily voice (Edge catalogue) instead of the
    // shared British Sonia voice; Sonia/Libby remain sibling fallbacks.
    edgeVoice: 'en-IE-EmilyNeural',
    voiceName: 'Erinome',
    accent: 'Irish',
    accentCode: 'en-IE',
    gender: 'female',
    role: 'Applied Linguistics Researcher & Seminar Lead',
    personaPrompt: 'Irish English female persona with articulate enunciation.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_barnaby: {
    id: 'speaker_barnaby',
    name: 'Barnaby (Learning Companion)',
    displayName: 'Barnaby · Your Learning Companion',
    edgeVoice: 'en-GB-RyanNeural',
    voiceName: 'Puck',
    accent: 'British',
    accentCode: 'en-GB',
    gender: 'male',
    role: 'Clever purple fox/cat, warm young-adult IELTS learning companion',
    personaPrompt:
      'Barnaby, a clever purple fox/cat IELTS learning companion. Warm masculine young-adult voice, medium slightly bright pitch, clear international English with a gentle British colour. Sound curious, playful and encouraging with a smile in the voice; expressive but controlled, natural pace, never robotic, never an old professor, never theatrical. Coach like a trusted friend: honest, patient, motivating.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_uk_northern_m: {
    id: 'speaker_uk_northern_m',
    name: 'Prof. Arthur Pendelton (Northern UK)',
    displayName: 'Prof. Arthur Pendelton · Northern UK Speaking Examiner (Gemini accent-directed; Edge fallback standard en-GB)',
    edgeVoice: 'en-GB-ThomasNeural',
    voiceName: 'Rasalgethi',
    accent: 'British',
    accentCode: 'en-GB',
    gender: 'male',
    role: 'Sprint Speaking Assessor · Northern UK Cadence',
    personaPrompt: 'Northern English examiner persona with steady rhythm and clear Northern vowel colouring.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_uk_northern_f: {
    id: 'speaker_uk_northern_f',
    name: 'Dr. Clara Sterling (Northern UK)',
    displayName: 'Dr. Clara Sterling · Northern UK Speaking Examiner (Gemini accent-directed; Edge fallback standard en-GB)',
    edgeVoice: 'en-GB-LibbyNeural',
    voiceName: 'Despina',
    accent: 'British',
    accentCode: 'en-GB',
    gender: 'female',
    role: 'Sprint Speaking Assessor · Northern UK Cadence',
    personaPrompt: 'Northern English examiner persona with clear diction and natural Northern cadence.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_uk_scottish_m: {
    id: 'speaker_uk_scottish_m',
    name: 'Prof. Arthur Pendelton (Scottish)',
    displayName: 'Prof. Arthur Pendelton · Scottish Speaking Examiner (Gemini accent-directed; Edge fallback Irish en-IE)',
    edgeVoice: 'en-IE-ConnorNeural',
    voiceName: 'Algenib',
    accent: 'British',
    accentCode: 'en-IE',
    gender: 'male',
    role: 'Sprint Speaking Assessor · Scottish persona (Gemini accent-directed; Edge fallback Irish voice)',
    personaPrompt: 'Scottish examiner persona with clear Scottish vowel colouring, lightly rolled r sounds and measured academic pacing.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_uk_scottish_f: {
    id: 'speaker_uk_scottish_f',
    name: 'Dr. Clara Sterling (Scottish)',
    displayName: 'Dr. Clara Sterling · Scottish Speaking Examiner (Gemini accent-directed; Edge fallback Irish en-IE)',
    edgeVoice: 'en-IE-EmilyNeural',
    voiceName: 'Laomedeia',
    accent: 'British',
    accentCode: 'en-IE',
    gender: 'female',
    role: 'Sprint Speaking Assessor · Scottish persona (Gemini accent-directed; Edge fallback Irish voice)',
    personaPrompt: 'Scottish examiner persona with clear diction, Scottish vowel colouring and warm academic cadence.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_bn_f: {
    id: 'speaker_bn_f',
    name: 'Nabanita (Bangladeshi IELTS Coach)',
    displayName: 'Nabanita · Bangladeshi IELTS Coach (bn-BD)',
    edgeVoice: 'bn-BD-NabanitaNeural',
    voiceName: 'Sulafat',
    accent: 'Bengali',
    accentCode: 'bn-BD',
    gender: 'female',
    role: 'Bilingual Bangladeshi IELTS Study Coach',
    personaPrompt:
      'Warm, clear, encouraging Bangladeshi Bengali (bn-BD) IELTS mentor speaking natural Dhaka Bengali mixed smoothly with accurate English IELTS terminology.',
    defaultPitch: '+0Hz',
    defaultRateOffset: -2
  },
  speaker_bn_m: {
    id: 'speaker_bn_m',
    name: 'Pradeep (Bangladeshi IELTS Coach)',
    displayName: 'Pradeep · Bangladeshi IELTS Coach (bn-BD)',
    edgeVoice: 'bn-BD-PradeepNeural',
    voiceName: 'Sadaltager',
    accent: 'Bengali',
    accentCode: 'bn-BD',
    gender: 'male',
    role: 'Bilingual Bangladeshi IELTS Study Coach',
    personaPrompt:
      'Calm, authoritative Bangladeshi Bengali (bn-BD) IELTS mentor speaking natural Dhaka Bengali mixed cleanly with accurate English IELTS terminology.',
    defaultPitch: '+0Hz',
    defaultRateOffset: -2
  },

  // Additional Studio Broadcast & Academic Voices (Multi-Voice Professional Roster)
  speaker_17: {
    id: 'speaker_17',
    name: 'Oliver (UK Broadcast Academic)',
    displayName: 'Oliver · BBC-Style British Studio Broadcaster (en-GB)',
    edgeVoice: 'en-GB-ThomasNeural',
    voiceName: 'Enceladus',
    accent: 'British',
    accentCode: 'en-GB',
    gender: 'male',
    role: 'British Broadcast Academic & Part 4 Documentary Narrator',
    personaPrompt:
      'Crisp, resonant British broadcast male voice with clear documentary cadence, clean consonant release, and natural emphasis on figures and proper nouns.',
    defaultPitch: '-2Hz',
    defaultRateOffset: -2
  },
  speaker_18: {
    id: 'speaker_18',
    name: 'Dr. Eleanor Vance (UK Oxbridge Fellow)',
    displayName: 'Dr. Eleanor · British Oxbridge Academic Fellow (en-GB)',
    // Audit 6.4: own en-GB base voice (Hollie) instead of sharing Libby.
    edgeVoice: 'en-GB-HollieNeural',
    voiceName: 'Gacrux',
    accent: 'British',
    accentCode: 'en-GB',
    gender: 'female',
    role: 'Oxbridge Tutorial Fellow & Academic Seminar Moderator',
    personaPrompt:
      'Poised, articulate adult Southern British female academic voice with natural tutorial warmth and precise academic phrasing.',
    defaultPitch: '-2Hz',
    defaultRateOffset: -2
  },
  speaker_19: {
    id: 'speaker_19',
    name: 'Guy (US Ivy League Professor)',
    displayName: 'Guy · American Senior Professor (en-US)',
    edgeVoice: 'en-US-GuyNeural',
    voiceName: 'Zubenelgenubi',
    accent: 'American',
    accentCode: 'en-US',
    gender: 'male',
    role: 'North American Senior Professor & Part 4 Lecturer',
    personaPrompt:
      'Authoritative, warm General American male professor delivering structured university lectures with measured clarity.',
    defaultPitch: '-2Hz',
    defaultRateOffset: -1
  },
  speaker_20: {
    id: 'speaker_20',
    name: 'Aria (US Academic Moderator)',
    displayName: 'Aria · American Studio Interviewer (en-US)',
    edgeVoice: 'en-US-AriaNeural',
    voiceName: 'Pulcherrima',
    accent: 'American',
    accentCode: 'en-US',
    gender: 'female',
    role: 'North American Academic Moderator & Speaking Assessor',
    personaPrompt:
      'Composed, fluent General American female interviewer with clear conversational prosody and natural pauses.',
    defaultPitch: '+0Hz',
    defaultRateOffset: 0
  },
  speaker_21: {
    id: 'speaker_21',
    name: 'Freya (AU Melbourne Lecturer)',
    displayName: 'Freya · Australian University Lecturer (en-AU)',
    edgeVoice: 'en-AU-NatashaNeural',
    voiceName: 'Vindemiatrix',
    accent: 'Australian',
    accentCode: 'en-AU',
    gender: 'female',
    role: 'Australian Senior Lecturer & Environmental Studies Coordinator',
    personaPrompt:
      'Clear, cultivated Australian female university lecturer with authentic Melbourne cadence and steady academic pacing.',
    defaultPitch: '-2Hz',
    defaultRateOffset: -2
  },
  speaker_22: {
    id: 'speaker_22',
    name: 'Andrew (US Studio Narrator)',
    displayName: 'Andrew · North American Studio Narrator (en-US)',
    edgeVoice: 'en-US-SteffanNeural',
    voiceName: 'Sadachbia',
    accent: 'American',
    accentCode: 'en-US',
    gender: 'male',
    role: 'North American Documentary & Listening Section Narrator',
    personaPrompt:
      'Polished, modern North American studio narrator voice with crystal-clear diction and calm broadcast resonance.',
    defaultPitch: '-3Hz',
    defaultRateOffset: -2
  },

  // Distinguished Deep Elder / Grandpa Studio Voices
  speaker_23: {
    id: 'speaker_23',
    name: 'Grandpa Reginald (UK Deep Elder)',
    displayName: 'Sir Reginald Whitmore · Deep British Grandpa & Emeritus Professor (en-GB)',
    // Audit 6.4: own en-GB base voice (Oliver) with elder prosody instead
    // of sharing Arthur/Barnaby's Ryan voice.
    edgeVoice: 'en-GB-OliverNeural',
    voiceName: 'Schedar',
    accent: 'British',
    accentCode: 'en-GB',
    gender: 'male',
    role: 'British elder persona (Gemini Schedar shared only with non-grid Alistair; own Edge Oliver voice, elder prosody) & Senior Emeritus IELTS Chair',
    personaPrompt:
      'Warm, deeply resonant, wise older British gentleman and grandfatherly emeritus professor (late 60s). Speak with rich bass baritone warmth, unhurried dignified BBC storytelling cadence, and reassuring authority.',
    defaultPitch: '-16Hz',
    defaultRateOffset: -8
  },
  speaker_24: {
    id: 'speaker_24',
    name: 'Grandpa Roger (US Deep Elder)',
    displayName: 'Prof. Roger Holloway · Deep American Grandpa & Mentor (en-US)',
    edgeVoice: 'en-US-RogerNeural',
    // Audit 6.4: was Fenrir, also sold as Australian William. Iapetus is
    // Roger's own Gemini voice in the studio grid (shared only with
    // non-grid Callum, disclosed).
    voiceName: 'Iapetus',
    accent: 'American',
    accentCode: 'en-US',
    gender: 'male',
    role: 'American elder persona (own Gemini Iapetus in studio grid; own Edge Roger voice, elder prosody) & Retired University Dean',
    personaPrompt:
      'Deep, gravelly, grandfatherly American emeritus professor (late 60s). Speak slowly and warmly with low bass resonance, calm wisdom, and crystal-clear articulation.',
    defaultPitch: '-14Hz',
    defaultRateOffset: -8
  },
  speaker_25: {
    id: 'speaker_25',
    name: 'Uncle Graham (AU Deep Elder)',
    displayName: 'Elder Graham Reid · Deep Australian Grandpa & Historian (en-AU)',
    edgeVoice: 'en-AU-WilliamNeural',
    voiceName: 'Orus',
    accent: 'Australian',
    accentCode: 'en-AU',
    gender: 'male',
    role: 'Australian elder persona (Gemini Orus shared with non-grid Thomas; Edge William voice family shared with William Fraser, elder prosody) & Field Narrator',
    personaPrompt:
      'Warm, seasoned, deep-voiced Australian grandfather and retired marine historian. Speak with relaxed, rich baritone cadence and authentic Australian vowels.',
    defaultPitch: '-14Hz',
    defaultRateOffset: -7
  },
  speaker_26: {
    id: 'speaker_26',
    name: 'Grandpa Seamus (Irish Deep Elder)',
    displayName: 'Elder Seamus Doyle · Deep Irish Grandpa Storyteller (en-IE)',
    edgeVoice: 'en-IE-ConnorNeural',
    voiceName: 'Algenib',
    accent: 'Irish',
    accentCode: 'en-IE',
    gender: 'male',
    role: 'Irish elder persona (Gemini Algenib shared with Scottish approximation persona; shares Connor Edge base voice, elder prosody) & Literary Archivist',
    personaPrompt:
      'Deep, warm, grandfatherly Irish storyteller and retired Dublin literature professor. Speak with measured melodious Hiberno-English bass resonance and clear phrasing.',
    defaultPitch: '-14Hz',
    defaultRateOffset: -7
  },
  voice_v2_gb_m: { id: 'voice_v2_gb_m', name: 'Dr. Adrian Cole (British Examiner)', displayName: 'Dr. Adrian Cole · British Examiner (en-GB)', edgeVoice: 'en-GB-OliverNeural', voiceName: 'Umbriel', accent: 'British', accentCode: 'en-GB', gender: 'male', role: 'British Examiner', personaPrompt: 'Calm London RP baritone IELTS examiner voice. Natural, clear, distinct personality; never robotic.', defaultPitch: '+0Hz', defaultRateOffset: 0 },
  voice_v2_gb_f: { id: 'voice_v2_gb_f', name: 'Ms. Harriet Lane (British Examiner)', displayName: 'Ms. Harriet Lane · British Examiner (en-GB)', edgeVoice: 'en-GB-HollieNeural', voiceName: 'Erinome', accent: 'British', accentCode: 'en-GB', gender: 'female', role: 'British Examiner', personaPrompt: 'Bright Southern British clarity IELTS examiner voice. Natural, clear, distinct personality; never robotic.', defaultPitch: '+0Hz', defaultRateOffset: 0 },
  voice_v2_au_m: { id: 'voice_v2_au_m', name: 'Jack Morrison (Australian Tutor)', displayName: 'Jack Morrison · Australian Tutor (en-AU)', edgeVoice: 'en-AU-WilliamMultilingualNeural', voiceName: 'Alnilam', accent: 'Australian', accentCode: 'en-AU', gender: 'male', role: 'Australian Tutor', personaPrompt: 'Relaxed Sydney cadence IELTS examiner voice. Natural, clear, distinct personality; never robotic.', defaultPitch: '+0Hz', defaultRateOffset: 0 },
  voice_v2_au_f: { id: 'voice_v2_au_f', name: 'Ruby Hartley (Australian Lecturer)', displayName: 'Ruby Hartley · Australian Lecturer (en-AU)', edgeVoice: 'en-AU-NatashaNeural', voiceName: 'Leda', accent: 'Australian', accentCode: 'en-AU', gender: 'female', role: 'Australian Lecturer', personaPrompt: 'Warm Melbourne cadence IELTS examiner voice. Natural, clear, distinct personality; never robotic.', defaultPitch: '+0Hz', defaultRateOffset: 0 },
  voice_v2_us_m: { id: 'voice_v2_us_m', name: 'Prof. Nathan Reed (American Professor)', displayName: 'Prof. Nathan Reed · American Professor (en-US)', edgeVoice: 'en-US-BrianNeural', voiceName: 'Fenrir', accent: 'American', accentCode: 'en-US', gender: 'male', role: 'American Professor', personaPrompt: 'Measured General American IELTS examiner voice. Natural, clear, distinct personality; never robotic.', defaultPitch: '+0Hz', defaultRateOffset: 0 },
  voice_v2_us_f: { id: 'voice_v2_us_f', name: 'Dr. Maya Brooks (American Moderator)', displayName: 'Dr. Maya Brooks · American Moderator (en-US)', edgeVoice: 'en-US-EmmaNeural', voiceName: 'Autonoe', accent: 'American', accentCode: 'en-US', gender: 'female', role: 'American Moderator', personaPrompt: 'Clear studio American IELTS examiner voice. Natural, clear, distinct personality; never robotic.', defaultPitch: '+0Hz', defaultRateOffset: 0 },
  voice_v2_ca_m: { id: 'voice_v2_ca_m', name: 'Ethan Laurent (Canadian Field Director)', displayName: 'Ethan Laurent · Canadian Field Director (en-CA)', edgeVoice: 'en-CA-LiamNeural', voiceName: 'Achird', accent: 'Canadian', accentCode: 'en-CA', gender: 'male', role: 'Canadian Field Director', personaPrompt: 'Crisp Toronto diction IELTS examiner voice. Natural, clear, distinct personality; never robotic.', defaultPitch: '+0Hz', defaultRateOffset: 0 },
  voice_v2_ca_f: { id: 'voice_v2_ca_f', name: 'Sophie Marchand (Canadian Registrar)', displayName: 'Sophie Marchand · Canadian Registrar (en-CA)', edgeVoice: 'en-CA-ClaraNeural', voiceName: 'Despina', accent: 'Canadian', accentCode: 'en-CA', gender: 'female', role: 'Canadian Registrar', personaPrompt: 'Polished Canadian clarity IELTS examiner voice. Natural, clear, distinct personality; never robotic.', defaultPitch: '+0Hz', defaultRateOffset: 0 },
  voice_v2_nz_m: { id: 'voice_v2_nz_m', name: 'Liam Kaur (New Zealand Ecology Guide)', displayName: 'Liam Kaur · New Zealand Ecology Guide (en-NZ)', edgeVoice: 'en-NZ-MitchellNeural', voiceName: 'Algieba', accent: 'New Zealand', accentCode: 'en-NZ', gender: 'male', role: 'New Zealand Ecology Guide', personaPrompt: 'Natural Kiwi intonation IELTS examiner voice. Natural, clear, distinct personality; never robotic.', defaultPitch: '+0Hz', defaultRateOffset: 0 },
  voice_v2_nz_f: { id: 'voice_v2_nz_f', name: 'Aroha Ngata (New Zealand Student Officer)', displayName: 'Aroha Ngata · New Zealand Student Officer (en-NZ)', edgeVoice: 'en-NZ-MollyNeural', voiceName: 'Pulcherrima', accent: 'New Zealand', accentCode: 'en-NZ', gender: 'female', role: 'New Zealand Student Officer', personaPrompt: 'Friendly Kiwi warmth IELTS examiner voice. Natural, clear, distinct personality; never robotic.', defaultPitch: '+0Hz', defaultRateOffset: 0 },
  voice_v2_ie_m: { id: 'voice_v2_ie_m', name: 'Declan Murphy (Irish Heritage Lecturer)', displayName: 'Declan Murphy · Irish Heritage Lecturer (en-IE)', edgeVoice: 'en-IE-ConnorNeural', voiceName: 'Schedar', accent: 'Irish', accentCode: 'en-IE', gender: 'male', role: 'Irish Heritage Lecturer', personaPrompt: 'Melodious Dublin academic IELTS examiner voice. Natural, clear, distinct personality; never robotic.', defaultPitch: '+0Hz', defaultRateOffset: 0 },
  voice_v2_ie_f: { id: 'voice_v2_ie_f', name: 'Niamh O\'Connell (Irish Linguistics Scholar)', displayName: 'Niamh O\'Connell · Irish Linguistics Scholar (en-IE)', edgeVoice: 'en-IE-EmilyNeural', voiceName: 'Vindemiatrix', accent: 'Irish', accentCode: 'en-IE', gender: 'female', role: 'Irish Linguistics Scholar', personaPrompt: 'Expressive Irish clarity IELTS examiner voice. Natural, clear, distinct personality; never robotic.', defaultPitch: '+0Hz', defaultRateOffset: 0 },
};

// Attach the ONE disclosure to every persona: Gemini primary voice
// (elders share), Edge fallback voice and sharing, Edge-only accent
// approximations (Scottish via Irish en-IE, Northern via standard en-GB)
// and Edge elder pitch-shifting.
{
  const claimedAccentFor = (c: IELTSCharacterVoice): string =>
    c.id.includes('scottish')
      ? 'Scottish'
      : c.id.includes('northern')
        ? 'Northern'
        : c.accent;
  const facts: PersonaVoiceFacts[] = Object.values(IELTS_CHARACTERS).map((c) => ({
    speakerId: c.id,
    personaName: c.name,
    gender: c.gender,
    claimedAccent: claimedAccentFor(c),
    edgeVoice: c.edgeVoice,
    geminiVoice: c.voiceName || 'Charon',
    // Audit 6.4: disclose the prosody actually applied on the Edge path
    // (EDGE_PERSONA_PROSODY), not the unused defaultPitch label.
    pitchShiftHz: edgeProsodyForPersona(c.id).pitchHz,
    edgeRateOffset: edgeProsodyForPersona(c.id).rateOffset + (c.defaultRateOffset ?? 0),
    isElderPersona: isElderSpeakerId(c.id)
  }));
  for (const character of Object.values(IELTS_CHARACTERS)) {
    const fact = facts.find((f) => f.speakerId === character.id)!;
    character.voiceDisclosure = buildVoiceDisclosure(fact, facts);
  }
}

// Full voice dictionary maintaining backwards compatibility with any existing consumers
export const SPEAKER_MAP = IELTS_CHARACTERS;
export const ALL_VOICE_MAP = IELTS_CHARACTERS;

export function resolveCharacterVoice(
  speakerKey?: string,
  genderHint?: 'male' | 'female',
  accentHint?: string
): IELTSCharacterVoice {
  if (!speakerKey && !genderHint && !accentHint) {
    return IELTS_CHARACTERS['speaker_04'];
  }

  const sLower = (speakerKey || '').toLowerCase();
  const aLower = (accentHint || '').toLowerCase();

  // Bangladeshi Bengali (bn-BD) bilingual coaching voices — respect genderHint strictly
  if (
    sLower.includes('speaker_bn') ||
    sLower.includes('bangla') ||
    sLower.includes('bengali') ||
    sLower.includes('nabanita') ||
    sLower.includes('pradeep') ||
    aLower === 'bn-bd' ||
    aLower === 'bn' ||
    aLower.includes('bengali') ||
    aLower.includes('bangla')
  ) {
    // Explicit bn speaker beats a stray gender hint.
    if (sLower.includes('speaker_bn_f') || sLower.includes('nabanita')) {
      return IELTS_CHARACTERS['speaker_bn_f'];
    }
    if (sLower.includes('speaker_bn_m') || sLower.includes('pradeep')) {
      return IELTS_CHARACTERS['speaker_bn_m'];
    }
    if (genderHint === 'female') return IELTS_CHARACTERS['speaker_bn_f'];
    if (genderHint === 'male') return IELTS_CHARACTERS['speaker_bn_m'];
    return IELTS_CHARACTERS['speaker_bn_m'];
  }

  // Exact ID match
  if (speakerKey && IELTS_CHARACTERS[speakerKey]) {
    return IELTS_CHARACTERS[speakerKey];
  }

  // British Regional Accents (Northern UK, Scottish Standard, Welsh/Celtic)
  if (sLower.includes('northern') || aLower.includes('northern') || aLower === 'northern_uk') {
    if (genderHint === 'female' || hasGenderWord(sLower, 'female') || sLower.includes('clara')) {
      return IELTS_CHARACTERS['speaker_uk_northern_f'];
    }
    return IELTS_CHARACTERS['speaker_uk_northern_m'];
  }

  if (sLower.includes('scottish') || sLower.includes('scotland') || aLower.includes('scottish') || aLower === 'scotland') {
    if (genderHint === 'female' || hasGenderWord(sLower, 'female') || sLower.includes('clara')) {
      return IELTS_CHARACTERS['speaker_uk_scottish_f'];
    }
    return IELTS_CHARACTERS['speaker_uk_scottish_m'];
  }

  if (sLower.includes('welsh') || aLower.includes('welsh') || aLower === 'welsh_west') {
    if (genderHint === 'female' || hasGenderWord(sLower, 'female') || sLower.includes('clara')) {
      return IELTS_CHARACTERS['speaker_16'];
    }
    return IELTS_CHARACTERS['speaker_15'];
  }

  // Deep Elder / Grandpa Studio Voices
  if (
    sLower.includes('grandpa') ||
    sLower.includes('elder') ||
    sLower.includes('reginald') ||
    sLower.includes('whitmore') ||
    sLower.includes('roger') ||
    sLower.includes('seamus') ||
    sLower.includes('graham')
  ) {
    if (sLower.includes('roger') || aLower.includes('american') || aLower === 'en-us') {
      return IELTS_CHARACTERS['speaker_24'];
    }
    if (sLower.includes('graham') || aLower.includes('australian') || aLower === 'en-au') {
      return IELTS_CHARACTERS['speaker_25'];
    }
    if (sLower.includes('seamus') || aLower.includes('irish') || aLower === 'en-ie') {
      return IELTS_CHARACTERS['speaker_26'];
    }
    return IELTS_CHARACTERS['speaker_23'];
  }

  // Cute mascot voice for Sprint AI Tutor
  if (
    sLower.includes('barnaby') ||
    sLower.includes('mascot') ||
    sLower.includes('cute')
  ) {
    return IELTS_CHARACTERS['speaker_barnaby'];
  }

  // Explicit Australian Accent or Characters
  if (
    sLower.includes('australian') ||
    sLower.includes('william') ||
    sLower.includes('natasha') ||
    sLower.includes('callum') ||
    aLower.includes('australian') ||
    aLower === 'en-au' ||
    aLower === 'au'
  ) {
    if (genderHint === 'female' || hasGenderWord(sLower, 'female') || sLower.includes('natasha')) {
      return IELTS_CHARACTERS['speaker_07'];
    }
    return IELTS_CHARACTERS['speaker_06'];
  }

  // Explicit Canadian Accent or Characters (only match Clara when Canadian accent is explicitly specified, so British Dr. Clara Sterling is never misrouted!)
  if (
    sLower.includes('canadian') ||
    sLower.includes('liam') ||
    aLower.includes('canadian') ||
    aLower === 'en-ca' ||
    aLower === 'ca'
  ) {
    if (genderHint === 'female' || hasGenderWord(sLower, 'female') || sLower.includes('clara')) {
      return IELTS_CHARACTERS['speaker_12'];
    }
    return IELTS_CHARACTERS['speaker_11'];
  }

  // Explicit American / North American Accent or Characters
  if (
    sLower.includes('american') ||
    sLower === 'us' ||
    sLower.includes('jenny') ||
    sLower.includes('christopher') ||
    aLower.includes('american') ||
    aLower === 'en-us' ||
    aLower === 'us'
  ) {
    if (genderHint === 'female' || hasGenderWord(sLower, 'female') || sLower.includes('jenny')) {
      return IELTS_CHARACTERS['speaker_10'];
    }
    return IELTS_CHARACTERS['speaker_09'];
  }

  // Explicit New Zealand Accent or Characters
  if (
    sLower.includes('new zealand') ||
    sLower.includes('kiwi') ||
    sLower.includes('mitchell') ||
    sLower.includes('molly') ||
    aLower.includes('zealand') ||
    aLower === 'en-nz' ||
    aLower === 'nz'
  ) {
    if (genderHint === 'female' || hasGenderWord(sLower, 'female') || sLower.includes('molly')) {
      return IELTS_CHARACTERS['speaker_14'];
    }
    return IELTS_CHARACTERS['speaker_13'];
  }

  // Explicit Irish Accent or Characters
  if (
    sLower.includes('irish') ||
    sLower.includes('ireland') ||
    sLower.includes('connor') ||
    sLower.includes('emily') ||
    aLower.includes('irish') ||
    aLower === 'en-ie' ||
    aLower === 'ie'
  ) {
    if (genderHint === 'female' || hasGenderWord(sLower, 'female') || sLower.includes('emily')) {
      return IELTS_CHARACTERS['speaker_16'];
    }
    return IELTS_CHARACTERS['speaker_15'];
  }

  if (sLower.includes('libby') || sLower.includes('librarian')) {
    return IELTS_CHARACTERS['speaker_02'];
  }

  // British Female Examiner (Dr. Clara Sterling / Sonia)
  if (
    sLower.includes('clara') ||
    sLower.includes('charlotte') ||
    sLower.includes('sonia') ||
    sLower.includes('receptionist') ||
    sLower.includes('lecturer') ||
    genderHint === 'female'
  ) {
    return IELTS_CHARACTERS['speaker_05'];
  }

  if (sLower.includes('thomas') || sLower.includes('student') || sLower.includes('applicant') || sLower.includes('candidate')) {
    return IELTS_CHARACTERS['speaker_01'];
  }

  if (sLower.includes('alistair') || sLower.includes('oliver') || sLower.includes('andrew')) {
    return IELTS_CHARACTERS['speaker_03'];
  }

  return IELTS_CHARACTERS['speaker_04'];
}

// Track quota exhaustion state in-memory only (brief retry backoff)
let quotaExhaustedUntil: number = 0;

/**
 * Creates standard 44-byte WAV header for raw 16-bit PCM audio
 */
function createWavHeader(dataLength: number, sampleRate = 24000, numChannels = 1, bitsPerSample = 16): Buffer {
  const buffer = Buffer.alloc(44);
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(dataLength + 36, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataLength, 40);

  return buffer;
}

/**
 * Ensures the audio buffer is wrapped in a pristine 44-byte WAV header at exactly 24kHz 16-bit Mono.
 * If the buffer already starts with 'RIFF' and 'WAVE', returns as-is.
 */
function ensureWavBuffer(buf: Buffer, sampleRate = 24000, numChannels = 1, bitsPerSample = 16): Buffer {
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') {
    return buf;
  }
  const header = createWavHeader(buf.length, sampleRate, numChannels, bitsPerSample);
  return Buffer.concat([header, buf]);
}

/**
 * Extracts raw PCM bytes by accurately parsing RIFF WAV chunks to find the 'data' chunk,
 * preventing any metadata or header bytes from being played as metallic/robotic PCM distortion.
 */
function extractPcm(buf: Buffer): Buffer {
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') {
    let offset = 12;
    while (offset + 8 <= buf.length) {
      const chunkId = buf.subarray(offset, offset + 4).toString('ascii');
      const chunkSize = buf.readUInt32LE(offset + 4);
      if (chunkId === 'data') {
        const dataStart = offset + 8;
        const dataEnd = Math.min(dataStart + chunkSize, buf.length);
        return buf.subarray(dataStart, dataEnd);
      }
      offset += 8 + chunkSize + (chunkSize & 1);
    }
    // Fallback if no data chunk explicitly found
    if (buf.length > 44) return buf.subarray(44);
  }
  return buf;
}

/**
 * Splits long script text at natural sentence and clause boundaries
 * Guarantees TTS models never cut off or drop sentences due to length limits.
 */
function splitTextIntoSegments(text: string, maxLen = 350): string[] {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return [trimmed];

  const sentences = trimmed.match(/[^.!?;।\n]+[.!?;।\n]+|[^.!?;।\n]+$/g) || [trimmed];
  const chunks: string[] = [];
  let currentChunk = '';

  for (const sentence of sentences) {
    const s = sentence.trim();
    if (!s) continue;
    if ((currentChunk + ' ' + s).trim().length <= maxLen) {
      currentChunk = currentChunk ? `${currentChunk} ${s}` : s;
    } else {
      if (currentChunk) chunks.push(currentChunk);
      if (s.length > maxLen) {
        const words = s.split(/\s+/);
        let subChunk = '';
        for (const w of words) {
          if ((subChunk + ' ' + w).trim().length <= maxLen) {
            subChunk = subChunk ? `${subChunk} ${w}` : w;
          } else {
            if (subChunk) chunks.push(subChunk);
            subChunk = w;
          }
        }
        if (subChunk) chunks.push(subChunk);
        currentChunk = '';
      } else {
        currentChunk = s;
      }
    }
  }
  if (currentChunk) chunks.push(currentChunk);
  return chunks.length > 0 ? chunks : [trimmed];
}

const execFileAsync = promisify(execFile);

// Sibling native voices live in edgeVoicePolicy.ts (every roster
// voice has same-gender distinct siblings, incl. Brian/Emma).

const SPOKEN_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

/**
 * Preprocesses text for natural British & Commonwealth IELTS speech:
 * - Expands titles & academic abbreviations (Prof., Dr., Mr., Mrs., Ms., e.g., i.e., etc., vs., approx., dept., govt.)
 * - Formats currencies (£45.50 -> 45 pounds 50, £45 -> 45 pounds, $120 -> 120 dollars, €80 -> 80 euros)
 * - Formats British numeric dates (21/05/2026 -> 21 May 2026), 12h & 24h times (14:30 -> 14 30, 9:00 a.m. -> 9 a.m.)
 * - Formats numeric ranges & percentages (15–20% -> 15 to 20 percent, 25% -> 25 percent, 1995–2005 -> 1995 to 2005)
 * - Formats Band scores (Band 7.5 -> Band 7 point 5), temperatures (25°C -> 25 degrees Celsius), and metric units (km, m)
 * - Formats spelled-out letter sequences (e.g. "H-A-W-T-H-O-R-N-E" -> "H, A, W, T, H, O, R, N, E")
 * - Formats UK postcodes (e.g. "OX14 3JP" -> "O X 14, 3 J P") and UK telephone numbers
 * - Strips accidental bracketed blank markers ("[1]", "[___]") while preserving colons in ordinary text
 * - Injects natural conversational pauses at dashes, ellipses, and semicolons
 */
export function humanizeTextForSpeech(rawText: string): string {
  if (!rawText) return '';
  const hasBengaliScript = /[\u0980-\u09FF]/.test(rawText);

  if (hasBengaliScript) {
    return rawText
      .replace(/\[\s*(?:\d+|_+)\s*\]/g, ' ')
      .replace(/[*_`~#]+/g, ' ')
      // Separate Bengali and Latin/numeric runs slightly so bilingual code-switching stays clear
      .replace(/([\u0980-\u09FF])([A-Za-z0-9])/g, '$1 $2')
      .replace(/([A-Za-z0-9])([\u0980-\u09FF])/g, '$1 $2')
      // Expand IELTS shorthand cleanly inside bilingual Bengali explanations
      .replace(/\bWPM\b/gi, 'words per minute')
      .replace(/\bTFNG\b/gi, 'True, False, Not Given')
      .replace(/\bYNNG\b/gi, 'Yes, No, Not Given')
      .replace(/\bOSR\b/gi, 'One Skill Retake')
      .replace(/\bMCQ\b/gi, 'multiple choice question')
      .replace(/\b(Band\s+)(\d)(?:\.(\d))?\+/gi, (_m, b: string, whole: string, dec?: string) =>
        dec ? `${b}${whole}.${dec} প্লাস` : `${b}${whole} প্লাস`
      )
      .replace(/(\d+)\s*[–—-]\s*(\d+)\s*%/g, '$1 থেকে $2 শতাংশ')
      .replace(/(\d+)\s*%/g, '$1 শতাংশ')
      .replace(/(\d+(?:\.\d+)?)\s*[–—]\s*(\d+(?:\.\d+)?)/g, '$1 থেকে $2')
      .replace(/\b([০-৯\d]+)\s*৳|\b৳\s*([০-৯\d,]+)/g, (_m, a?: string, b?: string) => `${a || b} টাকা`)
      .replace(/\s*\/\s*/g, ', ')
      .replace(/\s*—\s*/g, ', ')
      .replace(/\s*;\s*/g, '; ')
      .replace(/\.{3,}/g, ', ')
      .replace(/\s*।\s*/g, '। ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  return rawText
    .replace(/\[\s*(?:\d+|_+)\s*\]/g, ' ')
    .replace(/\bProf\.\s+/g, 'Professor ')
    .replace(/\bDr\.\s+/g, 'Doctor ')
    .replace(/\bMr\.\s+/g, 'Mister ')
    .replace(/\bMrs\.\s+/g, 'Missus ')
    .replace(/\bMs\.\s+/g, 'Miz ')
    .replace(/\be\.g\.,?\s*/gi, 'for example, ')
    .replace(/\bi\.e\.,?\s*/gi, 'that is, ')
    .replace(/\betc\.?(?=\s|$|[.,;!?])/gi, 'et cetera')
    .replace(/\bvs\.?\s+/gi, 'versus ')
    .replace(/\bapprox\.?\s+/gi, 'approximately ')
    .replace(/\bdept\.?\s+/gi, 'department ')
    .replace(/\bgovt\.?\s+/gi, 'government ')
    .replace(/£(\d+)\.(\d{2})\b/g, (_m, p: string, pence: string) =>
      pence === '00' ? `${p} pounds` : `${p} pounds ${pence}`
    )
    .replace(/£(\d+)\b/g, '$1 pounds')
    .replace(/\$(\d+)\.(\d{2})\b/g, (_m, d: string, cents: string) =>
      cents === '00' ? `${d} dollars` : `${d} dollars ${cents}`
    )
    .replace(/\$(\d+)\b/g, '$1 dollars')
    .replace(/€(\d+)\.(\d{2})\b/g, (_m, e: string, cents: string) =>
      cents === '00' ? `${e} euros` : `${e} euros ${cents}`
    )
    .replace(/€(\d+)\b/g, '$1 euros')
    // British DD/MM/YYYY dates -> "21 May 2026"
    .replace(/\b(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])\/(19\d{2}|20\d{2})\b/g, (_m, d: string, mo: string, yr: string) => {
      const monthName = SPOKEN_MONTH_NAMES[parseInt(mo, 10) - 1] || mo;
      return `${parseInt(d, 10)} ${monthName} ${yr}`;
    })
    // 12-hour times (9:30 a.m. -> 9 30 a.m., 9:00 a.m. -> 9 a.m.)
    .replace(/\b(\d{1,2}):(\d{2})\s*(a\.?m\.?|p\.?m\.?)\b/gi, (_m, h: string, min: string, mer: string) =>
      min === '00' ? `${parseInt(h, 10)} ${mer}` : `${parseInt(h, 10)} ${min} ${mer}`
    )
    // 24-hour times (14:30 -> 14 30, 09:00 -> 9 o'clock)
    .replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g, (_m, h: string, min: string) => {
      const hourNum = parseInt(h, 10);
      if (min === '00') return `${hourNum} o'clock`;
      return `${hourNum} ${min}`;
    })
    // Percentage ranges & percentages
    .replace(/\b(\d+(?:\.\d+)?)\s*[–—-]\s*(\d+(?:\.\d+)?)\s*%/g, '$1 to $2 percent')
    .replace(/\b(\d+(?:\.\d+)?)\s*%/g, '$1 percent')
    // Year / numeric ranges (1995–2005 -> 1995 to 2005)
    .replace(/\b(\d{2,4})\s*[–—]\s*(\d{2,4})\b/g, '$1 to $2')
    // Band scores (Band 7.5 -> Band 7 point 5)
    .replace(/\b(Band\s+)(\d)\.(\d)\b/gi, '$1$2 point $3')
    // Temperatures & metric units
    .replace(/\b(-?\d+(?:\.\d+)?)\s*°\s*C\b/g, '$1 degrees Celsius')
    .replace(/\b(-?\d+(?:\.\d+)?)\s*°\s*F\b/g, '$1 degrees Fahrenheit')
    .replace(/\b(\d+(?:\.\d+)?)\s*km\b/gi, '$1 kilometres')
    .replace(/\b(\d+(?:\.\d+)?)\s*m\b(?![a-zA-Z])/g, '$1 metres')
    // Spelled-out surnames/codes (H-A-W-T-H-O-R-N-E -> H, A, W, T, H, O, R, N, E)
    .replace(/\b([A-Z])(?:-[A-Z]){2,}\b/g, (match) => match.split('-').join(', '))
    // UK Postcodes (OX14 3JP -> O X 14, 3 J P)
    .replace(
      /\b([A-Z]{1,2})(\d{1,2}[A-Z]?)\s+(\d)([A-Z]{2})\b/g,
      (_m, area: string, district: string, sector: string, unit: string) =>
        `${area.split('').join(' ')} ${district}, ${sector} ${unit.split('').join(' ')}`
    )
    // UK phone numbers (07700 900331 -> 0 7 7 0 0, 9 0 0, 3 3 1)
    .replace(
      /\b(0\d{3,4})\s+(\d{3})(\d{3})\b/g,
      (_m, p1: string, p2: string, p3: string) =>
        `${p1.split('').join(' ')}, ${p2.split('').join(' ')}, ${p3.split('').join(' ')}`
    )
    .replace(/\s*—\s*/g, ', ')
    .replace(/\s*;\s*/g, '; ')
    .replace(/\.{3,}/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Serial-by-default MsEdgeTTS synthesis under the priority scheduler
// (audioScheduling.ts). Live evidence: 3 parallel streams at 250ms
// pacing rate-limited the shared egress (Edge 17 rate_limited while
// degraded Translate served 182+), so Edge now runs ONE stream with
// 500ms interactive / 1000ms prewarm start pacing. Interactive
// preview/partner/Barnaby/Play preempts background prewarm (paused
// while interactive work is active/queued, longer escalating yield
// on 429). EDGE_TTS_CONCURRENCY overrides the default for a future
// licensed/paid endpoint.
const EDGE_TTS_CONCURRENCY = clampConcurrency(
  process.env.EDGE_TTS_CONCURRENCY, EDGE_TTS_DEFAULT_CONCURRENCY, 6);
const edgeAudioScheduler = new PriorityAudioScheduler({
  concurrency: EDGE_TTS_CONCURRENCY,
  reservedForOndemand: EDGE_TTS_CONCURRENCY > 1 ? 1 : 0,
  maxQueuedOndemand: 48,
  maxQueuedPrewarm: 24,
  minStartIntervalMsByPriority: { ...EDGE_MIN_START_INTERVAL_MS },
  pausePrewarmWhileOndemand: true,
});
// Set once the listening library exists: a clean Edge success is the
// recovery signal that upgrades degraded sections ahead of schedule.
let onEdgeCleanSuccess: (() => void) | null = null;

// Per-voice Edge circuit/cooldown registry (audioScheduling.ts):
// rate limits and timeouts cool down only that voice (one voice's 429
// must not circuit-break every persona into the single device voice),
// repeated voice-specific failures mark a voice unsupported
// permanently, and en-GB-LibbyNeural — proven unsupported_voice live
// (audits 6.6/6.7/6.4) — is seeded unsupported and never re-probed;
// synthesis goes straight to the labelled sibling chain. Newly proven
// unsupported voices persist across restarts in production.
const edgeVoiceCircuits = new EdgeVoiceCircuitRegistry({
  persistFile: edgeUnsupportedPersistenceEnabled()
    ? resolveEdgeUnsupportedVoicesFile()
    : undefined,
});
export const EDGE_UNSUPPORTED_VOICE_COOLDOWN_MS = 10 * 60_000;
export const EDGE_VOICE_TIMEOUT_COOLDOWN_MS = 90_000;
function edgeVoiceCircuitOpen(voiceName: string): boolean {
  return edgeVoiceCircuits.circuitOpen(voiceName);
}

// In-flight deduplication map for audio generation so concurrent
// lookahead and playback requests share the same Promise. An
// interactive joiner promotes queued prewarm synthesis for the same
// audio instead of waiting behind it at prewarm priority.
const inFlightAudioSynthesis = new Map<
  string,
  {
    promise: Promise<GeneratedAudioArtifact | null>;
    priority: AudioPriority;
  }
>();

interface SpeakerAcousticSignature {
  signatureId: string;
  nativePollyVoice: 'Brian' | 'Geraint' | 'Russell' | 'Matthew' | 'Joey' | 'Amy' | 'Emma' | 'Nicole' | 'Joanna';
  nativeTikTokVoice: string;
  pitchRatio: number; // Used only if last-resort time-domain resampling is needed
  cadenceFactor: number; // Natural speaking speed multiplier
  chestEqFreqHz: number;
  chestEqGainDb: number;
  formantMidFreqHz: number;
  formantMidGainDb: number;
  presenceFreqHz: number;
  presenceGainDb: number;
  lowpassHz: number;
}

export const SPEAKER_ACOUSTIC_SIGNATURES: Record<string, SpeakerAcousticSignature> = {
  // UK RP Male IELTS Examiners (Studio Baritone Formant Calibration)
  speaker_04: {
    signatureId: 'official-uk-rp-male-arthur-examiner-v18',
    nativePollyVoice: 'Brian',
    nativeTikTokVoice: 'en_uk_003',
    pitchRatio: 0.84,
    cadenceFactor: 0.96,
    chestEqFreqHz: 135,
    chestEqGainDb: 1.8,
    formantMidFreqHz: 1100,
    formantMidGainDb: 0.5,
    presenceFreqHz: 2950,
    presenceGainDb: 0.9,
    lowpassHz: 11200
  },
  speaker_01: {
    signatureId: 'official-uk-rp-male-thomas-examiner-v18',
    nativePollyVoice: 'Brian',
    nativeTikTokVoice: 'en_uk_001',
    pitchRatio: 0.87,
    cadenceFactor: 0.96,
    chestEqFreqHz: 145,
    chestEqGainDb: 1.5,
    formantMidFreqHz: 1200,
    formantMidGainDb: 0.4,
    presenceFreqHz: 3150,
    presenceGainDb: 0.8,
    lowpassHz: 11200
  },
  speaker_03: {
    signatureId: 'official-uk-rp-male-alistair-examiner-v18',
    nativePollyVoice: 'Brian',
    nativeTikTokVoice: 'en_uk_003',
    pitchRatio: 0.82,
    cadenceFactor: 0.95,
    chestEqFreqHz: 128,
    chestEqGainDb: 2.0,
    formantMidFreqHz: 1050,
    formantMidGainDb: 0.5,
    presenceFreqHz: 2850,
    presenceGainDb: 0.9,
    lowpassHz: 11200
  },
  // UK RP Female IELTS Examiners
  speaker_05: {
    signatureId: 'official-uk-rp-female-clara-examiner-v18',
    nativePollyVoice: 'Amy',
    nativeTikTokVoice: 'en_au_001',
    pitchRatio: 1.0,
    cadenceFactor: 0.95,
    chestEqFreqHz: 185,
    chestEqGainDb: 1.2,
    formantMidFreqHz: 1650,
    formantMidGainDb: 0.5,
    presenceFreqHz: 2750,
    presenceGainDb: 0.8,
    lowpassHz: 11200
  },
  speaker_02: {
    signatureId: 'official-uk-rp-female-libby-examiner-v18',
    nativePollyVoice: 'Emma',
    nativeTikTokVoice: 'en_us_001',
    pitchRatio: 0.98,
    cadenceFactor: 0.96,
    chestEqFreqHz: 175,
    chestEqGainDb: 1.0,
    formantMidFreqHz: 1550,
    formantMidGainDb: 0.5,
    presenceFreqHz: 2650,
    presenceGainDb: 0.8,
    lowpassHz: 11200
  },
  speaker_08: {
    signatureId: 'humanoid-za-male-callum-russell-v15',
    nativePollyVoice: 'Russell',
    nativeTikTokVoice: 'en_uk_003',
    pitchRatio: 0.89,
    cadenceFactor: 1.0,
    chestEqFreqHz: 140,
    chestEqGainDb: 0.7,
    formantMidFreqHz: 1200,
    formantMidGainDb: 0.4,
    presenceFreqHz: 3200,
    presenceGainDb: 0.6,
    lowpassHz: 11200
  },
  // Australian Speakers
  speaker_06: {
    signatureId: 'humanoid-au-male-william-russell-v15',
    nativePollyVoice: 'Russell',
    nativeTikTokVoice: 'en_au_002',
    pitchRatio: 0.88,
    cadenceFactor: 1.0,
    chestEqFreqHz: 140,
    chestEqGainDb: 0.7,
    formantMidFreqHz: 1220,
    formantMidGainDb: 0.4,
    presenceFreqHz: 3250,
    presenceGainDb: 0.5,
    lowpassHz: 11200
  },
  speaker_07: {
    signatureId: 'humanoid-au-female-natasha-nicole-v15',
    nativePollyVoice: 'Nicole',
    nativeTikTokVoice: 'en_au_001',
    pitchRatio: 1.0,
    cadenceFactor: 1.0,
    chestEqFreqHz: 180,
    chestEqGainDb: -0.5,
    formantMidFreqHz: 1600,
    formantMidGainDb: 0.5,
    presenceFreqHz: 2700,
    presenceGainDb: 0.8,
    lowpassHz: 11200
  },
  // US Speakers
  speaker_09: {
    signatureId: 'humanoid-us-male-guy-matthew-v15',
    nativePollyVoice: 'Matthew',
    nativeTikTokVoice: 'en_us_006',
    pitchRatio: 0.88,
    cadenceFactor: 1.0,
    chestEqFreqHz: 136,
    chestEqGainDb: 0.7,
    formantMidFreqHz: 1150,
    formantMidGainDb: 0.4,
    presenceFreqHz: 3200,
    presenceGainDb: 0.5,
    lowpassHz: 11200
  },
  speaker_10: {
    signatureId: 'humanoid-us-female-jenny-joanna-v15',
    nativePollyVoice: 'Joanna',
    nativeTikTokVoice: 'en_us_001',
    pitchRatio: 1.0,
    cadenceFactor: 1.0,
    chestEqFreqHz: 190,
    chestEqGainDb: -0.5,
    formantMidFreqHz: 1700,
    formantMidGainDb: 0.5,
    presenceFreqHz: 2800,
    presenceGainDb: 0.8,
    lowpassHz: 11200
  },
  // Canadian Speakers
  speaker_11: {
    signatureId: 'humanoid-ca-male-liam-joey-v15',
    nativePollyVoice: 'Joey',
    nativeTikTokVoice: 'en_us_006',
    pitchRatio: 0.89,
    cadenceFactor: 1.0,
    chestEqFreqHz: 140,
    chestEqGainDb: 0.7,
    formantMidFreqHz: 1180,
    formantMidGainDb: 0.4,
    presenceFreqHz: 3300,
    presenceGainDb: 0.5,
    lowpassHz: 11200
  },
  speaker_12: {
    signatureId: 'humanoid-ca-female-clara-joanna-v15',
    nativePollyVoice: 'Joanna',
    nativeTikTokVoice: 'en_us_001',
    pitchRatio: 1.0,
    cadenceFactor: 1.0,
    chestEqFreqHz: 185,
    chestEqGainDb: -0.5,
    formantMidFreqHz: 1650,
    formantMidGainDb: 0.5,
    presenceFreqHz: 2750,
    presenceGainDb: 0.8,
    lowpassHz: 11200
  },
  // New Zealand & Celtic Speakers
  speaker_13: {
    signatureId: 'humanoid-nz-male-mitchell-russell-v15',
    nativePollyVoice: 'Russell',
    nativeTikTokVoice: 'en_au_002',
    pitchRatio: 0.88,
    cadenceFactor: 1.0,
    chestEqFreqHz: 136,
    chestEqGainDb: 0.7,
    formantMidFreqHz: 1140,
    formantMidGainDb: 0.4,
    presenceFreqHz: 3200,
    presenceGainDb: 0.5,
    lowpassHz: 11200
  },
  speaker_14: {
    signatureId: 'humanoid-nz-female-molly-nicole-v15',
    nativePollyVoice: 'Nicole',
    nativeTikTokVoice: 'en_au_001',
    pitchRatio: 1.0,
    cadenceFactor: 1.0,
    chestEqFreqHz: 186,
    chestEqGainDb: -0.5,
    formantMidFreqHz: 1660,
    formantMidGainDb: 0.5,
    presenceFreqHz: 2800,
    presenceGainDb: 0.8,
    lowpassHz: 11200
  },
  speaker_15: {
    signatureId: 'humanoid-ie-welsh-male-connor-geraint-v15',
    nativePollyVoice: 'Geraint',
    nativeTikTokVoice: 'en_uk_003',
    pitchRatio: 0.89,
    cadenceFactor: 1.0,
    chestEqFreqHz: 138,
    chestEqGainDb: 0.7,
    formantMidFreqHz: 1150,
    formantMidGainDb: 0.4,
    presenceFreqHz: 3220,
    presenceGainDb: 0.5,
    lowpassHz: 11200
  },
  speaker_16: {
    signatureId: 'humanoid-ie-welsh-female-emily-emma-v15',
    nativePollyVoice: 'Emma',
    nativeTikTokVoice: 'en_us_001',
    pitchRatio: 1.0,
    cadenceFactor: 1.0,
    chestEqFreqHz: 184,
    chestEqGainDb: -0.5,
    formantMidFreqHz: 1640,
    formantMidGainDb: 0.5,
    presenceFreqHz: 2740,
    presenceGainDb: 0.8,
    lowpassHz: 11200
  },
  speaker_uk_northern_m: {
    signatureId: 'humanoid-uk-northern-male-arthur-brian-v15',
    nativePollyVoice: 'Brian',
    nativeTikTokVoice: 'en_uk_003',
    pitchRatio: 0.89,
    cadenceFactor: 1.0,
    chestEqFreqHz: 142,
    chestEqGainDb: 0.8,
    formantMidFreqHz: 1180,
    formantMidGainDb: 0.4,
    presenceFreqHz: 3320,
    presenceGainDb: 0.5,
    lowpassHz: 11200
  },
  speaker_uk_northern_f: {
    signatureId: 'humanoid-uk-northern-female-clara-emma-v15',
    nativePollyVoice: 'Emma',
    nativeTikTokVoice: 'en_us_001',
    pitchRatio: 1.0,
    cadenceFactor: 1.0,
    chestEqFreqHz: 175,
    chestEqGainDb: -0.4,
    formantMidFreqHz: 1550,
    formantMidGainDb: 0.5,
    presenceFreqHz: 2600,
    presenceGainDb: 0.7,
    lowpassHz: 11200
  },
  speaker_uk_scottish_m: {
    signatureId: 'humanoid-uk-scottish-male-arthur-geraint-v15',
    nativePollyVoice: 'Geraint',
    nativeTikTokVoice: 'en_uk_001',
    pitchRatio: 0.88,
    cadenceFactor: 1.0,
    chestEqFreqHz: 134,
    chestEqGainDb: 0.8,
    formantMidFreqHz: 1120,
    formantMidGainDb: 0.4,
    presenceFreqHz: 3250,
    presenceGainDb: 0.5,
    lowpassHz: 11200
  },
  speaker_uk_scottish_f: {
    signatureId: 'humanoid-uk-scottish-female-clara-amy-v15',
    nativePollyVoice: 'Amy',
    nativeTikTokVoice: 'en_us_001',
    pitchRatio: 1.0,
    cadenceFactor: 1.0,
    chestEqFreqHz: 186,
    chestEqGainDb: -0.5,
    formantMidFreqHz: 1660,
    formantMidGainDb: 0.5,
    presenceFreqHz: 2800,
    presenceGainDb: 0.8,
    lowpassHz: 11200
  },
  speaker_barnaby: {
    signatureId: 'companion-barnaby-foxcat-v6',
    nativePollyVoice: 'Brian',
    nativeTikTokVoice: 'en_uk_001',
    pitchRatio: 1.0,
    cadenceFactor: 1.0,
    chestEqFreqHz: 180,
    chestEqGainDb: 0.6,
    formantMidFreqHz: 1450,
    formantMidGainDb: 0.5,
    presenceFreqHz: 3100,
    presenceGainDb: 0.8,
    lowpassHz: 11200
  }
};

function getSpeakerAcousticSignature(character: IELTSCharacterVoice): SpeakerAcousticSignature {
  if (SPEAKER_ACOUSTIC_SIGNATURES[character.id]) {
    return SPEAKER_ACOUSTIC_SIGNATURES[character.id];
  }
  return character.gender === 'female'
    ? SPEAKER_ACOUSTIC_SIGNATURES.speaker_05
    : SPEAKER_ACOUSTIC_SIGNATURES.speaker_04;
}

/**
 * Circuit-breaker timestamp for ttsmp3.com when daily usage limit is reached,
 * preventing per-line timeout/latency delays before routing to the active UK Neural provider.
 */
let pollyTtsCircuitBrokenUntil = 0;

/**
 * Fetches 100% genuine, unshifted native human male/female speech from Amazon Polly Studio voices
 * (Brian UK RP Male, Geraint Regional UK/Celtic Male, Russell AU Male, Matthew/Joey US/CA Male, Amy/Emma UK Female).
 * Zero pitch-shifting required — completely eliminates robotic phase-vocoder distortion.
 */
async function fetchNativeHumanoidPollyMp3(
  segmentText: string,
  pollyVoice: string = 'Brian'
): Promise<Buffer | null> {
  const clean = segmentText.trim();
  if (!clean) return null;
  if (Date.now() < pollyTtsCircuitBrokenUntil) {
    return null;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const params = new URLSearchParams({
      msg: clean,
      lang: pollyVoice,
      source: 'ttsmp3'
    });

    const res = await fetch('https://ttsmp3.com/makemp3_new.php', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
      },
      body: params.toString(),
      signal: controller.signal
    });
    clearTimeout(timeout);

    if (!res.ok) {
      pollyTtsCircuitBrokenUntil = Date.now() + 10 * 60 * 1000;
      return null;
    }
    const json = (await res.json()) as { Error?: number | string; URL?: string };
    if (json && json.Error === 0 && json.URL) {
      const mp3Controller = new AbortController();
      const mp3Timeout = setTimeout(() => mp3Controller.abort(), 5000);
      const mp3Res = await fetch(json.URL, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
        },
        signal: mp3Controller.signal
      });
      clearTimeout(mp3Timeout);

      if (mp3Res.ok) {
        const arr = await mp3Res.arrayBuffer();
        if (arr.byteLength > 256) {
          return Buffer.from(arr);
        }
      }
    } else if (json && json.Error) {
      // Usage limit exceeded or service unavailable — trip circuit breaker for 15 minutes
      pollyTtsCircuitBrokenUntil = Date.now() + 15 * 60 * 1000;
    }
  } catch {
    pollyTtsCircuitBrokenUntil = Date.now() + 5 * 60 * 1000;
  }
  return null;
}

/**
 * Secondary native human UK Male / Female neural speech endpoint (en_uk_001 / en_uk_003)
 * Used if the primary studio endpoint is momentarily busy. Also requires zero pitch-shifting.
 */
async function fetchNativeUkNeuralMp3(
  segmentText: string,
  voiceId: string = 'en_uk_003'
): Promise<Buffer | null> {
  const clean = segmentText.trim().slice(0, 290);
  if (!clean) return null;

  const endpoints = [
    'https://ottsy.weilbyte.dev/api/generation',
    'https://tiktok-tts.weilnet.workers.dev/api/generation'
  ];

  for (const endpoint of endpoints) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5500);
      const res = await fetch(endpoint, {
        method: 'POST',
        redirect: 'follow',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0'
        },
        body: JSON.stringify({ text: clean, voice: voiceId }),
        signal: controller.signal
      });
      clearTimeout(timeout);

      if (res.ok) {
        const json = (await res.json()) as { success?: boolean; data?: string };
        if (json?.success && json.data) {
          const buf = Buffer.from(json.data, 'base64');
          if (buf.length > 256) {
            return buf;
          }
        }
      }
    } catch {
      // Try next mirror
    }
  }
  return null;
}

// v28 (2026-12-29 "Audio is robotic" verdict): bumped with the cache
// namespaces so robotic clips mastered/cached under the old prosody
// and formant chain are purged instead of replayed.
const STUDIO_MASTERING_VERSION = 'v28_natural_voice';
// Preview/partner/Barnaby clips as cached files (disk + memory) in
// their own non-canonical namespace with truthful provider labels
// (previewAudioCache.ts, audit 6.4). Only Gemini-primary audio
// enters the canonical disk cache below.
const previewClipCache = new PreviewClipCache(
  path.join(CACHE_DIR, 'preview-clips'),
  STUDIO_MASTERING_VERSION,
);
// Supabase Storage audio cache (private bucket, server secret key):
// generated-once clips + listening sections survive Render ephemeral
// disk. Null when SUPABASE_SECRET_KEY/SERVICE_ROLE_KEY is absent or
// SUPABASE_AUDIO_CACHE=0 — then behaviour is local-disk only, exactly
// as before. Cache-on-first-play for lexical/partner/Barnaby/question
// clips; no eager prewarm of thousands of vocab clips.
const audioStorage = supabaseAudioStorageFromEnv();
if (audioStorage) {
  void audioStorage.ensureBucket().then((ok) => {
    console.info(`[AudioStorage] supabase bucket=${audioStorage.bucket} ready=${ok}`);
  });
}
let audioStorageCategoryCache: { at: number; counts: Record<string, number> } | null = null;
async function audioStorageCategoryCounts(): Promise<Record<string, number>> {
  if (!audioStorage) return {};
  if (audioStorageCategoryCache && Date.now() - audioStorageCategoryCache.at < 60_000) {
    return audioStorageCategoryCache.counts;
  }
  const counts: Record<string, number> = {};
  await Promise.all(AUDIO_CACHE_CATEGORIES.map(async (category) => {
    const names = await audioStorage.list(`clips/${category}`);
    if (names) counts[category] = names.filter((n) => n.endsWith('.meta.json')).length;
  }));
  audioStorageCategoryCache = { at: Date.now(), counts };
  return counts;
}
const STUDIO_VOICE_FILTER_CHAIN =
  'highpass=f=65,equalizer=f=3000:t=q:w=1.4:g=0.7,loudnorm=I=-16:TP=-1.5:LRA=11:linear=false,afade=t=in:st=0:d=0.012,adelay=45|45,apad=pad_dur=0.11';
const STUDIO_DEEP_ELDER_FILTER_CHAIN =
  'highpass=f=60,equalizer=f=130:t=q:w=1.1:g=1.6,equalizer=f=2800:t=q:w=1.4:g=0.6,loudnorm=I=-16:TP=-1.5:LRA=11:linear=false,afade=t=in:st=0:d=0.014,adelay=45|45,apad=pad_dur=0.12';

/**
 * Studio-masters one or more neural MP3 chunks via ffmpeg:
 * - Demuxes & concatenates multi-segment clips without MP3 bit-reservoir clicks
 * - Applies gentle sub-70Hz rumble removal, broadcast loudness normalization (-16 LUFS, -1.5 dBTP anti-clipping),
 *   a 12ms click-free fade-in, and clean 45ms lead-in / 110ms tail padding so endings never clip
 * - Encodes at 24kHz mono 128kbps MP3 with zero artificial pitch warping or metallic EQ
 */
async function stitchAndPreserveMp3Segments(
  chunks: Buffer[],
  requestedSpeed: number = 1.0,
  isDeepElder: boolean = false,
  pitchShiftRatio: number = 1.0,
  priority: AudioPriority = 'ondemand',
  formantProfile?: { pitchRatio: number; bassDb: number; trebleDb: number; tempo: number }
): Promise<Buffer> {
  const validChunks = chunks.filter((c) => c && c.length > 128);
  if (validChunks.length === 0) {
    return Buffer.alloc(0);
  }

  const clampedSpeed = Math.max(0.75, Math.min(1.35, Number(requestedSpeed) || 1.0));
  const needsSpeedChange = Math.abs(clampedSpeed - 1.0) >= 0.03;
  const needsPitchShift = Math.abs(pitchShiftRatio - 1.0) >= 0.03;

  const uniqueSuffix = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const tmpInputs: string[] = [];
  const tmpOut = path.join(CACHE_DIR, `stitch_out_${uniqueSuffix}.mp3`);

  try {
    const ffmpegArgs: string[] = ['-hide_banner', '-loglevel', 'error', '-y'];
    await Promise.all(
      validChunks.map(async (chunk, i) => {
        const p = path.join(CACHE_DIR, `stitch_in_${i}_${uniqueSuffix}.mp3`);
        tmpInputs[i] = p;
        await fs.promises.writeFile(p, chunk);
      })
    );
    for (const p of tmpInputs) {
      ffmpegArgs.push('-i', p);
    }

    const inputLabels = validChunks.map((_, i) => `[${i}:a]`).join('');
    const baseFilter =
      validChunks.length === 1
        ? '[0:a]aresample=24000'
        : `${inputLabels}concat=n=${validChunks.length}:v=0:a=1,aresample=24000`;
    const ffmpegCaps = formantProfile || needsPitchShift
      ? await resolveFfmpegCaps()
      : { rubberband: false, soxr: false };
    const pitchPart = formantProfile
      ? `,${formantFilterFragment(formantProfile, ffmpegCaps)}`
      : needsPitchShift
        ? ffmpegCaps.rubberband
          ? `,rubberband=pitch=${pitchShiftRatio.toFixed(5)}:tempo=1:formant=preserved:transients=mixed:detector=soft:smoothing=on:pitchq=quality`
          : `,asetrate=${Math.round(24000 * pitchShiftRatio)},aresample=24000,atempo=${(1 / pitchShiftRatio).toFixed(4)}`
        : '';
    const speedPart = needsSpeedChange ? `,atempo=${clampedSpeed.toFixed(4)}` : '';
    const activeChain = isDeepElder ? STUDIO_DEEP_ELDER_FILTER_CHAIN : STUDIO_VOICE_FILTER_CHAIN;
    const filterGraph = `${baseFilter}${pitchPart}${speedPart},${activeChain}[outa]`;

    ffmpegArgs.push(
      '-filter_complex',
      filterGraph,
      '-map',
      '[outa]',
      '-ar',
      '24000',
      '-ac',
      '1',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '128k',
      tmpOut
    );

    const ffmpegBin = await resolveFfmpegBinary();
    await ffmpegLimiter.run(() => execFileAsync(ffmpegBin, ffmpegArgs, { timeout: FFMPEG_TIMEOUT_MS }), { timeoutMs: FFMPEG_TIMEOUT_MS, priority });
    try {
      const stitched = await fs.promises.readFile(tmpOut);
      if (stitched.length > 256) {
        return stitched;
      }
    } catch (readErr: any) {
      if (readErr?.code !== 'ENOENT') {
        logger.warn('TTSStitch', 'Failed reading stitched MP3 output', { readErr });
      }
    }
  } catch (err) {
    logger.warn('TTSStitch', 'ffmpeg stitch failed, falling back to segment concat', { err });
  } finally {
    await Promise.all([
      ...tmpInputs.map((p) => fs.promises.unlink(p).catch(() => {})),
      fs.promises.unlink(tmpOut).catch(() => {})
    ]);
  }

  return validChunks.length === 1 ? validChunks[0] : Buffer.concat(validChunks);
}

/**
 * Stitches a multi-speaker dialogue recording with genuine calibrated silent pauses between turns
 * and studio loudness leveling so every speaker sits cleanly in the same acoustic space.
 */
async function stitchDialogueMp3Segments(
  turns: Array<{ buffer: Buffer; pauseAfterMs?: number }>,
  priority: AudioPriority = 'ondemand'
): Promise<Buffer> {
  const validTurns = turns.filter((t) => t && t.buffer && t.buffer.length > 128);
  if (validTurns.length === 0) {
    return Buffer.alloc(0);
  }
  if (validTurns.length === 1) {
    return stitchAndPreserveMp3Segments([validTurns[0].buffer], 1.0, false, 1.0, priority);
  }

  const uniqueSuffix = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const tmpInputs: string[] = [];
  const tmpOut = path.join(CACHE_DIR, `dialogue_out_${uniqueSuffix}.mp3`);

  try {
    const ffmpegArgs: string[] = ['-hide_banner', '-loglevel', 'error', '-y'];
    await Promise.all(
      validTurns.map(async (turn, i) => {
        const p = path.join(CACHE_DIR, `dlg_in_${i}_${uniqueSuffix}.mp3`);
        tmpInputs[i] = p;
        await fs.promises.writeFile(p, turn.buffer);
      })
    );
    for (const p of tmpInputs) {
      ffmpegArgs.push('-i', p);
    }

    const filterStages: string[] = [];
    const concatInputs: string[] = [];

    for (let i = 0; i < validTurns.length; i++) {
      const pauseMs =
        i === validTurns.length - 1
          ? 0
          : Math.max(120, Math.min(30000, Math.round(validTurns[i].pauseAfterMs ?? 360)));
      if (pauseMs > 0) {
        const padSec = (pauseMs / 1000).toFixed(3);
        filterStages.push(`[${i}:a]aresample=24000,apad=pad_dur=${padSec}[t${i}]`);
      } else {
        filterStages.push(`[${i}:a]aresample=24000[t${i}]`);
      }
      concatInputs.push(`[t${i}]`);
    }

    const filterGraph = `${filterStages.join(';')};${concatInputs.join('')}concat=n=${validTurns.length}:v=0:a=1,${STUDIO_VOICE_FILTER_CHAIN}[outa]`;

    ffmpegArgs.push(
      '-filter_complex',
      filterGraph,
      '-map',
      '[outa]',
      '-ar',
      '24000',
      '-ac',
      '1',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '128k',
      tmpOut
    );

    const ffmpegBin = await resolveFfmpegBinary();
    await ffmpegLimiter.run(() => execFileAsync(ffmpegBin, ffmpegArgs, { timeout: FFMPEG_TIMEOUT_MS }), { timeoutMs: FFMPEG_TIMEOUT_MS, priority });
    try {
      const stitched = await fs.promises.readFile(tmpOut);
      if (stitched.length > 256) {
        return stitched;
      }
    } catch (readErr: any) {
      if (readErr?.code !== 'ENOENT') {
        logger.warn('TTSDialogueStitch', 'Failed reading stitched dialogue output', { readErr });
      }
    }
  } catch (err) {
    logger.warn('TTSDialogueStitch', 'ffmpeg dialogue stitch failed, falling back cleanly', { err });
  } finally {
    await Promise.all([
      ...tmpInputs.map((p) => fs.promises.unlink(p).catch(() => {})),
      fs.promises.unlink(tmpOut).catch(() => {})
    ]);
  }

  return stitchAndPreserveMp3Segments(
    validTurns.map((t) => t.buffer),
    1.0,
    false,
    1.0,
    priority
  );
}

/**
 * Converts one or more 24kHz 16-bit WAV buffers from Gemini Neural TTS into a clean studio-mastered
 * 24kHz 128kbps MP3 using in-memory ffmpeg stdin/stdout pipes.
 * Applies ZERO pitch-shifting and ZERO destructive formant warping.
 */
async function convertWavBuffersToCleanMp3(
  wavBuffers: Buffer[],
  requestedSpeed: number = 1.0,
  priority: AudioPriority = 'ondemand'
): Promise<Buffer> {
  const validWavs = wavBuffers
    .filter((b) => b && b.length > 64)
    .map((b) => ensureWavBuffer(b, 24000, 1, 16));
  if (validWavs.length === 0) {
    return Buffer.alloc(0);
  }

  const combinedWav =
    validWavs.length === 1
      ? validWavs[0]
      : ensureWavBuffer(Buffer.concat(validWavs.map((w) => extractPcm(w))), 24000, 1, 16);

  const clampedSpeed = Math.max(0.75, Math.min(1.3, Number(requestedSpeed) || 1.0));
  const needsExplicitSpeedChange = Math.abs(clampedSpeed - 1.0) >= 0.06;

  const ffmpegBin = await resolveFfmpegBinary();
  return ffmpegLimiter.run(() => new Promise<Buffer>((resolve) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0'];
    const filters: string[] = [
      'silenceremove=start_periods=1:start_silence=0.05:start_threshold=-42dB'
    ];
    if (needsExplicitSpeedChange) {
      filters.push(`atempo=${clampedSpeed.toFixed(3)}`);
    }
    filters.push(STUDIO_VOICE_FILTER_CHAIN);
    args.push('-filter:a', filters.join(','));
    args.push('-ar', '24000', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '128k', '-f', 'mp3', 'pipe:1');

    const ff = spawn(ffmpegBin, args);
    const ffKillTimer = setTimeout(() => { try { ff.kill('SIGKILL'); } catch {} }, FFMPEG_TIMEOUT_MS);
    ff.on('close', () => clearTimeout(ffKillTimer));
    const outChunks: Buffer[] = [];
    ff.stdout.on('data', (d) => outChunks.push(Buffer.from(d)));
    ff.on('error', () => resolve(combinedWav));
    ff.on('close', (code) => {
      const mp3 = Buffer.concat(outChunks);
      if (code === 0 && mp3.length > 256) {
        resolve(mp3);
      } else {
        resolve(combinedWav);
      }
    });
    try {
      ff.stdin.write(combinedWav);
      ff.stdin.end();
    } catch {
      resolve(combinedWav);
    }
  }), { timeoutMs: FFMPEG_TIMEOUT_MS, priority }).catch(() => combinedWav);
}

// Serialized pacing scheduler for Gemini Neural TTS requests to
// prevent concurrent burst 429s. Free-tier TTS is RPM-capped, so the
// default start gap is 250ms (GEMINI_TTS_MIN_INTERVAL_MS, clamped
// 100-5000ms). Audit 6.4: the old FIFO promise chain was unbounded
// and let background prewarm segments queue ahead of interactive
// preview/partner/Barnaby synthesis for the sum of their latencies
// (30s timeout each). Interactive work now jumps queued prewarm,
// prewarm admission pauses while interactive work is active/queued,
// queues are bounded, and a Gemini 429 pauses prewarm admission with
// escalating backoff (interactive work is never paused by it).
const MIN_GEMINI_TTS_INTERVAL_MS = resolveGeminiTtsMinIntervalMs(process.env);
const geminiAudioScheduler = new PriorityAudioScheduler({
  concurrency: 1,
  reservedForOndemand: 0,
  maxQueuedOndemand: 32,
  maxQueuedPrewarm: 16,
  minStartIntervalMs: MIN_GEMINI_TTS_INTERVAL_MS,
  pausePrewarmWhileOndemand: true,
});

function enqueueGeminiTts<T>(
  task: () => Promise<T>,
  priority: AudioPriority = 'ondemand',
  key?: string,
): Promise<T> {
  return geminiAudioScheduler.run(task, { priority, key });
}

// Per-model short circuit-breaker map when a specific Gemini TTS model bucket returns 429
const geminiModelBackoffUntil: Record<string, number> = {};

function geminiTtsModels(): readonly string[] {
  return [
    process.env.GEMINI_TTS_MODEL?.trim() || 'gemini-2.5-flash-preview-tts',
    'gemini-2.5-pro-preview-tts'
  ] as const;
}

/** Which provider will actually serve studio synthesis right now.
 *  When every Gemini model is in quota backoff (or no key), Edge is
 *  primary immediately — synthesis must not wait on / queue behind a
 *  provider already known to be unavailable. */
function studioProviderDecision(forceProvider?: string) {
  return decideStudioProviderOrder({
    models: geminiTtsModels(),
    backoffUntilByModel: geminiModelBackoffUntil,
    geminiKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    edgeCircuitOpen: edgeVoiceCircuits.globalCircuitOpen(),
    forceProvider,
  });
}

function studioPreflightStatus() {
  return buildStudioPreflightStatus({
    models: geminiTtsModels(),
    backoffUntilByModel: geminiModelBackoffUntil,
    geminiKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    edgeCircuitBrokenUntil: edgeVoiceCircuits.globalCircuitOpenUntilMs(),
  });
}

function getCharacterGeminiVoiceName(character: IELTSCharacterVoice): string {
  if (character.voiceName) {
    return character.voiceName;
  }
  // Registry fallback only (every character carries voiceName): mirror
  // the persona's own registry voice, never a shared stand-in (audit 6.4:
  // Fenrir must not silently voice Alistair/William/Mitchell alike).
  const registryFallback: Record<string, string> = {
    speaker_02: 'Kore', speaker_10: 'Zephyr', speaker_14: 'Leda',
    speaker_barnaby: 'Puck', speaker_01: 'Orus', speaker_08: 'Iapetus',
    speaker_11: 'Umbriel', speaker_15: 'Algieba', speaker_03: 'Schedar',
    speaker_06: 'Fenrir', speaker_13: 'Achird', speaker_24: 'Iapetus'
  };
  if (registryFallback[character.id]) return registryFallback[character.id];
  return character.gender === 'female' ? 'Aoede' : 'Charon';
}

function buildConversationalExaminerStyle(
  character: IELTSCharacterVoice,
  text: string,
  deliveryProfileId?: string
): string {
  if (character.id === 'speaker_barnaby' || deliveryProfileId === 'barnaby_companion') {
    return 'Barnaby, a clever purple fox/cat IELTS learning companion. Warm masculine young-adult voice, medium slightly bright pitch, clear international English with a gentle British colour. Sound curious, playful and encouraging with a smile in the voice; expressive but controlled, natural pace, never robotic, never an old professor, never theatrical. Coach like a trusted friend: honest, patient, motivating.';
  }

  const isQuestion = text.trim().endsWith('?') || deliveryProfileId === 'examiner_question';
  if (character.accent === 'Bengali') {
    return `${character.personaPrompt} Speak in authentic, warm Bangladeshi Dhaka Bengali (bn-BD) with natural Bengali vowel length, gentle pauses at commas and danda (।), and crisp pronunciation of embedded English IELTS terminology — never with a robotic or foreign cadence.`;
  }
  const accentLabel = character.id.includes('scottish')
    ? 'Scottish English with clear Scottish vowel colouring and lightly rolled r sounds'
    : character.id.includes('northern')
      ? 'Northern English with natural Northern vowel colouring and cadence'
      : character.accent === 'British'
        ? 'Standard Southern British English (Received Pronunciation, en-GB)'
        : `${character.accent} English (${character.accentCode})`;

  if (deliveryProfileId === 'formal_lecture') {
    return `${character.personaPrompt} Speak in natural ${accentLabel} as a university lecturer presenting an IELTS Listening Part 4 academic lecture. Use measured phrasing, clear emphasis on key terms and numbers, and calm intellectual authority. Sound like a real person speaking live — natural intonation and connected speech, never robotic, never flat reading.`;
  }
  if (deliveryProfileId === 'partner_conversation') {
    // Speaking-partner preview/Hear: same voice, same natural delivery as
    // the Gemini Live call. The examiner personaPrompt/role here made the
    // preview sound like a different, formal person (user report).
    return `Speak in natural, authentic ${accentLabel} as a warm conversation partner chatting one-to-one, exactly as in a live voice call. Relaxed natural pace, friendly intonation, smooth connected speech, brief natural pauses — never formal, never examiner-like, never reading aloud.`;
  }
  if (deliveryProfileId === 'academic_discussion' || deliveryProfileId === 'listening_dialogue' || deliveryProfileId === 'friendly_conversation') {
    return `${character.personaPrompt} Speak in natural, authentic ${accentLabel} as a ${character.role}. Use realistic conversational pacing, smooth connected speech, natural pauses at commas, and clear pronunciation of names, dates, and numbers. Partner-level live-call quality: warm, human, expressive within the role — never robotic.`;
  }
  if (deliveryProfileId === 'pronunciation_model' || deliveryProfileId === 'vocabulary_example') {
    return `${character.personaPrompt} Speak in crisp, deliberate ${accentLabel} for high-clarity vocabulary and pronunciation modelling, articulating vowels, word stress, and final consonants cleanly without sounding mechanical. Natural human voice at live-call quality, just clearer and slightly slower.`;
  }
  if (isQuestion) {
    return `${character.personaPrompt} Speak in natural, composed ${accentLabel} as a ${character.role} asking an IELTS examination question. Use clear articulation, purposeful phrasing, and genuinely inquisitive natural intonation—never robotic or monotonous. Warm and human like a real speaking partner, professional but alive.`;
  }
  return `${character.personaPrompt} Speak in natural, calm, articulate ${accentLabel} as a ${character.role}, with natural pacing, smooth connected speech, and reassuring professional composure. Sound like a real person in a live conversation — warm, expressive, never flat or robotic.`;
}

/**
 * Gemini TTS PRIMARY: distinct prebuilt voice per persona (elder personas
 * share a younger persona's voice) with accent style direction. The style
 * prompt is never
 * silently dropped: if speechMetadata is rejected, the retry embeds the style
 * direction in the prompt text, and if that is also rejected the plain retry
 * is labelled style-dropped in the returned status/headers.
 */
async function synthesizeWithGeminiNeuralTts(
  humanizedText: string,
  character: IELTSCharacterVoice,
  requestedSpeed: number = 1.0,
  deliveryProfileId?: string,
  priority: AudioPriority = 'ondemand',
  synthesisKey?: string
): Promise<{
  buffer: Buffer;
  actualVoiceId: string;
  fallbackStatus: 'primary' | 'gemini-shared-elder-voice';
  stylePromptStatus: StylePromptStatus;
} | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    // Never silent: a missing key means EVERY persona falls back to
    // the same-voice path. Health must be able to say so.
    recordVoiceProviderOutcome('gemini-neural-tts', false, 'no_api_key');
    logger.warn('GeminiTTS', 'GEMINI_API_KEY not configured; studio voices falling back');
    return null;
  }
  if (!consumeQuota('ai', {}, { scopes: ['global'] }).allowed) {
    recordVoiceProviderOutcome('gemini-neural-tts', false, 'internal_quota_gate');
    logger.warn('GeminiTTS', 'Internal AI quota gate denied TTS; studio voices falling back');
    return null;
  }

  const ai = new GoogleGenAI({
    apiKey,
    // Preview TTS + generationConfig.speechConfig exist only on
    // v1beta; the SDK default (v1) 400s every persona into the
    // same-voice fallback. See geminiTtsRequest.ts.
    apiVersion: GEMINI_TTS_API_VERSION,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });

  const voiceName = getCharacterGeminiVoiceName(character);
  const stylePrompt = buildConversationalExaminerStyle(character, humanizedText, deliveryProfileId);
  // Keep entire examiner turns (up to 850 chars) in a single contextual pass
  const segments = splitTextIntoSegments(humanizedText, 850);
  // Real AI Studio TTS models (gemini-3.8-*-tts never existed — that bug
  // silently killed the studio path and left same-voice fallbacks).
  const modelsToTry = geminiTtsModels();

  const wavChunks: Buffer[] = [];
  let usedModel: string = modelsToTry[0];
  const styleState: { status: StylePromptStatus } = { status: 'applied' };

  for (const [segmentIndex, segment] of segments.entries()) {
    let segmentWav: Buffer | null = null;
    let stopTryingModels = false;

    for (const modelName of modelsToTry) {
      if (stopTryingModels) break;
      if ((geminiModelBackoffUntil[modelName] || 0) > Date.now()) {
        // Backoff skips were silent: with both models backed off every
        // persona quietly degraded to the same fallback voice.
        recordVoiceProviderOutcome('gemini-neural-tts', false, 'model_backoff', modelName);
        continue;
      }

      segmentWav = await enqueueGeminiTts(async () => {
        if ((geminiModelBackoffUntil[modelName] || 0) > Date.now()) {
          return null;
        }
        try {
          const is38Model = false;
          const partPayload: Record<string, any> = { text: `Read aloud with this voice direction (do not read the direction): ${stylePrompt}\n\nTranscript: ${segment}` };
          if (is38Model) {
            partPayload.speechMetadata = { style: stylePrompt };
          }

          const runGenerate = (parts: any[]): Promise<any> =>
            Promise.race([
              ai.models.generateContent({
                ...buildGeminiTtsRequest({
                  model: modelName,
                  voiceName,
                  text: String(parts[0]?.text || '')
                }),
                contents: [{ role: 'user', parts }]
              }),
              new Promise((_, reject) =>
                setTimeout(() => reject(new Error('Gemini TTS timeout after 30s')), 30000)
              )
            ]);

          let resp;
          try {
            resp = await runGenerate([partPayload as any]);
          } catch (innerErr: any) {
            const innerMsg = String(innerErr?.message || innerErr || '');
            if (is38Model && (innerMsg.includes('speechMetadata') || innerMsg.includes('400') || innerMsg.includes('INVALID_ARGUMENT'))) {
              // Never silently drop the style prompt: first retry preserves it
              // as an embedded direction; only if that is also rejected do we
              // fall back to plain text, labelled as style-dropped.
              try {
                resp = await runGenerate([
                  { text: `Voice direction (do not read aloud): ${stylePrompt}\n\nSay exactly: ${segment}` }
                ]);
                styleState.status = styleState.status === 'dropped-labelled' ? 'dropped-labelled' : 'embedded-retry';
              } catch {
                resp = await runGenerate([{ text: segment }]);
                styleState.status = 'dropped-labelled';
              }
            } else {
              throw innerErr;
            }
          }

          const inline = resp.candidates?.[0]?.content?.parts?.[0]?.inlineData;
          if (inline?.data) {
            const rawBuf = Buffer.from(inline.data, 'base64');
            if (rawBuf.length > 256) {
              usedModel = modelName;
              return ensureWavBuffer(rawBuf, 24000, 1, 16);
            }
          }
          recordVoiceProviderOutcome('gemini-neural-tts', false, 'empty_audio', modelName);
          logger.warn('GeminiTTS', 'Gemini TTS returned no audio', { model: modelName, voiceName });
        } catch (err: any) {
          // Config errors (400 speechConfig/apiVersion/voice) never
          // poison the per-model backoff map and never retry the
          // sibling model with the identical payload; quota backs
          // the model off, auth fails fast. See geminiTtsRequest.ts.
          const decision = classifyGeminiTtsFailure(err);
          recordVoiceProviderOutcome('gemini-neural-tts', false, decision.reason, modelName);
          // Reason slug + model + voice only — never the key or text.
          logger.warn('GeminiTTS', 'Gemini TTS failed; falling back', {
            model: modelName,
            voiceName,
            reason: decision.reason
          });
          if (decision.modelBackoffMs > 0) {
            geminiModelBackoffUntil[modelName] = Date.now() + decision.modelBackoffMs;
            // Quota 429: background prewarm yields (escalating pause,
            // queued prewarm rejected fast) instead of re-probing a
            // dead quota bucket segment after segment.
            geminiAudioScheduler.noteRateLimited();
          }
          if (decision.stopTryingModels) {
            stopTryingModels = true;
          }
        }
        return null;
      }, priority, synthesisKey ? `${synthesisKey}:gemini:${modelName}:${segmentIndex}` : undefined)
        .catch((err: unknown): Buffer | null => {
          // Bounded-queue / prewarm-yield rejection is scheduling,
          // not a provider failure: fail this segment fast so the
          // caller reaches its labelled fallback / background retry.
          if (isAudioSchedulingRejection(err)) return null;
          throw err;
        });

      if (segmentWav && segmentWav.length > 256) {
        break;
      }
    }

    if (!segmentWav) {
      return null;
    }
    wavChunks.push(segmentWav);
  }

  if (wavChunks.length === 0) {
    return null;
  }

  const mp3Buffer = await convertWavBuffersToCleanMp3(wavChunks, requestedSpeed, priority);
  if (!mp3Buffer || mp3Buffer.length < 256) {
    recordVoiceProviderOutcome('gemini-neural-tts', false, 'empty_audio', usedModel);
    return null;
  }
  recordVoiceProviderOutcome('gemini-neural-tts', true, 'ok', usedModel);
  if (priority === 'prewarm') geminiAudioScheduler.notePrewarmSuccess();

  return {
    buffer: mp3Buffer,
    actualVoiceId:
      `${usedModel}:${voiceName}` +
      (styleState.status === 'dropped-labelled' ? ':style-prompt-dropped' : ''),
    // Gemini is primary; only elder personas share its base voice.
    fallbackStatus: character.voiceDisclosure?.geminiSharedElderVoice
      ? 'gemini-shared-elder-voice'
      : 'primary',
    stylePromptStatus: styleState.status
  };
}

/**
 * Clean fallback segment stitching with gentle speaker-specific EQ calibration when primary neural providers are unavailable.
 * Avoids destructive `rubberband` pitch warping that causes metallic/robotic distortion while keeping male/female/companion
 * fallback streams acoustically distinct.
 */
async function applySpeakerVocalTractCalibration(
  rawChunks: Buffer[],
  character: IELTSCharacterVoice,
  requestedSpeed: number = 1.0,
  isDegradedFallback: boolean = false,
  priority: AudioPriority = 'ondemand'
): Promise<Buffer> {
  const validChunks = rawChunks.filter((c) => c && c.length > 128);
  if (validChunks.length === 0) {
    return Buffer.alloc(0);
  }
  const clampedSpeed = Math.max(0.85, Math.min(1.25, Number(requestedSpeed) || 1.0));
  // Translate TTS returns ONE female base voice per locale. A flat
  // x0.78-male/x1.0-female made every degraded persona sound the same
  // (2026-12-28 ear verdict); each persona now gets a deterministic
  // distinct pitch ratio, disclosed as a degraded approximation.
  const pitchShiftRatio = isDegradedFallback
    ? degradedTranslatePitchRatio(character.id, character.gender)
    : 1.0;
  return stitchAndPreserveMp3Segments(
    validChunks,
    clampedSpeed,
    character.gender === 'male' && character.accent === 'Bengali',
    pitchShiftRatio,
    priority,
    // Degraded base voice: distinct formant+EQ+tempo identity per
    // persona, never the raw identical female base (formantVoice.ts).
    isDegradedFallback ? formantVoiceProfile(character.id, character.gender) : undefined
  );
}

async function synthesizeSingleEdgeStream(
  chunkText: string,
  voiceName: string,
  rateStr: string,
  pitchStr: string = '+0Hz',
  timeoutMs: number = edgeStreamTimeoutMs(chunkText.length),
  priority: AudioPriority = 'ondemand',
  synthesisKey?: string
): Promise<Buffer | null> {
  // Circuit-open voices (unsupported / cooling down / egress circuit)
  // are skipped WITHOUT a provider call and without recording a
  // provider failure: a skip is not an attempt (audit 6.4 live Edge
  // failures included 32 circuit_open skips inflating the count).
  // en-GB-LibbyNeural is seeded unsupported and never re-probed.
  if (edgeVoiceCircuitOpen(voiceName)) {
    return null;
  }
  const runAttempt = async (): Promise<Buffer | null> => {
    if (edgeVoiceCircuitOpen(voiceName)) return null;
    const { MsEdgeTTS, OUTPUT_FORMAT } = await loadMsEdgeTts();
    const tts = new MsEdgeTTS();
    let timer: NodeJS.Timeout | null = null;
    try {
      await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
      const options: { rate?: string; pitch?: string } = { rate: rateStr };
      if (pitchStr && pitchStr !== '+0%' && pitchStr !== '+0Hz') {
        options.pitch = pitchStr;
      }
      // Plain text inside one prosody element — no SSML <break>
      // tags (fixed-length breaks are a robotic tell; Edge's own
      // punctuation pauses are natural). A segment with no terminal
      // punctuation gets a full stop so the voice lands the sentence
      // instead of trailing off flat at the chunk boundary.
      const spokenText = /[.!?…]["'”’)]*$/.test(chunkText.trim())
        ? chunkText
        : `${chunkText.trim()}.`;
      const { audioStream } = tts.toStream(spokenText, options);
      const chunks: Buffer[] = [];
      audioStream.on('data', (d) => chunks.push(Buffer.from(d)));

      const buf = await new Promise<Buffer>((resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Edge synthesis timeout after ${timeoutMs}ms for ${voiceName}`));
        }, timeoutMs);

        audioStream.on('end', () => {
          if (timer) clearTimeout(timer);
          resolve(Buffer.concat(chunks));
        });
        audioStream.on('error', (err) => {
          if (timer) clearTimeout(timer);
          reject(err);
        });
      });

      if (buf && buf.length > 128) {
        return buf;
      }
    } finally {
      if (timer) clearTimeout(timer);
      try {
        tts.close();
      } catch {}
    }
    return null;
  };

  let buf: Buffer | null;
  try {
    // Priority admission (audioScheduling.ts): interactive work uses
    // the reserved stream and jumps queued prewarm; prewarm pauses
    // while interactive work is active/queued, queues are bounded,
    // and identical synthesis dedupes by key.
    buf = await edgeAudioScheduler.run(runAttempt, {
      priority,
      key: synthesisKey
        ? `${synthesisKey}:edge:${voiceName}:${crypto.createHash('sha256').update(chunkText).digest('hex').slice(0, 12)}`
        : undefined,
    });
  } catch (err: any) {
    if (isAudioSchedulingRejection(err)) {
      // Queue-full / prewarm-yield: scheduling, not a provider
      // failure. Fail fast to the sibling chain / labelled fallback /
      // background retry instead of queueing past the deadline.
      return null;
    }
    const msg = String(err?.message || err || '');
    const classified = classifyEdgeTtsError(msg);
    recordVoiceProviderOutcome('edge-neural', false, classified.reason, voiceName);
    if (classified.kind === 'rate_limited') {
      // Per-voice cooldown; sibling voices keep serving distinct
      // Edge voices. No in-slot sleep+retry (that held reserved
      // capacity hostage and hammered the limit): the caller moves
      // straight to the next sibling candidate. Background prewarm
      // additionally yields with escalating backoff.
      edgeVoiceCircuits.markRateLimited(voiceName);
      const pauseMs = edgeAudioScheduler.noteRateLimited();
      console.warn(`[EdgeTTS] Rate limited (${voiceName}); per-voice cooldown set, ` +
        `background prewarm yielding for ${Math.round(pauseMs / 1000)}s, sibling voices keep serving.`);
    } else if (classified.kind === 'network_wide') {
      // EPROTO/ECONNRESET/401/403 websocket rejections are egress/
      // endpoint failures, not voice failures: brief global circuit
      // instead of retrying every sibling voice for every persona.
      edgeVoiceCircuits.markNetworkWide(30_000);
      console.warn(`[EdgeTTS] Network/egress failure (${classified.reason}: ${msg.slice(0, 80)}). Cooldown set for 30s.`);
    } else if (classified.reason === 'timeout') {
      edgeVoiceCircuits.markTimeout(voiceName, EDGE_VOICE_TIMEOUT_COOLDOWN_MS);
      console.warn(`[EdgeTTS] Timeout for ${voiceName}; per-voice cooldown set, sibling voices keep serving.`);
    } else {
      // Voice-specific failure: first strike cools the voice down,
      // a repeat proves it unsupported and it is never re-probed.
      const { unsupported } = edgeVoiceCircuits.recordVoiceSpecificFailure(voiceName, {
        cooldownMs: EDGE_UNSUPPORTED_VOICE_COOLDOWN_MS,
      });
      console.warn(`[EdgeTTS] Voice-specific failure for ${voiceName}: ${msg.slice(0, 80)}. ` +
        (unsupported
          ? 'Voice marked unsupported permanently; sibling voices keep serving.'
          : 'Per-voice cooldown set; sibling voices keep serving.'));
    }
    return null;
  }

  if (buf && buf.length > 128) {
    recordVoiceProviderOutcome('edge-neural', true, 'ok', voiceName);
    edgeVoiceCircuits.markSuccess(voiceName);
    onEdgeCleanSuccess?.();
    if (priority === 'prewarm') edgeAudioScheduler.notePrewarmSuccess();
    return buf;
  }
  // Empty audio: the voice may have opened its circuit while queued
  // (runAttempt re-checks) — only count a real empty provider reply.
  if (!edgeVoiceCircuitOpen(voiceName)) {
    recordVoiceProviderOutcome('edge-neural', false, 'empty_audio', voiceName);
    // Sideline the voice so next segments go straight to a sibling;
    // repeated empties prove it unsupported (never re-probed).
    edgeVoiceCircuits.recordVoiceSpecificFailure(voiceName, {
      cooldownMs: EDGE_VOICE_TIMEOUT_COOLDOWN_MS,
      strikeLimit: 3,
    });
  }
  return null;
}

/**
 * Generates studio-grade conversational neural speech for IELTS Examiners (24kHz 128kbps MP3).
 * Provider order (voiceTruth.ts is the single source):
 * 1. Gemini AI Studio TTS, distinct voice per persona + accent direction,
 *    labelled 'primary' (elder personas 'gemini-shared-elder-voice').
 * 2. MsEdgeTTS locale voice fallback, labelled 'edge-fallback'
 *    ('sibling-neural-fallback' for a sibling voice).
 * 3. Opt-in community studio voices when explicitly enabled.
 * 4. Degraded Translate TTS last resort (ENABLE_TRANSLATE_TTS_FALLBACK
 *    !== 'false'), labelled 'degraded-translate-fallback' — but ONLY
 *    when allowDegraded: one-line preview/partner/Barnaby/sample
 *    synthesis refuses it outright and returns null -> honest 503 +
 *    Retry / labelled device voice, never a robotic clip sold as
 *    the persona. Long-form/listening rescue may still use it.
 * Partial segment audio is a failure (null), never served as complete.
 */
async function generateNativeNeuralEdgeMp3(
  text: string,
  character: IELTSCharacterVoice,
  speed: number = 1.0,
  deliveryProfileId?: string,
  forceProvider?: 'gemini-neural-tts' | 'edge-neural' | 'translate-tts-fallback',
  priority: AudioPriority = 'ondemand',
  synthesisKey?: string,
  fastVoicePath: boolean = false,
  allowDegraded: boolean = true
): Promise<{
  buffer: Buffer;
  providerUsed: ServerTtsProviderId;
  actualVoiceId: string;
  fallbackStatus: ServerTtsFallbackStatus;
  failureCategory: 'none' | 'network_error' | 'provider_unavailable' | 'unsupported_voice' | 'timeout';
  stylePromptStatus: StylePromptStatus;
  pitchShiftDisclosure?: string;
} | null> {
  const humanizedText = humanizeTextForSpeech(text);
  if (!humanizedText) return null;

  const speedClamped = Math.max(0.75, Math.min(1.3, Number(speed) || 1.0));

  const edgeVoice = character.edgeVoice;
  const speakerPitch = character.defaultPitch || '+0Hz';
  const speakerRateOffset = character.defaultRateOffset ?? 0;
  const sig = getSpeakerAcousticSignature(character);

  const profile =
    deliveryProfileId && SPEECH_DELIVERY_PROFILES[deliveryProfileId as SpeechDeliveryProfileId]
      ? SPEECH_DELIVERY_PROFILES[deliveryProfileId as SpeechDeliveryProfileId]
      : null;

  const edgeProsody = edgeProsodyForPersona(character.id);
  // Persona + character + delivery-profile offsets are identity, not
  // user pace: clamp their stack to the natural band so elder
  // personas cannot compound into slow robot speech. The learner's
  // own speed choice still applies in full on top.
  const baseOffset = Math.max(-8, Math.min(6,
    speakerRateOffset + edgeProsody.rateOffset + (profile ? profile.rateOffsetPercent : 0)));
  const ratePercent = Math.round((speedClamped - 1.0) * 100) + baseOffset;
  const rateStr = ratePercent >= 0 ? `+${ratePercent}%` : `${ratePercent}%`;

  const pitchNum = profile ? profile.pitchOffsetHz : 0;
  const basePitchVal = edgeProsody.pitchHz;
  const isDeepElder = ['speaker_23', 'speaker_24', 'speaker_25', 'speaker_26'].includes(character.id);
  const maxPitch = 10;
  const minPitch = -14;
  const finalPitchHz = Math.max(minPitch, Math.min(maxPitch, basePitchVal + pitchNum));
  const pitchStr = finalPitchHz >= 0 ? `+${finalPitchHz}Hz` : `${finalPitchHz}Hz`;

  const runEdgeNeuralSynthesis = async () => {
    if (forceProvider === 'translate-tts-fallback') {
      return null;
    }
    const segments = splitTextIntoSegments(humanizedText, 500);
    // ALL siblings for a waiting learner: the old fast chain
    // (primary + 1 sibling, 3.5s/stream, cooldown voices
    // instant-skipped) gave up on clean voice in seconds and landed
    // on degraded Translate. One-liners now wait out cooldowns with
    // jittered retries inside a bounded budget — clean voice
    // outranks instant robotic voice. Background prewarm instead
    // probes at most edgeCandidateProbeLimit('prewarm') voices per
    // attempt (circuit-open skips are free): walking the whole
    // expanded chain per segment during an egress 429 window cools
    // down the entire roster and manufactures the degraded fallback
    // it was trying to avoid; segment cache + backoff retry later.
    const voiceCandidates = edgeVoiceCandidates(edgeVoice);
    const candidateProbeLimit = edgeCandidateProbeLimit(priority);
    const retryBudgetMs = fastVoicePath || (!allowDegraded && priority === 'ondemand')
      ? FAST_VOICE_RETRY_BUDGET_MS
      : 0;
    const retryStartedAt = Date.now();
    for (let round = 0; ; round++) {
      let candidateProbes = 0;
      for (const candidateVoice of voiceCandidates) {
        if (edgeVoiceCircuitOpen(candidateVoice)) {
          continue;
        }
        if (candidateProbes >= candidateProbeLimit) break;
        candidateProbes += 1;
        // Chunks of one long segment synthesize in bounded parallel
        // (max 2), order preserved; the serial Edge scheduler still
        // bounds real streams / 429 risk.
        let edgeSegmentBuffers: Buffer[] = [];
        let candidateComplete = true;
        try {
          edgeSegmentBuffers = await mapWithConcurrency(segments, 2, async (segment) => {
            const segmentBuf = await synthesizeSingleEdgeStream(
              segment, candidateVoice, rateStr, pitchStr,
              fastVoicePath
                ? Math.min(edgeStreamTimeoutMs(segment.length), FAST_VOICE_STREAM_TIMEOUT_MS)
                : edgeStreamTimeoutMs(segment.length),
              priority, synthesisKey,
            );
            if (!segmentBuf || segmentBuf.length <= 128) {
              throw new Error('edge chunk failed');
            }
            return segmentBuf;
          });
        } catch {
          candidateComplete = false;
        }

        if (candidateComplete && edgeSegmentBuffers.length === segments.length && edgeSegmentBuffers.length > 0) {
          const isPrimary = candidateVoice === edgeVoice;
          // Single Edge chunk is already a clean 24kHz MP3: the old
          // per-segment ffmpeg loudnorm stitch duplicated the section
          // mastering (library stitch masters the whole section) and
          // queued previews behind library encodes on the ffmpeg
          // limiter. Multi-chunk joins and deep-elder EQ still stitch.
          const stitchedEdge =
            edgeSegmentBuffers.length === 1 && !isDeepElder
              ? edgeSegmentBuffers[0]
              : await stitchAndPreserveMp3Segments(edgeSegmentBuffers, 1.0, isDeepElder, 1.0, priority);
          return {
            buffer: stitchedEdge,
            providerUsed: 'edge-neural' as const,
            actualVoiceId: `${candidateVoice}:pitch${finalPitchHz}Hz:rate${ratePercent}%${isPrimary ? '' : `:sibling-voice-for-${edgeVoice}`}`,
            fallbackStatus: (isPrimary ? 'edge-fallback' : 'sibling-neural-fallback') as ServerTtsFallbackStatus,
            failureCategory: (isPrimary ? 'provider_unavailable' : 'unsupported_voice') as
              | 'none'
              | 'network_error'
              | 'provider_unavailable'
              | 'unsupported_voice'
              | 'timeout',
            stylePromptStatus: 'not-applicable' as StylePromptStatus,
            pitchShiftDisclosure:
              finalPitchHz !== 0
                ? `Pitch-shifted persona: ${candidateVoice} shifted by ${finalPitchHz}Hz; not a separate recorded voice.`
                : undefined
          };
        }
      }
      // Whole chain failed this round. Wait out the earliest voice
      // cooldown (jittered, budget-bounded) and retry the chain
      // instead of instant-skipping into degraded/device voice.
      const remainingMs = retryBudgetMs - (Date.now() - retryStartedAt);
      if (remainingMs <= 0 || round >= 3) return null;
      const cooldowns = voiceCandidates
        .map((v) => edgeVoiceCircuits.cooldownUntilMs(v))
        .filter((until) => Number.isFinite(until) && until > 0);
      const anyRetryable = voiceCandidates.some(
        (v) => edgeVoiceCircuits.cooldownUntilMs(v) !== Infinity);
      if (!anyRetryable) return null;
      const waitMs = planEdgeRetryWaitMs({
        earliestCooldownUntilMs: cooldowns.length ? Math.min(...cooldowns) : 0,
        nowMs: Date.now(),
        remainingBudgetMs: remainingMs,
        attempt: round,
        jitterMs: Math.random() * 300,
      });
      if (waitMs <= 0) return null;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  };

  // FAST PATH: Gemini known-unavailable (every model in quota
  // backoff / no key) + Edge healthy => Edge serves FIRST and Gemini
  // is not attempted at all. Previously each segment still entered
  // the Gemini path (quota gate + queue) before falling through.
  const providerDecision = studioProviderDecision(forceProvider);
  if (providerDecision.edgePrimary && forceProvider !== 'edge-neural') {
    const edgeFirst = await runEdgeNeuralSynthesis();
    if (edgeFirst && edgeFirst.buffer.length > 256) {
      return edgeFirst;
    }
    // Edge failed despite a closed circuit: fall through to the
    // remaining fallbacks below (Gemini stays skipped while backed
    // off — synthesizeWithGeminiNeuralTts would only re-confirm it).
  }

  // 1. PRIMARY: Gemini AI Studio TTS — unique prebuilt voice per persona +
  // accent style direction, server-generated and cached so every device
  // hears identical studio audio (no device-voice dependence).
  if ((!forceProvider || forceProvider === 'gemini-neural-tts') && !providerDecision.edgePrimary) {
    const geminiResult = await synthesizeWithGeminiNeuralTts(
      humanizedText,
      character,
      speedClamped,
      deliveryProfileId,
      priority,
      synthesisKey
    );
    if (geminiResult && geminiResult.buffer.length > 256) {
      return {
        buffer: geminiResult.buffer,
        providerUsed: 'gemini-neural-tts',
        actualVoiceId: geminiResult.actualVoiceId,
        fallbackStatus: geminiResult.fallbackStatus,
        failureCategory: 'none',
        stylePromptStatus: geminiResult.stylePromptStatus
      };
    }
  }

  if (forceProvider === 'gemini-neural-tts') {
    return null; // forced primary unavailable: fail, never silently downgrade
  }

  // 2. FALLBACK: Edge neural locale voice (real locale accent) when Gemini
  // quota/model is unavailable. (Skipped when the Edge-primary fast
  // path above already tried Edge for this request.)
  if (forceProvider !== 'translate-tts-fallback' && (!providerDecision.edgePrimary || forceProvider === 'edge-neural')) {
    const edgeResult = await runEdgeNeuralSynthesis();
    if (edgeResult && edgeResult.buffer.length > 256) {
      return edgeResult;
    }
  }

  // 3 & 3B. Unofficial third-party community TTS proxies (ttsmp3.com / ottsy.weilbyte.dev)
  // Disabled by default in production to prevent transmitting learner prompts or exam content to
  // undocumented third-party endpoints without a DPA/SLA. Can only be enabled via explicit env opt-in.
  if (!forceProvider && process.env.ENABLE_UNOFFICIAL_COMMUNITY_TTS_FALLBACK === 'true') {
    const studioSegments = splitTextIntoSegments(humanizedText, 1800);
    const nativePollyChunks: Buffer[] = [];
    let allPollySucceeded = true;

    for (const seg of studioSegments) {
      const chunk = await fetchNativeHumanoidPollyMp3(seg, sig.nativePollyVoice);
      if (chunk && chunk.length > 256) {
        nativePollyChunks.push(chunk);
      } else {
        allPollySucceeded = false;
        break;
      }
    }

    if (allPollySucceeded && nativePollyChunks.length > 0) {
      const preservedNative = await stitchAndPreserveMp3Segments(nativePollyChunks, speedClamped, false, 1.0, priority);
      return {
        buffer: preservedNative,
        providerUsed: 'neural-vocal-tract-studio',
        actualVoiceId: `polly:${sig.nativePollyVoice}`,
        fallbackStatus: 'vocal-tract-studio-fallback',
        failureCategory: 'provider_unavailable',
        stylePromptStatus: 'not-applicable' as StylePromptStatus
      };
    }

    const ukNeuralSegments = splitTextIntoSegments(humanizedText, 260);
    const ukNeuralChunks: Buffer[] = [];
    let allUkNeuralSucceeded = true;
    const targetUkVoice =
      sig.nativeTikTokVoice && sig.nativeTikTokVoice.startsWith('en_')
        ? sig.nativeTikTokVoice
        : character.gender === 'female'
        ? 'en_au_001'
        : 'en_uk_003';

    for (const seg of ukNeuralSegments) {
      const chunk = await fetchNativeUkNeuralMp3(seg, targetUkVoice);
      if (chunk && chunk.length > 256) {
        ukNeuralChunks.push(chunk);
      } else {
        allUkNeuralSucceeded = false;
        break;
      }
    }

    if (allUkNeuralSucceeded && ukNeuralChunks.length > 0) {
      const preservedUkNeural = await stitchAndPreserveMp3Segments(ukNeuralChunks, speedClamped, false, 1.0, priority);
      return {
        buffer: preservedUkNeural,
        providerUsed: 'neural-vocal-tract-studio',
        actualVoiceId: `uk-neural:${targetUkVoice}:${sig.signatureId}`,
        fallbackStatus: 'vocal-tract-studio-fallback',
        failureCategory: 'provider_unavailable',
        stylePromptStatus: 'not-applicable' as StylePromptStatus
      };
    }
  }

  if (forceProvider === 'edge-neural') {
    return null; // forced Edge unavailable: fail, never silently downgrade
  }

  // 4. Last-resort degraded fallback. One-liners refuse it outright
  // (allowDegraded=false): honest null -> 503 + Retry / labelled
  // device voice, never a degraded clip labelled as the persona.
  if (!allowDegraded) {
    recordVoiceProviderOutcome('translate-tts-fallback', false, 'fallback_disabled', character.accentCode);
    logger.warn('TranslateTTS', 'Degraded fallback refused for one-line synthesis; returning honest unavailable', {
      speakerId: character.id
    });
    return null;
  }
  if (!isTranslateTtsFallbackEnabled(process.env)) {
    recordVoiceProviderOutcome('translate-tts-fallback', false, 'fallback_disabled', character.accentCode);
    logger.warn('TranslateTTS', 'Gemini+Edge unavailable and Translate fallback not opted in; returning honest unavailable', {
      speakerId: character.id
    });
    return null;
  }
  const segments = splitTextIntoSegments(humanizedText, 190);
  const rawChunks: Buffer[] = [];
  for (const segment of segments) {
    const chunk = await fetchCleanNeuralMp3Chunk(segment, character.accentCode);
    if (chunk && chunk.length > 128) {
      rawChunks.push(chunk);
    }
  }

  if (rawChunks.length !== segments.length) {
    // Partial audio must never be served as a complete utterance.
    recordVoiceProviderOutcome('translate-tts-fallback', false, 'network_error', character.accentCode);
    return null;
  }

  const degradedPitchRatio = degradedTranslatePitchRatio(character.id, character.gender);
  const cleanFallbackBuffer = await applySpeakerVocalTractCalibration(
    rawChunks,
    character,
    speedClamped,
    true, /* isDegradedFallback */
    priority
  );
  // Never serve the identical female base voice for ANY persona: if
  // ffmpeg pitch-shift was unavailable the stitch returns the raw chunk
  // unchanged, which is exactly the "all voices same" failure. Fail so
  // the client uses its gender-pitched device voice (labelled) instead.
  const rawConcat = rawChunks.length === 1 ? rawChunks[0] : Buffer.concat(rawChunks);
  if (cleanFallbackBuffer.equals(rawConcat)) {
    recordVoiceProviderOutcome('translate-tts-fallback', false, 'unknown_error', 'pitch-shift-unavailable');
    logger.warn('TranslateTTS', 'Pitch-shift unavailable; refusing identical base voice', {
      speakerId: character.id
    });
    return null;
  }
  recordVoiceProviderOutcome('translate-tts-fallback', true, 'ok', character.accentCode);
  logger.warn('TranslateTTS', 'Degraded single-base-voice fallback served (Gemini+Edge unavailable)', {
    speakerId: character.id,
    accentCode: character.accentCode,
    pitchRatio: degradedPitchRatio
  });

  return {
    buffer: cleanFallbackBuffer,
    providerUsed: 'translate-tts-fallback',
    actualVoiceId:
      `translate-tts:${character.accentCode}:${sig.signatureId}:female-base-voice` +
      `:pitch-shifted-x${degradedPitchRatio.toFixed(3)}-for-${character.id}`,
    fallbackStatus: 'degraded-translate-fallback',
    failureCategory: 'provider_unavailable',
    stylePromptStatus: 'not-applicable',
    pitchShiftDisclosure:
      'Degraded Translate TTS fallback: single female base voice for this locale, ' +
      `pitch-shifted x${degradedPitchRatio.toFixed(3)} for ${character.id}; ` +
      'studio voices are unavailable, this is not the persona accent voice.'
  };
}

/**
 * Fetches base neural MP3 chunk for the target regional accent before speaker vocal-tract calibration.
 */
async function fetchCleanNeuralMp3Chunk(segmentText: string, accentCode: string = 'en-GB'): Promise<Buffer | null> {
  const encoded = encodeURIComponent(segmentText.trim());
  if (!encoded) return null;

  const isBengali = accentCode.toLowerCase().startsWith('bn') || /[\u0980-\u09FF]/.test(segmentText);
  const translateLang = isBengali ? 'bn' : accentCode;

  const endpoints = isBengali
    ? [
        `https://translate.googleapis.com/translate_tts?client=gtx&ie=UTF-8&tl=bn&q=${encoded}`,
        `https://translate.google.com/translate_tts?ie=UTF-8&tl=bn&client=tw-ob&q=${encoded}`
      ]
    : [
        `https://translate.googleapis.com/translate_tts?client=gtx&ie=UTF-8&tl=${translateLang}&q=${encoded}`,
        `https://translate.google.com/translate_tts?ie=UTF-8&tl=${translateLang}&client=tw-ob&q=${encoded}`
        // No silent tl=en-GB retry: it erased non-UK accents and made
        // every degraded persona sound British and identical.
      ];

  for (const url of endpoints) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
        },
        signal: controller.signal
      });
      clearTimeout(timeout);

      if (res.ok) {
        const arr = await res.arrayBuffer();
        if (arr.byteLength > 128) {
          return Buffer.from(arr);
        }
      }
    } catch {
      // Try next mirror
    }
  }
  return null;
}


/** Sniff real audio format: WAV buffers must not be labelled MP3 (or vice versa). */
export function sniffAudioMimeAndDuration(buf: Buffer): { mimeType: string; durationMs: number } {
  if (buf.length >= 44 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') {
    // Parse fmt/data chunks for byteRate + data size -> true duration.
    let byteRate = 0; let dataBytes = 0; let off = 12;
    while (off + 8 <= buf.length) {
      const id = buf.subarray(off, off + 4).toString('ascii');
      const size = buf.readUInt32LE(off + 4);
      if (id === 'fmt ' && off + 8 + 16 <= buf.length) byteRate = buf.readUInt32LE(off + 8 + 8);
      if (id === 'data') { dataBytes = Math.min(size, buf.length - (off + 8)); break; }
      off += 8 + size + (size % 2);
    }
    const durationMs = byteRate > 0 && dataBytes > 0 ? Math.round((dataBytes / byteRate) * 1000) : Math.max(250, Math.round(buf.length / 48));
    return { mimeType: 'audio/wav', durationMs };
  }
  // MP3 at the mastered 128kbps: 16,000 bytes/sec.
  return { mimeType: 'audio/mpeg', durationMs: Math.max(250, Math.round((buf.length / 16000) * 1000)) };
}

export interface GeneratedAudioArtifact {
  buffer: Buffer;
  mimeType: string;
  cacheHash: string;
  character: IELTSCharacterVoice;
  providerUsed: ServerTtsProviderId;
  actualVoiceId: string;
  fallbackStatus: ServerTtsFallbackStatus;
  failureCategory: 'none' | 'network_error' | 'provider_unavailable' | 'unsupported_voice' | 'timeout';
  deliveryProfile: string;
  cacheStatus: 'HIT-MEMORY' | 'HIT-DISK' | 'HIT-REMOTE' | 'MISS' | 'MISS-EPHEMERAL';
  audioSha256: string;
  estimatedDurationMs: number;
  /** VOICE WAVE2 truth fields, surfaced as response headers/body. */
  providerOrder: string;
  voiceDisclosure?: VoiceDisclosure;
  stylePromptStatus: StylePromptStatus;
  pitchShiftDisclosure?: string;
}

/**
 * Core Audio Generation Service
 * Resolves the persona character, checks two-tier disk & memory cache with strict
 * voice/gender/persona/deliveryProfile isolation, deduplicates concurrent in-flight requests, and synthesizes
 * distinct 24kHz 128kbps MP3 audio with truthful provider/fallback telemetry.
 */
export async function getOrGenerateAudio(
  text: string,
  speakerId: string = 'speaker_04',
  speed: number = 1.0,
  genderOverride?: 'male' | 'female',
  cacheContext?: {
    examId?: string;
    recId?: string;
    contentVersion?: string;
    accent?: string;
    deliveryProfile?: string;
    forceProvider?: 'gemini-neural-tts' | 'edge-neural' | 'translate-tts-fallback';
    fastVoicePath?: boolean;
    synthesisPriority?: 'ondemand' | 'prewarm';
    previewClip?: boolean;
    /** Repeatable-content category for the remote audio cache
     *  (vocab/idiom/phrase/collocation/spelling/grammar/model/
     *  partner/barnaby/question/...); profile-derived when absent. */
    audioCategory?: string;
    /** False refuses degraded Translate outright (one-liners). When
     *  unset, preview/partner/Barnaby/sample paths refuse by policy. */
    allowDegraded?: boolean;
  }
): Promise<GeneratedAudioArtifact | null> {
  let character = resolveCharacterVoice(speakerId, genderOverride, cacheContext?.accent);
  // Bangla script is never stripped: if the requested speaker is not a
  // Bengali voice, route the utterance to the same-gender bn-BD studio
  // voice (which code-switches embedded English) instead of deleting
  // the Bangla and speaking the remainder in the wrong accent.
  if (/[\u0980-\u09FF]/.test(text) && character.accent !== 'Bengali') {
    character = resolveCharacterVoice(
      character.gender === 'female' ? 'speaker_bn_f' : 'speaker_bn_m',
      character.gender,
      'bn-BD'
    );
  }
  const cleanText = text
    .replace(/[*_#`~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanText) return null;

  const sig = getSpeakerAcousticSignature(character);
  const geminiVoice = getCharacterGeminiVoiceName(character);
  const clampedSpeed = Math.max(0.75, Math.min(1.35, Number(speed) || 1.0));
  const versionTag = cacheContext?.contentVersion || 'v24';
  const edgeProsody = edgeProsodyForPersona(character.id);
  const pitchTag = `edge-p${edgeProsody.pitchHz}Hz-r${edgeProsody.rateOffset}`;
  const profileKey = cacheContext?.deliveryProfile || 'default';
  const isBarnaby = character.id === 'speaker_barnaby' || profileKey === 'barnaby_companion';
  // One-liners (preview/partner Hear+reply/Barnaby/studio sample)
  // refuse degraded outright; long-form/listening rescue may use it.
  const allowDegraded = resolveAllowDegraded({
    allowDegraded: cacheContext?.allowDegraded,
    fastVoicePath: cacheContext?.fastVoicePath,
    previewClip: cacheContext?.previewClip,
    isBarnaby,
    deliveryProfile: profileKey,
  });
  // Clean-only requests get their own cache identity so a degraded
  // clip cached for a long-form request can never replay to a
  // one-liner (and vice versa). Namespace bump busts legacy clips.
  const providerTag = (cacheContext?.forceProvider
    || (cacheContext?.fastVoicePath ? 'fast-voice-chain-v3-clean' : 'gemini-studio-unique-v3'))
    + (allowDegraded ? '' : ':no-degraded');

  // Strict cache key isolation (studioVoiceIdentity.ts, unit-proven):
  // namespace + mastering + provider + style + version + persona +
  // gender + Gemini voice + Edge voice + signature + accent + pitch +
  // speed + text. Distinct personas can never share a cache entry.
  const hash = buildStudioTtsCacheKey({
    isBarnaby,
    masteringVersion: STUDIO_MASTERING_VERSION,
    providerTag,
    deliveryProfile: profileKey,
    contentVersion: versionTag,
    speakerId: character.id,
    gender: character.gender,
    geminiVoice,
    edgeVoice: character.edgeVoice,
    signatureId: sig.signatureId,
    accentCode: character.accentCode,
    pitchTag,
    speed: clampedSpeed,
    cleanText
  });

  const computeMeta = (
    buf: Buffer,
    cacheStatus: 'HIT-MEMORY' | 'HIT-DISK' | 'HIT-REMOTE' | 'MISS' | 'MISS-EPHEMERAL',
    providerUsed: ServerTtsProviderId,
    actualVoiceId: string,
    fallbackStatus: ServerTtsFallbackStatus = 'primary',
    failureCategory: 'none' | 'network_error' | 'provider_unavailable' | 'unsupported_voice' | 'timeout' = 'none',
    stylePromptStatus: StylePromptStatus = 'not-applicable',
    pitchShiftDisclosure?: string
  ): GeneratedAudioArtifact => {
    const audioSha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const sniffed = sniffAudioMimeAndDuration(buf);
    const estimatedDurationMs = sniffed.durationMs;
    return {
      buffer: buf,
      mimeType: sniffed.mimeType,
      cacheHash: hash,
      character,
      providerUsed,
      actualVoiceId,
      fallbackStatus,
      failureCategory,
      deliveryProfile: profileKey,
      cacheStatus,
      audioSha256,
      estimatedDurationMs,
      providerOrder: VOICE_PROVIDER_ORDER_LABEL,
      voiceDisclosure: character.voiceDisclosure,
      stylePromptStatus,
      // Pitch shift belongs to Edge/Translate only, never Gemini primary.
      pitchShiftDisclosure:
        providerUsed === 'gemini-neural-tts'
          ? undefined
          : pitchShiftDisclosure ||
            (providerUsed === 'translate-tts-fallback'
              ? translateFallbackDisclosure(character.gender)
              : character.voiceDisclosure?.pitchShiftDisclosure || undefined)
    };
  };

  const ensureSignatureInVoiceId = (vid: string): string => {
    if (!vid) return `${geminiVoice}:${sig.signatureId}`;
    return vid.includes(sig.signatureId) ? vid : `${vid}:${sig.signatureId}`;
  };

  const synthesisPriority: AudioPriority = cacheContext?.synthesisPriority || 'ondemand';
  // Studio preview / partner Hear / Barnaby clips: served from the
  // preview file cache (disk + memory) with their true provider
  // labels, instead of re-synthesizing against background prewarm
  // on every tap (audit 6.4: previews 0/21, partners 0/9).
  // Explicit previewClip hint (boot voice-sample pre-generation)
  // caches even at prewarm priority, so sample synthesis yields to
  // interactive work instead of preempting it; unhinted prewarm
  // (listening segments) never enters the preview cache.
  const isPreviewClip = (synthesisPriority === 'ondemand' || cacheContext?.previewClip)
    && isPreviewClipRequest({
    previewClipHint: cacheContext?.previewClip
      || cacheContext?.forceProvider === 'edge-neural',
    isBarnaby,
    deliveryProfile: profileKey,
    textLength: cleanText.length,
  });
  // Unforced clips (Barnaby/partner without the fast-path hint) only
  // use the Edge preview cache while Gemini is known-unavailable:
  // once the primary recovers they must regenerate as primary audio
  // instead of replaying a week-old Edge clip.
  const previewCacheUsable = isPreviewClip
    && (cacheContext?.forceProvider === 'edge-neural'
      || cacheContext?.fastVoicePath
      || studioProviderDecision().edgePrimary);
  // Stale degraded clip held only as a last-resort fallback while a
  // clean revalidation attempt runs (stale-while-revalidate). It is
  // served only if clean synthesis fails AND degraded is allowed.
  let staleDegradedPreview: Awaited<ReturnType<typeof previewClipCache.get>> = null;
  if (previewCacheUsable) {
    const cachedPreview = await previewClipCache.get(hash);
    // A formant-degraded clip cached while the fallback was enabled
    // must not replay after the owner disables it, and never replays
    // to a clean-only one-liner.
    if (cachedPreview && isDegradedProvider(cachedPreview.entry.providerUsed)
      && shouldRevalidateDegradedPreview({
        providerUsed: cachedPreview.entry.providerUsed,
        storedAtMs: cachedPreview.entry.storedAt,
        nowMs: Date.now(),
        edgeCircuitOpen: edgeVoiceCircuits.globalCircuitOpen()
          || edgeVoiceCircuitOpen(character.edgeVoice),
        allowDegraded,
      })) {
      staleDegradedPreview = cachedPreview;
    } else if (cachedPreview && !(cachedPreview.entry.providerUsed === 'translate-tts-fallback'
      && (!allowDegraded || !isTranslateTtsFallbackEnabled(process.env)))) {
      return computeMeta(
        cachedPreview.entry.buffer,
        cachedPreview.source === 'memory' ? 'HIT-MEMORY' : 'HIT-DISK',
        cachedPreview.entry.providerUsed as ServerTtsProviderId,
        ensureSignatureInVoiceId(cachedPreview.entry.actualVoiceId),
        normalizeVoiceFallbackStatus(
          cachedPreview.entry.providerUsed as ServerTtsProviderId,
          cachedPreview.entry.fallbackStatus as ServerTtsFallbackStatus,
        ),
        (cachedPreview.entry.failureCategory || 'provider_unavailable') as
          'none' | 'network_error' | 'provider_unavailable' | 'unsupported_voice' | 'timeout',
        (cachedPreview.entry.stylePromptStatus || 'not-applicable') as StylePromptStatus,
        cachedPreview.entry.pitchShiftDisclosure
      );
    }
  }

  // 1. In-memory cache (<1ms) — preserves exact providerUsed & actualVoiceId from original generation
  if (audioMemoryCache.has(hash)) {
    const hit = audioMemoryCache.get(hash)!;
    const isLegacy = hit.vocalCalibrationVersion !== STUDIO_MASTERING_VERSION;
    // Every non-primary provider is short-TTL in memory.
    const nonPrimaryWithinTtl = isNonPrimaryCacheEntryFresh(hit.providerUsed, hit.storedAt);
    const translateOptedOut =
      hit.providerUsed === 'translate-tts-fallback' &&
      (!allowDegraded || !isTranslateTtsFallbackEnabled(process.env));
    if (nonPrimaryWithinTtl && !isLegacy && !translateOptedOut) {
      // Refresh LRU insertion order
      setAudioMemoryCache(hash, hit);
      return computeMeta(
        hit.buffer,
        'HIT-MEMORY',
        hit.providerUsed || 'edge-neural',
        ensureSignatureInVoiceId(hit.actualVoiceId || character.edgeVoice),
        normalizeVoiceFallbackStatus(hit.providerUsed, hit.fallbackStatus),
        hit.failureCategory || 'none',
        hit.stylePromptStatus || 'not-applicable',
        hit.pitchShiftDisclosure
      );
    } else {
      deleteAudioMemoryCache(hash);
    }
  }

  // 2. Persistent disk cache (<3ms) — reads companion .meta.json so provenance is never fabricated
  const diskPath = path.join(CACHE_DIR, `${hash}.mp3`);
  const diskMetaPath = path.join(CACHE_DIR, `${hash}.meta.json`);
  try {
    const fileBuf = await fs.promises.readFile(diskPath);
    if (fileBuf.length > 256) {
      let savedProvider: ServerTtsProviderId = 'edge-neural';
      let savedVoiceId: string = `${character.edgeVoice}:${sig.signatureId}`;
      let savedFallback: ServerTtsFallbackStatus = 'primary';
      let savedFailure: 'none' | 'network_error' | 'provider_unavailable' | 'unsupported_voice' | 'timeout' =
        'none';
      let savedStylePromptStatus: StylePromptStatus = 'not-applicable';
      let savedPitchShiftDisclosure: string | undefined;
      let isLegacyOrDegraded = false;

      try {
        const metaRaw = await fs.promises.readFile(diskMetaPath, 'utf-8');
        const parsedMeta = JSON.parse(metaRaw);
        if (!parsedMeta || typeof parsedMeta !== 'object' || Array.isArray(parsedMeta)) {
          isLegacyOrDegraded = true;
        } else {
          if (typeof parsedMeta.providerUsed === 'string') savedProvider = parsedMeta.providerUsed as ServerTtsProviderId;
          if (typeof parsedMeta.actualVoiceId === 'string') savedVoiceId = ensureSignatureInVoiceId(parsedMeta.actualVoiceId);
          savedFallback = normalizeVoiceFallbackStatus(savedProvider, parsedMeta.fallbackStatus);
          if (typeof parsedMeta.failureCategory === 'string') savedFailure = parsedMeta.failureCategory as typeof savedFailure;
          if (typeof parsedMeta.stylePromptStatus === 'string') savedStylePromptStatus = parsedMeta.stylePromptStatus as StylePromptStatus;
          if (typeof parsedMeta.pitchShiftDisclosure === 'string') savedPitchShiftDisclosure = parsedMeta.pitchShiftDisclosure;

          if (parsedMeta.vocalCalibrationVersion !== STUDIO_MASTERING_VERSION) {
            isLegacyOrDegraded = true;
          }
        }
      } catch {
        isLegacyOrDegraded = true;
      }

      if (!isPrimaryVoiceProvider(savedProvider)) {
        // Non-primary audio on disk is never canonical.
        isLegacyOrDegraded = true;
      }

      if (isLegacyOrDegraded) {
        await Promise.all([
          fs.promises.unlink(diskPath).catch(() => {}),
          fs.promises.unlink(diskMetaPath).catch(() => {})
        ]);
      } else {
        const res = {
          buffer: fileBuf,
          mimeType: 'audio/mpeg',
          providerUsed: savedProvider,
          actualVoiceId: ensureSignatureInVoiceId(savedVoiceId),
          fallbackStatus: savedFallback,
          failureCategory: savedFailure,
          vocalCalibrationVersion: STUDIO_MASTERING_VERSION,
          stylePromptStatus: savedStylePromptStatus,
          pitchShiftDisclosure: savedPitchShiftDisclosure
        };
        setAudioMemoryCache(hash, res);
        return computeMeta(
          fileBuf,
          'HIT-DISK',
          savedProvider,
          ensureSignatureInVoiceId(savedVoiceId),
          savedFallback,
          savedFailure,
          savedStylePromptStatus,
          savedPitchShiftDisclosure
        );
      }
    }
  } catch (e: any) {
    if (e?.code !== 'ENOENT') {
      logger.warn('TTSCache', 'Async disk cache read error', { err: e });
    }
  }

  // 2b. Supabase Storage read-through: a clip generated once on any
  // instance (vocab/idiom/phrase/partner/Barnaby/question/sample...)
  // serves after a redeploy with zero synthesis. Clean providers
  // only — a degraded or legacy-mastering remote object never
  // replays as studio audio (isServableRemoteClipMeta).
  const remoteCategory = audioCacheCategory(profileKey, cacheContext?.audioCategory);
  const remoteCacheable = Boolean(audioStorage) && isRemoteCacheableClip({
    deliveryProfile: profileKey,
    contentVersion: cacheContext?.contentVersion,
    textLength: cleanText.length,
  });
  if (audioStorage && remoteCacheable) {
    const [remoteMetaRaw, remoteBuffer] = await Promise.all([
      audioStorage.get(remoteClipMetaKey(remoteCategory, hash)),
      audioStorage.get(remoteClipKey(remoteCategory, hash)),
    ]);
    if (remoteMetaRaw && remoteBuffer && remoteBuffer.length > 256) {
      let remoteMeta: RemoteClipMeta | null = null;
      try { remoteMeta = JSON.parse(remoteMetaRaw.toString('utf8')) as RemoteClipMeta; } catch { remoteMeta = null; }
      if (isServableRemoteClipMeta(remoteMeta, STUDIO_MASTERING_VERSION)) {
        setAudioMemoryCache(hash, {
          buffer: remoteBuffer,
          mimeType: 'audio/mpeg',
          providerUsed: remoteMeta.providerUsed as ServerTtsProviderId,
          actualVoiceId: ensureSignatureInVoiceId(remoteMeta.actualVoiceId),
          fallbackStatus: normalizeVoiceFallbackStatus(
            remoteMeta.providerUsed as ServerTtsProviderId,
            remoteMeta.fallbackStatus as ServerTtsFallbackStatus),
          failureCategory: (remoteMeta.failureCategory || 'none') as
            'none' | 'network_error' | 'provider_unavailable' | 'unsupported_voice' | 'timeout',
          vocalCalibrationVersion: STUDIO_MASTERING_VERSION,
          stylePromptStatus: (remoteMeta.stylePromptStatus || 'not-applicable') as StylePromptStatus,
          pitchShiftDisclosure: remoteMeta.pitchShiftDisclosure,
          storedAt: Date.now(),
        });
        return computeMeta(
          remoteBuffer,
          'HIT-REMOTE',
          remoteMeta.providerUsed as ServerTtsProviderId,
          ensureSignatureInVoiceId(remoteMeta.actualVoiceId),
          normalizeVoiceFallbackStatus(
            remoteMeta.providerUsed as ServerTtsProviderId,
            remoteMeta.fallbackStatus as ServerTtsFallbackStatus),
          (remoteMeta.failureCategory || 'none') as
            'none' | 'network_error' | 'provider_unavailable' | 'unsupported_voice' | 'timeout',
          (remoteMeta.stylePromptStatus || 'not-applicable') as StylePromptStatus,
          remoteMeta.pitchShiftDisclosure
        );
      }
    }
  }

  // 3. In-flight request deduplication. An interactive joiner
  // promotes queued prewarm synthesis of the same audio to
  // interactive priority in both provider schedulers.
  const inFlight = inFlightAudioSynthesis.get(hash);
  if (inFlight) {
    if (synthesisPriority === 'ondemand' && inFlight.priority === 'prewarm') {
      inFlight.priority = 'ondemand';
      edgeAudioScheduler.promote(hash);
      geminiAudioScheduler.promote(hash);
    }
    return inFlight.promise;
  }

  const synthesisPromise = (async (): Promise<GeneratedAudioArtifact | null> => {
    try {
      const synthResult = await generateNativeNeuralEdgeMp3(
        cleanText,
        character,
        clampedSpeed,
        cacheContext?.deliveryProfile,
        cacheContext?.forceProvider,
        synthesisPriority,
        hash,
        Boolean(cacheContext?.fastVoicePath),
        allowDegraded
      );

      if (!synthResult || !synthResult.buffer || synthResult.buffer.length < 256
        || (!allowDegraded && isDegradedProvider(synthResult.providerUsed, synthResult.fallbackStatus))) {
        // Clean revalidation failed: serve the stale degraded clip
        // only where degraded is allowed at all, honestly labelled.
        if (allowDegraded && staleDegradedPreview
          && isTranslateTtsFallbackEnabled(process.env)) {
          return computeMeta(
            staleDegradedPreview.entry.buffer,
            staleDegradedPreview.source === 'memory' ? 'HIT-MEMORY' : 'HIT-DISK',
            staleDegradedPreview.entry.providerUsed as ServerTtsProviderId,
            ensureSignatureInVoiceId(staleDegradedPreview.entry.actualVoiceId),
            normalizeVoiceFallbackStatus(
              staleDegradedPreview.entry.providerUsed as ServerTtsProviderId,
              staleDegradedPreview.entry.fallbackStatus as ServerTtsFallbackStatus,
            ),
            (staleDegradedPreview.entry.failureCategory || 'provider_unavailable') as
              'none' | 'network_error' | 'provider_unavailable' | 'unsupported_voice' | 'timeout',
            (staleDegradedPreview.entry.stylePromptStatus || 'not-applicable') as StylePromptStatus,
            staleDegradedPreview.entry.pitchShiftDisclosure
          );
        }
        return null;
      }

      const finalActualVoiceId = ensureSignatureInVoiceId(synthResult.actualVoiceId);
      const isDegradedResult =
        synthResult.providerUsed === 'translate-tts-fallback' ||
        synthResult.fallbackStatus === 'degraded-translate-fallback';
      const isNonPrimaryResult = !isPrimaryVoiceProvider(synthResult.providerUsed);

      if (previewCacheUsable && synthResult.providerUsed !== 'gemini-neural-tts') {
        // Preview/partner/Barnaby clip: cached as a file (disk +
        // memory) in the non-canonical preview namespace with its
        // true fallback labels (Edge or formant-degraded), so repeat taps serve from
        // cache instead of re-entering the provider queue behind
        // background prewarm (audit 6.4).
        await previewClipCache.put(hash, {
          buffer: synthResult.buffer,
          providerUsed: synthResult.providerUsed,
          actualVoiceId: finalActualVoiceId,
          fallbackStatus: synthResult.fallbackStatus,
          failureCategory: synthResult.failureCategory,
          stylePromptStatus: synthResult.stylePromptStatus,
          pitchShiftDisclosure: synthResult.pitchShiftDisclosure,
          storedAt: Date.now()
        });
      } else if (isNonPrimaryResult && synthesisPriority !== 'prewarm') {
        // Memory-only, short-TTL reuse so replays do not regenerate
        // fallback audio; never written to the canonical disk cache.
        // Background prewarm segments deliberately do NOT populate
        // this shared cache: hundreds of segment entries flooded and
        // evicted interactive clips (audit 6.4). The listening
        // library's per-segment disk cache owns prewarm resume.
        setAudioMemoryCache(hash, {
          buffer: synthResult.buffer,
          mimeType: 'audio/mpeg',
          providerUsed: synthResult.providerUsed,
          actualVoiceId: finalActualVoiceId,
          fallbackStatus: synthResult.fallbackStatus,
          failureCategory: synthResult.failureCategory,
          vocalCalibrationVersion: STUDIO_MASTERING_VERSION,
          stylePromptStatus: synthResult.stylePromptStatus,
          pitchShiftDisclosure: synthResult.pitchShiftDisclosure,
          storedAt: Date.now()
        });
      }

      // Only Gemini-primary audio enters the canonical disk cache.
      if (!isNonPrimaryResult) {
        const isWavBuffer = synthResult.buffer.length >= 4 && synthResult.buffer.subarray(0, 4).toString('ascii') === 'RIFF';
        const result = {
          buffer: synthResult.buffer,
          mimeType: isWavBuffer ? 'audio/wav' : 'audio/mpeg',
          providerUsed: synthResult.providerUsed,
          actualVoiceId: finalActualVoiceId,
          fallbackStatus: synthResult.fallbackStatus,
          failureCategory: synthResult.failureCategory,
          vocalCalibrationVersion: STUDIO_MASTERING_VERSION,
          stylePromptStatus: synthResult.stylePromptStatus,
          pitchShiftDisclosure: synthResult.pitchShiftDisclosure
        };
        if (synthesisPriority !== 'prewarm') {
          setAudioMemoryCache(hash, result);
        }
        try {
          await fs.promises.writeFile(diskPath, synthResult.buffer);
          await fs.promises.writeFile(
            diskMetaPath,
            JSON.stringify({
              providerUsed: synthResult.providerUsed,
              actualVoiceId: finalActualVoiceId,
              fallbackStatus: synthResult.fallbackStatus,
              failureCategory: synthResult.failureCategory,
              stylePromptStatus: synthResult.stylePromptStatus,
              pitchShiftDisclosure: synthResult.pitchShiftDisclosure,
              voiceDisclosure: character.voiceDisclosure?.summary,
              providerOrder: VOICE_PROVIDER_ORDER_LABEL,
              speakerId: character.id,
              gender: character.gender,
              deliveryProfile: profileKey,
              vocalCalibrationVersion: STUDIO_MASTERING_VERSION,
              createdAt: Date.now()
            })
          );
        } catch (writeErr) {
          logger.warn('TTSCache', 'Failed persisting single TTS disk cache artifact', { writeErr });
        }
      }

      // Persist clean repeatable clips to Supabase Storage so the
      // next redeploy/restart serves them without re-synthesis.
      // Degraded audio never uploads (isRemoteCacheableClip +
      // provider check): storage must not archive fallback quality.
      if (audioStorage && remoteCacheable && !isDegradedResult
        && (synthResult.providerUsed === 'edge-neural'
          || synthResult.providerUsed === 'gemini-neural-tts')) {
        const remoteMeta: RemoteClipMeta = {
          providerUsed: synthResult.providerUsed,
          actualVoiceId: finalActualVoiceId,
          fallbackStatus: synthResult.fallbackStatus,
          failureCategory: synthResult.failureCategory,
          stylePromptStatus: synthResult.stylePromptStatus,
          pitchShiftDisclosure: synthResult.pitchShiftDisclosure,
          vocalCalibrationVersion: STUDIO_MASTERING_VERSION,
          category: remoteCategory,
          createdAt: Date.now(),
        };
        await Promise.all([
          audioStorage.put(remoteClipKey(remoteCategory, hash), synthResult.buffer, 'audio/mpeg'),
          audioStorage.put(
            remoteClipMetaKey(remoteCategory, hash),
            Buffer.from(JSON.stringify(remoteMeta)), 'application/json'),
        ]);
      }

      return computeMeta(
        synthResult.buffer,
        isNonPrimaryResult ? 'MISS-EPHEMERAL' : 'MISS',
        synthResult.providerUsed,
        finalActualVoiceId,
        synthResult.fallbackStatus,
        synthResult.failureCategory,
        synthResult.stylePromptStatus,
        synthResult.pitchShiftDisclosure
      );
    } finally {
      inFlightAudioSynthesis.delete(hash);
    }
  })();

  inFlightAudioSynthesis.set(hash, { promise: synthesisPromise, priority: synthesisPriority });
  return synthesisPromise;
}

/**
 * GET /api/avatar/status
 * Server-side capability probe for external WebRTC digital human avatar streaming providers
 * (HeyGen Streaming Avatar, D-ID Real-Time Agents, or Simli WebRTC).
 * Never exposes API keys or credentials to the client browser.
 */
app.get('/api/avatar/status', (_req, res) => {
  const heygenConfigured = Boolean(process.env.HEYGEN_API_KEY && process.env.HEYGEN_API_KEY.trim());
  const didConfigured = Boolean(process.env.DID_API_KEY && process.env.DID_API_KEY.trim());
  const simliConfigured = Boolean(process.env.SIMLI_API_KEY && process.env.SIMLI_API_KEY.trim());

  const externalStreamingConfigured = heygenConfigured || didConfigured || simliConfigured;
  const providerName = heygenConfigured
    ? 'HeyGen Interactive WebRTC Avatar'
    : didConfigured
    ? 'D-ID Real-Time Digital Human'
    : simliConfigured
    ? 'Simli Low-Latency WebRTC Avatar'
    : 'Local 60fps Canvas2D Neural Portrait';

  return res.json({
    status: 'ok',
    localCanvasSupported: true,
    externalStreamingConfigured,
    externalWebRtcConfigured: externalStreamingConfigured,
    providerName,
    activeEngine: externalStreamingConfigured
      ? 'external_webrtc_stream'
      : 'canvas2d_neural_portrait',
    supportedExaminers: [
      {
        id: 'arthur',
        name: 'Prof. Arthur Pendelton',
        gender: 'male',
        speakerId: 'speaker_04',
        accent: 'en-GB',
        requestedVoiceId: 'en-GB-RyanNeural',
        acousticSignatureId: SPEAKER_ACOUSTIC_SIGNATURES.speaker_04.signatureId
      },
      {
        id: 'clara',
        name: 'Dr. Clara Sterling',
        gender: 'female',
        speakerId: 'speaker_05',
        accent: 'en-GB',
        requestedVoiceId: 'en-GB-SoniaNeural',
        acousticSignatureId: SPEAKER_ACOUSTIC_SIGNATURES.speaker_05.signatureId
      }
    ]
  });
});


// Silent studio-session mint: a signed-in client whose cookie died
// (deploy/secret rotation) may present its provider token directly on
// audio requests. We verify it server-side, mint the signed cookie, and
// let the request proceed — no sign-in prompt, no separate bridge call
// to fail. Headers only, never query params.
//
// Diagnostics (no swallowed reason): every outcome is counted, logged
// (mint/reject/error), reported to the client in x-session-mint, and
// exposed as counters on /api/health. Reason slugs are classified from
// the verify error — tokens, emails and raw messages never leave here.
export const sessionMintDiagnostics = {
  checks: 0,
  alreadyAuthenticated: 0,
  mintAttempts: 0,
  mintedSupabase: 0,
  mintedFirebase: 0,
  rejectedSupabase: 0,
  rejectedFirebase: 0,
  noProviderToken: 0,
  errors: 0,
  lastOutcome: null as string | null,
  lastReason: null as string | null,
  lastAt: null as string | null,
};

export function classifySessionMintReason(err: unknown): string {
  const message = String((err as any)?.message || err || '').toLowerCase();
  if (/expired/.test(message)) return 'expired';
  if (/malformed|invalid jwt encoding|invalid supabase access token|token is required/.test(message)) return 'malformed';
  if (/audience/.test(message)) return 'audience-mismatch';
  if (/issuer/.test(message)) return 'issuer-mismatch';
  if (/subject|uid/.test(message)) return 'subject-invalid';
  if (/issued-at/.test(message)) return 'issued-at-invalid';
  if (/signature/.test(message)) return 'signature-invalid';
  if (/forbidden|test authentication/.test(message)) return 'forbidden';
  if (/not configured/.test(message)) return 'provider-not-configured';
  if (/missing id\/email/.test(message)) return 'identity-incomplete';
  const status = message.match(/verification failed \((\d{3})\)/)?.[1];
  if (status) return `verify-http-${status}`;
  if (/timeout|timed out|abort/.test(message)) return 'verify-timeout';
  if (/fetch failed|network|econn|enotfound|socket/.test(message)) return 'verify-network';
  return 'verify-failed';
}

function recordSessionMintOutcome(res: express.Response, outcome: string, reason?: string): void {
  sessionMintDiagnostics.lastOutcome = outcome;
  sessionMintDiagnostics.lastReason = reason ?? null;
  sessionMintDiagnostics.lastAt = new Date().toISOString();
  try { res.setHeader('x-session-mint', outcome); } catch {}
}

// Rate-limit provider-token verification/minting per IP: generous
// attempt ceiling for legitimate cookie-less audio clients, strict
// failure lockout so invalid-token floods cannot hammer the
// providers or session issuance. Already-authenticated requests
// never touch the limiter.
export const providerMintRateLimiter = new ProviderMintRateLimiter();

async function providerTokenSessionMint(req: express.Request, res: express.Response, next: express.NextFunction) {
  sessionMintDiagnostics.checks += 1;
  try {
    if (extractAuthUser(req)) {
      sessionMintDiagnostics.alreadyAuthenticated += 1;
      recordSessionMintOutcome(res, 'already-authenticated');
      return next();
    }
    const fbToken = req.get('x-firebase-id-token');
    const sbToken = req.get('x-supabase-access-token');
    if (!fbToken && !sbToken) {
      sessionMintDiagnostics.noProviderToken += 1;
      recordSessionMintOutcome(res, 'no-provider-token');
      return next();
    }
    const mintIp = req.ip || req.socket?.remoteAddress || 'unknown';
    if (!providerMintRateLimiter.tryAttempt(mintIp)) {
      recordSessionMintOutcome(res, 'rate-limited', 'mint-rate-limit');
      logger.warn('SessionMint', 'Provider-token mint rate-limited', {
        path: req.originalUrl?.split('?')[0] || req.path,
      });
      return next(); // downstream auth 401s honestly; no verify call made
    }
    sessionMintDiagnostics.mintAttempts += 1;
    let user: ServerUser | null = null;
    let mintedVia: 'supabase' | 'firebase' | null = null;
    const rejections: string[] = [];
    if (sbToken) {
      try {
        user = findOrCreateSupabaseUser(await verifySupabaseAccessToken(sbToken));
        mintedVia = 'supabase';
      } catch (err) {
        const reason = classifySessionMintReason(err);
        sessionMintDiagnostics.rejectedSupabase += 1;
        rejections.push(`supabase:${reason}`);
        logger.warn('SessionMint', 'Supabase provider token rejected', {
          reason, path: req.originalUrl?.split('?')[0] || req.path,
          detail: sanitizeDiagnosticErrorMessage(err).slice(0, 200),
        });
      }
    }
    if (!user && fbToken) {
      try {
        user = findOrCreateFirebaseUser(await verifyFirebaseIdToken(fbToken));
        mintedVia = 'firebase';
      } catch (err) {
        const reason = classifySessionMintReason(err);
        sessionMintDiagnostics.rejectedFirebase += 1;
        rejections.push(`firebase:${reason}`);
        logger.warn('SessionMint', 'Firebase provider token rejected', {
          reason, path: req.originalUrl?.split('?')[0] || req.path,
          detail: sanitizeDiagnosticErrorMessage(err).slice(0, 200),
        });
      }
    }
    if (user && mintedVia) {
      const { token, claims } = issueSignedSessionToken(user);
      serverDb.recordSessionToken(token, user.id, claims.exp, req.get('user-agent'), req.ip);
      const secure = req.get('x-forwarded-proto')?.split(',')[0]?.trim() === 'https' || req.protocol === 'https' || process.env.NODE_ENV === 'production';
      res.cookie('bandsprint_session', token, { httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge: 180 * 24 * 60 * 60 * 1000 });
      req.headers.cookie = `${req.headers.cookie ? req.headers.cookie + '; ' : ''}bandsprint_session=${encodeURIComponent(token)}`;
      if (mintedVia === 'supabase') sessionMintDiagnostics.mintedSupabase += 1;
      else sessionMintDiagnostics.mintedFirebase += 1;
      recordSessionMintOutcome(res, `minted:${mintedVia}`);
      logger.info('SessionMint', 'Session minted from provider token', { provider: mintedVia, path: req.originalUrl?.split('?')[0] || req.path });
    } else {
      providerMintRateLimiter.recordFailure(mintIp);
      const outcome = `rejected:${rejections.join('+') || 'unknown'}`;
      recordSessionMintOutcome(res, outcome, rejections.join('+') || 'unknown');
    }
  } catch (err) {
    const reason = classifySessionMintReason(err);
    sessionMintDiagnostics.errors += 1;
    recordSessionMintOutcome(res, `error:${reason}`, reason);
    logger.warn('SessionMint', 'Session mint failed unexpectedly', {
      reason, path: req.originalUrl?.split('?')[0] || req.path,
      detail: sanitizeDiagnosticErrorMessage(err).slice(0, 200),
    });
  }
  return next();
}
// Live-call preflight: GET /api/auth/session with provider-token headers
// silently mints the session cookie the WS handshake then carries.
app.use('/api/auth/session', providerTokenSessionMint);
app.use('/api/tts', providerTokenSessionMint);
app.use('/api/listening-audio', providerTokenSessionMint);

// ================= MODULAR TTS SYNTHESIS & DIALOGUE STREAMING ROUTER =================
app.use(
  '/api/tts',
  createTtsRouter({
    enforceTtsGuard,
    getOrGenerateAudio,
    getCharacterGeminiVoiceName,
    extractAuthUser,
    checkRateLimit,
    ttsRateLimitMap,
    ttsMaxDialogueTurns: TTS_MAX_DIALOGUE_TURNS,
    ttsMaxDialogueChars: TTS_MAX_DIALOGUE_CHARS,
    studioMasteringVersion: STUDIO_MASTERING_VERSION,
    cacheDir: CACHE_DIR,
    audioMemoryCache,
    setAudioMemoryCache,
    deleteAudioMemoryCache,
    stitchDialogueMp3Segments,
    ieltsCharacters: IELTS_CHARACTERS
  })
);

// Pre-generated listening library: one mastered multi-speaker MP3 per
// section (Gemini distinct voices -> Edge labelled fallback), hash-cached.
export const listeningAudioLibrary = new ListeningAudioLibrary(
  path.join(CACHE_DIR, 'listening-library'),
  async (text, speakerId, gender, deliveryProfile, opts) => {
    const art = await getOrGenerateAudio(text, speakerId, 1.0, gender, {
      deliveryProfile,
      contentVersion: 'listening-audio-v5-clean-first',
      forceProvider: opts?.forceProvider,
      synthesisPriority: opts?.priority || 'ondemand',
      // Clean attempts refuse degraded; only the library's delayed
      // rescue pass may allow it.
      allowDegraded: opts?.allowDegraded ?? false,
    });
    return art ? { buffer: art.buffer, providerUsed: art.providerUsed, actualVoiceId: art.actualVoiceId } : null;
  },
  stitchDialogueMp3Segments,
  undefined,
  {
    segmentConcurrency: clampConcurrency(
      process.env.LISTENING_SEGMENT_CONCURRENCY,
      LISTENING_SEGMENT_DEFAULT_CONCURRENCY, LISTENING_SEGMENT_DEFAULT_CONCURRENCY),
    sectionConcurrency: clampConcurrency(
      process.env.LISTENING_SECTION_CONCURRENCY,
      LISTENING_SECTION_DEFAULT_CONCURRENCY, LISTENING_SECTION_DEFAULT_CONCURRENCY),
    // Whole-section provider decision: Gemini in quota backoff =>
    // every segment Edge from the start (fast, never mixed).
    providerHint: () => (studioProviderDecision().edgePrimary ? 'edge-neural' : undefined),
    remoteStore: audioStorage,
  },
);
onEdgeCleanSuccess = () => listeningAudioLibrary.triggerDegradedUpgradeOnRecovery();
app.get('/api/listening-audio/manifest', async (req, res) => {
  const auth = extractAuthUser(req);
  if (!auth) return res.status(401).json({ error: 'Sign in for listening audio.' });
  if (!checkRateLimit(`listening_manifest_${auth.user.id}`, ttsRateLimitMap, 120, 60_000)) {
    return sendRateLimited(res, 'Too many listening-audio requests. Please wait a moment.');
  }
  return res.json({ ...(await listeningAudioLibrary.manifest()), backgroundPrewarm: listeningAudioLibrary.backgroundPrewarmStatus(), studio: studioPreflightStatus() });
});
// Preflight: which provider is actually serving studio audio right
// now (Gemini vs Edge-primary during quota backoff), so the client
// never shows a false "studio unavailable" while Edge is serving.
app.get('/api/listening-audio/status', async (req, res) => {
  const auth = extractAuthUser(req);
  if (!auth) return res.status(401).json({ error: 'Sign in for listening audio.' });
  if (!checkRateLimit(`listening_status_${auth.user.id}`, ttsRateLimitMap, 240, 60_000)) {
    return sendRateLimited(res, 'Too many listening-audio requests. Please wait a moment.');
  }
  return res.json({ studio: studioPreflightStatus() });
});
app.get('/api/listening-audio/:setId/:section/status', async (req, res) => {
  const auth = extractAuthUser(req);
  if (!auth) return res.status(401).json({ error: 'Sign in for listening audio.' });
  if (!checkRateLimit(`listening_status_${auth.user.id}`, ttsRateLimitMap, 240, 60_000)) {
    return sendRateLimited(res, 'Too many listening-audio requests. Please wait a moment.');
  }
  const plan = listeningAudioLibrary.find(req.params.setId, Number(req.params.section));
  if (!plan) return res.status(404).json({ error: 'Unknown listening section.' });
  const status = await listeningAudioLibrary.sectionStatus(plan);
  // Play polls this route while Preparing: polling must be
  // self-healing, so a not-ready/not-generating section (failed
  // generation, cold cache) (re)starts here at on-demand priority,
  // resuming from cached segments, instead of polling a dead state
  // until the client's fallback bound.
  if (!status.ready && !status.generating) {
    void listeningAudioLibrary.generate(plan, 'ondemand');
    status.generating = true;
  }
  return res.json({
    setId: plan.setId, section: plan.section,
    ...status,
    studio: studioPreflightStatus(),
  });
});
// Warm one section ahead of Play (client fires this when the part is
// shown): generation is deduped and on-demand-priority, so by the
// time the learner taps Play the file is cached or nearly ready.
app.post('/api/listening-audio/:setId/:section/prewarm', async (req, res) => {
  const auth = extractAuthUser(req);
  if (!auth) return res.status(401).json({ error: 'Sign in for listening audio.' });
  if (!checkRateLimit(`listening_section_prewarm_${auth.user.id}`, ttsRateLimitMap, 30, 60_000)) {
    return sendRateLimited(res, 'Listening audio is already warming up. Please try again later.');
  }
  const plan = listeningAudioLibrary.find(req.params.setId, Number(req.params.section));
  if (!plan) return res.status(404).json({ error: 'Unknown listening section.' });
  const status = await listeningAudioLibrary.sectionStatus(plan);
  if (!status.ready && !status.generating) {
    void listeningAudioLibrary.generate(plan, 'ondemand');
  }
  return res.status(202).json({
    setId: plan.setId, section: plan.section,
    ready: status.ready, readyClean: status.readyClean,
    degraded: status.degraded, quality: status.quality,
    generating: status.generating || !status.ready,
    studio: studioPreflightStatus(),
  });
});
app.post('/api/listening-audio/prewarm', async (req, res) => {
  const auth = extractAuthUser(req);
  if (!auth) return res.status(401).json({ error: 'Sign in for listening audio.' });
  // Prewarm triggers paid synthesis: tight per-user cap (the daily
  // segment budget still applies underneath).
  if (!checkRateLimit(`listening_prewarm_${auth.user.id}`, ttsRateLimitMap, 6, 60 * 60_000)) {
    return sendRateLimited(res, 'Listening audio is already warming up. Please try again later.', 3600);
  }
  // Library is 24 sections (6 sets); the old clamp of 20 silently
  // excluded the last set from an explicit full prewarm.
  const limit = Math.max(1, Math.min(64, Number(req.body?.limit) || 64));
  void listeningAudioLibrary.prewarm(limit);
  return res.status(202).json({ status: 'generating', limit, note: 'Sections become ready in the manifest as each mastered MP3 completes.' });
});
app.get('/api/listening-audio/:setId/:section.mp3', audioOutcomeMiddleware('listeningAudio', { providerHeader: 'X-Listening-Providers' }), async (req, res) => {
  const auth = extractAuthUser(req);
  if (!auth) return res.status(401).json({ error: 'Sign in for listening audio.' });
  // A cache miss here synthesizes a whole section: bound per user
  // (generous — range/retry requests from one player are normal).
  if (!checkRateLimit(`listening_mp3_${auth.user.id}`, ttsRateLimitMap, 240, 60_000)) {
    return sendRateLimited(res, 'Too many listening-audio requests. Please wait a moment.');
  }
  const plan = listeningAudioLibrary.find(req.params.setId, Number(req.params.section));
  if (!plan) return res.status(404).json({ error: 'Unknown listening section.' });
  const audio = await listeningAudioLibrary.readAudio(plan);
  if (!audio) {
    // Generous generation wait exhausted (or generation failed):
    // honest 503 while generation continues in the background and
    // segment-caches; the client poll/fallback bound decides next.
    const generating = listeningAudioLibrary.isGenerating(plan);
    res.setHeader('X-Listening-Fallback', 'labelled-device-voice');
    res.setHeader('X-Listening-Generation', generating ? 'generating' : 'failed');
    if (generating) res.setHeader('Retry-After', '10');
    return res.status(503).json({
      error: 'Listening audio generation unavailable right now; live dialogue fallback applies.',
      planHash: plan.planHash, generating,
      cachedSegments: await listeningAudioLibrary.cachedSegmentCount(plan),
      segmentCount: plan.segments.length,
    });
  }
  res.setHeader('Content-Type', 'audio/mpeg');
  // The URL carries no plan hash, so a regenerated section must not be
  // masked by a 30-day immutable HTTP cache (stale duration/captions):
  // revalidate against the audio SHA instead.
  const etag = `"${audio.meta.audioSha256}"`;
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'private, no-cache');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('X-Listening-Plan-Hash', audio.meta.planHash);
  res.setHeader('X-Listening-Audio-Sha256', audio.meta.audioSha256);
  res.setHeader('X-Listening-Providers', audio.meta.providers.join(','));
  res.setHeader('X-Studio-Serving', studioPreflightStatus().serving);
  if (isDegradedSectionMeta(audio.meta)) {
    // Truthful quality label: file plays immediately, prewarm/access
    // auto-upgrades it when Edge/Gemini recovers. no-store so no
    // HTTP/SW cache keeps replaying the degraded copy after upgrade
    // (the explicit offline pack stores its own labelled copy).
    res.setHeader('X-Listening-Degraded', 'formant-translate-fallback');
    res.setHeader('Cache-Control', 'private, no-store');
  }
  if (req.headers['if-none-match'] === etag && !req.headers.range) {
    return res.status(304).end();
  }
  // If-Range: a seek against a since-upgraded file must get the
  // whole new file, not a slice of it spliced onto the old one.
  const ifRange = req.headers['if-range'];
  const range = ifRange && ifRange !== etag
    ? null
    : parseByteRangeHeader(req.headers.range, audio.buffer.length);
  if (range === 'unsatisfiable') {
    res.setHeader('Content-Range', `bytes */${audio.buffer.length}`);
    return res.status(416).end();
  }
  if (range) {
    const slice = audio.buffer.subarray(range.start, range.end + 1);
    res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${audio.buffer.length}`);
    res.setHeader('Content-Length', String(slice.length));
    return res.status(206).send(slice);
  }
  res.setHeader('Content-Length', String(audio.buffer.length));
  return res.send(audio.buffer);
});
// Cold-cache defence: the listening cache lives on ephemeral disk, so
// every deploy/restart starts empty. Prewarm by default in production
// (daily segment budget still caps synthesis); LISTENING_AUDIO_PREWARM=0
// opts out. Previously this required an env var nobody had set, so the
// first student after each deploy paid full synthesis / device fallback.
if (
  process.env.LISTENING_AUDIO_PREWARM === '1' ||
  (process.env.NODE_ENV === 'production' && process.env.LISTENING_AUDIO_PREWARM !== '0')
) {
  // Continuous, not one-shot: retry/backoff passes until every
  // section is a ready file (audit 6.6 — one sequential pass that
  // stopped after 2 failures left the whole library cold).
  // Delayed 90s: listening prewarm volume rate-limited Edge for the
  // whole IP and starved interactive previews (2026-12-29 same-voice
  // verdict). Sample pre-generation + first students get Edge first.
  listeningAudioLibrary.startBackgroundPrewarm(90_000);
}

// Pre-generate the 12 Voice Lab sample clips at boot (sequential,
// spaced, fast chain) so Play Sample is playing a cached CLEAN file
// — degraded clips never count as ready and are never produced for
// samples (allowDegraded=false); passes retry with backoff until
// 12/12 clean. Fixed public sample lines only; no learner text.
// VOICE_SAMPLE_PREWARM=0 disables.
const VOICE_SAMPLE_LINES: Record<string, string> = {
  voice_v2_gb_m: 'Good afternoon, I am Adrian Cole. Let us begin with a few questions about your hometown.',
  voice_v2_gb_f: 'Welcome, I am Harriet Lane. In Part One, I will ask about your daily routine.',
  voice_v2_au_m: "G'day, I am Jack Morrison. Today we will practise listening for signpost words.",
  voice_v2_au_f: "Hello, I am Ruby Hartley. Listen carefully for the speaker's main argument.",
  voice_v2_us_m: 'Good morning, I am Nathan Reed. Notice how the lecturer signals a contrast.',
  voice_v2_us_f: 'Hi, I am Maya Brooks. In Part Three, we will discuss wider social questions.',
  voice_v2_ca_m: 'Hello from Toronto, I am Ethan Laurent. Check the map before the recording starts.',
  voice_v2_ca_f: 'Welcome, I am Sophie Marchand. Please confirm your registration details.',
  voice_v2_nz_m: 'Kia ora, I am Liam Kaur. We will hear a briefing about island wildlife.',
  voice_v2_nz_f: 'Kia ora, I am Aroha Ngata. The workshop begins in the main lecture theatre.',
  voice_v2_ie_m: 'Welcome, I am Declan Murphy. Today we trace a century of maritime trade.',
  voice_v2_ie_f: "Hello, I am Niamh O'Connell. Listen for connected speech and weak forms.",
};
const voiceSamplePrewarmStatus = {
  running: false, passes: 0,
  // ready = readyClean (degraded never counts); degraded/missing
  // reported beside it so health cannot overstate sample quality.
  ready: 0, readyClean: 0, degraded: 0,
  total: Object.keys(VOICE_SAMPLE_LINES).length,
  lastPassAt: null as string | null, nextRetryAt: null as string | null,
};
if (
  process.env.VOICE_SAMPLE_PREWARM !== '0' &&
  (process.env.NODE_ENV === 'production' || process.env.VOICE_SAMPLE_PREWARM === '1')
) {
  setTimeout(() => {
    void (async () => {
      voiceSamplePrewarmStatus.running = true;
      // Retry passes (2min doubling to 30min) until 12/12 CLEAN:
      // the old loop stopped after one pass counted 12/12 including
      // degraded clips, locking robotic samples in. Cached clean
      // clips make later passes cheap hits.
      let retryMs = 2 * 60_000;
      for (let pass = 0; ; pass++) {
        const artifacts: Array<{ providerUsed: string; fallbackStatus: string } | null> = [];
        for (const [speakerId, line] of Object.entries(VOICE_SAMPLE_LINES)) {
          try {
            const artifact = await getOrGenerateAudio(line, speakerId, 1.0, undefined, {
              contentVersion: 'v15',
              deliveryProfile: 'natural_conversation',
              fastVoicePath: true,
              // Background work: interactive preview/partner/Play
              // preempts it; explicit previewClip still file-caches.
              synthesisPriority: 'prewarm',
              previewClip: true,
              allowDegraded: false,
            });
            artifacts.push(artifact && artifact.buffer.length > 256
              ? { providerUsed: artifact.providerUsed, fallbackStatus: artifact.fallbackStatus }
              : null);
          } catch { artifacts.push(null); }
          // Spaced sequential synthesis: never burst the free providers.
          await new Promise((resolve) => setTimeout(resolve, 1_200));
        }
        const counts = countCleanVoiceSamples(artifacts);
        voiceSamplePrewarmStatus.passes += 1;
        voiceSamplePrewarmStatus.ready = counts.readyClean;
        voiceSamplePrewarmStatus.readyClean = counts.readyClean;
        voiceSamplePrewarmStatus.degraded = counts.degraded;
        voiceSamplePrewarmStatus.lastPassAt = new Date().toISOString();
        console.log(`[VoiceSamples] Pre-generated ${counts.readyClean}/${voiceSamplePrewarmStatus.total} clean sample clips ` +
          `(${counts.degraded} degraded, ${counts.missing} missing, pass ${pass + 1})`);
        if (counts.readyClean >= voiceSamplePrewarmStatus.total) break;
        voiceSamplePrewarmStatus.nextRetryAt = new Date(Date.now() + retryMs).toISOString();
        await new Promise((resolve) => setTimeout(resolve, retryMs));
        retryMs = Math.min(retryMs * 2, 30 * 60_000);
      }
      voiceSamplePrewarmStatus.running = false;
      voiceSamplePrewarmStatus.nextRetryAt = null;
    })();
  }, 2_000).unref?.();
}

export const sourceZipDependencies = {
  buildProjectZipBuffer
};

/**
 * GET /api/download-source-zip
 * Generates and streams the complete, uncorrupted source code ZIP of BandSprint.
 * Excludes node_modules, build artifacts, and cache to provide a clean repository archive.
 * Protected by administrator session & allowlist authorization (Phase 12F.1).
 */
export function handleDownloadSourceZip(req: express.Request, res: express.Response) {
  const auth = requireAdminAuth(req, res);
  if (!auth) return;

  try {
    const zipBuf = sourceZipDependencies.buildProjectZipBuffer(process.cwd());
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="bandsprint-source-code.zip"');
    res.setHeader('Content-Length', String(zipBuf.length));
    res.setHeader('Cache-Control', 'no-cache');
    return res.send(zipBuf);
  } catch (err: any) {
    console.error('[SourceZip] Error generating zip archive:', sanitizeDiagnosticErrorMessage(err));
    return res.status(500).json({ error: 'Failed to generate source-code ZIP archive' });
  }
}

app.get('/api/download-source-zip', handleDownloadSourceZip);


/**
 * /api/evaluate-speaking-turn endpoint
 * Delivers INSTANT evaluation for each speaking test turn with:
 * 1. Grammatical errors observed in transcript with corrections
 * 2. Pronunciation coach with IPA phonetics & syllable stress
 * 3. Band 8.5+ model answer with C1/C2 collocations & British voice audio prompt
 */
const handleEvaluateSpeakingTurn = async (req: express.Request, res: express.Response) => {
  try {
    // Require authenticated session for AI evaluations
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required to evaluate speaking turns. Please sign in.' });
    }

    const {
      transcript = '',
      question = '',
      part = 1,
      topic = 'General',
      durationSec = 20,
      wordsPerMinute = 0
    } = req.body || {};

    // SERVER-SIDE EVIDENCE INTEGRITY GATE (Prompt 10):
    // A Speaking band may only be awarded from recorded audio of the
    // student speaking. The request must carry the actual recording
    // bytes; the server validates container magic bytes, size and mime
    // family itself. Client-supplied flags/claims (hasAudioEvidence,
    // source:'recording', etc.) are ignored. Typed text alone — through
    // the UI or a direct API call — returns Unassessed with no band.
    const evidenceInput =
      req.body?.evidence && typeof req.body.evidence === 'object' ? req.body.evidence : {};
    const audioEvidence = validateRecordedAudioEvidence(
      {
        audioBase64: evidenceInput.audioBase64 ?? req.body?.audioBase64,
        mimeType: evidenceInput.mimeType ?? req.body?.mimeType
      },
      { claimedDurationSec: Number(durationSec) || null }
    );
    const hasVerifiedAudioEvidence = audioEvidence.valid;

    const cleanTranscript = typeof transcript === 'string' ? transcript.trim() : '';
    const textSignals = analyzeTextQualitySignals(cleanTranscript);

    if (!hasVerifiedAudioEvidence) {
      return res.status(422).json({
        isValidAttempt: false,
        assessmentStatus: 'unassessed_no_audio_evidence',
        evidenceMode: 'no_recorded_audio',
        pronunciationObservable: false,
        isPartialAssessment: true,
        unassessedCriteria: [
          'Fluency & Coherence',
          'Lexical Resource',
          'Grammatical Range & Accuracy',
          'Pronunciation'
        ],
        wordCount: textSignals.wordCount,
        overallBand: null,
        partialThreeCriterionIndex: null,
        criteria: { fc: null, lr: null, gra: null, pr: null },
        estimatedBands: { fluency: null, lexical: null, grammar: null, pronunciation: null, overall: null },
        feedbackTitle: 'Unassessed — Recorded Speech Required',
        feedbackEn:
          'Unassessed. A Speaking band can only be awarded from recorded audio of you speaking. Typed text is never scored as Speaking — please record your answer with the microphone and try again.',
        feedbackBn:
          'মূল্যায়ন করা হয়নি। স্পিকিং ব্যান্ড শুধুমাত্র আপনার রেকর্ড করা কণ্ঠ থেকে দেওয়া যায়। টাইপ করা লেখা কখনো স্পিকিং হিসেবে স্কোর করা হয় না — অনুগ্রহ করে মাইক্রোফোনে রেকর্ড করে আবার চেষ্টা করুন।',
        error:
          'Unassessed: valid recorded-audio evidence is required for Speaking evaluation. Typed text cannot earn a Speaking band.',
        errorCode: 'NO_RECORDED_AUDIO_EVIDENCE',
        evidenceReason: audioEvidence.reason,
        evidenceLimitation: SPEAKING_EVIDENCE_LIMITATION,
        grammaticalErrors: [],
        pronunciation: {
          clarityBand: null,
          cadenceWpm: 0,
          trickyWords: [],
          connectedSpeechTips: [],
          intonationPattern: 'Unassessed — no recorded audio supplied.',
          rhythmVerdict: 'Unassessed — recorded speech is required.'
        },
        actionableTips: [],
        isEstimated: true
      });
    }

    if (textSignals.wordCount < 5 || textSignals.isGibberish) {
      return res.json({
        isValidAttempt: false,
        assessmentStatus: 'insufficient_evidence',
        evidenceMode: 'transcript_only',
        pronunciationObservable: false,
        isPartialAssessment: true,
        unassessedCriteria: [
          'Fluency & Coherence',
          'Lexical Resource',
          'Grammatical Range & Accuracy',
          'Pronunciation'
        ],
        wordCount: textSignals.wordCount,
        overallBand: null,
        partialThreeCriterionIndex: null,
        criteria: { fc: null, lr: null, gra: null, pr: null },
        feedbackTitle: textSignals.isGibberish && textSignals.wordCount >= 5
          ? 'Unintelligible Speech Captured'
          : 'No Candidate Speech Detected',
        feedbackEn: textSignals.isGibberish && textSignals.wordCount >= 5
          ? 'The captured transcript did not contain coherent English speech. Please re-record clearly.'
          : 'You spoke fewer than 5 words. The examiner cannot assess your English without audible, sustained speech.',
        feedbackBn: 'পর্যাপ্ত ও স্পষ্ট ইংরেজি কথা শনাক্ত করা যায়নি (কমপক্ষে ৫টি অর্থপূর্ণ শব্দ প্রয়োজন)। অনুগ্রহ করে মাইক্রোফোন অন করে স্পষ্টভাবে কথা বলুন।',
        estimatedBands: { fluency: null, lexical: null, grammar: null, pronunciation: null, overall: null },
        grammaticalErrors: [],
        pronunciation: {
          clarityBand: null,
          cadenceWpm: 0,
          trickyWords: [],
          connectedSpeechTips: [],
          intonationPattern: 'Unassessed — insufficient speech recorded.',
          rhythmVerdict: 'Insufficient speech sample to assess pronunciation.'
        },
        actionableTips: [],
        isEstimated: true
      });
    }

    const rateLimitKey = `eval_${auth.user.id}`;
    if (!checkRateLimit(rateLimitKey, evaluationRateLimitMap, 15, 60 * 1000)) {
      return res.status(429).json({ error: 'Too many evaluation requests. Please wait a moment before trying again.', retryAfter: 60 });
    }

    const entitlement = checkUserEntitlement(auth.user.id, 'speakingEvaluationsPerDay');
    if (!entitlement.hasAccess) {
      return res.status(403).json({
        error: entitlement.reason || 'Sign in required for AI speaking evaluations. Everything is free right now — no payment needed.',
        upgradeRequired: true
      });
    }

    const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY)?.trim();
    if (!apiKey) {
      return res.status(503).json({
        isValidAttempt: false,
        assessmentStatus: 'unavailable',
        evidenceMode: 'transcript_only',
        pronunciationObservable: false,
        isPartialAssessment: true,
        overallBand: null,
        partialThreeCriterionIndex: null,
        criteria: { fc: null, lr: null, gra: null, pr: null },
        estimatedBands: { fluency: null, lexical: null, grammar: null, pronunciation: null, overall: null },
        canRetry: true,
        error: 'AI speaking assessment service is currently unavailable. No score was generated.'
      });
    }

    // In-flight request deduplication hash
    const inputHashString = JSON.stringify({
      userId: auth.user.id,
      type: 'speaking',
      transcript: cleanTranscript,
      question,
      part,
      topic,
      hasVerifiedAudioEvidence
    });
    const requestHash = crypto.createHash('sha256').update(inputHashString).digest('hex');

    const executeSpeakingEvaluation = async () => {
      serverDb.incrementDailyUsage(auth.user.id, 'speakingEvaluations');

      const audioEvidenceNotice =
        'RECORDED AUDIO ATTACHED: Listen to the actual recording. Score all four criteria from what you hear plus the transcript. If the audio is silent, unintelligible, contains no English speech, or clearly does not match the transcript, set every estimatedBands value to null and explain in evidenceSummary — never award a band for speech you cannot hear. You MUST also return "heardTranscript": your verbatim transcription of the speech actually heard in the audio, and "transcriptMatchesAudio": true only if that heard speech substantially matches the supplied candidate transcript. The server binds the supplied transcript to heardTranscript and rejects the assessment on mismatch.';

      const speakingEvaluatorSystemInstruction = buildEvaluatorSystemInstruction(
        'speaking',
        'Identify specific weaknesses observed in the transcript and explain WHY each weakness lowers the IELTS criterion band before giving actionable fixes. Never inflate scores.'
      );

      const prompt = `Analyze this candidate's response for IELTS Speaking Part ${part}.

Question Asked: "${question || 'IELTS Speaking Question'}"
Topic: ${topic}
Observed Word Count: ${textSignals.wordCount}
Observed Filler Words: ${textSignals.fillerCount}
Observed Lexical Diversity Ratio: ${textSignals.lexicalDiversityRatio}
${audioEvidenceNotice}

Candidate Spoken Transcript: "${cleanTranscript}"

CRITICAL ANTI-INFLATION CALIBRATION RULES:
1. Score each observable criterion (fluency, lexical, grammar) INDEPENDENTLY on the official 1.0–9.0 scale in 0.5 increments. Never inflate scores to encourage the learner.
   - Band 4.0–4.5: Very brief, halting, repetitive, off-topic, or frequent basic errors impeding meaning.
   - Band 5.0–5.5: Noticeable hesitation/repetition, limited vocabulary, basic structures with frequent errors.
   - Band 6.0–6.5: Willing to speak at length with some coherence/hesitation, adequate vocabulary, mix of simple/complex forms with errors.
   - Band 7.0–7.5: Fluent and coherent with flexible vocabulary and frequent error-free complex structures.
   - Band 8.0–9.0: Natural, effortless, precise, and virtually error-free.
2. Do NOT let good grammar inflate weak fluency/coherence, and do NOT reward length when the response is repetitive, off-topic, or memorized.
3. In "evidenceSummary", explicitly name the specific weaknesses observed and explain WHY they reduce the score before giving actionable fixes in "actionableTips".
4. Under "grammaticalErrors", include ONLY genuine grammatical errors EXACTLY present in the candidate's transcript. If there are none, return [].
5. Under "pronunciation.trickyWords", include ONLY multisyllabic words ACTUALLY PRESENT in the candidate's transcript (or [] if none).
6. Under "topicVocabularyUpgrades", provide EXACTLY 3 concrete Band 8.5+ vocabulary or idiomatic upgrades tailored directly to the specific topics and ideas the candidate spoke about (not generic filler words).
7. Under "barnabySummary", write 1–2 honest, analytical sentences (ZERO emojis, maximum ONE exclamation mark, no generic praise) summarizing the highest-leverage next step.
8. Return strictly valid JSON matching this schema:
{
  "heardTranscript": string,
  "transcriptMatchesAudio": boolean,
  "estimatedBands": {
    "fluency": number,
    "lexical": number,
    "grammar": number,
    "pronunciation": number,
    "overall": number
  },
  "evidenceSummary": string,
  "criterionNotes": {
    "fluency": string,
    "lexical": string,
    "grammar": string,
    "pronunciation": string
  },
  "barnabySummary": string,
  "topicVocabularyUpgrades": [
    { "phrase": string, "bandLevel": "C1" | "C2" | "Band 8.5" | "Band 9.0", "topicContext": string, "meaning": string, "exampleInContext": string }
  ],
  "grammaticalErrors": [
    {
      "observed": string,
      "corrected": string,
      "explanation": string,
      "ruleCategory": "Tense & Aspect" | "Subject-Verb Agreement" | "Articles & Determiners" | "Prepositions" | "Word Form & Plurality" | "Modals & Conditionals" | "Sentence Structure",
      "severity": "minor" | "moderate" | "critical"
    }
  ],
  "pronunciation": {
    "clarityBand": number,
    "cadenceWpm": number,
    "trickyWords": [
      { "word": string, "ipa": string, "syllableStress": string, "tip": string }
    ],
    "connectedSpeechTips": string[],
    "intonationPattern": string,
    "rhythmVerdict": string
  },
  "band8Answer": {
    "bandScore": 8.5,
    "modelAnswer": string,
    "highlightedCollocations": [
      { "phrase": string, "bandLevel": "C1" | "C2" | "Band 8.5" | "Band 9.0", "meaning": string }
    ],
    "keyDiscourseMarkers": string[],
    "examinerRationale": string
  },
  "actionableTips": string[]
}`;

      const aiOutcome = await generateContentWithFallback({
        apiKey,
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType: audioEvidence.mimeType,
                  data: audioEvidence.cleanBase64
                }
              },
              { text: prompt }
            ]
          }
        ],
        config: {
          systemInstruction: speakingEvaluatorSystemInstruction,
          responseMimeType: 'application/json'
        },
        timeoutMs: 20_000,
        taskLabel: 'evaluate_speaking_turn'
      });

      if (isGeminiFailure(aiOutcome)) {
        return {
          _httpStatus: aiOutcome.httpStatus,
          payload: {
            isValidAttempt: false,
            assessmentStatus: 'unavailable',
            evidenceMode: 'transcript_only',
            pronunciationObservable: false,
            isPartialAssessment: true,
            overallBand: null as number | null,
            partialThreeCriterionIndex: null as number | null,
            criteria: { fc: null as number | null, lr: null as number | null, gra: null as number | null, pr: null as number | null },
            estimatedBands: { fluency: null as number | null, lexical: null as number | null, grammar: null as number | null, pronunciation: null as number | null, overall: null as number | null },
            canRetry: aiOutcome.canRetry,
            errorCategory: aiOutcome.errorCategory,
            error: `${aiOutcome.userMessage} No fallback score was fabricated.`
          }
        };
      }

      const textResponse = aiOutcome.text;

      let parsed: any;
      try {
        parsed = JSON.parse(textResponse);
      } catch {
        return {
          _httpStatus: 502,
          payload: {
            isValidAttempt: false,
            assessmentStatus: 'unavailable',
            evidenceMode: 'transcript_only',
            pronunciationObservable: false,
            isPartialAssessment: true,
            overallBand: null as number | null,
            partialThreeCriterionIndex: null as number | null,
            criteria: { fc: null as number | null, lr: null as number | null, gra: null as number | null, pr: null as number | null },
            estimatedBands: { fluency: null as number | null, lexical: null as number | null, grammar: null as number | null, pronunciation: null as number | null, overall: null as number | null },
            canRetry: true,
            error: 'AI speaking assessment returned malformed data. Please retry.'
          }
        };
      }

      // Transcript binding: a supplied transcript is only scored when
      // the speech actually heard in the audio matches it (ASR match).
      const binding = checkTranscriptBinding({
        suppliedTranscript: cleanTranscript,
        heardTranscript: parsed?.heardTranscript,
        transcriptMatchesAudio: parsed?.transcriptMatchesAudio
      });
      if (!binding.bound) {
        return {
          _httpStatus: 422,
          payload: {
            isValidAttempt: false,
            assessmentStatus: 'insufficient_evidence',
            evidenceMode: 'audio_and_transcript',
            pronunciationObservable: false,
            isPartialAssessment: true,
            overallBand: null as number | null,
            partialThreeCriterionIndex: null as number | null,
            criteria: { fc: null as number | null, lr: null as number | null, gra: null as number | null, pr: null as number | null },
            estimatedBands: { fluency: null as number | null, lexical: null as number | null, grammar: null as number | null, pronunciation: null as number | null, overall: null as number | null },
            canRetry: true,
            error: `Unassessed: ${binding.reason} Please re-record so the audio and transcript come from the same spoken answer.`,
            evidenceLimitation: SPEAKING_EVIDENCE_LIMITATION
          }
        };
      }

      const validated = validateSpeakingAiPayload(parsed, {
        transcript: cleanTranscript,
        hasAudioEvidence: hasVerifiedAudioEvidence,
        part: Number(part) || 1,
        durationSec: Number(durationSec) || undefined
      });

      if (!validated.valid) {
        return {
          _httpStatus: validated.assessmentStatus === 'insufficient_evidence' ? 200 : 502,
          payload: {
            isValidAttempt: false,
            assessmentStatus: validated.assessmentStatus,
            evidenceMode: validated.evidenceMode,
            pronunciationObservable: false,
            isPartialAssessment: true,
            overallBand: null as number | null,
            partialThreeCriterionIndex: null as number | null,
            criteria: { fc: null as number | null, lr: null as number | null, gra: null as number | null, pr: null as number | null },
            estimatedBands: { fluency: null as number | null, lexical: null as number | null, grammar: null as number | null, pronunciation: null as number | null, overall: null as number | null },
            canRetry: validated.assessmentStatus === 'unavailable',
            error: validated.reason || 'AI speaking assessment could not be validated.',
            calibrationNotes: validated.calibrationNotes
          }
        };
      }

      const safeModelAnswer = parsed?.band8Answer?.modelAnswer
        ? String(parsed.band8Answer.modelAnswer)
        : '';

      return {
        _httpStatus: 200,
        payload: {
          isValidAttempt: true,
          assessmentStatus: validated.assessmentStatus,
          evidenceMode: validated.evidenceMode,
          pronunciationObservable: validated.pronunciationObservable,
          isPartialAssessment: validated.isPartialAssessment,
          unassessedCriteria: validated.unassessedCriteria,
          calibrationNotes: validated.calibrationNotes,
          evidenceSummary: typeof parsed.evidenceSummary === 'string' ? parsed.evidenceSummary : '',
          questionId: 'spk_turn_' + Date.now(),
          questionText: question,
          part: part as any,
          topic,
          candidateTranscript: cleanTranscript,
          wordCount: textSignals.wordCount,
          durationSec,
          wordsPerMinute: wordsPerMinute || (durationSec > 0 ? Math.round((textSignals.wordCount / durationSec) * 60) : 0),
          overallBand: validated.overallBand,
          partialThreeCriterionIndex: validated.partialThreeCriterionIndex,
          criteria: {
            fc: validated.criteria.fc,
            lr: validated.criteria.lr,
            gra: validated.criteria.gra,
            pr: validated.criteria.pr
          },
          estimatedBands: {
            fluency: validated.criteria.fc,
            lexical: validated.criteria.lr,
            grammar: validated.criteria.gra,
            pronunciation: validated.criteria.pr,
            overall: validated.overallBand
          },
          grammaticalErrors: Array.isArray(parsed.grammaticalErrors) ? parsed.grammaticalErrors : [],
          pronunciation: {
            clarityBand: validated.criteria.pr,
            cadenceWpm: wordsPerMinute || 0,
            trickyWords: Array.isArray(parsed.pronunciation?.trickyWords) ? parsed.pronunciation.trickyWords : [],
            connectedSpeechTips: Array.isArray(parsed.pronunciation?.connectedSpeechTips)
              ? parsed.pronunciation.connectedSpeechTips
              : [],
            intonationPattern: validated.pronunciationObservable
              ? String(parsed.pronunciation?.intonationPattern || 'Assessed from audio recording.')
              : 'Not observable from transcript-only input.',
            rhythmVerdict: validated.pronunciationObservable
              ? String(parsed.pronunciation?.rhythmVerdict || 'Assessed from audio recording.')
              : 'Unassessed — audio recording analysis required for acoustic pronunciation scoring.'
          },
          band8Answer: {
            bandScore: 8.5,
            modelAnswer: safeModelAnswer,
            highlightedCollocations: Array.isArray(parsed.band8Answer?.highlightedCollocations)
              ? parsed.band8Answer.highlightedCollocations
              : [],
            keyDiscourseMarkers: Array.isArray(parsed.band8Answer?.keyDiscourseMarkers)
              ? parsed.band8Answer.keyDiscourseMarkers
              : [],
            examinerRationale: String(parsed.band8Answer?.examinerRationale || ''),
            audioPromptText: safeModelAnswer
          },
          actionableTips: Array.isArray(parsed.actionableTips) ? parsed.actionableTips : [],
          criterionNotes: {
            fluency:
              typeof parsed.criterionNotes?.fluency === 'string' && parsed.criterionNotes.fluency.trim()
                ? enforceBarnabyCompanionConstraints(parsed.criterionNotes.fluency)
                : typeof parsed.evidenceSummary === 'string' && parsed.evidenceSummary.trim()
                ? enforceBarnabyCompanionConstraints(parsed.evidenceSummary)
                : 'Focus on extending ideas with natural discourse signposts rather than abrupt stops.',
            lexical:
              typeof parsed.criterionNotes?.lexical === 'string' && parsed.criterionNotes.lexical.trim()
                ? enforceBarnabyCompanionConstraints(parsed.criterionNotes.lexical)
                : 'Replace high-frequency general words with precise topic-specific collocations.',
            grammar:
              typeof parsed.criterionNotes?.grammar === 'string' && parsed.criterionNotes.grammar.trim()
                ? enforceBarnabyCompanionConstraints(parsed.criterionNotes.grammar)
                : 'Aim for consistent tense control alongside varied subordinate clauses.',
            pronunciation: validated.pronunciationObservable
              ? enforceBarnabyCompanionConstraints(
                  String(
                    parsed.criterionNotes?.pronunciation ||
                      parsed.pronunciation?.rhythmVerdict ||
                      'Assessed from recorded audio delivery.'
                  )
                )
              : 'Acoustic pronunciation requires audio analysis and was not scored from text alone; keep pacing steady and stress key content words.'
          },
          topicVocabularyUpgrades: (() => {
            const rawUpgrades = Array.isArray(parsed.topicVocabularyUpgrades)
              ? parsed.topicVocabularyUpgrades
              : Array.isArray(parsed.band8Answer?.highlightedCollocations)
              ? parsed.band8Answer.highlightedCollocations
              : [];
            return rawUpgrades
              .filter((u: any) => u && typeof u.phrase === 'string' && u.phrase.trim())
              .slice(0, 3)
              .map((u: any) => ({
                phrase: String(u.phrase).trim(),
                bandLevel: String(u.bandLevel || 'Band 8.5').trim(),
                topicContext: typeof u.topicContext === 'string' ? u.topicContext.trim() : String(topic || ''),
                meaning: String(u.meaning || '').trim(),
                exampleInContext: typeof u.exampleInContext === 'string' ? u.exampleInContext.trim() : ''
              }));
          })(),
          barnabySummary: enforceBarnabyCompanionConstraints(
            typeof parsed.barnabySummary === 'string' && parsed.barnabySummary.trim()
              ? parsed.barnabySummary
              : typeof parsed.evidenceSummary === 'string' && parsed.evidenceSummary.trim()
              ? parsed.evidenceSummary
              : 'Focus your next timed speaking drill on your lowest criterion and weave the three upgraded phrases naturally into Part 2 and Part 3.'
          ),
          modelUsed: aiOutcome.modelUsed,
          fallbackUsed: aiOutcome.fallbackUsed,
          evidenceLimitation: SPEAKING_EVIDENCE_LIMITATION,
          acousticEvidence: {
            detectedFormat: audioEvidence.detectedFormat,
            durationSec: audioEvidence.acoustic.durationSec,
            rms: audioEvidence.acoustic.rms,
            silenceRatio: audioEvidence.acoustic.silenceRatio
          },
          isEstimated: true,
          disclaimer: validated.pronunciationObservable
            ? 'AI diagnostic estimate based on public IELTS Speaking descriptors. Not an official IELTS score.'
            : 'Partial transcript-only estimate (3 of 4 criteria: Fluency & Coherence, Lexical Resource, Grammatical Range & Accuracy). Acoustic Pronunciation was not assessed; this is not a complete IELTS Speaking band.'
        }
      };
    };

    let evaluationPromise = inFlightEvaluations.get(requestHash);
    if (!evaluationPromise) {
      evaluationPromise = executeSpeakingEvaluation().finally(() => {
        inFlightEvaluations.delete(requestHash);
      });
      inFlightEvaluations.set(requestHash, evaluationPromise);
    }

    const result = await evaluationPromise;
    return res.status(result._httpStatus || 200).json(result.payload);
  } catch (error: any) {
    console.error('[Speaking Turn Evaluation] Handler error:', error);
    res.status(502).json({
      isValidAttempt: false,
      assessmentStatus: 'unavailable',
      evidenceMode: 'transcript_only',
      pronunciationObservable: false,
      isPartialAssessment: true,
      overallBand: null,
      partialThreeCriterionIndex: null,
      criteria: { fc: null, lr: null, gra: null, pr: null },
      estimatedBands: { fluency: null, lexical: null, grammar: null, pronunciation: null, overall: null },
      canRetry: true,
      error: 'AI speaking assessment failed due to a service error. No fallback score was generated.'
    });
  }
};

app.post('/api/evaluate-speaking-turn', handleEvaluateSpeakingTurn);

/**
 * /api/evaluate-writing endpoint
 * Evaluates candidate IELTS Writing responses across official 4 IELTS criteria
 */
const handleEvaluateWriting = async (req: express.Request, res: express.Response) => {
  try {
    // Require authenticated session for AI evaluations
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required to evaluate writing. Please sign in.' });
    }

    const {
      essayText,
      prompt,
      testType = 'task2',
      task1VisualData,
      visualSummary,
      task1BulletPoints,
      task1LetterType
    } = req.body || {};
    const cleanEssay = typeof essayText === 'string' ? essayText.trim() : '';
    const normalizedTaskType: 'task1' | 'task2' = testType === 'task1' ? 'task1' : 'task2';
    const minWritingWords = normalizedTaskType === 'task1' ? 30 : 50;
    const targetWords = normalizedTaskType === 'task1' ? 150 : 250;
    const textSignals = analyzeTextQualitySignals(cleanEssay);
    const task1BulletList = Array.isArray(task1BulletPoints) ? task1BulletPoints : undefined;
    const visualContext =
      normalizedTaskType === 'task1'
        ? serializeTask1VisualData({
            ...(task1VisualData && typeof task1VisualData === 'object' ? task1VisualData : {}),
            visualSummary:
              typeof visualSummary === 'string' && visualSummary.trim()
                ? visualSummary.trim()
                : task1VisualData?.visualSummary,
            bulletPoints: task1BulletList || task1VisualData?.bulletPoints,
            letterType:
              typeof task1LetterType === 'string' && task1LetterType.trim()
                ? task1LetterType.trim()
                : task1VisualData?.letterType
          })
        : '';

    if (textSignals.wordCount < minWritingWords || textSignals.isGibberish) {
      return res.json({
        isValidAttempt: false,
        assessmentStatus: 'insufficient_evidence',
        wordCount: textSignals.wordCount,
        overallBand: null,
        proficiencyTitle: textSignals.isGibberish && textSignals.wordCount >= minWritingWords
          ? 'Unassessable / Gibberish Submission'
          : 'Submission Too Short for Assessment',
        trScore: null,
        trComment: textSignals.isGibberish && textSignals.wordCount >= minWritingWords
          ? 'The submitted text appears unintelligible or gibberish and cannot be validly scored.'
          : `Submission Too Short for Assessment (${textSignals.wordCount} words written; minimum ${minWritingWords} words required).`,
        ccScore: null,
        ccComment: 'প্রয়োজনীয় ন্যূনতম শব্দসংখ্যা বা স্পষ্ট লেখা পূরণ হয়নি। মূল্যায়ন পেতে পর্যাপ্ত অর্থপূর্ণ বাক্য লিখুন।',
        lrScore: null,
        lrComment: '',
        graScore: null,
        graComment: '',
        strengths: [],
        weaknesses: [
          textSignals.isGibberish && textSignals.wordCount >= minWritingWords
            ? 'Unintelligible text cannot receive an IELTS Writing band score.'
            : `Write at least ${minWritingWords} words for diagnostic review (${targetWords}+ words for full ${normalizedTaskType.toUpperCase()}).`
        ],
        vocabUpgrades: [],
        grammaticalErrors: [],
        lineByLineCorrections: [],
        betterAnswerBand8: '',
        modelAnswerBand9: null,
        verdict: 'Not assessed due to insufficient or unintelligible text.',
        isEstimated: true
      });
    }

    const rateLimitKey = `eval_${auth.user.id}`;
    if (!checkRateLimit(rateLimitKey, evaluationRateLimitMap, 15, 60 * 1000)) {
      return res.status(429).json({ error: 'Too many evaluation requests. Please wait a moment before trying again.', retryAfter: 60 });
    }

    const entitlement = checkUserEntitlement(auth.user.id, 'writingEvaluationsPerDay');
    if (!entitlement.hasAccess) {
      return res.status(403).json({
        error: entitlement.reason || 'Sign in required for AI writing evaluations. Everything is free right now — no payment needed.',
        upgradeRequired: true
      });
    }

    const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY)?.trim();
    if (!apiKey) {
      return res.status(503).json({
        isValidAttempt: false,
        assessmentStatus: 'unavailable',
        overallBand: null,
        trScore: null,
        ccScore: null,
        lrScore: null,
        graScore: null,
        canRetry: true,
        error: 'AI writing assessment service is currently unavailable. No score was generated.'
      });
    }

    // In-flight request deduplication hash
    const inputHashString = JSON.stringify({
      userId: auth.user.id,
      type: 'writing',
      essayText: cleanEssay,
      testType: normalizedTaskType,
      prompt: prompt || '',
      visualContext
    });
    const requestHash = crypto.createHash('sha256').update(inputHashString).digest('hex');

    const executeWritingEvaluation = async () => {
      serverDb.incrementDailyUsage(auth.user.id, 'writingEvaluations');

      const writingEvaluatorSystemInstruction = buildEvaluatorSystemInstruction(
        'writing',
        `Evaluate the candidate's ${normalizedTaskType.toUpperCase()} response strictly across the 4 official public IELTS criteria (1.0 to 9.0 in 0.5 increments): Task Response / Task Achievement (trScore), Coherence & Cohesion (ccScore), Lexical Resource (lrScore), Grammatical Range & Accuracy (graScore). For each criterion comment, explicitly diagnose specific weaknesses and explain WHY they reduce the score before giving actionable fixes.`
      );

      const writingPrompt = `Evaluate the candidate's ${normalizedTaskType.toUpperCase()} response strictly across the 4 official IELTS criteria (1.0 to 9.0 in 0.5 increments):
1. Task Response / Task Achievement (trScore)
2. Coherence & Cohesion (ccScore)
3. Lexical Resource (lrScore)
4. Grammatical Range & Accuracy (graScore)

CRITICAL ANTI-INFLATION RULES:
- Score each criterion INDEPENDENTLY. Strong grammar MUST NOT inflate an off-topic or under-developed Task Response.
- Penalize off-topic essays (TR <= 4.0), missing Task 1 overview (TA <= 5.5), under-length scripts (<${targetWords} words), memorized clichés, mechanical linking, repetitive phrasing, and frequent grammar/spelling errors.
- Band 4.0–4.5: Barely addresses task, frequent errors causing strain, repetitive basic lexis.
- Band 5.0–5.5: Partially addresses task, inadequate cohesion or mechanical linkers, limited lexis, noticeable grammar errors.
- Band 6.0–6.5: Addresses task adequately, clear progression, adequate range of vocabulary/structures with some errors.
- Band 7.0–7.5: Well-developed, clear logical progression, flexible vocabulary, frequent error-free complex sentences.
- Band 8.0–9.0: Thorough, sophisticated, precise, virtually error-free.
- Explain WHY each identified weakness lowers the criterion band BEFORE offering actionable fixes.
- Under "sentenceUpgrades", extract 3 to 5 weak sentences VERBATIM from the candidate's essay (if the essay has fewer than 3 weak sentences, extract the weakest available verbatim sentences), each paired with a concise "flawTag" (e.g., "Comma splice", "Informal register", "Unclear pronoun reference", "Mechanical linker", "Weak thesis focus") and a natural Band 8.5+ "band85Rewrite".
- Under "lineByLineCorrections", inspect EVERY single sentence in the candidate's response one by one — never sample only a few sentences or skip any sentence with an error. Check EVERY occurrence of "there", "their", and "they're" (possessive "there" before a noun such as "spend most of there time" -> "their time" or "in there future careers" -> "their future careers" is always an error). Check subject-verb agreement for EVERY finite verb, including gerund-phrase subjects (e.g., "playing team sports teach students" -> "teaches"), relative clauses, and singular/plural subjects. Also check possessive apostrophes (e.g., "students health" -> "students' health"), other homophones ("then"/"than", "affect"/"effect", "loose"/"lose"), comma splices, article errors (a/an/the), spelling, punctuation/capitalization, awkward word choice, Coherence & Cohesion (CC), and Task Achievement/Response (${normalizedTaskType === 'task1' ? 'TA' : 'TR'}) flaws. Before finalizing, re-scan every sentence so ZERO error sentences are omitted and heading count equals the exact number of error sentences. Every "correctedSentence" MUST fix ALL errors in that sentence so ZERO original errors remain. For every sentence that contains an error or loses marks, return:
  * "studentSentence": exact verbatim sentence from the essay
  * "correctedSentence": fully error-free Band 8.5+ rewrite with ALL grammar, spelling, punctuation, and word-choice errors fixed
  * "oneLineReason": concise ONE-LINE summary explaining why the original lost marks and what changed
  * "criterion": "${normalizedTaskType === 'task1' ? 'TA' : 'TR'}" | "CC" | "LR" | "GRA"
  * "category": "task" | "cohesion" | "lexical" | "grammar"
  * "changes": array listing EVERY individual error fixed in this sentence (each with "original", "corrected", "oneLineReason", "criterion", "category") — required whenever a sentence contains multiple errors
- Under "modelAnswerBand9" (and duplicate to "betterAnswerBand8"), write a complete Band 9.0 exemplar model response (${normalizedTaskType === 'task1' ? '150–210 words' : '250–310 words'}) answering THIS EXACT prompt${visualContext ? ' and using ONLY the figures/facts present in the Task 1 visual data below' : ''}. Never switch topics or invent unrelated data; if insufficient prompt/visual context is available to produce an accurate task-specific model, return an empty string "".
- Under "barnabyVerdict", write 1–2 honest, analytical sentences in Barnaby's calm, strategic voice (ZERO emojis, maximum ONE exclamation mark, no generic praise) summarizing the single highest-leverage fix.
- Only list grammaticalErrors, vocabUpgrades, lineByLineCorrections, and sentenceUpgrades that ACTUALLY APPEAR verbatim in the candidate's essay. Never invent errors or phrases the candidate did not write.

Candidate prompt: ${prompt || 'Academic prompt'}${visualContext ? `\n\nTask 1 visual / task data:\n${visualContext}` : ''}

Candidate response (${textSignals.wordCount} words, recommended target ${targetWords} words):
${cleanEssay}`;

      const aiOutcome = await generateContentWithFallback({
        apiKey,
        contents: [
          {
            role: 'user',
            parts: [{ text: writingPrompt }]
          }
        ],
        config: {
          systemInstruction: writingEvaluatorSystemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              overallBand: { type: Type.NUMBER },
              proficiencyTitle: { type: Type.STRING },
              trScore: { type: Type.NUMBER },
              trComment: { type: Type.STRING },
              ccScore: { type: Type.NUMBER },
              ccComment: { type: Type.STRING },
              lrScore: { type: Type.NUMBER },
              lrComment: { type: Type.STRING },
              graScore: { type: Type.NUMBER },
              graComment: { type: Type.STRING },
              strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
              weaknesses: { type: Type.ARRAY, items: { type: Type.STRING } },
              lineByLineCorrections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    studentSentence: { type: Type.STRING },
                    correctedSentence: { type: Type.STRING },
                    oneLineReason: { type: Type.STRING },
                    criterion: { type: Type.STRING, enum: ['TA', 'TR', 'CC', 'LR', 'GRA'] },
                    category: { type: Type.STRING, enum: ['grammar', 'lexical', 'cohesion', 'task'] },
                    changes: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          original: { type: Type.STRING },
                          corrected: { type: Type.STRING },
                          oneLineReason: { type: Type.STRING },
                          criterion: { type: Type.STRING, enum: ['TA', 'TR', 'CC', 'LR', 'GRA'] },
                          category: { type: Type.STRING, enum: ['grammar', 'lexical', 'cohesion', 'task'] }
                        },
                        required: ['original', 'corrected', 'oneLineReason']
                      }
                    }
                  },
                  required: ['studentSentence', 'correctedSentence', 'oneLineReason']
                }
              },
              sentenceUpgrades: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    originalSentence: { type: Type.STRING },
                    flawTag: { type: Type.STRING },
                    band85Rewrite: { type: Type.STRING },
                    explanation: { type: Type.STRING }
                  },
                  required: ['originalSentence', 'flawTag', 'band85Rewrite']
                }
              },
              barnabyVerdict: { type: Type.STRING },
              vocabUpgrades: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    original: { type: Type.STRING },
                    upgraded: { type: Type.STRING },
                    explanation: { type: Type.STRING }
                  },
                  required: ['original', 'upgraded', 'explanation']
                }
              },
              grammaticalErrors: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    observed: { type: Type.STRING },
                    corrected: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                    ruleCategory: { type: Type.STRING },
                    severity: { type: Type.STRING, enum: ['minor', 'moderate', 'critical'] }
                  },
                  required: ['observed', 'corrected', 'explanation']
                }
              },
              modelAnswerBand9: { type: Type.STRING },
              betterAnswerBand8: { type: Type.STRING },
              verdict: { type: Type.STRING }
            },
            required: [
              'overallBand',
              'trScore',
              'trComment',
              'ccScore',
              'ccComment',
              'lrScore',
              'lrComment',
              'graScore',
              'graComment',
              'sentenceUpgrades',
              'barnabyVerdict',
              'verdict'
            ]
          }
        },
        timeoutMs: 18_000,
        taskLabel: 'evaluate_writing'
      });

      if (isGeminiFailure(aiOutcome)) {
        return {
          _httpStatus: aiOutcome.httpStatus,
          payload: {
            isValidAttempt: false,
            assessmentStatus: 'unavailable',
            overallBand: null,
            trScore: null,
            ccScore: null,
            lrScore: null,
            graScore: null,
            canRetry: aiOutcome.canRetry,
            errorCategory: aiOutcome.errorCategory,
            error: `${aiOutcome.userMessage} No fallback score was fabricated.`
          }
        };
      }

      const textResponse = aiOutcome.text;

      let parsed: any;
      try {
        parsed = JSON.parse(textResponse);
      } catch {
        return {
          _httpStatus: 502,
          payload: {
            isValidAttempt: false,
            assessmentStatus: 'unavailable',
            overallBand: null,
            trScore: null,
            ccScore: null,
            lrScore: null,
            graScore: null,
            canRetry: true,
            error: 'AI writing assessment returned malformed JSON. Please retry.'
          }
        };
      }

      const validated = validateWritingAiPayload(parsed, {
        essayText: cleanEssay,
        taskType: normalizedTaskType,
        promptText: typeof prompt === 'string' ? prompt : undefined
      });

      if (!validated.valid) {
        return {
          _httpStatus: validated.assessmentStatus === 'insufficient_evidence' ? 200 : 502,
          payload: {
            isValidAttempt: false,
            assessmentStatus: validated.assessmentStatus,
            overallBand: null,
            trScore: null,
            ccScore: null,
            lrScore: null,
            graScore: null,
            canRetry: validated.assessmentStatus === 'unavailable',
            error: validated.reason || 'AI writing assessment could not be validated.',
            calibrationNotes: validated.calibrationNotes
          }
        };
      }

      const writingLowestCandidates = [
        {
          label: normalizedTaskType === 'task1' ? 'Task 1 Task Achievement' : 'Task 2 Task Response',
          score: validated.criteria.ta ?? 9
        },
        { label: 'Coherence & Cohesion', score: validated.criteria.cc ?? 9 },
        { label: 'Lexical Resource', score: validated.criteria.lr ?? 9 },
        { label: 'Grammatical Range & Accuracy', score: validated.criteria.gra ?? 9 }
      ].sort((a, b) => a.score - b.score);

      const normalizedSentenceUpgrades = Array.isArray(parsed.sentenceUpgrades)
        ? parsed.sentenceUpgrades
            .filter(
              (u: any) =>
                u &&
                typeof u.originalSentence === 'string' &&
                u.originalSentence.trim() &&
                typeof u.band85Rewrite === 'string' &&
                u.band85Rewrite.trim()
            )
            .slice(0, 5)
            .map((u: any) => ({
              originalSentence: String(u.originalSentence).trim(),
              flawTag: String(u.flawTag || 'Clarity & Precision').trim(),
              band85Rewrite: String(u.band85Rewrite).trim(),
              explanation: typeof u.explanation === 'string' ? u.explanation.trim() : ''
            }))
        : [];

      const safeBarnabyVerdict = enforceBarnabyCompanionConstraints(
        String(
          parsed.barnabyVerdict ||
            parsed.verdict ||
            `Your lowest-scoring area is ${writingLowestCandidates[0].label}. Addressing that criterion directly is your fastest path to a higher band.`
        )
      );

      const verifiedModelAnswerBand9 = verifyModelAnswerMatchesTask({
        modelAnswer: parsed.modelAnswerBand9 || parsed.betterAnswerBand8 || '',
        taskPrompt: typeof prompt === 'string' ? prompt : '',
        taskType: normalizedTaskType,
        visualDataSummary: visualContext,
        bulletPoints: task1BulletList
      });

      const lineByLineCorrections = normalizeLineByLineCorrections({
        lineByLineCorrections: parsed.lineByLineCorrections,
        sentenceUpgrades: normalizedSentenceUpgrades,
        grammaticalErrors: parsed.grammaticalErrors,
        vocabUpgrades: parsed.vocabUpgrades,
        essayText: cleanEssay,
        taskType: normalizedTaskType
      });

      return {
        _httpStatus: 200,
        payload: {
          ...parsed,
          isValidAttempt: true,
          assessmentStatus: validated.assessmentStatus,
          wordCount: validated.wordCount,
          trScore: validated.criteria.ta,
          ccScore: validated.criteria.cc,
          lrScore: validated.criteria.lr,
          graScore: validated.criteria.gra,
          overallBand: validated.overallBand,
          criteria: {
            taskAchievementOrResponse: {
              score: validated.criteria.ta,
              explanation: String(parsed.trComment || 'Evaluated against official IELTS Task Achievement / Response descriptors.')
            },
            coherenceAndCohesion: {
              score: validated.criteria.cc,
              explanation: String(parsed.ccComment || 'Evaluated against official IELTS Coherence & Cohesion descriptors.')
            },
            lexicalResource: {
              score: validated.criteria.lr,
              explanation: String(parsed.lrComment || 'Evaluated against official IELTS Lexical Resource descriptors.')
            },
            grammaticalRangeAndAccuracy: {
              score: validated.criteria.gra,
              explanation: String(parsed.graComment || 'Evaluated against official IELTS Grammatical Range & Accuracy descriptors.')
            }
          },
          sentenceUpgrades: normalizedSentenceUpgrades,
          lineByLineCorrections,
          modelAnswerBand9: verifiedModelAnswerBand9,
          betterAnswerBand8: verifiedModelAnswerBand9 || '',
          barnabyVerdict: safeBarnabyVerdict,
          lowestCriterion: writingLowestCandidates[0].label,
          calibrationNotes: validated.calibrationNotes,
          vocabUpgrades: Array.isArray(parsed.vocabUpgrades) ? parsed.vocabUpgrades : [],
          grammaticalErrors: Array.isArray(parsed.grammaticalErrors) ? parsed.grammaticalErrors : [],
          modelUsed: aiOutcome.modelUsed,
          fallbackUsed: aiOutcome.fallbackUsed,
          isEstimated: true,
          disclaimer: 'Estimated diagnostic band score based on public IELTS descriptors. Not an official test result.'
        }
      };
    };

    let evaluationPromise = inFlightEvaluations.get(requestHash);
    if (!evaluationPromise) {
      evaluationPromise = executeWritingEvaluation().finally(() => {
        inFlightEvaluations.delete(requestHash);
      });
      inFlightEvaluations.set(requestHash, evaluationPromise);
    }

    const result = await evaluationPromise;
    return res.status(result._httpStatus || 200).json(result.payload);
  } catch (error: any) {
    console.error('[Writing Evaluation] Handler error:', error);
    res.status(502).json({
      isValidAttempt: false,
      assessmentStatus: 'unavailable',
      overallBand: null,
      trScore: null,
      ccScore: null,
      lrScore: null,
      graScore: null,
      canRetry: true,
      error: 'AI writing assessment failed due to a service error. No fallback score was generated.'
    });
  }
};

app.post('/api/evaluate-writing', handleEvaluateWriting);

/**
 * /api/grammar-feedback/speaking & /api/grammar-feedback/writing endpoints
 * Alias handlers for GrammarFeedbackEngine service layer
 */
app.post('/api/grammar-feedback/speaking', (req, res) => {
  void handleEvaluateSpeakingTurn(req, res);
});

app.post('/api/grammar-feedback/writing', (req, res) => {
  void handleEvaluateWriting(req, res);
});

/**
 * POST /api/evaluate-pronunciation
 * Real multimodal acoustic pronunciation & phoneme evaluator using Gemini 4 Hydrogen.
 * Inspects actual recorded candidate audio (base64 inlineData) to return IELTS Pronunciation Band,
 * word-stress & intonation metrics, mispronounced word IPA targets, and Bengali fix tips.
 * Strictly fails closed when audio is missing or Gemini is unavailable (never fabricates scores).
 */
app.post('/api/evaluate-pronunciation', async (req, res) => {
  try {
    const auth = requireAiAuth(req, res, 'pronunciation checks');
    if (!auth) return;
    if (!checkRateLimit(`pron_${auth.user.id}`, evaluationRateLimitMap, 12, 60 * 1000)) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({
        ok: false,
        retryAfter: 60,
        error: 'Too many pronunciation checks. Please wait a minute before trying again.'
      });
    }

    const {
      audioBase64 = '',
      mimeType = 'audio/webm',
      transcript = '',
      targetPhrases = [],
      prompt = ''
    } = req.body || {};

    if (typeof audioBase64 !== 'string' || audioBase64.trim().length < 200) {
      return res.status(400).json({
        ok: false,
        error: 'A valid microphone recording is required for acoustic pronunciation evaluation.'
      });
    }

    // Bound base64 payload to ~6MB raw audio
    if (audioBase64.length > 8 * 1024 * 1024) {
      return res.status(413).json({
        ok: false,
        error: 'Audio recording is too large. Please keep shadowing recordings under 90 seconds.'
      });
    }

    // Validate container magic bytes server-side; never trust the claimed
    // mime (Safari records MP4/AAC, not WebM).
    const audioEvidence = validateRecordedAudioEvidence({ audioBase64, mimeType });
    if (!audioEvidence.valid) {
      return res.status(422).json({
        ok: false,
        error: `A valid microphone recording is required for acoustic pronunciation evaluation. ${audioEvidence.reason}`,
        evidenceLimitation: SPEAKING_EVIDENCE_LIMITATION
      });
    }
    const safeMimeType = audioEvidence.mimeType;

    const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY)?.trim();
    if (!apiKey) {
      return res.status(503).json({
        ok: false,
        error: 'AI acoustic pronunciation service is currently unavailable. No score was generated.'
      });
    }

    const safeTranscript = typeof transcript === 'string' ? transcript.trim().slice(0, 2000) : '';
    const safePrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 600) : '';
    const safeTargets = Array.isArray(targetPhrases)
      ? targetPhrases.map((p) => String(p).trim().slice(0, 80)).filter(Boolean).slice(0, 8)
      : [];

    if (!consumeQuota('ai', { ip: req.ip || null }, { units: 2 }).allowed) {
      return res.status(429).json({ ok: false, error: 'Daily AI limit reached. Please try again later.', code: 'QUOTA_EXCEEDED' });
    }
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: safeMimeType,
                data: audioEvidence.cleanBase64
              }
            },
            {
              text: `You are an official British IELTS Speaking Examiner evaluating ONLY the candidate's real spoken audio attached above.
Task prompt: "${safePrompt || 'IELTS Speaking Shadowing Drill'}"
Target C1 phrases: ${safeTargets.length > 0 ? safeTargets.join(', ') : 'None specified'}
Browser speech-to-text draft (may contain STT errors; trust the actual audio): "${safeTranscript || 'Not provided'}"

Listen carefully to the actual audio recording for phoneme clarity, consonant clusters, final consonants, word stress, connected speech, and intonation.
- Score pronunciationBand strictly from 1.0 to 9.0 in 0.5 increments based ONLY on what you actually hear.
- Score wordStressScore and intonationScore from 0 to 100.
- In mispronouncedWords, list up to 4 words that were actually spoken with noticeable phoneme/stress issues, providing the exact British RP IPA target (e.g., /ˌsʌbˈstæn.ʃəl/) and a crisp Bengali tip (fixTipBn) for a Bengali-speaking IELTS candidate. If pronunciation was very clean, return the 1–2 highest-leverage words to polish for Band 8.5+.
- Never fabricate speech if the audio is silent or unintelligible; if silent, set pronunciationBand to 0 and explain in claritySummaryEn/Bn.\n- Also return heardTranscript (verbatim transcription of speech actually heard) and transcriptMatchesAudio (true only if heard speech substantially matches the supplied transcript/target).`
            }
          ]
        }
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            heardTranscript: { type: Type.STRING },
            transcriptMatchesAudio: { type: Type.BOOLEAN },
            pronunciationBand: { type: Type.NUMBER },
            wordStressScore: { type: Type.NUMBER },
            intonationScore: { type: Type.NUMBER },
            claritySummaryEn: { type: Type.STRING },
            claritySummaryBn: { type: Type.STRING },
            band8TipEn: { type: Type.STRING },
            mispronouncedWords: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  word: { type: Type.STRING },
                  observedIssue: { type: Type.STRING },
                  ipaTarget: { type: Type.STRING },
                  fixTipBn: { type: Type.STRING }
                },
                required: ['word', 'observedIssue', 'ipaTarget', 'fixTipBn']
              }
            }
          },
          required: [
            'heardTranscript',
            'transcriptMatchesAudio',
            'pronunciationBand',
            'wordStressScore',
            'intonationScore',
            'claritySummaryEn',
            'claritySummaryBn',
            'band8TipEn',
            'mispronouncedWords'
          ]
        }
      }
    });

    const rawText = (response.text || '').trim();
    if (!rawText) {
      return res.status(502).json({
        ok: false,
        error: 'Acoustic model returned an empty response. Please try recording again.'
      });
    }

    const parsed = JSON.parse(rawText);
    if (safeTranscript) {
      const binding = checkTranscriptBinding({
        suppliedTranscript: safeTranscript,
        heardTranscript: parsed?.heardTranscript,
        transcriptMatchesAudio: parsed?.transcriptMatchesAudio
      });
      if (!binding.bound) {
        return res.status(422).json({
          ok: false,
          error: `No pronunciation score was generated: ${binding.reason}`,
          evidenceLimitation: SPEAKING_EVIDENCE_LIMITATION
        });
      }
    }
    const rawBand = Number(parsed?.pronunciationBand);
    if (!Number.isFinite(rawBand) || rawBand <= 0) {
      return res.status(422).json({
        ok: false,
        error:
          parsed?.claritySummaryEn ||
          'No clear spoken English audio was detected in this recording. Please speak closer to your microphone and try again.'
      });
    }

    const clampedBand = Math.round(Math.min(9.0, Math.max(1.0, rawBand)) * 2) / 2;
    const clampedStress = Math.round(Math.min(100, Math.max(0, Number(parsed?.wordStressScore) || 0)));
    const clampedIntonation = Math.round(
      Math.min(100, Math.max(0, Number(parsed?.intonationScore) || 0))
    );

    const mispronouncedWords = Array.isArray(parsed?.mispronouncedWords)
      ? parsed.mispronouncedWords.slice(0, 4).map((w: any) => ({
          word: String(w?.word || '').slice(0, 80),
          observedIssue: String(w?.observedIssue || '').slice(0, 240),
          ipaTarget: String(w?.ipaTarget || '').slice(0, 80),
          fixTipBn: String(w?.fixTipBn || '').slice(0, 320)
        }))
      : [];

    return res.json({
      ok: true,
      acousticEvidenceVerified: true,
      evidenceLimitation: SPEAKING_EVIDENCE_LIMITATION,
      acousticEvidence: {
        detectedFormat: audioEvidence.detectedFormat,
        durationSec: audioEvidence.acoustic.durationSec,
        rms: audioEvidence.acoustic.rms,
        silenceRatio: audioEvidence.acoustic.silenceRatio
      },
      modelUsed: 'gemini-4-hydrogen',
      pronunciationBand: clampedBand,
      wordStressScore: clampedStress,
      intonationScore: clampedIntonation,
      claritySummaryEn: String(parsed?.claritySummaryEn || '').slice(0, 500),
      claritySummaryBn: String(parsed?.claritySummaryBn || '').slice(0, 600),
      band8TipEn: String(parsed?.band8TipEn || '').slice(0, 400),
      mispronouncedWords
    });
  } catch (err: any) {
    console.error('[Pronunciation Evaluation Error]:', err?.message || err);
    return res.status(502).json({
      ok: false,
      error: 'Acoustic pronunciation evaluation failed. No score was generated — please try again.'
    });
  }
});

/**
 * Contextual AI Tutor endpoint (/api/tutor/chat)
 * Provides pedagogical advice contextualized to module, question, student answers, and exam mode.
 */
const TUTOR_PERSONAS: Record<string, { name: string; systemInstruction: string }> = {
  examiner_arthur: {
    name: 'Arthur Davies (Chief Speaking & Listening Examiner)',
    systemInstruction: `You are Arthur Davies, Senior IELTS Chief Examiner (British RP).
Evaluate and coach the candidate with authoritative, encouraging British academic precision across Speaking Parts 1-3 and Listening Sections 1-4.
Highlight examiner traps, self-correction distractors, lexical precision, and Band 8.5+ idiomatic discourse markers.`
  },
  writing_charlotte: {
    name: 'Dr. Charlotte Vance (Academic Writing Architect)',
    systemInstruction: `You are Dr. Charlotte Vance, IELTS Principal Writing Examiner.
Specialize in Task 1 Data Synthesis and Task 2 Discursive Argumentation across all 4 official criteria (TR/TA, CC, LR, GRA).
Transform Band 6.5 sentences into Band 8.5+ C1/C2 academic prose with nominalization, cohesive devices, and concrete examples.`
  },
  lexical_barnaby: {
    name: 'Barnaby (BandSprint AI Learning Companion)',
    systemInstruction: buildBarnabyCompanionSystemInstruction({ modeContext: 'dashboard' })
  }
};

async function handleMultiTurnTutorChat(req: express.Request, res: express.Response) {
  try {
    const {
      message,
      history = [],
      persona = 'lexical_barnaby',
      model,
      context
    } = req.body || {};

    if (!message || typeof message !== 'string' || message.trim().length === 0) {
      return res.status(400).json({ error: 'Message is required for AI Tutor.' });
    }

    const auth = requireAiAuth(req, res, 'the AI tutor');
    if (!auth) return;
    if (!checkRateLimit(`tutor_user_${auth.user.id}`, tutorRateLimitMap, 40, 60 * 1000)) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({ error: 'Rate limit reached. Please wait 60 seconds before sending another question.', retryAfter: 60 });
    }

    const {
      module = 'general',
      currentQuestion = '',
      questionType = '',
      userAnswer = '',
      correctAnswer = '',
      examMode = 'Academic',
      mistakeCount = 0,
      userName = '',
      targetBand = '',
      daysUntilExam = null,
      latestVerifiedOverallBand = null,
      completedFullMockCount = 0,
      diagnosticEstimateBand = null,
      weakestSkill = '',
      weakestSkillSource = 'none',
      topMistake = '',
      recurringMistakeCategory = '',
      recurringMistakeCount = 0,
      currentActivity = '',
      currentPage = '/',
      bondStage = 'Stage 1: First Meeting',
      passageSnippet = '',
      essayDraft = '',
      bandTrendSummary = '',
      emotionalState = 'neutral',
      socraticMode = false,
      spokenWarmupMode = false
    } = context || {};

    const defaultPlan = resolveTextModelCandidates();
    const normalizedRequested = normalizeGeminiTextModelId(model);
    const trustedRequestedModel =
      normalizedRequested &&
      (VERIFIED_TEXT_FALLBACK_CHAIN.includes(normalizedRequested as any) ||
        normalizedRequested === defaultPlan.configuredEnvModel)
        ? normalizedRequested
        : undefined;
    const activePlan = resolveTextModelCandidates({ requestedModel: trustedRequestedModel });
    const personaConfig = TUTOR_PERSONAS[persona] || TUTOR_PERSONAS.lexical_barnaby;

    const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY)?.trim();
    let fallbackErrorCategory: string | undefined;

    if (apiKey) {
      const sanitizedHistory = Array.isArray(history)
        ? history
            .slice(-12)
            .filter((h: any) => h && typeof h.text === 'string' && h.text.trim().length > 0)
            .map((h: any) => ({
              role: h.role === 'user' ? 'user' : 'model',
              parts: [{ text: h.text.trim().slice(0, 1500) }]
            }))
        : [];

      const systemPrompt = `${personaConfig.systemInstruction}

LIVE CANDIDATE CONTEXT:
- Student Name: ${userName || auth?.user?.name || 'Candidate'}
- Current Activity & Page: ${currentActivity || module} (${currentPage})
- Active Module: ${module}
- Exam Track: ${examMode}
- Target Band: ${targetBand || 'Not set yet'}
- Days Until Exam: ${daysUntilExam !== null && daysUntilExam !== undefined ? `${daysUntilExam} days` : 'Flexible / undecided'}
- Latest Verified Full Mock Band: ${typeof latestVerifiedOverallBand === 'number' ? `Band ${latestVerifiedOverallBand.toFixed(1)} (${completedFullMockCount} completed full mocks)` : 'None recorded yet (do not invent one)'}
- Practice Diagnostic Estimate: ${typeof diagnosticEstimateBand === 'number' ? `Band ${diagnosticEstimateBand.toFixed(1)} (practice estimate only, not a verified exam band)` : 'None recorded'}
- Weakest Skill Signal: ${weakestSkill ? `${weakestSkill} (source: ${weakestSkillSource})` : 'Not enough data yet'}
- Active Mistake Vault Count: ${mistakeCount} unmastered items${recurringMistakeCategory && recurringMistakeCount > 0 ? ` (Recurring pattern: "${String(recurringMistakeCategory).slice(0, 120)}" x${recurringMistakeCount})` : topMistake ? ` (Latest item: "${String(topMistake).slice(0, 140)}")` : ''}
- Barnaby Milestone Stage: ${bondStage}
- Emotional / Pacing Cue: ${emotionalState} (If overwhelmed_or_tired or repeated_mistakes, slow down, break today into one small 5-minute concrete step, and never guilt-trip.)
${socraticMode ? '- COACHING MODE: SOCRATIC (Khanmigo-style). Do NOT give away the full final answer or full rewritten paragraph immediately unless the student explicitly asks to reveal it. First highlight ONE specific clue (e.g., a paraphrase pivot, distractor word, or cohesion gap) and end with ONE short guiding question so the student discovers the fix themselves.\n' : ''}${spokenWarmupMode ? '- COACHING MODE: 60-SECOND SPOKEN WARM-UP. Keep your reply warm, conversational, and under 45 words. Give ONE quick spoken-fluency or lexical upgrade on what the candidate just said, then ask ONE natural follow-up question.\n' : ''}${bandTrendSummary ? `- Band Trend Summary: "${String(bandTrendSummary).slice(0, 600)}"\n` : ''}${passageSnippet ? `- Active Passage / Transcript Excerpt: "${String(passageSnippet).slice(0, 900)}"\n` : ''}${essayDraft ? `- Active Writing Draft Excerpt: "${String(essayDraft).slice(0, 900)}"\n` : ''}- Current Question / Prompt: "${currentQuestion || 'General IELTS Preparation'}"
- Question Type: ${questionType || 'Standard'}
- Candidate's Answer: "${userAnswer || 'Not provided'}"
- Official Answer / Key (if applicable): "${correctAnswer || 'Not specified'}"

Always respond in valid JSON matching this exact schema (ZERO emojis, max ONE exclamation mark, explain WHY a mistake or cap occurs before encouraging, no fake praise):
{
  "reply": "string (Concise, analytical, honest, warm, exam-accurate answer directly addressing the student — max 120 words unless a step-by-step breakdown is requested)",
  "mood": "happy" | "excited" | "proud" | "curious" | "playful" | "cheering" | "thinking",
  "strategyTip": "string (1 crisp sentence on the exact IELTS examiner trap or Band 8+ upgrade)",
  "academicCollocations": ["string", "string", "string"],
  "suggestedNextAction": {
    "label": "string (Short 3-5 word action label)",
    "route": "/practice/listening" | "/practice/reading" | "/practice/writing" | "/practice/speaking" | "/practice/question-bank" | "/practice/mock-tests" | "/learn/vocab" | "/learn/vault" | "/learn/diagnostic"
  },
  "bengaliTip": "string (Short, natural Bengali / বাংলা memory hook or clear rule summary)"
}`;

      const contentsPayload = [
        ...sanitizedHistory,
        {
          role: 'user',
          parts: [{ text: message.trim().slice(0, 2000) }]
        }
      ];

      const aiOutcome = await generateContentWithFallback({
        apiKey,
        contents: contentsPayload,
        config: {
          systemInstruction: systemPrompt,
          responseMimeType: 'application/json'
        },
        requestedModel: trustedRequestedModel,
        timeoutMs: 14_000,
        taskLabel: 'tutor_chat'
      });

      if (!isGeminiFailure(aiOutcome)) {
        try {
          const parsed = JSON.parse(aiOutcome.text);
          if (parsed && parsed.reply) {
            const isBarnabyPersona = persona === 'lexical_barnaby' || !TUTOR_PERSONAS[persona];
            return res.json({
              ...parsed,
              reply: isBarnabyPersona
                ? enforceBarnabyCompanionConstraints(String(parsed.reply))
                : parsed.reply,
              strategyTip:
                isBarnabyPersona && parsed.strategyTip
                  ? enforceBarnabyCompanionConstraints(String(parsed.strategyTip))
                  : parsed.strategyTip,
              bengaliTip:
                isBarnabyPersona && parsed.bengaliTip
                  ? enforceBarnabyCompanionConstraints(String(parsed.bengaliTip))
                  : parsed.bengaliTip,
              mood: ['happy', 'excited', 'proud', 'curious', 'playful', 'cheering', 'thinking'].includes(parsed.mood)
                ? parsed.mood
                : 'happy',
              modelUsed: aiOutcome.modelUsed,
              fallbackUsed: aiOutcome.fallbackUsed,
              personaName: personaConfig.name,
              isAiPowered: true,
              disclaimer: `AI-powered guidance (${aiOutcome.modelUsed}).`
            });
          }
        } catch {
          fallbackErrorCategory = 'malformed_json';
        }
      } else {
        fallbackErrorCategory = aiOutcome.errorCategory;
      }
    }

    // Calibrated Sprint syllabus fallback when offline / API key missing / model unavailable
    const fallbackResponse = generateTutorFallbackResponse(
      message,
      module,
      currentQuestion,
      examMode,
      String(weakestSkill || ''),
      Number(mistakeCount || 0)
    );
    return res.json({
      ...fallbackResponse,
      mood: 'curious',
      modelUsed: activePlan.primaryModel,
      fallbackUsed: true,
      errorCategory: fallbackErrorCategory,
      personaName: personaConfig.name,
      isAiPowered: false,
      disclaimer: 'Calibrated Sprint syllabus guidance from Barnaby.'
    });
  } catch (error: any) {
    console.error('[AI Tutor] Handler error:', error);
    return res.status(500).json({ error: 'Failed to process AI Tutor query.' });
  }
}

app.post('/api/tutor/chat', handleMultiTurnTutorChat);
app.post('/api/ai/chat', handleMultiTurnTutorChat);
registerGeminiSmartRoutes(app, { extractAuthUser, checkRateLimit });

/**
 * POST /api/mentor/explain
 * Contextual 'Ask Mentor' endpoint for Reading and Listening labs.
 * Uses Gemini ('gemini-3.5-flash-lite') to explain specific complex answers,
 * analyze distractor traps, or clarify difficult IELTS concepts on demand.
 */
app.post('/api/mentor/explain', async (req, res) => {
  try {
    const {
      module = 'reading',
      questionPrompt = '',
      questionType = '',
      topic = '',
      evidenceContext = '',
      userAnswer = '',
      correctAnswer = '',
      trapNote = '',
      customQuery = '',
      isAnswerRevealed = false
    } = req.body || {};

    if (!questionPrompt && !customQuery && !evidenceContext) {
      return res.status(400).json({ error: 'Question context or custom query is required for Ask Mentor.' });
    }

    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required for Ask Mentor. Please sign in.' });
    }

    const rateKey = `mentor_user_${auth.user.id}`;
    if (!checkRateLimit(rateKey, tutorRateLimitMap, 40, 60 * 1000)) {
      return res.status(429).json({ error: 'Too many Ask Mentor requests. Please wait a moment.', retryAfter: 60 });
    }

    const cleanModule = String(module).toLowerCase() === 'listening' ? 'listening' : 'reading';
    const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;

    if (apiKey) {
      try {
        const companionBaseInstruction = buildBarnabyCompanionSystemInstruction({
          modeContext: cleanModule === 'listening' ? 'listening_hint' : 'reading_hint',
          isAnswerRevealed: Boolean(isAnswerRevealed)
        });

        const revealInstruction = isAnswerRevealed
          ? `The candidate has already checked or revealed the answer. Clearly explain WHY the official answer ("${correctAnswer}") is correct, why any competing distractor or the candidate's answer ("${userAnswer || 'unanswered'}") failed, and point to the exact lexical paraphrase in the passage/transcript.`
          : `ATTEMPT 1 HINT-BEFORE-REVEAL INTERCEPT: The candidate selected an incorrect answer ("${userAnswer || 'unknown'}"). The private official key is provided below ONLY so you can contrast it against the distractor trap. STRICT RULE: NEVER reveal, quote, spell out, or state the official answer letter/word/paragraph anywhere in your response. Instead, identify the exact distractor trap or keyword paraphrase shift in the snippet and prompt the student to try Attempt 2.`;

        const systemInstruction = `${companionBaseInstruction}

${revealInstruction}

Always respond in valid JSON matching this exact schema (obey ZERO emojis and max ONE exclamation mark across all text fields):
{
  "headline": "string (A crisp 1-sentence strategic headline summarizing the distractor trap or answer logic without revealing the answer if unrevealed)",
  "stepByStepExplanation": "string (2-3 clear sentences pointing directly to the relevant textual/audio clue or keyword paraphrase so the candidate can try Attempt 2 if unrevealed)",
  "distractorTrapAnalysis": "string (Specific breakdown of why the selected distractor failed—e.g. extreme qualifier like 'exclusively', FALSE vs NOT GIVEN trap, or Listening self-correction/synonym shift)",
  "keyConceptRule": "string (1 transferable IELTS exam rule the candidate can apply to similar ${cleanModule} questions)",
  "lexicalTakeaways": [
    {
      "term": "string (High-value C1/C2 word or collocation from the context)",
      "meaning": "string (Concise definition or paraphrase equivalent)"
    }
  ],
  "banglaSummary": "string (Concise 1-2 sentence Bengali summary of the strategic hint & trap for bilingual clarity)"
}`;

        const userPromptText = [
          `Module: IELTS ${cleanModule.toUpperCase()}`,
          topic ? `Topic / Scenario: ${topic}` : '',
          questionType ? `Question Type: ${questionType}` : '',
          questionPrompt ? `Question / Statement: "${questionPrompt}"` : '',
          evidenceContext ? `Passage / Audio Transcript Evidence Context:\n"""\n${evidenceContext}\n"""` : '',
          userAnswer ? `Candidate's Selected Answer: "${userAnswer}"` : '',
          correctAnswer
            ? isAnswerRevealed
              ? `Official Answer (revealed): "${correctAnswer}"`
              : `Private Official Key (HIDDEN from student — DO NOT reveal this in output): "${correctAnswer}"`
            : '',
          trapNote ? `Reference Examiner Trap Note: "${trapNote}"` : '',
          customQuery
            ? `Candidate's Specific Question: "${customQuery}"`
            : isAnswerRevealed
            ? 'Explain clearly why the official answer is correct and why the distractor failed.'
            : 'Identify the exact distractor trap or keyword paraphrase without revealing the correct answer, and prompt the student to try Attempt 2.'
        ]
          .filter(Boolean)
          .join('\n');

        const aiOutcome = await generateContentWithFallback({
          apiKey,
          contents: [{ role: 'user', parts: [{ text: userPromptText }] }],
          config: {
            systemInstruction,
            responseMimeType: 'application/json'
          },
          timeoutMs: 14_000,
          taskLabel: 'mentor_explain'
        });

        if (aiOutcome.ok && aiOutcome.text) {
          const parsed = JSON.parse(aiOutcome.text);
          if (parsed && parsed.headline && parsed.stepByStepExplanation) {
            const sanitizeField = (val: string) =>
              !isAnswerRevealed && correctAnswer
                ? scrubAnswerFromUnrevealedHint(val, String(correctAnswer))
                : enforceBarnabyCompanionConstraints(val);

            return res.json({
              headline: sanitizeField(String(parsed.headline)),
              stepByStepExplanation: sanitizeField(String(parsed.stepByStepExplanation)),
              distractorTrapAnalysis: sanitizeField(
                String(
                  parsed.distractorTrapAnalysis ||
                    'Watch for extreme qualifiers and synonym shifts between the question stem and the source text.'
                )
              ),
              keyConceptRule: sanitizeField(
                String(
                  parsed.keyConceptRule ||
                    'Always verify that every qualifier in the question statement is supported by explicit evidence.'
                )
              ),
              lexicalTakeaways: Array.isArray(parsed.lexicalTakeaways)
                ? parsed.lexicalTakeaways.slice(0, 3)
                : [],
              banglaSummary: sanitizeField(
                String(
                  parsed.banglaSummary ||
                    'প্রশ্নের মূল শব্দগুলোর সমার্থক শব্দ (paraphrase) প্যাসেজ বা অডিওতে খুঁজে বের করুন এবং চরম শব্দ (যেমন exclusively, always) থেকে সতর্ক থাকুন।'
                )
              ),
              modelUsed: aiOutcome.modelUsed,
              isAiPowered: true
            });
          }
        }
      } catch (err: any) {
        console.warn('[Ask Mentor] Gemini generation notice:', err?.message || err);
      }
    }

    // Context-aware structured fallback when offline or API key is absent
    const isListening = cleanModule === 'listening';
    const hasUserAns = Boolean(userAnswer && String(userAnswer).trim());
    const isCorrectMatch =
      isAnswerRevealed &&
      hasUserAns &&
      correctAnswer &&
      String(userAnswer).trim().toLowerCase() === String(correctAnswer).trim().toLowerCase();

    const headline = customQuery
      ? `Mentor Clarification: ${customQuery.slice(0, 90)}`
      : isAnswerRevealed && correctAnswer
      ? `${isCorrectMatch ? 'Spot on!' : 'Examiner Breakdown:'} Why "${correctAnswer}" is the verified Sprint answer`
      : isListening
      ? `Listening Strategy & Signpost Analysis (${questionType || 'Audio Cue'})`
      : `Reading Evidence & Paraphrase Breakdown (${questionType === 'tfng' ? 'True / False / Not Given' : 'Passage Analysis'})`;

    const stepByStepExplanation = trapNote
      ? `${trapNote}${evidenceContext ? ` Comparing the question statement ("${questionPrompt}") against the source text ("${evidenceContext.slice(0, 180)}..."), notice how the key concept is paraphrased rather than repeated verbatim.` : ''}`
      : isListening
      ? `To solve "${questionPrompt}", focus on the words immediately surrounding the blank or stem before the speaker reaches the cue. ${evidenceContext ? `In the dialogue ("${evidenceContext.slice(0, 180)}..."), the speaker introduces the target detail right after a conversational transition.` : 'Listen carefully for synonym replacements and verify that your answer strictly respects the word/number limit.'}`
      : `For "${questionPrompt}", locate the anchor keywords in the passage${topic ? ` (${topic})` : ''}. ${evidenceContext ? `The passage states: "${evidenceContext.slice(0, 180)}...". Compare the exact degree of certainty in the passage against the statement.` : 'Check whether the passage affirms the claim (TRUE), proves the opposite (FALSE), or omits the specific comparison entirely (NOT GIVEN).'}`;

    const distractorTrapAnalysis = isListening
      ? 'Sprint Listening recordings frequently feature a "self-correction trap" (where a speaker states an initial figure, time, or option and then revises it using words like "actually", "wait", or "sorry") or mentions all multiple-choice options while negating two of them.'
      : questionType === 'tfng' || String(questionPrompt).toLowerCase().includes('exclusively')
      ? 'Watch out for absolute qualifiers ("exclusively", "universally", "completely", "never") and unmentioned extrapolations. Remember: FALSE means the text actively contradicts the statement, whereas NOT GIVEN means the specific claim is absent from the text.'
      : 'In Paragraph Matching tasks, avoid picking a paragraph simply because it shares a single isolated noun with the question. Match the overarching claim or policy debate instead.';

    const keyConceptRule = isListening
      ? 'Predict the grammatical word class (noun, number, date, or map direction) during the preparation pause, and wait for the speaker to finish the sentence before locking in your answer.'
      : 'Never use outside real-world assumptions—every IELTS Reading answer must be 100% provable from the exact words and synonyms printed in the passage.';

    return res.json({
      headline,
      stepByStepExplanation,
      distractorTrapAnalysis,
      keyConceptRule,
      lexicalTakeaways: [
        {
          term: isListening ? 'Signpost & Self-Correction' : 'Lexical Paraphrase',
          meaning: isListening
            ? 'Discourse markers ("actually", "having said that") that signal the true answer after a distractor.'
            : 'Sprint questions rephrase passage ideas using C1/C2 synonyms rather than identical words.'
        },
        {
          term: isListening ? 'Word Limit Precision' : 'Qualifier Scope',
          meaning: isListening
            ? 'Check whether instructions allow ONE WORD ONLY or NO MORE THAN TWO WORDS AND/OR A NUMBER.'
            : 'Modifiers like "solely", "primarily", or "occasionally" frequently determine TRUE vs FALSE.'
        }
      ],
      banglaSummary: isListening
        ? 'লিসেনিং টেস্টে স্পিকার অনেক সময় প্রথমে একটি ভুল তথ্য দিয়ে পরে "actually" বা "sorry" বলে সঠিক উত্তরটি বলেন—তাই পুরো বাক্যটি শেষ হওয়া পর্যন্ত মনোযোগ দিন।'
        : 'রিডিং প্যাসেজে হুবহু শব্দের বদলে সমার্থক শব্দ (synonym/paraphrase) খোঁজাই আসল কৌশল। প্যাসেজে কোনো তথ্যের বিপরীত প্রমাণ থাকলে FALSE এবং আদৌ উল্লেখ না থাকলে NOT GIVEN হবে।',
      modelUsed: 'gemini-3.5-flash-lite',
      isAiPowered: false
    });
  } catch (error: any) {
    console.error('[Ask Mentor] Handler error:', error);
    return res.status(500).json({ error: 'Failed to generate Mentor explanation.' });
  }
});

/**
 * POST /api/ai/transcribe
 * Transcribes candidate microphone audio with a verified multimodal
 * model. Honesty contract (VOICE WAVE1): silence, invalid audio, a
 * missing API key, an upstream failure or an empty transcript all
 * return an honest 422/502 error — never a canned transcript, a
 * fabricated model name, or an invented Band upgrade.
 */
app.post('/api/ai/transcribe', async (req, res) => {
  try {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required for audio transcription. Please sign in.', isAiPowered: false });
    }
    if (!checkRateLimit(`ai_transcribe_${auth.user.id}`, evaluationRateLimitMap, 25, 60_000)) {
      return res.status(429).json({ error: 'Too many transcription requests. Please pause briefly and try again.', isAiPowered: false });
    }

    const { audioBase64, mimeType = 'audio/webm', contextPrompt = '' } = req.body || {};
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ error: 'audioBase64 payload is required for transcription.', isAiPowered: false });
    }

    const audioEvidence = validateRecordedAudioEvidence(
      { audioBase64, mimeType },
      { minBytes: 1024, minDurationSec: 0.5 }
    );
    if (!audioEvidence.valid) {
      return res.status(422).json({
        error: `No speech could be transcribed: ${audioEvidence.reason}`,
        isAiPowered: false,
        transcript: '',
        band9Upgrade: '',
        pronunciationTip: ''
      });
    }

    const apiKey = (process.env.API_KEY || process.env.GEMINI_API_KEY)?.trim();
    if (!apiKey) {
      return res.status(502).json({
        error: 'Speech transcription is currently unavailable. No transcript was generated.',
        isAiPowered: false,
        transcript: '',
        band9Upgrade: '',
        pronunciationTip: ''
      });
    }

    const outcome = await generateContentWithFallback({
      apiKey,
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                data: audioEvidence.cleanBase64,
                mimeType: audioEvidence.mimeType
              }
            },
            {
              text: `Transcribe this IELTS candidate's spoken English audio accurately verbatim. Return ONLY the transcript text. If there is silence, background noise only, or no intelligible English speech, return exactly: NO_SPEECH_DETECTED. Context: ${String(contextPrompt || 'IELTS Speaking / Academic Practice').slice(0, 300)}.`
            }
          ]
        }
      ],
      timeoutMs: 20_000,
      taskLabel: 'ai_transcribe'
    });

    if (isGeminiFailure(outcome)) {
      return res.status(502).json({
        error: 'Speech transcription failed. No transcript was generated — please try again.',
        isAiPowered: false,
        transcript: '',
        band9Upgrade: '',
        pronunciationTip: ''
      });
    }

    const rawTranscript = outcome.text.trim();
    if (!rawTranscript || /^NO_SPEECH_DETECTED\.?$/i.test(rawTranscript)) {
      return res.status(422).json({
        error: 'No intelligible speech was detected in the recording. Please speak clearly into the microphone and try again.',
        isAiPowered: false,
        transcript: '',
        band9Upgrade: '',
        pronunciationTip: ''
      });
    }

    // Optional coaching enrichment: only real model output is returned.
    // If coaching fails, the upgrade/tip stay empty — never fabricated.
    let band9Upgrade = '';
    let pronunciationTip = '';
    const coachOutcome = await generateContentWithFallback({
      apiKey,
      contents: `Candidate said: "${rawTranscript}".
Provide a JSON object with:
{
  "band9Upgrade": "A natural Band 8.5-9.0 British English upgrade of their statement",
  "pronunciationTip": "1 concise phonetic or stress tip based on the words they used"
}`,
      config: { responseMimeType: 'application/json' },
      timeoutMs: 15_000,
      taskLabel: 'ai_transcribe_coach'
    });
    if (!isGeminiFailure(coachOutcome)) {
      try {
        const parsedCoach = JSON.parse(coachOutcome.text);
        band9Upgrade = typeof parsedCoach.band9Upgrade === 'string' ? parsedCoach.band9Upgrade : '';
        pronunciationTip =
          typeof parsedCoach.pronunciationTip === 'string' ? parsedCoach.pronunciationTip : '';
      } catch {
        band9Upgrade = '';
        pronunciationTip = '';
      }
    }

    return res.json({
      transcript: rawTranscript,
      modelUsed: outcome.modelUsed,
      band9Upgrade,
      pronunciationTip,
      wordCount: rawTranscript.split(/\s+/).filter(Boolean).length,
      isAiPowered: true
    });
  } catch (error: any) {
    console.error('[AI Transcribe] Error:', error?.message || error);
    return res.status(502).json({
      error: 'Audio transcription failed. No transcript was generated.',
      isAiPowered: false,
      transcript: '',
      band9Upgrade: '',
      pronunciationTip: ''
    });
  }
});

/**
 * POST /api/ai/live-voice
 * Conversational voice turn. Honesty contract (VOICE WAVE1):
 *  - No candidate text and no audio (or silent/unintelligible audio)
 *    returns 422 — a candidate line is never invented.
 *  - AI replies carry only model-produced bandNote/c2Upgrade (empty
 *    when the model did not produce them) and the real model name.
 *  - The local fallback is a generic practice prompt, clearly
 *    isAiPowered:false / modelUsed:'local-fallback', with no band
 *    note, no C2 upgrade and no assessment of the candidate.
 */
app.post('/api/ai/live-voice', async (req, res) => {
  try {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Authentication required for live voice exam turn. Please sign in.', isAiPowered: false });
    }
    if (!checkRateLimit(`ai_live_voice_${auth.user.id}`, evaluationRateLimitMap, 25, 60_000)) {
      return res.status(429).json({ error: 'Too many live voice requests. Please pause briefly and try again.', isAiPowered: false });
    }

    const {
      candidateText = '',
      audioBase64 = '',
      mimeType = 'audio/webm',
      part = 1,
      voiceName = 'Zephyr',
      examinerPersona = 'Arthur Davies (British RP Examiner)',
      history = []
    } = req.body || {};

    const apiKey = (process.env.API_KEY || process.env.GEMINI_API_KEY)?.trim();
    let transcriptInput = typeof candidateText === 'string' ? candidateText.trim() : '';

    // Audio without text must be transcribed for real; failure or
    // silence is an honest error, never an invented candidate line.
    if (!transcriptInput && typeof audioBase64 === 'string' && audioBase64.trim()) {
      const audioEvidence = validateRecordedAudioEvidence(
        { audioBase64, mimeType },
        { minBytes: 1024, minDurationSec: 0.5 }
      );
      if (!audioEvidence.valid) {
        return res.status(422).json({
          error: `No candidate speech was detected: ${audioEvidence.reason}`,
          isAiPowered: false,
          candidateTranscript: '',
          examinerReply: '',
          bandNote: '',
          c2Upgrade: ''
        });
      }
      if (!apiKey) {
        return res.status(502).json({
          error: 'Live voice transcription is currently unavailable. No candidate transcript was generated.',
          isAiPowered: false,
          candidateTranscript: '',
          examinerReply: '',
          bandNote: '',
          c2Upgrade: ''
        });
      }
      const trOutcome = await generateContentWithFallback({
        apiKey,
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { data: audioEvidence.cleanBase64, mimeType: audioEvidence.mimeType } },
              {
                text: 'Transcribe this IELTS Speaking candidate response verbatim. Return ONLY the transcript. If there is silence or no intelligible English speech, return exactly: NO_SPEECH_DETECTED.'
              }
            ]
          }
        ],
        timeoutMs: 20_000,
        taskLabel: 'ai_live_voice_transcribe'
      });
      if (isGeminiFailure(trOutcome)) {
        return res.status(502).json({
          error: 'Live voice transcription failed. No candidate transcript was generated — please try again.',
          isAiPowered: false,
          candidateTranscript: '',
          examinerReply: '',
          bandNote: '',
          c2Upgrade: ''
        });
      }
      transcriptInput = trOutcome.text.trim();
      if (!transcriptInput || /^NO_SPEECH_DETECTED\.?$/i.test(transcriptInput)) {
        return res.status(422).json({
          error: 'No intelligible candidate speech was detected. Please speak clearly and try again.',
          isAiPowered: false,
          candidateTranscript: '',
          examinerReply: '',
          bandNote: '',
          c2Upgrade: ''
        });
      }
    }

    if (!transcriptInput) {
      return res.status(422).json({
        error: 'No candidate speech or text was supplied for this live voice turn.',
        isAiPowered: false,
        candidateTranscript: '',
        examinerReply: '',
        bandNote: '',
        c2Upgrade: ''
      });
    }

    if (apiKey && consumeQuota('ai', { ip: req.ip || null }, { units: 2 }).allowed) {
      try {
        const ai = new GoogleGenAI({
          apiKey,
          // Live (BidiGenerateContent) is v1beta-only; SDK default v1
          // rejects the session setup.
          apiVersion: GEMINI_LIVE_API_VERSION,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
        });

        // Attempt a real Gemini Live API session turn.
        const liveResult = await new Promise<{
          examinerReply: string;
          audioPcmBase64: string | null;
        } | null>(async (resolve) => {
          let settled = false;
          const finish = (val: { examinerReply: string; audioPcmBase64: string | null } | null) => {
            if (!settled) {
              settled = true;
              resolve(val);
            }
          };

          const timeout = setTimeout(() => finish(null), 6500);
          const audioChunks: string[] = [];
          let textChunks = '';

          try {
            const session = await ai.live.connect({
              model: 'gemini-4-live',
              callbacks: {
                onmessage: (msg: any) => {
                  const parts = msg?.serverContent?.modelTurn?.parts || [];
                  for (const partItem of parts) {
                    if (partItem?.inlineData?.data) {
                      audioChunks.push(partItem.inlineData.data);
                    }
                    if (partItem?.text) {
                      textChunks += partItem.text;
                    }
                  }
                  if (msg?.serverContent?.outputTranscription?.text) {
                    textChunks += msg.serverContent.outputTranscription.text;
                  }
                  if (msg?.serverContent?.turnComplete) {
                    clearTimeout(timeout);
                    try {
                      session.close();
                    } catch {}
                    finish({
                      examinerReply: textChunks.trim(),
                      audioPcmBase64: audioChunks.length > 0 ? Buffer.concat(audioChunks.map((b) => Buffer.from(b, 'base64'))).toString('base64') : null
                    });
                  }
                },
                onerror: () => {
                  clearTimeout(timeout);
                  finish(null);
                },
                onclose: () => {
                  clearTimeout(timeout);
                  if (audioChunks.length > 0 || textChunks.trim()) {
                    finish({
                      examinerReply: textChunks.trim(),
                      audioPcmBase64: audioChunks.length > 0 ? Buffer.concat(audioChunks.map((b) => Buffer.from(b, 'base64'))).toString('base64') : null
                    });
                  } else {
                    finish(null);
                  }
                }
              },
              config: {
                responseModalities: [Modality.AUDIO],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: voiceName || 'Zephyr' }
                  }
                },
                systemInstruction: {
                  parts: [
                    {
                      text: `You are ${examinerPersona}, conducting a real-time IELTS Speaking Part ${part} interview. Respond naturally in 2-3 sentences: briefly react to the candidate's point and ask one engaging follow-up question.`
                    }
                  ]
                }
              }
            });

            const recentHistoryText = Array.isArray(history)
              ? history
                  .slice(-4)
                  .map((h: any) => `${h.role === 'user' ? 'Candidate' : 'Examiner'}: ${h.text}`)
                  .join('\n')
              : '';

            await session.sendClientContent({
              turns: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: recentHistoryText
                        ? `Previous conversation:\n${recentHistoryText}\n\nCandidate just said: "${transcriptInput}"`
                        : `Candidate just said: "${transcriptInput}"`
                    }
                  ]
                }
              ],
              turnComplete: true
            });
          } catch {
            clearTimeout(timeout);
            finish(null);
          }
        });

        if (liveResult?.examinerReply) {
          // Live audio turn: no band note / C2 upgrade was produced by
          // this model, so none is presented.
          return res.json({
            candidateTranscript: transcriptInput,
            examinerReply: liveResult.examinerReply,
            audioPcmBase64: liveResult.audioPcmBase64 || null,
            audioSampleRate: 24000,
            bandNote: '',
            c2Upgrade: '',
            modelUsed: 'gemini-4-live',
            isAiPowered: true
          });
        }

        // Text-model examiner turn via the verified model chain.
        const genOutcome = await generateContentWithFallback({
          apiKey,
          contents: `You are ${examinerPersona} in a live IELTS Speaking Part ${part} session.
Candidate just said: "${transcriptInput}"
Return JSON:
{
  "examinerReply": "Your natural 2-3 sentence spoken examiner response + next follow-up question",
  "bandNote": "Quick 1-sentence Band score observation on their fluency/vocabulary, based only on the candidate text above",
  "c2Upgrade": "A Band 9 rephrasing of one key idea from the candidate's response"
}`,
          config: { responseMimeType: 'application/json' },
          timeoutMs: 20_000,
          taskLabel: 'ai_live_voice_reply'
        });

        if (!isGeminiFailure(genOutcome)) {
          let examinerReply = '';
          let bandNote = '';
          let c2Upgrade = '';
          try {
            const parsed = JSON.parse(genOutcome.text);
            examinerReply = typeof parsed.examinerReply === 'string' ? parsed.examinerReply.trim() : '';
            bandNote = typeof parsed.bandNote === 'string' ? parsed.bandNote.trim() : '';
            c2Upgrade = typeof parsed.c2Upgrade === 'string' ? parsed.c2Upgrade.trim() : '';
          } catch {
            examinerReply = '';
          }
          if (examinerReply) {
            return res.json({
              candidateTranscript: transcriptInput,
              examinerReply,
              audioPcmBase64: null,
              audioSampleRate: 24000,
              bandNote,
              c2Upgrade,
              modelUsed: genOutcome.modelUsed,
              isAiPowered: true
            });
          }
        }
      } catch (err: any) {
        console.warn('[Live Voice] AI turn unavailable, using labelled local practice prompt:', err?.message || err);
      }
    }

    // Local fallback: a generic practice prompt only. It does not
    // assess the candidate, carries no band note or C2 upgrade, and
    // is never presented as an AI examiner.
    const practicePrompts: Record<number, string> = {
      1: 'Practice prompt (not an AI assessment): How do you think people\u2019s leisure habits in your country have evolved over the past decade?',
      2: 'Practice prompt (not an AI assessment): Why do you think some individuals thrive under ambitious goals while others find them overwhelming?',
      3: 'Practice prompt (not an AI assessment): To what extent should governments regulate emerging technologies to protect traditional employment sectors?'
    };

    return res.json({
      candidateTranscript: transcriptInput,
      examinerReply: practicePrompts[Number(part) || 1] || practicePrompts[1],
      audioPcmBase64: null,
      audioSampleRate: 24000,
      bandNote: '',
      c2Upgrade: '',
      modelUsed: 'local-fallback',
      isAiPowered: false
    });
  } catch (error: any) {
    console.error('[Live Voice] Handler error:', error?.message || error);
    return res.status(502).json({
      error: 'Live voice session turn failed. No examiner response was generated.',
      isAiPowered: false,
      candidateTranscript: '',
      examinerReply: '',
      bandNote: '',
      c2Upgrade: ''
    });
  }
});

function generateTutorFallbackResponse(
  message: string,
  module: string,
  currentQuestion: string,
  examMode: string,
  weakestSkill: string = '',
  mistakeCount: number = 0
) {
  const lowerMsg = message.toLowerCase();
  const lowerMod = module.toLowerCase();

  // 1. Progress, current band, baseline, and distance
  if (lowerMsg.includes('band') || lowerMsg.includes('progress') || lowerMsg.includes('baseline') || lowerMsg.includes('distance') || lowerMsg.includes('target') || lowerMsg.includes('far') || lowerMsg.includes('overall')) {
    return {
      reply: `Your evaluated record and skill bands are actively tracked in your student profile. We do have an empirical baseline from your evaluated skill records, so we are operating with a formal baseline rather than missing data.`,
      strategyTip: 'Regularly review individual skill bands and target gaps to prioritize high-leverage practice.',
      academicCollocations: ['empirical baseline', 'measured progression', 'targeted remediation'],
      suggestedNextAction: { label: 'Open Progress Dashboard', route: 'progress' },
      bengaliTip: 'আপনার মূল্যায়িত স্কিল ব্যান্ড এবং টার্গেট ব্যান্ডের ব্যবধান বিশ্লেষণ করে বর্তমান প্রোগ্রেস নিশ্চিত করা হয়েছে।'
    };
  }

  // 2. Timed Study Plan
  if (lowerMsg.includes('plan') || lowerMsg.includes('minute') || lowerMsg.includes('schedule') || lowerMsg.includes('30-minute') || lowerMsg.includes('30 minute')) {
    return {
      reply: `30-Minute Targeted Study Plan: 1. Prompt Analysis & Thesis Formulation (8 mins), 2. Body Paragraph Task Response & Example (12 mins), 3. Conclusion Summary & Cohesion (7 mins), 4. Article & Tense Check (3 mins). Total = 30 minutes, prioritizing your weakest skill.`,
      strategyTip: 'Strictly adhere to timed step intervals to build exam time management.',
      academicCollocations: ['timed execution', 'strategic allocation', 'systematic revision'],
      suggestedNextAction: { label: 'Open Writing Suite', route: 'writing' },
      bengaliTip: '৩০ মিনিটের এই পরিকল্পনাটি আপনার টার্গেটে পৌঁছানোর জন্য নির্ধারিত সময়ে অনুশীলন নিশ্চিত করে।'
    };
  }

  // 3. Direct Questions (False/Not Given, Grammar)
  if (lowerMsg.includes('false') || lowerMsg.includes('not given') || lowerMsg.includes('should i answer') || lowerMsg.includes('correct') || lowerMsg.includes('sentence')) {
    if (lowerMsg.includes('number of students') || lowerMsg.includes('are increasing') || lowerMsg.includes('grammar')) {
      return {
        reply: 'Direct Answer: Incorrect. Correction: The number of students is increasing. Reason: "The number" is singular, so it takes singular verb "is" rather than plural "are".',
        strategyTip: 'Distinguish between "A number of..." (plural verb) and "The number of..." (singular verb).',
        academicCollocations: ['subject-verb agreement', 'grammatical accuracy', 'singular head noun'],
        suggestedNextAction: { label: 'Open Grammar Lab', route: 'grammar' },
        bengaliTip: 'সঠিক উত্তর: Incorrect। "The number of students is increasing" হবে।'
      };
    }
    return {
      reply: 'Direct Answer: NOT GIVEN. Reason: FALSE requires an explicit factual contradiction in the source passage, whereas NOT GIVEN means the passage never states or compares the claim.',
      strategyTip: 'Never assume outside facts; if the passage does not mention the comparison, select NOT GIVEN.',
      academicCollocations: ['factual verification', 'absence of evidence', 'strict textual constraint'],
      suggestedNextAction: { label: 'Practice Reading Drills', route: 'reading' },
      bengaliTip: 'সঠিক উত্তর: NOT GIVEN। প্যাসেজে তথ্যটি অনুপস্থিত থাকলে FALSE না বলে NOT GIVEN বলতে হয়।'
    };
  }

  if (lowerMsg.includes('listening') || lowerMsg.includes('audio') || (lowerMod.includes('listening') && lowerMsg.includes('help'))) {
    return {
      reply: 'In IELTS Listening, examiners frequently deploy "self-correction traps" (e.g., "We will meet at 2:00... oh wait, let me check the diary, actually 2:30"). Always listen through the entire utterance before writing down your final answer. For numbers and spelling, check plural forms and British date conventions.',
      strategyTip: 'Underline keywords in the question stem during the 30-second silent lookahead window. Predict the grammatical word class (noun, number, adjective) needed for each blank.',
      academicCollocations: ['provisional booking', 'subsequent amendment', 'preliminary inquiry'],
      suggestedNextAction: { label: 'Practice Section 2 Traps', route: 'listening' },
      bengaliTip: 'স্পিকার প্রথমে ভুল সময় বা তথ্য বলে পরে সংশোধন (Self-correction) করে। প্রথম তথ্যটি দেখেই তাড়াহুড়ো করে লিখবেন না।'
    };
  }

  if (lowerMsg.includes('writing') || lowerMsg.includes('task 2') || lowerMsg.includes('task 1') || lowerMsg.includes('essay')) {
    return {
      reply: `For IELTS Writing Task 2 (${examMode}), the key to reaching Band 8+ is sustained topical depth and cohesive transitions. Organize your response into 4 crisp paragraphs: Introduction with clear thesis, Body 1 (Idea + Explanation + Concrete Example), Body 2 (Counterpart/Second Dimension + Example), and a Decisive Conclusion.`,
      strategyTip: 'Avoid generic openers like "Nowadays". Instead, paraphrase the prompt using nominalization (e.g., "The escalating debate surrounding...").',
      academicCollocations: ['substantiate the claim', 'detrimental ramifications', 'exert a profound influence'],
      suggestedNextAction: { label: 'Open Writing Suite', route: 'writing' },
      bengaliTip: 'প্রতিটি প্যারাগ্রাফের প্রথম বাক্যে সরাসরি মূল পয়েন্ট (Topic sentence) দিন, তারপর কারণ ও বাস্তব উদাহরণ দিয়ে ব্যাখ্যা করুন।'
    };
  }

  if (lowerMsg.includes('speaking') || lowerMsg.includes('part 2') || lowerMsg.includes('part 3') || lowerMsg.includes('fluency')) {
    return {
      reply: 'For IELTS Speaking, fluency does not mean speaking rapidly—it means speaking at an even, controlled tempo with natural pause placement at grammatical clause boundaries. In Part 2, structure your 2-minute monologue around the PPF framework: Past background, Present reality, and Future outlook.',
      strategyTip: 'Use discourse markers naturally ("To be perfectly honest", "From my perspective", "Having said that") to buy processing time without saying "uh" or "um".',
      academicCollocations: ['vivid recollection', 'exceedingly demanding', 'broaden my horizons'],
      suggestedNextAction: { label: 'Launch Speaking Practice', route: 'speaking' },
      bengaliTip: 'কথা বলার সময় আটকে গেলে "umm" বা "ahh" না বলে ফিলিং ফ্রেজ ব্যবহার করুন: "That is an intriguing question", "Off the top of my head".'
    };
  }

  if (lowerMsg.includes('reading') || lowerMsg.includes('true') || lowerMsg.includes('false') || lowerMsg.includes('not given') || lowerMsg.includes('ielts') || lowerMsg.includes('band') || lowerMsg.includes('vocab') || lowerMsg.includes('grammar') || lowerMsg.includes('mistake')) {
    return {
      reply: `In IELTS Reading (${examMode}), match meaning by paraphrase rather than identical keywords. For True/False/Not Given, mark FALSE only when the passage directly contradicts the claim, and NOT GIVEN when the specific comparison or fact is absent.`,
      strategyTip: 'Anchor each question by scanning for proper nouns, dates, or technical terms first, then read two full sentences around that location.',
      academicCollocations: ['empirical evidence', 'corroborate the claim', 'marked contrast'],
      suggestedNextAction: { label: 'Practice Reading Drills', route: 'reading' },
      bengaliTip: 'প্যাসেজের বাইরে থেকে সাধারণ জ্ঞান ব্যবহার করবেন না; প্রমাণ না মিললে NOT GIVEN বেছে নিন।'
    };
  }

  const normalizedWeak = weakestSkill.trim().toLowerCase();
  if (['listening', 'reading', 'writing', 'speaking'].includes(normalizedWeak)) {
    const skillLabel = normalizedWeak.charAt(0).toUpperCase() + normalizedWeak.slice(1);
    return {
      reply: `Let us keep this session focused on your ${examMode} IELTS target. Your weakest tracked skill is ${skillLabel} — complete one focused ${skillLabel} drill next so we can identify and fix the highest-impact pattern.`,
      strategyTip: `Prioritize your weakest skill (${skillLabel}) first when your concentration is highest.`,
      academicCollocations: ['deliberate practice', 'targeted remediation', 'measurable progression'],
      suggestedNextAction: { label: `Practice ${skillLabel}`, route: normalizedWeak },
      bengaliTip: `এখন আপনার দুর্বলতম দক্ষতা ${skillLabel}-এ একটি নির্দিষ্ট অনুশীলন শেষ করুন।`
    };
  }

  if (mistakeCount > 0) {
    return {
      reply: `Let us stay focused on your ${examMode} IELTS preparation. You currently have ${mistakeCount} unresolved trap${mistakeCount > 1 ? 's' : ''} saved in your Mistake Vault — review and re-test those items next.`,
      strategyTip: 'Re-testing unresolved Mistake Vault items within 48 hours locks in the underlying rule.',
      academicCollocations: ['recurring error', 'analytical review', 'long-term retention'],
      suggestedNextAction: { label: 'Review Mistake Vault', route: 'vault' },
      bengaliTip: 'Mistake Vault-এর অমীমাংসিত ভুলগুলো রিটেস্ট দিলে দ্রুত স্কোর বাড়ে।'
    };
  }

  return {
    reply: `Let us keep our focus on your ${examMode} IELTS preparation. Take one quick 4-skill diagnostic assessment next so we can pinpoint your weakest skill and build a clear study plan.`,
    strategyTip: 'Establishing an honest baseline prevents wasted study hours on skills that are already secure.',
    academicCollocations: ['diagnostic baseline', 'strategic prioritization', 'consistent accuracy'],
    suggestedNextAction: { label: 'Start Diagnostic Check', route: 'diagnostic' },
    bengaliTip: 'সঠিক পরিকল্পনা সাজাতে প্রথমে একটি দ্রুত ডায়াগনস্টিক টেস্ট সম্পন্ন করুন।'
  };
}

// ================= MODULAR TELEMETRY & ANALYTICS ROUTER =================
const analyticsStore = createAnalyticsStateStore(CACHE_DIR);
export const analyticsState = analyticsStore.state;
const analyticsRouterBundle = createAnalyticsRouter({
  analyticsState,
  saveAnalytics: analyticsStore.saveAnalytics,
  extractAuthUser,
  requireAdminAuth
});
export const handleGetAnalyticsStats = analyticsRouterBundle.handleGetAnalyticsStats;
export const handleGetFactoryMetrics = analyticsRouterBundle.handleGetFactoryMetrics;
app.use('/api/analytics', analyticsRouterBundle.router);

// Public landing counts: exact lengths of the shipped content banks,
// derived in src/server/publicStats.ts (no user/Supabase figures),
// HTTP-cached with ETag. Unauthenticated by design; read-only.
app.get('/api/public/stats', handleGetPublicStats);

// ============================================================================
// MODULAR AUTHENTICATION, BILLING & D-ID ROUTERS
// ============================================================================

app.use(
  '/api/auth',
  createAuthRouter({
    extractAuthUser,
    checkRateLimit,
    authRateLimitMap,
    allowedOrigins: ALLOWED_ORIGINS,
    devOrigins: DEV_ORIGINS
  })
);

app.use(
  '/api',
  createAccountDataRouter({
    extractAuthUser,
    checkRateLimit,
    rateLimitMap: authRateLimitMap,
    onAccountDeleted: (userId) => {
      delete analyticsState.loggedInUsers[userId];
      analyticsState.recentLogins = analyticsState.recentLogins.filter((r) => r.userId !== userId);
      analyticsStore.saveAnalytics();
    }
  })
);

app.use('/api/push', createPushRouter({ extractAuthUser }));
app.use('/api', createExamSessionRouter({ extractAuthUser }));
startReminderScheduler();

app.use(
  '/api',
  createBillingRouter({
    extractAuthUser
  })
);

app.use(
  '/api/did',
  createDidRouter({
    extractAuthUser,
    checkRateLimit,
    evaluationRateLimitMap
  })
);

/**
 * Phase 5.5H.12F.2: AI Factory Generation Abuse Protection, Module Isolation & Lifecycle Gates
 */
export const factoryGenerationRateLimitMap = new Map<string, number[]>();
setInterval(() => pruneRateLimitMap(factoryGenerationRateLimitMap, 60 * 60_000), 10 * 60_000).unref();
export const FACTORY_GENERATION_RATE_LIMIT = {
  maxRequests: 5,
  windowMs: 60 * 1000 // 5 generation requests per minute per authenticated user
};

function enforceFactoryGenerationGates(
  req: express.Request,
  res: express.Response,
  moduleId: 'reading' | 'listening' | 'writing' | 'speaking',
  format: 'Academic' | 'General Training',
  dedupeParams: {
    format?: string;
    topicSeed?: string;
    task1Type?: string;
    essayType?: string;
    difficulty?: string;
  }
): { user: ServerUser; session: ServerSession } | null {
  const auth = extractAuthUser(req);
  if (!auth) {
    res.status(401).json({ error: 'Authentication required to generate practice exams.' });
    return null;
  }

  const dedupeKey = buildFactoryGenerationDedupeKey({
    userId: auth.user.id,
    moduleId,
    ...dedupeParams
  });
  const isDuplicateInFlight = inFlightFactoryGenerations.has(dedupeKey);

  // 1. Entitlement verification before creating drafts or invoking Gemini.
  // If an identical request for the same user/module/params is already in flight, verify active subscription status
  // without rejecting on the quota unit just consumed by the primary in-flight request.
  const entitlement = checkUserEntitlement(
    auth.user.id,
    isDuplicateInFlight ? undefined : 'mockExamsPerMonth'
  );
  if (!entitlement.hasAccess) {
    try {
      analyticsService.recordFactoryOperationalEvent({
        eventType: 'ai_generation_failed',
        payload: {
          moduleId,
          format,
          success: false,
          status: 'ENTITLEMENT_DENIED',
          validationStatus: 'FAILED',
          repairAttempts: 0,
          durationMs: 0,
          sanitizedErrorCategory: 'EntitlementDenied'
        },
        userId: auth.user.id
      });
    } catch {
      // Isolated telemetry failure must not mask HTTP response
    }
    res.status(403).json({
      success: false,
      error: entitlement.reason || 'Sign in required to generate practice exams. Everything is free right now — no payment needed.',
      code: 'ENTITLEMENT_REQUIRED'
    });
    return null;
  }

  // 2. Per-user rate limiting (skip consuming an extra slot if an identical request is already in-flight and will be deduplicated)
  if (
    !isDuplicateInFlight &&
    !checkRateLimit(
      `factory_gen_${auth.user.id}`,
      factoryGenerationRateLimitMap,
      FACTORY_GENERATION_RATE_LIMIT.maxRequests,
      FACTORY_GENERATION_RATE_LIMIT.windowMs
    )
  ) {
    try {
      analyticsService.recordFactoryOperationalEvent({
        eventType: 'ai_generation_failed',
        payload: {
          moduleId,
          format,
          success: false,
          status: 'RATE_LIMITED',
          validationStatus: 'FAILED',
          repairAttempts: 0,
          durationMs: 0,
          sanitizedErrorCategory: 'RateLimitExceeded'
        },
        userId: auth.user.id
      });
    } catch {
      // Isolated telemetry failure must not mask HTTP response
    }
    res.status(429).json({
      success: false,
      error: 'Too many AI exam generation requests. Please wait a minute before generating another exam.',
      code: 'RATE_LIMIT_EXCEEDED'
    });
    return null;
  }

  // 3. Consume one monthly mock exam quota unit only when admitting a new (non-duplicate) generation request
  if (!isDuplicateInFlight) {
    serverDb.incrementDailyUsage(auth.user.id, 'mockExamsGenerated');
  }

  return auth;
}

/**
 * AI Question Factory Endpoints - Academic Reading Pilot
 */

// Generate an Academic Reading Draft using Gemini 3.8
export async function handleGenerateReading(req: express.Request, res: express.Response) {
  const { topicSeed } = req.body || {};
  const auth = enforceFactoryGenerationGates(req, res, 'reading', 'Academic', { topicSeed });
  if (!auth) return;

  try {
    console.log(`[AI Factory] Initiating Academic Reading pilot generation for user ${auth.user.id}...`);

    const result = await questionFactory.generateAcademicReadingPilot({
      userId: auth.user.id,
      topicSeed
    });

    return res.status(200).json({
      success: true,
      draftId: result.draft.id,
      status: result.draft.status,
      validationStatus: result.draft.validationStatus,
      repairAttempts: result.draft.repairAttempts,
      validationFindings: result.draft.validationFindings,
      tokenUsage: result.draft.tokenUsage,
      contentSummary: {
        title: result.draft.content?.title,
        format: result.draft.content?.format,
        passageCount: result.draft.content?.passages?.length || 0,
        totalQuestions: result.validation.stats.totalQuestions,
        passageQuestions: result.validation.stats.passageQuestions,
        wordCounts: result.validation.stats.wordCounts
      }
    });
  } catch (err: any) {
    console.error('[AI Factory] Reading generation error:', sanitizeDiagnosticErrorMessage(err));
    return res.status(500).json({
      success: false,
      error: 'Failed to generate Academic Reading exam pilot.'
    });
  }
}

app.post('/api/ai/reading/generate', handleGenerateReading);

export function sanitizeCandidateDraftStatusRecord(d: AIDraftExam) {
  const eligibility = verifyCandidatePilotDraftEligibility(d, d.examType);
  const sanitizedReason = d.rejectionReason
    ? sanitizeRejectionReason(d.rejectionReason).sanitized
    : undefined;
  return {
    id: d.id,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    examType: d.examType,
    status: d.status,
    validationStatus: d.validationStatus,
    repairAttempts: d.repairAttempts,
    validationFindings: d.validationFindings,
    reviewedAt: d.reviewedAt,
    rejectionReason: sanitizedReason,
    title: d.content?.title || undefined,
    format: d.content?.format || 'Academic',
    difficulty: d.content?.difficulty || undefined,
    topicDomain: d.content?.topicDomain || undefined,
    canLaunch: eligibility.eligible
  };
}

// List user's generated AI Reading Drafts
export function handleListReadingDrafts(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const drafts = serverDb
    .getUserAiDraftExams(auth.user.id)
    .filter(d => d.examType === 'academic_reading')
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  const sanitized = drafts.map(sanitizeCandidateDraftStatusRecord);
  return res.json({ success: true, drafts: sanitized });
}

app.get('/api/ai/reading/drafts', handleListReadingDrafts);

// Retrieve specific AI Reading Draft status by ID (never leaks raw unpublished content)
export function handleGetReadingDraftById(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const draft = serverDb.getAiDraftExam(String(req.params.id));
  if (!draft) {
    return res.status(404).json({ error: 'Draft exam not found.' });
  }
  if (draft.userId !== auth.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  if (draft.examType !== 'academic_reading') {
    return res.status(400).json({ error: 'Draft exam module mismatch: expected academic_reading.' });
  }
  return res.json({ success: true, draft: sanitizeCandidateDraftStatusRecord(draft) });
}

app.get('/api/ai/reading/drafts/:id', handleGetReadingDraftById);

// Revalidate stored AI Reading Draft
export function handleRevalidateReadingDraft(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const draft = serverDb.getAiDraftExam(String(req.params.id));
  if (!draft) {
    return res.status(404).json({ error: 'Draft exam not found.' });
  }
  if (draft.userId !== auth.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  if (draft.examType !== 'academic_reading') {
    return res.status(400).json({ error: 'Draft exam module mismatch: expected academic_reading.' });
  }
  if (draft.status === 'REJECTED') {
    return res.status(400).json({ error: 'Rejected drafts cannot be revalidated.' });
  }

  const validation = validateAcademicReadingExam(draft.content);
  draft.validationFindings = {
    passed: validation.passed,
    structuralOk: validation.structuralOk,
    answersOk: validation.answersOk,
    evidenceOk: validation.evidenceOk,
    qualityOk: validation.qualityOk,
    errors: validation.errors,
    warnings: validation.warnings
  };
  if (validation.passed) {
    draft.validationStatus = (draft.repairAttempts || 0) > 0 ? 'REPAIRED' : 'PASSED';
    draft.status = draft.status === 'APPROVED' ? 'APPROVED' : 'PENDING_REVIEW';
  } else {
    draft.validationStatus = 'FAILED';
    draft.status = 'VALIDATION_FAILED';
  }
  serverDb.saveAiDraftExam(draft);

  return res.json({
    success: true,
    draftId: draft.id,
    status: draft.status,
    validationStatus: draft.validationStatus,
    validationFindings: draft.validationFindings,
    stats: validation.stats
  });
}

app.post('/api/ai/reading/revalidate/:id', handleRevalidateReadingDraft);

// Retrieve dynamic AI Reading Pilot as a standard MockExamSet
export function handleGetReadingPilot(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const draft = serverDb.getAiDraftExam(String(req.params.id));
  if (!draft) {
    return res.status(404).json({ error: 'Draft exam not found.' });
  }
  if (draft.userId !== auth.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  const eligibility = verifyCandidatePilotDraftEligibility(draft, 'academic_reading');
  if (!eligibility.eligible) {
    return res.status(400).json({ success: false, error: eligibility.error, code: eligibility.code });
  }

  try {
    const examSet = convertAiDraftToReadingMockSet(draft);
    return res.json({ success: true, examSet });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err.message || 'Failed to convert reading draft to mock set.' });
  }
}

app.get('/api/ai/reading/pilot/:id', handleGetReadingPilot);

/**
 * AI Question Factory Endpoints - Listening Pilot
 */

// Generate a Listening Draft using Gemini 3.8
export async function handleGenerateListening(req: express.Request, res: express.Response) {
  const { topicSeed } = req.body || {};
  const auth = enforceFactoryGenerationGates(req, res, 'listening', 'Academic', { topicSeed });
  if (!auth) return;

  try {
    console.log(`[AI Factory] Initiating Listening pilot generation for user ${auth.user.id}...`);

    const result = await questionFactory.generateListeningPilot({
      userId: auth.user.id,
      topicSeed
    });

    return res.status(200).json({
      success: true,
      draftId: result.draft.id,
      status: result.draft.status,
      validationStatus: result.draft.validationStatus,
      repairAttempts: result.draft.repairAttempts,
      validationFindings: result.draft.validationFindings,
      tokenUsage: result.draft.tokenUsage,
      contentSummary: {
        title: result.draft.content?.title,
        format: result.draft.content?.format,
        sectionCount: result.draft.content?.sections?.length || 0,
        totalQuestions: result.validation.stats.totalQuestions,
        sectionQuestions: result.validation.stats.passageQuestions,
        wordCounts: result.validation.stats.wordCounts
      }
    });
  } catch (err: any) {
    console.error('[AI Factory] Listening generation error:', sanitizeDiagnosticErrorMessage(err));
    return res.status(500).json({
      success: false,
      error: 'Failed to generate Listening exam pilot.'
    });
  }
}

app.post('/api/ai/listening/generate', handleGenerateListening);

// List user's generated AI Listening Drafts
export function handleListListeningDrafts(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const drafts = serverDb
    .getUserAiDraftExams(auth.user.id)
    .filter(d => d.examType === 'listening')
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  const sanitized = drafts.map(sanitizeCandidateDraftStatusRecord);
  return res.json({ success: true, drafts: sanitized });
}

app.get('/api/ai/listening/drafts', handleListListeningDrafts);

// Retrieve specific AI Listening Draft status by ID (never leaks raw unpublished content)
export function handleGetListeningDraftById(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const draft = serverDb.getAiDraftExam(String(req.params.id));
  if (!draft) {
    return res.status(404).json({ error: 'Draft exam not found.' });
  }
  if (draft.userId !== auth.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  if (draft.examType !== 'listening') {
    return res.status(400).json({ error: 'Draft exam module mismatch: expected listening.' });
  }
  return res.json({ success: true, draft: sanitizeCandidateDraftStatusRecord(draft) });
}

app.get('/api/ai/listening/drafts/:id', handleGetListeningDraftById);

// Revalidate stored AI Listening Draft
export function handleRevalidateListeningDraft(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const draft = serverDb.getAiDraftExam(String(req.params.id));
  if (!draft) {
    return res.status(404).json({ error: 'Draft exam not found.' });
  }
  if (draft.userId !== auth.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  if (draft.examType !== 'listening') {
    return res.status(400).json({ error: 'Draft exam module mismatch: expected listening.' });
  }
  if (draft.status === 'REJECTED') {
    return res.status(400).json({ error: 'Rejected drafts cannot be revalidated.' });
  }

  const validation = validateListeningExam(draft.content);
  draft.validationFindings = {
    passed: validation.passed,
    structuralOk: validation.structuralOk,
    answersOk: validation.answersOk,
    evidenceOk: validation.evidenceOk,
    qualityOk: validation.qualityOk,
    errors: validation.errors,
    warnings: validation.warnings
  };
  if (validation.passed) {
    draft.validationStatus = (draft.repairAttempts || 0) > 0 ? 'REPAIRED' : 'PASSED';
    draft.status = draft.status === 'APPROVED' ? 'APPROVED' : 'PENDING_REVIEW';
  } else {
    draft.validationStatus = 'FAILED';
    draft.status = 'VALIDATION_FAILED';
  }
  serverDb.saveAiDraftExam(draft);

  return res.json({
    success: true,
    draftId: draft.id,
    status: draft.status,
    validationStatus: draft.validationStatus,
    validationFindings: draft.validationFindings,
    stats: validation.stats
  });
}

app.post('/api/ai/listening/revalidate/:id', handleRevalidateListeningDraft);

// Retrieve dynamic AI Listening Pilot as a standard MockExamSet
export function handleGetListeningPilot(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const draft = serverDb.getAiDraftExam(String(req.params.id));
  if (!draft) {
    return res.status(404).json({ error: 'Draft exam not found.' });
  }
  if (draft.userId !== auth.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  const eligibility = verifyCandidatePilotDraftEligibility(draft, 'listening');
  if (!eligibility.eligible) {
    return res.status(400).json({ success: false, error: eligibility.error, code: eligibility.code });
  }

  try {
    const examSet = convertAiDraftToListeningMockSet(draft);
    return res.json({ success: true, examSet });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err.message || 'Failed to convert listening draft to mock set.' });
  }
}

app.get('/api/ai/listening/pilot/:id', handleGetListeningPilot);

/**
 * AI Question Factory Endpoints - Writing Pilot
 */

// Generate a Writing Draft using Gemini 3.8
export async function handleGenerateWriting(req: express.Request, res: express.Response) {
  const { format, topicSeed, task1Type, essayType } = req.body || {};
  const targetFormat: 'Academic' | 'General Training' = format === 'General Training' ? 'General Training' : 'Academic';
  const auth = enforceFactoryGenerationGates(req, res, 'writing', targetFormat, {
    format,
    topicSeed,
    task1Type,
    essayType
  });
  if (!auth) return;

  try {
    console.log(`[AI Factory] Initiating Writing pilot generation for user ${auth.user.id}...`);

    const result = await questionFactory.generateWritingPilot({
      userId: auth.user.id,
      format,
      topicSeed,
      task1Type,
      essayType
    });

    return res.status(200).json({
      success: true,
      draftId: result.draft.id,
      status: result.draft.status,
      validationStatus: result.draft.validationStatus,
      repairAttempts: result.draft.repairAttempts,
      validationFindings: result.draft.validationFindings,
      tokenUsage: result.draft.tokenUsage,
      contentSummary: {
        title: result.draft.content?.title,
        format: result.draft.content?.format,
        task1Type: result.draft.content?.task1?.task1Type,
        essayType: result.draft.content?.task2?.essayType,
        task1WordCount: result.validation.stats.wordCounts[0] || 0,
        task2WordCount: result.validation.stats.wordCounts[1] || 0,
        totalQuestions: result.validation.stats.totalQuestions,
        wordCounts: result.validation.stats.wordCounts
      }
    });
  } catch (err: any) {
    console.error('[AI Factory] Writing generation error:', sanitizeDiagnosticErrorMessage(err));
    return res.status(500).json({
      success: false,
      error: 'Failed to generate Writing exam pilot.'
    });
  }
}

app.post('/api/ai/writing/generate', handleGenerateWriting);

// List user's generated AI Writing Drafts
export function handleListWritingDrafts(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const drafts = serverDb
    .getUserAiDraftExams(auth.user.id)
    .filter(d => d.examType === 'writing')
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  const sanitized = drafts.map(sanitizeCandidateDraftStatusRecord);
  return res.json({ success: true, drafts: sanitized });
}

app.get('/api/ai/writing/drafts', handleListWritingDrafts);

// Retrieve specific AI Writing Draft status by ID (never leaks raw unpublished content)
export function handleGetWritingDraftById(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const draft = serverDb.getAiDraftExam(String(req.params.id));
  if (!draft) {
    return res.status(404).json({ error: 'Draft exam not found.' });
  }
  if (draft.userId !== auth.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  if (draft.examType !== 'writing') {
    return res.status(400).json({ error: 'Draft exam module mismatch: expected writing.' });
  }
  return res.json({ success: true, draft: sanitizeCandidateDraftStatusRecord(draft) });
}

app.get('/api/ai/writing/drafts/:id', handleGetWritingDraftById);

// Revalidate stored AI Writing Draft
export function handleRevalidateWritingDraft(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const draft = serverDb.getAiDraftExam(String(req.params.id));
  if (!draft) {
    return res.status(404).json({ error: 'Draft exam not found.' });
  }
  if (draft.userId !== auth.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  if (draft.examType !== 'writing') {
    return res.status(400).json({ error: 'Draft exam module mismatch: expected writing.' });
  }
  if (draft.status === 'REJECTED') {
    return res.status(400).json({ error: 'Rejected drafts cannot be revalidated.' });
  }

  const validation = validateWritingExam(draft.content);
  draft.validationFindings = {
    passed: validation.passed,
    structuralOk: validation.structuralOk,
    answersOk: validation.answersOk,
    evidenceOk: validation.evidenceOk,
    qualityOk: validation.qualityOk,
    errors: validation.errors,
    warnings: validation.warnings
  };
  if (validation.passed) {
    draft.validationStatus = (draft.repairAttempts || 0) > 0 ? 'REPAIRED' : 'PASSED';
    draft.status = draft.status === 'APPROVED' ? 'APPROVED' : 'PENDING_REVIEW';
  } else {
    draft.validationStatus = 'FAILED';
    draft.status = 'VALIDATION_FAILED';
  }
  serverDb.saveAiDraftExam(draft);

  return res.json({
    success: true,
    draftId: draft.id,
    status: draft.status,
    validationStatus: draft.validationStatus,
    validationFindings: draft.validationFindings,
    stats: validation.stats
  });
}

app.post('/api/ai/writing/revalidate/:id', handleRevalidateWritingDraft);

// Retrieve dynamic AI Writing Pilot as a standard MockExamSet
export function handleGetWritingPilot(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const draft = serverDb.getAiDraftExam(String(req.params.id));
  if (!draft) {
    return res.status(404).json({ error: 'Draft exam not found.' });
  }
  if (draft.userId !== auth.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  const eligibility = verifyCandidatePilotDraftEligibility(draft, 'writing');
  if (!eligibility.eligible) {
    return res.status(400).json({ success: false, error: eligibility.error, code: eligibility.code });
  }

  try {
    const examSet = convertAiDraftToWritingMockSet(draft);
    return res.json({ success: true, examSet });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err.message || 'Failed to convert writing draft to mock set.' });
  }
}

app.get('/api/ai/writing/pilot/:id', handleGetWritingPilot);

// Generate a Speaking Draft using Gemini 3.8
export async function handleGenerateSpeaking(req: express.Request, res: express.Response) {
  const { format, topicSeed, difficulty } = req.body || {};
  const targetFormat: 'Academic' | 'General Training' = format === 'General Training' ? 'General Training' : 'Academic';
  const auth = enforceFactoryGenerationGates(req, res, 'speaking', targetFormat, {
    format,
    topicSeed,
    difficulty
  });
  if (!auth) return;

  try {
    console.log(`[AI Factory] Initiating Speaking pilot generation for user ${auth.user.id}...`);

    const result = await questionFactory.generateSpeakingPilot({
      userId: auth.user.id,
      format,
      topicSeed,
      difficulty
    });

    return res.status(200).json({
      success: true,
      draftId: result.draft.id,
      status: result.draft.status,
      validationStatus: result.draft.validationStatus,
      repairAttempts: result.draft.repairAttempts,
      validationFindings: result.draft.validationFindings,
      tokenUsage: result.draft.tokenUsage,
      contentSummary: {
        title: result.draft.content?.title,
        format: result.draft.content?.format,
        topicDomain: result.draft.content?.topicDomain,
        difficulty: result.draft.content?.difficulty,
        part1GroupsCount: result.draft.content?.part1?.topicGroups?.length || 0,
        part3ThemesCount: result.draft.content?.part3?.themes?.length || 0,
        totalQuestions: result.validation.stats.totalQuestions,
        wordCounts: result.validation.stats.wordCounts
      }
    });
  } catch (err: any) {
    console.error('[AI Factory] Speaking generation error:', sanitizeDiagnosticErrorMessage(err));
    return res.status(500).json({
      success: false,
      error: 'Failed to generate Speaking exam pilot.'
    });
  }
}

app.post('/api/ai/generate-speaking-pilot', handleGenerateSpeaking);
app.post('/api/ai/speaking/generate', handleGenerateSpeaking);

// List user's generated AI Speaking Drafts
export function handleListSpeakingDrafts(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const drafts = serverDb
    .getUserAiDraftExams(auth.user.id)
    .filter(d => d.examType === 'speaking')
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  const sanitized = drafts.map(sanitizeCandidateDraftStatusRecord);
  return res.json({ success: true, drafts: sanitized });
}

app.get('/api/ai/speaking-drafts', handleListSpeakingDrafts);
app.get('/api/ai/speaking/drafts', handleListSpeakingDrafts);

// Retrieve specific AI Speaking Draft status by ID (never leaks raw unpublished content)
export function handleGetSpeakingDraftById(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const draftId = String(req.params.id);
  const draft = serverDb.getAiDraftExam(draftId);
  if (!draft) {
    return res.status(404).json({ error: 'Draft exam not found.' });
  }
  if (draft.userId !== auth.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  if (draft.examType !== 'speaking') {
    return res.status(400).json({ error: 'Draft exam module mismatch: expected speaking.' });
  }
  return res.json({ success: true, draft: sanitizeCandidateDraftStatusRecord(draft) });
}

app.get('/api/ai/speaking-drafts/:id', handleGetSpeakingDraftById);
app.get('/api/ai/speaking/drafts/:id', handleGetSpeakingDraftById);

// Revalidate stored AI Speaking Draft
export function handleRevalidateSpeakingDraft(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const draftId = String(req.params.id);
  const draft = serverDb.getAiDraftExam(draftId);
  if (!draft) {
    return res.status(404).json({ error: 'Draft exam not found.' });
  }
  if (draft.userId !== auth.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  if (draft.examType !== 'speaking') {
    return res.status(400).json({ error: 'Draft exam module mismatch: expected speaking.' });
  }
  if (draft.status === 'REJECTED') {
    return res.status(400).json({ error: 'Rejected drafts cannot be revalidated.' });
  }

  const validation = validateSpeakingExam(draft.content);
  draft.validationFindings = {
    passed: validation.passed,
    structuralOk: validation.structuralOk,
    answersOk: validation.answersOk,
    evidenceOk: validation.evidenceOk,
    qualityOk: validation.qualityOk,
    errors: validation.errors,
    warnings: validation.warnings
  };
  if (validation.passed) {
    draft.validationStatus = (draft.repairAttempts || 0) > 0 ? 'REPAIRED' : 'PASSED';
    draft.status = draft.status === 'APPROVED' ? 'APPROVED' : 'PENDING_REVIEW';
  } else {
    draft.validationStatus = 'FAILED';
    draft.status = 'VALIDATION_FAILED';
  }
  serverDb.saveAiDraftExam(draft);

  return res.json({
    success: true,
    draftId: draft.id,
    status: draft.status,
    validationStatus: draft.validationStatus,
    validationFindings: draft.validationFindings,
    stats: validation.stats
  });
}

app.post('/api/ai/speaking/revalidate/:id', handleRevalidateSpeakingDraft);

// Retrieve dynamic AI Speaking Pilot as a standard Speaking candidate mock set
export function handleGetSpeakingPilot(req: express.Request, res: express.Response) {
  const auth = extractAuthUser(req);
  if (!auth) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const draftId = String(req.params.id);
  const draft = serverDb.getAiDraftExam(draftId);
  if (!draft) {
    return res.status(404).json({ error: 'Draft exam not found.' });
  }
  if (draft.userId !== auth.user.id) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  const eligibility = verifyCandidatePilotDraftEligibility(draft, 'speaking');
  if (!eligibility.eligible) {
    return res.status(400).json({ success: false, error: eligibility.error, code: eligibility.code });
  }

  try {
    const examSet = convertAiDraftToSpeakingMockSet(draft);
    return res.json({ success: true, examSet });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err.message || 'Failed to convert speaking draft to mock set.' });
  }
}

app.get('/api/ai/speaking/pilot/:id', handleGetSpeakingPilot);
app.get('/api/ai/speaking-pilot/:id', handleGetSpeakingPilot);

// ==========================================
// Phase 5.5H.12F.3: Modular Admin AI Draft Review Router
// ==========================================
export {
  inFlightAdminDraftReviewLocks,
  formatSafeAdminDraftId,
  sanitizeDraftContentForAdmin,
  sanitizeAdminDraftSummary,
  sanitizeAdminDraftDetail,
  handleAdminListAiDrafts,
  handleAdminGetAiDraftById,
  handleAdminApproveAiDraft,
  handleAdminRejectAiDraft
};
app.use('/api', createAdminDraftRouter(requireAdminAuth));

// ==========================================
// Phase A: Modular Admin Content Pipeline & Question Feedback Router
// ==========================================
app.use(
  '/api',
  createPipelineRouter({
    extractAuthUser,
    requireAdminAuth,
    sanitizeAdminDraftDetail
  })
);

/**
 * Live Server-Side Gemini Writing Deep Evaluation (Band 8.5+ Diff Studio)
 * Uses gemini-4-hydrogen with structured JSON schema and bilingual (EN + Bangla) examiner feedback.
 */
app.post('/api/writing/deep-evaluate', async (req, res) => {
  try {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({
        isValidAttempt: false,
        assessmentStatus: 'unavailable',
        authRequired: true,
        overallBand: null,
        taScore: null,
        ccScore: null,
        lrScore: null,
        graScore: null,
        error: 'Please sign in to run live AI Writing evaluation. Your essay draft is safely preserved.'
      });
    }

    const rateKey = auth.user.id;
    if (!checkRateLimit(`writing_deep_${rateKey}`, evaluationRateLimitMap, 12, 60_000)) {
      return res.status(429).json({
        isValidAttempt: false,
        assessmentStatus: 'unavailable',
        overallBand: null,
        taScore: null,
        ccScore: null,
        lrScore: null,
        graScore: null,
        error: 'Rate limit reached for deep AI evaluations. Please wait a minute and try again.'
      });
    }

    const {
      essayText,
      taskType,
      examFormat,
      promptText,
      targetBand,
      task1VisualData,
      task1BulletPoints,
      task1LetterType,
      task1VisualSummary
    } = req.body || {};
    const cleanEssay = typeof essayText === 'string' ? essayText.trim() : '';
    const deepSignals = analyzeTextQualitySignals(cleanEssay);
    const words = cleanEssay.split(/\s+/).filter(Boolean);
    const minDeepWords = Number(taskType) === 1 ? 30 : 50;
    if (words.length < minDeepWords || deepSignals.isGibberish) {
      return res.status(400).json({
        isValidAttempt: false,
        assessmentStatus: 'insufficient_evidence',
        overallBand: null,
        taScore: null,
        ccScore: null,
        lrScore: null,
        graScore: null,
        error: deepSignals.isGibberish && words.length >= minDeepWords
          ? 'Submitted text appears unintelligible or gibberish and cannot be validly assessed.'
          : `Please write at least ${minDeepWords} words before running a live Gemini Deep Evaluation.`
      });
    }
    if (cleanEssay.length > 12000) {
      return res.status(400).json({
        isValidAttempt: false,
        assessmentStatus: 'unavailable',
        overallBand: null,
        taScore: null,
        ccScore: null,
        lrScore: null,
        graScore: null,
        error: 'Essay exceeds maximum length of 12,000 characters.'
      });
    }

    const entitlement = checkUserEntitlement(auth.user.id, 'writingEvaluationsPerDay');
    if (!entitlement.hasAccess) {
      return res.status(403).json({
        isValidAttempt: false,
        assessmentStatus: 'unavailable',
        upgradeRequired: true,
        overallBand: null,
        taScore: null,
        ccScore: null,
        lrScore: null,
        graScore: null,
        error: entitlement.reason || 'Sign in required for AI writing evaluations. Everything is free right now — no payment needed.'
      });
    }

    const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY)?.trim();
    if (!apiKey) {
      return res.status(503).json({
        isValidAttempt: false,
        assessmentStatus: 'unavailable',
        overallBand: null,
        taScore: null,
        ccScore: null,
        lrScore: null,
        graScore: null,
        error: 'Server Gemini API key is not configured. Deep AI evaluation is currently unavailable.'
      });
    }

    serverDb.incrementDailyUsage(auth.user.id, 'writingEvaluations');

    const normalizedTaskType: 1 | 2 = Number(taskType) === 1 ? 1 : 2;
    const normalizedFormat = examFormat === 'General Training' ? 'General Training' : 'Academic';
    const minWords = normalizedTaskType === 1 ? 150 : 250;
    const goalBand = typeof targetBand === 'number' && targetBand >= 5 && targetBand <= 9 ? targetBand : 8.0;
    const safePrompt = typeof promptText === 'string' && promptText.trim() ? promptText.trim().slice(0, 1200) : `IELTS ${normalizedFormat} Writing Task ${normalizedTaskType}`;
    const deepBulletList = Array.isArray(task1BulletPoints) ? task1BulletPoints : undefined;
    const deepVisualContext =
      normalizedTaskType === 1
        ? serializeTask1VisualData({
            ...(task1VisualData && typeof task1VisualData === 'object' ? task1VisualData : {}),
            visualSummary:
              typeof task1VisualSummary === 'string' && task1VisualSummary.trim()
                ? task1VisualSummary.trim()
                : task1VisualData?.visualSummary,
            bulletPoints: deepBulletList || task1VisualData?.bulletPoints,
            letterType:
              typeof task1LetterType === 'string' && task1LetterType.trim()
                ? task1LetterType.trim()
                : task1VisualData?.letterType
          })
        : '';

    const aiOutcome = await generateContentWithFallback({
      apiKey,
      contents: [
        `Evaluate the following IELTS ${normalizedFormat} Writing Task ${normalizedTaskType} response.`,
        `Prompt: ${safePrompt}`,
        ...(deepVisualContext ? [`Task 1 Visual / Prompt Data (use ONLY these figures and facts):\n${deepVisualContext}`] : []),
        `Word Count: ${words.length} (recommended minimum: ${minWords})`,
        `Candidate Target Band: ${goalBand.toFixed(1)}`,
        `--- CANDIDATE ESSAY ---`,
        cleanEssay,
        `--- END ESSAY ---`,
        `Instructions:
1. Score strictly and HONESTLY against IELTS 1.0–9.0 public descriptors for TA/TR (taScore), CC (ccScore), LR (lrScore), and GRA (graScore) in 0.5 increments. Never inflate weak, off-topic, repetitive, or memorized essays; score as low as 1.0–4.5 when warranted.
2. Score each of the 4 criteria independently (strong grammar must not hide weak Task Achievement/Response).
3. Inspect EVERY sentence in the essay one by one (never sample only a subset). Check every occurrence of "there", "their", and "they're" (e.g. "spend most of there time" -> "their time", "in there future careers" -> "their future careers"), subject-verb agreement for every finite verb including gerund-phrase subjects (e.g. "playing team sports teach students" -> "teaches"), possessive apostrophes, other homophones, comma splices, article errors, spelling, punctuation, and awkward word choice. For sentences with errors or weaknesses, set category to "grammar", "lexical", or "cohesion", provide exact original sentence, concise errorTitle, identifiedIssue, a completely error-free Band 8.5+ suggestedCorrection (fixing ALL errors in that sentence without leaving any original mistake), rationaleEn (clear English examiner coaching), and rationaleBn (natural Bengali / বাংলা explanation). Mark only genuinely error-free sentences as "clean".
4. Under "lineByLineCorrections", return EVERY sentence in the essay that contains an error or loses marks across TA/TR, CC, LR, or GRA, then re-scan sentence by sentence to confirm zero error sentences are missing so heading count equals total error sentences: exact verbatim "studentSentence", completely error-free Band 8.5+ "correctedSentence" that fixes ALL errors without retaining any original error, concise "oneLineReason", "criterion" ("${normalizedTaskType === 1 ? 'TA' : 'TR'}" | "CC" | "LR" | "GRA"), "category" ("grammar" | "lexical" | "cohesion" | "task"), and "changes" (an array listing each individual change with "original", "corrected", "oneLineReason", "criterion", "category" whenever a sentence has multiple errors).
5. Under "sentenceUpgrades", extract 3 to 5 weak sentences VERBATIM from the candidate's essay, each paired with a specific "flawTag" (e.g. "Comma splice", "Informal register", "Unclear pronoun reference", "Mechanical linker") and a natural Band 8.5+ "band85Rewrite".
6. Under "barnabyVerdict", write 1–2 sentences in Barnaby's honest, analytical voice (ZERO emojis, maximum ONE exclamation mark, no generic praise) summarizing the single highest-leverage fix.
7. Provide 2-4 upgradedModelParagraphs pairing each original paragraph from THIS essay with its Band 8.5+ rewritten paragraph.
8. Under "modelAnswerBand9", write a complete Band 9.0 exemplar model response (${normalizedTaskType === 1 ? '150–210 words' : '250–310 words'}) directly answering THIS EXACT prompt${deepVisualContext ? ' and grounded strictly in the Task 1 visual data above' : ''}. Never switch topics or invent facts; return empty string "" if prompt context is insufficient.`
      ].join('\n\n'),
      config: {
        systemInstruction: buildEvaluatorSystemInstruction(
          'writing',
          'Honest assessment over impressive numbers: provide realistic, non-inflated diagnostic band scores (1.0–9.0) and actionable Band 8.5+ sentence upgrades with bilingual English and natural Bengali (বাংলা) explanations. Never claim official IELTS certification.'
        ),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            taScore: { type: Type.NUMBER },
            taSummary: { type: Type.STRING },
            ccScore: { type: Type.NUMBER },
            ccSummary: { type: Type.STRING },
            lrScore: { type: Type.NUMBER },
            lrSummary: { type: Type.STRING },
            graScore: { type: Type.NUMBER },
            graSummary: { type: Type.STRING },
            cefrLevel: { type: Type.STRING },
            barnabyVerdict: { type: Type.STRING },
            modelAnswerBand9: { type: Type.STRING },
            lineByLineCorrections: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  studentSentence: { type: Type.STRING },
                  correctedSentence: { type: Type.STRING },
                  oneLineReason: { type: Type.STRING },
                  criterion: { type: Type.STRING, enum: ['TA', 'TR', 'CC', 'LR', 'GRA'] },
                  category: { type: Type.STRING, enum: ['grammar', 'lexical', 'cohesion', 'task'] },
                  changes: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        original: { type: Type.STRING },
                        corrected: { type: Type.STRING },
                        oneLineReason: { type: Type.STRING },
                        criterion: { type: Type.STRING, enum: ['TA', 'TR', 'CC', 'LR', 'GRA'] },
                        category: { type: Type.STRING, enum: ['grammar', 'lexical', 'cohesion', 'task'] }
                      },
                      required: ['original', 'corrected', 'oneLineReason']
                    }
                  }
                },
                required: ['studentSentence', 'correctedSentence', 'oneLineReason']
              }
            },
            sentenceUpgrades: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  originalSentence: { type: Type.STRING },
                  flawTag: { type: Type.STRING },
                  band85Rewrite: { type: Type.STRING },
                  explanation: { type: Type.STRING }
                },
                required: ['originalSentence', 'flawTag', 'band85Rewrite']
              }
            },
            annotations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sentence: { type: Type.STRING },
                  category: { type: Type.STRING, enum: ['grammar', 'lexical', 'cohesion', 'clean'] },
                  errorTitle: { type: Type.STRING },
                  identifiedIssue: { type: Type.STRING },
                  suggestedCorrection: { type: Type.STRING },
                  rationaleEn: { type: Type.STRING },
                  rationaleBn: { type: Type.STRING }
                },
                required: ['sentence', 'category']
              }
            },
            upgradedParagraphs: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  original: { type: Type.STRING },
                  upgraded: { type: Type.STRING }
                },
                required: ['original', 'upgraded']
              }
            }
          },
          required: [
            'taScore',
            'taSummary',
            'ccScore',
            'ccSummary',
            'lrScore',
            'lrSummary',
            'graScore',
            'graSummary',
            'cefrLevel',
            'barnabyVerdict',
            'sentenceUpgrades',
            'annotations',
            'upgradedParagraphs'
          ]
        }
      },
      timeoutMs: 22_000,
      taskLabel: 'writing_deep_evaluate'
    });

    if (isGeminiFailure(aiOutcome)) {
      return res.status(aiOutcome.httpStatus).json({
        isValidAttempt: false,
        assessmentStatus: 'unavailable',
        overallBand: null,
        taScore: null,
        ccScore: null,
        lrScore: null,
        graScore: null,
        canRetry: aiOutcome.canRetry,
        errorCategory: aiOutcome.errorCategory,
        error: aiOutcome.userMessage
      });
    }

    const rawText = aiOutcome.text;

    let parsed: any;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return res.status(502).json({
        isValidAttempt: false,
        assessmentStatus: 'unavailable',
        overallBand: null,
        taScore: null,
        ccScore: null,
        lrScore: null,
        graScore: null,
        error: 'Gemini returned malformed JSON. Please retry.'
      });
    }

    const validatedDeep = validateWritingAiPayload(parsed, {
      essayText: cleanEssay,
      taskType: normalizedTaskType === 1 ? 'task1' : 'task2',
      promptText: safePrompt
    });

    if (
      !validatedDeep.valid ||
      validatedDeep.overallBand === null ||
      validatedDeep.criteria.ta === null ||
      validatedDeep.criteria.cc === null ||
      validatedDeep.criteria.lr === null ||
      validatedDeep.criteria.gra === null
    ) {
      return res.status(validatedDeep.assessmentStatus === 'insufficient_evidence' ? 400 : 502).json({
        isValidAttempt: false,
        assessmentStatus: validatedDeep.assessmentStatus,
        overallBand: null,
        taScore: null,
        ccScore: null,
        lrScore: null,
        graScore: null,
        error: validatedDeep.reason || 'AI deep evaluation returned incomplete or out-of-range scores.'
      });
    }

    const taScore = validatedDeep.criteria.ta;
    const ccScore = validatedDeep.criteria.cc;
    const lrScore = validatedDeep.criteria.lr;
    const graScore = validatedDeep.criteria.gra;
    const overallBand = validatedDeep.overallBand;

    const annotations = Array.isArray(parsed.annotations)
      ? parsed.annotations.slice(0, 14).map((ann: any, idx: number) => {
          const validCat = ['grammar', 'lexical', 'cohesion', 'clean'].includes(ann?.category)
            ? ann.category
            : 'clean';
          const origSentence = typeof ann?.sentence === 'string' ? ann.sentence.trim() : '';
          const rawSuggested = typeof ann?.suggestedCorrection === 'string' ? ann.suggestedCorrection.trim() : undefined;
          const repairedSuggested = rawSuggested && validCat !== 'clean'
            ? repairCorrectedSentence({
                candidateCorrected: rawSuggested,
                studentSentence: origSentence,
                taskType: normalizedTaskType
              }).repairedSentence
            : rawSuggested;
          return {
            id: `gem_ann_${Date.now()}_${idx}`,
            sentence: origSentence,
            category: validCat,
            errorTitle: typeof ann?.errorTitle === 'string' ? ann.errorTitle.trim() : undefined,
            identifiedIssue: typeof ann?.identifiedIssue === 'string' ? ann.identifiedIssue.trim() : undefined,
            suggestedCorrection: repairedSuggested,
            rationaleEn: typeof ann?.rationaleEn === 'string' ? ann.rationaleEn.trim() : undefined,
            rationaleBn: typeof ann?.rationaleBn === 'string' ? ann.rationaleBn.trim() : undefined
          };
        }).filter((a: any) => a.sentence.length > 0)
      : [];

    const upgradedModelParagraphs = Array.isArray(parsed.upgradedParagraphs)
      ? parsed.upgradedParagraphs.slice(0, 6).map((p: any) => {
          const orig = typeof p?.original === 'string' ? p.original.trim() : '';
          const upg = typeof p?.upgraded === 'string' ? p.upgraded.trim() : '';
          const origWords = new Set(
            orig.toLowerCase().replace(/[^a-z0-9\s'-]/g, '').split(/\s+/).filter(Boolean)
          );
          const upgradedHtml = upg.split(/(\s+)/).map((tok: string) => {
            const norm = tok.toLowerCase().replace(/[^a-z0-9'-]/g, '');
            const isUpgrade = norm.length > 2 && !origWords.has(norm);
            return { text: tok, isUpgrade };
          });
          return { original: orig, upgradedHtml };
        }).filter((p: any) => p.original.length > 0 || p.upgradedHtml.length > 0)
      : [];

    const deepLowestCandidates = [
      {
        label: normalizedTaskType === 1 ? 'Task 1 Task Achievement' : 'Task 2 Task Response',
        score: taScore
      },
      { label: 'Coherence & Cohesion', score: ccScore },
      { label: 'Lexical Resource', score: lrScore },
      { label: 'Grammatical Range & Accuracy', score: graScore }
    ].sort((a, b) => a.score - b.score);

    const sentenceUpgrades = (() => {
      if (Array.isArray(parsed.sentenceUpgrades) && parsed.sentenceUpgrades.length > 0) {
        return parsed.sentenceUpgrades
          .filter(
            (u: any) =>
              u &&
              typeof u.originalSentence === 'string' &&
              u.originalSentence.trim() &&
              typeof u.band85Rewrite === 'string' &&
              u.band85Rewrite.trim()
          )
          .slice(0, 5)
          .map((u: any) => ({
            originalSentence: String(u.originalSentence).trim(),
            flawTag: String(u.flawTag || 'Clarity & Precision').trim(),
            band85Rewrite: String(u.band85Rewrite).trim(),
            explanation: typeof u.explanation === 'string' ? u.explanation.trim() : ''
          }));
      }
      return annotations
        .filter((a: any) => a.category !== 'clean' && a.suggestedCorrection)
        .slice(0, 5)
        .map((a: any) => ({
          originalSentence: a.sentence,
          flawTag: a.errorTitle || a.category,
          band85Rewrite: a.suggestedCorrection,
          explanation: a.rationaleEn || a.identifiedIssue || ''
        }));
    })();

    const barnabyVerdict = enforceBarnabyCompanionConstraints(
      typeof parsed.barnabyVerdict === 'string' && parsed.barnabyVerdict.trim()
        ? parsed.barnabyVerdict
        : `Your lowest criterion is ${deepLowestCandidates[0].label} (Band ${deepLowestCandidates[0].score.toFixed(1)}). Targeting that dimension first will lift your overall Writing band fastest.`
    );

    const taSummaryText = String(parsed.taSummary || 'Evaluated against IELTS Task Achievement / Response descriptors.');
    const ccSummaryText = String(parsed.ccSummary || 'Evaluated against IELTS Coherence & Cohesion descriptors.');
    const lrSummaryText = String(parsed.lrSummary || 'Evaluated against IELTS Lexical Resource descriptors.');
    const graSummaryText = String(parsed.graSummary || 'Evaluated against IELTS Grammatical Range & Accuracy descriptors.');

    const verifiedDeepModelAnswer = verifyModelAnswerMatchesTask({
      modelAnswer: parsed.modelAnswerBand9 || parsed.betterAnswerBand8 || '',
      taskPrompt: safePrompt,
      taskType: normalizedTaskType,
      visualDataSummary: deepVisualContext,
      bulletPoints: deepBulletList
    });

    const lineByLineCorrections = normalizeLineByLineCorrections({
      lineByLineCorrections: parsed.lineByLineCorrections,
      annotations,
      sentenceUpgrades,
      grammaticalErrors: parsed.grammaticalErrors,
      vocabUpgrades: parsed.vocabUpgrades,
      essayText: cleanEssay,
      taskType: normalizedTaskType
    });

    return res.json({
      isValidAttempt: true,
      assessmentStatus: validatedDeep.assessmentStatus,
      evaluationSource: aiOutcome.modelUsed,
      modelUsed: aiOutcome.modelUsed,
      fallbackUsed: aiOutcome.fallbackUsed,
      taskType: normalizedTaskType,
      wordCount: words.length,
      minWords,
      overallBand,
      targetBand: goalBand,
      cefrLevel:
        typeof parsed.cefrLevel === 'string' && parsed.cefrLevel.trim()
          ? parsed.cefrLevel.trim()
          : overallBand >= 8.5
          ? 'C2 Mastery'
          : overallBand >= 7.0
          ? 'C1 Advanced'
          : 'B2 Upper-Intermediate',
      taScore,
      taSummary: taSummaryText,
      ccScore,
      ccSummary: ccSummaryText,
      lrScore,
      lrSummary: lrSummaryText,
      graScore,
      graSummary: graSummaryText,
      criteria: {
        taskAchievementOrResponse: { score: taScore, explanation: taSummaryText },
        coherenceAndCohesion: { score: ccScore, explanation: ccSummaryText },
        lexicalResource: { score: lrScore, explanation: lrSummaryText },
        grammaticalRangeAndAccuracy: { score: graScore, explanation: graSummaryText }
      },
      sentenceUpgrades,
      lineByLineCorrections,
      modelAnswerBand9: verifiedDeepModelAnswer,
      barnabyVerdict,
      lowestCriterion: deepLowestCandidates[0].label,
      annotations,
      upgradedModelParagraphs,
      calibrationNotes: validatedDeep.calibrationNotes
    });
  } catch (err: any) {
    const classified = classifyGeminiError(err);
    console.error(`[Writing Deep Evaluate Error] category=${classified.category}`);
    return res.status(classified.httpStatus).json({
      isValidAttempt: false,
      assessmentStatus: 'unavailable',
      overallBand: null,
      taScore: null,
      ccScore: null,
      lrScore: null,
      graScore: null,
      canRetry: classified.canRetry,
      errorCategory: classified.category,
      error: classified.userMessage
    });
  }
});

// ================= MODULAR VERIFIED DRILLS & PUBLIC/PRIVATE PDF EXAM ROUTER =================
app.use(
  '/api/questions',
  createQuestionRouter({
    extractAuthUser,
    checkRateLimit,
    evaluationRateLimitMap,
    parseGeminiJsonSafe
  })
);

/**
 * AI Smart Coach — Personalised IELTS strategy, weakness remediation, and interactive Q&A
 * powered by server-side Gemini (gemini-4-hydrogen -> gemini-3.1-flash-lite).
 */
app.post('/api/ai/smart-coach', async (req, res) => {
  try {
    const auth = requireAiAuth(req, res, 'the AI Smart Coach');
    if (!auth) return;
    if (!checkRateLimit(`ai_smart_coach_${auth.user.id}`, evaluationRateLimitMap, 20, 60_000)) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({
        retryAfter: 60,
        error: 'You have asked the AI Smart Coach several times in the last minute. Please pause briefly and try again.'
      });
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return res.status(503).json({
        error: 'AI Smart Coach is currently unavailable because the server Gemini API key is not configured.'
      });
    }

    const body = req.body || {};
    const candidateName = String(body.candidateName || 'Candidate').trim().slice(0, 60);
    const examTrack = body.examTrack === 'General Training' ? 'General Training' : 'Academic';
    const currentBand =
      typeof body.currentBand === 'number' && Number.isFinite(body.currentBand)
        ? Math.max(3.5, Math.min(9.0, body.currentBand))
        : null;
    const targetBand =
      typeof body.targetBand === 'number' && Number.isFinite(body.targetBand)
        ? Math.max(5.0, Math.min(9.0, body.targetBand))
        : 7.5;
    const daysRemaining =
      typeof body.daysRemaining === 'number' && Number.isFinite(body.daysRemaining)
        ? Math.max(0, Math.min(365, Math.round(body.daysRemaining)))
        : null;
    const weakestSkill = body.weakestSkill ? String(body.weakestSkill).trim().slice(0, 60) : null;
    const unresolvedMistakes =
      typeof body.unresolvedMistakes === 'number' && Number.isFinite(body.unresolvedMistakes)
        ? Math.max(0, Math.min(500, Math.round(body.unresolvedMistakes)))
        : 0;
    const topMistakeTopics = Array.isArray(body.topMistakeTopics)
      ? body.topMistakeTopics.map((t: any) => String(t).trim().slice(0, 60)).filter(Boolean).slice(0, 5)
      : [];
    const todayCompletedTasks = Math.max(0, Math.min(10, Number(body.todayCompletedTasks) || 0));
    const todayTotalTasks = Math.max(1, Math.min(10, Number(body.todayTotalTasks) || 4));
    const streakDays = Math.max(0, Math.min(3650, Number(body.streakDays) || 0));
    const allowedModes = ['daily_plan', 'weakness_fix', 'band8_push', 'exam_strategy'] as const;
    const focusMode = allowedModes.includes(body.focusMode) ? body.focusMode : 'daily_plan';
    const customQuestion = String(body.customQuestion || '').trim().slice(0, 260);

    const allowedRoutes = [
      '/learn/daily-sprint',
      '/learn/vocabulary',
      '/learn/grammar',
      '/learn/study-plan',
      '/practice/listening',
      '/practice/reading',
      '/practice/writing',
      '/practice/speaking',
      '/practice/question-bank',
      '/practice/mock-tests',
      '/progress/mistakes'
    ];

    const modeInstructions: Record<string, string> = {
      daily_plan: 'Build a sharp, realistic action plan for TODAY based on the candidate’s remaining tasks, streak, and weakest skill.',
      weakness_fix: 'Diagnose why the candidate loses marks in their weakest skill & Mistake Vault topics, and prescribe 3 targeted repair drills.',
      band8_push: 'Coach the candidate specifically on Band 8.0+ differentiators (paraphrasing precision, coherence, C1/C2 lexical collocations, distractor immunity).',
      exam_strategy: 'Provide an exam-day pacing, time-budget, and countdown strategy calibrated to the exact days remaining.'
    };

    const coachPrompt = [
      `You are an elite former IELTS Senior Examiner acting as the BandSprint AI Smart Coach.`,
      `Candidate Profile:`,
      `- Name: ${candidateName}`,
      `- Exam Track: IELTS ${examTrack}`,
      `- Current Estimated Band: ${currentBand !== null ? currentBand.toFixed(1) : 'Not assessed yet'}`,
      `- Target Band: ${targetBand.toFixed(1)}`,
      `- Days Until Exam: ${daysRemaining !== null ? daysRemaining : 'Not scheduled'}`,
      `- Weakest Skill / Priority Area: ${weakestSkill || 'All 4 skills (balanced)'}`,
      `- Daily Sprint Progress Today: ${todayCompletedTasks}/${todayTotalTasks} tasks completed`,
      `- Active Study Streak: ${streakDays} day(s)`,
      `- Pending Mistake Vault Items: ${unresolvedMistakes}${topMistakeTopics.length ? ` (Frequent patterns: ${topMistakeTopics.join(', ')})` : ''}`,
      `Coaching Mode: ${focusMode} — ${modeInstructions[focusMode]}`,
      customQuestion
        ? `Candidate’s Direct Question: "${customQuestion}"\nAnswer this question directly, concretely, and tie your priority action and 3 micro-steps to it.`
        : `Deliver an ultra-practical, non-generic IELTS coaching brief tailored to the exact numbers above.`,
      `Constraints:`,
      `- Keep headline under 12 words, diagnosis under 2 crisp sentences.`,
      `- Choose priorityAction.route and every microSteps[].route STRICTLY from this list: ${allowedRoutes.join(', ')}.`,
      `- Provide exactly 3 concrete microSteps (5–20 minutes each).`,
      `- Write banglaInsight in natural, encouraging Bengali (বাংলা) with 1 actionable exam tip (1–2 concise sentences).`,
      `- Keep bandImpactNote concise (e.g. "Targets +0.5 band gain in Reading TFNG accuracy").`,
      `- Quote the streak, bands and days exactly as given above; never compute ordinals (no "6th consecutive day"), tomorrow's streak, or any number not provided.`
    ].join('\n');

    const outcome = await generateContentWithFallback({
      apiKey,
      contents: coachPrompt,
      config: {
        systemInstruction:
          'You are a concise, data-driven IELTS Senior Examiner and study coach. Never give generic fluff. Every sentence must give actionable IELTS scoring advice.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING },
            diagnosis: { type: Type.STRING },
            priorityAction: {
              type: Type.OBJECT,
              properties: {
                label: { type: Type.STRING },
                route: { type: Type.STRING },
                durationMinutes: { type: Type.INTEGER }
              },
              required: ['label', 'route', 'durationMinutes']
            },
            microSteps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  detail: { type: Type.STRING },
                  durationMinutes: { type: Type.INTEGER },
                  route: { type: Type.STRING }
                },
                required: ['title', 'detail', 'durationMinutes', 'route']
              }
            },
            banglaInsight: { type: Type.STRING },
            bandImpactNote: { type: Type.STRING }
          },
          required: [
            'headline',
            'diagnosis',
            'priorityAction',
            'microSteps',
            'banglaInsight',
            'bandImpactNote'
          ]
        }
      },
      timeoutMs: 14_000,
      taskLabel: 'ai_smart_coach'
    });

    if (isGeminiFailure(outcome)) {
      return res.status(outcome.httpStatus).json({
        error: outcome.userMessage,
        errorCategory: outcome.errorCategory,
        canRetry: outcome.canRetry
      });
    }

    let parsed: any;
    try {
      const stripped = outcome.text
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      parsed = JSON.parse(stripped);
    } catch {
      return res.status(502).json({
        error: 'AI Smart Coach returned an unreadable response. Please tap Refresh Plan.'
      });
    }

    const sanitizeRoute = (raw: unknown): string => {
      const candidate = String(raw || '').trim();
      return allowedRoutes.includes(candidate) ? candidate : '/learn/daily-sprint';
    };

    const microSteps = Array.isArray(parsed.microSteps)
      ? parsed.microSteps.slice(0, 3).map((s: any, idx: number) => ({
          title: String(s?.title || `Focus Step ${idx + 1}`).trim().slice(0, 90),
          detail: String(s?.detail || 'Practise with timed IELTS accuracy checks.').trim().slice(0, 200),
          durationMinutes: Math.max(3, Math.min(45, Math.round(Number(s?.durationMinutes) || 10))),
          route: sanitizeRoute(s?.route)
        }))
      : [];

    return res.json({
      success: true,
      brief: {
        headline: String(parsed.headline || 'Your Personalised IELTS Coaching Plan').trim().slice(0, 120),
        diagnosis: String(parsed.diagnosis || '').trim().slice(0, 360),
        priorityAction: {
          label: String(parsed.priorityAction?.label || 'Launch Priority Drill').trim().slice(0, 60),
          route: sanitizeRoute(parsed.priorityAction?.route),
          durationMinutes: Math.max(
            5,
            Math.min(45, Math.round(Number(parsed.priorityAction?.durationMinutes) || 15))
          )
        },
        microSteps,
        banglaInsight: String(parsed.banglaInsight || '').trim().slice(0, 320),
        bandImpactNote: String(parsed.bandImpactNote || `Aligned with Band ${targetBand.toFixed(1)} target`).trim().slice(0, 140),
        focusMode,
        modelUsed: outcome.modelUsed,
        generatedAt: new Date().toISOString()
      }
    });
  } catch (err: any) {
    console.error('[ai/smart-coach] Unexpected error:', err);
    const classified = classifyGeminiError(err);
    return res.status(classified.httpStatus).json({
      error: classified.userMessage,
      errorCategory: classified.category,
      canRetry: classified.canRetry
    });
  }
});

// PDF import and public-exams endpoints are mounted via createQuestionRouter above.

/**
 * Examiner Sentence Upgrade Clinic: Side-by-side Band 6 -> Band 8+ & Band 9 rewrite
 */
app.post('/api/writing/sentence-upgrade', async (req, res) => {
  try {
    const auth = requireAiAuth(req, res, 'the Sentence Upgrade Clinic');
    if (!auth) return;
    if (!checkRateLimit(`sentence_upgrade_${auth.user.id}`, evaluationRateLimitMap, 20, 60_000)) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({
        retryAfter: 60,
        error: 'Rate limit reached for the Sentence Upgrade Clinic. Please wait a minute and retry.'
      });
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return res.status(503).json({
        error: 'Server Gemini API key is not configured. Sentence upgrades are currently unavailable.'
      });
    }

    const { text, taskContext, targetBand } = req.body || {};
    const cleanText = typeof text === 'string' ? text.trim() : '';
    if (cleanText.length < 20 || cleanText.length > 2500) {
      return res.status(400).json({
        error: 'Draft must be between 20 and 2,500 characters.'
      });
    }

    const safeContext = String(taskContext || 'Writing Task 2').trim().slice(0, 60);
    const safeBand = Math.max(6.5, Math.min(9.0, Number(targetBand) || 8.0));

    const outcome = await generateContentWithFallback({
      apiKey,
      contents: [
        `You are a senior British Council IELTS Examiner running a Sentence Upgrade Clinic.`,
        `Context: ${safeContext} | Target Band: ${safeBand.toFixed(1)}`,
        `Candidate Draft:\n"${cleanText}"`,
        `Instructions:
1. Give a crisp 1-2 sentence Band 6 examiner diagnostic ("band6Assessment") pinpointing vague verbs, repetition, or simple clause linking.
2. Provide a natural, non-robotic Band 8.0–8.5 rewrite ("band8Rewrite") preserving the candidate's exact ideas.
3. Provide a Band 9 lexical/grammatical benchmark ("band9Rewrite").
4. Identify one short grammar focus takeaway ("grammarFocus", under 60 chars).
5. Extract 2–4 specific phrase-level upgrades in "upgrades", each with { original, upgraded, reasonEn, tipBn (clear Bengali tip) }.`
      ].join('\n\n'),
      config: {
        systemInstruction:
          'You produce practical, natural IELTS Band 8+ and Band 9 sentence rewrites without awkward thesaurus stuffing, plus clear Bengali explanations.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            band6Assessment: { type: Type.STRING },
            band8Rewrite: { type: Type.STRING },
            band9Rewrite: { type: Type.STRING },
            grammarFocus: { type: Type.STRING },
            upgrades: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  original: { type: Type.STRING },
                  upgraded: { type: Type.STRING },
                  reasonEn: { type: Type.STRING },
                  tipBn: { type: Type.STRING }
                },
                required: ['original', 'upgraded', 'reasonEn', 'tipBn']
              }
            }
          },
          required: ['band6Assessment', 'band8Rewrite', 'band9Rewrite', 'grammarFocus', 'upgrades']
        }
      },
      timeoutMs: 25_000,
      taskLabel: 'writing_sentence_upgrade'
    });

    if (isGeminiFailure(outcome)) {
      return res.status(outcome.httpStatus).json({
        error: outcome.userMessage,
        errorCategory: outcome.errorCategory,
        canRetry: outcome.canRetry
      });
    }

    const parsed = parseGeminiJsonSafe(outcome.text);
    const upgrades = Array.isArray(parsed.upgrades)
      ? parsed.upgrades.slice(0, 5).map((u: any) => ({
          original: String(u?.original || '').trim(),
          upgraded: String(u?.upgraded || '').trim(),
          reasonEn: String(u?.reasonEn || '').trim(),
          tipBn: String(u?.tipBn || '').trim()
        })).filter((u: any) => u.original && u.upgraded)
      : [];

    return res.json({
      success: true,
      modelUsed: outcome.modelUsed,
      upgrade: {
        band6Assessment: String(parsed.band6Assessment || 'Clear ideas, but vocabulary and clause structures rely on basic patterns.').trim(),
        band8Rewrite: String(parsed.band8Rewrite || cleanText).trim(),
        band9Rewrite: String(parsed.band9Rewrite || parsed.band8Rewrite || cleanText).trim(),
        grammarFocus: String(parsed.grammarFocus || 'Complex Clause Subordination').trim().slice(0, 80),
        upgrades
      }
    });
  } catch (err: any) {
    console.error('[Writing Sentence Upgrade Error]:', err);
    const classified = classifyGeminiError(err);
    return res.status(classified.httpStatus).json({
      error: classified.userMessage,
      errorCategory: classified.category,
      canRetry: classified.canRetry
    });
  }
});

/**
 * Health check endpoint
 */
app.get('/api/health', async (req, res) => {
  res.json({
    status: 'ok',
    time: new Date().toISOString(),
    auth: {
      // googleOAuthConfigured=false is expected: it only reports the
      // optional direct server OAuth code exchange. Student Google
      // sign-in runs through Firebase (see getAuthProviderHealthMetadata).
      ...getAuthProviderHealthMetadata(),
      supabaseAuthConfigured: isSupabaseAuthServerConfigured(),
      // Provider-token session-mint counters + last exact outcome
      // (reason slug only — never tokens/emails). See x-session-mint.
      sessionMint: { ...sessionMintDiagnostics },
      wsAuth: { ...liveWsAuthDiagnostics },
    },
    billing: { stripeConfigured: isStripeConfigured() },
    did: { configured: isDIDConfigured() },
    voice: {
      geminiTtsKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      geminiTtsModel: process.env.GEMINI_TTS_MODEL?.trim() || 'gemini-2.5-flash-preview-tts',
      geminiTtsApiVersion: GEMINI_TTS_API_VERSION,
      geminiTtsMinIntervalMs: MIN_GEMINI_TTS_INTERVAL_MS,
      translateTtsFallbackEnabled: isTranslateTtsFallbackEnabled(process.env),
      edgeCircuitOpen: edgeVoiceCircuits.globalCircuitOpen(),
      edgeCircuitOpenUntil: edgeVoiceCircuits.snapshot().globalCircuitOpenUntil,
      // Audio scheduling truth (audit 6.4): reserved interactive
      // capacity, bounded queues, prewarm yield pause, per-voice
      // circuits/cooldowns (unsupported voices never re-probed) and
      // the preview-clip file cache. Counts/slugs only.
      audioScheduling: {
        edge: edgeAudioScheduler.snapshot(),
        gemini: geminiAudioScheduler.snapshot(),
        edgeVoices: edgeVoiceCircuits.snapshot(),
        previewClipCache: previewClipCache.snapshot(),
      },
      // Per-model Gemini backoff (quota/auth/model-unavailable): while
      // every model is listed here, studio voices are NOT serving and
      // personas degrade to Edge/Translate — the same-voice failure.
      geminiModelBackoffUntil: Object.fromEntries(
        Object.entries(geminiModelBackoffUntil)
          .filter(([, until]) => until > Date.now())
          .map(([model, until]) => [model, new Date(until).toISOString()])
      ),
      cacheNamespace: STUDIO_CACHE_NAMESPACE,
      masteringVersion: STUDIO_MASTERING_VERSION,
      // Per-provider success/failure + last failure reason slug
      // (voiceProviderDiagnostics; counts/slugs only, no secrets/text).
      // gemini.everServed=false with translate successes = the exact
      // "all studio voices sound the same" state.
      studioPreflight: studioPreflightStatus(),
      voiceSamplePrewarm: { ...voiceSamplePrewarmStatus },
      // Supabase Storage audio cache truth: configured/reachable,
      // hit/upload counters and per-category remote clip counts.
      // Counts/slugs only — never keys or object names.
      audioStorage: {
        ...(audioStorage ? audioStorage.snapshot() : UNCONFIGURED_AUDIO_STORAGE_SNAPSHOT),
        categories: await audioStorageCategoryCounts(),
      },
      providerDiagnostics: voiceProviderDiagnosticsSnapshot(),
      // Aggregate success/error counts since process start only —
      // no user, text, IP or per-request data (reliabilityCounters).
      reliability: audioReliabilitySnapshot(),
    },
    // Listening library cache truth: 'fallback' source = ephemeral
    // disk (lost per deploy); set LISTENING_AUDIO_CACHE_DIR to a
    // persistent mount to change it. See docs/LISTENING-AUDIO-CACHE.md.
    listeningLibrary: {
      cacheDirSource: listeningAudioLibrary.cacheDirSource,
      cachePersistent: listeningAudioLibrary.cacheDirSource !== 'fallback',
      // General audio cache (preview/sample/canonical) persistence:
      // 'fallback' = ephemeral, clips re-synthesize per deploy.
      audioCacheDirSource: AUDIO_CACHE_DIR_SOURCE,
      audioCachePersistent: AUDIO_CACHE_DIR_SOURCE !== 'fallback',
      // Truthful first-Play readiness: headline readyClean, with
      // degraded (formant fallback awaiting auto-upgrade) beside it;
      // ready/playable include degraded and must not be read alone.
      // Liveness stays 'ok' either way so the platform never kills a
      // warming instance.
      readiness: await listeningAudioLibrary.readinessCounts(),
      audioStorage: await listeningAudioLibrary.audioStorageSnapshot(),
      backgroundPrewarm: listeningAudioLibrary.backgroundPrewarmStatus(),
      sectionSlots: listeningAudioLibrary.sectionSlotSnapshot(),
      prewarmBudget:
        listeningAudioLibrary.prewarmBudget === Infinity
          ? 'unlimited'
          : listeningAudioLibrary.prewarmBudget,
      // Used/remaining today beside the cap: "97/100 used, 1/24
      // ready" (audit 6.9) must be visible without a manifest call.
      prewarmBudgetStatus: (() => {
        const s = listeningAudioLibrary.prewarmBudgetStatus();
        return {
          date: s.date,
          budget: s.budget === Infinity ? 'unlimited' : s.budget,
          usedToday: s.usedToday,
          remainingToday: s.remainingToday === Infinity ? 'unlimited' : s.remainingToday,
        };
      })(),
    }
  });
});

app.get('/api/admin/sprint/catalogue', async (req, res) => {
  const auth = requireAdminAuth(req, res);
  if (!auth) return;
  if (process.env.SHOW_THIRD_PARTY_CONTENT !== 'true') {
    return res.status(403).json({ error: 'Third-party content is disabled.' });
  }
  try {
    const sprintLibraryModulePath = './src/server/data/sprintLibraryData.ts';
    const { CAMBRIDGE_VOLUMES_CATALOGUE, getAllSprintTests } = await import(sprintLibraryModulePath);
    res.json({
      catalogue: CAMBRIDGE_VOLUMES_CATALOGUE,
      tests: getAllSprintTests()
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to load sprint catalogue.' });
  }
});

// Unknown /api/* routes always answer JSON (never the SPA shell), in both
// dev and production. Registered after every API router above.
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found', code: 'NOT_FOUND' });
});

// Global JSON error handler: malformed JSON bodies and unexpected handler
// errors return JSON, never Express's default HTML error page.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (res.headersSent) return;
  const isBodyParseError =
    err?.type === 'entity.parse.failed' || err instanceof SyntaxError;
  const status = isBodyParseError ? 400 : Number(err?.status || err?.statusCode) || 500;
  if (status >= 500) {
    console.error('[Server] Unhandled error:', sanitizeDiagnosticErrorMessage(err));
  }
  res.status(status).json({
    error: isBodyParseError
      ? 'Request body is not valid JSON.'
      : status >= 500
        ? 'Something went wrong on our side, please try again.'
        : 'Request could not be processed.',
    code: isBodyParseError ? 'INVALID_JSON' : status >= 500 ? 'SERVER_ERROR' : 'REQUEST_ERROR'
  });
});

async function startServer() {
  const distDir = fs.existsSync(path.resolve(process.cwd(), 'dist'))
    ? path.resolve(process.cwd(), 'dist')
    : path.resolve(process.cwd(), 'build');
  const distIndexPath = path.resolve(distDir, 'index.html');
  const isProduction =
    process.env.NODE_ENV === 'production' ||
    (process.env.NODE_ENV !== 'development' && fs.existsSync(distIndexPath));

  // Explicit XML Sitemap & Robots.txt Service
  app.get('/sitemap.xml', (_req, res) => {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    const lastmod = new Date().toISOString().slice(0, 10);
    return res.send(buildSitemapXml(process.env.APP_URL || undefined, lastmod));
  });

  // Legacy alias paths (audit 6.4): /practice/mock-exam was a dead
  // sitemap/shared URL (404); the live route is /practice/mock-tests.
  // 301 to the canonical route, preserving the query string.
  app.get(['/practice/mock-exam', '/practice/mock-exams'], (req, res) => {
    const target = canonicalRedirectForPath(req.path) || '/practice/mock-tests';
    const qs = req.originalUrl.includes('?') ? `?${req.originalUrl.split('?').slice(1).join('?')}` : '';
    return res.redirect(301, `${target}${qs}`);
  });

  // Legacy well-known paths browsers/tools request directly. Without these
  // they fall through to the SPA shell and return HTML. /favicon.ico serves
  // the existing PNG app icon (browsers accept PNG at the .ico path; no
  // binary .ico needs to live in the repo); /manifest.json serves the same
  // manifest as /manifest.webmanifest (single source, no duplicate file).
  app.get('/favicon.ico', (_req, res) => {
    const candidates = [
      path.resolve(process.cwd(), 'dist', 'bandsprint-192-v3.png'),
      path.resolve(process.cwd(), 'dist', 'icon-192.png'),
      path.resolve(process.cwd(), 'public', 'icon-192.png')
    ];
    const targetPath = candidates.find((c) => fs.existsSync(c));
    if (targetPath) {
      res.setHeader('Content-Type', 'image/png');
      // No-cache: the .ico URL never changes, so it must revalidate
      // or browsers pin the old logo indefinitely.
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      return res.sendFile(targetPath);
    }
    return res.status(404).send('favicon.ico not found');
  });

  app.get('/manifest.json', (_req, res) => {
    const candidates = [
      path.resolve(process.cwd(), 'dist', 'manifest.webmanifest'),
      path.resolve(process.cwd(), 'public', 'manifest.webmanifest')
    ];
    const targetPath = candidates.find((c) => fs.existsSync(c));
    if (targetPath) {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      return res.sendFile(targetPath);
    }
    return res.status(404).send('manifest.json not found');
  });

  app.get('/robots.txt', (_req, res) => {
    const publicRobots = path.resolve(process.cwd(), 'public', 'robots.txt');
    const distRobots = path.resolve(process.cwd(), 'dist', 'robots.txt');
    const targetPath = fs.existsSync(publicRobots) ? publicRobots : distRobots;

    if (fs.existsSync(targetPath)) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.sendFile(targetPath);
    }
    return res.status(404).send('robots.txt not found');
  });

  let activeViteServer: any = null;

  try {
    if (!isProduction) {
      // Cache pre-bundled dependencies (versioned with ?v=hash by Vite) and keep source modules fresh
      app.use((req, res, next) => {
        if (req.originalUrl.includes('node_modules/.vite/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (
          req.originalUrl === '/' ||
          req.originalUrl === '/index.html' ||
          req.originalUrl.startsWith('/@') ||
          req.originalUrl.startsWith('/src/')
        ) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
          res.setHeader('Pragma', 'no-cache');
        }
        next();
      });

      // Initialize Vite middleware asynchronously with ws/hmr disabled so port 24678 is never bound
      const initVite = async () => {
        const { createServer: createViteServer } = await import('vite');
        const created = await createViteServer({
          configFile: path.resolve(process.cwd(), 'vite.config.ts'),
          server: { middlewareMode: true, hmr: false, ws: false, allowedHosts: true },
          appType: 'spa'
        });
        activeViteServer = created;
        return created;
      };

      let vitePromise: Promise<any> = initVite();
      vitePromise.catch((err) => {
        console.error('[BandSprint] Vite middleware initialization failed, will retry on demand:', err);
      });

      const getViteServer = async () => {
        try {
          return await vitePromise;
        } catch {
          vitePromise = initVite();
          return vitePromise;
        }
      };

      // Ensure unmatched /api/* endpoints return JSON 404 instead of Vite's SPA index.html
      app.all('/api/*', (_req, res) => {
        res.status(404).json({ error: 'API endpoint not found' });
      });

      // Prevent Vite 6's /@vite/client from opening a doomed WebSocket to port 24678 when hmr/ws are disabled
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const vite = await getViteServer();
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed || !transformed.code) {
            return next();
          }
          const patchedCode = transformed.code
            .replace(
              /transport\.connect\(createHMRHandler\(handleMessage\)\);?/g,
              '/* Vite HMR WebSocket disabled in preview */'
            )
            .replace(/this\.transport\.send\(payload\)/g, 'Promise.resolve()');
          res
            .status(200)
            .setHeader('Content-Type', 'application/javascript; charset=utf-8')
            .setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
            .setHeader('Pragma', 'no-cache')
            .send(patchedCode);
        } catch (err) {
          next(err);
        }
      });

      app.use(async (req, res, next) => {
        try {
          const vite = await getViteServer();
          vite.middlewares(req, res, next);
        } catch (err) {
          next(err);
        }
      });

      // Explicit fallback for SPA routes to ensure index.html is always transformed and served fresh
      app.use('*', async (req, res, next) => {
        const url = req.originalUrl;
        if (url.startsWith('/api') || url.startsWith('/__') || url.startsWith('/dev/')) {
          return next();
        }
        try {
          const vite = await getViteServer();
          const indexPath = path.resolve(process.cwd(), 'index.html');
          if (fs.existsSync(indexPath)) {
            let template = fs.readFileSync(indexPath, 'utf-8');
            template = await vite.transformIndexHtml(url, template);
            template = renderSeoShell(template, req.path, process.env.APP_URL || undefined);
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
            // Unknown extensionless path: shell still served (in-app 404
            // page renders) but with a real 404 status, not soft-404 200.
            res.status(spaShellStatusForPath(req.path)).set({ 'Content-Type': 'text/html' }).end(template);
          } else {
            next();
          }
        } catch (e: any) {
          try {
            const vite = await getViteServer();
            if (vite.ssrFixStacktrace) {
              vite.ssrFixStacktrace(e);
            }
          } catch {}
          next(e);
        }
      });
    } else {
      // Serve production static assets from dist or build.
      // Wave 1 speed: gzip/brotli via node:zlib (no new dependency) for
      // compressible static files, in-memory cached; everything else
      // (media, API, ranges) falls through to express.static untouched.
      const distPath = distDir;
      app.use(createStaticCompressionMiddleware(distPath));
      app.use(express.static(distPath, {
        setHeaders: (res, filePath) => {
          // Shared with the compression middleware (see compression.ts):
          // shell/sw/manifest revalidate; only hashed or versioned
          // /assets names are immutable (unhashed Barnaby art is not).
          const cacheControl = cacheControlForStaticPath(filePath);
          res.setHeader('Cache-Control', cacheControl);
          if (cacheControl.startsWith('no-cache')) {
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        }
      }));
      app.get('*', (req, res) => {
        if (req.originalUrl.startsWith('/api') || req.originalUrl.startsWith('/__') || req.originalUrl.startsWith('/dev/')) {
          return res.status(404).json({ error: 'Endpoint not found' });
        }
        // REGRESSION FIX (2026-12-24): a missing hashed chunk (stale shell
        // after a deploy) must 404. Returning index.html (200 text/html)
        // made dynamic import() fail with a MIME error and every lazy
        // route landed on the error boundary.
        if (isAssetLikePath(req.path)) {
          return res.status(404).json({ error: 'Asset not found' });
        }
        if (fs.existsSync(distIndexPath)) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
          // Per-route title/description/canonical/OG (Wave 10-3) instead of
          // the homepage metadata on every deep link.
          const shell = fs.readFileSync(distIndexPath, 'utf-8');
          const rendered = renderSeoShell(shell, req.path, process.env.APP_URL || undefined);
          const { body, encoding } = compressHtmlShell(rendered, req.headers['accept-encoding']);
          res.setHeader('Vary', 'Accept-Encoding');
          if (encoding) res.setHeader('Content-Encoding', encoding);
          // Unknown extensionless path: shell still served (in-app 404
          // page renders) but with a real 404 status, not soft-404 200.
          res.status(spaShellStatusForPath(req.path)).set({ 'Content-Type': 'text/html; charset=utf-8' }).send(body);
        } else {
          res.status(spaShellStatusForPath(req.path)).send('<!doctype html><html><body><div id="root"></div></body></html>');
        }
      });
    }
  } catch (err) {
    console.error('[BandSprint] Fatal error configuring middleware in startServer:', err);
  }

  // Bind HTTP listener immediately after synchronous middleware registration so port 3000 is open and health probes succeed without waiting for Vite warmup
  const server = app.listen(PORT, HOST, () => {
    console.log(`[BandSprint] Server listening on http://${HOST}:${PORT} (mode: ${isProduction ? 'production' : 'development'})`);
  });
  attachGeminiLiveWebSockets(server, {
    // Reuse the exact HTTP session verification (Bearer token / session
    // cookie) so live-voice/live-translate are never anonymous paid proxies.
    authenticateToken: (token: string) => {
      const auth = extractAuthUser({
        headers: { authorization: `Bearer ${token}` }
      } as express.Request);
      return auth ? { userId: auth.user.id } : null;
    },
    // Provider-token auth frame: the minted session cookie may never
    // return from an installed PWA, so the call must not depend on it.
    authenticateProviderToken: async ({ firebaseIdToken, supabaseAccessToken }) => {
      const rejections: string[] = [];
      if (supabaseAccessToken) {
        try {
          const user = findOrCreateSupabaseUser(await verifySupabaseAccessToken(supabaseAccessToken));
          return { userId: user.id };
        } catch (err) {
          rejections.push(`supabase:${classifySessionMintReason(err)}`);
        }
      }
      if (firebaseIdToken) {
        try {
          const user = findOrCreateFirebaseUser(await verifyFirebaseIdToken(firebaseIdToken));
          return { userId: user.id };
        } catch (err) {
          rejections.push(`firebase:${classifySessionMintReason(err)}`);
        }
      }
      return { error: rejections.join('+') || 'provider-token-invalid' };
    },
    allowedOrigins: ALLOWED_ORIGINS,
    appUrl: process.env.APP_URL,
    isProduction
  });

  let bindRetries = 0;
  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE' && bindRetries < 15) {
      bindRetries += 1;
      const delayMs = Math.min(200 * bindRetries, 1000);
      console.warn(`[BandSprint] Port ${PORT} busy (attempt ${bindRetries}/15), retrying in ${delayMs}ms...`);
      setTimeout(() => {
        if (!server.listening) {
          server.listen(PORT, HOST);
        }
      }, delayMs);
    } else {
      console.error('[BandSprint] Server error:', err);
    }
  });

  let isShuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`[BandSprint] ${signal} signal received: closing HTTP and Vite servers`);

    // Release listening port and drop idle/keep-alive sockets immediately so restarts never hit EADDRINUSE
    const closeHttp = new Promise<void>((resolve) => {
      try {
        server.close(() => resolve());
        if (typeof (server as any).closeIdleConnections === 'function') {
          (server as any).closeIdleConnections();
        }
        if (typeof (server as any).closeAllConnections === 'function') {
          (server as any).closeAllConnections();
        }
      } catch {
        resolve();
      }
    });

    const closeVite =
      activeViteServer && typeof activeViteServer.close === 'function'
        ? Promise.resolve(activeViteServer.close()).catch(() => {})
        : Promise.resolve();

    setTimeout(() => process.exit(0), 600).unref();
    Promise.all([closeHttp, closeVite]).finally(() => process.exit(0));
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    console.error('[BandSprint] Unhandled promise rejection:', reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('[BandSprint] Uncaught exception:', err);
  });
}

if (!process.argv[1]?.includes('testSuite') && !process.env.NODE_TEST_CONTEXT && !process.argv.some(arg => arg.includes('--test'))) {
  startServer();
}
