import crypto from 'crypto';
import type { ServerUser } from './db.ts';

/**
 * Restart-proof signed session tokens (Track A: studio-voice
 * "session expired" despite signed-in).
 *
 * Root cause this fixes: sessions were opaque random tokens whose only
 * record lived in the JSON store (.data/sprint_store.json). Render's
 * free tier disk is ephemeral and Supabase sync is opt-in (env vars not
 * set), so every restart/redeploy wiped users + sessions while the
 * client still showed the signed-in profile (Firebase/local) — TTS then
 * 401'd and the UI falsely told a signed-in user to sign in again.
 *
 * A signed token carries the minimal identity claims and is verified
 * with SESSION_SECRET (render.yaml: generateValue, persistent across
 * restarts). After a wipe the server rehydrates the user record from
 * the verified claims and re-records the session, so Bearer and cookie
 * transports both survive restarts with no external DB required.
 * Supabase/persistent-disk persistence remains supported and still
 * wins when configured (store lookup runs first).
 *
 * Revocation: logout records the token jti in the store denylist and
 * deleteSessionsForUser bumps the user's sessionEpoch; both are
 * honoured while the store lives. If the store itself is wiped, a
 * copied token could outlive logout until exp — the same tradeoff as
 * any stateless token; the cookie/Bearer copy is cleared client-side
 * on logout. The token is issued only as an HttpOnly cookie, never in
 * a JSON body (XSS posture, reauditSecurity).
 */

declare global {
  var __DEV_SESSION_SECRET__: string | undefined;
}

/**
 * Persistent env secrets already configured on the host (Render dashboard
 * env, not blueprint-synced) can anchor session signing when
 * SESSION_SECRET itself was never synced: render.yaml generateValue
 * only applies on blueprint sync, so a dashboard-created service can
 * run production with no SESSION_SECRET and every deploy randomized
 * the secret, killing signed cookies while the client stayed signed
 * in (drawer Listen device-fallback live). Deriving via domain-
 * separated HMAC from an existing persistent secret is deterministic
 * across deploys/restarts and never exposes that secret; rotating it
 * invalidates sessions, which bridge/sign-in then restores. An
 * explicit SESSION_SECRET always wins.
 */
// FIREBASE_API_KEY is deliberately NOT a derivation source: it is a
// public client identifier shipped in firebase-applet-config.json /
// the web bundle, so anyone could derive the session signing secret
// from it and forge signed session tokens (takeover security
// 2026-12-29). Only server-only secrets may anchor derivation.
const DERIVATION_ENV_KEYS = [
  'GEMINI_API_KEY',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'GOOGLE_API_KEY',
] as const;

/**
 * Internal diagnostic only (which env source anchors signing — never
 * the value). Must NOT be exposed in the public auth config: it tells
 * an attacker exactly which secret to target/derive from.
 */
export function sessionSecretSource(env: NodeJS.ProcessEnv = process.env): string {
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 32) return 'SESSION_SECRET';
  for (const key of DERIVATION_ENV_KEYS) {
    if (env[key] && String(env[key]).length >= 16) return `derived:${key}`;
  }
  return 'ephemeral-dev';
}

export function resolveSessionSecret(env: NodeJS.ProcessEnv = process.env): string {
  const secret = env.SESSION_SECRET;
  if (secret && secret.length >= 32) return secret;
  // Require-flag fails closed: when the operator explicitly requires a
  // persistent session secret, derivation from another env secret (or
  // an ephemeral dev secret) must NOT silently satisfy it — only an
  // explicit SESSION_SECRET of at least 32 characters does.
  if (env.REQUIRE_PERSISTENT_SESSION_SECRET === 'true') {
    throw new Error(
      '[SECURITY FATAL] SESSION_SECRET must be set to at least 32 characters when REQUIRE_PERSISTENT_SESSION_SECRET=true (configure it in render.yaml / environment variables).'
    );
  }
  for (const key of DERIVATION_ENV_KEYS) {
    const material = env[key];
    if (material && String(material).length >= 16) {
      return crypto
        .createHmac('sha256', String(material))
        .update('bandsprint-session-signing-v1')
        .digest('hex');
    }
  }
  // Dev/test only: shared with auth.ts so all HMAC uses one secret.
  if (!globalThis.__DEV_SESSION_SECRET__) {
    globalThis.__DEV_SESSION_SECRET__ = crypto.randomBytes(32).toString('hex');
  }
  return globalThis.__DEV_SESSION_SECRET__;
}

