/**
 * Client adoption of server-anchored CD exam deadlines
 * (POST /api/exam-session + /api/exam-session/verify-submission,
 * src/server/routes/examSessionRoutes.ts).
 *
 * Strict CD Exam Mock only — Practice mode never calls this module.
 *
 * Contract honoured here:
 * - On stage entry the client requests a signed deadline token for
 *   (sessionId, stage). Issuance is idempotent server-side, so a
 *   refresh re-request returns the SAME token/deadline: the clock can
 *   never be extended by reloading.
 * - The duration is server-controlled (stage cap); the client only
 *   asks for its canonical section length, never more.
 * - Adoption is min(local, server): a tampered/extended local
 *   deadline loses to the server's, and a late-arriving server grant
 *   never grants extra time beyond the local clock the candidate
 *   already saw.
 * - Offline / unauthenticated / server error: graceful fallback to
 *   the already-persisted local absolute deadline, explicitly
 *   labelled 'offline-fallback' (never presented as server-verified).
 *   The fallback deadline is the persisted one, so refresh while
 *   offline cannot mint a later deadline either.
 * - On section submission the token is presented to
 *   verify-submission; lateness is judged by the server clock.
 *   Verification failure (offline) is reported as unverified, never
 *   silently treated as on-time.
 * - Enforcement (reaudit 2027-01-01 P1-3): final submit AWAITS the
 *   verdict for every entered stage before scoring/recording. A
 *   server past-deadline / invalid / mismatched verdict rejects
 *   that stage from strict scoring (band excluded, overall partial,
 *   late flag recorded) — it is no longer advisory. Offline/no-token
 *   stays the labelled unverified fallback and still scores, and
 *   Practice never calls any of this.
 */
import type { CdDeadlineGrant, CdStage } from '../lib/cdExamSession';

export type ExamDeadlineSource = 'server' | 'offline-fallback';

export type ExamDeadlineGrant = CdDeadlineGrant;

export interface ExamDeadlineVerdict {
  stage: CdStage;
  /** null = could not verify (offline/no token) — unverified, not on-time. */
  ok: boolean | null;
  reason:
    | 'on_time'
    | 'within_grace'
    | 'past_deadline'
    | 'invalid_token'
    | 'owner_mismatch'
    | 'session_mismatch'
    | 'stage_mismatch'
    | 'set_mismatch'
    | 'offline_unverified'
    | 'no_token';
  lateBySec: number | null;
  source: ExamDeadlineSource;
}

type FetchImpl = typeof fetch;

/** Bounded request where supported; older browsers just run unbounded. */
function timeoutSignal(ms: number): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(ms)
    : undefined;
}

