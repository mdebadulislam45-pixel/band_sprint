import express from 'express';
import crypto from 'crypto';
import { serverDb, type ServerUser, type ServerSession } from '../db.ts';
import {
  isGoogleOAuthConfigured,
  getGoogleClientId,
  getFirebaseAuthMetadata,
  createOAuthState,
  consumeOAuthState,
  getGoogleAuthUrl,
  exchangeGoogleCode,
  verifyGoogleIdToken,
  findOrCreateGoogleUser,
  verifyFirebaseIdToken,
  findOrCreateFirebaseUser,
  isSmsProviderConfigured,
  getConfiguredSmsProviderName,
  requestPhoneOtpChallenge,
  verifyPhoneOtpChallenge,
  normalizeBangladeshPhone,
  hashPasswordAsync,
  verifyPasswordAsync,
  verifyDummyPassword,
  needsPasswordRehash,
  isReservedAdminEmail,
  isVerifiedAdminUser
} from '../auth.ts';
import { isStripeConfigured } from '../billing.ts';
import { issueSignedSessionToken, verifySignedSessionToken } from '../sessionToken.ts';
import { verifySupabaseAccessToken, findOrCreateSupabaseUser, isSupabaseAuthServerConfigured } from '../supabaseAuth.ts';

export interface AuthRouterDeps {
  extractAuthUser: (req: express.Request) => { user: ServerUser; session: ServerSession } | null;
  checkRateLimit: (key: string, map: Map<string, number[]>, maxRequests: number, windowMs: number) => boolean;
  authRateLimitMap: Map<string, number[]>;
  allowedOrigins: string[];
  devOrigins: string[];
}

export function resolveAuthBaseUrl(req: express.Request): string {
  const configuredAppUrl = process.env.APP_URL?.trim();
  if (configuredAppUrl) {
    return configuredAppUrl.replace(/\/$/, '');
  }
  const forwardedHost = req.get('x-forwarded-host')?.split(',')[0]?.trim();
  const rawHost = forwardedHost || req.get('host') || 'localhost:3000';
  const safeHost = /^[a-zA-Z0-9.\-:]+$/.test(rawHost) ? rawHost : 'localhost:3000';
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const protocol = forwardedProto === 'https' || req.protocol === 'https' ? 'https' : 'http';
  return `${protocol}://${safeHost}`;
}

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function isSecureRequest(req: express.Request): boolean {
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
  return forwardedProto === 'https' || req.protocol === 'https' ||
    process.env.NODE_ENV === 'production';
}

function setSessionCookie(req: express.Request, res: express.Response, token: string): void {
  // SameSite=Lax (Wave 10-3): the app and API are same-origin in production,
  // so the cookie no longer needs cross-site delivery. Lax + the server's
  // Origin check on cookie-authenticated mutations is the CSRF defence.
  // Secure only on HTTPS (always in production): a Secure cookie set over
  // plain http (local/preview) is silently dropped by the browser, which
  // left a signed-in user with no session cookie and TTS 401s.
  res.cookie('bandsprint_session', token, {
    httpOnly: true,
    secure: isSecureRequest(req),
    sameSite: 'lax',
    path: '/',
    maxAge: 180 * 24 * 60 * 60 * 1000
  });
}

/** Issue a restart-proof signed session: store record (hashed, revocable
 *  while the store lives) + HttpOnly cookie carrying the signed token.
 *  The token is never returned in a JSON body. */
function issueSession(req: express.Request, res: express.Response, user: ServerUser): void {
  const { token, claims } = issueSignedSessionToken(user);
  serverDb.recordSessionToken(token, user.id, claims.exp, req.get('user-agent'), req.ip);
  setSessionCookie(req, res, token);
}

