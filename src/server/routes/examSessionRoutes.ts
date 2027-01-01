import express from 'express';
import crypto from 'crypto';
import { serverDb } from '../db.ts';

/**
 * Signed CD exam-session deadline tokens (server-anchored timers).
 *
 * Problem: CD exam timers were candidate-controlled — the client clock
 * decided when a section ended, so refresh/tab-sleep (or editing
 * localStorage) could extend a section. The client now persists
 * absolute epoch-ms deadlines (src/lib/cdExamSession.ts), and this
 * module is the server anchor: the server issues a signed token
 * carrying the section deadline, and a submission is verified against
 * that deadline (+ grace) with the SERVER clock. A forged/extended
 * client deadline cannot produce a valid signature.
 *
 * Secret pattern mirrors src/server/sessionToken.ts (not imported —
 * that file is owned by concurrent auth work): explicit env secret
 * wins (EXAM_SESSION_SECRET, then SESSION_SECRET), otherwise a
 * domain-separated HMAC derivation from an existing persistent env
 * secret, otherwise an ephemeral dev secret (tokens then only verify
 * within this process — fine for dev/test, never relied on in prod
 * where a persistent secret is configured).
 *
 * Mounted in server.ts as app.use('/api', createExamSessionRouter(
 * { extractAuthUser })). Hardening (2026-12-31): the duration is
 * server-controlled — a client may ask for less than the canonical
 * stage length but never more — and issuance is idempotent per
 * (user, sessionId, stage) in the persisted store, so re-requesting
 * a token can never mint a later deadline for the same section.
 * Re-issuance is checked against the original setId/duration: a
 * mismatch returns the ORIGINAL token flagged `conflict: true`
 * (never a new deadline). New issuances are rate-limited per user
 * (sliding window) so 1-second tokens cannot flood the store with
 * rows retained for 24h (reaudit 2027-01-01 P1-5). The client
 * requests a token on stage entry and presents it on transitions
 * and final submit; a server past-deadline verdict excludes that
 * stage from strict scoring (offline fallback stays labelled).
 */

export const EXAM_SESSION_TOKEN_PREFIX = 'cde1';
/** Default submission grace after the deadline (network/autosave lag). */
export const EXAM_SESSION_DEFAULT_GRACE_SEC = 120;
/** Sanity cap: no single CD section runs longer than this. */
export const EXAM_SESSION_MAX_DURATION_SEC = 3 * 60 * 60;

/**
 * Canonical server-side stage lengths (seconds). Listening covers the
 * longest shipped audio total (~1854s) plus slack; Reading/Writing
 * are 60m; Speaking stage window is 20m. A client-supplied
 * durationSec above the stage cap is clamped, never honoured.
 */
export const EXAM_STAGE_MAX_DURATION_SEC: Record<ExamSessionStage, number> = {
  listening: 35 * 60,
  reading: 60 * 60,
  writing: 60 * 60,
  speaking: 20 * 60,
};

/** Max unexpired deadline issuances per user (session-id flood bound). */
export const EXAM_SESSION_MAX_ACTIVE_PER_USER = 20;
/**
 * New-issuance flood bound: at most this many NEW deadline tokens
 * per user per window. Idempotent re-issues do not count (refresh
 * must always work); a normal mock needs 4, so 30/10min is generous
 * for retakes while stopping 1s-token row flooding.
 */
export const EXAM_SESSION_ISSUANCE_RATE_MAX = 30;
export const EXAM_SESSION_ISSUANCE_RATE_WINDOW_MS = 10 * 60_000;
/** Issuance rows are kept this long past the deadline for verify/audit. */
export const EXAM_SESSION_ISSUANCE_RETENTION_MS = 24 * 60 * 60_000;

// FIREBASE_API_KEY is deliberately NOT a derivation source: it is a
// public client identifier shipped in the web bundle, so anyone could
// derive the exam-session signing secret from it and forge deadline
// tokens (takeover security 2026-12-29). Server-only secrets only.
const DERIVATION_ENV_KEYS = [
  'GEMINI_API_KEY',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'GOOGLE_API_KEY',
] as const;

declare global {
  var __DEV_EXAM_SESSION_SECRET__: string | undefined;
}