async function defaultAuthHeaders(): Promise<Record<string, string>> {
  try {
    const auth = await import('./authService');
    // Mint/prove the session cookie first (deduped); failure is not
    // fatal — the request still runs and its status decides fallback.
    await auth.ensureServerSessionOnce().catch((): null => null);
    const token = auth.getStoredSessionToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export interface RequestStageDeadlineParams {
  sessionId: string;
  stage: CdStage;
  setId?: string | null;
  /** Canonical section length; server clamps to the stage cap. */
  durationSec: number;
  /**
   * Already-persisted local absolute deadline for this stage. Used as
   * the offline-fallback deadline (never re-minted later) and as the
   * adoption ceiling.
   */
  localDeadlineAt?: number | null;
  fetchImpl?: FetchImpl;
  authHeaders?: () => Promise<Record<string, string>>;
  now?: () => number;
}

/**
 * Request the server deadline for a stage entry. Always resolves:
 * any failure yields a labelled offline-fallback grant anchored to
 * the persisted local deadline (or now+duration on first entry).
 */
export async function requestStageDeadline(
  params: RequestStageDeadlineParams
): Promise<ExamDeadlineGrant> {
  const now = params.now ?? (() => Date.now());
  const fallbackDeadlineAt =
    typeof params.localDeadlineAt === 'number' && params.localDeadlineAt > 0
      ? params.localDeadlineAt
      : now() + Math.max(0, params.durationSec) * 1000;
  const fallback: ExamDeadlineGrant = {
    stage: params.stage,
    sessionId: params.sessionId,
    token: null,
    source: 'offline-fallback',
    deadlineAt: fallbackDeadlineAt,
    clientDeadlineAt: fallbackDeadlineAt,
    issuedAt: null,
    reused: false,
  };
  try {
    const fetchImpl = params.fetchImpl ?? fetch;
    const headers = await (params.authHeaders ?? defaultAuthHeaders)();
    const res = await fetchImpl('/api/exam-session', {
      signal: timeoutSignal(8000),
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        sessionId: params.sessionId,
        stage: params.stage,
        setId: params.setId ?? undefined,
        durationSec: Math.max(1, Math.floor(params.durationSec)),
      }),
    });
    if (!res.ok) return fallback;
    const data: any = await res.json().catch((): null => null);
    if (
      !data ||
      typeof data.token !== 'string' ||
      !data.token ||
      typeof data.deadlineAt !== 'number' ||
      !Number.isFinite(data.deadlineAt) ||
      data.stage !== params.stage
    ) {
      return fallback;
    }
    const clientNow = now();
    const serverNow =
      typeof data.serverNow === 'number' && Number.isFinite(data.serverNow)
        ? data.serverNow
        : clientNow;
    return {
      stage: params.stage,
      sessionId: params.sessionId,
      token: data.token,
      source: 'server',
      deadlineAt: data.deadlineAt,
      clientDeadlineAt: data.deadlineAt - (serverNow - clientNow),
      issuedAt: typeof data.issuedAt === 'number' ? data.issuedAt : null,
      reused: data.reused === true,
    };
  } catch {
    return fallback;
  }
}

/**
 * Effective deadline after adopting a grant: never later than either
 * the persisted local deadline or the server's. Returns the local
 * deadline unchanged when there is no grant.
 */
export function adoptGrantDeadline(
  localDeadlineAt: number | null | undefined,
  grant: ExamDeadlineGrant | null | undefined
): number | null {
  const local =
    typeof localDeadlineAt === 'number' && Number.isFinite(localDeadlineAt) && localDeadlineAt > 0
      ? localDeadlineAt
      : null;
  if (!grant) return local;
  if (local === null) return grant.clientDeadlineAt;
  return Math.min(local, grant.clientDeadlineAt);
}

/**
 * Keep the earliest grant per stage: a later response (retry, race)
 * can never replace an earlier server deadline with a later one.
 * A server grant always supersedes an offline-fallback grant for the
 * same stage (its deadline is then adopted via min()).
 */
export function mergeDeadlineGrant(
  existing: ExamDeadlineGrant | null | undefined,
  incoming: ExamDeadlineGrant
): ExamDeadlineGrant {
  if (!existing || existing.stage !== incoming.stage || existing.sessionId !== incoming.sessionId) {
    return incoming;
  }
  if (existing.source === 'server' && incoming.source === 'offline-fallback') return existing;
  if (existing.source === 'offline-fallback' && incoming.source === 'server') return incoming;
  return incoming.clientDeadlineAt < existing.clientDeadlineAt ? incoming : existing;
}

export interface VerifyStageSubmissionParams {
  grant: ExamDeadlineGrant | null | undefined;
  fetchImpl?: FetchImpl;
  authHeaders?: () => Promise<Record<string, string>>;
}

/**
 * Present the stage token to verify-submission. Always resolves;
 * offline/no-token verdicts are explicitly unverified (ok: null).
 */