const loginFailures = new Map<string, { count: number; lockedUntil: number }>();
function recordLoginFailure(key: string): void {
  const now = Date.now();
  const entry = loginFailures.get(key) || { count: 0, lockedUntil: 0 };
  entry.count += 1;
  if (entry.count >= 5) { entry.lockedUntil = now + 15 * 60_000; entry.count = 0; }
  loginFailures.set(key, entry);
  if (loginFailures.size > 5000) loginFailures.clear();
}
const OAUTH_STATE_COOKIE = 'bandsprint_oauth_state';
function oauthStateCookieValue(state: string): string {
  return crypto.createHash('sha256').update(state).digest('hex');
}
function readCookie(req: express.Request, name: string): string | null {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

function serializeAuthUser(user: ServerUser) {
  return {
    id: user.id,
    firebaseUid: user.firebaseUid,
    supabaseUid: user.supabaseUid,
    name: user.name,
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    phone: user.phone,
    isPhoneVerified: Boolean(user.isPhoneVerified),
    avatarUrl: user.avatarUrl,
    createdAt: user.createdAt,
    targetBand: user.targetBand ?? null,
    intendedFormat: user.intendedFormat || 'Academic',
    targetCountry: user.targetCountry || 'United Kingdom'
  };
}

export function createAuthRouter(deps: AuthRouterDeps): express.Router {
  const router = express.Router();
  const { extractAuthUser, checkRateLimit, authRateLimitMap, allowedOrigins, devOrigins } = deps;

  /**
   * Returns OAuth & Firebase client configuration status for frontend hydration
   */
  router.get('/config', (req, res) => {
    const fbMeta = getFirebaseAuthMetadata();
    const baseUrl = resolveAuthBaseUrl(req);
    const clientId = getGoogleClientId();
    res.json({
      // Legacy field: direct server Google OAuth only (optional, not
      // required for Firebase Google sign-in). Clearer names below.
      configured: isGoogleOAuthConfigured(),
      directServerGoogleOAuthConfigured: isGoogleOAuthConfigured(),
      directServerGoogleOAuthRequiredForGoogleSignIn: false,
      googleSignInProvider: 'firebase',
      firebaseConfigured: fbMeta.firebaseConfigured,
      clientId,
      oAuthClientId: fbMeta.oAuthClientId || clientId,
      projectId: fbMeta.projectId,
      authDomain: fbMeta.authDomain,
      redirectUrl: fbMeta.redirectUrl,
      callbackUrl: `${baseUrl}/api/auth/google/callback`,
      scopes: fbMeta.scopes,
      stripeConfigured: isStripeConfigured(),
      supabaseAuthConfigured: isSupabaseAuthServerConfigured(),
      // sessionSecretSource is intentionally NOT exposed here: this is
      // a public endpoint and naming the signing-secret source tells
      // an attacker which secret to target (takeover security 2026-12-29).
      smsProviderConfigured: isSmsProviderConfigured()
    });
  });

  /**
   * Initiates Google OAuth 2.0 redirect flow
   */
  router.get('/google/url', (req, res) => {
    if (!checkRateLimit(`google_url_ip_${req.ip || 'unknown'}`, authRateLimitMap, 120, 15 * 60 * 1000)) {
      res.setHeader('Retry-After', '900');
      return res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes and try again.', retryAfter: 900 });
    }
    try {
      if (!isGoogleOAuthConfigured()) {
        return res.status(503).json({
          error: 'Google OAuth credentials (GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET) are not configured on the server.',
          code: 'OAUTH_NOT_CONFIGURED'
        });
      }

      const baseUrl = resolveAuthBaseUrl(req);
      const redirectUri = `${baseUrl}/api/auth/google/callback`;
      const requestedOrigin =
        typeof req.query.origin === 'string' && /^https?:\/\/[^/]+$/i.test(req.query.origin)
          ? req.query.origin.replace(/\/$/, '')
          : baseUrl;
      const isTrustedReturnOrigin =
        requestedOrigin === baseUrl ||
        allowedOrigins.includes(requestedOrigin) ||
        (process.env.NODE_ENV !== 'production' && devOrigins.includes(requestedOrigin));
      const returnOrigin = isTrustedReturnOrigin ? requestedOrigin : baseUrl;

      const state = createOAuthState(redirectUri, returnOrigin);
      const url = getGoogleAuthUrl(redirectUri, state);
      // Bind state to this browser: callback must present the same cookie.
      // Secure follows the same rule as the session cookie (always in
      // production/HTTPS): a hard-coded Secure cookie is silently dropped
      // over plain-http local dev, which broke the state check there.
      res.cookie(OAUTH_STATE_COOKIE, oauthStateCookieValue(state), {
        httpOnly: true, secure: isSecureRequest(req), sameSite: 'lax', path: '/api/auth', maxAge: 10 * 60_000
      });
      res.json({ url, redirectUri });
    } catch (err: any) {
      console.error('[OAuth] Failed to generate auth URL:', err);
      res.status(500).json({ error: 'Failed to generate Google authentication URL.' });
    }
  });

  /**
   * Google OAuth 2.0 callback endpoint
   */
  router.get('/google/callback', async (req, res) => {
    if (!checkRateLimit(`google_callback_ip_${req.ip || 'unknown'}`, authRateLimitMap, 120, 15 * 60 * 1000)) {
      res.setHeader('Retry-After', '900');
      return res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes and try again.', retryAfter: 900 });
    }
    const baseUrl = resolveAuthBaseUrl(req);
    try {
      const { code, error, error_description, state } = req.query;
      const stateStr = typeof state === 'string' ? state : undefined;
      const stateRecord = consumeOAuthState(stateStr);
      const returnOrigin = stateRecord?.returnOrigin || baseUrl;

      if (error) {
        console.warn('[OAuth] Google returned error on callback:', error, error_description);
        const reason = typeof error_description === 'string' ? error_description : 'Sign-in was cancelled or denied by user.';
        return res.redirect(`${returnOrigin}/?authError=${encodeURIComponent(reason)}`);
      }

      if (!code || typeof code !== 'string') {
        return res.redirect(`${returnOrigin}/?authError=${encodeURIComponent('No authorization code returned from Google.')}`);
      }

      const cookieState = readCookie(req, OAUTH_STATE_COOKIE);
      // Clear with the same attributes it was set with.
      res.clearCookie(OAUTH_STATE_COOKIE, {
        httpOnly: true, secure: isSecureRequest(req), sameSite: 'lax', path: '/api/auth'
      });
      if (!stateStr || !stateRecord || !cookieState || cookieState !== oauthStateCookieValue(stateStr)) {
        return res.redirect(`${returnOrigin}/?authError=${encodeURIComponent('OAuth state missing, expired, or invalid. Please sign in again.')}`);
      }

      const redirectUri = stateRecord.redirectUri || `${baseUrl}/api/auth/google/callback`;

      const googleUser = await exchangeGoogleCode(code, redirectUri);
      const user = findOrCreateGoogleUser(googleUser);
      issueSession(req, res, user);
      res.redirect(`${returnOrigin}/?authSuccess=true`);
    } catch (err: any) {
      console.error('[OAuth Callback Exception]:', err?.message || err);
      res.redirect(`${baseUrl}/?authError=${encodeURIComponent('Google authentication failed. Please try again.')}`);
    }
  });

  /**
   * Verifies Google ID Token from Google Identity Services (One-Tap / Sign-In Button)
   */
  router.post('/google/verify', async (req, res) => {
    try {
      const clientIp = req.ip || 'unknown';
      if (!checkRateLimit(`google_verify_ip_${clientIp}`, authRateLimitMap, 20, 15 * 60 * 1000)) {
        return res.status(429).json({ error: 'Too many sign-in attempts. Please wait before trying again.' });
      }
      const { credential } = req.body;
      if (!credential || typeof credential !== 'string') {
        return res.status(400).json({ error: 'Google credential ID token is required.' });
      }

      const googleUser = await verifyGoogleIdToken(credential);
      const user = findOrCreateGoogleUser(googleUser);
      issueSession(req, res, user);
      const subscription = serverDb.getSubscription(user.id);
      res.json({
        success: true,
        user: serializeAuthUser(user),
        subscription
      });
    } catch (err: any) {
      console.error('[Google Verify] Error:', err?.message || err);
      res.status(401).json({ error: 'Failed to verify Google credential.' });
    }
  });

  /**
   * Verifies a Firebase ID token on the server and bridges it to an Express session token
   */
  router.post('/firebase-session', async (req, res) => {
    try {
      const clientIp = req.ip || 'unknown';
      // Generous per-IP cap: the bridge already requires a valid Firebase
      // ID token, and many students share one mobile-carrier NAT IP — a
      // tight cap made session recovery itself fail with 429, surfacing as
      // "studio voices need a signed-in session" for signed-in users.
      if (!checkRateLimit(`fb_session_ip_${clientIp}`, authRateLimitMap, 180, 15 * 60 * 1000)) {
        return res.status(429).json({ error: 'Too many session requests. Please wait before trying again.' });
      }
      const { idToken, name, targetBand, intendedFormat, targetCountry } = req.body || {};
      if (!idToken || typeof idToken !== 'string') {
        return res.status(400).json({ error: 'A valid Firebase ID token is required.' });
      }

      const verified = await verifyFirebaseIdToken(idToken);
      const user = findOrCreateFirebaseUser(verified, {
        name: typeof name === 'string' ? name.slice(0, 120) : undefined,
        targetBand: typeof targetBand === 'number' && targetBand >= 4 && targetBand <= 9 ? targetBand : undefined,
        intendedFormat:
          intendedFormat === 'Academic' || intendedFormat === 'General Training'
            ? intendedFormat
            : undefined,
        targetCountry: typeof targetCountry === 'string' ? targetCountry.slice(0, 120) : undefined
      });

      issueSession(req, res, user);
      const subscription = serverDb.getSubscription(user.id);
      res.json({
        success: true,
        user: {
          ...serializeAuthUser(user),
          firebaseUid: user.firebaseUid || user.id
        },
        subscription
      });
    } catch (err: any) {
      console.error('[Firebase Session Bridge] Verification failed:', err?.message || err);
      res.status(401).json({
        error: 'Failed to verify Firebase authentication token.'
      });
    }
  });


  /**
   * Supabase Auth bridge (primary since 2026-12-25): verify the Supabase
   * access token server-side, link-or-create the app account by verified
   * email, and mint the signed BandSprint session cookie (TTS/AI auth).
   * Firebase bridge below remains as dual-run fallback.
   */
  router.post('/supabase-session', async (req, res) => {
    try {
      const clientIp = req.ip || 'unknown';
      if (!checkRateLimit(`sb_session_ip_${clientIp}`, authRateLimitMap, 180, 15 * 60 * 1000)) {
        return res.status(429).json({ error: 'Too many session requests. Please wait before trying again.' });
      }
      if (!isSupabaseAuthServerConfigured()) {
        return res.status(503).json({ error: 'Supabase auth is not configured on the server yet.', code: 'SUPABASE_NOT_CONFIGURED' });
      }
      const { accessToken, name, targetBand, intendedFormat, targetCountry } = req.body || {};
      if (!accessToken || typeof accessToken !== 'string') {
        return res.status(400).json({ error: 'A valid Supabase access token is required.' });
      }
      const verified = await verifySupabaseAccessToken(accessToken);
      const user = findOrCreateSupabaseUser(verified, {
        name: typeof name === 'string' ? name.slice(0, 120) : undefined,
        targetBand: typeof targetBand === 'number' && targetBand >= 4 && targetBand <= 9 ? targetBand : undefined,
        intendedFormat: intendedFormat === 'Academic' || intendedFormat === 'General Training' ? intendedFormat : undefined,
        targetCountry: typeof targetCountry === 'string' ? targetCountry.slice(0, 120) : undefined
      });
      issueSession(req, res, user);
      res.json({ success: true, user: serializeAuthUser(user), subscription: serverDb.getSubscription(user.id) });
    } catch (err: any) {
      console.error('[Supabase Session Bridge] Verification failed:', err?.message || err);
      res.status(401).json({ error: 'Failed to verify Supabase authentication token.' });
    }
  });

  /**
   * Returns SMS OTP provider readiness status (honest capability check)
   */
  router.get('/phone/status', (_req, res) => {
    res.json({
      smsProviderConfigured: isSmsProviderConfigured(),
      provider: getConfiguredSmsProviderName(),
      optional: true
    });
  });

  /**
   * Saves an optional mobile number (unverified) with explicit consent.
   * Email/Google sign-in remain the account identity; this never creates
   * a phone-only account and never marks the number verified.
   */

  /** Phone routes: session cookie/Bearer first, else verified provider
   *  token headers (Firebase/Supabase) mint a fresh session — a user
   *  signed in in the UI must never be told to sign in to save. */
  async function resolvePhoneAuth(req: express.Request, res: express.Response): Promise<ServerUser | null> {
    const auth = extractAuthUser(req);
    if (auth) return auth.user;
    // Provider-token minting here verifies with Firebase/Supabase;
    // bound it per IP like the other session-mint endpoints.
    if (!checkRateLimit(`phone_mint_ip_${req.ip || 'unknown'}`, authRateLimitMap, 30, 15 * 60 * 1000)) {
      return null;
    }
    const fb = req.get('x-firebase-id-token');
    if (fb) {
      try { const user = findOrCreateFirebaseUser(await verifyFirebaseIdToken(fb)); issueSession(req, res, user); return user; } catch {}
    }
    const sb = req.get('x-supabase-access-token');
    if (sb) {
      try { const user = findOrCreateSupabaseUser(await verifySupabaseAccessToken(sb)); issueSession(req, res, user); return user; } catch {}
    }
    return null;
  }

  router.post('/phone/save', async (req, res) => {
    const phoneUser = await resolvePhoneAuth(req, res);
    if (!phoneUser) return res.status(401).json({ error: 'Please sign in before saving a mobile number.' });
    if (req.body?.consent !== true) {
      return res.status(400).json({ error: 'Consent is required to store your mobile number.', code: 'PHONE_CONSENT_REQUIRED' });
    }
    const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone : '';
    const normalized = normalizeBangladeshPhone(rawPhone);
    if (!normalized.valid || !normalized.e164) {
      return res.status(400).json({ error: normalized.error || 'Invalid Bangladesh mobile number.', code: 'PHONE_INVALID' });
    }
    const user = phoneUser;
    const changed = user.phone !== normalized.e164;
    user.phone = normalized.e164;
    if (changed) {
      user.isPhoneVerified = false;
      user.phoneVerifiedAt = undefined;
    }
    user.phoneConsentAt = Date.now();
    user.updatedAt = Date.now();
    serverDb.saveUser(user);
    res.json({ success: true, user: serializeAuthUser(user), smsProviderConfigured: isSmsProviderConfigured() });
  });

  router.delete('/phone', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) return res.status(401).json({ error: 'Please sign in first.' });
    const user = auth.user;
    user.phone = undefined;
    user.isPhoneVerified = false;
    user.phoneVerifiedAt = undefined;
    user.phoneConsentAt = undefined;
    user.updatedAt = Date.now();
    serverDb.saveUser(user);
    res.json({ success: true, user: serializeAuthUser(user) });
  });

  /**
   * Requests a real SMS OTP code for an authenticated user when an SMS gateway is configured
   */
  router.post('/phone/send-otp', async (req, res) => {
    const clientIp = req.ip || 'unknown';
    const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone : '';
    if (
      !checkRateLimit(`send_otp_ip_${clientIp}`, authRateLimitMap, 10, 15 * 60 * 1000) ||
      (rawPhone && !checkRateLimit(`send_otp_phone_${rawPhone}`, authRateLimitMap, 5, 15 * 60 * 1000))
    ) {
      return res.status(429).json({ error: 'Too many OTP requests. Please wait before requesting another code.' });
    }

    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Please sign in before verifying a phone number.' });
    }

    const result = await requestPhoneOtpChallenge(auth.user.id, rawPhone);

    if (!result.success) {
      const statusCode =
        result.code === 'SMS_PROVIDER_UNAVAILABLE'
          ? 503
          : result.code === 'COOLDOWN_ACTIVE'
          ? 429
          : result.code === 'INVALID_PHONE'
          ? 400
          : 500;
      return res.status(statusCode).json(result);
    }

    res.json({
      success: true,
      normalizedPhone: result.normalizedPhone,
      expiresAt: result.expiresAt,
      resendAvailableAt: result.resendAvailableAt
    });
  });

  /**
   * Verifies a submitted 6-digit SMS OTP code against the server-side challenge
   */
  router.post('/phone/verify-otp', (req, res) => {
    const clientIp = req.ip || 'unknown';
    const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone : '';
    if (
      !checkRateLimit(`verify_otp_ip_${clientIp}`, authRateLimitMap, 15, 15 * 60 * 1000) ||
      (rawPhone && !checkRateLimit(`verify_otp_phone_${rawPhone}`, authRateLimitMap, 10, 15 * 60 * 1000))
    ) {
      return res.status(429).json({ error: 'Too many OTP verification attempts. Please wait before trying again.' });
    }

    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Please sign in before verifying a phone number.' });
    }

    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const result = verifyPhoneOtpChallenge(auth.user.id, rawPhone, code);
    if (!result.success || !result.user) {
      const statusCode =
        result.code === 'MAX_ATTEMPTS_EXCEEDED'
          ? 429
          : result.code === 'OTP_EXPIRED' || result.code === 'OTP_ALREADY_USED'
          ? 410
          : 400;
      return res.status(statusCode).json({
        success: false,
        code: result.code,
        error: result.error,
        remainingAttempts: result.remainingAttempts
      });
    }

    const u = result.user;
    res.json({
      success: true,
      user: {
        ...serializeAuthUser(u),
        phoneVerifiedAt: u.phoneVerifiedAt
      }
    });
  });

  /**
   * Email/password candidate registration with secure password hashing
   */
  router.post('/register', async (req, res) => {
    try {
      const clientIp = req.ip || 'unknown';
      const cleanEmailForRateLimit = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (
        !checkRateLimit(`reg_ip_${clientIp}`, authRateLimitMap, 10, 15 * 60 * 1000) ||
        (cleanEmailForRateLimit && !checkRateLimit(`reg_email_${cleanEmailForRateLimit}`, authRateLimitMap, 5, 15 * 60 * 1000))
      ) {
        return res.status(429).json({ error: 'Too many registration attempts. Please wait before trying again.' });
      }

      const { name, email, password, targetBand, intendedFormat, targetCountry, phone, phoneConsent } = req.body;

      if (!name || typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ error: 'Full name is required.', code: 'NAME_REQUIRED' });
      }
      if (!email || typeof email !== 'string' || email.trim().length > 254 || !EMAIL_FORMAT_REGEX.test(email.trim())) {
        return res.status(400).json({ error: 'A valid email address is required.', code: 'EMAIL_INVALID' });
      }
      if (!password || typeof password !== 'string' || password.length < 8 || password.length > 128) {
        return res.status(400).json({ error: 'Password must be between 8 and 128 characters long.', code: 'PASSWORD_RULE' });
      }

      const cleanEmail = email.trim().toLowerCase();
      // P0: admin emails are reserved — password registration cannot prove
      // mailbox ownership, so it must never claim an ADMIN_EMAILS address.
      // The real admin signs in via verified Google/Firebase instead.
      if (isReservedAdminEmail(cleanEmail)) {
        return res.status(403).json({
          error: 'This email is reserved. Please sign in with Google instead.',
          code: 'ADMIN_EMAIL_RESERVED'
        });
      }
      const existing = serverDb.findUserByEmail(cleanEmail);
      if (existing) {
        return res.status(409).json({ error: 'This email already has an account — log in instead.', code: 'EMAIL_EXISTS' });
      }

      // Optional Bangladesh mobile: stored unverified, only with explicit
      // consent. Verification happens later via real SMS OTP when a
      // provider is configured — never faked here.
      let normalizedPhone: string | undefined;
      if (typeof phone === 'string' && phone.trim()) {
        if (phoneConsent !== true) {
          return res.status(400).json({ error: 'Please tick the consent box to save your mobile number, or leave it blank.', code: 'PHONE_CONSENT_REQUIRED' });
        }
        const normalized = normalizeBangladeshPhone(phone);
        if (!normalized.valid || !normalized.e164) {
          return res.status(400).json({ error: normalized.error || 'Invalid Bangladesh mobile number.', code: 'PHONE_INVALID' });
        }
        normalizedPhone = normalized.e164;
      }

      const { hash, salt, iterations } = await hashPasswordAsync(password);
      // Recheck immediately before save (takeover security 2026-12-29):
      // hashing is async, so a concurrent registration with the same
      // email can pass the earlier existence check and save first.
      // Without this recheck both requests create duplicate accounts
      // for one email. No await between this check and saveUser, so
      // the check-and-save is atomic within the event loop.
      if (serverDb.findUserByEmail(cleanEmail)) {
        return res.status(409).json({ error: 'This email already has an account — log in instead.', code: 'EMAIL_EXISTS' });
      }
      const newUser: ServerUser = {
        id: `usr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        email: cleanEmail,
        name: name.trim(),
        passwordHash: hash,
        passwordSalt: salt,
        passwordIterations: iterations,
        phone: normalizedPhone,
        isPhoneVerified: false,
        phoneConsentAt: normalizedPhone ? Date.now() : undefined,
        targetBand: typeof targetBand === 'number' ? targetBand : undefined,
        intendedFormat: intendedFormat === 'General Training' ? 'General Training' : 'Academic',
        targetCountry: targetCountry || 'United Kingdom / Canada / Australia',
        createdAt: Date.now(),
        updatedAt: Date.now()
      };

      serverDb.saveUser(newUser);
      issueSession(req, res, newUser);
      const subscription = serverDb.getSubscription(newUser.id);

      res.json({
        success: true,
        user: {
          id: newUser.id,
          firebaseUid: newUser.firebaseUid,
          name: newUser.name,
          email: newUser.email,
          phone: newUser.phone,
          isPhoneVerified: Boolean(newUser.isPhoneVerified),
          createdAt: newUser.createdAt,
          targetBand: newUser.targetBand,
          intendedFormat: newUser.intendedFormat,
          targetCountry: newUser.targetCountry
        },
        subscription
      });
    } catch (err: any) {
      console.error('[Register] Error:', err);
      res.status(500).json({ error: 'Something went wrong on our side, please try again.', code: 'SERVER_ERROR' });
    }
  });

  /**
   * Candidate login with secure password verification
   */
  router.post('/login', async (req, res) => {
    try {
      const clientIp = req.ip || 'unknown';
      const cleanEmailForRateLimit = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (
        !checkRateLimit(`login_ip_${clientIp}`, authRateLimitMap, 15, 15 * 60 * 1000) ||
        (cleanEmailForRateLimit && !checkRateLimit(`login_email_${cleanEmailForRateLimit}`, authRateLimitMap, 5, 15 * 60 * 1000))
      ) {
        return res.status(429).json({ error: 'Too many login attempts. Please wait before trying again.' });
      }

      const { email, password } = req.body;
      if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
      }

      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const lockKey = `${cleanEmail}|${clientIp}`;
      const lock = loginFailures.get(lockKey);
      if (lock && lock.lockedUntil > Date.now()) {
        return res.status(429).json({ error: 'Too many failed logins. This account is locked for a few minutes — try again later.' });
      }
      const user = serverDb.findUserByEmail(cleanEmail);
      if (!user || !user.passwordHash || !user.passwordSalt) {
        await verifyDummyPassword(String(password));
        recordLoginFailure(lockKey);
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      // P0: a password credential on a reserved admin email (e.g. squatted
      // before this fix) never authenticates as admin. Verified
      // Google/Firebase sign-in links the account and revokes the password.
      if (isReservedAdminEmail(user.email) && !isVerifiedAdminUser(user)) {
        return res.status(403).json({
          error: 'This email is reserved. Please sign in with Google instead.',
          code: 'ADMIN_EMAIL_RESERVED'
        });
      }

      const isMatch = await verifyPasswordAsync(
        String(password),
        user.passwordHash,
        user.passwordSalt,
        user.passwordIterations
      );
      if (!isMatch) {
        recordLoginFailure(lockKey);
        return res.status(401).json({ error: 'Invalid email or password.' });
      }
      loginFailures.delete(lockKey);

      // Transparent PBKDF2 upgrade for legacy-iteration hashes.
      if (needsPasswordRehash(user.passwordIterations)) {
        const upgraded = await hashPasswordAsync(String(password));
        user.passwordHash = upgraded.hash;
        user.passwordSalt = upgraded.salt;
        user.passwordIterations = upgraded.iterations;
        serverDb.saveUser(user);
      }

      issueSession(req, res, user);
      const subscription = serverDb.getSubscription(user.id);

      res.json({
        success: true,
        user: serializeAuthUser(user),
        subscription
      });
    } catch (err: any) {
      console.error('[Login] Error:', err);
      res.status(500).json({ error: 'Login failed. Please try again.' });
    }
  });

  /**
   * Non-throwing session status check for frontend hydration
   */
  router.get('/session', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.json({
        authenticated: false,
        user: null,
        subscription: null
      });
    }

    const { user } = auth;
    const subscription = serverDb.getSubscription(user.id);
    // Transparent upgrade: a legacy opaque session (pre-signed-token)
    // gets a restart-proof signed cookie now, while it is still valid,
    // so the next Render restart cannot strand this signed-in user.
    const presented = [
      typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
        ? req.headers.authorization.slice('Bearer '.length).trim() : null,
      readCookie(req, 'bandsprint_session')
    ];
    // Reissue whenever the COOKIE itself is missing/legacy/unverifiable —
    // a valid Bearer alone must not leave cookie-only fetches (TTS) to 401.
    const cookieToken = presented[1];
    const cookieClaims = cookieToken ? verifySignedSessionToken(cookieToken) : null;
    // Sliding refresh: any valid session older than 30 days is silently
    // reissued for another 6 months — active students never re-confirm.
    if (!cookieClaims || cookieClaims.exp < Date.now() + 150 * 24 * 3600 * 1000) {
      issueSession(req, res, user);
    }

    res.json({
      authenticated: true,
      user: serializeAuthUser(user),
      subscription
    });
  });

  /**
   * Validates current session token & returns current user with verified subscription
   */
  router.get('/me', (req, res) => {
    const auth = extractAuthUser(req);
    if (!auth) {
      return res.status(401).json({ error: 'Unauthenticated session' });
    }

    const { user } = auth;
    const subscription = serverDb.getSubscription(user.id);

    res.json({
      user: serializeAuthUser(user),
      subscription
    });
  });

  /**
   * Revokes current session token
   */
  router.post('/logout', (req, res) => {
    const auth = extractAuthUser(req);
    if (auth) {
      serverDb.deleteSession(auth.session.token);
    }
    const presented = [
      typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
        ? req.headers.authorization.slice('Bearer '.length).trim() : null,
      readCookie(req, 'bandsprint_session')
    ];
    for (const token of presented) {
      if (!token) continue;
      serverDb.deleteSession(token);
      const claims = verifySignedSessionToken(token);
      if (claims) serverDb.revokeSessionJti(claims.jti, claims.exp);
    }
    res.clearCookie('bandsprint_session', { path: '/', secure: isSecureRequest(req), sameSite: 'lax' });
    res.json({ success: true, message: 'Logged out successfully.' });
  });

  return router;
}