export const SIGNED_SESSION_PREFIX = 'bs1';
export const SIGNED_SESSION_TTL_MS = 180 * 24 * 3600 * 1000; // 6 months, sliding-refresh on /session

export interface SignedSessionClaims {
  sub: string;
  email: string;
  name: string;
  /** emailVerified at issue time (admin gate still re-checks provider). */
  ev: boolean;
  gid?: string;
  fuid?: string;
  epoch: number;
  iat: number;
  exp: number;
  jti: string;
}

const b64url = (buf: Buffer): string => buf.toString('base64url');

function sign(payloadB64: string): string {
  return b64url(crypto.createHmac('sha256', resolveSessionSecret()).update(`${SIGNED_SESSION_PREFIX}.${payloadB64}`).digest());
}

export function issueSignedSessionToken(
  user: ServerUser,
  opts: { expiresAt?: number; now?: number } = {}
): { token: string; claims: SignedSessionClaims } {
  const now = opts.now ?? Date.now();
  const claims: SignedSessionClaims = {
    sub: user.id,
    email: String(user.email || '').slice(0, 254),
    name: String(user.name || 'IELTS Candidate').slice(0, 120),
    ev: user.emailVerified === true,
    ...(user.googleId ? { gid: String(user.googleId).slice(0, 255) } : {}),
    ...(user.firebaseUid ? { fuid: String(user.firebaseUid).slice(0, 255) } : {}),
    epoch: typeof user.sessionEpoch === 'number' ? user.sessionEpoch : 0,
    iat: now,
    exp: opts.expiresAt ?? now + SIGNED_SESSION_TTL_MS,
    jti: crypto.randomBytes(16).toString('hex')
  };
  const payloadB64 = b64url(Buffer.from(JSON.stringify(claims), 'utf-8'));
  return { token: `${SIGNED_SESSION_PREFIX}.${payloadB64}.${sign(payloadB64)}`, claims };
}

export function isSignedSessionToken(token: unknown): token is string {
  return typeof token === 'string' && token.startsWith(`${SIGNED_SESSION_PREFIX}.`);
}

/** Verify signature + expiry. Returns null for any malformed/forged/expired token. */
export function verifySignedSessionToken(
  token: unknown,
  opts: { now?: number } = {}
): SignedSessionClaims | null {
  if (!isSignedSessionToken(token) || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payloadB64, presentedSig] = parts;
  const expectedSig = sign(payloadB64);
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
    !claims || typeof claims !== 'object' ||
    typeof claims.sub !== 'string' || !claims.sub ||
    typeof claims.email !== 'string' || !claims.email ||
    typeof claims.exp !== 'number' || now > claims.exp ||
    typeof claims.iat !== 'number' || claims.iat > now + 5 * 60_000 ||
    typeof claims.jti !== 'string' || !claims.jti
  ) return null;
  return {
    sub: claims.sub,
    email: claims.email,
    name: typeof claims.name === 'string' && claims.name ? claims.name : 'IELTS Candidate',
    ev: claims.ev === true,
    gid: typeof claims.gid === 'string' && claims.gid ? claims.gid : undefined,
    fuid: typeof claims.fuid === 'string' && claims.fuid ? claims.fuid : undefined,
    epoch: typeof claims.epoch === 'number' ? claims.epoch : 0,
    iat: claims.iat,
    exp: claims.exp,
    jti: claims.jti
  };
}