export function resolveExamSessionSecret(env: NodeJS.ProcessEnv = process.env): string {
  if (env.EXAM_SESSION_SECRET && env.EXAM_SESSION_SECRET.length >= 32) {
    return env.EXAM_SESSION_SECRET;
  }
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 32) {
    // Domain-separate from session signing so the two token families
    // can never be confused for one another.
    return crypto
      .createHmac('sha256', env.SESSION_SECRET)
      .update('bandsprint-exam-session-v1')
      .digest('hex');
  }
  // Require-flag fails closed (mirrors sessionToken.ts): derivation
  // from another env secret or an ephemeral dev secret must not
  // silently satisfy an explicit persistent-secret requirement.
  if (env.REQUIRE_PERSISTENT_SESSION_SECRET === 'true') {
    throw new Error(
      '[SECURITY FATAL] EXAM_SESSION_SECRET or SESSION_SECRET must be set to at least 32 characters when REQUIRE_PERSISTENT_SESSION_SECRET=true.'
    );
  }
  for (const key of DERIVATION_ENV_KEYS) {
    const material = env[key];
    if (material && String(material).length >= 16) {
      return crypto
        .createHmac('sha256', String(material))
        .update('bandsprint-exam-session-v1')
        .digest('hex');
    }
  }
  if (!globalThis.__DEV_EXAM_SESSION_SECRET__) {
    globalThis.__DEV_EXAM_SESSION_SECRET__ = crypto.randomBytes(32).toString('hex');
  }
  return globalThis.__DEV_EXAM_SESSION_SECRET__;
}

export type ExamSessionStage = 'listening' | 'reading' | 'writing' | 'speaking';

export interface ExamSessionClaims {
  /** Subject (user id) the deadline was issued to, if authenticated. */
  sub: string | null;
  /** Client session id this section belongs to. */
  sid: string;
  stage: ExamSessionStage;
  setId: string | null;
  /** Issued-at, epoch ms (server clock). */
  iat: number;
  /** Absolute section deadline, epoch ms (server clock). */
  deadlineAt: number;
  jti: string;
}

const b64url = (buf: Buffer): string => buf.toString('base64url');

function sign(payloadB64: string, secret: string): string {
  return b64url(
    crypto
      .createHmac('sha256', secret)
      .update(`${EXAM_SESSION_TOKEN_PREFIX}.${payloadB64}`)
      .digest()
  );
}

const isStage = (v: unknown): v is ExamSessionStage =>
  v === 'listening' || v === 'reading' || v === 'writing' || v === 'speaking';

export function issueExamSessionToken(params: {
  secret?: string;
  now?: number;
  durationSec: number;
  stage: ExamSessionStage;
  sessionId: string;
  subject?: string | null;
  setId?: string | null;
}): { token: string; claims: ExamSessionClaims } {
  const now = params.now ?? Date.now();
  const durationSec = Math.max(
    0,
    Math.min(
      EXAM_SESSION_MAX_DURATION_SEC,
      EXAM_STAGE_MAX_DURATION_SEC[params.stage],
      Math.floor(params.durationSec)
    )
  );
  const claims: ExamSessionClaims = {
    sub: params.subject ? String(params.subject).slice(0, 255) : null,
    sid: String(params.sessionId || '').slice(0, 128),
    stage: params.stage,
    setId: params.setId ? String(params.setId).slice(0, 128) : null,
    iat: now,
    deadlineAt: now + durationSec * 1000,
    jti: crypto.randomBytes(16).toString('hex'),
  };
  const payloadB64 = b64url(Buffer.from(JSON.stringify(claims), 'utf-8'));
  const secret = params.secret ?? resolveExamSessionSecret();
  return { token: `${EXAM_SESSION_TOKEN_PREFIX}.${payloadB64}.${sign(payloadB64, secret)}`, claims };
}

/**
 * Verify signature + claim shape only (NOT the deadline — a late
 * submission must be distinguishable from a forged one). Returns null
 * for malformed/forged tokens.
 */