export async function verifyStageSubmission(
  params: VerifyStageSubmissionParams
): Promise<ExamDeadlineVerdict> {
  const grant = params.grant;
  if (!grant || !grant.token) {
    return {
      stage: grant?.stage ?? 'listening',
      ok: null,
      reason: 'no_token',
      lateBySec: null,
      source: grant?.source ?? 'offline-fallback',
    };
  }
  try {
    const fetchImpl = params.fetchImpl ?? fetch;
    const headers = await (params.authHeaders ?? defaultAuthHeaders)();
    const res = await fetchImpl('/api/exam-session/verify-submission', {
      signal: timeoutSignal(8000),
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        token: grant.token,
        sessionId: grant.sessionId,
        stage: grant.stage,
      }),
    });
    const data: any = await res.json().catch((): null => null);
    if (!data || typeof data.reason !== 'string') {
      return { stage: grant.stage, ok: null, reason: 'offline_unverified', lateBySec: null, source: grant.source };
    }
    const known = [
      'on_time', 'within_grace', 'past_deadline', 'invalid_token',
      'owner_mismatch', 'session_mismatch', 'stage_mismatch', 'set_mismatch',
    ] as const;
    const reason = (known as readonly string[]).includes(data.reason)
      ? (data.reason as ExamDeadlineVerdict['reason'])
      : 'offline_unverified';
    return {
      stage: grant.stage,
      ok: typeof data.ok === 'boolean' ? data.ok : reason === 'offline_unverified' ? null : false,
      reason,
      lateBySec: typeof data.lateBySec === 'number' ? data.lateBySec : null,
      source: grant.source,
    };
  } catch {
    return { stage: grant.stage, ok: null, reason: 'offline_unverified', lateBySec: null, source: grant.source };
  }
}

/** Human label for the timer badge / results. Never overclaims. */
export function deadlineSourceLabel(grant: ExamDeadlineGrant | null | undefined): string {
  if (!grant) return 'Deadline: local clock (server check pending)';
  return grant.source === 'server'
    ? 'Deadline: server-anchored'
    : 'Deadline: offline fallback (local clock, not server-verified)';
}

/**
 * Enforcement decision for one stage verdict at submit/transition.
 * - 'verified': server judged the stage on time (or within grace).
 * - 'rejected-late': server judged it past deadline, or the token
 *   was invalid/mismatched — the stage must not count as a strict
 *   timed result.
 * - 'unverified-offline': no server judgement was possible
 *   (offline fallback / no token). The labelled fallback is
 *   preserved: the stage scores, but never as server-verified.
 */
export type DeadlineEnforcement = 'verified' | 'rejected-late' | 'unverified-offline';

export function deadlineEnforcement(
  verdict: ExamDeadlineVerdict | null | undefined
): DeadlineEnforcement {
  if (!verdict || verdict.ok === null) return 'unverified-offline';
  return verdict.ok ? 'verified' : 'rejected-late';
}

export interface DeadlineEnforcementSummary {
  /** Stages the server rejected (late/invalid/mismatched). */
  rejectedStages: CdStage[];
  /** Stages scored under the labelled offline fallback. */
  unverifiedStages: CdStage[];
  /** Stages the server verified on time / within grace. */
  verifiedStages: CdStage[];
}

export function summarizeDeadlineEnforcement(
  verdicts: Partial<Record<CdStage, ExamDeadlineVerdict | null | undefined>>
): DeadlineEnforcementSummary {
  const summary: DeadlineEnforcementSummary = {
    rejectedStages: [],
    unverifiedStages: [],
    verifiedStages: [],
  };
  for (const [stage, verdict] of Object.entries(verdicts) as Array<
    [CdStage, ExamDeadlineVerdict | null | undefined]
  >) {
    if (!verdict) continue;
    const decision = deadlineEnforcement(verdict);
    if (decision === 'rejected-late') summary.rejectedStages.push(stage);
    else if (decision === 'verified') summary.verifiedStages.push(stage);
    else summary.unverifiedStages.push(stage);
  }
  return summary;
}