export function verifyExamSessionToken(
  token: unknown,
  opts: { secret?: string; now?: number } = {}
): ExamSessionClaims | null {
  if (typeof token !== 'string' || !token.startsWith(`${EXAM_SESSION_TOKEN_PREFIX}.`)) {
    return null;
  }
  if (token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payloadB64, presentedSig] = parts;
  const secret = opts.secret ?? resolveExamSessionSecret();
  const expectedSig = sign(payloadB64, secret);
  const a = Buffer.from(presentedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let claims: any;
  try {
    claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
  } catch {
    return null;
  }
  const now = opts.now ?? Date.now();
  if (
    !claims ||
    typeof claims !== 'object' ||
    typeof claims.sid !== 'string' ||
    !claims.sid ||
    !isStage(claims.stage) ||
    typeof claims.iat !== 'number' ||
    !Number.isFinite(claims.iat) ||
    claims.iat > now + 5 * 60_000 ||
    typeof claims.deadlineAt !== 'number' ||
    !Number.isFinite(claims.deadlineAt) ||
    claims.deadlineAt < claims.iat ||
    claims.deadlineAt - claims.iat > EXAM_SESSION_MAX_DURATION_SEC * 1000 ||
    claims.deadlineAt - claims.iat > EXAM_STAGE_MAX_DURATION_SEC[claims.stage as ExamSessionStage] * 1000 ||
    typeof claims.jti !== 'string' ||
    !claims.jti
  ) {
    return null;
  }
  return {
    sub: typeof claims.sub === 'string' && claims.sub ? claims.sub : null,
    sid: claims.sid,
    stage: claims.stage,
    setId: typeof claims.setId === 'string' && claims.setId ? claims.setId : null,
    iat: claims.iat,
    deadlineAt: claims.deadlineAt,
    jti: claims.jti,
  };
}

export interface SubmissionDeadlineVerdict {
  ok: boolean;
  reason: 'on_time' | 'within_grace' | 'past_deadline' | 'invalid_token';
  claims: ExamSessionClaims | null;
  deadlineAt: number | null;
  /** Seconds past the deadline at verification time (0 when early). */
  lateBySec: number;
  graceSec: number;
}

/**
 * Verify a submission arrived no later than deadline + grace, judged
 * by the server clock (`now`). The client cannot extend this: the
 * deadline lives inside the signed claims.
 */
export function verifySubmissionDeadline(
  token: unknown,
  opts: { secret?: string; now?: number; graceSec?: number } = {}
): SubmissionDeadlineVerdict {
  const graceSec = Math.max(0, Math.floor(opts.graceSec ?? EXAM_SESSION_DEFAULT_GRACE_SEC));
  const claims = verifyExamSessionToken(token, opts);
  if (!claims) {
    return { ok: false, reason: 'invalid_token', claims: null, deadlineAt: null, lateBySec: 0, graceSec };
  }
  const now = opts.now ?? Date.now();
  const lateBySec = Math.max(0, Math.ceil((now - claims.deadlineAt) / 1000));
  if (now <= claims.deadlineAt) {
    return { ok: true, reason: 'on_time', claims, deadlineAt: claims.deadlineAt, lateBySec: 0, graceSec };
  }
  if (now <= claims.deadlineAt + graceSec * 1000) {
    return { ok: true, reason: 'within_grace', claims, deadlineAt: claims.deadlineAt, lateBySec, graceSec };
  }
  return { ok: false, reason: 'past_deadline', claims, deadlineAt: claims.deadlineAt, lateBySec, graceSec };
}

export interface ExamDeadlineIssuance {
  key: string;
  sub: string | null;
  sid: string;
  stage: string;
  token: string;
  iat: number;
  deadlineAt: number;
  /** Set the deadline was issued for (absent on legacy rows). */
  setId?: string | null;
  /** Server-clamped duration issued (absent on legacy rows). */
  durationSec?: number;
}

export interface ExamDeadlineStore {
  get(key: string): ExamDeadlineIssuance | null;
  save(rec: ExamDeadlineIssuance): void;
  countActiveForUser(sub: string, now: number): number;
  prune(now: number, retentionMs: number): void;
}

/** In-memory store for tests / anonymous pre-wiring use. */
export function createMemoryExamDeadlineStore(): ExamDeadlineStore {
  const rows = new Map<string, ExamDeadlineIssuance>();
  return {
    get: (key) => rows.get(key) ?? null,
    save: (rec) => { rows.set(rec.key, rec); },
    countActiveForUser: (sub, now) =>
      [...rows.values()].filter((r) => r.sub === sub && r.deadlineAt > now).length,
    prune: (now, retentionMs) => {
      for (const [key, rec] of rows) {
        if (now > rec.deadlineAt + retentionMs) rows.delete(key);
      }
    },
  };
}

const dbExamDeadlineStore: ExamDeadlineStore = {
  get: (key) => serverDb.getExamDeadlineIssuance(key),
  save: (rec) => serverDb.saveExamDeadlineIssuance(rec),
  countActiveForUser: (sub, now) => serverDb.countActiveExamDeadlineIssuances(sub, now),
  prune: (now, retentionMs) => { serverDb.pruneExamDeadlineIssuances(now, retentionMs); },
};

export interface ExamSessionRouterDeps {
  /**
   * Same shape as other route factories. When provided, issuing and
   * verifying require an authenticated user and bind `sub` to them;
   * when omitted (unit tests / pre-wiring), tokens issue anonymously.
   */
  extractAuthUser?: (
    req: express.Request
  ) => { user: { id: string } } | null;
  /** Injectable clock for tests. */
  now?: () => number;
  /** Injectable issuance store (defaults to the persisted serverDb). */
  store?: ExamDeadlineStore;
  /** Injectable issuance rate limit (tests); defaults to the constants. */
  issuanceRateLimit?: { max: number; windowMs: number };
}

export function createExamSessionRouter(deps: ExamSessionRouterDeps = {}) {
  const router = express.Router();
  const now = deps.now ?? (() => Date.now());
  const store = deps.store ?? dbExamDeadlineStore;
  const rateMax = Math.max(1, Math.floor(deps.issuanceRateLimit?.max ?? EXAM_SESSION_ISSUANCE_RATE_MAX));
  const rateWindowMs = Math.max(
    1000,
    Math.floor(deps.issuanceRateLimit?.windowMs ?? EXAM_SESSION_ISSUANCE_RATE_WINDOW_MS)
  );
  // Sliding window of NEW issuance times per subject (or IP when
  // anonymous in tests). Process-local by design: it bounds row
  // creation rate, and the persisted active-cap still applies.
  const issuanceLog = new Map<string, number[]>();
  const checkIssuanceRate = (
    rateKey: string,
    at: number
  ): { allowed: boolean; retryAfterSec: number } => {
    const cutoff = at - rateWindowMs;
    const recent = (issuanceLog.get(rateKey) ?? []).filter((t) => t > cutoff);
    if (recent.length >= rateMax) {
      issuanceLog.set(rateKey, recent);
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((recent[0] + rateWindowMs - at) / 1000)),
      };
    }
    return { allowed: true, retryAfterSec: 0 };
  };
  const recordIssuance = (rateKey: string, at: number): void => {
    const cutoff = at - rateWindowMs;
    const recent = (issuanceLog.get(rateKey) ?? []).filter((t) => t > cutoff);
    recent.push(at);
    issuanceLog.set(rateKey, recent);
    if (issuanceLog.size > 5000) {
      for (const [k, times] of issuanceLog) {
        if (times.every((t) => t <= cutoff)) issuanceLog.delete(k);
      }
    }
  };

  // POST /api/exam-session — issue a signed, server-controlled deadline.
  router.post('/exam-session', (req, res) => {
    const auth = deps.extractAuthUser ? deps.extractAuthUser(req) : null;
    if (deps.extractAuthUser && !auth) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const stage = body.stage;
    const sessionId = body.sessionId;
    if (!isStage(stage)) {
      return res.status(400).json({ error: 'stage must be listening|reading|writing|speaking' });
    }
    if (typeof sessionId !== 'string' || !sessionId.trim() || sessionId.trim().length > 128) {
      return res.status(400).json({ error: 'sessionId is required' });
    }
    // Server-controlled duration: omitted = canonical stage length;
    // a shorter request is honoured (standalone/short sections), a
    // longer one is clamped to the stage cap. The client can never
    // extend a section by asking for more time.
    const cap = EXAM_STAGE_MAX_DURATION_SEC[stage];
    let durationSec = cap;
    if (body.durationSec !== undefined) {
      if (typeof body.durationSec !== 'number' || !Number.isFinite(body.durationSec) || body.durationSec <= 0) {
        return res.status(400).json({ error: 'durationSec must be a positive number' });
      }
      durationSec = Math.min(cap, Math.floor(body.durationSec));
    }
    const subject = auth?.user?.id ?? null;
    const sid = sessionId.trim();
    const issuedAt = now();
    store.prune(issuedAt, EXAM_SESSION_ISSUANCE_RETENTION_MS);
    // Idempotent issuance: the first deadline for (user, session,
    // stage) is final. Re-requests return the SAME token/deadline,
    // so refresh/retry can never reset the clock.
    const key = `${subject ?? 'anon'}:${sid}:${stage}`;
    const requestedSetId =
      typeof body.setId === 'string' && body.setId ? body.setId.slice(0, 128) : null;
    const existing = store.get(key);
    if (existing) {
      // Idempotency identity includes set + duration: a re-request
      // naming a different set or duration is a conflict, not a new
      // issuance. The ORIGINAL token/deadline is returned flagged,
      // so refresh still works and the clock can never be reset by
      // changing setId/durationSec. Legacy rows derive both from
      // the signed token claims.
      const legacyClaims =
        existing.setId === undefined || existing.durationSec === undefined
          ? verifyExamSessionToken(existing.token, { now: existing.iat })
          : null;
      const existingSetId = existing.setId ?? legacyClaims?.setId ?? null;
      const existingDurationSec =
        existing.durationSec ??
        (legacyClaims
          ? Math.round((legacyClaims.deadlineAt - legacyClaims.iat) / 1000)
          : Math.round((existing.deadlineAt - existing.iat) / 1000));
      const conflict =
        existingSetId !== requestedSetId || existingDurationSec !== durationSec;
      return res.json({
        token: existing.token,
        stage,
        setId: existingSetId,
        durationSec: existingDurationSec,
        issuedAt: existing.iat,
        deadlineAt: existing.deadlineAt,
        serverNow: issuedAt,
        reused: true,
        conflict,
        ...(conflict
          ? {
              code: 'EXAM_SESSION_CONFLICT',
              requestedSetId,
              requestedDurationSec: durationSec,
            }
          : {}),
      });
    }
    // Flood bound on NEW issuances only (re-issues above are free):
    // expired 1s tokens previously bypassed the active cap while
    // their rows were retained for 24h.
    const rateKey = subject ?? `ip:${req.ip ?? 'unknown'}`;
    const rate = checkIssuanceRate(rateKey, issuedAt);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      return res.status(429).json({
        error: 'Too many exam deadline requests. Wait before starting another session.',
        code: 'EXAM_SESSION_RATE_LIMIT',
        retryAfterSec: rate.retryAfterSec,
      });
    }
    if (
      subject &&
      store.countActiveForUser(subject, issuedAt) >= EXAM_SESSION_MAX_ACTIVE_PER_USER
    ) {
      return res.status(429).json({
        error: 'Too many active exam sessions. Finish or let an existing session expire first.',
        code: 'EXAM_SESSION_LIMIT',
      });
    }
    const { token, claims } = issueExamSessionToken({
      now: issuedAt,
      durationSec,
      stage,
      sessionId: sid,
      subject,
      setId: requestedSetId,
    });
    store.save({
      key,
      sub: subject,
      sid,
      stage,
      token,
      iat: claims.iat,
      deadlineAt: claims.deadlineAt,
      setId: claims.setId,
      durationSec,
    });
    recordIssuance(rateKey, issuedAt);
    return res.json({
      token,
      stage: claims.stage,
      setId: claims.setId,
      durationSec,
      issuedAt: claims.iat,
      deadlineAt: claims.deadlineAt,
      serverNow: issuedAt,
      reused: false,
      conflict: false,
    });
  });

  // POST /api/exam-session/verify-submission — judge lateness server-side.
  router.post('/exam-session/verify-submission', (req, res) => {
    const auth = deps.extractAuthUser ? deps.extractAuthUser(req) : null;
    if (deps.extractAuthUser && !auth) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const verdict = verifySubmissionDeadline(body.token, { now: now() });
    if (verdict.reason === 'invalid_token' || !verdict.claims) {
      return res.status(400).json({ ok: false, reason: 'invalid_token' });
    }
    // Ownership binding, fail-closed: a token issued to another user
    // (or anonymously) never verifies for this account, and a stated
    // session/stage must match the signed claims.
    if (auth && verdict.claims.sub !== auth.user.id) {
      return res.status(403).json({ ok: false, reason: 'owner_mismatch' });
    }
    if (typeof body.sessionId === 'string' && body.sessionId.trim() !== verdict.claims.sid) {
      return res.status(403).json({ ok: false, reason: 'session_mismatch' });
    }
    if (typeof body.stage === 'string' && body.stage !== verdict.claims.stage) {
      return res.status(403).json({ ok: false, reason: 'stage_mismatch' });
    }
    if (
      typeof body.setId === 'string' &&
      body.setId &&
      body.setId !== verdict.claims.setId
    ) {
      return res.status(403).json({ ok: false, reason: 'set_mismatch' });
    }
    return res.status(verdict.ok ? 200 : 422).json({
      ok: verdict.ok,
      reason: verdict.reason,
      stage: verdict.claims.stage,
      deadlineAt: verdict.deadlineAt,
      lateBySec: verdict.lateBySec,
      graceSec: verdict.graceSec,
      serverNow: now(),
    });
  });

  return router;
}
